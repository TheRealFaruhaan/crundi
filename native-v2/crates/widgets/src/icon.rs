//! A flat Lucide icon at a given size, in the current text colour (a card's
//! caret, a to-do's box). (Made by operations; Lead to review.)
use crundi_theme::IconName;
use gpui::{Pixels, Styled as _};
use gpui_component::Icon;

pub fn icon(name: IconName, size: Pixels) -> Icon { Icon::new(name).size(size) }

/// One of Crundi's own icons (`crundi_theme::Ico`) at a size: for a drawing
/// the lucide names do not have (zoom-in, minimize).
pub fn ico(i: crundi_theme::Ico, size: Pixels) -> Icon { Icon::new(i).size(size) }
