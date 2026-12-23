//! A band of 48 across a screen that says what is going on there (Git's
//! `.gt-band`, Files' `.fl-band`): its icon, the words (what is meant in
//! `t1`), a thin line with how far it is, and up to three buttons. Narrow,
//! the words stand one under the other, the line and the buttons on rows of
//! their own. By the place's own width, never the window's.

use crate::{meter_line::line, part::{ico, tone, Words}, sizes::*};
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

/// The most buttons a band has.
pub const BAND_BUTTONS: usize = 3;

/// `lead`: the words that name it, in `t1`.
pub fn foot_band(icon: Ico, lead: impl Into<Words>) -> FootBand {
    FootBand { icon, lead: lead.into(), rest: vec![], tone: "", at: None, acts: vec![], foot: false, narrow: false }
}

#[derive(IntoElement)]
pub struct FootBand { icon: Ico, lead: Words, rest: Vec<Words>, tone: &'static str, at: Option<f32>, acts: Vec<AnyElement>, foot: bool, narrow: bool }

impl FootBand {
    /// Words after the first, in `t2` ("3 of 12 files").
    pub fn words(mut self, w: impl Into<Words>) -> Self { self.rest.push(w.into()); self }
    /// The icon's tone: "warn", "bad", or "" (`t3`).
    pub fn tone(mut self, t: &'static str) -> Self { self.tone = t; self }
    /// How far it is, 0 to 1 (the line of 240 by 4).
    pub fn at(mut self, frac: f32) -> Self { self.at = Some(frac); self }
    /// A button (28 high); the first three are drawn.
    pub fn action(mut self, b: impl IntoElement) -> Self { if self.acts.len() < BAND_BUTTONS { self.acts.push(b.into_any_element()); } self }
    /// At the foot of its screen: the hairline is above it.
    pub fn foot(mut self) -> Self { self.foot = true; self }
    /// In a narrow place (`band_narrow` of its own width).
    pub fn narrow(mut self, on: bool) -> Self { self.narrow = on; self }
}

/// Is a band this wide a narrow one? Where two columns become one (760).
pub fn band_narrow(width: Pixels) -> bool { width < T::COLS_MIN }

impl RenderOnce for FootBand {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let FootBand { icon, lead, rest, tone: t, at, acts, foot, narrow } = self;
        let name = lead.plain();
        let text = div().flex().min_w_0().text_color(T::t2()).map(|d| if narrow { d.flex_1().flex_col() } else { d.flex_auto().flex_wrap().gap_x(T::S_3) })
            .child(div().min_w_0().font_weight(T::W_500).text_color(T::t1()).child(lead.el(None)).child(crate::find::mark(name.clone())))
            .children(rest.into_iter().filter(|w| !w.is_empty()).map(|w| div().min_w_0().child(crate::find::mark(w.plain())).child(w.el(None))));
        let meter = at.map(|f| div().map(|d| if narrow { d.w_full() } else { d.w(BAND_LINE_W).min_w(MLINE_MIN_W).flex_shrink_1() }).child(line(f, None, tone(t, T::t2()), BAND_LINE_H)));
        let acts = (!acts.is_empty()).then(|| div().flex().flex_none().items_center().gap(T::S_2).when(narrow, |d| d.w_full().justify_end()).children(acts));
        div().flex().flex_none().items_center().w_full().gap(T::S_3).min_h(T::H_ROW).py(T::S_2).pr(T::S_3).pl(if narrow { T::S_3 } else { T::S_4 })
            .map(|d| if foot { d.border_t_1() } else { d.border_b_1() }).border_color(T::line()).bg(T::bg1()).text_size(T::TX).line_height(relative(T::LH))
            .when(narrow, |d| d.flex_wrap())
            .id(ElementId::Name(name.clone())).role(Role::Status).aria_label(name)
            .child(div().flex().flex_none().text_color(tone(t, T::t3())).child(ico(icon, T::IC_TAB)))
            .child(text).children(meter).children(acts)
    }
}
