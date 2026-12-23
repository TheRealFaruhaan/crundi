//! What a run says about itself in the redesigned factory screens (4a, 3.4):
//! its status, its dot, its one line, its times and figures, what it waits
//! for. Pure: JSON and "now" in, words out. The web's
//! app/vendor/crundi-factories.js and crundi-factory-bench.js, case for
//! case. `model.rs` keeps the words of the screens that stand today; the new
//! ones (P1f, P2g, N8) take theirs from here.

// The screens that draw these come after this file.
#![allow(dead_code)]

use super::model::{arr, b, iso_ms, n, s};
use chrono::{DateTime, Datelike, Days, Local, TimeZone, Timelike};
use serde_json::Value;

/// "1 step", "3 steps"; "1 person", "7 people".
pub fn plural(k: u64, one: &str, many: &str) -> String { format!("{k} {}", if k == 1 { one } else { many }) }

// ─── Times ───

const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

fn at<Z: TimeZone>(ms: f64, tz: &Z) -> Option<DateTime<Z>> { tz.timestamp_millis_opt(ms as i64).single() }

/// How many days `t` lies before today (0 today, and for a time to come).
fn days_back<Z: TimeZone>(t: &DateTime<Z>, now: &DateTime<Z>) -> i64 { (now.date_naive() - t.date_naive()).num_days().max(0) }

/// "Today", "Yesterday", "12 Dec".
pub fn day_word(ms: f64, now: f64) -> String { day_word_in(ms, now, &Local) }
fn day_word_in<Z: TimeZone>(ms: f64, now: f64, tz: &Z) -> String {
    let (Some(d), Some(n)) = (at(ms, tz), at(now, tz)) else { return String::new() };
    match days_back(&d, &n) { 0 => "Today".into(), 1 => "Yesterday".into(), _ => format!("{} {}", d.day(), MONTHS[d.month0() as usize]) }
}

/// When a run began: "Today 19:42", "Yesterday 19:42", "12 Dec 03:10".
pub fn when(iso: &str, now: f64) -> String { when_in(iso, now, &Local) }
fn when_in<Z: TimeZone>(iso: &str, now: f64, tz: &Z) -> String {
    let Some(ms) = iso_ms(iso) else { return String::new() };
    let Some(d) = at(ms, tz) else { return String::new() };
    format!("{} {:02}:{:02}", day_word_in(ms, now, tz), d.hour(), d.minute())
}

/// "just now", "12 min ago", "5 h ago", "yesterday", "4 days ago".
pub fn ago(iso: &str, now: f64) -> String {
    let Some(t) = iso_ms(iso) else { return String::new() };
    let x = ((now - t) / 1000.0).max(0.0) as u64;
    match x {
        0..=59 => "just now".into(),
        60..=3599 => format!("{} min ago", x / 60),
        3600..=86399 => format!("{} h ago", x / 3600),
        _ => match x / 86400 { 1 => "yesterday".into(), d => format!("{d} days ago") },
    }
}

/// The short form where a column has no room: "now", "12 min", "3 h",
/// "Yesterday", "20 Dec", "20 Dec 2025" (crundi-git.js ago()).
pub fn short_ago(ms: f64, now: f64) -> String { short_ago_in(ms, now, &Local) }
fn short_ago_in<Z: TimeZone>(ms: f64, now: f64, tz: &Z) -> String {
    let (Some(d), Some(n)) = (at(ms, tz), at(now, tz)) else { return String::new() };
    let x = ((now - ms) / 1000.0).max(0.0) as u64;
    if x < 60 { return "now".into(); }
    if x < 3600 { return format!("{} min", x / 60); }
    match days_back(&d, &n) {
        0 => format!("{} h", x / 3600),
        1 => "Yesterday".into(),
        _ => format!("{} {}{}", d.day(), MONTHS[d.month0() as usize], if d.year() == n.year() { String::new() } else { format!(" {}", d.year()) }),
    }
}

/// Milliseconds until `day_word`, `when` and `short_ago` would say another
/// day: the next local midnight. For a leaf that must not go stale.
pub fn to_midnight(now: f64) -> f64 { to_midnight_in(now, &Local) }
fn to_midnight_in<Z: TimeZone>(now: f64, tz: &Z) -> f64 {
    let day = 86_400_000.0;
    let next = at(now, tz).and_then(|d| d.date_naive().checked_add_days(Days::new(1))).and_then(|d| d.and_hms_opt(0, 0, 0)).and_then(|d| tz.from_local_datetime(&d).earliest());
    next.map(|t| t.timestamp_millis() as f64 - now).filter(|x| *x > 0.0).unwrap_or(day)
}

/// A timer's figure: "4:12", "1:06:30".
pub fn clock(ms: f64) -> String {
    let x = (ms.max(0.0) / 1000.0) as u64;
    let (h, m, x) = (x / 3600, x % 3600 / 60, x % 60);
    if h > 0 { format!("{h}:{m:02}:{x:02}") } else { format!("{m}:{x:02}") }
}

/// What is left of a wait: "2 h 5 min", "12 min", "40 s", "any moment".
pub fn left(iso: &str, now: f64) -> String { super::model::left(iso, now) }

// ─── Figures ───

/// "$3.12" ("" for no figure).
pub fn money(usd: Option<f64>) -> String { usd.filter(|x| x.is_finite()).map(|x| format!("${x:.2}")).unwrap_or_default() }

/// "0", "512 B", "1.5 KB", "3.0 GB".
pub fn size(bytes: f64) -> String {
    if bytes.is_nan() || bytes < 1.0 { return "0".into(); }
    let units = ["B", "KB", "MB", "GB"];
    let mut v = bytes;
    let mut i = 0;
    while v >= 1024.0 && i < 3 { v /= 1024.0; i += 1; }
    if i == 0 { format!("{v:.0} B") } else { format!("{v:.1} {}", units[i]) }
}

// ─── A run's status ───

const LIVE: [&str; 6] = ["starting", "running", "waiting", "paused", "crashed", "finishing"];

/// Not over: it has a place in "Running now".
pub fn is_live(run: &Value) -> bool { LIVE.contains(&s(run, "status").as_str()) }

fn status(st: &str) -> Option<&'static str> {
    Some(match st {
        "starting" => "Starting", "running" => "Running", "waiting" => "Waiting on you", "paused" => "Paused", "crashed" => "Crashed",
        "finishing" => "Finished: your decision", "finished" => "Finished", "stopped" => "Stopped", "failed" => "Failed",
        _ => return None,
    })
}
/// What a running run waits on (`waitingOn`), in words.
fn waiting(on: &str) -> Option<&'static str> {
    Some(match on {
        "ask" => "A question for you", "cap" => "Reached its limit", "manager" => "The Director is talking to you", "paused" => "Paused", "usage" => "Paused: usage limit",
        _ => return None,
    })
}
/// Paused, though the status still says running.
fn parked(run: &Value) -> bool { matches!(s(run, "waitingOn").as_str(), "paused" | "usage") }

/// The run's status in full, with what it waits for.
pub fn status_word(run: &Value) -> String {
    let (st, on) = (s(run, "status"), s(run, "waitingOn"));
    if st == "running" && !on.is_empty() { return waiting(&on).unwrap_or("Running").into(); }
    status(&st).map(Into::into).unwrap_or(st)
}

/// The one word of a live run where there is room for no more: its status,
/// never what it waits for.
pub fn live_word(run: &Value) -> &'static str {
    let st = s(run, "status");
    if st == "running" && !s(run, "waitingOn").is_empty() { return if parked(run) { "Paused" } else { "Waiting on you" }; }
    status(&st).unwrap_or("Running")
}

/// A saved factory's row while a run of it is on: "Running, r1".
pub fn saved_word(run: &Value) -> String {
    let id = run_short(run);
    if id.is_empty() { live_word(run).into() } else { format!("{}, {id}", live_word(run)) }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dot { Ok, Warn, Bad, Parked, Idle }

/// The run's dot, and whether somebody works (the server's `view.working`).
/// A run with only a wait out, or a server that does not say, is still.
pub fn run_dot(run: &Value) -> (Dot, bool) {
    let st = s(run, "status");
    let tone = s(&run["view"], "lineTone");
    let on = st == "running" && !s(run, "waitingOn").is_empty();
    if st == "crashed" || st == "failed" || tone == "bad" { return (Dot::Bad, false); }
    if st == "paused" || (on && parked(run)) { return (Dot::Parked, false); }
    if st == "waiting" || st == "finishing" || tone == "warn" || on { return (Dot::Warn, false); }
    if st == "running" || st == "starting" { return (Dot::Ok, run["view"]["working"] == Value::Bool(true)); }
    (Dot::Idle, false)
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Tone { #[default] Plain, Warn, Bad }

/// The one line of a run's row: the server's, or (an older server) one made
/// of its status and its task, or how it ended.
pub fn run_line(run: &Value) -> (String, Tone) {
    let v = &run["view"];
    let line = s(v, "line");
    if !line.is_empty() { return (line, match s(v, "lineTone").as_str() { "warn" => Tone::Warn, "bad" => Tone::Bad, _ => Tone::Plain }); }
    let (st, task) = (s(run, "status"), s(run, "task"));
    let word = status_word(run);
    let with_task = if task.is_empty() { word.clone() } else { format!("{word}, {task}") };
    if is_live(run) {
        let tone = if st == "crashed" { Tone::Bad } else if !s(run, "waitingOn").is_empty() || st == "waiting" || st == "finishing" { Tone::Warn } else { Tone::Plain };
        return (with_task, tone);
    }
    let how = s(&run["outcome"], "how");
    (if how.is_empty() { with_task } else { format!("{word}: {how}") }, if st == "failed" { Tone::Bad } else { Tone::Plain })
}

/// "r7", as the server names it ("" from an older one: never made here).
pub fn run_short(run: &Value) -> String {
    let own = s(run, "short");
    if own.is_empty() { s(&run["view"], "short") } else { own }
}

/// A run's time: `since` while its clock runs, else `ms` stands still.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct RunTime { pub ms: f64, pub since: Option<f64> }
impl RunTime {
    pub fn at(&self, now: f64) -> f64 { self.since.map(|t| (now - t).max(0.0)).unwrap_or(self.ms) }
}
/// The server's figures (paused time is left out of them); from an older
/// server, from the run's start to now or to its last change.
pub fn run_time(run: &Value, now: f64) -> RunTime {
    let f = &run["view"]["figures"];
    if f.is_object() { return RunTime { ms: n(f, "elapsedMs"), since: f["since"].as_f64() }; }
    let Some(a) = iso_ms(&s(run, "createdAt")) else { return RunTime::default() };
    if matches!(s(run, "status").as_str(), "running" | "starting") { return RunTime { ms: (now - a).max(0.0), since: Some(a) }; }
    RunTime { ms: (iso_ms(&s(run, "updatedAt")).unwrap_or(a) - a).max(0.0), since: None }
}

/// What the run has cost, when the server knows.
pub fn run_cost(run: &Value) -> Option<f64> { run["view"]["figures"]["costUsd"].as_f64().or_else(|| run["usage"]["costUsd"].as_f64()) }

/// Who paused it, and whether it carries on by itself ("" when not paused).
pub fn paused_text(p: &Value) -> String {
    if !p.is_object() { return String::new(); }
    let (by, reason) = (s(p, "by"), s(p, "reason"));
    if by == "usage" { return "Paused: usage reached the limit set for this run; it carries on by itself after the window resets".into(); }
    let head = match (by == "manager", reason.is_empty()) { (true, true) => "Paused by the Director".to_string(), (true, false) => format!("Paused by the Director: {reason}"), _ => "Paused".into() };
    if b(p, "resumeOnReset") { format!("{head}; it carries on by itself when the usage window resets") } else { head }
}

// ─── What it waits on you for ───

/// The items of `view.waiting` the server would take an answer to: of a
/// crashed run only its Recover, of one that is over none.
pub fn waiting_of(run: &Value) -> Vec<&Value> {
    if !is_live(run) { return vec![]; }
    let crashed = s(run, "status") == "crashed";
    arr(&run["view"], "waiting").iter().filter(|w| !crashed || s(w, "kind") == "crash").collect()
}

/// The wait line: its words, then the command they are about (set in mono),
/// then what follows it.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct WaitLine { pub words: String, pub code: String, pub more: String }
impl WaitLine {
    pub fn text(&self) -> String { format!("{}{}{}", self.words, self.code, self.more) }
}
fn or(a: String, z: &str) -> String { if a.is_empty() { z.into() } else { a } }
/// "Waiting for you: allow pnpm build and 1 more".
pub fn wait_line(run: &Value) -> Option<WaitLine> {
    if !run["view"].is_object() { return old_wait_line(run); }
    let list = waiting_of(run);
    let w = *list.first()?;
    let words = match s(w, "kind").as_str() {
        "crash" => return Some(WaitLine { words: format!("Crashed: {}", or(s(w, "sub"), "recover it to carry on")), ..Default::default() }),
        "permission" => "Waiting for you: allow ".to_string(),
        "ask" => format!("Waiting for your answer: {}", or(or(s(w, "title"), &s(w, "prompt")), "a question")),
        _ => format!("Waiting for you: {}", or(s(w, "title"), "a decision")),
    };
    let code = if s(w, "kind") == "permission" { or(or(s(w, "mono"), &s(w, "title")), "a command") } else { String::new() };
    let more = if list.len() > 1 { format!(" and {} more", list.len() - 1) } else { String::new() };
    Some(WaitLine { words, code, more })
}
/// From a server without a view: what the run itself says.
fn old_wait_line(run: &Value) -> Option<WaitLine> {
    if !is_live(run) { return None; }
    let (st, on, cap) = (s(run, "status"), s(run, "waitingOn"), b(run, "capHit"));
    if !matches!(st.as_str(), "crashed" | "finishing" | "waiting") && !cap && (on.is_empty() || parked(run)) { return None; }
    let q = if st == "crashed" { String::new() } else { arr(run, "asks").first().map(|a| s(a, "prompt")).unwrap_or_default() };
    let words = if !q.is_empty() { format!("Waiting for your answer: {q}") } else if cap && st != "crashed" { "Reached its limit".into() } else { status_word(run) };
    Some(WaitLine { words, ..Default::default() })
}

/// A timed wait's own words ("5 min left", "checking (2 tries so far)", what
/// a signal is waited for), and when it gives up ("" when it does not).
pub fn wait_words(w: &Value, now: f64) -> (String, String) {
    let kind = s(w, "kind");
    let head = match kind.as_str() {
        "time" | "until" => format!("{} left", left(&s(w, "deadline"), now)),
        "signal" => or(s(w, "what"), "waiting for a signal"),
        _ => format!("checking ({} so far)", plural(n(w, "tries") as u64, "try", "tries")),
    };
    let up = if kind == "command" || kind == "signal" { format!("Gives up in {}", left(&s(w, "timeoutAt"), now)) } else { String::new() };
    (head, up)
}

// ─── A saved factory ───

/// Its steps: Start and End are none (the server's `stepCount`); an older
/// server sends its node count only.
fn steps_of(f: &Value) -> String { plural(f["stepCount"].as_u64().unwrap_or_else(|| n(f, "nodeCount") as u64), "step", "steps") }
fn people_of(f: &Value) -> String { plural(n(f, "employeeCount") as u64, "person", "people") }

/// Its row's second line: "1 department, 7 people, 10 steps · edited 3 days ago".
pub fn list_words(f: &Value, now: f64) -> String {
    let deps = arr(f, "departments").len() as u64;
    let head = if deps > 0 { format!("{}, ", plural(deps, "department", "departments")) } else { String::new() };
    let edited = ago(&s(f, "updatedAt"), now);
    format!("{head}{}, {}{}", people_of(f), steps_of(f), if edited.is_empty() { String::new() } else { format!(" · edited {edited}") })
}

/// In a list to pick from: "2 departments, 7 people"; "7 people, 8 steps"
/// from a server that knows no departments.
pub fn people_words(f: &Value) -> String {
    match f["departments"].as_array().map(|d| d.len() as u64) {
        Some(0) => format!("No departments, {}", people_of(f)),
        Some(k) => format!("{}, {}", plural(k, "department", "departments"), people_of(f)),
        None => format!("{}, {}", people_of(f), steps_of(f)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{FixedOffset, Utc};
    use serde_json::json;

    const MIN: f64 = 60_000.0;
    const HOUR: f64 = 3_600_000.0;
    const DAY: f64 = 86_400_000.0;
    /// 2026-12-12 22:15 in UTC.
    fn now() -> f64 { iso_ms("2026-12-12T22:15:00Z").unwrap() }
    fn iso(ms_ago: f64) -> String { Utc.timestamp_millis_opt((now() - ms_ago) as i64).unwrap().to_rfc3339() }
    fn fixture(name: &str) -> Value {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../scripts/fixtures/factory-view").join(name);
        serde_json::from_str(&std::fs::read_to_string(&p).unwrap_or_else(|e| panic!("{}: {e}", p.display()))).unwrap()
    }

    #[test]
    fn ago_is_the_webs() {
        for (t, w) in [(30_000.0, "just now"), (12.0 * MIN, "12 min ago"), (5.0 * HOUR, "5 h ago"), (30.0 * HOUR, "yesterday"), (4.0 * DAY + 1000.0, "4 days ago"), (-5.0 * MIN, "just now")] { assert_eq!(ago(&iso(t), now()), w); }
        assert_eq!(ago("", now()), "");
        assert_eq!(ago("soon", now()), "");
    }

    #[test]
    fn when_names_the_day_by_the_calendar() {
        assert_eq!(when_in("2026-12-12T19:42:00Z", now(), &Utc), "Today 19:42");
        assert_eq!(when_in("2026-12-12T00:00:00Z", now(), &Utc), "Today 00:00");
        assert_eq!(when_in("2026-12-11T23:59:59Z", now(), &Utc), "Yesterday 23:59");
        assert_eq!(when_in("2026-12-10T03:10:00Z", now(), &Utc), "10 Dec 03:10");
        assert_eq!(when_in("", now(), &Utc), "");
        // The day is the reader's own: five hours east it is the 13th already.
        let east = FixedOffset::east_opt(5 * 3600).unwrap();
        assert_eq!(when_in("2026-12-12T18:30:00Z", now(), &east), "Yesterday 23:30");
        assert_eq!(when_in("2026-12-12T19:30:00Z", now(), &east), "Today 00:30");
    }

    #[test]
    fn short_ago_is_gits() {
        let f = |iso: &str| short_ago_in(iso_ms(iso).unwrap(), now(), &Utc);
        assert_eq!(f("2026-12-12T22:14:30Z"), "now");
        assert_eq!(f("2026-12-12T22:03:00Z"), "12 min");
        assert_eq!(f("2026-12-12T19:00:00Z"), "3 h");
        assert_eq!(f("2026-12-11T23:00:00Z"), "Yesterday");
        assert_eq!(f("2026-11-20T09:00:00Z"), "20 Nov");
        assert_eq!(f("2025-12-20T09:00:00Z"), "20 Dec 2025");
    }

    #[test]
    fn a_day_word_holds_until_midnight() {
        assert_eq!(to_midnight_in(now(), &Utc), 105.0 * MIN);
        assert_eq!(to_midnight_in(now(), &FixedOffset::east_opt(5 * 3600).unwrap()), 20.0 * HOUR + 45.0 * MIN);
        assert!(to_midnight(now()) > 0.0);
    }

    #[test]
    fn figures() {
        for (ms, w) in [(0.0, "0:00"), (-5.0, "0:00"), (252_999.0, "4:12"), (3_990_000.0, "1:06:30"), (36_000_000.0, "10:00:00")] { assert_eq!(clock(ms), w); }
        assert_eq!((money(Some(3.1)), money(Some(0.0)), money(None), money(Some(f64::NAN))), ("$3.10".into(), "$0.00".into(), String::new(), String::new()));
        for (x, w) in [(0.0, "0"), (512.0, "512 B"), (1536.0, "1.5 KB"), (5.0 * 1024.0 * 1024.0, "5.0 MB"), (3.0 * 1024f64.powi(3), "3.0 GB"), (5000.0 * 1024f64.powi(3), "5000.0 GB")] { assert_eq!(size(x), w); }
    }

    #[test]
    fn status_words() {
        let w = |st: &str, on: &str| status_word(&json!({ "status": st, "waitingOn": on }));
        assert_eq!(w("running", ""), "Running");
        assert_eq!(w("running", "ask"), "A question for you");
        assert_eq!(w("running", "manager"), "The Director is talking to you");
        assert_eq!(w("running", "usage"), "Paused: usage limit");
        assert_eq!(w("running", "something new"), "Running");
        assert_eq!(w("finishing", ""), "Finished: your decision");
        assert_eq!(w("failed", ""), "Failed");
        assert_eq!(w("hibernating", ""), "hibernating");
        let l = |st: &str, on: &str| live_word(&json!({ "status": st, "waitingOn": on }));
        assert_eq!((l("running", "usage"), l("running", "ask"), l("crashed", "ask"), l("hibernating", "")), ("Paused", "Waiting on you", "Crashed", "Running"));
        assert!(is_live(&json!({ "status": "finishing" })) && !is_live(&json!({ "status": "stopped" })) && !is_live(&json!({})));
    }

    #[test]
    fn a_saved_factorys_row_says_the_runs_own_state() {
        let r = |st: &str| saved_word(&json!({ "status": st, "short": "r1" }));
        assert_eq!((r("running"), r("crashed"), r("paused")), ("Running, r1".into(), "Crashed, r1".into(), "Paused, r1".into()));
        assert_eq!(saved_word(&json!({ "status": "crashed" })), "Crashed");
    }

    #[test]
    fn dots() {
        let d = |r: Value| run_dot(&r);
        assert_eq!(d(json!({ "status": "running", "view": { "working": true } })), (Dot::Ok, true));
        assert_eq!(d(json!({ "status": "running", "view": { "working": false } })), (Dot::Ok, false));
        // A server that does not say: still.
        assert_eq!(d(json!({ "status": "running" })), (Dot::Ok, false));
        assert_eq!(d(json!({ "status": "running", "waitingOn": "usage" })), (Dot::Parked, false));
        assert_eq!(d(json!({ "status": "running", "waitingOn": "ask" })), (Dot::Warn, false));
        assert_eq!(d(json!({ "status": "running", "view": { "lineTone": "warn", "working": true } })), (Dot::Warn, false));
        assert_eq!(d(json!({ "status": "paused", "view": { "lineTone": "bad" } })), (Dot::Bad, false));
        assert_eq!(d(json!({ "status": "finished" })), (Dot::Idle, false));
    }

    #[test]
    fn the_rows_of_the_shared_fixture() {
        let f = fixture("list-rows.json");
        let now = n(&f, "now");
        let r = arr(&f, "runs");
        assert_eq!(run_line(&r[0]), ("Web shell finished, Web tester working".into(), Tone::Plain));
        assert_eq!(run_dot(&r[0]), (Dot::Ok, true));
        assert_eq!((run_short(&r[0]), money(run_cost(&r[0]))), ("r7".into(), "$3.12".into()));
        assert_eq!(run_time(&r[0], now), RunTime { ms: 2_460_000.0, since: Some(1_797_804_270_000.0) });
        assert_eq!(clock(run_time(&r[0], now).at(now)), "41:00");
        assert_eq!((run_line(&r[1]).1, run_dot(&r[1]), status_word(&r[1])), (Tone::Warn, (Dot::Warn, false), "Finished: your decision".into()));
        assert_eq!((run_line(&r[2]), run_dot(&r[2])), (("Stopped unexpectedly".into(), Tone::Bad), (Dot::Bad, false)));
        // It does not run: its figure stands, whatever the time.
        assert_eq!(clock(run_time(&r[2], now).at(now + HOUR)), "35:00");
    }

    #[test]
    fn a_run_of_an_older_server() {
        let run = json!({ "status": "running", "task": "Fix the bubble", "createdAt": iso(10.0 * MIN), "updatedAt": iso(MIN), "usage": { "costUsd": 1.5 } });
        assert_eq!(run_line(&run), ("Running, Fix the bubble".into(), Tone::Plain));
        assert_eq!((run_time(&run, now()).at(now()), run_cost(&run), run_short(&run)), (10.0 * MIN, Some(1.5), String::new()));
        let over = json!({ "status": "stopped", "task": "x", "createdAt": iso(10.0 * MIN), "updatedAt": iso(MIN), "outcome": { "how": "You stopped it" } });
        assert_eq!((run_line(&over), run_time(&over, now())), (("Stopped: You stopped it".into(), Tone::Plain), RunTime { ms: 9.0 * MIN, since: None }));
        assert_eq!(run_line(&json!({ "status": "running", "waitingOn": "ask" })), ("A question for you".into(), Tone::Warn));
        assert_eq!(run_line(&json!({ "status": "failed" })), ("Failed".into(), Tone::Bad));
        assert_eq!((run_time(&json!({}), now()), run_cost(&json!({}))), (RunTime::default(), None));
    }

    #[test]
    fn paused() {
        assert_eq!(paused_text(&json!(null)), "");
        assert_eq!(paused_text(&json!({ "by": "user" })), "Paused");
        assert_eq!(paused_text(&json!({ "by": "manager" })), "Paused by the Director");
        assert_eq!(paused_text(&json!({ "by": "manager", "reason": "tests fail", "resumeOnReset": true })), "Paused by the Director: tests fail; it carries on by itself when the usage window resets");
        assert!(paused_text(&json!({ "by": "usage" })).starts_with("Paused: usage reached the limit"));
    }

    #[test]
    fn what_it_waits_for() {
        let mut run = fixture("waiting-kinds.json");
        let k = waiting_of(&run).len();
        assert!(k > 1);
        let l = wait_line(&run).unwrap();
        assert_eq!(l.words, "Waiting for you: allow ");
        assert!(!l.code.is_empty() && l.text().ends_with(&format!(" and {} more", k - 1)));
        // Crashed: only its Recover is taken. Over: nothing is.
        run["status"] = json!("crashed");
        assert!(waiting_of(&run).iter().all(|w| s(w, "kind") == "crash"));
        run["status"] = json!("stopped");
        assert_eq!(wait_line(&run), None);
        let one = |w: Value| wait_line(&json!({ "status": "running", "view": { "waiting": [w] } })).unwrap().text();
        assert_eq!(one(json!({ "kind": "ask", "title": "Which goes first?" })), "Waiting for your answer: Which goes first?");
        assert_eq!(one(json!({ "kind": "secret", "title": "DEPLOY_KEY" })), "Waiting for you: DEPLOY_KEY");
        assert_eq!(one(json!({ "kind": "permission" })), "Waiting for you: allow a command");
        assert_eq!(one(json!({ "kind": "crash" })), "Crashed: recover it to carry on");
        assert_eq!(wait_line(&json!({ "status": "running", "view": { "waiting": [] } })), None);
    }

    #[test]
    fn what_an_older_servers_run_waits_for() {
        let l = |r: Value| wait_line(&r).map(|x| x.text());
        assert_eq!(l(json!({ "status": "running" })), None);
        assert_eq!(l(json!({ "status": "running", "waitingOn": "paused" })), None);
        assert_eq!(l(json!({ "status": "running", "waitingOn": "ask", "asks": [{ "prompt": "Which one?" }] })).unwrap(), "Waiting for your answer: Which one?");
        assert_eq!(l(json!({ "status": "running", "capHit": { "which": "maxMinutes" } })).unwrap(), "Reached its limit");
        assert_eq!(l(json!({ "status": "crashed", "asks": [{ "prompt": "Which one?" }] })).unwrap(), "Crashed");
        assert_eq!(l(json!({ "status": "stopped", "capHit": true })), None);
    }

    #[test]
    fn timed_waits() {
        let w = |v: Value| wait_words(&v, now());
        assert_eq!(w(json!({ "kind": "time", "deadline": iso(-125.0 * MIN) })), ("2 h 5 min left".into(), String::new()));
        assert_eq!(w(json!({ "kind": "until", "deadline": iso(MIN) })).0, "any moment left");
        assert_eq!(w(json!({ "kind": "signal", "timeoutAt": iso(-40_000.0) })), ("waiting for a signal".into(), "Gives up in 40 s".into()));
        assert_eq!(w(json!({ "kind": "signal", "what": "the deploy", "timeoutAt": iso(-40_000.0) })).0, "the deploy");
        assert_eq!(w(json!({ "kind": "command", "tries": 1, "timeoutAt": iso(-12.0 * MIN) })), ("checking (1 try so far)".into(), "Gives up in 12 min".into()));
        assert_eq!(w(json!({ "kind": "command", "tries": 3, "timeoutAt": "" })).0, "checking (3 tries so far)");
    }

    #[test]
    fn a_saved_factorys_line() {
        let mut f = json!({ "updatedAt": iso(3.0 * DAY), "nodeCount": 10, "employeeCount": 7, "departments": ["Web shell"] });
        assert_eq!(list_words(&f, now()), "1 department, 7 people, 10 steps · edited 3 days ago");
        assert_eq!(people_words(&f), "1 department, 7 people");
        // Start and End are no steps: the server's count of them wins.
        f["stepCount"] = json!(8);
        assert_eq!(list_words(&f, now()), "1 department, 7 people, 8 steps · edited 3 days ago");
        f["departments"] = json!([]);
        assert_eq!(people_words(&f), "No departments, 7 people");
        f.as_object_mut().unwrap().remove("departments");
        assert_eq!(people_words(&f), "7 people, 8 steps");
        assert_eq!(list_words(&json!({ "employeeCount": 1, "nodeCount": 1 }), now()), "1 person, 1 step");
    }
}
