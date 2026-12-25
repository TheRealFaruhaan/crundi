//! Sizes of a page that are not tokens, read from the web's CSS
//! (src/design-system/notes.css; the rule each is from is named). Those of a
//! page's words are at 14, the text size nobody changed: the views multiply
//! them by the size chosen (`--nt-fs`).

use gpui::{px, Pixels};

/// `.nt-page`: 720 of words, 56 at their left for the handles and folds, 24 at the right.
pub const WORDS_W: Pixels = px(720.);
pub const PAGE_PL: Pixels = px(56.);
pub const PAGE_PB: Pixels = px(160.);
/// In a place of 700 or less the margin is 48: it holds the fold and the grip.
pub const NARROW: f32 = 700.;
pub const PAGE_PL_NARROW: Pixels = px(48.);
pub const PAGE_PB_NARROW: Pixels = px(120.);
/// `.nt-add-end`: the empty end of a page.
pub const TAIL: Pixels = px(80.);
/// `.nt-root`, `.nt-title`, `.t-h1` and `.t-h2 .nt-text`.
pub const TEXT: Pixels = px(14.);
pub const LH_TEXT: f32 = 1.6;
pub const TITLE: Pixels = px(22.);
pub const LH_TITLE: f32 = 1.3;
pub const H1: Pixels = px(20.);
pub const LH_H1: f32 = 1.35;
pub const H2: Pixels = px(16.);
pub const LH_H2: f32 = 1.4;
/// `.nt-block`: 1 over and under, 6 between its mark and its words; `.nt-text` 2 over and under.
pub const BLOCK_PY: Pixels = px(1.);
pub const BLOCK_GAP: Pixels = px(6.);
pub const TEXT_PY: Pixels = px(2.);
/// `.nt-mark` and the dot of a bullet, `.66em` down.
pub const MARK_W: Pixels = px(22.);
pub const BULLET: Pixels = px(5.);
pub const BULLET_TOP: f32 = 0.66;
/// `[data-level]`: one level in.
pub const LEVEL: Pixels = px(28.);
/// `.nt-gutter` and `.nt-fold`, left of a block's words.
pub const GUTTER_X: Pixels = px(48.);
pub const GUTTER_X_NARROW: Pixels = px(28.);
pub const GUTTER_TOP: Pixels = px(1.);
pub const HANDLE: Pixels = px(24.);
pub const FOLD_X: Pixels = px(64.);
pub const FOLD_X_NARROW: Pixels = px(48.);
pub const FOLD_W: Pixels = px(16.);
pub const FOLD_W_NARROW: Pixels = px(20.);
/// `.t-quote .nt-text`: the bar at its left.
pub const QUOTE_BAR: Pixels = px(2.);
/// `.nt-code`, `.nt-code-head`.
pub const CODE: Pixels = px(12.);
pub const LH_CODE: f32 = 1.5;
pub const CODE_HEAD_H: Pixels = px(22.);
pub const CODE_HEAD_PX: Pixels = px(6.);
pub const CODE_IB_W: Pixels = px(25.);
/// `.nt-table-wrap`, its cells and its bar.
pub const TABLE_MY: Pixels = px(6.);
pub const CELL_PY: Pixels = px(6.);
pub const CELL_MIN_W: Pixels = px(40.);
pub const CELL_RING: Pixels = px(2.);
/// The words chosen (`::selection`).
pub const O_SEL: f32 = 0.3;
/// The caret that shows where something dragged would go.
pub const CARET_W: Pixels = px(1.5);
/// `.nt-dropline`.
pub const DROP_X: Pixels = px(12.);
pub const DROP_H: Pixels = px(2.);
/// `.nt-fmt`.
pub const FMT_R: Pixels = px(10.);
pub const FMT_SEP_MY: Pixels = px(3.);
pub const LINK_W: Pixels = px(220.);
/// `.nt-menu__k`: the letters of a row with no icon.
pub const MENU_LETTERS: Pixels = px(10.);
/// `.ds-mi`: a menu's row, its icon.
pub const MENU_IC: Pixels = px(16.);
pub const MENU_ROW_GAP: Pixels = px(10.);
/// `place()`: the "/" menu 6 under its line, and the room it asks for under itself.
pub const MENU_GAP: f32 = 6.;
pub const MENU_ROOM: f32 = 10.;
/// How far a float stands from what it is for (`showFormatBar`), and from the window's edge.
pub const FLOAT_GAP: f32 = 8.;
/// `.nt-item`: the room a row keeps for its "…" (36 of it, 12 of them past the row's own 8 and 4), and where that stands.
pub const ROW_MORE_W: Pixels = px(28.);
pub const ROW_MORE_X: Pixels = px(6.);
/// `.nt-foot` alone in its place: its row is 48 high (`w::lrow` is 44).
pub const FOOT_PY: Pixels = px(2.);
/// `.nt-pick__col`.
pub const PICK_MAX: Pixels = px(520.);
/// The bar's text size buttons go into its "…" at this width of the tab.
pub const BAR_SMALL: f32 = 520.;
