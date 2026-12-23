//! The segmented control's two parts (DS › Segmented control, `.ds-seg`):
//! the track (`bg0`, a `line` edge, radius 8, 2 in, 2 apart) and an item (24
//! high, 10 across, radius 6, 12 `t2`; hover `t1`; on `bg3` and `t1`). Every
//! segmented look is drawn from these: `segmented`, `segmented_icons`,
//! `icon_switch`, and the retired `seg_tabs` and `option_buttons`.

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

pub(crate) fn track() -> Div {
    div().flex().flex_none().items_center().p(T::S_05).gap(T::S_05).rounded(T::R_CTL).bg(T::bg0()).border_1().border_color(T::line())
}

/// The item's look alone (no click).
pub(crate) fn look(d: Stateful<Div>, on: bool) -> Stateful<Div> {
    d.flex().flex_none().items_center().justify_center().gap(T::S_1).h(T::H_PILL).px(T::SP_10).rounded(T::R_ITEM)
        .text_size(T::TX_META).whitespace_nowrap()
        .text_color(if on { T::t1() } else { T::t2() })
        .when(on, |d| d.bg(T::bg3()))
        .when(!on, |d| d.hover(|d| d.text_color(T::t1())))
}

/// An item `i` of `n` that calls `pick(i)` when pressed.
pub(crate) fn item<P: Fn(&usize, &mut Window, &mut App) + 'static + ?Sized>(id: impl Into<ElementId>, on: bool, pick: Rc<P>, i: usize, _n: usize) -> Stateful<Div> {
    look(div().id(id), on).cursor_pointer().on_click(move |_, w, cx| pick(&i, w, cx))
}
