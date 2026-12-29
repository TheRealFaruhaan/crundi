//! 2.16 and 8.2: the rest of the log (the web's paint(), chat-log.css): your
//! message (`.cc-user`: right, `bg3`, radius 12 12 4 12, "Owner" or
//! "Crundi" over it when the owner or Crundi wrote it), errors and a failed
//! turn (`.cc-error`: the server's words on `bad_dim`), notices (12.5 `t3`,
//! centred), a turn's end ("12.4s · $0.0421", mono 12 `t3` between two
//! lines); no caret while a reply streams (D16: the text grows); and "Go to
//! the newest message" (`.cc-jump`: shown once the reader is a third of the
//! log up, at least 240 px; a dot when something arrived below).

use super::{text::{Look, CARET_H, CARET_W}, LogView};
use crate::store::Row;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::time::Duration;

/// The error box (an error, a failed turn's end): 8 x 12 in, radius 8, `bad` on `bad_dim`, 12.5.
pub fn error_box(fs: f32) -> Div {
    div().w_full().px(T::S_3).py(T::S_2).rounded(T::R_CTL).bg(T::bad_dim())
        .text_color(T::bad()).text_size(T::TX_DESC * fs).line_height(relative(T::LH))
}

/// The user's bubble; its links keep its colour (the web's `.cc-user-body a`).
/// A long one is folded to its first lines (long.rs).
pub fn bubble(v: &LogView, ix: usize, r: &Row, fs: f32, cx: &mut Context<LogView>) -> AnyElement {
    let inl = r.plain.clone().unwrap_or_default();
    let by = match r.shown.title.as_str() { "owner" => Some("Owner"), "system" => Some("Crundi"), _ => None };
    let look = Look { color: T::t1(), mono: false, bold: false, head: false, link: None };
    let text = r.parts.first().cloned().unwrap_or_default();
    // Measured with the runs' faces only (a selection or a hover changes no line).
    let runs = super::text::runs_hot(&inl, look, None, None);
    let words = super::long::fold(v, &r.id, Some(ix), text, Some(runs), v.text_make(ix, 0, r, &inl, look), fs, true, cx);
    let body = div().max_w(relative(0.85)).px(T::S_3).py(T::S_2)
        .rounded_tl(T::R_CARD).rounded_tr(T::R_CARD).rounded_bl(T::R_CARD).rounded_br(T::S_1)
        .bg(T::bg3())
        .text_size(T::TX * fs).line_height(relative(T::LH)).text_color(T::t1())
        .child(words);
    match by {
        Some(b) => div().flex().flex_col().items_end()
            .child(div().mr(T::S_1).mb(T::S_05).text_size(T::TX_META * fs).line_height(relative(T::LH)).text_color(T::t3()).child(b))
            .child(body).into_any_element(),
        None => div().flex().justify_end().child(body).into_any_element(),
    }
}

/// An error's box, a notice's line (centred, muted italics).
pub fn plain(v: &LogView, ix: usize, r: &Row, fs: f32) -> AnyElement {
    let inl = r.plain.clone().unwrap_or_default();
    let notice = r.shown.kind == "notice";
    let t = v.text(ix, 0, r, &inl, Look { color: if notice { T::t3() } else { T::bad() }, mono: false, bold: false, head: false, link: None });
    // (A notice wraps within the pane, each line centred, as the web's
    // .cc-notice: never one line wider than the pane, d25b0d2b.)
    if notice { div().w_full().min_w_0().text_center().text_size(T::TX_DESC * fs).line_height(relative(T::LH)).child(t).into_any_element() } else { error_box(fs).child(t).into_any_element() }
}

/// A turn's end: its time and cost between two lines (`.cc-result`); a
/// failed turn: the server's words in the error box ("This turn failed: …"),
/// never its bare subtype and never the time line.
pub fn result(r: &Row, fs: f32) -> AnyElement {
    let e = &r.shown;
    if e.error { return error_box(fs).child(if e.text.is_empty() { SharedString::from("Error") } else { r.text.clone() }).into_any_element(); }
    let line = || div().flex_1().h(px(1.)).bg(T::line());
    div().w_full().flex().items_center().gap(T::S_3).whitespace_nowrap()
        .font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
        .child(line()).child(e.detail.clone()).child(line())
        .into_any_element()
}

// ─── The streaming caret ───

/// The caret's blink: lit or not this half second, and the timer that
/// turns it (running only while a caret was drawn: nothing ticks otherwise).
#[derive(Default)]
pub struct Blink { pub on: bool, drawn: bool, task: Option<Task<()>> }

/// The caret under this row (the reply's last block while it streams): its
/// gap under the text and whether it is lit.
/// None: the web has no caret while a reply streams (D16, chat-log.css: the
/// text grows), so nothing blinks; kept so a caret could come back in one place.
pub fn caret_of(_v: &mut LogView, _r: &Row, _cx: &App) -> Option<(Pixels, bool)> { None }

/// The caret as a line of its own (under a code block or a table).
pub fn caret_line(c: (Pixels, bool), fs: f32) -> AnyElement {
    div().pt(c.0).h(c.0 + px(13. * fs * T::LH)).flex().items_center()
        .child(div().w(px(CARET_W)).h(px(CARET_H)).when(c.1, |d| d.bg(T::accent())))
        .into_any_element()
}

/// After a render: while a caret is drawn, it turns every half second (the
/// web's 1 s, two steps); with none drawn, the timer stops.
pub fn blink_after(v: &mut LogView, cx: &mut Context<LogView>) {
    let drawn = std::mem::take(&mut v.ui.blink.drawn);
    if !drawn { v.ui.blink.task = None; v.ui.blink.on = true; return; }
    if v.ui.blink.task.is_some() { return; }
    v.ui.blink.task = Some(cx.spawn(async move |this: WeakEntity<LogView>, cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(500)).await;
        let _ = this.update(cx, |v, cx| {
            v.ui.blink.task = None;
            v.ui.blink.on = !v.ui.blink.on;
            // (The caret is painted, not laid out: its rows keep their sizes;
            // under the streaming tail it is that view's alone: tail.rs.)
            if !super::tail::redraw(v, cx) { cx.notify(); }
        });
    }));
}

// ─── Following the end, and "Go to the newest message" ───

/// The jump button's state: the entries seen, and whether something
/// arrived below while the reader was up the log (its dot).
#[derive(Default)]
pub struct Jump { pub seen: usize, pub new: bool }

/// How far the log is from its end (px).
pub fn dist(v: &LogView) -> f32 {
    let max = f32::from(v.list.max_offset_for_scrollbar().y);
    let off = -f32::from(v.list.scroll_px_offset_for_scrollbar().y);
    (max - off).max(0.)
}

/// The button shows beyond max(240, a third of the log's height).
pub fn shown(dist: f32, view_h: f32) -> bool { dist > (view_h / 3.).max(240.) }

/// The store changed: a new entry while the reader is up the log (more
/// than 60 px from the end) lights the dot (the web's noteBelow).
pub fn arrived(v: &mut LogView, cx: &App) {
    let n = v.store.read(cx).conv.entries.len();
    if n > v.ui.jump.seen && !v.list.is_following_tail() && dist(v) > 60. { v.ui.jump.new = true; }
    v.ui.jump.seen = n;
}

/// Back to the end, following it again.
pub fn go_newest(v: &mut LogView, cx: &mut Context<LogView>) {
    v.ui.jump.new = false;
    v.list.set_follow_mode(FollowMode::Tail);
    cx.notify();
}

/// The button, over the log's bottom centre (None: near the end).
pub fn jump(v: &mut LogView, cx: &mut Context<LogView>) -> Option<AnyElement> {
    let d = dist(v);
    if d < 60. { v.ui.jump.new = false; }
    if !shown(d, f32::from(v.list.viewport_bounds().size.height)) { return None; }
    let new = v.ui.jump.new;
    // `.cc-jump`: 12 from the log's right, 12 above the band over its foot.
    Some(div().absolute().bottom(T::S_3 + super::band::room(v)).right(T::S_3)
        .child(w::log_jump("log-jump", new)
            .tooltip(w::tooltip("Go to the newest message"))
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(cx.listener(|v, _, _, cx| go_newest(v, cx))))
        .into_any_element())
}

#[cfg(test)]
mod tests {
    #[::core::prelude::v1::test]
    fn the_jump_button_shows_past_a_third() {
        assert!(!super::shown(240., 600.));
        assert!(super::shown(241., 600.));
        assert!(!super::shown(300., 1200.));
        assert!(super::shown(401., 1200.));
    }
}
