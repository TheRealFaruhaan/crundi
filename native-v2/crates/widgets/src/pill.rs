//! DS › Pill, Select pill, Plan pill and Status dot (`.ds-pill`,
//! `.ds-pill--select`, `.ds-pill--plan`, `.ds-dot`):
//!
//! - a pill: 24 high, radius 6, 12 text, `bg3`, `t2`;
//! - a select pill: a `line_2` edge on `bg2`, `t1` 12/500, a 12 chevron in `t3`;
//! - a plan pill: a 6 dot before the words (planning `cru_listen`, proposed
//!   `warn`, executing `ok`, rejected `t3`);
//! - a status dot: 6 across, ok / warn / bad / idle `t3`, parked a hollow
//!   ring; `live`: it breathes to .35 over 1.6 s, capped at T::ANIM_FPS and
//!   only while drawn (rule 6).

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::time::Duration;

/// The pill's frame (add its words or marks as children).
pub fn pill_box(id: impl Into<ElementId>) -> Stateful<Div> {
    div().id(id).flex().flex_none().items_center().gap(T::S_1).h(T::H_PILL).px(T::S_2).rounded(T::R_ITEM)
        .bg(T::bg3()).text_color(T::t2()).text_size(T::TX_META).whitespace_nowrap()
}

/// A pill of words.
pub fn pill(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Stateful<Div> { pill_box(id).child(label.into()) }

/// A select pill (the chat head's model, a filter's choice): its icon, the
/// choice and a chevron; hover and open `bg3`.
pub fn select_pill(id: impl Into<ElementId>, icon: Option<IconName>, label: impl Into<SharedString>, open: bool) -> Stateful<Div> {
    div().id(id).flex().flex_none().items_center().gap(px(6.)).h(T::H_PILL).px(T::S_2).rounded(T::R_ITEM).cursor_pointer()
        .border_1().border_color(T::line_2()).bg(if open { T::bg3() } else { T::bg2() }).text_color(T::t1())
        .text_size(T::TX_META).font_weight(T::W_500).whitespace_nowrap()
        .hover(|d| d.bg(T::bg3()))
        .when_some(icon, |d, i| d.child(div().flex().text_color(T::t2()).child(crate::icon_of(i, T::IC_ROW))))
        .child(label.into())
        .child(div().flex().text_color(T::t3()).child(crate::icon_of(IconName::ChevronDown, T::IC_CHEV)))
}

/// A plan's state as a pill (`.ds-pill--plan`): "planning", "proposed",
/// "executing", "rejected", its dot `cru_listen`, `warn`, `ok`, `t3`.
/// Planning (Claude working one out) is a plain pill, not a control; a plan
/// to read is a button that opens it: hover `t1`, pressed `bg2` and `t1`.
pub fn plan_pill(id: impl Into<ElementId>, state: &str, label: impl Into<SharedString>) -> Stateful<Div> {
    let c = match state { "planning" => T::cru_listen(), "proposed" => T::warn(), "executing" => T::ok(), _ => T::t3() };
    pill_box(id).gap(px(6.))
        .when(state != "planning", |d| d.cursor_pointer().hover(|d| d.text_color(T::t1())).active(|d| d.bg(T::bg2()).text_color(T::t1())))
        .child(div().flex_none().size(T::DOT_DS).rounded_full().bg(c))
        .child(label.into())
}

/// A status dot by tone ("ok", "warn", "bad", "idle", "parked"); `live`
/// breathes while it is drawn.
pub fn status_dot(tone: &str, live: bool) -> AnyElement {
    let d = div().flex_none().size(T::DOT_DS).rounded_full();
    let d = match tone {
        "ok" => d.bg(T::ok()),
        "warn" => d.bg(T::warn()),
        "bad" => d.bg(T::bad()),
        "parked" => d.border(px(1.5)).border_color(T::t3()),
        _ => d.bg(T::t3()),
    };
    if !live { return d.into_any_element(); }
    d.with_animation(("dot-live", tone.len()), Animation::new(Duration::from_millis(T::LIVE_MS)).repeat().with_max_fps(T::ANIM_FPS),
        // 1 → .35 → 1, eased.
        |d, t| { let k = (1.0 - (std::f32::consts::TAU * t).cos()) / 2.0; d.opacity(1.0 - 0.65 * k) }).into_any_element()
}

/// DS › Count badge: 16 high, the `t1` fill, `bg0` mono 10/500; "" draws nothing.
pub fn count(text: impl Into<SharedString>) -> Div {
    let t: SharedString = text.into();
    div().flex_none().when(t.is_empty(), |d| d.invisible()).min_w(T::COUNT).h(T::COUNT).px(T::S_1).rounded(T::R_PILL)
        .bg(T::t1()).text_color(T::bg0()).text_size(T::TX_COUNT).font_weight(T::W_500).font_family(T::MONO_DS)
        .flex().items_center().justify_center().child(t)
}

/// `.ds-tag` that goes somewhere (Docker's "used by" chips: a container, a
/// published address): the tag's edge and its mono 11/500 `t2` as a row
/// `h` high and at most `max` wide, its icon 4 from the words; `go`, pressed
/// as a link (hover and press `bg3` and `t1`, the accent edge under the
/// keys). The caller adds the words, the icon and the press.
pub fn tag_link(id: impl Into<ElementId>, h: Pixels, max: Pixels, go: bool) -> Stateful<Div> {
    div().id(id).flex().items_center().gap(T::S_1).h(h).max_w(max).px(T::S_1).rounded(T::R_KEY).border_1().border_color(T::line_2()).overflow_hidden()
        .text_color(T::t2()).text_size(T::TX_SMALL).font_weight(T::W_500).font_family(T::MONO_DS).line_height(relative(1.))
        .when(go, |d| d.cursor_pointer().tab_index(0).hover(|d| d.bg(T::bg3()).text_color(T::t1())).active(|d| d.bg(T::bg3())).focus_visible(|d| d.border_color(T::accent())))
}

/// DS › Tag: 2 × 4 padding, a `line_2` edge, radius 4, `t2`, mono 11/500.
/// `tone` colours its words alone ("ok", "warn", "bad"; anything else `t2`).
pub fn ds_tag(text: impl Into<SharedString>, tone: &str) -> Div {
    let fg = match tone { "ok" | "running" => T::ok(), "warn" => T::warn(), "bad" | "error" => T::bad(), _ => T::t2() };
    div().flex_none().px(T::S_1).py(T::S_05).rounded(T::R_KEY).border_1().border_color(T::line_2())
        .text_color(fg).text_size(T::TX_SMALL).font_weight(T::W_500).font_family(T::MONO_DS).line_height(relative(1.))
        .child(text.into())
}
