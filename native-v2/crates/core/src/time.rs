//! Dates and times as the server sends them (ISO 8601), with no time crate; and how long ago, in the screens'
//! words: the web's dayWord, when and ago (app/vendor/crundi-factories.js) and Git's short ago
//! (app/vendor/crundi-git.js). Their times are ms since 1970; the zone and now are arguments.

use crate::days::{days_between, MONTHS};
use chrono::{DateTime, Datelike, TimeZone, Timelike};

/// An ISO date ("2026-11-15T08:00:00.000Z", an offset or none) as seconds since 1970.
pub fn parse_iso(s: &str) -> Option<f64> {
    let (date, rest) = s.split_once('T')?;
    let mut d = date.split('-').map(|x| x.parse::<i64>());
    let (y, mo, da) = (d.next()?.ok()?, d.next()?.ok()?, d.next()?.ok()?);
    let (time, zone) = match rest.find(['Z', '+', '-']) { Some(i) => (&rest[..i], &rest[i..]), None => (rest, "Z") };
    let mut t = time.split(':');
    let (hh, mm) = (t.next()?.parse::<i64>().ok()?, t.next()?.parse::<i64>().ok()?);
    let ss: f64 = t.next().unwrap_or("0").parse().ok()?;
    let offset = if zone == "Z" || zone.is_empty() { 0 } else {
        let sign = if zone.starts_with('-') { -1 } else { 1 };
        let z = &zone[1..];
        let (zh, zm) = z.split_once(':').unwrap_or((z.get(..2).unwrap_or("0"), z.get(2..).unwrap_or("0")));
        sign * (zh.parse::<i64>().unwrap_or(0) * 3600 + zm.parse::<i64>().unwrap_or(0) * 60)
    };
    // Days from civil (Howard Hinnant).
    let (y2, m2) = if mo <= 2 { (y - 1, mo + 9) } else { (y, mo - 3) };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * m2 + 2) / 5 + da - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some((days * 86400 + hh * 3600 + mm * 60 - offset) as f64 + ss)
}

/// Seconds since 1970, now.
pub fn now_secs() -> f64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs_f64()).unwrap_or(0.0)
}

// ─── How long ago ───

fn local<Tz: TimeZone>(tz: &Tz, at: i64) -> Option<DateTime<Tz>> { tz.timestamp_millis_opt(at).earliest() }

/// "Today" (a time to come too), "Yesterday", "12 Dec"; "" for a time that is not one.
pub fn day_word<Tz: TimeZone>(tz: &Tz, at: i64, now: i64) -> String {
    let (Some(d), Some(days)) = (local(tz, at), days_between(tz, at, now)) else { return String::new() };
    match days { ..=0 => "Today".into(), 1 => "Yesterday".into(), _ => format!("{} {}", d.day(), MONTHS[d.month0() as usize]) }
}

/// The day and the time: "Today 19:42", "Yesterday 19:42", "12 Dec 03:10".
pub fn when<Tz: TimeZone>(tz: &Tz, at: i64, now: i64) -> String {
    local(tz, at).map(|d| format!("{} {:02}:{:02}", day_word(tz, at, now), d.hour(), d.minute())).unwrap_or_default()
}

/// "just now", "12 min ago", "5 h ago", "yesterday", "4 days ago".
pub fn ago(at: i64, now: i64) -> String {
    let s = (now - at).max(0) / 1000;
    match s {
        0..=59 => "just now".into(),
        60..=3599 => format!("{} min ago", s / 60),
        3600..=86399 => format!("{} h ago", s / 3600),
        _ => match s / 86400 { 1 => "yesterday".into(), d => format!("{d} days ago") },
    }
}

/// The short form, where a column has no room: "now", "12 min", "3 h", "Yesterday", "20 Dec", "20 Dec 2025".
pub fn short_ago<Tz: TimeZone>(tz: &Tz, at: i64, now: i64) -> String {
    let (Some(d), Some(n), Some(days)) = (local(tz, at), local(tz, now), days_between(tz, at, now)) else { return String::new() };
    let s = (now - at).max(0) / 1000;
    match s {
        0..=59 => "now".into(),
        60..=3599 => format!("{} min", s / 60),
        _ => match days {
            ..=0 => format!("{} h", s / 3600),
            1 => "Yesterday".into(),
            _ if d.year() == n.year() => format!("{} {}", d.day(), MONTHS[d.month0() as usize]),
            _ => format!("{} {} {}", d.day(), MONTHS[d.month0() as usize], d.year()),
        },
    }
}

/// How long (ms) until `day_word`, `when` and `short_ago` say another day: the next local midnight. For what
/// must not go stale while it stands.
pub fn to_midnight<Tz: TimeZone>(tz: &Tz, now: i64) -> i64 {
    let next = local(tz, now).and_then(|d| d.date_naive().succ_opt()).and_then(|d| tz.from_local_datetime(&d.and_time(chrono::NaiveTime::MIN)).earliest());
    next.map(|t| t.timestamp_millis() - now).filter(|x| *x > 0).unwrap_or(86_400_000)
}

#[cfg(test)]
mod tests {
    use chrono::{FixedOffset, Utc};

    fn ms(iso: &str) -> i64 { (super::parse_iso(iso).unwrap() * 1000.0) as i64 }
    const NOW: &str = "2026-12-12T22:15:00Z";

    /// What the web's own functions said, run in node at NOW in each zone: a time, its `when`, its `ago`, and Git's.
    #[rustfmt::skip]
    const WEB: [(i32, [(&str, &str, &str, &str); 22]); 2] = [
        (0, [
            ("2026-12-12T22:15:20Z", "Today 22:15", "just now", "now"),
            ("2026-12-12T22:14:30Z", "Today 22:14", "just now", "now"),
            ("2026-12-12T22:14:00Z", "Today 22:14", "1 min ago", "1 min"),
            ("2026-12-12T22:03:00Z", "Today 22:03", "12 min ago", "12 min"),
            ("2026-12-12T21:15:01Z", "Today 21:15", "59 min ago", "59 min"),
            ("2026-12-12T21:15:00Z", "Today 21:15", "1 h ago", "1 h"),
            ("2026-12-12T19:42:00Z", "Today 19:42", "2 h ago", "2 h"),
            ("2026-12-12T19:00:00Z", "Today 19:00", "3 h ago", "3 h"),
            ("2026-12-12T18:59:59Z", "Today 18:59", "3 h ago", "3 h"),
            ("2026-12-12T00:00:00Z", "Today 00:00", "22 h ago", "22 h"),
            ("2026-12-11T23:59:59Z", "Yesterday 23:59", "22 h ago", "Yesterday"),
            ("2026-12-11T22:15:00Z", "Yesterday 22:15", "yesterday", "Yesterday"),
            ("2026-12-11T18:00:00Z", "Yesterday 18:00", "yesterday", "Yesterday"),
            ("2026-12-10T22:15:00Z", "10 Dec 22:15", "2 days ago", "10 Dec"),
            ("2026-12-10T03:10:00Z", "10 Dec 03:10", "2 days ago", "10 Dec"),
            ("2026-12-09T09:05:00Z", "9 Dec 09:05", "3 days ago", "9 Dec"),
            ("2026-11-20T09:00:00Z", "20 Nov 09:00", "22 days ago", "20 Nov"),
            ("2026-01-01T00:00:00Z", "1 Jan 00:00", "345 days ago", "1 Jan"),
            ("2025-12-31T19:00:00Z", "31 Dec 19:00", "346 days ago", "31 Dec 2025"),
            ("2025-12-20T09:00:00Z", "20 Dec 09:00", "357 days ago", "20 Dec 2025"),
            ("2026-12-13T08:00:00Z", "Today 08:00", "just now", "now"),
            ("2027-02-01T08:00:00Z", "Today 08:00", "just now", "now"),
        ]),
        // Karachi
        (5, [
            ("2026-12-12T22:15:20Z", "Today 03:15", "just now", "now"),
            ("2026-12-12T22:14:30Z", "Today 03:14", "just now", "now"),
            ("2026-12-12T22:14:00Z", "Today 03:14", "1 min ago", "1 min"),
            ("2026-12-12T22:03:00Z", "Today 03:03", "12 min ago", "12 min"),
            ("2026-12-12T21:15:01Z", "Today 02:15", "59 min ago", "59 min"),
            ("2026-12-12T21:15:00Z", "Today 02:15", "1 h ago", "1 h"),
            ("2026-12-12T19:42:00Z", "Today 00:42", "2 h ago", "2 h"),
            ("2026-12-12T19:00:00Z", "Today 00:00", "3 h ago", "3 h"),
            ("2026-12-12T18:59:59Z", "Yesterday 23:59", "3 h ago", "Yesterday"),
            ("2026-12-12T00:00:00Z", "Yesterday 05:00", "22 h ago", "Yesterday"),
            ("2026-12-11T23:59:59Z", "Yesterday 04:59", "22 h ago", "Yesterday"),
            ("2026-12-11T22:15:00Z", "Yesterday 03:15", "yesterday", "Yesterday"),
            ("2026-12-11T18:00:00Z", "11 Dec 23:00", "yesterday", "11 Dec"),
            ("2026-12-10T22:15:00Z", "11 Dec 03:15", "2 days ago", "11 Dec"),
            ("2026-12-10T03:10:00Z", "10 Dec 08:10", "2 days ago", "10 Dec"),
            ("2026-12-09T09:05:00Z", "9 Dec 14:05", "3 days ago", "9 Dec"),
            ("2026-11-20T09:00:00Z", "20 Nov 14:00", "22 days ago", "20 Nov"),
            ("2026-01-01T00:00:00Z", "1 Jan 05:00", "345 days ago", "1 Jan"),
            ("2025-12-31T19:00:00Z", "1 Jan 00:00", "346 days ago", "1 Jan"),
            ("2025-12-20T09:00:00Z", "20 Dec 14:00", "357 days ago", "20 Dec 2025"),
            ("2026-12-13T08:00:00Z", "Today 13:00", "just now", "now"),
            ("2027-02-01T08:00:00Z", "Today 13:00", "just now", "now"),
        ]),
    ];

    #[test]
    fn ago_is_the_webs() {
        let now = ms(NOW);
        for (h, cases) in WEB {
            let tz = FixedOffset::east_opt(h * 3600).unwrap();
            for (t, when, ago, short) in cases {
                let at = ms(t);
                assert_eq!((super::when(&tz, at, now), super::ago(at, now), super::short_ago(&tz, at, now)), (when.into(), ago.into(), short.into()), "{t}, {h} h east");
                assert_eq!(super::day_word(&tz, at, now), when[..when.len() - 6], "{t}, {h} h east");
            }
        }
        assert_eq!((super::day_word(&Utc, i64::MAX, now), super::when(&Utc, i64::MAX, now), super::short_ago(&Utc, i64::MAX, now)), Default::default());
    }

    #[test]
    fn a_day_word_holds_until_midnight() {
        const MIN: i64 = 60_000;
        assert_eq!(super::to_midnight(&Utc, ms(NOW)), 105 * MIN);
        assert_eq!(super::to_midnight(&FixedOffset::east_opt(5 * 3600).unwrap(), ms(NOW)), (20 * 60 + 45) * MIN);
        assert_eq!(super::to_midnight(&Utc, ms("2026-12-12T00:00:00Z")), 24 * 60 * MIN);
    }

    #[test]
    fn iso_dates() {
        assert_eq!(super::parse_iso("1970-01-01T00:00:00Z"), Some(0.0));
        assert_eq!(super::parse_iso("1970-01-02T01:00:00.500+01:00"), Some(86400.5));
        assert!(super::parse_iso("nope").is_none());
    }
}
