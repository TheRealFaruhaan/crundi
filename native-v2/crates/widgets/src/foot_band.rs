//! A band of 48 across a screen that says what is going on there (Git's
//! `.gt-band`, Files' `.fl-band`): its icon, the words (what is meant in
//! `t1`), a thin line with how far it is, and its buttons, all of them.
//! Narrow, the words stand one under the other, the line and the buttons on
//! rows of their own. By the place's own width, never the window's. `slim`:
//! Files' own, 40 high. While its work runs its icon is the spinner.

use crate::{meter_line::line, part::{ico, tone, Words}, sizes::*};
use crundi_theme::{Ico, T};
use gpui::{prelude::FluentBuilder as _, *};

/// `key`: which band it is, whatever it says: its buttons keep the keys and a
/// press while the words change. `lead`: the words that name it, in `t1`.
pub fn foot_band(key: impl Into<ElementId>, icon: Ico, lead: impl Into<Words>) -> FootBand {
    FootBand { key: key.into(), busy: false, slim: false, icon, lead: lead.into(), rest: vec![], tone: "", at: None, acts: vec![], foot: false, narrow: false }
}

#[derive(IntoElement)]
pub struct FootBand { key: ElementId, busy: bool, slim: bool, icon: Ico, lead: Words, rest: Vec<Words>, tone: &'static str, at: Option<f32>, acts: Vec<AnyElement>, foot: bool, narrow: bool }

impl FootBand {
    /// Words after the first, in `t2` ("3 of 12 files").
    pub fn words(mut self, w: impl Into<Words>) -> Self { self.rest.push(w.into()); self }
    /// The icon's tone: "warn", "bad", or "" (`t3`).
    pub fn tone(mut self, t: &'static str) -> Self { self.tone = t; self }
    /// How far it is, 0 to 1 (the line of 240 by 4).
    pub fn at(mut self, frac: f32) -> Self { self.at = Some(frac); self }
    /// Its work runs: the spinner in the icon's place.
    pub fn busy(mut self, on: bool) -> Self { self.busy = on; self }
    /// The slim one of a file list: 40 high, 12.5, its icon 14.
    pub fn slim(mut self) -> Self { self.slim = true; self }
    /// A button (28 high). All of them are drawn; too many for the line, they
    /// go on under each other.
    pub fn action(mut self, b: impl IntoElement) -> Self { self.acts.push(b.into_any_element()); self }
    /// At the foot of its screen: the hairline is above it.
    pub fn foot(mut self) -> Self { self.foot = true; self }
    /// In a narrow place (`band_narrow` of its own width).
    pub fn narrow(mut self, on: bool) -> Self { self.narrow = on; self }
}

/// Is a band this wide a narrow one? Where two columns become one (760).
pub fn band_narrow(width: Pixels) -> bool { width < T::COLS_MIN }

impl RenderOnce for FootBand {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let FootBand { key, busy, slim, icon, lead, rest, tone: t, at, acts, foot, narrow } = self;
        let name = lead.plain();
        let text = div().flex().min_w_0().text_color(T::t2()).map(|d| if slim { d.flex_1().flex_wrap().gap_x(T::S_2) } else if narrow { d.flex_1().flex_col() } else { d.flex_auto().flex_wrap().gap_x(T::S_3) })
            .child(div().min_w_0().font_weight(T::W_500).text_color(T::t1()).child(lead.el(None)).child(crate::find::mark(name.clone())))
            .children(rest.into_iter().filter(|w| !w.is_empty()).map(|w| div().min_w_0().child(crate::find::mark(w.plain())).child(w.el(None))));
        let meter = at.map(|f| div().map(|d| if narrow { d.w_full() } else { d.w(BAND_LINE_W).min_w(MLINE_MIN_W).flex_shrink_1() }).child(line(f, None, tone(t, T::t2()), BAND_LINE_H)));
        let acts = (!acts.is_empty()).then(|| div().flex().flex_wrap().justify_end().items_center().gap(T::S_2).map(|d| if narrow { d.w_full() } else { d.flex_shrink(1.).min_w_0() }).children(acts));
        div().flex().flex_none().items_center().w_full().pr(T::S_3).pl(if narrow { T::S_3 } else { T::S_4 })
            .map(|d| if slim { d.gap(T::S_2).min_h(BAND_SLIM_H).py(if narrow { T::S_2 } else { T::S_1 }) } else { d.gap(T::S_3).min_h(T::H_ROW).py(T::S_2) })
            .map(|d| if foot { d.border_t_1() } else { d.border_b_1() }).border_color(T::line()).bg(T::bg1()).text_size(if slim { T::TX_DESC } else { T::TX }).line_height(relative(T::LH))
            .when(narrow, |d| d.flex_wrap())
            .id(key).role(Role::Status).aria_label(name)
            .child(div().flex().flex_none().text_color(tone(t, T::t3())).map(|d| if busy { d.child(crate::spinner(if slim { T::IC } else { T::IC_TAB })) } else { d.child(ico(icon, if slim { T::IC } else { T::IC_TAB })) }))
            .child(text).children(meter).children(acts)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use std::{cell::RefCell, rc::Rc};

    /// A rebase that goes on, and a failure with its helps.
    struct Bands { at: usize, focus: FocusHandle, said: Rc<RefCell<Vec<&'static str>>> }
    impl Render for Bands {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let b = |k: &'static str| { let said = self.said.clone(); div().id(k).size(px(40.)).on_click(move |_, _, _| said.borrow_mut().push(k)) };
            div().w(px(900.)).child(foot_band("job", Ico::GitMerge, format!("Rebasing, {} of 5", self.at)).busy(true).action(b("Stop").track_focus(&self.focus)))
                .child(foot_band("failed", Ico::AlertCircle, "The push was refused").action(b("Pull")).action(b("Force")).action(b("Details")).action(b("Dismiss")))
        }
    }

    #[gpui::test]
    fn a_press_goes_on_while_the_words_change_and_no_button_is_lost(cx: &mut TestAppContext) {
        let said: Rc<RefCell<Vec<&'static str>>> = Default::default();
        let (v, cx) = cx.add_window_view(|_, cx| Bands { at: 2, focus: cx.focus_handle(), said: said.clone() });
        let stop = point(px(900. - 12. - 20.), px(28.));
        cx.simulate_mouse_down(stop, MouseButton::Left, Modifiers::default());
        v.update(cx, |v, cx| { v.at = 3; cx.notify(); });
        cx.run_until_parked();
        cx.simulate_mouse_up(stop, MouseButton::Left, Modifiers::default());
        cx.simulate_click(stop + point(px(0.), px(56.)), Modifiers::default());
        assert_eq!(*said.borrow(), ["Stop", "Dismiss"]);
    }
}
