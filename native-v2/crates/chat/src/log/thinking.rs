//! 2.15 and 8.2: thinking (the web's thinkingNode, chat-log.css `.cc-think`):
//! a 28 row, its chevron 13 `t3` (turned while open), "Thinking" 13 `t2`
//! and a spinner while it thinks; opened, its text along a `line` rule (12
//! in, 12.5 `t2`, at most 320 tall then scrolling). With no text (models
//! from Opus 4.7 on): the row alone, "Thinking" and the spinner while it
//! thinks, then "Thought for ~640 tokens" in `t3`, nothing to open. When a
//! block is open is the chat's (shared.rs: the web's thinkUser / thinkAuto
//! rules, crundi_core::think), the same in every log.

use super::LogView;
use crate::store::Row;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

pub fn row(v: &mut LogView, r: &Row, fs: f32, cx: &mut Context<LogView>) -> AnyElement {
    let e = &r.shown;
    let live = e.status == "streaming";
    let label = |t: SharedString, c: Hsla| div().text_size(T::TX * fs).line_height(relative(T::LH)).text_color(c).child(t);
    let spin = || crundi_widgets::spinner(T::SPIN);
    if e.text.is_empty() {
        let words: SharedString = if live { "Thinking".into() } else if e.detail.is_empty() { "Thought".into() } else { e.detail.clone().into() };
        return div().flex().items_center().gap(T::S_2).h(T::H_SM)
            .child(label(words, T::t3())).when(live, |d| d.child(spin()))
            .into_any_element();
    }
    let open = v.store.read(cx).log.think.open(&e.id);
    let id = e.id.clone();
    let store = v.store.clone();
    // (The web's .cl-think head: 28 high, 8 apart, a 13 chevron in t3 and a spinner while it thinks; w::disclosure is a 12 text link.)
    let head = div().id(SharedString::from(format!("thh-{}", e.id))).flex().items_center().gap(T::S_2).h(T::H_SM).cursor_pointer()
        .role(Role::Button).aria_label("Thinking").aria_expanded(open)
        .child(div().flex_none().text_color(T::t3()).child(w::part::ico(if open { Ico::ChevronDown } else { Ico::ChevronRight }, T::IC_ROW)))
        .child(label("Thinking".into(), T::t2()))
        .when(live, |d| d.child(spin()))
        .on_click(move |_, _, cx| super::shared::think_toggle(&store, &id, cx));
    let body = div().id(SharedString::from(format!("thb-{}", e.id))).mt(T::S_05).ml(T::S_1 + T::S_05).pl(T::S_3).border_l_1().border_color(T::line())
        .max_h(T::THINK_MAX_H).overflow_y_scroll()
        .text_size(T::TX_DESC * fs).line_height(relative(T::LH)).text_color(T::t2())
        .child(e.text.clone());
    div().flex().flex_col().min_w_0().child(head).when(open, |d| d.child(body)).into_any_element()
}
