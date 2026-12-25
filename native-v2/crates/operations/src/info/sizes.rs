//! Sizes of Info that are not tokens, read from the web's CSS (info.css; the
//! rule each is from is named).

use gpui::{px, Pixels};

/// From this width two columns, at most so wide together (`@container ds-view (min-width: 1100px)`).
pub const TWO_FROM: Pixels = px(1100.);
pub const WIDE: Pixels = px(1440.);
/// A tile's line (`.inf-line`: 28) and its cores (`.inf-cores`: 20 high, each at most 12 wide, radius 2).
pub const LINE_H: Pixels = px(28.);
pub const CORES_H: Pixels = px(20.);
pub const CORE_MAX_W: Pixels = px(12.);
pub const CORE_R: Pixels = px(2.);
/// Over and under a card's row (`.ds-card__row`: 6), a column of 18 for its dot, level with its name (20).
pub const ROW_PY: Pixels = px(6.);
pub const DOT_COL_W: Pixels = px(18.);
pub const DOT_COL_H: Pixels = px(20.);
