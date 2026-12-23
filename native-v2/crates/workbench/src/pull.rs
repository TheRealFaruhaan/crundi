//! Bring changes back from a PC (docs/build/redesign-8-2.md 9.7; the web's
//! crundi-pc-pull.js): its dialog and its state machine. In workbench so
//! chats and terminals both use it. Filled by P1d.

use gpui::{App, Window};
use serde_json::Value;

/// Open "Bring changes back" for chat `chat` on PC `pc`.
pub fn open(chat: &str, pc: &str, window: &mut Window, cx: &mut App) {
    let _ = (chat, pc, window, cx);
}

/// A `pc-pull` event from /ws.
pub fn event(v: &Value, cx: &mut App) {
    let _ = (v, cx);
}
