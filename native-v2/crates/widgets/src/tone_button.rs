//! A small bordered button in a tone of its own (the composer's mode
//! button, `.cc-mode`): an icon and an optional label in `fg`, a 1px `edge`
//! border on bg-primary, r-control; hovered, the border goes accent (unless
//! `keep_edge`: Plan mode and Bypass all keep theirs). `scale` is the
//! pane's text scale (its height, icon and text grow with it).

use crate::tip;
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Icon;

pub fn tone_button(id: impl Into<ElementId>, icon: IconName, label: Option<SharedString>, fg: Hsla, edge: Hsla, keep_edge: bool, tooltip: impl Into<SharedString>, scale: f32) -> Stateful<Div> {
    // With no label (a narrow pane) it is the icon alone, at the small control's height.
    let icon_only = label.is_none();
    let d = div().id(id).flex().flex_none().items_center().justify_center().gap(T::SP_4)
        .h(if icon_only { T::CONTROL_SM * scale } else { T::SP_24 * scale })
        .min_w(if icon_only { T::CONTROL * scale } else { T::CONTROL_SM * scale })
        // Retired: the small button's frame (radius 8, `bg2`, hover `bg3`), its words and edge in their tone.
        .px(T::S_2).rounded(T::R_CTL).border_1().border_color(edge).bg(T::bg2()).cursor_pointer().text_color(fg)
        .text_size(T::TX_META * scale)
        // One hover: a second is a panic in a debug build.
        .hover(move |d| { let d = d.bg(T::bg3()); if keep_edge { d } else { d.border_color(T::line_2()) } })
        .child(Icon::new(icon).size(T::ICON_MD * scale).text_color(fg))
        .when_some(label, |d, l| d.child(div().whitespace_nowrap().child(l)));
    tip(d, tooltip)
}
