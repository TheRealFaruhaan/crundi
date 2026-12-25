//! Ports the Schedule tab's words (app/vendor/crundi-schedule.js, "Words": whenWords, doesWords and condWords, with
//! the dateOf, dateWords and past they call; redesign-7c.md 3.5), held by scripts/fixtures/schedule-words.json, made
//! from the web's own functions by native-v2/tools/fixtures/gen-schedule-words.mjs. `sched.rs` keeps the older
//! scheduled-messages form.
//!
//! A schedule stays JSON as the server sends it and is read as JavaScript reads it (Number, String, truthiness), so
//! an odd value gives the web's words too: a day of 1.5 is no day, a date of "2026-02-31" is 3 March, a year of 0050
//! is 1950, a found service without a name the last part of its key. What is missing is said or left out, never
//! "undefined". `now` and the time zone are arguments.
//!
//! Left to the caller: a schedule of the older form has no `when` of its own, and its time is in its condition of type
//! "time" (`at`). The web's whenOf makes a `when` of it, every day at that time, before [`when_words`] is asked, unless
//! the schedule's own has a time or is a webhook.

use chrono::{Datelike, NaiveDate, TimeZone};
use serde_json::Value;

use crate::day::{DateOpts, date_text};
use crate::days::DAY_NAMES;
use crate::local_time::local_ms;
use crate::nw_format::{js_number, to_number};

/// The row of days, Monday first (by JavaScript's day numbers, Sunday 0).
const WEEK: [usize; 7] = [1, 2, 3, 4, 5, 6, 0];

/// JavaScript's Number(v) of a JSON value: null and "" are 0, true 1, a list the number its text is, else NaN.
pub fn js_num(v: &Value) -> f64 {
    match v {
        Value::Null => 0.0,
        Value::Bool(b) => f64::from(u8::from(*b)),
        Value::String(s) if s.trim().is_empty() => 0.0,
        Value::Array(_) => js_num(&Value::String(js_str(Some(v)))),
        Value::Object(_) => f64::NAN,
        _ => to_number(v).unwrap_or(f64::NAN),
    }
}

/// JavaScript's String(v) of a JSON value; a missing one (None) is "undefined".
pub fn js_str(v: Option<&Value>) -> String {
    match v {
        None => "undefined".into(),
        Some(Value::Null) => "null".into(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(Value::Number(n)) => js_number(n.as_f64().unwrap_or(f64::NAN)),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Array(a)) => a.iter().map(|x| if x.is_null() { String::new() } else { js_str(Some(x)) }).collect::<Vec<_>>().join(","),
        Some(Value::Object(_)) => "[object Object]".into(),
    }
}

/// JavaScript's truthiness: missing, null, false, 0, NaN and "" are false; an empty list or object is true.
pub fn js_truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        _ => true,
    }
}

/// `v[k] === s`.
fn is(v: &Value, k: &str, s: &str) -> bool {
    v.get(k).and_then(Value::as_str) == Some(s)
}

/// `String(v[k] || "")`.
fn text_or_empty(v: &Value, k: &str) -> String {
    if js_truthy(v.get(k)) { js_str(v.get(k)) } else { String::new() }
}

/// dateOf: "YYYY-MM-DD" read as JavaScript's new Date(y, m - 1, d) does: a month or day past its end rolls on, 00
/// rolls back, and a year under 100 is 19xx. None when it is not that shape.
fn date_of(s: &str) -> Option<NaiveDate> {
    let b = s.as_bytes();
    let shape = b.len() == 10 && b.iter().enumerate().all(|(i, c)| if i == 4 || i == 7 { *c == b'-' } else { c.is_ascii_digit() });
    if !shape {
        return None;
    }
    let (y, mo, d): (i32, i32, i64) = (s[..4].parse().ok()?, s[5..7].parse().ok()?, s[8..].parse().ok()?);
    let y = if y < 100 { y + 1900 } else { y };
    let m = mo - 1;
    NaiveDate::from_ymd_opt(y + m.div_euclid(12), m.rem_euclid(12) as u32 + 1, 1)?.checked_add_signed(chrono::Duration::days(d - 1))
}

/// A one-time date in words: "Thu 24 Dec", with the year when it is not now's ("Fri 1 Jan 2027"); "" when it is not
/// a date ("YYYY-MM-DD").
pub fn date_words<Tz: TimeZone>(tz: &Tz, s: &str, now: i64) -> String {
    let Some(d) = date_of(s) else { return String::new() };
    let at = local_ms(tz, &d.and_hms_opt(0, 0, 0).unwrap_or_default());
    // The day it is there then: another one only where a zone left a whole day out (Apia, 30 December 2011).
    let day = tz.timestamp_millis_opt(at).single().map_or(d.weekday(), |t| t.weekday());
    let wd = &DAY_NAMES[day.num_days_from_sunday() as usize][..3];
    format!("{wd} {}", date_text(tz, at, now, DateOpts { clock: false, today: true, year: true }))
}

/// A one-time run whose time went by over a minute ago: it does not run. The time's hours and minutes are read as
/// numbers (a part that is not one is 0; 25:00 is 01:00 the next day; seconds are left out).
pub fn past<Tz: TimeZone>(tz: &Tz, w: &Value, now: i64) -> bool {
    if !is(w, "mode", "once") || !js_truthy(w.get("date")) || !js_truthy(w.get("time")) {
        return false;
    }
    let Some(d) = date_of(&js_str(w.get("date"))) else { return false };
    let time = js_str(w.get("time"));
    let mut parts = time.split(':');
    let mut part = || {
        let n = parts.next().map_or(f64::NAN, |p| js_num(&Value::String(p.into())));
        if n.is_nan() { 0.0 } else { n.trunc() }
    };
    let (h, m) = (part(), part());
    let midnight = d.and_hms_opt(0, 0, 0).map(|n| n.and_utc().timestamp_millis()).unwrap_or(0) as f64;
    let at = midnight + h * 3_600_000.0 + m * 60_000.0;
    match chrono::DateTime::from_timestamp_millis(at as i64).filter(|_| at.abs() <= 8.64e15) {
        Some(t) => local_ms(tz, &t.naive_utc()) < now - 60_000,
        None => false,
    }
}

/// When a schedule runs: "Every weekday at 09:00", "Mon, Wed, Fri at 09:00", "Once, Thu 24 Dec at 23:00" (", past"
/// once gone by), "When called", or "No time set", "Once, no date set" (one that is not a date too), "No days chosen". `w` its `when` (null: none).
pub fn when_words<Tz: TimeZone>(tz: &Tz, w: &Value, now: i64) -> String {
    if is(w, "mode", "webhook") {
        return "When called".into();
    }
    if !js_truthy(w.get("time")) {
        return "No time set".into();
    }
    let at = format!(" at {}", js_str(w.get("time")));
    if is(w, "mode", "once") {
        let date = date_words(tz, &js_str(w.get("date")), now);
        if date.is_empty() {
            return "Once, no date set".into();
        }
        return format!("Once, {date}{at}{}", if past(tz, w, now) { ", past" } else { "" });
    }
    let given: Vec<f64> = w.get("days").and_then(Value::as_array).into_iter().flatten().map(js_num).collect();
    let days: Vec<usize> = (0..7).filter(|d| given.contains(&(*d as f64))).collect();
    match days[..] {
        [] => "No days chosen".into(),
        [0, 1, 2, 3, 4, 5, 6] => format!("Every day{at}"),
        [1, 2, 3, 4, 5] => format!("Every weekday{at}"),
        [0, 6] => format!("Weekends{at}"),
        [d] => format!("Every {}{at}", DAY_NAMES[d]),
        _ => {
            let names: Vec<&str> = WEEK.iter().filter(|d| days.contains(d)).map(|d| &DAY_NAMES[*d][..3]).collect();
            format!("{}{at}", names.join(", "))
        }
    }
}

/// What a schedule does: "Agent · opus · high effort · skips permissions · continues the last session",
/// "Background chat · one ongoing chat", "Runs npm test", "Stops Web server if it is running"; "" for another kind.
/// `services` the list's services ([{ key, name }]), by which a service is named.
pub fn does_words(a: &Value, services: &Value) -> String {
    let model = js_truthy(a.get("model")).then(|| js_str(a.get("model")));
    let effort = js_truthy(a.get("effort")).then(|| format!("{} effort", js_str(a.get("effort"))));
    let skip = is(a, "mode", "skip").then(|| "skips permissions".to_string());
    let join = |bits: [Option<String>; 5]| bits.into_iter().flatten().collect::<Vec<_>>().join(" · ");
    if is(a, "kind", "agent") {
        let session = if is(a, "session", "continue") {
            Some("continues the last session".to_string())
        } else if is(a, "session", "resume") {
            let id: String = text_or_empty(a, "sessionId").chars().take(8).collect();
            Some(format!("resumes {}", if id.is_empty() { "a session" } else { &id }))
        } else {
            None
        };
        return join([Some("Agent".into()), model, effort, skip, session]);
    }
    if is(a, "kind", "chat") {
        return join([Some("Background chat".into()), model, effort, skip, is(a, "session", "resume").then(|| "one ongoing chat".to_string())]);
    }
    if is(a, "kind", "command") {
        return format!("Runs {}", if js_truthy(a.get("command")) { js_str(a.get("command")) } else { "a command".into() });
    }
    if is(a, "kind", "service") {
        let want = a.get("serviceKey");
        let found = services.as_array().into_iter().flatten().find(|x| same(x.get("key"), want)).and_then(|s| s.get("name"));
        let name = match found {
            Some(n) if js_truthy(found) => js_str(Some(n)),
            _ => {
                let k = text_or_empty(a, "serviceKey");
                let last = k.rsplit(':').next().unwrap_or("");
                if last.is_empty() { "a service".into() } else { last.to_string() }
            }
        };
        return if is(a, "op", "stop") {
            format!("Stops {name} if it is running")
        } else if is(a, "op", "toggle") {
            format!("Starts or stops {name}")
        } else {
            format!("Starts {name} if it is stopped")
        };
    }
    String::new()
}

/// JavaScript's `===` of two JSON values (missing only equals missing; a list or object never equals another).
fn same(a: Option<&Value>, b: Option<&Value>) -> bool {
    match (a, b) {
        (None, None) => true,
        (Some(Value::Number(x)), Some(Value::Number(y))) => x.as_f64() == y.as_f64(),
        (Some(x @ (Value::Null | Value::Bool(_) | Value::String(_))), Some(y)) => x == y,
        _ => false,
    }
}

/// A condition in words: "5h usage below 80%", "weekly usage above 50%", "open terminals at 3", "a subtask is done",
/// "a card is in progress", "a card, no status chosen"; "" for another type. `status_label` names a board column by
/// its status (the mount's statusLabel); without it, or where it gives "", the status is shown as it is. Lower case.
pub fn cond_words(c: &Value, status_label: Option<&dyn Fn(&str) -> String>) -> String {
    let op = match js_str(c.get("op")).as_str() {
        "above" => "above",
        "equal" => "at",
        _ => "below",
    };
    let value = if js_truthy(c.get("value")) { js_str(c.get("value")) } else { "0".into() };
    if is(c, "type", "usage") {
        return format!("{} usage {op} {value}%", if is(c, "metric", "week") { "weekly" } else { "5h" });
    }
    if is(c, "type", "terminals") {
        return format!("open terminals {op} {value}");
    }
    if is(c, "type", "kanban") {
        if js_truthy(c.get("todoId")) {
            return format!("a subtask is {}", if js_truthy(c.get("status")) { js_str(c.get("status")) } else { "done".into() });
        }
        if !js_truthy(c.get("status")) {
            return "a card, no status chosen".into();
        }
        let status = js_str(c.get("status"));
        let column = status_label.map(|f| f(&status)).filter(|l| !l.is_empty()).unwrap_or(status);
        return format!("a card is {}", column.to_lowercase());
    }
    String::new()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{json, local, zones};
    use serde_json::json;

    #[test]
    fn schedule_words_fixture() {
        let f = json("schedule-words.json");
        let labels = f["labels"].clone();
        let label: &dyn Fn(&str) -> String = &|s| labels.get(s).and_then(Value::as_str).unwrap_or(s).to_string();
        let cases = f["cases"].as_array().unwrap();
        let mut wrong = Vec::new();
        let mut runs = 0;
        for tz in zones() {
            let now = local(&tz, f["now"].as_str().unwrap());
            for c in cases {
                let i = &c["input"];
                let got = match c["fn"].as_str().unwrap() {
                    "whenWords" => json!(when_words(&tz, &i["w"], now)),
                    "doesWords" => json!(does_words(&i["a"], &i["services"])),
                    "condWords" => json!(cond_words(&i["c"], if i["label"] == true { Some(label) } else { None })),
                    "past" => json!(past(&tz, &i["w"], now)),
                    "dateWords" => json!(date_words(&tz, i["s"].as_str().unwrap(), now)),
                    other => panic!("no function {other}"),
                };
                runs += 1;
                if got != c["expect"] {
                    wrong.push(format!("{tz} {} {}: {got}, not {}", c["fn"], c["name"], c["expect"]));
                }
            }
        }
        assert!(wrong.is_empty(), "{} of {runs} wrong:\n{}", wrong.len(), wrong.join("\n"));
    }

    /// A one-time schedule's date and whether it has gone by, around each clock change, as node says in the same zone.
    #[test]
    fn once_in_a_clock_change() {
        let mut wrong = Vec::new();
        for (name, tz, z) in crate::local_time::zones::all() {
            for c in z["once"].as_array().unwrap() {
                let w = json!({"mode": "once", "date": c["date"], "time": c["time"]});
                let words = date_words(&tz, c["date"].as_str().unwrap(), z["now"].as_i64().unwrap());
                if c["words"] != words {
                    wrong.push(format!("{name} {}: {words}, not {}", c["date"], c["words"]));
                }
                for p in c["past"].as_array().unwrap() {
                    if p[1] != past(&tz, &w, p[0].as_i64().unwrap()) {
                        wrong.push(format!("{name} {} {} at {}: past is {}", c["date"], c["time"], p[0], p[1]));
                    }
                }
            }
        }
        assert!(wrong.is_empty(), "{} wrong:\n{}", wrong.len(), wrong.join("\n"));
    }

    #[test]
    fn javascript_values() {
        assert_eq!((js_num(&json!(" 7 ")), js_num(&json!([5])), js_num(&json!(true)), js_num(&json!(""))), (7.0, 5.0, 1.0, 0.0));
        assert!(js_num(&json!({})).is_nan() && js_num(&json!([1, 2])).is_nan() && js_num(&json!("x")).is_nan());
        assert_eq!((js_str(None), js_str(Some(&json!([1, null, "a"])))), ("undefined".to_string(), "1,,a".to_string()));
        assert!(js_truthy(Some(&json!([]))) && !js_truthy(Some(&json!(0))) && !js_truthy(None));
        assert_eq!(date_of("2026-13-01"), NaiveDate::from_ymd_opt(2027, 1, 1));
    }
}
