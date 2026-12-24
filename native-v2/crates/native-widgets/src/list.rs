//! Rows from data (docs/design-system.md, "Native widgets: the
//! components"): list, checklist, timeline; and `cull`, which builds only
//! the rows that show.

use crate::eval::{n, s, yes, Eval, Row};
use crate::leaf::Hand;
use crate::look::{self, body, icon, mono, small};
use crate::sizes::*;
use crundi_core::nw_bind::{self, Tone};
use crundi_core::nw_format::to_text;
use crundi_theme::T;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::rc::Rc;

/// "and 12 more".
pub fn more(rest: usize) -> Div { small(format!("and {rest} more"), T::t3()).py(GAP_6).px(T::S_2) }

// ─── Only the rows that show ───

type MakeRow = Rc<dyn Fn(usize) -> AnyElement>;

/// Rows of known heights one under the other, as high as all of them, that
/// builds only those inside the clip (and a screenful's edge round it): a
/// widget has no scroll of its own, so its rows come and go with the page's.
pub struct Cull { style: StyleRefinement, tops: Rc<Vec<f32>>, make: MakeRow }

/// `n` rows of one height.
pub fn cull(n: usize, h: Pixels, make: impl Fn(usize) -> AnyElement + 'static) -> Cull {
    let h = f32::from(h);
    Cull { style: StyleRefinement::default().w_full(), tops: Rc::new((0..=n).map(|i| i as f32 * h).collect()), make: Rc::new(make) }
}
/// Rows of these heights.
pub fn cull_of(heights: impl IntoIterator<Item = f32>, make: impl Fn(usize) -> AnyElement + 'static) -> Cull {
    let mut tops = vec![0.];
    for h in heights { tops.push(tops[tops.len() - 1] + h); }
    Cull { style: StyleRefinement::default().w_full(), tops: Rc::new(tops), make: Rc::new(make) }
}

/// How far outside the clip rows are built, so a small scroll shows them at once.
pub const EDGE: f32 = 120.;

/// The rows between `top` and `bottom`.
pub fn between(tops: &[f32], top: f32, bottom: f32) -> std::ops::Range<usize> {
    let n = tops.len() - 1;
    let a = tops[1..].partition_point(|b| *b <= top).min(n);
    let b = tops[..n].partition_point(|t| *t < bottom);
    a..b.max(a)
}

impl Styled for Cull { fn style(&mut self) -> &mut StyleRefinement { &mut self.style } }
impl IntoElement for Cull { type Element = Self; fn into_element(self) -> Self { self } }
impl Element for Cull {
    type RequestLayoutState = ();
    type PrepaintState = Vec<AnyElement>;
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        let mut style = Style::default();
        style.refine(&self.style);
        style.size.height = px(self.tops[self.tops.len() - 1]).into();
        style.flex_shrink = 0.;
        (window.request_layout(style, None, cx), ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, bounds: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) -> Vec<AnyElement> {
        let clip = window.content_mask().bounds;
        let (top, bottom) = (f32::from(clip.top() - bounds.top()) - EDGE, f32::from(clip.bottom() - bounds.top()) + EDGE);
        between(&self.tops, top, bottom).map(|i| {
            let mut e = (self.make)(i);
            let h = px(self.tops[i + 1] - self.tops[i]);
            e.layout_as_root(size(AvailableSpace::Definite(bounds.size.width), AvailableSpace::Definite(h)), window, cx);
            e.prepaint_at(point(bounds.left(), bounds.top() + px(self.tops[i])), window, cx);
            e
        }).collect()
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, _: Bounds<Pixels>, _: &mut (), rows: &mut Vec<AnyElement>, window: &mut Window, cx: &mut App) {
        for r in rows { r.paint(window, cx); }
    }
}

// ─── List ───

/// One row's words and marks.
#[derive(Clone, Debug, PartialEq)]
pub struct Li { pub row: Row, pub title: SharedString, pub sub: SharedString, pub value: SharedString, pub dot: Option<Tone>, pub on: bool }

#[derive(Clone, Debug, PartialEq)]
pub struct List { rows: Rc<Vec<Li>>, icon: Option<String>, act: bool, low: bool, more: usize, empty: SharedString }

/// The frame of a row: 32 (28 `low`), 44 with two lines; `press` for one
/// that does something as a whole. `first`: no hairline over it.
pub fn li(id: impl Into<ElementId>, h: Pixels, first: bool, on: bool, press: Option<(&Hand, Option<Row>)>) -> Stateful<Div> {
    div().id(id).relative().w_full().h(h).flex().items_center().gap(T::S_2).px(T::S_2).rounded(T::R_CTL)
        .when(!first, |d| d.child(div().absolute().top_0().left(T::S_2).right(T::S_2).h(px(1.)).bg(T::line())))
        .when(on, |d| d.bg(T::bg3()))
        .when_some(press, |d, (hand, row)| hand.press_whole(d, row).hover(|s| s.bg(T::bg3())))
}

impl List {
    pub fn read(p: &Value, ev: &Eval) -> List {
        let all = ev.rows(p.get("items"), s(p, "key"), false);
        let more = all.len().saturating_sub(DRAWN);
        let rows = all.into_iter().take(DRAWN).map(|row| {
            let on = ev.on(&row);
            Li {
                title: match p.get("title") { Some(t) => on.text(Some(t)), None => on.fmt(Some(&row.v), "") }, sub: on.text(p.get("sub")), value: on.text(p.get("value")),
                dot: p.get("dot").map(|t| on.tone(Some(t), "default")), on: p.get("selected").is_some_and(|c| on.cond(c)), row: row.clone(),
            }
        }).collect();
        List { rows: Rc::new(rows), icon: s(p, "icon").map(str::to_string), act: p.get("action").is_some(), low: yes(p, "dense"), more, empty: ev.text_or(p.get("empty"), "Nothing to show") }
    }
    /// `failed`: the row whose action failed, and the words under it.
    pub fn draw(&self, compact: bool, hand: &Hand, failed: Option<(usize, SharedString)>) -> Div {
        if self.rows.is_empty() { return look::none(self.empty.clone()); }
        let low = self.low || compact;
        let height = move |r: &Li| f32::from(if !r.sub.is_empty() { ROW_2 } else if low { T::H_SM } else { T::H_CTL });
        let part = |from: usize, to: usize| {
            let (rows, mark, act, hand) = (self.rows.clone(), self.icon.clone(), self.act, hand.clone());
            cull_of(self.rows[from..to].iter().map(height), move |i| {
                let i = i + from;
                let r = &rows[i];
                li(("li", i), px(height(r)), i == 0, r.on, act.then(|| (&hand, Some(r.row.clone()))))
                    .when_some(r.dot, |d, t| d.child(look::dot(look::tone_dot(t))))
                    .when(r.dot.is_none(), |d| d.children(mark.as_ref().map(|m| icon(m, T::IC_ROW, T::t3()))))
                    .child(div().flex_1().min_w_0().flex().flex_col().child(body(r.title.clone(), T::t1()).truncate()).when(!r.sub.is_empty(), |d| d.child(small(r.sub.clone(), T::t2()).truncate())))
                    .when(!r.value.is_empty(), |d| d.child(mono(r.value.clone(), T::t3()).flex_none().whitespace_nowrap()))
                    .into_any_element()
            })
        };
        let n = self.rows.len();
        let col = div().w_full().flex().flex_col();
        let col = match failed {
            Some((i, words)) if i < n => col.child(part(0, i + 1)).child(look::alert(Tone::Bad, words, None).my(T::S_2)).child(part(i + 1, n)),
            _ => col.child(part(0, n)),
        };
        col.when(self.more > 0, |d| d.child(more(self.more)))
    }
    pub fn place_of(&self, key: &str) -> Option<usize> { self.rows.iter().position(|r| r.row.key == key) }
}

// ─── Checklist ───

#[derive(Clone, Debug, PartialEq)]
pub struct Tick { pub row: Row, pub text: SharedString, pub id: Value, pub done: bool }
#[derive(Clone, Debug, PartialEq)]
pub struct Checklist { rows: Rc<Vec<Tick>>, can: bool, more: usize, empty: SharedString }
impl Checklist {
    pub fn read(p: &Value, ev: &Eval) -> Checklist {
        let key = s(p, "key").unwrap_or("id");
        let ticked = s(p, "bind").map(|b| match ev.path(b) { Some(Value::Array(a)) => a, _ => vec![] });
        let all = ev.rows(p.get("items"), Some(key), false);
        let more = all.len().saturating_sub(DRAWN);
        let rows = all.into_iter().take(DRAWN).map(|row| {
            let on = ev.on(&row);
            let id = row.v.get(key).cloned().unwrap_or_else(|| Value::from(row.i));
            let done = match (&ticked, p.get("done")) {
                (Some(l), _) => l.iter().any(|x| nw_bind::same(Some(x), Some(&id))),
                (None, Some(c)) => on.cond(c),
                _ => nw_bind::truthy(row.v.get("done")),
            };
            Tick { text: match p.get("text") { Some(t) => on.text(Some(t)), None => on.fmt(row.v.get("text"), "") }, id, done, row: row.clone() }
        }).collect();
        Checklist { rows: Rc::new(rows), can: p.get("bind").is_some() || p.get("action").is_some(), more, empty: ev.text_or(p.get("empty"), "Nothing to show") }
    }
    pub fn draw(&self, compact: bool, hand: &Hand, failed: Option<(usize, SharedString)>) -> Div {
        if self.rows.is_empty() { return look::none(self.empty.clone()); }
        let h = if compact { T::H_SM } else { T::H_CTL };
        // A long list has rows of one line, so only those that show are built.
        let long = self.rows.len() > LONG;
        let (rows, can, hand) = (self.rows.clone(), self.can, hand.clone());
        let row = move |i: usize| {
            let r = &rows[i];
            let mark = div().flex_none().size(T::CHECKBOX).flex().items_center().justify_center().rounded(T::R_KEY).border_1()
                .border_color(if r.done { T::t1() } else { T::line_2() }).when(r.done, |d| d.bg(T::t1()).child(icon("check", T::IC_CHEV, T::bg0())));
            div().id(("tick", i)).w_full().min_h(h).px(T::S_1).flex().items_center().gap(T::S_2).rounded(T::R_ITEM)
                .when(can, |d| look::press(d).hover(|s| s.bg(T::bg3())).on_click(hand.press(Some(r.row.clone()))))
                .child(mark).child(body(r.text.clone(), if r.done { T::t2() } else { T::t1() }).min_w_0().flex_1().when(long, |d| d.truncate()))
        };
        let col = div().w_full().flex().flex_col();
        let col = if long { col.child(cull(self.rows.len(), h, move |i| row(i).into_any_element())).children(failed.map(|(_, w)| look::alert(Tone::Bad, w, None).mt(T::S_2))) } else {
            let failed = failed.unwrap_or((usize::MAX, SharedString::default()));
            col.children((0..self.rows.len()).flat_map(move |i| {
                let bad = (i == failed.0).then(|| look::alert(Tone::Bad, failed.1.clone(), None).my(T::S_2).into_any_element());
                [Some(row(i).into_any_element()), bad].into_iter().flatten()
            }))
        };
        col.when(self.more > 0, |d| d.child(more(self.more)))
    }
    pub fn place_of(&self, key: &str) -> Option<usize> { self.rows.iter().position(|r| r.row.key == key) }
}
/// More rows than this are drawn one line each, only those that show.
pub const LONG: usize = 60;

// ─── Timeline ───

#[derive(Clone, Debug, PartialEq)]
struct Event { time: Option<SharedString>, title: SharedString, sub: SharedString, tone: Tone }
#[derive(Clone, Debug, PartialEq)]
pub struct Timeline { events: Rc<Vec<Event>>, more: usize, empty: SharedString }
impl Timeline {
    pub fn read(p: &Value, ev: &Eval) -> Timeline {
        let mut rows: Vec<(Row, Option<f64>)> = ev.rows(p.get("items"), None, false).into_iter().map(|r| { let t = ev.on(&r).value(p.get("time")).and_then(|v| ev.time(&v)); (r, t) }).collect();
        // By time when every row has one, else as they came.
        if rows.iter().all(|r| r.1.is_some()) {
            let old_first = s(p, "order") == Some("oldest-first");
            rows.sort_by(|a, b| { let c = a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal); if old_first { c } else { c.reverse() } });
        }
        let more = rows.len().saturating_sub(DRAWN);
        let f = s(p, "timeFormat").unwrap_or("ago");
        let events = rows.iter().take(DRAWN).map(|(r, _)| {
            let on = ev.on(r);
            Event { time: p.get("time").map(|t| on.fmt(on.value(Some(t)).as_ref(), f)), title: on.text(p.get("title")), sub: on.text(p.get("sub")), tone: on.tone(p.get("tone"), "default") }
        }).collect();
        Timeline { events: Rc::new(events), more, empty: ev.text_or(p.get("empty"), "Nothing to show") }
    }
    pub fn draw(&self, ground: Hsla) -> Div {
        if self.events.is_empty() { return look::none(self.empty.clone()); }
        // A long one has events of one line each, so only those that show are built.
        let long = self.events.len() > LONG;
        let events = self.events.clone();
        let one = move |i: usize| {
            let e = &events[i];
            div().relative().w_full().pl(T::S_4)
                .child(div().absolute().left(-T::S_05).top(TL_DOT_Y - T::S_05).size(T::DOT_DS + T::S_1).rounded_full().bg(ground).flex().items_center().justify_center().child(look::dot(look::tone_dot(e.tone))))
                .child(div().flex().flex_col().min_w_0().children(e.time.as_ref().map(|t| mono(t.clone(), T::t3())))
                    .child(body(e.title.clone(), T::t1()).when(long, |d| d.truncate()))
                    .when(!e.sub.is_empty(), |d| d.child(small(e.sub.clone(), T::t2()).when(long, |d| d.truncate()))))
        };
        let line = div().absolute().left(TL_LINE_X - px(0.5)).top(GAP_6).bottom(GAP_6).w(px(1.)).bg(T::line());
        let col = div().relative().w_full().flex().flex_col().child(line);
        let col = if long {
            let last = self.events.len() - 1;
            let hs: Vec<f32> = self.events.iter().enumerate().map(|(i, e)| 19.5 + if e.time.is_some() { 18. } else { 0. } + if e.sub.is_empty() { 0. } else { 18. } + if i < last { 12. } else { 0. }).collect();
            col.child(cull_of(hs, move |i| one(i).into_any_element()))
        } else { col.gap(T::S_3).children((0..self.events.len()).map(one)) };
        div().w_full().flex().flex_col().child(col).when(self.more > 0, |d| d.child(more(self.more)))
    }
}

/// A field's text as a row's own words.
pub fn plain(v: Option<&Value>) -> String { v.map_or(String::new(), |v| to_text(v, "")) }
/// A list's `limit`.
pub fn limit(p: &Value) -> usize { n(p, "limit").filter(|x| *x != 0.).map_or(DRAWN, |x| x.round().clamp(1., DRAWN as f64) as usize) }

#[cfg(test)]
mod tests {
    use super::between;

    #[test]
    fn only_the_rows_that_show() {
        let tops: Vec<f32> = (0..=500).map(|i| i as f32 * 32.).collect();
        assert_eq!(between(&tops, -120., 700.), 0..22);
        assert_eq!(between(&tops, 3200., 3264.), 100..102);
        assert_eq!(between(&tops, 99_999., 100_100.), 500..500);
        assert_eq!(between(&tops, -900., -100.), 0..0);
        assert_eq!(between(&[0.], 0., 100.), 0..0);
    }
}
