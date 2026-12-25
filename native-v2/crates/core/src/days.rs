//! Ports CrundiDS.dayLabel (app/vendor/crundi-ds.js, "Day markers"; redesign-3.md D17), held by
//! scripts/fixtures/chat-days.json, the cases the web and Android pass.
//!
//! The marker before the first message of a local day: "Today", "Yesterday", the weekday within six days
//! ("Monday"), else "Mon 14 Dec", or "14 Dec 2025" when not this year. Days are counted between the two local
//! midnights, so a message at 23:59 yesterday is "Yesterday" at 00:01; a later day reads as a date. The time zone
//! and now are arguments.

use chrono::{Datelike, TimeZone};

pub const DAY_NAMES: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
pub const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/// Local days from `at`'s to `now`'s (negative when `at` is on a later day); None for a time that is not one.
pub fn days_between<Tz: TimeZone>(tz: &Tz, at: i64, now: i64) -> Option<i64> {
    let a = tz.timestamp_millis_opt(at).earliest()?.date_naive();
    let n = tz.timestamp_millis_opt(now).earliest()?.date_naive();
    Some(n.signed_duration_since(a).num_days())
}

/// The day marker for a message at `at` (ms), seen at `now`.
pub fn label<Tz: TimeZone>(tz: &Tz, at: i64, now: i64) -> String {
    let (Some(a), Some(n)) = (tz.timestamp_millis_opt(at).earliest(), tz.timestamp_millis_opt(now).earliest()) else { return String::new() };
    let days = n.date_naive().signed_duration_since(a.date_naive()).num_days();
    let wd = a.weekday().num_days_from_sunday() as usize;
    match days {
        0 => "Today".into(),
        1 => "Yesterday".into(),
        2..=6 => DAY_NAMES[wd].into(),
        _ if a.year() != n.year() => format!("{} {} {}", a.day(), MONTHS[a.month0() as usize], a.year()),
        _ => format!("{} {} {}", &DAY_NAMES[wd][..3], a.day(), MONTHS[a.month0() as usize]),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{json, local, zones};

    #[test]
    fn chat_days_fixture() {
        let f = json("chat-days.json");
        for tz in zones() {
            let wrong: Vec<String> = f["cases"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(|c| {
                    let got = label(&tz, local(&tz, c["at"].as_str().unwrap()), local(&tz, c["now"].as_str().unwrap()));
                    (got != c["label"].as_str().unwrap()).then(|| format!("{}: {got}", c["name"]))
                })
                .collect();
            assert!(wrong.is_empty(), "{tz}: {}", wrong.join("; "));
        }
        assert_eq!(label(&chrono::Utc, i64::MAX, 0), "");
    }
}
