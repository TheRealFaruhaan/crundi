//! What an edit on the canvas does to the factory, pure: no GPUI. The rules are the web editor's
//! (tools/factory-flow/src/Editor.jsx isValidConnection, onConnect, addAt, onBeforeDelete; convert.js finishTargets,
//! cannotDeleteNode, freeSpot), as Android's FactoryEdit.kt has them, over the readers of `flow::tree`.
//!
//! An `Edit` says what the person did; `apply` answers the factory after it, or the sentence that says why not. A
//! field this client does not know stays as it was: only what an edit is about is written.

use super::live::one_line;
use super::tree::{self, branch_tree, branches_of, departments, edge_kind, is_fixed, is_manager_node, node, node_id, node_type, source, source_handle, target};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet, VecDeque};

/// The canvas's grid: a step dragged, added or moved by an arrow lands on it.
pub const SNAP: f64 = 16.0;
/// The round limit a connection gets when it closes a loop (one without a limit cannot run).
pub const LOOP_ROUNDS: i64 = 3;
pub const LOOP_WORDS: &str = "That closes a loop, so it got a round limit of 3. Change it on the connection.";

/// What the person did on the canvas.
#[derive(Clone, Debug, PartialEq)]
pub enum Edit {
    /// A step's new place.
    Move { id: String, x: f64, y: f64 },
    /// An output (or "note") led to a step.
    Connect { source: String, handle: String, target: String },
    /// A step of a kind ("employee:<id>", "manager:<id>", "decision:yesno|one|many", "join", "ask", "wait") added near a place.
    Add { kind: String, x: f64, y: f64 },
    DeleteNode(String),
    DeleteEdge(String),
    Tidy,
}

/// The factory after an edit, what to select, and a sentence to show.
#[derive(Clone, Debug, PartialEq)]
pub struct Done {
    pub factory: Value,
    pub select: Option<Pick>,
    pub say: Option<&'static str>,
}

/// What is chosen on a canvas: a step (a department by its manager's step) or a connection.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum Pick {
    Node(String),
    Edge(String),
}

impl Pick {
    pub fn id(&self) -> &str { match self { Pick::Node(i) | Pick::Edge(i) => i } }
}

/// Do an edit. `onward`: the server runs a manager's Finish on into its parent's branch ('factory-finish-onward').
/// Err: why it was not done ("" when there is nothing to say).
pub fn apply(f: &Value, e: &Edit, onward: bool) -> Result<Done, String> {
    let done = |factory, select| Ok(Done { factory, select, say: None });
    match e {
        Edit::Move { id, x, y } => {
            let mut out = f.clone();
            let n = list_mut(&mut out, "nodes").iter_mut().find(|n| node_id(n) == id).ok_or_else(String::new)?;
            if tree::position(n) == (*x, *y) { return Err(String::new()); }
            put_at(n, *x, *y);
            done(out, Some(Pick::Node(id.clone())))
        }
        Edit::Connect { source, handle, target } => connect(f, source, handle, target, onward),
        Edit::Add { kind, x, y } => {
            let mut out = f.clone();
            let (x, y) = free_spot(&out, snap(*x), snap(*y));
            let n = new_node(kind, x, y);
            let id = node_id(&n).to_string();
            list_mut(&mut out, "nodes").push(n);
            if kind == "decision:many" {
                let (jx, jy) = free_spot(&out, x, y + 240.0);
                let mut j = new_node("join", jx, jy);
                j["label"] = json!("Join");
                j["join"] = json!({ "forkId": id });
                list_mut(&mut out, "nodes").push(j);
            }
            done(out, Some(Pick::Node(id)))
        }
        Edit::DeleteNode(id) => {
            if let Some(why) = cannot_delete(f, &Pick::Node(id.clone())) { return Err(why); }
            node(f, id).ok_or_else(String::new)?;
            let mut out = f.clone();
            list_mut(&mut out, "nodes").retain(|n| node_id(n) != id);
            for n in list_mut(&mut out, "nodes").iter_mut().filter(|n| node_type(n) == "join") {
                if n["join"]["forkId"] == json!(id) { n["join"]["forkId"] = json!(""); }
            }
            list_mut(&mut out, "edges").retain(|e| source(e) != id && target(e) != id);
            done(out, None)
        }
        Edit::DeleteEdge(id) => {
            if let Some(why) = cannot_delete(f, &Pick::Edge(id.clone())) { return Err(why); }
            edge(f, id).ok_or_else(String::new)?;
            let mut out = f.clone();
            list_mut(&mut out, "edges").retain(|e| node_id(e) != id);
            done(out, None)
        }
        Edit::Tidy => {
            let at: HashMap<String, (f64, f64)> = super::tidy::tidy_positions(f).into_iter().map(|(id, x, y)| (id, (x, y))).collect();
            let mut out = f.clone();
            for n in list_mut(&mut out, "nodes") { if let Some(&(x, y)) = at.get(node_id(n)) { put_at(n, x, y); } }
            if out == *f { return Err(String::new()); }
            done(out, None)
        }
    }
}

fn list_mut<'a>(f: &'a mut Value, k: &str) -> &'a mut Vec<Value> {
    if !f.get(k).is_some_and(Value::is_array) { f[k] = json!([]); }
    f[k].as_array_mut().expect("a list")
}

// ─── What a new step is ───

/// A new id like genId(): prefix + random base-36.
pub fn gen_id(prefix: &str) -> String {
    use std::sync::atomic::{AtomicU64, Ordering};
    static C: AtomicU64 = AtomicU64::new(0);
    let ms = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis());
    let t = ms as u64 ^ (C.fetch_add(1, Ordering::Relaxed).wrapping_mul(0x9E37_79B9_7F4A_7C15));
    let mut x = t.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
    let mut out = String::from(prefix);
    for _ in 0..10 { let d = (x % 36) as u32; out.push(std::char::from_digit(d, 36).unwrap_or('0')); x /= 36; if x == 0 { x = t.rotate_left(17) | 1; } }
    out
}

/// newNode(): a step of a kind ("employee:<id>", "decision:yesno", "join", "ask", "wait").
pub fn new_node(kind: &str, x: f64, y: f64) -> Value {
    let (t, a) = kind.split_once(':').unwrap_or((kind, ""));
    let mut base = json!({ "id": gen_id("n_"), "type": t, "label": "", "position": { "x": coord(x), "y": coord(y) } });
    match t {
        // (A manager's own node: someone who is one, dragged in from the team.)
        "employee" | "manager" => { base["employeeId"] = json!(a); }
        "decision" => {
            let opts = if a == "yesno" { json!([]) } else { json!([{ "id": gen_id("o_"), "label": "Option 1" }, { "id": gen_id("o_"), "label": "Option 2" }]) };
            base["decision"] = json!({ "kind": a, "question": "", "options": opts, "answeredBy": null });
        }
        "join" => { base["join"] = json!({ "forkId": "" }); }
        "ask" => { base["ask"] = json!({ "prompt": "", "replies": [{ "id": gen_id("o_"), "label": "Go ahead" }, { "id": gen_id("o_"), "label": "Stop" }] }); }
        "wait" => { base["wait"] = json!({ "kind": "command", "minutes": 10, "at": "09:00", "command": "", "every": 60, "timeout": 60, "what": "" }); }
        _ => {}
    }
    base
}

/// A coordinate as the web writes it: 16, not 16.0.
fn coord(x: f64) -> Value { if x.fract() == 0.0 && x.abs() < 1e15 { json!(x as i64) } else { json!(x) } }
/// Move a step: its place alone changes, what else its position holds stays.
pub fn put_at(node: &mut Value, x: f64, y: f64) {
    if !node["position"].is_object() { node["position"] = json!({}); }
    node["position"]["x"] = coord(x);
    node["position"]["y"] = coord(y);
}
/// A coordinate on the grid (JavaScript's Math.round).
pub fn snap(v: f64) -> f64 { (v / SNAP + 0.5).floor() * SNAP }

pub fn edge<'a>(f: &'a Value, id: &str) -> Option<&'a Value> { tree::edges(f).into_iter().find(|e| node_id(e) == id) }

/// Someone works there: a person's step, a manager's, the Director's.
pub fn is_agent(n: &Value) -> bool { matches!(node_type(n), "manager" | "employee") }

/// The connection leaves a manager by one of its branches: its manager decides each round, so it needs no limit.
pub fn is_branch_edge(f: &Value, e: &Value) -> bool {
    edge_kind(e) == "flow" && branches_of(node(f, source(e))).iter().any(|b| b.id == source_handle(e))
}

/// The lane each connection back up the flow runs in, as the canvas draws it with every department open. `sizes`: the
/// steps as they are drawn (a lane runs clear of them); of one not in it, the web's.
pub fn lanes(f: &Value, sizes: HashMap<String, (f64, f64)>) -> HashMap<String, f64> {
    super::model::canvas(f, &super::model::CanvasIn { sizes, ..Default::default() }).lines.into_iter().filter_map(|l| Some((l.id, l.lane_x?))).collect()
}

// ─── Connecting ───

/// Where a manager's Finish may go (convert.js finishTargets): the Director's to the Result; a manager's back to the
/// manager it reports to, and, `onward`, on to a step of the branch it sits in; one not wired in yet, to any manager.
pub fn finish_targets(f: &Value, id: &str, onward: bool) -> HashSet<String> {
    let all = tree::nodes(f);
    let of = |t: &str| all.iter().filter(|n| node_type(n) == t && node_id(n) != id).map(|n| node_id(n).to_string()).collect::<HashSet<_>>();
    let Some(n) = node(f, id).filter(|n| node_type(n) == "manager") else { return HashSet::new() };
    if !is_manager_node(Some(n)) { return of("end"); }
    let t = branch_tree(f, false);
    let Some((parent, branch)) = t.manager(id).and_then(|m| Some((m.parent.clone()?, m.parent_branch.clone()))) else { return of("manager") };
    let mut out = HashSet::from([parent.clone()]);
    if !onward { return out; }
    let deps = departments(f);
    let own = deps.get(id);
    for (nid, at) in &t.node_branch {
        if nid == id || at.home != parent || at.id != branch || own.is_some_and(|d| d.holds(nid)) { continue; }
        if node(f, nid).is_some_and(|n| !matches!(node_type(n), "start" | "end")) { out.insert(nid.clone()); }
    }
    out
}

/// Every step an output ("note": a note) may lead to.
pub fn targets(f: &Value, from: &str, handle: &str, onward: bool) -> HashSet<String> {
    let Some(s) = node(f, from) else { return HashSet::new() };
    let all = |ok: &dyn Fn(&Value) -> bool| tree::nodes(f).into_iter().filter(|n| node_id(n) != from && ok(n)).map(|n| node_id(n).to_string()).collect();
    match handle {
        "note" if is_agent(s) => all(&is_agent),
        "note" => HashSet::new(),
        "finish" => finish_targets(f, from, onward),
        h if tree::outputs_of(s).iter().any(|o| o == h) => all(&|n| !matches!(node_type(n), "start" | "end")),
        _ => HashSet::new(),
    }
}

/// The output (or "note") leads to that step already: to lead it there again changes nothing.
pub fn leads(f: &Value, from: &str, handle: &str, to: &str) -> bool {
    tree::edges(f).into_iter().any(|e| source(e) == from && target(e) == to && if handle == "note" { edge_kind(e) == "note" } else { edge_kind(e) == "flow" && source_handle(e) == handle })
}

/// The steps reachable from `from` over flow connections, but for a manager's branches.
fn reaches(f: &Value, from: &str, to: &str) -> bool {
    let mut next: HashMap<&str, Vec<&str>> = HashMap::new();
    for e in tree::edges(f) { if edge_kind(e) == "flow" && !is_branch_edge(f, e) { next.entry(source(e)).or_default().push(target(e)); } }
    let (mut seen, mut todo) = (HashSet::new(), vec![from]);
    while let Some(id) = todo.pop() {
        if id == to { return true; }
        if seen.insert(id) { todo.extend(next.get(id).into_iter().flatten()); }
    }
    false
}

/// An output leads to one place, so its old connection goes; a note is left once. A connection that closes a loop
/// gets a round limit straight away.
fn connect(f: &Value, from: &str, handle: &str, to: &str, onward: bool) -> Result<Done, String> {
    if !targets(f, from, handle, onward).contains(to) { return Err(String::new()); }
    if leads(f, from, handle, to) { return Err(String::new()); }
    let id = gen_id("e_");
    let mut out = f.clone();
    if handle == "note" {
        list_mut(&mut out, "edges").push(json!({ "id": id, "kind": "note", "source": from, "sourceHandle": "note", "target": to, "requireNote": false, "noteLabel": "", "maxRounds": 0 }));
        return Ok(Done { factory: out, select: Some(Pick::Edge(id)), say: None });
    }
    list_mut(&mut out, "edges").retain(|e| !(edge_kind(e) == "flow" && source(e) == from && source_handle(e) == handle));
    let branch = branches_of(node(&out, from)).iter().any(|b| b.id == handle);
    let closes = !branch && reaches(&out, to, from);
    list_mut(&mut out, "edges").push(json!({ "id": id, "kind": "flow", "source": from, "sourceHandle": handle, "target": to, "requireNote": false, "noteLabel": "", "maxRounds": if closes { LOOP_ROUNDS } else { 0 } }));
    Ok(Done { factory: out, select: Some(Pick::Edge(id)), say: closes.then_some(LOOP_WORDS) })
}

// ─── Deleting ───

/// Why this cannot be deleted (None: it can). A manager's step goes only when its department holds nothing.
pub fn cannot_delete(f: &Value, p: &Pick) -> Option<String> {
    match p {
        Pick::Edge(id) => (source_handle(edge(f, id)?) == "finish").then(|| "A Finish cannot be removed. Lead it somewhere else instead.".to_string()),
        Pick::Node(id) => {
            let n = node(f, id)?;
            if is_fixed(Some(n)) { return Some("Start, the Director and the Result are always there.".into()); }
            if !is_manager_node(Some(n)) { return None; }
            let why = holds(f, id)?;
            let who = one_line(&tree::shown_name(tree::person(f, tree::employee_id(n))));
            Some(format!("{}'s node cannot be deleted yet. {why}.", if who.is_empty() { "This manager" } else { &who }))
        }
    }
}

/// Why a manager's node cannot stop being one (None: it can): its department still holds branches or steps.
pub(super) fn holds(f: &Value, id: &str) -> Option<String> {
    let many = |n: usize, one: &str, many: &str| format!("{n} {}", if n == 1 { one } else { many });
    let b = branches_of(node(f, id)).len();
    if b > 0 { return Some(format!("Remove its branches first: the department still has {}", many(b, "branch", "branches"))); }
    let held = departments(f).get(id).map_or(0, |d| d.own.len());
    (held > 0).then(|| format!("Its department still holds {}: take {} out of its frame first (or use Undo if you just switched this on)", many(held, "step", "steps"), if held == 1 { "it" } else { "them" }))
}

/// Near a place where no step stands: down by 80, and every twentieth try a column to the right (convert.js freeSpot).
pub fn free_spot(f: &Value, x: f64, y: f64) -> (f64, f64) {
    let round = |v: f64| (v + 0.5).floor();
    let cell = |x: f64, y: f64| (round(x / 40.0) as i64, round(y / 40.0) as i64);
    let taken: HashSet<(i64, i64)> = tree::nodes(f).into_iter().map(|n| { let (x, y) = tree::position(n); cell(x, y) }).collect();
    let (mut px, mut py) = (round(x), round(y));
    for i in 0..400 {
        if !taken.contains(&cell(px, py)) { break; }
        if i % 20 == 19 { px += 240.0; py = round(y); } else { py += 80.0; }
    }
    (px, py)
}

// ─── Undo ───

/// How many steps back are kept, and within how long a second change of the same words is the same step.
pub const HISTORY_MAX: usize = 100;
pub const TYPING_MS: i64 = 1500;

/// The factory as it stood before each change, and after each one taken back.
#[derive(Default)]
pub struct History<V = std::sync::Arc<Value>> {
    back: VecDeque<V>,
    ahead: Vec<V>,
    /// The words being typed and when they last changed.
    typing: Option<(String, i64)>,
}

impl<V> History<V> {
    /// A change is about to be made to `was`. `typing`: the field it is typed in (None: a step of its own).
    pub fn push(&mut self, was: V, typing: Option<&str>, now: i64) {
        self.ahead.clear();
        let same = matches!((&self.typing, typing), (Some((f, at)), Some(t)) if f == t && now - at < TYPING_MS);
        self.typing = typing.map(|t| (t.to_string(), now));
        if same { return; }
        self.back.push_back(was);
        if self.back.len() > HISTORY_MAX { self.back.pop_front(); }
    }
    pub fn undo(&mut self, now: V) -> Option<V> { self.typing = None; let v = self.back.pop_back()?; self.ahead.push(now); Some(v) }
    pub fn redo(&mut self, now: V) -> Option<V> { self.typing = None; let v = self.ahead.pop()?; self.back.push_back(now); Some(v) }
    pub fn can_undo(&self) -> bool { !self.back.is_empty() }
    pub fn can_redo(&self) -> bool { !self.ahead.is_empty() }
    pub fn clear(&mut self) { self.back.clear(); self.ahead.clear(); self.typing = None; }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The Director with a manager in it (one branch: a dev and a check), a tester after the manager, and the Result.
    fn f() -> Value {
        json!({ "id": "f", "name": "F", "kept": { "by": "a newer client" },
            "roster": [{ "id": "manager", "name": "Manager" }, { "id": "e1", "name": "Lead", "role": "manager" }, { "id": "e2", "name": "Dev" }],
            "nodes": [
                { "id": "s", "type": "start", "position": { "x": 0, "y": 0 } },
                { "id": "d", "type": "manager", "position": { "x": 0, "y": 96 } },
                { "id": "m", "type": "manager", "employeeId": "e1", "branches": [{ "id": "b1", "name": "Shell" }], "position": { "x": 0, "y": 240 } },
                { "id": "w", "type": "employee", "employeeId": "e2", "position": { "x": 0, "y": 400 }, "extra": 7 },
                { "id": "q", "type": "decision", "decision": { "kind": "yesno" }, "position": { "x": 0, "y": 500 } },
                { "id": "t", "type": "employee", "employeeId": "e2", "position": { "x": 400, "y": 240 } },
                { "id": "z", "type": "end", "position": { "x": 400, "y": 96 } }],
            "edges": [
                { "id": "a", "kind": "flow", "source": "s", "sourceHandle": "out", "target": "d" },
                { "id": "b", "kind": "flow", "source": "d", "sourceHandle": "out", "target": "m" },
                { "id": "c", "kind": "flow", "source": "m", "sourceHandle": "b1", "target": "w" },
                { "id": "e", "kind": "flow", "source": "w", "sourceHandle": "out", "target": "q" },
                { "id": "g", "kind": "flow", "source": "q", "sourceHandle": "yes", "target": "m" },
                { "id": "h", "kind": "flow", "source": "m", "sourceHandle": "finish", "target": "t" },
                { "id": "i", "kind": "flow", "source": "t", "sourceHandle": "out", "target": "d" },
                { "id": "j", "kind": "flow", "source": "d", "sourceHandle": "finish", "target": "z" }] })
    }
    fn go(f: &Value, e: Edit) -> Done { apply(f, &e, true).unwrap() }
    fn wire(f: &Value, a: &str, h: &str, b: &str) -> Result<Done, String> { apply(f, &Edit::Connect { source: a.into(), handle: h.into(), target: b.into() }, true) }
    fn set(l: &[&str]) -> HashSet<String> { l.iter().map(|s| s.to_string()).collect() }

    #[test]
    fn a_move_keeps_every_field_it_does_not_know() {
        let d = go(&f(), Edit::Move { id: "w".into(), x: 48.0, y: 416.0 });
        assert_eq!((d.factory["nodes"][3]["position"]["x"].clone(), d.factory["nodes"][3]["extra"].clone(), d.factory["kept"]["by"].clone()), (json!(48), json!(7), json!("a newer client")));
        assert_eq!(apply(&f(), &Edit::Move { id: "w".into(), x: 0.0, y: 400.0 }, true), Err(String::new()), "nowhere new");
        assert_eq!((snap(23.0), snap(24.0), snap(-9.0)), (16.0, 32.0, -16.0));
    }

    #[test]
    fn an_output_leads_to_one_place_and_a_loop_gets_a_limit() {
        // "no" back to the dev closes a loop inside the branch: 3 rounds, and the words that say so.
        let d = wire(&f(), "q", "no", "w").unwrap();
        let e = edge(&d.factory, d.select.as_ref().unwrap().id()).unwrap();
        assert_eq!((e["maxRounds"].clone(), d.say), (json!(3), Some(LOOP_WORDS)));
        // A branch is no such loop, and its old connection goes.
        let d = wire(&f(), "m", "b1", "q").unwrap();
        assert_eq!((d.say, edge(&d.factory, "c")), (None, None));
        // Where it leads already: no edit, so the connection keeps its rounds and its note.
        assert_eq!((wire(&f(), "m", "b1", "w"), wire(&f(), "w", "out", "q")), (Err(String::new()), Err(String::new())));
        // A note: once, only between people.
        let d = wire(&f(), "w", "note", "t").unwrap();
        assert_eq!(edge_kind(edge(&d.factory, d.select.as_ref().unwrap().id()).unwrap()), "note");
        assert!(wire(&d.factory, "w", "note", "t").is_err() && wire(&f(), "w", "note", "q").is_err());
        for (a, h, b) in [("w", "out", "w"), ("w", "out", "s"), ("w", "out", "z"), ("q", "maybe", "w"), ("w", "finish", "z")] { assert!(wire(&f(), a, h, b).is_err(), "{a} {h} {b}"); }
    }

    #[test]
    fn a_new_step_of_each_kind() {
        let one = new_node("decision:one", 16.0, 32.5);
        assert_eq!((one["decision"]["options"].as_array().unwrap().len(), one["position"].clone()), (2, json!({ "x": 16, "y": 32.5 })));
        assert_eq!((new_node("employee:e1", 0.0, 0.0)["employeeId"].clone(), new_node("wait", 0.0, 0.0)["wait"]["kind"].clone()), (json!("e1"), json!("command")));
        let ids: HashSet<String> = (0..200).map(|_| gen_id("n_")).collect();
        assert!(ids.len() == 200 && ids.iter().all(|i| i.len() == 12), "each its own");
    }

    #[test]
    fn a_loop_has_its_lane() {
        let l = lanes(&f(), Default::default());
        assert!(l.contains_key("g") || l.contains_key("i"), "{l:?}");
        assert!(!l.contains_key("a") && !l.contains_key("e"), "down the flow: none: {l:?}");
        // Wider steps: the lanes run clear of them.
        let wide = tree::nodes(&f()).into_iter().map(|n| (node_id(n).to_string(), (400.0, 100.0))).collect();
        let w = lanes(&f(), wide);
        assert!(l.iter().all(|(id, x)| w[id] > *x), "{l:?} {w:?}");
    }

    #[test]
    fn a_finish_goes_only_where_it_may() {
        assert_eq!(finish_targets(&f(), "d", true), set(&["z"]));
        assert_eq!(finish_targets(&f(), "m", false), set(&["d"]));
        assert_eq!(finish_targets(&f(), "m", true), set(&["d", "t"]), "its parent, and the step after it in that branch; never its own");
        assert_eq!(finish_targets(&f(), "w", true), set(&[]));
    }

    /// As scripts/test-factory-flow-convert.mjs checks the web's on the same factory.
    #[test]
    fn finish_targets_as_the_web_has_them() {
        let f = crate::fixtures::json("factory-finish-onward.json");
        assert_eq!(finish_targets(&f, "weblead", true), set(&["dir", "webtester", "dOk"]));
        assert_eq!(finish_targets(&f, "weblead", false), set(&["dir"]));
        assert_eq!(finish_targets(&f, "dir", true), set(&["end"]));
        // One not wired in yet: any manager's step.
        let mut loose = f.clone();
        loose["edges"].as_array_mut().unwrap().retain(|e| e["target"] != "weblead");
        assert_eq!(finish_targets(&loose, "weblead", true), set(&["dir"]));
    }

    #[test]
    fn a_step_goes_with_its_lines_and_what_holds_people_stays() {
        let d = go(&f(), Edit::DeleteNode("w".into()));
        assert!(node(&d.factory, "w").is_none() && edge(&d.factory, "c").is_none() && edge(&d.factory, "e").is_none() && edge(&d.factory, "g").is_some());
        assert_eq!(apply(&f(), &Edit::DeleteNode("m".into()), true), Err("Lead's node cannot be deleted yet. Remove its branches first: the department still has 1 branch.".into()));
        let mut g = f();
        g["nodes"][2]["branches"] = json!([]);
        g["edges"][2]["sourceHandle"] = json!("out");
        assert_eq!(cannot_delete(&g, &Pick::Node("m".into())).unwrap(), "Lead's node cannot be deleted yet. Its department still holds 2 steps: take them out of its frame first (or use Undo if you just switched this on).");
        for id in ["s", "d", "z"] { assert!(apply(&f(), &Edit::DeleteNode(id.into()), true).is_err()); }
        assert!(apply(&f(), &Edit::DeleteEdge("j".into()), true).is_err() && apply(&f(), &Edit::DeleteEdge("h".into()), true).is_err());
        assert!(edge(&go(&f(), Edit::DeleteEdge("e".into())).factory, "e").is_none());
    }

    #[test]
    fn pick_any_comes_with_its_join_and_both_go_apart() {
        let d = go(&f(), Edit::Add { kind: "decision:many".into(), x: 3.0, y: 403.0 });
        let l = d.factory["nodes"].as_array().unwrap();
        let (q, j) = (&l[7], &l[8]);
        assert_eq!((tree::position(q), j["join"]["forkId"].clone(), d.select.clone()), ((0.0, 480.0), q["id"].clone(), Some(Pick::Node(node_id(q).into()))), "the dev is at 0,400");
        let gone = go(&d.factory, Edit::DeleteNode(node_id(q).into())).factory;
        assert_eq!(gone["nodes"][7]["join"]["forkId"], json!(""), "a join without its decision");
    }

    #[test]
    fn undo_holds_a_hundred_and_typing_is_one_step() {
        let mut h: History<i32> = History::default();
        for i in 0..130 { h.push(i, None, 0); }
        let mut at = 130;
        let mut n = 0;
        while let Some(v) = h.undo(at) { at = v; n += 1; }
        assert_eq!((n, at), (100, 30));
        assert_eq!(h.redo(at), Some(31));
        let mut h: History<i32> = History::default();
        h.push(1, Some("name"), 0); h.push(2, Some("name"), 1000); h.push(3, Some("name"), 2400); h.push(4, Some("name"), 4000); h.push(5, Some("other"), 4100);
        assert_eq!((h.undo(6), h.undo(5), h.undo(4), h.undo(1)), (Some(5), Some(4), Some(1), None));
        assert!(h.can_redo() && !h.can_undo());
    }
}
