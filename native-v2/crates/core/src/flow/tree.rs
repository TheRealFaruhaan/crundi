//! The factory definition's readers: src/factory-model.js outputsOf, branchesOf, rosterOfNode, branchTree (with
//! opts.loose), shownName, shownLabel, shownPersona, shownFactory, and tools/factory-flow/src/convert.js departments,
//! homeOf, handleLabel, isManagerNode, isFixed, deptName, frameTitle, frameSub; Android's FactoryEdit has the same.
//! Held by the matching cases of scripts/test-factory-branches.mjs, FactoryBranchesTest.kt and Android's
//! factory-departments.json, over factory-branched.json and scripts/fixtures/factory-finish-onward.json.
//!
//! The definition stays a `serde_json::Value`; nothing here rewrites it. Every reader sees it as the server's
//! normalizeFactory would leave it (an edge's kind is "note" or else "flow", its output "out" when it names none, a
//! manager node naming "manager" is the Director's), so a field, a node kind or an edge kind this client does not
//! know is kept and read the way the web reads it after the server's normalize.

use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};

/// The Director's roster id.
pub const MANAGER_ID: &str = "manager";

const OLD_PERSONA: &str = "You are the Manager of this factory.";
const NEW_PERSONA: &str = "You are the Director of this factory.";

fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(Value::as_str).unwrap_or("")
}

/// JavaScript's truthiness of a field: true, a number not 0, a string not empty, any object or array.
fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// A string's length as JavaScript counts it (UTF-16 units), which every width rule is written in.
pub fn js_len(s: &str) -> usize {
    s.encode_utf16().count()
}

/// The objects of one of the definition's lists ("nodes", "edges", "roster"); anything else in it is passed over.
pub fn items<'a>(f: &'a Value, list: &str) -> Vec<&'a Value> {
    f.get(list).and_then(Value::as_array).map(|a| a.iter().filter(|x| x.is_object()).collect()).unwrap_or_default()
}

/// The factory's steps.
pub fn nodes(f: &Value) -> Vec<&Value> {
    items(f, "nodes")
}

/// The factory's connections.
pub fn edges(f: &Value) -> Vec<&Value> {
    items(f, "edges")
}

/// The factory's people.
pub fn roster(f: &Value) -> Vec<&Value> {
    items(f, "roster")
}

/// The step with this id.
pub fn node<'a>(f: &'a Value, id: &str) -> Option<&'a Value> {
    nodes(f).into_iter().find(|n| node_id(n) == id)
}

/// The roster entry with this id (none for "").
pub fn person<'a>(f: &'a Value, id: &str) -> Option<&'a Value> {
    if id.is_empty() {
        return None;
    }
    roster(f).into_iter().find(|p| text(p, "id") == id)
}

/// A step's, a connection's or a person's id.
pub fn node_id(v: &Value) -> &str {
    text(v, "id")
}

/// A step's kind ("start", "manager", "employee", "decision", "join", "ask", "wait", "end", or one this client does not know).
pub fn node_type(n: &Value) -> &str {
    text(n, "type")
}

/// A step's own label, as stored.
pub fn label(n: &Value) -> &str {
    text(n, "label")
}

/// The person at a step: an employee's, a manager's ("" on the Director's node, also when it names "manager").
pub fn employee_id(n: &Value) -> &str {
    let e = text(n, "employeeId");
    match node_type(n) {
        "manager" if e == MANAGER_ID => "",
        "manager" | "employee" => e,
        _ => "",
    }
}

/// A step's stored position (0 where it has none).
pub fn position(n: &Value) -> (f64, f64) {
    let p = n.get("position");
    let c = |k: &str| p.and_then(|p| p.get(k)).and_then(Value::as_f64).filter(|x| x.is_finite()).unwrap_or(0.0);
    (c("x"), c("y"))
}

/// A connection's kind: "note", else "flow" (normalizeFactory's oneOf).
pub fn edge_kind(e: &Value) -> &'static str {
    if text(e, "kind") == "note" { "note" } else { "flow" }
}

/// A connection's source step.
pub fn source(e: &Value) -> &str {
    text(e, "source")
}

/// A connection's target step.
pub fn target(e: &Value) -> &str {
    text(e, "target")
}

/// The output a connection leaves by: "note" for a note, "out" when it names none.
pub fn source_handle(e: &Value) -> &str {
    if edge_kind(e) == "note" {
        return "note";
    }
    match text(e, "sourceHandle") {
        "" => "out",
        h => h,
    }
}

/// A flow connection's round limit (0: none), as normalizeFactory keeps it: 1 to 100.
pub fn max_rounds(e: &Value) -> i64 {
    if edge_kind(e) != "flow" {
        return 0;
    }
    let n = match e.get("maxRounds") {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(0.0),
        Some(Value::String(s)) if !s.trim().is_empty() => s.trim().parse().unwrap_or(0.0),
        _ => 0.0,
    };
    if n > 0.0 { ((n + 0.5).floor() as i64).clamp(1, 100) } else { 0 }
}

/// Whether a flow connection asks for a note.
pub fn require_note(e: &Value) -> bool {
    edge_kind(e) == "flow" && truthy(e.get("requireNote"))
}

/// A connection's note label.
pub fn note_label(e: &Value) -> &str {
    text(e, "noteLabel")
}

/// One of a manager node's branches.
#[derive(Clone, Debug, PartialEq)]
pub struct Branch {
    pub id: String,
    pub name: String,
}

/// A choice of a decision or a reply of an Ask me: its id and its words.
#[derive(Clone, Debug, PartialEq)]
pub struct Choice {
    pub id: String,
    pub label: String,
}

fn choices(list: Option<&Value>) -> Vec<Choice> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for o in list.and_then(Value::as_array).into_iter().flatten() {
        let id = text(o, "id");
        if !o.is_object() || id.is_empty() || !seen.insert(id) {
            continue;
        }
        out.push(Choice { id: id.to_string(), label: text(o, "label").trim().to_string() });
    }
    out
}

/// A manager node's branches (none for every other step, and for a node without any).
pub fn branches_of(n: Option<&Value>) -> Vec<Branch> {
    let Some(n) = n.filter(|n| node_type(n) == "manager") else { return Vec::new() };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for b in n.get("branches").and_then(Value::as_array).into_iter().flatten() {
        let id = text(b, "id");
        if !b.is_object() || id.is_empty() || !seen.insert(id) {
            continue;
        }
        out.push(Branch { id: id.to_string(), name: text(b, "name").trim().to_string() });
    }
    out
}

/// A decision's kind ("yesno", "one", "many") and its options.
pub fn decision_of(n: &Value) -> (&str, Vec<Choice>) {
    let d = n.get("decision");
    let kind = match d.map(|d| text(d, "kind")) {
        Some(k @ ("one" | "many")) => k,
        _ => "yesno",
    };
    (kind, if kind == "yesno" { Vec::new() } else { choices(d.and_then(|d| d.get("options"))) })
}

/// Who answers a decision ("" when whoever arrives does).
pub fn answered_by(n: &Value) -> &str {
    if node_type(n) != "decision" {
        return "";
    }
    n.get("decision").map(|d| text(d, "answeredBy")).unwrap_or("")
}

fn replies_of(n: &Value) -> Vec<Choice> {
    choices(n.get("ask").and_then(|a| a.get("replies")))
}

fn wait_two(n: &Value) -> bool {
    matches!(n.get("wait").map(|w| text(w, "kind")), Some("command" | "signal"))
}

/// The Director's own node: the manager node that names nobody.
pub fn is_director_node(n: Option<&Value>) -> bool {
    n.is_some_and(|n| node_type(n) == "manager" && employee_id(n).is_empty())
}

/// A manager's own node (not the Director's).
pub fn is_manager_node(n: Option<&Value>) -> bool {
    n.is_some_and(|n| node_type(n) == "manager" && !employee_id(n).is_empty())
}

/// Start, End and the Director's own node are always there; a manager's node is an ordinary one.
pub fn is_fixed(n: Option<&Value>) -> bool {
    n.is_some_and(|x| matches!(node_type(x), "start" | "end")) || is_director_node(n)
}

/// The roster id of the person at a step: the Director's node is "manager"; "" for a step nobody works at.
pub fn roster_of_node(n: Option<&Value>) -> String {
    match n.map(|n| (node_type(n), employee_id(n))) {
        Some(("manager", "")) => MANAGER_ID.to_string(),
        Some(("manager" | "employee", e)) => e.to_string(),
        _ => String::new(),
    }
}

/// The outputs a step offers; none for End and for a kind this client does not know.
pub fn outputs_of(n: &Value) -> Vec<String> {
    let v = |l: &[&str]| l.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    match node_type(n) {
        "start" | "employee" | "join" => v(&["out"]),
        "manager" => {
            let b = branches_of(Some(n));
            if b.is_empty() { v(&["out", "finish"]) } else { b.into_iter().map(|b| b.id).chain(["finish".to_string()]).collect() }
        }
        "decision" => {
            let (kind, opts) = decision_of(n);
            if kind == "yesno" {
                return v(&["yes", "no"]);
            }
            let mut ids: Vec<String> = opts.into_iter().map(|o| o.id).collect();
            if kind == "many" {
                ids.push("none".into());
            }
            ids
        }
        "ask" => replies_of(n).into_iter().map(|r| r.id).collect(),
        "wait" => if wait_two(n) { v(&["done", "timeout"]) } else { v(&["out"]) },
        _ => Vec::new(),
    }
}

/// The words for an output as the canvas shows them (convert.js handleLabel).
pub fn handle_label(n: &Value, h: &str) -> String {
    if h == "finish" {
        return "Finish".into();
    }
    if let Some(b) = branches_of(Some(n)).into_iter().find(|b| b.id == h) {
        return if b.name.is_empty() { "Branch".into() } else { b.name };
    }
    if h == "out" {
        return String::new();
    }
    let or_q = |c: Option<Choice>| c.map(|c| c.label).filter(|l| !l.is_empty()).unwrap_or_else(|| "?".into());
    match node_type(n) {
        "decision" => match h {
            "yes" => "Yes".into(),
            "no" => "No".into(),
            "none" => "None".into(),
            _ => or_q(decision_of(n).1.into_iter().find(|o| o.id == h)),
        },
        "ask" => or_q(replies_of(n).into_iter().find(|r| r.id == h)),
        "wait" => match h {
            "done" => "Done".into(),
            "timeout" => "Timed out".into(),
            _ => String::new(),
        },
        _ => h.to_string(),
    }
}

// ─── Old defaults, read as today's word (factory-model.js) ───

/// The name to show for a person: the top person still called "Manager" (the old default) is the Director.
pub fn shown_name(p: Option<&Value>) -> String {
    let Some(p) = p else { return String::new() };
    let name = text(p, "name");
    if text(p, "id") == MANAGER_ID && name.trim() == "Manager" { "Director".into() } else { name.to_string() }
}

/// The label to show for a step: only the Director's own node's "Manager" (or "Manager: …") reads Director.
pub fn shown_label(n: Option<&Value>) -> String {
    let Some(n) = n else { return String::new() };
    let l = label(n);
    if node_type(n) != "manager" || !employee_id(n).is_empty() {
        return l.to_string();
    }
    if l.trim() == "Manager" {
        return "Director".into();
    }
    match l.strip_prefix("Manager") {
        Some(rest) if rest.trim_start().starts_with(':') => format!("Director{rest}"),
        _ => l.to_string(),
    }
}

/// A persona as shown or sent: the old default's opening sentence says Director.
pub fn shown_persona(t: &str) -> String {
    match t.strip_prefix(OLD_PERSONA) {
        Some(rest) => format!("{NEW_PERSONA}{rest}"),
        None => t.to_string(),
    }
}

/// The factory as shown: a copy with the Director's old default words read as today's. Never saved over the stored one.
pub fn shown_factory(f: &Value) -> Value {
    let mut out = f.clone();
    if let Some(list) = out.get_mut("roster").and_then(Value::as_array_mut) {
        for p in list.iter_mut().filter(|p| text(p, "id") == MANAGER_ID) {
            let (name, persona) = (shown_name(Some(p)), shown_persona(text(p, "persona")));
            p["name"] = Value::String(name);
            p["persona"] = Value::String(persona);
        }
    }
    if let Some(list) = out.get_mut("nodes").and_then(Value::as_array_mut) {
        for n in list.iter_mut().filter(|n| n.is_object() && node_type(n) == "manager" && employee_id(n).is_empty()) {
            let l = shown_label(Some(n));
            if l != label(n) {
                n["label"] = Value::String(l);
            }
        }
    }
    out
}

// ─── Who manages what (factory-model.js branchTree) ───

/// Where a step works: its manager's node and the branch's id ("out" for a node without branches).
#[derive(Clone, Debug, PartialEq)]
pub struct At {
    pub home: String,
    pub id: String,
}

/// One branch as the walk found it: its first connection, its steps in the walk's order, whether it comes back.
#[derive(Clone, Debug, PartialEq)]
pub struct TreeBranch {
    pub id: String,
    pub name: String,
    pub edge_id: String,
    pub nodes: Vec<String>,
    pub closes: bool,
}

/// A manager (the Director too) as the walk found it.
#[derive(Clone, Debug, PartialEq)]
pub struct TreeManager {
    pub node_id: String,
    pub roster_id: String,
    pub parent: Option<String>,
    pub parent_branch: String,
    pub branches: Vec<TreeBranch>,
}

/// What the walk found wrong: "branch-escapes" or "branch-shared" (with the branch the step already sits in).
#[derive(Clone, Debug, PartialEq)]
pub struct Problem {
    pub code: &'static str,
    pub home: String,
    pub branch: String,
    pub node_id: String,
    pub other: Option<At>,
}

/// branchTree's answer: managers in the order found (the Director's first), each step's branch in that order.
#[derive(Clone, Debug, Default)]
pub struct BranchTree {
    pub uses: bool,
    pub director: String,
    pub managers: Vec<TreeManager>,
    pub node_branch: Vec<(String, At)>,
    pub problems: Vec<Problem>,
    mi: HashMap<String, usize>,
    ni: HashMap<String, usize>,
}

impl BranchTree {
    /// The manager whose node this is.
    pub fn manager(&self, id: &str) -> Option<&TreeManager> {
        self.mi.get(id).map(|&i| &self.managers[i])
    }
    /// The branch a step sits in.
    pub fn branch_at(&self, id: &str) -> Option<&At> {
        self.ni.get(id).map(|&i| &self.node_branch[i].1)
    }
    fn add_manager(&mut self, m: TreeManager) -> usize {
        self.mi.insert(m.node_id.clone(), self.managers.len());
        self.managers.push(m);
        self.managers.len() - 1
    }
    fn set_at(&mut self, id: &str, at: At) {
        match self.ni.get(id) {
            Some(&i) => self.node_branch[i].1 = at,
            None => {
                self.ni.insert(id.to_string(), self.node_branch.len());
                self.node_branch.push((id.to_string(), at));
            }
        }
    }
}

/// Who manages what (docs/factory-branches.md), walked from the Director's node over the flow connections; with
/// `loose`, every manager node the walk did not reach is walked as a root of its own (an editor drawing it).
pub fn branch_tree(f: &Value, loose: bool) -> BranchTree {
    let all = nodes(f);
    let by_id: HashMap<&str, &Value> = all.iter().map(|n| (node_id(n), *n)).collect();
    let mut out: HashMap<&str, Vec<&Value>> = HashMap::new();
    for e in edges(f) {
        if edge_kind(e) != "flow" || !by_id.contains_key(source(e)) || !by_id.contains_key(target(e)) {
            continue;
        }
        out.entry(source(e)).or_default().push(e);
    }
    let mut t = BranchTree {
        uses: all.iter().any(|n| node_type(n) == "manager" && (!employee_id(n).is_empty() || !branches_of(Some(n)).is_empty())),
        ..Default::default()
    };
    let director = all.iter().find(|n| is_director_node(Some(n))).copied();
    if director.is_none() && !loose {
        return t;
    }
    let mut queue: VecDeque<&Value> = VecDeque::new();
    if let Some(d) = director {
        t.director = node_id(d).to_string();
        t.add_manager(TreeManager { node_id: t.director.clone(), roster_id: MANAGER_ID.into(), parent: None, parent_branch: String::new(), branches: Vec::new() });
        queue.push_back(d);
    }
    let walk = |t: &mut BranchTree, queue: &mut VecDeque<_>| {
        while let Some(m) = queue.pop_front() {
            let mid = node_id(m);
            let mut list = branches_of(Some(m));
            if list.is_empty() {
                list.push(Branch { id: "out".into(), name: String::new() });
            }
            for b in list {
                let first = out.get(mid).and_then(|l| l.iter().find(|e| source_handle(e) == b.id));
                let mut br = TreeBranch { id: b.id.clone(), name: b.name.clone(), edge_id: first.map(|e| node_id(e).to_string()).unwrap_or_default(), nodes: Vec::new(), closes: false };
                if let Some(first) = first {
                    let mut seen = HashSet::new();
                    let mut stack = vec![target(first)];
                    let here = At { home: mid.to_string(), id: b.id.clone() };
                    let problem = |code, id: &str, other| Problem { code, home: mid.to_string(), branch: b.id.clone(), node_id: id.to_string(), other };
                    while let Some(id) = stack.pop() {
                        if id == mid {
                            br.closes = true;
                            continue;
                        }
                        if !seen.insert(id) {
                            continue;
                        }
                        let n = by_id[id];
                        match node_type(n) {
                            "manager" => {
                                if t.manager(id).is_some() {
                                    t.problems.push(problem("branch-escapes", id, None));
                                    continue;
                                }
                                t.add_manager(TreeManager { node_id: id.to_string(), roster_id: roster_of_node(Some(n)), parent: Some(mid.to_string()), parent_branch: b.id.clone(), branches: Vec::new() });
                                t.set_at(id, here.clone());
                                br.nodes.push(id.to_string());
                                queue.push_back(n);
                                // Its branches are its own; this branch goes on from its Finish.
                                for e in out.get(id).into_iter().flatten() {
                                    if source_handle(e) == "finish" {
                                        stack.push(target(e));
                                    }
                                }
                            }
                            "end" | "start" => t.problems.push(problem("branch-escapes", id, None)),
                            _ => {
                                if let Some(at) = t.branch_at(id).filter(|at| **at != here) {
                                    let other = Some(at.clone());
                                    t.problems.push(problem("branch-shared", id, other));
                                    continue;
                                }
                                t.set_at(id, here.clone());
                                br.nodes.push(id.to_string());
                                for e in out.get(id).into_iter().flatten() {
                                    stack.push(target(e));
                                }
                            }
                        }
                    }
                }
                let i = t.mi[mid];
                t.managers[i].branches.push(br);
            }
        }
    };
    walk(&mut t, &mut queue);
    if loose {
        for n in &all {
            let id = node_id(n);
            if node_type(n) != "manager" || employee_id(n).is_empty() || t.manager(id).is_some() || t.branch_at(id).is_some() {
                continue;
            }
            t.add_manager(TreeManager { node_id: id.to_string(), roster_id: roster_of_node(Some(n)), parent: None, parent_branch: String::new(), branches: Vec::new() });
            queue.push_back(n);
            walk(&mut t, &mut queue);
        }
    }
    t
}

// ─── Departments (convert.js departments, homeOf) ───

/// A manager's department: its node, its branches' steps (`own`), the managers directly inside it (`inner`), the
/// manager above it ("" none), how deep it is nested, and everything drawn inside its frame (`members`, itself too).
#[derive(Clone, Debug, PartialEq)]
pub struct Department {
    pub id: String,
    pub own: Vec<String>,
    pub inner: Vec<String>,
    pub parent: String,
    pub depth: usize,
    pub members: Vec<String>,
    set: HashSet<String>,
}

impl Department {
    /// Whether the frame holds this step (its own manager's node too).
    pub fn holds(&self, id: &str) -> bool {
        self.set.contains(id)
    }
    /// Its members as a set.
    pub fn member_set(&self) -> &HashSet<String> {
        &self.set
    }
}

/// Every manager's department, in the order of their nodes.
#[derive(Clone, Debug, Default)]
pub struct Departments {
    list: Vec<Department>,
    at: HashMap<String, usize>,
}

impl Departments {
    /// The department of this manager's node.
    pub fn get(&self, id: &str) -> Option<&Department> {
        self.at.get(id).map(|&i| &self.list[i])
    }
    /// The departments in the order of their managers' nodes.
    pub fn iter(&self) -> std::slice::Iter<'_, Department> {
        self.list.iter()
    }
    /// How many there are.
    pub fn len(&self) -> usize {
        self.list.len()
    }
    /// Whether the factory has none.
    pub fn is_empty(&self) -> bool {
        self.list.is_empty()
    }
}

fn push_new(v: &mut Vec<String>, id: &str) {
    if !v.iter().any(|x| x == id) {
        v.push(id.to_string());
    }
}

/// Every manager's department, as the web editor's (F171): who is in which is the loose walk's; a manager not
/// wired in yet has its frame too. The Director has none: its department is the whole factory.
pub fn departments(f: &Value) -> Departments {
    let tree = branch_tree(f, true);
    let all = nodes(f);
    let by_id: HashMap<&str, &Value> = all.iter().map(|n| (node_id(n), *n)).collect();
    let mut list: Vec<Department> = Vec::new();
    for m in all.iter().filter(|n| is_manager_node(Some(n))) {
        let mid = node_id(m);
        let (mut own, mut inner) = (Vec::new(), Vec::new());
        for b in tree.manager(mid).map(|t| t.branches.as_slice()).unwrap_or(&[]) {
            for id in &b.nodes {
                push_new(&mut own, id);
                if is_manager_node(by_id.get(id.as_str()).copied()) && tree.manager(id).and_then(|t| t.parent.as_deref()) == Some(mid) {
                    inner.push(id.clone());
                }
            }
        }
        let mut members = vec![mid.to_string()];
        for id in &own {
            push_new(&mut members, id);
        }
        list.push(Department { id: mid.to_string(), own, inner, parent: String::new(), depth: 0, members, set: HashSet::new() });
    }
    let at: HashMap<String, usize> = list.iter().enumerate().map(|(i, d)| (d.id.clone(), i)).collect();
    for d in list.iter_mut() {
        if let Some(p) = tree.manager(&d.id).and_then(|t| t.parent.clone()).filter(|p| at.contains_key(p)) {
            d.parent = p;
        }
    }
    let depth_of = |i: usize| {
        let (mut i, mut n) = (i, 0);
        while !list[i].parent.is_empty() && n < 20 {
            i = at[&list[i].parent];
            n += 1;
        }
        n
    };
    let depths: Vec<usize> = (0..list.len()).map(depth_of).collect();
    for (d, n) in list.iter_mut().zip(depths) {
        d.depth = n;
    }
    // Everything in an inner department is in the outer one too (deepest first).
    let mut order: Vec<usize> = (0..list.len()).collect();
    order.sort_by(|a, b| list[*b].depth.cmp(&list[*a].depth));
    for i in order {
        if let Some(&p) = at.get(&list[i].parent) {
            let add = list[i].members.clone();
            for id in &add {
                push_new(&mut list[p].members, id);
            }
        }
    }
    for d in list.iter_mut() {
        d.set = d.members.iter().cloned().collect();
    }
    Departments { list, at }
}

/// The innermost department a step is drawn in ("" when none).
pub fn home_of(deps: &Departments, id: &str) -> String {
    let mut best: Option<&Department> = None;
    for d in deps.iter() {
        if d.holds(id) && best.is_none_or(|b| d.depth > b.depth) {
            best = Some(d);
        }
    }
    best.map(|d| d.id.clone()).unwrap_or_default()
}

/// The person who manages at a manager's node.
fn manager_person<'a>(f: &'a Value, manager_node: &str) -> Option<&'a Value> {
    node(f, manager_node).and_then(|n| person(f, employee_id(n)))
}

/// A department's name, its frame's title line ("Web shell"): the department, else its manager's name.
pub fn dept_name(f: &Value, manager_node: &str) -> String {
    let p = manager_person(f, manager_node);
    let d = p.map(|p| text(p, "department").trim()).unwrap_or("");
    if !d.is_empty() {
        return d.to_string();
    }
    let n = shown_name(p);
    if n.is_empty() { "Department".into() } else { n }
}

/// A frame's title: the department and its manager ("Mobile · Mobile lead"), once when they are the same word.
pub fn frame_title(f: &Value, manager_node: &str) -> String {
    let Some(p) = manager_person(f, manager_node) else { return "Department".into() };
    let who = shown_name(Some(p));
    let d = text(p, "department").trim();
    let dept = if !d.is_empty() { d.to_string() } else if !who.is_empty() { who.clone() } else { "Department".into() };
    if who.is_empty() || dept.to_lowercase() == who.to_lowercase() { dept } else { format!("{dept} · {who}") }
}

fn plural(n: usize, one: &str, many: &str) -> String {
    format!("{n} {}", if n == 1 { one } else { many })
}

/// The line under a frame's title: its manager, its branches, how many people work in it ("Web lead, 3 branches, 5 people").
pub fn frame_sub(f: &Value, d: &Department) -> String {
    let mut people: HashSet<String> = HashSet::new();
    for id in &d.members {
        let n = node(f, id);
        let who = roster_of_node(n);
        if !who.is_empty() {
            people.insert(who);
        }
        if let Some(a) = n.map(answered_by).filter(|a| !a.is_empty()) {
            people.insert(a.to_string());
        }
    }
    let m = node(f, &d.id);
    let b = branches_of(m).len();
    let who = match manager_person(f, &d.id) {
        Some(p) => shown_name(Some(p)),
        None => "Nobody assigned".into(),
    };
    let parts = [who, if b > 0 { plural(b, "branch", "branches") } else { String::new() }, plural(people.len(), "person", "people")];
    parts.into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{android, json};
    use serde_json::json;

    struct Checks {
        wrong: Vec<String>,
        n: usize,
    }

    impl Checks {
        fn new() -> Self {
            Checks { wrong: Vec::new(), n: 0 }
        }
        fn ok(&mut self, ok: bool, what: impl FnOnce() -> String) {
            self.n += 1;
            if !ok {
                self.wrong.push(what());
            }
        }
        fn eq<T: PartialEq + std::fmt::Debug>(&mut self, what: &str, want: T, have: T) {
            self.ok(want == have, || format!("{what}: want {want:?}, have {have:?}"));
        }
        fn done(self, what: &str) {
            let first: Vec<&String> = self.wrong.iter().take(40).collect();
            assert!(self.wrong.is_empty(), "{what}: {} of {} wrong:\n{first:#?}", self.wrong.len(), self.n);
            assert!(self.n > 0);
        }
    }

    fn example() -> Value {
        android("factory-branched.json")["factory"].clone()
    }

    fn sorted(v: &[String]) -> Vec<String> {
        let mut v = v.to_vec();
        v.sort();
        v
    }

    fn at(t: &BranchTree, id: &str) -> Option<(String, String)> {
        t.branch_at(id).map(|a| (a.home.clone(), a.id.clone()))
    }

    // scripts/test-factory-branches.mjs "Model" and FactoryBranchesTest "each branch is an output of its manager node".
    #[test]
    fn outputs_and_tree_of_the_example() {
        let f = example();
        let mut c = Checks::new();
        let n = |id: &str| node(&f, id).unwrap().clone();
        c.eq("lead's outputs", vec!["backend", "ui", "finish"], outputs_of(&n("lead")).iter().map(|s| s.as_str()).collect());
        c.eq("dir's outputs", vec!["mobile", "web", "finish"], outputs_of(&n("dir")).iter().map(|s| s.as_str()).collect());
        c.eq("api's outputs", vec!["out".to_string()], outputs_of(&n("api")));
        c.eq("a manager without branches", vec!["out".to_string(), "finish".into()], outputs_of(&json!({ "id": "m", "type": "manager" })));
        c.eq("Backend's words", "Backend".to_string(), handle_label(&n("lead"), "backend"));
        c.eq("Finish's words", "Finish".to_string(), handle_label(&n("lead"), "finish"));
        c.ok(is_director_node(Some(&n("dir"))) && is_fixed(Some(&n("dir"))), || "dir is the Director's, fixed".into());
        c.ok(is_manager_node(Some(&n("lead"))) && !is_fixed(Some(&n("lead"))), || "lead is a manager's, not fixed".into());
        c.eq("lead's person", "lead".to_string(), roster_of_node(Some(&n("lead"))));
        c.eq("dir's person", "manager".to_string(), roster_of_node(Some(&n("dir"))));
        c.eq("a decision's person", String::new(), roster_of_node(Some(&n("dOk"))));
        let t = branch_tree(&f, false);
        c.ok(t.uses && t.director == "dir", || "the tree uses branches, from dir".into());
        let lead = t.manager("lead").unwrap();
        c.eq("lead's parent", (Some("dir".to_string()), "mobile".to_string()), (lead.parent.clone(), lead.parent_branch.clone()));
        c.eq("api's branch", Some(("lead".into(), "backend".into())), at(&t, "api"));
        c.eq("uir's branch", Some(("lead".into(), "ui".into())), at(&t, "uir"));
        c.eq("wr's home", Some("dir".to_string()), at(&t, "wr").map(|a| a.0));
        c.eq("no problems", 0, t.problems.len());
        c.ok(t.managers[0].node_id == "dir", || "the Director's first".into());
        // The ways back close their branches.
        c.ok(lead.branches.iter().all(|b| b.closes), || "lead's branches close".into());
        let old = android("factory-layout.json")["cases"].as_array().unwrap().iter().find(|c| c["name"] == "the standard factory (no departments)").unwrap()["factory"].clone();
        c.ok(!branch_tree(&old, false).uses, || "a factory from before branches uses none".into());
        let mgr = nodes(&old).into_iter().find(|n| node_type(n) == "manager").unwrap();
        c.eq("its manager's outputs", vec!["out".to_string(), "finish".into()], outputs_of(mgr));
        c.done("the example");
    }

    // scripts/test-factory-branches.mjs "A department's Finish leading on" V1 and V6, over the raw fixture.
    #[test]
    fn finish_onward_tree() {
        let raw = json("factory-finish-onward.json");
        let mut c = Checks::new();
        let t = branch_tree(&raw, false);
        c.eq("webtester", Some(("dir".into(), "web".into())), at(&t, "webtester"));
        c.eq("dOk", Some("web".to_string()), at(&t, "dOk").map(|a| a.1));
        c.eq("no problems", Vec::<Problem>::new(), t.problems.clone());
        // V6: on to another manager's node in the same branch of the parent.
        let mut f = raw.clone();
        let edge = |f: &Value, id: &str| -> usize { f["edges"].as_array().unwrap().iter().position(|e| e["id"] == id).unwrap() };
        f["roster"].as_array_mut().unwrap().extend([
            json!({ "id": "applead", "name": "App lead", "persona": "Runs the app.", "role": "manager", "department": "App" }),
            json!({ "id": "appdev", "name": "App dev", "persona": "Builds the app." }),
        ]);
        f["nodes"].as_array_mut().unwrap().extend([
            json!({ "id": "applead", "type": "manager", "employeeId": "applead", "label": "App lead", "branches": [{ "id": "build", "name": "Build" }], "position": { "x": 480, "y": 500 } }),
            json!({ "id": "appdev", "type": "employee", "employeeId": "appdev", "label": "App dev", "position": { "x": 720, "y": 500 } }),
        ]);
        f["edges"].as_array_mut().unwrap().extend([
            json!({ "id": "eBuild", "source": "applead", "sourceHandle": "build", "target": "appdev" }),
            json!({ "id": "eBuildBack", "source": "appdev", "target": "applead" }),
            json!({ "id": "eAppFin", "source": "applead", "sourceHandle": "finish", "target": "webtester" }),
        ]);
        let i = edge(&f, "eLeadFin");
        f["edges"][i]["target"] = json!("applead");
        let t6 = branch_tree(&f, false);
        let app = t6.manager("applead");
        c.eq("applead's parent", Some((Some("dir".to_string()), "web".to_string())), app.map(|m| (m.parent.clone(), m.parent_branch.clone())));
        c.eq("webtester still in Web", Some("web".to_string()), at(&t6, "webtester").map(|a| a.1));
        // A manager nobody wires in yet: only the loose walk gives it a department.
        let mut g = raw.clone();
        g["nodes"].as_array_mut().unwrap().push(json!({ "id": "solo", "type": "manager", "employeeId": "designer", "position": { "x": 0, "y": 0 } }));
        c.ok(branch_tree(&g, false).manager("solo").is_none(), || "solo is not in the Director's walk".into());
        c.ok(branch_tree(&g, true).manager("solo").is_some_and(|m| m.parent.is_none()), || "solo walked as a root".into());
        c.ok(departments(&g).get("solo").is_some(), || "solo has its frame".into());
        c.done("finish onward");
    }

    // scripts/test-factory-branches.mjs "Review round 1" and FactoryBranchesTest's old words, and shownFactory.
    #[test]
    fn old_words() {
        let mut c = Checks::new();
        c.eq("Manager", "Director".to_string(), shown_name(Some(&json!({ "id": "manager", "name": "Manager" }))));
        c.eq("Boss", "Boss".to_string(), shown_name(Some(&json!({ "id": "manager", "name": "Boss" }))));
        c.eq("an employee called Manager", "Manager".to_string(), shown_name(Some(&json!({ "id": "emp1", "name": "Manager" }))));
        c.eq("nobody", String::new(), shown_name(None));
        c.eq("label Manager", "Director".to_string(), shown_label(Some(&json!({ "type": "manager", "label": "Manager" }))));
        c.eq("label Manager:", "Director: next card".to_string(), shown_label(Some(&json!({ "type": "manager", "label": "Manager: next card" }))));
        c.eq("label Lead", "Lead".to_string(), shown_label(Some(&json!({ "type": "manager", "label": "Lead" }))));
        c.eq("a manager's node", "Manager".to_string(), shown_label(Some(&json!({ "type": "manager", "employeeId": "x", "label": "Manager" }))));
        c.eq("an employee's", "Manager".to_string(), shown_label(Some(&json!({ "type": "employee", "label": "Manager" }))));
        c.eq("Managers", "Managers".to_string(), shown_label(Some(&json!({ "type": "manager", "label": "Managers" }))));
        c.eq("persona", "You are the Director of this factory. You own it.".to_string(), shown_persona("You are the Manager of this factory. You own it."));
        c.eq("a chosen persona", "I manage.".to_string(), shown_persona("I manage."));
        // An old factory shown: the Director's words read anew, a manager's node and the stored definition untouched.
        let mut old = example();
        old["roster"][0]["name"] = json!("Manager");
        old["roster"][0]["persona"] = json!("You are the Manager of this factory. You own the task.");
        let i = old["nodes"].as_array().unwrap().iter().position(|n| n["id"] == "dir").unwrap();
        old["nodes"][i]["label"] = json!("Manager: next card");
        let j = old["nodes"].as_array().unwrap().iter().position(|n| n["id"] == "lead").unwrap();
        old["nodes"][j]["label"] = json!("Manager");
        old["nodes"][j]["someNewField"] = json!({ "kept": true });
        let before = old.clone();
        let s = shown_factory(&old);
        c.eq("stored unchanged", before, old.clone());
        c.eq("shown name", json!("Director"), s["roster"][0]["name"].clone());
        c.eq("shown persona", json!("You are the Director of this factory. You own the task."), s["roster"][0]["persona"].clone());
        c.eq("shown label", json!("Director: next card"), s["nodes"][i]["label"].clone());
        c.eq("a manager's own label", json!("Manager"), s["nodes"][j]["label"].clone());
        c.eq("a field this client does not know", json!({ "kept": true }), s["nodes"][j]["someNewField"].clone());
        c.eq("the rest as it was", old["edges"].clone(), s["edges"].clone());
        c.done("old words");
    }

    // FactoryBranchesTest "the example has one department" and "departments are the web editor's, for every factory
    // of the shared fixture" (the departments; cannotUnmanage is the editor's).
    #[test]
    fn departments_fixture() {
        let mut c = Checks::new();
        let f = example();
        let deps = departments(&f);
        c.eq("which", vec!["lead".to_string()], deps.iter().map(|d| d.id.clone()).collect());
        let lead = deps.get("lead").unwrap();
        c.eq("lead's own", vec!["api", "dParts", "data", "jParts", "sync", "uia", "uir"].into_iter().map(String::from).collect::<Vec<_>>(), sorted(&lead.own));
        c.eq("lead's parent and depth", (String::new(), 0), (lead.parent.clone(), lead.depth));
        c.eq("api's home", "lead".to_string(), home_of(&deps, "api"));
        c.eq("wa's home", String::new(), home_of(&deps, "wa"));
        c.eq("dir's home", String::new(), home_of(&deps, "dir"));
        c.eq("frame title", "Mobile · Mobile lead".to_string(), frame_title(&f, "lead"));
        let mut same = f.clone();
        let i = same["roster"].as_array().unwrap().iter().position(|p| p["id"] == "lead").unwrap();
        same["roster"][i]["department"] = json!("Mobile lead");
        c.eq("frame title once", "Mobile lead".to_string(), frame_title(&same, "lead"));
        c.eq("dept name", "Mobile".to_string(), dept_name(&f, "lead"));
        c.eq("frame sub", "Mobile lead, 2 branches, 6 people".to_string(), frame_sub(&f, lead));

        let data = android("factory-departments.json");
        let cases = data["cases"].as_array().unwrap();
        c.ok(cases.len() >= 12, || "at least 12 cases".into());
        let list = |v: &Value| -> Vec<String> { v.as_array().unwrap().iter().map(|x| x.as_str().unwrap().to_string()).collect() };
        for case in cases {
            let name = case["name"].as_str().unwrap();
            let got = departments(&case["factory"]);
            let want = case["departments"].as_object().unwrap();
            let mut keys: Vec<String> = want.keys().cloned().collect();
            keys.sort();
            c.eq(&format!("{name}: which managers"), keys, sorted(&got.iter().map(|d| d.id.clone()).collect::<Vec<_>>()));
            for (id, w) in want {
                let Some(d) = got.get(id) else { continue };
                c.eq(&format!("{name}: {id} own"), list(&w["own"]), sorted(&d.own));
                c.eq(&format!("{name}: {id} inner"), list(&w["inner"]), sorted(&d.inner));
                c.eq(&format!("{name}: {id} parent"), w["parent"].as_str().unwrap().to_string(), d.parent.clone());
                c.eq(&format!("{name}: {id} depth"), w["depth"].as_u64().unwrap() as usize, d.depth);
                c.eq(&format!("{name}: {id} members"), list(&w["members"]), sorted(&d.members));
            }
            // Sound: every parent chain ends, as deep as it is long, and an outer frame holds the inner one.
            for d in got.iter() {
                let (mut p, mut steps) = (d.parent.clone(), 0);
                while !p.is_empty() && steps <= got.len() {
                    steps += 1;
                    p = got.get(&p).map(|x| x.parent.clone()).unwrap_or_default();
                }
                c.eq(&format!("{name}: {} depth by its chain", d.id), steps, d.depth);
                if let Some(up) = got.get(&d.parent) {
                    c.ok(d.members.iter().all(|m| up.holds(m)), || format!("{name}: {} inside {}", d.id, up.id));
                }
            }
        }
        let lp = cases.iter().find(|c| c["name"] == "a manager without branches whose loop holds another manager").unwrap();
        let d = departments(&lp["factory"]);
        c.eq("A's own", vec!["b".to_string(), "x".into()], sorted(&d.get("a").unwrap().own));
        c.eq("B's parent", "a".to_string(), d.get("b").unwrap().parent.clone());
        c.done("departments");
    }

    // A node kind and an edge kind this client does not know: read as the server's normalize reads them, kept.
    #[test]
    fn unknown_kinds() {
        let mut c = Checks::new();
        let robot = json!({ "id": "r", "type": "robot", "label": "Bot", "future": [1, 2] });
        c.eq("no outputs", Vec::<String>::new(), outputs_of(&robot));
        c.eq("nobody at it", String::new(), roster_of_node(Some(&robot)));
        c.eq("its handle's words", "zap".to_string(), handle_label(&robot, "zap"));
        let e = json!({ "id": "e", "kind": "wire", "source": "a", "target": "b" });
        c.eq("an unknown edge kind is a flow", ("flow", "out"), (edge_kind(&e), source_handle(&e)));
        let note = json!({ "id": "n", "kind": "note", "source": "a", "sourceHandle": "out", "target": "b", "maxRounds": 3 });
        c.eq("a note", ("note", 0), (source_handle(&note), max_rounds(&note)));
        c.eq("round limits", (3, 100, 0), (max_rounds(&json!({ "maxRounds": 2.6 })), max_rounds(&json!({ "maxRounds": 500 })), max_rounds(&json!({ "maxRounds": "" }))));
        c.done("unknown kinds");
    }
}
