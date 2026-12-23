//! A page's picture on the app's side (redesign-8-gpu.md sections 2 and 4):
//! one page texture per view, in the renderer of the window the view is
//! drawn in, written in place from the frame segment's halves.
//!
//! - The reader thread (client.rs) checks each `Paint` and puts it here
//!   (`arrived`); the UI thread takes them (`take`, with the window it is
//!   in and the app), writes the changed rectangles of each into its
//!   view's texture, and gives the half back (`Release`) at once: the
//!   renderer has its own copy by then.
//! - Every frame is applied, in order: a half is behind the texture by
//!   exactly what its `Paint` lists, so none may be skipped. A view whose
//!   window is not known yet (made, not drawn) keeps only its newest frame
//!   and gives the older back; each half holds a whole picture, so a new
//!   texture is always filled whole.
//! - A page may change windows (a panel moved to a window of its own): the
//!   texture is the old window's renderer's, so it goes, and the host is
//!   asked for a whole frame (`Repaint`) for the new one. Nothing here takes
//!   one window for granted.
//! - A screenshot without Chromium's picture reads the texture back
//!   (`read`), at the next `take`.

use crate::ipc::{self, Cmd};
use crate::shm::Segment;
use gpui::{point, size, AnyWindowHandle, App, Bounds, DevicePixels, PageFormat, PageTexture, Window};
use std::{cell::RefCell, collections::HashMap, sync::{Arc, Mutex}};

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

static WAITING: Mutex<Vec<Frame>> = Mutex::new(Vec::new());

type Waker = Box<dyn Fn() + Send + Sync>;
static WAKER: std::sync::OnceLock<Waker> = std::sync::OnceLock::new();

/// Who takes the frames on the UI thread (once, at start). Until it is set,
/// the pump does (`crate::wake`).
pub fn set_waker(f: impl Fn() + Send + Sync + 'static) { let _ = WAKER.set(Box::new(f)); }

/// The reader thread: a checked frame for the UI thread.
pub(crate) fn arrived(f: Frame) {
    WAITING.lock().unwrap().push(f);
    match WAKER.get() { Some(w) => w(), None => crate::wake() }
}

/// Frames waiting (the driver's "why a pump ran").
pub(crate) fn waiting() -> usize { WAITING.lock().unwrap().len() }

#[derive(Default)]
struct Surface {
    /// The window it was last drawn in.
    window: Option<AnyWindowHandle>,
    texture: Option<PageTexture>,
    /// The newest frame while no window is known (its half is still ours).
    held: Option<Frame>,
}

type Read = Box<dyn FnOnce(Option<(Vec<u8>, u32, u32)>)>;

thread_local! {
    static SURFACES: RefCell<HashMap<u64, Surface>> = RefCell::new(HashMap::new());
    static READS: RefCell<Vec<(u64, Read)>> = RefCell::new(Vec::new());
}

fn release(f: &Frame) {
    crate::client::send_to(f.id, Cmd::Release { id: f.id, epoch: f.epoch, slot: f.half });
}

/// The UI thread: every waiting frame into its view's texture (`window` is
/// the one this runs in; another window is reached through `cx`), then the
/// screenshots asked for. The views whose picture changed are told
/// (engine `on_frame`, frames `on_frame`).
pub fn take(window: &mut Window, cx: &mut App) {
    let all = std::mem::take(&mut *WAITING.lock().unwrap());
    let link = crate::client::link();
    let mut changed: Vec<u64> = Vec::new();
    for f in all {
        let id = f.id;
        // A closed view's or an older host's: nothing to give back.
        if f.link != link || !crate::client::has(id) { continue; }
        let win = SURFACES.with(|s| s.borrow_mut().entry(id).or_default().window);
        match win {
            // Not drawn anywhere yet: the newest is kept (its half stays ours), the older given back.
            None => {
                let old = SURFACES.with(|s| s.borrow_mut().get_mut(&id).and_then(|s| s.held.replace(f)));
                if let Some(o) = old { release(&o); }
            }
            Some(h) => {
                let ok = if h == window.window_handle() { apply(id, &f, window) } else { h.update(cx, |_, w, _| apply(id, &f, w)).unwrap_or(false) };
                release(&f);
                if !ok { SURFACES.with(|s| if let Some(s) = s.borrow_mut().get_mut(&id) { s.texture = None; }); }
            }
        }
        if !changed.contains(&id) { changed.push(id); }
    }
    for id in changed { crate::client::painted(id); }
    for (id, done) in READS.with(|r| std::mem::take(&mut *r.borrow_mut())) {
        let got = SURFACES.with(|s| s.borrow().get(&id).and_then(|s| Some((s.window?, s.texture.clone()?))));
        let px = got.and_then(|(h, t)| {
            let sz = t.size();
            let read = |w: &mut Window| w.read_page_texture(&t);
            let b = if h == window.window_handle() { read(window) } else { h.update(cx, |_, w, _| read(w)).ok().flatten() };
            b.map(|b| (b, sz.width.0 as u32, sz.height.0 as u32))
        });
        done(px);
    }
}

/// One frame into view `id`'s texture in `window`: a new texture (none, a
/// new size, another window's) is filled whole, else only the frame's
/// rectangles are written.
fn apply(id: u64, f: &Frame, window: &mut Window) -> bool {
    let sz = size(DevicePixels(f.w as i32), DevicePixels(f.h as i32));
    let wid = window.window_handle().window_id();
    let have = SURFACES.with(|s| s.borrow().get(&id).and_then(|s| s.texture.clone()));
    let keep = have.filter(|t| t.size() == sz && t.window() == wid && t.is_live());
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

/// View `id` is drawn in `window` now: its texture, when it is that
/// window's. The first window it is drawn in takes the frame held for it;
/// another window means a new texture there and a whole frame asked for.
pub fn texture(id: u64, window: &mut Window) -> Option<PageTexture> {
    let h = window.window_handle();
    let (moved, held) = SURFACES.with(|s| {
        let mut s = s.borrow_mut();
        let sf = s.entry(id).or_default();
        if sf.window == Some(h) { return (false, None); }
        let moved = sf.window.is_some();
        sf.window = Some(h);
        sf.texture = None;
        (moved, sf.held.take())
    });
    if let Some(f) = held {
        // Valid only for the link and view it came on.
        if f.link == crate::client::link() && crate::client::has(f.id) {
            apply(id, &f, window);
            release(&f);
        }
    } else if moved {
        crate::client::send_to(id, Cmd::Repaint { id });
    }
    SURFACES.with(|s| s.borrow().get(&id).and_then(|s| s.texture.clone())).filter(|t| t.window() == h.window_id())
}

/// The texture view `id` has now, in whichever window (no window change).
pub fn current(id: u64) -> Option<PageTexture> { SURFACES.with(|s| s.borrow().get(&id).and_then(|s| s.texture.clone())) }

/// View `id` went (closed, or its host): its texture and what it held.
pub(crate) fn forget(id: u64) {
    // A held frame's half needs no release: the view is gone on both sides.
    SURFACES.with(|s| s.borrow_mut().remove(&id));
}

/// Every view (the host went).
pub(crate) fn forget_all() { SURFACES.with(|s| s.borrow_mut().clear()); }

/// View `id`'s picture read back (BGRA, width, height), at the next `take`
/// (None: no texture, or the renderer cannot read one).
pub(crate) fn read(id: u64, done: Read) {
    READS.with(|r| r.borrow_mut().push((id, done)));
    match WAKER.get() { Some(w) => w(), None => crate::wake() }
}
