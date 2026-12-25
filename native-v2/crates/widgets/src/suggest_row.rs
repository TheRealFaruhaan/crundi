//! A row of a suggestion list under the caret (the slash menu's `.cc-slash`
//! items): the name in mono, never wrapped, and a muted description that
//! elides; selected accent-dim, hovered bg-tertiary. Rows touch (no gap).

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

pub fn suggest_row(id: impl Into<ElementId>, name: impl Into<SharedString>, desc: impl Into<SharedString>, selected: bool, scale: f32) -> Stateful<Div> {
    let desc: SharedString = desc.into();
    div().id(id).flex().flex_none().items_center().gap(T::S_25).w_full().px(T::S_25).py(T::S_15).cursor_pointer().overflow_hidden()
        .when(selected, |d| d.bg(T::bg3()))
        .when(!selected, |d| d.hover(|d| d.bg(T::bg2())))
        .child(div().flex_none().whitespace_nowrap().font_family(T::MONO_DS).text_size(T::TX_META * scale)
            .text_color(if selected { T::t1() } else { T::t1() }).child(name.into()))
        .when(!desc.is_empty(), |d| d.child(div().flex_1().min_w_0().truncate().text_size(T::TX_SMALL * scale).text_color(T::t3()).child(desc)))
}
