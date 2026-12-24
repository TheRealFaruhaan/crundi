//! Voice assistant: Cru on this server, and on this device.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("voice", &[("voice", "Voice assistant")], cx) }
