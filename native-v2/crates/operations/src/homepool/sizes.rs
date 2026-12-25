//! Sizes of Homepool that are not tokens, read from the web's CSS (the rule
//! each is from is named).

use gpui::{px, Pixels};

/// A ring round a control with a fill: 2 out (ds.css `:focus-visible`).
pub const RING: Pixels = px(2.);
/// The projects to choose from (info.css `.inf-pick`: at most 220 high).
pub const PICK_MAX_H: Pixels = px(220.);
/// A node's code (homepool.css `.hp-qr`: 180).
pub const QR: Pixels = px(180.);
/// Mobile data's line (`.hp-mob > .ds-mline`: 96).
pub const MOB_W: Pixels = px(96.);
/// A key's page's head: its dot 8, its name's lines 1.4 (`.hp-khead`).
pub const HEAD_DOT: Pixels = px(8.);
pub const LH_HEAD: f32 = 1.4;
/// Between a dot and its word (`.hp-state`: 6), and over and under a row (`.ds-card__row`: 6).
pub const STATE_GAP: Pixels = px(6.);
/// The exact end beside the quick ones (`.hp-exp > .ds-field`: 220 at least).
pub const WHEN_MIN_W: Pixels = px(220.);
/// A row's dot: a column of 18, level with the name (`.ds-card__ric`, `.hp-row > .ds-card__ric`: 20).
pub const DOT_COL_W: Pixels = px(18.);
pub const DOT_COL_H: Pixels = px(20.);
/// How many days or hours, beside which (info.css `.inf-lasts`: 120).
pub const LASTS_W: Pixels = px(120.);
/// Four figures over the page (homepool.css `.hp-sum`).
pub const SUM_COLS: u16 = 4;
