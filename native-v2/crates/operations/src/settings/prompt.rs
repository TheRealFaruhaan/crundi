//! System prompt: everywhere, and for the open project.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("prompt", &[("sysprompt", "System prompt")], cx) }
