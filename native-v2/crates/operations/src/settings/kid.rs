//! Kid mode's page (docs/build/redesign-8-4b.md 16.4): comes with the Cru, Kid mode and PIN job.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("kid", &[], cx) }

/// Where the server has kid mode.
pub fn when(cx: &App) -> bool { super::frame::know(cx, |k| k.kid.is_object()) }
pub fn news(cx: &App) -> Option<SharedString> { super::frame::know(cx, |k| (k.kid["on"] == true).then(|| "On now".into())) }
