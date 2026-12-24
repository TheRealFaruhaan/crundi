//! Sizes of this tab that are not tokens, read from the web's CSS (the rule
//! each is from is named).

use gpui::{px, Pixels};

/// From this width of its own a list that stands alone draws the figures'
/// lines (services.css: `@container ds-cols (max-width: 559px)`).
pub const LINES_FROM: Pixels = px(560.);
/// A fact's row (ds.css `.ds-kv__r`: 32 at least, 6 over and under, its tools
/// -2 and -3 out of the padding, so they make no row higher).
pub const FACT_MIN_H: Pixels = px(32.);
pub const FACT_PY: Pixels = px(6.);
pub const FACT_TOOLS_MB: Pixels = px(-3.);
/// A choice of a form (ds.css `.ds-opt`: `min-height: 56px`).
pub const TILE_MIN_H: Pixels = px(56.);
/// A ring round a control with a fill: 2 out (ds.css `:focus-visible`).
pub const RING: Pixels = px(2.);
