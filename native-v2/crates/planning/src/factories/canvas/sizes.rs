//! The canvas's own sizes that the theme has no name for, each read from the web's stylesheet
//! (tools/factory-flow/src/styles.css, "The canvas"), named after its class. A size in the factory's units (they grow
//! with the zoom) is an f32; one on the screen is `Pixels`.

use gpui::{px, Pixels};

// ─── A card (.ff-node) ───
pub const CARD_R: f32 = 10.0;
pub const CARD_MIN_W: f32 = 128.0;
pub const CARD_MAX_W: f32 = 200.0;
/// .ff-mgr, .ff-dir: how wide, and at least how high.
pub const MGR_MAX_W: f32 = 240.0;
pub const DIR_MAX_W: f32 = 260.0;
pub const CARD_MIN_H: f32 = 44.0;
pub const MGR_MIN_H: f32 = 52.0;
pub const DIR_MIN_H: f32 = 56.0;
/// .ff-small: a decision, a join, the start.
pub const SMALL_MIN_H: f32 = 32.0;
pub const SMALL_R: f32 = 8.0;
/// Its padding (12 at the sides; 6, or 4 when small, above and below) and the gap after its icon.
pub const PAD_X: f32 = 12.0;
pub const PAD_Y: f32 = 6.0;
pub const PAD_Y_SMALL: f32 = 4.0;
pub const GAP: f32 = 8.0;
/// Room for the state's dot at the right, and for its clock.
pub const PAD_DOT: f32 = 24.0;
pub const PAD_CLOCK: f32 = 64.0;
pub const ICON: f32 = 14.0;
pub const ICON_SMALL: f32 = 12.0;
/// .ff-node-kind, -title, -sub: size and line.
pub const KIND: (f32, f32) = (11.0, 14.0);
pub const TITLE: (f32, f32) = (12.5, 18.0);
pub const SUB: (f32, f32) = (11.0, 15.0);
pub const TICK: f32 = 13.0;
pub const TICK_GAP: f32 = 4.0;
/// .ds-tag: 2 above and below, 4 at the sides, its edge.
pub const TAG_PAD: (f32, f32) = (4.0, 2.0);
/// .ff-state: from the top and the right; the clock's line.
pub const STATE_AT: (f32, f32) = (8.0, 6.0);
pub const STATE_GAP: f32 = 2.0;
pub const CLOCK: (f32, f32) = (11.0, 14.0);
pub const DOT: f32 = 6.0;
/// The dot's pulse, in pictures a second.
pub const DOT_FPS: f32 = 24.0;
/// .ff-warnmark.
pub const WARN_ICON: f32 = 12.0;
pub const WARN_OUT: f32 = 7.0;
/// .ff-icard: the first error beside its card.
pub const ISSUE_GAP: f32 = 8.0;
pub const ISSUE_W: f32 = 148.0;
pub const ISSUE_PAD: (f32, f32) = (8.0, 6.0);
pub const ISSUE_ICON: f32 = 13.0;
pub const ISSUE_TEXT: (f32, f32) = (12.0, 16.0);
/// Selected: a 1 gap in the ground's colour and a 2 ring; the ring's outer edge.
pub const RING_GAP: f32 = 1.0;
pub const RING: f32 = 2.0;
/// .ff-idle, .ff-node.retired, .ff-c-dim, .ff-edge.dim.
pub const O_IDLE: f32 = 0.55;
pub const O_RETIRED: f32 = 0.6;
pub const O_DIM: f32 = 0.35;

// ─── Ports (.react-flow__handle, .ff-portlabel) ───
pub const PORT: f32 = 8.0;
pub const PORT_EDGE: f32 = 1.5;
pub const PORT_WORDS: (f32, f32) = (11.0, 14.0);
pub const PORT_WORDS_Y: f32 = 9.0;
pub const PORT_WORDS_X: f32 = 12.0;
/// A person's note ports, at the left: where notes arrive and where one starts, down its height.
pub const NOTE_IN: f32 = 0.30;
pub const NOTE_OUT: f32 = 0.72;
/// How near a press takes a port or a line, on the screen; how near a line let go lands on a step, in the factory's
/// units (connectionRadius).
pub const PORT_NEAR: f32 = 8.0;
pub const LINE_NEAR: f32 = 6.0;
pub const DROP_NEAR: f32 = 30.0;

// ─── Frames (.ff-frame, .ff-dept) ───
pub const FRAME_EDGE: f32 = 1.5;
pub const FRAME_R: f32 = 16.0;
pub const HEAD_AT: (f32, f32) = (16.0, 12.0);
pub const HEAD_RIGHT: f32 = 48.0;
pub const HEAD_TITLE: (f32, f32) = (13.0, 18.0);
pub const HEAD_SUB: (f32, f32) = (12.0, 16.0);
pub const HEAD_ICON: f32 = 13.0;
pub const HEAD_GAP: f32 = 6.0;
pub const TOGGLE: f32 = 24.0;
pub const TOGGLE_AT: f32 = 8.0;
pub const TOGGLE_R: f32 = 6.0;
/// A closed department: its right padding, the gap between its rows, a branch's chip.
pub const DEPT_RIGHT: f32 = 64.0;
pub const DEPT_GAP: f32 = 8.0;
pub const CHIP_H: f32 = 24.0;
pub const CHIP_R: f32 = 6.0;
pub const CHIP_PAD: f32 = 8.0;
pub const CHIP_GAP: f32 = 4.0;
pub const DEPT_FINISH: f32 = 16.0;

// ─── Lines (.ff-edge, .ff-elabel) ───
pub const LINE_W: f32 = 1.5;
pub const LINE_W_SEL: f32 = 2.0;
pub const CORNER: f32 = 6.0;
pub const DASH_NOTE: (f32, f32) = (5.0, 4.0);
pub const DASH_JOB: (f32, f32) = (6.0, 5.0);
/// The arrow's head: `M0 1 L9 5 L0 9 z` in a box of 10 drawn 8 wide, its tip at 9.
pub const ARROW: f32 = 0.8;
pub const WORDS_PAD: f32 = 6.0;
pub const WORDS_R: f32 = 6.0;
pub const WORDS: f32 = 11.0;
pub const WORDS_GAP: f32 = 4.0;

// ─── The ground, the zoom, the view ───
/// The dots stand 16 apart on the screen at every zoom.
pub const DOTS: f32 = 16.0;
pub const ZOOM_MIN: f32 = 0.15;
pub const ZOOM_MAX: f32 = 2.0;
/// A press on the strip's buttons (React Flow's zoomIn).
pub const ZOOM_BY: f32 = 1.2;
/// A problem gone to: at least this near, its step's top this far over the middle (Editor.jsx pickIssue).
pub const GO_TO_ZOOM: f32 = 0.9;
pub const GO_TO_DOWN: f32 = 40.0;
/// Words lower than this on the screen are left out.
pub const WORDS_MIN: f32 = 4.0;
/// Under this width the legend and the Out now card are folded and there is no minimap (canvas.jsx NARROW).
pub const NARROW: f32 = 900.0;
/// What a fit keeps clear: the legend and the minimap at both sides, above and below, the Out now card.
pub const FIT_SIDE: f32 = 216.0;
pub const FIT_Y: f32 = 24.0;
pub const FIT_OUT: f32 = 190.0;
/// A narrow canvas: a tenth of it, shared by both sides (React Flow's padding 0.1).
pub const FIT_SHARE: f32 = 0.1;
/// Following the work: how much is kept clear, and never nearer than this.
pub const FOLLOW_SHARE: f32 = 0.45;
pub const FOLLOW_ZOOM: f32 = 0.95;

// ─── What lies over it ───
pub const OVER_IN: Pixels = px(12.0);
pub const LEGEND_LINE: Pixels = px(24.0);
pub const LEGEND_FRAME_H: Pixels = px(14.0);
pub const ZOOM_NUM_W: Pixels = px(40.0);
pub const OUT_W: Pixels = px(420.0);
pub const OUT_BOTTOM: Pixels = px(52.0);
pub const OUT_ROW: Pixels = px(22.0);
/// React Flow's minimap.
pub const MAP_W: f32 = 200.0;
pub const MAP_H: f32 = 150.0;
pub const MAP_IN: Pixels = px(15.0);
/// A notch of the wheel over it is this power of two (0.002 of its 100 pixels).
pub const MAP_WHEEL: f32 = 0.2;
