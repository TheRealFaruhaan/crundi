//! The editor's own sizes that the theme has no name for, each read from the web's stylesheet
//! (tools/factory-flow/src/styles.css, "The editor"), named after its class.

use gpui::{px, Pixels};

/// .ff-left, .ff-right: the columns beside the canvas.
pub const LEFT: Pixels = px(208.);
pub const RIGHT: Pixels = px(380.);

/// .ff-addrow: its icon; what is off.
pub const ADD_ICON: Pixels = px(14.);
/// .ff-team__p: its name's start; .ff-team__err: the dot of a person with an error; the button under them.
pub const PERSON_LEFT: Pixels = px(24.);
pub const ERR_DOT: Pixels = px(6.);

/// .ff-f, .ff-chips, .ff-checks: the gap between a field's parts; .ff-hint--tight: back under the row before it.
pub const FIELD_GAP: Pixels = px(6.);
pub const TIGHT: Pixels = px(-12.);
/// .ff-hint: its line.
pub const HINT_LH: f32 = 1.5;
/// .ff-sect + .ff-sect.
pub const SECT_UP: Pixels = px(-8.);
/// .ff-ph__ic, .ff-brow's icon, the icon in a chip.
pub const HEAD_ICON: Pixels = px(15.);
pub const ROW_ICON: Pixels = px(13.);
pub const CHIP_ICON: Pixels = px(12.);
pub const CHIP_X: Pixels = px(11.);
/// .ff-pill-btn[aria-pressed=true]: how much of the accent its ground has.
pub const CHOSEN: f32 = 0.14;
/// .ff-log.
pub const LOG_MAX: Pixels = px(220.);
/// The bar folds its words under these widths (the web's bar steps): Open all's and Close all's, the issues', the rest.
pub const FOLD_ALL: Pixels = px(1240.);
pub const FOLD_ISSUES: Pixels = px(1040.);
pub const FOLD_WORDS: Pixels = px(860.);
/// The skills' menu under a box, and a menu of templates.
pub const SLASH_W: Pixels = px(260.);

/// The strip's zoom buttons (canvas/sizes.rs has the same step).
pub const ZOOM_BY: f32 = 1.2;
/// .ds-pill--dash: how much of the accent its edge has.
pub const DASH: f32 = 0.4;
/// .ff-choice-pill:disabled.
pub const STILL_OUT: f32 = 0.5;

/// What a text area's padding of 12 is short of, over the kit's own inside it (10 at the sides, 8 above and below).
pub const AREA_PAD: (Pixels, Pixels) = (px(2.), px(4.));
