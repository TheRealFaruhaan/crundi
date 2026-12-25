//! The composer's voice line (the web's .cc-vline): a dot and one line of
//! words, cut with an ellipsis. Its tones: a note (a yellow dot, secondary
//! text), soft (speaking or paused: a sky dot, muted italic words), an
//! error (red words, no dot). The caller adds its press.

use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

#[derive(Clone, Copy, PartialEq)]
pub enum LineTone { Note, Soft, Error }

pub fn status_line(id: impl Into<ElementId>, text: impl Into<SharedString>, tone: LineTone) -> Stateful<Div> {
    let soft = tone == LineTone::Soft;
    div().id(id).relative().flex().items_center().gap(T::S_15).px(T::S_05).cursor_pointer()
        .when(tone != LineTone::Error, |d| d.child(div().flex_none().size(T::S_2).rounded_full().bg(if soft { T::cru_listen() } else { T::warn() })))
        .child(div().flex_1().min_w_0().overflow_hidden().text_ellipsis().whitespace_nowrap().text_size(T::TX_META)
            .when(soft, |d| d.italic())
            .text_color(match tone { LineTone::Error => T::bad(), LineTone::Soft => T::t3(), LineTone::Note => T::t2() })
            .child(text.into()))
}
