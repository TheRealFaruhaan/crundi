//! Configuration: what the server reads from its .env when it starts.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("config", &[("config", "Configuration")], cx) }
