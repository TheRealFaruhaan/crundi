//! A key cap (the web's kbd in the Mind map's shortcut sheet): mono,
//! bordered, with a thicker bottom edge. Added by Planning (4.3).

use crundi_theme::T;
use gpui::*;

/// DS › Keycap: mono 11/500 `t3`, 3 × 5 in, a `line_2` edge 2 px at the
/// bottom, radius 4, no fill.
pub fn kbd(text: impl Into<SharedString>) -> Div {
    div().flex_none().px(px(5.)).py(px(3.)).rounded(T::R_KEY).border_1().border_b_2().border_color(T::line_2())
        .font_family(T::MONO_DS).text_size(T::TX_SMALL).font_weight(T::W_500).line_height(relative(1.)).text_color(T::t3())
        .child(text.into())
}
