//! Detail's own sizes: the web's numbers that no token has
//! (tools/factory-flow/src/styles.css, "The run's Detail"; Detail.jsx `Lanes`).

use gpui::{px, Pixels};

/// Three columns from here on, of the tab's own width; the third's.
pub const THREE_FROM: Pixels = px(1280.);
pub const SIDE_W: Pixels = px(400.);
/// .ff-hrow: its time, its icon (and how far down that stands).
pub const TIME_W: Pixels = px(44.);
pub const ICON_W: Pixels = px(14.);
pub const ICON_DOWN: Pixels = px(3.);
/// Until so many, the handoffs stand in the page and it scrolls; past them they are a list of their own.
pub const PLAIN_MOST: usize = 60;
/// Drawn beyond what is seen of the list.
pub const OVERDRAW: Pixels = px(400.);
/// .ff-dpanel .ds-sect__r .ds-field (180 there; the shared field here keeps more room at its ends).
pub const SELECT_W: Pixels = px(192.);
/// The least a bar keeps beside its words.
pub const BAR_MIN_W: Pixels = px(48.);
/// .ff-rrow > .ds-dot.
pub const DOT_W: Pixels = px(12.);
pub const DOT_DOWN: Pixels = px(6.);
/// .ff-lims: a name's room, before it wraps too.
pub const NAME_MIN: Pixels = px(80.);
pub const NAME_MOST: Pixels = px(184.);
/// .ff-cost__big.
pub const BIG: Pixels = px(32.);
/// .ds-opt.
pub const OPT_H: Pixels = px(56.);
/// A line's height in the rows.
pub const LINE_H: f32 = 1.5;
/// Between an icon and its words in a card's head (.ff-actor-head); between a field and its name (.ff-f).
pub const HEAD_GAP: Pixels = px(6.);

// ─── The lanes ───
/// The names' room, the right end's, the first lane, a lane's height, the axis's.
pub const LANE_L: f32 = 96.;
pub const LANE_R: f32 = 8.;
pub const LANE_TOP: f32 = 22.;
pub const LANE_H: f32 = 32.;
pub const LANE_AXIS: f32 = 18.;
/// A round's bar; the least of its width.
pub const BAR_H: f32 = 8.;
pub const BAR_MIN: f32 = 4.;
/// A turn of the one who leads.
pub const TURN_W: f32 = 12.;
pub const TURN_H: f32 = 10.;
pub const TURN_R: f32 = 2.;
/// Where a round failed: a mark through its end. Unread: a dot after it.
pub const FAIL_H: f32 = 12.;
pub const FAIL_W: f32 = 2.;
pub const UNREAD_AT: f32 = 6.;
pub const UNREAD_R: f32 = 3.;
/// A bar's fill where it is going on, and where it is over.
pub const LIVE_A: f32 = 0.14;
pub const DONE_A: f32 = 0.4;

// ─── The run's changes ───
/// The files' column, a file in it; under this width they stand over the diff, as many as this.
pub const DIFF_NAMES_W: Pixels = px(280.);
pub const DIFF_ROW_H: Pixels = px(32.);
pub const DIFF_WIDE: Pixels = px(860.);
pub const DIFF_FEW: usize = 5;
