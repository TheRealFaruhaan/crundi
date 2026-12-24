//! The factory editor (section 8). Forwards to today's (edit.rs) until the
//! new one is built here, on the canvas (factories/canvas).

use super::{edit, parts};
use gpui::*;
use serde_json::{json, Value};

pub use edit::Unsaved;
pub(super) use edit::{blank, leave, left_words, on_signed_in, on_signed_out, open, publish, reset_quiet, save, typed, unsaved, unsaved_all, EditParts, EditView, E};

pub(super) fn on_act(a: &str, x: &str, y: &str, cx: &mut App) -> bool {
    match a {
        "cv-zoom-in" | "cv-zoom-out" | "cv-fit" if x != "v" => edit::control(cx, a.trim_start_matches("cv-")),
        _ if a.starts_with("e-") => edit::act(a, x, y, cx),
        _ => return false,
    }
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    if form != "ed" { return false; }
    edit::edit(k, v, cx);
    true
}

/// The driver's "factories-<name>" actions of the editor.
pub(super) fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let ok = match name {
        "node-click" if a(0) != "v" => { edit::node_down(cx, &a(1)); edit::node_up(&a(1), false, cx); true }
        "node-move" => { edit::node_down(cx, &a(0)); let z = edit::zoom(cx); edit::node_drag(cx, &a(0), a(1).parse::<f32>().unwrap_or(0.0) * z, a(2).parse::<f32>().unwrap_or(0.0) * z); edit::node_up(&a(0), true, cx); true }
        "connect" => edit::connect_ids(&a(0), &a(1), &a(2), cx),
        "edge-click" => { edit::edge_click(cx, &a(0)); true }
        "key" => { edit::key(&a(0), cx); true }
        "pane" if a(0) != "v" => { edit::pane_click(cx); true }
        // The '/' skills menu: type into a skill field (question, prompt,
        // description, persona), then pick one of what it offers (by name, or the one the keys are on).
        "slash" => parts::slash_type(&format!("ed|{}", a(0)), &a(1), window, cx),
        "slash-pick" => { let k = parts::pwith(cx, |p| p.slash.as_ref().map(|m| m.key.clone())).unwrap_or_default(); let nm = a(0); parts::slash_pick(&k, (!nm.is_empty()).then_some(nm.as_str()), window, cx) }
        _ => return None,
    };
    Some(json!({ "ok": ok }))
}

/// The editor's part of the area's state.
pub(super) fn state(out: &mut Value, cx: &mut App) { out["editor"] = edit::props(cx); }
