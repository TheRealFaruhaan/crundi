//! The browser host's loop: `crundi-browser-host --browser-host`, started by
//! the app (browser-link's proc.rs). It runs CEF and every web view, and nothing else: no window,
//! no GPUI. The app talks to it over its link (ipc.rs); frames go through
//! shared memory (shm.rs).
//!
//! Its life: it waits for `Hello` (on Windows the app puts it in its job
//! object first), on Linux runs the GPU path's check with the app when it
//! names its GPU (redesign-8-gpu.md 3.6: `Ev::Probe`, `Cmd::Frames`, 3 s at
//! most; the commands that come meanwhile wait), starts CEF in the mode it
//! decided, says `Ready`, then pumps CEF and the app's
//! commands on its main thread until `Quit` (views closed, CEF shut down)
//! or until the link closes (the app is gone: it leaves at once, and CEF's
//! helpers follow it). On Linux it also dies with the app (PDEATHSIG); on
//! macOS a watchdog leaves when the app is gone (proc.rs `guard_parent`).

use crate::views;
use crate::ipc::{self, Cmd, Ev, Fd};
use std::{collections::VecDeque, sync::{atomic::{AtomicU64, Ordering}, mpsc, Mutex, OnceLock}, time::{Duration, Instant}};

static OUT: OnceLock<Mutex<mpsc::Sender<(Vec<u8>, Option<Fd>, bool)>>> = OnceLock::new();
/// The link's counts (webview hops.rs): messages made (not the counters'
/// own), written, and the longest single write in ms.
static EVENTS: AtomicU64 = AtomicU64::new(0);
static WRITTEN: AtomicU64 = AtomicU64::new(0);
static WRITE_MS: AtomicU64 = AtomicU64::new(0);
/// The views whose first page message has been logged.
static FIRST: Mutex<Vec<u64>> = Mutex::new(Vec::new());

/// (messages made, written, the longest write in ms) for `Stats`.
pub(crate) fn link_counts() -> (u64, u64, u64) { (EVENTS.load(Ordering::Relaxed), WRITTEN.load(Ordering::Relaxed), WRITE_MS.load(Ordering::Relaxed)) }

/// What wakes the loop: a command from the app, or CEF asking for its work.
enum In { Cmd(Cmd), Pump }

/// The loop's wake, and when CEF wants its work done next (external message
/// pump: `on_schedule_message_pump_work`, from any thread).
static WAKE: OnceLock<Mutex<mpsc::Sender<In>>> = OnceLock::new();
static PUMP: Mutex<Pump> = Mutex::new(Pump { soon: false, at: None });

/// CEF's asks for its work: one for now, and one for later. They are kept
/// apart: Chromium names a delayed task's time once, and does not say it
/// again while it stands, so an ask for now that replaced it lost it (a new
/// tab's load and first frame came only at the loop's safety net, a second
/// apart, or when something else woke the loop).
struct Pump { soon: bool, at: Option<Instant> }

impl Pump {
    /// An ask: now (0 or less) beside the later one; later, in its place.
    fn ask(&mut self, delay_ms: i64, now: Instant) {
        if delay_ms <= 0 { self.soon = true } else { self.at = Some(now + Duration::from_millis(delay_ms as u64)) }
    }
    /// When the work is due: now, the later ask, or `cap` (the safety net).
    fn due(&self, now: Instant, cap: Instant) -> Instant {
        if self.soon { now } else { self.at.map_or(cap, |t| t.min(cap)) }
    }
    /// The work is done at `now`: what was due then is answered; a later ask stays.
    fn take(&mut self, now: Instant) -> bool {
        let due = self.soon || self.at.is_some_and(|t| t <= now);
        self.soon = false;
        if self.at.is_some_and(|t| t <= now) { self.at = None; }
        due
    }
}

/// The longest the loop sleeps with nothing asked (a safety net), and with a
/// DevTools window open (its window's events come outside CEF's pump calls
/// on some systems).
const MAX_SLEEP: Duration = Duration::from_secs(1);
const DEVTOOLS_SLEEP: Duration = Duration::from_millis(8);

/// After a work call that did something, CEF's work is looked at again this
/// soon, then twice as late each time it finds nothing, up to MAX_SLEEP.
/// CEF does not say when a call ended on its time slice with work left, and
/// while that work stands Chromium asks for nothing new (no ask for 15 s
/// while a new tab loaded, each step a second apart at MAX_SLEEP). CEF's own
/// sample looks every 33 ms for ever; this stops looking soon after the
/// pages are still: an idle host wakes once a second, as before.
const MIN_POLL: Duration = Duration::from_millis(16);
/// A work call this long did something (an idle one takes microseconds).
const BUSY_WORK: Duration = Duration::from_millis(1);

/// The next look after a work call that took `took`: soon after one that
/// did something or followed a command, else twice the last, at most MAX_SLEEP.
fn next_poll(last: Duration, took: Duration, commands: bool) -> Duration {
    if commands || took >= BUSY_WORK { MIN_POLL } else { (last * 2).min(MAX_SLEEP) }
}

/// CEF wants `do_message_loop_work` in `delay_ms` (now when 0 or less); a
/// newer delayed call replaces an older one (cef_browser_process_handler_t),
/// a call for now does not (Pump).
pub(crate) fn schedule_pump(delay_ms: i64) {
    PUMP.lock().unwrap().ask(delay_ms, Instant::now());
    if let Some(w) = WAKE.get() { let _ = w.lock().unwrap().send(In::Pump); }
}

/// An event to the app.
pub(crate) fn emit(ev: &Ev) { emit_fd(ev, None) }

/// An event with an fd passed alongside (Linux: a frame segment's memfd).
pub(crate) fn emit_fd(ev: &Ev, fd: Option<Fd>) {
    let counted = !matches!(ev, Ev::Stats { .. });
    if counted { EVENTS.fetch_add(1, Ordering::Relaxed); }
    // A view's first page message, once (webview hops.rs logs where it is read and taken).
    if let Ev::Loading { id, .. } | Ev::Title { id, .. } | Ev::Address { id, .. } | Ev::LoadEnd { id, .. } | Ev::LoadError { id, .. } = ev {
        let first = { let mut f = FIRST.lock().unwrap(); let n = !f.contains(id); if n { f.push(*id); if f.len() > 64 { f.remove(0); } } n };
        if first { eprintln!("[browser host] view {id}: its first page message sent ({})", match ev { Ev::Loading { .. } => "Loading", Ev::Title { .. } => "Title", Ev::Address { .. } => "Address", Ev::LoadEnd { .. } => "LoadEnd", _ => "LoadError" }); }
    }
    if let Some(o) = OUT.get() { let _ = o.lock().unwrap().send((ipc::encode(ev), fd, counted)); }
}

/// The host's main: never returns.
pub fn run() -> ! {
    crate::proc::guard_parent();
    let (mut send, mut recv) = match crate::proc::host_link() {
        Ok(l) => l,
        Err(e) => { eprintln!("[browser host] no link to the app: {e}"); std::process::exit(1) }
    };
    let (otx, orx) = mpsc::channel::<(Vec<u8>, Option<Fd>, bool)>();
    let _ = OUT.set(Mutex::new(otx));
    std::thread::spawn(move || {
        for (b, fd, counted) in orx {
            let t0 = Instant::now();
            if send(&b, fd).is_err() { std::process::exit(0); }
            if counted { WRITTEN.fetch_add(1, Ordering::Relaxed); }
            WRITE_MS.fetch_max(t0.elapsed().as_millis() as u64, Ordering::Relaxed);
        }
    });
    let (ctx, crx) = mpsc::channel::<In>();
    let _ = WAKE.set(Mutex::new(ctx.clone()));
    std::thread::spawn(move || {
        let mut d = ipc::Decoder::default();
        let mut buf = vec![0u8; 64 * 1024];
        let mut fds = VecDeque::new();
        'read: loop {
            match recv(&mut buf, &mut fds) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    d.push(&buf[..n]);
                    while let Some(m) = d.next::<Cmd>() {
                        match m { Ok(c) => if ctx.send(In::Cmd(c)).is_err() { break 'read; }, Err(e) => { eprintln!("[browser host] a bad message: {e}"); break 'read; } }
                    }
                }
            }
        }
        // The app is gone (or broke the link): leave now; CEF's helpers
        // see the host go and leave too.
        std::process::exit(0);
    });
    let mut early: Vec<Cmd> = Vec::new();
    match crx.recv_timeout(Duration::from_secs(30)) {
        Ok(In::Cmd(Cmd::Hello { gpu, why, port, pid })) => {
            crate::slots::with(|s| { s.app_pid = pid; s.port = port; });
            decide(gpu, &why, &crx, &mut early)
        }
        _ => std::process::exit(0),
    }
    if let Err(why) = start_cef() {
        emit(&Ev::Failed { why });
        std::thread::sleep(Duration::from_millis(300));
        std::process::exit(1);
    }
    emit(&Ev::Ready { pid: std::process::id() });
    // The commands that came during the check, in order.
    for c in early { if !views::handle(c) { quit(); } }
    // Asleep until a command comes or CEF's work is due (it says when:
    // external_message_pump), or the next look (next_poll), at most
    // MAX_SLEEP; the counters every 2 s, sent only when they moved.
    const STATS_EVERY: Duration = Duration::from_secs(2);
    let mut stats_at = Instant::now() + STATS_EVERY;
    let mut last_work = Instant::now();
    let mut poll = MIN_POLL;
    loop {
        let now = Instant::now();
        let cap = last_work + if views::devtools_open() { DEVTOOLS_SLEEP.min(poll) } else { poll };
        let due = PUMP.lock().unwrap().due(now, cap);
        let wait = due.min(stats_at).saturating_duration_since(now);
        let mut commands = false;
        let take = |m: In, commands: &mut bool| if let In::Cmd(c) = m { *commands = true; if !views::handle(c) { quit(); } };
        match crx.recv_timeout(wait) {
            Ok(m) => {
                take(m, &mut commands);
                while let Ok(m) = crx.try_recv() { take(m, &mut commands); }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => std::process::exit(0),
        }
        let now = Instant::now();
        if now >= stats_at { stats_at = now + STATS_EVERY; views::send_stats(); }
        // CEF's work: when it asked for now, after the app's commands (they
        // post CEF tasks), and at the safety net. What CEF asks for while it
        // works comes in as a new due time.
        let asked = PUMP.lock().unwrap().take(now);
        if asked || commands || now >= cap {
            last_work = now;
            let t0 = Instant::now();
            cef::do_message_loop_work();
            poll = next_poll(poll, t0.elapsed(), commands);
        }
    }
}

/// The mode CEF starts in (3.6). With the app's GPU named: the check (a slot
/// of the check's picture to the app, which imports, copies and reads it
/// back), its answer within 3 s deciding. With no GPU named: the CPU path,
/// or on Windows and macOS with CRUNDI_BROWSER_GPU=1 the readback as before
/// the slots.
fn decide(gpu: Option<crate::gpu::GpuIdentity>, why: &str, crx: &mpsc::Receiver<In>, early: &mut Vec<Cmd>) {
    use crate::gpu::Mode;
    use crate::slots::{set_mode, sys};
    let Some(app) = gpu else {
        if !cfg!(target_os = "linux") && crate::gpu::asked() == Some(true) {
            return set_mode(Mode::Readback, &format!("Chromium on the GPU, each frame read back ({})", if why.is_empty() { "the app named no GPU" } else { why }));
        }
        return set_mode(Mode::Cpu, if why.is_empty() { "the app named no GPU" } else { why });
    };
    // CEF shares its textures on X11 only (main.rs: ozone-platform=x11): a Wayland
    // session without Xwayland has nowhere for Chromium to start in this mode.
    if cfg!(target_os = "linux") && std::env::var_os("DISPLAY").is_none_or(|d| d.is_empty()) {
        return set_mode(Mode::Cpu, "no X display (DISPLAY) for Chromium's shared textures, which need X11");
    }
    crate::slots::with(|s| s.app = Some(app.clone()));
    let made = sys::open(&app).and_then(|g| g.probe(&app.modifiers).map(|p| (g, p)).map_err(|e| e.why));
    let (dev, (slot, handle)) = match made {
        Ok(x) => x,
        Err(e) => return set_mode(Mode::Cpu, &format!("the GPU check could not start: {e}")),
    };
    sys::send(&Ev::Probe { slot: slot.desc.clone(), cef: crate::slots::cef_version() }, handle);
    let end = Instant::now() + Duration::from_secs(3);
    let answer = loop {
        match crx.recv_timeout(end.saturating_duration_since(Instant::now())) {
            Ok(In::Cmd(Cmd::Frames { shared, why })) => break Some((shared, why)),
            Ok(In::Cmd(c)) => early.push(c),
            Ok(In::Pump) => {}
            Err(mpsc::RecvTimeoutError::Timeout) => break None,
            Err(mpsc::RecvTimeoutError::Disconnected) => std::process::exit(0),
        }
    };
    drop(slot);
    match answer {
        Some((true, _)) => {
            let words = dev.words.clone();
            crate::slots::with(|s| s.gpu = Some(dev));
            set_mode(Mode::Gpu, &format!("the check passed on {words}"));
        }
        Some((false, why)) => set_mode(Mode::Cpu, &why),
        None => set_mode(Mode::Cpu, "no answer to the GPU check in 3 s"),
    }
}

/// Asked to stop: every view closed, CEF shut down once they have gone
/// (else just out: shutting CEF down with a browser alive aborts).
fn quit() -> ! {
    views::close_all();
    let end = Instant::now() + Duration::from_millis(1500);
    while views::live() > 0 && Instant::now() < end {
        cef::do_message_loop_work();
        std::thread::sleep(Duration::from_millis(5));
    }
    if views::live() == 0 { cef::shutdown(); }
    std::process::exit(0);
}

fn start_cef() -> Result<(), String> {
    #[cfg(target_os = "macos")]
    crate::mac::host_app();
    let args = cef::args::Args::new();
    let mut app = crate::cef_app::NativeApp::new();
    // CEF's files sit next to the binary (native-v2/tools/stage-cef.mjs).
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_default();
    let cache = crate::common::cef_root();
    let _ = std::fs::create_dir_all(&cache);
    let mut settings = cef::Settings {
        no_sandbox: 1,
        windowless_rendering_enabled: 1,
        multi_threaded_message_loop: 0,
        // CEF says when it has work (cef_app's on_schedule_message_pump_work):
        // the loop sleeps until then (or a command), not on a 4 ms tick.
        external_message_pump: 1,
        root_cache_path: cef::CefString::from(cache.to_string_lossy().as_ref()),
        log_severity: cef::LogSeverity::WARNING,
        ..Default::default()
    };
    // macOS: the host is not the bundle's main executable, so CEF is told
    // where its helper is (the bundle's "<app> Helper.app", a copy of this
    // executable: stage-cef.mjs STAGE_HOST); it finds the GPU, Renderer…
    // variants beside it.
    #[cfg(target_os = "macos")]
    if let Some(helper) = mac_helper(&exe_dir) { settings.browser_subprocess_path = cef::CefString::from(helper.to_string_lossy().as_ref()); }
    // On macOS the framework finds its own resources; elsewhere they sit next to the binary.
    if !cfg!(target_os = "macos") {
        settings.resources_dir_path = cef::CefString::from(exe_dir.to_string_lossy().as_ref());
        settings.locales_dir_path = cef::CefString::from(exe_dir.join("locales").to_string_lossy().as_ref());
    }
    if cef::initialize(Some(args.as_main_args()), Some(&settings), Some(&mut app), std::ptr::null_mut()) == 1 { Ok(()) } else { Err("CEF did not start".into()) }
}

/// The bundle's base helper executable: Contents/Frameworks/<name> Helper.app/Contents/MacOS/<name> Helper.
#[cfg(target_os = "macos")]
fn mac_helper(exe_dir: &std::path::Path) -> Option<std::path::PathBuf> {
    let fw = exe_dir.parent()?.join("Frameworks");
    std::fs::read_dir(&fw).ok()?.flatten().find_map(|e| {
        let n = e.file_name().to_string_lossy().to_string();
        let stem = n.strip_suffix(" Helper.app")?.to_string();
        let exe = e.path().join("Contents").join("MacOS").join(format!("{stem} Helper"));
        exe.exists().then_some(exe)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_ask_for_now_keeps_the_later_one() {
        let t0 = Instant::now();
        let cap = t0 + MAX_SLEEP;
        let mut p = Pump { soon: false, at: None };
        // Chromium: a delayed task in 16 ms, then work for now.
        p.ask(16, t0);
        p.ask(0, t0);
        assert_eq!(p.due(t0, cap), t0);
        assert!(p.take(t0));
        // The work for now is done; the delayed one is still due at 16 ms, not at the safety net.
        assert_eq!(p.due(t0, cap), t0 + Duration::from_millis(16));
        let t1 = t0 + Duration::from_millis(16);
        assert!(p.take(t1));
        assert_eq!(p.due(t1, cap), cap);
        assert!(!p.take(t1));
    }

    #[test]
    fn it_looks_again_soon_after_work_then_less_and_less() {
        let quiet = Duration::from_micros(40);
        // A command, or a call that did something: soon.
        assert_eq!(next_poll(MAX_SLEEP, quiet, true), MIN_POLL);
        assert_eq!(next_poll(MAX_SLEEP, Duration::from_millis(12), false), MIN_POLL);
        // Then twice as late each quiet look, never past the safety net: an idle host wakes once a second.
        let mut p = MIN_POLL;
        let mut looks = 0;
        while p < MAX_SLEEP { p = next_poll(p, quiet, false); looks += 1; }
        assert_eq!(p, MAX_SLEEP);
        assert!(looks <= 7, "{looks}");
        assert_eq!(next_poll(MAX_SLEEP, quiet, false), MAX_SLEEP);
    }

    #[test]
    fn a_later_ask_replaces_the_older() {
        let t0 = Instant::now();
        let cap = t0 + MAX_SLEEP;
        let mut p = Pump { soon: false, at: None };
        p.ask(500, t0);
        p.ask(20, t0);
        assert_eq!(p.due(t0, cap), t0 + Duration::from_millis(20));
        p.ask(5000, t0);
        assert_eq!(p.due(t0, cap), cap);
        // Work done early (a command) leaves what is not due yet.
        p.ask(20, t0);
        assert!(!p.take(t0 + Duration::from_millis(5)));
        assert_eq!(p.due(t0, cap), t0 + Duration::from_millis(20));
    }
}
