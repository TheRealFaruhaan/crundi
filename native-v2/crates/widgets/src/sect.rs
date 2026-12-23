//! DS › Section head (`.ds-sect`, `CrundiDS.sect`): "Earlier runs 12". 32
//! high with 8 under it, 12 `t2`, the count mono `t3`; one that folds has a 12
//! chevron, turned while folded, and is a button the head's width less what
//! stands at the right (tools or a word). No hairline under it.

use crate::part::{ico, pressed, Act, Feel, Show};
use crate::sizes::*;
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

pub fn sect(key: impl Into<ElementId>, title: impl Into<SharedString>) -> Sect {
    Sect { key: key.into(), title: title.into(), n: "".into(), open: None, right: None, show: Show::Live, on: None }
}

#[derive(IntoElement)]
pub struct Sect { key: ElementId, title: SharedString, n: SharedString, open: Option<bool>, right: Option<AnyElement>, show: Show, on: Option<Act> }

impl Sect {
    /// Its count.
    pub fn n(mut self, n: impl ToString) -> Self { self.n = n.to_string().into(); self }
    /// It folds: open or not, and what a press does.
    pub fn folds(mut self, open: bool, f: impl Fn(&mut Window, &mut App) + 'static) -> Self { self.open = Some(open); self.on = Some(crate::part::act(f)); self }
    /// At the right: a word (`t3`) or tools, 2 apart.
    pub fn right(mut self, e: impl IntoElement) -> Self { self.right = Some(e.into_any_element()); self }
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
}

impl RenderOnce for Sect {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let Sect { key, title, n, open, right, show, on } = self;
        // Its words light under the pointer, not its ground; a press fills it.
        let lit = show == Show::Hover;
        let tg = div().id("fold").relative().flex().flex_1().items_center().gap(GAP_6).min_w_0().h_full().rounded(T::R_CTL)
            .when_some(open, |d, o| d.px(T::S_1).aria_expanded(o));
        let none = transparent_black();
        let tg = pressed(tg, Feel { hover: none, press: T::bg2(), show }, on).when(open.is_some(), |d| d.aria_label(title.clone()).hover(|s| s.text_color(T::t1())));
        div().id(key).flex().flex_none().items_center().gap(T::S_2).min_w_0().w_full().h(T::H_CTL).mb(T::S_2)
            .text_size(T::TX_META).line_height(relative(T::LH)).text_color(if lit { T::t1() } else { T::t2() })
            .child(tg.child(crate::find::mark(title.clone()))
                .when_some(open, |d, o| d.child(div().flex_none().flex().text_color(T::t3()).child(ico(if o { Ico::ChevronDown } else { Ico::ChevronRight }, T::IC_CHEV))))
                .child(div().min_w_0().truncate().child(title))
                .when(!n.is_empty(), |d| d.child(div().flex_none().font_family(T::MONO_DS).text_color(T::t3()).child(n))))
            .when_some(right, |d, r| d.child(div().flex_none().flex().items_center().gap(T::S_05).ml_auto().text_color(T::t3()).whitespace_nowrap().child(r)))
    }
}
