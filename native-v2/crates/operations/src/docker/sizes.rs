//! Sizes of this tab that are not tokens, read from the web's CSS (the rule
//! each is from is named).

use gpui::{px, Pixels};

/// Where the tab changes with its own width (docker.css's container queries,
/// `ds-view`): the page's tabs across it; two charts a row; the segment, not
/// a select; two sections side by side and the chips beside a row; the view's
/// button; the segment's counts; the engine's version.
pub const STEPS: [f32; 7] = [560., 640., 700., 760., 900., 1000., 1100.];
pub const COLS_FROM: f32 = 760.;
pub const CHARTS_FROM: f32 = 640.;
pub const SEG_FROM: f32 = 700.;
pub const PRIMARY_FROM: f32 = 900.;
pub const COUNTS_FROM: f32 = 1000.;
pub const ENGINE_FROM: f32 = 1100.;
/// The select in the segment's place (`.dk-bar > .dk-sel`: 200, 96 at least).
pub const SELECT_W: Pixels = px(200.);
pub const SELECT_MIN_W: Pixels = px(96.);
/// A chip (`.dk-chip`: 20 high, 200 at most, its icon 11).
pub const CHIP_H: Pixels = px(20.);
pub const CHIP_MAX_W: Pixels = px(200.);
pub const CHIP_ICON: Pixels = px(11.);
/// The containers' chips stand in one column (`.dk-row__chips--col`: 176);
/// the others' take 36% of the row at most.
pub const CHIPS_W: Pixels = px(176.);
pub const CHIPS_SHARE: f32 = 0.36;
/// Narrow, they go under the row's words (`.dk-row__chips`: 38 in).
pub const CHIPS_IN: Pixels = px(38.);
/// A job's drawer (`.dk-job__h`: 44 at least; its output 240 at most).
pub const JOB_HEAD_H: Pixels = px(44.);
pub const JOB_OUT_MAX_H: Pixels = px(240.);
/// A line of it, and its least height (`.ds-pre__t`: 12 by 1.5; ds.css).
pub const JOB_LINE_H: Pixels = px(18.);
pub const JOB_OUT_MIN_H: Pixels = px(36.);
/// A dot and its words (`.dk-dstate`, `.dk-job__s`, `.dk-leg`: 6).
pub const STATE_GAP: Pixels = px(6.);
/// The line before a chart's words (`.dk-leg__sw`: 10 wide, 1.5 high).
pub const LEG_W: Pixels = px(10.);
pub const LEG_H: Pixels = px(1.5);
/// Its rows, for the lists' overdraw: four of them.
pub const OVERDRAW: Pixels = px(200.);
/// A ring round a control with a fill: 2 out (ds.css `:focus-visible`).
pub const RING: Pixels = px(2.);
/// Between a check and its words (`.ds-check`: 10).
pub const CHECK_GAP: Pixels = px(10.);
