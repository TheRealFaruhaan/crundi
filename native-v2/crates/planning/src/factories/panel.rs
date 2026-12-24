//! The project's Factory panel (pane kind "panel:factory"): the switch from
//! one project to another, its lists and their answers, and its page while no
//! run is going (Start, the earlier runs, the triggers). With a run going it
//! is that run's live graph (run.rs). Spec: app/vendor/crundi-factories.js
//! (`mountPanel`).
//!
//! `PanelLeaf` (idle.rs) is all that mod.rs places; `Idle` is what it draws.

mod idle;

pub use idle::{Idle, PanelLeaf};

use super::{list::{list_in, part, row_props, run_row}, model::{self, s}, parts::{self, RunRow}, publish, run::{self, going}, seen::panel_visible, start, store::{self, with, Part, Shared}, triggers, Body};
use gpui::*;
use serde_json::{json, Value};

// ─── State ───

#[derive(Default)]
pub struct Panel {
    pub(super) project: String,
    pub(super) active: Option<String>,
    pub(super) gn: u64,
    pub(super) state: String, // none | loading | failed | idle | live
    pub(super) out: bool,
    pub(super) again: bool,
    pub(super) failed: String,
    pub(super) trig_failed: String,
    pub(super) earlier: Shared<Vec<RunRow>>,
    pub(super) earlier_open: bool,
    pub(super) trigger_rows: Shared<Vec<RunRow>>,
    pub(super) triggers_open: bool,
    pub(super) triggers_loaded: bool,
    pub(super) asked: bool,
}

/// Put in what the idle page shows now. What the panel shows: a run, the idle
/// page, or nothing yet.
pub(super) fn publish_panel(cx: &mut App) -> Body {
    let h = store::handles(cx);
    let a = &h.place.read(cx).panel;
    let body = match a.state.as_str() { "live" => Body::Run(h.run.clone()), "idle" | "failed" => Body::Idle, _ => Body::None };
    let idle = Idle { failed: a.failed.clone(), trig_failed: a.trig_failed.clone(), earlier: a.earlier.clone(), earlier_open: a.earlier_open, triggers: a.trigger_rows.clone(), triggers_open: a.triggers_open, triggers_loaded: a.triggers_loaded };
    Part::set(&h.shown.idle, idle, cx);
    body
}

// ─── The switch ───

/// What the panel held of each project left (redesign-8-2.md 7.5): its lists and the run view it showed,
/// put away at the switch with no timer of its own, taken back when the project is opened again, and
/// gone when the project is let go (shell keep).
struct Away(crundi_shell::keep::Kept<(Panel, Option<Entity<store::RunStore>>)>);
impl Global for Away {}

/// At start.
pub(super) fn init(cx: &mut App) {
    let away = crundi_shell::keep::Kept::new(cx);
    cx.set_global(Away(away));
}

/// The switch, before any request: the panel of the project left put away, the new one's taken back
/// (its run view as it was: no "loading"); with none kept, the run the state names for it is opened at
/// once, its lists asked for after it (panel_load); with no run going, the run view is closed.
pub(super) fn swap_panel(old: &str, p: &str, cx: &mut App) {
    let (gn, earlier_open) = with(cx, |s| (s.panel.gn + 1, s.panel.earlier_open));
    // (The tab's viewer is the same run view: only the panel's is put away.)
    let ours = run::is_panel(cx);
    let away = cx.try_global::<Away>().map(|a| a.0.clone());
    if let (false, Some(a)) = (old.is_empty(), away.as_ref()) {
        let run = ours.then(|| { let r = store::handles(cx).run; r.update(cx, |r, _| r.v.stop_timers()); r });
        let panel = with(cx, |s| std::mem::take(&mut s.panel));
        a.put(old, (panel, run));
    }
    match away.and_then(|a| a.take(p)) {
        Some((mut panel, run)) => {
            // A request out when it was put away was answered to nobody: none is out now.
            (panel.gn, panel.out, panel.again) = (gn, false, false);
            with(cx, |s| s.panel = panel);
            match run {
                Some(r) if ours || !run::is_open(cx) => run::put_back(r, cx),
                _ => if ours { run::reset(cx) },
            }
        }
        None => {
            with(cx, |s| s.panel = Panel { project: p.to_string(), gn, earlier_open, state: if p.is_empty() { "none" } else { "loading" }.into(), ..Default::default() });
            if ours { run::reset(cx); }
            let run = with(cx, |s| s.state_runs.iter().find(|r| s_of(r, "project") == p).map(|r| s_of(r, "id"))).filter(|id| !id.is_empty());
            if let Some(id) = run.filter(|_| panel_visible(cx)) {
                with(cx, |s| { s.panel.active = Some(id.clone()); s.panel.state = "live".into(); });
                run::show(&id, true, cx);
            }
        }
    }
    publish(cx);
}

fn s_of(v: &Value, k: &str) -> String { s(v, k).to_lowercase() }

// ─── Its lists ───

/// The panel came into view: its lists, and its run if one is going (what
/// changed while it was away is not in its lists).
pub(super) fn panel_shown(cx: &mut App) {
    panel_load(cx);
    if run::is_panel(cx) { run::fetch(cx); run::sync_ticks(cx); }
}

/// The panel's lists: the project's runs, and its triggers when none is
/// going. One request out; asked again meanwhile it reads once more after.
pub(crate) fn panel_load(cx: &mut App) {
    let p = crundi_shell::project(cx).to_lowercase();
    let changed = with(cx, |s| { s.panel.asked = true; s.panel.project != p });
    if changed {
        // Another project: nothing of the last one stays on show.
        if run::is_panel(cx) { run::close(cx); }
        with(cx, |s| s.panel = Panel { project: p.clone(), asked: true, gn: s.panel.gn + 1, earlier_open: s.panel.earlier_open, state: "loading".into(), ..Default::default() });
        publish(cx);
    }
    if p.is_empty() { with(cx, |s| s.panel.state = "none".into()); return; }
    if crundi_shell::api(cx).is_none() { return; }
    let gn = with(cx, |s| { let a = &mut s.panel; if a.out { a.again = true; return None; } a.out = true; a.again = false; a.gn += 1; Some(a.gn) });
    let Some(gn) = gn else { return };
    let path = format!("/api/factory-runs?project={}", parts::enc(&p));
    let tpath = format!("/api/factory-triggers?project={}", parts::enc(&p));
    crundi_shell::call(cx, move |api| {
        let r = part(api.get(&path))?;
        // The web's bench: a run going is all it shows.
        let idle = list_in(&r, "runs").is_ok_and(|l| !l.iter().any(going));
        Ok(json!({ "t": if idle { part(api.get(&tpath))? } else { Value::Null }, "r": r }))
    }, move |r, cx| {
        if with(cx, |s| s.panel.gn != gn) { return; }
        let again = with(cx, |s| { s.panel.out = false; std::mem::take(&mut s.panel.again) });
        panel_answer(&p, &r.unwrap_or_else(|e| json!({ "r": { "error": e } })), cx);
        publish(cx);
        if again { panel_load(cx); }
    });
}

fn panel_answer(p: &str, v: &Value, cx: &mut App) {
    let runs = match list_in(&v["r"], "runs") {
        Ok(l) => l,
        // What is drawn stays; with nothing drawn: why, and Retry.
        Err(e) => { with(cx, |s| if !matches!(s.panel.state.as_str(), "live" | "idle") { s.panel.state = "failed".into(); s.panel.failed = e; }); return; }
    };
    let triggers = (!v["t"].is_null()).then(|| list_in(&v["t"], "triggers"));
    let failed = triggers.as_ref().and_then(|t| t.as_ref().err().cloned());
    store::handles(cx).lists.update(cx, |l, _| l.put_project(p, runs, triggers.and_then(|t| t.ok())));
    let store::OfProject { runs, triggers } = store::handles(cx).lists.read(cx).of(p);
    let active = runs.iter().find(|r| going(r)).map(|r| s(r, "id"));
    let was = with(cx, |s| { s.panel.failed.clear(); std::mem::replace(&mut s.panel.active, active.clone()) });
    if let Some(id) = active {
        // A run is going: the panel is its live graph; it keeps itself up to date.
        if was.as_deref() == Some(id.as_str()) && run::is_panel(cx) && run::run_id(cx) == id { return; }
        with(cx, |s| s.panel.state = "live".into());
        run::show(&id, true, cx);
        return;
    }
    if was.is_some() && run::is_panel(cx) { run::close(cx); }
    let now = model::now_ms();
    let earlier: Vec<RunRow> = runs.iter().take(8).map(|r| run_row(r, now, true)).collect();
    let trows: Vec<RunRow> = triggers.iter().map(|t| triggers::trigger_row(t, now)).collect();
    with(cx, |s| {
        let a = &mut s.panel;
        match failed {
            // (Told under Triggers, open for it, while none are known.)
            Some(e) => if !a.triggers_loaded { a.trig_failed = e; a.triggers_open = true; }
            // The project's first: open when there are any. After that the fold is the person's.
            None => { if !a.triggers_loaded { a.triggers_open = !trows.is_empty(); } a.triggers_loaded = true; a.trig_failed.clear(); a.trigger_rows.put(trows); }
        }
        a.earlier.put(earlier);
        a.state = "idle".into();
    });
}

/// A trigger was saved: the list it is in is open.
pub(crate) fn show_triggers(cx: &mut App) { with(cx, |s| s.panel.triggers_open = true); }

// ─── What a button does ───

pub(super) fn on_act(a: &str, _: &str, _: &str, cx: &mut App) -> bool {
    match a {
        "panel-start" => { let p = with(cx, |s| s.panel.project.clone()); start::open(&p, "", start::Then::Panel, cx); }
        "panel-retry" => panel_load(cx),
        "earlier-open" => with(cx, |s| s.panel.earlier_open = !s.panel.earlier_open),
        "triggers-open" => with(cx, |s| s.panel.triggers_open = !s.panel.triggers_open),
        _ => return false,
    }
    true
}

// ─── The driver ───

/// Its own "factories-<name>" actions: none (its buttons are `factories-act`).
pub(super) fn test_ui(_: &str, _: &[String], _: &mut Window, _: &mut App) -> Option<Value> { None }

/// The panel's part of the area's state.
pub(super) fn state(out: &mut Value, cx: &mut App) {
    out["panel"] = with(cx, |s| json!({ "state": s.panel.state, "earlier": s.panel.earlier.iter().map(row_props).collect::<Vec<_>>(), "earlierOpen": s.panel.earlier_open, "triggers": s.panel.trigger_rows.iter().map(row_props).collect::<Vec<_>>(), "triggersOpen": s.panel.triggers_open, "failed": s.panel.failed, "triggersFailed": s.panel.trig_failed }));
}
