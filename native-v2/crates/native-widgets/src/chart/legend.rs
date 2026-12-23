//! A chart's legend: a square of 8, the name, and for a slice its value and share.

use crate::look::small;
use crate::sizes::GAP_6;
use crundi_theme::T;
use gpui::*;

/// The square a colour is shown by.
pub fn swatch(c: Hsla) -> Div { div().flex_none().size(T::S_2).rounded(T::S_05).bg(c) }

pub fn legend(items: Vec<(Hsla, SharedString, Vec<SharedString>)>) -> Option<Div> {
    if items.is_empty() { return None; }
    Some(div().w_full().flex().flex_wrap().gap_x(T::S_3).gap_y(T::S_1).children(items.into_iter().map(|(c, name, values)| {
        div().flex().items_center().gap(GAP_6).min_w_0().child(swatch(c)).child(small(name, T::t2()).truncate())
            .children(values.into_iter().map(|v| crate::look::mono(v, T::t1()).flex_none()))
    })))
}
