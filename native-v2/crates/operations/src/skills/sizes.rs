//! The sizes of Skills and Backup, read from the web's CSS (src/design-system/settings.css, named at each).

use gpui::{px, Pixels};

/// `.st-code`: a file's text is `min(56vh, 520px)` high at least, its lines 1.55.
pub const CODE_H: Pixels = px(520.);
pub const CODE_PART: f32 = 0.56;
pub const CODE_LH: f32 = 1.55;
/// `.st-run > .ds-mline`: the bar keeps 60 at least.
pub const RUN_BAR: Pixels = px(60.);
/// `.st-due`: as wide as this at most, over the app.
pub const DUE_W: Pixels = px(460.);
/// The region's field at the first sign-in's restore.
pub const REGION_W: Pixels = px(120.);
/// `.st-train__t`: the sentence to read while Cru learns a voice.
pub const PHRASE_TX: Pixels = px(18.);
