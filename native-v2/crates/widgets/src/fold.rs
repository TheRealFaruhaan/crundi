//! The disclosure at a text scale (the chat log's folding heads, which
//! follow the pane's A- / A+): `fold_chevron`, the disclosure's chevron
//! (right while folded, down while open) for a head that puts it last (a
//! tool card's, a group's), and `disclosure_at`, the disclosure itself with
//! any words (a thinking block's "Thinking", shimmering while it streams).
//! `fold_more`: a long message's Show more / Show less (next-2.md C), and
//! `fold_more_w`, its width before it is laid out.
//! The same look as `disclosure`; only the scale is added. Made by the Chat
//! area (the log, F75).

use crundi_theme::{Ico, IconName, T};
use gpui::*;

/// The disclosure's chevron at `scale` (in the current text colour).
pub fn fold_chevron(open: bool, scale: f32) -> Div {
    div().flex_none().child(crate::icon(if open { IconName::ChevronDown } else { IconName::ChevronRight }, T::IC_CHEV * scale))
}

/// `disclosure` with any words, at `scale`: the chevron, then the words;
/// hovered, they brighten. The caller folds and unfolds on click.
pub fn disclosure_at(id: impl Into<ElementId>, words: impl IntoElement, open: bool, scale: f32) -> Stateful<Div> {
    div().id(id).flex().items_center().gap(T::S_1).min_w_0().cursor_pointer()
        .text_size(T::TX_META * scale).text_color(T::t2()).hover(|d| d.text_color(T::t1()))
        .child(fold_chevron(open, scale))
        .child(div().min_w_0().child(words))
}

/// A long message's Show more / Show less (next-2.md C, under its first
/// lines, inside its bubble): a quiet text button, its chevron (down while
/// folded, up while open) then its words, `LONG_BTN_H` high, at `scale`.
/// A keyboard stop (Enter and Space click it) that says whether it is
/// open. The caller opens and closes on click.
pub fn fold_more(id: impl Into<ElementId>, open: bool, scale: f32) -> Stateful<Div> {
    let words = more_words(open);
    div().id(id).flex().flex_none().items_center().gap(T::S_1).h(T::LONG_BTN_H).cursor_pointer()
        .text_size(T::TX_META * scale).line_height(relative(T::LH)).text_color(T::t2()).hover(|d| d.text_color(T::t1()))
        .role(Role::Button).aria_label(words).aria_expanded(open)
        .tab_index(0).rounded(T::R_KEY).focus_visible(|d| d.shadow(crate::looks::ring(T::bg3())))
        .child(div().flex_none().child(crate::ico(if open { Ico::ChevronUp } else { Ico::ChevronDown }, T::IC_CHEV * scale)))
        .child(words)
        .child(crate::find::mark(words))
}

/// `fold_more`'s width (its chevron, the gap, its words in `font`), for an
/// element that lays it out under text it measured itself.
pub fn fold_more_w(open: bool, scale: f32, font: Font, window: &mut Window) -> Pixels {
    let words: SharedString = more_words(open).into();
    let run = TextRun { len: words.len(), font, color: T::t2(), background_color: None, underline: None, strikethrough: None };
    let line = window.text_system().shape_line(words, T::TX_META * scale, &[run], None);
    (T::IC_CHEV * scale + T::S_1 + line.width).ceil()
}

fn more_words(open: bool) -> &'static str { if open { "Show less" } else { "Show more" } }
