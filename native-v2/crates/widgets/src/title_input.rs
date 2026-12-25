//! A pane title's rename box (the web's .term-title-input): the title's
//! 12px semibold in a box with the accent border, at most the short
//! title's 160px. Added by Workbench (AREAS.md, "A new control").

use crate::{Input, InputState};
use crundi_theme::T;
use gpui::*;

pub fn title_input(state: &Entity<InputState>) -> Input {
    // The height through Styled (the kit's `h` is for many lines), at the
    // smallest size so its padding leaves the 20 for the words.
    Styled::h(gpui_component::Sizable::with_size(Input::new(state), gpui_component::Size::XSmall), T::S_5).w(T::TITLE_CAP).px(T::S_15).text_size(T::TX_META).font_weight(T::W_600)
        .bg(T::bg0()).border_1().border_color(T::accent()).rounded(T::R_CTL)
}
