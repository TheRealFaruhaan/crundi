//! The chat's own controls (claude-chat.js), each once, from tokens, so
//! every log, panel and sheet that shows one draws the same (F159):
//!
//! - `log_jump`: "Go to the newest message" (.cc-jump), round, its dot
//!   while something new arrived below.
//! - `log_copy`: the copy button by a code block or a message (.cc-copy),
//!   a tick once copied.
//! - `call_mark` and `call_head`: a tool call's or an agent's head row
//!   (.cc-tool-head, .cc-tgroup, .cc-agrow): the status mark, the mono
//!   name, the one-line summary, then what goes on the right (a chevron,
//!   "N tools", "transcript ›").
//! - `agent_list_row`: a row of the dock sheet's list of agents or commands.
//! - `dock_badge`: the floating dock's badges (.cc-agbadge): the icon, the
//!   mono count, a spinner while one runs, else a green dot.
//! - `pick_card`: a choice in a picker (the resume picker's .cr-item,
//!   .cr-new accented): the title, then whatever the caller adds under it.
//! - `suggest_caption` and `suggest_bubble`: the suggested next message
//!   (.cc-suggest): its caption and its dashed bubble.
//! - `id_link`: a short id that copies (the composer's session id, .cc-sid):
//!   mono, a dashed underline.
//!
//! `fs` is the pane's text scale (A- / A+).

use crate::{dot, icon, spinner};
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

/// "Go to the newest message": round, over the log's foot; `new` lights its
/// edge and puts the dot on it.
pub fn log_jump(id: impl Into<ElementId>, new: bool) -> Stateful<Div> {
    // `.cc-jump`: 32 round, `line_2`, `bg2`, `t1`, the floating shadow; its
    // arrow 14; something new below: a 6 accent dot at its top right.
    div().id(id).occlude().relative().size(T::LOG_JUMP).rounded_full().flex().items_center().justify_center().cursor_pointer()
        .bg(T::bg2()).border_1().border_color(T::line_2()).shadow(T::shadow_float()).text_color(T::t1())
        .hover(|d| d.bg(T::bg3()))
        .child(icon(IconName::ArrowDown, T::LOG_JUMP_ICON))
        .when(new, |d| d.child(div().absolute().top(px(1.)).right(px(1.)).size(px(6.)).rounded_full().bg(T::accent())))
}

/// The copy button (`.cc-copyhint`, `.cc-precopy`): 24 square, `line_2`,
/// `bg2`, the floating shadow, its icon 13 `t2`; a tick in `ok` once `done`.
pub fn log_copy(id: impl Into<ElementId>, done: bool) -> Stateful<Div> {
    div().id(id).occlude().w(T::LOG_COPY_W).h(T::LOG_COPY_H).flex().items_center().justify_center().cursor_pointer()
        .rounded(T::R_CTL).border_1().border_color(T::line_2()).bg(T::bg2()).shadow(T::shadow_float())
        .text_color(if done { T::ok() } else { T::t2() })
        .hover(move |d| { let d = d.bg(T::bg3()); if done { d } else { d.text_color(T::t1()) } })
        .child(icon(if done { IconName::Check } else { IconName::Copy }, T::LOG_COPY_ICON))
}

/// A call's status mark: the spinner while running, else a dot (red: failed).
pub fn call_mark(running: bool, failed: bool, fs: f32) -> AnyElement {
    if running { spinner(T::ICON_SM * fs).into_any_element() }
    else { div().flex_none().w(T::ICON_SM * fs).flex().justify_center().child(dot(if failed { T::red() } else { T::green() }).size(T::SP_6)).into_any_element() }
}

/// "Suggested, tap to send", over the bubble.
pub fn suggest_caption(fs: f32) -> Div {
    let _ = fs;
    div().mr(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child("Suggested, tap to send")
}

/// The suggestion's box (`.cc-sug`): 8 x 12 in, 32 at the right for its ×,
/// a `line` edge, radius 8, `bg2`, 13 `t1`; hover and press `bg3`. The
/// caller adds the words and its ×.
pub fn suggest_bubble(id: impl Into<ElementId>, fs: f32) -> Stateful<Div> {
    div().id(id).occlude().relative().max_w_full().pl(T::S_3).pr(T::S_8).py(T::S_2)
        .rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg2())
        .text_size(T::TX * fs).text_color(T::t1()).line_height(relative(T::LH)).cursor_pointer()
        .hover(|d| d.bg(T::bg3())).active(|d| d.bg(T::bg3()))
}

/// A short hash or id that does something on a press (a commit's hash
/// copies it, a parent's opens it): mono `t2`, its icon 4 beside it, `t1`
/// under the pointer, a key stop with `bg3` behind it when the keys are
/// on it. The caller adds the words and the icon.
pub fn mono_link(id: impl Into<ElementId>) -> Stateful<Div> {
    div().id(id).flex().flex_none().items_center().gap(T::S_1).cursor_pointer().text_color(T::t2()).font_family(T::MONO_DS).rounded(T::R_KEY).tab_index(0).focus_visible(|d| d.bg(T::bg3())).hover(|d| d.text_color(T::t1()))
}
