//! The content components (docs/design-system.md, "Native widgets: the
//! components"): text, heading, icon, badge, alert, empty, metric, kv,
//! progress, countdown, log, code and image. Each reads its fields into what
//! it shows, and draws that; its sizes are the web's `wv-` rules'.

use crate::button;
use crate::chart::spark::Spark;
use crate::eval::{self, n, one_of, s, yes, Eval};
use crate::leaf::Hand;
use crate::look::{self, aligned, body, icon, mono, small, words};
use crate::model::Env;
use crate::sizes::*;
use crundi_core::nw_bind::{self, Tone};
use crundi_core::nw_format::{self, to_text};
use crundi_core::nw_layout;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;

/// Words and figures of different sizes on one line of writing (the web's
/// `align-items: baseline`): each lifted so their baselines meet. Geist and
/// Geist Mono sit .355 of their size above the middle of their line.
pub fn baseline(items: Vec<(Div, Pixels, f32)>) -> Vec<Div> {
    let drop = |s: Pixels, lh: f32| f32::from(s) * (lh / 2. - 0.355);
    let most = items.iter().map(|(_, s, l)| drop(*s, *l)).fold(0f32, f32::max);
    items.into_iter().map(|(d, s, l)| d.mb(px((most - drop(s, l)).round()))).collect()
}

// ─── Words ───

#[derive(Clone, Debug, PartialEq)]
pub struct Text { text: SharedString, tone: Tone, size: &'static str, mono: bool, lines: Option<usize>, align: &'static str }
impl Text {
    pub fn read(p: &Value, ev: &Eval) -> Text {
        Text {
            text: ev.text(p.get("text")), tone: ev.tone(p.get("tone"), "default"), size: one_of(p, "size", &["md", "sm", "lg"]), mono: yes(p, "mono"),
            lines: n(p, "lines").map(|l| l.round().clamp(1., 12.) as usize), align: one_of(p, "align", &["start", "center", "end"]),
        }
    }
    pub fn draw(&self) -> Div {
        let (size, lh) = match self.size { "sm" => (T::TX_META, T::LH), "lg" => (T::TX_BAR, 1.45), _ => (T::TX, T::LH) };
        let size = if self.tone == Tone::Meta { T::TX_META } else { size };
        aligned(words(self.text.clone(), size, lh, look::tone_text(self.tone)), self.align).min_w_0().w_full()
            .when(self.mono, |d| d.font_family(T::MONO_DS))
            // One line: no wrap as well, so its line breaks draw as spaces on that line (vendor/gpui PATCH.md (m)).
            .when_some(self.lines, |d, l| d.line_clamp(l).text_ellipsis().when(l == 1, |d| d.whitespace_nowrap()))
    }
    /// In the chip's face: 11.5, one line.
    pub fn chip(&self) -> Div {
        words(self.text.clone(), T::LEAF_CHIP_TEXT, 1.2, look::tone_text(self.tone)).min_w_0().truncate().when(self.mono, |d| d.font_family(T::MONO_DS))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Heading { text: SharedString, level: &'static str, meta: Option<SharedString> }
impl Heading {
    pub fn read(p: &Value, ev: &Eval) -> Heading {
        Heading { text: ev.text(p.get("text")), level: one_of(p, "level", &["md", "lg", "label"]), meta: p.get("meta").map(|m| ev.text(Some(m))) }
    }
    pub fn draw(&self) -> Div {
        let (size, lh, weight, fg) = match self.level { "lg" => (T::TX_BAR, 1.45, T::W_500, T::t1()), "label" => (T::TX_META, T::LH, T::W_400, T::t3()), _ => (T::TX, T::LH, T::W_500, T::t1()) };
        let mut line = vec![(words(self.text.clone(), size, lh, fg).font_weight(weight).flex_1().min_w_0(), size, lh)];
        if let Some(m) = &self.meta { line.push((mono(m.clone(), T::t3()).flex_none(), T::TX_META, T::LH)); }
        // The meta sits on the title's last line, as a baseline would with one line.
        div().w_full().flex().items_end().gap(T::S_2).children(baseline(line))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Mark { name: SharedString, size: f32, tone: Tone }
impl Mark {
    pub fn read(p: &Value, ev: &Eval) -> Mark {
        let size = n(p, "size").filter(|x| [13., 14., 15., 18., 20.].contains(x)).unwrap_or(14.);
        Mark { name: s(p, "name").unwrap_or_default().to_string().into(), size: size as f32, tone: ev.tone(p.get("tone"), "default") }
    }
    pub fn draw(&self) -> AnyElement { icon(&self.name, px(self.size), look::tone_text(self.tone)) }
    pub fn chip(&self) -> AnyElement { icon(&self.name, T::IC_ROW, look::tone_text(self.tone)) }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Badge { text: SharedString, tone: Tone, dot: bool }
impl Badge {
    pub fn read(p: &Value, ev: &Eval) -> Badge { Badge { text: ev.text(p.get("text")), tone: ev.tone(p.get("tone"), "default"), dot: yes(p, "dot") } }
    fn at(&self, h: Pixels, pad: Pixels, size: Pixels) -> Div {
        let (bg, fg) = match self.tone { Tone::Ok => (T::ok_dim(), T::ok()), Tone::Warn => (T::warn_dim(), T::warn()), Tone::Bad => (T::bad_dim(), T::bad()), _ => (T::bg3(), T::t2()) };
        div().flex_none().max_w_full().h(h).px(pad).flex().items_center().gap(GAP_6).rounded(T::R_ITEM).bg(bg).text_color(fg)
            .when(self.dot, |d| d.child(look::dot(look::tone_dot(self.tone))))
            .child(div().min_w_0().truncate().text_size(size).line_height(h).child(look::cut(self.text.clone())))
    }
    pub fn draw(&self) -> Div { self.at(BADGE_H, T::S_2, T::TX_META) }
    pub fn chip(&self) -> Div { self.at(px(18.), GAP_6, T::LEAF_CHIP_TEXT) }
}

/// An action's small button in an alert or an empty state.
#[derive(Clone, Debug, PartialEq)]
struct Act { label: SharedString }
fn act_of(p: &Value, ev: &Eval) -> Option<Act> { p.get("action").map(|_| Act { label: ev.text_or(p.get("actionLabel"), "Open") }) }

#[derive(Clone, Debug, PartialEq)]
pub struct Alert { text: SharedString, tone: Tone, act: Option<Act> }
impl Alert {
    pub fn read(p: &Value, ev: &Eval) -> Alert { Alert { text: ev.text(p.get("text")), tone: nw_bind::tone(one_of(p, "tone", &["info", "bad", "warn"])), act: act_of(p, ev) } }
    pub fn draw(&self, hand: &Hand) -> Div {
        look::alert(self.tone, self.text.clone(), self.act.as_ref().map(|a| button::act(a.label.clone(), None, hand).into_any_element())).w_full()
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Empty { icon: Option<String>, text: SharedString, act: Option<Act> }
impl Empty {
    pub fn read(p: &Value, ev: &Eval) -> Empty { Empty { icon: s(p, "icon").map(str::to_string), text: ev.text(p.get("text")), act: act_of(p, ev) } }
    pub fn draw(&self, hand: &Hand) -> Div {
        div().w_full().flex().flex_col().items_center().gap(T::S_2).py(T::S_4).px(T::S_3)
            .children(self.icon.as_ref().map(|i| icon(i, T::IC_EMPTY, T::t3())))
            .child(body(self.text.clone(), T::t2()).text_center())
            .children(self.act.as_ref().map(|a| button::act(a.label.clone(), None, hand)))
    }
}

// ─── Figures ───

#[derive(Clone, Debug, PartialEq)]
struct Delta { text: SharedString, way: Tone }
#[derive(Clone, Debug, PartialEq)]
pub struct Metric {
    label: Option<SharedString>, value: SharedString, tone: Tone, delta: Option<Delta>, sub: Option<SharedString>, spark: Option<Spark>,
    icon: Option<String>, top: bool, below: bool, align: &'static str, size: Option<Value>, in_grid: bool,
}
impl Metric {
    pub fn read(p: &Value, ev: &Eval, env: Env) -> Metric {
        let v = ev.value(p.get("value"));
        let there = v.as_ref().is_some_and(|v| !v.is_null() && v != "" && v != nw_format::DASH);
        // Green the good way, red the bad way, quiet when the widget names no
        // way; no delta beside a missing value.
        let delta = p.get("delta").filter(|d| d.is_object() && there).and_then(|d| {
            let x = ev.num(d.get("value"))?;
            let way = match s(d, "good") { _ if x == 0. => Tone::Muted, Some("up") => if x > 0. { Tone::Ok } else { Tone::Bad }, Some("down") => if x < 0. { Tone::Ok } else { Tone::Bad }, _ => Tone::Muted };
            let f = ev.fmt(serde_json::Number::from_f64(x).map(Value::Number).as_ref().map(whole).as_ref(), s(d, "format").unwrap_or_default());
            Some(Delta { text: if x > 0. { format!("+{f}").into() } else { f }, way })
        });
        Metric {
            label: p.get("label").map(|l| ev.text(Some(l))), value: ev.shown(p.get("value"), s(p, "format").unwrap_or_default()), tone: ev.tone(p.get("tone"), "default"),
            delta, sub: p.get("sub").map(|x| ev.text(Some(x))), spark: p.get("spark").filter(|x| x.is_object()).map(|x| Spark::of(x.get("values"), None, ev)),
            icon: s(p, "icon").map(str::to_string), top: s(p, "iconAt") == Some("top"), below: s(p, "labelAt") == Some("bottom"),
            align: one_of(p, "align", &["start", "center", "end"]), size: p.get("size").cloned(), in_grid: env.in_grid,
        }
    }
    /// `room`: the width of the box it stands in, which its size goes by.
    pub fn draw(&self, room: f64) -> Div {
        let (size, lh) = match nw_layout::metric_size(self.size.as_ref(), room, self.in_grid).as_str() { "sm" => (FIG_SM, 1.4), "lg" => (FIG_LG, 1.15), _ => (FIG_MD, 1.25) };
        let place = |d: Div| match self.align { "center" => d.items_center(), "end" => d.items_end(), _ => d.items_start() };
        let mark = |i: &String| icon(i, T::IC, T::t3());
        let beside = self.icon.as_ref().filter(|_| !self.top);
        let label = (self.label.as_ref().is_some_and(|l| !l.is_empty()) || beside.is_some()).then(|| {
            div().flex().items_center().gap(T::S_2).min_w_0().max_w_full().children(beside.map(mark))
                .child(small(self.label.clone().unwrap_or_default(), T::t2()).min_w_0().truncate())
        });
        let mut line = vec![(words(self.value.clone(), size, lh, look::tone_text(self.tone)).font_family(T::MONO_DS).font_weight(T::W_500).min_w_0().truncate(), size, lh)];
        if let Some(d) = &self.delta { line.push((mono(d.text.clone(), look::tone_text(d.way)).flex_none(), T::TX_META, T::LH)); }
        let figure = div().max_w_full().flex().items_end().gap(T::S_2).min_w_0().children(baseline(line));
        let sub = self.sub.as_ref().map(|x| aligned(small(x.clone(), T::t3()), self.align).max_w_full());
        let spark = self.spark.as_ref().map(|x| div().w_full().mt(T::S_1).child(x.draw()));
        let col = place(div().flex().flex_col().flex_1().min_w_0());
        // The label below: the figure, the spark, then the label and the sub.
        let col = if self.below { col.child(figure).children(spark).children(label).children(sub) } else { col.children(label).child(figure).children(sub).children(spark) };
        match self.icon.as_ref().filter(|_| self.top) {
            Some(i) => place(div().w_full().flex().flex_col().gap(T::S_2)).child(div().mt(px(3.)).child(mark(i))).child(col.flex_none().max_w_full().when(self.align == "start", |d| d.w_full())),
            None => div().w_full().flex().items_start().child(col),
        }
    }
}

/// A number with no fraction as an integer, as JSON has it.
fn whole(v: &Value) -> Value { v.as_f64().filter(|x| x.fract() == 0. && x.abs() < 1e15).map_or_else(|| v.clone(), |x| Value::from(x as i64)) }

#[derive(Clone, Debug, PartialEq)]
struct Pair { key: SharedString, value: SharedString, mono: bool }
#[derive(Clone, Debug, PartialEq)]
pub struct Kv { pairs: Vec<Pair>, more: usize, empty: Option<SharedString>, columns: Option<Value>, key_w: Option<f32> }
impl Kv {
    pub fn read(p: &Value, ev: &Eval) -> Kv {
        let f = s(p, "format").unwrap_or_default();
        let mut rows = 0;
        let pairs: Vec<Pair> = if let Some(Value::Array(a)) = p.get("pairs") {
            a.iter().filter(|x| x.is_object()).map(|x| {
                let v = ev.value(x.get("value"));
                Pair { key: ev.text(x.get("key")), value: ev.shown(x.get("value"), s(x, "format").unwrap_or(f)), mono: x.get("mono").map_or(v.as_ref().is_some_and(Value::is_number), |m| m == &Value::Bool(true)) }
            }).collect()
        } else {
            let all = ev.rows(p.get("items"), Some("key"), true);
            rows = all.len();
            all.iter().take(DRAWN).map(|r| { let v = r.v.get("value"); Pair { key: to_text(r.v.get("key").unwrap_or(&Value::Null), nw_format::DASH).into(), value: ev.on(r).fmt(v, f), mono: v.is_some_and(Value::is_number) } }).collect()
        };
        Kv { empty: pairs.is_empty().then(|| ev.text_or(p.get("empty"), "Nothing to show")), more: rows.saturating_sub(DRAWN), pairs, columns: p.get("columns").cloned(), key_w: n(p, "keyWidth").map(|x| x.clamp(80., 240.) as f32) }
    }
    pub fn draw(&self, room: f64) -> Div {
        if let Some(e) = &self.empty { return look::none(e.clone()); }
        let two = nw_layout::resolve_number(self.columns.as_ref(), nw_layout::width_class(room)) == Some(2.);
        let row = |p: &Pair| div().w_full().min_h(ROW_28).flex().items_center().gap(T::S_3).border_b_1().border_color(T::line())
            .child(words(p.key.clone(), T::TX_DESC, T::LH, T::t2()).truncate().map(|d| match self.key_w { Some(w) => d.w(px(w)).flex_none(), None => d.min_w_0() }))
            .child(body(p.value.clone(), T::t1()).flex_1().min_w_0().truncate().text_right().when(p.mono, |d| d.font_family(T::MONO_DS)));
        let d = div().w_full().flex().flex_col();
        let d = if two {
            d.children(self.pairs.chunks(2).map(|c| div().w_full().flex().gap(T::S_6).children(c.iter().map(|p| div().flex_1().min_w_0().child(row(p)))).when(c.len() == 1, |d| d.child(div().flex_1()))))
        } else { d.children(self.pairs.iter().map(row)) };
        d.when(self.more > 0, |d| d.child(crate::list::more(self.more)))
    }
}

// ─── Progress ───

#[derive(Clone, Debug, PartialEq)]
struct Amount { known: bool, pct: f32, shown: SharedString }
fn amount(value: Option<&Value>, max: Option<&Value>, f: &str, ev: &Eval) -> Amount {
    let v = ev.num(value);
    let max = if max.is_some() { ev.num(max).filter(|m| *m != 0.).unwrap_or(100.) } else { 100. };
    let pct = v.map_or(0., |v| (v / max * 100.).clamp(0., 100.));
    let shown = match v { None => nw_format::DASH.into(), Some(_) if !f.is_empty() => ev.fmt(ev.value(value).as_ref(), f), Some(_) => ev.fmt(Some(&Value::from(pct)), "pct") };
    Amount { known: v.is_some(), pct: pct as f32, shown }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Step { Done, Current, Failed, Todo }
#[derive(Clone, Debug, PartialEq)]
pub struct Progress {
    kind: &'static str, size: &'static str, at: Amount, target: Option<f32>, tone: Tone, label: Option<SharedString>, show: bool, start: bool, segments: usize,
    across: bool, live: bool, steps: Vec<(SharedString, Step)>,
}
impl Progress {
    pub fn read(p: &Value, ev: &Eval) -> Progress {
        let kind = one_of(p, "kind", &["bar", "segmented", "ring", "gauge", "steps"]);
        let steps = if kind == "steps" {
            ev.rows(p.get("items"), None, false).iter().take(DRAWN).map(|r| {
                let on = ev.on(r);
                let word = match p.get("status") { Some(t) => on.tone_word(Some(t), "todo"), None => r.v.get("status").and_then(Value::as_str).unwrap_or("todo").to_string() };
                (match p.get("text") { Some(t) => on.text(Some(t)), None => on.fmt(r.v.get("text"), "") }, match word.as_str() { "done" => Step::Done, "current" => Step::Current, "failed" => Step::Failed, _ => Step::Todo })
            }).collect()
        } else { vec![] };
        let target = p.get("target").map(|t| amount(Some(t), p.get("max"), "", ev)).filter(|a| a.known).map(|a| a.pct);
        Progress {
            kind, size: one_of(p, "size", &["md", "sm", "lg"]), at: amount(p.get("value"), p.get("max"), s(p, "format").unwrap_or_default(), ev), target, tone: ev.tone(p.get("tone"), "default"),
            label: p.get("label").map(|l| ev.text(Some(l))), show: p.get("showValue") != Some(&Value::Bool(false)), start: s(p, "labelAt") == Some("start"),
            segments: n(p, "segments").map_or(10, |x| x.round().clamp(2., 40.) as usize), across: s(p, "direction") == Some("row"), live: yes(p, "live"), steps,
        }
    }

    fn nth(&self) -> usize { match self.size { "sm" => 0, "lg" => 2, _ => 1 } }

    /// The bar alone in the chip's face: 34 × 5.
    pub fn chip(&self) -> Div {
        div().flex_none().w(px(34.)).h(px(5.)).rounded(px(2.)).bg(T::bg3()).overflow_hidden().child(div().h_full().w(relative(self.at.pct / 100.)).bg(look::tone_fill(self.tone)))
    }

    pub fn draw(&self) -> Div {
        let fill = look::tone_fill(self.tone);
        let label = |d: &SharedString| small(d.clone(), T::t2()).min_w_0().truncate();
        let col = div().w_full().flex().flex_col().gap(GAP_6);
        match self.kind {
            "steps" => {
                let list = div().flex().map(|d| if self.across { d.flex_wrap().gap_y(T::S_2).gap_x(T::S_4) } else { d.flex_col().gap(T::S_2) });
                col.children(self.label.as_ref().map(label)).child(list.children(self.steps.iter().map(|(t, st)| self.step(t, *st))))
            }
            "ring" => {
                let (d, r) = (RING[self.nth()], (RING[self.nth()] - RING_W) / 2.);
                let pct = self.at.pct / 100.;
                let fig = div().flex_none().relative().size(px(d)).flex().items_center().justify_center()
                    .child(canvas(|_, _, _| {}, move |b, _, window, _| {
                        let all = look::arc_points(d / 2., d / 2., r, -std::f32::consts::FRAC_PI_2, std::f32::consts::TAU);
                        look::stroke(window, b.origin, &all, RING_W, T::bg3(), false);
                        if pct > 0. { look::stroke(window, b.origin, &look::arc_points(d / 2., d / 2., r, -std::f32::consts::FRAC_PI_2, std::f32::consts::TAU * pct), RING_W, fill, false); }
                    }).absolute().inset_0())
                    .when(self.show && self.size != "sm", |f| f.child(words(self.at.shown.clone(), if self.size == "lg" { T::TX_BAR } else { T::TX_SMALL }, 1., T::t1()).font_family(T::MONO_DS).font_weight(T::W_500)));
                col.children(self.label.as_ref().map(label)).child(div().flex().items_center().gap(T::S_2).child(fig).when(self.show && self.size == "sm", |x| x.child(mono(self.at.shown.clone(), T::t2()))))
            }
            "gauge" => {
                let wd = GAUGE[self.nth()];
                let r = (wd - GAUGE_W) / 2.;
                let (cx, cy, pct, target) = (wd / 2., r + GAUGE_W / 2., (self.at.pct / 100.).max(0.0001), self.target);
                let pi = std::f32::consts::PI;
                let fig = canvas(|_, _, _| {}, move |b, _, window, _| {
                    look::stroke(window, b.origin, &look::arc_points(cx, cy, r, pi, pi), GAUGE_W, T::bg3(), true);
                    look::stroke(window, b.origin, &look::arc_points(cx, cy, r, pi, pi * pct), GAUGE_W, fill, true);
                    if let Some(t) = target {
                        let a = pi * (1. - t / 100.);
                        let at = |r: f32| (cx + r * a.cos(), cy - r * a.sin());
                        look::stroke(window, b.origin, &[at(r - 6.), at(r + 6.)], 2., T::t1(), false);
                    }
                }).flex_none().w(px(wd)).h(px(r + GAUGE_W));
                div().w_full().flex().child(div().flex().flex_col().items_center().gap(T::S_05).max_w_full().child(fig)
                    .when(self.show, |d| d.child(words(self.at.shown.clone(), T::TX_BAR, 1.4, T::t1()).font_family(T::MONO_DS).font_weight(T::W_500)))
                    .children(self.label.as_ref().map(|l| label(l).max_w_full())))
            }
            kind => {
                let bar = if kind == "segmented" {
                    let on = (self.at.pct / 100. * self.segments as f32).round() as usize;
                    div().w_full().flex().gap(T::S_05).children((0..self.segments).map(|i| div().flex_1().h(TRACK_LG).rounded(px(2.)).bg(if i < on { fill } else { T::bg3() })))
                } else {
                    let (h, r, up) = if self.size == "lg" { (TRACK_LG, px(3.), px(-3.)) } else { (TRACK, px(2.), px(-4.)) };
                    div().w_full().relative().h(h).rounded(r).bg(T::bg3()).child(div().h_full().max_w_full().w(relative(self.at.pct / 100.)).rounded(r).bg(fill))
                        .children(self.target.map(|t| div().absolute().top(up).left(relative(t / 100.)).ml(px(-1.)).w(TARGET_W).h(TARGET_H).rounded(px(1.)).bg(T::t1())))
                };
                let value = self.show.then(|| mono(self.at.shown.clone(), T::t2()).flex_none());
                if self.start {
                    return div().w_full().flex().items_center().gap(T::S_3).children(self.label.as_ref().map(|l| label(l).max_w(LABEL_MAX).flex_none())).child(div().flex_1().min_w_0().child(bar)).children(value);
                }
                let head = (self.label.is_some() || self.show).then(|| div().w_full().flex().items_end().gap(T::S_2).child(match &self.label { Some(l) => label(l).flex_1(), None => div().flex_1() }).children(value));
                col.children(head).child(bar)
            }
        }
    }

    fn step(&self, text: &SharedString, st: Step) -> Div {
        let mark = match st {
            Step::Done => icon("check", T::IC, T::ok()),
            Step::Failed => icon("x", T::IC, T::bad()),
            Step::Current if self.live => w::spinner(T::SPIN).into_any_element(),
            _ => div().size(STEP_RING).rounded_full().border(px(1.5)).border_color(if st == Step::Current { T::t1() } else { T::line_2() }).into_any_element(),
        };
        let on = st == Step::Current;
        div().flex().items_center().gap(T::S_2).min_w_0()
            .child(div().flex_none().size(STEP_MARK).flex().items_center().justify_center().child(mark))
            .child(words(text.clone(), T::TX_DESC, T::LH, if on { T::t1() } else { T::t2() }).min_w_0().truncate().when(on, |d| d.font_weight(T::W_500)))
    }
}

// ─── Time left ───

#[derive(Clone, Debug, PartialEq)]
pub struct Countdown { pub to: Option<i64>, label: Option<SharedString>, size: &'static str, end: Option<SharedString>, fixed: Option<i64>, zone: eval::Zone }
impl Countdown {
    pub fn read(p: &Value, ev: &Eval) -> Countdown {
        Countdown {
            to: ev.value(p.get("to")).and_then(|v| ev.time(&v)).map(|t| t as i64), label: p.get("label").map(|l| ev.text(Some(l))), size: one_of(p, "size", &["md", "sm", "lg"]),
            end: p.get("endText").map(|e| ev.text(Some(e))), fixed: ev.world.fixed.then_some(ev.world.now), zone: ev.world.zone,
        }
    }
    /// How long until its figure changes; None when it stands still (ended,
    /// no moment, a fixed time).
    pub fn next(&self, now: i64) -> Option<std::time::Duration> {
        let left = self.to? - now;
        if self.fixed.is_some() || left <= 0 { return None; }
        let unit = if left >= 3_600_000 { 60_000 } else { 1000 };
        Some(std::time::Duration::from_millis((left % unit) as u64 + 20))
    }
    pub fn now(&self) -> i64 { self.fixed.unwrap_or_else(|| chrono::Utc::now().timestamp_millis()) }
    /// Its words at `now`, and whether it is over.
    pub fn says(&self, now: i64) -> (SharedString, bool) {
        let Some(to) = self.to else { return (nw_format::DASH.into(), false) };
        let left = to - now;
        if left <= 0 { return (self.end.clone().unwrap_or_else(|| format!("Ended {}", nw_format::format(&Value::from(to), "ago", now, &self.zone)).into()), true); }
        (nw_format::format(&Value::from(left), if left >= 3_600_000 { "duration" } else { "clock" }, now, &self.zone).into(), false)
    }
    pub fn draw(&self) -> Div {
        let (text, over) = self.says(self.now());
        let size = match self.size { "sm" => FIG_SM, "lg" => FIG_LG, _ => FIG_MD };
        div().w_full().flex().flex_col().children(self.label.as_ref().map(|l| small(l.clone(), T::t2())))
            .child(if over { body(text, T::t2()) } else { words(text, size, 1.25, T::t1()).font_family(T::MONO_DS).font_weight(T::W_500) })
    }
}

// ─── Lines ───

/// What a line is, from its field or the widget's patterns.
fn level(p: &Value, line: &str, raw: Option<&Value>, pats: &[(Tone, regex::Regex)]) -> Tone {
    if let (Some(f), Some(r)) = (p.get("level").and_then(|l| s(l, "field")), raw) {
        return match to_text(r.get(f).unwrap_or(&Value::Null), "").to_lowercase().as_str() {
            "error" | "err" | "bad" | "fatal" | "failed" | "fail" => Tone::Bad,
            "warn" | "warning" => Tone::Warn,
            "ok" | "success" | "passed" | "done" => Tone::Ok,
            _ => Tone::Default,
        };
    }
    pats.iter().find(|(_, r)| r.is_match(line)).map_or(Tone::Default, |(t, _)| *t)
}

#[derive(Clone, Debug, PartialEq)]
pub struct Log { lines: Vec<(SharedString, Tone)>, wrap: bool, show: usize }
impl Log {
    pub fn read(p: &Value, ev: &Eval) -> Log {
        let v = match p.get("lines") {
            Some(Value::String(t)) if t.contains("{{") => Some(Value::from(ev.text(p.get("lines")).to_string())),
            Some(Value::String(t)) => match ev.path(t) { None if nw_bind::parse_path(t).is_none() => Some(Value::from(t.clone())), x => x },
            x => x.cloned(),
        };
        let list = match v {
            Some(Value::String(t)) => t.replace("\r\n", "\n").split('\n').map(|l| Value::from(l.to_string())).collect(),
            Some(Value::Array(a)) => a,
            Some(Value::Null) | None => vec![],
            Some(x) => vec![x],
        };
        let max = n(p, "max").map_or(500., |x| x.round().clamp(1., 500.)) as usize;
        let pats: Vec<(Tone, regex::Regex)> = p.get("level").and_then(|l| l.get("patterns")).map(|m| {
            [("bad", Tone::Bad), ("warn", Tone::Warn), ("ok", Tone::Ok)].into_iter().filter_map(|(k, t)| Some((t, regex::Regex::new(s(m, k)?).ok()?))).collect()
        }).unwrap_or_default();
        let from = list.len().saturating_sub(max);
        let lines = list[from..].iter().map(|r| {
            let t = if r.is_object() { ["text", "line", "message"].iter().find_map(|k| r.get(*k)).map_or(String::new(), |x| to_text(x, "")) } else { to_text(r, "") };
            let lv = level(p, &t, r.is_object().then_some(r), &pats);
            (SharedString::from(t), lv)
        }).collect();
        Log { lines, wrap: yes(p, "wrap"), show: n(p, "show").map_or(12., |x| x.round().clamp(1., 40.)) as usize }
    }
    /// `open`: all of it, not the last few lines.
    pub fn draw(&self, open: bool, ground: Hsla, all: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Div {
        let frame = panel(ground);
        if self.lines.is_empty() { return frame.child(small("No lines yet", T::t3())); }
        let from = if open { 0 } else { self.lines.len().saturating_sub(self.show) };
        let color = |lv: Tone| if lv == Tone::Default { T::t2() } else { look::tone_text(lv) };
        let lines = &self.lines[from..];
        let body = if self.wrap {
            // Of more than there may be, the newest stay.
            let mut left = look::MOST_WORDS;
            let kept = lines.iter().rev().take_while(|l| { let n = l.0.chars().count(); let fits = n <= left; left = left.saturating_sub(n); fits }).count().max(1);
            div().w_full().flex().flex_col().when(kept < lines.len(), |d| d.child(mono("…", T::t3()).min_h(LOG_LINE)))
                .children(lines[lines.len() - kept..].iter().map(|(t, lv)| mono(t.clone(), color(*lv)).min_h(LOG_LINE))).into_any_element()
        } else {
            let list: std::rc::Rc<Vec<_>> = std::rc::Rc::new(lines.to_vec());
            unwrapped("lines", list.iter().map(|l| l.0.as_ref()), {
                let list = list.clone();
                move |i| { let (t, lv) = &list[i]; mono(t.clone(), color(*lv)) }
            }).w_full().into_any_element()
        };
        frame.child(body).when(!open && self.lines.len() > self.show, |d| {
            d.child(div().flex().mt(T::S_1).ml(-T::S_2).child(look::own(w::small_button("all", format!("Show all {}", self.lines.len()), None, w::Kind::Ghost)).on_click(all)))
        })
    }
}
/// How far one character of the 12 mono goes (Geist Mono, 0.6 of its size).
pub const MONO_12: f32 = 7.2;

/// Lines that do not wrap, 18 high each, only those that show built. Wider
/// than their room, they scroll sideways.
fn unwrapped<'a>(id: &'static str, lines: impl Iterator<Item = &'a str>, line: impl Fn(usize) -> Div + 'static) -> Stateful<Div> {
    // A character past the Latin ones may be two wide.
    let (mut n, mut wide) = (0, 0);
    for l in lines { n += 1; wide = wide.max(l.chars().take(look::MOST_WORDS + 1).map(|c| if c < '\u{1100}' { 1 } else { 2 }).sum::<usize>()); }
    div().id(id).overflow_x_scroll().restrict_scroll_to_axis()
        .child(crate::list::cull(n, LOG_LINE, move |i| line(i).h(LOG_LINE).whitespace_nowrap().into_any_element()).min_w(px(wide as f32 * MONO_12 + 1.)))
}

/// The box of a log or a piece of code: `bg0` with a `line` edge, `bg1` where the ground is `bg0`.
fn panel(ground: Hsla) -> Div {
    div().w_full().flex().flex_col().py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line()).bg(if ground == T::bg0() { T::bg1() } else { T::bg0() })
}

#[derive(Clone, Debug, PartialEq)]
pub struct Code { pub text: SharedString, language: SharedString, wrap: bool }
impl Code {
    pub fn read(p: &Value, ev: &Eval) -> Code { Code { text: ev.text(p.get("text")), language: s(p, "language").unwrap_or_default().to_string().into(), wrap: yes(p, "wrap") } }
    pub fn draw(&self, ground: Hsla, copy: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Div {
        let line = |t: &str| mono(SharedString::from(t.to_string()), T::t2());
        let text = if self.wrap {
            div().flex_1().min_w_0().flex().flex_col().children(look::cut(self.text.clone()).split('\n').map(|t| line(t).min_h(LOG_LINE))).into_any_element()
        } else {
            // Where each line begins and ends in the text.
            let mut at = 0;
            let ends: Vec<(usize, usize)> = self.text.split('\n').map(|l| { let from = at; at += l.len() + 1; (from, from + l.len()) }).collect();
            let all = self.text.clone();
            unwrapped("code", self.text.split('\n'), move |i| line(&all[ends[i].0..ends[i].1])).flex_1().min_w_0().into_any_element()
        };
        let bar = div().flex_none().h(CODE_BAR).mt(px(-2.)).mr(-T::S_2).flex().items_center().gap(T::S_2)
            .when(!self.language.is_empty(), |d| d.child(words(self.language.clone(), T::TX_SMALL, 1., T::t3()).font_family(T::MONO_DS).font_weight(T::W_500)))
            .child(look::own(w::row_icon_button("copy", w::IconName::Copy, "Copy")).p_0().on_click(copy));
        panel(ground).child(div().w_full().flex().items_start().gap(T::S_2).child(text).child(bar))
    }
}

// ─── A picture ───

#[derive(Clone, Debug, PartialEq)]
pub struct Picture { pub src: SharedString, alt: SharedString, cover: bool, height: Option<f32>, ratio: Option<f32> }
impl Picture {
    pub fn read(p: &Value, ev: &Eval) -> Picture {
        // Never a web address: the widget's folder, its uploads or its project.
        let src = eval::src(p.get("src"), ev);
        let web = src.to_lowercase();
        let ratio = s(p, "ratio").and_then(|r| { let (a, b) = r.split_once(':')?; Some((a.parse::<f32>().ok()?, b.parse::<f32>().ok()?)) }).filter(|(a, b)| *a > 0. && *b > 0.).map(|(a, b)| a / b);
        Picture {
            src: if web.starts_with("http:") || web.starts_with("https:") { "".into() } else { src.into() }, alt: ev.text(p.get("alt")), cover: s(p, "fit") == Some("cover"),
            height: n(p, "height").map(|h| h.clamp(24., 960.) as f32), ratio,
        }
    }
    pub fn draw(&self, wide: f32, image: Option<ImageSource>) -> Div {
        let h = self.height.or(self.ratio.map(|r| wide / r));
        let none = {
            let alt = self.alt.clone();
            move || div().size_full().flex().flex_col().items_center().justify_center().gap(T::S_1).py(T::S_4).px(T::S_3).child(icon("image", T::IC_EMPTY, T::t3())).child(small(alt.clone(), T::t3()).text_center())
        };
        let frame = div().w_full().flex().items_center().justify_center().overflow_hidden().rounded(T::R_CTL).bg(T::bg3()).when_some(h, |d, h| d.h(px(h)));
        match image {
            Some(i) => {
                let fallback = none.clone();
                frame.child(img(i).w_full().when(h.is_some(), |i| i.h_full()).rounded(T::R_CTL).object_fit(if self.cover { ObjectFit::Cover } else { ObjectFit::Contain }).with_fallback(move || fallback().into_any_element()))
            }
            None => frame.child(none()),
        }
    }
}


