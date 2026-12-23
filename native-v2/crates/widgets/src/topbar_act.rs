//! A top-bar action (the web's .topbar-act: a collaborator's Push and Ask
//! to merge): a bordered pill, its icon 13 and a short label 11 semibold,
//! secondary text; brighter with an accent edge on hover; faded while
//! `busy` (it takes no click then).

use crate::icon;
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

pub fn topbar_act(id: impl Into<ElementId>, ic: IconName, label: impl Into<SharedString>, busy: bool) -> Stateful<Div> {
    // DS › Small button, default look (28, 10 across, icon 14, 12/500); busy:
    // the spinner in the icon's place, inert.
    let d = div().id(id).flex().flex_none().items_center().gap(T::BTN_GAP).h(T::BTN_H_SM).px(T::BTN_PAD_X_SM).rounded(T::R_CTL)
        .text_size(T::BTN_TEXT_SM).font_weight(T::W_500).whitespace_nowrap();
    crate::looks::div_look(d, crate::Kind::Default)
        .when(!busy, |d| d.cursor_pointer().child(icon(ic, T::IC)))
        .when(busy, |d| d.child(crate::spinner(T::SPIN)))
        .child(label.into())
}
