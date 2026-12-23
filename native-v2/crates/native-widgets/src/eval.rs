//! A component's fields read against the widget's data (`core::nw_bind`),
//! with the next moment a shown "3 minutes ago" changes its words noted
//! (docs/build/redesign-8-3.md 9.11: one timer for the next change).

use chrono::{FixedOffset, Local, MappedLocalTime, NaiveDate, NaiveDateTime, Offset, TimeZone, Timelike};
use crundi_core::nw_bind::{self, Ctx, Tone};
use crundi_core::nw_format;
use gpui::SharedString;
use serde_json::Value;
use std::cell::Cell;
use std::rc::Rc;

/// The zone times are shown in: the person's own, or a fixed one (UTC for
/// the samples and the tests).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Zone { Local, Fixed(FixedOffset) }

impl Zone {
    pub fn utc() -> Zone { Zone::Fixed(FixedOffset::east_opt(0).expect("zero is an offset")) }
}

impl TimeZone for Zone {
    type Offset = FixedOffset;
    fn from_offset(o: &FixedOffset) -> Zone { Zone::Fixed(*o) }
    fn offset_from_local_date(&self, d: &NaiveDate) -> MappedLocalTime<FixedOffset> {
        #[allow(deprecated)]
        match self { Zone::Local => Local.offset_from_local_date(d).map(|o| o.fix()), Zone::Fixed(o) => MappedLocalTime::Single(*o) }
    }
    fn offset_from_local_datetime(&self, d: &NaiveDateTime) -> MappedLocalTime<FixedOffset> {
        match self { Zone::Local => Local.offset_from_local_datetime(d).map(|o| o.fix()), Zone::Fixed(o) => MappedLocalTime::Single(*o) }
    }
    fn offset_from_utc_date(&self, d: &NaiveDate) -> FixedOffset {
        #[allow(deprecated)]
        match self { Zone::Local => Local.offset_from_utc_date(d).fix(), Zone::Fixed(o) => *o }
    }
    fn offset_from_utc_datetime(&self, d: &NaiveDateTime) -> FixedOffset {
        match self { Zone::Local => Local.offset_from_utc_datetime(d).fix(), Zone::Fixed(o) => *o }
    }
}

/// Everything a view's paths read, as one copy has it.
#[derive(Clone)]
pub struct World {
    /// { source: { value, error } }
    pub data: Value,
    pub store: Value,
    pub defaults: Value,
    pub state: Value,
    /// When it was drawn (epoch ms; it never ticks), and whether it is fixed.
    pub now: i64,
    pub fixed: bool,
    pub zone: Zone,
}

/// A row of data a component is drawn from: its value, its place and the
/// key it is known by.
#[derive(Clone, Debug)]
pub struct Row { pub v: Rc<Value>, pub i: i64, pub key: SharedString }
impl PartialEq for Row {
    fn eq(&self, o: &Row) -> bool { self.i == o.i && self.key == o.key && (Rc::ptr_eq(&self.v, &o.v) || self.v == o.v) }
}

/// A reader of one component's fields.
pub struct Eval<'a> {
    pub world: &'a World,
    pub row: Option<&'a Row>,
    /// The next moment (epoch ms) words this reader gave change by themselves.
    next: &'a Cell<Option<i64>>,
}

const HOUR: i64 = 3_600_000;
const MINUTE: i64 = 60_000;

/// When the words "ago" gives for `t` at `now` change next (`core::nw_format`'s
/// rule: just now, minutes, hours of the day, yesterday and tomorrow, a date).
pub fn ago_changes(t: f64, now: i64, zone: &Zone) -> Option<i64> {
    let diff = now - t as i64;
    let ad = diff.abs();
    if ad < MINUTE { return Some(if diff >= 0 { now + MINUTE - ad } else { now + ad + MINUTE }); }
    if ad < HOUR { return Some(now + if diff > 0 { MINUTE - ad % MINUTE } else { ad % MINUTE + 1 }); }
    // The hours of today, and which day it was, change at midnight at the latest.
    let secs = zone.timestamp_millis_opt(now).single()?.num_seconds_from_midnight() as i64;
    let midnight = now + 24 * HOUR - secs * 1000 - now.rem_euclid(1000);
    if ad > 48 * HOUR && diff > 0 { return None; }
    if ad >= 48 * HOUR { return Some(midnight); }
    Some(midnight.min(now + if diff > 0 { HOUR - ad % HOUR } else { ad % HOUR + 1 }))
}

impl<'a> Eval<'a> {
    pub fn new(world: &'a World, row: Option<&'a Row>, next: &'a Cell<Option<i64>>) -> Self { Eval { world, row, next } }
    /// The same, for one row.
    pub fn on<'b>(&'b self, row: &'b Row) -> Eval<'b> { Eval { world: self.world, row: Some(row), next: self.next } }

    pub fn ctx(&self) -> Ctx<'a, Zone> {
        let w = self.world;
        Ctx { data: &w.data, store: &w.store, store_defaults: &w.defaults, state: &w.state, row: self.row.map(|r| &*r.v), index: self.row.map(|r| r.i), now: w.now, zone: w.zone }
    }

    fn note(&self, v: &Value) {
        if self.world.fixed { return; }
        let Some(at) = nw_format::to_time(v, &self.world.zone).and_then(|t| ago_changes(t, self.world.now, &self.world.zone)) else { return };
        if self.next.get().is_none_or(|n| at < n) { self.next.set(Some(at)); }
    }
    /// Note what a text field shows in "ago".
    fn notes(&self, v: &Value) {
        if self.world.fixed { return; }
        match v {
            Value::String(s) if s.contains("ago") => for (p, f) in nw_bind::template_paths(s) {
                if f == "ago" && let Some(x) = nw_bind::read_path(p, &self.ctx()) { self.note(&x); }
            },
            Value::Object(o) if o.get("format").is_some_and(|f| f == "ago") => {
                if let Some(x) = o.get("bind").and_then(Value::as_str).and_then(|p| nw_bind::read_path(p, &self.ctx()).map(|c| c.into_owned())) { self.note(&x); }
            }
            _ => {}
        }
    }

    /// A text field's words; "" when it is not given.
    pub fn text(&self, v: Option<&Value>) -> SharedString {
        let Some(v) = v else { return SharedString::default() };
        self.notes(v);
        nw_bind::eval_text(v, &self.ctx()).into()
    }
    /// The same, or `d` when the field is not given.
    pub fn text_or(&self, v: Option<&Value>, d: &str) -> SharedString { if v.is_some() { self.text(v) } else { SharedString::from(d.to_string()) } }
    pub fn value(&self, v: Option<&Value>) -> Option<Value> {
        let v = v?;
        self.notes(v);
        nw_bind::eval_value(v, &self.ctx())
    }
    pub fn num(&self, v: Option<&Value>) -> Option<f64> { self.value(v).as_ref().and_then(nw_format::to_number) }
    pub fn cond(&self, v: &Value) -> bool { nw_bind::eval_cond(v, &self.ctx()) }
    pub fn tone(&self, v: Option<&Value>, d: &str) -> Tone { nw_bind::tone(&self.tone_word(v, d)) }
    pub fn tone_word(&self, v: Option<&Value>, d: &str) -> String { v.map_or_else(|| d.to_string(), |v| nw_bind::resolve_tone(v, &self.ctx(), d)) }
    pub fn path(&self, p: &str) -> Option<Value> { nw_bind::read_path(p, &self.ctx()).map(|c| c.into_owned()) }
    /// A value in a format ("" for none), a missing one "–".
    pub fn fmt(&self, v: Option<&Value>, f: &str) -> SharedString {
        let v = v.unwrap_or(&Value::Null);
        if f == "ago" { self.note(v); }
        nw_format::format(v, f, self.world.now, &self.world.zone).into()
    }
    /// A "value" field in its format: a template is its own words.
    pub fn shown(&self, v: Option<&Value>, f: &str) -> SharedString {
        let x = self.value(v);
        if v.and_then(Value::as_str).is_some_and(|s| s.contains("{{")) { return x.as_ref().and_then(Value::as_str).unwrap_or_default().to_string().into(); }
        self.fmt(x.as_ref(), f)
    }
    pub fn time(&self, v: &Value) -> Option<f64> { nw_format::to_time(v, &self.world.zone) }

    /// The rows of `items` (a path or a list written out), known by their
    /// `key` field (else "id", else their place); an object's entries as
    /// { key, value } with `objects`.
    pub fn rows(&self, items: Option<&Value>, key: Option<&str>, objects: bool) -> Vec<Row> {
        let list = match items {
            Some(Value::Array(a)) => a.clone(),
            Some(Value::String(p)) => match self.path(p) {
                Some(Value::Array(a)) => a,
                Some(Value::Object(o)) if objects => o.into_iter().map(|(k, v)| serde_json::json!({ "key": k, "value": v })).collect(),
                _ => vec![],
            },
            _ => vec![],
        };
        keyed(list, key)
    }
}

/// Rows with their keys, no two the same (the web's eachRows).
pub fn keyed(list: Vec<Value>, key: Option<&str>) -> Vec<Row> {
    let mut seen = std::collections::HashSet::new();
    list.into_iter().enumerate().map(|(i, v)| {
        let named = key.and_then(|k| v.get(k)).filter(|x| !x.is_null()).map(|x| format!("k:{}", nw_format::to_text(x, "")));
        let mut k = named.unwrap_or_else(|| format!("i:{i}"));
        if seen.contains(&k) { k = format!("{k}#{i}"); }
        seen.insert(k.clone());
        Row { v: Rc::new(v), i: i as i64, key: k.into() }
    }).collect()
}

/// Whether a path holds something true.
pub fn truthy_at(ev: &Eval, p: &str) -> bool { nw_bind::truthy(ev.path(p).as_ref()) }

/// A field's string.
pub fn s<'a>(v: &'a Value, k: &str) -> Option<&'a str> { v.get(k).and_then(Value::as_str) }
/// A field that is true.
pub fn yes(v: &Value, k: &str) -> bool { v.get(k) == Some(&Value::Bool(true)) }
/// A field's number as written.
pub fn n(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(nw_format::to_number) }
/// One of these words, else the first.
pub fn one_of(v: &Value, k: &str, words: &[&'static str]) -> &'static str { s(v, k).and_then(|x| words.iter().copied().find(|w| *w == x)).unwrap_or(words[0]) }

/// Where a file field points (the web's resolveSrc): the ref itself, a
/// template, or a path to a value naming one (an upload's `{ ref }`).
pub fn src(v: Option<&Value>, ev: &Eval) -> String {
    fn of(x: Option<&Value>) -> String {
        match x {
            Some(Value::String(s)) => s.clone(),
            Some(Value::Array(a)) => of(a.first()),
            Some(Value::Object(o)) => o.get("ref").and_then(Value::as_str).unwrap_or_default().to_string(),
            _ => String::new(),
        }
    }
    match v {
        Some(Value::String(p)) if p.contains("{{") => ev.text(v).to_string(),
        Some(Value::String(p)) if p.starts_with("https://") || p.contains('/') => p.clone(),
        Some(Value::String(p)) => of(ev.path(p).as_ref()),
        Some(Value::Object(o)) => of(o.get("bind").and_then(Value::as_str).and_then(|p| ev.path(p)).as_ref()),
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn ago_changes_when_its_words_do() {
        let z = Zone::utc();
        let now = 1_766_145_600_000i64 + 34_567; // 2025-12-19 12:00:34.567
        let words = |t: i64, at: i64| nw_format::format(&Value::from(t), "ago", at, &z);
        for back in [0, 20_000, 59_999, 60_000, 61_500, 3_599_000, 3_600_000, 5_000_000, 40_000_000, 90_000_000, -20_000, -70_000, -4_000_000, -90_000_000] {
            let t = now - back;
            let Some(at) = ago_changes(t as f64, now, &z) else { continue };
            assert!(at > now, "{back}: {at} is not later");
            assert_eq!(words(t, now), words(t, at - 1), "{back}: changed before {at}");
        }
        // An old date never changes by itself.
        assert_eq!(ago_changes((now - 9 * 24 * HOUR) as f64, now, &z), None);
    }

    #[test]
    fn rows_keep_their_keys_apart() {
        let rows = keyed(serde_json::from_str(r#"[{"id":"a"},{"id":"a"},{"x":1},{"id":null}]"#).unwrap(), Some("id"));
        assert_eq!(rows.iter().map(|r| r.key.to_string()).collect::<Vec<_>>(), ["k:a", "k:a#1", "i:2", "i:3"]);
    }
}
