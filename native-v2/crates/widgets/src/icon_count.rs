//! DS › Icon button with count (`.ds-ib--count`): the icon button's look,
//! as wide as its icon and a mono count (12 `t2`) 4 apart; at 0 the count
//! goes and it is the plain icon button. On: `t1`; open: `bg3`.

use crate::{inner, look, sized, Ctl, Kind};
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::Button;

pub fn icon_count(id: impl Into<ElementId>, icon: IconName, count: usize, tip: impl Into<SharedString>, on: bool) -> Button { icon_count_toned(id, icon, count, tip, on, None) }

/// The same opening a popover: open, it takes the open look whatever `on`
/// (`.ds-ib[aria-expanded]`: `bg3`, the icon `t1`, the count `t2`).
pub fn icon_count_open(id: impl Into<ElementId>, icon: IconName, count: usize, tip: impl Into<SharedString>, on: bool, open: bool) -> Button {
    if open { icon_count_toned(id, icon, count, tip, true, Some(T::t2())) } else { icon_count(id, icon, count, tip, on) }
}

/// The same in a tone of its own, icon and count (things waiting on you: `warn`).
pub fn icon_count_toned(id: impl Into<ElementId>, icon: IconName, count: usize, tip: impl Into<SharedString>, on: bool, tone: Option<Hsla>) -> Button {
    let tip: SharedString = tip.into();
    // A toned one opens a panel: on is open (`.ds-ib[aria-expanded]`: `bg3`, the icon `t1`); the count keeps its tone.
    let b = look(Button::new(id), if on && tone.is_some() { Kind::Open } else if on { Kind::IconOn } else { Kind::Icon });
    if count == 0 { return inner(sized(b, None, Some(icon), false, Ctl::Normal).child(crate::find::label_mark(tip.clone())).tooltip(tip)); }
    inner(b.rounded(T::BTN_RADIUS).flex_none().h(T::ICON_BTN).px(T::S_2).gap(T::S_1)
        .when_some(tone.filter(|_| !on), |b, c| b.text_color(c))
        .child(crate::icon_of(icon, T::IC))
        .child(div().font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(1.)).text_color(tone.unwrap_or(T::t2())).child(count.to_string()))
        .when(!tip.is_empty(), |b| b.child(crate::find::label_mark(tip.clone())))
        .tooltip(tip))
}
