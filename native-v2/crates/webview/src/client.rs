//! The app's side of the browser host (host/, proc.rs): starting it when a
//! view is first needed, the link's two threads, the views it holds (each
//! an engine panel or a frame), and stopping it.
//!
//! - Lazy: no host at launch. `open_view` starts it, off the main thread
//!   (the process's start can take seconds on a cold disk or under a virus
//!   scan, and the window must keep answering); commands sent before it is
//!   up wait in the link (it reads them once CEF has started).
//! - Idle: with no view for `idle_grace()` (CRUNDI_BROWSER_IDLE_SECS,
//!   default 60) and nothing keeping it (the drawer open: `set_keep_alive`),
//!   it is asked to stop, and killed if it hasn't within 3 s.
//! - Crashed: when the link closes and nobody asked, every view is told
//!   (engine `host_gone`, frames `host_gone`: "This page crashed" with
//!   Reload), and the next view starts a new host.
//! - Its PID is in the config folder while it runs; a crashed run's host is
//!   reaped at the next start (proc.rs `reap_stale`).
//!
//! Threads: the reader maps each view's frame segment (two halves), checks
//! each `Paint` and hands it to page.rs, whose UI-thread part writes the
//! changed rectangles straight from the segment into the view's page
//! texture and gives the half back (`Release`); on the GPU path it keeps
//! each view's slots (`Slot`: an fd on Linux, an NT handle the host
//! duplicated into this process on Windows, an IOSurface that came by the
//! mach port on macOS, `slot_handle`), checks each `Frame` against its
//! slot and hands it to page.rs too, which copies it on the GPU. Every
//! other event is queued, and the app's pump (main thread) hands them to
//! their views.
//!
//! The GPU path's decisions on the app's side (redesign-8-gpu.md 3.6):
//! `Hello` names the window's GPU only when CRUNDI_BROWSER_GPU wants it and
//! nothing ruled it out this run (the host died twice within 10 minutes off
//! the CPU path, or a host fell back to the readback); the check's crash
//! guard is browser-gpu.json in the config folder ("trying" before the
//! check, "passed" after, with the driver and CEF's version).

use crate::ipc::{self, Cmd, Ev, Fd};
use crate::shm::Segment;
use serde_json::{json, Value};
use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, VecDeque},
    path::PathBuf,
    process::Child,
    sync::{atomic::{AtomicU64, Ordering}, mpsc, Arc, Mutex},
    time::{Duration, Instant},
};

/// Who a view belongs to.
#[derive(Clone, Debug)]
pub enum Owner { Panel(usize), Frame(String) }

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum State { Off, Starting, Up, Stopping }

/// What the reader hands the main thread, with the link's generation.
enum In { Ev(u32, Ev), Gone(u32), Started(u32, Child), NotStarted(u32, String) }

static INBOX: Mutex<Vec<In>> = Mutex::new(Vec::new());
/// Frames the app took from the host (every view, every host this run).
static FRAMES: AtomicU64 = AtomicU64::new(0);

struct Client {
    state: State,
    epoch: u32,
    child: Option<Child>,
    pid: u32,
    out: Option<mpsc::Sender<Vec<u8>>>,
    owners: HashMap<u64, Owner>,
    next: u64,
    idle_since: Option<Instant>,
    stop_at: Option<Instant>,
    starts: u32,
    crashes: u32,
    /// Starts in a row that died before CEF was up: three and the browser
    /// is off for this run (as if CEF had not started).
    failures: u32,
    available: bool,
    config_dir: PathBuf,
    reaped: Option<u32>,
    last_error: String,
    /// When the host now starting was started (the booting overlay's 10 s line).
    started_at: Option<Instant>,
    /// The host's last counters (`Ev::Stats`).
    stats: Value,
    /// The running host's GPU mode and why (`Ev::Mode`), and what `Hello` said.
    mode: String,
    why: String,
    hello: String,
    /// The GPU path is off for the rest of this run, and why (3.6: the host
    /// died twice within 10 minutes off the CPU path; a host fell back).
    gpu_off: Option<String>,
    /// When hosts off the CPU path died.
    gpu_deaths: Vec<Instant>,
}

thread_local! {
    static C: RefCell<Client> = RefCell::new(Client {
        state: State::Off, epoch: 0, child: None, pid: 0, out: None, owners: HashMap::new(), next: 1,
        idle_since: None, stop_at: None, starts: 0, crashes: 0, failures: 0, available: true,
        config_dir: PathBuf::new(), reaped: None, last_error: String::new(), started_at: None, stats: Value::Null,
        mode: String::new(), why: String::new(), hello: String::new(), gpu_off: None, gpu_deaths: Vec::new(),
    });
    static KEEP_ALIVE: Cell<fn() -> bool> = const { Cell::new(|| false) };
}

/// The test driver: the next host start slowed this long (ms), once.
static TEST_DELAY_ONCE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
pub fn test_delay_next_start(ms: u64) { TEST_DELAY_ONCE.store(ms, std::sync::atomic::Ordering::Relaxed); }

fn with<R>(f: impl FnOnce(&mut Client) -> R) -> R { C.with(|c| f(&mut c.borrow_mut())) }

/// At the app's start: what a crashed run left is cleaned up. The host
/// itself is not started.
pub fn start(config_dir: PathBuf) -> bool {
    let reaped = crate::proc::reap_stale(&config_dir, &crate::common::cef_root());
    let off = std::env::var_os("CRUNDI_NO_BROWSER").is_some();
    // No host beside the app: no browser this run, known before the first
    // page (else that page was made, and stayed blank, before its start failed).
    let there = crate::proc::host_exe().map_err(|e| eprintln!("[browser] no browser this run: {e}")).is_ok();
    with(|c| { c.config_dir = config_dir; c.reaped = reaped; c.available = !off && there; });
    !off && there
}

/// The browser can be used (the host may not be running yet).
pub fn available() -> bool { with(|c| c.available) }

pub fn state() -> State { with(|c| c.state) }

/// While this says so (the drawer is open), the host is kept with no views.
pub fn set_keep_alive(f: fn() -> bool) { KEEP_ALIVE.with(|k| k.set(f)); }

/// The shortest idle the host keeps (93a92872: never shorter than how long
/// a widget page is kept, so a widget come back to does not also pay
/// Chromium's cold start), in ms; set by Panels from its settings.
static IDLE_FLOOR_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// The warm browser (Settings: start the browser in the background): the
/// host started after the window is up and kept with no views.
static WARM: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The host's idle end is at least `d` (the pump looks again).
pub fn set_idle_floor(d: Duration) {
    IDLE_FLOOR_MS.store(d.as_millis().min(u64::MAX as u128) as u64, std::sync::atomic::Ordering::Relaxed);
    crate::wake();
}

/// The warm browser on: the host started now (when there is a browser)
/// and kept with no views; off: today's lazy start and idle stop.
pub fn set_warm(on: bool) {
    WARM.store(on, std::sync::atomic::Ordering::Relaxed);
    if on { ensure(); }
    crate::wake();
}
pub fn warm() -> bool { WARM.load(std::sync::atomic::Ordering::Relaxed) }

/// Kept with no views: the drawer open, or the warm browser.
fn kept() -> bool { warm() || KEEP_ALIVE.with(|k| k.get())() }

/// The idle end: CRUNDI_BROWSER_IDLE_SECS when set (the tests'), else 60 s
/// or the floor, the longer.
pub fn idle_for(env: Option<&str>, floor: Duration) -> Duration {
    match env.and_then(|v| v.parse::<f64>().ok()) {
        Some(s) => Duration::from_secs_f64(s.max(0.0)),
        None => Duration::from_secs(60).max(floor),
    }
}

/// How long the host stays with no view.
pub fn idle_grace() -> Duration {
    idle_for(std::env::var("CRUNDI_BROWSER_IDLE_SECS").ok().as_deref(), Duration::from_millis(IDLE_FLOOR_MS.load(std::sync::atomic::Ordering::Relaxed)))
}

/// How long a web view that is not visible keeps its page before it is
/// freed (CRUNDI_BROWSER_UNLOAD_SECS, default 30): the one rule for every
/// view (drawer tabs, chat embeds, widget panels). Hidden at once (no
/// frames), freed after this, loaded again (with the loading state) when
/// visible again.
pub fn unload_grace() -> Duration {
    let s = std::env::var("CRUNDI_BROWSER_UNLOAD_SECS").ok().and_then(|v| v.parse::<f64>().ok()).unwrap_or(30.0);
    Duration::from_secs_f64(s.max(0.0))
}

/// A new view for `owner`: the host started if it isn't, `open(id)` sent.
/// None: no browser this run.
pub fn open_view(owner: Owner, open: impl FnOnce(u64) -> Cmd) -> Option<u64> {
    if !ensure() { return None; }
    let id = with(|c| { let id = c.next; c.next += 1; c.owners.insert(id, owner); c.idle_since = None; id });
    send(open(id));
    Some(id)
}

/// A command for a view the host holds (dropped for one it doesn't: closed,
/// or lost in a crash).
pub fn send_to(id: u64, cmd: Cmd) {
    if with(|c| c.owners.contains_key(&id)) { send(cmd); }
}

/// A command for the host as a whole, when it runs.
pub fn send_running(cmd: Cmd) {
    if matches!(state(), State::Starting | State::Up) { send(cmd); }
}

/// Close a view (its segment goes on both sides).
pub fn close_view(id: u64) {
    if with(|c| c.owners.remove(&id).is_some()) { send(Cmd::Close { id }); }
    crate::hops::closed(id);
    crate::page::forget(id);
}

/// The link now (frames from an older one are dropped).
pub(crate) fn link() -> u32 { with(|c| c.epoch) }

/// A command on link `link`, if it is still the one (the check's answer:
/// sent while the host is starting).
pub(crate) fn send_link(link: u32, cmd: Cmd) { if with(|c| c.epoch == link) { send(cmd); } }

/// What `Hello` says of the GPU (3.5, 3.6): the window's, or none and why.
fn hello_gpu() -> (Option<crate::gpu::GpuIdentity>, String) {
    if !crate::gpu::wanted() {
        return (None, if crate::gpu::asked() == Some(false) { "CRUNDI_BROWSER_GPU=0".into() } else { "the GPU path is off by default (CRUNDI_BROWSER_GPU=1 turns it on)".into() });
    }
    if let Some(why) = with(|c| c.gpu_off.clone()) { return (None, why); }
    match crate::page::gpu() {
        None => (None, (if cfg!(windows) { "no window's renderer can take the host's slots (Direct3D 11)" } else if cfg!(target_os = "macos") { "no window's renderer can take the host's slots (Metal)" } else { "no window's renderer can take the host's slots (Vulkan with dma-buf import)" }).into()),
        Some(g) => (Some(crate::gpu::GpuIdentity { render_node: g.render_node, driver: g.driver, modifiers: g.modifiers, adapter: g.adapter }), String::new()),
    }
}

fn gpu_json() -> PathBuf { with(|c| c.config_dir.join("browser-gpu.json")) }

/// The check is about to run with this driver and CEF (3.6). Err: it did
/// not finish last time with both the same (a crash): the CPU path until
/// one of them changes.
pub(crate) fn gpu_check_start(driver: &str, cef: &str) -> Result<(), String> {
    let path = gpu_json();
    let had: Value = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(Value::Null);
    if had["state"] == "trying" && had["driver"] == driver && had["cef"] == cef {
        return Err(format!("the last check did not finish (driver {driver}, CEF {cef}): the CPU path until one of them changes"));
    }
    let _ = std::fs::write(&path, json!({ "state": "trying", "driver": driver, "cef": cef }).to_string());
    Ok(())
}

/// The check ended (passed or not, it did not crash).
pub(crate) fn gpu_check_end(passed: bool) {
    let path = gpu_json();
    let mut v: Value = std::fs::read_to_string(&path).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or(json!({}));
    v["state"] = json!(if passed { "passed" } else { "failed" });
    let _ = std::fs::write(&path, v.to_string());
}

/// The app's side gives up the GPU path (3.8): the host reads frames back
/// from now on, and the next one starts on the CPU path.
pub(crate) fn gpu_give_up(why: &str) {
    eprintln!("[browser] {why}: the host reads frames back from now on");
    with(|c| c.gpu_off = Some(format!("{why} (earlier this run)")));
    send_running(Cmd::Frames { shared: false, why: why.into() });
}

/// A slot's (or the check's) handle, as it crosses on each system: Linux
/// its dma-buf's fd beside the message on the link; Windows an NT handle the
/// host duplicated into this process, its value in the message; macOS an
/// IOSurface that came by the mach port (mach.rs), for (view, set, slot).
#[allow(unused_variables)]
fn slot_handle(desc: &crate::gpu::SlotDesc, fds: &mut VecDeque<Fd>, key: (u64, u32, u32)) -> Result<gpui::PageSlotHandle, String> {
    #[cfg(all(unix, not(target_os = "macos")))]
    { fds.pop_front().ok_or_else(|| "no fd came with it".to_string()) }
    #[cfg(windows)]
    {
        use std::os::windows::io::FromRawHandle;
        if desc.handle == 0 { return Err("no handle came with it".into()); }
        // (The host made this handle ours: it is closed when the slot goes.)
        Ok(unsafe { std::os::windows::io::OwnedHandle::from_raw_handle(desc.handle as usize as *mut std::ffi::c_void) })
    }
    #[cfg(target_os = "macos")]
    { crate::mach::surface(key) }
    #[cfg(not(any(unix, windows)))]
    { Err("no shared slots on this system".into()) }
}

/// A slot's buffer's real size (a dma-buf's end; elsewhere the system
/// checks sizes itself when the slot is opened).
pub(crate) fn buffer_size(h: &gpui::PageSlotHandle) -> u64 {
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        use std::os::fd::AsRawFd;
        let n = unsafe { libc::lseek(h.as_raw_fd(), 0, libc::SEEK_END) };
        if n < 0 { 0 } else { n as u64 }
    }
    #[cfg(not(all(unix, not(target_os = "macos"))))]
    { let _ = h; u64::MAX }
}

/// The host holds view `id` for the app.
pub(crate) fn has(id: u64) -> bool { with(|c| c.owners.contains_key(&id)) }

/// View `id`'s picture changed (page.rs): its owner hears.
pub(crate) fn painted(id: u64) {
    match owner(id) {
        Some(Owner::Panel(i)) => crate::engine::on_frame(i, id),
        Some(Owner::Frame(k)) => crate::frames::on_frame(&k, id),
        None => crate::page::stray(id, "no owner"),
    }
}


fn send(cmd: Cmd) {
    let b = ipc::encode(&cmd);
    with(|c| if let Some(o) = &c.out { let _ = o.send(b); });
}

/// The host running (or on its way): started if it isn't. False: no browser.
fn ensure() -> bool {
    let (state, available) = with(|c| (c.state, c.available));
    if !available { return false; }
    if matches!(state, State::Starting | State::Up) { return true; }
    if state == State::Stopping {
        // Stopping with a new view wanted: let it go now and start afresh.
        kill_child();
        reap_child();
        with(|c| { c.state = State::Off; c.out = None; c.epoch += 1; });
        drop_pid();
    }
    spawn()
}

fn spawn() -> bool {
    // No host beside the app: no browser this run (known at once, a file's look).
    if let Err(e) = crate::proc::host_exe() {
        eprintln!("[browser] the browser host did not start: {e}");
        with(|c| { c.available = false; c.last_error = e.to_string(); });
        return false;
    }
    let epoch = with(|c| { c.epoch += 1; c.epoch });
    let (otx, orx) = mpsc::channel::<Vec<u8>>();
    let ack = otx.clone();
    // The process is made on a thread of its own: the window keeps
    // answering while it starts. What is sent meanwhile waits in `orx`.
    let made = std::thread::Builder::new().name("browser-host-start".into()).spawn(move || {
        crate::proc::clear_stale_locks(&crate::common::cef_root());
        // The test driver's slow start (a cold disk, a virus scan): the window must keep answering.
        if std::env::var_os("CRUNDI_TEST_PORT").is_some() {
            let once = TEST_DELAY_ONCE.swap(0, std::sync::atomic::Ordering::Relaxed);
            let ms = if once > 0 { Some(once) } else { std::env::var("CRUNDI_TEST_HOST_START_DELAY_MS").ok().and_then(|v| v.parse::<u64>().ok()) };
            if let Some(ms) = ms { std::thread::sleep(Duration::from_millis(ms)); }
        }
        let push = |m: In| { INBOX.lock().unwrap().push(m); crate::hops::queued(); crate::wake(); };
        let sp = match crate::proc::spawn_host() { Ok(s) => s, Err(e) => return push(In::NotStarted(epoch, e.to_string())) };
        // (macOS: the slots' ports are taken from this process only, known before Hello goes.)
        #[cfg(target_os = "macos")]
        crate::mach::set_host(sp.child.id());
        let mut recv = sp.recv;
        let mut sender = sp.send;
        push(In::Started(epoch, sp.child));
        std::thread::Builder::new().name("browser-host-in".into()).spawn(move || reader(epoch, &mut recv, ack)).ok();
        // This thread then writes the link.
        for b in orx { if sender(&b, None).is_err() { break; } }
    });
    if let Err(e) = made {
        eprintln!("[browser] the browser host did not start: {e}");
        with(|c| { c.available = false; c.last_error = e.to_string(); });
        return false;
    }
    with(|c| {
        c.state = State::Starting; c.child = None; c.pid = 0; c.out = Some(otx); c.started_at = Some(Instant::now());
        c.starts += 1; c.idle_since = None; c.stop_at = None; c.stats = Value::Null; c.mode.clear(); c.why.clear();
    });
    let (gpu, why) = hello_gpu();
    with(|c| c.hello = if gpu.is_some() { "gpu".into() } else { why.clone() });
    send(Cmd::Hello { gpu, port: crate::page::slot_port(), why, pid: std::process::id() });
    true
}

/// The link's reading half (its own thread): events in order, frames
/// checked and handed to page.rs (a frame that does not fit its segment is
/// given back unread).
fn reader(epoch: u32, recv: &mut ipc::RecvFn, out: mpsc::Sender<Vec<u8>>) {
    let mut d = ipc::Decoder::default();
    let mut buf = vec![0u8; 64 * 1024];
    let mut fds: VecDeque<Fd> = VecDeque::new();
    // Each view's segment, with its epoch (the host's count of segments for it).
    let mut maps: HashMap<u64, (u32, Arc<Segment>)> = HashMap::new();
    let push = |m: In| { INBOX.lock().unwrap().push(m); crate::hops::queued(); crate::wake(); };
    let release = |id: u64, epoch: u32, slot: u32| { let _ = out.send(ipc::encode(&Cmd::Release { id, epoch, slot })); };
    'read: loop {
        let n = match recv(&mut buf, &mut fds) { Ok(0) | Err(_) => break, Ok(n) => n };
        d.push(&buf[..n]);
        while let Some(m) = d.next::<Ev>() {
            let ev = match m { Ok(e) => e, Err(e) => { eprintln!("[browser] a bad message from the host: {e}"); break 'read; } };
            // (hops.rs: frames' messages counted, the rest named per view.)
            if matches!(ev, Ev::Shm { .. } | Ev::Paint { .. } | Ev::Probe { .. } | Ev::Slot { .. } | Ev::Unslot { .. } | Ev::Frame { .. } | Ev::Stats { .. }) { crate::hops::read(None, None); }
            else { crate::hops::read(ev_id(&ev), Some(crate::hops::kind(&ev))); }
            match ev {
                Ev::Shm { id, cap, name, epoch: seg_epoch } => {
                    #[cfg(target_os = "linux")]
                    let fd = fds.pop_front();
                    #[cfg(not(target_os = "linux"))]
                    let fd: Option<Fd> = None;
                    match Segment::open(cap, fd, &name) {
                        Ok(s) => { maps.insert(id, (seg_epoch, Arc::new(s))); }
                        Err(e) => { eprintln!("[browser] view {id}: its frame segment did not open: {e}"); maps.remove(&id); }
                    }
                }
                Ev::Paint { id, epoch: seg_epoch, half, w, h, rects } => {
                    let seg = maps.get(&id).filter(|(e, _)| *e == seg_epoch).map(|(_, s)| s.clone());
                    let checked = match &seg {
                        Some(s) => ipc::check_paint(s.cap(), half, w, h, &rects),
                        None => Err("no segment for it".to_string()),
                    };
                    match (seg, checked) {
                        (Some(seg), Ok(())) => {
                            FRAMES.fetch_add(1, Ordering::Relaxed);
                            if crate::measure::on() { let (at, len) = ipc::frame_at(w, h, half); crate::measure::frame(&seg.bytes()[at..at + len], w, h); }
                            crate::page::arrived(crate::page::Frame { link: epoch, id, epoch: seg_epoch, half, w, h, rects, seg });
                        }
                        (_, Err(e)) => {
                            eprintln!("[browser] view {id}: a frame that does not fit: {e}");
                            release(id, seg_epoch, half);
                        }
                        (None, Ok(())) => {}
                    }
                }
                // The GPU path: the check's slot and each view's slots come
                // with their handle (slot_handle); each is checked before it is used.
                Ev::Probe { slot, cef } => {
                    match slot_handle(&slot, &mut fds, crate::gpu::PROBE_KEY) {
                        Ok(fd) => crate::page::probe(crate::page::Probe { link: epoch, desc: slot, fd, cef }),
                        Err(why) => { let _ = out.send(ipc::encode(&Cmd::Frames { shared: false, why: format!("the check's slot: {why}") })); }
                    }
                }
                Ev::Slot { id, epoch: set, slot, desc } => {
                    let fd = slot_handle(&desc, &mut fds, (id, set, slot));
                    let mods = crate::page::gpu().map(|g| g.modifiers).unwrap_or_default();
                    let checked = fd.and_then(|fd| crate::gpu::check_slot(&desc, buffer_size(&fd), &mods).map(|_| fd));
                    match checked {
                        Ok(fd) if slot < 3 => crate::page::slot(id, set, slot, crate::page::SlotFd { desc, fd }),
                        r => {
                            let why = r.err().unwrap_or_else(|| format!("slot {slot}"));
                            eprintln!("[browser] view {id}: a slot that does not fit: {why}");
                            let _ = out.send(ipc::encode(&Cmd::SlotFailed { id, epoch: set, slot, why }));
                        }
                    }
                }
                Ev::Unslot { id, epoch: set } => crate::page::unslot(id, set),
                Ev::Frame { id, epoch: set, slot, w, h, rect } => {
                    match crate::page::slot_size(id, set, slot).map(|(sw, sh)| crate::gpu::check_frame(sw, sh, w, h, rect)) {
                        Some(Ok(())) => {
                            FRAMES.fetch_add(1, Ordering::Relaxed);
                            crate::page::arrived_gpu(crate::page::GpuFrame { link: epoch, id, epoch: set, slot, w, h, rect });
                        }
                        Some(Err(e)) => { eprintln!("[browser] view {id}: a GPU frame that does not fit: {e}"); release(id, set, slot); }
                        // An older set's: given back, not drawn.
                        None => release(id, set, slot),
                    }
                }
                Ev::Closed { id } => { maps.remove(&id); push(In::Ev(epoch, Ev::Closed { id })); }
                e => push(In::Ev(epoch, e)),
            }
        }
    }
    drop(maps);
    push(In::Gone(epoch));
}

fn owner(id: u64) -> Option<Owner> { with(|c| c.owners.get(&id).cloned()) }

/// The main thread's part (lib.rs `pump`, every few ms): the host's events
/// to their views, a host that went, the idle stop.
/// What waits in the inbox, by kind (the test driver's "why a pump ran").
pub fn waiting() -> Vec<String> {
    INBOX.lock().unwrap().iter().map(|m| match m {
        In::Gone(_) => "gone".to_string(),
        In::Started(..) => "started".to_string(),
        In::NotStarted(..) => "not-started".to_string(),
        In::Ev(_, e) => { let d = format!("{e:?}"); let name: String = d.chars().take_while(|c| c.is_alphanumeric()).collect(); match ev_id(e) { Some(id) => format!("{name}:{id}"), None => name } }
    }).collect()
}

pub fn pump() {
    let all = std::mem::take(&mut *INBOX.lock().unwrap());
    crate::hops::pumped();
    for m in all {
        let cur = with(|c| c.epoch);
        match m {
            // A host started for a link given up meanwhile: it goes at once.
            In::Started(g, mut ch) if g != cur => { crate::proc::kill_tree(ch.id()); std::thread::spawn(move || { let _ = ch.wait(); }); }
            In::Ev(g, _) | In::Gone(g) | In::NotStarted(g, _) if g != cur => {}
            In::Started(_, ch) => {
                let pid = ch.id();
                let dir = with(|c| { c.child = Some(ch); c.pid = pid; c.config_dir.clone() });
                if !dir.as_os_str().is_empty() { crate::proc::write_pid(&dir, pid); }
                eprintln!("[browser] browser host started (pid {pid})");
            }
            In::NotStarted(_, e) => {
                eprintln!("[browser] the browser host did not start: {e}");
                with(|c| { c.available = false; c.last_error = e; });
                gone();
            }
            In::Ev(_, Ev::Stats { sent, unchanged, hidden, copied, gpu, slots, no_free, scaled, longest_ms, mode, why, error, events, written, write_ms }) => {
                if !error.is_empty() && with(|c| c.stats.get("error").and_then(|e| e.as_str()) != Some(error.as_str())) { eprintln!("[browser] frames: {error}"); }
                with(|c| c.stats = json!({ "sent": sent, "unchanged": unchanged, "hidden": hidden, "copied": copied, "gpu": gpu, "slots": slots, "noFree": no_free, "scaled": scaled, "longestMs": longest_ms, "mode": mode, "why": why, "error": error, "events": events, "written": written, "writeMs": write_ms }));
            }
            In::Ev(_, Ev::Mode { mode, why }) => {
                eprintln!("[browser] pages: {mode} ({why})");
                // A host that fell back to the readback: the next one starts on the CPU path (3.6).
                if mode == "readback" { with(|c| c.gpu_off = Some(format!("a host fell back to the readback earlier this run ({why})"))); }
                with(|c| { c.mode = mode; c.why = why; });
            }
            In::Ev(_, Ev::Ready { pid }) => { with(|c| { if c.state == State::Starting { c.state = State::Up; } c.failures = 0; }); eprintln!("[browser] browser host {pid} is up"); }
            In::Ev(_, Ev::Failed { why }) => { eprintln!("[browser] {why}"); with(|c| { c.last_error = why; c.available = false; }); }
            In::Ev(_, ev) => {
                let Some(id) = ev_id(&ev) else { continue };
                let kind = crate::hops::kind(&ev);
                match owner(id) {
                    Some(Owner::Panel(i)) => { crate::hops::taken(id, kind, &|| format!("panel {i}")); crate::engine::on_event(i, id, ev) }
                    Some(Owner::Frame(k)) => { crate::hops::taken(id, kind, &|| format!("frame {k}")); crate::frames::on_event(&k, id, ev) }
                    None => crate::hops::dropped(id, kind),
                }
            }
            In::Gone(_) => gone(),
        }
    }
    idle();
    let late = with(|c| c.state == State::Stopping && c.stop_at.is_some_and(|t| t.elapsed() > Duration::from_secs(3)));
    if late { kill_child(); }
}

fn ev_id(e: &Ev) -> Option<u64> {
    Some(match e {
        Ev::Shm { id, .. } | Ev::Paint { id, .. } | Ev::Loading { id, .. } | Ev::LoadError { id, .. } | Ev::LoadEnd { id, .. }
        | Ev::Title { id, .. } | Ev::Address { id, .. } | Ev::Cursor { id, .. } | Ev::Console { id, .. } | Ev::Popup { id, .. }
        | Ev::Scrolled { id } | Ev::Net { id, .. } | Ev::CdpResult { id, .. } | Ev::Gone { id, .. } | Ev::Closed { id }
        | Ev::Download { id, .. } | Ev::Downloaded { id, .. } | Ev::Files { id, .. } | Ev::Menu { id, .. } => *id,
        Ev::Slot { id, .. } | Ev::Unslot { id, .. } | Ev::Frame { id, .. } => *id,
        Ev::Ready { .. } | Ev::Failed { .. } | Ev::Stats { .. } | Ev::Probe { .. } | Ev::Mode { .. } => return None,
    })
}

/// The link closed: asked to (a stop), or a crash. Either way the process
/// is reaped and its PID file goes; on a crash every view hears.
fn gone() {
    let (was, owners) = with(|c| {
        let was = c.state;
        c.state = State::Off;
        c.out = None;
        c.idle_since = None;
        c.stop_at = None;
        let owners: Vec<Owner> = if was == State::Stopping { vec![] } else { c.owners.drain().map(|(_, o)| o).collect() };
        if was != State::Stopping {
            c.crashes += 1;
            if was == State::Starting { c.failures += 1; if c.failures >= 3 { c.available = false; } }
            // 3.6: a host off the CPU path that died twice within 10 minutes: the next one on it.
            if !c.mode.is_empty() && c.mode != "cpu" {
                let now = Instant::now();
                c.gpu_deaths.retain(|t| now.duration_since(*t) < Duration::from_secs(600));
                c.gpu_deaths.push(now);
                if c.gpu_deaths.len() >= 2 && c.gpu_off.is_none() { c.gpu_off = Some("the browser host died twice within 10 minutes in GPU mode".into()); }
            }
        }
        c.owners.clear();
        (was, owners)
    });
    crate::page::forget_all();
    reap_child();
    drop_pid();
    if was == State::Stopping { eprintln!("[browser] browser host stopped"); return; }
    eprintln!("[browser] the browser host went away: {} view(s) show a crash", owners.len());
    for o in owners {
        match o {
            Owner::Panel(i) => crate::engine::host_gone(i),
            Owner::Frame(k) => crate::frames::host_gone(&k),
        }
    }
}

/// When the pump must look again (the idle stop, a stop's kill deadline).
pub(crate) fn next_due() -> Option<Instant> {
    with(|c| match c.state {
        State::Stopping => c.stop_at.map(|t| t + Duration::from_secs(3) + Duration::from_millis(10)),
        State::Starting | State::Up if c.owners.is_empty() && !kept() => Some(c.idle_since.unwrap_or_else(Instant::now) + idle_grace()),
        // The booting overlay's second line, due at 10 s.
        State::Starting => c.started_at.map(|t| t + BOOT_SLOW).filter(|t| *t > Instant::now()),
        _ => None,
    })
}

fn idle() {
    let (state, views) = with(|c| (c.state, c.owners.len()));
    if !matches!(state, State::Starting | State::Up) { return; }
    if views > 0 || kept() { with(|c| c.idle_since = None); return; }
    let since = with(|c| *c.idle_since.get_or_insert_with(Instant::now));
    if since.elapsed() >= idle_grace() { stop(); }
}

/// Ask the host to stop (its views close, CEF shuts down, it leaves).
pub fn stop() {
    if !matches!(state(), State::Starting | State::Up) { return; }
    send(Cmd::Quit);
    with(|c| { c.state = State::Stopping; c.stop_at = Some(Instant::now()); c.owners.clear(); });
    eprintln!("[browser] no web views for a while: stopping the browser host");
}

fn kill_child() {
    if let Some(ch) = with(|c| c.child.as_mut().map(|ch| ch.id())) { crate::proc::kill_tree(ch); }
}

/// Wait for the process off the main thread (it is leaving already).
fn reap_child() {
    if let Some(mut ch) = with(|c| c.child.take()) {
        std::thread::spawn(move || {
            for _ in 0..60 {
                if let Ok(Some(_)) = ch.try_wait() { return; }
                std::thread::sleep(Duration::from_millis(50));
            }
            let _ = ch.kill();
            let _ = ch.wait();
        });
    }
}

fn drop_pid() {
    let dir = with(|c| c.config_dir.clone());
    if !dir.as_os_str().is_empty() { crate::proc::remove_pid(&dir); }
}

/// The app is closing: the host is asked to stop and given up to 2 s.
pub fn shutdown() {
    if !matches!(state(), State::Starting | State::Up | State::Stopping) { return; }
    send(Cmd::Quit);
    let end = Instant::now() + Duration::from_secs(2);
    let mut child = with(|c| { c.out = None; c.state = State::Off; c.child.take() });
    if let Some(ch) = child.as_mut() {
        while Instant::now() < end { if let Ok(Some(_)) = ch.try_wait() { break; } std::thread::sleep(Duration::from_millis(20)); }
        if let Ok(None) = ch.try_wait() { crate::proc::kill_tree(ch.id()); let _ = ch.wait(); }
    }
    drop_pid();
}

/// After this long starting, the booting overlay adds its second line.
pub const BOOT_SLOW: Duration = Duration::from_secs(10);

/// What a surface waiting for the host shows over itself (the booting
/// overlay): the host starting (slow: past BOOT_SLOW), or its start failed
/// (the error). None: up, or not wanted.
#[derive(Clone, Debug, PartialEq)]
pub enum Boot { Starting { slow: bool }, Failed(String) }

pub fn boot() -> Option<Boot> {
    with(|c| match c.state {
        State::Starting => Some(Boot::Starting { slow: c.started_at.is_some_and(|t| t.elapsed() >= BOOT_SLOW) }),
        State::Off if !c.available && !c.last_error.is_empty() => Some(Boot::Failed(c.last_error.clone())),
        _ => None,
    })
}

/// The booting overlay's Retry: the browser available again and started.
pub fn retry() {
    with(|c| { c.available = true; c.last_error.clear(); c.failures = 0; });
    let _ = ensure();
}

/// The driver's view (props "browserHost").
pub fn props() -> Value {
    let b = boot();
    with(|c| json!({
        "state": match c.state { State::Off => "off", State::Starting => "starting", State::Up => "up", State::Stopping => "stopping" },
        "pid": if c.state == State::Off { Value::Null } else { json!(c.pid) },
        "views": c.owners.len(), "starts": c.starts, "crashes": c.crashes, "available": c.available,
        "reaped": c.reaped, "idleSecs": idle_grace().as_secs_f64(), "warm": warm(), "unloadSecs": unload_grace().as_secs_f64(), "error": c.last_error,
        "boot": match &b { Some(Boot::Starting { slow }) => json!(if *slow { "slow" } else { "starting" }), Some(Boot::Failed(_)) => json!("failed"), None => Value::Null },
        // Frames: taken by the app (all hosts this run), and the running
        // host's counters (sent, not sent as unchanged or hidden, bytes
        // copied into segments, GPU frames); the GPU path's mode.
        "frames": FRAMES.load(Ordering::Relaxed),
        "host": c.stats,
        // Each hop of the host's messages to their views (hops.rs).
        "link": crate::hops::props(),
        // The GPU path (3.6): what was asked, what Hello said, the running
        // host's mode and why, whether it is off for the rest of the run,
        // and the app's side (page.rs).
        "gpu": {
            "asked": match crate::gpu::asked() { Some(true) => "1", Some(false) => "0", None => "" }, "wanted": crate::gpu::wanted(),
            "hello": c.hello, "mode": c.mode, "why": c.why, "off": c.gpu_off, "app": crate::page::props(),
        },
        "libcef": libcef_mapped(),
        // tools/measure-pages.mjs's key page: each number with when it arrived (measure.rs; null when off).
        "measure": crate::measure::props(),
    }))
}

/// Is libcef mapped into this (the app's) process? It never should be
/// (only the host links it). Linux reads /proc/self/maps; elsewhere null.
pub fn libcef_mapped() -> Value {
    #[cfg(target_os = "linux")]
    { json!(std::fs::read_to_string("/proc/self/maps").map(|m| m.lines().any(|l| l.contains("libcef"))).unwrap_or(false)) }
    #[cfg(not(target_os = "linux"))]
    { Value::Null }
}

#[cfg(test)]
mod tests {
    use super::{idle_for, with, In, Owner, INBOX};
    use crate::ipc::Ev;
    use std::time::Duration;

    /// Round 14 (the Windows drawer fault): the host's messages for a drawer
    /// panel no view has shown yet (so hidden in the host), read while no
    /// pump ran, are all taken at the next pump, in order, whatever the
    /// window does; one for a view no one owns is counted as dropped and
    /// handed to no one.
    #[test]
    fn messages_for_a_hidden_panel_are_taken_at_the_next_pump() {
        let _one = crate::PUMP_TEST.lock().unwrap_or_else(|e| e.into_inner());
        let id = 9001;
        let i = crate::engine::with(|st| { let mut p = crate::engine::Panel::default(); p.browser = Some(id); p.loading = true; st.panels.push(p); st.panels.len() - 1 });
        with(|c| { c.owners.insert(id, Owner::Panel(i)); });
        let link = with(|c| c.epoch);
        // As the reader puts them (hops.rs counts each).
        for e in [
            Ev::Loading { id, loading: true, back: false, fwd: false },
            Ev::Title { id, title: "A page from the PC".into() },
            Ev::Loading { id, loading: false, back: true, fwd: false },
            Ev::Title { id: 9002, title: "no one's".into() },
        ] { INBOX.lock().unwrap().push(In::Ev(link, e)); crate::hops::queued(); }
        assert!(!crate::engine::is_shown(i), "no view has shown it");
        crate::pump();
        let (title, loading, back) = crate::engine::with(|st| { let p = &st.panels[i]; (p.title.clone(), p.loading, p.can_back) });
        assert_eq!((title.as_str(), loading, back), ("A page from the PC", false, true));
        assert!(INBOX.lock().unwrap().is_empty(), "every message taken");
        let p = crate::hops::props();
        assert_eq!((p["views"]["9001"]["taken"].as_u64(), p["views"]["9001"]["lastTaken"].as_str()), (Some(3), Some("Loading")));
        assert_eq!((p["views"]["9002"]["dropped"].as_u64(), p["views"]["9002"]["taken"].as_u64()), (Some(1), Some(0)));
        // A view the app closed: its late message is not a fault.
        super::close_view(9002);
        INBOX.lock().unwrap().push(In::Ev(link, Ev::Closed { id: 9002 }));
        crate::pump();
        let p = crate::hops::props();
        assert_eq!((p["views"]["9002"]["dropped"].as_u64(), p["views"]["9002"]["late"].as_u64()), (Some(1), Some(1)));
    }

    #[test]
    fn the_idle_end_is_never_shorter_than_the_widget_grace() {
        // No floor: 60 s, as before.
        assert_eq!(idle_for(None, Duration::ZERO), Duration::from_secs(60));
        // A widget page kept 10 minutes: the host waits as long.
        assert_eq!(idle_for(None, Duration::from_secs(600)), Duration::from_secs(600));
        // A floor under 60 s leaves 60 s.
        assert_eq!(idle_for(None, Duration::from_secs(5)), Duration::from_secs(60));
        // The tests' variable wins, as before.
        assert_eq!(idle_for(Some("2"), Duration::from_secs(600)), Duration::from_secs(2));
        assert_eq!(idle_for(Some("nonsense"), Duration::from_secs(90)), Duration::from_secs(90));
    }
}
