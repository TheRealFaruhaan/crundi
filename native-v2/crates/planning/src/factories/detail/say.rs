//! The words of Detail's other panels: the run's limits, its cost, how it
//! ended and what may still be done about it. Pure (the web's Detail.jsx).

use crate::factories::{answers::{arr, b, n, s}, run::say, words};
use crundi_core::flow::live;
use serde_json::{json, Value};

// ─── Limits ───

/// One limit: what it is, how much of it is used, in words.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Limit {
    pub name: String,
    pub used: i64,
    /// 0: none.
    pub of: i64,
    pub words: String,
    /// As segments (a loop of 12 rounds or fewer).
    pub segments: bool,
}
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Limits {
    /// The time's limit in minutes (0: none); the clock draws itself.
    pub minutes: i64,
    pub rows: Vec<Limit>,
    /// "Pause at" percent of the 5-hour window (None: the server has no usage limits).
    pub pause_at: Option<i64>,
    /// What the forms start from: the server's `limits`, `loops` and `caps`.
    pub usage: Value,
    pub loops: Vec<LoopRow>,
    pub used_minutes: i64,
    pub handoffs: i64,
    pub max_handoffs: i64,
    /// It can be changed: the run still holds its project.
    pub alive: bool,
    /// Bypass: the Director's own actions; the team's.
    pub trusts: bool,
    pub team_bypass: bool,
}
#[derive(Clone, Default, PartialEq, Debug)]
pub struct LoopRow { pub edge: String, pub from: String, pub to: String, pub max: i64, pub used: i64 }

pub fn limits(run: &Value) -> Limits {
    let c = &run["caps"];
    let i = |v: &Value, k: &str| n(v, k) as i64;
    let loops: Vec<LoopRow> = arr(run, "loops").iter().map(|l| LoopRow { edge: s(l, "edgeId"), from: s(l, "from"), to: s(l, "to"), max: i(l, "maxRounds"), used: i(l, "used") }).collect();
    let mut rows = vec![];
    if c.is_object() { rows.push(Limit { name: "Handoffs".into(), used: i(c, "handoffs"), of: i(c, "maxHandoffs").max(1), words: format!("{} of {}", i(c, "handoffs"), i(c, "maxHandoffs")), segments: false }); }
    rows.extend(loops.iter().map(|l| Limit { name: format!("{} to {}", l.from, l.to), used: l.used, of: l.max, words: if l.max > 0 { format!("{} of {}", l.used, l.max) } else { format!("{}, no limit", l.used) }, segments: l.max > 0 && l.max <= 12 }));
    Limits {
        minutes: [i(&run["view"]["figures"], "maxMinutes"), i(c, "maxMinutes")].into_iter().find(|x| *x > 0).unwrap_or(0), rows,
        pause_at: run["limits"].is_object().then(|| i(&run["limits"], "pauseAt5h")), usage: run["limits"].clone(), loops,
        used_minutes: i(c, "usedMinutes"), handoffs: i(c, "handoffs"), max_handoffs: i(c, "maxHandoffs"),
        alive: say::alive(run), trusts: s(run, "managerMode") == "bypass", team_bypass: s(run, "teamMode") == "bypass",
    }
}

/// The usage limits in one line.
pub fn usage_words(l: &Value) -> String {
    let i = |k: &str| n(l, k) as i64;
    let mut out = vec![format!("Pause at {}% / {}%", i("pauseAt5h"), i("pauseAtWeek")), if i("maxParallel") > 0 { format!("at most {} at once", i("maxParallel")) } else { "no limit on people".into() }];
    if i("oneAtATimeAbove") > 0 { out.push(format!("one at a time above {}%", i("oneAtATimeAbove"))); }
    if b(l, "paceOnly") { out.push(format!("only when ahead of pace, always at {}%{}", if l["paceCeiling"].is_number() { i("paceCeiling") } else { 100 }, if i("paceResumeBehind") > 0 { format!(", resumes {} behind", i("paceResumeBehind")) } else { String::new() })); }
    out.join(" · ")
}
/// The run's own limits in one line.
pub fn run_words(l: &Limits) -> String {
    let full = l.loops.iter().filter(|x| x.max > 0 && x.used >= x.max).count();
    let loops = if l.loops.is_empty() { String::new() } else { format!(" · {}{}", words::plural(l.loops.len() as u64, "loop", "loops"), if full > 0 { format!(", {full} used up") } else { String::new() }) };
    format!("{} of {} min · {} of {} handoffs{loops}", l.used_minutes, l.minutes, l.handoffs, l.max_handoffs)
}
pub fn loop_words(l: &LoopRow) -> String { format!("{} \u{2192} {}: {} used{} · rounds, 0: no limit", l.from, l.to, l.used, if l.max > 0 && l.used >= l.max { " (used up)" } else { "" }) }

/// What is in a number's box, as the web reads it (`Number()`): blank is 0,
/// something else than a number is no change to 0 either. Within its bounds.
pub fn number(text: &str, lo: f64, hi: f64) -> f64 { text.trim().parse::<f64>().ok().filter(|x| x.is_finite()).unwrap_or(0.0).clamp(lo, hi) }

/// The usage limits' body: the saved ones with the fields put in.
pub fn usage_body(saved: &Value, fields: &[(&str, f64)], pace: bool) -> Value {
    let mut l = if saved.is_object() { saved.clone() } else { json!({}) };
    for (k, v) in fields { l[*k] = if v.fract() == 0.0 { json!(*v as i64) } else { json!(v) }; }
    l["paceOnly"] = json!(pace);
    json!({ "action": "limits", "limits": l })
}
/// This run's own limits: only what changed is sent.
pub fn run_body(l: &Limits, loops: &[i64], minutes: i64, handoffs: i64) -> Value {
    let edges: serde_json::Map<String, Value> = l.loops.iter().zip(loops).filter(|(x, v)| x.max != **v).map(|(x, v)| (x.edge.clone(), json!((*v).max(0)))).collect();
    let mut out = json!({ "action": "runLimits", "edges": edges });
    if minutes != l.minutes { out["maxMinutes"] = json!(minutes.max(0)); }
    if handoffs != l.max_handoffs { out["maxHandoffs"] = json!(handoffs.max(0)); }
    out
}

// ─── How it ended ───

#[derive(Clone, Default, PartialEq, Debug)]
pub struct Merge {
    pub finishing: bool,
    /// The branch it goes into ("" unknown).
    pub parent: String,
    pub branch: String,
    /// The last row's words and dot.
    pub end: String,
    pub dot: &'static str,
    pub summary: String,
    pub undo: bool,
    pub diff: bool,
}
pub fn merge(run: &Value) -> Merge {
    let o = &run["outcome"];
    let how = s(o, "how");
    let (parent, branch) = (s(run, "parentBranch"), s(run, "branch"));
    let or = |x: &str| if x.is_empty() { "its branch".to_string() } else { x.to_string() };
    let end = match how.as_str() {
        "merged" | "auto" => format!("Merged into {} as one commit {}", or(&parent), s(o, "commit").chars().take(7).collect::<String>()).trim_end().to_string(),
        "undone" => format!("Undone. {} is back where it was; the work is kept on {}.", or(&parent), or(&branch)),
        "kept" => format!("Kept on the branch {}. Nothing was merged.", or(&branch)),
        "discarded" => "Discarded. The worktree and branch are gone.".into(),
        "" => "Not yet".into(),
        x => x.into(),
    };
    // Its worktree is what the diff is read from: the server says whether it stands.
    let told = run["canDiff"].as_bool().or(run["view"]["canDiff"].as_bool());
    let gone = matches!(how.as_str(), "merged" | "auto" | "undone" | "kept" | "discarded") || matches!(s(run, "status").as_str(), "merged" | "discarded");
    Merge {
        finishing: s(run, "status") == "finishing", dot: if how.is_empty() || how == "discarded" { "parked" } else { "ok" }, end,
        summary: s(o, "summary"), undo: how == "merged" || how == "auto", diff: !branch.is_empty() && told.unwrap_or(!gone), parent, branch,
    }
}

// ─── Findings ───

#[derive(Clone, Default, PartialEq, Debug)]
pub struct Finding { pub head: String, pub sub: String, pub dot: &'static str }
pub fn findings(run: &Value) -> (Vec<Finding>, usize) {
    let all = arr(run, "findings");
    let rows = all.iter().map(|f| {
        let (st, block, again, at) = (s(f, "status"), b(f, "blocking"), n(f, "reopened") as i64, s(f, "where"));
        let word = match st.as_str() { "claimed" => "said fixed", "closed" => "verified", x => x };
        Finding {
            head: format!("{} {word}{}{}", s(f, "id"), if block { ", blocking" } else { ", nit" }, if again > 0 { format!(", reopened {again}x") } else { String::new() }),
            sub: format!("{}: {}{}", s(f, "by"), s(f, "text"), if at.is_empty() { at } else { format!(" ({at})") }),
            dot: match st.as_str() { "open" => if block { "bad" } else { "warn" }, "claimed" => "warn", _ => "parked" },
        }
    }).collect();
    (rows, all.iter().filter(|f| matches!(s(f, "status").as_str(), "open" | "claimed")).count())
}

/// "so far, 12 turns in 4 chats, 41:00 at work".
pub fn cost_words(run: &Value) -> String {
    let u = &run["usage"];
    let ms = n(u, "activeMs") as i64;
    format!("so far, {} in {}{}", words::plural(n(u, "turns") as u64, "turn", "turns"), words::plural(n(u, "chats") as u64, "chat", "chats"), if ms > 0 { format!(", {} at work", live::work_time(ms)) } else { String::new() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn run() -> Value {
        json!({ "status": "running", "caps": { "usedMinutes": 12, "maxMinutes": 90, "handoffs": 4, "maxHandoffs": 60 }, "limits": { "pauseAt5h": 90, "pauseAtWeek": 95, "maxParallel": 0, "oneAtATimeAbove": 70, "paceOnly": false, "own": "kept" },
            "loops": [{ "edgeId": "e1", "from": "QA", "to": "Ada", "maxRounds": 3, "used": 3 }, { "edgeId": "e2", "from": "Lead", "to": "Ada", "maxRounds": 0, "used": 2 }, { "edgeId": "e3", "from": "A", "to": "B", "maxRounds": 20, "used": 1 }] })
    }

    #[test]
    fn the_limits_and_what_is_used_of_them() {
        let l = limits(&run());
        assert_eq!(l.rows.iter().map(|r| (r.name.as_str(), r.words.as_str(), r.segments)).collect::<Vec<_>>(), vec![("Handoffs", "4 of 60", false), ("QA to Ada", "3 of 3", true), ("Lead to Ada", "2, no limit", false), ("A to B", "1 of 20", false)]);
        assert_eq!((l.minutes, l.pause_at, l.alive), (90, Some(90), true));
        assert_eq!(run_words(&l), "12 of 90 min · 4 of 60 handoffs · 3 loops, 1 used up");
        assert_eq!((loop_words(&l.loops[0]), loop_words(&l.loops[1])), ("QA \u{2192} Ada: 3 used (used up) · rounds, 0: no limit".into(), "Lead \u{2192} Ada: 2 used · rounds, 0: no limit".into()));
        assert_eq!(usage_words(&run()["limits"]), "Pause at 90% / 95% · no limit on people · one at a time above 70%");
        assert_eq!(usage_words(&json!({ "pauseAt5h": 80, "pauseAtWeek": 90, "maxParallel": 2, "paceOnly": true, "paceResumeBehind": 5 })), "Pause at 80% / 90% · at most 2 at once · only when ahead of pace, always at 100%, resumes 5 behind");
        let none = limits(&json!({ "status": "stopped" }));
        assert_eq!((none.rows.len(), none.pause_at, none.alive), (0, None, false));
    }

    #[test]
    fn what_apply_sends() {
        // As the old screen's fields: "80%" is no number, 7.5 stands, words are 0.
        assert_eq!((number("80", 0.0, 100.0), number(" 7.5 ", 0.0, 100.0), number("abc", 0.0, 100.0), number("", 50.0, 100.0), number("900", 0.0, 100.0)), (80.0, 7.5, 0.0, 50.0, 100.0));
        let b = usage_body(&run()["limits"], &[("pauseAt5h", 80.0), ("paceCeiling", 97.5)], true);
        assert_eq!(b, json!({ "action": "limits", "limits": { "pauseAt5h": 80, "pauseAtWeek": 95, "maxParallel": 0, "oneAtATimeAbove": 70, "paceOnly": true, "own": "kept", "paceCeiling": 97.5 } }));
        let l = limits(&run());
        assert_eq!(run_body(&l, &[3, 0, 20], 90, 60), json!({ "action": "runLimits", "edges": {} }));
        assert_eq!(run_body(&l, &[5, 0, 20], 120, 60), json!({ "action": "runLimits", "edges": { "e1": 5 }, "maxMinutes": 120 }));
    }

    #[test]
    fn how_it_ended() {
        let m = |x: Value| { let mut r = json!({ "status": "finished", "branch": "factory/x", "parentBranch": "main" }); r.as_object_mut().unwrap().extend(x.as_object().unwrap().clone()); merge(&r) };
        assert_eq!(m(json!({ "outcome": { "how": "merged", "commit": "0123456789" } })).end, "Merged into main as one commit 0123456");
        assert_eq!(m(json!({ "outcome": { "how": "undone" } })).end, "Undone. main is back where it was; the work is kept on factory/x.");
        assert_eq!(m(json!({ "outcome": { "how": "kept" } })).end, "Kept on the branch factory/x. Nothing was merged.");
        assert_eq!(m(json!({ "outcome": { "how": "discarded" } })), Merge { parent: "main".into(), branch: "factory/x".into(), end: "Discarded. The worktree and branch are gone.".into(), dot: "parked", ..Default::default() });
        let going = m(json!({ "status": "running" }));
        assert_eq!((going.end.as_str(), going.dot, going.diff, going.undo), ("Not yet", "parked", true, false));
        // The server's word on the diff goes first.
        assert!(!m(json!({ "status": "running", "canDiff": false })).diff && m(json!({ "outcome": { "how": "kept" }, "canDiff": true })).diff);
        assert!(m(json!({ "outcome": { "how": "auto" } })).undo && m(json!({ "status": "finishing" })).finishing);
        assert!(!merge(&json!({ "status": "running" })).diff);
    }

    #[test]
    fn findings_and_cost() {
        let (f, open) = findings(&json!({ "findings": [{ "id": "F1", "status": "open", "blocking": true, "by": "Bo", "text": "It leaks", "where": "a.rs:3", "reopened": 2 }, { "id": "F2", "status": "claimed", "by": "Bo", "text": "Name" }, { "id": "F3", "status": "closed", "by": "Bo", "text": "x" }] }));
        assert_eq!((f[0].head.as_str(), f[0].sub.as_str(), f[0].dot), ("F1 open, blocking, reopened 2x", "Bo: It leaks (a.rs:3)", "bad"));
        assert_eq!((f[1].head.as_str(), f[1].dot, f[2].head.as_str(), f[2].dot, open), ("F2 said fixed, nit", "warn", "F3 verified, nit", "parked", 2));
        assert_eq!(cost_words(&json!({ "usage": { "turns": 12, "chats": 1, "activeMs": 2_460_000 } })), "so far, 12 turns in 1 chat, 41:00 at work");
        assert_eq!(cost_words(&json!({})), "so far, 0 turns in 0 chats");
    }
}
