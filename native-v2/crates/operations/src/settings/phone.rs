//! Phone app: pairing, the push key and the relay.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("phone", &[("phone", "Phone app")], cx) }

/// The owner's.
pub fn when(cx: &App) -> bool { super::frame::owner(cx) }
