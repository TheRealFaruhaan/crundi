//! Updates: Crundi on the server, and Claude Code.

use super::{legacy, pages::PageView};
use gpui::*;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { legacy::page("server", &[("server", "Server"), ("cc", "Claude Code")], cx) }

/// The notice over the list says a version is out; only one that cannot be taken is said here.
pub fn news(cx: &App) -> Option<SharedString> {
    super::frame::know(cx, |k| { let s = |n: &str| k.server[n].as_str().unwrap_or(""); (k.server["available"] == true && !s("blocker").is_empty()).then(|| format!("{} is available", s("latest")).into()) })
}
