//! The charts' drawing (docs/design-system.md, "One chart look"; the web's
//! chartModel, drawChart, drawHBars and drawPie): bars, lines, areas,
//! scatters and pies as marks worked out once for a width, and what is
//! under a point of them.

use crate::draw::{self, axis, polygon, Mark, Op, Pen, Words};
use crate::eval::{one_of, s, yes, Eval, Zone};
use crundi_core::nw_chart::{self, Series, Slice, Swatch, CH};
use crundi_core::nw_format::{self, to_number, to_text};
use crundi_core::nw_layout;
use crundi_theme::T;
use gpui::*;
use serde_json::Value;
use std::f32::consts::{PI, TAU};
use std::rc::Rc;

/// The lines' dashes, by series, so they are told apart without colour.
const DASHES: [&[f32]; 4] = [&[], &[2., 3.], &[8., 4.], &[8., 3., 2., 3.]];
/// Room round the plot: the axis' words at the left at least 36.
const LEFT: f64 = 36.;
const TOP: f64 = 6.;
const BOTTOM: f64 = 20.;
const RIGHT: f64 = 4.;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind { Bar, Line, Area, Pie, Scatter }

#[derive(Clone, Debug, PartialEq)]
pub struct Chart {
    pub kind: Kind,
    series: Rc<Vec<Series>>,
    xs: Rc<Vec<Value>>,
    /// The points have no x of their own: no words under them.
    no_x: bool,
    x_type: &'static str,
    pub slices: Rc<Vec<Slice>>,
    /// The lines across it: where, and their words.
    refs: Vec<(f64, SharedString)>,
    pub legend: &'static str,
    stacked: bool,
    flat: bool,
    last: bool,
    total: bool,
    lo: Option<f64>,
    hi: Option<f64>,
    height: Option<Value>,
    format: String,
    x_format: Option<String>,
    pub empty: SharedString,
    /// The time its words are said at (its own for "ago", else the day).
    now: i64,
    zone: Zone,
}

pub fn colour(s: Swatch) -> Hsla { super::spark::colour(&s.key()) }
fn y_at(s: &Series, i: usize) -> Option<f64> { s.ys.get(i).copied().flatten() }

impl Chart {
    pub fn read(p: &Value, ev: &Eval) -> Chart {
        let kind = match s(p, "kind") { Some("line") => Kind::Line, Some("area") => Kind::Area, Some("pie") => Kind::Pie, Some("scatter") => Kind::Scatter, _ => Kind::Bar };
        let rows = ev.rows(p.get("items"), None, false);
        let given: Vec<&Value> = match p.get("series") { Some(Value::Array(a)) => a.iter().filter(|s| s.is_object()).collect(), Some(o @ Value::Object(_)) => vec![o], _ => vec![] };
        let list = |v: &Value| match v { Value::String(p) => match ev.path(p) { Some(Value::Array(a)) => a, _ => vec![] }, Value::Array(a) => a.clone(), _ => vec![] };
        let mut slices = vec![];
        let mut series = vec![];
        let x = s(p, "x");
        if kind == Kind::Pie {
            slices = match p.get("slices") {
                Some(sl) => crate::eval::keyed(list(sl).into_iter().filter(Value::is_object).collect(), None).iter().map(|r| {
                    let on = ev.on(r);
                    let (label, value) = (Value::from("{{row.label}}"), Value::from("row.value"));
                    Slice { label: on.text(Some(r.v.get("label").unwrap_or(&label))).to_string(), value: on.num(Some(r.v.get("value").unwrap_or(&value))).unwrap_or(0.), swatch: nw_chart::colour_of(s(&r.v, "tone"), r.i as usize) }
                }).collect(),
                None => {
                    let y = given.first().and_then(|g| s(g, "y"));
                    rows.iter().filter(|r| r.v.is_object()).enumerate().map(|(i, r)| Slice {
                        label: x.and_then(|x| r.v.get(x)).map_or(String::new(), |v| to_text(v, "")), value: y.and_then(|y| r.v.get(y)).and_then(to_number).unwrap_or(0.), swatch: nw_chart::colour_of(None, i),
                    }).collect()
                }
            };
            slices = nw_chart::fold_slices(slices);
        } else {
            series = nw_chart::fold_series(given.iter().enumerate().map(|(i, g)| {
                let (mut ys, mut pts) = (vec![], None);
                match g.get("values") {
                    Some(v) => {
                        let v = list(v);
                        if v.first().is_some_and(|x| x.is_array() || x.is_object()) {
                            pts = Some(v.iter().map(|q| match q { Value::Array(a) => (a.first().cloned().unwrap_or(Value::Null), a.get(1).and_then(to_number)), o => (o.get("x").cloned().unwrap_or(Value::Null), o.get("y").and_then(to_number)) }).collect());
                        } else { ys = v.iter().map(to_number).collect(); }
                    }
                    None => ys = rows.iter().map(|r| s(g, "y").and_then(|y| r.v.get(y)).and_then(to_number)).collect(),
                }
                let name = match g.get("name") { Some(t) => ev.text(Some(t)).to_string(), None => s(g, "y").filter(|y| !y.is_empty()).map_or_else(|| format!("Series {}", i + 1), str::to_string) };
                Series { name, swatch: nw_chart::colour_of(s(g, "tone"), i), ys, pts }
            }).collect());
        }
        let mut xs: Vec<Value> = x.map_or_else(Vec::new, |x| rows.iter().map(|r| r.v.get(x).cloned().unwrap_or(Value::Null)).collect());
        let no_x = xs.is_empty() && !series.iter().any(|s| s.pts.is_some());
        if xs.is_empty() { xs = (0..series.iter().map(|s| s.pts.as_ref().map_or(s.ys.len(), Vec::len)).max().unwrap_or(0)).map(Value::from).collect(); }
        let (format, x_format) = (s(p, "format").unwrap_or_default().to_string(), s(p, "xFormat").map(str::to_string));
        let refs: Vec<&Value> = match p.get("ref") { Some(Value::Array(a)) => a.iter().filter(|r| r.is_object()).collect(), Some(o @ Value::Object(_)) => vec![o], _ => vec![] };
        let refs = refs.into_iter().filter_map(|r| {
            let v = ev.num(r.get("value"))?;
            let said = ev.fmt(Some(&num(v)), &format);
            Some((v, if let Some(l) = r.get("label") { format!("{} {said}", ev.text(Some(l))).into() } else { said }))
        }).collect();
        let ago = format == "ago" || x_format.as_deref() == Some("ago");
        let now = ev.world.now;
        let asked = one_of(p, "legend", &["top", "bottom", "end", "none"]);
        Chart {
            kind, series: Rc::new(series), xs: Rc::new(xs), no_x, x_type: one_of(p, "xType", &["category", "time", "number"]), slices: Rc::new(slices), refs,
            // A pie's words are over it, the ring at the start under them; else "end" is under it.
            legend: match (kind, asked) { (Kind::Pie, "end") => "top", (_, "end") => "bottom", (_, w) => w },
            stacked: yes(p, "stacked"), flat: yes(p, "horizontal") && kind == Kind::Bar, last: yes(p, "lastPoint"), total: yes(p, "total"), lo: p.get("yMin").and_then(Value::as_f64), hi: p.get("yMax").and_then(Value::as_f64),
            height: p.get("height").cloned(), format, x_format, empty: ev.text_or(p.get("empty"), "Nothing to show"), now: if ago { now } else { now - now.rem_euclid(86_400_000) }, zone: ev.world.zone,
        }
    }

    pub fn is_empty(&self) -> bool {
        if self.kind == Kind::Pie { return !self.slices.iter().any(|s| s.value > 0.); }
        !self.series.iter().any(|s| s.pts.as_ref().map_or_else(|| s.ys.iter().any(Option::is_some), |p| !p.is_empty()))
    }
    pub fn high(&self, wide: f32) -> f32 { nw_layout::chart_height(wide as f64, self.height.as_ref()) as f32 }
    fn say(&self, v: &Value, f: &str) -> String { nw_format::format(v, f, self.now, &self.zone) }
    fn f(&self, v: Option<f64>) -> String { self.say(&v.map_or(Value::Null, num), &self.format) }
    /// An x as words.
    fn xf(&self, v: &Value) -> String {
        match (&self.x_format, self.x_type) { (f, "time") => self.say(v, f.as_deref().unwrap_or("date")), (Some(f), _) => self.say(v, f), _ => to_text(v, "") }
    }
    fn share(&self, v: f64) -> String { let all: f64 = self.slices.iter().map(|s| s.value).sum(); if all == 0. { "–".into() } else { self.say(&num(v / all * 100.), "pct") } }

    /// The legend's entries: a colour, the words, and a slice's value and share.
    pub fn entries(&self) -> Vec<(Hsla, SharedString, Vec<SharedString>)> {
        if self.legend == "none" { return vec![]; }
        let out: Vec<_> = if self.kind == Kind::Pie {
            self.slices.iter().map(|s| {
                // Values that are shares already are said once.
                let mut v: Vec<SharedString> = vec![self.share(s.value).into()];
                if self.format != "pct" { v.insert(0, self.f(Some(s.value)).into()); }
                (colour(s.swatch), s.label.clone().into(), v)
            }).collect()
        } else { self.series.iter().map(|s| (colour(s.swatch), s.name.clone().into(), vec![])).collect() };
        if out.len() < 2 { vec![] } else { out }
    }

    /// Drawn at a width. `ground`: what is under it, which its marks are ringed with.
    pub fn plot(self: &Rc<Self>, wide: f32, ground: Hsla) -> Plot {
        let mut p = Plot { chart: self.clone(), w: wide, h: self.high(wide), marks: Rc::default(), hits: Hits::None, ground };
        let mut out = vec![];
        p.hits = match self.kind { Kind::Pie => self.pie(&mut p, &mut out), Kind::Bar if self.flat => self.flat_bars(&mut p, &mut out), _ => self.axes(&p, &mut out) };
        p.marks = Rc::new(out);
        p
    }

    fn axes(&self, p: &Plot, out: &mut Vec<Mark>) -> Hits {
        let (w, h, ser, ground) = (p.w as f64, p.h as f64, &*self.series, p.ground);
        let bars = self.kind == Kind::Bar;
        let stacked = self.stacked && matches!(self.kind, Kind::Bar | Kind::Area);
        let n = self.xs.len();
        let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
        let mut take = |y: f64| { lo = lo.min(y); hi = hi.max(y); };
        if stacked {
            for i in 0..n {
                let (up, down) = ser.iter().filter_map(|s| y_at(s, i)).fold((0., 0.), |(p, q), y| if y >= 0. { (p + y, q) } else { (p, q + y) });
                take(up);
                take(down);
            }
        } else { for s in ser { match &s.pts { Some(p) => p.iter().filter_map(|p| p.1).for_each(&mut take), None => s.ys.iter().flatten().copied().for_each(&mut take) } } }
        self.refs.iter().for_each(|r| take(r.0));
        if let Some(y) = self.lo { lo = y; }
        if let Some(y) = self.hi { hi = y; }
        let mut sc = nw_chart::nice_ticks(lo, hi, matches!(self.kind, Kind::Bar | Kind::Area) && self.lo.is_none());
        if let Some(y) = self.lo { sc.lo = y; }
        if let Some(y) = self.hi { sc.hi = y; }
        let y_words = if self.format.is_empty() { "compact" } else { &self.format };
        let labels: Vec<(f64, String)> = sc.ticks.iter().filter(|t| **t >= sc.lo - 1e-9 && **t <= sc.hi + 1e-9).map(|t| (*t, self.say(&num(*t), y_words))).collect();
        let longest = labels.iter().map(|l| l.1.encode_utf16().count()).max().unwrap_or(0).max(2);
        let left = LEFT.max((longest as f64 * CH).ceil() + 8.);
        let (pw, ph) = ((w - left - RIGHT).max(10.), (h - TOP - BOTTOM).max(10.));
        let span = if sc.hi != sc.lo { sc.hi - sc.lo } else { 1. };
        let y_of = |v: f64| TOP + ph - (v - sc.lo) / span * ph;

        // x
        let time = |v: &Value| if self.x_type == "time" { nw_format::to_time(v, &self.zone) } else { to_number(v) };
        let own_x = self.kind == Kind::Scatter || self.x_type != "category";
        let (mut xlo, mut xhi, mut xticks) = (0., 1., vec![]);
        if own_x {
            let known: Vec<f64> = if self.kind == Kind::Scatter && ser.iter().any(|s| s.pts.is_some()) { ser.iter().flat_map(|s| s.pts.iter().flatten()).filter_map(|p| time(&p.0)).collect() } else { self.xs.iter().filter_map(time).collect() };
            if !known.is_empty() { (xlo, xhi) = known.iter().fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), x| (a.min(*x), b.max(*x))); }
            // A scatter's x takes the same nice steps; a line's runs from its first point to its last.
            if self.kind == Kind::Scatter { let t = nw_chart::nice_ticks(xlo, xhi, false); (xlo, xhi, xticks) = (t.lo, t.hi, t.ticks); }
            if xlo == xhi { xlo -= 1.; xhi += 1.; }
        }
        let band = pw / n.max(1) as f64;
        let on = |v: f64| left + (v - xlo) / (xhi - xlo) * pw;
        let x_of = |i: usize| if bars || !own_x { Some(left + band * i as f64 + band / 2.) } else { self.xs.get(i).and_then(time).map(on) };

        // Grid and axis.
        for (t, l) in &labels {
            let y = y_of(*t).round();
            out.push(Mark::hair(left as f32, y as f32, pw as f32, 1., if t.abs() < 1e-12 && sc.lo < 0. { T::line_2() } else { T::line() }));
            out.push(axis(left as f32 - 6., y as f32 + 4., l.clone(), 1., T::t3()));
        }
        let zero = 0f64.min(sc.hi).max(sc.lo);
        let base = y_of(zero).round();
        out.push(Mark::hair(left as f32, base as f32, pw as f32, 1., T::line_2()));
        if n > 0 && !self.no_x {
            let words: Vec<(Option<f64>, String)> = if self.kind == Kind::Scatter {
                xticks.iter().map(|v| (Some(on(*v)), if self.x_type == "time" { self.xf(&num(*v)) } else { self.say(&num(*v), self.x_format.as_deref().unwrap_or("compact")) })).collect()
            } else {
                let all: Vec<(Option<f64>, String)> = self.xs.iter().enumerate().map(|(i, x)| (x_of(i), self.xf(x))).collect();
                let longest = all.iter().map(|p| p.1.chars().count()).max().unwrap_or(1);
                nw_chart::x_label_indexes(n, nw_chart::labels_fit(pw, longest) as f64, bars || !own_x).into_iter().map(|i| all[i].clone()).collect()
            };
            let widest = words.iter().map(|p| p.1.chars().count()).max().unwrap_or(1).max(1) as f64 * CH + 12.;
            for (x, l) in words {
                let Some(x) = x.filter(|_| !l.is_empty()) else { continue };
                let end = if x - widest / 2. < 0. { 0. } else if x + widest / 2. > w { 1. } else { 0.5 };
                out.push(axis(if end == 0. { (x - 4.).max(0.) } else { x } as f32, h as f32 - 5., l, end, T::t3()));
            }
        }

        let count = ser.len();
        let hits = match self.kind {
            Kind::Bar => {
                let c = count.max(1) as f64;
                let thick = if stacked { 24f64.min(band * 0.7) } else { 2f64.max(24f64.min((band * 0.7 - 2. * (c - 1.)) / c)) };
                let group = if stacked { thick } else { thick * c + 2. * (c - 1.) };
                let direct = n * if stacked { 1 } else { count } <= 4;
                for i in 0..n {
                    let gx = left + band * i as f64 + (band - group) / 2.;
                    let (mut pos, mut neg) = (0., 0.);
                    for (j, s) in ser.iter().enumerate() {
                        let Some(y) = y_at(s, i).filter(|y| *y != 0.) else { continue };
                        let (y0, y1) = if stacked {
                            let b0 = if y >= 0. { pos } else { neg };
                            if y >= 0. { pos += y } else { neg += y }
                            (y_of(b0), y_of(b0 + y))
                        } else { (y_of(zero), y_of(y)) };
                        let x = if stacked { gx } else { gx + j as f64 * (thick + 2.) };
                        // Only the stack's last part has round corners.
                        let end = !stacked || ser[j + 1..].iter().all(|t| y_at(t, i).unwrap_or(0.) == 0.);
                        let (mut a, mut b) = (y0, y1);
                        if stacked && j > 0 { if y >= 0. { a -= 1.; b += 1.; } else { a += 1.; b -= 1.; } }
                        if (b - a).abs() < 0.5 { continue; }
                        out.push(Mark::shape(bar(x as f32, a as f32, thick as f32, b as f32, if end { 4. } else { 0. }), colour(s.swatch)));
                        if direct { out.push(axis((x + thick / 2.) as f32, (if y >= 0. { y1 - 4. } else { y1 + 12. }) as f32, self.f(Some(y)), 0.5, T::t2())); }
                    }
                }
                Hits::Bands { left, band, n, thick, group, stacked }
            }
            Kind::Line | Kind::Area => {
                let xs: Vec<Option<f64>> = (0..n).map(x_of).collect();
                // No more points than there are pixels, the last always among them.
                let stride = (n as f64 / pw.max(1.)).ceil().max(1.) as usize;
                let at: Vec<usize> = (0..n).step_by(stride).chain((n > 1 && !(n - 1).is_multiple_of(stride)).then_some(n - 1)).collect();
                let mut acc = vec![0.; n];
                let mut under: Vec<(usize, f32, f32)> = vec![];
                for (j, s) in ser.iter().enumerate() {
                    let c = colour(s.swatch);
                    let mut lines: Vec<Vec<(usize, f32, f32)>> = vec![vec![]];
                    for i in &at {
                        let y = y_at(s, *i).map(|y| if stacked { acc[*i] += y; acc[*i] } else { y });
                        match (xs[*i], y) { (Some(x), Some(y)) => lines.last_mut().expect("one").push((*i, x as f32, y_of(y) as f32)), _ => lines.push(vec![]) }
                    }
                    lines.retain(|l| !l.is_empty());
                    for l in &lines {
                        let pts: Vec<(f32, f32)> = l.iter().map(|p| (p.1, p.2)).collect();
                        let (first, last) = (l[0], l[l.len() - 1]);
                        if self.kind == Kind::Area {
                            let mut shape = pts.clone();
                            let below: Vec<(f32, f32)> = under.iter().rev().filter(|p| stacked && p.0 >= first.0 && p.0 <= last.0).map(|p| (p.1, p.2)).collect();
                            if below.is_empty() { shape.extend([(last.1, base as f32 + 0.5), (first.1, base as f32 + 0.5)]); } else { shape.extend(below); }
                            out.push(Mark::shape(polygon(&shape, true), c.opacity(0.12)));
                        }
                        out.push(Mark::Path { ops: polygon(&pts, false), fill: None, holes: false, pen: Some(Pen { color: c, w: 2., dash: DASHES[j % 4].to_vec(), round: true }) });
                    }
                    if self.last && let Some(p) = lines.last().and_then(|l| l.last()) { out.extend(ringed(p.1, p.2, 4., c, ground)); }
                    under = lines.concat();
                }
                Hits::Points { xs, left, right: left + pw, top: TOP, high: ph, lo: sc.lo, span, stacked }
            }
            _ => {
                let mut all = vec![];
                for (j, s) in ser.iter().enumerate() {
                    let pts: Vec<(Value, Option<f64>)> = s.pts.clone().unwrap_or_else(|| s.ys.iter().enumerate().map(|(i, y)| (self.xs.get(i).cloned().unwrap_or(Value::Null), *y)).collect());
                    for (xv, y) in pts {
                        let (Some(y), Some(x)) = (y, time(&xv)) else { continue };
                        let (x, py) = (on(x), y_of(y));
                        out.extend(marker(j, x as f32, py as f32, 3., colour(s.swatch), p.ground));
                        all.push((x, py, j, xv, y));
                    }
                }
                Hits::Near(all)
            }
        };
        for (v, l) in &self.refs {
            let y = y_of(*v) as f32;
            out.push(Mark::line(left as f32, y, (left + pw) as f32, y, Pen { color: T::t2(), w: 1.5, dash: vec![6., 4.], round: false }));
            out.push(axis((left + pw) as f32, y - 4., l.clone(), 1., T::t2()));
        }
        hits
    }

    fn flat_bars(&self, p: &mut Plot, out: &mut Vec<Mark>) -> Hits {
        let (w, ser, n) = (p.w as f64, &*self.series, self.xs.len());
        let row = nw_chart::hbar_row_height(ser.len(), self.stacked);
        let len = |s: &str| s.encode_utf16().count() as f64;
        let words: Vec<String> = self.xs.iter().map(|x| self.xf(x)).collect();
        let label_w = (w * 0.4).floor().min((words.iter().map(|x| len(x)).fold(1., f64::max) * 7.).ceil() + 8.);
        let max = nw_chart::hbar_max(ser, n, self.stacked);
        let value_w = (ser.iter().flat_map(|s| s.ys.iter()).map(|y| len(&self.f(*y))).fold(1., f64::max) * CH).ceil() + 8.;
        let (tx, tw) = (label_w as f32, (w - label_w - value_w).max(10.) as f32);
        let one = self.stacked || ser.len() == 1;
        let small = |x: f32, y: f32, text: String, mono: bool, end: f32| Mark::Words(Words { x, y, text: text.into(), size: 12., mono, weight: 400., color: if mono { T::t1() } else { T::t2() }, end });
        for (i, label) in words.iter().enumerate() {
            let mid = (i as f64 * row + row / 2.) as f32;
            out.push(small(0., mid + 4., label.clone(), false, 0.));
            let bar = |y: f32, h: f32, from: f32, w: f32, c: Hsla| Mark::quad(tx + from, y, w.max(1.), h, (h / 2.).min(w.max(1.) / 2.), c);
            let part = |v: f64| if max > 0. { (v / max) as f32 * tw } else { 0. };
            if one {
                out.push(bar(mid - 4., 8., 0., tw, T::bg3()));
                let mut acc = 0.;
                for (j, s) in ser.iter().enumerate() {
                    let v = y_at(s, i).unwrap_or(0.).max(0.);
                    if v == 0. || max == 0. { continue; }
                    let gap = if j > 0 { 1. } else { 0. };
                    out.push(bar(mid - 4., 8., part(acc) + gap, part(v) - 2. * gap, colour(s.swatch)));
                    acc += v;
                }
                out.push(small(p.w, mid + 4., self.f(Some(nw_chart::hbar_total(ser, i))), true, 1.));
            } else {
                for (j, s) in ser.iter().enumerate() {
                    let y = mid - ser.len() as f32 * 3. + j as f32 * 6.;
                    out.push(bar(y, 4., 0., tw, T::bg3()));
                    let v = y_at(s, i).unwrap_or(0.).max(0.);
                    if v > 0. && max > 0. { out.push(bar(y, 4., 0., part(v), colour(s.swatch))); }
                }
                out.push(small(p.w, mid + 4., ser.iter().map(|s| self.f(y_at(s, i))).collect::<Vec<_>>().join(" · "), true, 1.));
            }
        }
        p.h = (row * n.max(1) as f64) as f32;
        Hits::Rows { row, n }
    }

    fn pie(&self, p: &mut Plot, out: &mut Vec<Mark>) -> Hits {
        let total: f64 = self.slices.iter().map(|s| s.value.max(0.)).sum();
        let r = (p.w.min(p.h) / 2. - 1.).max(10.);
        let (hole, cx, cy) = (r * 0.6, r + 1., p.h / 2.);
        let mut a = -PI / 2.;
        let mut parts = vec![];
        for (i, s) in self.slices.iter().enumerate() {
            let v = s.value.max(0.);
            if v == 0. || total == 0. { continue; }
            let turn = (v / total) as f32 * TAU;
            let at = |r: f32, a: f32| (cx + r * a.cos(), cy + r * a.sin());
            let whole = turn >= TAU - 1e-5;
            let (o, h) = (at(r, a), at(hole, a + turn));
            let mut ops = vec![Op::M(o.0, o.1)];
            ops.extend(draw::arc(cx, cy, r, r, 0., a, turn));
            if whole { ops.extend([Op::Z, Op::M(h.0, h.1)]); } else { ops.push(Op::L(h.0, h.1)); }
            ops.extend(draw::arc(cx, cy, hole, hole, 0., a + turn, -turn));
            ops.push(Op::Z);
            out.push(Mark::Path { ops, fill: Some(colour(s.swatch)), holes: true, pen: Some(Pen::new(p.ground, 2.)) });
            parts.push((a, a + turn, i));
            a += turn;
        }
        // Shares add up to 100% by themselves: the hole says a sum only.
        if self.total && self.format != "pct" && self.format != "pct1" {
            out.push(Mark::Words(Words { x: cx, y: cy + 5., text: self.f(Some(total)).into(), size: 15., mono: true, weight: 500., color: T::t1(), end: 0.5 }));
        }
        Hits::Ring { cx, cy, r, hole, parts }
    }
}

/// A number as the formats take it: whole where it is.
fn num(x: f64) -> Value { crate::inputs::figure(x) }

/// A bar from `y0` to its value's end `y1`, round there, square at the base.
fn bar(x: f32, y0: f32, w: f32, y1: f32, r: f32) -> Vec<Op> {
    let r = r.min(w / 2.).min((y1 - y0).abs()).max(0.);
    let d = if y1 <= y0 { r } else { -r };
    let (a, b) = ((x, y1 + d), (x + w - r, y1));
    vec![Op::M(x, y0), Op::L(a.0, a.1), draw::quad_to(a, (x, y1), (x + r, y1)), Op::L(b.0, b.1), draw::quad_to(b, (x + w, y1), (x + w, y1 + d)), Op::L(x + w, y0), Op::Z]
}

/// A mark with a line of the ground's colour round it, so marks over each other are told apart.
fn ringed(x: f32, y: f32, r: f32, c: Hsla, ground: Hsla) -> [Mark; 2] { [Mark::disc(x, y, r + 1., ground), Mark::disc(x, y, r - 1., c)] }
/// A series' own shape in a scatter.
fn marker(j: usize, x: f32, y: f32, r: f32, c: Hsla, ground: Hsla) -> Vec<Mark> {
    let shape = |p: &[(f32, f32)]| vec![Mark::Path { ops: polygon(p, true), fill: Some(c), holes: false, pen: Some(Pen::new(ground, 2.)) }];
    match j % 4 {
        0 => ringed(x, y, r, c, ground).to_vec(),
        1 => vec![Mark::quad(x - r - 1., y - r - 1., 2. * r + 2., 2. * r + 2., 2., ground), Mark::quad(x - r + 1., y - r + 1., 2. * r - 2., 2. * r - 2., 0., c)],
        2 => shape(&[(x, y - r * 1.15), (x + r * 1.1, y + r * 0.85), (x - r * 1.1, y + r * 0.85)]),
        _ => shape(&[(x, y - r * 1.25), (x + r * 1.25, y), (x, y + r * 1.25), (x - r * 1.25, y)]),
    }
}

/// What is under a point, by the kind of chart.
#[derive(Clone, Debug)]
enum Hits {
    None,
    Bands { left: f64, band: f64, n: usize, thick: f64, group: f64, stacked: bool },
    Points { xs: Vec<Option<f64>>, left: f64, right: f64, top: f64, high: f64, lo: f64, span: f64, stacked: bool },
    Near(Vec<(f64, f64, usize, Value, f64)>),
    Rows { row: f64, n: usize },
    Ring { cx: f32, cy: f32, r: f32, hole: f32, parts: Vec<(f32, f32, usize)> },
}

/// What the tooltip says: its head, its lines, and the marks over the chart.
#[derive(Clone, Debug, PartialEq)]
pub struct Hit { pub title: Option<SharedString>, pub rows: Vec<(Hsla, SharedString, SharedString)>, pub marks: Vec<Mark> }

#[derive(Clone, Debug)]
pub struct Plot { chart: Rc<Chart>, pub w: f32, pub h: f32, pub marks: Rc<Vec<Mark>>, hits: Hits, ground: Hsla }

impl Plot {
    pub fn pick(&self, px: f32, py: f32) -> Option<Hit> {
        let c = &*self.chart;
        let title = |i: usize| (!c.no_x).then(|| c.xs.get(i).map(|x| c.xf(x).into())).flatten();
        let row = |s: &Series, y: Option<f64>| (colour(s.swatch), SharedString::from(s.name.clone()), SharedString::from(c.f(y)));
        let rows = |i: usize| c.series.iter().map(|s| row(s, y_at(s, i))).collect::<Vec<_>>();
        let (x, y) = (px as f64, py as f64);
        match &self.hits {
            Hits::None => None,
            Hits::Bands { left, band, n, thick, group, stacked } => {
                let i = ((x - left) / band).floor();
                if i < 0. || i >= *n as f64 { return None; }
                let i = i as usize;
                if *stacked { return Some(Hit { title: title(i), rows: rows(i), marks: vec![] }); }
                let gx = left + band * i as f64 + (band - group) / 2.;
                let j = ((x - gx) / (thick + 2.)).floor().clamp(0., c.series.len().saturating_sub(1) as f64) as usize;
                let s = c.series.get(j)?;
                Some(Hit { title: title(i), rows: vec![row(s, y_at(s, i))], marks: vec![] })
            }
            Hits::Points { xs, left, right, top, high, lo, span, stacked } => {
                if x < left - 8. || x > right + 8. { return None; }
                let (i, at) = xs.iter().enumerate().filter_map(|(i, x)| Some((i, (*x)?))).min_by(|a, b| (a.1 - x).abs().total_cmp(&(b.1 - x).abs()))?;
                let mut marks = vec![Mark::hair(at as f32 - 0.5, *top as f32, 1., *high as f32, T::line_2())];
                let mut acc = 0.;
                for s in c.series.iter() {
                    let Some(mut v) = y_at(s, i) else { continue };
                    if *stacked { acc += v; v = acc; }
                    marks.extend(ringed(at as f32, (top + high - (v - lo) / span * high) as f32, 4., colour(s.swatch), self.ground));
                }
                Some(Hit { title: title(i), rows: rows(i), marks })
            }
            Hits::Near(all) => {
                let pts: Vec<(f64, f64)> = all.iter().map(|p| (p.0, p.1)).collect();
                let (x, y, j, xv, v) = &all[nw_chart::pick(&pts, x, y)?];
                let s = &c.series[*j];
                Some(Hit { title: Some(c.xf(xv).into()), rows: vec![row(s, Some(*v))], marks: marker(*j, *x as f32, *y as f32, 4., colour(s.swatch), self.ground) })
            }
            Hits::Rows { row, n } => { let i = (y / row).floor(); (i >= 0. && i < *n as f64).then(|| Hit { title: Some(c.xf(&c.xs[i as usize]).into()), rows: rows(i as usize), marks: vec![] }) }
            Hits::Ring { cx, cy, r, hole, parts } => {
                let (dx, dy) = (px - cx, py - cy);
                let d = dx.hypot(dy);
                if d < *hole || d > *r { return None; }
                let mut a = dy.atan2(dx);
                if a < -PI / 2. { a += TAU; }
                let s = &c.slices[parts.iter().find(|q| a >= q.0 && a < q.1)?.2];
                let share = c.share(s.value);
                let v = if c.format == "pct" { share } else { format!("{} · {share}", c.f(Some(s.value))) };
                Some(Hit { title: None, rows: vec![(colour(s.swatch), s.label.clone().into(), v.into())], marks: vec![] })
            }
        }
    }
}

/// The drawing itself; `at` is told where it stands.
pub fn lines(p: &Rc<Plot>, at: Rc<std::cell::Cell<Bounds<Pixels>>>) -> Canvas<()> {
    let marks = p.marks.clone();
    canvas(move |b, _, _| at.set(b), move |b, _, window, cx| draw::paint(&marks, b.origin, window, cx)).size_full()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::eval::World;
    use core::prelude::v1::test;
    use serde_json::json;

    fn chart(p: Value) -> Rc<Chart> {
        let world = World { data: json!({}), store: json!({}), defaults: json!({}), state: json!({}), now: 0, fixed: true, zone: Zone::utc() };
        let next = std::cell::Cell::new(None);
        Rc::new(Chart::read(&p, &Eval::new(&world, None, &next)))
    }
    fn rows(h: &Hit) -> Vec<(String, String)> { h.rows.iter().map(|r| (r.1.to_string(), r.2.to_string())).collect() }

    #[test]
    fn a_band_says_the_nearest_bar() {
        let c = chart(json!({ "kind": "bar", "items": [{ "d": "Mon", "a": 4, "b": 2 }, { "d": "Tue", "a": 8, "b": null }], "x": "d", "series": [{ "name": "In", "y": "a" }, { "y": "b" }] }));
        let p = c.plot(400., T::bg1());
        let h = p.pick(100., 50.).unwrap();
        assert_eq!((h.title.as_deref(), rows(&h)), (Some("Mon"), vec![("In".into(), "4".into())]));
        let h = p.pick(350., 50.).unwrap();
        assert_eq!((h.title.as_deref(), rows(&h)), (Some("Tue"), vec![("b".into(), "–".into())]));
        assert!(p.pick(2., 50.).is_none(), "over the axis' words");
        assert_eq!(c.entries().len(), 2);
    }

    #[test]
    fn a_pie_says_the_slice_and_its_hole_nothing() {
        let c = chart(json!({ "kind": "pie", "slices": [{ "label": "A", "value": 3 }, { "label": "B", "value": 1 }] }));
        let p = c.plot(200., T::bg1());
        let Hits::Ring { cx, cy, r, .. } = p.hits else { panic!() };
        assert_eq!(rows(&p.pick(cx + r * 0.8, cy + 1.).unwrap())[0].0, "A");
        assert_eq!(rows(&p.pick(cx - r * 0.5, cy - r * 0.6).unwrap())[0].0, "B");
        assert!(p.pick(cx, cy).is_none() && p.pick(cx + r * 1.2, cy).is_none());
    }

    #[test]
    fn nothing_to_show_and_one_series() {
        assert!(chart(json!({ "kind": "line", "items": [], "x": "d", "series": [{ "y": "a" }] })).is_empty());
        let c = chart(json!({ "kind": "line", "series": [{ "values": [1, 2, 3] }] }));
        assert!(!c.is_empty() && c.entries().is_empty());
        assert!(c.plot(20., T::bg1()).marks.len() > 2, "even with no room");
    }
}
