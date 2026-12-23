//! Ports the native widgets' formats: format with roundAway, decimal, rawNumber, toText, toNumber and toTime
//! (app/vendor/crundi-native-widgets.js, "Shared with src/widget-native.js"; redesign-6.md 4.3), held by
//! scripts/fixtures/native-widgets/formats.json, the cases the server, the web and Android pass.
//!
//! format(value, format) for num, int, compact, pct, pct1, money, bytes, duration, clock, ago, time, date and
//! datetime; "" (or any other name) is the value as text. Rounding is half away from zero on the double; a value a
//! number format cannot read is shown as text; a missing one is "–" (or the `empty` asked for); "" stays "". Times
//! are epoch ms or ISO 8601, without an offset read in the shown zone. `now` and the time zone are arguments.

use chrono::{Datelike, TimeZone, Timelike};
use serde_json::Value;

use crate::days::MONTHS;

/// What a missing value shows (display only: a payload has null, a payload's words "").
pub const DASH: &str = "–";

/// JavaScript's String(number): the shortest digits that read back, in exponent form from 1e21 and below 1e-6.
pub fn js_number(x: f64) -> String {
    if x == 0.0 {
        return "0".into();
    }
    if !x.is_finite() {
        return if x.is_nan() { "NaN".into() } else if x > 0.0 { "Infinity".into() } else { "-Infinity".into() };
    }
    if (1e-6..1e21).contains(&x.abs()) {
        return format!("{x}");
    }
    let e = format!("{x:e}");
    match e.split_once('e') {
        Some((m, p)) if !p.starts_with('-') => format!("{m}e+{p}"),
        _ => e,
    }
}

/// JavaScript's JSON.stringify of a JSON value, compact, numbers as JavaScript writes them.
pub fn stringify(v: &Value) -> String {
    match v {
        Value::Null => "null".into(),
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => js_number(n.as_f64().unwrap_or(f64::NAN)),
        Value::String(s) => quote(s),
        Value::Array(a) => format!("[{}]", a.iter().map(stringify).collect::<Vec<_>>().join(",")),
        Value::Object(o) => format!("{{{}}}", o.iter().map(|(k, x)| format!("{}:{}", quote(k), stringify(x))).collect::<Vec<_>>().join(",")),
    }
}

fn quote(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_default()
}

/// Rounds half away from zero to `d` decimals, never giving -0 (roundAway).
pub fn round_away(x: f64, d: i32) -> f64 {
    let p = 10f64.powi(d);
    let r = x.signum() * (x.abs() * p).round() / p;
    if r == 0.0 { 0.0 } else { r }
}

/// Inserts a comma where JavaScript's /\B(?=(\d{3})+(?!\d))/g matches (group).
fn group(s: &str) -> String {
    let c: Vec<char> = s.chars().collect();
    let word = |i: usize| c.get(i).is_some_and(|x| x.is_ascii_alphanumeric() || *x == '_');
    let mut out = String::new();
    for p in 0..=c.len() {
        let inside = if p == 0 { !word(0) } else { word(p - 1) == word(p) };
        let run = c[p..].iter().take_while(|x| x.is_ascii_digit()).count();
        if inside && run >= 3 && run % 3 == 0 {
            out.push(',');
        }
        if let Some(x) = c.get(p) {
            out.push(*x);
        }
    }
    out
}

/// `x` rounded to `d` decimals: the integer part grouped (when `grouped`), the decimals kept to `d` (when
/// `fixed`) or their trailing zeros dropped (decimal).
pub fn decimal(x: f64, d: i32, fixed: bool, grouped: bool) -> String {
    let r = round_away(x, d);
    let s = if r.abs() < 1e21 { crate::gauge::to_fixed(r.abs(), d.max(0) as usize) } else { js_number(r.abs()) };
    let (i, f) = s.split_once('.').unwrap_or((&s, ""));
    let f = if fixed { f } else { f.trim_end_matches('0') };
    let i = if grouped { group(i) } else { i.to_string() };
    format!("{}{i}{}", if r < 0.0 { "-" } else { "" }, if f.is_empty() { String::new() } else { format!(".{f}") })
}

/// A number with no format: an integer as written, else at most 4 decimals, trailing zeros dropped (rawNumber).
pub fn raw_number(v: f64) -> String {
    if v.fract() == 0.0 && v.abs() < 1e15 { js_number(v) } else { decimal(v, 4, false, false) }
}

/// A value as text with no format (toText): `empty` for null, lists and objects as compact JSON.
pub fn to_text(v: &Value, empty: &str) -> String {
    match v {
        Value::Null => empty.into(),
        Value::String(s) => s.clone(),
        Value::Number(n) => n.as_f64().filter(|x| x.is_finite()).map_or_else(|| empty.into(), raw_number),
        Value::Bool(b) => b.to_string(),
        _ => stringify(v),
    }
}

/// A number, or a string that is one ("12.5", " -3e2 "); None for anything else and for what overflows (toNumber).
pub fn to_number(v: &Value) -> Option<f64> {
    match v {
        Value::Number(n) => n.as_f64().filter(|x| x.is_finite()),
        Value::String(s) => {
            let t = s.trim();
            let b = t.strip_prefix(['+', '-']).unwrap_or(t).as_bytes();
            let int = b.iter().take_while(|c| c.is_ascii_digit()).count();
            let mut i = int;
            if b.get(i) == Some(&b'.') {
                i += 1;
                let frac = b[i..].iter().take_while(|c| c.is_ascii_digit()).count();
                if int + frac == 0 {
                    return None;
                }
                i += frac;
            } else if int == 0 {
                return None;
            }
            if matches!(b.get(i), Some(b'e' | b'E')) {
                let mut j = i + 1;
                if matches!(b.get(j), Some(b'+' | b'-')) {
                    j += 1;
                }
                let exp = b[j.min(b.len())..].iter().take_while(|c| c.is_ascii_digit()).count();
                if exp == 0 {
                    return None;
                }
                i = j + exp;
            }
            if i != b.len() {
                return None;
            }
            t.parse::<f64>().ok().filter(|x| x.is_finite())
        }
        _ => None,
    }
}

/// An ISO 8601 date or time read loosely: year and month, then day, time and offset each optional (the web's
/// ISO and DATE_LITERAL are this with their own conditions).
pub(crate) struct Iso {
    /// Year, month (1 to 12 as written), day, hour, minute, second, ms.
    pub parts: [i64; 7],
    pub has_day: bool,
    pub has_time: bool,
    /// The offset east of UTC in minutes, when written ("Z" is 0).
    pub off: Option<i64>,
}

pub(crate) fn iso(s: &str) -> Option<Iso> {
    let b = s.as_bytes();
    let mut i = 0;
    let num = |i: &mut usize, n: usize| -> Option<i64> {
        let d = b.get(*i..*i + n)?;
        if !d.iter().all(u8::is_ascii_digit) {
            return None;
        }
        *i += n;
        std::str::from_utf8(d).ok()?.parse().ok()
    };
    let eat = |i: &mut usize, c: u8| -> bool {
        let ok = b.get(*i) == Some(&c);
        if ok {
            *i += 1;
        }
        ok
    };
    let mut m = Iso { parts: [0, 0, 1, 0, 0, 0, 0], has_day: false, has_time: false, off: None };
    m.parts[0] = num(&mut i, 4)?;
    if !eat(&mut i, b'-') {
        return None;
    }
    m.parts[1] = num(&mut i, 2)?;
    if eat(&mut i, b'-') {
        m.parts[2] = num(&mut i, 2)?;
        m.has_day = true;
        if eat(&mut i, b'T') || eat(&mut i, b' ') {
            m.parts[3] = num(&mut i, 2)?;
            if !eat(&mut i, b':') {
                return None;
            }
            m.parts[4] = num(&mut i, 2)?;
            m.has_time = true;
            if eat(&mut i, b':') {
                m.parts[5] = num(&mut i, 2)?;
                if eat(&mut i, b'.') {
                    let n = b[i..].iter().take(9).take_while(|c| c.is_ascii_digit()).count();
                    if n == 0 {
                        return None;
                    }
                    m.parts[6] = format!("{}00", &s[i..i + n])[..3].parse().ok()?;
                    i += n;
                }
            }
        }
    }
    if eat(&mut i, b'Z') {
        m.off = Some(0);
    } else if let Some(&c) = b.get(i).filter(|c| matches!(c, b'+' | b'-')) {
        i += 1;
        let h = num(&mut i, 2)?;
        eat(&mut i, b':');
        let mi = num(&mut i, 2)?;
        let sign = if c == b'-' { -1 } else { 1 };
        m.off = Some(sign * (h * 60 + mi));
    }
    (i == b.len()).then_some(m)
}

/// Date.UTC's ms for these fields (a month or day past its end rolls over; years 0 to 99 are 19xx).
fn utc_ms(p: &[i64; 7]) -> Option<i64> {
    let y = if (0..=99).contains(&p[0]) { p[0] + 1900 } else { p[0] };
    let ym = y * 12 + p[1] - 1;
    let first = chrono::NaiveDate::from_ymd_opt(i32::try_from(ym.div_euclid(12)).ok()?, ym.rem_euclid(12) as u32 + 1, 1)?;
    let days = first.signed_duration_since(chrono::NaiveDate::from_ymd_opt(1970, 1, 1)?).num_days() + p[2] - 1;
    Some(days * 86_400_000 + p[3] * 3_600_000 + p[4] * 60_000 + p[5] * 1000 + p[6])
}

/// A time as epoch ms (toTime): a number is epoch ms; a string is ISO 8601, with Z or an offset, or without one in
/// `zone` (a date alone is midnight there; an hour that comes twice or never as local_time has it). None when it is
/// neither.
pub fn to_time<Tz: TimeZone>(v: &Value, zone: &Tz) -> Option<f64> {
    let s = match v {
        Value::Number(n) => return n.as_f64().filter(|x| x.is_finite()),
        Value::String(s) => s.trim(),
        _ => return None,
    };
    let m = iso(s).filter(|m| m.has_day)?;
    let p = &m.parts;
    if p[1] - 1 > 11 || p[2] < 1 || p[2] > 31 || p[3] > 23 || p[4] > 59 || p[5] > 60 {
        return None;
    }
    let t = utc_ms(p)?;
    if let Some(off) = m.off {
        return Some((t - off * 60_000) as f64);
    }
    Some(crate::local_time::local_ms(zone, &chrono::DateTime::from_timestamp_millis(t)?.naive_utc()) as f64)
}

/// The local fields of epoch ms `t` in `zone` (fields): None past JavaScript's dates (±8.64e15 ms).
fn fields<Tz: TimeZone>(t: f64, zone: &Tz) -> Option<chrono::DateTime<Tz>> {
    if t.abs() > 8.64e15 {
        return None;
    }
    zone.timestamp_millis_opt(t.trunc() as i64).single()
}

fn pad2(n: f64) -> String {
    format!("{:0>2}", js_number(n))
}

fn plural(n: f64, word: &str) -> String {
    format!("{} {word}{}", js_number(n), if n == 1.0 { "" } else { "s" })
}

/// A value in a format at `now` (epoch ms) shown in `zone`; a missing value is "–" (format).
pub fn format<Tz: TimeZone>(value: &Value, fmt: &str, now: i64, zone: &Tz) -> String {
    format_or(value, fmt, now, zone, DASH)
}

/// format with the words for a missing value given: "" in a payload's text, a component's `empty`.
pub fn format_or<Tz: TimeZone>(value: &Value, fmt: &str, now: i64, zone: &Tz, empty: &str) -> String {
    match value {
        Value::Null => return empty.into(),
        Value::String(s) if s.is_empty() => return String::new(),
        _ => {}
    }
    if fmt.is_empty() {
        return to_text(value, empty);
    }
    if matches!(fmt, "ago" | "time" | "date" | "datetime") {
        return time_format(value, fmt, now, zone).unwrap_or_else(|| to_text(value, empty));
    }
    let Some(v) = to_number(value) else { return to_text(value, empty) };
    // A minus only when what is shown is not zero: -0.001 as money is $0.00, -0.4 bytes is 0 B, -500 ms is 0:00.
    let sign_at = |shown: f64| if v < 0.0 && shown > 0.0 { "-" } else { "" };
    match fmt {
        "num" => decimal(v, 2, false, true),
        "int" => decimal(v, 0, false, true),
        "compact" => {
            if round_away(v, 1).abs() < 1000.0 {
                return decimal(v, 1, false, true);
            }
            let units = ["", "k", "M", "B", "T"];
            let mut u = ((v.abs().log10() / 3.0).floor() as i32).min(4);
            let mut r = round_away(v / 1000f64.powi(u), 1);
            if r.abs() >= 1000.0 && u < 4 {
                u += 1;
                r = round_away(v / 1000f64.powi(u), 1);
            }
            decimal(r, 1, false, true) + units[u as usize]
        }
        "pct" => decimal(v, 0, false, true) + "%",
        "pct1" => decimal(v, 1, true, true) + "%",
        "money" => format!("{}${}", sign_at(round_away(v.abs(), 2)), decimal(v.abs(), 2, true, true)),
        "bytes" => {
            let units = ["B", "KB", "MB", "GB", "TB", "PB"];
            let a = v.abs();
            if round_away(a, 0) < 1024.0 {
                return format!("{}{} B", sign_at(round_away(a, 0)), decimal(a, 0, false, true));
            }
            let mut u = ((a.ln() / 1024f64.ln()).floor() as i32).clamp(1, 5);
            let mut r = round_away(a / 1024f64.powi(u), 1);
            if r >= 1024.0 && u < 5 {
                u += 1;
                r = round_away(a / 1024f64.powi(u), 1);
            }
            format!("{}{} {}", sign_at(r), decimal(r, 1, false, true), units[u as usize])
        }
        "duration" => {
            let s = round_away(v.abs() / 1000.0, 0);
            if s == 0.0 {
                return if v == 0.0 { "0s".into() } else { "<1s".into() };
            }
            let out = if s < 60.0 {
                format!("{}s", js_number(s))
            } else if s < 3600.0 {
                format!("{}m {}s", js_number((s / 60.0).floor()), pad2(s % 60.0))
            } else if s < 86400.0 {
                format!("{}h {}m", js_number((s / 3600.0).floor()), pad2((s / 60.0).floor() % 60.0))
            } else {
                format!("{}d {}h", js_number((s / 86400.0).floor()), pad2((s / 3600.0).floor() % 24.0))
            };
            format!("{}{out}", sign_at(s))
        }
        "clock" => {
            let s = (v.abs() / 1000.0).floor();
            let (h, m, ss) = ((s / 3600.0).floor(), (s / 60.0).floor() % 60.0, s % 60.0);
            let hm = if h != 0.0 { format!("{}:{}", js_number(h), pad2(m)) } else { js_number(m) };
            format!("{}{hm}:{}", sign_at(s), pad2(ss))
        }
        _ => to_text(value, empty),
    }
}

/// ago, time, date and datetime; None when the value is not a time.
fn time_format<Tz: TimeZone>(value: &Value, fmt: &str, now: i64, zone: &Tz) -> Option<String> {
    let t = to_time(value, zone)?;
    let (f, n) = (fields(t, zone)?, fields(now as f64, zone)?);
    let date = format!("{} {}{}", f.day(), MONTHS[f.month0() as usize], if f.year() != n.year() { format!(" {}", f.year()) } else { String::new() });
    let time = format!("{:02}:{:02}", f.hour(), f.minute());
    Some(match fmt {
        "time" => time,
        "date" => date,
        "datetime" => format!("{date} {time}"),
        _ => {
            let diff = now as f64 - t;
            let ad = diff.abs();
            if ad < 60_000.0 {
                return Some("just now".into());
            }
            let ago = |k: f64, word: &str| if diff > 0.0 { format!("{} ago", plural(k, word)) } else { format!("in {}", plural(k, word)) };
            if ad < 3_600_000.0 {
                return Some(ago((ad / 60_000.0).floor(), "minute"));
            }
            match n.date_naive().signed_duration_since(f.date_naive()).num_days() {
                0 => ago((ad / 3_600_000.0).floor(), "hour"),
                1 => "yesterday".into(),
                -1 => "tomorrow".into(),
                _ => date,
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;

    #[test]
    fn nw_formats_fixture() {
        let f = json("native-widgets/formats.json");
        assert_eq!(f["zone"], "UTC");
        let now = chrono::DateTime::parse_from_rfc3339(f["now"].as_str().unwrap()).unwrap().timestamp_millis();
        let cases = f["cases"].as_array().unwrap();
        let mut wrong = Vec::new();
        for c in cases {
            let got = format(&c["value"], c["format"].as_str().unwrap(), now, &chrono::Utc);
            if got != c["expect"].as_str().unwrap() {
                wrong.push(format!("{} | {}: want {}, got {got:?}", c["value"], c["format"], c["expect"]));
            }
        }
        assert!(wrong.is_empty(), "{} of {} cases wrong:\n{}", wrong.len(), cases.len(), wrong.join("\n"));
        assert_eq!(cases.len(), 126);
    }

    /// Times without an offset around each clock change, as node reads and shows them in the same zone.
    #[test]
    fn nw_times_in_a_clock_change() {
        let mut wrong = Vec::new();
        for (name, tz, z) in crate::local_time::zones::all() {
            let now = z["now"].as_i64().unwrap();
            for c in z["times"].as_array().unwrap() {
                let got = (to_time(&c["at"], &tz), format(&c["at"], "datetime", now, &tz));
                if got != (c["ms"].as_f64(), c["datetime"].as_str().unwrap().to_string()) {
                    wrong.push(format!("{name} {}: {got:?}, not {}", c["at"], c["datetime"]));
                }
            }
        }
        assert!(wrong.is_empty(), "{} wrong:\n{}", wrong.len(), wrong.join("\n"));
    }

    #[test]
    fn nw_numbers_as_javascript_writes_them() {
        assert_eq!(js_number(1e21), "1e+21");
        assert_eq!(js_number(1.5e-7), "1.5e-7");
        assert_eq!(js_number(-0.0), "0");
        assert_eq!(stringify(&serde_json::json!({"a": [1.0, 0.5, null], "b": "x\ny"})), "{\"a\":[1,0.5,null],\"b\":\"x\\ny\"}");
        assert_eq!(group("1234567"), "1,234,567");
        assert_eq!(to_number(&Value::from(" -3e2 ")), Some(-300.0));
        assert_eq!(to_number(&Value::from("1e")), None);
        // Local times without an offset are read in the shown zone; a day past the month's end rolls over.
        let east = chrono::FixedOffset::east_opt(5 * 3600).unwrap();
        assert_eq!(to_time(&Value::from("1970-01-01T05:00"), &east), Some(0.0));
        assert_eq!(to_time(&Value::from("1970-02-30"), &chrono::Utc), Some(86_400_000.0 * 60.0));
        assert_eq!(format(&Value::from("2026-12-19T08:00:00"), "time", 0, &east), "08:00");
    }
}
