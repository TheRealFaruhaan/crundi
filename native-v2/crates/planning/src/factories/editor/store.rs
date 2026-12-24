//! The factory open in the editor: what is held of it (`E`), its changes, undo
//! and redo, and what is worked out of it for the views (`publish`).

use super::*;

/// The editor's top bar (PlanningFxEd).
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Ed {
    pub state: String, pub error: String, pub name: String, pub save: String, pub save_label: String, pub draft: bool,
    pub can_undo: bool, pub can_redo: bool, pub tab: String, pub issues_label: String, pub issues_bad: bool,
    pub zoom: f32, pub pan_x: f32, pub pan_y: f32, pub bx: f32, pub by: f32, pub bw: f32, pub bh: f32,
    pub conn: bool, pub conn_path: String,
}

/// The right pane (PlanningFxInsp): what it edits.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Insp {
    pub mode: String, pub kind: String, pub kind_label: String, pub can_delete: bool, pub issues: Vec<Issue>,
    pub label: String, pub label_ph: String,
    pub who: Vec<String>, pub who_i: usize, pub has_person: bool,
    pub question: String, pub dkind_i: usize, pub options: Vec<Opt>, pub review: bool, pub answered: Vec<String>, pub answered_i: usize,
    pub prompt: String, pub replies: Vec<Opt>,
    pub wkind_i: usize, pub minutes: String, pub at: String, pub command: String, pub every: String, pub what: String, pub timeout: String,
    pub forks: Vec<String>, pub fork_i: usize,
    pub edge_desc: String, pub note: bool, pub note_label: String, pub rounds: String, pub require_note: bool,
    pub name: String, pub description: String, pub cr: Vec<CrSec>, pub cr_default: bool, pub cr_full: bool,
    pub mmode_i: usize, pub mmode_hint: String, pub tmode_i: usize, pub tmode_hint: String, pub bypass_warn: bool,
    pub presets: Vec<Check>, pub rules: String, pub manager_rules: bool, pub mrules_hint: String,
    pub gatekeeper: bool, pub gk: String,
    pub secrets_on: bool, pub secrets: Vec<Check>, pub secrets_gone: Vec<String>,
    pub merge_i: usize, pub auto_recover: bool, pub setup: String, pub max_handoffs: String, pub max_minutes: String,
    pub tick: String, pub tick_hint: String, pub l5h: String, pub lweek: String, pub lim_hint: String, pub lpar: String, pub lone: String,
    pub people: Vec<Person>, pub personas: Vec<Opt>,
    pub manager: bool, pub persona: String, pub model: String, pub effort: String, pub memory_i: usize, pub memory_hint: String,
    pub can_edit: bool, pub pinned: String, pub p_presets: Vec<Check>, pub show_presets: bool, pub allow: String, pub deny: String, pub steps_hint: String,
    pub mentions_q: Vec<Check>, pub mentions_p: Vec<Check>, pub mentions_d: Vec<Check>,
    pub ok: bool, pub issues_title: String, pub issues_hint: String,
}

#[derive(Default)]
pub(crate) struct E {
    pub(super) open: bool,
    pub(super) id: String,
    pub(super) f: Value,
    pub(super) version: i64,
    pub(super) validation: Value,
    pub(super) save: String,
    pub(super) dirty: bool,
    pub(super) past: Vec<Value>,
    pub(super) future: Vec<Value>,
    pub(super) last_key: String,
    pub(super) last_at: f64,
    pub(super) sel: Option<(String, String)>,
    pub(super) tab: String,
    pub(super) roster_sel: Option<String>,
    pub(super) roster_add_to: Option<String>,
    pub(super) skills: Vec<(String, String, String)>,
    /// Each skill once, by name (uniqueSkills): what "/" offers.
    pub(super) known: Shared<Vec<(String, String)>>,
    pub(super) secrets: Option<Vec<Value>>,
    pub(super) z: f32, pub(super) px: f32, pub(super) py: f32, pub(super) cw: f32, pub(super) ch: f32,
    pub(super) fitted: bool,
    pub(super) drag: Option<(String, f64, f64, Value, bool)>,
    pub(super) conn: Option<String>,
    pub(super) save_gen: u64,
    /// A save is out: no second one leaves beside it. Whoever asks meanwhile
    /// waits here and is told once the last one is answered.
    pub(super) saving: bool,
    pub(super) waits: Vec<Then>,
    /// The request whose answer counts (a Reload makes the one out old news).
    pub(super) flight: u64,
    /// Why the last save did not go through.
    pub(super) why: String,
    /// Where the person goes once the edits are saved, or thrown away.
    pub(super) to: Option<Box<dyn FnOnce(&mut App)>>,
    pub(super) leaving: bool,
    /// The question it asks the person now (`ask_leave`), by its number.
    pub(super) asking: Option<u64>,
    /// Who opened it, and their sign-in (a sign-out takes the shell's away first).
    pub(super) me: Option<(String, Api)>,
    /// Not on show: kept from a sign-in that ended.
    pub(super) kept: bool,
    /// The narrow editor's first draw closed its sheet (the web starts a phone with no tab).
    pub(super) phone_seen: bool,
    pub(super) state: String,
    pub(super) error: String,
    pub(super) rects: HashMap<String, Rect>,
    pub(super) outs: HashMap<String, Vec<String>>,
    pub(super) gn: u64,
    pub(super) cr_open: bool,
    pub(super) more_open: bool,
    /// Narrow (the web's phone), as last drawn.
    pub(super) phone: bool,
    /// The Dry run (DryRun.jsx): the run being walked, what is answered for
    /// whoever has the work, the notes, the last refusal, the log.
    pub(super) run: Option<Shared<Value>>,
    /// The factory it walks, as its pane shows it.
    pub(super) dry_f: Shared<Value>,
    pub(super) dry_answers: serde_json::Map<String, Value>,
    pub(super) dry_notes: serde_json::Map<String, Value>,
    pub(super) dry_err: String,
    pub(super) dry_log: Vec<String>,
    pub(super) dry_same: bool,
    pub(super) dry_tree: u64,
    // What it shows.
    pub(super) ed: Ed,
    pub(super) nodes: Shared<Vec<Node>>,
    pub(super) edges: Shared<Vec<Edge>>,
    pub(super) people: Shared<Vec<Opt>>,
    pub(super) insp: Option<Shared<Insp>>,
}

/// Told when a save is over: whether everything is saved.
pub(super) type Then = Box<dyn FnOnce(bool, &mut App)>;

impl E {
    /// Changed elsewhere: nothing is sent until it is reloaded.
    pub(super) fn conflict(&self) -> bool { self.save == "conflict" }
    /// Something typed here is not with the server yet.
    pub(super) fn unsaved(&self) -> bool { self.open && self.state == "ok" && (self.dirty || self.saving) }
    /// This person opened it.
    pub(super) fn of(&self, who: &str) -> bool { self.me.as_ref().is_some_and(|m| m.0 == who) }
    /// Changed here.
    pub(super) fn touched(&mut self) { self.dirty = true; if !self.conflict() { self.save = "dirty".into(); } }
    /// What is not saved is let go.
    pub(super) fn let_go(&mut self) { self.save_gen += 1; self.flight += 1; self.saving = false; self.dirty = false; self.save = "saved".into(); self.why.clear(); }
}

pub(crate) fn blank() -> E { E { z: 1.0, ..Default::default() } }

pub(super) fn with<R>(cx: &mut App, f: impl FnOnce(&mut E) -> R) -> R { area::handles(cx).edit.update(cx, |x, _| f(&mut x.e)) }

pub(super) fn data() -> Value { serde_json::from_str(data::DATA).unwrap_or(Value::Null) }

pub(super) const EDIT_TOOLS: [&str; 4] = ["Edit", "Write", "MultiEdit", "NotebookEdit"];

/// Nothing open.
pub fn reset_quiet(cx: &mut App) { let e = with(cx, |e| E { z: 1.0, cw: e.cw, ch: e.ch, gn: e.gn + 1, ..Default::default() }); show_edit(e, cx); }

/// mountEditor(): load the factory, then the skills and the secrets.
pub fn open(id: &str, cx: &mut App) {
    let me = me(cx);
    // This person's own last changes to it, not with the server yet, are what it shows.
    let mine = me.as_ref().and_then(|m| kept(cx, |k| k.iter().find(|e| e.id == id && !e.saving && e.of(&m.0)).map(|e| e.gn)));
    if let Some(gn) = mine { show_kept(gn, cx); return; }
    let (cw, ch, gn) = with(cx, |e| (e.cw, e.ch, e.gn + 1));
    show_edit(E { open: true, id: id.to_string(), me, z: 1.0, cw, ch, tab: "edit".into(), save: "saved".into(), state: "loading".into(), gn, ..Default::default() }, cx);
    parts::pwith(cx, |p| parts::forget(p, "ed|"));
    push_ed(cx);
    parts::get(cx, format!("/api/factories/get?id={}", parts::enc(id)), move |j, cx| {
        if with(cx, |e| e.gn != gn) { return; }
        if !b(&j, "ok") {
            let er = parts::err_text(&j, "Could not open this factory.");
            with(cx, |e| { e.state = "error".into(); e.error = er; });
            push_ed(cx);
            return;
        }
        with(cx, |e| { e.f = j["factory"].clone(); e.version = n(&j["factory"], "version") as i64; e.validation = j["validation"].clone(); e.state = "ok".into(); });
        render_model(cx);
    });
    parts::get(cx, "/api/skills".into(), move |j, cx| {
        if with(cx, |e| e.gn != gn) { return; }
        let list: Vec<(String, String, String)> = arr(&j, "skills").iter().map(|x| (s(x, "name"), s(x, "description"), s(x, "scope"))).collect();
        let mut known: Vec<(String, String)> = vec![];
        for (nm, d, _) in &list { if !known.iter().any(|x| x.0 == *nm) { known.push((nm.clone(), d.clone())); } }
        with(cx, |e| { e.skills = list; e.known.put(known); });
        render_model(cx);
    });
    parts::caps(cx, move |c, cx| {
        if !c.iter().any(|x| x == "factory-secrets") { return; }
        parts::get(cx, "/api/secrets".into(), move |j, cx| {
            if with(cx, |e| e.gn != gn) || !b(&j, "ok") { return; }
            with(cx, |e| e.secrets = Some(arr(&j, "secrets").to_vec()));
            render_model(cx);
        });
    });
}

pub(super) fn mutate(key: &str, cx: &mut App, f: impl FnOnce(&mut Value)) {
    let ok = with(cx, |e| {
        if !e.open || e.state != "ok" || e.run.is_some() { return false; }
        let now = model::now_ms();
        let before = e.f.clone();
        f(&mut e.f);
        // The value it had already: nothing to undo and nothing to save.
        if e.f == before { return false; }
        let coalesce = !key.is_empty() && e.last_key == key && now - e.last_at < 1500.0;
        e.last_key = key.to_string(); e.last_at = now;
        if !coalesce { e.past.push(before); if e.past.len() > 100 { e.past.remove(0); } e.future.clear(); }
        e.touched();
        true
    });
    if ok { schedule_save(cx); render_model(cx); }
}

pub(super) fn undo(cx: &mut App) {
    let ok = with(cx, |e| { if e.run.is_some() { return false; } let Some(p) = e.past.pop() else { return false }; let cur = std::mem::replace(&mut e.f, p); e.future.push(cur); e.last_key.clear(); e.touched(); true });
    if ok { schedule_save(cx); render_model(cx); }
}

pub(super) fn redo(cx: &mut App) {
    let ok = with(cx, |e| { if e.run.is_some() { return false; } let Some(p) = e.future.pop() else { return false }; let cur = std::mem::replace(&mut e.f, p); e.past.push(cur); e.last_key.clear(); e.touched(); true });
    if ok { schedule_save(cx); render_model(cx); }
}

/// flash(): a word about what just happened (the shared toast).
pub(super) fn flash(t: &str, cx: &mut App) { parts::toast(cx, t); }

pub(super) fn push_ed(cx: &mut App) {
    with(cx, |e| {
        let ok = b(&e.validation, "ok");
        let errs = arr(&e.validation, "errors").len();
        let old = e.ed.clone();
        e.ed = Ed {
            state: e.state.clone(), error: e.error.clone(), name: s(&e.f, "name"), save: e.save.clone(),
            save_label: match e.save.as_str() { "saving" => "Saving…", "dirty" => "Unsaved", "conflict" => "Changed elsewhere", "error" => "Not saved", _ => "Saved" }.into(),
            draft: e.state == "ok" && !ok, can_undo: !e.past.is_empty(), can_redo: !e.future.is_empty(), tab: e.tab.clone(),
            issues_label: if ok { "Issues".to_string() } else { format!("Fix {errs}") }, issues_bad: !ok && e.state == "ok",
            zoom: e.z, pan_x: e.px, pan_y: e.py, bx: old.bx, by: old.by, bw: old.bw, bh: old.bh, conn: e.conn.is_some(), conn_path: e.conn.clone().unwrap_or_default(),
        };
    });
}

pub(super) fn mentions(cx: &mut App, text: &str) -> Vec<Check> {
    let known = with(cx, |e| e.known.clone());
    model::mentions(text).into_iter().map(|m| { let k = known.iter().find(|x| x.0 == m); Check { id: m.clone(), label: m, sub: k.map(|x| x.1.clone()).unwrap_or_default(), on: k.is_some(), enabled: true } }).collect()
}

pub(super) fn render_model(cx: &mut App) {
    let st = with(cx, |e| e.state.clone());
    if st != "ok" { push_ed(cx); return; }
    let (f, sel, skills) = with(cx, |e| (e.f.clone(), e.sel.clone(), e.skills.clone()));
    // validateFactory(f, { skills: the global ones, once they are known }), here, at each change.
    let global: HashSet<String> = skills.iter().filter(|x| x.2 == "global" || x.2 == "synced").map(|x| x.0.clone()).collect();
    let validation = crate::factories::valid::validate(&f, if skills.is_empty() { None } else { Some(&global) });
    with(cx, |e| e.validation = validation.clone());
    let (by_node, by_edge, _) = model::issues_by(&validation);
    // A dry run on show: where its work is, and how many rounds each loop used.
    let run = with(cx, |e| e.run.clone());
    let mut tokens_at: HashMap<String, Vec<Value>> = HashMap::new();
    if let Some(r) = &run { for t in arr(r, "tokens") { tokens_at.entry(s(t, "nodeId")).or_default().push(t.clone()); } }
    let mut nodes = vec![];
    let mut rects: HashMap<String, Rect> = HashMap::new();
    let mut outs_of: HashMap<String, Vec<String>> = HashMap::new();
    for node in arr(&f, "nodes") {
        let id = s(node, "id");
        let ty = { let t = s(node, "type"); if ["start", "manager", "employee", "decision", "join", "ask", "wait", "end"].contains(&t.as_str()) { t } else { "employee".into() } };
        let issues = by_node.get(&id).cloned().unwrap_or_default();
        let (badge, level) = model::badge_of(&issues);
        // The badge's title: the errors (else the warnings), each with its fix.
        let errs: Vec<&model::Issue> = issues.iter().filter(|i| i.0 == "error").collect();
        let shown: Vec<&model::Issue> = if errs.is_empty() { issues.iter().collect() } else { errs };
        let badge_tip = shown.iter().map(|i| format!("{}{}", i.1, if i.2.is_empty() { String::new() } else { format!("\n  {}", i.2) })).collect::<Vec<_>>().join("\n");
        let body = model::node_body(node, &f);
        let outs = model::outputs_of(node);
        let w = model::node_w(&ty);
        let lines = model::body_lines(&body, w);
        let h = model::node_h(lines, false, outs.len());
        let r = Rect { x: n(&node["position"], "x") as f32, y: n(&node["position"], "y") as f32, w, h };
        rects.insert(id.clone(), r);
        let toks = tokens_at.get(&id).cloned().unwrap_or_default();
        let (token, token_kind) = model::token_pill(&toks, false);
        nodes.push(Node {
            token, token_kind, active: !toks.is_empty(), badge_tip,
            id: id.clone(), kind: ty.clone(), kind_label: model::kind_label(&ty).to_uppercase(), title: model::node_title(node, &f), body, lines,
            x: r.x, y: r.y, w, h, sel: sel.as_ref().map(|x| x.0 == "node" && x.1 == id).unwrap_or(false), bad: issues.iter().any(|i| i.0 == "error"),
            badge, badge_level: level,
            outs: outs.iter().map(|h2| Out { id: h2.clone(), label: model::handle_label(node, h2), finish: h2 == "finish" }).collect(),
            agent: model::is_agent(&ty), has_in: ty != "start", ..Default::default()
        });
        outs_of.insert(id, outs);
    }
    let lanes = model::lanes(&f, rects.iter());
    let mut edges = vec![];
    for e in arr(&f, "edges") {
        let (src, tgt, id) = (s(e, "source"), s(e, "target"), s(e, "id"));
        let (Some(sr), Some(tr)) = (rects.get(&src), rects.get(&tgt)) else { continue };
        let note = s(e, "kind") == "note";
        let sh_name = s(e, "sourceHandle");
        let (sx, sy) = model::out_point(sr, outs_of.get(&src).map(|v| v.as_slice()).unwrap_or(&[]), if note { "note" } else { sh_name.as_str() });
        let (tx, ty) = model::in_point(tr, note);
        let (path, lx, ly) = match lanes.get(&id) { Some(l) if !note => model::loop_path(sx, sy, tx, ty, *l as f32), _ => model::bezier(sx, sy, tx, ty, note) };
        let bad = by_edge.get(&id).map(|l| l.iter().any(|i| i.0 == "error")).unwrap_or(false);
        let used = run.as_ref().map(|r| n(&r["edgeCounts"], &id) as i64);
        let tone = if bad { "bad" } else if used.unwrap_or(0) > 0 { "used" } else if n(e, "maxRounds") > 0.0 && !note { "loop" } else if note { "note" } else { "flow" };
        edges.push(Edge {
            id: id.clone(), path, arrow: model::arrow(tx, ty, note), tone: tone.into(), sel: sel.as_ref().map(|x| x.0 == "edge" && x.1 == id).unwrap_or(false), pulse: false,
            label: model::edge_label(e, used), icon: if n(e, "maxRounds") > 0.0 && !note { "loop".into() } else if note { "note".into() } else { String::new() }, lx, ly,
        });
    }
    let bounds = model::union(&rects.values().copied().collect::<Vec<_>>()).unwrap_or(Rect { x: 0.0, y: 0.0, w: 1.0, h: 1.0 });
    let people: Vec<Opt> = arr(&f, "roster").iter().filter(|r| s(r, "id") != "manager").map(|r| Opt { id: s(r, "id"), label: { let x = s(r, "name"); if x.is_empty() { "Unnamed".into() } else { x } } }).collect();
    let fit_now = with(cx, |e| { e.rects = rects; e.outs = outs_of; !e.fitted && e.cw > 0.0 });
    if fit_now { let (cw, ch) = with(cx, |e| (e.cw, e.ch)); let (z, px, py) = model::fit(bounds, cw, ch, 0.15, 0.15, 1.0); with(cx, |e| { e.z = z; e.px = px; e.py = py; e.fitted = true; }); }
    let insp = inspector(cx, &f, &validation);
    with(cx, |e| {
        e.nodes.put(nodes); e.edges.put(edges); e.people.put(people);
        match e.insp.as_mut() { Some(i) => { i.put(insp); } None => e.insp = Some(insp.into()) }
        if e.run.is_some() { e.dry_f.put(f.clone()); }
    });
    push_ed(cx);
    with(cx, |e| { e.ed.bx = bounds.x; e.ed.by = bounds.y; e.ed.bw = bounds.w; e.ed.bh = bounds.h; });
}

pub(super) fn presets_list() -> Vec<(String, String)> { arr(&data(), "presets").iter().map(|p| (s(p, "key"), s(p, "label"))).collect() }

pub(super) fn str_list(v: &Value) -> Vec<String> { v.as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default() }

/// What the side's pane edits.
pub(super) fn inspector(cx: &mut App, f: &Value, validation: &Value) -> Insp {
    let (tab, sel, roster_sel, secrets) = with(cx, |e| (e.tab.clone(), e.sel.clone(), e.roster_sel.clone(), e.secrets.clone()));
    let (by_node, by_edge, by_emp) = model::issues_by(validation);
    let mut d = Insp::default();
    let roster = arr(f, "roster");
    let settings = &f["settings"];
    if tab == "team" {
        if let Some(p) = roster_sel.as_ref().and_then(|id| roster.iter().find(|r| s(r, "id") == *id)) {
            let id = s(p, "id");
            let mgr = id == "manager";
            d.mode = "person".into();
            d.manager = mgr;
            d.issues = issue_rows(by_emp.get(&id).map(|v| v.as_slice()).unwrap_or(&[]));
            d.name = s(p, "name"); d.persona = s(p, "persona"); d.mentions_p = mentions(cx, &s(p, "persona"));
            d.model = s(p, "model"); d.effort = s(p, "effort");
            let fresh = s(p, "memory") == "fresh";
            d.memory_i = fresh as usize;
            d.memory_hint = if fresh { "A new session each time: useful for reviewers, who should look with fresh eyes." } else { "One session for the whole run: they remember earlier steps." }.into();
            let deny = str_list(&p["tools"]["deny"]);
            d.can_edit = !EDIT_TOOLS.iter().any(|t| deny.iter().any(|x| x == t));
            d.pinned = str_list(&p["skills"]).join(", ");
            let everyone = str_list(&settings["presets"]);
            let mine = str_list(&p["presets"]);
            d.show_presets = !mgr && s(settings, "teamMode") != "bypass";
            d.p_presets = presets_list().into_iter().map(|(k, l)| { let all = everyone.contains(&k); Check { id: k.clone(), label: format!("{l}{}", if all { " (everyone has this)" } else { "" }), sub: String::new(), on: all || mine.contains(&k), enabled: !all } }).collect();
            d.allow = str_list(&p["tools"]["allow"]).join(", "); d.deny = deny.join(", ");
            let used = model::steps_of(f, &id);
            d.steps_hint = format!("In {used} step{} of the flow.", if used == 1 { "" } else { "s" });
            return d;
        }
        d.mode = "team".into();
        d.people = roster.iter().map(|r| { let id = s(r, "id"); Person { id: id.clone(), name: { let x = s(r, "name"); if x.is_empty() { "Unnamed".into() } else { x } }, meta: model::person_meta(f, &id, by_emp.get(&id).map(|l| l.len()).unwrap_or(0)), manager: id == "manager" } }).collect();
        let mut opts: Vec<Opt> = arr(&data(), "personas").iter().map(|p| Opt { id: s(p, "key"), label: s(p, "name") }).collect();
        opts.push(Opt { id: String::new(), label: "Blank".into() });
        d.personas = opts;
        return d;
    }
    let ok = b(validation, "ok");
    if tab == "issues" {
        let mut all = vec![];
        for (list, lv) in [("errors", "error"), ("warnings", "warning")] { for it in arr(validation, list) { all.push((lv.to_string(), s(it, "message"), s(it, "fix"), it.clone())); } }
        d.mode = "issues".into(); d.ok = ok;
        d.issues_title = if ok { "Ready to run".to_string() } else { format!("{} to fix", arr(validation, "errors").len()) };
        d.issues_hint = if ok && !all.is_empty() { "It can run. The warnings below are worth a look." } else if !ok { "It is saved as a draft and cannot run until these are fixed. Tap one to go to it." } else { "" }.into();
        d.issues = issue_rows(&all);
        return d;
    }
    if tab == "dry" { d.mode = "dry".into(); d.ok = ok; return d; }
    let names = |n2: &Value| -> String { let l = s(n2, "label"); if !l.is_empty() { return l; } if s(n2, "type") == "employee" { if let Some(r) = roster.iter().find(|r| s(r, "id") == s(n2, "employeeId")) { let x = s(r, "name"); if !x.is_empty() { return x; } } } model::kind_label(&s(n2, "type")).to_string() };
    if let Some((kind, id)) = sel.clone() {
        if kind == "node" {
            if let Some(node) = arr(f, "nodes").iter().find(|x| s(x, "id") == id) {
                let ty = s(node, "type");
                d.mode = "node".into(); d.kind = ty.clone(); d.kind_label = model::kind_label(&ty).into(); d.can_delete = rules::cannot_delete(f, &Pick::Node(id.clone())).is_none();
                d.issues = issue_rows(by_node.get(&id).map(|v| v.as_slice()).unwrap_or(&[]));
                d.label = s(node, "label"); d.label_ph = model::kind_label(&ty).into();
                let emps: Vec<&Value> = roster.iter().filter(|r| s(r, "id") != "manager").collect();
                let mut who = vec!["Choose someone…".to_string()];
                who.extend(emps.iter().map(|r| { let x = s(r, "name"); if x.is_empty() { "Unnamed".into() } else { x } }));
                who.push("+ Add someone to the team…".into());
                d.who = who;
                let eid = s(node, "employeeId");
                d.who_i = emps.iter().position(|r| s(r, "id") == eid).map(|i| i + 1).unwrap_or(0);
                d.has_person = !eid.is_empty();
                let dc = &node["decision"];
                d.question = s(dc, "question"); d.mentions_q = mentions(cx, &s(if ty == "ask" { &node["ask"] } else { dc }, if ty == "ask" { "prompt" } else { "question" }));
                d.dkind_i = match s(dc, "kind").as_str() { "one" => 1, "many" => 2, _ => 0 };
                d.options = arr(dc, "options").iter().map(|o| Opt { id: s(o, "id"), label: s(o, "label") }).collect();
                d.review = b(dc, "review");
                let mut ans = vec!["Whoever arrives".to_string()];
                ans.extend(roster.iter().map(|r| { let x = s(r, "name"); if x.is_empty() { s(r, "id") } else { x } }));
                d.answered = ans;
                let ab = s(dc, "answeredBy");
                d.answered_i = roster.iter().position(|r| s(r, "id") == ab && !ab.is_empty()).map(|i| i + 1).unwrap_or(0);
                d.prompt = s(&node["ask"], "prompt");
                d.replies = arr(&node["ask"], "replies").iter().map(|o| Opt { id: s(o, "id"), label: s(o, "label") }).collect();
                let w = &node["wait"];
                d.wkind_i = match s(w, "kind").as_str() { "signal" => 1, "time" => 2, "until" => 3, _ => 0 };
                let num = |k: &str| { let v = n(w, k) as i64; if w.get(k).map(|x| x.is_null()).unwrap_or(true) { String::new() } else { v.to_string() } };
                d.minutes = num("minutes"); d.at = s(w, "at"); d.command = s(w, "command"); d.every = num("every"); d.what = s(w, "what"); d.timeout = num("timeout");
                let forks: Vec<&Value> = arr(f, "nodes").iter().filter(|x| s(x, "type") == "decision" && s(&x["decision"], "kind") == "many").collect();
                let mut fl = vec!["Choose a decision…".to_string()];
                fl.extend(forks.iter().map(|x| { let l = s(x, "label"); if !l.is_empty() { l } else { let q = s(&x["decision"], "question"); if q.is_empty() { "Decision".into() } else { q } } }));
                d.forks = fl;
                let fid = s(&node["join"], "forkId");
                d.fork_i = forks.iter().position(|x| s(x, "id") == fid && !fid.is_empty()).map(|i| i + 1).unwrap_or(0);
                return d;
            }
        } else if let Some(e) = arr(f, "edges").iter().find(|x| s(x, "id") == id) {
            let nodes = arr(f, "nodes");
            let src = nodes.iter().find(|x| s(x, "id") == s(e, "source"));
            let dst = nodes.iter().find(|x| s(x, "id") == s(e, "target"));
            let note = s(e, "kind") == "note";
            let nm = |x: Option<&Value>| x.map(names).unwrap_or_else(|| "?".into());
            let sh = s(e, "sourceHandle");
            d.mode = "edge".into(); d.note = note; d.can_delete = sh != "finish";
            d.edge_desc = format!("{}{} → {}", nm(src), if !note && src.is_some() && sh != "out" { format!(" ({})", model::handle_label(src.unwrap(), &sh)) } else { String::new() }, nm(dst));
            d.label = format!("A note carries a message, not control: it waits in {}'s inbox until the flow reaches them.", nm(dst));
            d.issues = issue_rows(by_edge.get(&id).map(|v| v.as_slice()).unwrap_or(&[]));
            d.note_label = s(e, "noteLabel");
            let mr = n(e, "maxRounds") as i64;
            d.rounds = number_text("rounds", mr.max(0));
            d.require_note = b(e, "requireNote");
            return d;
        }
    }
    d.mode = "settings".into();
    d.name = s(f, "name"); d.description = s(f, "description"); d.mentions_d = mentions(cx, &s(f, "description"));
    let crt = arr(settings, "crTemplate");
    d.cr = crt.iter().map(|x| CrSec { id: s(x, "id"), label: s(x, "label"), hint: s(x, "hint"), required: b(x, "required"), list: b(x, "list") }).collect();
    let pick = |v: &[Value]| v.iter().map(|x| json!({ "id": s(x, "id"), "label": s(x, "label"), "hint": s(x, "hint"), "required": b(x, "required"), "list": b(x, "list") })).collect::<Vec<_>>();
    let dd = data();
    d.cr_default = pick(crt) == pick(arr(&dd, "crTemplate"));
    d.cr_full = crt.len() as f64 >= n(&dd["crLimits"], "sections").max(1.0);
    let bypass = s(settings, "managerMode") == "bypass";
    let tbypass = s(settings, "teamMode") == "bypass";
    let gk = b(&settings["gatekeeper"], "enabled");
    d.mmode_i = bypass as usize;
    d.mmode_hint = if bypass { "The Manager runs unchecked and approves its team's requests itself. Choose this only if you trust it. Some things stay refused: sudo, restarting Crundi, pushing, the server's ports." } else { "The Manager's own actions ask you. It still decides its team's permission requests." }.into();
    d.tmode_i = tbypass as usize;
    d.gatekeeper = gk;
    d.tmode_hint = if tbypass { "The team runs unchecked too: nobody asks for anything, which is fastest. The fixed refusals still apply, but nothing stops them writing outside their worktree, so only for projects you trust them with." } else if gk { "Requests go to the Gatekeeper, which passes the unclear ones to the Manager." } else { "Requests go to the Manager, whose decision is final." }.into();
    d.bypass_warn = bypass && !tbypass;
    let everyone = str_list(&settings["presets"]);
    d.presets = presets_list().into_iter().map(|(k, l)| Check { on: everyone.contains(&k), id: k, label: l, sub: String::new(), enabled: true }).collect();
    d.rules = str_list(&settings["rules"]).join("\n");
    d.manager_rules = b(settings, "managerRules");
    d.mrules_hint = if d.manager_rules { "So it is not asked the same thing again and again: a rule it grants applies to that person (or everyone, if it says so) for the rest of the run." } else { "It answers every request on its own." }.into();
    // (The server reads none as Haiku.)
    d.gk = { let m = s(&settings["gatekeeper"], "model"); if m.is_empty() { "haiku".into() } else { m } };
    if let Some(list) = secrets {
        let chosen = str_list(&settings["secrets"]);
        d.secrets_on = true;
        d.secrets = list.iter().map(|x| Check { id: s(x, "id"), label: s(x, "name"), sub: s(x, "description"), on: chosen.contains(&s(x, "id")), enabled: true }).collect();
        d.secrets_gone = chosen.iter().filter(|id| !list.iter().any(|x| s(x, "id") == **id)).cloned().collect();
    }
    d.merge_i = (s(settings, "mergeMode") == "auto") as usize;
    d.auto_recover = b(settings, "autoRecover");
    d.setup = s(settings, "setupCommand");
    d.max_handoffs = (n(&settings["caps"], "maxHandoffs") as i64).to_string();
    d.max_minutes = (n(&settings["caps"], "maxMinutes") as i64).to_string();
    let tick = n(settings, "tickMinutes") as i64;
    d.tick = number_text("tick", tick.max(0));
    d.tick_hint = if tick > 0 { format!("A wake-up every {tick} minutes, only while the Manager is idle; skipped otherwise. Each one is a short Manager turn.") } else { "Blank: the Manager chooses at the start of each run (5 minutes to 24 hours). A wake-up only while it is idle, so it can check on things.".into() };
    let lim = &settings["limits"];
    d.l5h = (n(lim, "pauseAt5h") as i64).to_string(); d.lweek = (n(lim, "pauseAtWeek") as i64).to_string();
    d.lpar = (n(lim, "maxParallel") as i64).to_string(); d.lone = (n(lim, "oneAtATimeAbove") as i64).to_string();
    d.lim_hint = if n(lim, "pauseAt5h") < 100.0 || n(lim, "pauseAtWeek") < 100.0 { "It pauses there and carries on by itself after the window resets, leaving the rest for you." } else { "At 100% it pauses only when a window is full, and carries on by itself after the reset." }.into();
    d
}

/// Which parts are placed, and where (`EditView`).
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Frame { pub state: String, pub error: String, pub phone: bool, pub sheet: bool }

/// The pane: its tabs and what it edits.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Side {
    pub phone: bool, pub tab: String, pub issues_label: String, pub issues_bad: bool, pub insp: Option<Shared<Insp>>, pub people: Shared<Vec<Opt>>,
    pub cr_open: bool, pub more_open: bool, pub dry: Option<Dry>, pub known: Shared<Vec<(String, String)>>,
    /// The '/' menu under one of its fields.
    pub slash: Option<parts::Slash>,
}

/// A factory's parts (store.rs), each drawn by its own view.
#[derive(Clone)]
pub struct EditParts {
    pub frame: Entity<Part<Frame>>, pub top: Entity<Part<Top>>, pub palette: Entity<Part<Shared<Vec<Opt>>>>,
    /// The factory itself, drawn as its graph.
    pub doc: Entity<Part<parts::Canvas>>,
    /// What is selected, and its fields.
    pub sel: Entity<Part<Side>>,
    pub foot: Entity<Part<Foot>>,
}

impl EditParts {
    pub fn new(cx: &mut App) -> EditParts { EditParts { frame: Part::new(cx), top: Part::new(cx), palette: Part::new(cx), doc: Part::new(cx), sel: Part::new(cx), foot: Part::new(cx) } }
}

/// Put in what the editor looks like now: only the parts that differ tell
/// their views.
pub(crate) fn publish(cx: &mut App) {
    let h = area::handles(cx);
    let (phone, slash, size) = {
        let p = h.fields.read(cx);
        (parts::bounds_of(p, "fx-ed").map(|b| b.size.width < T::FACTORIES_NARROW).unwrap_or(false), p.slash.clone().filter(|m| m.key.starts_with("ed|")), parts::canvas_size(p, "e"))
    };
    let Some((to, frame, top, foot, side, doc)) = h.edit.update(cx, |x, _| {
        let e = &mut x.e;
        if !e.open { return None; }
        // Narrow: the web's phone. It starts with no pane open.
        if e.state == "ok" {
            e.phone = phone;
            if phone && !e.phone_seen { e.phone_seen = true; e.tab.clear(); e.ed.tab.clear(); }
        }
        let ed = &e.ed;
        let frame = Frame { state: ed.state.clone(), error: ed.error.clone(), phone, sheet: !e.tab.is_empty() };
        let top = Top { name: ed.name.clone(), save: ed.save.clone(), save_label: ed.save_label.clone(), draft: ed.draft, can_undo: ed.can_undo, can_redo: ed.can_redo, phone, dry: e.run.is_some() };
        let foot = Foot { issues_label: ed.issues_label.clone(), issues_bad: ed.issues_bad };
        let dry = e.run.as_ref().map(|run| Dry { run: run.clone(), f: e.dry_f.clone(), answers: e.dry_answers.clone(), notes: e.dry_notes.clone(), err: e.dry_err.clone(), log: e.dry_log.clone(), same: e.dry_same });
        let side = Side {
            phone, tab: e.tab.clone(), issues_label: ed.issues_label.clone(), issues_bad: ed.issues_bad, insp: e.insp.clone(), people: if phone { e.people.clone() } else { Default::default() },
            cr_open: e.cr_open, more_open: e.more_open, dry, known: e.known.clone(), slash,
        };
        let doc = parts::Canvas {
            which: "e", nodes: e.nodes.clone(), edges: e.edges.clone(), zoom: ed.zoom, pan_x: ed.pan_x, pan_y: ed.pan_y, editable: e.run.is_none(), minimap: !phone, controls_top: phone,
            bounds: (ed.bx, ed.by, ed.bw, ed.bh), conn: ed.conn.then(|| ed.conn_path.clone()), size,
        };
        Some((x.parts.clone(), frame, top, foot, side, (doc, e.people.clone())))
    }) else { return };
    Part::set(&to.frame, frame, cx);
    Part::set(&to.top, top, cx);
    Part::set(&to.foot, foot, cx);
    Part::set(&to.sel, side, cx);
    Part::set(&to.doc, doc.0, cx);
    Part::set(&to.palette, doc.1, cx);
}

/// The factory open in the editor: its definition, version, checks, undo,
/// save state and what is selected (`e`), and the parts its views draw.
pub(crate) struct EditStore { pub e: E, pub parts: EditParts }
impl EditStore {
    pub fn make(e: E, cx: &mut App) -> Entity<EditStore> { let parts = EditParts::new(cx); cx.new(|_| EditStore { e, parts }) }
}

/// Another factory is in the editor (or none).
pub(super) fn show_edit(e: E, cx: &mut App) {
    area::handles(cx);
    let new = EditStore::make(e, cx);
    cx.global_mut::<area::Handles>().edit = new;
}
