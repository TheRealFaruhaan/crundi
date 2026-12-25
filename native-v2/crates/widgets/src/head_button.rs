//! A pane header's button (the web's .term-head button, the Slint client's
//! HeadBtn): a small bordered box with an icon or a short label, in one of
//! the header's looks. Workspace's request (shared/requests.md): the
//! workbench's header, its narrow "…" menu and the empty pane's buttons.

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

/// One row of a menu (the "+" menu, a narrow header's "…" menu): its icon,
/// its label, a caret when it opens a submenu; `lit` while that is open.
pub fn menu_item(id: impl Into<ElementId>, icon: IconName, label: impl Into<SharedString>, caret: bool, lit: bool) -> Stateful<Div> {
    // DS › Menu item (as menu.rs draws one): radius 6, 8 in, 10 apart, the
    // icon 16 `t3`, the title 13/500 `t1`; hover and lit `bg3`; a submenu's
    // chevron 12 `t3` on the right.
    div()
        .id(id).flex().flex_none().items_center().gap(px(10.)).p(T::S_2)
        .rounded(T::R_ITEM).text_size(T::TX).line_height(relative(1.5)).font_weight(T::W_500).cursor_pointer().text_color(T::t1())
        .when(lit, |d| d.bg(T::bg3()))
        .hover(|s| s.bg(T::bg3()))
        .child(div().flex_none().text_color(T::t3()).child(crate::icon(icon, px(16.))))
        .child(div().flex_1().whitespace_nowrap().child(label.into()))
        .when(caret, |d| d.child(div().flex_none().text_color(T::t3()).child(crate::icon(IconName::ChevronRight, T::IC_CHEV))))
}

/// A menu's frame: the card, its shadow, padding round its rows.
pub fn menu_panel(id: impl Into<ElementId>) -> Stateful<Div> {
    // DS › Menu's card (as menu.rs draws one).
    div()
        .id(id).occlude().flex().flex_col().p(px(6.))
        .bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_CARD).shadow(T::shadow_float())
}
