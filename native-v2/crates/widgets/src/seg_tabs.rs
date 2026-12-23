//! A segmented nav of sections (the web's .dk-seg: Docker's and Homepool's
//! sub-tabs): a tinted strip of buttons, the current one raised; each with
//! an optional icon, its label and a count (muted, or an accent pill when
//! it needs the person: `alert`). (Made by operations; Lead to review.)

use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use std::rc::Rc;

/// One section of a `seg_tabs`.
#[derive(Clone, Default)]
pub struct SegTab {
    pub icon: Option<IconName>,
    pub label: SharedString,
    /// "" draws none.
    pub count: SharedString,
    pub alert: bool,
}

pub fn seg_tabs(id: &'static str, tabs: Vec<SegTab>, on: usize, pick: impl Fn(usize, &mut Window, &mut App) + 'static) -> Div {
    seg_tabs_marked(id, tabs, on, &[], pick)
}

/// The same, with some sections' words in the warning colour (`marked[i]`:
/// the web's `.ff-tab.bad`, a factory editor's "Fix 3"). Added by Planning
/// (Factories, F92).
pub fn seg_tabs_marked(id: &'static str, tabs: Vec<SegTab>, on: usize, marked: &[bool], pick: impl Fn(usize, &mut Window, &mut App) + 'static) -> Div {
    // Retired: drawn as the segmented control (seg.rs), a count after the
    // words (mono `t3`, or the count badge when it needs the person).
    let pick = Rc::new(pick);
    let n = tabs.len();
    let mut d = crate::seg::track();
    for (i, t) in tabs.into_iter().enumerate() {
        let p = pick.clone();
        let sel = i == on;
        let f = Rc::new(move |i: &usize, w: &mut Window, cx: &mut App| p(*i, w, cx));
        d = d.child(crate::seg::keys(crate::seg::item((id, i), sel, f.clone(), i, n)
            .when(marked.get(i).copied().unwrap_or(false), |d| d.text_color(T::warn()))
            .children(t.icon.map(|ic| crate::icon(ic, T::IC_ROW)))
            .child(t.label)
            .when(!t.count.is_empty() && !t.alert, |d| d.child(div().font_family(T::MONO_DS).text_size(T::TX_SMALL).text_color(T::t3()).child(t.count.clone())))
            .when(!t.count.is_empty() && t.alert, |d| d.child(crate::count_badge(t.count.clone()))), id, i, n, sel, f));
    }
    d
}
