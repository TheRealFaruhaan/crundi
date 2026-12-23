//! A tag with an icon before its text (a factory's skill mentions: a check
//! when the machine has the skill, an alert when not). The same look as `tag`.

use crundi_theme::{IconName, T};
use gpui::*;
use gpui_component::Icon;

/// A tone's words colour (DS › Tag: the words alone take the tone).
pub(crate) fn tone(tone: &str) -> Hsla {
    match tone { "running" | "ok" => T::ok(), "error" | "bad" => T::bad(), "warn" => T::warn(), _ => T::t2() }
}

/// DS › Tag with a 12 icon before its words.
pub fn icon_tag(icon: IconName, text: impl Into<SharedString>, tone: &str) -> Div {
    let fg = self::tone(tone);
    div().flex_none().flex().items_center().gap(T::S_1).px(T::S_1).py(T::S_05).rounded(T::R_KEY).border_1().border_color(T::line_2())
        .text_color(fg).text_size(T::TX_SMALL).font_weight(T::W_500).font_family(T::MONO_DS).line_height(relative(1.))
        .child(Icon::new(icon).size(T::IC_CHEV).text_color(fg)).child(text.into())
}
