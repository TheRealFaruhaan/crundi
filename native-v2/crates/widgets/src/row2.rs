//! DS › Two-line row (`.ds-row--2`): a row of a list in a popover (an agent,
//! a background command), 48 high. The part that opens is one button: a
//! status dot in a column of 12, the name 13/500 over what it is doing (12
//! `t2`), the time (mono 12 `t2`) and a chevron, centred on both lines. Its
//! own actions (Dismiss, Stop…) are 24 icon buttons beside it, never inside
//! it; only the open part lights.

use crate::part::{ico, one_line, pressed, words_in, Act, Feel, Show, Words};
use crate::sizes::*;
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

pub fn row2(key: impl Into<ElementId>, name: impl Into<SharedString>) -> Row2 {
    Row2 { key: key.into(), name: name.into(), sub: Words::default(), dot: ("idle", false), time: "".into(), since: None, acts: Vec::new(), show: Show::Live, on: None }
}

#[derive(IntoElement)]
pub struct Row2 {
    key: ElementId, name: SharedString, sub: Words, dot: (&'static str, bool), time: SharedString, since: Option<i64>, acts: Vec<AnyElement>, show: Show, on: Option<Act>,
}

impl Row2 {
    pub fn sub(mut self, l: impl Into<Words>) -> Self { self.sub = l.into(); self }
    pub fn dot(mut self, tone: &'static str, live: bool) -> Self { self.dot = (tone, live); self }
    /// How long it took.
    pub fn time(mut self, t: impl Into<SharedString>) -> Self { self.time = t.into(); self }
    /// How long it has run (`elapsed`: it counts while it is on screen).
    pub fn since(mut self, ms: i64) -> Self { self.since = Some(ms); self }
    /// Its own actions beside it (`row_icon_button`s), in their order.
    pub fn act(mut self, e: impl IntoElement) -> Self { self.acts.push(e.into_any_element()); self }
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
    /// Opens it.
    pub fn on(mut self, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.on = Some(crate::part::act(f)); self }
}

impl RenderOnce for Row2 {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Row2 { key, name, sub, dot, time, since, acts, show, on } = self;
        let open = on.is_some();
        let main = div().id("main").flex().flex_1().items_center().gap(T::S_2).min_w_0().h_full().px(T::S_2).rounded(T::R_ITEM);
        let main = pressed(main, Feel { hover: T::bg3(), press: T::bg3(), show, lit: None }, on).when(open, |d| d.aria_label(name.clone()));
        div().id(key).flex().flex_none().items_center().gap(T::S_1).w_full().h(T::H_ROW).pr(T::S_1).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
            .child(main.relative()
                .child(crate::find::mark(name.clone()))
                .child(div().flex_none().w(ROW2_LEAD).flex().items_center().justify_center().child(crate::lrow::dot(dot.0, dot.1)))
                .child(div().flex_1().min_w_0().flex().flex_col()
                    .child(one_line(div(), T::TX).font_weight(T::W_500).child(name))
                    .when(!sub.is_empty(), |d| d.child(words_in(one_line(div(), T::TX_META).id("sub").text_color(T::t2()), &sub))))
                .child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t2())
                    .map(|d| match since { Some(ms) => d.child(crate::elapsed("time", ms)), None => d.child(time) }))
                .child(div().flex_none().flex().text_color(T::t3()).child(ico(Ico::ChevronRight, T::IC_ROW))))
            .children(acts)
    }
}
