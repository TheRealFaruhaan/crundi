//! Kid mode's sizes, read from the web's CSS (src/design-system, named at each).

use gpui::{px, Pixels};

/// `.st-spark`'s width; its height is 24.
pub const SPARK_W: Pixels = px(96.);
/// `.st-bars`, and a bar's least and most width.
pub const BARS_H: Pixels = px(48.);
pub const BAR_MIN: Pixels = px(3.);
pub const BAR_MAX: Pixels = px(14.);
/// The tallest bar, and the least one (crundi-settings-cru.js).
pub const BAR_MOST: f64 = 46.;
pub const BAR_LEAST: f64 = 2.;
/// `.kid-dot`.
pub const DOT: Pixels = px(6.);
