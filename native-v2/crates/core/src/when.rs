//! The date and time picker's pure part (docs/build/redesign-7c.md 1.4; the
//! web's `CrundiDS.whenParts` in app/vendor/crundi-ds.js, Android's
//! DsWhenField), held to scripts/fixtures/when.json as both are. Values are
//! text, local, as the browser's inputs gave them: "YYYY-MM-DD", "HH:MM",
//! "YYYY-MM-DDTHH:MM", or "" for none. No GPUI, no clock: "today" is passed
//! in by the caller when the picker opens.

use chrono::{Datelike, NaiveDate};

/// What a picker holds.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum WhenKind { Date, Time, DateTime }

impl WhenKind {
    pub fn parse(s: &str) -> Option<Self> {
        match s { "date" => Some(Self::Date), "time" => Some(Self::Time), "datetime" => Some(Self::DateTime), _ => None }
    }
    pub fn has_day(self) -> bool { self != Self::Time }
    pub fn has_time(self) -> bool { self != Self::Date }
}

pub const DAY_NAMES: [&str; 7] = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
pub const MONTHS: [&str; 12] = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
pub const MONTH_NAMES: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/// The time a day chosen with no time yet gets (when.json `whenNothingIsSet`).
pub const DEFAULT_TIME: &str = "09:00";

fn digits(s: &str) -> bool { !s.is_empty() && s.bytes().all(|b| b.is_ascii_digit()) }

/// "YYYY-MM-DD" of a real day, or None (31 Feb is not one).
pub fn day_of(s: &str) -> Option<NaiveDate> {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' || !digits(&s[..4]) || !digits(&s[5..7]) || !digits(&s[8..]) { return None; }
    NaiveDate::from_ymd_opt(s[..4].parse().ok()?, s[5..7].parse().ok()?, s[8..].parse().ok()?)
}

pub fn day_str(d: NaiveDate) -> String { format!("{:04}-{:02}-{:02}", d.year(), d.month(), d.day()) }

/// A value of the kind, or "": the web's whenValue. Takes a day, a time
/// (with seconds and their fraction dropped), or both joined by T or a space.
pub fn value(kind: WhenKind, v: &str) -> String {
    let v = v.trim();
    let (mut d, mut rest) = ("", v);
    if v.len() >= 10 && v.as_bytes().get(4) == Some(&b'-') { d = &v[..10]; rest = &v[10..]; }
    if !d.is_empty() && !rest.is_empty() {
        let c = rest.as_bytes()[0];
        if (c == b'T' || c == b' ') && rest.as_bytes().get(1).is_some_and(|b| b.is_ascii_digit()) { rest = &rest[1..]; } else { return String::new(); }
    }
    let mut t = "";
    if !rest.is_empty() {
        let b = rest.as_bytes();
        if b.len() < 5 || b[2] != b':' || !digits(&rest[..2]) || !digits(&rest[3..5]) { return String::new(); }
        t = &rest[..5];
        let tail = &rest[5..];
        if !tail.is_empty() {
            // :SS, then .fraction
            let tb = tail.as_bytes();
            if tb.len() < 3 || tb[0] != b':' || !digits(&tail[1..3]) { return String::new(); }
            let frac = &tail[3..];
            if !frac.is_empty() && !(frac.starts_with('.') && digits(&frac[1..])) { return String::new(); }
        }
    }
    let d = if !d.is_empty() && day_of(d).is_none() { "" } else { d };
    let t = if !t.is_empty() && (t[..2].parse::<u32>().unwrap_or(99) > 23 || t[3..].parse::<u32>().unwrap_or(99) > 59) { "" } else { t };
    match kind {
        WhenKind::Date => d.to_string(),
        WhenKind::Time => t.to_string(),
        WhenKind::DateTime => if !d.is_empty() && !t.is_empty() { format!("{d}T{t}") } else { String::new() },
    }
}

/// What the field shows: the day ("Thu 24 Dec 2026") and the time ("09:00"); "" for what is not set.
pub fn text(kind: WhenKind, v: &str) -> (String, String) {
    let v = value(kind, v);
    if v.is_empty() { return (String::new(), String::new()); }
    let day = if kind.has_day() {
        day_of(&v[..10]).map(|d| format!("{} {} {} {}", &DAY_NAMES[d.weekday().num_days_from_sunday() as usize][..3], d.day(), MONTHS[d.month0() as usize], d.year())).unwrap_or_default()
    } else { String::new() };
    let time = if kind.has_time() { v[v.len() - 5..].to_string() } else { String::new() };
    (day, time)
}

/// The 42 days shown for a month (`month` 1 to 12), from the first day
/// (`first`: 0 is Sunday) of the week its first day is in.
pub fn grid(year: i32, month: u32, first: u32) -> Vec<String> {
    let one = NaiveDate::from_ymd_opt(year, month, 1).unwrap_or_default();
    let lead = (one.weekday().num_days_from_sunday() + 7 - first % 7) % 7;
    let start = one - chrono::Duration::days(lead as i64);
    (0..42).map(|i| day_str(start + chrono::Duration::days(i))).collect()
}

/// What is typed over the time's columns ("9", "09:07", "9.07", "907",
/// "1745") as "HH:MM", or "" when it is not a time.
pub fn typed(t: &str) -> String {
    let t = t.trim();
    let two = |h: &str, m: &str| -> String {
        let (Ok(h), Ok(m)) = (h.parse::<u32>(), if m.is_empty() { Ok(0) } else { m.parse::<u32>() }) else { return String::new() };
        if h > 23 || m > 59 { String::new() } else { format!("{h:02}:{m:02}") }
    };
    // h[:. h]m, one or two digits each
    if let Some(i) = t.find(|c: char| c == ':' || c == '.' || c == ' ' || c == 'h' || c == 'H') {
        let (h, m) = (&t[..i], &t[i + 1..]);
        if (1..=2).contains(&h.len()) && (1..=2).contains(&m.len()) && digits(h) && digits(m) { return two(h, m); }
        return String::new();
    }
    if !digits(t) { return String::new(); }
    match t.len() { 1 | 2 => two(t, ""), 3 => two(&t[..1], &t[1..]), 4 => two(&t[..2], &t[2..]), _ => String::new() }
}

/// A limit of the kind ("" for none): a datetime's limit may be a day alone.
pub fn limit_of(kind: WhenKind, v: &str) -> String {
    if kind == WhenKind::DateTime { let x = value(WhenKind::DateTime, v); if x.is_empty() { value(WhenKind::Date, v) } else { x } } else { value(kind, v) }
}

/// `v` kept within `min` and `max` (a datetime's day-only limit is the day's start or end).
pub fn clamp(kind: WhenKind, v: &str, min: &str, max: &str) -> String {
    if v.is_empty() { return String::new(); }
    let lo = if kind == WhenKind::DateTime && min.len() == 10 { format!("{min}T00:00") } else { min.to_string() };
    let hi = if kind == WhenKind::DateTime && max.len() == 10 { format!("{max}T23:59") } else { max.to_string() };
    if !lo.is_empty() && *v < *lo { lo } else if !hi.is_empty() && *v > *hi { hi } else { v.to_string() }
}

/// A day `n` days on (or back).
pub fn shift_day(s: &str, n: i64) -> String { day_of(s).map(|d| day_str(d + chrono::Duration::days(n))).unwrap_or_default() }

/// A month on or back: the same day of it, or its last.
pub fn shift_month(s: &str, n: i32) -> String {
    let Some(d) = day_of(s) else { return String::new() };
    let m0 = d.year() * 12 + d.month0() as i32 + n;
    let (y, m) = (m0.div_euclid(12), m0.rem_euclid(12) as u32 + 1);
    let last = (28..=31).rev().find(|&x| NaiveDate::from_ymd_opt(y, m, x).is_some()).unwrap_or(28);
    NaiveDate::from_ymd_opt(y, m, d.day().min(last)).map(day_str).unwrap_or_default()
}

/// Whether a day is out of reach of `min` / `max` (day parts of the limits).
pub fn day_off(day: &str, min: &str, max: &str) -> bool {
    (!min.is_empty() && *day < min[..min.len().min(10)]) || (!max.is_empty() && *day > max[..max.len().min(10)])
}

/// The week's first day for a locale ("en-GB", "en_US.UTF-8"): 0 is Sunday;
/// the region's rule, as the web's whenFirst falls back to.
pub fn first_day(locale: &str) -> u32 {
    let l = locale.split('.').next().unwrap_or("").replace('_', "-");
    let mut parts = l.split('-');
    let lang = parts.next().unwrap_or("").to_lowercase();
    let region = parts.next().map(|r| r.to_uppercase()).unwrap_or_else(|| if lang == "en" { "US".into() } else { String::new() });
    const SUN: &[&str] = &["US", "CA", "MX", "BR", "JP", "IN", "IL", "KR", "TW", "HK", "PH", "ZA", "TH", "CO", "PE", "VE", "SA", "ID", "PK", "BD", "SG"];
    const SAT: &[&str] = &["AE", "AF", "BH", "DJ", "DZ", "EG", "IQ", "IR", "JO", "KW", "LY", "OM", "QA", "SD", "SY"];
    if SUN.contains(&region.as_str()) { 0 } else if SAT.contains(&region.as_str()) { 6 } else if region == "MV" { 5 } else { 1 }
}

/// The system's locale as the environment says it (LC_ALL, LC_TIME, LANG), for `first_day`.
pub fn system_locale() -> String {
    ["LC_ALL", "LC_TIME", "LANG"].iter().filter_map(|k| std::env::var(k).ok()).find(|v| !v.is_empty() && v != "C" && v != "POSIX").unwrap_or_else(|| "en-GB".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn fixture() -> Value {
        let p = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../scripts/fixtures/when.json");
        serde_json::from_str(&std::fs::read_to_string(p).unwrap().replace("\r\n", "\n")).unwrap()
    }
    fn s<'a>(v: &'a Value, k: &str) -> &'a str { v[k].as_str().unwrap_or("") }
    fn kind(v: &Value) -> WhenKind { WhenKind::parse(s(v, "kind")).unwrap() }

    #[test]
    fn holds_to_when_json() {
        let f = fixture();
        for c in f["text"].as_array().unwrap() {
            assert_eq!(text(kind(c), s(c, "value")), (s(c, "day").to_string(), s(c, "time").to_string()), "text {c}");
        }
        for c in f["value"].as_array().unwrap() { assert_eq!(value(kind(c), s(c, "in")), s(c, "out"), "value {c}"); }
        for c in f["typed"].as_array().unwrap() { assert_eq!(typed(s(c, "in")), s(c, "out"), "typed {c}"); }
        for c in f["grid"].as_array().unwrap() {
            let g = grid(c["year"].as_i64().unwrap() as i32, c["month"].as_u64().unwrap() as u32, c["first"].as_u64().unwrap() as u32);
            assert_eq!((g.len(), g[0].as_str(), g[41].as_str()), (42, s(c, "from"), s(c, "to")), "grid {c}");
        }
        for c in f["clamp"].as_array().unwrap() {
            let k = kind(c);
            assert_eq!(clamp(k, s(c, "value"), &limit_of(k, s(c, "min")), &limit_of(k, s(c, "max"))), s(c, "out"), "clamp {c}");
        }
        assert_eq!(f["whenNothingIsSet"]["time"].as_str(), Some(DEFAULT_TIME));
    }

    #[test]
    fn moves_by_day_and_month() {
        assert_eq!(shift_day("2026-12-31", 1), "2027-01-01");
        assert_eq!(shift_month("2026-01-31", 1), "2026-02-28");
        assert_eq!(shift_month("2026-01-15", -1), "2025-12-15");
        assert!(day_off("2026-12-01", "2026-12-07", "") && !day_off("2026-12-07", "2026-12-07T10:00", "2026-12-28"));
        assert_eq!((first_day("en_US.UTF-8"), first_day("en_GB.UTF-8"), first_day("ar-EG"), first_day("dv-MV")), (0, 1, 6, 5));
    }
}
