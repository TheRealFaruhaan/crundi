//! The panel's own sizes: the web's numbers that no token has
//! (src/design-system/factory.css `.fac-bench`, `.fac-ph-*`, `.fac-idle`, `.fac-over`).

use gpui::{px, Pixels};

/// The header folds under these widths of the panel (factory.css's container steps): the open button, Pin and Full
/// screen; the clock and the word "Factory"; the words of Tree and Canvas; the run's name gives way first.
pub const FOLD_OPEN: f32 = 564.;
pub const FOLD_CLOCK: f32 = 504.;
pub const FOLD_SEG: f32 = 447.;
/// The foot, a transcript's bar, the least a wait line is.
pub const BAR_H: Pixels = px(40.);
/// Under this the time's limit stands under the time (the tiles' container step).
pub const TILES_STACK: f32 = 480.;
/// The first words of the page with no run going: 12.5/1.55, 46 letters wide.
pub const LEDE_TX: Pixels = px(12.5);
pub const LEDE_LH: f32 = 1.55;
pub const LEDE_W: Pixels = px(290.);
/// The ring of a wait line, and the dot in it.
#[allow(dead_code)]
pub const RING: Pixels = px(14.);
