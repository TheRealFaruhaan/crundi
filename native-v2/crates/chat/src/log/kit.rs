//! The log's card parts (the web's `.cc-card`, chat-log.css), shared by the
//! permission, PC command and homepool cards: the frame (`bg2`, a `line`
//! edge, radius 12, 12 in), its kicker, title, words, meta line, output box
//! and buttons row, and the answered card's one line (`.cc-ansline`). Every
//! size is a token; `fs` is the chat's text size.

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

/// The card's frame.
pub fn card() -> Div {
    div().flex().flex_col().w_full().min_w_0().p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line()).bg(T::bg2()).text_color(T::t1())
}

/// The kicker over a card's title (`.cc-card__kicker`): 12 `t3`, 8 apart.
pub fn kicker() -> Div {
    div().flex().items_center().gap(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
}

/// The title (`.cc-card__title`): the chat's text, 500, `t1`.
pub fn title(text: impl Into<SharedString>, fs: f32) -> Div {
    div().text_size(T::TX * fs).font_weight(T::W_500).line_height(relative(T::LH)).text_color(T::t1()).child(text.into())
}

/// The words under it (`.cc-card__desc`): 12.5 `t2`, 4 above.
pub fn desc(text: impl Into<SharedString>, fs: f32) -> Div {
    div().mt(T::S_1).text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2()).child(text.into())
}

/// The meta line (`.cc-card__meta`): 12 `t3`, 4 above.
pub fn meta(text: impl Into<SharedString>) -> Div {
    div().mt(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(text.into())
}

/// The output box (`.cc-card__pre`): 8 above, 8 × 12 in, radius 8, `bg0`,
/// mono 12 `t2`, at most twelve lines (or `max`), scrolling.
pub fn pre(id: impl Into<ElementId>, text: impl Into<SharedString>, fs: f32, max: Option<Pixels>) -> Stateful<Div> {
    let lines = T::TX_META * fs * T::LH * T::CARD_PRE_LINES + T::S_4;
    div().id(id).mt(T::S_2).w_full().min_w_0().px(T::S_3).py(T::S_2).rounded(T::R_CTL).bg(T::bg0())
        .max_h(max.unwrap_or(lines)).overflow_y_scroll()
        .font_family(T::MONO_DS).text_size(T::TX_META * fs).line_height(relative(T::LH)).text_color(T::t2())
        .child(text.into())
}

/// The buttons' row (`.cc-card__acts`): 12 above, 8 apart, wrapping. A
/// press in it stays there (the log's own press would start a selection).
pub fn acts() -> Div {
    div().flex().flex_wrap().items_center().gap(T::S_2).mt(T::S_3).on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
}

/// An answered card's line (`.cc-ansline`): what (`t2`), the answer (`t1`),
/// then " by Cru" and any note in `t3`; 12.5.
pub fn ansline(what: &str, answer: &str, by_cru: bool, note: &str, fs: f32) -> AnyElement {
    let mut runs: Vec<(String, Hsla)> = vec![(format!("{what} "), T::t2()), (answer.to_string(), T::t1())];
    if by_cru { runs.push((" by Cru".into(), T::t3())); }
    if !note.is_empty() { runs.push((format!(" \u{b7} {note}"), T::t3())); }
    let text: String = runs.iter().map(|r| r.0.as_str()).collect();
    let mut at = 0;
    let hl: Vec<(std::ops::Range<usize>, HighlightStyle)> = runs.iter().map(|(t, c)| { let r = at..at + t.len(); at = r.end; (r, HighlightStyle { color: Some(*c), ..Default::default() }) }).collect();
    div().w_full().text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2())
        .child(StyledText::new(text).with_highlights(hl)).into_any_element()
}

/// The error box inside a card (`.cc-error`), 8 above.
pub fn error(text: impl Into<SharedString>, fs: f32) -> Div {
    super::prose::error_box(fs).mt(T::S_2).child(text.into())
}

/// Shown only `when`.
pub fn opt<E: IntoElement>(d: Div, when: bool, f: impl FnOnce() -> E) -> Div { d.when(when, |d| d.child(f())) }
