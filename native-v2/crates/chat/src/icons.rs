//! A chat's icon (docs/build/redesign-8-2.md 8.1; capability chat-icons):
//! the picker from the header. Filled by N4.

use gpui::{App, Window};

/// Open the icon picker for chat `id` at `anchor`.
pub fn open(id: &str, anchor: crundi_widgets::Placement, window: &mut Window, cx: &mut App) {
    let _ = (id, anchor, window, cx);
}
