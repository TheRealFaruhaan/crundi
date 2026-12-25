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
