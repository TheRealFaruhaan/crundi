//! DS › Empty (`.ds-empty`, `CrundiDS.empty`): a 20 icon `t3`, a title
//! 13/500 8 under it, at most one line 12.5 `t2` 4 under that, and the buttons
//! that fill it 16 under, 8 apart, in the middle of what it is put in.
//! (`w::empty(text)` is the older line of words alone; it goes with its last
//! caller.)

use crate::part::ico;
use crate::sizes::*;
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

pub fn empty_state(title: impl Into<SharedString>) -> EmptyState { EmptyState { title: title.into(), icon: None, body: "".into(), acts: vec![] } }

#[derive(IntoElement)]
pub struct EmptyState { title: SharedString, icon: Option<Ico>, body: SharedString, acts: Vec<AnyElement> }

impl EmptyState {
    pub fn icon(mut self, i: Ico) -> Self { self.icon = Some(i); self }
    /// Its one line.
    pub fn body(mut self, t: impl Into<SharedString>) -> Self { self.body = t.into(); self }
    /// A button under it (`w::primary` for the one that fills it, `w::button`).
    pub fn action(mut self, b: impl IntoElement) -> Self { self.acts.push(b.into_any_element()); self }
}

impl RenderOnce for EmptyState {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let EmptyState { title, icon, body, acts } = self;
        let w = |size: Pixels| size * CH_SANS * EMPTY_CH;
        div().flex().flex_1().flex_col().items_center().justify_center().min_w_0().p(T::S_6).text_align(TextAlign::Center)
            .when_some(icon, |d, i| d.child(div().flex_none().mb(T::S_2).text_color(T::t3()).child(ico(i, T::IC_EMPTY))))
            // (Its words can be found, as the web's cruFindText finds any.)
            .child(div().relative().max_w(w(T::TX)).text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(crate::find::mark(title.clone())).child(title))
            .when(!body.is_empty(), |d| d.child(div().max_w(w(T::TX_DESC)).mt(T::S_1).text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(body)))
            .when(!acts.is_empty(), |d| d.child(div().flex().flex_wrap().justify_center().gap(T::S_2).mt(T::S_4).children(acts)))
    }
}
