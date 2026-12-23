//! A pill that turns a filter on and off (the web's .mm-proj-chip, the Mind
//! map's project bar): its green dot and name; off: faded, struck through,
//! no dot; `reset` (Show all): dashed, no fill. Added by Planning (4.3).

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

pub fn filter_chip(id: impl Into<ElementId>, label: impl Into<SharedString>, off: bool, reset: bool) -> Stateful<Div> {
    // Retired: DS › Pill (on: `t1` with the `ok` dot; off: `t3`, struck
    // through; reset: the select pill's edge on `bg2`).
    crate::pill_box(id).gap(px(6.)).cursor_pointer().hover(|d| d.text_color(T::t1()))
        .when(reset, |d| d.bg(T::bg2()).border_1().border_color(T::line_2()))
        .when(off, |d| d.text_color(T::t3()).line_through())
        .when(!off && !reset, |d| d.text_color(T::t1()).child(crate::status_dot("ok", false)))
        .child(label.into())
}
