//! A number that moves, with its last minutes as a line beside it
//! (`.sv-fig`): the words in mono, a 1.5 line of 48 by 12 with no fill, both
//! grey, `bad` once it is past its limit (`warns`: `warn`, Docker's). `Figure` is a leaf: told a new
//! number, it draws itself again and nothing round it. `chart`: Docker's larger
//! one, two series in the last 90 samples.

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
    /// Past its limit, and the tone it takes then ("" is `bad`).
    pub hot: bool,
    pub tone: &'static str,
}

impl Fig {
    pub fn new(words: impl Into<SharedString>, line: Vec<f32>) -> Self { Fig { words: words.into(), line, ..Default::default() } }
    pub fn floor(mut self, f: f32) -> Self { self.floor = f; self }
    /// Coloured once `now` reaches `limit`.
    pub fn limit(mut self, now: f32, limit: f32) -> Self { self.hot = now >= limit; self }
    /// Coloured once `now` is over `limit` (Docker's 90%).
    pub fn over(mut self, now: f32, limit: f32) -> Self { self.hot = now > limit; self }
    /// `warn` past its limit, not `bad`.
    pub fn warns(mut self) -> Self { self.tone = "warn"; self }
    fn hot_fg(&self) -> Hsla { crate::part::tone(self.tone, T::bad()) }
    /// The line's top: the highest it was, with room over it, or the floor.
    fn top(&self) -> f32 { let m = self.line.iter().copied().fold(0., f32::max); if self.floor > 0. { m.max(self.floor) } else { m * FIG_HEAD } }
    fn stroke(&self) -> Hsla { if self.hot { self.hot_fg() } else { T::t2() } }
}

fn drawn(f: &Fig, w: Pixels, h: Pixels) -> Option<Div> {
    (f.line.len() > 1 && f.top() > 0.).then(|| div().flex_none().w(w).h(h).child(spark(vec![Series { values: f.line.clone(), max: f.top(), stroke: f.stroke(), fill: transparent_black() }], 0, None).size_full()))
}

/// The words and the line, once. `line` false: the row is too narrow for it
/// (under 560, `.sv-fig`'s container query).
pub fn figure(f: &Fig, line: bool) -> Div {
    div().flex().flex_none().items_center().gap(T::S_2)
        .child(div().font_family(T::MONO_DS).whitespace_nowrap().when(f.hot, |d| d.text_color(f.hot_fg())).child(crate::find::mark(f.words.clone())).child(f.words.clone()))
        .children(line.then(|| drawn(f, FIG_SPARK_W, FIG_SPARK_H)).flatten())
}

/// The line alone, as wide as a row of facts takes it (160 by 20).
pub fn figure_line(f: &Fig) -> Option<Div> { drawn(f, FIG_WIDE_W, FIG_WIDE_H) }

/// Where the last samples stand in a chart `w` wide: 90 across it, the newest
/// at its right edge; `max` 4 under the top, nothing 2 over the foot (the
/// web's `sparkPath`).
fn chart_points(values: &[f32], max: f32, w: f32) -> Vec<(f32, f32)> {
    let v = &values[values.len().saturating_sub(CHART_SAMPLES)..];
    if v.len() < 2 { return vec![]; }
    let (max, step, h) = (if max > 0. { max } else { 1. }, w / (CHART_SAMPLES - 1) as f32, f32::from(CHART_H));
    let last = v.len() - 1;
    v.iter().enumerate().map(|(i, v)| (w - (last - i) as f32 * step, h - 2. - v.min(max) / max * (h - 6.))).collect()
}

/// Docker's chart (`.dk-spark`): 60 high, as wide as its place; one or two
/// series of the last 90 samples on one scale, 1.5 with no fill, `t2` and
/// `t3`, over a dashed line at the half. `over`: past its limit, the first is
/// `warn`.
pub fn chart(a: Vec<f32>, b: Vec<f32>, max: f32, over: bool) -> Div {
    div().w_full().min_w_0().h(CHART_H).child(canvas(|_, _, _| (), move |r, _, window, _| {
        let at = |x: f32, y: f32| point(r.left() + px(x), r.top() + px(y));
        let (w, half) = (f32::from(r.size.width), f32::from(CHART_H) / 2.);
        let mut mid = PathBuilder::stroke(px(1.)).dash_array(&CHART_DASH);
        mid.move_to(at(0., half));
        mid.line_to(at(w, half));
        if let Ok(p) = mid.build() { window.paint_path(p, T::line()); }
        for (v, c) in [(&b, T::t3()), (&a, if over { T::warn() } else { T::t2() })] {
            let pts = chart_points(v, max, w);
            let Some(first) = pts.first() else { continue };
            let mut line = PathBuilder::stroke(T::CHART_STROKE);
            line.move_to(at(first.0, first.1));
            for p in &pts[1..] { line.line_to(at(p.0, p.1)); }
            if let Ok(p) = line.build() { window.paint_path(p, c); }
        }
    }).size_full())
}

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
        let docker = |now| Fig::new("", vec![]).over(now, 90.).warns();
        assert!(!docker(90.).hot && docker(91.).hot && docker(91.).hot_fg() == T::warn());
        // The newest of a chart at the right edge, 90 across it.
        assert_eq!(chart_points(&[0., 50., 100.], 100., 89.), vec![(87., 58.), (88., 31.), (89., 4.)]);
        assert_eq!((chart_points(&[1.; 200], 1., 89.)[0], chart_points(&[1.], 1., 89.).len()), ((0., 4.), 0));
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
