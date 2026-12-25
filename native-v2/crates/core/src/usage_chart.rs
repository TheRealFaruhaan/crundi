//! Ports the usage history chart's model (src/webapp-html.js, "Usage history chart": renderUsageChart,
//! buildMetricLayers, monotoneFn, bindUsageHover): the window framed, the scales, the smooth actual and target
//! lines, the band between them split into under and over pace, the grid and day ticks, the "now" mark, the
//! read-out under the pointer, and the empty states' words. Geometry only: the caller gives the plot's size and
//! pads and draws the points. `now` and the time zone are arguments; nothing reads the clock.

use chrono::{Datelike, NaiveTime, TimeZone, Timelike};

const MS_HOUR: i64 = 3_600_000;
const MS_DAY: i64 = 86_400_000;
/// The most steps a line is drawn in.
const STEPS_MAX: usize = 260;

/// The chart's ranges, with the server's names (`/api/usage/history?range=`).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Range {
    FiveHours,
    Day,
    Week,
    Month,
}

impl Range {
    pub fn key(self) -> &'static str {
        match self {
            Range::FiveHours => "5h",
            Range::Day => "day",
            Range::Week => "week",
            Range::Month => "month",
        }
    }
    /// An unknown name is the week.
    pub fn from_key(k: &str) -> Self {
        match k {
            "5h" => Range::FiveHours,
            "day" => Range::Day,
            "month" => Range::Month,
            _ => Range::Week,
        }
    }
    pub fn span(self) -> i64 {
        match self {
            Range::FiveHours => 5 * MS_HOUR,
            Range::Day => MS_DAY,
            Range::Week => 7 * MS_DAY,
            Range::Month => 30 * MS_DAY,
        }
    }
}

/// One sample of the history: used and the pace's target, per window, in percent; the windows' resets.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Rec {
    pub at: i64,
    pub five: Option<f64>,
    pub five_opt: Option<f64>,
    pub week: Option<f64>,
    pub week_opt: Option<f64>,
    pub five_reset: Option<i64>,
    pub week_reset: Option<i64>,
}

impl Rec {
    /// One of the server's records; None without a time.
    pub fn from_json(v: &serde_json::Value) -> Option<Rec> {
        let n = |k: &str| v.get(k).and_then(|x| x.as_f64());
        Some(Rec {
            at: v.get("at")?.as_f64()? as i64,
            five: n("five"),
            five_opt: n("fiveOpt"),
            week: n("week"),
            week_opt: n("weekOpt"),
            five_reset: v.get("fiveReset").and_then(crate::pace::to_ms),
            week_reset: v.get("weekReset").and_then(crate::pace::to_ms),
        })
    }
    fn pair(&self, m: Metric) -> Option<(f64, f64)> {
        match m {
            Metric::Week => Some((self.week?, self.week_opt?)),
            Metric::Five => Some((self.five?, self.five_opt?)),
        }
    }
}

/// The two windows, drawn in this order; each toggles on its own.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Metric {
    Week,
    Five,
}

impl Metric {
    pub fn name(self) -> &'static str {
        match self {
            Metric::Week => "Week",
            Metric::Five => "5 hours",
        }
    }
    /// The label at a line's end.
    pub fn short(self) -> &'static str {
        match self {
            Metric::Week => "Wk",
            Metric::Five => "5h",
        }
    }
}

/// The plot's size and pads, the caller's (drawn at the size it shows, one unit a pixel), and the least room a
/// day's tick takes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plot {
    pub w: f64,
    pub h: f64,
    pub pad_l: f64,
    pub pad_r: f64,
    pub pad_t: f64,
    pub pad_b: f64,
    pub tick_min: f64,
}

/// The window shown and its scales.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Scale {
    pub plot: Plot,
    pub t0: i64,
    pub t1: i64,
    pub span: i64,
}

impl Scale {
    /// The 5 hours and week ranges frame the current window (its start to the latest sample's reset); the others,
    /// and a window with no reset known, run up to `now`.
    pub fn new(plot: Plot, range: Range, recs: &[Rec], now: i64) -> Self {
        let span = range.span();
        let last = recs.last();
        let t1 = match (range, last) {
            (Range::FiveHours, Some(Rec { five_reset: Some(r), .. })) => *r,
            (Range::Week, Some(Rec { week_reset: Some(r), .. })) => *r,
            _ => now,
        };
        Scale { plot, t0: t1 - span, t1, span }
    }
    pub fn x(&self, t: f64) -> f64 {
        let p = &self.plot;
        p.pad_l + (p.w - p.pad_l - p.pad_r) * ((t - self.t0 as f64) / self.span as f64).clamp(0.0, 1.0)
    }
    pub fn y(&self, v: f64) -> f64 {
        let p = &self.plot;
        p.pad_t + (p.h - p.pad_t - p.pad_b) * (1.0 - v.clamp(0.0, 100.0) / 100.0)
    }
    /// The "now" line's x, while now is inside the window.
    pub fn now_mark(&self, now: i64) -> Option<f64> {
        (now > self.t0 && now < self.t1).then(|| self.x(now as f64))
    }
    /// The grid: 0, 25, 50, 75 and 100%, each its y and its words.
    pub fn grid(&self) -> Vec<(f64, String)> {
        (0..=4).map(|i| (self.y(i as f64 * 25.0), format!("{}%", i * 25))).collect()
    }
    /// The time ticks under the plot, each its x and its words. A day or less: five, on a 24-hour clock ("14:05").
    /// Longer: local midnights, a date ("17 Dec") on each whose day number is a multiple of the step, the step the
    /// fewest days at least `tick_min` wide; so the same days at every redraw.
    pub fn ticks<Tz: TimeZone>(&self, tz: &Tz) -> Vec<(f64, String)> {
        if self.span <= MS_DAY {
            return (0..=4)
                .map(|i| {
                    let t = self.t0 + self.span * i / 4;
                    (self.x(t as f64), hhmm(tz, t))
                })
                .collect();
        }
        let p = &self.plot;
        let day_px = (p.w - p.pad_l - p.pad_r) * MS_DAY as f64 / self.span as f64;
        let step = ((p.tick_min / day_px).ceil() as i64).max(1);
        let mut out = Vec::new();
        let Some(start) = tz.timestamp_millis_opt(self.t0).earliest() else { return out };
        let mut date = start.date_naive();
        loop {
            let Some(t) = midnight(tz, date) else { break };
            if t > self.t1 {
                break;
            }
            if t >= self.t0 {
                let day_no = date.signed_duration_since(chrono::NaiveDate::from_ymd_opt(1970, 1, 1).unwrap()).num_days();
                if day_no.rem_euclid(step) == 0 {
                    out.push((self.x(t as f64), day_month(date.day(), date.month0())));
                }
            }
            let Some(n) = date.succ_opt() else { break };
            date = n;
        }
        out
    }
}

/// A local day's first moment, as the web's setHours(0, 0, 0, 0) gives it: midnight, or where clocks go forward at
/// midnight (Chile, Cuba, Egypt, Lebanon, the Azores) the first minute after the gap, so that day keeps its label.
fn midnight<Tz: TimeZone>(tz: &Tz, date: chrono::NaiveDate) -> Option<i64> {
    (0..24 * 60).find_map(|m| tz.from_local_datetime(&(date.and_time(NaiveTime::MIN) + chrono::Duration::minutes(m))).earliest()).map(|d| d.timestamp_millis())
}

const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

fn day_month(d: u32, m0: u32) -> String {
    format!("{d} {}", MONTHS[m0 as usize])
}

fn hhmm<Tz: TimeZone>(tz: &Tz, t: i64) -> String {
    match tz.timestamp_millis_opt(t).earliest() {
        Some(d) => format!("{:02}:{:02}", d.hour(), d.minute()),
        None => String::new(),
    }
}

/// Fritsch–Carlson monotone cubic interpolation: smooth, never overshooting. `xs` strictly increasing.
pub fn monotone(xs: &[f64], ys: &[f64]) -> impl Fn(f64) -> f64 + use<> {
    let n = xs.len().min(ys.len());
    let (xs, ys) = (xs[..n].to_vec(), ys[..n].to_vec());
    let mut dx = Vec::new();
    let mut slope = Vec::new();
    for i in 0..n.saturating_sub(1) {
        dx.push(xs[i + 1] - xs[i]);
        slope.push((ys[i + 1] - ys[i]) / dx[i]);
    }
    let mut m = vec![0.0; n];
    if n >= 2 {
        m[0] = slope[0];
        m[n - 1] = slope[n - 2];
        for i in 1..n - 1 {
            if slope[i - 1] * slope[i] <= 0.0 {
                m[i] = 0.0;
            } else {
                let (w1, w2) = (2.0 * dx[i] + dx[i - 1], dx[i] + 2.0 * dx[i - 1]);
                m[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
            }
        }
    }
    move |x: f64| {
        if n == 0 {
            return f64::NAN;
        }
        if n < 2 || x <= xs[0] {
            return ys[0];
        }
        if x >= xs[n - 1] {
            return ys[n - 1];
        }
        let mut i = 0;
        while x > xs[i + 1] {
            i += 1;
        }
        let (h, t) = (dx[i], (x - xs[i]) / dx[i]);
        let (t2, t3) = (t * t, t * t * t);
        (2.0 * t3 - 3.0 * t2 + 1.0) * ys[i] + (t3 - 2.0 * t2 + t) * h * m[i] + (-2.0 * t3 + 3.0 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
    }
}

/// A closed shape of the band (three or four points).
pub type Shape = Vec<(f64, f64)>;

/// One window's layers: the band under pace and over it (underneath), the target and actual lines (on top), and
/// where its short label sits (8 right of the last sample, 4 under it).
#[derive(Clone, Debug, PartialEq)]
pub struct Layers {
    pub metric: Metric,
    pub under: Vec<Shape>,
    pub over: Vec<Shape>,
    pub target: Vec<(f64, f64)>,
    pub actual: Vec<(f64, f64)>,
    pub label: (f64, f64),
}

/// The layers of one window, or None when the range has fewer than two samples of it.
pub fn layers(recs: &[Rec], m: Metric, s: &Scale) -> Option<Layers> {
    let mut pts: Vec<(i64, f64, f64)> = Vec::new();
    for r in recs.iter().filter(|r| r.at >= s.t0) {
        let Some((a, o)) = r.pair(m) else { continue };
        // Strictly increasing times (a repeat dropped) keep the interpolation safe.
        if pts.last().is_some_and(|p| p.0 == r.at) {
            continue;
        }
        pts.push((r.at, a, o));
    }
    if pts.len() < 2 {
        return None;
    }
    let xs: Vec<f64> = pts.iter().map(|p| p.0 as f64).collect();
    let fa = monotone(&xs, &pts.iter().map(|p| p.1).collect::<Vec<_>>());
    let fo = monotone(&xs, &pts.iter().map(|p| p.2).collect::<Vec<_>>());
    let (first, last) = (xs[0], xs[xs.len() - 1]);
    let steps = (((s.x(last) - s.x(first)) / 2.0).round() as i64).clamp(2, STEPS_MAX as i64) as usize;
    struct P {
        px: f64,
        ay: f64,
        oy: f64,
        d: f64,
    }
    let sm: Vec<P> = (0..=steps)
        .map(|i| {
            let t = first + (last - first) * (i as f64 / steps as f64);
            let (a, o) = (fa(t).clamp(0.0, 100.0), fo(t).clamp(0.0, 100.0));
            P { px: s.x(t), ay: s.y(a), oy: s.y(o), d: a - o }
        })
        .collect();
    let (mut under, mut over) = (Vec::new(), Vec::new());
    for w in sm.windows(2) {
        let (p, q) = (&w[0], &w[1]);
        if p.d == 0.0 && q.d == 0.0 {
            continue;
        }
        if (p.d >= 0.0 && q.d >= 0.0) || (p.d <= 0.0 && q.d <= 0.0) {
            let quad = vec![(p.px, p.oy), (p.px, p.ay), (q.px, q.ay), (q.px, q.oy)];
            if p.d + q.d > 0.0 { over.push(quad) } else { under.push(quad) }
        } else {
            let fr = p.d / (p.d - q.d);
            let (cx, cy) = (p.px + (q.px - p.px) * fr, p.ay + (q.ay - p.ay) * fr);
            let left = vec![(p.px, p.oy), (p.px, p.ay), (cx, cy)];
            let right = vec![(cx, cy), (q.px, q.ay), (q.px, q.oy)];
            if p.d > 0.0 {
                over.push(left);
                under.push(right);
            } else {
                under.push(left);
                over.push(right);
            }
        }
    }
    let lp = pts[pts.len() - 1];
    Some(Layers {
        metric: m,
        under,
        over,
        target: sm.iter().map(|p| (p.px, p.oy)).collect(),
        actual: sm.iter().map(|p| (p.px, p.ay)).collect(),
        label: (s.x(lp.0 as f64) + 8.0, s.y(lp.1) + 4.0),
    })
}

/// Why there is no chart, with its words.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Empty {
    /// Neither window is on.
    NoWindow,
    /// No window on has two samples in the range.
    NoData,
}

impl Empty {
    pub fn title(self) -> &'static str {
        match self {
            Empty::NoWindow => "No window chosen",
            Empty::NoData => "No usage recorded in this range yet",
        }
    }
    pub fn body(self) -> &'static str {
        match self {
            Empty::NoWindow => "Choose Week or 5 hours under Window to see the chart.",
            Empty::NoData => "The chart fills in as samples come in.",
        }
    }
}

/// The chart's layers for the windows on (week, then 5 hours), or why there is none.
pub fn chart(recs: &[Rec], week: bool, five: bool, s: &Scale) -> Result<Vec<Layers>, Empty> {
    let on: Vec<Metric> = [(Metric::Week, week), (Metric::Five, five)].into_iter().filter(|x| x.1).map(|x| x.0).collect();
    if on.is_empty() {
        return Err(Empty::NoWindow);
    }
    let got: Vec<Layers> = on.into_iter().filter_map(|m| layers(recs, m, s)).collect();
    if got.is_empty() { Err(Empty::NoData) } else { Ok(got) }
}

/// The legend's words after the windows: "actual", "target", "under pace", "over pace".
pub const LEGEND: [&str; 4] = ["actual", "target", "under pace", "over pace"];

/// The sample nearest the pointer's x (in the plot's units), among those in the window.
pub fn nearest<'a>(recs: &'a [Rec], s: &Scale, x: f64) -> Option<&'a Rec> {
    let mut best: Option<&Rec> = None;
    let mut bd = f64::INFINITY;
    for r in recs.iter().filter(|r| r.at >= s.t0) {
        let d = (s.x(r.at as f64) - x).abs();
        if d < bd {
            bd = d;
            best = Some(r);
        }
    }
    best
}

/// One window's lines in the read-out: "Week", "70%, target 51%", "19% over pace" (`over`, the gap, for the
/// over-pace colour as the meters take it, `pace::over_mix`), "12% under pace" or "on pace".
#[derive(Clone, Debug, PartialEq)]
pub struct ReadRow {
    pub metric: Metric,
    pub figures: String,
    pub verdict: String,
    pub over: Option<f64>,
}

/// The read-out at a sample: its time, then a row per window drawn (one with a line) that the sample has.
#[derive(Clone, Debug, PartialEq)]
pub struct ReadOut {
    pub title: String,
    pub rows: Vec<ReadRow>,
}

/// A number as JavaScript writes it: 12, 12.5, -3.25.
fn js_num(v: f64) -> String {
    if v.fract() == 0.0 && v.abs() < 1e15 { format!("{}", v as i64) } else { format!("{v}") }
}

/// The read-out. Its time: "17 Dec, 14:05" over a day's range; a day or less, today's samples by the clock alone.
/// The windows are the drawn layers' (`chart`), never every window switched on: one with too few samples for a
/// line has no row, as on the web.
pub fn read_out<Tz: TimeZone>(r: &Rec, drawn: &[Layers], span: i64, tz: &Tz, now: i64) -> ReadOut {
    let title = match (tz.timestamp_millis_opt(r.at).earliest(), tz.timestamp_millis_opt(now).earliest()) {
        (Some(d), Some(n)) => {
            let clock = format!("{:02}:{:02}", d.hour(), d.minute());
            if span <= MS_DAY && d.date_naive() == n.date_naive() { clock } else { format!("{}, {clock}", day_month(d.day(), d.month0())) }
        }
        _ => String::new(),
    };
    let rows = drawn
        .iter()
        .filter_map(|l| {
            let m = &l.metric;
            let (a, o) = r.pair(*m)?;
            let d = a - o;
            let verdict = if d > 0.0 {
                format!("{}% over pace", js_num(d))
            } else if d < 0.0 {
                format!("{}% under pace", js_num(-d))
            } else {
                "on pace".into()
            };
            Some(ReadRow { metric: *m, figures: format!("{}%, target {}%", js_num(a), js_num(o)), verdict, over: (d > 0.0).then_some(d) })
        })
        .collect();
    ReadOut { title, rows }
}

/// The lines draw in once when the chart opens or its range changes, never when the same data is drawn again.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct DrawIn(bool);

impl DrawIn {
    /// The chart opened, or another range was chosen.
    pub fn ask(&mut self) {
        self.0 = true;
    }
    /// Whether this draw draws in; the next draw does not.
    pub fn take(&mut self) -> bool {
        std::mem::take(&mut self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::FixedOffset;

    const PLOT: Plot = Plot { w: 660.0, h: 300.0, pad_l: 40.0, pad_r: 58.0, pad_t: 16.0, pad_b: 28.0, tick_min: 48.0 };
    // 2026-12-15T00:00:00Z
    const T: i64 = 1_797_292_800_000;

    fn rec(at: i64, week: f64, opt: f64) -> Rec {
        Rec { at, week: Some(week), week_opt: Some(opt), week_reset: Some(T + 3 * MS_DAY), ..Rec::default() }
    }

    #[test]
    fn the_window_and_its_scales() {
        let recs = [rec(T - MS_DAY, 10.0, 40.0), rec(T, 20.0, 57.0)];
        let s = Scale::new(PLOT, Range::Week, &recs, T);
        // The week runs from its start to the latest sample's reset, not up to now.
        assert_eq!((s.t1, s.t0), (T + 3 * MS_DAY, T - 4 * MS_DAY));
        assert_eq!(s.x(s.t0 as f64), 40.0);
        assert_eq!(s.x(s.t1 as f64 + 1e9), 660.0 - 58.0);
        assert_eq!(s.y(100.0), 16.0);
        assert_eq!(s.y(-5.0), 300.0 - 28.0);
        assert_eq!(s.now_mark(T), Some(s.x(T as f64)));
        assert_eq!(s.now_mark(s.t1), None);
        // A day runs up to now.
        let d = Scale::new(PLOT, Range::Day, &recs, T);
        assert_eq!((d.t0, d.t1), (T - MS_DAY, T));
        assert_eq!(Range::from_key("nope"), Range::Week);
        assert_eq!(s.grid().iter().map(|g| g.1.as_str()).collect::<Vec<_>>(), ["0%", "25%", "50%", "75%", "100%"]);
    }

    #[test]
    fn ticks_by_clock_and_by_day() {
        let utc = FixedOffset::east_opt(0).unwrap();
        let d = Scale::new(PLOT, Range::Day, &[], T + 6 * MS_HOUR);
        let t: Vec<String> = d.ticks(&utc).into_iter().map(|x| x.1).collect();
        assert_eq!(t, ["06:00", "12:00", "18:00", "00:00", "06:00"]);
        // A week of 562 wide: 80 a day, a tick a day, on local midnights.
        let w = Scale { plot: PLOT, t0: T - 4 * MS_DAY + 5 * MS_HOUR, t1: T + 3 * MS_DAY + 5 * MS_HOUR, span: 7 * MS_DAY };
        let t: Vec<String> = w.ticks(&utc).into_iter().map(|x| x.1).collect();
        assert_eq!(t, ["12 Dec", "13 Dec", "14 Dec", "15 Dec", "16 Dec", "17 Dec", "18 Dec"]);
        // Two hours east, the midnights are two hours earlier and still dated by the local day.
        let east = FixedOffset::east_opt(2 * 3600).unwrap();
        let ticks = w.ticks(&east);
        assert_eq!(ticks[0].1, "12 Dec");
        assert!((ticks[0].0 - w.x((T - 4 * MS_DAY + 22 * MS_HOUR) as f64)).abs() < 1e-9);
        // A month at 562: 18.7 a day, so every third day, on day numbers that are multiples of 3.
        let m = Scale { plot: PLOT, t0: T - 30 * MS_DAY, t1: T, span: 30 * MS_DAY };
        let mt = m.ticks(&utc);
        assert!(mt.len() == 10 || mt.len() == 11, "{}", mt.len());
        assert!(mt.windows(2).all(|p| (p[1].0 - p[0].0 - 3.0 * 562.0 / 30.0).abs() < 1e-6));
    }

    #[test]
    fn monotone_never_overshoots() {
        let f = monotone(&[0.0, 1.0, 2.0, 3.0], &[0.0, 10.0, 10.0, 30.0]);
        assert_eq!(f(-1.0), 0.0);
        assert_eq!(f(9.0), 30.0);
        assert_eq!(f(1.0), 10.0);
        for i in 0..=100 {
            let v = f(1.0 + i as f64 / 100.0);
            assert!((10.0 - 1e-9..=10.0 + 1e-9).contains(&v), "flat stays flat: {v}");
        }
        let one = monotone(&[5.0], &[7.0]);
        assert_eq!(one(0.0), 7.0);
    }

    #[test]
    fn bands_split_where_the_lines_cross() {
        let recs = [rec(T - 2 * MS_DAY, 10.0, 30.0), rec(T - MS_DAY, 40.0, 40.0), rec(T, 70.0, 50.0), rec(T, 71.0, 50.0)];
        let s = Scale::new(PLOT, Range::Week, &recs, T);
        let l = layers(&recs, Metric::Week, &s).unwrap();
        assert!(!l.under.is_empty() && !l.over.is_empty());
        assert_eq!(l.actual.len(), l.target.len());
        assert!(l.actual.len() >= 3 && l.actual.len() <= STEPS_MAX + 1);
        // The repeat at T is dropped: the label sits at the first T's 70.
        assert_eq!(l.label, (s.x(T as f64) + 8.0, s.y(70.0) + 4.0));
        // Under pace before the crossing, over after it.
        assert!(l.under.iter().all(|sh| sh[0].0 <= s.x((T - MS_DAY) as f64) + 1e-6));
        assert!(l.over.iter().all(|sh| sh.last().unwrap().0 >= s.x((T - MS_DAY) as f64) - 1e-6));
        // The five hours have no samples here.
        assert_eq!(layers(&recs, Metric::Five, &s), None);
        assert_eq!(chart(&recs, false, false, &s), Err(Empty::NoWindow));
        assert_eq!(chart(&recs, false, true, &s), Err(Empty::NoData));
        assert_eq!(chart(&recs, true, true, &s).unwrap().len(), 1);
        assert_eq!(Empty::NoData.title(), "No usage recorded in this range yet");
    }

    #[test]
    fn the_read_out() {
        let utc = FixedOffset::east_opt(0).unwrap();
        let recs = [rec(T - MS_DAY, 10.0, 22.5), rec(T + 14 * MS_HOUR + 5 * 60_000, 70.0, 51.0)];
        let s = Scale::new(PLOT, Range::Week, &recs, T);
        let r = nearest(&recs, &s, s.x(T as f64 + 20.0 * MS_HOUR as f64)).unwrap();
        let drawn = chart(&recs, true, true, &s).unwrap();
        let o = read_out(r, &drawn, s.span, &utc, T);
        assert_eq!(o.title, "15 Dec, 14:05");
        assert_eq!(o.rows, [ReadRow { metric: Metric::Week, figures: "70%, target 51%".into(), verdict: "19% over pace".into(), over: Some(19.0) }]);
        let o = read_out(&recs[0], &drawn, s.span, &utc, T);
        assert_eq!(o.rows[0].verdict, "12.5% under pace");
        // A day or less: today's by the clock alone.
        assert_eq!(read_out(&recs[1], &[], MS_DAY, &utc, T).title, "14:05");
        assert_eq!(read_out(&recs[0], &[], MS_DAY, &utc, T).title, "14 Dec, 00:00");
        let back = Rec::from_json(&serde_json::json!({ "at": T, "week": 3, "weekOpt": 4, "five": null, "weekReset": "2026-12-15T00:00:00.000Z" })).unwrap();
        assert_eq!((back.week, back.five, back.week_reset), (Some(3.0), None, Some(T)));
    }

    #[test]
    fn the_read_out_lists_only_the_windows_with_a_line() {
        // Both windows are on and this sample has the five hours too, but one sample of it draws no line: the web's
        // tip lists the drawn layers' windows (src/webapp-html.js, activePals), so the five hours has no row.
        let utc = FixedOffset::east_opt(0).unwrap();
        let mut recs = vec![rec(T - MS_DAY, 10.0, 22.5), rec(T + 14 * MS_HOUR, 70.0, 51.0)];
        recs[1].five = Some(40.0);
        recs[1].five_opt = Some(30.0);
        let s = Scale::new(PLOT, Range::Week, &recs, T);
        let drawn = chart(&recs, true, true, &s).unwrap();
        assert_eq!(drawn.iter().map(|l| l.metric).collect::<Vec<_>>(), [Metric::Week]);
        let o = read_out(&recs[1], &drawn, s.span, &utc, T);
        assert_eq!(o.rows.iter().map(|r| r.metric).collect::<Vec<_>>(), [Metric::Week]);
        // With a second sample the five hours has its line, and its row.
        recs.insert(1, Rec { at: T + 13 * MS_HOUR, five: Some(30.0), five_opt: Some(25.0), ..rec(T + 13 * MS_HOUR, 60.0, 50.0) });
        let drawn = chart(&recs, true, true, &s).unwrap();
        let o = read_out(&recs[2], &drawn, s.span, &utc, T);
        assert_eq!(o.rows.iter().map(|r| r.metric).collect::<Vec<_>>(), [Metric::Week, Metric::Five]);
        assert_eq!(o.rows[1].verdict, "10% over pace");
    }

    /// A zone whose clocks go forward from `before` to `after` at `at` (ms, UTC), as Chile's do at midnight.
    #[derive(Clone, Copy)]
    struct Jump {
        at: i64,
        before: FixedOffset,
        after: FixedOffset,
    }

    impl TimeZone for Jump {
        type Offset = FixedOffset;
        fn from_offset(o: &FixedOffset) -> Self {
            Jump { at: 0, before: *o, after: *o }
        }
        fn offset_from_local_date(&self, d: &chrono::NaiveDate) -> chrono::MappedLocalTime<FixedOffset> {
            self.offset_from_local_datetime(&d.and_time(NaiveTime::MIN))
        }
        fn offset_from_local_datetime(&self, l: &chrono::NaiveDateTime) -> chrono::MappedLocalTime<FixedOffset> {
            let fits: Vec<FixedOffset> =
                [self.before, self.after].into_iter().filter(|o| self.offset_from_utc_datetime(&(*l - chrono::Duration::seconds(o.local_minus_utc() as i64))) == *o).collect();
            match fits.as_slice() {
                [] => chrono::MappedLocalTime::None,
                [o] => chrono::MappedLocalTime::Single(*o),
                [a, b, ..] if a == b => chrono::MappedLocalTime::Single(*a),
                [a, b, ..] => chrono::MappedLocalTime::Ambiguous(*a, *b),
            }
        }
        fn offset_from_utc_date(&self, d: &chrono::NaiveDate) -> FixedOffset {
            self.offset_from_utc_datetime(&d.and_time(NaiveTime::MIN))
        }
        fn offset_from_utc_datetime(&self, u: &chrono::NaiveDateTime) -> FixedOffset {
            if u.and_utc().timestamp_millis() < self.at { self.before } else { self.after }
        }
    }

    #[test]
    fn a_day_whose_midnight_is_skipped_keeps_its_label() {
        // Santiago, 6 Sep 2026: at 00:00 (UTC-4) the clocks go to 01:00 (UTC-3), so that day starts at 01:00 local,
        // 04:00 UTC. The web's setHours(0, 0, 0, 0) gives that moment; the labels go on to the days after it.
        let at = 1_788_667_200_000; // 2026-09-06T04:00:00Z
        let chile = Jump { at, before: FixedOffset::west_opt(4 * 3600).unwrap(), after: FixedOffset::west_opt(3 * 3600).unwrap() };
        assert!(chile.from_local_datetime(&chrono::NaiveDate::from_ymd_opt(2026, 9, 6).unwrap().and_time(NaiveTime::MIN)).earliest().is_none());
        let w = Scale { plot: PLOT, t0: at - 3 * MS_DAY - 2 * MS_HOUR, t1: at + 4 * MS_DAY - 2 * MS_HOUR, span: 7 * MS_DAY };
        let ticks = w.ticks(&chile);
        let words: Vec<&str> = ticks.iter().map(|t| t.1.as_str()).collect();
        assert_eq!(words, ["3 Sep", "4 Sep", "5 Sep", "6 Sep", "7 Sep", "8 Sep", "9 Sep"]);
        assert!((ticks[3].0 - w.x(at as f64)).abs() < 1e-9, "6 Sep stands at 01:00 local");
        assert!((ticks[4].0 - w.x((at + 23 * MS_HOUR) as f64)).abs() < 1e-9, "7 Sep at its midnight, UTC-3");
    }

    #[test]
    fn draws_in_once() {
        let mut d = DrawIn::default();
        assert!(!d.take());
        d.ask();
        assert!(d.take());
        assert!(!d.take());
    }
}
