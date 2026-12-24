//! What starts a factory by itself: a trigger's row and its dialog (10.1).
//! Forwards to today's dialog (dlg.rs) until the new list brings its own.

use super::{dlg, model::{self, arr, b, s}, parts::RunRow, store::with};
use gpui::*;
use serde_json::Value;

/// A project's trigger, by its id ("": a new one).
pub(super) fn open(project: &str, id: &str, cx: &mut App) { dlg::open_trigger(project, id, cx); }

/// A trigger's row, with its times as of `now`.
pub(super) fn trigger_row(t: &Value, now: f64) -> RunRow {
    let q = arr(t, "queue").len();
    RunRow {
        id: s(t, "id"), name: s(t, "name"), task: model::trigger_when(t), meta: model::trigger_last(t, now), off: !b(t, "enabled"),
        tag1: if b(t, "enabled") { String::new() } else { "off".into() }, tag2: if q > 0 { format!("{q} waiting") } else { String::new() }, ..Default::default()
    }
}

pub(super) fn on_act(a: &str, x: &str, y: &str, cx: &mut App) -> bool {
    match a {
        "trigger" => { let p = with(cx, |s| s.panel.project.clone()); open(&p, x, cx); }
        _ if a.starts_with("tr-") => dlg::act(a, x, y, cx),
        _ => return false,
    }
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    if form != "trig" { return false; }
    dlg::edit(form, k, v, cx);
    true
}

/// Its own "factories-<name>" driver actions: none (its buttons and fields are `factories-act` and `factories-edit`).
pub(super) fn test_ui(_: &str, _: &[String], _: &mut Window, _: &mut App) -> Option<Value> { None }

/// Its part of the area's state: today's dialog is under `dialogs` (start.rs).
pub(super) fn state(_: &mut Value, _: &mut App) {}
