//! DS › Connection dot (ds.css `.ds-conn`): a still dot (never the pulse)
//! and its word, a button that opens the connection popover. 28 high, at
//! least 28 wide, 8 in, 8 apart, radius 8, `t2`, 12. Hover `bg2`; pressed
//! and open `bg3`. Words: Connected (`ok`), Reconnecting (`warn`), Offline
//! (`bad`); the caller's tooltip says where ("Connected to <host>"). The
//! word goes where the top bar has no room for it (`word: false`).

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

/// The connection's state.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Conn { Connected, Reconnecting, Offline }

impl Conn {
    /// Its word and its dot's tone.
    pub fn words(self) -> (&'static str, &'static str) {
        match self { Conn::Connected => ("Connected", "ok"), Conn::Reconnecting => ("Reconnecting", "warn"), Conn::Offline => ("Offline", "bad") }
    }
}

/// The button; the caller adds the click, the tooltip and `looks::key_focus`.
pub fn conn_dot(id: impl Into<ElementId>, c: Conn, word: bool, open: bool) -> Stateful<Div> {
    let (w, tone) = c.words();
    div().id(id).relative().flex().flex_none().items_center().justify_center().gap(T::S_2).h(T::H_SM).min_w(T::H_SM).px(T::S_2)
        .rounded(T::R_CTL).text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap().cursor_pointer()
        .map(|d| if open { d.bg(T::bg3()) } else { d.hover(|s| s.bg(T::bg2())).active(|s| s.bg(T::bg3())) })
        .child(crate::status_dot(tone, false))
        .when(word, |d| d.child(w))
        .when(!word, |d| d.child(crate::find::label_mark(w)))
}
