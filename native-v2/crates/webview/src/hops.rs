//! A host message's way to its view, counted at each hop, and the wakers
//! that never lose a wake (redesign-8-gpu.md, the Windows drawer fault of
//! round 13: a drawer tab whose title, load and frames never came while the
//! page was on screen).
//!
//! The hops: the host sends (its `Stats`: `events`, `written`), the reader
//! thread reads (`read`), puts it in the inbox (`queued`) and wakes the main
//! thread (`wakes`, `wakesEarly` for one made before the waker was set);
//! the desktop area's pump task runs (`task`: in its window, without it,
//! or its window could not be reached), the pump takes the inbox
//! (`pumps`) and hands each message to its view's owner (`taken`) or drops
//! it, no one owning that view (`dropped`). Per view: what was read and
//! taken, the last of each, and when the first came (ms since the app
//! started). The first message read and taken for each view is logged once,
//! so one log tells where a view's messages stop. Counting only: nothing
//! here wakes or draws anything.

use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    sync::{atomic::{AtomicU64, Ordering}, Mutex, OnceLock},
    time::Instant,
};

type WakeFn = Box<dyn Fn() + Send + Sync>;

/// A waker set once, from any thread. A wake asked for before it is set is
/// kept and given as it is set, never lost.
pub(crate) struct Waker {
    f: OnceLock<WakeFn>,
    /// A wake came before the waker (the lock only before it is set: at start).
    pending: Mutex<bool>,
    calls: AtomicU64,
    early: AtomicU64,
}

impl Waker {
    pub(crate) const fn new() -> Self {
        Waker { f: OnceLock::new(), pending: Mutex::new(false), calls: AtomicU64::new(0), early: AtomicU64::new(0) }
    }

    /// The waker (the first one set stays); a wake that came before is given now.
    pub(crate) fn set(&self, f: impl Fn() + Send + Sync + 'static) {
        let give = {
            let mut p = self.pending.lock().unwrap();
            let _ = self.f.set(Box::new(f));
            std::mem::take(&mut *p)
        };
        if give { if let Some(w) = self.f.get() { w(); } }
    }

    /// Wake (any thread): now, or as soon as the waker is set.
    pub(crate) fn wake(&self) {
        self.calls.fetch_add(1, Ordering::Relaxed);
        if let Some(w) = self.f.get() { return w(); }
        let p = self.pending.lock().unwrap();
        // Set meanwhile: straight through; else noted for `set`, under the same lock.
        if self.f.get().is_some() { drop(p); if let Some(w) = self.f.get() { w(); } return; }
        let mut p = p;
        *p = true;
        self.early.fetch_add(1, Ordering::Relaxed);
    }

    pub(crate) fn calls(&self) -> u64 { self.calls.load(Ordering::Relaxed) }
    pub(crate) fn early(&self) -> u64 { self.early.load(Ordering::Relaxed) }
    pub(crate) fn is_set(&self) -> bool { self.f.get().is_some() }
}

static READ: AtomicU64 = AtomicU64::new(0);
static QUEUED: AtomicU64 = AtomicU64::new(0);
static PUMPS: AtomicU64 = AtomicU64::new(0);
static TAKEN: AtomicU64 = AtomicU64::new(0);
static DROPPED: AtomicU64 = AtomicU64::new(0);
static TASK_IN_WINDOW: AtomicU64 = AtomicU64::new(0);
static TASK_NO_WINDOW: AtomicU64 = AtomicU64::new(0);
static TASK_UNREACHED: AtomicU64 = AtomicU64::new(0);

/// One view's messages: read by the reader, taken by its owner.
#[derive(Default)]
struct ViewHops { read: u64, taken: u64, dropped: u64, late: u64, closed: bool, last_read: &'static str, last_taken: &'static str, first_read_ms: Option<u64>, first_taken_ms: Option<u64> }

/// Views kept (the newest; older ones go first).
const MAX_VIEWS: usize = 32;
static VIEWS: Mutex<BTreeMap<u64, ViewHops>> = Mutex::new(BTreeMap::new());

fn since_start() -> u64 {
    static T0: OnceLock<Instant> = OnceLock::new();
    T0.get_or_init(Instant::now).elapsed().as_millis() as u64
}

/// A message's kind ("Title", "LoadEnd").
pub(crate) fn kind(e: &crate::ipc::Ev) -> &'static str {
    use crate::ipc::Ev;
    match e {
        Ev::Shm { .. } => "Shm", Ev::Paint { .. } => "Paint", Ev::Loading { .. } => "Loading", Ev::LoadError { .. } => "LoadError",
        Ev::LoadEnd { .. } => "LoadEnd", Ev::Title { .. } => "Title", Ev::Address { .. } => "Address", Ev::Cursor { .. } => "Cursor",
        Ev::Console { .. } => "Console", Ev::Popup { .. } => "Popup", Ev::Scrolled { .. } => "Scrolled", Ev::Net { .. } => "Net",
        Ev::CdpResult { .. } => "CdpResult", Ev::Gone { .. } => "Gone", Ev::Closed { .. } => "Closed", Ev::Download { .. } => "Download",
        Ev::Downloaded { .. } => "Downloaded", Ev::Files { .. } => "Files", Ev::Menu { .. } => "Menu", Ev::Slot { .. } => "Slot",
        Ev::Unslot { .. } => "Unslot", Ev::Frame { .. } => "Frame", Ev::Ready { .. } => "Ready", Ev::Failed { .. } => "Failed",
        Ev::Stats { .. } => "Stats", Ev::Probe { .. } => "Probe", Ev::Mode { .. } => "Mode",
    }
}

fn view<R>(id: u64, f: impl FnOnce(&mut ViewHops) -> R) -> R {
    let mut v = VIEWS.lock().unwrap();
    if !v.contains_key(&id) && v.len() >= MAX_VIEWS { if let Some(&old) = v.keys().next() { v.remove(&old); } }
    f(v.entry(id).or_default())
}

/// The reader read a message (frames' messages counted, not named).
pub(crate) fn read(id: Option<u64>, kind: Option<&'static str>) {
    READ.fetch_add(1, Ordering::Relaxed);
    let (Some(id), Some(kind)) = (id, kind) else { return };
    let first = view(id, |v| {
        v.read += 1;
        v.last_read = kind;
        let first = v.first_read_ms.is_none();
        if first { v.first_read_ms = Some(since_start()); }
        first
    });
    if first { eprintln!("[browser] view {id}: the host's first message read ({kind})"); }
}

/// The reader put a message in the inbox.
pub(crate) fn queued() { QUEUED.fetch_add(1, Ordering::Relaxed); }

/// The pump took the inbox.
pub(crate) fn pumped() { PUMPS.fetch_add(1, Ordering::Relaxed); }

/// A view's message handed to its owner (`by`: "panel 0", "frame k").
pub(crate) fn taken(id: u64, kind: &'static str, by: &dyn Fn() -> String) {
    TAKEN.fetch_add(1, Ordering::Relaxed);
    let first = view(id, |v| {
        v.taken += 1;
        v.last_taken = kind;
        let first = v.first_taken_ms.is_none();
        if first { v.first_taken_ms = Some(since_start()); }
        first
    });
    if first { eprintln!("[browser] view {id}: its first message taken by {} ({kind})", by()); }
}

/// The app closed view `id` (its late messages are not a fault).
pub(crate) fn closed(id: u64) { view(id, |v| v.closed = true); }

/// A view's message no one owns: late (the app closed it), or dropped for
/// a view the app never closed (the first per view logged).
pub(crate) fn dropped(id: u64, kind: &str) {
    let (lost, first) = view(id, |v| if v.closed { v.late += 1; (false, false) } else { v.dropped += 1; (true, v.dropped == 1) });
    if lost { DROPPED.fetch_add(1, Ordering::Relaxed); }
    if first { eprintln!("[browser] view {id}: a message for a view no one owns, dropped ({kind})"); }
}

/// The desktop area's pump task ran: in its window, with no window, or
/// with a window it could not reach (its messages then taken without it).
pub fn pump_task_ran(window: bool, reached: bool) {
    match (window, reached) {
        (_, true) => TASK_IN_WINDOW.fetch_add(1, Ordering::Relaxed),
        (false, false) => TASK_NO_WINDOW.fetch_add(1, Ordering::Relaxed),
        (true, false) => {
            if TASK_UNREACHED.fetch_add(1, Ordering::Relaxed) == 0 { eprintln!("[native] the pump could not reach its window: the browser's messages are taken without it"); }
            0
        }
    };
}

/// The driver's view ("browserHost"."link").
pub(crate) fn props() -> Value {
    let views: serde_json::Map<String, Value> = VIEWS.lock().unwrap().iter().map(|(id, v)| (id.to_string(), json!({
        "read": v.read, "taken": v.taken, "dropped": v.dropped, "late": v.late, "closed": v.closed, "lastRead": v.last_read, "lastTaken": v.last_taken,
        "firstReadMs": v.first_read_ms, "firstTakenMs": v.first_taken_ms,
    }))).collect();
    json!({
        "read": READ.load(Ordering::Relaxed), "queued": QUEUED.load(Ordering::Relaxed),
        "wakes": crate::waker().calls(), "wakesEarly": crate::waker().early(), "waker": crate::waker().is_set(),
        "pageWakes": crate::page::waker().calls(), "pageWakesEarly": crate::page::waker().early(), "pageWaker": crate::page::waker().is_set(),
        "task": { "inWindow": TASK_IN_WINDOW.load(Ordering::Relaxed), "noWindow": TASK_NO_WINDOW.load(Ordering::Relaxed), "unreached": TASK_UNREACHED.load(Ordering::Relaxed) },
        "pumps": PUMPS.load(Ordering::Relaxed), "taken": TAKEN.load(Ordering::Relaxed), "dropped": DROPPED.load(Ordering::Relaxed),
        "nowMs": since_start(),
        "views": views,
    })
}

#[cfg(test)]
mod tests {
    use super::Waker;
    use std::sync::{atomic::{AtomicUsize, Ordering}, Arc};

    /// A wake before the waker is set is given as it is set, once; later
    /// wakes go straight through.
    #[test]
    fn a_wake_before_the_waker_is_set_is_not_lost() {
        static W: Waker = Waker::new();
        let n = Arc::new(AtomicUsize::new(0));
        W.wake();
        W.wake();
        assert_eq!((W.calls(), W.early(), W.is_set()), (2, 2, false));
        let m = n.clone();
        W.set(move || { m.fetch_add(1, Ordering::SeqCst); });
        assert_eq!(n.load(Ordering::SeqCst), 1, "the early wakes given once, as it was set");
        W.wake();
        assert_eq!(n.load(Ordering::SeqCst), 2);
        // A second waker does not replace the first, and gives nothing pending.
        W.set(|| panic!("not this one"));
        W.wake();
        assert_eq!((n.load(Ordering::SeqCst), W.early()), (3, 2));
    }

    /// Set from another thread while wakes come: every wake reaches it once it is set.
    #[test]
    fn wakes_racing_the_set_are_never_lost() {
        for _ in 0..200 {
            let w: &'static Waker = Box::leak(Box::new(Waker::new()));
            let n: &'static AtomicUsize = Box::leak(Box::new(AtomicUsize::new(0)));
            let t = std::thread::spawn(move || w.wake());
            w.set(move || { n.fetch_add(1, Ordering::SeqCst); });
            t.join().unwrap();
            assert!(n.load(Ordering::SeqCst) >= 1, "the one wake reached the waker");
        }
    }
}
