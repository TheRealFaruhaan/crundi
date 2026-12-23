//! Two small buttons the file windows and the media lightbox use (added by
//! Workspace, round 8; the Architect to review):
//!
//! - `pill_button`: a bordered pill on bg-tertiary, secondary text; hovered,
//!   an accent fill and white text (the web's `.fe-arrange button`, the
//!   floating Arrange bar's Tile / Grid / Cascade).
//! - `scrim_button`: white text on a faint white fill, for a dark scrim
//!   (the web's `.media-lightbox .ml-btn`, Download and Close).

use crundi_theme::T;
use gpui::*;

pub fn pill_button(id: impl Into<ElementId>, label: impl Into<SharedString>, tip: impl Into<SharedString>) -> Stateful<Div> {
    // DS › Pill (24, radius 6, 12 `t2` on `bg3`); pressable: hover `t1`.
    let d = crate::pill(id, label).cursor_pointer().hover(|d| d.text_color(T::t1()));
    crate::tip(d, tip)
}

pub fn scrim_button(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Stateful<Div> {
    div().id(id).flex().flex_none().items_center().gap(T::SP_4).h(T::CONTROL_SM).px(T::SP_10).rounded(T::R_CONTROL).cursor_pointer()
        .bg(T::white().opacity(T::WS_ML_BTN_O)).text_color(T::white()).text_size(T::TEXT_12)
        .hover(|d| d.bg(T::white().opacity(T::WS_ML_BTN_HOVER_O)))
        .child(label.into())
}

/// A small bordered button in a colour of its own, no fill (the web's diff
/// window Stage: a green edge and green bold text).
pub fn tone_outline(id: impl Into<ElementId>, label: impl Into<SharedString>, color: Hsla) -> Stateful<Div> {
    // DS › Tag's frame (radius 4, mono 11/500), its edge and words in `color`, pressable.
    div().id(id).flex().flex_none().items_center().px(T::S_1).py(T::S_05).rounded(T::R_KEY).cursor_pointer()
        .border_1().border_color(color).text_color(color).text_size(T::TX_SMALL).font_weight(T::W_500).font_family(T::MONO_DS)
        .hover(|d| d.bg(T::bg3()))
        .child(label.into())
}

/// A quiet pill of words on a dark fill, no edge (crundi-voice.js .cv-more:
/// "Earlier messages", 12 px secondary text, 4 px by 10 px). Added by Desktop.
pub fn quiet_pill(id: impl Into<ElementId>, label: impl Into<SharedString>) -> Stateful<Div> {
    // Retired: DS › Pill.
    crate::pill(id, label).cursor_pointer().hover(|d| d.text_color(T::t1()))
}

/// A small bordered pill in a tone of its own (the chat head's PLAN pill:
/// its edge and bold 10 px text in the plan's colour), no fill; hovered,
/// bg-hover.
pub fn tone_pill(id: impl Into<ElementId>, label: impl Into<SharedString>, fg: Hsla, edge: Hsla) -> Stateful<Div> {
    // Retired: DS › Plan pill's look (the pill, its state's dot in `edge`, the words in `fg`).
    let _ = fg;
    crate::pill_box(id).gap(px(6.)).cursor_pointer().hover(|d| d.text_color(T::t1()))
        .child(div().flex_none().size(T::DOT_DS).rounded_full().bg(edge))
        .child(label.into())
}
