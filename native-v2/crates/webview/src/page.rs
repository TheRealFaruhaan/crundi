//! A page's picture on the app's side (redesign-8-gpu.md sections 2, 3 and 4):
//! one page texture per view, in the renderer of the window the view is
//! drawn in, written in place from the frame segment's halves (the CPU
//! path) or copied on the GPU from the host's slots (the GPU path, Linux).
//!
//! - The reader thread (client.rs) checks each `Paint` and `Frame` and puts
//!   it here (`arrived`) and wakes the UI thread's page task (desktop
//!   page_wake.rs, `set_waker`), which does not wait for the pump: it takes
//!   them (`take`), puts each into its view's texture and notifies the view
//!   that draws that page, and nothing else. GPUI still draws at most once a
//!   display refresh. A half is given back (`Release`) at once (the renderer
//!   has its own copy by then); a slot once the GPU has finished its copy
//!   (the renderer says so from its waiter thread, which wakes the task).
//! - Every frame is applied, in order: a half or slot is behind the
//!   texture by exactly what its message lists, so none may be skipped. A
//!   view whose window is not known yet (made, not drawn) keeps only its
//!   newest frame and gives the older back; each half and slot holds a
//!   whole picture, so a new texture is always filled whole.
//! - Slots are imported per view and window, from the fds kept here (the
//!   reader's `slot`): a page drawn in another window imports them again
//!   there, and so after a lost device. Nothing here takes one window for
//!   granted.
//! - A page may change windows (a panel moved to a window of its own): the
//!   texture is the old window's renderer's, so it goes, and the host is
//!   asked for a whole frame (`Repaint`) for the new one. A texture lost
//!   with the device is made again the same way; the app's device lost
//!   twice within a minute ends the GPU path for this host (readback: 3.8).
//! - The GPU path's check (3.6) runs here too, in the window that told its
//!   GPU (`set_gpu_window`): the check's slot imported, copied into a small
//!   texture, read back once and compared, the answer to the host.
//! - A screenshot without Chromium's picture reads the texture back
//!   (`read`), at the next `take`.

use crate::gpu::SlotDesc;
use crate::ipc::{self, Cmd};
use crate::shm::Segment;
use gpui::{point, size, AnyWindowHandle, App, Bounds, DevicePixels, EntityId, GpuIdentity, PageFormat, PageSlot, PageSlotDesc, PageSlotHandle, PageTexture, Window};
use std::{cell::RefCell, collections::HashMap, sync::{Arc, Mutex}, time::{Duration, Instant}};

/// One `Paint`, checked (ipc.rs `check_paint`), with its segment.
pub(crate) struct Frame {
    /// The link it came on (client.rs's epoch): an older link's is dropped.
    pub link: u32,
    pub id: u64,
    pub epoch: u32,
    pub half: u32,
    pub w: u32,
    pub h: u32,
    pub rects: Vec<[u32; 4]>,
    pub seg: Arc<Segment>,
}

impl Frame {
    fn bytes(&self) -> &[u8] {
        let (at, len) = ipc::frame_at(self.w, self.h, self.half);
        &self.seg.bytes()[at..at + len]
    }
}

/// One GPU `Frame`, checked against its slot (gpu.rs `check_frame`).
pub(crate) struct GpuFrame {
    pub link: u32,
    pub id: u64,
    pub epoch: u32,
    pub slot: u32,
    pub w: u32,
    pub h: u32,
    pub rect: [u32; 4],
}

pub(crate) enum Arrived { Cpu(Frame), Gpu(GpuFrame) }

impl Arrived {
    fn id(&self) -> u64 { match self { Arrived::Cpu(f) => f.id, Arrived::Gpu(f) => f.id } }
    fn link(&self) -> u32 { match self { Arrived::Cpu(f) => f.link, Arrived::Gpu(f) => f.link } }
}

/// A slot's fd as the reader kept it, with what it is.
pub(crate) struct SlotFd { pub desc: SlotDesc, pub fd: PageSlotHandle }

/// The check's slot (3.6), with CEF's version.
pub(crate) struct Probe { pub link: u32, pub desc: SlotDesc, pub fd: PageSlotHandle, pub cef: String }

/// A copy of a slot's handle for the renderer (which keeps what it is given).
/// (An fd duplicated on Linux, an NT handle on Windows, the IOSurface retained once more on
/// macOS: each `try_clone`.)
fn dup(h: &PageSlotHandle) -> Result<PageSlotHandle, String> {
    #[cfg(any(unix, windows))]
    { h.try_clone().map_err(|e| format!("the slot's handle: {e}")) }
    #[cfg(not(any(unix, windows)))]
    { Ok(*h) }
}

/// What `Hello` names as the port the slots' surfaces come by (macOS's mach service, 3.4);
/// empty elsewhere, where they come with their messages.
pub(crate) fn slot_port() -> String {
    #[cfg(target_os = "macos")]
    { crate::mach::service() }
    #[cfg(not(target_os = "macos"))]
    { String::new() }
}

static WAITING: Mutex<Vec<Arrived>> = Mutex::new(Vec::new());
/// GPU copies the renderer has finished: (link, view, epoch, slot) to give back.
static DONE: Mutex<Vec<(u32, u64, u32, u32)>> = Mutex::new(Vec::new());
static PROBE: Mutex<Option<Probe>> = Mutex::new(None);
/// Each view's slots of its newest set (the reader's): (epoch, the three).
type SlotSets = HashMap<u64, (u32, Vec<Option<Arc<SlotFd>>>)>;
static SLOTS: Mutex<Option<SlotSets>> = Mutex::new(None);
/// The window the check runs in, and the GPU it draws with (the last one known).
static GPU: Mutex<Option<(AnyWindowHandle, GpuIdentity)>> = Mutex::new(None);

static WAKER: crate::hops::Waker = crate::hops::Waker::new();

/// Who takes the frames on the UI thread (desktop page_wake.rs: once, at
/// start, before any page): called from the reader thread, cheap, never
/// blocking. A wake that came before it is given as it is set.
pub fn set_waker(f: impl Fn() + Send + Sync + 'static) { WAKER.set(f); }

fn wake() { WAKER.wake(); }

/// The frames' waker (hops.rs counts its calls).
pub(crate) fn waker() -> &'static crate::hops::Waker { &WAKER }

/// A window is open (desktop's init_window): the GPU it draws with is the
/// one the host follows (3.5), and the check runs in it. None from its
/// renderer: the CPU path.
pub fn set_gpu_window(window: &Window) {
    match window.page_gpu() {
        Some(g) => *GPU.lock().unwrap() = Some((window.window_handle(), g)),
        None => { GPU.lock().unwrap().take(); }
    }
}

/// The GPU for the host's `Hello` (the last window's that told it).
pub(crate) fn gpu() -> Option<GpuIdentity> { GPU.lock().unwrap().as_ref().map(|g| g.1.clone()) }

/// The reader thread: a checked frame for the UI thread.
pub(crate) fn arrived(f: Frame) { WAITING.lock().unwrap().push(Arrived::Cpu(f)); wake(); }

/// The reader thread: a checked GPU frame for the UI thread.
pub(crate) fn arrived_gpu(f: GpuFrame) { WAITING.lock().unwrap().push(Arrived::Gpu(f)); wake(); }

/// The reader thread: the check's slot.
pub(crate) fn probe(p: Probe) { *PROBE.lock().unwrap() = Some(p); wake(); }

/// The reader thread: slot `slot` of view `id`'s set `epoch` (a newer set
/// replaces the older; its imports go at the next frame).
pub(crate) fn slot(id: u64, epoch: u32, slot: u32, s: SlotFd) {
    let mut all = SLOTS.lock().unwrap();
    let e = all.get_or_insert_with(HashMap::new).entry(id).or_insert((epoch, vec![None, None, None]));
    if e.0 != epoch { *e = (epoch, vec![None, None, None]); }
    if let Some(x) = e.1.get_mut(slot as usize) { *x = Some(Arc::new(s)); }
}

/// The reader thread: view `id`'s set `epoch` is gone (the host let it go).
pub(crate) fn unslot(id: u64, epoch: u32) {
    if let Some(all) = SLOTS.lock().unwrap().as_mut() { if all.get(&id).is_some_and(|e| e.0 == epoch) { all.remove(&id); } }
}

/// The reader thread: the size of slot `slot` of view `id`'s set `epoch`,
/// for checking its frames. None: no such slot (an older set's frame).
pub(crate) fn slot_size(id: u64, epoch: u32, slot: u32) -> Option<(u32, u32)> {
    slot_fd(id, epoch, slot).map(|s| (s.desc.w, s.desc.h))
}

fn slot_fd(id: u64, epoch: u32, slot: u32) -> Option<Arc<SlotFd>> {
    SLOTS.lock().unwrap().as_ref()?.get(&id).filter(|e| e.0 == epoch)?.1.get(slot as usize)?.clone()
}

/// The slots of one view imported in one window, for one set.
struct Imports { window: AnyWindowHandle, epoch: u32, slots: Vec<Option<PageSlot>> }

#[derive(Default)]
struct Surface {
    /// The window it was last drawn in, and the view that drew it (notified on a new frame).
    window: Option<AnyWindowHandle>,
    view: Option<EntityId>,
    texture: Option<PageTexture>,
    /// The newest frame while no window is known (its half or slot is still ours).
    held: Option<Arrived>,
    imports: Option<Imports>,
    /// The set whose import failed and was told to the host (once a set).
    failed: Option<u32>,
    /// Frames taken for this view, either path (the driver's `drawn`, beside
    /// the owner's own count: the two part only if a frame reached no owner).
    taken: u64,
}

type Read = Box<dyn FnOnce(Option<(Vec<u8>, u32, u32)>)>;

/// The app's side of the GPU path, for the driver's `browserHost.gpu.app`.
#[derive(Default)]
struct Counts { frames: u64, imports: u64, import_failed: u64, lost: u64, error: String, check: String, losses: Vec<Instant> }

thread_local! {
    static SURFACES: RefCell<HashMap<u64, Surface>> = RefCell::new(HashMap::new());
    static READS: RefCell<Vec<(u64, Read)>> = RefCell::new(Vec::new());
    /// Imports let go in a window other than the one at hand (dropped at the next `take`).
    static STALE: RefCell<Vec<(AnyWindowHandle, PageSlot)>> = const { RefCell::new(Vec::new()) };
    static COUNTS: RefCell<Counts> = RefCell::new(Counts::default());
    /// CRUNDI_TEST_GPU_FAIL=lost: a loss to act out at the next draw.
    static ACT_LOST: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}

fn counts<R>(f: impl FnOnce(&mut Counts) -> R) -> R { COUNTS.with(|c| f(&mut c.borrow_mut())) }

/// Where the test driver makes the app's side fail (CRUNDI_TEST_GPU_FAIL,
/// only with the driver on): `check`, `crash`, `import`, `lost` (slots/mod.rs
/// in the host has the others).
pub(crate) fn test_fail() -> &'static str {
    static F: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    F.get_or_init(|| if std::env::var_os("CRUNDI_TEST_PORT").is_some() { std::env::var("CRUNDI_TEST_GPU_FAIL").unwrap_or_default() } else { String::new() })
}

fn release(link: u32, id: u64, epoch: u32, slot: u32) {
    if link == crate::client::link() { crate::client::send_to(id, Cmd::Release { id, epoch, slot }); }
}

fn release_arrived(a: &Arrived) {
    match a { Arrived::Cpu(f) => release(f.link, f.id, f.epoch, f.half), Arrived::Gpu(f) => release(f.link, f.id, f.epoch, f.slot) }
}

/// In `here` if it is that window (one being updated cannot be reached
/// through `cx`), else through `cx`. None: the window is gone.
fn in_window<R>(h: AnyWindowHandle, here: &mut Option<&mut Window>, cx: &mut App, f: impl FnOnce(&mut Window) -> R) -> Option<R> {
    match here {
        Some(w) if w.window_handle() == h => Some(f(w)),
        _ => h.update(cx, |_, w, _| f(w)).ok(),
    }
}

/// The UI thread: the slots the GPU is done with given back, the check if
/// one came, every waiting frame into its view's texture (`here`: the
/// window this runs in, if any), then the screenshots asked for. The views
/// whose picture changed are notified, and their owners told (engine
/// `on_frame`, frames `on_frame`: a first frame ends the waiting state).
pub fn take(mut here: Option<&mut Window>, cx: &mut App) {
    let done = std::mem::take(&mut *DONE.lock().unwrap());
    for (link, id, epoch, slot) in done { release(link, id, epoch, slot); }
    for (h, s) in STALE.with(|s| std::mem::take(&mut *s.borrow_mut())) { let _ = in_window(h, &mut here, cx, |w| w.drop_page_slot(s)); }
    let probe = PROBE.lock().unwrap().take();
    if let Some(p) = probe { check(p, &mut here, cx); }
    let all = std::mem::take(&mut *WAITING.lock().unwrap());
    let link = crate::client::link();
    let mut changed: Vec<u64> = Vec::new();
    for f in all {
        let id = f.id();
        // A closed view's or an older host's: nothing to give back.
        if f.link() != link || !crate::client::has(id) { stray(id, "the host does not hold it for the app now"); continue; }
        let win = SURFACES.with(|s| { let mut s = s.borrow_mut(); let e = s.entry(id).or_default(); e.taken += 1; e.window });
        match win {
            // Not drawn anywhere yet: the newest is kept (its half or slot stays ours), the older given back.
            None => {
                let old = SURFACES.with(|s| s.borrow_mut().get_mut(&id).and_then(|s| s.held.replace(f)));
                if let Some(o) = old { release_arrived(&o); }
            }
            Some(h) => {
                let ok = in_window(h, &mut here, cx, |w| put(id, f, w)).unwrap_or(false);
                if !ok { SURFACES.with(|s| if let Some(s) = s.borrow_mut().get_mut(&id) { s.texture = None; }); }
            }
        }
        if !changed.contains(&id) { changed.push(id); }
    }
    for id in changed {
        crate::client::painted(id);
        if let Some(v) = SURFACES.with(|s| s.borrow().get(&id).and_then(|s| s.view)) { cx.notify(v); }
    }
    for (id, done) in READS.with(|r| std::mem::take(&mut *r.borrow_mut())) {
        let got = SURFACES.with(|s| s.borrow().get(&id).and_then(|s| Some((s.window?, s.texture.clone()?))));
        let px = got.and_then(|(h, t)| {
            let sz = t.size();
            in_window(h, &mut here, cx, |w| w.read_page_texture(&t)).flatten().map(|b| (b, sz.width.0 as u32, sz.height.0 as u32))
        });
        done(px);
    }
}

/// One frame of either path into view `id`'s texture in `window`; its half
/// or slot given back (a slot once the GPU is done with it).
fn put(id: u64, f: Arrived, window: &mut Window) -> bool {
    match f {
        Arrived::Cpu(f) => { let ok = apply(id, &f, window); release(f.link, f.id, f.epoch, f.half); ok }
        Arrived::Gpu(f) => apply_gpu(id, f, window),
    }
}

/// The texture view `id` keeps if it is `sz`, of `window` and live; else None.
fn kept(id: u64, sz: gpui::Size<DevicePixels>, window: &Window) -> Option<PageTexture> {
    let wid = window.window_handle().window_id();
    SURFACES.with(|s| s.borrow().get(&id).and_then(|s| s.texture.clone())).filter(|t| t.size() == sz && t.window() == wid && t.is_live())
}

/// One frame into view `id`'s texture in `window`: a new texture (none, a
/// new size, another window's) is filled whole, else only the frame's
/// rectangles are written.
fn apply(id: u64, f: &Frame, window: &mut Window) -> bool {
    let sz = size(DevicePixels(f.w as i32), DevicePixels(f.h as i32));
    // (A texture made in an RGBA slot's order is not one the CPU path's BGRA writes fit.)
    let keep = kept(id, sz, window).filter(|t| t.format() != Some(PageFormat::Rgba));
    let fresh = keep.is_none();
    let Some(t) = keep.or_else(|| window.new_page_texture(sz)) else { return false };
    let stride = f.w as usize * 4;
    let bytes = f.bytes();
    let whole = vec![[0, 0, f.w, f.h]];
    let rects = if fresh { &whole } else { &f.rects };
    let mut ok = true;
    for r in rects {
        let b = Bounds::new(point(DevicePixels(r[0] as i32), DevicePixels(r[1] as i32)), size(DevicePixels(r[2] as i32), DevicePixels(r[3] as i32)));
        ok &= window.write_page_texture(&t, b, stride, bytes, PageFormat::Bgra);
    }
    SURFACES.with(|s| if let Some(s) = s.borrow_mut().get_mut(&id) { s.texture = ok.then_some(t); });
    ok
}

fn page_format(d: &SlotDesc) -> PageFormat { if d.bgra() { PageFormat::Bgra } else { PageFormat::Rgba } }

fn slot_desc(d: &SlotDesc) -> PageSlotDesc {
    PageSlotDesc { width: d.w, height: d.h, format: page_format(d), stride: d.stride, offset: d.offset, modifier: d.modifier }
}

/// Slot `slot` of view `id`'s set `epoch`, imported in `window` (from the
/// fd kept: a dup of it goes to the renderer). Err: it was refused.
fn imported(id: u64, epoch: u32, slot: u32, fd: &SlotFd, window: &mut Window) -> Result<PageSlot, String> {
    let h = window.window_handle();
    // The imports of another window or set go (the other window's at the next take).
    let have = SURFACES.with(|s| {
        let mut s = s.borrow_mut();
        let sf = s.get_mut(&id)?;
        if sf.imports.as_ref().is_some_and(|i| i.window != h || i.epoch != epoch) {
            let old = sf.imports.take().expect("checked");
            for p in old.slots.into_iter().flatten() {
                if old.window == h { window.drop_page_slot(p); } else { STALE.with(|st| st.borrow_mut().push((old.window, p))); }
            }
        }
        sf.imports.get_or_insert_with(|| Imports { window: h, epoch, slots: vec![None, None, None] }).slots.get(slot as usize).copied().flatten()
    });
    if let Some(p) = have.filter(|p| window.page_slot_live(*p)) { return Ok(p); }
    if test_fail() == "import" { return Err("refused for the test (CRUNDI_TEST_GPU_FAIL=import)".into()); }
    let p = match window.import_page_slot(&slot_desc(&fd.desc), dup(&fd.fd)?) {
        Ok(Some(p)) => p,
        Ok(None) => return Err("this window's renderer cannot import slots".into()),
        Err(e) => return Err(format!("{e:#}")),
    };
    counts(|c| c.imports += 1);
    SURFACES.with(|s| if let Some(i) = s.borrow_mut().get_mut(&id).and_then(|sf| sf.imports.as_mut()) { if let Some(x) = i.slots.get_mut(slot as usize) { *x = Some(p); } });
    Ok(p)
}

/// One GPU frame into view `id`'s texture in `window`: its slot imported if
/// it is not yet, then a GPU copy of what the texture is behind by (all of
/// it into a new texture). The slot goes back when the GPU is done.
fn apply_gpu(id: u64, f: GpuFrame, window: &mut Window) -> bool {
    let (link, epoch, slot) = (f.link, f.epoch, f.slot);
    let Some(fd) = slot_fd(id, epoch, slot) else {
        // An older set's: given back, not drawn.
        release(link, id, epoch, slot);
        return SURFACES.with(|s| s.borrow().get(&id).is_some_and(|s| s.texture.is_some()));
    };
    let p = match imported(id, epoch, slot, &fd, window) {
        Ok(p) => p,
        Err(e) => {
            release(link, id, epoch, slot);
            let first = SURFACES.with(|s| s.borrow_mut().get_mut(&id).map(|sf| sf.failed.replace(epoch) != Some(epoch)).unwrap_or(false));
            if first {
                eprintln!("[browser] view {id}: a slot was not taken: {e}");
                counts(|c| { c.import_failed += 1; c.error = e.clone(); });
                crate::client::send_to(id, Cmd::SlotFailed { id, epoch, slot, why: e });
            }
            return false;
        }
    };
    let format = page_format(&fd.desc);
    let sz = size(DevicePixels(f.w as i32), DevicePixels(f.h as i32));
    let keep = kept(id, sz, window).filter(|t| t.format() == Some(format));
    let fresh = keep.is_none();
    let Some(t) = keep.or_else(|| window.new_page_texture_as(sz, format)) else { release(link, id, epoch, slot); return false };
    let r = if fresh { [0, 0, f.w, f.h] } else { f.rect };
    let b = Bounds::new(point(DevicePixels(r[0] as i32), DevicePixels(r[1] as i32)), size(DevicePixels(r[2] as i32), DevicePixels(r[3] as i32)));
    let copied = window.copy_page_slot(&t, p, b, Box::new(move |_| { DONE.lock().unwrap().push((link, id, epoch, slot)); wake(); }));
    if !copied {
        release(link, id, epoch, slot);
        counts(|c| c.error = "a slot's copy was refused".into());
        return false;
    }
    let n = counts(|c| { c.frames += 1; c.frames });
    // The key page's mark (measure.rs), where the slot is taken: its strip read back.
    if crate::measure::on() {
        let (pw, ph) = (f.w.min(18 * 16 * 3), f.h.min(48));
        let part = Bounds::new(point(DevicePixels(0), DevicePixels(0)), size(DevicePixels(pw as i32), DevicePixels(ph as i32)));
        if let Some(px) = window.read_page_texture_part(&t, part) { crate::measure::frame(&px, pw, ph); }
    }
    if test_fail() == "lost" && (n == 10 || n == 20) { ACT_LOST.with(|l| l.set(true)); }
    SURFACES.with(|s| if let Some(s) = s.borrow_mut().get_mut(&id) { s.texture = Some(t); });
    true
}

/// The check (3.6): the host's slot of the check's picture imported in the
/// window that told its GPU, copied into a small texture, read back and
/// compared byte for byte; the answer (`Frames`) to the host.
fn check(p: Probe, here: &mut Option<&mut Window>, cx: &mut App) {
    let Probe { link, desc, fd, cef } = p;
    let answer = (|| -> Result<(), String> {
        let (h, g) = GPU.lock().unwrap().clone().ok_or("no window's GPU is known")?;
        crate::client::gpu_check_start(&g.driver, &cef)?;
        if test_fail() == "crash" {
            eprintln!("[browser] ending during the GPU check, for the test (CRUNDI_TEST_GPU_FAIL=crash)");
            std::process::abort();
        }
        let side = desc.w;
        if side != crate::gpu::PROBE_SIDE || desc.h != side || !desc.bgra() { return Err(format!("a check slot of {}x{} {}", desc.w, desc.h, desc.format)); }
        crate::gpu::check_slot(&desc, crate::client::buffer_size(&fd), &g.modifiers)?;
        let read = in_window(h, here, cx, |w| -> Result<Vec<u8>, String> {
            let slot = w.import_page_slot(&slot_desc(&desc), fd).map_err(|e| format!("the check's slot was not imported: {e:#}"))?.ok_or("this window's renderer cannot import slots")?;
            let sz = size(DevicePixels(side as i32), DevicePixels(side as i32));
            let out = (|| {
                let t = w.new_page_texture_as(sz, PageFormat::Bgra).ok_or("no texture for the check")?;
                let all = Bounds::new(point(DevicePixels(0), DevicePixels(0)), sz);
                if !w.copy_page_slot(&t, slot, all, Box::new(|_| {})) { return Err("the check's copy was refused".to_string()); }
                // The readback comes after the copy on the same queue, and waits for both.
                w.read_page_texture(&t).ok_or_else(|| "the check's picture was not read back".to_string())
            })();
            w.drop_page_slot(slot);
            out
        }).ok_or("the check's window is gone")??;
        let mut want = crate::gpu::probe_pixels(side, side);
        if test_fail() == "check" { want[4 * 33] ^= 0xff; }
        if read.len() != want.len() { return Err(format!("the check's picture came back as {} bytes", read.len())); }
        if let Some(i) = read.iter().zip(want.iter()).position(|(a, b)| a != b) {
            let px = i / 4;
            return Err(format!("the check's picture came back wrong at {},{} ({:?} for {:?}){}", px % side as usize, px / side as usize,
                &read[px * 4..px * 4 + 4], &want[px * 4..px * 4 + 4], if test_fail() == "check" { " (CRUNDI_TEST_GPU_FAIL=check)" } else { "" }));
        }
        Ok(())
    })();
    crate::client::gpu_check_end(answer.is_ok());
    let (shared, why) = match answer { Ok(()) => (true, String::new()), Err(e) => (false, format!("the GPU check failed: {e}")) };
    counts(|c| c.check = if shared { "passed".into() } else { why.clone() });
    eprintln!("[browser] {}", if shared { "the GPU check passed" } else { &why });
    crate::client::send_link(link, Cmd::Frames { shared, why });
}

/// View `id` is drawn in `window` now (called from the render of the view
/// that draws it, which a new frame notifies): its texture, when it is that
/// window's. The first window it is drawn in takes the frame held for it;
/// another window, or a texture lost with the device, means a new texture
/// there and a whole frame asked for.
pub fn texture(id: u64, window: &mut Window) -> Option<PageTexture> {
    let h = window.window_handle();
    let drawer = window.current_view();
    let (moved, lost, held) = SURFACES.with(|s| {
        let mut s = s.borrow_mut();
        let sf = s.entry(id).or_default();
        sf.view = Some(drawer);
        // Lost with the device (or acted out for the test): its imports went too.
        let acted = sf.texture.is_some() && ACT_LOST.with(|l| l.replace(false));
        let lost = sf.window == Some(h) && (acted || sf.texture.as_ref().is_some_and(|t| !t.is_live()));
        if lost {
            sf.texture = None;
            if let Some(i) = sf.imports.take() { for p in i.slots.into_iter().flatten() { window.drop_page_slot(p); } }
            return (false, true, None);
        }
        if sf.window == Some(h) { return (false, false, None); }
        let moved = sf.window.is_some();
        sf.window = Some(h);
        sf.texture = None;
        (moved, false, sf.held.take())
    });
    if lost { device_lost(id); }
    if let Some(f) = held {
        // Valid only for the link and view it came on.
        if f.link() == crate::client::link() && crate::client::has(id) { put(id, f, window); }
    } else if moved || lost {
        crate::client::send_to(id, Cmd::Repaint { id });
    }
    SURFACES.with(|s| s.borrow().get(&id).and_then(|s| s.texture.clone())).filter(|t| t.window() == h.window_id())
}

/// The app's device was lost (3.8): counted; a second loss within a minute
/// ends the GPU path for this host (it reads frames back from then on).
fn device_lost(id: u64) {
    let twice = counts(|c| {
        c.lost += 1;
        let now = Instant::now();
        c.losses.retain(|t| now.duration_since(*t) < Duration::from_secs(60));
        c.losses.push(now);
        c.losses.len() >= 2
    });
    eprintln!("[browser] view {id}: its page texture was lost with the GPU device: made again");
    if twice { crate::client::gpu_give_up("the app's GPU device was lost twice within a minute"); }
}

/// The texture view `id` has now, in whichever window (no window change).
/// Frames taken for view `id` (either path), for the driver.
pub fn taken(id: u64) -> u64 { SURFACES.with(|s| s.borrow().get(&id).map(|s| s.taken).unwrap_or(0)) }

/// A frame that reaches no owner's count, said once a view (the Windows
/// VM's drawer tab drawn with a count of 0, 24 Dec: which way it went).
pub(crate) fn stray(id: u64, why: &str) {
    thread_local! { static SAID: RefCell<std::collections::HashSet<u64>> = RefCell::new(std::collections::HashSet::new()); }
    if SAID.with(|s| s.borrow_mut().insert(id)) { eprintln!("[browser] a frame of view {id} not counted: {why}"); }
}

pub fn current(id: u64) -> Option<PageTexture> { SURFACES.with(|s| s.borrow().get(&id).and_then(|s| s.texture.clone())) }

/// View `id` went (closed, or its host): its texture and what it held.
pub(crate) fn forget(id: u64) {
    // A held frame's half needs no release: the view is gone on both sides.
    if let Some(sf) = SURFACES.with(|s| s.borrow_mut().remove(&id)) {
        if let Some(i) = sf.imports { for p in i.slots.into_iter().flatten() { STALE.with(|st| st.borrow_mut().push((i.window, p))); } }
    }
    if let Some(all) = SLOTS.lock().unwrap().as_mut() { all.remove(&id); }
}

/// Every view (the host went).
pub(crate) fn forget_all() {
    let ids: Vec<u64> = SURFACES.with(|s| s.borrow().keys().copied().collect());
    for id in ids { forget(id); }
    SLOTS.lock().unwrap().take();
    DONE.lock().unwrap().clear();
}

/// View `id`'s picture read back (BGRA, width, height), at the next `take`
/// (None: no texture, or the renderer cannot read one).
pub(crate) fn read(id: u64, done: Read) {
    READS.with(|r| r.borrow_mut().push((id, done)));
    wake();
}

/// The app's side of the GPU path, for the driver.
pub(crate) fn props() -> serde_json::Value {
    let gpu = gpu();
    counts(|c| serde_json::json!({
        "gpu": gpu.map(|g| serde_json::json!({ "node": g.render_node, "driver": g.driver, "modifiers": g.modifiers.len() })),
        "frames": c.frames, "imports": c.imports, "importFailed": c.import_failed, "lost": c.lost, "check": c.check, "error": c.error,
    }))
}

/// The page texture's picture at points of it (fractions of its size), as
/// [r, g, b] each, with its size: the driver's "picture is right" check
/// (7.1), read back from the texture the view draws now (in `window`).
pub fn colors_at(id: u64, window: &Window, at: &[(f32, f32)]) -> Option<serde_json::Value> {
    let t = current(id)?;
    let px = window.read_page_texture(&t)?;
    let (w, h) = (t.size().width.0 as usize, t.size().height.0 as usize);
    let pts: Vec<serde_json::Value> = at.iter().map(|&(fx, fy)| {
        let (x, y) = (((fx * w as f32) as usize).min(w.saturating_sub(1)), ((fy * h as f32) as usize).min(h.saturating_sub(1)));
        let i = (y * w + x) * 4;
        serde_json::json!([px[i + 2], px[i + 1], px[i]])
    }).collect();
    Some(serde_json::json!({ "w": w, "h": h, "at": pts, "format": format!("{:?}", t.format()) }))
}
