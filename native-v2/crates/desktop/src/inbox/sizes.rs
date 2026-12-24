//! Sizes of this tab that are not tokens, read from the web's CSS (the rule
//! each is from is named).

use gpui::{px, Pixels};

/// A conversation's "…" (inbox.css `.ibx-item__more`: `right: 6px`, 24 wide, in the row's `padding-right: 36px`).
pub const MORE_R: Pixels = px(6.);
/// What the row's own right edge keeps free for it (that 36, less the row's 8).
pub const MORE_ROOM: Pixels = px(28.);
/// The count's line, there for a read one too (`.ibx-row__n`: `height: 18px`).
pub const COUNT_H: Pixels = px(18.);
/// A message (`.ibx-msg`: `max-width: 760px`).
pub const MSG_W: Pixels = px(760.);
/// Its head's first line, which the icon and the time stand on (`.ibx-mh__ic`, `.ibx-mh__at`: 20).
pub const HEAD_H: Pixels = px(20.);
/// The new one's dot (`.ibx-mh > .ds-dot`: `margin-top: 7px`).
pub const DOT_MT: Pixels = px(7.);
/// The head's buttons (`.ibx-mh > .ds-ib`: `margin: -2px 0`; after another `-4px` left and right).
pub const BTN_MY: Pixels = px(-2.);
pub const BTN_MX: Pixels = px(-4.);
/// Its words (`.ibx-text`: `margin-top: 6px`, 13 at 1.55, code 12).
pub const TEXT_MT: Pixels = px(6.);
pub const TEXT_LH: f32 = 1.55;
/// A picture is at most this much of the window high (`.ibx-img > img`: `max-height: 50vh`).
pub const PIC_MAX: f32 = 0.5;
/// ds.css `.ds-md`: 8 under a paragraph, a list and a block; code 4 in and radius 4; a table's words 12.5.
pub const CODE_R: Pixels = px(4.);
/// How far past its end the conversation is drawn ahead.
pub const OVERDRAW: Pixels = px(800.);
/// A press of an arrow key, as the browser scrolls.
pub const ARROW: Pixels = px(40.);
/// A message with a title and one line of words, over its gap: what one not drawn yet is taken for.
pub const MSG_H: Pixels = px(84.);
