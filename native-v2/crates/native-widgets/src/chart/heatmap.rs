//! The heatmap: weeks (a column a week, Monday first) or two categories,
//! each cell one of five steps of the first series colour.

use crate::calendar::{day_key, MONTHS};
use crate::eval::{s, Eval};
use crate::look::{self, words};
use crate::sizes::*;
use chrono::{Datelike, Days, NaiveDate};
use crundi_core::nw_format::{to_number, to_text};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;
use std::cell::Cell;
use std::collections::BTreeMap;
use std::rc::Rc;

/// A cell: its step 0 to 4 and its words; None: a day outside the data.
type HeatCell = Option<(u8, SharedString)>;
/// `whole`: the columns' names as they are, where `cols` has their first two
/// letters.
#[derive(Clone, Debug, PartialEq)]
pub struct Heat { cols: Vec<SharedString>, whole: Vec<SharedString>, rows: Vec<(SharedString, Vec<HeatCell>)>, by_day: bool }

fn step(v: f64, max: f64) -> u8 { if v <= 0. || max <= 0. { 0 } else { (v / max * 4.).ceil().clamp(1., 4.) as u8 } }
/// A step's colour (`.wv-heat--<n>`).
pub fn heat(n: u8) -> Hsla { match n { 0 => T::bg3(), 1 => look::mix(T::bg3(), T::series(0), 0.3), 2 => look::mix(T::bg3(), T::series(0), 0.52), 3 => look::mix(T::bg3(), T::series(0), 0.76), _ => T::series(0) } }

/// The most weeks shown.
const WEEKS: i64 = 60;

impl Heat {
    pub fn read(p: &Value, ev: &Eval) -> Heat {
        let field = |r: &Value, k: &str, d: &str| r.get(s(p, k).unwrap_or(d)).cloned();
        let rows: Vec<(Value, Value, f64)> = ev.rows(p.get("items"), None, false).iter().filter(|r| r.v.is_object()).map(|r| {
            (field(&r.v, "x", "date").unwrap_or(Value::Null), field(&r.v, "y", "y").unwrap_or(Value::Null), field(&r.v, "value", "value").as_ref().and_then(to_number).unwrap_or(0.))
        }).collect();
        let max = rows.iter().fold(0f64, |m, r| m.max(r.2));
        let f = s(p, "format").unwrap_or_default();
        let figure = |v: f64| ev.fmt(serde_json::Number::from_f64(v).map(|n| if v.fract() == 0. { Value::from(v as i64) } else { Value::Number(n) }).as_ref(), f);
        if s(p, "columns") == Some("category") {
            let (mut xs, mut ys, mut at): (Vec<String>, Vec<String>, BTreeMap<(String, String), f64>) = Default::default();
            for (x, y, v) in &rows {
                let (x, y) = (to_text(x, ""), to_text(y, ""));
                if !xs.contains(&x) { xs.push(x.clone()); }
                if !ys.contains(&y) { ys.push(y.clone()); }
                *at.entry((x, y)).or_default() += v;
            }
            let rows = ys.iter().map(|y| (y.clone().into(), xs.iter().map(|x| { let v = at.get(&(x.clone(), y.clone())).copied().unwrap_or(0.); Some((step(v, max), format!("{x}, {y}: {}", figure(v)).into())) }).collect())).collect();
            return Heat { cols: xs.iter().map(|x| x.chars().take(2).collect::<String>().into()).collect(), whole: xs.into_iter().map(Into::into).collect(), rows, by_day: false };
        }
        let mut days: BTreeMap<NaiveDate, f64> = BTreeMap::new();
        for (x, _, v) in &rows { if let Some(d) = day_key(x, ev) { *days.entry(d).or_default() += v; } }
        let (Some(first), Some(last)) = (days.keys().next().copied(), days.keys().next_back().copied()) else { return Heat { cols: vec![], whole: vec![], rows: vec![], by_day: true } };
        let start = first - Days::new(first.weekday().num_days_from_monday() as u64);
        let weeks = ((last - start).num_days() / 7 + 1).min(WEEKS) as u64;
        let mut month = 0;
        let cols = (0..weeks).map(|k| {
            let m = (start + Days::new(k * 7)).month();
            let words = if m != month { MONTHS[m as usize - 1][..3].to_string() } else { String::new() };
            month = m;
            words.into()
        }).collect();
        let rows = (0..7u64).map(|wd| {
            let cells = (0..weeks).map(|k| {
                let d = start + Days::new(k * 7 + wd);
                (d >= first && d <= last).then(|| { let v = days.get(&d).copied().unwrap_or(0.); (step(v, max), format!("{} {}: {}", d.day(), &MONTHS[d.month0() as usize][..3], figure(v)).into()) })
            }).collect();
            (SharedString::from(["Mon", "", "Wed", "", "Fri", "", "Sun"][wd as usize]), cells)
        }).collect();
        Heat { cols, whole: vec![], rows, by_day: true }
    }

    /// A column's name where it is not whole.
    fn whole(&self, i: usize) -> Option<SharedString> { self.whole.get(i).filter(|n| **n != self.cols[i]).cloned() }
    /// The labels' column, by their longest word (11 mono).
    fn label_w(&self) -> f32 { self.rows.iter().map(|r| r.0.chars().count()).max().unwrap_or(0) as f32 * 6.6 + 4. }

    /// `on`: the cell the pointer is over, kept by the view that draws it.
    pub fn draw(&self, wide: f32, compact: bool, on: &Rc<Cell<Option<(usize, usize)>>>) -> Div {
        if self.rows.is_empty() { return look::none("Nothing to show"); }
        let (n, lab) = (self.cols.len(), self.label_w().ceil());
        let side = ((wide - lab - HEAT_GAP * n as f32) / n as f32).clamp(HEAT_MIN, if compact { HEAT_MAX_COMPACT } else { HEAT_MAX });
        let pitch = side + HEAT_GAP;
        let head = if self.by_day { 11. } else { 9. };
        let (w_all, h_all) = (lab + pitch * n as f32, head + HEAT_GAP + pitch * self.rows.len() as f32 - HEAT_GAP);
        let label = |t: &SharedString, size: Pixels| words(t.clone(), size, 1., T::t3()).font_family(T::MONO_DS).font_weight(T::W_500).whitespace_nowrap().absolute();
        // The cells are painted; the one under the pointer says its words.
        let steps: Vec<(usize, usize, u8)> = self.rows.iter().enumerate().flat_map(|(y, r)| r.1.iter().enumerate().filter_map(move |(x, c)| c.as_ref().map(|c| (x, y, c.0)))).collect();
        let cells = canvas(|_, _, _| {}, move |b, _, window, _| {
            for (x, y, s) in &steps {
                let at = Bounds::new(point(b.left() + px(*x as f32 * pitch), b.top() + px(*y as f32 * pitch)), size(px(side), px(side)));
                window.paint_quad(fill(at, heat(*s)).corner_radii(px(2.)));
            }
        }).size_full();
        let words_of: Rc<Vec<Vec<Option<SharedString>>>> = Rc::new(self.rows.iter().map(|r| r.1.iter().map(|c| c.as_ref().map(|c| c.1.clone())).collect()).collect());
        let grid = div().relative().w(px(w_all)).h(px(h_all))
            .children(self.cols.iter().enumerate().filter(|(_, t)| !t.is_empty()).map(|(i, t)| {
                let l = label(t, if self.by_day { T::TX_SMALL } else { TX_9 }).left(px(lab + HEAT_GAP + i as f32 * pitch)).top_0();
                if self.by_day { return l.into_any_element(); }
                let l = l.w(px(side)).overflow_hidden().text_center();
                match self.whole(i) { Some(name) => w::tip(l.id(("col", i)), name).into_any_element(), None => l.into_any_element() }
            }))
            .children(self.rows.iter().enumerate().filter(|(_, r)| !r.0.is_empty()).map(|(i, r)| label(&r.0, T::TX_SMALL).left_0().top(px(head + HEAT_GAP + i as f32 * pitch + (side - 11.) / 2.))))
            .child(div().absolute().left(px(lab + HEAT_GAP)).top(px(head + HEAT_GAP)).w(px(pitch * n as f32)).h(px(pitch * self.rows.len() as f32)).child(cells)
                .children((0..self.rows.len()).map(|y| {
                    let (words_of, on) = (words_of.clone(), on.clone());
                    // One area a row: a tip for the cell of it the pointer is over.
                    let tip_words = words_of.clone();
                    let tip_on = on.clone();
                    div().id(("heat", y)).absolute().left_0().right_0().top(px(y as f32 * pitch)).h(px(side))
                        .child(canvas(move |b, _, _| b, move |b, _, window, _| {
                            window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, _| {
                                if phase.bubble() && b.contains(&e.position) { on.set(Some((y, (f32::from(e.position.x - b.left()) / pitch) as usize))); }
                            });
                        }).size_full())
                        .tooltip(move |window, cx| {
                            let at = tip_on.get().filter(|a| a.0 == y).and_then(|a| tip_words[y].get(a.1).cloned().flatten()).unwrap_or_default();
                            w::tip::tooltip(at)(window, cx)
                        })
                })));
        let key = div().flex().items_center().gap(T::S_05).text_size(T::TX_SMALL).line_height(relative(T::LH)).text_color(T::t3())
            .child(div().mr(T::S_1).child("Less")).children((0..5).map(|i| div().flex_none().size(px(HEAT_MIN)).rounded(px(2.)).bg(heat(i)))).child(div().ml(T::S_1).child("More"));
        div().w_full().flex().flex_col().gap(T::S_2).child(div().id("heat").w_full().overflow_x_scroll().restrict_scroll_to_axis().child(grid)).child(key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::eval::{World, Zone};
    use core::prelude::v1::test;
    use serde_json::json;

    fn heat_of(p: Value) -> Heat {
        let world = World { data: json!({}), store: json!({}), defaults: json!({}), state: json!({}), now: 1_766_145_600_000, fixed: true, zone: Zone::utc() };
        let next = Cell::new(None);
        Heat::read(&p, &Eval::new(&world, None, &next))
    }

    #[test]
    fn weeks_start_on_monday() {
        let h = heat_of(json!({ "value": "v", "items": [{ "date": "2025-12-03", "v": 1 }, { "date": "2025-12-10", "v": 4 }] }));
        assert_eq!(h.cols.len(), 2);
        assert_eq!(h.rows[0].1[0], None, "before the first day");
        assert_eq!(h.rows[2].1[0], Some((1, "3 Dec: 1".into())));
        assert_eq!(h.rows[2].1[1], Some((4, "10 Dec: 4".into())));
        assert_eq!(h.rows[3].1[1], None, "after the last");
        assert_eq!(h.rows[4].1[0], Some((0, "5 Dec: 0".into())));
    }

    #[test]
    fn categories_add_up() {
        let h = heat_of(json!({ "columns": "category", "x": "a", "y": "b", "value": "v", "items": [{ "a": "Monday", "b": "x", "v": 1 }, { "a": "Monday", "b": "x", "v": 1 }, { "a": "Tue", "b": "y", "v": 1 }] }));
        assert_eq!(h.cols, ["Mo", "Tu"]);
        assert_eq!((h.whole(0), h.whole(1)), (Some("Monday".into()), Some("Tue".into())), "I25: the pointer gives the whole name");
        assert_eq!(h.rows[0].1[0], Some((4, "Monday, x: 2".into())));
        assert_eq!(h.rows[1].1[0], Some((0, "Monday, y: 0".into())));
    }
}
