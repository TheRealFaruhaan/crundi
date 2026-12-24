//! Sign-in: the ways in, one of which always stays on.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("signin", &[("signin", "Sign-in")], cx) }
