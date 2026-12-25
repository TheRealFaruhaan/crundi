//! Ports the native widgets' chart scales and pure chart rules (redesign-8-3.md 9.5; DS "One chart look") from
//! app/vendor/crundi-native-widgets.js: niceTicks and xLabelIndexes (Android's NChartData.niceScale and
//! xLabelIndices), held by scripts/fixtures/native-widgets/chart-ticks.json, every case; the label fit of drawChart
//! (Android's labelsFit); colourOf as a swatch index or name; chartModel's fold of the ninth and later series (and
//! a pie's eighth and later slices) into "Other"; drawHBars' sums and row height; and the scatter's `pick`.
//!
//! Left to the caller (drawChart, drawPie and legendOf do it, nothing here does):
//! - what [`nice_ticks`] is given: with `stacked`, the sums of each point's values, those from 0 up and those under it
//!   apart; then each reference line's value; then `yMin` and `yMax` in place of the ends, before the call and again
//!   on the answer's `lo` and `hi`;
//! - an axis whose ends are the same once `yMin` and `yMax` are put in place of the answer's: the range is 1 before
//!   anything is divided by it;
//! - a drawn pie takes only the slices above 0, and its whole is their sum; its legend has all of them, and a share
//!   there is of the sum of all.

use serde_json::Value;

/// The nice steps' mantissas: 1, 2, 2.5 or 5 × 10ⁿ.
const NICE: [f64; 4] = [1.0, 2.0, 2.5, 5.0];
/// The width of one character of the 11 px mono axis labels, so labels are placed without measuring.
pub const CH: f64 = 6.6;
/// At most this many series (and slices) are drawn, the rest as one "Other".
pub const SERIES: usize = 8;
/// A scatter's pick reaches this far from a point.
pub const PICK_REACH: f64 = 24.0;

/// An axis: its ends, its step and its ticks.
#[derive(Clone, Debug, PartialEq)]
pub struct Ticks {
    pub lo: f64,
    pub hi: f64,
    pub step: f64,
    pub ticks: Vec<f64>,
}

/// JavaScript's Number(x.toPrecision(12)), with -0 made 0: the step's and the ticks' float noise gone. A number exactly
/// between two of 12 digits goes away from zero, where Rust's own digits go to the even one.
fn tidy(x: f64) -> f64 {
    // Exactly between: 13 digits, the last a 5, and nothing after them (no double has more than 767).
    let half = |x: f64| {
        let d = format!("{x:.12e}");
        d.split_once('e').is_some_and(|(m, _)| m.ends_with('5')) && {
            let all = format!("{x:.766e}");
            let (m, _) = all.split_once('e').unwrap_or((&all, ""));
            m.trim_end_matches('0').trim_start_matches('-').len() == 14
        }
    };
    // The next number out is past the half, and so near it that the 12 digits are the ones wanted.
    let out = if !half(x) { x } else if x > 0.0 { x.next_up() } else { x.next_down() };
    let r: f64 = format!("{out:.11e}").parse().unwrap_or(x);
    if r == 0.0 { 0.0 } else { r }
}

/// The axis over [lo, hi] in 3 to 5 nice steps (niceTicks): the smallest step of 1, 2, 2.5 or 5 × 10ⁿ that covers
/// the range in at most 5. `zero` (bars and areas with no yMin) takes in 0 first; an empty range is lo ± 10%
/// (0 gives 0 to 1). Values nearer than the 12 digits a tick is written with (0.3 beside 0.1 + 0.2) are one value: no
/// step between them can be written.
pub fn nice_ticks(lo: f64, hi: f64, zero: bool) -> Ticks {
    let (mut lo, mut hi) = if lo.is_finite() && hi.is_finite() { (lo, hi) } else { (0.0, if zero { 1.0 } else { 0.0 }) };
    if lo > hi {
        std::mem::swap(&mut lo, &mut hi);
    }
    if zero {
        lo = lo.min(0.0);
        hi = hi.max(0.0);
    }
    if hi - lo <= lo.abs().max(hi.abs()) * 1e-12 {
        hi = lo;
    }
    if lo == hi {
        if lo == 0.0 {
            hi = 1.0;
        } else {
            let d = lo.abs() * 0.1;
            lo -= d;
            hi += d;
            if zero {
                lo = lo.min(0.0);
                hi = hi.max(0.0);
            }
        }
    }
    // 5e-324 is the smallest number there is: a range under it has no step of its own.
    let mut e = (((hi - lo) / 5.0).log10().floor() as i32).max(-324);
    while e < 400 {
        for m in NICE {
            // Read and not worked out: 10 to the -309 or less by `powi` is 1 over infinity, a step of 0.
            let step = tidy(format!("{m}e{e}").parse().unwrap_or(0.0));
            if step == 0.0 {
                continue;
            }
            let a = (lo / step + 1e-9).floor();
            let b = (hi / step - 1e-9).ceil();
            if b - a > 5.0 {
                continue;
            }
            // Past the largest number there is.
            if !(a * step).is_finite() || !(b * step).is_finite() {
                break;
            }
            let ticks = (a as i64..=b as i64).map(|k| tidy(k as f64 * step)).collect();
            return Ticks { lo: tidy(a * step), hi: tidy(b * step), step, ticks };
        }
        e += 1;
    }
    Ticks { lo, hi, step: hi - lo, ticks: vec![lo, hi] }
}

/// Which of n points carry an x label when `fit` labels fit (xLabelIndexes): the first and the last always, the
/// rest at an even step so 3 to 5 show; a category axis shows every one when all fit.
pub fn x_label_indexes(n: usize, fit: f64, category: bool) -> Vec<usize> {
    if n == 0 {
        return Vec::new();
    }
    if n == 1 {
        return vec![0];
    }
    let fit = match fit.floor() {
        f if !f.is_nan() && f != 0.0 => f.max(0.0) as usize,
        _ => 2,
    };
    let cap = (if category { n } else { 5 }).min(n).min(fit).max(2);
    if cap >= n {
        return (0..n).collect();
    }
    if cap < 3 {
        return vec![0, n - 1];
    }
    for k in (3..=cap).rev() {
        if (n - 1) % (k - 1) == 0 {
            return (0..k).map(|j| j * (n - 1) / (k - 1)).collect();
        }
    }
    let st = (n - 1).div_ceil(cap - 1);
    let mut out: Vec<usize> = (0..n - 1).step_by(st).collect();
    if out.len() > 1 && (n - 1 - out[out.len() - 1]) as f64 <= st as f64 / 2.0 {
        out.pop();
    }
    out.push(n - 1);
    out
}

/// How many x labels fit a plot this wide (drawChart; Android's labelsFit): its width over the longest label's
/// characters × 6.6 + 12, at least 1.
pub fn labels_fit(plot_width: f64, longest: usize) -> usize {
    ((plot_width / (longest.max(1) as f64 * CH + 12.0)).floor() as usize).max(1)
}

/// What a series, a slice or a mark is drawn in: a series index (0 to 7, the renderer's series colour), a tone, or
/// the colour of "Other". Never a colour itself.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Swatch {
    Series(usize),
    Ok,
    Warn,
    Bad,
    T2,
    Other,
}

impl Swatch {
    /// The web's name: "series-1" … "series-8", "ok", "warn", "bad", "t2", "other".
    pub fn key(self) -> String {
        match self {
            Swatch::Series(i) => format!("series-{}", i + 1),
            Swatch::Ok => "ok".into(),
            Swatch::Warn => "warn".into(),
            Swatch::Bad => "bad".into(),
            Swatch::T2 => "t2".into(),
            Swatch::Other => "other".into(),
        }
    }
}

/// The swatch of the i-th series or slice (colourOf): its own `tone` when it names a series colour or ok, warn,
/// bad, t2; else series i for the first 8, then Other.
pub fn colour_of(tone: Option<&str>, i: usize) -> Swatch {
    let own = tone.and_then(|t| match t {
        "ok" => Some(Swatch::Ok),
        "warn" => Some(Swatch::Warn),
        "bad" => Some(Swatch::Bad),
        "t2" => Some(Swatch::T2),
        _ => t.strip_prefix("series-").and_then(|n| n.parse::<usize>().ok()).filter(|n| (1..=SERIES).contains(n) && t.len() == 8).map(|n| Swatch::Series(n - 1)),
    });
    own.unwrap_or(if i < SERIES { Swatch::Series(i) } else { Swatch::Other })
}

/// One series of a chart's model: its values by point (`ys`), or its own [x, y] points (`pts`).
#[derive(Clone, Debug, PartialEq)]
pub struct Series {
    pub name: String,
    pub swatch: Swatch,
    pub ys: Vec<Option<f64>>,
    pub pts: Option<Vec<(Value, Option<f64>)>>,
}

/// One slice of a pie.
#[derive(Clone, Debug, PartialEq)]
pub struct Slice {
    pub label: String,
    pub value: f64,
    pub swatch: Swatch,
}

/// More than 8 series: the first 8 and "Other", the sum of the rest at each point (none where all of them have
/// none; their own points are left out), as chartModel.
pub fn fold_series(mut series: Vec<Series>) -> Vec<Series> {
    if series.len() <= SERIES {
        return series;
    }
    let rest = series.split_off(SERIES);
    let n = rest.iter().map(|s| s.ys.len()).max().unwrap_or(0);
    let ys = (0..n)
        .map(|j| rest.iter().fold(None, |a: Option<f64>, s| match s.ys.get(j).copied().flatten() {
            Some(y) => Some(a.unwrap_or(0.0) + y),
            None => a,
        }))
        .collect();
    series.push(Series { name: "Other".into(), swatch: Swatch::Other, ys, pts: None });
    series
}

/// More than 8 slices: the first 7 and "Other", the sum of the rest, as chartModel.
pub fn fold_slices(mut slices: Vec<Slice>) -> Vec<Slice> {
    if slices.len() <= SERIES {
        return slices;
    }
    let rest: f64 = slices.split_off(SERIES - 1).iter().map(|s| s.value).sum();
    slices.push(Slice { label: "Other".into(), value: rest, swatch: Swatch::Other });
    slices
}

/// The longest horizontal bar's value (drawHBars' max): stacked, the largest sum of a row's positive values; else
/// the largest value; at least 0.
pub fn hbar_max(series: &[Series], n: usize, stacked: bool) -> f64 {
    let y = |s: &Series, i: usize| s.ys.get(i).copied().flatten().unwrap_or(0.0);
    (0..n).fold(0.0, |max: f64, i| if stacked { max.max(series.iter().map(|s| y(s, i).max(0.0)).sum()) } else { series.iter().fold(max, |m, s| m.max(y(s, i))) })
}

/// A horizontal bar row's total, shown at its end when stacked or one series: the sum of its values (none as 0).
pub fn hbar_total(series: &[Series], i: usize) -> f64 {
    series.iter().map(|s| s.ys.get(i).copied().flatten().unwrap_or(0.0)).sum()
}

/// A horizontal bar row's height: 28, or 12 + 6 a series for several side by side.
pub fn hbar_row_height(series: usize, stacked: bool) -> f64 {
    if series > 1 && !stacked { (12.0 + series as f64 * 6.0).max(28.0) } else { 28.0 }
}

/// The scatter's pick: the point nearest (px, py) within 24, the first of equals; points as drawn (x, y).
pub fn pick(points: &[(f64, f64)], px: f64, py: f64) -> Option<usize> {
    let mut best = None;
    let mut bd = PICK_REACH * PICK_REACH;
    for (i, (x, y)) in points.iter().enumerate() {
        let d = (x - px) * (x - px) + (y - py) * (y - py);
        if d < bd {
            bd = d;
            best = Some(i);
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{json, near};

    #[test]
    fn chart_ticks_fixture() {
        let f = json("native-widgets/chart-ticks.json");
        let mut wrong = Vec::new();
        let mut n = 0;
        for c in f["yTicks"].as_array().unwrap() {
            n += 1;
            let got = nice_ticks(c["lo"].as_f64().unwrap(), c["hi"].as_f64().unwrap(), c["zero"].as_bool().unwrap()).ticks;
            let want: Vec<f64> = c["expect"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap()).collect();
            if got.len() != want.len() || got.iter().zip(&want).any(|(g, w)| !near(*g, *w)) {
                wrong.push(format!("yTicks {c}: {got:?}"));
            }
        }
        for c in f["xLabels"].as_array().unwrap() {
            n += 1;
            let got = x_label_indexes(c["n"].as_u64().unwrap() as usize, c["fit"].as_f64().unwrap(), c["category"].as_bool().unwrap());
            let want: Vec<usize> = c["expect"].as_array().unwrap().iter().map(|v| v.as_u64().unwrap() as usize).collect();
            if got != want {
                wrong.push(format!("xLabels {c}: {got:?}"));
            }
        }
        assert!(wrong.is_empty(), "{} of {n} wrong:\n{}", wrong.len(), wrong.join("\n"));
        assert_eq!(n, 32);
    }

    #[test]
    fn ticks_are_tidy() {
        let t = nice_ticks(0.0, 0.3, false);
        assert_eq!(t.ticks, vec![0.0, 0.1, 0.2, 0.3]);
        assert_eq!((t.lo, t.hi, t.step), (0.0, 0.3, 0.1));
        assert_eq!(nice_ticks(f64::NAN, 3.0, true).ticks, vec![0.0, 0.2, 0.4, 0.6, 0.8, 1.0]);
        assert_eq!(nice_ticks(47.0, 3.0, true).ticks, vec![0.0, 10.0, 20.0, 30.0, 40.0, 50.0]);
        assert_eq!(x_label_indexes(0, 9.0, false), Vec::<usize>::new());
        assert_eq!(x_label_indexes(7, 0.0, false), vec![0, 6]);
    }

    /// Ticks exactly between two at 12 digits, and ranges close to the smallest number: as the web's, to the digit.
    #[test]
    fn ticks_of_large_and_of_tiny_ranges() {
        let f = json("port-repairs.json");
        let cases = f["ticks"].as_array().unwrap();
        assert_eq!(cases.len(), 7);
        for c in cases {
            let n = |v: &Value| v.as_f64().unwrap();
            let e = &c["expect"];
            let want = Ticks { lo: n(&e["lo"]), hi: n(&e["hi"]), step: n(&e["step"]), ticks: e["ticks"].as_array().unwrap().iter().map(n).collect() };
            assert_eq!(nice_ticks(n(&c["lo"]), n(&c["hi"]), false), want, "{} to {}", c["lo"], c["hi"]);
        }
        assert_eq!((tidy(100000000002.5), tidy(-100000000002.5), tidy(2.5), tidy(-0.0)), (100000000003.0, -100000000003.0, 2.5, 0.0));
        // Not halves, though their 13 digits end in 5: just under one, just over one.
        assert_eq!((tidy(100000000002.5f64.next_down()), tidy(100000000001.5f64.next_up())), (100000000002.0, 100000000002.0));
    }

    /// Every range has an end to its search, a step that is not 0, and ticks that are numbers.
    #[test]
    fn no_range_is_without_a_step() {
        for (lo, hi) in [(0.0, 5e-324), (0.0, 2e-323), (-5e-324, 5e-324), (5e-324, 1e-323), (2.0, 2.0f64.next_up()), (1e300, 1e300f64.next_up()), (1e308, f64::MAX)] {
            let t = nice_ticks(lo, hi, false);
            assert!(t.step > 0.0 && t.lo <= lo && t.hi >= hi && t.lo < t.hi, "{lo} to {hi}: {t:?}");
            assert!((1..=6).contains(&t.ticks.len()) && t.ticks.iter().all(|x| x.is_finite()), "{lo} to {hi}: {t:?}");
        }
    }

    /// Two values nearer than 12 digits are one, and its axis is 10% wide each way: as the web's, to the digit.
    #[test]
    fn nearly_equal_values_are_one() {
        let ends = |lo: f64, hi: f64, zero: bool| { let t = nice_ticks(lo, hi, zero); (t.lo, t.hi, t.step) };
        assert_eq!(ends(0.3, 0.1 + 0.2, false), (0.26, 0.34, 0.02));
        assert_eq!(ends(0.3, 0.1 + 0.2, true), (0.0, 0.3, 0.1));
        assert_eq!(ends(-0.3, -0.1 - 0.2, true), (-0.3, 0.0, 0.1));
        assert_eq!(ends(1e16, 1e16 + 2.0, false), (9e15, 1.1e16, 5e14));
        assert_eq!(ends(1e308, f64::MAX, true), (0.0, f64::MAX, f64::MAX), "no step past the largest number");
        // Apart at the 12th digit: two values.
        assert_eq!(ends(1.0, 1.00000000002, false), (1.0, 1.00000000002, 5e-12));
    }

    #[test]
    fn labels_fit_the_shared_rule() {
        assert_eq!(labels_fit(330.0, 6), 6);
        assert_eq!(labels_fit(300.0, 6), 5);
        assert_eq!(labels_fit(10.0, 0), 1);
    }

    #[test]
    fn swatches_are_indices_or_names() {
        assert_eq!(colour_of(None, 0), Swatch::Series(0));
        assert_eq!(colour_of(Some("series-4"), 0), Swatch::Series(3));
        assert_eq!(colour_of(Some("series-9"), 2), Swatch::Series(2));
        assert_eq!(colour_of(Some("series-10"), 2), Swatch::Series(2));
        assert_eq!(colour_of(Some("warn"), 1), Swatch::Warn);
        assert_eq!(colour_of(Some("info"), 8), Swatch::Other);
        assert_eq!(Swatch::Series(7).key(), "series-8");
        assert_eq!(Swatch::Other.key(), "other");
    }

    fn s(name: &str, ys: &[Option<f64>]) -> Series {
        Series { name: name.into(), swatch: colour_of(None, 0), ys: ys.to_vec(), pts: None }
    }

    #[test]
    fn the_ninth_series_and_later_are_other() {
        let mut all: Vec<Series> = (0..8).map(|i| s(&format!("s{i}"), &[Some(1.0)])).collect();
        assert_eq!(fold_series(all.clone()).len(), 8);
        all.push(s("s8", &[Some(2.0), None, None]));
        all.push(s("s9", &[Some(3.0), Some(-1.0)]));
        let f = fold_series(all);
        assert_eq!(f.len(), 9);
        assert_eq!((f[8].name.as_str(), f[8].swatch), ("Other", Swatch::Other));
        assert_eq!(f[8].ys, vec![Some(5.0), Some(-1.0), None]);
        let sl = |i: usize| Slice { label: format!("{i}"), value: i as f64, swatch: colour_of(None, i) };
        let p = fold_slices((0..10).map(sl).collect());
        assert_eq!(p.len(), 8);
        assert_eq!((p[7].label.as_str(), p[7].value, p[7].swatch), ("Other", 7.0 + 8.0 + 9.0, Swatch::Other));
        assert_eq!(fold_slices((0..8).map(sl).collect()).len(), 8);
    }

    #[test]
    fn horizontal_bars_sum() {
        let ser = [s("a", &[Some(3.0), Some(-2.0), None]), s("b", &[Some(4.0), Some(5.0), Some(1.0)])];
        assert_eq!(hbar_max(&ser, 3, true), 7.0);
        assert_eq!(hbar_max(&ser, 3, false), 5.0);
        assert_eq!(hbar_total(&ser, 1), 3.0);
        assert_eq!(hbar_total(&ser, 2), 1.0);
        assert_eq!(hbar_max(&[s("a", &[Some(-3.0)])], 1, false), 0.0);
        assert_eq!((hbar_row_height(1, false), hbar_row_height(3, false), hbar_row_height(4, false), hbar_row_height(4, true)), (28.0, 30.0, 36.0, 28.0));
    }

    #[test]
    fn scatter_picks_the_nearest_point() {
        let pts = [(10.0, 10.0), (40.0, 10.0), (12.0, 12.0), (12.0, 12.0)];
        assert_eq!(pick(&pts, 13.0, 13.0), Some(2));
        assert_eq!(pick(&pts, 38.0, 20.0), Some(1));
        // 24 away is out of reach.
        assert_eq!(pick(&[(0.0, 0.0)], 24.0, 0.0), None);
        assert_eq!(pick(&[(0.0, 0.0)], 23.9, 0.0), Some(0));
        assert_eq!(pick(&[], 0.0, 0.0), None);
    }
}
