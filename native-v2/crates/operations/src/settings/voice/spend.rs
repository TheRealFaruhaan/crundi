//! Spending limits as they are typed: what each box shows of what is saved,
//! what is wrong with it, and what is sent. A blank limit means none and a
//! bad value is never sent as another one (docs/build/redesign-8-4b.md 3, H9).

use crate::skills::kit::{day, n, num};
use serde_json::{json, Value};

/// The most the server takes for a limit. It has no word for "no limit"
/// (0 stops Cru at once), so a blank box is this.
pub const MOST: f64 = 100_000.;

/// (the server's name, the row's, what it falls back to, a day?)
pub const BOXES: [(&str, &str, bool); 4] = [
    ("monthlyLimitUsd", "Claude API limit", false),
    ("billingDay", "Claude API billing day", true),
    ("deepgramLimitUsd", "Deepgram limit", false),
    ("deepgramBillingDay", "Deepgram billing day", true),
];

/// What a box shows of what is saved.
pub fn shown(s: &Value, i: usize) -> String {
    let (key, _, day) = BOXES[i];
    let v = n(s, key);
    if day { num(if v >= 1. { v } else { 1. }) } else if s[key].is_null() || v >= MOST { String::new() } else { num(v) }
}

fn number(t: &str) -> Option<f64> { t.trim().parse::<f64>().ok().filter(|v| v.is_finite()) }

/// What is wrong with a box as typed ("" for nothing).
pub fn wrong(i: usize, t: &str) -> &'static str {
    if BOXES[i].2 { return if number(t).is_some_and(|d| d.fract() == 0. && (1. ..=31.).contains(&d)) { "" } else { "Enter a day, 1 to 31" }; }
    if t.trim().is_empty() { return ""; }
    match number(t) { None => "Enter a number", Some(v) if (0. ..=MOST).contains(&v) => "", Some(_) => "From 0 to 100000" }
}

/// What Save limits sends, once nothing is `wrong`.
pub fn body(t: &[String; 4]) -> Value {
    BOXES.iter().zip(t).map(|(b, t)| (b.0.to_string(), json!(number(t).unwrap_or(if b.2 { 1. } else { MOST })))).collect::<serde_json::Map<_, _>>().into()
}

/// The line under a limit.
pub fn line(s: &Value, i: usize) -> String {
    let sp = &s["spend"];
    let used = |k: &str| format!("${:.2} used", n(sp, k));
    let again = |k: &str| { let d = day(&s[k]); if d.is_empty() { String::new() } else { format!(", starts again {d}") } };
    match i {
        0 => format!("{}, {} requests{}. At the limit Cru stops answering through the API.", used("claudeUsd"), num(n(sp, "turns")), again("nextReset")),
        2 => format!("{}{}. At the limit the device listens and talks by itself.", used("deepgramUsd"), again("deepgramNextReset")),
        _ => String::new(),
    }
}

/// Whose limit is reached.
pub fn reached(s: &Value) -> String {
    [("limitReached", "the Claude API"), ("deepgramLimitReached", "Deepgram")].iter().filter(|r| s[r.0] == true).map(|r| r.1).collect::<Vec<_>>().join(" and ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn t(a: &str, b: &str, c: &str, d: &str) -> [String; 4] { [a, b, c, d].map(String::from) }

    /// H9: a blank limit went as 0, which stops Cru at once.
    #[test]
    fn a_blank_limit_is_no_limit() {
        let b = body(&t("", "1", " ", "1"));
        assert_eq!((&b["monthlyLimitUsd"], &b["deepgramLimitUsd"]), (&json!(MOST), &json!(MOST)));
        assert_eq!([0, 2].map(|i| wrong(i, "")), ["", ""]);
        // …and is shown blank again.
        assert_eq!((shown(&b, 0), shown(&b, 2)), (String::new(), String::new()));
        assert_eq!(body(&t("0", "1", "12.5", "1"))["monthlyLimitUsd"], json!(0.));
    }

    /// H9: a bad day went as 1, a bad limit as 0. Now each says what is wrong, and nothing is sent.
    #[test]
    fn a_bad_value_is_an_error() {
        assert_eq!(["abc", "-1", "100001", "NaN", "inf"].map(|v| wrong(0, v)), ["Enter a number", "From 0 to 100000", "From 0 to 100000", "Enter a number", "Enter a number"]);
        assert_eq!(["", "x", "0", "32", "1.5"].map(|v| wrong(1, v)), ["Enter a day, 1 to 31"; 5]);
        assert_eq!(["1", "31", " 15 "].map(|v| wrong(3, v)), [""; 3]);
        assert_eq!(body(&t("20", "15", "5", "31")), json!({ "monthlyLimitUsd": 20., "billingDay": 15., "deepgramLimitUsd": 5., "deepgramBillingDay": 31. }));
    }

    #[test]
    fn the_lines() {
        let s = json!({ "spend": { "claudeUsd": 3.5, "turns": 41, "deepgramUsd": 0 }, "nextReset": "2031-02-01", "monthlyLimitUsd": 20, "billingDay": 1, "deepgramLimitUsd": 100000, "limitReached": true, "deepgramLimitReached": true });
        assert!(line(&s, 0).starts_with("$3.50 used, 41 requests, starts again 1 Feb 2031. At the limit"));
        assert!(line(&s, 2).starts_with("$0.00 used. At the limit the device"));
        assert_eq!((shown(&s, 0).as_str(), shown(&s, 1).as_str(), shown(&s, 2).as_str(), shown(&s, 3).as_str()), ("20", "1", "", "1"));
        assert_eq!(reached(&s), "the Claude API and Deepgram");
    }
}
