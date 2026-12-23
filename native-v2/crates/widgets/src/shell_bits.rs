//! The shell's small parts (shell.css): the window's own buttons
//! (`.shl-win`) and a side column's splitter (`.shl-colsplit`). The shell
//! (crates/app) lays them out and gives them their moves.

use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

/// One of the window's buttons (`.shl-win .ds-ib`): 36 by 28, its 14 icon in
/// `t2`; hover and press `bg3` with `t1` words, as an icon button. `close`:
/// the window's ×, whose hover is `bad` with `t1` (`.shl-win__x`).
pub fn win_button(id: impl Into<ElementId>, icon: Ico, tip: impl Into<SharedString>, close: bool) -> Stateful<Div> {
    let tip: SharedString = tip.into();
    let d = div().id(id).relative().flex().flex_none().items_center().justify_center().w(T::SHL_WIN_W).h(T::ICON_BTN)
        .rounded(T::R_CTL).text_color(T::t2()).cursor_pointer()
        .map(|d| if close { d.hover(|s| s.bg(T::bad()).text_color(T::t1())).active(|s| s.bg(T::bad()).text_color(T::t1())) }
            else { d.hover(|s| s.bg(T::bg3()).text_color(T::t1())).active(|s| s.bg(T::bg3())) })
        .child(crate::ico(icon, T::ICON_BTN_ICON))
        .child(crate::find::label_mark(tip.clone()));
    crate::tip(d, tip)
}

/// The row the window's buttons sit in (`.shl-win`): 2 apart, 4 after
/// what is before them. Minimize (`Ico::Minus`), Maximize (`Ico::Square`),
/// then Close (`Ico::X`), the web's icons and words.
pub fn win_row() -> Div { div().flex().flex_none().items_center().gap(T::S_05).ml(T::S_1) }

/// A side column's splitter (`.shl-colsplit`, the browser drawer's and
/// Cru's): 6 wide on `bg0`, a resize pointer, its 2-wide line 2 in turning
/// `accent` while hovered, dragged (`on`) or focused after a key. The
/// caller adds the drag, the double-click and the arrow keys.
pub fn col_split(id: impl Into<ElementId>, on: bool) -> Stateful<Div> {
    let id: ElementId = id.into();
    let group: SharedString = format!("colsplit-{id}").into();
    div().id(id).group(group.clone()).relative().flex_none().w(T::SHL_SPLIT).h_full().bg(T::bg0()).cursor(CursorStyle::ResizeColumn)
        .child(div().absolute().top_0().bottom_0().left(T::S_05).w(T::SHL_SPLIT_LINE)
            .map(|d| if on { d.bg(T::accent()) } else { d.group_hover(group, |s| s.bg(T::accent())) }))
}
