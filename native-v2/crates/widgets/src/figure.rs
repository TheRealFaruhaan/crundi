//! A number that moves, with its last minutes as a line beside it
//! (`.sv-fig`): the words in mono, a 1.5 line of 48 by 12 with no fill, both
//! grey, `bad` once it is past its limit. `Figure` is a leaf: told a new
//! number, it draws itself again and nothing round it.

use crate::{sizes::*, spark, Series};
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};

/// What a figure shows.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Fig {
    /// "12.4%", "—" when it is not known.
    pub words: SharedString,
    /// The last minutes, oldest first; under two there is no line.
    pub line: Vec<f32>,
    /// The line's top at least (100 for a share), so a small one lies low.
    pub floor: f32,
    /// Past its limit.
    pub hot: bool,
}

impl Fig {
    pub fn new(words: impl Into<SharedString>, line: Vec<f32>) -> Self { Fig { words: words.into(), line, ..Default::default() } }
    pub fn floor(mut self, f: f32) -> Self { self.floor = f; self }
    /// Coloured once `now` reaches `limit`.
    pub fn limit(mut self, now: f32, limit: f32) -> Self { self.hot = now >= limit; self }
    /// The line's top: the highest it was, with room over it, or the floor.
    fn top(&self) -> f32 { let m = self.line.iter().copied().fold(0., f32::max); if self.floor > 0. { m.max(self.floor) } else { m * FIG_HEAD } }
    fn stroke(&self) -> Hsla { if self.hot { T::bad() } else { T::t2() } }
}

fn drawn(f: &Fig, w: Pixels, h: Pixels) -> Option<Div> {
    (f.line.len() > 1 && f.top() > 0.).then(|| div().flex_none().w(w).h(h).child(spark(vec![Series { values: f.line.clone(), max: f.top(), stroke: f.stroke(), fill: transparent_black() }], 0, None).size_full()))
}

/// The words and the line, once. `line` false: the row is too narrow for it
/// (under 560, `.sv-fig`'s container query).
pub fn figure(f: &Fig, line: bool) -> Div {
    div().flex().flex_none().items_center().gap(T::S_2)
        .child(div().font_family(T::MONO_DS).whitespace_nowrap().when(f.hot, |d| d.text_color(T::bad())).child(crate::find::mark(f.words.clone())).child(f.words.clone()))
        .children(line.then(|| drawn(f, FIG_SPARK_W, FIG_SPARK_H)).flatten())
}

/// The line alone, as wide as a row of facts takes it (160 by 20).
pub fn figure_line(f: &Fig) -> Option<Div> { drawn(f, FIG_WIDE_W, FIG_WIDE_H) }

/// A figure that keeps itself: its screen makes it once and tells it.
pub struct Figure { fig: Fig, line: bool, #[cfg(test)] drawn: usize }

impl Figure {
    pub fn new(line: bool) -> Self { Figure { fig: Fig { words: "—".into(), ..Default::default() }, line, #[cfg(test)] drawn: 0 } }
    /// The same number again draws nothing.
    pub fn set(&mut self, f: Fig, cx: &mut Context<Self>) { if f != self.fig { self.fig = f; cx.notify(); } }
    pub fn show_line(&mut self, on: bool, cx: &mut Context<Self>) { if on != self.line { self.line = on; cx.notify(); } }
    pub fn fig(&self) -> &Fig { &self.fig }
}

impl Render for Figure {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        #[cfg(test)] { self.drawn += 1; }
        figure(&self.fig, self.line)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn hot_at_its_limit_and_a_top_over_the_highest() {
        assert!(!Fig::new("79%", vec![]).limit(79., 80.).hot && Fig::new("80%", vec![]).limit(80., 80.).hot);
        assert_eq!(Fig::new("", vec![10., 40.]).top(), 50.);
        assert_eq!((Fig::new("", vec![10., 40.]).floor(100.).top(), Fig::new("", vec![10., 140.]).floor(100.).top()), (100., 140.));
        // No line from one number, nor from nothing but zeros.
        assert!(figure_line(&Fig::new("", vec![1.])).is_none() && figure_line(&Fig::new("", vec![0., 0.])).is_none());
    }

    #[gpui::test]
    fn the_same_number_draws_nothing(cx: &mut TestAppContext) {
        let (v, cx) = cx.add_window_view(|_, _| Figure::new(true));
        let drawn = |cx: &mut VisualTestContext| { cx.run_until_parked(); v.read_with(cx, |v, _| v.drawn) };
        let first = drawn(cx);
        v.update(cx, |v, cx| v.set(Fig::new("4%", vec![1., 2.]), cx));
        assert_eq!(drawn(cx), first + 1);
        v.update(cx, |v, cx| v.set(Fig::new("4%", vec![1., 2.]), cx));
        assert_eq!(drawn(cx), first + 1);
    }
}
