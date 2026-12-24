//! Starting a factory: the entry of its form (10.1). Forwards to today's
//! dialogs (dlg.rs, with the PIN box and the new lock) until the new list
//! brings the form itself.

use super::{dlg, parts, store::{self, Leaf}};
use gpui::*;
use serde_json::{json, Value};

pub(super) use dlg::{close_all, modal_open, publish_dialogs, upgrade, Open, Then, D};

/// The start form in the Factories tab, for a project ("": the open one) and
/// a factory ("": the first that can run); the run's screen after.
pub(super) fn form(project: &str, factory: &str, cx: &mut App) { open(project, factory, Then::Viewer, cx); }

/// The start form over what is on show; `then`: what comes after the start.
pub(super) fn open(project: &str, factory: &str, then: Then, cx: &mut App) {
    dlg::open_start(dlg::StartOpts { project: project.to_string(), factory: factory.to_string(), then }, cx);
}

/// The dialogs that are open, drawn over the window: placed by the area's `Screen`.
pub(super) fn dialogs(cx: &mut App) -> AnyView {
    let h = store::handles(cx);
    Leaf::new("factory-dialogs", &h.shown.dialogs, &h.fields, dlg::dialogs_view, cx).into()
}

pub(super) fn on_act(a: &str, x: &str, y: &str, cx: &mut App) -> bool {
    match a {
        // Start one (the head) or a card's Start: the run's graph after.
        "start-one" => form("", x, cx),
        _ if a.starts_with("st-") || a.starts_with("pin-") => dlg::act(a, x, y, cx),
        _ => return false,
    }
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    if !matches!(form, "start" | "pin") { return false; }
    dlg::edit(form, k, v, cx);
    true
}

/// The driver's "factories-<name>" actions of the form.
pub(super) fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    match name {
        // A picture on the clipboard (a 1x1 PNG), for a paste into the change
        // request; the field named (start|title, say) gets the keys.
        "clip-image" => {
            if let Some(k) = args.first().filter(|k| !k.is_empty()) { parts::focus_key(k, window, cx); }
            const PNG: &[u8] = &[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0xf0, 0x1f, 0, 0x05, 0, 0x01, 0xff, 0x89, 0x99, 0x3d, 0x1d, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
            cx.write_to_clipboard(ClipboardItem::new_image(&Image::from_bytes(ImageFormat::Png, PNG.to_vec())));
            Some(json!({ "ok": true }))
        }
        _ => None,
    }
}

/// The form's part of the area's state (today's dialogs, the trigger's among them).
pub(super) fn state(out: &mut Value, cx: &mut App) { out["dialogs"] = dlg::props(cx); }
