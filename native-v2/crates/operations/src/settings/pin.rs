//! PIN and PC lock, with the auto lock, under Access (docs/build/redesign-8-4b.md 16.5): comes with the Cru, Kid mode and PIN job.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("pin", &[], cx) }

pub fn when(cx: &App) -> bool { super::kid::when(cx) }
pub fn news(cx: &App) -> Option<SharedString> { super::frame::know(cx, |k| (k.kid.is_object() && k.kid["pinSet"] != true).then(|| "Not set".into())) }
