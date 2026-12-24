//! A block above the message box holding text that waits (DS › Composer,
//! `.cc-queue`): 8 by 12, radius 8, `bg2`; a head 12/1.5 `t3` with its
//! label 500 ("Sending · not read yet"), the text 12.5/1.5 `t2` (at most
//! four lines, "…" at the cut) and a hint 12 `t3`. `held`: lines still in
//! this client (the label `t1`); else handed over or held by the server (the
//! label `t2`). `clickable`: it can be taken back (the pointer, and `bg3` on
//! hover). `scale`: the pane's text scale.

use crate::tip;
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

pub struct Drawer { pub held: bool, pub label: SharedString, pub note: SharedString, pub body: SharedString, pub hint: SharedString, pub tip: SharedString, pub clickable: bool }

pub fn queue_drawer(id: impl Into<ElementId>, d: Drawer, scale: f32) -> Stateful<Div> {
    let label_c = if d.held { T::t1() } else { T::t2() };
    let el = div().id(id).flex().flex_col().w_full().min_w_0().px(T::S_3).py(T::S_2).rounded(T::R_CTL).bg(T::bg2())
        .when(d.clickable, |x| x.cursor_pointer().hover(|x| x.bg(T::bg3())))
        .child(div().flex().flex_wrap().items_baseline().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3())
            .child(div().flex_none().font_weight(T::W_500).text_color(label_c).child(d.label))
            .when(!d.note.is_empty(), |x| x.child(div().min_w_0().child(format!("\u{a0}\u{b7} {}", d.note)))))
        .child(div().mt(T::S_1).text_size(T::TX_DESC * scale).line_height(relative(1.5)).text_color(T::t2()).line_clamp(4).text_ellipsis().child(d.body))
        .when(!d.hint.is_empty(), |x| x.child(div().mt(T::S_1).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child(d.hint)));
    tip(el, d.tip)
}
