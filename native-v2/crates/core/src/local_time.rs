//! A time as the clock on the wall shows it, with no offset ("2026-03-29T02:30"), as an instant: JavaScript's
//! new Date(y, m, d, h, mi), which the web reads every such time with. Used by nw_format and sched_words; held by the
//! `zones` of scripts/fixtures/port-repairs.json, node's own answers around each clock change of six zones.
//!
//! In a clock change an hour comes twice (its first is meant) or never (it is read with the offset before the change,
//! so 02:30 of a skipped hour is 03:30). chrono's `from_local_datetime` answers neither: it gives nothing for the
//! skipped hour, and the pair of the repeated one in an order that differs from system to system. So only the offset
//! at an instant is asked of the zone, which is the same everywhere.

use chrono::{DateTime, NaiveDateTime, Offset, TimeZone};

/// No zone is, or was, further than this from UTC: a local time's offset is the one this long before it, read as UTC,
/// or this long after.
const FAR: i64 = 16 * 3_600_000;

/// The offset east of UTC at an instant, both in ms.
fn offset_at<Tz: TimeZone>(tz: &Tz, at: i64) -> i64 {
    let utc = DateTime::from_timestamp_millis(at).unwrap_or_default().naive_utc();
    i64::from(tz.offset_from_utc_datetime(&utc).fix().local_minus_utc()) * 1000
}

/// A local time in `tz` as ms since 1970: the earlier instant when the clock shows it twice, and with the offset before
/// the change when it is skipped.
pub fn local_ms<Tz: TimeZone>(tz: &Tz, n: &NaiveDateTime) -> i64 {
    let t = n.and_utc().timestamp_millis();
    let (before, after) = (offset_at(tz, t - FAR), offset_at(tz, t + FAR));
    // Where both hold the clock was put back, and the one before the change is the earlier.
    if offset_at(tz, t - before) != before && offset_at(tz, t - after) == after { t - after } else { t - before }
}

/// The zones of port-repairs.json for the tests here and in nw_format and sched_words, with their clock changes: no
/// test depends on the zone of the machine, or on its having the zones' files.
#[cfg(test)]
pub(crate) mod zones {
    use chrono::{FixedOffset, MappedLocalTime, NaiveDate, NaiveDateTime, TimeZone};
    use serde_json::Value;

    #[derive(Clone, Debug)]
    pub struct Zone {
        /// Each offset, and the instant (ms) it is from.
        offsets: Vec<(i64, FixedOffset)>,
    }

    impl TimeZone for Zone {
        type Offset = FixedOffset;
        fn from_offset(offset: &FixedOffset) -> Zone {
            Zone { offsets: vec![(i64::MIN, *offset)] }
        }
        /// As chrono's own Local answers on Linux: the repeated hour's second first, nothing for the skipped.
        fn offset_from_local_datetime(&self, local: &NaiveDateTime) -> MappedLocalTime<FixedOffset> {
            let t = local.and_utc().timestamp_millis();
            let mut at: Vec<FixedOffset> = self.offsets.iter().map(|o| o.1).filter(|o| self.at(t - i64::from(o.local_minus_utc()) * 1000) == *o).collect();
            at.sort_by_key(FixedOffset::local_minus_utc);
            at.dedup();
            match at[..] {
                [] => MappedLocalTime::None,
                [one] => MappedLocalTime::Single(one),
                [a, b, ..] => MappedLocalTime::Ambiguous(a, b),
            }
        }
        fn offset_from_local_date(&self, d: &NaiveDate) -> MappedLocalTime<FixedOffset> {
            self.offset_from_local_datetime(&d.and_hms_opt(0, 0, 0).unwrap())
        }
        fn offset_from_utc_datetime(&self, utc: &NaiveDateTime) -> FixedOffset {
            self.at(utc.and_utc().timestamp_millis())
        }
        fn offset_from_utc_date(&self, d: &NaiveDate) -> FixedOffset {
            self.offset_from_utc_datetime(&d.and_hms_opt(0, 0, 0).unwrap())
        }
    }

    impl Zone {
        fn at(&self, ms: i64) -> FixedOffset {
            self.offsets.iter().rev().find(|o| o.0 <= ms).unwrap_or(&self.offsets[0]).1
        }
    }

    /// Every zone of the fixture: its name, itself, and its part of the file.
    pub fn all() -> Vec<(String, Zone, Value)> {
        let f = crate::fixtures::json("port-repairs.json");
        let zones = f["zones"].as_array().unwrap();
        assert_eq!(zones.len(), 6);
        zones
            .iter()
            .map(|z| {
                let offsets: Vec<_> = z["offsets"].as_array().unwrap().iter().map(|o| (o[0].as_i64().unwrap(), FixedOffset::east_opt(o[1].as_i64().unwrap() as i32 * 60).unwrap())).collect();
                assert!(offsets.len() >= 3, "both changes of the year");
                (z["zone"].as_str().unwrap().to_string(), Zone { offsets }, z.clone())
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Each of the fixture's times with a time of day, read in `tz`, against node's.
    fn wrong_in<Tz: TimeZone>(tz: &Tz, zone: &serde_json::Value) -> Vec<String> {
        let mut wrong = Vec::new();
        for c in zone["times"].as_array().unwrap() {
            let at = c["at"].as_str().unwrap();
            let n = NaiveDateTime::parse_from_str(&format!("{at}{}", if at.len() == 10 { "T00:00" } else { "" }), "%Y-%m-%dT%H:%M").unwrap();
            let (got, want) = (local_ms(tz, &n), c["ms"].as_i64().unwrap());
            if got != want {
                wrong.push(format!("{} {at}: {} min off", zone["zone"], (got - want) / 60_000));
            }
        }
        wrong
    }

    #[test]
    fn local_times_in_every_clock_change() {
        let wrong: Vec<String> = zones::all().iter().flat_map(|(_, tz, z)| wrong_in(tz, z)).collect();
        assert!(wrong.is_empty(), "{} wrong:\n{}", wrong.len(), wrong.join("\n"));
    }

    /// The same with chrono's Local, as the client runs: this test starts itself again in each zone, since a process
    /// has one. Only where the zones' files are.
    #[cfg(target_os = "linux")]
    #[test]
    fn local_times_in_the_systems_zones() {
        const ZONE: &str = "CRUNDI_TEST_LOCAL_ZONE";
        let mine = std::env::var(ZONE).ok();
        for (name, _, z) in zones::all() {
            match &mine {
                Some(m) if *m == name => {
                    let wrong = wrong_in(&chrono::Local, &z);
                    assert!(wrong.is_empty(), "{} wrong:\n{}", wrong.len(), wrong.join("\n"));
                }
                Some(_) => {}
                None if std::path::Path::new("/usr/share/zoneinfo").join(&name).exists() => {
                    let run = std::process::Command::new(std::env::current_exe().unwrap())
                        .args(["--exact", "local_time::tests::local_times_in_the_systems_zones"])
                        .env("TZ", &name)
                        .env(ZONE, &name)
                        .output()
                        .unwrap();
                    assert!(run.status.success(), "{name}:\n{}", String::from_utf8_lossy(&run.stdout));
                }
                None => {}
            }
        }
    }
}
