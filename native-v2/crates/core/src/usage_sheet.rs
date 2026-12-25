//! Ports the usage history's words around the chart (src/webapp-html.js: usageMeterRow, usageWhen, usagePlanWords,
//! fmtUsd, spendDay, loadApiSpend, loadAccountUsage): the line under each meter, the account's plan, the voice
//! assistant's spend on the Claude API and on Deepgram, and what Anthropic reports the whole account has cost. The
//! chart itself is `usage_chart`'s. The time zone and now are arguments; nothing reads the clock.

use crate::pace::{round_half_up, Pace};
use chrono::{Datelike, TimeZone, Timelike};
use serde_json::Value;

/// A piece of a line: its words, and whether they are a figure (drawn in mono).
pub type Part = (String, bool);

/// The line under a meter (the five hours' when `five`, else a week's): "72% of the window gone. Resets in 1h 23m,
/// Wed 15:59", the figures in mono. `known`: the sample has this window; `resets_at` its reset (ms).
pub fn meter_line<Tz: TimeZone>(tz: &Tz, five: bool, known: bool, p: &Pace, resets_at: Option<i64>) -> Vec<Part> {
    let words = |s: &str| (s.to_string(), false);
    let fig = |s: String| (s, true);
    if !known {
        return vec![words("Not known yet")];
    }
    if !p.known {
        return vec![words(if p.past { "It has reset since this sample" } else { "When it resets is not known" })];
    }
    let mut out = vec![fig(format!("{}%", round_half_up(p.gone.unwrap_or(0.0)))), words(if five { " of the window gone. Resets in " } else { " of the week gone. Resets in " })];
    if p.reset == "<1m" || p.reset.is_empty() {
        out.push(words("under a minute"));
    } else {
        out.push(fig(p.reset.clone()));
    }
    if let Some(d) = resets_at.and_then(|r| tz.timestamp_millis_opt(r).earliest()) {
        let day = &crate::days::DAY_NAMES[d.weekday().num_days_from_sunday() as usize][..3];
        out.push(words(&format!(", {day} ")));
        out.push(fig(format!("{:02}:{:02}", d.hour(), d.minute())));
    }
    out
}

/// The plan the server reports ("max", "pro") in words, "Max plan"; "" when it sends none.
pub fn plan_words(v: Option<&Value>) -> String {
    let t = v.and_then(|x| x.as_str()).unwrap_or("").trim();
    let mut c = t.chars();
    match c.next() {
        Some(f) => format!("{}{} plan", f.to_uppercase(), c.as_str()),
        None => String::new(),
    }
}

/// Dollars as the spend writes them: "$12.50", under a cent "$0.0042".
pub fn usd(n: f64) -> String {
    let v = if n.is_finite() { n } else { 0.0 };
    if v > 0.0 && v < 0.01 { format!("${v:.4}") } else { format!("${v:.2}") }
}

/// A spend's day, "1 Jan" (the day first; never a year away, so without it), from the server's "2027-01-01"; the
/// words as they came when they are no date.
pub fn spend_day(iso: &str) -> String {
    let head = iso.get(..10).unwrap_or(iso);
    match chrono::NaiveDate::parse_from_str(head, "%Y-%m-%d") {
        Ok(d) => format!("{} {}", d.day(), crate::days::MONTHS[d.month0() as usize]),
        Err(_) => iso.to_string(),
    }
}

/// "$1.20 of $50.00". The most the server takes for a limit is what Settings saves for none: "$1.20, no limit".
fn amount(used: f64, limit: f64) -> String {
    if limit >= 100_000.0 { format!("{}, no limit", usd(used)) } else { format!("{} of {}", usd(used), usd(limit)) }
}

/// One bill: its amount ("$1.20 of $50.00"), the bar's share (0 to 1), the line under it, the warning past its limit.
#[derive(Clone, Debug, PartialEq)]
pub struct Bill {
    pub amount: String,
    pub share: f64,
    pub meta: String,
    pub warn: Option<&'static str>,
}

/// The voice assistant's spend this month, Claude's and Deepgram's apart (each its own month, bar and limit).
#[derive(Clone, Debug, PartialEq)]
pub struct Spend {
    pub claude: Bill,
    pub deepgram: Bill,
}

fn num(v: &Value, k: &str) -> f64 {
    v.get(k).and_then(|x| x.as_f64().or_else(|| x.as_str().and_then(|s| s.trim().parse().ok()))).filter(|x| x.is_finite()).unwrap_or(0.0)
}

fn share(used: f64, limit: f64) -> f64 {
    if limit > 0.0 { (used / limit).min(1.0).max(0.0) } else if used > 0.0 { 1.0 } else { 0.0 }
}

/// The spend from /api/voice/settings; None for a server without it (no `ok`, no `spend`).
pub fn spend(d: &Value) -> Option<Spend> {
    if d.get("ok").and_then(|x| x.as_bool()) != Some(true) {
        return None;
    }
    let sp = d.get("spend").filter(|s| s.is_object())?;
    let (climit, cused) = (num(d, "monthlyLimitUsd"), num(sp, "claudeUsd"));
    let (dlimit, dused) = (num(d, "deepgramLimitUsd"), num(sp, "deepgramUsd"));
    let turns = num(sp, "turns") as i64;
    let restarts = |k: &str| d.get(k).and_then(|x| x.as_str()).filter(|s| !s.is_empty()).map(|s| format!(" · restarts {}", spend_day(s))).unwrap_or_default();
    let flag = |k: &str| d.get(k).and_then(|x| x.as_bool()).unwrap_or(false);
    Some(Spend {
        claude: Bill {
            amount: amount(cused, climit),
            share: share(cused, climit),
            meta: format!("{turns} {}{}", if turns == 1 { "request" } else { "requests" }, restarts("nextReset")),
            warn: flag("limitReached").then_some("Limit reached: voice stops until it restarts"),
        },
        deepgram: Bill {
            amount: amount(dused, dlimit),
            share: share(dused, dlimit),
            meta: format!("Listening and speaking{}", restarts("deepgramNextReset")),
            warn: flag("deepgramLimitReached").then_some("Limit reached: the phone's own voice and recogniser take over"),
        },
    })
}

/// What Anthropic reports the whole account has cost (/api/voice/account-usage), or where to add the key it needs.
pub fn account_line(a: &Value) -> String {
    if a.get("ok").and_then(|x| x.as_bool()) == Some(true) {
        let since = spend_day(a.get("since").and_then(|x| x.as_str()).unwrap_or(""));
        return format!("Anthropic, whole account: {} since {since}", usd(num(a, "totalUsd")));
    }
    if a.get("needsKey").and_then(|x| x.as_bool()) == Some(true) {
        return "To see the whole account as Anthropic reports it, add an Admin API key in Settings, Voice assistant".into();
    }
    let e = a.get("error").and_then(|x| x.as_str()).filter(|s| !s.is_empty()).unwrap_or("unavailable");
    format!("Anthropic account usage: {e}")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pace::{pace, PaceIn};
    use chrono::FixedOffset;
    use serde_json::json;

    // 2026-12-17T12:00:00Z, a Thursday.
    const NOW: i64 = 1_797_508_800_000;
    const MIN: i64 = 60_000;

    fn text(p: &[Part]) -> String {
        p.iter().map(|x| x.0.as_str()).collect()
    }

    #[test]
    fn the_line_under_a_meter() {
        let utc = FixedOffset::east_opt(0).unwrap();
        // Five hours, 72% gone: 1 h 24 m left, ending 13:24 on the Thursday.
        let r = NOW + 84 * MIN;
        let p = pace(PaceIn { used: 86.0, resets_at: Some(r), window_ms: 5 * 60 * MIN, segments: 5, now: NOW });
        let l = meter_line(&utc, true, true, &p, Some(r));
        assert_eq!(text(&l), "72% of the window gone. Resets in 1h 24m, Thu 13:24");
        assert_eq!(l.iter().filter(|x| x.1).map(|x| x.0.as_str()).collect::<Vec<_>>(), ["72%", "1h 24m", "13:24"]);
        // The week's, two hours east: the day and the clock are local.
        let r = NOW + 2 * 86_400_000 + 4 * 60 * MIN;
        let p = pace(PaceIn { used: 81.0, resets_at: Some(r), window_ms: 7 * 86_400_000, segments: 7, now: NOW });
        let east = FixedOffset::east_opt(2 * 3600).unwrap();
        assert_eq!(text(&meter_line(&east, false, true, &p, Some(r))), "69% of the week gone. Resets in 2d 4h, Sat 18:00");
        // Under a minute, not known, past, no window.
        let r = NOW + 30_000;
        let p = pace(PaceIn { used: 10.0, resets_at: Some(r), window_ms: 5 * 60 * MIN, segments: 5, now: NOW });
        assert!(text(&meter_line(&utc, true, true, &p, Some(r))).contains("Resets in under a minute, Thu 12:00"));
        let p = pace(PaceIn { used: 10.0, resets_at: None, window_ms: 5 * 60 * MIN, segments: 5, now: NOW });
        assert_eq!(text(&meter_line(&utc, true, true, &p, None)), "When it resets is not known");
        let p = pace(PaceIn { used: 10.0, resets_at: Some(NOW - MIN), window_ms: 5 * 60 * MIN, segments: 5, now: NOW });
        assert_eq!(text(&meter_line(&utc, true, true, &p, Some(NOW - MIN))), "It has reset since this sample");
        assert_eq!(text(&meter_line(&utc, true, false, &p, None)), "Not known yet");
    }

    #[test]
    fn plan_and_money() {
        assert_eq!(plan_words(Some(&json!("max"))), "Max plan");
        assert_eq!(plan_words(Some(&json!("  "))), "");
        assert_eq!(plan_words(None), "");
        assert_eq!((usd(0.0), usd(12.5), usd(0.0042), usd(f64::NAN)), ("$0.00".into(), "$12.50".into(), "$0.0042".into(), "$0.00".into()));
        assert_eq!(spend_day("2027-01-01"), "1 Jan");
        assert_eq!(spend_day("2026-12-20T00:00:00Z"), "20 Dec");
        assert_eq!(spend_day("soon"), "soon");
    }

    #[test]
    fn the_spend() {
        let d = json!({ "ok": true, "monthlyLimitUsd": 50, "deepgramLimitUsd": 200, "nextReset": "2027-01-01", "deepgramNextReset": "2027-01-01",
            "spend": { "claudeUsd": 0, "deepgramUsd": 0, "turns": 0 }, "limitReached": false, "deepgramLimitReached": false });
        let s = spend(&d).unwrap();
        assert_eq!((s.claude.amount.as_str(), s.claude.meta.as_str(), s.claude.share), ("$0.00 of $50.00", "0 requests · restarts 1 Jan", 0.0));
        assert_eq!((s.deepgram.amount.as_str(), s.deepgram.meta.as_str()), ("$0.00 of $200.00", "Listening and speaking · restarts 1 Jan"));
        assert_eq!(spend(&json!({ "ok": true, "monthlyLimitUsd": 100000, "spend": { "claudeUsd": 3.5 } })).unwrap().claude.amount, "$3.50, no limit");
        let d = json!({ "ok": true, "monthlyLimitUsd": 0, "spend": { "claudeUsd": 3, "turns": 1 }, "limitReached": true });
        let s = spend(&d).unwrap();
        assert_eq!((s.claude.share, s.claude.meta.as_str(), s.claude.warn), (1.0, "1 request", Some("Limit reached: voice stops until it restarts")));
        assert_eq!(s.deepgram.meta, "Listening and speaking");
        assert_eq!(spend(&json!({ "ok": true })), None);
        assert_eq!(spend(&json!({ "ok": false, "spend": {} })), None);
        assert_eq!(account_line(&json!({ "ok": true, "totalUsd": 4.2, "since": "2026-12-01" })), "Anthropic, whole account: $4.20 since 1 Dec");
        assert!(account_line(&json!({ "ok": false, "needsKey": true })).starts_with("To see the whole account"));
        assert_eq!(account_line(&json!({ "ok": false })), "Anthropic account usage: unavailable");
    }
}
