//! The sizes of Git's screens that the tokens do not have, each read from the
//! web's src/design-system/git.css (the rule is named), never by eye. What is
//! drawn on the graph's lanes comes from the core (`Geometry`).

use crundi_theme::T;
use gpui::{px, Pixels};

/// From this width of its own on, a screen is wide (the web's WIDE_AT).
pub const WIDE: Pixels = px(900.);

// ── The graph ──
/// `.gt-gbar`: the bar over the graph.
pub const BAR: Pixels = px(44.);
/// `.gt-search`.
pub const SEARCH: Pixels = px(320.);
/// `.gt-g`: the columns of the author, the time and the hash.
pub const WHO: Pixels = px(88.);
pub const WHEN: Pixels = px(80.);
pub const HASH: Pixels = px(68.);
/// `@container gtg`: under these widths of the graph's own the author goes, then the time.
pub const NO_WHO: Pixels = px(760.);
pub const NO_WHEN: Pixels = px(560.);
/// `.gt-g__m`: between marks, and before the subject.
pub const GAP: Pixels = px(6.);
/// `.gt-g__m .gt-g__s` (flex 1 0 120px): what a subject keeps beside its marks.
pub const SUBJECT_MIN: Pixels = px(120.);
/// `.gt-graph--flat`: the column in the lanes' place when there are none.
pub const FLAT: Pixels = px(8.);
/// `.is-sel::after`: the bar of the one that is chosen.
pub const SEL_W: Pixels = px(2.);
pub const SEL_INSET: Pixels = px(6.);

// ── A mark (`.gt-ref`) ──
pub const MARK_H: Pixels = px(18.);
pub const MARK_PX: Pixels = px(5.);
pub const MARK_IC: Pixels = px(11.);
pub const MARK_MAX: Pixels = px(160.);
pub const MARK_MIN: Pixels = px(24.);

// ── A commit (`.gt-two--graph`, `.gt-cd`) ──
pub const DETAIL: Pixels = px(720.);
/// `.gt-cd p` (68ch of 12.5).
pub const BODY_MAX: Pixels = px(476.);
/// `.gt-hash .ic`.
pub const HASH_IC: Pixels = px(12.);
/// `.gt-cd h2`.
pub const TITLE: Pixels = px(15.);
pub const TITLE_DOWN: Pixels = px(3.);
/// `.gt-dhost`.
pub const DIFF_MIN: Pixels = px(240.);
/// `.gt-sub`: the bar with a way back.
pub const SUB: Pixels = px(40.);
/// `.gt-f`: a file's row.
pub const FILE: Pixels = px(28.);

// ── The popovers (`.gt-pop`, `.gt-bi`, `.gt-st`) ──
/// `.ds-pop`'s widest (its lists fill it).
pub const POP: Pixels = T::POP_MAX_W;
/// `.ds-pop`'s padding, and a row's corner (`.gt-bi`).
pub const POP_PAD: Pixels = px(6.);
pub const POP_LIST: Pixels = px(420.);
/// `.gt-bi__k`: the icon's column.
pub const BRANCH_IC_W: Pixels = px(16.);
pub const BRANCH_ROW: Pixels = px(32.);
pub const STASH_ROW: Pixels = px(48.);
/// `.gt-bi__v .ic`.
pub const COUNT_IC: Pixels = px(11.);
/// `.gt-loading`.
pub const LOADING: Pixels = px(40.);
/// `.ds-card__ric` and its icon.
pub const REMOTE_IC_W: Pixels = px(18.);
pub const REMOTE_IC: Pixels = px(15.);
/// `.gt-rem .ds-card__row`.
pub const REMOTE_ROW: Pixels = px(72.);
/// `.gt-empty__s` (46ch of 12.5).
pub const EMPTY_MAX: Pixels = px(372.);

// ── The questions (ds.css) ──
/// Git's own words in a question: so high at most (eight lines of `.gt-words`).
pub const WORDS_MAX: Pixels = px(168.);
/// `.ds-opt`: an option tile.
pub const TILE_H: Pixels = px(56.);
/// The focus ring lies so far out (2 off, 2 wide).
pub const RING: Pixels = px(4.);
/// `.ds-area`'s padding is 12; the kit's text area adds 10 and 8 of its own inside.
pub const AREA_PX: Pixels = px(2.);
pub const AREA_PY: Pixels = px(4.);

// ── A diff (`.gd`, `.gt-dh`) ──
/// `--gd-row`, `--gd-head`.
pub const LINE: Pixels = px(20.);
pub const HUNK: Pixels = px(36.);
/// `.gd-selbar`.
pub const SELBAR: Pixels = px(48.);
/// `@container gtdh`: under these widths of the head its tools fold into "…", its layouts go, then the folder and
/// Discard's word, then Stage's.
pub const HEAD_FOLD: Pixels = px(800.);
pub const HEAD_SEG: Pixels = px(616.);
pub const HEAD_WORDS: Pixels = px(560.);
pub const HEAD_STAGE: Pixels = px(416.);
/// `.gt-root--panel .gt-top`: a narrow screen's bar.
pub const TOP: Pixels = px(40.);

// ── Changes (`.gt-two`, `.gt-r`, `.gt-commit`) ──
/// (The 6 of the handle between the halves stand to the left of the line: the right half begins where the web's does.)
pub const LIST: Pixels = px(400. - 6.);
/// `:has(> .gt-left--repos)`.
pub const LIST_REPOS: Pixels = px(480. - 6.);
/// `.gt-rh`, and its branch at most.
pub const REPO: Pixels = px(40.);
pub const REPO_BRANCH: Pixels = px(150.);
pub const REPO_COUNT: Pixels = px(20.);
/// `.gt-f__c .ic`.
pub const LETTER_IC: Pixels = px(13.);
/// `.ds-composer`: its padding (10 6 6 12), and its text's least height.
pub const BOX_PT: Pixels = px(10.);
pub const BOX_P: Pixels = px(6.);
pub const BOX_TEXT: Pixels = px(28.);
/// `@container` of the commit box: under it the reason stands on a line of its own.
pub const BOX_NARROW: Pixels = px(480.);

// ── The bar and the bands (`.gt-bar`, `.gt-branch`, `.gt-words`) ──
pub const BRANCH_MAX: Pixels = px(320.);
/// Git's own words under a failure stand under its words.
pub const WORDS_PL: Pixels = px(43.);
/// The list's width can be moved: it keeps this much, and so does what is beside it.
pub const LIST_MIN: Pixels = px(280.);

// ── A conflict (`.gt-side`, `.gt-l--a`, `.gt-ed__l--o`, `.gt-ed__l--m`, `.gt-ask`) ──
pub const SIDE_R: Pixels = px(2.);
/// How much of a side's colour lies under its lines, of the text's under what was there before, of the warning's under
/// git's markers.
pub const SIDE_TINT: f32 = 0.09;
pub const WAS_TINT: f32 = 0.08;
pub const MARK_TINT: f32 = 0.14;
/// `.gt-ask`, and the least width of a tile in it (`.gt-ask__o`).
pub const ASK: Pixels = px(640.);
pub const TILE_MIN: Pixels = px(240.);

// ── Comparison, history, blame (`.gt-cl__r`, `.gt-cmp`, `.gt-l--bl`, `.gt-bl`) ──
pub const PAST: Pixels = px(44.);
/// Under the head of a comparison's files (`.gt-sect` in `.gt-cmpl`).
pub const FILES_GAP: Pixels = px(6.);
pub const PAST_NARROW: Pixels = px(56.);
pub const END_W: Pixels = px(220.);
pub const END_H: Pixels = px(28.);
pub const BLAME_W: Pixels = px(420.);
pub const BLAME_W_NARROW: Pixels = px(104.);
pub const BLAME_WHO: Pixels = px(96.);

/// A small button's sides (`.ds-btn--sm`).
pub const BTN_PAD: Pixels = px(10.);
