//! The run's handoffs as rows: what happened, who to whom, when. Pure.
//!
//! One line for each event of the journal, in the web's words (Viewer.jsx
//! `describe`, convert.js `permLine`), and under it what the event did to the
//! branches (convert.js `branchLines`), read from the run's history lines
//! that the event made, as Android does (FactoryRun.kt `RunWords.rows`). A
//! history line whose event is not known (no journal) is told by itself.
//!
//! A row leads the replay to the history line it belongs to. The server sends
//! the last 200 lines of a long run: a row older than those stays in the
//! list and leads nowhere (`replay` 0).

use crate::factories::answers::{arr, b, first, n, s, truthy};
use crundi_core::flow::{replay, team, tree};
use serde_json::{json, Value};
use std::collections::HashMap;

#[derive(Clone, Default, PartialEq, Debug)]
pub struct HRow {
    /// Names the row for good: an event's place, or a line's number.
    pub key: String,
    pub at: Option<i64>,
    /// What it is (the web's `k`): its icon and the filter go by it.
    pub k: &'static str,
    pub main: String,
    pub sub: String,
    /// Who, to whom; `kind` is the word after them. Empty: `main` alone.
    pub who: Vec<String>,
    pub kind: String,
    /// "ok", "warn", "accent", "bad" or "".
    pub tone: &'static str,
    /// Before `sub` where the names stand in `main`'s place ("Bash allowed").
    pub what: String,
    pub back: bool,
    /// A row of the merge result too.
    pub merge: bool,
    /// How many history lines the canvas shows when it is pressed (0: none).
    pub replay: usize,
    /// The whole reason, when `sub` cuts it.
    pub whole: String,
}

impl HRow {
    pub fn icon(&self) -> &'static str {
        match self.k { "handoff" => "send", "finish" => "flag", "escalate" => "alert-triangle", "crash" => "alert-circle", "merged" => "branch", "start" => "play", _ => "circle" }
    }
    /// The icon's tone: its own, else its kind's.
    pub fn icon_tone(&self) -> &'static str {
        if !self.tone.is_empty() { return self.tone; }
        match self.k { "finish" | "merged" => "ok", "escalate" => "warn", "crash" => "bad", _ => "" }
    }
    /// The first line in one.
    pub fn words(&self) -> String { if self.who.is_empty() { self.main.clone() } else { format!("{} {}", self.who.join(" to "), self.kind).trim_end().to_string() } }
    /// The second line.
    pub fn under(&self) -> String {
        if !self.who.is_empty() && !self.what.is_empty() { if self.sub.is_empty() { self.what.clone() } else { format!("{}: {}", self.what, self.sub) } } else { self.sub.clone() }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Filter { #[default] All, Sent, Back, You }
impl Filter {
    pub const ALL: [Filter; 4] = [Filter::All, Filter::Sent, Filter::Back, Filter::You];
    pub fn label(self) -> &'static str { match self { Filter::All => "All", Filter::Sent => "Sent", Filter::Back => "Back", Filter::You => "Needs you" } }
    pub fn takes(self, r: &HRow) -> bool {
        match self {
            Filter::All => true,
            Filter::Sent => r.k == "handoff",
            Filter::Back => r.k == "finish" || r.back || ["came back", "merged into", "finished"].iter().any(|w| r.main.to_lowercase().contains(w)),
            Filter::You => matches!(r.k, "escalate" | "crash"),
        }
    }
}

/// The run's people and steps by name.
pub struct Names<'a> { pub f: &'a Value, run: &'a Value }
impl<'a> Names<'a> {
    pub fn of(run: &'a Value) -> Self { Names { f: &run["snapshot"], run } }
    /// A person ("" for nobody; the id itself when the factory does not know it).
    pub fn who(&self, id: &str) -> String {
        if id.is_empty() { return String::new(); }
        let name = tree::shown_name(tree::person(self.f, id));
        if !name.is_empty() { return name; }
        let name = s(&self.run["employees"][id], "name");
        if !name.is_empty() { name } else if id == tree::MANAGER_ID { "Director".into() } else { id.into() }
    }
    /// Who sits on a manager's step.
    pub fn at(&self, node: &str) -> String {
        let n = tree::node(self.f, node);
        if n.is_none() || tree::is_director_node(n) { return "Director".into(); }
        Some(self.who(&tree::roster_of_node(n))).filter(|x| !x.is_empty()).unwrap_or_else(|| "someone".into())
    }
    /// A step as the canvas names it.
    pub fn step(&self, node: &str) -> String { team::step_name(self.f, tree::node(self.f, node)) }
    fn label(&self, node: &str, else_: &str) -> String { Some(tree::shown_label(tree::node(self.f, node))).filter(|x| !x.is_empty()).unwrap_or_else(|| else_.into()) }
}

fn row(k: &'static str, main: impl Into<String>, sub: impl Into<String>) -> Option<HRow> { Some(HRow { k, main: main.into(), sub: sub.into(), ..Default::default() }) }
fn with(r: Option<HRow>, who: Vec<String>, kind: impl Into<String>, tone: &'static str) -> Option<HRow> { r.map(|r| HRow { who: who.into_iter().filter(|x| !x.is_empty()).collect(), kind: kind.into(), tone, ..r }) }
fn joined(parts: [String; 2]) -> String { parts.into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" · ") }

/// Where a handoff went: over the connection of `from`'s `handle`, past the
/// decisions its answers settle, to a person. None: to nobody by itself (a
/// Join, a Wait, a question, the end).
fn went_to(f: &Value, from: &str, handle: &str, answers: &Value, depth: usize) -> Option<String> {
    let e = tree::edges(f).into_iter().find(|e| tree::edge_kind(e) == "flow" && tree::source(e) == from && tree::source_handle(e) == handle)?;
    let to = tree::node(f, tree::target(e))?;
    match tree::node_type(to) {
        "employee" | "manager" => Some(tree::node_id(to).into()),
        "decision" if depth < 20 => {
            let one = |v: &Value| match v { Value::Bool(true) => "yes".to_string(), Value::Bool(false) => "no".into(), Value::String(x) => x.trim().to_lowercase(), Value::Null => String::new(), x => x.to_string() };
            let said = match &answers[tree::node_id(to)] { Value::Array(l) => l.first().map(one)?, x => one(x) };
            let picked = tree::decision_of(to).1.into_iter().find(|o| o.id.to_lowercase() == said || o.label.to_lowercase() == said).map(|o| o.id).unwrap_or(said);
            went_to(f, tree::node_id(to), &picked, answers, depth + 1)
        }
        _ => None,
    }
}

/// An event as a row (the web's `describe`), with Android's words for the
/// kinds the web leaves out. None: not worth a line.
fn of_event(e: &Value, names: &Names) -> Option<HRow> {
    let who = |k: &str| names.who(&s(e, k));
    let ty = s(e, "type");
    Some(match ty.as_str() {
        "start" => row("start", "Started", s(e, "task")),
        "setup" => { let ok = s(e, "status") == "ok"; row(if ok { "info" } else { "escalate" }, format!("Setup command {}", if ok { "ran" } else { "failed" }), s(e, "command")) }
        "begin" => row("info", "The Director got the task", ""),
        "handoff" => {
            let p = &e["payload"];
            let by = who("by");
            if b(p, "finish") { with(row("finish", format!("{by} finished"), first(&s(p, "summary"), 160)), vec![by], "Finish", "ok") }
            else if truthy(&p["escalate"]) { with(row("escalate", format!("{by} escalated"), first(&s(p, "escalate"), 160)), vec![by], "escalated", "warn") }
            else { with(row("handoff", format!("{by} handed off"), first(&s(p, "summary"), 160)), vec![by], "handoff", "") }
        }
        "escalate" => {
            let by = Some(who("by")).filter(|x| !x.is_empty()).unwrap_or_else(|| who("employeeId"));
            with(row("escalate", "Sent to the Director", first(&s(e, "reason"), 160)), vec![if by.is_empty() { "Someone".into() } else { by }, "Director".into()], "escalated", "warn")
        }
        "ask-reply" => with(row("info", "You replied", s(e, "note")), vec!["you".into()], "Ask me", "warn"),
        "wait-done" => { let out = s(e, "outcome") == "timeout"; row(if out { "escalate" } else { "info" }, format!("{}: {}", names.label(&s(e, "nodeId"), "Wait"), if out { "gave up waiting" } else { "over" }), first(&s(e, "detail"), 160)) }
        "perm-decided" => permission(e, names),
        "secrets-unlocked" => row("info", format!("Secrets unlocked for this run: {}", arr(e, "secrets").iter().map(|x| s(x, "name")).collect::<Vec<_>>().join(", ")), "Kept in memory only, until the run ends"),
        "secret-used" => {
            let refused = e["ok"] == json!(false);
            let by = arr(e, "approvedBy").iter().filter_map(|x| x.as_str()).map(|x| match x { "manager" => "the Director", "gatekeeper" => "the Gatekeeper", "person" => "you", "crundi" => "Crundi", x => x }).collect::<Vec<_>>().join(", then ");
            let who = Some(s(e, "employee")).filter(|x| !x.is_empty()).unwrap_or_else(|| who("employeeId"));
            row(if refused { "escalate" } else { "info" }, format!("{who} {} the secret \"{}\"", if refused { "was refused" } else { "used" }, s(e, "secret")),
                joined([if b(e, "preauthorised") { "Pre-authorised".into() } else { String::new() }, if by.is_empty() { by } else { format!("{} by {by}", if refused { "Decided" } else { "Approved" }) }]))
        }
        "delegate" => with(row("handoff", format!("The Director handed {} a job", who("employeeId")), first(&s(e, "task"), 160)), vec!["Director".into(), who("employeeId")], "job", ""),
        "delegate-done" => with(row("finish", format!("{} finished the job it was handed", who("employeeId")), first(&s(e, "summary"), 160)), vec![who("employeeId"), "Director".into()], "job done", "ok"),
        "delegate-escalated" => with(row("escalate", format!("{} could not do the job it was handed", who("employeeId")), first(&s(e, "summary"), 160)), vec![who("employeeId"), "Director".into()], "job not done", "warn"),
        // A turn that ended with an error: who, and why; the whole of it on a press.
        "step-failed" => { let why = s(e, "reason"); row("escalate", format!("{}'s turn failed", who("employeeId")), first(&why, 160)).map(|r| HRow { tone: "warn", whole: if r.sub == why { String::new() } else { why }, ..r }) }
        "manager-message" => { let by = who("by"); row("info", format!("{} {} {}", if by.is_empty() { "The Director".into() } else { by }, if b(e, "hold") { "held" } else if b(e, "interrupt") { "stopped and told" } else { "told" }, who("employeeId")), first(&s(e, "text"), 160)) }
        "trigger-message" => { let key = s(e, "key"); row("info", format!("Mid-run: trigger \"{}\" fired again; passed to the Director", s(e, "name")), format!("{}{}", if key.is_empty() { key } else { format!("[{key}] ") }, s(e, "title"))) }
        "team-mode" => row("info", if s(e, "mode") == "bypass" { "The team now runs with bypass" } else { "The team asks again" }, ""),
        "policy" => row("info", "The Director set its permission policy", first(&s(e, "text"), 160)),
        "rule" => row("info", "Rule granted", s(e, "rule")),
        "retire" => row("info", format!("{} stopped for now", who("employeeId")), "Not needed by the current work; resumed with their memory if needed again"),
        "pause" => row("escalate", format!("{}{}", match s(e, "by").as_str() { "usage" => "Paused: usage limit", "manager" => "Paused by the Director", _ => "Paused" }, if s(e, "mode") == "now" { ", turns in progress stopped" } else { "" }),
            joined([s(e, "reason"), if b(e, "resumeOnReset") { "Carries on by itself when the usage window resets".into() } else { String::new() }])),
        "hold" => row("info", format!("{} woke by itself and was told to hold", who("employeeId")), if s(e, "why") == "held" { "The Director had told them to wait" } else { "The run is paused" }),
        "resume" => row("info", "Resumed", ""),
        "cap" => row("escalate", format!("Limit reached ({} {})", s(e, "limit"), if s(e, "which") == "maxMinutes" { "minutes" } else { "handoffs" }), ""),
        "run-limits" => row("info", if s(e, "by") == "manager" { "The Director changed the run's limits" } else { "Run limits changed" }, limits_changed(e, names)),
        "crash" => row("crash", "Crashed", s(e, "reason")),
        "recover" => row("info", "Recovered", s(e, "note")),
        "reopen" => row("escalate", "Back to work", first(&s(e, "reason"), 160)),
        "merged" | "merge" => row("merged", "Merged", s(e, "commit").chars().take(7).collect::<String>()).map(|r| HRow { merge: true, ..r }),
        "kept" => row("info", "Kept on its branch", ""),
        "discarded" => row("info", "Discarded", ""),
        "undone" => row("info", "Merge undone", ""),
        "stop" => row("crash", "Stopped", ""),
        "effect-done" => {
            let r = &e["result"];
            let files = arr(r, "conflicts").iter().map(|c| arr(c, "files").iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", ")).collect::<Vec<_>>();
            if !files.is_empty() { row("escalate", "Merging the branches conflicted", files.join("; ")).map(|r| HRow { merge: true, ..r }) }
            else if !arr(r, "merged").is_empty() { row("info", "Branches merged back together", "") } else { None }
        }
        // Android's own.
        "no-progress" => row("escalate", format!("{} handed off three times with no change: sent to its manager", who("by")), ""),
        "limit" => row("escalate", "A loop reached its round limit", loop_name(&s(e, "edgeId"), names).unwrap_or_default()),
        "worker-offline" => row("escalate", format!("The PC {} went offline: its steps wait", pc(e)), ""),
        "worker-online" => row("info", format!("The PC {} is back", pc(e)), ""),
        _ => None,
    }?)
}
fn pc(e: &Value) -> String { Some(s(e, "name")).filter(|x| !x.is_empty()).unwrap_or_else(|| "of someone".into()) }
fn loop_name(edge: &str, names: &Names) -> Option<String> {
    let e = tree::edges(names.f).into_iter().find(|e| s(e, "id") == edge)?;
    let at = |id: &str| names.label(id, id);
    Some(format!("{} \u{2192} {}", at(tree::source(e)), at(tree::target(e))))
}
fn limits_changed(e: &Value, names: &Names) -> String {
    let mut bits: Vec<String> = e["edges"].as_object().into_iter().flatten().map(|(id, v)| {
        // (An event has the new number, a history line { from, to }.)
        let to = v.as_i64().unwrap_or_else(|| n(v, "to") as i64);
        format!("{}: {}", loop_name(id, names).unwrap_or_else(|| id.clone()), if to > 0 { format!("{to} rounds") } else { "no limit".into() })
    }).collect();
    for (k, w) in [("maxMinutes", "minutes"), ("maxHandoffs", "handoffs")] { let x = n(e, k) as i64; if x > 0 { bits.push(format!("{x} {w}")); } }
    bits.join(" · ")
}

/// Who decided a permission (the department's manager, the Director, the
/// Gatekeeper), or passed it on (convert.js `permLine`).
fn permission(e: &Value, names: &Names) -> Option<HRow> {
    let by = s(e, "by");
    if !matches!(by.as_str(), "manager" | "deny-list" | "gatekeeper") { return None; }
    let decider = Some(names.who(&s(e, "decider"))).filter(|x| !x.is_empty()).unwrap_or_else(|| "the Director".into());
    let passed = s(e, "decision") == "escalated";
    let what = if passed { if by == "gatekeeper" { "passed on".into() } else { "passed up".into() } } else { s(e, "decision") };
    let tail = match by.as_str() { "deny-list" => " (never allowed)".into(), "gatekeeper" => " by the Gatekeeper".to_string(), _ => format!(" by {decider}") };
    let i = &e["input"];
    let sub = [s(e, "reason"), s(i, "command"), s(i, "url")].into_iter().find(|x| !x.is_empty()).unwrap_or_default();
    let (who, tool) = (s(e, "employee"), s(e, "toolName"));
    let chain = vec![who.clone(), match by.as_str() { "gatekeeper" => "the Gatekeeper".into(), "deny-list" => String::new(), _ => decider }, if passed { "you".into() } else { String::new() }];
    with(row(if s(e, "decision") == "allowed" { "info" } else { "escalate" }, format!("{who}: {tool} {what}{tail}"), sub.split('\n').next().unwrap_or("").chars().take(200).collect::<String>()), chain, "permission", "warn").map(|r| HRow { what: format!("{tool} {what}"), ..r })
}

/// What a history line says of a branch (convert.js `branchLines`).
fn of_branch(h: &Value, names: &Names) -> Option<HRow> {
    let node = s(h, "nodeId");
    let name = Some(s(h, "name")).filter(|x| !x.is_empty()).unwrap_or_else(|| s(h, "branch"));
    let (m, round, bad) = (names.at(&node), n(h, "round") as i64, b(h, "escalated"));
    match s(h, "type").as_str() {
        "branch-out" => { let by = Some(names.who(&s(h, "by"))).filter(|x| !x.is_empty()).unwrap_or(m); with(row("handoff", format!("{by} sent {name} out (round {round})"), s(h, "message")), vec![by, name], format!("sent, round {round}"), "") }
        "branch-back" if bad => with(row("escalate", format!("{name} escalated to {m} in round {round}"), s(h, "reason")), vec![name, m], "escalated", "warn"),
        "branch-back" => {
            let (from, after) = (s(h, "from"), s(h, "after"));
            let sub = if !from.is_empty() { format!("Handed back by {from}") } else if !after.is_empty() { format!("After {after}") } else { String::new() };
            with(row("info", format!("{name} came back to {m} (round {round})"), sub), vec![name, m], "back", "accent").map(|r| HRow { back: true, ..r })
        }
        "branch-merged" if bad => row("escalate", format!("{name}'s work did not merge into {m}'s folder: told to {m}"), s(h, "reason")),
        "branch-merged" => row("info", format!("{name}'s work merged into {m}'s folder (round {round})"), ""),
        "department-merged" => row(if bad { "escalate" } else { "info" }, format!("The work {m}'s branches still had out was brought back into its folder{}", if bad { ", with conflicts" } else { "" }), ""),
        _ => None,
    }.map(|r| HRow { merge: s(h, "type") != "branch-out" && s(h, "type") != "branch-back", ..r })
}
fn is_branch(kind: &str) -> bool { matches!(kind, "branch-out" | "branch-back" | "branch-merged" | "department-merged") }

/// A history line as the event that would have made it.
fn as_event(h: &Value) -> Value {
    let mut e = h.clone();
    match s(h, "type").as_str() {
        "handoff" => e["payload"] = json!({ "summary": h["summary"], "finish": h["finish"], "answers": h["answers"] }),
        "step-failed" => e["employeeId"] = h["by"].clone(),
        _ => {}
    }
    e
}

/// Every row, oldest first.
pub fn rows(run: &Value, events: &[Value]) -> Vec<HRow> {
    let names = Names::of(run);
    let raw = arr(run, "history");
    let lines = replay::Line::of_run(run);
    let of = replay::event_of(&lines, events);
    let at = |i: usize| replay::time_of(&lines[i], &of, events);
    // The lines each event made.
    let mut made: HashMap<usize, Vec<usize>> = HashMap::new();
    for (i, h) in lines.iter().enumerate() { if let Some(j) = of.get(&h.seq) { made.entry(*j).or_default().push(i); } }
    let mut out: Vec<((usize, usize), HRow)> = vec![];
    // A line's rows, in its own words or its branch's.
    let line = |i: usize| -> Option<HRow> {
        let h = &raw[i];
        if is_branch(&s(h, "type")) { return of_branch(h, &names); }
        let e = as_event(h);
        to_whom(of_event(&e, &names), &e, &lines, i, &names)
    };
    let mut upto = 0;   // the history lines made by the events so far
    for (j, e) in events.iter().enumerate() {
        let mine: &[usize] = made.get(&j).map(|v| v.as_slice()).unwrap_or(&[]);
        if let Some(l) = mine.iter().max() { upto = upto.max(l + 1); }
        let ty = s(e, "type");
        let kinds: Vec<&str> = mine.iter().map(|i| lines[*i].kind.as_str()).collect();
        let quiet = (ty == "effect-done" && kinds.iter().any(|k| k.ends_with("-merged"))) || (ty == "escalate" && mine.iter().any(|i| lines[*i].kind == "branch-back" && lines[*i].escalated));
        // Its own line, told from the event (it says more than the line does).
        let own = mine.iter().copied().find(|i| !is_branch(&lines[*i].kind) && lines[*i].kind == ty);
        let job = mine.iter().copied().find(|i| matches!(lines[*i].kind.as_str(), "delegate-done" | "delegate-escalated"));
        let mut told: Vec<HRow> = vec![];
        if let Some(i) = job { told.extend(line(i)); }
        else if !quiet { told.extend(match own { Some(i) => to_whom(of_event(e, &names), e, &lines, i, &names), None => of_event(e, &names) }); }
        for i in mine.iter().copied().filter(|i| is_branch(&lines[*i].kind) || matches!(lines[*i].kind.as_str(), "no-progress" | "limit")) { told.extend(line(i)); }
        let t = replay::event_at(e);
        for (k, r) in told.into_iter().enumerate() { out.push(((j, k), HRow { key: format!("{j}.{k}"), at: t, replay: upto, ..r })); }
    }
    // What no event is known for, after the line before it.
    let mut after = (0, 0);
    for i in 0..lines.len() {
        match of.get(&lines[i].seq) {
            Some(j) => after = (*j, usize::MAX - lines.len() + i),
            None if lines[i].kind == "escalate" && lines.get(i + 1).is_some_and(|x| x.kind == "branch-back" && x.escalated) => {}
            None => if let Some(r) = line(i) { out.push(((after.0, usize::MAX - lines.len() + i), HRow { key: format!("h{}", lines[i].seq), at: at(i), replay: i + 1, ..r })); },
        }
    }
    out.sort_by_key(|x| x.0);
    out.into_iter().map(|x| x.1).collect()
}

/// A handoff's row says who has the work now: nobody by name when the way led
/// to a Join, a Wait or a question, or the loop was used up.
fn to_whom(r: Option<HRow>, e: &Value, lines: &[replay::Line], i: usize, names: &Names) -> Option<HRow> {
    let mut r = r?;
    let h = &lines[i];
    if h.kind != "handoff" || r.k == "escalate" || lines.get(i + 1).is_some_and(|x| x.kind == "limit") { return Some(r); }
    let to = went_to(names.f, &h.node_id, if h.finish { "finish" } else { "out" }, if h.answers.is_object() { &h.answers } else { &e["payload"]["answers"] }, 0).map(|id| names.at(&id));
    if let Some(to) = to.filter(|t| !r.who.contains(t)) { r.who.push(to); }
    Some(r)
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn factory() -> Value {
        json!({ "roster": [{ "id": "manager", "name": "Manager" }, { "id": "lead", "name": "Web lead", "role": "manager", "department": "Web" }, { "id": "ui", "name": "Ada" }, { "id": "qa", "name": "Bo" }],
            "nodes": [{ "id": "s", "type": "start" }, { "id": "d", "type": "manager", "branches": [{ "id": "web", "name": "Web" }] }, { "id": "l", "type": "manager", "employeeId": "lead", "branches": [{ "id": "b1", "name": "Shell" }] },
                { "id": "u", "type": "employee", "employeeId": "ui" }, { "id": "q", "type": "decision", "label": "Good?", "decision": { "kind": "yesno", "answeredBy": "ui" } }, { "id": "t", "type": "employee", "employeeId": "qa" }, { "id": "w", "type": "wait", "label": "Deploy" }, { "id": "z", "type": "end" }],
            "edges": [{ "id": "e0", "source": "s", "sourceHandle": "out", "target": "d" }, { "id": "e1", "source": "d", "sourceHandle": "web", "target": "l" }, { "id": "e2", "source": "l", "sourceHandle": "b1", "target": "u" },
                { "id": "e3", "source": "u", "sourceHandle": "out", "target": "q" }, { "id": "e4", "source": "q", "sourceHandle": "yes", "target": "t" }, { "id": "e5", "source": "q", "sourceHandle": "no", "target": "u" }, { "id": "e6", "source": "t", "sourceHandle": "out", "target": "l" }, { "id": "e7", "source": "l", "sourceHandle": "finish", "target": "d" }, { "id": "e8", "source": "d", "sourceHandle": "finish", "target": "z" }] })
    }
    fn at(m: i64) -> String { format!("2026-12-24T10:{m:02}:00Z") }
    fn says(r: &HRow) -> String { if r.who.is_empty() { r.main.clone() } else { format!("{} [{}]", r.who.join(" to "), r.kind) } }

    fn run_and_events() -> (Value, Vec<Value>) {
        let events = vec![
            json!({ "type": "start", "task": "Build it", "at": at(0) }),
            json!({ "type": "begin", "at": at(0) }),
            json!({ "type": "handoff", "by": "manager", "payload": { "summary": "Plan" }, "at": at(1) }),
            json!({ "type": "handoff", "by": "lead", "payload": { "summary": "Shell first" }, "at": at(2) }),
            json!({ "type": "handoff", "by": "ui", "payload": { "summary": "Built", "answers": { "q": true } }, "at": at(5) }),
            json!({ "type": "usage", "at": at(5) }),
            json!({ "type": "handoff", "by": "qa", "payload": { "summary": "Tested" }, "at": at(7) }),
            json!({ "type": "effect-done", "result": { "merged": ["w1"] }, "at": at(7) }),
            json!({ "type": "handoff", "by": "lead", "payload": { "finish": true, "summary": "Web is done" }, "at": at(9) }),
        ];
        let history = json!([
            { "seq": 1, "type": "start" },
            { "seq": 2, "type": "handoff", "nodeId": "d", "by": "manager", "summary": "Plan" },
            { "seq": 3, "type": "branch-out", "nodeId": "d", "branch": "web", "name": "Web", "round": 1, "by": "manager", "message": "The web side" },
            { "seq": 4, "type": "handoff", "nodeId": "l", "by": "lead", "summary": "Shell first" },
            { "seq": 5, "type": "branch-out", "nodeId": "l", "branch": "b1", "name": "Shell", "round": 1, "by": "lead" },
            { "seq": 6, "type": "handoff", "nodeId": "u", "by": "ui", "summary": "Built", "answers": { "q": true } },
            { "seq": 7, "type": "handoff", "nodeId": "t", "by": "qa", "summary": "Tested" },
            { "seq": 8, "type": "branch-back", "nodeId": "l", "branch": "b1", "name": "Shell", "round": 1, "from": "Bo" },
            { "seq": 9, "type": "branch-merged", "nodeId": "l", "branch": "b1", "name": "Shell", "round": 1 },
            { "seq": 10, "type": "handoff", "nodeId": "l", "by": "lead", "summary": "Web is done", "finish": true },
            { "seq": 11, "type": "branch-back", "nodeId": "d", "branch": "web", "name": "Web", "round": 1, "from": "Web lead" }]);
        (json!({ "status": "running", "snapshot": factory(), "history": history }), events)
    }

    #[test]
    fn who_to_whom_through_a_run() {
        let (run, events) = run_and_events();
        let r = rows(&run, &events);
        assert_eq!(r.iter().map(says).collect::<Vec<_>>(), vec![
            "Started", "The Director got the task", "Director [handoff]", "Director to Web [sent, round 1]", "Web lead [handoff]", "Web lead to Shell [sent, round 1]",
            "Ada to Bo [handoff]", "Bo to Web lead [handoff]", "Shell to Web lead [back]", "Shell's work merged into Web lead's folder (round 1)", "Web lead to Director [Finish]", "Web to Director [back]"]);
        // Each leads to the history line it belongs to, at its event's time.
        assert_eq!(r.iter().map(|x| x.replay).collect::<Vec<_>>(), vec![1, 1, 3, 3, 5, 5, 6, 8, 8, 9, 11, 11]);
        assert_eq!(r[6].at, replay::event_at(&json!({ "at": at(5) })));
        assert_eq!((r[0].sub.as_str(), r[3].sub.as_str(), r[8].sub.as_str()), ("Build it", "The web side", "Handed back by Bo"));
        // Its keys name one row each.
        assert_eq!(r.iter().map(|x| &x.key).collect::<std::collections::HashSet<_>>().len(), r.len());
        let f = |f: Filter| r.iter().filter(|x| f.takes(x)).count();
        assert_eq!((f(Filter::All), f(Filter::Sent), f(Filter::Back), f(Filter::You)), (12, 6, 4, 0));
        assert_eq!(r.iter().filter(|x| x.merge).count(), 1);
    }

    #[test]
    fn without_a_journal_the_lines_tell_it() {
        let (run, _) = run_and_events();
        let r = rows(&run, &[]);
        assert_eq!(r.len(), 11);
        assert_eq!((says(&r[0]), says(&r[5]), r[5].sub.as_str(), r[5].replay), ("Started".into(), "Ada to Bo [handoff]".into(), "Built", 6));
        assert!(r.iter().all(|x| x.at.is_none()));
    }

    #[test]
    fn a_long_run_keeps_what_is_older_than_its_lines() {
        // The server sends the last lines of the history only, with their times.
        let (mut run, events) = run_and_events();
        let all = run["history"].as_array().unwrap().clone();
        let ats = [0, 1, 1, 2, 2, 5, 7, 7, 7, 9, 9];
        run["history"] = all.iter().zip(ats).skip(6).map(|(h, m)| { let mut h = h.clone(); h["at"] = json!(at(m)); h }).collect();
        let r = rows(&run, &events);
        assert_eq!(says(&r[0]), "Started");
        assert_eq!(r.iter().map(|x| x.replay).collect::<Vec<_>>(), vec![0, 0, 0, 0, 0, 2, 2, 3, 5, 5]);
    }

    /// A run whose only events are these; the rows after the start.
    fn of(e: Value) -> HRow { let (run, _) = run_and_events(); of_event(&e, &Names::of(&run)).unwrap() }

    #[test]
    fn a_failed_turn_has_its_own_row() {
        let long = format!("API error: overloaded\nThe request was sent again {}", "x".repeat(300));
        let r = of(json!({ "type": "step-failed", "employeeId": "ui", "reason": long }));
        assert_eq!((r.main.as_str(), r.sub.as_str(), r.icon_tone(), r.whole.as_str()), ("Ada's turn failed", "API error: overloaded", "warn", long.as_str()));
        assert!(Filter::You.takes(&r));
        assert_eq!(of(json!({ "type": "step-failed", "employeeId": "ui", "reason": "No credit" })).whole, "");
        // From the history line alone, where the person is `by`.
        let run = json!({ "snapshot": factory(), "history": [{ "seq": 1, "type": "step-failed", "by": "ui", "reason": "No credit" }] });
        assert_eq!(rows(&run, &[])[0].main, "Ada's turn failed");
    }

    #[test]
    fn every_kind_of_event_has_its_words() {
        let w = |e: Value| { let r = of(e); (r.k, r.main.clone(), r.under()) };
        let x = |k: &'static str, a: &str, b: &str| (k, a.to_string(), b.to_string());
        assert_eq!(w(json!({ "type": "setup", "status": "ok", "command": "npm ci" })), x("info", "Setup command ran", "npm ci"));
        assert_eq!(w(json!({ "type": "setup", "status": "1", "command": "npm ci" })), x("escalate", "Setup command failed", "npm ci"));
        assert_eq!(w(json!({ "type": "handoff", "by": "ui", "payload": { "escalate": "I cannot" } })), x("escalate", "Ada escalated", "I cannot"));
        assert_eq!(w(json!({ "type": "escalate", "employeeId": "ui", "reason": "Twice" })), x("escalate", "Sent to the Director", "Twice"));
        assert_eq!(w(json!({ "type": "ask-reply", "note": "Go" })), x("info", "You replied", "Go"));
        assert_eq!(w(json!({ "type": "wait-done", "nodeId": "w", "outcome": "timeout" })), x("escalate", "Deploy: gave up waiting", ""));
        assert_eq!(w(json!({ "type": "wait-done", "nodeId": "w", "outcome": "done", "detail": "200 OK" })), x("info", "Deploy: over", "200 OK"));
        assert_eq!(w(json!({ "type": "secrets-unlocked", "secrets": [{ "name": "KEY" }, { "name": "TOKEN" }] })), x("info", "Secrets unlocked for this run: KEY, TOKEN", "Kept in memory only, until the run ends"));
        assert_eq!(w(json!({ "type": "secret-used", "employee": "Ada", "secret": "KEY", "approvedBy": ["gatekeeper", "person"], "preauthorised": true })), x("info", "Ada used the secret \"KEY\"", "Pre-authorised · Approved by the Gatekeeper, then you"));
        assert_eq!(w(json!({ "type": "secret-used", "employeeId": "ui", "secret": "KEY", "approvedBy": ["manager"], "ok": false })), x("escalate", "Ada was refused the secret \"KEY\"", "Decided by the Director"));
        assert_eq!(w(json!({ "type": "delegate", "employeeId": "ui", "task": "Look at it" })), x("handoff", "The Director handed Ada a job", "Look at it"));
        assert_eq!(w(json!({ "type": "delegate-done", "employeeId": "ui", "summary": "Looked" })), x("finish", "Ada finished the job it was handed", "Looked"));
        assert_eq!(w(json!({ "type": "manager-message", "employeeId": "ui", "text": "Wait", "hold": true })), x("info", "The Director held Ada", "Wait"));
        assert_eq!(w(json!({ "type": "manager-message", "by": "lead", "employeeId": "ui", "text": "Stop", "interrupt": true })), x("info", "Web lead stopped and told Ada", "Stop"));
        assert_eq!(w(json!({ "type": "trigger-message", "name": "Nightly", "title": "Again", "key": "k1" })), x("info", "Mid-run: trigger \"Nightly\" fired again; passed to the Director", "[k1] Again"));
        assert_eq!(w(json!({ "type": "team-mode", "mode": "bypass" })), x("info", "The team now runs with bypass", ""));
        assert_eq!(w(json!({ "type": "team-mode", "mode": "ask" })), x("info", "The team asks again", ""));
        assert_eq!(w(json!({ "type": "policy", "text": "No pushes" })), x("info", "The Director set its permission policy", "No pushes"));
        assert_eq!(w(json!({ "type": "rule", "rule": "Bash(ls)" })), x("info", "Rule granted", "Bash(ls)"));
        assert_eq!(w(json!({ "type": "retire", "employeeId": "ui" })).1, "Ada stopped for now");
        assert_eq!(w(json!({ "type": "pause", "by": "usage", "resumeOnReset": true })), x("escalate", "Paused: usage limit", "Carries on by itself when the usage window resets"));
        assert_eq!(w(json!({ "type": "pause", "by": "manager", "mode": "now", "reason": "Tests" })), x("escalate", "Paused by the Director, turns in progress stopped", "Tests"));
        assert_eq!(w(json!({ "type": "hold", "employeeId": "ui", "why": "held" })), x("info", "Ada woke by itself and was told to hold", "The Director had told them to wait"));
        assert_eq!(w(json!({ "type": "resume" })), x("info", "Resumed", ""));
        assert_eq!(w(json!({ "type": "cap", "which": "maxMinutes", "limit": 90 })), x("escalate", "Limit reached (90 minutes)", ""));
        assert_eq!(w(json!({ "type": "run-limits", "by": "manager", "edges": { "e5": 4, "gone": 0 }, "maxMinutes": 60 })), x("info", "The Director changed the run's limits", "Good? \u{2192} u: 4 rounds · gone: no limit · 60 minutes"));
        assert_eq!(w(json!({ "type": "run-limits", "edges": { "e5": { "from": 2, "to": 3 } } })), x("info", "Run limits changed", "Good? \u{2192} u: 3 rounds"));
        assert_eq!(w(json!({ "type": "crash", "reason": "The server restarted" })), x("crash", "Crashed", "The server restarted"));
        assert_eq!(w(json!({ "type": "recover", "note": "Go on" })), x("info", "Recovered", "Go on"));
        assert_eq!(w(json!({ "type": "reopen", "reason": "Change it" })), x("escalate", "Back to work", "Change it"));
        assert_eq!(w(json!({ "type": "merged", "commit": "0123456789" })), x("merged", "Merged", "0123456"));
        assert_eq!(w(json!({ "type": "kept" })).1, "Kept on its branch");
        assert_eq!(w(json!({ "type": "discarded" })).1, "Discarded");
        assert_eq!(w(json!({ "type": "undone" })).1, "Merge undone");
        assert_eq!(w(json!({ "type": "stop" })), x("crash", "Stopped", ""));
        assert_eq!(w(json!({ "type": "effect-done", "result": { "conflicts": [{ "files": ["a.rs", "b.rs"] }] } })), x("escalate", "Merging the branches conflicted", "a.rs, b.rs"));
        assert_eq!(w(json!({ "type": "effect-done", "result": { "merged": ["w"] } })), x("info", "Branches merged back together", ""));
        assert_eq!(w(json!({ "type": "worker-offline", "name": "Laptop" })), x("escalate", "The PC Laptop went offline: its steps wait", ""));
        assert_eq!(w(json!({ "type": "worker-online", "name": "Laptop" })), x("info", "The PC Laptop is back", ""));
        assert_eq!(w(json!({ "type": "limit", "edgeId": "e5" })), x("escalate", "A loop reached its round limit", "Good? \u{2192} u"));
        assert_eq!(w(json!({ "type": "no-progress", "by": "ui" })).1, "Ada handed off three times with no change: sent to its manager");
        // Nothing to say.
        let (run, _) = run_and_events();
        for t in ["usage", "activate", "session", "perm-asked", "tick", "something new"] { assert_eq!(of_event(&json!({ "type": t }), &Names::of(&run)), None, "{t}"); }
        assert_eq!(of_event(&json!({ "type": "effect-done", "result": {} }), &Names::of(&run)), None);
    }

    #[test]
    fn a_permission_says_who_decided() {
        let p = |e: Value| { let mut x = json!({ "type": "perm-decided", "employee": "Ada", "toolName": "Bash", "input": { "command": "pnpm build\nx" } }); x.as_object_mut().unwrap().extend(e.as_object().unwrap().clone()); of(x) };
        let r = p(json!({ "by": "manager", "decision": "allowed" }));
        assert_eq!((r.main.as_str(), r.who.join(" to "), r.under().as_str(), r.k), ("Ada: Bash allowed by the Director", "Ada to the Director".into(), "Bash allowed: pnpm build", "info"));
        assert_eq!(p(json!({ "by": "manager", "decider": "lead", "decision": "escalated" })).who, vec!["Ada", "Web lead", "you"]);
        assert_eq!(p(json!({ "by": "gatekeeper", "decision": "denied", "reason": "No" })).main, "Ada: Bash denied by the Gatekeeper");
        assert_eq!(p(json!({ "by": "deny-list", "decision": "denied" })).main, "Ada: Bash denied (never allowed)");
        let (run, _) = run_and_events();
        assert_eq!(of_event(&json!({ "type": "perm-decided", "by": "person", "decision": "allowed" }), &Names::of(&run)), None);
    }

    #[test]
    fn an_escalation_inside_a_department_is_said_once() {
        let run = json!({ "snapshot": factory(), "history": [{ "seq": 1, "type": "start" }, { "seq": 2, "type": "escalate", "nodeId": "u", "reason": "Failed twice" }, { "seq": 3, "type": "branch-back", "nodeId": "l", "branch": "b1", "name": "Shell", "round": 2, "escalated": true, "reason": "Failed twice" }] });
        let r = rows(&run, &[json!({ "type": "start" }), json!({ "type": "escalate", "reason": "Failed twice" })]);
        assert_eq!(r.iter().map(says).collect::<Vec<_>>(), vec!["Started", "Shell to Web lead [escalated]"]);
        assert_eq!(rows(&run, &[]).len(), 2);
    }
}
