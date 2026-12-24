//! The month grid (the web's calendarGrid): Monday first, six weeks, the
//! day it is ringed, the picked one filled, a mark's dot under its figure.

use crate::eval::{s, Eval, Row, Zone};
use crate::look;
use crate::sizes::*;
use chrono::{Datelike, Days, Months, NaiveDate, TimeZone};
use crundi_core::nw_bind::Tone;
use crundi_core::nw_format::to_time;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::collections::BTreeMap;
use std::rc::Rc;

pub const MONTHS: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS: [&str; 7] = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/// The day a moment is in a zone.
pub fn civil(ms: i64, z: &Zone) -> Option<NaiveDate> { z.timestamp_millis_opt(ms).single().map(|t| t.date_naive()) }
/// The day a value names: "2025-12-19" as written, else the day of the moment it reads as.
pub fn day_in(v: &Value, z: &Zone) -> Option<NaiveDate> {
    if let Some(d) = v.as_str().filter(|t| t.len() == 10).and_then(|t| NaiveDate::parse_from_str(t, "%Y-%m-%d").ok()) { return Some(d); }
    to_time(v, z).and_then(|t| civil(t as i64, z))
}
pub fn day_key(v: &Value, ev: &Eval) -> Option<NaiveDate> { day_in(v, &ev.world.zone) }
/// "2025-12-19".
pub fn iso(d: NaiveDate) -> String { d.format("%Y-%m-%d").to_string() }

#[derive(Clone, Debug, PartialEq)]
pub struct Calendar {
    /// The first of the month it opens on.
    month: NaiveDate,
    today: Option<NaiveDate>,
    on: Option<NaiveDate>,
    marks: Rc<BTreeMap<NaiveDate, Tone>>,
    lo: Option<NaiveDate>,
    hi: Option<NaiveDate>,
    /// A press on a day picks it: the key it is saved under.
    pub bind: Option<String>,
}

fn first(d: NaiveDate) -> NaiveDate { d.with_day(1).unwrap_or(d) }
/// The month a value names ("2025-12", or a day in it).
fn month_of(v: Option<&Value>, now: i64, z: &Zone) -> NaiveDate {
    let named = v.and_then(|v| match v.as_str().filter(|t| t.len() == 7) { Some(t) => NaiveDate::parse_from_str(&format!("{t}-01"), "%Y-%m-%d").ok(), None => day_in(v, z) });
    first(named.or_else(|| civil(now, z)).unwrap_or_default())
}

fn months(d: NaiveDate, by: i32) -> NaiveDate { if by < 0 { d.checked_sub_months(Months::new(by.unsigned_abs())) } else { d.checked_add_months(Months::new(by as u32)) }.unwrap_or(d) }

impl Calendar {
    pub fn read(p: &Value, ev: &Eval) -> Calendar {
        let bind = p.get("select").and_then(|x| s(x, "bind")).map(str::to_string);
        let on = bind.as_deref().and_then(|b| ev.path(b));
        let day = |k: &str| ev.value(p.get(k)).and_then(|v| day_key(&v, ev));
        let mut marks = BTreeMap::new();
        if let Some(m) = p.get("marks").filter(|m| m.is_object()) {
            for r in ev.rows(m.get("path"), None, false) {
                let r: Row = r;
                let on = ev.on(&r);
                if let Some(d) = on.value(m.get("date")).and_then(|v| day_key(&v, ev)) { marks.insert(d, on.tone(m.get("tone"), "default")); }
            }
        }
        let month = if p.get("month").is_some() { ev.value(p.get("month")) } else { on.clone().filter(|v| !v.is_null() && v != "") };
        Calendar { month: month_of(month.as_ref(), ev.world.now, &ev.world.zone), today: civil(ev.world.now, &ev.world.zone), on: on.as_ref().and_then(|v| day_key(v, ev)), marks: Rc::new(marks), lo: day("min"), hi: day("max"), bind }
    }
    /// The month `shift` from its own.
    fn shown(&self, shift: i32) -> NaiveDate { months(self.month, shift) }
    /// The day the keys stand at in the month shown: where they were moved
    /// to, else the picked day, today, or the first.
    pub fn at(&self, shift: i32, was: Option<NaiveDate>) -> NaiveDate {
        let m = self.shown(shift);
        [was, self.on, self.today].into_iter().flatten().find(|d| first(*d) == m).map_or_else(|| self.within(m), |d| self.within(d))
    }
    fn within(&self, d: NaiveDate) -> NaiveDate { let d = self.lo.map_or(d, |l| d.max(l)); self.hi.map_or(d, |h| d.min(h)) }
    /// Where a key goes from a day, as in the date picker (its weeks begin
    /// on Monday, as they are drawn), and the shift of its month.
    pub fn go(&self, from: NaiveDate, key: &str) -> Option<(NaiveDate, i32)> {
        let by = |n: i64| from.checked_add_signed(chrono::Duration::days(n)).unwrap_or(from);
        let wd = from.weekday().num_days_from_monday() as i64;
        let to = self.within(match key {
            "left" => by(-1), "right" => by(1), "up" => by(-7), "down" => by(7), "home" => by(-wd), "end" => by(6 - wd),
            "pageup" => months(from, -1), "pagedown" => months(from, 1),
            _ => return None,
        });
        Some((to, (to.year() - self.month.year()) * 12 + to.month0() as i32 - self.month.month0() as i32))
    }
    /// `shift`: how many months from its own; `turn(by)` and `pick(day)`;
    /// `at`: the day the keys stand at, which has the handle.
    #[allow(clippy::too_many_arguments)]
    pub fn draw(&self, wide: f32, compact: bool, shift: i32, at: NaiveDate, keys: &FocusHandle, turn: impl Fn(i32, &mut Window, &mut App) + 'static, pick: impl Fn(NaiveDate, &mut Window, &mut App) + 'static) -> Div {
        let side = (wide / 7.).clamp(if compact { DAY_COMPACT[0] } else { DAY[0] }, if compact { DAY_COMPACT[1] } else { DAY[1] });
        let m = self.shown(shift);
        let start = m - Days::new(m.weekday().num_days_from_monday() as u64);
        let (turn, pick) = (Rc::new(turn), Rc::new(pick));
        let arrow = |id: &'static str, i: IconName, tip: &'static str, by: i32| { let turn = turn.clone(); look::own(w::icon_button(id, i, tip)).on_click(move |_, window, cx| turn(by, window, cx)) };
        let head = div().w_full().h(ROW_28).pl(T::S_1).flex().items_center().gap(T::S_05)
            .child(look::body(format!("{} {}", MONTHS[m.month0() as usize], m.year()), T::t1()).font_weight(T::W_500).flex_1())
            .child(arrow("prev", IconName::ChevronLeft, "Previous month", -1)).child(arrow("next", IconName::ChevronRight, "Next month", 1));
        let names = div().w_full().h(ROW_28).flex().items_center().children(WEEKDAYS.map(|d| look::words(d, T::TX_SMALL, 1., T::t3()).font_family(T::MONO_DS).font_weight(T::W_500).w(px(side)).text_center()));
        let day = |i: u64| {
            let d = start + Days::new(i);
            let out = d.month() != m.month();
            let off = self.bind.is_some() && (self.lo.is_some_and(|l| d < l) || self.hi.is_some_and(|h| d > h));
            let can = self.bind.is_some() && !off;
            let pick = pick.clone();
            div().id(("day", i)).flex_none().size(px(side)).flex().flex_col().items_center().justify_center().gap(T::S_05).rounded(T::R_ITEM)
                .border_1().border_color(if self.today == Some(d) { T::line_2() } else { transparent_black() })
                .when(self.on == Some(d), |x| x.bg(T::bg3())).when(off, |x| x.opacity(T::O_OFF))
                // One stop for Tab, and it goes from day to day.
                .when(can, |x| look::press(x).tab_stop(false).when(d == at, |x| x.track_focus(keys)).hover(|s| s.bg(T::bg3())).on_click(move |_, window, cx| pick(d, window, cx)))
                .child(look::words(d.day().to_string(), T::TX_META, 1., if out || off { T::t3() } else { T::t1() }).font_family(T::MONO_DS))
                .children(self.marks.get(&d).map(|t| div().size(DAY_MARK).rounded_full().bg(look::tone_dot(*t))))
        };
        div().w(px(side * 7.)).flex().flex_col().gap(T::S_1).child(head)
            .child(div().w_full().flex().flex_col().child(names).children((0..6u64).map(|r| div().flex().children((0..7u64).map(|c| day(r * 7 + c))))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;
    use serde_json::json;

    #[test]
    fn reads_days_and_months() {
        let z = Zone::utc();
        let now = 1_766_145_600_000; // 2025-12-19
        let d = |y, m, d| NaiveDate::from_ymd_opt(y, m, d).unwrap();
        assert_eq!(month_of(Some(&json!("2026-02")), now, &z), d(2026, 2, 1));
        assert_eq!(month_of(Some(&json!("2026-02-14")), now, &z), d(2026, 2, 1));
        assert_eq!(month_of(None, now, &z), d(2025, 12, 1));
        assert_eq!(day_in(&json!("2025-12-19T23:30:00Z"), &z), Some(d(2025, 12, 19)));
        assert_eq!(day_in(&json!("soon"), &z), None);
        assert_eq!(iso(d(2025, 1, 2)), "2025-01-02");
    }
}
