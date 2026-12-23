//! The usage history (docs/build/redesign-8.md section 10, `usage_dlg.rs`):
//! the chart's dialog the meters open. Empty until P1b fills it; the top
//! bar's "open-usage" action still opens today's.

use gpui::{App, Window};

/// Open the usage history.
pub fn open(_window: &mut Window, _cx: &mut App) {}
