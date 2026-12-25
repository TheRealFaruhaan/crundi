//! The one sizing core for every button-like control (the owner, 16 Nov:
//! "use the theme; buttons and such dimensions on the theme"). A control's
//! height, padding, gap, icon, label size and weight and radius all come
//! from the theme's control tokens (T::BTN_*, T::H_SM*); gpui-component's
//! own size presets (.small(), .xsmall()…) are never used for a dimension.
//! The content (icon, label) is laid out here, at the token sizes.

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::{button::Button, Icon, Sizable as _};

/// The button's size class.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Ctl {
    /// Every ordinary button (BTN_H).
    Normal,
    /// The big one (Send, a form's main action: BTN_H_LG).
    Large,
    /// The small button (28, 10 padding, 12/500: DS › Small button), for
    /// toolbars and rows, so an old screen's bars do not swell.
    Small,
}

/// An icon at a token size, tinted by the text colour around it.
pub fn icon_of(icon: IconName, size: Pixels) -> Icon {
    Icon::new(icon).with_size(gpui_component::Size::Size(size))
}

/// Size `b` from the theme and give it its content: the icon (before, or
/// after the label when `trailing`: a dropdown's chevron) and the label.
/// No label: an icon button, square.
pub fn sized(b: Button, label: Option<SharedString>, icon: Option<IconName>, trailing: bool, ctl: Ctl) -> Button {
    let (h, pad, weight) = dims(ctl);
    let b = b.rounded(T::R_CTL).flex_none();
    match label {
        // The kit draws a label at 1 rem (13): the small one's 12 is our own child.
        Some(l) if ctl == Ctl::Small => b.child(crate::find::mark(l.clone())).h(h).px(pad).gap(T::S_2)
            .when_some(icon, |b, i| b.child(icon_of(i, T::IC)))
            .child(div().min_w_0().whitespace_nowrap().text_size(T::TX_META).font_weight(weight).child(l)),
        None => {
            let side = if ctl == Ctl::Large { T::H_FIELD } else { T::H_SM };
            let b = b.gap(T::S_2);
            b.w(side).h(side).px(px(0.)).when_some(icon, |b, i| b.child(icon_of(i, T::IC)))
        }
        Some(l) => {
            // gpui-component lays out the icon and the label (so a chained
            // `.icon(…)` fits too); its custom size makes the icon exactly
            // BTN_ICON (it draws icons at 0.75 of the size) and the label 1 rem,
            // the theme's font size (BTN_TEXT); height, padding and weight are
            // ours. A dropdown's chevron (`trailing`) is the button's icon.
            let _ = trailing;
            // Its words, for Cru's highlight (find.rs).
            b.label(l.clone()).child(crate::find::mark(l)).when_some(icon, |b, i| b.icon(i))
                .with_size(gpui_component::Size::Size(T::IC / 0.75))
                .h(h).px(pad).font_weight(weight)
        }
    }
}

/// The label text alone at a size (Send scales with the pane's text).
pub fn sized_text(b: Button, label: SharedString, text: Pixels, ctl: Ctl) -> Button {
    let (h, pad, weight) = dims(ctl);
    b.rounded(T::R_CTL).flex_none().h(h).px(pad)
        .child(div().flex().items_center().justify_center().min_w_0().text_size(text).font_weight(weight).whitespace_nowrap().child(label))
}

fn dims(ctl: Ctl) -> (Pixels, Pixels, FontWeight) {
    match ctl {
        Ctl::Normal => (T::H_CTL, T::S_3, T::W_500),
        Ctl::Large => (T::H_FIELD, T::S_4, T::W_500),
        Ctl::Small => (T::H_SM, T::S_25, T::W_500),
    }
}

/// A button busy (DS › Button, busy: "Saving…"): our capped spinner in the
/// icon's place, then the words, and inert by mouse and keyboard (the kit's
/// own `loading` turns an uncapped spinner, so it is not used).
pub fn busy(b: Button, words: SharedString, ctl: Ctl, fg: Hsla) -> Button {
    use gpui_component::Disableable as _;
    let (h, pad, weight) = dims(ctl);
    let text = if ctl == Ctl::Small { T::TX_META } else { T::TX };
    // Disabled for the kit (no press, no focus), at full strength: busy is not off.
    b.disabled(true).rounded(T::R_CTL).flex_none().h(h).px(pad).gap(T::S_2).cursor_default().text_color(fg)
        .child(crate::spinner(T::SPIN).color(fg))
        .child(div().min_w_0().whitespace_nowrap().text_size(text).font_weight(weight).child(words))
}
