//! Kid mode's page, Progress: what the child learns (`/api/voice/kid/
//! progress`), a line an area, a bar a day; over a week, a month or all.

use super::sizes;
use crate::{services::kit as net, skills::kit::{self, arr, n, s, strs, Held, Hold}};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

const RANGES: [&str; 3] = ["week", "month", "all"];

pub struct Progress { hold: Hold, range: usize, got: Value }

impl Progress {
    pub fn new() -> Self { Progress { hold: Hold::new("the progress"), range: 1, got: Value::Null } }
    /// What has a level or a history.
    fn played(&self) -> Vec<&Value> { arr(&self.got, "areas").into_iter().filter(|a| n(a, "level") > 0. || !arr(a, "series").is_empty()).collect() }
    pub fn state(&self) -> Value {
        json!({ "hold": self.hold.state(), "range": RANGES[self.range], "areas": self.played().iter().map(|a| json!({ "label": a["label"], "level": level(a), "desc": about(a) })).collect::<Vec<_>>(), "played": minutes(&self.got) })
    }
}

/// (An older answer, for another range, is dropped by the kit's turn.)
pub fn load(me: &Entity<Progress>, cx: &mut App) {
    let path = format!("/api/voice/kid/progress?range={}", RANGES[me.read(cx).range]);
    kit::read(me, move |api| api.get(&path), |p, v, _| std::mem::replace(&mut p.got, v.clone()) != v, cx);
}

fn about(a: &Value) -> String {
    let of = |k: &str, w: &str| Some(strs(a, k)).filter(|l| !l.is_empty()).map(|l| format!("{w}: {}", l.join("; "))).unwrap_or_default();
    [s(a, "about"), of("mastered", "Mastered"), of("learning", "Learning now")].into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join(" \u{b7} ")
}
fn level(a: &Value) -> String {
    let l = n(a, "level");
    let trend = match a["trend"].as_str() { Some("up") => ", rising", Some("down") => ", dipping", Some("steady") => ", steady", _ => "" };
    format!("Level {} of 5{trend}", if l > 0. { kit::num(l) } else { "-".into() })
}
fn minutes(v: &Value) -> i64 { arr(v, "playTime").iter().map(|d| n(d, "minutes")).sum::<f64>().round() as i64 }

/// Mastery over time (`.st-spark`): a line, nothing else.
fn spark(a: &Value) -> AnyElement {
    let l: Vec<f32> = arr(a, "series").iter().filter_map(|x| x["mastery"].as_f64()).map(|x| x as f32).collect();
    match l.len() {
        0 => Empty.into_any_element(),
        1 => kit::quiet("One day so far").into_any_element(),
        _ => div().flex_none().w(sizes::SPARK_W).h(T::S_6).child(w::spark(vec![w::Series { values: l, max: 1., stroke: T::t2(), fill: transparent_black() }], 0, None).size_full()).into_any_element(),
    }
}

/// A bar a day, the last 31 (`.st-bars`).
fn bars(v: &Value) -> Div {
    let all = arr(v, "playTime");
    let max = all.iter().map(|d| n(d, "minutes")).fold(1., f64::max);
    let mut row = div().w_full().flex().items_end().gap(T::S_05).h(sizes::BARS_H);
    for (i, d) in all[all.len().saturating_sub(31)..].iter().enumerate() {
        let m = n(d, "minutes");
        let tip = format!("{}: {} min", kit::day(&d["date"]), kit::num(m));
        row = row.child(w::tip(div().id(("bar", i)).flex_1().min_w(sizes::BAR_MIN).max_w(sizes::BAR_MAX).h(px((m / max * sizes::BAR_MOST).round().max(sizes::BAR_LEAST) as f32)).rounded_t(T::S_05).bg(T::t2()), tip));
    }
    row
}

impl Held for Progress {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    fn choose(me: &Entity<Self>, name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        match name {
            "range" => {
                let Some(i) = RANGES.iter().position(|r| *r == v) else { return false };
                if me.read(cx).range != i { me.update(cx, |p, cx| { p.range = i; cx.notify(); }); load(me, cx); }
            }
            "reset" => {
                if super::on(cx) { return true; }
                let me = me.downgrade();
                kit::sure("Reset the progress?", "Every level and the whole history are forgotten.", "Reset", true, |api| api.post("/api/voice/kid/progress/reset", &json!({})), move |_, cx| if let Some(me) = me.upgrade() { net::ok(cx, "Progress reset"); load(&me, cx); }, window, cx);
            }
            _ => return false,
        }
        true
    }
}

impl Render for Progress {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-kid-progress");
        let me = cx.weak_entity();
        let range = w::segmented("kid-range", &["Week", "Month", "All"], self.range, move |i, window, cx| { let (me, v) = (me.clone(), RANGES[*i]); window.defer(cx, move |window, cx| if let Some(me) = me.upgrade() { Progress::choose(&me, "range", v, window, cx); }); });
        let part = kit::part("st-kid-progress", "Progress").right_slim(range);
        let me = cx.weak_entity();
        if let Some(e) = kit::waiting(self, Ico::Smile, move |_, cx| if let Some(me) = me.upgrade() { load(&me, cx) }) { return part.child(e); }
        let played = self.played();
        if played.is_empty() { return part.child(w::empty_state("Nothing measured yet").icon(Ico::Smile).body("Levels come from the games your child plays.")); }
        let mut card = w::list_card();
        for a in &played {
            card = card.row(w::set_row(kit::row_id(&s(a, "id")), s(a, "label")).desc(about(a)).clip().control(kit::ctls().child(spark(a)).child(kit::quiet(level(a)))));
        }
        let part = strs(&self.got, "notes").into_iter().fold(part, |p, t| p.words(t)).child(card);
        let part = if arr(&self.got, "playTime").is_empty() { part } else { part.words(format!("Played {} minutes", minutes(&self.got))).child(bars(&self.got)) };
        part.child(kit::acts().child(kit::button(self, cx, "reset", "Reset progress", w::Kind::Danger, true, None, super::on(cx))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn an_areas_words() {
        let a = json!({ "label": "Letters", "about": "Knowing letters.", "mastered": ["A", "B"], "learning": ["K"], "level": 3, "trend": "up" });
        assert_eq!((about(&a).as_str(), level(&a).as_str()), ("Knowing letters. \u{b7} Mastered: A; B \u{b7} Learning now: K", "Level 3 of 5, rising"));
        assert_eq!((about(&json!({})).as_str(), level(&json!({ "trend": "none" })).as_str()), ("", "Level - of 5"));
        assert_eq!(minutes(&json!({ "playTime": [{ "minutes": 1.2 }, { "minutes": 2.4 }] })), 4);
    }
}
