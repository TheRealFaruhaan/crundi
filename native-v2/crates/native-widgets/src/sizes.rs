//! Sizes of the native components the theme has no token for, each read
//! from the web's src/design-system/widget-native.css (its selector beside).

use gpui::{px, Pixels};

/// 6, the gap inside a badge, a pill, a legend's entry (`.wv-badge`, `.wv-prog`).
pub const GAP_6: Pixels = px(6.);
/// `.wv-badge` 20 high.
pub const BADGE_H: Pixels = px(20.);
/// `.wv-li--2` a row of two lines.
pub const ROW_2: Pixels = px(44.);
/// `.wv-kv__row`, `.wv-section__head`, `.wv-cal__head`.
pub const ROW_28: Pixels = px(28.);
/// `.wv-acc__head`.
pub const ACC_H: Pixels = px(40.);
/// `.wv-kv__k` / `.wv-prog--ls .wv-prog__l`: the most a key or a label at the start takes.
pub const LABEL_MAX: Pixels = px(160.);
/// `.wv-metric__v` at sm, md and lg.
pub const FIG_SM: Pixels = px(15.);
pub const FIG_MD: Pixels = px(22.);
pub const FIG_LG: Pixels = px(32.);
/// `.wv-spark__svg` 24 high.
pub const SPARK_H: Pixels = px(24.);
/// The most rows drawn of one list (native-schema.json, `drawnItems`).
pub const DRAWN: usize = 500;
/// Progress (`.wv-prog__track`, `--lg`, `.wv-prog__target`, `.wv-prog__seg`).
pub const TRACK: Pixels = px(4.);
pub const TRACK_LG: Pixels = px(6.);
pub const TARGET_W: Pixels = px(2.);
pub const TARGET_H: Pixels = px(12.);
/// Ring and gauge (`B.progress`): the side for sm, md, lg and the stroke.
pub const RING: [f32; 3] = [24., 40., 64.];
pub const RING_W: f32 = 4.;
pub const GAUGE: [f32; 3] = [64., 112., 160.];
pub const GAUGE_W: f32 = 6.;
/// `.wv-step__mark` 16, `.wv-step__ring` 12 with a 1.5 edge.
pub const STEP_MARK: Pixels = px(16.);
pub const STEP_RING: Pixels = px(12.);
/// `.wv-tl`: the line 3 in, the dot 7 down.
pub const TL_LINE_X: Pixels = px(3.);
pub const TL_DOT_Y: Pixels = px(7.);
/// `.wv-cal`: a day 32 to 48 (28 to 40 compact), its mark 4.
pub const DAY: [f32; 2] = [32., 48.];
pub const DAY_COMPACT: [f32; 2] = [28., 40.];
pub const DAY_MARK: Pixels = px(4.);
/// `.wv-heat__grid`: a cell 10 to 28 (20 compact), 2 apart, radius 2.
pub const HEAT_MIN: f32 = 10.;
pub const HEAT_MAX: f32 = 28.;
pub const HEAT_MAX_COMPACT: f32 = 20.;
pub const HEAT_GAP: f32 = 2.;
/// `.wv-heat__xl--cat`.
pub const TX_9: Pixels = px(9.);
/// `.wv-log__l` a line.
pub const LOG_LINE: Pixels = px(18.);
/// `.wv-code__bar`.
pub const CODE_BAR: Pixels = px(24.);
/// `.wv-table`: a row and the head.
pub const TROW: Pixels = px(32.);
/// `.wv-t__sort`.
pub const SORT_H: Pixels = px(24.);
/// `.wv-field--step`, `.wv-field--hex`.
pub const FIELD_W: Pixels = px(140.);
/// `.wv-audio__bar`: the least it takes, and a browser's range with no width.
pub const BAR_MIN: Pixels = px(24.);
pub const BAR_W: Pixels = px(129.);
/// `.wv-file`: its padding, its picture, and the bar of one on its way.
pub const ROW_PAD: Pixels = px(2.);
pub const THUMB: Pixels = px(28.);
pub const BAR_H: Pixels = px(4.);
/// `.wv-pad`, `.wv-pad__tools`: the most they take.
pub const PAD_MOST: Pixels = px(480.);
/// `.wv-star`, `.wv-sw`, `.wv-range`'s knob.
pub const STAR: Pixels = px(18.);
pub const SWATCH: Pixels = px(24.);
pub const KNOB: Pixels = px(16.);
/// `.wv-cam`: the camera's stage, 4:3 and at most 480 wide.
pub const CAM_W: Pixels = px(480.);
/// `.wv-shutter` 56 round with a 2 ring, `.wv-shutter__in` 44; a clip's 22
/// (`--rec`), its corners 4 while it records (`.is-on`).
pub const SHUTTER: Pixels = px(56.);
pub const SHUTTER_RING: Pixels = px(2.);
pub const SHUTTER_IN: Pixels = px(44.);
pub const SHUTTER_REC: Pixels = px(22.);
pub const SHUTTER_ON_R: Pixels = px(4.);
