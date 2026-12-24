//! macOS: the slots' IOSurfaces as they come from the browser host
//! (docs/build/redesign-8-gpu.md 3.4). The app's bootstrap service
//! (browser-link's mach.rs) is checked in once, at the first `Hello`, and a
//! thread of its own waits on it in `mach_msg` (nothing wakes the UI). Each
//! message is a slot's port with its key; only the running host's are kept
//! (the sender's pid, from the audit trailer, against `set_host`), and a
//! port nobody took within a few seconds is let go, so nothing grows. The
//! link's reader takes a slot's surface by its key (`surface`) when its
//! `Ev::Slot` or `Ev::Probe` comes, which the host sends after the port.

use crundi_browser_link::mach::{self as link, Key, Message, Port};
use std::sync::{Condvar, Mutex, OnceLock};
use std::time::{Duration, Instant};

/// A port nobody took is kept this long.
const KEEP: Duration = Duration::from_secs(5);
/// At most this many wait at once (a host sends three per set).
const MOST: usize = 32;
/// How long `surface` waits for its port.
const WAIT: Duration = Duration::from_secs(1);

struct Waiting {
    /// The running host's pid (0: none yet, nothing is kept).
    host: u32,
    /// The ports that came, oldest first.
    ports: Vec<(Key, Port, Instant)>,
}

static WAITING: Mutex<Waiting> = Mutex::new(Waiting { host: 0, ports: Vec::new() });
static CAME: Condvar = Condvar::new();
static SERVICE: OnceLock<Result<String, String>> = OnceLock::new();

#[link(name = "IOSurface", kind = "framework")]
unsafe extern "C" {
    // Returns a retained IOSurfaceRef; the port is not consumed.
    fn IOSurfaceLookupFromMachPort(port: u32) -> *mut std::ffi::c_void;
}

/// The service's name for `Hello` (checked in and its thread started the first time; empty
/// when it could not be, and the check then fails on the first slot).
pub(crate) fn service() -> String {
    SERVICE.get_or_init(start).clone().unwrap_or_default()
}

fn start() -> Result<String, String> {
    let s = link::Service::check_in(&link::new_name()).inspect_err(|e| eprintln!("[browser] no mach service for the slots' surfaces: {e}"))?;
    let name = s.name().to_string();
    std::thread::Builder::new().name("browser-slot-ports".into()).spawn(move || receive(s)).map_err(|e| {
        eprintln!("[browser] no thread for the slots' surfaces: {e}");
        e.to_string()
    })?;
    Ok(name)
}

fn receive(s: link::Service) {
    loop {
        match s.receive() {
            Ok(Some(m)) => keep(m),
            Ok(None) => {}
            Err(e) => { eprintln!("[browser] the slots' service stopped: {e}"); return; }
        }
    }
}

/// A port that came: kept if the running host sent it (else its right goes with `m`).
fn keep(m: Message) {
    let mut w = WAITING.lock().unwrap();
    if w.host == 0 || m.pid != w.host as i32 { return; }
    let now = Instant::now();
    w.ports.retain(|(k, _, at)| *k != m.key && now.duration_since(*at) < KEEP);
    if w.ports.len() >= MOST { w.ports.remove(0); }
    w.ports.push((m.key, m.port, now));
    CAME.notify_all();
}

/// The host just started as `pid` (client.rs, before `Hello` goes to it): only its ports are
/// taken from now on; any an earlier host left go.
pub(crate) fn set_host(pid: u32) {
    let mut w = WAITING.lock().unwrap();
    w.host = pid;
    w.ports.clear();
}

/// The surface of slot `key` (view, set, slot; the check's is `gpu::PROBE_KEY`), its port
/// waited for up to 1 s. The port's right is let go here: the surface holds its own.
pub(crate) fn surface(key: Key) -> Result<gpui::PageSurface, String> {
    if service().is_empty() { return Err("no mach service for the slots' surfaces".into()); }
    let end = Instant::now() + WAIT;
    let mut w = WAITING.lock().unwrap();
    let port = loop {
        let now = Instant::now();
        w.ports.retain(|(_, _, at)| now.duration_since(*at) < KEEP);
        if let Some(i) = w.ports.iter().position(|(k, ..)| *k == key) { break w.ports.remove(i).1; }
        let left = end.saturating_duration_since(now);
        if left.is_zero() { return Err(format!("no surface came by the mach port for {key:?} in 1 s")); }
        w = CAME.wait_timeout(w, left).unwrap().0;
    };
    drop(w);
    let s = unsafe { IOSurfaceLookupFromMachPort(port.as_raw()) };
    drop(port);
    // SAFETY: a retained IOSurfaceRef (or null), whose one retain the PageSurface takes over.
    unsafe { gpui::PageSurface::from_retained(s) }.ok_or_else(|| "IOSurfaceLookupFromMachPort found no surface".to_string())
}
