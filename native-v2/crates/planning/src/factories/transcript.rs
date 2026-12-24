//! A person's transcript, laid over what is on show (9.3, 10.2). Forwards to
//! today's: over the panel's graph (view.rs), or a sheet at the right of the
//! window (dlg.rs).

use super::{dlg, publish, store::with, view};
use gpui::*;
use serde_json::{json, Value};

pub(super) use dlg::{publish_sheet, Sheet};
pub(super) use view::{open_in_crundi, release_chats, route_chat, transcript_body as body, ChatView};

/// What a transcript lies over.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Host {
    /// The run in the workbench's panel.
    Panel,
    /// The run in the tab.
    Tab,
}

/// Open a chat's transcript over `host`; `back`: the word that leads back to
/// it ("Tree", "Canvas"). (Today's have a Back and a Close of their own.)
pub(super) fn open_over(host: Host, chat: &str, name: &str, back: &'static str, cx: &mut App) {
    let _ = back;
    match host {
        Host::Panel => view::open_transcript_here(chat, name, cx),
        Host::Tab => with(cx, |f| { f.chat = Some((chat.to_string(), name.to_string())); f.chat_name = name.to_string(); f.chat_open = true; }),
    }
    publish(cx);
}

/// The sheet, placed by the area's `Screen`.
pub(super) fn sheet(cx: &mut App) -> AnyView { dlg::SheetView::new(cx).into() }

pub(super) fn on_act(a: &str, x: &str, y: &str, cx: &mut App) -> bool {
    if !a.starts_with("chat-") { return false; }
    dlg::act(a, x, y, cx);
    true
}

/// The driver's "factories-<name>" actions of a transcript.
pub(super) fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    Some(match name {
        // Open on a chat (as a step's "Open their transcript" does, without
        // the workbench's routing of its own chats):
        // factories-transcript <chat> <name> <panel|sheet>.
        "transcript" => { open_over(if a(2) == "panel" { Host::Panel } else { Host::Tab }, &a(0), &a(1), "Canvas", cx); json!({ "ok": true }) }
        // Its header (#cp-head): factories-transcript-head <menu|rename|rename-escape> <text>.
        "transcript-head" => match with(cx, |f| f.chats.first().map(|c| c.head())) {
            Some(h) => json!({ "ok": h.update(cx, |h, cx| h.drive(&a(0), &a(1), window, cx)) }),
            None => json!({ "ok": false, "error": "no transcript" }),
        },
        // Its message box: type, then send (as Enter does).
        "transcript-send" => match with(cx, |f| f.chats.first().map(|c| c.pane.composer.clone())) {
            Some(c) => { c.update(cx, |c, cx| { c.set_text(&a(0), window, cx); c.send(window, cx); }); json!({ "ok": true }) }
            None => json!({ "ok": false, "error": "no transcript" }),
        },
        _ => return None,
    })
}

/// Its part of the area's state: today's is the run's (`viewer`).
pub(super) fn state(_: &mut Value, _: &mut App) {}
