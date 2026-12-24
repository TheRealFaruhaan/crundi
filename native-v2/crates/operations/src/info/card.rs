//! Small pieces the parts share.

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

/// Nothing there, in the card its rows would be in.
pub fn empty(e: impl IntoElement) -> AnyElement { div().flex().w_full().rounded(T::R_CARD).border_1().border_color(T::line()).child(e).into_any_element() }
/// A row's word at its right; `off`: what no longer holds.
pub fn end(t: String, off: bool) -> Div { div().when(!t.is_empty(), |d| d.flex_none().text_size(T::TX_META).line_height(relative(1.5)).whitespace_nowrap().text_color(if off { T::bad() } else { T::t2() }).child(t)) }
