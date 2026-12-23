//! A segmented control whose options are icons (the composer's Enter switch:
//! ⏎ and ⌃⏎ drawn as Lucide icons, never text glyphs). The same look as
//! `segmented`.

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Icon;

/// `options`: each option's icons, in order (e.g. [[CornerDownLeft], [ChevronUp, CornerDownLeft]]).
pub fn segmented_icons(id: &'static str, options: &[&[IconName]], on: usize, pick: impl Fn(&usize, &mut Window, &mut App) + 'static) -> Div {
    let pick = std::rc::Rc::new(pick);
    let mut d = crate::seg::track();
    for (i, icons) in options.iter().enumerate() {
        let fg = if i == on { T::t1() } else { T::t2() };
        let mut o = crate::seg::item((id, i), i == on, pick.clone(), i, options.len()).px(T::S_2);
        for ic in icons.iter() { o = o.child(Icon::new(*ic).size(T::IC_ROW).text_color(fg)); }
        d = d.child(crate::seg::keys(o, id, i, options.len(), i == on, pick.clone()));
    }
    d
}

/// A two-way switch that is one button (the composer's Enter switch, the
/// web's .cc-toggle: the track with both options, the thumb on the one in
/// use, and its label inside, "sends"): a press anywhere on it, the label
/// and the gap included, is the caller's `on_click`. Secondary text; on
/// hover (.cc-toggle:hover) the label and the option not in use brighten
/// to the primary text. A gpui-component Icon fixes its colour when it is
/// built (group_hover never reaches it), so the hover is held in `hover`
/// (an entity the caller's view observes: only an enter or a leave redraws
/// it, and its driver state can show it) and set on each Icon.
pub fn icon_switch(id: impl Into<ElementId>, options: &[&[IconName]], on: usize, label: Option<SharedString>, hover: Entity<bool>, cx: &App) -> Stateful<Div> {
    let hovered = *hover.read(cx);
    let idle = if hovered { T::t1() } else { T::t2() };
    let mut track = crate::seg::track();
    for (i, icons) in options.iter().enumerate() {
        let fg = if i == on { T::t1() } else { idle };
        let mut o = div().flex().flex_none().items_center().gap(T::S_1).h(T::H_PILL).px(T::S_2).rounded(T::R_ITEM).when(i == on, |d| d.bg(T::bg3()));
        for ic in icons.iter() { o = o.child(Icon::new(*ic).size(T::IC_ROW).text_color(fg)); }
        track = track.child(o);
    }
    div().id(id).flex().items_center().gap(T::SP_4).cursor_pointer().text_color(idle)
        .on_hover(move |over, _, cx| hover.update(cx, |h, cx| if *h != *over { *h = *over; cx.notify(); }))
        .child(track)
        .when_some(label, |d, l| d.child(l))
}
