//! Usage and idle panes.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("general", &[("usage", "Usage"), ("idle", "Idle panes")], cx) }
