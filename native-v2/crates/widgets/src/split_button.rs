//! DS › Split button (`.ds-split`): the primary look in two halves, the
//! main action 28 square with its 14 icon and a 22 chevron (12) beside it
//! behind a `rgba(0,0,0,.15)` line; each half white on hover, the chevron
//! white while its menu is open; radius 8 outside. Send and Stop are drawn
//! by it in delivery 2. `more` opens what the chevron offers (the one menu,
//! under the button: w::open_menu with Placement::Below).

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

/// The two halves; the main one calls `main`, the chevron `more(bounds)`
/// with the whole button's bounds (for the menu under it).
#[allow(clippy::too_many_arguments)]
pub fn split_button(
    id: &'static str,
    icon: IconName,
    tip: impl Into<SharedString>,
    open: bool,
    off: bool,
    main: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    more: impl Fn(Bounds<Pixels>, &ClickEvent, &mut Window, &mut App) + 'static,
    window: &mut Window,
    cx: &mut App,
) -> impl IntoElement {
    let anchor = crate::Anchor::of((id, 1usize), window, cx);
    let a = anchor.clone();
    let half = |d: Stateful<Div>| d.flex().flex_none().items_center().justify_center().h(T::ICON_BTN).bg(T::t1()).text_color(T::bg0())
        .when(!off, |d| d.cursor_pointer().hover(|d| d.bg(T::white())));
    let tip: SharedString = tip.into();
    let main_half = crate::tip(half(div().id((id, 2usize))).w(T::ICON_BTN).rounded_l(T::R_CTL).child(crate::icon_of(icon, T::IC)).child(crate::find::label_mark(tip.clone()))
        .when(!off, |d| d.on_click(main)), tip);
    let more_half = half(div().id((id, 3usize))).w(T::SPLIT_MORE).rounded_r(T::R_CTL).border_l_1().border_color(hsla(0., 0., 0., 0.15))
        .when(open, |d| d.bg(T::white()))
        .child(crate::icon_of(IconName::ChevronDown, T::IC_CHEV))
        .when(!off, |d| d.on_click(move |e, w, cx| more(a.bounds(), e, w, cx)));
    div().relative().flex().flex_none().rounded(T::R_CTL).when(off, |d| d.opacity(T::O_OFF))
        .child(main_half).child(more_half).child(anchor.measure())
}
