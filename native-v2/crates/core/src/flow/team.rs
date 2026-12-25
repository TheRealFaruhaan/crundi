//! The people of a factory and who manages what, pure: making and unmaking a manager, the branches of its node,
//! where its Finish leads, the Team by department, and the words and choices the editor's side panel shows. The
//! rules are the web editor's (tools/factory-flow/src/convert.js, Panel.jsx), as Android's FactoryEdit.kt has them.
//!
//! What changes a factory takes it by `&mut` and writes only what it is about; a field this client does not know
//! stays as it was.

use super::edit::{self, free_spot, gen_id};
use super::live::one_line;
use super::tree::{self, branch_tree, branches_of, departments, dept_name, edge_kind, employee_id, home_of, is_manager_node, node, node_id, node_type, person, shown_label, shown_name, source, source_handle, target, MANAGER_ID};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};

fn text<'a>(v: &'a Value, k: &str) -> &'a str { v.get(k).and_then(Value::as_str).unwrap_or("") }
fn count(n: usize, one: &str, many: &str) -> String { format!("{n} {}", if n == 1 { one } else { many }) }
fn list_mut<'a>(f: &'a mut Value, k: &str) -> &'a mut Vec<Value> {
    if !f.get(k).is_some_and(Value::is_array) { f[k] = json!([]); }
    f[k].as_array_mut().expect("a list")
}
fn node_mut<'a>(f: &'a mut Value, id: &str) -> Option<&'a mut Value> { list_mut(f, "nodes").iter_mut().find(|n| node_id(n) == id) }
fn person_mut<'a>(f: &'a mut Value, id: &str) -> Option<&'a mut Value> { list_mut(f, "roster").iter_mut().find(|p| node_id(p) == id) }
fn drop_key(v: &mut Value, k: &str) { if let Some(o) = v.as_object_mut() { o.shift_remove(k); } }

/// A person's name as a row shows it ("Unnamed" without one).
pub fn name_of(p: Option<&Value>) -> String { let n = one_line(&shown_name(p)); if n.trim().is_empty() { "Unnamed".into() } else { n } }

// ─── Managers ───

/// The node a person manages at ("manager": the Director's).
pub fn manager_node<'a>(f: &'a Value, who: &str) -> Option<&'a Value> {
    tree::nodes(f).into_iter().find(|n| if who == MANAGER_ID { tree::is_director_node(Some(n)) } else { is_manager_node(Some(n)) && employee_id(n) == who })
}

/// Why a person's manager role cannot be switched off now (None: it can).
pub fn cannot_unmanage(f: &Value, who: &str) -> Option<String> { edit::holds(f, node_id(manager_node(f, who).filter(|_| who != MANAGER_ID)?)) }

/// Make someone a manager: the role, a department named after them, Memory "keep", and their step (`at`, else their
/// first) becomes their manager's node, or one is added, so the department has its frame at once.
pub fn make_manager(f: &mut Value, who: &str, at: &str) {
    if who == MANAGER_ID { return; }
    let Some(p) = person_mut(f, who) else { return };
    p["role"] = json!("manager");
    if text(p, "department").is_empty() { p["department"] = json!(if text(p, "name").is_empty() { "Department" } else { text(p, "name") }); }
    if text(p, "memory") != "keep" { p["memory"] = json!("keep"); }
    if manager_node(f, who).is_some() { return; }
    let theirs = |n: &&Value| node_type(n) == "employee" && employee_id(n) == who;
    let all = tree::nodes(f);
    let step = all.iter().find(|n| theirs(n) && node_id(n) == at).or_else(|| all.iter().find(|n| theirs(n))).map(|n| node_id(n).to_string());
    let Some(id) = step else {
        let y = all.iter().find(|n| tree::is_director_node(Some(n))).map_or(0., |n| tree::position(n).1);
        let x = all.iter().map(|n| tree::position(n).0).fold(f64::NEG_INFINITY, f64::max);
        let (x, y) = free_spot(f, edit::snap(if x.is_finite() { x } else { 0. } + 320.), edit::snap(y + 176.));
        let n = edit::new_node(&format!("manager:{who}"), x, y);
        list_mut(f, "nodes").push(n);
        return;
    };
    // A step that handed straight on to a manager (or the Director) now finishes to it.
    let out = tree::edges(f).into_iter().find(|e| source(e) == id && edge_kind(e) == "flow" && source_handle(e) == "out").filter(|e| node(f, target(e)).is_some_and(|t| node_type(t) == "manager")).map(|e| node_id(e).to_string());
    let finishes = tree::edges(f).into_iter().any(|e| source(e) == id && source_handle(e) == "finish");
    if let Some(n) = node_mut(f, &id) { n["type"] = json!("manager"); }
    if let Some(e) = out.filter(|_| !finishes).and_then(|out| list_mut(f, "edges").iter_mut().find(|e| node_id(e) == out)) { e["sourceHandle"] = json!("finish"); }
}

/// The role switched off (`cannot_unmanage` was asked first): the node is an ordinary step again, and its Finish its
/// one way out when it had no other.
pub fn unmake_manager(f: &mut Value, who: &str) {
    let Some(p) = person_mut(f, who) else { return };
    drop_key(p, "role");
    drop_key(p, "department");
    while let Some(id) = manager_node(f, who).filter(|_| who != MANAGER_ID).map(|n| node_id(n).to_string()) {
        if let Some(n) = node_mut(f, &id) { n["type"] = json!("employee"); drop_key(n, "branches"); }
        let l = list_mut(f, "edges");
        if !l.iter().any(|e| source(e) == id && edge_kind(e) == "flow" && source_handle(e) == "out") {
            for e in l.iter_mut().filter(|e| source(e) == id && source_handle(e) == "finish") { e["sourceHandle"] = json!("out"); }
        }
        l.retain(|e| !(source(e) == id && edge_kind(e) == "flow" && source_handle(e) != "out"));
    }
}

/// Who may sit on a manager's node: everyone but the Director and those who sit on another.
pub fn manager_choices<'a>(f: &'a Value, at: &str) -> Vec<&'a Value> {
    let taken: HashSet<&str> = tree::nodes(f).into_iter().filter(|n| is_manager_node(Some(n)) && node_id(n) != at).map(employee_id).collect();
    tree::roster(f).into_iter().filter(|p| node_id(p) != MANAGER_ID && !taken.contains(node_id(p))).collect()
}

/// Put another person on a manager's node; whoever sat there manages nothing now and is an ordinary employee again.
pub fn seat(f: &mut Value, at: &str, who: &str) {
    if who.is_empty() || person(f, who).is_none() { return; }
    let Some(n) = node_mut(f, at) else { return };
    let was = employee_id(n).to_string();
    n["employeeId"] = json!(who);
    make_manager(f, who, at);
    if was.is_empty() || was == who || manager_node(f, &was).is_some() { return; }
    if let Some(p) = person_mut(f, &was) { drop_key(p, "role"); drop_key(p, "department"); }
}

// ─── Branches ───

/// A new branch of a manager's node: its id. The first one takes over what the node's one way out led to.
pub fn add_branch(f: &mut Value, at: &str) -> Option<String> {
    let have = branches_of(Some(node(f, at)?)).len();
    let id = gen_id("b_");
    if have == 0 { for e in list_mut(f, "edges").iter_mut().filter(|e| source(e) == at && edge_kind(e) == "flow" && source_handle(e) == "out") { e["sourceHandle"] = json!(id); } }
    list_mut(node_mut(f, at)?, "branches").push(json!({ "id": id, "name": format!("Branch {}", have + 1) }));
    Some(id)
}

/// A branch taken away with its connection; the last one: what it led to is the node's one way out again.
pub fn remove_branch(f: &mut Value, at: &str, id: &str) {
    let Some(n) = node_mut(f, at) else { return };
    list_mut(n, "branches").retain(|b| node_id(b) != id);
    let last = branches_of(Some(n)).is_empty();
    if last { drop_key(n, "branches"); }
    let l = list_mut(f, "edges");
    if last { for e in l.iter_mut().filter(|e| source(e) == at && source_handle(e) == id) { e["sourceHandle"] = json!("out"); } }
    else { l.retain(|e| !(source(e) == at && source_handle(e) == id)); }
}

pub fn rename_branch(f: &mut Value, at: &str, id: &str, name: &str) {
    if let Some(b) = node_mut(f, at).and_then(|n| list_mut(n, "branches").iter_mut().find(|b| node_id(b) == id)) { b["name"] = json!(name); }
}

/// A branch as its row shows it: its first connection, its people and its loops' limit, or what is wrong with it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct BranchRow { pub id: String, pub name: String, pub edge: String, pub words: String, pub bad: bool }

/// The branches of a manager's node. `issues`: the last check's problems by step (`model::node_issues`' source).
pub fn branch_rows(f: &Value, at: &str, validation: &Value) -> Vec<BranchRow> {
    let t = branch_tree(f, false);
    let m = t.manager(at);
    let errors = validation.get("errors").and_then(Value::as_array);
    branches_of(node(f, at)).into_iter().map(|b| {
        let br = m.and_then(|m| m.branches.iter().find(|x| x.id == b.id));
        let ids: Vec<&str> = br.map(|br| br.nodes.iter().filter(|id| t.branch_at(id).is_some_and(|x| x.home == at)).map(String::as_str).collect()).unwrap_or_default();
        let people: HashSet<&str> = ids.iter().filter_map(|id| node(f, id)).filter(|n| edit::is_agent(n)).map(employee_id).filter(|e| !e.is_empty()).collect();
        let loops = tree::edges(f).into_iter().filter(|e| edge_kind(e) == "flow" && ids.contains(&source(e))).map(tree::max_rounds).max().unwrap_or(0);
        let edge = br.map(|b| b.edge_id.clone()).unwrap_or_default();
        let about = |it: &Value| ids.contains(&text(it, "nodeId")) || (!edge.is_empty() && text(it, "edgeId") == edge) || it.get("nodeIds").and_then(Value::as_array).is_some_and(|l| l.iter().any(|x| x.as_str().is_some_and(|x| ids.contains(&x))));
        let why = errors.into_iter().flatten().filter(|it| about(it)).map(|it| text(it, "message")).find(|m| m.to_lowercase().contains("branch"));
        let words = why.map(one_line).unwrap_or_else(|| { let p = count(people.len(), "person", "people"); if loops > 0 { format!("{p}, loop max {loops}") } else { p } });
        BranchRow { name: if b.name.trim().is_empty() { "Branch".into() } else { one_line(&b.name) }, id: b.id, edge, words, bad: why.is_some() }
    }).collect()
}

// ─── The Finish ───

/// The name a step goes by: its label, its person's name, else its kind.
pub fn step_name(f: &Value, n: Option<&Value>) -> String {
    let Some(n) = n else { return String::new() };
    let label = one_line(&shown_label(Some(n)));
    if tree::is_director_node(Some(n)) { return if label.is_empty() { "Director".into() } else { label }; }
    if !label.is_empty() && !edit::is_agent(n) { return label; }
    let who = person(f, employee_id(n)).filter(|_| edit::is_agent(n)).map(|p| one_line(&shown_name(Some(p)))).unwrap_or_default();
    if !who.is_empty() { return who; }
    if !label.is_empty() { return label; }
    match node_type(n) { "decision" => "Decision", "ask" => "Ask me", "wait" => "Wait", "join" => "Join", "start" => "Start", "end" => "Result", _ => "Step" }.into()
}

/// Where a manager's Finish leads: the step, and in words ("Web tester, then Approved? in the Director's branch").
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Finish { pub text: String, pub target: String, pub onward: bool }

pub fn finish_words(f: &Value, at: &str) -> Finish {
    let led = finish_edge(f, at).and_then(|e| node(f, target(e)));
    let Some(t) = led else { return Finish { text: "Nowhere yet".into(), ..Default::default() } };
    let to = node_id(t).to_string();
    let tree_ = branch_tree(f, false);
    let parent = tree_.manager(at).and_then(|m| m.parent.clone()).filter(|p| *p != to && node_type(t) != "end");
    let Some(parent) = parent else { return Finish { text: step_name(f, Some(t)), target: to, onward: false } };
    let (mut names, mut seen, mut cur) = (vec![step_name(f, Some(t))], HashSet::from([to.clone()]), t);
    while node_type(cur) != "decision" && names.len() < 4 {
        let mut outs = tree::edges(f).into_iter().filter(|e| edge_kind(e) == "flow" && source(e) == node_id(cur) && source_handle(e) != "finish");
        let (Some(o), None) = (outs.next(), outs.next()) else { break };
        let Some(n) = node(f, target(o)).filter(|n| node_type(n) != "end" && node_id(n) != parent && seen.insert(node_id(n).to_string())) else { break };
        names.push(step_name(f, Some(n)));
        cur = n;
    }
    let more = node_type(cur) != "decision" && names.len() >= 4;
    let p = node(f, &parent);
    let whose = if tree::is_director_node(p) { "the Director's branch".to_string() } else { format!("{}'s branch", Some(step_name(f, p)).filter(|x| !x.is_empty()).unwrap_or_else(|| "its manager".into())) };
    let last = names.pop().unwrap_or_default();
    let list = if names.is_empty() { last } else { format!("{}, then {last}", names.join(", ")) };
    Finish { text: format!("{list}{} in {whose}", if more { ", …" } else { "" }), target: to, onward: true }
}

fn finish_edge<'a>(f: &'a Value, at: &str) -> Option<&'a Value> { tree::edges(f).into_iter().find(|e| edge_kind(e) == "flow" && source(e) == at && source_handle(e) == "finish") }
fn flow_edge(from: &str, handle: &str, to: &str) -> Value { json!({ "id": gen_id("e_"), "kind": "flow", "source": from, "sourceHandle": handle, "target": to, "requireNote": false, "noteLabel": "", "maxRounds": 0 }) }

/// A manager's Finish led to a step (its own connection turned, so what it holds stays).
pub fn finish_to(f: &mut Value, at: &str, to: &str) {
    match finish_edge(f, at).map(|e| node_id(e).to_string()) {
        Some(id) => if let Some(e) = list_mut(f, "edges").iter_mut().find(|e| node_id(e) == id) { e["target"] = json!(to); },
        None => { let e = flow_edge(at, "finish", to); list_mut(f, "edges").push(e); }
    }
}

/// A new step after a manager's Finish, which leads on to where the Finish went: its id.
pub fn add_after_finish(f: &mut Value, at: &str) -> Option<String> {
    let (x, y) = tree::position(node(f, at)?);
    let led = finish_edge(f, at).map(|e| target(e).to_string());
    let (x, y) = free_spot(f, x, y + 160.);
    let n = edit::new_node("employee:", x, y);
    let id = node_id(&n).to_string();
    list_mut(f, "nodes").push(n);
    if let Some(to) = led { let e = flow_edge(&id, "out", &to); list_mut(f, "edges").push(e); }
    finish_to(f, at, &id);
    Some(id)
}

// ─── The team ───

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Role { Director, Manager, #[default] Employee }

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Member { pub id: String, pub name: String, pub role: Role }

/// A department's people, as the Team lists them: "" the Director's own, "loose" those in no step.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Group { pub id: String, pub name: String, pub people: Vec<Member> }

pub const LOOSE: &str = "loose";
pub const DIRECTORS: &str = "Director's department";

/// The Team by department: the Director's first, then each in the order of the flow; people in no step last.
pub fn team_groups(f: &Value) -> Vec<Group> {
    let deps = departments(f);
    let t = branch_tree(f, false);
    let mut rank: HashMap<&str, usize> = HashMap::new();
    for (i, id) in t.managers.iter().flat_map(|m| m.branches.iter().flat_map(|b| b.nodes.iter())).enumerate() { rank.insert(id, i); }
    let at = |id: &str| rank.get(id).copied().unwrap_or(usize::MAX);
    let mut order = tree::nodes(f);
    order.sort_by_key(|n| at(node_id(n)));
    let mut placed: HashMap<String, String> = HashMap::new();
    for n in order {
        let who = tree::roster_of_node(Some(n));
        if who.is_empty() || placed.contains_key(&who) { continue; }
        placed.insert(who, if is_manager_node(Some(n)) { node_id(n).to_string() } else { home_of(&deps, node_id(n)) });
    }
    placed.insert(MANAGER_ID.into(), String::new());
    let mut groups = vec![Group { name: DIRECTORS.into(), ..Default::default() }];
    let mut rest: Vec<&str> = deps.iter().map(|d| d.id.as_str()).collect();
    rest.sort_by_key(|id| at(id));
    groups.extend(rest.into_iter().map(|id| Group { id: id.into(), name: one_line(&dept_name(f, id)), people: vec![] }));
    let mut loose = Group { id: LOOSE.into(), name: "Not in the flow".into(), people: vec![] };
    for p in tree::roster(f) {
        let id = node_id(p);
        let home = placed.get(id);
        let role = if id == MANAGER_ID { Role::Director } else if home.is_some_and(|h| node(f, h).is_some_and(|n| employee_id(n) == id)) { Role::Manager } else { Role::Employee };
        let g = match home { None => &mut loose, Some(h) => { let i = groups.iter().position(|g| g.id == *h).unwrap_or(0); &mut groups[i] } };
        let m = Member { id: id.into(), name: name_of(Some(p)), role };
        if role == Role::Employee { g.people.push(m); } else { g.people.insert(0, m); }
    }
    if !loose.people.is_empty() { groups.push(loose); }
    groups
}

/// Where a person works: the department's name (None: on no step) and the node of whom they report to ("": nobody).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Home { pub dept: Option<String>, pub parent: String }

pub fn home_of_person(f: &Value, who: &str) -> Home {
    if who == MANAGER_ID { return Home { dept: Some(DIRECTORS.into()), parent: String::new() }; }
    let t = branch_tree(f, false);
    if let Some(m) = manager_node(f, who) {
        return Home { dept: Some(one_line(&dept_name(f, node_id(m)))), parent: t.manager(node_id(m)).and_then(|m| m.parent.clone()).unwrap_or_default() };
    }
    let Some(n) = tree::nodes(f).into_iter().find(|n| node_type(n) == "employee" && employee_id(n) == who) else { return Home::default() };
    let home = home_of(&departments(f), node_id(n));
    if home.is_empty() { Home { dept: Some(DIRECTORS.into()), parent: t.director } } else { Home { dept: Some(one_line(&dept_name(f, &home))), parent: home } }
}

/// How many steps are a person's.
pub fn steps_of(f: &Value, who: &str) -> usize { tree::nodes(f).into_iter().filter(|n| edit::is_agent(n) && employee_id(n) == who).count() }

/// The kind a person is dragged onto the canvas as; None for one who has their one node there already.
pub fn person_kind(f: &Value, who: &str) -> Option<String> {
    if who == MANAGER_ID { return None; }
    let p = person(f, who)?;
    if text(p, "role") != "manager" { return Some(format!("employee:{who}")); }
    manager_node(f, who).is_none().then(|| format!("manager:{who}"))
}

/// A new person from a template (None: blank), their name not taken; `skills`: the ones this machine has (None: unknown).
pub fn new_person(template: Option<&Value>, f: &Value, skills: Option<&HashSet<String>>) -> Value {
    let t = template.unwrap_or(&Value::Null);
    let base = if text(t, "name").is_empty() { "New employee" } else { text(t, "name") };
    let taken: HashSet<String> = tree::roster(f).into_iter().map(|p| text(p, "name").to_lowercase()).collect();
    let name = std::iter::once(base.to_string()).chain((2..).map(|n| format!("{base} {n}"))).find(|n| !taken.contains(&n.to_lowercase())).unwrap_or_default();
    let list = |k: &str| t.get(k).and_then(Value::as_array).cloned().unwrap_or_default();
    let skills: Vec<Value> = list("skills").into_iter().filter(|x| skills.is_none_or(|s| x.as_str().is_some_and(|x| s.contains(x)))).collect();
    json!({ "id": gen_id("emp_"), "name": name, "persona": text(t, "persona"), "model": "", "effort": "", "memory": if text(t, "memory").is_empty() { "keep" } else { text(t, "memory") },
        "tools": { "allow": [], "deny": list("deny") }, "skills": skills, "presets": list("presets") })
}

/// A person off the team, with their steps and the connections of these; a decision they answered is anyone's.
pub fn remove_person(f: &mut Value, who: &str) {
    if who == MANAGER_ID { return; }
    let gone: HashSet<String> = tree::nodes(f).into_iter().filter(|n| edit::is_agent(n) && employee_id(n) == who).map(|n| node_id(n).to_string()).collect();
    list_mut(f, "nodes").retain(|n| !gone.contains(node_id(n)));
    list_mut(f, "edges").retain(|e| !gone.contains(source(e)) && !gone.contains(target(e)));
    list_mut(f, "roster").retain(|p| node_id(p) != who);
    for n in list_mut(f, "nodes") { if node_type(n) == "decision" && tree::answered_by(n) == who { n["decision"]["answeredBy"] = Value::Null; } }
}

// ─── Models and Auto-compact ───

const MODELS: [(&str, &str); 4] = [("fable", "Fable"), ("opus", "Opus"), ("sonnet", "Sonnet"), ("haiku", "Haiku")];
pub const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];

fn with_own(mut list: Vec<(String, String)>, value: &str) -> Vec<(String, String)> {
    if !value.is_empty() && !list.iter().any(|x| x.0 == value) { list.push((value.into(), value.into())); }
    list
}
/// The models a person can have, by their value ("" the machine's default); one not known here is offered and kept.
pub fn model_options(value: &str) -> Vec<(String, String)> { with_own(std::iter::once(("", "Default")).chain(MODELS).map(|(v, l)| (v.into(), l.into())).collect(), value) }
/// The Gatekeeper's: the cheapest first, and never "Default".
pub fn gatekeeper_options(value: &str) -> Vec<(String, String)> { with_own(MODELS.iter().rev().map(|(v, l)| (v.to_string(), l.to_string())).collect(), value) }
/// The efforts, by their value ("" the default); one not known here is offered and kept.
pub fn effort_options(value: &str) -> Vec<(String, String)> {
    let cap = |x: &str| { let mut c = x.chars(); c.next().map(|a| a.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default() };
    let mut l: Vec<(String, String)> = std::iter::once((String::new(), "Default effort".into())).chain(EFFORTS.iter().map(|e| (e.to_string(), format!("{} effort", cap(e))))).collect();
    if !value.is_empty() && !l.iter().any(|x| x.0 == value) { l.push((value.into(), format!("{} effort", cap(value)))); }
    l
}
/// "Opus", "Default model", with an effort "Opus, high".
pub fn model_label(model: &str, effort: &str) -> String {
    let m = if model.is_empty() { "Default model".to_string() } else { MODELS.iter().find(|m| m.0 == model).map_or(model, |m| m.1).to_string() };
    if effort.is_empty() { m } else { format!("{m}, {effort}") }
}

/// The sizes offered when the server sends none.
pub const AUTOCOMPACT: [i64; 6] = [200_000, 300_000, 400_000, 600_000, 800_000, 1_000_000];

/// A person's own Auto-compact size (None: Auto).
pub fn autocompact_of(p: &Value) -> Option<i64> {
    let v = p.get("autocompact")?;
    v.as_f64().or_else(|| v.as_str()?.trim().parse().ok()).filter(|x| *x > 0. && x.is_finite()).map(|x| x as i64)
}
/// A model's window (0: not known): by its id, else by the family its id names.
pub fn model_window(windows: &Value, model: &str) -> i64 {
    let Some(o) = windows.as_object() else { return 0 };
    let id = if model.is_empty() { "default" } else { model };
    if let Some(n) = o.get(id).and_then(Value::as_i64).filter(|n| *n > 0) { return n; }
    let m = model.to_lowercase();
    if m.is_empty() { return 0; }
    o.iter().find(|(k, _)| m.contains(&k.to_lowercase())).and_then(|(_, v)| v.as_i64()).unwrap_or(0)
}
/// The sizes for a model: the server's up to its window, and the person's own when the file names another.
pub fn compact_sizes(sizes: &Value, windows: &Value, model: &str, own: Option<i64>) -> Vec<i64> {
    let sent: Vec<i64> = sizes.as_array().map(|a| a.iter().filter_map(Value::as_i64).collect()).unwrap_or_default();
    let w = model_window(windows, model);
    let mut l: Vec<i64> = if sizes.as_array().is_some_and(|a| !a.is_empty()) { sent } else { AUTOCOMPACT.to_vec() }.into_iter().filter(|n| w == 0 || *n <= w).collect();
    if let Some(n) = own && !l.contains(&n) { l.push(n); }
    l.sort_unstable();
    l
}
/// 400000 as "400k", 1000000 as "1M"; none is "Auto".
pub fn tokens_short(n: Option<i64>) -> String {
    match n {
        None | Some(0) => "Auto".into(),
        Some(n) if n >= 1_000_000 => { let x = format!("{:.1}", n as f64 / 1e6); format!("{}M", x.trim_end_matches(".0")) }
        Some(n) => format!("{}k", (n as f64 / 1000.).round() as i64),
    }
}
/// 400000 as "400,000 tokens".
pub fn tokens_long(n: i64) -> String {
    let d = n.to_string();
    let mut out = String::new();
    for (i, c) in d.chars().enumerate() { if i > 0 && (d.len() - i).is_multiple_of(3) { out.push(','); } out.push(c); }
    format!("{out} tokens")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json as fixture;

    fn onward() -> Value { fixture("factory-finish-onward.json") }
    fn branched() -> Value { let f = crate::fixtures::android("factory-branched.json"); f.get("factory").cloned().unwrap_or(f) }
    fn line<'a>(f: &'a Value, from: &str, h: &str) -> Option<&'a str> { tree::edges(f).into_iter().find(|e| source(e) == from && source_handle(e) == h).map(target) }

    /// As scripts/test-factory-flow-convert.mjs has them.
    #[test]
    fn a_manager_stays_while_its_department_holds_someone() {
        let f = branched();
        let who = node_id(tree::roster(&f).into_iter().find(|p| name_of(Some(p)) == "Mobile lead").unwrap());
        assert_eq!(cannot_unmanage(&f, who).unwrap(), "Remove its branches first: the department still has 2 branches");
        assert_eq!((cannot_unmanage(&f, MANAGER_ID), cannot_unmanage(&f, "nobody")), (None, None));
    }

    #[test]
    fn made_a_manager_and_an_employee_again() {
        let f = onward();
        let mut g = f.clone();
        // The step's own node; what it handed to the Director is its Finish; the role and the department are written.
        let at = node_id(tree::nodes(&f).into_iter().find(|n| node_type(n) == "employee" && line(&f, node_id(n), "out").is_some_and(|t| node_type(node(&f, t).unwrap()) == "manager")).unwrap()).to_string();
        let who = employee_id(node(&f, &at).unwrap()).to_string();
        let to = line(&f, &at, "out").unwrap().to_string();
        make_manager(&mut g, &who, &at);
        let p = person(&g, &who).unwrap();
        assert_eq!((text(p, "role"), text(p, "memory"), text(p, "department")), ("manager", "keep", text(person(&f, &who).unwrap(), "name")));
        assert_eq!((node_type(node(&g, &at).unwrap()), line(&g, &at, "finish"), line(&g, &at, "out")), ("manager", Some(to.as_str()), None));
        assert_eq!(cannot_unmanage(&g, &who), None);
        unmake_manager(&mut g, &who);
        let mut back = f.clone();
        if let Some(p) = person_mut(&mut back, &who) { p["memory"] = json!("keep"); }
        // (The way out it had by default is written out now.)
        for e in list_mut(&mut back, "edges").iter_mut().filter(|e| source(e) == at) { e["sourceHandle"] = json!("out"); }
        assert_eq!(g, back);
        // Someone in no step gets a node of their own, right of the flow.
        list_mut(&mut g, "roster").push(json!({ "id": "e9", "name": "Nora" }));
        assert_eq!(person_kind(&g, "e9").as_deref(), Some("employee:e9"));
        make_manager(&mut g, "e9", "");
        let n = manager_node(&g, "e9").unwrap();
        assert!(tree::nodes(&f).into_iter().all(|m| tree::position(m).0 < tree::position(n).0));
        assert_eq!(person_kind(&g, "e9"), None, "it sits on one node only");
        // The Director is nobody's to make.
        let was = g.clone();
        make_manager(&mut g, MANAGER_ID, ""); unmake_manager(&mut g, "nobody"); remove_person(&mut g, MANAGER_ID);
        assert_eq!(g, was);
    }

    #[test]
    fn another_person_on_a_managers_node() {
        let mut f = onward();
        let was = employee_id(node(&f, "weblead").unwrap()).to_string();
        let free = manager_choices(&f, "weblead").into_iter().map(node_id).find(|id| *id != was).unwrap().to_string();
        assert!(!manager_choices(&f, "weblead").iter().any(|p| node_id(p) == MANAGER_ID));
        seat(&mut f, "weblead", &free);
        assert_eq!((employee_id(node(&f, "weblead").unwrap()), text(person(&f, &free).unwrap(), "role")), (free.as_str(), "manager"));
        assert!(person(&f, &was).unwrap().get("role").is_none() && person(&f, &was).unwrap().get("department").is_none());
        let g = f.clone();
        seat(&mut f, "weblead", "");
        assert_eq!(f, g, "always someone");
    }

    #[test]
    fn the_first_branch_takes_the_way_out_and_the_last_gives_it_back() {
        let mut f = json!({ "nodes": [{ "id": "d", "type": "manager" }, { "id": "w", "type": "employee", "employeeId": "e" }], "roster": [], "edges": [{ "id": "a", "kind": "flow", "source": "d", "sourceHandle": "out", "target": "w" }, { "id": "n", "kind": "note", "source": "d", "sourceHandle": "note", "target": "w" }] });
        let was = f.clone();
        let one = add_branch(&mut f, "d").unwrap();
        assert_eq!((line(&f, "d", &one), line(&f, "d", "out")), (Some("w"), None));
        let two = add_branch(&mut f, "d").unwrap();
        rename_branch(&mut f, "d", &two, "Docs");
        assert_eq!(branches_of(node(&f, "d")).iter().map(|b| b.name.as_str()).collect::<Vec<_>>(), ["Branch 1", "Docs"]);
        remove_branch(&mut f, "d", &two);
        remove_branch(&mut f, "d", &one);
        assert_eq!(f, was);
        assert_eq!(add_branch(&mut f, "gone"), None);
    }

    /// The same as Android's FactoryEditTest on the same factory.
    #[test]
    fn the_branches_count_their_people_and_the_finish_has_its_words() {
        let f = onward();
        let none = json!({});
        let rows = branch_rows(&f, "weblead", &none);
        assert_eq!(rows.iter().map(|r| (r.name.as_str(), r.edge.as_str(), r.words.as_str())).collect::<Vec<_>>(), [("Shell", "eShell", "2 people"), ("Panels", "ePanels", "1 person")]);
        let mut g = f.clone();
        for e in list_mut(&mut g, "edges").iter_mut().filter(|e| node_id(e) == "eShellBack") { e["maxRounds"] = json!(3); }
        assert_eq!(branch_rows(&g, "weblead", &none)[0].words, "2 people, loop max 3");
        let bad = branch_rows(&f, "weblead", &json!({ "errors": [{ "message": "The branch Panels never comes back.", "nodeId": "paneldev" }], "warnings": [{ "message": "A branch", "nodeId": "shelldev" }] }));
        assert_eq!((bad[0].bad, bad[1].bad, bad[1].words.as_str()), (false, true, "The branch Panels never comes back."));

        assert_eq!(finish_words(&f, "weblead"), Finish { text: "Web tester, then Approved? in the Director's branch".into(), target: "webtester".into(), onward: true });
        finish_to(&mut g, "weblead", "dir");
        assert_eq!(finish_words(&g, "weblead"), Finish { text: "Director".into(), target: "dir".into(), onward: false });
        let mut g = f.clone();
        let id = add_after_finish(&mut g, "weblead").unwrap();
        assert_eq!((line(&g, "weblead", "finish"), line(&g, &id, "out")), (Some(id.as_str()), Some("webtester")));
        assert_eq!(node_id(finish_edge(&g, "weblead").unwrap()), "eLeadFin", "its own connection, turned");
        let at = branch_tree(&g, false);
        assert_eq!(at.branch_at(&id).map(|a| (a.home.as_str(), a.id.as_str())), Some(("dir", "web")));
        list_mut(&mut g, "edges").retain(|e| source_handle(e) != "finish");
        assert_eq!(finish_words(&g, "weblead").text, "Nowhere yet");
    }

    #[test]
    fn the_team_by_department() {
        let mut f = onward();
        let g = team_groups(&f);
        assert_eq!(g.iter().map(|g| g.name.as_str()).collect::<Vec<_>>(), [DIRECTORS, "Web shell"]);
        assert_eq!((g[0].people[0].id.as_str(), g[0].people[0].role), (MANAGER_ID, Role::Director));
        assert!(["webtester", "designer"].iter().all(|w| g[0].people.iter().any(|p| p.id == *w)));
        assert_eq!(g[1].people.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["weblead", "shelldev", "webreviewer", "paneldev"]);
        assert_eq!(g[1].people[0].role, Role::Manager);
        list_mut(&mut f, "roster").push(json!({ "id": "nobody", "name": " " }));
        let g = team_groups(&f);
        assert_eq!((g[2].id.as_str(), g[2].people[0].name.as_str()), (LOOSE, "Unnamed"));
        assert_eq!(home_of_person(&f, "webreviewer"), Home { dept: Some("Web shell".into()), parent: "weblead".into() });
        assert_eq!(home_of_person(&f, "designer"), Home { dept: Some(DIRECTORS.into()), parent: "dir".into() });
        assert_eq!(home_of_person(&f, "weblead"), Home { dept: Some("Web shell".into()), parent: "dir".into() });
        assert_eq!(home_of_person(&f, "nobody"), Home::default());
        // Off the team: their step and its connections with them.
        remove_person(&mut f, "webreviewer");
        assert!(node(&f, "webreviewer").is_none() && !tree::edges(&f).iter().any(|e| source(e) == "webreviewer" || target(e) == "webreviewer"));
    }

    #[test]
    fn a_new_person_from_a_template() {
        let f = json!({ "roster": [{ "id": "a", "name": "reviewer" }] });
        let t = json!({ "key": "reviewer", "name": "Reviewer", "memory": "fresh", "deny": ["Edit"], "skills": ["crundi", "gone"], "presets": ["tests"], "persona": "You review." });
        let p = new_person(Some(&t), &f, Some(&HashSet::from(["crundi".to_string()])));
        assert_eq!((text(&p, "name"), text(&p, "memory"), p["tools"]["deny"].clone(), p["skills"].clone(), p["presets"].clone()), ("Reviewer 2", "fresh", json!(["Edit"]), json!(["crundi"]), json!(["tests"])));
        let p = new_person(None, &f, None);
        assert_eq!((text(&p, "name"), text(&p, "memory"), text(&p, "model")), ("New employee", "keep", ""));
    }

    #[test]
    fn models_are_texts_and_auto_compact_keeps_a_size_of_its_own() {
        for v in ["", "fable", "opus", "claude-next-7"] { assert!(model_options(v).iter().any(|x| x.0 == v), "{v}"); }
        assert_eq!(gatekeeper_options("").iter().map(|x| x.1.as_str()).collect::<Vec<_>>(), ["Haiku", "Sonnet", "Opus", "Fable"]);
        assert_eq!(effort_options("ultra").last().unwrap().1, "Ultra effort");
        assert_eq!((model_label("", ""), model_label("opus", "high"), model_label("claude-next-7", "")), ("Default model".into(), "Opus, high".into(), "claude-next-7".into()));
        let w = json!({ "opus": 1_000_000, "haiku": 200_000, "default": 300_000 });
        assert_eq!((model_window(&w, "claude-haiku-4-5-20251001"), model_window(&w, ""), model_window(&w, "x"), model_window(&Value::Null, "opus")), (200_000, 300_000, 0, 0));
        assert_eq!(compact_sizes(&Value::Null, &w, "haiku", None), [200_000]);
        assert_eq!(compact_sizes(&json!([]), &w, "haiku", Some(400_000)), [200_000, 400_000]);
        assert_eq!(compact_sizes(&json!([250_000, 100_000]), &Value::Null, "", None), [100_000, 250_000]);
        assert_eq!(compact_sizes(&Value::Null, &Value::Null, "", None), AUTOCOMPACT);
        assert_eq!((autocompact_of(&json!({ "autocompact": "auto" })), autocompact_of(&json!({})), autocompact_of(&json!({ "autocompact": 400_000 }))), (None, None, Some(400_000)));
        assert_eq!((tokens_short(None), tokens_short(Some(400_000)), tokens_short(Some(1_000_000)), tokens_short(Some(1_200_000)), tokens_long(1_000_000)), ("Auto".into(), "400k".into(), "1M".into(), "1.2M".into(), "1,000,000 tokens".into()));
    }
}
