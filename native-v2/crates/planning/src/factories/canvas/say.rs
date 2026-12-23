//! What a card, a frame and a line say, pure: from the factory (nodes.jsx nodeTitle, body, modelWords, waitText,
//! Outputs) and, while a run goes, from the run (`crundi_core::flow::live`, Viewer.jsx). The words that core has
//! are core's; here they are only put together per card.

use crundi_core::flow::live::{one_line, Dot, RunView, NodeState, Tone};
use crundi_core::flow::model::NodeKind;
use crundi_core::flow::words::hold_words;
use crundi_core::flow::tree::{self, branch_tree, branches_of, node_id, node_type, source, source_handle, target};
use crundi_theme::Ico;
use serde_json::Value;
use std::collections::{HashMap, HashSet};

fn text<'a>(v: &'a Value, k: &str) -> &'a str { v.get(k).and_then(Value::as_str).unwrap_or("") }

/// A card's own words, as the definition has them.
#[derive(Clone, Debug, PartialEq)]
pub struct Say {
    pub icon: Ico,
    /// "Manager" or "Director" over the name ("" for a step).
    pub kind: &'static str,
    pub title: String,
    pub sub: String,
    /// "max 3" on a decision whose way back has a limit.
    pub tag: String,
    /// The outputs along the bottom that lead nowhere yet: how far along (0 to 1), and their words.
    pub loose: Vec<(f32, String)>,
    /// A Finish that leads nowhere yet.
    pub loose_finish: bool,
    /// A warning's mark; an error's edge and its first words beside the card.
    pub warn: bool,
    pub error: String,
    /// A decision's question, who answers it and how (its tooltip).
    pub tip: String,
    /// Its errors, else its warnings, each with how it is fixed (the tooltip of their mark).
    pub issues: String,
}

/// A step's words in the definition `f`; `wired`: its outputs that lead somewhere.
pub fn say(f: &Value, n: &Value, kind: &NodeKind, wired: &HashSet<&str>) -> Say {
    let person = tree::person(f, &tree::roster_of_node(Some(n)));
    let icon = match kind {
        NodeKind::Start => Ico::Play,
        NodeKind::Director | NodeKind::Manager => Ico::Crown,
        NodeKind::Decision => Ico::Decide,
        NodeKind::Join => Ico::Join,
        NodeKind::Ask => Ico::Ask,
        NodeKind::Wait => Ico::Wait,
        NodeKind::End => Ico::Flag,
        _ => Ico::User,
    };
    let outs: Vec<String> = tree::outputs_of(n).into_iter().filter(|h| h != "finish").collect();
    let named = outs.len() > 1 || !branches_of(Some(n)).is_empty();
    let loose = outs.iter().enumerate().filter(|(_, h)| named && !wired.contains(h.as_str()))
        .map(|(i, h)| ((i + 1) as f32 / (outs.len() + 1) as f32, tree::handle_label(n, h))).filter(|(_, w)| !w.is_empty()).collect();
    let limit = if *kind == NodeKind::Decision { tree::edges(f).into_iter().filter(|e| source(e) == node_id(n)).map(tree::max_rounds).find(|m| *m > 0).unwrap_or(0) } else { 0 };
    Say {
        icon,
        kind: match kind { NodeKind::Director => "Director", NodeKind::Manager => "Manager", _ => "" },
        title: title(n, person, kind),
        sub: sub(f, n, person, kind),
        tag: if limit > 0 { format!("max {limit}") } else { String::new() },
        loose,
        loose_finish: node_type(n) == "manager" && !wired.contains("finish"),
        warn: false,
        error: String::new(),
        tip: if *kind == NodeKind::Decision { asks(f, n) } else { String::new() },
        issues: String::new(),
    }
}

/// "Does it build? · Panel dev answers · Yes / no".
fn asks(f: &Value, n: &Value) -> String {
    let d = n.get("decision").unwrap_or(&Value::Null);
    let who = one_line(&tree::shown_name(tree::person(f, text(d, "answeredBy"))));
    let q = match text(d, "question") { "" => "No question yet", q => q };
    let how = match text(d, "kind") { "yesno" => "Yes / no", "one" => "Pick one", "many" => "Pick any", _ => "" };
    [q.to_string(), if who.is_empty() { who } else { format!("{who} answers") }, how.into()].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" \u{b7} ")
}

/// A step's name on one line: its label, else its person's, else its kind.
pub fn title(n: &Value, person: Option<&Value>, kind: &NodeKind) -> String { one_line(&named(n, person, kind)) }
fn named(n: &Value, person: Option<&Value>, kind: &NodeKind) -> String {
    let own = tree::shown_label(Some(n));
    if !own.is_empty() { return own; }
    let who = tree::shown_name(person);
    match kind {
        NodeKind::Employee | NodeKind::Manager | NodeKind::Director if !who.is_empty() => who,
        NodeKind::Employee => "Employee".into(),
        NodeKind::Manager => "Manager".into(),
        NodeKind::Director => "Director".into(),
        NodeKind::Start => "Start".into(),
        NodeKind::Decision => "Decision".into(),
        NodeKind::Join => "Join".into(),
        NodeKind::Ask => "Ask me".into(),
        NodeKind::Wait => "Wait".into(),
        NodeKind::End => "Result".into(),
        NodeKind::Other(t) => t.clone(),
    }
}

/// A step's name in the factory (menus, refusals).
pub fn name_of(f: &Value, id: &str) -> String {
    tree::node(f, id).map(|n| title(n, tree::person(f, &tree::roster_of_node(Some(n))), &NodeKind::of(n))).unwrap_or_default()
}

/// A department's name (menus, its toggle's words).
pub fn dept_name(f: &Value, manager: &str) -> String { one_line(&tree::dept_name(f, manager)) }

/// Where a step is, for the second line of one whose name another has too: "In Web shell, after Panel dev (No)".
pub fn whereabouts(f: &Value, id: &str) -> String {
    let deps = tree::departments(f);
    let dept = deps.iter().filter(|d| d.id != id && d.holds(id)).min_by_key(|d| d.member_set().len()).map(|d| format!("in {}", dept_name(f, &d.id)));
    let after = tree::edges(f).into_iter().find(|e| tree::edge_kind(e) == "flow" && target(e) == id).map(|e| {
        let by = tree::node(f, source(e)).map(|n| tree::handle_label(n, source_handle(e))).unwrap_or_default();
        format!("after {}{}", name_of(f, source(e)), if by.is_empty() { by } else { format!(" ({})", one_line(&by)) })
    });
    let t = dept.into_iter().chain(after).collect::<Vec<_>>().join(", ");
    if t.is_empty() { "Nothing leads to it yet".into() } else { t[..1].to_uppercase() + &t[1..] }
}

/// "Opus, high": the person's model.
fn model_words(p: &Value) -> String {
    let m = match text(p, "model") { "" => "Default model".to_string(), v => crate::factories::model::model_options(v).into_iter().find(|o| o.0 == v).map(|o| o.1).unwrap_or_else(|| v.to_string()) };
    match text(p, "effort") { "" => m, e => format!("{m}, {e}") }
}

fn sub(f: &Value, n: &Value, person: Option<&Value>, kind: &NodeKind) -> String {
    let keeps = |on: bool| if on { ", keeps memory" } else { "" };
    match (kind, person) {
        (NodeKind::Manager | NodeKind::Employee, None) => "Nobody assigned".into(),
        (NodeKind::Manager | NodeKind::Director, Some(p)) => format!("{}{}", model_words(p), keeps(text(p, "memory") != "fresh")),
        (NodeKind::Employee, Some(p)) => format!("{}{}", model_words(p), keeps(text(p, "memory") == "keep")),
        (NodeKind::Start, _) => "The task comes in".into(),
        (NodeKind::Join, _) => match n.get("join").map(|j| text(j, "forkId")).and_then(|id| tree::node(f, id)) {
            Some(d) => format!("Waits for {}", if tree::label(d).is_empty() { "its decision" } else { tree::label(d) }),
            None => "Choose which decision it joins".into(),
        },
        (NodeKind::Ask, _) => match n.get("ask").map(|a| text(a, "prompt")) { Some(p) if !p.is_empty() => p.lines().next().unwrap_or("").to_string(), _ => "No question yet".into() },
        (NodeKind::Wait, _) => n.get("wait").map(wait_words).unwrap_or_default(),
        (NodeKind::End, _) => "Presented by the Director".into(),
        _ => String::new(),
    }
}

/// "For 10 min", "Until 07:30", "Until `npm test` succeeds · 60 min max".
pub fn wait_words(w: &Value) -> String {
    let lim = |k: &str| { let m = w.get(k).and_then(Value::as_f64).unwrap_or(0.0); if m >= 120.0 && m % 60.0 == 0.0 { format!("{} h", m / 60.0) } else { format!("{m} min") } };
    match text(w, "kind") {
        "time" => format!("For {}", lim("minutes")),
        "until" => format!("Until {}", text(w, "at")),
        "command" => match text(w, "command") { "" => format!("No command yet · {} max", lim("timeout")), c => format!("Until `{c}` succeeds · {} max", lim("timeout")) },
        _ => match text(w, "what") { "" => format!("For a signal · {} max", lim("timeout")), t => format!("For a signal: {t} · {} max", lim("timeout")) },
    }
}

// ─── The run ───

/// A dot before a line's words: a branch out now, one that came back, a return not read yet, one that stands still.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ChipDot { Live, Done, Unread, Parked }

/// What a card shows of the run (or of a Dry run) instead of, and beside, its own words.
#[derive(Clone, Debug, PartialEq)]
pub struct CardLive {
    pub dot: Dot,
    /// "" keeps the card's own line.
    pub sub: String,
    pub tone: Tone,
    pub tick: bool,
    pub not_started: bool,
    pub retired: bool,
    /// The clock's start, while it runs.
    pub since: Option<i64>,
    /// "1 / 3" on a decision in place of "max 3".
    pub tag: String,
    /// A closed department's branches that went out: their ids and rounds.
    pub rounds: Vec<(String, i64)>,
}

impl CardLive {
    /// Someone is at work there now: its dot moves.
    pub fn at_work(&self) -> bool { self.dot == Dot::Ok }
}

/// What a line shows of the run.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct LineLive {
    pub used: bool,
    pub hot: bool,
    /// In place of its own words ("2 of 3", "Tokens back, unread").
    pub words: Option<String>,
    pub chip: Option<(ChipDot, i64)>,
}

/// One row of the Out now card.
#[derive(Clone, Debug, PartialEq)]
pub struct Out { pub name: String, pub place: String, pub at: String, pub warn: bool, pub since: Option<i64>, pub node_id: String }

/// One row of Returns to read: "Tokens", "back from Tokens dev, for Web lead", "21:04" ("" not known), the reader's step.
#[derive(Clone, Debug, PartialEq)]
pub struct Back { pub name: String, pub words: String, pub at: String, pub node_id: String }

/// Everything the canvas says about the run, each part compared with what it said before.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Live {
    pub cards: HashMap<String, CardLive>,
    /// A frame's line in place of its own ("director" for the Director's).
    pub frames: HashMap<String, (String, Tone)>,
    pub lines: HashMap<String, LineLive>,
    /// Jobs the Director handed out: the step each is drawn on.
    pub jobs: Vec<String>,
    pub active: Vec<String>,
    pub out: Vec<Out>,
    /// Returns not read yet.
    pub returns: Vec<Back>,
    /// It is live but nobody moves (paused, crashed, finished).
    pub still: bool,
}

/// What `run` says on the canvas of its snapshot `f` (`live`: the point shown is now).
pub fn of_run(f: &Value, run: &Value, live: bool, times: &HashMap<i64, i64>, tz: chrono::FixedOffset) -> Live {
    use crundi_core::flow::live::{server_out, server_returns, server_since, View};
    let view = View::of_run(run).filter(|_| live);
    let since = view.as_ref().map(server_since).unwrap_or_default();
    let v = RunView::new(Some(run), live, since, times.clone(), tz);
    let t = branch_tree(f, false);
    let deps = tree::departments(f);
    let mut out = Live { still: v.still(), active: v.active_ids(), ..Default::default() };
    let rounds_of = |id: &str| branches_of(tree::node(f, id)).into_iter().filter_map(|b| v.branch_state(id, &b.id).filter(|s| s.round > 0).map(|s| (b.id.clone(), s.round))).collect::<Vec<_>>();
    for n in tree::nodes(f) {
        let id = node_id(n);
        let Some(l) = v.node_live(id) else { continue };
        if v.doing(id).is_some_and(|d| d.job.is_some()) { out.jobs.push(id.to_string()); }
        let tag = if node_type(n) != "decision" { String::new() } else {
            tree::edges(f).into_iter().find(|e| source(e) == id && tree::max_rounds(e) > 0).map(|e| format!("{} / {}", used_rounds(run, &v, e), tree::max_rounds(e))).unwrap_or_default()
        };
        out.cards.insert(id.to_string(), CardLive { dot: l.dot, sub: l.sub, tone: l.tone, tick: l.done, not_started: l.not_started, retired: v.state(id) == NodeState::Retired, since: l.since, tag, rounds: vec![] });
    }
    for d in deps.iter() {
        if let Some(l) = v.dept_line(&d.id) { out.frames.insert(d.id.clone(), (l.text, l.tone)); }
        if let Some(l) = v.closed_live(&d.id) {
            // (Kept apart from its manager's card: only one of the two is on show.)
            out.cards.insert(closed_key(&d.id), CardLive { dot: l.dot, sub: l.sub, tone: l.tone, tick: l.done, not_started: l.not_started, retired: false, since: l.since, tag: String::new(), rounds: rounds_of(&d.id) });
        }
    }
    if let Some(l) = v.director_line() { out.frames.insert(DIRECTOR.into(), (l.text, l.tone)); }
    for e in tree::edges(f) {
        if tree::edge_kind(e) == "note" { continue; }
        let mut x = LineLive { used: v.used(e), hot: v.hot(e), ..Default::default() };
        let branch = branches_of(tree::node(f, source(e))).into_iter().find(|b| b.id == source_handle(e));
        if let Some(b) = &branch {
            x.chip = v.branch_state(source(e), &b.id).filter(|s| s.round > 0).map(|s| (if !s.out { ChipDot::Done } else if v.still() || !live { ChipDot::Parked } else { ChipDot::Live }, s.round));
        } else if tree::max_rounds(e) > 0 {
            x.words = Some(format!("{} of {}", used_rounds(run, &v, e), tree::max_rounds(e)));
        }
        if branch.is_none() && source_handle(e) != "finish" && t.manager(target(e)).is_some()
            && let Some(at) = t.branch_at(source(e)).filter(|at| at.home == target(e))
            && let Some(r) = v.unread_returns(target(e)).into_iter().find(|r| r.branch == at.id) {
            x.words = Some(format!("{} back, unread", if r.name.is_empty() { &r.branch } else { &r.name }));
            x.chip = Some((ChipDot::Unread, 0));
        }
        out.lines.insert(node_id(e).to_string(), x);
    }
    if live {
        let since: Vec<Option<i64>> = view.as_ref().map(|v| v.out.iter().map(|o| o.since).collect()).unwrap_or_default();
        let rows = match &view { Some(w) => server_out(w, f), None => v.out_now() };
        out.out = rows.into_iter().enumerate().map(|(i, r)| Out { name: one_line(&r.name), place: one_line(&r.place), at: one_line(&r.at), warn: r.warn, since: since.get(i).copied().flatten().filter(|_| !v.still()), node_id: r.node_id }).collect();
        out.returns = match &view { Some(w) => server_returns(w), None => v.returns_to_read() }.into_iter()
            .map(|r| Back { name: one_line(&r.name), words: one_line(&r.words), at: r.at.and_then(chrono::DateTime::from_timestamp_millis).map(|t| t.with_timezone(&tz).format("%H:%M").to_string()).unwrap_or_default(), node_id: r.node_id }).collect();
    }
    out
}

impl Live {
    /// Whether the drawing under the clocks and the cards over it is the same: when a clock started is not part of it.
    pub fn draws_as(&self, o: &Live) -> bool {
        let plain = |l: &CardLive| CardLive { since: l.since.map(|_| 0), ..l.clone() };
        self.frames == o.frames && self.lines == o.lines && self.jobs == o.jobs && self.cards.len() == o.cards.len()
            && self.cards.iter().all(|(k, l)| o.cards.get(k).is_some_and(|m| l == m || plain(l) == plain(m)))
    }
}

/// The Director's frame in `Live::frames`.
pub const DIRECTOR: &str = "director";
/// A closed department's box in `Live::cards` (its manager's own card has the step's id).
pub fn closed_key(id: &str) -> String { format!("closed:{id}") }

/// How many rounds of a loop are used: the server's count ('factory-run-limits'), else how often it was taken.
fn used_rounds(run: &Value, v: &RunView, e: &Value) -> i64 {
    let taken = run.get("edgeCounts").and_then(|c| c.get(node_id(e))).and_then(Value::as_i64).unwrap_or(0);
    v.loop_of(node_id(e)).map_or(taken, |l| l.used).min(tree::max_rounds(e))
}

/// What a Dry run says at the steps themselves: who holds each, in core's words, warn while one waits on the person;
/// the ways taken so far, and a loop's rounds (`taken`: how often each connection was, by its id).
pub fn of_dry(f: &Value, tokens: &[(String, String)], taken: &HashMap<String, i64>) -> Live {
    let mut at: HashMap<&str, Vec<&str>> = HashMap::new();
    for (id, s) in tokens { at.entry(id).or_default().push(s); }
    let lines = if tokens.is_empty() && taken.is_empty() { HashMap::new() } else {
        tree::edges(f).into_iter().map(|e| {
            let (n, max) = (taken.get(node_id(e)).copied().unwrap_or(0), tree::max_rounds(e));
            (node_id(e).to_string(), LineLive { used: n > 0, words: (max > 0).then(|| format!("{} of {max}", n.min(max))), ..Default::default() })
        }).collect()
    };
    Live { cards: at.into_iter().map(|(id, l)| (id.to_string(), holder(&l))).collect(), lines, ..Default::default() }
}

/// And in the closed departments, once it is known what each one hides.
pub fn dry_closed(live: &mut Live, tokens: &[(String, String)], hidden_by: &HashMap<String, String>) {
    let mut at: HashMap<&str, Vec<&str>> = HashMap::new();
    for (id, s) in tokens { if let Some(by) = hidden_by.get(id) { at.entry(by).or_default().push(s); } }
    for (id, l) in at { live.cards.insert(closed_key(id), holder(&l)); }
}

fn holder(at: &[&str]) -> CardLive {
    let dot = if at.contains(&"ask") { Dot::Warn } else if at.iter().any(|s| matches!(*s, "work" | "answer" | "delegated")) { Dot::Ok } else { Dot::Parked };
    CardLive { dot, sub: hold_words(at), tone: if dot == Dot::Warn { Tone::Warn } else { Tone::Plain }, tick: false, not_started: false, retired: false, since: None, tag: String::new(), rounds: vec![] }
}

/// A line's words in the run: "max 3" in them reads "2 of 3" ("No, max 3": "No, 2 of 3").
pub fn live_words(own: &str, live: Option<&LineLive>) -> String {
    let Some(w) = live.and_then(|l| l.words.as_ref()) else { return own.to_string() };
    if live.is_some_and(|l| l.chip.is_some_and(|c| c.0 == ChipDot::Unread)) { return w.clone(); }
    match own.find("max ") {
        Some(i) => { let end = own[i + 4..].find(|c: char| !c.is_ascii_digit()).map_or(own.len(), |e| i + 4 + e); format!("{}{w}{}", &own[..i], &own[end..]) }
        None => own.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_dry_run_says_who_holds_and_the_rounds() {
        let f = json!({ "roster": [], "nodes": [{ "id": "a", "type": "employee" }, { "id": "b", "type": "decision" }], "edges": [{ "id": "x", "kind": "flow", "source": "a", "sourceHandle": "out", "target": "b" }, { "id": "y", "kind": "flow", "source": "b", "sourceHandle": "no", "target": "a", "maxRounds": 3 }] });
        let l = of_dry(&f, &[("a".into(), "work".into()), ("b".into(), "ask".into())], &HashMap::from([("y".to_string(), 1)]));
        assert_eq!((l.cards["a"].dot, l.cards["b"].dot), (Dot::Ok, Dot::Warn));
        assert_eq!((l.lines["x"].used, l.lines["y"].used, l.lines["y"].words.as_deref()), (false, true, Some("1 of 3")));
        assert!(of_dry(&f, &[], &HashMap::new()).lines.is_empty());
    }

    #[test]
    fn waits_in_a_few_words() {
        for (w, want) in [
            (json!({ "kind": "time", "minutes": 10 }), "For 10 min"), (json!({ "kind": "time", "minutes": 180 }), "For 3 h"), (json!({ "kind": "until", "at": "07:30" }), "Until 07:30"),
            (json!({ "kind": "command", "command": "npm test", "timeout": 60 }), "Until `npm test` succeeds · 60 min max"), (json!({ "kind": "command", "timeout": 120 }), "No command yet · 2 h max"),
            (json!({ "kind": "signal", "what": "deploy", "timeout": 5 }), "For a signal: deploy · 5 min max"),
        ] { assert_eq!(wait_words(&w), want); }
    }

    /// Phase 8, job L, 18: the server's own row is the card's line, and a quiet card is as wide as it needs.
    #[test]
    fn a_card_in_a_run_is_as_wide_as_the_servers_line() {
        struct Six;
        impl crate::factories::canvas::scene::Measure for Six { fn width(&mut self, t: &str, _: f32, _: bool, _: bool) -> f64 { 6.0 * t.chars().count() as f64 } }
        let f = json!({ "roster": [{ "id": "a", "name": "Ada" }], "nodes": [{ "id": "w", "type": "employee", "employeeId": "a" }], "edges": [] });
        let run = |sub: &str, dot: &str| json!({ "status": "running", "snapshot": f, "tokens": [], "view": { "tree": [{ "name": "Ada", "sub": sub, "state": { "dot": dot }, "target": { "nodeId": "w" } }] } });
        let wide = |r: &Value| {
            let live = of_run(&f, r, true, &Default::default(), chrono::FixedOffset::east_opt(0).unwrap());
            let n = tree::node(&f, "w").unwrap();
            let k = NodeKind::of(n);
            (live.cards["w"].sub.clone(), crate::factories::canvas::scene::card_size(&say(&f, n, &k, &Default::default()), &k, live.cards.get("w"), &mut Six).0)
        };
        let (none, own) = wide(&run("", "parked"));
        let (said, more) = wide(&run("Then Approved?, a no", "parked"));
        assert_eq!((none.as_str(), said.as_str()), ("", "Then Approved?, a no"));
        assert!(more > own, "{own} {more}");
        assert_eq!(wide(&run("Editing", "live")).1, super::super::sizes::CARD_MAX_W as f64);
    }

    #[test]
    fn a_card_says_its_person_and_its_loose_ends() {
        let f = json!({ "roster": [{ "id": "manager", "name": "Manager", "model": "opus" }, { "id": "a", "name": "Ada", "model": "sonnet", "effort": "high", "memory": "keep" }],
            "nodes": [{ "id": "d", "type": "manager" }, { "id": "w", "type": "employee", "employeeId": "a" }, { "id": "q", "type": "decision", "label": "Good?", "decision": { "kind": "yesno" } }, { "id": "n", "type": "employee" }],
            "edges": [{ "id": "e", "kind": "flow", "source": "q", "sourceHandle": "no", "target": "w", "maxRounds": 3 }] });
        let of = |id: &str, wired: &[&str]| { let n = tree::node(&f, id).unwrap(); say(&f, n, &NodeKind::of(n), &wired.iter().copied().collect()) };
        let d = of("d", &[]);
        assert_eq!((d.kind, d.title.as_str(), d.sub.as_str(), d.loose_finish, d.loose.len()), ("Director", "Director", "Opus, keeps memory", true, 0));
        assert_eq!(of("w", &[]).sub, "Sonnet, high, keeps memory");
        let q = of("q", &["no"]);
        assert_eq!((q.title.as_str(), q.tag.as_str(), q.loose.clone()), ("Good?", "max 3", vec![(1. / 3., "Yes".to_string())]));
        assert_eq!((of("n", &[]).title.as_str(), of("n", &[]).sub.as_str()), ("Employee", "Nobody assigned"));
    }

    #[test]
    fn a_limit_reads_as_rounds_used() {
        let l = LineLive { words: Some("2 of 3".into()), ..Default::default() };
        assert_eq!(live_words("No, max 3", Some(&l)), "No, 2 of 3");
        assert_eq!(live_words("max 3, note", Some(&l)), "2 of 3, note");
        assert_eq!(live_words("Yes", None), "Yes");
    }
}
