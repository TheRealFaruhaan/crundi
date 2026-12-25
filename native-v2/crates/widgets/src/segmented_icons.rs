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
