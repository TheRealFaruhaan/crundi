//! The usage history (docs/build/redesign-8.md section 10; the web's `#usage-modal`: src/webapp-html.js
//! openUsageModal, drawUsageSheetMeters, renderUsageChart, bindUsageHover, loadApiSpend; shell.css `shl-usage`,
//! info.css `inf-uc`): the dialog the top bar's meters open ("open-usage"). "Usage"; each meter with the line under
//! it and, under the week's, how old the sample is; the plan; the chart's Window (Week, 5 hours, each on or off by
//! itself) and Range (5h, Day, Week, Month); the chart with its read-out under the pointer and its legend; Opus and
//! Sonnet weekly; the voice assistant's spend on the Claude API and on Deepgram; Close (and Esc, and the scrim). A
//! collaborator has none: the server refuses them the account's usage, and their one meter opens nothing.
//!
//! The chart's model is `core::usage_chart`, the words around it `core::usage_sheet`. The plot is a cached leaf
//! (`Chart`): its lines draw in once over 600 ms when it opens or its range changes (capped at `T::ANIM_FPS`, not
//! under reduced motion), then nothing redraws it until its data or its windows change. Nothing here runs on a
//! clock: the meters' words are worked out when the dialog opens and when a sample comes.

use crate::{Area, Stores};
use crundi_core::pace::{self, Age, Pace, PaceIn};
use crundi_core::usage_chart::{self as uc, DrawIn, Empty, Metric, Plot, Range, Rec, Scale};
use crundi_core::usage_sheet as us;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc, time::Duration};

/// What the API says for a 404 (`ApiError`'s words): a server from before the history.
const NOT_SUPPORTED: &str = "Not supported by this server";
/// What the dialog says then.
pub const UNSUPPORTED: &str = "This server does not support this yet. Update the server to use it.";
const LOADING: &str = "Claude usage: loading\u{2026}";
const RANGES: [Range; 4] = [Range::FiveHours, Range::Day, Range::Week, Range::Month];
const RANGE_WORDS: [&str; 4] = ["5h", "Day", "Week", "Month"];

fn now_ms() -> i64 { (crundi_core::time::now_secs() * 1000.0) as i64 }

/// A window's colour on the chart: the week the first of the series, five hours the second.
fn colour(m: Metric) -> Hsla { T::series(if m == Metric::Week { 0 } else { 1 }) }

// ─── The plot (a cached leaf) ───

/// What the plot draws.
#[derive(Clone)]
struct Data {
    recs: Rc<Vec<Rec>>,
    range: Range,
    week: bool,
    five: bool,
    /// The time it was drawn for (the window's end when it runs up to now, the "now" mark).
    now: i64,
    /// Draws in, the nth time (None: still).
    anim: Option<usize>,
}

/// Where the plot was last painted: its scales and its top left on the window (the pointer's read-out reads them).
type Placed = Rc<Cell<Option<(Scale, Point<Pixels>)>>>;

struct Chart {
    d: Data,
    placed: Placed,
}

impl Render for Chart {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("usage-chart");
        let (d1, d2, placed) = (self.d.clone(), self.d.clone(), self.placed.clone());
        let base = canvas(|_, _, _| {}, move |b, _, window, cx| paint_base(&d1, &placed, b, window, cx));
        let top = canvas(|_, _, _| {}, move |b, _, window, cx| paint_top(&d2, b, window, cx));
        let lines = div().absolute().top_0().left_0().size_full();
        let lines = match self.d.anim {
            Some(n) => {
                let d = self.d.clone();
                let anim = Animation::new(Duration::from_millis(T::UC_DRAW_MS)).with_easing(T::ease).with_max_fps(T::ANIM_FPS);
                lines.with_animation(("uc-draw", n), anim, move |el, t| el.child(lines_layer(d.clone(), t))).into_any_element()
            }
            None => lines.child(lines_layer(self.d.clone(), 1.0)).into_any_element(),
        };
        div().relative().w_full().h(T::UC_H)
            .child(base.absolute().top_0().left_0().size_full())
            .child(lines)
            .child(top.absolute().top_0().left_0().size_full())
    }
}

fn plot(w: Pixels) -> Plot {
    Plot {
        w: f32::from(w) as f64,
        h: f32::from(T::UC_H) as f64,
        pad_l: T::UC_PAD_L as f64,
        pad_r: T::UC_PAD_R as f64,
        pad_t: T::UC_PAD_T as f64,
        pad_b: T::UC_PAD_B as f64,
        tick_min: T::UC_TICK_MIN as f64,
    }
}

fn scale(d: &Data, w: Pixels) -> Scale { Scale::new(plot(w), d.range, &d.recs, d.now) }

fn pt(o: Point<Pixels>, x: f64, y: f64) -> Point<Pixels> { point(o.x + px(x as f32), o.y + px(y as f32)) }

#[derive(Clone, Copy)]
enum Anchor { Start, Middle, End }

/// Words of the chart (12 px) with their baseline at `at`, as an SVG text is placed.
#[allow(clippy::too_many_arguments)]
fn text(window: &mut Window, cx: &mut App, s: &str, family: &'static str, weight: FontWeight, color: Hsla, at: Point<Pixels>, anchor: Anchor) {
    let font = Font { family: family.into(), weight, ..crundi_theme::ui_font() };
    let runs = [TextRun { len: s.len(), font, color, background_color: None, underline: None, strikethrough: None }];
    let line = window.text_system().shape_line(SharedString::from(s.to_string()), T::TX_META, &runs, None);
    let x = match anchor { Anchor::Start => at.x, Anchor::Middle => at.x - line.width / 2., Anchor::End => at.x - line.width };
    let (asc, desc) = (line.ascent, line.descent);
    let _ = line.paint(point(x, at.y - asc), asc + desc, TextAlign::Left, None, window, cx);
}

/// A dashed upright line (the "now" mark, the pointer's guide) in `line_2`.
fn mark(window: &mut Window, o: Point<Pixels>, x: f64, p: &Plot) {
    let [a, b] = T::UC_DASH_MARK;
    let mut pb = PathBuilder::stroke(px(1.)).dash_array(&[px(a), px(b)]);
    pb.move_to(pt(o, x, p.pad_t));
    pb.line_to(pt(o, x, p.h - p.pad_b));
    if let Ok(path) = pb.build() { window.paint_path(path, T::line_2()); }
}

/// The grid and its % labels, the time ticks.
fn paint_base(d: &Data, placed: &Placed, b: Bounds<Pixels>, window: &mut Window, cx: &mut App) {
    let s = scale(d, b.size.width);
    placed.set(Some((s, b.origin)));
    let (o, p) = (b.origin, s.plot);
    for (y, words) in s.grid() {
        window.paint_quad(fill(Bounds::new(pt(o, p.pad_l, y - 0.5), size(px((p.w - p.pad_l - p.pad_r) as f32), px(1.))), T::line()));
        text(window, cx, &words, T::MONO_DS, T::W_400, T::t3(), pt(o, p.pad_l - T::UC_AXIS_GAP as f64, y + T::UC_AXIS_DY as f64), Anchor::End);
    }
    for (x, words) in s.ticks(&chrono::Local) {
        text(window, cx, &words, T::MONO_DS, T::W_400, T::t3(), pt(o, x, p.h - T::UC_TICK_DY as f64), Anchor::Middle);
    }
}

fn lines_layer(d: Data, t: f32) -> impl IntoElement {
    canvas(|_, _, _| {}, move |b, _, window, _| paint_lines(&d, b, t, window)).absolute().top_0().left_0().size_full()
}

/// `a` to `b` by `t`, channel by channel.
fn mix(a: Hsla, b: Hsla, t: f32) -> Hsla {
    let (x, y) = (Rgba::from(a), Rgba::from(b));
    let m = |p: f32, q: f32| p + (q - p) * t;
    Hsla::from(Rgba { r: m(x.r, y.r), g: m(x.g, y.g), b: m(x.b, y.b), a: m(x.a, y.a) })
}

/// One band (under or over pace) of a window: its shapes in one path, its gradient running from the plot's top
/// (`top`) to its bottom (`bottom`) as the web's userSpaceOnUse one does, whatever stretch of it the band covers.
fn band(window: &mut Window, o: Point<Pixels>, p: &Plot, shapes: &[uc::Shape], top: Hsla, bottom: Hsla) {
    let mut pb = PathBuilder::fill();
    let (mut y0, mut y1) = (f64::MAX, f64::MIN);
    for sh in shapes.iter().filter(|s| s.len() >= 3) {
        pb.move_to(pt(o, sh[0].0, sh[0].1));
        for q in &sh[1..] { pb.line_to(pt(o, q.0, q.1)); }
        pb.close();
        for q in sh { y0 = y0.min(q.1); y1 = y1.max(q.1); }
    }
    if y0 > y1 { return; }
    let (py0, py1) = (p.pad_t, p.h - p.pad_b);
    let at = |y: f64| ((y - py0) / (py1 - py0)).clamp(0.0, 1.0) as f32;
    let (a, z) = (mix(top, bottom, at(y0)), mix(top, bottom, at(y1)));
    if let Ok(path) = pb.build() { window.paint_path(path, linear_gradient(180., linear_color_stop(a, 0.), linear_color_stop(z, 1.))); }
}

fn stroke(window: &mut Window, o: Point<Pixels>, pts: &[(f64, f64)], c: Hsla, dash: Option<[f32; 2]>) {
    if pts.len() < 2 { return; }
    let mut pb = PathBuilder::stroke(T::CHART_STROKE);
    if let Some([a, b]) = dash { pb = pb.dash_array(&[px(a), px(b)]); }
    pb.move_to(pt(o, pts[0].0, pts[0].1));
    for q in &pts[1..] { pb.line_to(pt(o, q.0, q.1)); }
    if let Ok(path) = pb.build() { window.paint_path(path, c); }
}

/// The bands under, the lines on top (so two windows do not bury each other), shown from the left up to `t` of the
/// width (the draw-in; 1 when still).
fn paint_lines(d: &Data, b: Bounds<Pixels>, t: f32, window: &mut Window) {
    let s = scale(d, b.size.width);
    let Ok(layers) = uc::chart(&d.recs, d.week, d.five, &s) else { return };
    let (o, p) = (b.origin, s.plot);
    let [ua, uz] = T::UC_UNDER_A;
    let [oa, oz] = T::UC_OVER_A;
    let (under_top, under_bottom) = (Hsla { a: ua, ..T::ok() }, Hsla { a: uz, ..T::ok() });
    // The over-pace ramp as the meters take it: its far end (25 points ahead) at the top, its near end at the bottom.
    let (over_top, over_bottom) = (Hsla { a: oa, ..w::over_colour(1.0) }, Hsla { a: oz, ..w::over_colour(pace::over_mix(0.01)) });
    let clip = Bounds::new(o, size(b.size.width * t.clamp(0., 1.), b.size.height));
    window.with_content_mask(Some(ContentMask { bounds: clip }), |window| {
        for l in &layers {
            band(window, o, &p, &l.under, under_top, under_bottom);
            band(window, o, &p, &l.over, over_top, over_bottom);
        }
        for l in &layers {
            let c = colour(l.metric);
            stroke(window, o, &l.target, Hsla { a: c.a * T::UC_TARGET_O, ..c }, Some(T::UC_DASH_TARGET));
            stroke(window, o, &l.actual, c, None);
        }
    });
}

/// Each line's short name at its end, and the "now" mark.
fn paint_top(d: &Data, b: Bounds<Pixels>, window: &mut Window, cx: &mut App) {
    let s = scale(d, b.size.width);
    let (o, p) = (b.origin, s.plot);
    if let Ok(layers) = uc::chart(&d.recs, d.week, d.five, &s) {
        for l in &layers {
            text(window, cx, l.metric.short(), T::SANS, T::W_500, colour(l.metric), pt(o, l.label.0, l.label.1), Anchor::Start);
        }
    }
    if let Some(x) = s.now_mark(d.now) {
        mark(window, o, x, &p);
        text(window, cx, "now", T::SANS, T::W_400, T::t2(), pt(o, x, p.pad_t + T::UC_NOW_DY as f64), Anchor::Middle);
    }
}

// ─── The dialog ───

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Load {
    /// The first answer not here yet.
    Loading,
    Ready,
    /// A server from before the history.
    Unsupported,
}

/// The read-out under the pointer: the sample, its x on the plot, the words.
#[derive(Clone)]
struct Hover {
    at: i64,
    x: f64,
    out: uc::ReadOut,
}

/// A meter and the line under it.
struct MeterRow {
    label: &'static str,
    model: Pace,
    known: bool,
    line: Vec<us::Part>,
    note: Option<String>,
}

/// The meters' part: loading, never a sample (why, with Retry), or the meters.
enum Sheet {
    Loading,
    Failed(String),
    Rows { rows: Vec<MeterRow>, plan: String, models: Vec<MeterRow> },
}

pub struct Hist {
    stores: Stores,
    open: bool,
    range: Range,
    week: bool,
    five: bool,
    recs: Rc<Vec<Rec>>,
    load: Load,
    /// The last history asked for (a later answer wins; an earlier one is dropped).
    asked: u64,
    draw_in: DrawIn,
    /// How many times the lines drew in.
    draws: usize,
    /// The time the chart is drawn for.
    now: i64,
    /// The windows with a line, or why there is no chart.
    drawn: Vec<Metric>,
    empty: Option<Empty>,
    spend: Option<us::Spend>,
    account: Option<String>,
    /// The time the meters' words are worked out for (the dialog opened, a sample came).
    meters_now: i64,
    retrying: bool,
    hover: Option<Hover>,
    chart: Entity<Chart>,
    placed: Placed,
    focus: FocusHandle,
    _sub: Subscription,
}

struct HistH(Entity<Hist>);
impl Global for HistH {}

pub(crate) fn hist(cx: &mut App) -> Entity<Hist> {
    if let Some(h) = cx.try_global::<HistH>() { return h.0.clone(); }
    let stores = crate::stores(cx);
    let e = cx.new(|cx| Hist::new(stores, cx));
    cx.set_global(HistH(e.clone()));
    e
}

/// The driver's look at it and its presses, and the meters' "open-usage" (the web's usage-open: the dialog, not
/// Settings › Usage).
pub fn init(cx: &mut App) {
    crate::register(cx, Area::new("usage-history")
        .action("open-usage", |_, window, cx| open(window, cx))
        .state(|_, _, cx| json!({ "usageHistory": cx.try_global::<HistH>().map(|h| h.0.read(cx).props(cx)) }))
        .test_ui(|_, name, args, window, cx| {
            let a = |i: usize| args.get(i).cloned().unwrap_or_default();
            match name {
                "usage-open" => open(window, cx),
                "usage-close" => if cx.try_global::<HistH>().is_some_and(|h| h.0.read(cx).open) { w::modal_leave(window, cx) },
                "usage-range" => { let h = hist(cx); h.update(cx, |t, cx| t.set_range(Range::from_key(&a(0)), cx)) }
                // A window on or off ("week" or "five"; with "on" or "off", else flipped).
                "usage-metric" => {
                    let m = if a(0) == "five" { Metric::Five } else { Metric::Week };
                    let h = hist(cx);
                    h.update(cx, |t, cx| { let on = match a(1).as_str() { "on" => true, "off" => false, _ => !t.shown(m) }; if on != t.shown(m) { t.toggle(m, cx) } })
                }
                // The pointer at x on the plot (its units, as painted), or gone ("off").
                "usage-hover" => {
                    let h = hist(cx);
                    h.update(cx, |t, cx| match a(0).parse::<f64>() { Ok(x) => if let Some((s, _)) = t.placed.get() { t.hover_at(x, s, cx) }, Err(_) => t.unpoint(cx) })
                }
                "usage-retry" => { let h = hist(cx); h.update(cx, |t, cx| t.retry(cx)) }
                // The samples forgotten, as a fresh sign-in has none (a picture of "never a sample").
                "usage-forget" => { let u = crate::stores(cx).usage; u.update(cx, |u, cx| u.forget(cx)) }
                _ => return None,
            }
            Some(json!({ "ok": true }))
        }));
}

/// It is open (the meters keep their open look meanwhile, as the web's aria-expanded).
pub(crate) fn is_open(h: &Entity<Hist>, cx: &App) -> bool { h.read(cx).open }

/// Open the usage history over the window (the meters' press).
pub fn open(window: &mut Window, cx: &mut App) { open_then(window, cx, |_| {}); }

/// The same, told when it closes (Cru's rings: she stays open under it, and over the page again after it); false
/// when it does not open.
pub fn open_then(window: &mut Window, cx: &mut App, closed: impl Fn(&mut App) + 'static) -> bool {
    // The account's usage history: a collaborator gets their own bar and nothing else.
    if crate::stores(cx).projects.read(cx).collaborator() { return false; }
    let h = hist(cx);
    h.update(cx, |t, cx| t.opened(cx));
    let (h2, focus) = (h.clone(), h.read(cx).focus.clone());
    w::modal_pinned_edge(window, cx, T::FORM_W_WIDE, T::S_5, h.into(), move |_, cx| { h2.update(cx, |t, cx| { t.open = false; t.hover = None; cx.notify(); }); closed(cx); });
    focus.focus(window, cx);
    true
}

impl Hist {
    fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let placed: Placed = Rc::default();
        let p2 = placed.clone();
        let chart = cx.new(|_| Chart { d: Data { recs: Rc::default(), range: Range::Week, week: true, five: false, now: 0, anim: None }, placed: p2 });
        // A new sample: the meters' words at its time (only drawn while open).
        let sub = cx.observe(&stores.usage, |this: &mut Self, _, cx| { this.meters_now = now_ms(); if this.open { cx.notify(); } });
        Hist {
            stores, open: false, range: Range::Week, week: true, five: false, recs: Rc::default(), load: Load::Loading, asked: 0,
            draw_in: DrawIn::default(), draws: 0, now: 0, drawn: vec![], empty: None, spend: None, account: None, meters_now: 0,
            retrying: false, hover: None, chart, placed, focus: cx.focus_handle(), _sub: sub,
        }
    }

    fn opened(&mut self, cx: &mut Context<Self>) {
        self.open = true;
        self.meters_now = now_ms();
        self.hover = None;
        self.draw_in.ask();
        self.load_chart(cx);
        self.load_spend(cx);
        cx.notify();
    }

    fn shown(&self, m: Metric) -> bool { if m == Metric::Week { self.week } else { self.five } }

    fn set_range(&mut self, r: Range, cx: &mut Context<Self>) {
        if r == self.range { return; }
        self.range = r;
        self.draw_in.ask();
        self.load_chart(cx);
        cx.notify();
    }

    /// A window on or off: drawn again at once, not drawn in.
    fn toggle(&mut self, m: Metric, cx: &mut Context<Self>) {
        if m == Metric::Week { self.week = !self.week } else { self.five = !self.five }
        self.now = now_ms();
        self.push(None, cx);
        cx.notify();
    }

    fn load_chart(&mut self, cx: &mut Context<Self>) {
        self.asked += 1;
        let (asked, range) = (self.asked, self.range);
        let me = cx.entity().downgrade();
        crate::call(cx, move |api| api.get(&format!("/api/usage/history?range={}", range.key())), move |r, cx| {
            let _ = me.update(cx, |t, cx| t.got_chart(asked, r, cx));
        });
    }

    fn got_chart(&mut self, asked: u64, r: Result<Value, String>, cx: &mut Context<Self>) {
        // Another range was chosen meanwhile.
        if asked != self.asked { return; }
        let (recs, load) = match r {
            Ok(v) => (v.get("records").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(Rec::from_json).collect()).unwrap_or_default(), Load::Ready),
            Err(e) if e == NOT_SUPPORTED => (vec![], Load::Unsupported),
            // Drawn as nothing recorded, as the web's.
            Err(_) => (vec![], Load::Ready),
        };
        self.recs = Rc::new(recs);
        self.load = load;
        self.now = now_ms();
        self.hover = None;
        let anim = (self.draw_in.take() && !cx.reduce_motion()).then(|| { self.draws += 1; self.draws });
        self.push(anim, cx);
        cx.notify();
    }

    /// The plot's data to its leaf, and what it shows.
    fn push(&mut self, anim: Option<usize>, cx: &mut Context<Self>) {
        let s = Scale::new(plot(px(640.)), self.range, &self.recs, self.now);
        match uc::chart(&self.recs, self.week, self.five, &s) {
            Ok(l) => { self.drawn = l.iter().map(|l| l.metric).collect(); self.empty = None; }
            Err(e) => { self.drawn.clear(); self.empty = Some(e); }
        }
        self.hover = None;
        let d = Data { recs: self.recs.clone(), range: self.range, week: self.week, five: self.five, now: self.now, anim };
        self.chart.update(cx, |c, cx| { c.d = d; cx.notify(); });
    }

    fn load_spend(&mut self, cx: &mut Context<Self>) {
        if self.stores.projects.read(cx).collaborator() { self.spend = None; return; }
        let me = cx.entity().downgrade();
        crate::call(cx, |api| api.get("/api/voice/settings"), move |r, cx| {
            // Hidden on a server without the voice assistant, or on any error.
            let sp = r.ok().as_ref().and_then(us::spend);
            let has = sp.is_some();
            let _ = me.update(cx, |t, cx| if t.spend != sp { t.spend = sp; cx.notify(); });
            if !has { return; }
            crate::call(cx, |api| api.get("/api/voice/account-usage"), move |r, cx| {
                let line = r.ok().map(|a| us::account_line(&a));
                let _ = me.update(cx, |t, cx| if t.account != line { t.account = line; cx.notify(); });
            });
        });
    }

    /// Retry in the failed row: the usage, its history and the voice spend, all again.
    fn retry(&mut self, cx: &mut Context<Self>) {
        if self.retrying { return; }
        self.retrying = true;
        let (s, me) = (self.stores.clone(), cx.entity().downgrade());
        crate::call(cx, |api| api.get("/api/usage"), move |r, cx| {
            let u = r.unwrap_or_else(|e| json!({ "ok": false, "error": e }));
            s.usage.update(cx, |x, cx| x.set_usage(u, cx));
            let _ = me.update(cx, |t, cx| { t.retrying = false; t.meters_now = now_ms(); cx.notify(); });
        });
        self.load_chart(cx);
        self.load_spend(cx);
    }

    fn point(&mut self, at: Point<Pixels>, cx: &mut Context<Self>) {
        let Some((s, o)) = self.placed.get() else { return };
        self.hover_at(f32::from(at.x - o.x) as f64, s, cx);
    }

    /// The read-out at the sample nearest x; drawn again only when that sample changes.
    fn hover_at(&mut self, x: f64, s: Scale, cx: &mut Context<Self>) {
        if self.empty.is_some() || self.load != Load::Ready { return; }
        let Some(r) = uc::nearest(&self.recs, &s, x) else { return };
        if self.hover.as_ref().is_some_and(|h| h.at == r.at) { return; }
        let drawn = uc::chart(&self.recs, self.week, self.five, &s).unwrap_or_default();
        let out = uc::read_out(r, &drawn, s.span, &chrono::Local, self.now);
        self.hover = Some(Hover { at: r.at, x: s.x(r.at as f64), out });
        cx.notify();
    }

    fn unpoint(&mut self, cx: &mut Context<Self>) {
        if self.hover.take().is_some() { cx.notify(); }
    }

    fn sheet(&self, cx: &App) -> Sheet {
        let u = self.stores.usage.read(cx);
        let Some((v, _)) = u.usage.as_ref() else {
            return match u.never() { Some(e) => Sheet::Failed(format!("Usage unavailable: {e}")), None => Sheet::Loading };
        };
        let now = self.meters_now;
        let (at, stale) = u.age();
        let age = pace::age_text(&Age { updated_at: at, stale: stale.is_some(), error: stale, now, span: None });
        let row = |key: &str, label: &'static str, five: bool, window_ms: i64, segments: usize, note: Option<String>| {
            let win = v.get(key).filter(|w| w.get("utilization").is_some_and(|x| x.is_number()));
            let resets = win.and_then(|w| w.get("resetsAt")).and_then(pace::to_ms);
            let model = match win {
                Some(w) => pace::pace(PaceIn { used: w["utilization"].as_f64().unwrap_or(0.0), resets_at: resets, window_ms, segments, now }),
                None => w::no_sample(segments),
            };
            let line = us::meter_line(&chrono::Local, five, win.is_some(), &model, resets);
            MeterRow { label, known: win.is_some(), model, line, note }
        };
        let rows = vec![
            row("fiveHour", "5 hours", true, pace::FIVE_HOURS_MS, 5, None),
            row("week", "Week", false, pace::WEEK_MS, 7, (!age.is_empty()).then_some(age)),
        ];
        let there = |k: &str| v.get(k).is_some_and(|x| x.is_object());
        let mut models = vec![];
        if there("weekOpus") { models.push(row("weekOpus", "Week, Opus", false, pace::WEEK_MS, 7, None)); }
        if there("weekSonnet") { models.push(row("weekSonnet", "Week, Sonnet", false, pace::WEEK_MS, 7, None)); }
        Sheet::Rows { rows, plan: us::plan_words(v.get("subscriptionType")), models }
    }

    fn props(&self, cx: &App) -> Value {
        let row = |r: &MeterRow| json!({ "label": r.label, "known": r.known, "used": r.model.used, "word": r.model.word,
            "line": r.line.iter().map(|p| p.0.as_str()).collect::<String>(), "note": r.note });
        let meters = match self.sheet(cx) {
            Sheet::Loading => json!({ "state": "loading", "words": LOADING }),
            Sheet::Failed(s) => json!({ "state": "failed", "words": s }),
            Sheet::Rows { rows, plan, models } => json!({ "state": "ok", "rows": rows.iter().map(row).collect::<Vec<_>>(), "plan": plan, "models": models.iter().map(row).collect::<Vec<_>>() }),
        };
        let bill = |b: &us::Bill| json!({ "amount": b.amount, "share": b.share, "meta": b.meta, "warn": b.warn });
        json!({
            "open": self.open, "range": self.range.key(), "week": self.week, "five": self.five,
            "load": match self.load { Load::Loading => "loading", Load::Ready => "ready", Load::Unsupported => "unsupported" },
            "unsupported": (self.load == Load::Unsupported).then_some(UNSUPPORTED),
            "records": self.recs.len(), "empty": self.empty.map(|e| e.title()), "drawn": self.drawn.iter().map(|m| m.name()).collect::<Vec<_>>(),
            "drawIns": self.draws, "meters": meters,
            "spend": self.spend.as_ref().map(|s| json!({ "claude": bill(&s.claude), "deepgram": bill(&s.deepgram) })), "account": self.account,
            "hover": self.hover.as_ref().map(|h| json!({ "title": h.out.title, "rows": h.out.rows.iter().map(|r| json!({ "window": r.metric.name(), "figures": r.figures, "verdict": r.verdict })).collect::<Vec<_>>() })),
        })
    }

    fn chart_el(&self, cx: &mut Context<Self>) -> AnyElement {
        let width = self.placed.get().map(|p| p.0.plot.w).unwrap_or(0.0);
        div().id("uc-chart").relative().w_full().h(T::UC_H)
            .child(self.chart.clone().cached(StyleRefinement::default().w_full().h(T::UC_H)))
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| this.point(e.position, cx)))
            .on_mouse_exit(cx.listener(|this, _: &MouseExitEvent, _, cx| this.unpoint(cx)))
            .when_some(self.hover.clone(), |d, h| {
                let x = h.x;
                let guide = canvas(|_, _, _| {}, move |b, _, window, _| mark(window, b.origin, x, &plot(b.size.width))).absolute().top_0().left_0().size_full();
                d.child(guide).child(tip(&h, width))
            })
            .into_any_element()
    }
}

/// The read-out: the sample's time, then each drawn window's figures and how it stands against the pace.
fn tip(h: &Hover, width: f64) -> Div {
    let tw = f32::from(T::UC_TIP_W) as f64;
    let left = (h.x + T::UC_TIP_OFF as f64).max(T::UC_TIP_IN as f64).min(width - tw - T::UC_TIP_IN as f64);
    div().absolute().left(px(left as f32)).top(px(T::UC_TIP_OFF)).w(T::UC_TIP_W).py(T::S_2).px(T::S_3)
        .border_1().border_color(T::line_2()).rounded(T::R_CARD).bg(T::bg2()).shadow(T::shadow_float())
        .text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2())
        .child(div().text_color(T::t3()).child(h.out.title.clone()))
        .children(h.out.rows.iter().map(|r| {
            div()
                .child(div().flex().items_center().gap(T::S_1).mt(T::S_1).text_color(T::t1())
                    .child(div().flex_none().size(T::S_2).rounded(T::S_05).bg(colour(r.metric)))
                    .child(r.metric.name())
                    .child(div().ml_auto().font_family(T::MONO_DS).text_color(T::t2()).child(r.figures.clone())))
                .child(div().when_some(r.over, |d, g| d.text_color(w::over_colour(pace::over_mix(g)))).child(r.verdict.clone()))
        }))
}

/// A meter and, under it, its line (the figures mono) and the sample's age.
fn meter_el(r: &MeterRow) -> Div {
    let words = r.line.iter().fold(w::Words::default(), |acc, (t, mono)| if *mono { acc.mono(t) } else { acc.text(t) });
    div().flex().flex_col().gap(T::S_1)
        .child(w::pace_meter_in(r.label, T::USAGE_METER_L_W, &r.model, !r.known))
        .child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(words.el(Some(T::t2())))
            .when_some(r.note.clone(), |d, n| d.child(div().text_color(T::t3()).child(n))))
}

/// A control's name and the control (`.shl-usage__ctl`).
fn ctl(label: &'static str, control: impl IntoElement) -> Div {
    div().flex().items_center().gap(T::S_2)
        .child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(label))
        .child(control)
}

/// One bill of the voice assistant (`.shl-spend`): its name and amount, the bar, the lines under it.
fn bill(title: &'static str, b: &us::Bill, extra: Option<String>) -> Div {
    let meta = |s: String| div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(s);
    div().mt(T::S_3).p(T::S_3).border_1().border_color(T::line_2()).rounded(T::R_CTL).bg(T::bg2())
        .child(div().flex().items_baseline().justify_between().gap(T::S_2)
            .child(div().flex_1().min_w_0().font_weight(T::W_600).text_color(T::t1()).child(title))
            .child(div().flex_none().font_family(T::MONO_DS).text_color(T::t2()).whitespace_nowrap().child(b.amount.clone())))
        .child(div().h(T::S_2).my(T::S_2).overflow_hidden().rounded(T::S_1).bg(T::bg0())
            .child(div().h_full().w(relative(b.share as f32)).rounded(T::S_1).bg(if b.warn.is_some() { T::bad() } else { T::accent() })))
        .child(meta(b.meta.clone()))
        .when_some(b.warn, |d, s| d.child(div().text_size(T::TX_META).line_height(relative(T::LH)).font_weight(T::W_600).text_color(T::bad()).child(s)))
        .when_some(extra, |d, s| d.child(meta(s)))
}

/// The legend's swatches: a window's line, its dashed target, a band.
fn swatch_line(c: Hsla) -> Div { div().flex_none().w(T::UC_SWATCH_W).h(T::UC_SWATCH_H).bg(c) }
fn swatch_dash(c: Hsla) -> Div {
    let dash = || div().w(T::UC_SWATCH_DASH).h(T::UC_SWATCH_H).bg(c);
    div().flex_none().flex().justify_between().w(T::UC_SWATCH_W).child(dash()).child(dash())
}
fn swatch_band(bg: impl Into<Fill>) -> Div { div().flex_none().w(T::UC_SWATCH_W).h(T::S_2).rounded(T::S_05).bg(bg) }

fn legend(drawn: &[Metric]) -> Div {
    let item = || div().flex().items_center().gap(T::S_1);
    let [actual, target, under, over] = uc::LEGEND;
    let ramp = linear_gradient(90., linear_color_stop(w::over_colour(pace::over_mix(0.01)), 0.), linear_color_stop(w::over_colour(1.0), 1.));
    div().flex().flex_wrap().items_center().gap_x(T::S_4).gap_y(T::S_1).mt(T::S_2).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2())
        .children(drawn.iter().map(|m| {
            let c = colour(*m);
            item().child(div().font_weight(T::W_500).text_color(T::t1()).child(m.name())).child(swatch_line(c)).child(actual).child(swatch_dash(c)).child(target)
        }))
        .child(item().child(swatch_band(Hsla { a: T::UC_UNDER_SWATCH_A, ..T::ok() })).child(under))
        .child(item().child(swatch_band(ramp)).child(over))
}

impl Render for Hist {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("usage-history");
        let sheet = self.sheet(cx);
        let me = cx.entity().downgrade();
        let meters = div().flex().flex_col().gap(T::S_3).mb(T::S_4);
        let (meters, models) = match sheet {
            Sheet::Loading => (meters.child(div().text_color(T::t3()).child(LOADING)), vec![]),
            Sheet::Failed(s) => (meters.child(div().flex().items_center().gap(T::S_2)
                .child(div().flex_1().min_w_0().text_color(T::t3()).child(s))
                .child(w::small_button("uc-retry", "Retry", Some(IconName::RefreshCw), w::Kind::Default).on_click(cx.listener(|this, _, _, cx| this.retry(cx))))), vec![]),
            Sheet::Rows { rows, plan, models } => (meters.children(rows.iter().map(meter_el))
                .when(!plan.is_empty(), |d| d.child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(plan))), models),
        };
        let (m1, m2) = (me.clone(), me.clone());
        let window_seg = w::seg::toggles("uc-metric", &["Week", "5 hours"], &[self.week, self.five], move |i, _, cx| {
            let m = if *i == 0 { Metric::Week } else { Metric::Five };
            let _ = m1.update(cx, |t, cx| t.toggle(m, cx));
        });
        let on = RANGES.iter().position(|r| *r == self.range).unwrap_or(2);
        let range_seg = w::segmented("uc-ranges", &RANGE_WORDS, on, move |i, _, cx| { let r = RANGES[*i]; let _ = m2.update(cx, |t, cx| t.set_range(r, cx)); });
        let controls = div().flex().flex_wrap().gap_x(T::S_4).gap_y(T::S_2).mb(T::S_3).child(ctl("Window", window_seg)).child(ctl("Range", range_seg));
        let area = match (self.load, self.empty) {
            (Load::Loading, _) => div().flex().justify_center().p(T::S_6).child(w::spinner(T::SPINNER)).into_any_element(),
            (Load::Unsupported, _) => w::empty_state("Usage history unavailable").icon(Ico::BarChart).body(UNSUPPORTED).into_any_element(),
            (Load::Ready, Some(e)) => w::empty_state(e.title()).icon(Ico::BarChart).body(e.body()).into_any_element(),
            (Load::Ready, None) => self.chart_el(cx),
        };
        let drawn = self.load == Load::Ready && self.empty.is_none();
        let body = div().id("uc-body").flex().flex_col().flex_1().min_h_0().overflow_y_scroll().px(T::S_5)
            .child(div().mb(T::S_3).text_size(T::TX_BAR).line_height(relative(T::USAGE_H_LH)).font_weight(T::W_500).child("Usage"))
            .child(meters)
            .child(controls)
            .child(area)
            .when(drawn, |d| d.child(legend(&self.drawn)))
            .when(!models.is_empty(), |d| d.child(div().flex().flex_col().gap(T::S_3).mt(T::S_4).children(models.iter().map(meter_el))))
            .when_some(self.spend.as_ref(), |d, s| d
                .child(bill("Claude API \u{b7} voice assistant", &s.claude, self.account.clone()))
                .child(bill("Deepgram \u{b7} voice assistant", &s.deepgram, None)));
        let foot = div().flex_none().flex().justify_end().mt(T::S_4).px(T::S_5)
            .child(w::button("uc-close", "Close").on_click(|_, window, cx| window.defer(cx, w::modal_leave)));
        div().id("usage-history").track_focus(&self.focus)
            .on_key_down(|e: &KeyDownEvent, window, cx| {
                if w::keys_held() || e.keystroke.key != "escape" || e.keystroke.modifiers.modified() { return; }
                cx.stop_propagation();
                window.defer(cx, w::modal_leave);
            })
            .flex().flex_col().w_full().min_h_0().max_h_full().py(T::S_5).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
            .child(body)
            .child(foot)
    }
}
