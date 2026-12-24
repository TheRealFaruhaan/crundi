//! Sizes of this tab that are not tokens, read from the web's CSS (the rule
//! each is from is named).

use gpui::{px, Pixels};

/// A PC's dot at the head of its page (workers.css `.wk-head > .ds-dot`: 8).
pub const HEAD_DOT: Pixels = px(8.);
/// Six between lines, over and under a row (`.wk-p`, `.wk-set`, `.wk-cp`, `.wk-termbar`, `.wk-mline`, `.wk-legend > span`).
pub const PAD_6: Pixels = px(6.);
/// A join code (`.wk-code`: 22, 1.3, .12em between its letters).
pub const CODE: Pixels = px(22.);
pub const CODE_LH: f32 = 1.3;
pub const CODE_GAP: Pixels = px(2.64);
/// The shell's box with its 4 round it (`.wk-term`: 360, padding 4).
pub const TERM_H: Pixels = px(368.);
/// A copy's row (`.wk-cp`: 6 over and under its name, 13 at 1.5, and its line, 12 at 1.5; its columns 16, the rest, what it takes, 24).
pub const COPY_H: Pixels = px(49.5);
pub const COPY_LEAD: Pixels = px(16.);
/// The bar of what is chosen (`.wk-chosen`: `min-height: 40px`), and where it stays in view (`top` -12 in the page's 16).
pub const CHOSEN_H: Pixels = px(40.);
pub const CHOSEN_TOP: Pixels = px(4.);
/// The legend's squares (`.wk-sw`: 8, radius 2) and the disk's line (`.ds-mline`: 6, radius 3).
pub const SWATCH: Pixels = px(8.);
pub const SWATCH_R: Pixels = px(2.);
pub const LINE_H: Pixels = px(6.);
pub const LINE_R: Pixels = px(3.);
/// The tools stand in columns of 160 at least (`.wk-tools`).
pub const TOOL_W: Pixels = px(160.);
/// What went wrong with a file in a cleanup (`.wk-errs`: 11, 1.45), and a field's own words in a dialog.
pub const ERR_LH: f32 = 1.45;
/// "Only when I am away" (`.wk-set > .wk-away`: 200).
pub const AWAY_W: Pixels = px(200.);
/// A card row's icon stands in 18 (`.ds-card__ric`), and a card that warns has its edge at 35% (`.ds-card--warn`).
pub const CARD_ICON: Pixels = px(18.);
pub const WARN_EDGE: f32 = 0.35;
/// A small button's sides (`.ds-btn--sm`: 10).
pub const BTN_PAD: Pixels = px(10.);
