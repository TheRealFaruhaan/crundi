//! The Mindmap's sizes, from the web's stylesheet
//! (`src/design-system/mindmap.css`) and its script's own numbers. On the
//! map they are plain numbers: zoom scales them.

use gpui::{px, Pixels};

// ─── The map ───
/// From one level to the next, and an idea's width.
pub const COL: f32 = 235.;
pub const NODE: f32 = 180.;
/// Around the map, and between two ideas one above the other.
pub const PAD: f32 = 24.;
pub const GAP: f32 = 14.;
/// An idea's height before anything is known of it.
pub const MIN_H: f32 = 40.;
/// An idea opened up near the top stays this far from it.
pub const TOP: f32 = 4.;
/// An idea's edge, its padding, its radius.
pub const EDGE: f32 = 1.;
pub const IN_X: f32 = 12.;
pub const IN_Y: f32 = 8.;
pub const R: f32 = 8.;
/// Its words: three lines at rest, seven while they are edited.
pub const TEXT: f32 = 13.;
pub const LH: f32 = 1.45;
pub const LINES: usize = 3;
pub const EDIT_LINES: usize = 7;
/// A tag: mono 11, 2 by 4 in, its icon 12 and 3 to its words; 4 between two
/// tags, their rows, and above them.
pub const TAG_TEXT: f32 = 11.;
pub const TAG_X: f32 = 4.;
pub const TAG_Y: f32 = 2.;
pub const TAG_IC: f32 = 12.;
pub const TAG_GAP: f32 = 3.;
pub const TAG_R: f32 = 4.;
pub const TAG_SP: f32 = 4.;
/// The round fold on an idea's right edge.
pub const FOLD: f32 = 18.;
pub const FOLD_IC: f32 = 10.;
pub const FOLD_TEXT: f32 = 10.5;
pub const FOLD_X: f32 = 4.;
/// The outline of the chosen idea: how thick, how far out.
pub const RING: f32 = 2.;
pub const RING_OUT: f32 = 1.;
/// The "add idea" box.
pub const ADD_H: f32 = 24.;
pub const ADD_X: f32 = 8.;
pub const ADD_IC: f32 = 12.;
pub const ADD_GAP: f32 = 4.;
pub const ADD_TEXT: f32 = 12.;
/// The gap a dragged idea would fill, at least.
pub const DROP_H: f32 = 30.;
/// What a second Delete would do, over the idea.
pub const MSG_UP: f32 = 8.;
pub const MSG_X: f32 = 8.;
pub const MSG_Y: f32 = 2.;
pub const MSG_TEXT: f32 = 12.;
/// The foot of the box an idea is typed in.
pub const FOOT_TEXT: f32 = 11.;
/// The lines, and the dashes of those to an "add idea" box.
pub const LINE: f32 = 1.;
pub const DASH: f32 = 4.;

/// Not one that matches; in the hand; on its way to the server; "add idea".
pub const O_DIM: f32 = 0.4;
pub const O_LIFTED: f32 = 0.4;
pub const O_SENDING: f32 = 0.6;
pub const O_ADD: f32 = 0.7;
/// The clone in the hand.
pub const O_CLONE: f32 = 0.92;

// ─── Zoom and scroll ───
pub const ZOOM_MIN: f32 = 0.15;
pub const ZOOM_MAX: f32 = 3.;
pub const ZOOM_STEP: f32 = 1.2;
/// A big map opens at this size or more, so that it reads.
pub const ZOOM_READS: f32 = 0.7;
/// What the first view and Fit leave of the map's place.
pub const FIT_IN: f32 = 16.;
/// How near the edge an idea brought into view may stand.
pub const NEAR: f32 = 70.;

// ─── The bar ───
/// Under these widths of the view: the hidden count goes to a line of its
/// own; Show finished, Media, the zoom and the shortcuts fold into "…"; the
/// details open over the map; the projects are an icon.
pub const HIDDEN_IN_BAR: Pixels = px(1000.);
pub const WIDE: Pixels = px(760.);
pub const SIDE_FROM: Pixels = px(600.);
pub const PROJECTS_WORDS: Pixels = px(560.);
/// The line under the bar.
pub const PROJECTS_X: Pixels = px(10.);
pub const NOTE_H: Pixels = px(36.);
/// The zoom at the map's corner, in a narrow view: three buttons one over
/// the other, in an edge.
pub const CORNER_W: Pixels = px(30.);
pub const CORNER_H: Pixels = px(86.);
/// "Show finished".
pub const FIN_TEXT: Pixels = px(12.5);

// ─── The details ───
pub const SIDE: Pixels = px(320.);
pub const SIDE_TEXT: Pixels = px(14.);
pub const LINK_TEXT: Pixels = px(12.5);
pub const LINK_LH: f32 = 1.45;
/// The bullets of its notes.
pub const NOTE_IN: Pixels = px(16.);
pub const NOTE_DOT: Pixels = px(4.);
pub const NOTE_DOT_TOP: Pixels = px(8.);
/// The kit's smallest size: its text boxes then add 4 at the sides and
/// nothing above (more in the others, on top of what we give).
pub const KIT: gpui_component::Size = gpui_component::Size::XSmall;
/// A box of words while it is edited, at least.
pub const AREA_MIN: Pixels = px(72.);
/// The icon of a row of things to do.
pub const ROW_IC: Pixels = px(16.);

// ─── Move, Link and the shortcuts ───
/// The tree of a picker: half the window, and this at most.
pub const PICK_TREE: f32 = 420.;
/// The keys' column.
pub const KEYS_W: Pixels = px(200.);
pub const KEY_GAP: Pixels = px(2.);
pub const KEY_WORD: Pixels = px(1.);
pub const MORE_TOP: Pixels = px(3.);
/// A shortcut's picture: how far in it stands, its columns, rows and boxes.
pub const DIA_LEFT: Pixels = px(212.);
pub const DIA_COL: f32 = 92.;
pub const DIA_ROW: f32 = 30.;
pub const DIA_W: f32 = 74.;
pub const DIA_H: f32 = 20.;
pub const DIA_PAD: f32 = 6.;
pub const DIA_LINE: f32 = 1.5;
pub const DIA_TEXT: Pixels = px(9.5);
