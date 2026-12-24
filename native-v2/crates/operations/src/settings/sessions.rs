//! Signed-in devices.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("sessions", &[("session", "Signed-in devices")], cx) }
