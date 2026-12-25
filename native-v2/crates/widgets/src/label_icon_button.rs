//! A labelled button whose icon may come after its label (the web's
//! "Skip ×", "Next ›"), at the ordinary or the large control size. The
//! large primary one carries the accent ring the web's focused main
//! action shows (What's new's Next). Sizes and colours are the theme's.

use crate::control::{icon_of, Ctl};
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::Button;

/// The button's look.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Look {
    /// The quiet, outlined one (Back, Skip).
    Quiet,
    /// The accent one (Next, Done); large: with its ring.
    Primary,
}

/// `icon` before the label, or after it when `trailing`; `large`: the
/// large control size (BTN_H_LG, CONTROL_LG high).
pub fn label_icon_button(id: impl Into<ElementId>, label: impl Into<SharedString>, icon: IconName, trailing: bool, look: Look, large: bool) -> Button {
    let ctl = if large { Ctl::Large } else { Ctl::Normal };
    // DS › Button at 32 or 40 (the tour's Next): one look, the system's sizes.
    let (h, pad, weight, text, radius) = match ctl {
        Ctl::Large => (T::H_FIELD, T::S_4, T::W_500, T::TX, T::R_CTL),
        _ => (T::H_CTL, T::S_3, T::W_500, T::TX, T::R_CTL),
    };
    let ic = icon_of(icon, T::IC);
    let label: SharedString = label.into();
    let inner = div().flex().items_center().justify_center().gap(T::S_2).min_w_0().text_size(text).font_weight(weight).whitespace_nowrap()
        .when(!trailing, |d| d.child(ic.clone()))
        .child(label)
        .when(trailing, |d| d.child(ic));
    let b = crate::look(Button::new(id), if look == Look::Primary { crate::Kind::Primary } else { crate::Kind::Default });
    b.rounded(radius).flex_none().h(h).px(pad).child(inner)
        // The large primary (the tour's Next and Done) opens with the focus
        // ring: DS's 2 px accent ring, 2 px away.
        .when(look == Look::Primary && large, |b| b.shadow(vec![
            BoxShadow { color: T::accent(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_1, inset: false },
            BoxShadow { color: T::bg1(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_05, inset: false },
        ]))
}
