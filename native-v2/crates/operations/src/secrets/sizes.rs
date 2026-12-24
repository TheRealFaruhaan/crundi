//! Sizes of this tab that are not tokens, read from the web's CSS (the rule
//! each is from is named).

use gpui::{px, Pixels};

/// A secret's line (secrets.css `.sec-row__m`: `min-height: 36px`).
pub const ROW_MIN_H: Pixels = px(36.);
/// Its value stands under its name (secrets.css `.sec-row > .ds-pre`: `margin-left: 26px`).
pub const VALUE_ML: Pixels = px(26.);
/// Under this width its age goes under its name (secrets.css `@container ds-view (max-width: 559px)`).
pub const NARROW: Pixels = px(560.);
/// What waits, over the other tabs (secrets.css `.sec-dock`: `width: 380px`, `max-height: calc(100dvh - 96px)`).
pub const DOCK_W: Pixels = px(380.);
pub const DOCK_CLEAR: Pixels = px(96.);
/// A request's command (chat-log.css `.cc-req .ds-pre__t`: `max-height: 140px`).
pub const COMMAND_MAX_H: Pixels = px(140.);
/// Its key stands on the head's first line (chat-log.css `.cc-req__h > .ic`: `margin-top: 3px`).
pub const KEY_MT: Pixels = px(3.);
/// The field beside Reject and Allow (chat-log.css `.cc-req__f > .ds-field`: `flex: 1 1 120px`).
pub const FIELD_MIN_W: Pixels = px(120.);
/// For how long (chat-log.css `.cc-sec-allow > .ds-field`: `flex: 0 0 164px`).
pub const ALLOW_W: Pixels = px(164.);
/// A PIN's six dots (chat-log.css `.cc-dots > span`: 8 by 8).
pub const PIN_DOT: Pixels = px(8.);
/// A hidden character: the browser's `-webkit-text-security: disc` at the value's size.
pub const DISC: Pixels = px(5.);
/// A hidden value's three lines (ds.css `.ds-area`: 12 in over and under, 12.5 at 1.6).
pub const VALUE_ROWS: usize = 3;
/// Round a text area's words. 4a: the kit's own 8 and 10 come on top of `w::textarea`'s 12; these leave 12 in all.
pub const AREA_PY: Pixels = px(4.);
pub const AREA_PX: Pixels = px(2.);
/// The eye in the corner of a hidden value (ds.css `.ds-areabox > .ds-ib`: 8 from the top and the side).
pub const EYE_IN: Pixels = px(8.);
/// The words of a value stop before its eye (ds.css `.ds-areabox > .ds-area`: `padding-right: 36px`, the kit's 10 taken off).
pub const EYE_PAD: Pixels = px(26.);
