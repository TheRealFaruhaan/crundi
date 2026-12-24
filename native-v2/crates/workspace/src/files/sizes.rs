//! Files' sizes that are not in the theme, read from the web's src/design-system/files.css (named at each).

use crundi_theme::T;
use gpui::*;

/// From this width of its own a file is beside its list (WIDE_AT in the web's crundi-files.js).
pub const WIDE_AT: Pixels = px(900.);
/// `.fl.is-wide .fl-left`.
pub const LEFT_W: Pixels = px(400.);
/// `.fl-bar__find`, and Find's field.
pub const FIND_W: Pixels = px(320.);
/// `.fl-f`: a row, a folder's step in, its toggle, and where the lines of the folders start.
pub const ROW: Pixels = px(28.);
pub const STEP: Pixels = px(16.);
pub const GUIDE_X: Pixels = px(14.);
/// `.fl-f.is-sel::after`: its bar's room above and under.
pub const BAR_IN: Pixels = px(6.);
/// `.fl-f.is-cut`.
pub const CUT_O: f32 = 0.45;
/// `.fl-hit`; the editor's `.cm-searchMatch` and the one it is at.
pub const HIT_O: f32 = 0.34;
pub const MATCH_O: f32 = 0.24;
pub const MATCH_ON_O: f32 = 0.50;
/// `.fl-ghost`.
pub const GHOST_W: Pixels = px(280.);
/// `.fl-tabs`, `.fl-tab`.
pub const TABS_H: Pixels = px(40.);
pub const TAB_W: Pixels = px(240.);
pub const TAB_IN: Pixels = px(10.);
pub const TAB_GAP: Pixels = px(6.);
/// `.cm-content`: the room over a text's first line (the editor has 2 of it).
pub const TEXT_TOP: Pixels = px(6.);
/// `.fl-foot--up .ds-mline`.
pub const SHARE_W: Pixels = px(72.);
/// `.fw__r`: a window's edges and corners.
pub const EDGE: Pixels = px(6.);
pub const CORNER: Pixels = px(14.);
/// `.ds-ph`'s end, and a window too narrow for its tools (`@container ds-ph`).
pub const HEAD_END: Pixels = px(6.);
pub const NARROW_WIN: Pixels = px(521.);
/// `.fw-hint`.
pub const HINT_O: f32 = 0.12;

/// The ring inside what has the keys (`:focus-visible`, 2 px in).
pub fn ring_in(s: StyleRefinement) -> StyleRefinement { s.shadow(vec![BoxShadow { color: T::accent(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_05, inset: true }]) }
/// What would take a drop (`.is-drop`): `bg3` and the accent's edge inside.
pub fn takes(s: StyleRefinement) -> StyleRefinement { s.bg(T::bg3()).text_color(T::t1()).shadow(vec![BoxShadow { color: T::accent(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: px(1.), inset: true }]) }
/// `.fl-head__n`.
pub const HEAD_LH: f32 = 1.35;
