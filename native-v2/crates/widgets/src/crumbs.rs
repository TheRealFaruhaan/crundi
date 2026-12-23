//! DS › Screen bar and breadcrumb (`.ds-bar`, `.ds-crumbs`,
//! `CrundiDS.crumbs`). The bar over a screen: 48, 16 before and 12 after, 12
//! apart, a hairline under; the crumbs, a space, the meta (12 `t3` with `t1`
//! figures, 16 apart, 1 by 20 `line` separators) and the bar's buttons. The
//! crumbs: a 15 icon `t3`, the earlier steps 13 `t2` as buttons, "/" `t3`,
//! where one is 13/500, 8 apart; each gives way with an ellipsis.

use crate::part::{ico, ring_on, Act, Show, Words};
use crate::sizes::*;
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

/// One step of the way: its words, and what a press on it does (the last one
/// is where one is, and does nothing).
#[derive(Clone)]
pub struct Crumb { words: Words, on: Option<Act>, tip: SharedString, show: Show }

/// `crumb("Factories", go)`.
pub fn crumb(words: impl Into<Words>, f: impl Fn(&mut Window, &mut App) + 'static) -> Crumb { Crumb { words: words.into(), on: Some(crate::part::act(f)), tip: "".into(), show: Show::Live } }
/// Where one is.
pub fn crumb_here(words: impl Into<Words>) -> Crumb { Crumb { words: words.into(), on: None, tip: "".into(), show: Show::Live } }

impl Crumb {
    pub fn tip(mut self, t: impl Into<SharedString>) -> Self { self.tip = t.into(); self }
    pub fn show(mut self, s: Show) -> Self { self.show = s; self }
}

/// The way here, its first step's icon before it.
pub fn crumbs(key: impl Into<ElementId>, icon: Option<Ico>, list: Vec<Crumb>) -> Stateful<Div> {
    let last = list.len().saturating_sub(1);
    let mut d = div().id(key).role(Role::Navigation).aria_label("Breadcrumb").flex().items_center().gap(T::S_2).min_w_0().text_size(T::TX).line_height(relative(T::LH))
        .when_some(icon, |d, i| d.child(div().flex_none().flex().text_color(T::t3()).child(ico(i, T::IC_TAB))));
    for (i, c) in list.into_iter().enumerate() {
        if i > 0 { d = d.child(div().flex_none().text_color(T::t3()).child("/")); }
        let step = div().id(i).relative().min_w_0().rounded(T::R_KEY).child(crate::find::mark(c.words.plain()));
        let step = match (i == last, c.on) {
            (false, on) => step.text_color(if matches!(c.show, Show::Hover | Show::Press) { T::t1() } else { T::t2() })
                .when(c.show == Show::Focus, |d| { let mut d = d; let s = ring_on(StyleRefinement::default(), T::bg0()); d.style().background = s.background; d.style().box_shadow = s.box_shadow; d })
                .when_some(on, |d, on| d.cursor_pointer().tab_index(0).role(Role::Button).aria_label(c.words.plain()).hover(|s| s.text_color(T::t1())).active(|s| s.text_color(T::t1()))
                    .focus_visible(|s| ring_on(s, T::bg0())).on_click(move |_, w, cx| on(w, cx))),
            (true, _) => step.font_weight(T::W_500).text_color(T::t1()),
        };
        // The ellipsis on a box inside: a box that clips would cut the ring.
        d = d.child(crate::tip(step, c.tip).child(div().min_w_0().truncate().child(c.words.el(None))));
    }
    d
}

/// The bar over a screen: `page_bar().child(crumbs(…)).child(bar_space()).child(bar_meta(…)).child(button)`.
pub fn page_bar() -> Div {
    div().flex().flex_none().items_center().gap(T::S_3).w_full().min_w_0().h(T::H_ROW).pl(T::S_4).pr(T::S_3).border_b_1().border_color(T::line()).text_color(T::t1())
}

/// What pushes the rest of a bar to its end.
pub fn bar_space() -> Div { div().flex_1().min_w_0() }

/// The bar's figures, a separator between the groups.
pub fn bar_meta(groups: Vec<Vec<Words>>) -> Div {
    let mut d = div().flex().flex_none().items_center().gap(T::S_4).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).whitespace_nowrap();
    for (i, g) in groups.into_iter().enumerate() {
        if i > 0 { d = d.child(div().flex_none().w(px(1.)).h(BAR_SEP_H).bg(T::line())); }
        d = d.children(g.into_iter().map(|w| div().child(w.el(Some(T::t1())))));
    }
    d
}
