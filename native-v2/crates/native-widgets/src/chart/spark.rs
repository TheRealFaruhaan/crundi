//! The spark (9.8 `spark`): a 2 px line with no axes, 24 high under a
//! metric or on its own, 44 × 14 in a chip.

use crate::eval::{s, Eval};
use crate::look;
use crate::sizes::SPARK_H;
use crundi_core::nw_format::to_number;
use crundi_theme::T;
use gpui::*;
use serde_json::Value;
use std::rc::Rc;

/// The most points a line has (the web's).
const POINTS: usize = 2000;

#[derive(Clone, Debug, PartialEq)]
pub struct Spark { ys: Rc<Vec<Option<f64>>>, tone: SharedString }

impl Spark {
    /// The one of a metric or a series: its values, a path to them or a list.
    pub fn of(values: Option<&Value>, tone: Option<&str>, ev: &Eval) -> Spark {
        let list = match values { Some(Value::String(p)) => ev.path(p), v => v.cloned() };
        Spark::made(match list { Some(Value::Array(a)) => a.iter().map(to_number).collect(), _ => vec![] }, tone)
    }
    fn made(mut ys: Vec<Option<f64>>, tone: Option<&str>) -> Spark {
        if ys.len() > POINTS { ys.drain(..ys.len() - POINTS); }
        Spark { ys: Rc::new(ys), tone: tone.unwrap_or("t2").to_string().into() }
    }
    /// A chart of kind "spark": its first series.
    pub fn read(p: &Value, ev: &Eval) -> Spark {
        let first = match p.get("series") { Some(Value::Array(a)) => a.first(), x => x };
        let tone = first.and_then(|x| s(x, "tone"));
        match (first.and_then(|x| x.get("values")), first.and_then(|x| s(x, "y"))) {
            (Some(v), _) => Spark::of(Some(v), tone, ev),
            (None, Some(y)) => Spark::made(ev.rows(p.get("items"), None, false).iter().map(|r| r.v.get(y).and_then(to_number)).collect(), tone),
            _ => Spark::made(vec![], tone),
        }
    }
    fn at(&self, h: Pixels) -> Canvas<()> {
        let (ys, color) = (self.ys.clone(), colour(&self.tone));
        canvas(|_, _, _| {}, move |b, _, window, _| {
            // The line stays 1 inside the box's sides, so its round ends do.
            let lines = lines(&ys, f32::from(b.size.width) - 2., f32::from(b.size.height));
            let o = point(b.origin.x + px(1.), b.origin.y);
            for l in &lines { look::stroke(window, o, l, 2., color, true); }
        }).h(h)
    }
    pub fn draw(&self) -> Canvas<()> { self.at(SPARK_H).w_full() }
    pub fn chip(&self) -> Canvas<()> { self.at(px(14.)).w(px(44.)).flex_none() }
}

/// The line's parts in a box, a missing value a break.
fn lines(ys: &[Option<f64>], w: f32, h: f32) -> Vec<Vec<(f32, f32)>> {
    let known = || ys.iter().flatten().copied();
    if known().count() < 2 { return vec![]; }
    let (lo, hi) = (known().fold(f64::INFINITY, f64::min), known().fold(f64::NEG_INFINITY, f64::max));
    let k = if hi > lo { hi - lo } else { 1. };
    let step = w / (ys.len() - 1) as f32;
    let pad = h / 12.;
    let mut out: Vec<Vec<(f32, f32)>> = vec![vec![]];
    for (i, y) in ys.iter().enumerate() {
        match y {
            Some(y) => out.last_mut().expect("one at least").push((i as f32 * step, h - pad - ((y - lo) / k) as f32 * (h - 2. * pad))),
            None => out.push(vec![]),
        }
    }
    out.retain(|l| l.len() > 1);
    out
}

/// A chart's colour by its name (`.wv-c-<name>`): a series, a status, a text colour.
pub fn colour(name: &str) -> Hsla {
    match name {
        "ok" => T::ok(), "warn" => T::warn(), "bad" => T::bad(), "t1" => T::t1(), "t2" => T::t2(),
        _ => match name.strip_prefix("series-").and_then(|n| n.parse::<usize>().ok()) { Some(n @ 1..=8) => T::series(n - 1), _ => T::t3() },
    }
}

#[cfg(test)]
mod tests {
    use super::lines;

    #[test]
    fn a_missing_value_breaks_the_line() {
        let l = lines(&[Some(0.), Some(10.), None, Some(5.), Some(5.)], 40., 24.);
        assert_eq!(l, vec![vec![(0., 22.), (10., 2.)], vec![(30., 12.), (40., 12.)]]);
        assert!(lines(&[Some(1.), None], 40., 24.).is_empty());
    }
}
