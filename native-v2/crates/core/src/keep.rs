//! Which projects the client keeps live, and until when (docs/build/redesign-8-2.md
//! 3.3 and 7.2): pure, the clock given, so it is tested with a made-up one.
//!
//! The rule, in this order:
//! 1. An open project is always kept. Several can be open at once: the main
//!    window's, and each project with a panel in a window of its own
//!    (docs/build/redesign-8-windows.md 3.6), so "open" is each entry's own
//!    mark, not one name.
//! 2. Then the projects with something running, for as long as it runs: a
//!    chat working or waiting (Working) before a running terminal before a
//!    running service; among the same, the last left first.
//! 3. Then those with nothing running, the last left first: at most
//!    [KEPT_IDLE], each for [KEPT_IDLE_FOR] after it was left (or fell idle
//!    in the background: the caller moves `left_at` then).
//! 4. Never more than [KEPT_MOST] besides the open ones: over it, the last of
//!    that order goes.

use serde_json::Value;
use std::time::{Duration, Instant};

/// What a project has running, ordered: the last is kept first.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash, Default)]
pub enum Busy {
    #[default]
    Idle,
    Service,
    Terminal,
    Working,
}

/// One project the client holds something of.
#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub project: String,
    pub busy: Busy,
    /// When it was left, or fell idle while not open (its 10 minutes start then).
    pub left_at: Instant,
    /// Shown now: the main window's project, or one with a panel window.
    pub open: bool,
}

/// What [plan] says: the projects to let go now, and the next moment to ask
/// again (an idle one's time running out; None: nothing to expire).
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Plan {
    pub let_go: Vec<String>,
    pub next: Option<Instant>,
}

pub const KEPT_MOST: usize = 8;
pub const KEPT_IDLE: usize = 3;
pub const KEPT_IDLE_FOR: Duration = Duration::from_secs(10 * 60);

/// The projects to keep, in the rule's order (the open ones first), then
/// those to let go.
pub fn order(entries: &[Entry], now: Instant) -> (Vec<String>, Vec<String>) {
    let mut kept: Vec<String> = vec![];
    let mut gone: Vec<String> = vec![];
    for e in entries.iter().filter(|e| e.open) { if !kept.contains(&e.project) { kept.push(e.project.clone()); } }
    let open = kept.len();
    let mut rest: Vec<&Entry> = entries.iter().filter(|e| !e.open && !kept.contains(&e.project)).collect();
    // Busiest first; among the same, the last left first.
    rest.sort_by(|a, b| b.busy.cmp(&a.busy).then(b.left_at.cmp(&a.left_at)));
    let mut idle = 0;
    for e in rest {
        if kept.contains(&e.project) || gone.contains(&e.project) { continue; }
        let room = kept.len() - open < KEPT_MOST;
        let ok = room && (e.busy != Busy::Idle || (idle < KEPT_IDLE && now.saturating_duration_since(e.left_at) < KEPT_IDLE_FOR));
        if ok {
            if e.busy == Busy::Idle { idle += 1; }
            kept.push(e.project.clone());
        } else {
            gone.push(e.project.clone());
        }
    }
    (kept, gone)
}

/// The rule: what goes now, and when to ask again.
pub fn plan(entries: &[Entry], now: Instant) -> Plan {
    let (kept, let_go) = order(entries, now);
    let next = entries.iter()
        .filter(|e| !e.open && e.busy == Busy::Idle && kept.contains(&e.project))
        .map(|e| e.left_at + KEPT_IDLE_FOR)
        .min();
    Plan { let_go, next }
}

/// What runs in project `alias` (any case), from the event stream's state, which has every project's:
/// a chat working, waiting or asking (`terminals[].agentState`) or a factory run (the state lists only
/// active runs) is Working; a running terminal that is not a chat is Terminal; a running service is
/// Service. An idle chat is not running: its project's time starts when it falls idle.
pub fn busy(alias: &str, terminals: &[Value], services: &[Value], factory_runs: &[Value]) -> Busy {
    let k = alias.to_lowercase();
    let s = |v: &Value, f: &str| v.get(f).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let mine = |v: &&Value, f: &str| s(v, f).to_lowercase() == k;
    let running: Vec<&Value> = terminals.iter().filter(|t| mine(t, "project") && s(t, "status") == "running" && s(t, "kind") != "parked").collect();
    if factory_runs.iter().any(|r| mine(&r, "project")) || running.iter().any(|t| matches!(s(t, "agentState").as_str(), "working" | "waiting" | "needs-input")) {
        return Busy::Working;
    }
    if running.iter().any(|t| s(t, "kind") != "ui") { return Busy::Terminal; }
    if services.iter().any(|v| mine(&v, "alias") && s(v, "status") == "running") { return Busy::Service; }
    Busy::Idle
}

#[cfg(test)]
mod tests {
    use super::{busy, order, plan, Busy, Entry, Plan, KEPT_IDLE_FOR, KEPT_MOST};
    use std::time::{Duration, Instant};

    fn e(p: &str, busy: Busy, left: Instant, open: bool) -> Entry { Entry { project: p.into(), busy, left_at: left, open } }
    const MIN: Duration = Duration::from_secs(60);

    #[test]
    fn the_open_one_is_always_kept_and_nothing_expires_without_idle_ones() {
        let t0 = Instant::now();
        assert_eq!(plan(&[e("a", Busy::Idle, t0, true)], t0 + 60 * MIN), Plan::default());
        assert_eq!(plan(&[], t0), Plan::default());
    }

    #[test]
    fn idle_ones_last_left_first_three_for_ten_minutes() {
        let t0 = Instant::now();
        let es = vec![
            e("open", Busy::Idle, t0, true),
            e("i1", Busy::Idle, t0 + MIN, false),
            e("i2", Busy::Idle, t0 + 2 * MIN, false),
            e("i3", Busy::Idle, t0 + 3 * MIN, false),
            e("i4", Busy::Idle, t0 + 4 * MIN, false),
        ];
        let now = t0 + 5 * MIN;
        let p = plan(&es, now);
        assert_eq!(p.let_go, vec!["i1"], "the fourth idle one, left first, goes");
        assert_eq!(p.next, Some(t0 + 2 * MIN + KEPT_IDLE_FOR), "the oldest kept idle one runs out first");
        assert_eq!(order(&es, now).0, vec!["open", "i4", "i3", "i2"]);
        // At that moment it goes; then the next.
        let p = plan(&es, t0 + 2 * MIN + KEPT_IDLE_FOR);
        assert_eq!(p.let_go, vec!["i2", "i1"]);
        assert_eq!(p.next, Some(t0 + 3 * MIN + KEPT_IDLE_FOR));
        // All run out: nothing to wait for.
        let p = plan(&es, t0 + 60 * MIN);
        assert_eq!((p.let_go.len(), p.next), (4, None));
    }

    #[test]
    fn running_ones_are_kept_as_long_as_they_run_busiest_first() {
        let t0 = Instant::now();
        let es = vec![
            e("open", Busy::Idle, t0, true),
            e("svc", Busy::Service, t0, false),
            e("term", Busy::Terminal, t0, false),
            e("chat", Busy::Working, t0, false),
            e("idle", Busy::Idle, t0, false),
        ];
        let now = t0 + 60 * MIN;
        assert_eq!(order(&es, now), (vec!["open".into(), "chat".into(), "term".into(), "svc".into()], vec!["idle".into()]));
        assert_eq!(plan(&es, now).next, None, "a running one has no end the plan can name");
    }

    #[test]
    fn never_more_than_eight_besides_the_open_ones() {
        let t0 = Instant::now();
        let mut es = vec![e("open", Busy::Idle, t0, true)];
        for i in 0..10 { es.push(e(&format!("w{i}"), Busy::Working, t0 + i * MIN, false)); }
        es.push(e("t", Busy::Terminal, t0 + 20 * MIN, false));
        let (kept, gone) = order(&es, t0 + 21 * MIN);
        assert_eq!(kept.len(), 1 + KEPT_MOST);
        // The last of the order go: the terminal, then the working ones left first.
        assert_eq!(gone, vec!["w1", "w0", "t"]);
    }

    /// A project with a panel in a window of its own counts as open too: more
    /// than one open, none of them counted in the eight, none let go.
    #[test]
    fn several_open_projects() {
        let t0 = Instant::now();
        let mut es = vec![e("main", Busy::Idle, t0, true), e("panel", Busy::Idle, t0, true)];
        for i in 0..9 { es.push(e(&format!("w{i}"), Busy::Working, t0 + i * MIN, false)); }
        let (kept, gone) = order(&es, t0 + 60 * MIN);
        assert_eq!(&kept[..2], ["main", "panel"]);
        assert_eq!(kept.len(), 2 + KEPT_MOST);
        assert_eq!(gone, vec!["w0"]);
        // An open one is never an idle one that runs out.
        assert_eq!(plan(&es[..2], t0 + 60 * MIN), Plan::default());
    }

    #[test]
    fn what_runs_from_the_state() {
        use serde_json::json;
        let t = vec![
            json!({ "project": "Chat", "kind": "ui", "status": "running", "agentState": "waiting" }),
            json!({ "project": "idle", "kind": "ui", "status": "running", "agentState": "idle" }),
            json!({ "project": "term", "kind": "normal", "status": "running" }),
            json!({ "project": "gone", "kind": "normal", "status": "exited" }),
            json!({ "project": "parked", "kind": "parked", "status": "running", "agentState": "working" }),
        ];
        let svc = vec![json!({ "alias": "svc", "status": "running" }), json!({ "alias": "idle", "status": "stopped" })];
        let runs = vec![json!({ "project": "fac", "status": "paused" })];
        let b = |a: &str| busy(a, &t, &svc, &runs);
        assert_eq!(b("chat"), Busy::Working, "any case, a chat waiting on someone");
        assert_eq!(b("fac"), Busy::Working, "an active factory run");
        assert_eq!(b("term"), Busy::Terminal);
        assert_eq!(b("svc"), Busy::Service);
        for a in ["idle", "gone", "parked", "none"] { assert_eq!(b(a), Busy::Idle, "{a}"); }
    }
}
