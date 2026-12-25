//! A department through the run: its branches' rounds, its manager's turns,
//! its line, its lanes. Pure (the web's Detail.jsx `roundsOf`, `Lanes`;
//! Android's FactoryRun.kt `roundsOf`, `deptLine`, `costRows`). From the
//! run's history lines, each at its journal event's time.

use crate::factories::answers::{arr, n, s};
use crundi_core::flow::{live, replay, team, tree};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

/// One round of a branch: out at `from`, back at `to`.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Round {
    pub home: String,
    pub branch: String,
    pub name: String,
    pub round: i64,
    pub from: i64,
    pub to: Option<i64>,
    /// It ended by an escalation.
    pub failed: bool,
    /// Back, and its manager has not handed off since.
    pub unread: bool,
    pub message: String,
}
/// A manager's handoff at its own step.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Turn { pub home: String, pub at: i64 }

/// Every round and turn of the run. `times`: when each history line was made
/// (replay.rs `times`); a line without a time stands at the one before it.
pub fn rounds_of(run: &Value, times: &HashMap<i64, i64>) -> (Vec<Round>, Vec<Turn>) {
    let (mut rounds, mut turns): (Vec<Round>, Vec<Turn>) = (vec![], vec![]);
    let mut open: HashMap<(String, String), usize> = HashMap::new();
    let mut last = crate::factories::answers::iso_ms(&s(run, "createdAt")).unwrap_or(0.0) as i64;
    for (h, raw) in replay::Line::of_run(run).into_iter().zip(arr(run, "history")) {
        let at = times.get(&h.seq).copied().unwrap_or(last);
        last = at;
        let key = (h.node_id.clone(), h.branch.clone());
        match h.kind.as_str() {
            "branch-out" => {
                open.insert(key, rounds.len());
                rounds.push(Round { home: h.node_id, name: if h.name.is_empty() { h.branch.clone() } else { h.name }, branch: h.branch, round: h.round, from: at, message: s(raw, "message"), ..Default::default() });
            }
            "branch-back" => if let Some(r) = open.remove(&key).and_then(|i| rounds.get_mut(i)) { (r.to, r.failed, r.unread) = (Some(at), h.escalated, true); },
            "handoff" if !h.node_id.is_empty() => {
                for r in rounds.iter_mut().filter(|r| r.home == h.node_id && r.to.is_some()) { r.unread = false; }
                turns.push(Turn { home: h.node_id, at });
            }
            _ => {}
        }
    }
    (rounds, turns)
}

/// What the list of departments offers: the Director's branches, then each
/// department by its manager.
pub fn dept_options(f: &Value) -> Vec<(String, String)> {
    let director = tree::nodes(f).into_iter().find(|n| tree::is_director_node(Some(n))).filter(|n| !tree::branches_of(Some(n)).is_empty());
    let deps = tree::departments(f);
    director.map(|n| (tree::node_id(n).to_string(), "The Director's branches".to_string())).into_iter()
        .chain(deps.iter().map(|d| (d.id.clone(), team::step_name(f, tree::node(f, &d.id))))).collect()
}

/// The one on show: the person's pick, else the first with a round, else the first.
pub fn dept_shown(options: &[(String, String)], rounds: &[Round], pick: &str) -> String {
    let has = |id: &str| options.iter().any(|o| o.0 == id);
    if has(pick) { return pick.into(); }
    options.iter().find(|o| rounds.iter().any(|r| r.home == o.0)).or(options.first()).map(|o| o.0.clone()).unwrap_or_default()
}

fn hm(at: i64) -> String { crate::factories::run::say::hm(at) }

/// "Web lead, out since 21:04"; `live`: the run holds its project still.
pub fn dept_line(name: &str, mine: &[&Round], alive: bool) -> String {
    let out = mine.iter().find(|r| r.to.is_none()).filter(|_| alive);
    let back = mine.iter().rev().find_map(|r| r.to);
    let rest = match (out, back) {
        (Some(r), _) => format!(", out since {}", hm(r.from)),
        (None, b) if !alive && !mine.is_empty() => format!(", nothing is out now{}", b.map(|b| format!(", last back {}", hm(b))).unwrap_or_default()),
        (None, Some(b)) => format!(", last back {}", hm(b)),
        _ => ", not started".into(),
    };
    format!("{name}{rest}")
}

// ─── What it cost ───

fn cost(run: &Value, who: &str) -> f64 { n(&run["usage"]["byEmployee"][who], "costUsd") }

/// A department's cost: its manager's and everybody's in it.
pub fn dept_cost(run: &Value, m: &str) -> f64 {
    let f = &run["snapshot"];
    let deps = tree::departments(f);
    let mut steps: Vec<&str> = vec![m];
    if let Some(d) = deps.get(m) { steps.extend(d.members.iter().map(|x| x.as_str())); }
    let people: HashSet<String> = steps.into_iter().map(|id| person_at(f, id)).filter(|p| !p.is_empty()).collect();
    people.iter().map(|p| cost(run, p)).sum()
}
fn person_at(f: &Value, id: &str) -> String {
    let Some(n) = tree::node(f, id) else { return String::new() };
    if tree::is_director_node(Some(n)) { tree::MANAGER_ID.into() } else { tree::employee_id(n).into() }
}

/// A line of the cost's list, with its share of the largest (0 to 1).
#[derive(Clone, Default, PartialEq, Debug)]
pub struct CostRow { pub name: String, pub cost: f64, pub share: f32 }

/// The Director (with whoever is placed nowhere) and each department that cost something.
pub fn cost_rows(run: &Value) -> Vec<CostRow> {
    let f = &run["snapshot"];
    let mut rows: Vec<(bool, String, HashSet<String>)> = vec![(true, "Director".into(), HashSet::from([tree::MANAGER_ID.to_string()]))];
    for d in tree::departments(f).iter() {
        let people = d.own.iter().map(|x| x.as_str()).chain([d.id.as_str()]).filter_map(|id| tree::node(f, id)).map(|n| tree::employee_id(n).to_string()).filter(|p| !p.is_empty()).collect();
        rows.push((false, team::step_name(f, tree::node(f, &d.id)), people));
    }
    let placed: HashSet<String> = rows.iter().flat_map(|r| r.2.iter().cloned()).collect();
    for id in run["usage"]["byEmployee"].as_object().into_iter().flatten().map(|x| x.0) { if !placed.contains(id) { rows[0].2.insert(id.clone()); } }
    let rows: Vec<(bool, String, f64)> = rows.into_iter().map(|(dir, name, people)| (dir, name, people.iter().map(|p| cost(run, p)).sum())).collect();
    shares(rows)
}
/// By model, where the server says it (its factory names each person's): the
/// same people, by what they run on. Empty when all run on one.
pub fn model_rows(run: &Value) -> Vec<CostRow> {
    let f = &run["snapshot"];
    let mut by: Vec<(String, f64)> = vec![];
    for id in run["usage"]["byEmployee"].as_object().into_iter().flatten().map(|x| x.0) {
        let model = [s(&run["usage"]["byEmployee"][id], "model"), s(&run["employees"][id], "model"), tree::person(f, id).map(|p| s(p, "model")).unwrap_or_default()].into_iter().find(|m| !m.is_empty()).unwrap_or_default();
        let name = team::model_label(&model, "");
        match by.iter_mut().find(|x| x.0 == name) { Some(x) => x.1 += cost(run, id), None => by.push((name, cost(run, id))) }
    }
    by.retain(|x| x.1 > 0.0);
    if by.len() < 2 { return vec![]; }
    by.sort_by(|a, b| b.1.total_cmp(&a.1).then(a.0.cmp(&b.0)));
    shares(by.into_iter().map(|(n, c)| (false, n, c)).collect())
}
fn shares(rows: Vec<(bool, String, f64)>) -> Vec<CostRow> {
    let max = rows.iter().map(|r| r.2).fold(0.0001, f64::max);
    rows.into_iter().filter(|r| r.0 || r.2 > 0.0).map(|(_, name, cost)| CostRow { name, cost, share: (cost / max) as f32 }).collect()
}

// ─── The lanes ───

/// How a round's bar is painted.
#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub enum Bar { #[default] Done, Live, Wait }

/// What the lanes draw: numbers alone, so an equal answer paints nothing.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Lanes {
    /// The manager's row first, then one a branch.
    pub rows: Vec<LaneRow>,
    pub t0: i64,
    pub t1: i64,
    /// The axis ends "now": a run at work. (It does not move by itself.)
    pub now: bool,
}
#[derive(Clone, Default, PartialEq, Debug)]
pub struct LaneRow { pub name: String, pub turns: Vec<i64>, pub bars: Vec<LaneBar> }
#[derive(Clone, Default, PartialEq, Debug)]
pub struct LaneBar { pub round: i64, pub from: i64, pub to: i64, pub how: Bar, pub failed: bool, pub unread: bool }

/// A department's lanes. The axis runs from the run's start to its last
/// change (`now`), a minute at least.
pub fn lanes(run: &Value, m: &str, rounds: &[Round], turns: &[Turn], now: i64) -> Lanes {
    let f = &run["snapshot"];
    let node = tree::node(f, m);
    let live = matches!(s(run, "status").as_str(), "running" | "waiting");
    let mine = || rounds.iter().filter(|r| r.home == m);
    let waits: HashSet<(String, String)> = live::View::of_run(run).map(|v| v.out).unwrap_or_default().into_iter().filter(|o| o.tone == live::Tone::Warn).map(|o| (o.home, o.branch)).collect();
    let my_turns: Vec<i64> = turns.iter().filter(|t| t.home == m).map(|t| t.at).collect();
    let times: Vec<i64> = mine().flat_map(|r| [r.from, r.to.unwrap_or(now)]).chain(my_turns.iter().copied()).collect();
    let start = crate::factories::answers::iso_ms(&s(run, "createdAt")).map(|x| x as i64).filter(|x| *x > 0);
    let t0 = times.iter().copied().chain(start).min().unwrap_or(now - 3_600_000);
    let t1 = times.iter().copied().chain([now, t0 + 60_000]).max().unwrap_or(now);
    let first = LaneRow { name: if tree::is_director_node(node) { "Director".into() } else { team::step_name(f, node) }, turns: my_turns, bars: vec![] };
    let rows = std::iter::once(first).chain(tree::branches_of(node).into_iter().map(|b| LaneRow {
        name: if b.name.is_empty() { "Branch".into() } else { b.name.clone() }, turns: vec![],
        bars: mine().filter(|r| r.branch == b.id).map(|r| LaneBar {
            round: r.round, from: r.from, to: r.to.unwrap_or(now), failed: r.failed, unread: r.unread && !r.failed,
            how: if r.to.is_some() || !live { Bar::Done } else if waits.contains(&(r.home.clone(), r.branch.clone())) { Bar::Wait } else { Bar::Live },
        }).collect(),
    })).collect();
    Lanes { rows, t0, t1, now: live }
}

impl Lanes {
    /// Where a time stands on an axis from `left` to `right`.
    pub fn x(&self, t: i64, left: f32, right: f32) -> f32 { left + (right - left) * ((t - self.t0) as f32 / (self.t1 - self.t0).max(1) as f32) }
    /// The axis's times for the room there is (one every 96, 2 to 5), without the same word twice.
    pub fn ticks(&self, room: f32) -> Vec<(i64, String)> {
        let k = ((room / 96.0).floor() as i64 + 1).clamp(2, 5);
        let mut out: Vec<(i64, String)> = vec![];
        for i in 0..k {
            let t = self.t0 + (self.t1 - self.t0) * i / (k - 1);
            let word = if i == k - 1 && self.now { "now".into() } else { hm(t) };
            if out.last().is_none_or(|l| l.1 != word) { out.push((t, word)); }
        }
        out
    }
}
/// A lane's name, cut as the web cuts it.
pub fn lane_name(name: &str) -> String { if name.chars().count() > 14 { name.chars().take(13).collect::<String>() + "…" } else { name.into() } }

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use serde_json::json;

    const M: i64 = 60_000;
    fn run(status: &str) -> Value {
        json!({ "status": status, "createdAt": "1970-01-01T00:01:00Z",
            "snapshot": { "roster": [{ "id": "manager" }, { "id": "lead", "name": "Web lead" }, { "id": "a", "name": "Ada", "model": "opus" }, { "id": "b", "name": "Bo", "model": "haiku" }],
                "nodes": [{ "id": "s", "type": "start" }, { "id": "d", "type": "manager", "branches": [{ "id": "web", "name": "Web" }] }, { "id": "l", "type": "manager", "employeeId": "lead", "branches": [{ "id": "x", "name": "Shell" }, { "id": "y", "name": "A long branch name" }] }, { "id": "u", "type": "employee", "employeeId": "a" }],
                "edges": [{ "id": "1", "source": "s", "sourceHandle": "out", "target": "d" }, { "id": "2", "source": "d", "sourceHandle": "web", "target": "l" }, { "id": "3", "source": "l", "sourceHandle": "x", "target": "u" }, { "id": "4", "source": "u", "sourceHandle": "out", "target": "l" }, { "id": "5", "source": "l", "sourceHandle": "finish", "target": "d" }] },
            "history": [{ "seq": 1, "type": "start" },
                { "seq": 2, "type": "handoff", "nodeId": "d" }, { "seq": 3, "type": "branch-out", "nodeId": "d", "branch": "web", "name": "Web", "round": 1, "message": "Do the web" },
                { "seq": 4, "type": "handoff", "nodeId": "l" }, { "seq": 5, "type": "branch-out", "nodeId": "l", "branch": "x", "name": "Shell", "round": 1 }, { "seq": 6, "type": "branch-out", "nodeId": "l", "branch": "y", "round": 1 },
                { "seq": 7, "type": "branch-back", "nodeId": "l", "branch": "x", "escalated": true }, { "seq": 8, "type": "handoff", "nodeId": "l" }, { "seq": 9, "type": "branch-out", "nodeId": "l", "branch": "x", "name": "Shell", "round": 2 }, { "seq": 10, "type": "branch-back", "nodeId": "l", "branch": "x" }],
            "usage": { "byEmployee": { "manager": { "costUsd": 1.0 }, "lead": { "costUsd": 0.5 }, "a": { "costUsd": 3.5 }, "gone": { "costUsd": 0.25 } } },
            "view": { "out": [{ "home": "l", "branch": "y", "tone": "warn" }] } })
    }
    fn times() -> HashMap<i64, i64> { [(1, 1), (2, 2), (3, 2), (4, 4), (5, 4), (6, 4), (7, 10), (8, 12), (9, 12), (10, 20)].into_iter().map(|(k, m)| (k, m * M)).collect() }

    #[test]
    fn rounds_and_turns() {
        let (r, t) = rounds_of(&run("running"), &times());
        let l: Vec<_> = r.iter().filter(|r| r.home == "l").map(|r| (r.name.as_str(), r.round, r.from / M, r.to.map(|t| t / M), r.failed, r.unread)).collect();
        assert_eq!(l, vec![("Shell", 1, 4, Some(10), true, false), ("y", 1, 4, None, false, false), ("Shell", 2, 12, Some(20), false, true)]);
        assert_eq!((r[0].name.as_str(), r[0].message.as_str()), ("Web", "Do the web"));
        assert_eq!(t.iter().filter(|t| t.home == "l").map(|t| t.at / M).collect::<Vec<_>>(), vec![4, 12]);
    }

    #[test]
    fn the_departments_and_their_line() {
        let v = run("running");
        let o = dept_options(&v["snapshot"]);
        assert_eq!(o, vec![("d".into(), "The Director's branches".into()), ("l".into(), "Web lead".into())]);
        let (r, _) = rounds_of(&v, &times());
        assert_eq!((dept_shown(&o, &r, ""), dept_shown(&o, &r, "l"), dept_shown(&o, &[], "gone")), ("d".into(), "l".into(), "d".into()));
        assert_eq!(dept_shown(&[], &r, "l"), "");
        let mine: Vec<&Round> = r.iter().filter(|r| r.home == "l").collect();
        assert_eq!(dept_line("Web lead", &mine, true), format!("Web lead, out since {}", hm(4 * M)));
        assert_eq!(dept_line("Web lead", &mine, false), format!("Web lead, nothing is out now, last back {}", hm(20 * M)));
        assert_eq!(dept_line("Web lead", &mine[2..], true), format!("Web lead, last back {}", hm(20 * M)));
        assert_eq!((dept_line("X", &[], true), dept_line("X", &[], false)), ("X, not started".into(), "X, not started".into()));
    }

    #[test]
    fn the_lanes_come_from_the_rounds() {
        let v = run("running");
        let (r, t) = rounds_of(&v, &times());
        let l = lanes(&v, "l", &r, &t, 21 * M);
        assert_eq!((l.t0, l.t1, l.now, l.rows.len()), (M, 21 * M, true, 3));
        assert_eq!((l.rows[0].name.as_str(), l.rows[0].turns.len(), l.rows[0].bars.len()), ("Web lead", 2, 0));
        assert_eq!(l.rows[1].bars.iter().map(|b| (b.round, b.how, b.failed, b.unread)).collect::<Vec<_>>(), vec![(1, Bar::Done, true, false), (2, Bar::Done, false, true)]);
        // Out still: to the end of the axis; it waits on the person.
        assert_eq!((l.rows[2].bars[0].how, l.rows[2].bars[0].to), (Bar::Wait, 21 * M));
        assert_eq!((l.x(M, 96.0, 296.0), l.x(11 * M, 96.0, 296.0), l.x(21 * M, 96.0, 296.0)), (96.0, 196.0, 296.0));
        assert_eq!(lane_name(&l.rows[2].name), "A long branch…");
        // The Director's own: its branch is at work.
        let d = lanes(&v, "d", &r, &t, 21 * M);
        assert_eq!((d.rows[0].name.as_str(), d.rows[1].bars[0].how), ("Director", Bar::Live));
        // Over: nothing is live, and the axis ends at a time.
        let over = lanes(&run("stopped"), "l", &r, &t, 21 * M);
        assert_eq!((over.now, over.rows[2].bars[0].how), (false, Bar::Done));
    }

    #[test]
    fn the_axis_says_each_time_once() {
        let l = Lanes { rows: vec![], t0: 60 * M, t1: 300 * M, now: true };
        assert_eq!(l.ticks(400.0).iter().map(|t| t.0 / M).collect::<Vec<_>>(), vec![60, 120, 180, 240, 300]);
        assert_eq!(l.ticks(400.0).last().unwrap().1, "now");
        assert_eq!(l.ticks(50.0).len(), 2);
        let short = Lanes { t1: 61 * M, ..l };
        assert_eq!(short.ticks(400.0).len(), 2);
        let (_, t) = rounds_of(&json!({}), &HashMap::new());
        let none = lanes(&json!({ "status": "running" }), "", &[], &t, 5 * M);
        assert_eq!((none.t1, none.t1 - none.t0), (5 * M, 60 * M));
    }

    #[test]
    fn what_it_cost() {
        let v = run("running");
        assert_eq!((dept_cost(&v, "l"), dept_cost(&v, "d")), (4.0, 1.0));
        let c = cost_rows(&v);
        // (Whoever is placed nowhere counts to the Director.)
        assert_eq!(c.iter().map(|r| (r.name.as_str(), r.cost)).collect::<Vec<_>>(), vec![("Director", 1.25), ("Web lead", 4.0)]);
        assert_eq!((c[0].share, c[1].share), (0.3125, 1.0));
        assert_eq!(cost_rows(&json!({})), vec![CostRow { name: "Director".into(), cost: 0.0, share: 0.0 }]);
        assert_eq!(model_rows(&v).iter().map(|r| r.name.clone()).collect::<Vec<_>>().len(), 2);
        assert!(model_rows(&json!({ "usage": { "byEmployee": { "a": { "costUsd": 1 } } } })).is_empty());
    }
}
