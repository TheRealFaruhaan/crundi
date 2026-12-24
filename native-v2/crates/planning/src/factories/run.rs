//! A run's screen, in the tab and in the panel (section 9). Forwards to
//! today's graph (view.rs) until the new screen takes its place.

pub(super) mod say;

use super::{act, cards::Card, list, answers::s, view};
use crundi_core::flow::live;
use gpui::*;
use serde_json::{json, Value};

pub(super) use view::{blank, close, fetch, is_open, is_panel, placed, publish, put_back, reset, run_id, sync_ticks, RunParts, RunView, V};

/// Open a run in the Factories tab, wherever the person is; `at`: with the
/// Director's chat at that card. (Today's screen shows no cards: it opens as
/// it is.)
#[allow(dead_code)] // A kanban card's run line, a wait line and the panel's cards come to it with their screens.
pub(crate) fn open(id: &str, at: Option<Card>, cx: &mut App) {
    let _ = at;
    list::open_run_in_tab(id, cx);
}

/// Put a run on show where it stands: in the tab, or in the panel.
pub(super) fn show(id: &str, panel: bool, cx: &mut App) { view::open(id, panel, cx); }

/// The run holds its project.
pub(super) fn going(run: &Value) -> bool { live::active(&s(run, "status")) }

pub(super) fn on_act(a: &str, x: &str, y: &str, cx: &mut App) -> bool {
    match a {
        "cv-zoom-in" | "cv-zoom-out" | "cv-fit" if x == "v" => view::control(cx, a.trim_start_matches("cv-")),
        _ if a.starts_with("v-") => view::act(a, x, y, cx),
        _ => return false,
    }
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    if !matches!(form, "limits" | "viewer") { return false; }
    view::edit(cx, form, k, v);
    true
}

/// The driver's "factories-<name>" actions of a run.
pub(super) fn test_ui(name: &str, args: &[String], _: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    match name {
        "node-click" if a(0) == "v" => view::node_click(&a(1), cx),
        "pane" if a(0) == "v" => view::pane_click(cx),
        // The replay bar's slider: set it to an event (its last: live).
        "slider" => act("v-at", &a(0), "", cx),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// The run's part of the area's state.
pub(super) fn state(out: &mut Value, cx: &mut App) { out["viewer"] = view::props(cx); }
