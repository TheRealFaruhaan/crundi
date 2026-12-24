//! New chats: what the chat area puts in the slot `chats`.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("chats", &[("chats", "")], cx) }

/// Not there until the chat area fills its slot.
pub fn when(cx: &App) -> bool { crate::compat::has_settings_part(cx, "chats") && super::frame::owner(cx) }
