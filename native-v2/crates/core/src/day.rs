//! Ports CrundiDS.dateText (app/vendor/crundi-ds.js, "Dates"; ruling 29), held by scripts/fixtures/date-text.json,
//! made from the web's own function by native-v2/tools/fixtures/gen-date-text.mjs.
//!
//! A date as every screen writes it: the clock on now's local day ("14:02"), else the day and the clock
//! ("20 Dec, 14:02"), the year only when it is not now's ("20 Dec 2025, 14:02"). The time zone and now are arguments.
//! At 0 is 1 Jan 1970, not nothing, as on the web. An ISO time without an offset is read as UTC (`time::parse_iso`),
//! where the web would read it as local: the server always sends one.
//!
//! Left to the caller: a day alone (no time) is given as local noon in ms; as text it would be read as UTC, which is a
//! day off from UTC+12 on.

use chrono::{Datelike, TimeZone, Timelike};
use serde_json::Value;

use crate::days::MONTHS;

/// dateText's options. The default is the web's: the clock on, the year when it is another, no day today.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DateOpts {
    /// false: the day alone ("20 Dec"), today too.
    pub clock: bool,
    /// The day also when it is today ("23 Dec, 14:02").
    pub today: bool,
    /// false: never the year.
    pub year: bool,
}

impl Default for DateOpts {
    fn default() -> Self {
        DateOpts { clock: true, today: false, year: true }
    }
}

/// A time `at` (ms) as the web writes it, seen at `now`; "" for one chrono cannot hold.
pub fn date_text<Tz: TimeZone>(tz: &Tz, at: i64, now: i64, o: DateOpts) -> String {
    let (Some(d), Some(n)) = (tz.timestamp_millis_opt(at).earliest(), tz.timestamp_millis_opt(now).earliest()) else { return String::new() };
    let clock = format!("{:02}:{:02}", d.hour(), d.minute());
    if o.clock && !o.today && d.date_naive() == n.date_naive() {
        return clock;
    }
    let year = if !o.year || d.year() == n.year() { String::new() } else { format!(" {}", d.year()) };
    let clock = if o.clock { format!(", {clock}") } else { String::new() };
    format!("{} {}{year}{clock}", d.day(), MONTHS[d.month0() as usize])
}

/// The same for a time as the server sends it, ms or ISO; "" for none (null, "", "nonsense").
pub fn date_text_of<Tz: TimeZone>(tz: &Tz, at: &Value, now: i64, o: DateOpts) -> String {
    crate::pace::to_ms(at).map_or_else(String::new, |a| date_text(tz, a, now, o))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;

    #[test]
    fn date_text_fixture() {
        let f = json("date-text.json");
        let cases = f["cases"].as_array().unwrap();
        let mut wrong = Vec::new();
        for c in cases {
            let i = &c["input"];
            let tz = chrono::FixedOffset::east_opt(i["offset"].as_i64().unwrap() as i32 * 60).unwrap();
            let opt = &i["options"];
            let o = DateOpts { clock: opt["clock"] != false, today: opt["today"] == true, year: opt["year"] != false };
            let (now, want) = (i["now"].as_i64().unwrap(), c["expect"].as_str().unwrap());
            let mut got = vec![("at", date_text_of(&tz, &i["at"], now, o))];
            if let Some(ms) = i["atMs"].as_i64() {
                got.push(("atMs", date_text(&tz, ms, now, o)));
            }
            for (by, g) in got {
                if g != want {
                    wrong.push(format!("{} {} ({by}): {g:?}, not {want:?}", i["zone"], c["name"]));
                }
            }
        }
        assert!(cases.len() >= 100, "only {} cases", cases.len());
        assert!(wrong.is_empty(), "{} of {} cases wrong:\n{}", wrong.len(), cases.len(), wrong.join("\n"));
    }

    #[test]
    fn defaults_and_limits() {
        let utc = chrono::Utc;
        assert_eq!(DateOpts::default(), DateOpts { clock: true, today: false, year: true });
        assert_eq!(date_text(&utc, i64::MAX, 0, DateOpts::default()), "");
        assert_eq!(date_text_of(&utc, &serde_json::json!("2026-12-23T14:02:00Z"), 1_798_034_400_000, DateOpts::default()), "14:02");
    }
}
