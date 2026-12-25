//! The browser bridge (Desktop's, AREAS.md): off-screen Chromium browsers
//! (CEF), one per page, whose frames are drawn from page textures, with the
//! mouse, wheel and keys passed back, and the marks drawn over the page.
//!
//! Chromium runs in a process of its own, the browser host: its own
//! executable, `crundi-browser-host` (crates/browser-host), next to the
//! app's, started lazily when a page is first needed and stopped when no
//! page has been open for a while (client.rs). Only the host links libcef:
//! the app never maps it. The app keeps the same API as when CEF ran inside
//! it:
//!
//! - `engine`: the panels (drawer tabs, hidden browsers, widget panels):
//!   their state, devices, input, marks, console, network log, CDP;
//! - `frames`: live frames (a chat's embeds, Cru's screen, What's new);
//! - `view`: `PageView`, a GPUI view of one panel;
//! - `page`: each view's page texture, written from the frames' segment;
//! - `net`: the drawer's networks (the server's, through the host's socket);
//! - `shot`: a page's picture with its marks, and clearing browsing data;
//! - `client`: the host process and its link; `ipc`, `shm`, `proc`,
//!   `common` come from crates/browser-link (shared with the host).
//!
//! Nothing polls (ARCHITECTURE.md rule 6). The host's events, deferred calls
//! and timers wake the main thread through the waker its owner sets
//! (`set_waker`: the desktop area's pump task awaits it); the pump hands
//! them out there, and `next_due` says when a timer, the idle stop or a
//! panel's hide falls due, so the pump sleeps until then and no longer.
//! `later` runs a call on that thread after a while.

pub mod clip;
mod client;
pub mod engine;
mod hops;
pub use hops::pump_task_ran;
pub mod frames;
#[cfg(target_os = "macos")]
mod mach;
mod measure;
pub mod net;
pub mod page;
pub mod shot;
mod view;
pub use crundi_browser_link::{common, gpu, ipc, proc, shm};

pub use engine::{Ann, Device, Hooks, DEVICES};
pub use view::PageView;
pub use client::{boot, idle_for, idle_grace, retry as retry_host, set_idle_floor, set_keep_alive, set_warm, test_delay_next_start, unload_grace, warm, Boot};

use std::{cell::RefCell, time::{Duration, Instant}};

/// First thing in main, before GPUI. The app is never CEF: when it is
/// started as the browser host (`--browser-host`, as before the host had an
/// executable of its own) or as a CEF helper (`--type=…`), it becomes
/// `crundi-browser-host` with the same arguments (exec: the same PID on
/// Linux and macOS) and never returns. Otherwise nothing happens.
pub fn init_process() {
    let args: Vec<std::ffi::OsString> = std::env::args_os().skip(1).collect();
    let host = args.iter().any(|a| a == proc::FLAG);
    let helper = args.iter().any(|a| a.to_string_lossy().starts_with("--type="));
    if !host && !helper { return; }
    let exe = match proc::host_exe() {
        Ok(e) => e,
        Err(e) => { eprintln!("[browser] {e}"); std::process::exit(1) }
    };
    let mut cmd = std::process::Command::new(&exe);
    cmd.args(&args);
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        let e = cmd.exec();
        eprintln!("[browser] {} did not start: {e}", exe.display());
        std::process::exit(1)
    }
    #[cfg(not(unix))]
    {
        let code = cmd.status().map(|s| s.code().unwrap_or(1)).unwrap_or(1);
        std::process::exit(code)
    }
}

/// At the app's start (once GPUI's app exists): a browser host a crashed
/// run left is reaped, and stale CEF locks go. The host is not started (it
/// starts with the first page). `config_dir`: where its PID is kept. False:
/// no browser this run (CRUNDI_NO_BROWSER).
pub fn start(config_dir: &std::path::Path) -> bool {
    let ok = client::start(config_dir.to_path_buf());
    STARTED.with(|s| *s.borrow_mut() = ok);
    ok
}

thread_local! {
    static STARTED: RefCell<bool> = const { RefCell::new(false) };
    static TIMERS: RefCell<Vec<(Instant, u64, Box<dyn FnOnce()>, &'static std::panic::Location<'static>)>> = RefCell::new(Vec::new());
    static TIMER_SEQ: std::cell::Cell<u64> = const { std::cell::Cell::new(0) };
}

/// The browser is there to use (its host may not be running yet: it starts
/// on the first page). False when it can't start this run.
pub fn started() -> bool { STARTED.with(|s| *s.borrow()) && client::available() }

/// Run `f` on the main thread after `after` (at the pump after it is due).
#[track_caller]
pub fn later(after: Duration, f: impl FnOnce() + 'static) { later_id(after, f); }

/// `later`, with an id to `cancel` it by (a timeout that is moot once its
/// answer came must not wake the pump when it falls due: F155).
#[track_caller]
pub fn later_id(after: Duration, f: impl FnOnce() + 'static) -> u64 {
    let at = std::panic::Location::caller();
    let id = TIMER_SEQ.with(|s| { s.set(s.get() + 1); s.get() });
    TIMERS.with(|t| t.borrow_mut().push((Instant::now() + after, id, Box::new(f), at)));
    wake();
    id
}

/// A timer from `later_id` that has not run yet goes.
pub fn cancel(id: u64) { TIMERS.with(|t| t.borrow_mut().retain(|x| x.1 != id)); }

static WAKER: hops::Waker = hops::Waker::new();

/// Who wakes the main thread to pump (once, at start): called from any
/// thread when there is something for the pump (the host's events and
/// frames, a deferred call, a new timer). It must be cheap and never block.
/// A wake asked for before it is set is given as it is set (hops.rs).
pub fn set_waker(f: impl Fn() + Send + Sync + 'static) { WAKER.set(f); }

/// Ask for a pump soon (any thread).
pub fn wake() { WAKER.wake(); }

/// The pump's waker (hops.rs counts its calls).
pub(crate) fn waker() -> &'static hops::Waker { &WAKER }

/// When the pump must run next with nothing else waking it: the soonest
/// timer, the browser host's idle stop or its stop's deadline, a panel's
/// hide (None: nothing falls due).
pub fn next_due() -> Option<Instant> {
    let t = TIMERS.with(|t| t.borrow().iter().map(|x| x.0).min());
    [t, client::next_due(), engine::next_due()].into_iter().flatten().min()
}

/// Why a pump would run now (the test driver's diagnostics): the host's
/// events waiting, the timers due, the deferred calls.
pub fn waiting() -> Vec<String> {
    let now = Instant::now();
    let mut v = client::waiting();
    TIMERS.with(|t| for x in t.borrow().iter().filter(|x| x.0 <= now) { v.push(format!("timer:{}:{}", x.3.file().rsplit('/').next().unwrap_or(""), x.3.line())); });
    if engine::next_due().is_some_and(|t| t <= now) { v.push("engine-due".into()); }
    if client::next_due().is_some_and(|t| t <= now) { v.push("client-due".into()); }
    v
}

/// The pump (main thread, when woken or due): the calls deferred from the
/// window's handlers, the timers that are due, then the host's events.
pub fn pump() {
    engine::run_deferred();
    let now = Instant::now();
    let due: Vec<Box<dyn FnOnce()>> = TIMERS.with(|t| {
        let mut t = t.borrow_mut();
        let mut due = vec![];
        let mut i = 0;
        while i < t.len() { if t[i].0 <= now { due.push(t.remove(i).2); } else { i += 1; } }
        due
    });
    for f in due { f(); }
    client::pump();
    engine::sync_hidden();
}

/// The tests that pump take turns (the inbox is the process's).
#[cfg(test)]
pub(crate) static PUMP_TEST: std::sync::Mutex<()> = std::sync::Mutex::new(());

/// The browser host's state for the test driver (props "browserHost").
pub fn host_props() -> serde_json::Value { client::props() }

/// Stop the browser host now (the test driver; the idle stop does this by itself).
pub fn stop_host() { client::stop() }

/// Stop the browser host (after the window's loop ends).
pub fn shutdown() { client::shutdown(); }

#[cfg(test)]
mod tests {
    use super::{later, next_due, pump, set_waker};
    use std::{cell::Cell, rc::Rc, sync::atomic::{AtomicUsize, Ordering}, time::{Duration, Instant}};

    static WOKEN: AtomicUsize = AtomicUsize::new(0);

    /// Nothing polls: a timer wakes the pump once when asked for, says when
    /// it falls due, and runs at the pump after that (not before).
    #[test]
    fn a_timer_wakes_the_pump_and_says_when_it_is_due() {
        let _one = super::PUMP_TEST.lock().unwrap_or_else(|e| e.into_inner());
        set_waker(|| { WOKEN.fetch_add(1, Ordering::SeqCst); });
        // No browser host, no panel, no timer: nothing falls due.
        assert_eq!(next_due(), None);
        let before = WOKEN.load(Ordering::SeqCst);
        let ran = Rc::new(Cell::new(false));
        let r = ran.clone();
        let asked = Instant::now();
        later(Duration::from_millis(40), move || r.set(true));
        assert!(WOKEN.load(Ordering::SeqCst) > before, "asking for a timer wakes the pump");
        let due = next_due().expect("the timer falls due");
        assert!(due >= asked + Duration::from_millis(40) && due <= Instant::now() + Duration::from_millis(40));
        pump();
        assert!(!ran.get(), "not before it is due");
        std::thread::sleep(Duration::from_millis(45));
        pump();
        assert!(ran.get());
        assert_eq!(next_due(), None, "done: nothing more falls due");
    }
}
