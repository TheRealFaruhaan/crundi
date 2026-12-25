//! Where something dragged will land: the 2 px line between two rows or
//! cards (`.kan-drop`: the accent, 2 in at each end) and the edge of what
//! takes it in (`.is-drop`: `bg3`, a 1 px accent edge inside). One drawing,
//! for rows made of elements (`drop_mark`) and painted ones (`paint_drop`).

use crate::sizes::R_LINE;
use crundi_theme::T;
use gpui::*;

/// Where it lands, against the row it is over.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Drop { Before, After, Into }

/// The line's or the edge's place for a row at `rect`: the line stands on the
/// gap's middle (`gap` between two rows), 2 high whatever the row.
pub fn drop_rect(rect: Bounds<Pixels>, drop: Drop, gap: Pixels) -> Bounds<Pixels> {
    let h = T::S_05;
    let line = |y: Pixels| Bounds::new(point(rect.left() + h, y - h / 2.), size((rect.size.width - h * 2.).max(px(0.)), h));
    match drop { Drop::Before => line(rect.top() - gap / 2.), Drop::After => line(rect.bottom() + gap / 2.), Drop::Into => rect }
}

/// Painted over a painted row at `rect`, its corners `radius`.
pub fn paint_drop(rect: Bounds<Pixels>, drop: Drop, gap: Pixels, radius: Pixels, window: &mut Window) {
    let b = drop_rect(rect, drop, gap);
    window.paint_quad(match drop {
        Drop::Into => outline(b, T::accent(), BorderStyle::Solid).corner_radii(radius),
        _ => fill(b, T::accent()).corner_radii(R_LINE),
    });
}

/// The mark of the row it is put in (its parent is `relative`): it takes no
/// room and no pointer, so nothing moves as the pointer passes.
pub fn drop_mark(drop: Drop, gap: Pixels, radius: Pixels) -> impl IntoElement {
    canvas(|_, _, _| (), move |b, _, window, _| paint_drop(b, drop, gap, radius, window)).absolute().inset_0()
}

/// A row that takes the thing in: its fill under its words, with the edge.
pub fn drop_into(row: Div, radius: Pixels) -> Div { row.relative().rounded(radius).bg(T::bg3()).text_color(T::t1()).child(drop_mark(Drop::Into, px(0.), radius)) }

#[cfg(test)]
mod tests {
    use super::*;

    #[core::prelude::v1::test]
    fn the_line_stands_in_the_gap() {
        let row = Bounds::new(point(px(10.), px(100.)), size(px(200.), px(36.)));
        let b = drop_rect(row, Drop::Before, px(8.));
        assert_eq!((b.left(), b.top(), b.size.width, b.size.height), (px(12.), px(95.), px(196.), px(2.)));
        assert_eq!(drop_rect(row, Drop::After, px(8.)).top(), px(139.));
        // The next row's line before is this row's line after.
        let next = Bounds::new(point(px(10.), px(144.)), row.size);
        assert_eq!(drop_rect(next, Drop::Before, px(8.)), drop_rect(row, Drop::After, px(8.)));
        assert_eq!(drop_rect(row, Drop::Into, px(8.)), row);
    }
}
