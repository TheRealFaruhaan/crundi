//! What a row of the list says: a saved factory, a run, a trigger, a template.
//! Pure: the server's JSON, "now" and where the person is in, words out. The
//! web's crundi-factories.js (`factoryItem`, `runRow`, `triggerRow`, `sorted`,
//! `runMatches`), case for case.

use super::super::{answers::{arr, b, iso_ms, n, s, COLUMNS, DAYS}, words};
use chrono::{DateTime, Datelike, Days, TimeZone};
use crundi_core::{flow::live::{self, Dot, Tone}, time};
use serde_json::Value;

/// "Today 00:18", in this PC's time ("" for a time that is not one).
pub fn when(iso: &str, now: f64) -> String { iso_ms(iso).map(|t| time::when(&chrono::Local, t as i64, now as i64)).unwrap_or_default() }

/// The words of the design system's dots.
pub fn dot(d: Dot) -> &'static str { match d { Dot::Ok => "ok", Dot::Warn => "warn", Dot::Bad => "bad", Dot::Parked => "parked", _ => "idle" } }
fn tone(t: Tone) -> &'static str { match t { Tone::Warn => "warn", Tone::Bad => "bad", _ => "" } }

// ─── A run ───

/// A run's row. Its dot is still and its time stands: it is what the last
/// answer said.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct RunLine {
    pub id: String,
    pub name: String,
    pub short: String,
    pub task: String,
    /// Said before its line where every project's runs stand together.
    pub project: String,
    pub line: String,
    pub tone: &'static str,
    pub dot: &'static str,
    pub at: String,
    pub took: String,
    pub cost: String,
    pub narrow: bool,
}

/// `now`: when the answer that brought it came.
pub fn run(r: &Value, project: bool, narrow: bool, now: f64) -> RunLine {
    let (line, t) = words::run_line(r);
    let name = s(r, "factoryName");
    RunLine {
        id: s(r, "id"), name: if name.is_empty() { "Factory".into() } else { name }, short: live::short(r), task: s(r, "task"),
        project: if project { s(r, "project") } else { String::new() }, line, tone: tone(t), dot: dot(words::run_dot(r).0),
        at: when(&s(r, "createdAt"), now), took: live::work_time(words::run_figures(r, now).elapsed_at(now as i64)), cost: words::run_cost(r).map(live::money).unwrap_or_default(), narrow,
    }
}

/// The filters of All runs, by name and words.
pub const FILTERS: [(&str, &str); 9] = [("all", "All"), ("running", "Running"), ("you", "Waiting on you"), ("paused", "Paused"), ("crashed", "Crashed"), ("finishing", "Finished: your decision"), ("finished", "Finished"), ("stopped", "Stopped"), ("failed", "Failed")];

pub fn matches(r: &Value, k: &str) -> bool {
    let (st, on) = (s(r, "status"), s(r, "waitingOn"));
    match k {
        "all" => true,
        "you" => st == "waiting" || (st == "running" && !on.is_empty() && on != "paused" && on != "usage") || s(&r["view"], "lineTone") == "warn",
        "running" => st == "running" || st == "starting",
        _ => st == k,
    }
}

// ─── A saved factory ───

/// What its row says at the right: a dot ("" for none), words, and a figure.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct End { pub dot: &'static str, pub text: String, pub mono: String }

#[derive(Clone, Default, PartialEq, Debug)]
pub struct Saved {
    pub id: String,
    pub name: String,
    pub sub: String,
    /// It has departments: a crown for its icon.
    pub crown: bool,
    pub end: End,
    /// The chosen one: opened, with what follows.
    pub open: bool,
    pub desc: String,
    pub departments: Vec<String>,
    pub ready: bool,
    pub to_fix: usize,
    /// Its run that is on: its id, and the short one.
    pub run: Option<(String, String)>,
}

fn is_live(r: &Value) -> bool { live::active(&s(r, "status")) }
fn of<'a>(runs: &'a [Value], id: &str) -> impl Iterator<Item = &'a Value> { let id = id.to_string(); runs.iter().filter(move |r| s(r, "factoryId") == id) }

/// `runs`: None when they are not known (nothing is said of them then).
pub fn saved(f: &Value, runs: Option<&[Value]>, open: bool, now: f64) -> Saved {
    let id = s(f, "id");
    let all = runs.unwrap_or(&[]);
    let (on, last) = (of(all, &id).find(|r| is_live(r)), of(all, &id).next());
    let end = match (on, last) {
        (Some(r), _) => {
            let short = live::short(r);
            End { dot: dot(words::run_dot(r).0), text: format!("{}{}", words::live_word(r), if short.is_empty() { "" } else { ", " }), mono: short }
        }
        (None, Some(r)) => End { dot: dot(words::run_dot(r).0), text: String::new(), mono: when(&s(r, "createdAt"), now) },
        _ => End { text: if runs.is_some() { "Never run".into() } else { String::new() }, ..Default::default() },
    };
    Saved {
        name: s(f, "name"), sub: words::list_words(f, now), crown: !arr(f, "departments").is_empty(), end, open,
        desc: s(f, "description"), departments: arr(f, "departments").iter().filter_map(|d| d.as_str().map(Into::into)).collect(),
        ready: b(f, "runnable"), to_fix: n(f, "errorCount") as usize, run: on.map(|r| (s(r, "id"), live::short(r))), id,
    }
}

/// The saved factories as listed: those the filter finds (name, description,
/// departments, people), by name, or by their last run (then by their change).
pub fn sorted<'a>(list: &'a [Value], runs: &[Value], filter: &str, by_name: bool) -> Vec<&'a Value> {
    let q = filter.trim().to_lowercase();
    let has = |x: &Value| x.as_str().is_some_and(|x| x.to_lowercase().contains(&q));
    let mut out: Vec<&Value> = list.iter().filter(|f| q.is_empty() || has(&f["name"]) || has(&f["description"]) || arr(f, "departments").iter().chain(arr(f, "people")).any(has)).collect();
    if by_name { out.sort_by_key(|f| (s(f, "name").to_lowercase(), s(f, "name"))); return out; }
    let last = |f: &Value| of(runs, &s(f, "id")).next().map(|r| s(r, "createdAt"));
    // (Newest first; one that never ran after all that did.)
    out.sort_by_cached_key(|f| std::cmp::Reverse((last(f), s(f, "updatedAt"))));
    out
}

/// The foot: how many of them run now.
pub fn running(list: &[Value], runs: &[Value]) -> usize {
    list.iter().filter(|f| of(runs, &s(f, "id")).find(|r| is_live(r)).is_some_and(|r| matches!(words::live_word(r), "Running" | "Starting"))).count()
}

// ─── A trigger ───

#[derive(Clone, Default, PartialEq, Debug)]
pub struct Trigger { pub id: String, pub kind: String, pub name: String, pub sub: String, pub on: bool, pub end: End }

fn column(k: &str) -> String { COLUMNS.iter().find(|c| c.0 == k).map(|c| c.1.to_string()).unwrap_or_else(|| k.to_string()) }

/// When it fires: "At 02:00 on Mon, Tue", "When a card enters To do".
pub fn trigger_when(t: &Value) -> String {
    let w = match s(t, "kind").as_str() {
        "schedule" => {
            let days: Vec<&str> = arr(&t["schedule"], "days").iter().filter_map(|d| DAYS.get(d.as_u64()? as usize).copied()).collect();
            format!("At {}{}", s(&t["schedule"], "at"), if !days.is_empty() && days.len() < 7 { format!(" on {}", days.join(", ")) } else { " every day".into() })
        }
        "kanban" => format!("When a card enters {}", column(&s(&t["kanban"], "status"))),
        _ => "When its webhook is called".into(),
    };
    let needs = s(t, "needsCards");
    if needs.is_empty() { w } else { format!("{w}, if {} has a card", column(&needs)) }
}

/// A schedule's next time after now.
fn next_at<Tz: TimeZone>(t: &Value, now: &DateTime<Tz>) -> Option<DateTime<Tz>> {
    if s(t, "kind") != "schedule" { return None; }
    let at = chrono::NaiveTime::parse_from_str(&s(&t["schedule"], "at"), "%H:%M").ok()?;
    let days: Vec<u64> = arr(&t["schedule"], "days").iter().filter_map(|d| d.as_u64()).collect();
    (0..8).find_map(|i| {
        let day = now.date_naive().checked_add_days(Days::new(i))?;
        let d = now.timezone().from_local_datetime(&day.and_time(at)).earliest()?;
        (d > *now && (days.is_empty() || days.contains(&(day.weekday().num_days_from_sunday() as u64)))).then_some(d)
    })
}

/// Its row, with the time words of the zone `tz`. `factory`: its factory's name ("" when it is not there).
pub fn trigger<Tz: TimeZone>(t: &Value, factory: &str, tz: &Tz, now: f64) -> Trigger where Tz::Offset: std::fmt::Display {
    let on = b(t, "enabled");
    let word = |ms: i64| match tz.timestamp_millis_opt(ms).earliest() {
        Some(d) if time::day_word(tz, ms, now as i64) == "Today" => d.format("%H:%M").to_string(),
        _ => time::day_word(tz, ms, now as i64),
    };
    // Its hour, with the weekday when that is not today (the web's).
    let at = tz.timestamp_millis_opt(now as i64).earliest();
    let next = at.as_ref().filter(|_| on).and_then(|a| next_at(t, a)).map(|d| d.format(if at.as_ref().is_some_and(|a| a.date_naive() == d.date_naive()) { "%H:%M" } else { "%a %H:%M" }).to_string());
    let last = arr(t, "history").first().and_then(|h| iso_ms(&s(h, "at")));
    let (text, mono) = match (on, next, last) {
        (false, ..) => ("Paused", String::new()),
        (_, Some(d), _) => ("Next ", d),
        (_, _, Some(ms)) => ("Last ", word(ms as i64)),
        _ => ("Never fired", String::new()),
    };
    let (when, waiting) = (trigger_when(t), arr(t, "queue").len());
    let small = |w: &str| { let mut c = w.chars(); c.next().map(|x| x.to_lowercase().chain(c).collect::<String>()).unwrap_or_default() };
    let name = s(t, "name");
    Trigger {
        id: s(t, "id"), kind: s(t, "kind"), sub: format!("{}{}", if factory.is_empty() { when.clone() } else { format!("{factory}, {}", small(&when)) }, if waiting > 0 { format!(", {waiting} waiting") } else { String::new() }),
        name: if name.is_empty() { when } else { name }, on, end: End { dot: if on { "ok" } else { "idle" }, text: text.into(), mono },
    }
}

// ─── A template ───

#[derive(Clone, Default, PartialEq, Debug)]
pub struct Template { pub id: String, pub name: String, pub good_for: String, pub tip: String, pub busy: bool }

pub fn template(t: &Value, busy: bool) -> Template {
    let team: Vec<&str> = arr(t, "team").iter().filter_map(|x| x.as_str()).collect();
    let tip = format!("{}{}", s(t, "description"), if t["team"].is_array() { format!("\nTeam: {}", ["Director"].into_iter().chain(team).collect::<Vec<_>>().join(", ")) } else { String::new() });
    Template { id: s(t, "id"), name: s(t, "name"), good_for: s(t, "goodFor"), tip, busy }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Utc;
    use core::prelude::v1::test;
    use serde_json::json;

    /// 2026-12-12 (a Saturday) 22:15 in UTC.
    fn now() -> f64 { iso_ms("2026-12-12T22:15:00Z").unwrap() }

    #[test]
    fn a_runs_row() {
        let r = json!({ "id": "x1", "short": "r5", "factoryName": "Small repair", "project": "orchard", "task": "The last ferry", "status": "paused", "createdAt": "2026-12-12T22:00:00Z",
            "view": { "line": "Paused", "lineTone": "", "working": true, "figures": { "elapsedMs": 1_020_000, "costUsd": 0.98 } } });
        let l = run(&r, false, false, now());
        assert_eq!((l.name.as_str(), l.short.as_str(), l.line.as_str(), l.dot, l.took.as_str(), l.cost.as_str(), l.project.as_str()), ("Small repair", "r5", "Paused", "parked", "17:00", "$0.98", ""));
        assert_eq!(run(&r, true, false, now()).project, "orchard");
        // From an older server: no view, no short id, no figures.
        let old = run(&json!({ "id": "x2", "status": "running", "task": "Fix it", "createdAt": "2026-12-12T22:05:00Z" }), false, false, now());
        assert_eq!((old.name.as_str(), old.short.as_str(), old.line.as_str(), old.dot, old.took.as_str(), old.cost.as_str()), ("Factory", "", "Running, Fix it", "ok", "10:00", ""));
        let over = run(&json!({ "status": "failed", "outcome": { "how": "No git" } }), false, false, now());
        assert_eq!((over.line.as_str(), over.tone, over.dot, over.at.as_str()), ("Failed: No git", "bad", "bad", ""));
    }

    #[test]
    fn the_filters_of_all_runs() {
        let r = |st: &str, on: &str| json!({ "status": st, "waitingOn": on });
        let of = |v: &Value| FILTERS.iter().filter(|f| matches(v, f.0)).map(|f| f.0).collect::<Vec<_>>();
        assert_eq!(of(&r("starting", "")), ["all", "running"]);
        assert_eq!(of(&r("running", "ask")), ["all", "running", "you"]);
        assert_eq!(of(&r("running", "usage")), ["all", "running"]);
        assert_eq!(of(&r("finishing", "")), ["all", "finishing"]);
        assert_eq!(of(&json!({ "status": "finishing", "view": { "lineTone": "warn" } })), ["all", "you", "finishing"]);
    }

    #[test]
    fn a_saved_factory_and_its_run() {
        let f = json!({ "id": "f1", "name": "Pair", "description": "Two", "departments": ["Shop"], "employeeCount": 2, "stepCount": 3, "runnable": false, "errorCount": 2, "updatedAt": "2026-12-12T22:15:00Z" });
        let runs = [json!({ "id": "b", "factoryId": "f1", "status": "finished", "createdAt": "2026-12-11T10:00:00Z" }), json!({ "id": "a", "factoryId": "f1", "short": "r1", "status": "paused", "createdAt": "2026-12-10T10:00:00Z" })];
        let x = saved(&f, Some(&runs), true, now());
        assert_eq!((x.crown, x.ready, x.to_fix, x.run.clone().unwrap()), (true, false, 2, ("a".into(), "r1".into())));
        assert_eq!(x.end, End { dot: "parked", text: "Paused, ".into(), mono: "r1".into() });
        assert_eq!(saved(&f, Some(&runs[..1]), false, now()).end.dot, "idle");
        assert_eq!(saved(&f, Some(&[]), false, now()).end.text, "Never run");
        // The runs did not come: nothing is said of them.
        assert_eq!(saved(&f, None, false, now()).end, End::default());
    }

    #[test]
    fn the_order_and_the_filter() {
        let f = |id: &str, name: &str, up: &str| json!({ "id": id, "name": name, "updatedAt": up, "departments": if id == "c" { json!(["Phones"]) } else { json!([]) }, "people": if id == "b" { json!(["Ada"]) } else { json!([]) } });
        let list = [f("a", "Zed", "1"), f("b", "alpha", "3"), f("c", "Mid", "2")];
        let runs = [json!({ "id": "r", "factoryId": "c", "createdAt": "5" }), json!({ "id": "q", "factoryId": "a", "createdAt": "4" })];
        let ids = |q: &str, by_name: bool| sorted(&list, &runs, q, by_name).iter().map(|f| s(f, "id")).collect::<String>();
        assert_eq!((ids("", false), ids("", true)), ("cab".into(), "bca".into()));
        assert_eq!((ids("PHONE", false), ids(" ada ", false), ids("nobody", false)), ("c".into(), "b".into(), String::new()));
        let on = |st: &str| running(&list, &[json!({ "factoryId": "a", "status": st })]);
        assert_eq!((on("running"), on("paused"), on("finished")), (1, 0, 0));
    }

    #[test]
    fn a_triggers_row() {
        let t = |v: Value| trigger(&v, "Small repair", &Utc, now());
        let time = |at: &str, days: Value| t(json!({ "kind": "schedule", "enabled": true, "schedule": { "at": at, "days": days } })).end;
        assert_eq!(time("23:00", json!([])), End { dot: "ok", text: "Next ".into(), mono: "23:00".into() });
        // Another day's says which, as on the web.
        assert_eq!((time("02:00", json!([])).mono, time("21:00", json!([1])).mono), ("Sun 02:00".into(), "Mon 21:00".into()));
        assert_eq!(time("nonsense", json!([])).text, "Never fired");
        let k = t(json!({ "name": "Card", "kind": "kanban", "enabled": true, "kanban": { "status": "todo" }, "queue": [1, 2], "history": [{ "at": "2026-12-12T19:42:00Z" }] }));
        assert_eq!((k.name.as_str(), k.sub.as_str(), k.end.text.as_str(), k.end.mono.as_str()), ("Card", "Small repair, when a card enters To do, 2 waiting", "Last ", "19:42"));
        let off = t(json!({ "kind": "webhook", "enabled": false, "needsCards": "backlog" }));
        assert_eq!((off.name.as_str(), off.end.text.as_str(), off.end.dot), ("When its webhook is called, if Backlog has a card", "Paused", "idle"));
        // Its factory is gone: what it does stands alone.
        assert_eq!(trigger(&json!({ "kind": "webhook", "enabled": true }), "", &Utc, now()).sub, "When its webhook is called");
        assert_eq!(trigger(&json!({ "kind": "webhook", "enabled": true }), "", &Utc, now()).end.text, "Never fired");
    }

    #[test]
    fn a_template_says_its_team() {
        let t = template(&json!({ "name": "Pair", "description": "Two work.", "goodFor": "Repairs", "team": ["Ada", "Bo"] }), false);
        assert_eq!(t.tip, "Two work.\nTeam: Director, Ada, Bo");
    }
}
