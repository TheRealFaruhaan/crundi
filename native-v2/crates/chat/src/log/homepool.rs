//! A homepool request's card in the chat (capability homepool-in-chat; the
//! web's CrundiChatCards.homepool). Filled by N4; until then the row's line
//! (core::chat's Shown text) stands in.

use crundi_core::chat::Shown;
use gpui::{AnyElement, App};

/// The card of a homepool entry (None: the plain line).
pub fn card(entry: &Shown, cx: &mut App) -> Option<AnyElement> {
    let _ = (entry, cx);
    None
}
