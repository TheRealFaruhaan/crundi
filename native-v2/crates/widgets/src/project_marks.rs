//! The small marks of the sidebar's project rows and the project bar's tabs
//! (src/webapp-html.js renderProjects, the .tab-btn badges):
//! - `sched_mark(on)`: the clock of a project with scheduled tasks
//!   (.sched-mark, 15; accent on the open project).
//! - `factory_mark(needs)`: a factory running there (.fx-mark, 14; green,
//!   amber when it needs you).
//! - `remove_mark(id)`: the row's trash button (.remove-btn), red on hover;
//!   the row shows it on hover (its group).
//! - `drop_line()`: where a dragged project lands (.proj-drop-line).
//! - `update_dot()`: the Settings tab's green dot (.update-badge).

use crate::icon;
use crundi_theme::{IconName, T};
use gpui::*;

pub fn update_dot() -> Div {
    div().flex_none().size(T::SP_8).rounded(T::R_PILL).bg(T::green())
}
