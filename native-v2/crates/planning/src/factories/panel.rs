//! The project's Factory panel (pane kind "panel:factory"): the run that is
//! going, as its tree or its canvas, with what waits for the person; and with
//! no run going, Start, the earlier runs and the triggers. Spec:
//! docs/build/redesign-8-4a.md 10.2; app/vendor/crundi-factory-bench.js
//! (`mountPanel`).
//!
//! Each project has a panel of its own (`Bench`), which knows its project: it
//! reads that project's lists and shows that project's run, wherever the
//! panel stands and whatever project is open. It is kept at a switch and gone
//! when the project is let go (shell keep). What the area asks "the panel"
//! about is the open project's (`F::panel`, a small mirror).
//!
//! | file | what |
//! |---|---|
//! | panel.rs | the benches, their reads, the switch, the pane kind |
//! | head | the panel's header: the run's name, dot and clock, Tree and Canvas |
//! | view | what is placed: the live run's body, or the page with none going |
//! | idle | no run going |
//! | foot, pops | the run's controls and the small forms they open |
//! | over | a person's transcript over the panel |
//! | fit | a view as high as what it shows, cached |
//! | sizes | the sizes no token has |

pub(super) mod fit;
mod foot;
mod head;
mod idle;
mod over;
pub(super) mod pops;
mod sizes;
mod view;
#[cfg(test)]
mod tests;

pub use idle::{Idle, PanelLeaf};
pub(super) use pops::ask_move;

use super::{list::{list_in, part}, answers::{self, arr, b, s}, publish, run::going, run_store::{self, Run}, seen, start, store::{self, with, Part, Shared}, words, Body};
use crate::util::{enc, show_tab};
use crundi_core::{flow::live, live::Event};
use gpui::*;
use serde_json::{json, Value};
use std::collections::HashMap;

/// The panel's key in every project's layout.
pub(super) const KEY: &str = "panel:factory";
const VIEW: &str = "crundi.facBench.view";
const PAST: &str = "crundi.facBench.past";
const TRIG: &str = "crundi.facBench.trig";

// ─── State ───

/// The open project's panel, for the rest of the area (what the events ask to
/// read again, the project a start or a trigger is for).
#[derive(Default)]
pub struct Panel {
    pub(super) project: String,
    pub(super) active: Option<String>,
    pub(super) gn: u64,
    pub(super) state: String, // none | loading | failed | idle | live
    pub(super) asked: bool,
}

/// What a panel shows.
#[derive(Clone, Default, PartialEq, Debug)]
pub(super) enum Show {
    #[default] Loading,
    Failed(String),
    Idle,
    Live(Entity<Run>),
}
impl Show {
    fn word(&self) -> &'static str { match self { Show::Loading => "loading", Show::Failed(_) => "failed", Show::Idle => "idle", Show::Live(_) => "live" } }
}

/// The page with no run going.
#[derive(Clone, Default, PartialEq, Debug)]
pub(super) struct Rest {
    pub runs: Shared<Vec<Value>>,
    pub runs_open: bool,
    pub triggers: Shared<Vec<Value>>,
    pub triggers_open: bool,
    /// The triggers came once: after that the fold is the person's.
    pub triggers_loaded: bool,
    pub triggers_failed: String,
}

/// What the panel is told to do, where its views are.
#[derive(Clone, Debug)]
pub(super) enum Do {
    /// Open a waiting item's whole card, by its key.
    Card(String),
    /// Show a step on the canvas.
    Step(String),
    /// A press of the header's or the foot's, from the driver.
    Press(&'static str),
}

/// One project's panel. Its observers hear when what it shows changes: the
/// run (not what is in it), Tree or Canvas, the transcript over it.
pub(super) struct Bench {
    pub project: String,
    pub show: Show,
    pub canvas: bool,
    /// The transcript over it: the chat, whose, and the word back.
    pub over: Option<(String, String, &'static str)>,
    pub rest: Entity<Part<Rest>>,
    /// The view of its run (the driver reads what it has on show).
    pub view: Option<WeakEntity<view::LiveView>>,
    /// Counts what makes an answer late: another read, a sign-out.
    gn: u64,
    out: bool,
    again: bool,
    asked: bool,
}
impl EventEmitter<Do> for Bench {}

/// What is kept on this PC, under the web's names. (The tests keep it to themselves.)
#[cfg(not(test))]
use crate::util::prefs;
#[cfg(test)]
mod prefs {
    thread_local! { static ALL: std::cell::RefCell<std::collections::HashMap<String, String>> = Default::default(); }
    pub fn get(k: &str) -> String { ALL.with(|a| a.borrow().get(k).cloned().unwrap_or_default()) }
    pub fn set(k: &str, v: &str) { ALL.with(|a| a.borrow_mut().insert(k.into(), v.into())); }
}

/// Every project's panel: kept while its project is, and while one draws it.
struct Benches { kept: crundi_shell::keep::Kept<Entity<Bench>>, all: Vec<(String, WeakEntity<Bench>)> }
impl Global for Benches {}

fn benches(cx: &mut App) -> &mut Benches {
    if !cx.has_global::<Benches>() { let kept = crundi_shell::keep::Kept::new(cx); cx.set_global(Benches { kept, all: vec![] }); }
    cx.global_mut::<Benches>()
}

fn have(project: &str, cx: &mut App) -> Option<Entity<Bench>> { benches(cx).all.iter().find(|(p, _)| p == project).and_then(|(_, b)| b.upgrade()) }

/// The panel of a project (its alias in small letters), made the first time.
pub(super) fn bench(project: &str, cx: &mut App) -> Entity<Bench> {
    let old = have(project, cx);
    let new = old.is_none();
    let b = old.unwrap_or_else(|| {
        let open = Rest { runs_open: prefs::get(PAST) != "false", triggers_open: prefs::get(TRIG) == "true", ..Default::default() };
        let rest = Part::new(cx);
        Part::set(&rest, open, cx);
        let canvas = prefs::get(VIEW).trim_matches('"') == "canvas";
        cx.new(|_| Bench { project: project.into(), show: Show::Loading, canvas, over: None, rest, view: None, gn: 0, out: false, again: false, asked: false })
    });
    let all = benches(cx);
    if new { all.all.retain(|(_, b)| b.upgrade().is_some()); all.all.push((project.into(), b.downgrade())); }
    // (Let go with its project while a window still drew it: kept again.)
    if !project.is_empty() && !all.kept.has(project) { all.kept.put(project, b.clone()); }
    b
}
fn every(cx: &mut App) -> Vec<Entity<Bench>> { benches(cx).all.iter().filter_map(|(_, b)| b.upgrade()).collect() }

/// The open project's panel, if one was made.
fn front(cx: &mut App) -> Option<Entity<Bench>> { let p = with(cx, |s| s.panel.project.clone()); have(&p, cx) }

/// The panel of a project can be seen: its tab, or a window of its own.
/// Never call it while the workbench draws.
pub(super) fn on_show(project: &str, cx: &mut App) -> bool {
    if with(cx, |s| s.panel.project == project) && seen::panel_visible(cx) { return seen::front(cx).0; }
    match crundi_workbench::place_of(cx, project, KEY) { crundi_workbench::Place::Window(w) => w.update(cx, |_, window, _| window.is_visible()).unwrap_or(false), _ => false }
}

/// The open project's panel said again to the rest of the area.
fn mirror(cx: &mut App) {
    let p = with(cx, |s| s.panel.project.clone());
    let (state, active) = match have(&p, cx) { Some(b) => { let b = b.read(cx); (b.show.word(), match &b.show { Show::Live(r) => Some(r.read(cx).id.clone()), _ => None }) } None => ("loading", None) };
    with(cx, |s| { s.panel.state = if p.is_empty() { "none" } else { state }.into(); s.panel.active = active; });
}

/// The panel's body is drawn by its own view: the area's `Screen` has none for it.
pub(super) fn publish_panel(_: &mut App) -> Body { Body::None }

// ─── The switch ───

/// Another project is open: its panel is the one asked about, as it was left
/// (its run and lists; no "loading"). With none kept, the run the state names
/// for it is opened at once, before any request, its lists asked for after it.
pub(super) fn swap_panel(_: &str, p: &str, cx: &mut App) {
    with(cx, |s| s.panel = Panel { project: p.into(), gn: s.panel.gn + 1, ..Default::default() });
    if !p.is_empty() {
        let b = bench(p, cx);
        if b.read(cx).show == Show::Loading && on_show(p, cx) {
            let id = with(cx, |f| f.state_runs.iter().find(|r| s_low(r, "project") == p && going(r)).map(|r| s(r, "id"))).filter(|id| !id.is_empty());
            if let Some(id) = id { live_on(&b, &id, cx); }
        }
    }
    mirror(cx);
    publish(cx);
}
fn s_low(v: &Value, k: &str) -> String { s(v, k).to_lowercase() }

// ─── Its reads ───

/// The open project's panel came into view: its lists, and its run if one is
/// going (what changed while it was away).
pub(super) fn panel_shown(cx: &mut App) {
    if let Some(Show::Live(r)) = front(cx).map(|b| b.read(cx).show.clone()) { run_store::read(&r, false, cx); }
    panel_load(cx);
}

/// Read again what the panels on show list, each its own project's.
pub(crate) fn panel_load(cx: &mut App) {
    let p = with(cx, |s| { s.panel.asked = true; s.panel.project.clone() });
    if !p.is_empty() { load(&p, cx); }
    for b in every(cx) { let q = b.read(cx).project.clone(); if q != p && on_show(&q, cx) { load(&q, cx); } }
}

/// A project's runs, and its triggers when none is going. One request out;
/// asked again meanwhile it reads once more after.
fn load(project: &str, cx: &mut App) {
    if project.is_empty() || crundi_shell::api(cx).is_none() { return; }
    let bench = bench(project, cx);
    let gn = bench.update(cx, |b, _| { b.asked = true; if b.out { b.again = true; return None; } (b.out, b.again) = (true, false); b.gn += 1; Some(b.gn) });
    let Some(gn) = gn else { return };
    let (path, tpath) = (format!("/api/factory-runs?project={}", enc(project)), format!("/api/factory-triggers?project={}", enc(project)));
    let me = bench.downgrade();
    crundi_shell::call(cx, move |api| {
        let r = part(api.get(&path))?;
        // (A run going is all it shows.)
        let idle = list_in(&r, "runs").is_ok_and(|l| !l.iter().any(going));
        Ok(json!({ "t": if idle { part(api.get(&tpath))? } else { Value::Null }, "r": r }))
    }, move |r, cx| {
        let Some(bench) = me.upgrade() else { return };
        if answered(&bench, gn, &r.unwrap_or_else(|e| json!({ "r": { "error": e } })), cx) { let p = bench.read(cx).project.clone(); load(&p, cx); }
    });
}

/// The answer, put in; a late one is dropped. True: read once more.
fn answered(bench: &Entity<Bench>, gn: u64, v: &Value, cx: &mut App) -> bool {
    let Some(again) = bench.update(cx, |b, _| { if b.gn != gn { return None; } b.out = false; Some(std::mem::take(&mut b.again)) }) else { return false };
    put(bench, v, cx);
    mirror(cx);
    publish(cx);
    again
}

fn put(bench: &Entity<Bench>, v: &Value, cx: &mut App) {
    let project = bench.read(cx).project.clone();
    let runs = match list_in(&v["r"], "runs") {
        Ok(l) => l,
        // What is drawn stays; with nothing drawn: why, and Retry.
        Err(e) => { if matches!(bench.read(cx).show, Show::Loading | Show::Failed(_)) { show(bench, Show::Failed(e), cx); } return; }
    };
    let triggers = (!v["t"].is_null()).then(|| list_in(&v["t"], "triggers"));
    let failed = triggers.as_ref().and_then(|t| t.as_ref().err().cloned());
    store::handles(cx).lists.update(cx, |l, _| l.put_project(&project, runs, triggers.and_then(|t| t.ok())));
    let of = store::handles(cx).lists.read(cx).of(&project);
    // A run is going: it is all the panel shows, and keeps itself up to date.
    if let Some(id) = of.runs.iter().find(|r| going(r)).map(|r| s(r, "id")) { return live_on(bench, &id, cx); }
    let rest = bench.read(cx).rest.clone();
    let mut now = (*rest.read(cx).get()).clone();
    match failed {
        // (Told under Triggers, open for it, while none are known.)
        Some(e) => if !now.triggers_loaded { now.triggers_failed = e; now.triggers_open = true; }
        // The project's first: as the person left it on this PC, else open when there are any.
        None => {
            if !now.triggers_loaded { now.triggers_open = match prefs::get(TRIG).as_str() { "true" => true, "false" => false, _ => !of.triggers.is_empty() }; }
            now.triggers_loaded = true;
            now.triggers_failed.clear();
            now.triggers = of.triggers;
        }
    }
    now.runs = of.runs;
    Part::set(&rest, now, cx);
    show(bench, Show::Idle, cx);
}

fn show(bench: &Entity<Bench>, x: Show, cx: &mut App) {
    if bench.read(cx).show == x { return; }
    // The run it leaves is not on show here any more.
    if let Show::Live(r) = bench.read(cx).show.clone() { let k = place(&bench.read(cx).project); r.update(cx, |r, _| r.left(&k)); }
    bench.update(cx, |b, cx| { b.show = x; b.over = None; cx.notify(); });
}
fn place(project: &str) -> String { format!("panel:{project}") }

/// The project's run is this one: shown, and read the first time.
fn live_on(bench: &Entity<Bench>, id: &str, cx: &mut App) {
    if let Show::Live(r) = &bench.read(cx).show && r.read(cx).id == id { return; }
    let project = bench.read(cx).project.clone();
    let run = run_store::open(id, &project, cx);
    let p = project.clone();
    run.update(cx, |r, _| r.shown_at(&place(&project), move |cx| on_show(&p, cx)));
    show(bench, Show::Live(run.clone()), cx);
    run_store::read(&run, false, cx);
}

/// A trigger was saved: the list it is in is open.
pub(crate) fn show_triggers(cx: &mut App) { if let Some(b) = front(cx) { fold(&b, false, Some(true), cx); } }

/// Fold or open the earlier runs or the triggers, and keep it on this PC.
fn fold(bench: &Entity<Bench>, runs: bool, open: Option<bool>, cx: &mut App) {
    let rest = bench.read(cx).rest.clone();
    let mut now = (*rest.read(cx).get()).clone();
    let one = if runs { &mut now.runs_open } else { &mut now.triggers_open };
    *one = open.unwrap_or(!*one);
    prefs::set(if runs { PAST } else { TRIG }, if *one { "true" } else { "false" });
    Part::set(&rest, now, cx);
}

/// Tree or Canvas, kept on this PC for the next panel.
pub(super) fn set_view(bench: &Entity<Bench>, canvas: bool, cx: &mut App) {
    prefs::set(VIEW, if canvas { "canvas" } else { "tree" });
    bench.update(cx, |b, cx| if b.canvas != canvas || b.over.is_some() { b.canvas = canvas; b.over = None; cx.notify(); });
}

/// The run of a bench that is live.
pub(super) fn run_of(bench: &Entity<Bench>, cx: &App) -> Option<Entity<Run>> { match &bench.read(cx).show { Show::Live(r) => Some(r.clone()), _ => None } }

// ─── What a row, a card or a step opens ───

/// A chat of the project's: its pane of the workbench, put there when it has
/// none (the Director's, whose PIN and finish cards are answered in it).
pub(super) fn open_chat(chat: &str, cx: &mut App) {
    if chat.is_empty() { return; }
    show_tab(cx, "workbench");
    let key = format!("live:{chat}");
    cx.defer(move |cx| if let Some(wb) = crundi_workbench::workbench(cx) { wb.update(cx, |w, cx| { if !w.keys().contains(&key) { w.place(&key, cx); } w.focus_key(&key, cx); }); });
}

/// A person's transcript over the project's panel; one that has a pane of its
/// own in the workbench is that pane.
pub(super) fn open_person(project: &str, chat: &str, name: &str, back: &'static str, cx: &mut App) {
    if chat.is_empty() { return; }
    let pane = crundi_shell::try_stores(cx).is_some_and(|st| st.projects.read(cx).terminals.iter().any(|t| s(t, "id") == chat && s(t, "kind") == "ui"));
    if pane { return open_chat(chat, cx); }
    if let Some(b) = have(project, cx) { b.update(cx, |b, cx| { b.over = Some((chat.into(), name.into(), back)); cx.notify(); }); }
}
pub(super) fn close_over(bench: &Entity<Bench>, cx: &mut App) { bench.update(cx, |b, cx| if b.over.take().is_some() { cx.notify(); }); }

/// A waiting item's whole card in the project's panel.
pub(super) fn show_card(project: &str, key: &str, _: &mut Window, cx: &mut App) { if let Some(b) = have(project, cx) { b.update(cx, |_, cx| cx.emit(Do::Card(key.into()))); } }

/// A step, chosen on the project's canvas.
pub(super) fn show_step(project: &str, id: &str, cx: &mut App) { if let Some(b) = have(project, cx) { set_view(&b, true, cx); b.update(cx, |_, cx| cx.emit(Do::Step(id.into()))); } }

// ─── The hooks ───

/// At start: the pane kind, its header, and what the panels listen to. (The
/// kind stands before the area's own of the same name, so it is the one made.)
pub(super) fn init(cx: &mut App) {
    crundi_workbench::register_kind(cx, crundi_workbench::PaneKind { prefix: KEY, chat: false, make: std::rc::Rc::new(view::make), close: None, zoom: None });
    head::register(cx);
    crundi_shell::register(cx, crundi_shell::Area::new("factory-panel").on_batch(|_, batch, cx| heard(batch, cx)).on_signed_out(|_, cx| signed_out(cx)));
}

/// The frame's live events: a run's own (its store reads it again), another
/// project's panel that is on show (seen.rs asks for the open one's), the
/// messages of the transcripts over the panels.
pub(super) fn heard(batch: &[Event], cx: &mut App) {
    over::heard(batch, cx);
    for e in batch {
        match e {
            Event::Server(n, d) if n == "factoryRun" => { run_store::event(&s(d, "id"), cx); others(d, cx); }
            Event::Server(n, d) if n == "factories" && !s(d, "project").is_empty() => others(d, cx),
            // Back on line: what was missed. (Never two reads of one panel: one request out.)
            Event::Connected(true) => { run_store::event("", cx); others(&Value::Null, cx); }
            _ => {}
        }
    }
}
fn others(d: &Value, cx: &mut App) {
    let (open, p, id) = (with(cx, |s| s.panel.project.clone()), s_low(d, "project"), s(d, "id"));
    for b in every(cx) {
        let q = b.read(cx).project.clone();
        let mine = p.is_empty() || p == q || (!id.is_empty() && run_of(&b, cx).is_some_and(|r| r.read(cx).id == id));
        if q != open && mine && on_show(&q, cx) { load(&q, cx); }
    }
}

/// Signed out: nothing of anybody's is kept, and no answer on its way counts.
fn signed_out(cx: &mut App) {
    run_store::clear(cx);
    for b in every(cx) {
        let rest = b.read(cx).rest.clone();
        Part::set(&rest, Rest { runs_open: true, ..Default::default() }, cx);
        b.update(cx, |b, cx| { b.gn += 1; (b.out, b.again, b.asked) = (false, false, false); b.show = Show::Loading; b.over = None; cx.notify(); });
    }
    mirror(cx);
}

pub(super) fn on_act(a: &str, _: &str, _: &str, cx: &mut App) -> bool {
    let bench = front(cx);
    match (a, bench) {
        ("panel-start", Some(b)) => { let p = b.read(cx).project.clone(); start::open(&p, "", start::Then::Panel, cx) }
        ("panel-retry", _) => panel_load(cx),
        ("earlier-open", Some(b)) => fold(&b, true, None, cx),
        ("triggers-open", Some(b)) => fold(&b, false, None, cx),
        ("panel-start" | "earlier-open" | "triggers-open", None) => {}
        _ => return false,
    }
    true
}

// ─── The driver ───

/// "factories-panel <what> <id>" (test/planning/factory-panel.mjs), on the open project's panel:
/// tree, canvas, card <key>, step <id>, row <tree row>, over <chat> <name>, back, pause, stop,
/// recover, resume, head <refresh|open>.
pub(super) fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if name != "panel" { return None; }
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let Some(b) = front(cx) else { return Some(json!({ "error": "no panel" })) };
    let p = b.read(cx).project.clone();
    match a(0).as_str() {
        "tree" => set_view(&b, false, cx),
        "canvas" => set_view(&b, true, cx),
        "card" => show_card(&p, &a(1), window, cx),
        "step" => show_step(&p, &a(1), cx),
        "row" => if let Some(r) = run_of(&b, cx) { super::run_tree::pick(&r, &a(1), window, cx) },
        "over" => open_person(&p, &a(1), &a(2), "Tree", cx),
        "back" => close_over(&b, cx),
        x => match ["pause", "stop", "recover", "resume", "pause-finish", "pause-now", "recover-go", "close"].into_iter().find(|k| *k == x) { Some(k) => b.update(cx, |_, cx| cx.emit(Do::Press(k))), None => return Some(json!({ "error": "unknown" })) },
    }
    Some(json!({ "ok": true }))
}

/// The open project's panel in the area's state.
pub(super) fn state(out: &mut Value, cx: &mut App) {
    let Some(b) = front(cx) else { out["panel"] = json!({ "state": with(cx, |s| s.panel.state.clone()), "earlier": [], "triggers": [] }); return };
    let x = b.read(cx);
    let rest = x.rest.read(cx).get();
    let mut v = json!({
        "project": x.project, "state": x.show.word(), "view": if x.canvas { "canvas" } else { "tree" }, "over": x.over.as_ref().map(|o| json!({ "chat": o.0, "name": o.1, "back": o.2 })),
        "failed": match &x.show { Show::Failed(e) => e.clone(), _ => String::new() },
        "earlier": rest.runs.iter().take(idle::EARLIER).map(|r| json!({ "id": s(r, "id"), "name": s(r, "factoryName"), "task": s(r, "task"), "chip": words::status_word(r), "line": words::run_line(r).0 })).collect::<Vec<_>>(), "earlierOpen": rest.runs_open,
        "triggers": rest.triggers.iter().map(|t| json!({ "id": s(t, "id"), "name": s(t, "name"), "task": answers::trigger_when(t), "off": !b_on(t), "waiting": arr(t, "queue").len() })).collect::<Vec<_>>(), "triggersOpen": rest.triggers_open, "triggersFailed": rest.triggers_failed,
    });
    if let Show::Live(r) = &x.show {
        let r = r.read(cx);
        let (bar, ctl, waiting, said) = (r.parts.bar.read(cx).get(), r.parts.ctl.read(cx).get(), r.parts.waiting.read(cx).get(), r.parts.said.read(cx).get());
        v["run"] = json!({ "id": r.id, "came": r.came(), "first": *r.parts.first.read(cx).get(), "name": bar.name, "short": bar.short, "dot": bar.dot.0, "live": bar.dot.1, "tip": bar.tip, "clock": bar.since.is_some(), "view": bar.view,
            "act": ctl.act.map(|a| format!("{a:?}")), "stop": ctl.live, "away": ctl.away.iter().map(|a| a.pc.clone()).collect::<Vec<_>>(),
            "waiting": waiting.items.iter().map(|w| json!({ "key": w.key(), "kind": w.kind, "title": live::row_title(w).text() })).collect::<Vec<_>>(), "line": waiting.line.as_ref().map(|l| l.text()),
            "said": said.iter().map(|(k, x)| (k.clone(), json!(format!("{x:?}")))).collect::<HashMap<_, _>>(), "rows": r.parts.tree.read(cx).get().iter().map(|r| r.id.clone()).collect::<Vec<_>>() });
        v["shown"] = view::drawn(&b, cx);
    }
    out["panel"] = v;
}
fn b_on(t: &Value) -> bool { b(t, "enabled") }
