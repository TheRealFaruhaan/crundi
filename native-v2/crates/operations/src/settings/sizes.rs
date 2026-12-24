//! Settings' sizes that are not in the theme, read from the web's CSS
//! (src/design-system/settings.css, named at each).

use crundi_theme::T;
use gpui::{point, px, BoxShadow, Pixels};

/// `.st-group`: a group's name over its pages; `--bare`: the gap in its place.
pub const GROUP_H: Pixels = px(28.);
/// The same where the list stands alone, and the 6 under the name there.
pub const GROUP_H_ALONE: Pixels = px(36.);
pub const GROUP_PB_ALONE: Pixels = px(6.);
/// `.st-row`: alone 56 at least, its words 15, its icon 18, its chevron 16.
pub const ROW_H_ALONE: Pixels = px(56.);
pub const ROW_TX_ALONE: Pixels = px(15.);
pub const ROW_IC_ALONE: Pixels = px(18.);
pub const ROW_GO: Pixels = px(16.);
/// `.st-row__s`'s line.
pub const NEWS_LH: f32 = 1.4;

/// The keys' ring inside a row, as the shared rows have it.
pub fn ring_in() -> Vec<BoxShadow> { vec![BoxShadow { color: T::accent(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_05, inset: true }] }
/// `.st-when`: the select of one kind of notification.
pub const WHEN_W: Pixels = px(148.);
/// `.ar-ph__pic`: the pairing picture.
pub const PAIR_PIC: Pixels = px(300.);
