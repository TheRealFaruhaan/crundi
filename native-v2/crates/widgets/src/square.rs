//! The composer's square buttons (the Slint client's SquareBtn, MicBtn and
//! CancelX; the web's .cc-attach, .cc-mic, .cc-rec-x): a control-sized
//! bordered square with one icon and a tooltip, in one of a few looks. A
//! Stateful<Div>, so the caller adds a click, or a press and a release (the
//! mic tells a tap from a hold).

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum SquareLook {
    /// bg-primary, a border; hover an accent edge and icon.
    Plain,
    /// No fill (the clock): muted icon; hover as Plain.
    Bare,
    /// Faint and inert (attach while a file uploads).
    Busy,
    /// Accent fill, white icon (the mic recording).
    On,
    /// An accent outline and icon (the mic paused for another chat).
    Outline,
    /// Solid red, white icon (× hovered, or a hold over it).
    Hot,
}

/// A square button: `size` is its side (T::CONTROL in the box row).
pub fn square_button(id: impl Into<ElementId>, icon: IconName, tip: impl Into<SharedString>, look: SquareLook, size: Pixels, icon_size: Pixels) -> Stateful<Div> {
    let tip: SharedString = tip.into();
    // Retired: the system's button looks on a square (looks.rs): plain the
    // default button, bare the icon button, on the primary, outline open,
    // hot armed; busy at 40%.
    let k = match look {
        SquareLook::Plain | SquareLook::Busy => crate::Kind::Default,
        SquareLook::Bare => crate::Kind::Icon,
        SquareLook::On => crate::Kind::Primary,
        SquareLook::Outline => crate::Kind::Open,
        SquareLook::Hot => crate::Kind::Armed,
    };
    let d = div().id(id).flex().flex_none().items_center().justify_center().size(size).rounded(T::R_CTL).text_size(icon_size);
    crate::looks::div_look(d, k)
        .when(look == SquareLook::Busy, |d| d.opacity(T::O_OFF))
        .when(look != SquareLook::Busy, |d| d.cursor_pointer())
        .child(icon)
        .tooltip(crate::tooltip(tip.clone()))
}
