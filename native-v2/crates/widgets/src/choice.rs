//! A choice's mark: the radio (round) or the checkbox (square) drawn at the
//! left of a choice row whose whole row is the press target (a question
//! card's choices, 2.13: .cc-opt). `w::check` is a box with its own label
//! and click; this is the mark alone, for rows that handle the press.
//!
//! And DS › Option tile (`option_tile`, `.ds-opt`; Android DsOptionTile):
//! one choice of a radio group, its words over a second line.
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

/// The mark: `multi` a checkbox, else a radio; `on` picked; `focused` the
/// keyboard is on it (the accent ring round the mark itself).
pub fn choice_mark(multi: bool, on: bool, focused: bool) -> Div {
    let mark = div().flex().flex_none().items_center().justify_center().size(T::ICON_SM).border_1()
        .rounded(if multi { T::R_CHIP } else { T::R_PILL })
        .border_color(if on { T::accent() } else { T::text_muted() })
        .bg(if on && multi { T::accent() } else { T::bg() })
        .when(on && !multi, |d| d.child(div().size(T::SP_6).rounded(T::R_PILL).bg(T::accent())))
        .when(on && multi, |d| d.text_size(T::TEXT_10).text_color(T::white()).child(IconName::Check));
    div().flex_none().p(T::SP_2).rounded(if multi { T::R_CONTROL } else { T::R_PILL })
        .when(focused, |d| d.bg(T::accent_edge()))
        .child(mark)
}

/// A choice's card (a question card's option, the web's .cc-opt): a
/// bordered box, the whole card the press target; picked, an accent edge on
/// accent-dim; not picked, its edge goes accent-hover on hover. The caller
/// puts the mark (`choice_mark`) and the text in, and its press.
pub fn choice_card(id: impl Into<ElementId>, on: bool) -> Stateful<Div> {
    div().id(id).relative().flex().items_start().gap(T::SP_8).py(T::SP_8).pl(T::SP_10)
        .rounded(T::R_CONTROL).border_1().cursor_pointer()
        .border_color(if on { T::accent() } else { T::border() })
        .bg(if on { T::accent_dim() } else { T::bg() })
        .when(!on, |d| d.hover(|d| d.border_color(T::accent_hover())))
}

/// DS › Option tile (`.ds-opt`): radius 8, a `line_2` edge on `bg2`, 56
/// high at least, 8 x 12 in; its words 13/500 `t1` over a line 12 `t2`, 2
/// apart. The chosen one: `bg3` and an `accent` edge; hover `bg3`. The
/// caller adds its press, its keys and its focus (a tile tracked by a
/// handle shows the ring while the keys are on it).
pub fn option_tile(id: impl Into<ElementId>, words: impl Into<SharedString>, line: impl Into<SharedString>, on: bool) -> Stateful<Div> {
    let (words, line): (SharedString, SharedString) = (words.into(), line.into());
    div().id(id).flex().flex_col().justify_center().gap(T::S_05).min_w_0().min_h(px(56.)).py(T::S_2).px(T::S_3)
        .rounded(T::R_CTL).border_1().cursor_pointer()
        .border_color(if on { T::accent() } else { T::line_2() })
        .bg(if on { T::bg3() } else { T::bg2() })
        .hover(|d| d.bg(T::bg3()))
        .focus_visible(|d| d.shadow(crate::looks::ring(T::bg2())))
        .child(crate::find::mark(words.clone()))
        .child(div().min_w_0().truncate().text_size(T::TX).line_height(relative(1.3)).font_weight(T::W_500).text_color(T::t1()).child(words))
        .when(!line.is_empty(), |d| d.child(div().text_size(T::TX_META).line_height(relative(1.4)).text_color(T::t2()).child(line)))
}
