//! Notifications: where they go, and which events.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("notifications", &[("channels", "Where"), ("notify", "When")], cx) }
