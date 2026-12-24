//! Ports CrundiDS.pace, paceSentence, resetText and plainReason (app/vendor/crundi-ds.js; redesign-2.md 2.7).
//!
//! Usage pacing, one meter: the share of the window gone, the gap, the tick, each segment's fill, the word, the
//! reset and the hover sentence. Pure: `now` is an argument (the time the sample arrived), so a meter is worked
//! out again only when a sample comes, never by a clock. Held by scripts/fixtures/usage-pace.json, the cases the
//! web and Android pass. No colour lives here: the over-pace stretch's colour is a mix, `over_mix`, from the
//! theme's "just ahead" to its `bad`, at 0 to 1.

/// The two windows' lengths.
pub const WEEK_MS: i64 = 7 * 86_400_000;
pub const FIVE_HOURS_MS: i64 = 5 * 3_600_000;
/// The gap, in points, at which the over colour is all `bad`.
pub const OVER_FULL: f64 = 25.0;

const MS_MIN: i64 = 60_000;
const MS_HOUR: i64 = 3_600_000;
const MS_DAY: i64 = 86_400_000;

/// JavaScript's Math.round: halves go up, toward +infinity (-27.5 is -27), never half to even.
pub fn round_half_up(v: f64) -> i64 {
    (v + 0.5).floor() as i64
}

/// Where the tick stands: in segment `seg`, at `at` (0 to 1) of it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Tick {
    pub seg: usize,
    pub at: f64,
}

/// One segment: the neutral fill from its start and the over-pace stretch after it, each 0 to 1 of the segment.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Seg {
    pub fill: f64,
    pub over: f64,
}

/// One meter (`CrundiDS.pace`'s model). `gone`, `gap` and `tick` are None while no reset to come is known.
#[derive(Clone, Debug, PartialEq)]
pub struct Pace {
    pub known: bool,
    /// The reset is known but already past: the window rolled over since the sample.
    pub past: bool,
    pub used: f64,
    pub gone: Option<f64>,
    pub gap: Option<f64>,
    pub tick: Option<Tick>,
    /// Used is past gone: the stretch past the tick is coloured (the word may still say "on pace").
    pub over: bool,
    /// The word says "ahead" (the gap rounds to 1 or more).
    pub ahead: bool,
    /// "19 ahead", "13 under", "on pace"; "" when not known.
    pub word: String,
    /// The over colour as a mix from "just ahead" (0) to `bad` (1); None unless `over`.
    pub over_mix: Option<f64>,
    /// "3d 10h", "4h 12m", "42m", "<1m"; "" when not known.
    pub reset: String,
    pub segs: Vec<Seg>,
}

/// What a meter is given. `resets_at` in ms since 1970 (`to_ms` turns the server's ISO time into it).
#[derive(Clone, Copy, Debug, Default)]
pub struct PaceIn {
    pub used: f64,
    pub resets_at: Option<i64>,
    pub window_ms: i64,
    pub segments: usize,
    pub now: i64,
}

/// A time the server sends, ms or ISO, as ms since 1970; None when it is not one.
pub fn to_ms(v: &serde_json::Value) -> Option<i64> {
    match v {
        serde_json::Value::Number(n) => n.as_f64().filter(|f| f.is_finite()).map(|f| f as i64),
        serde_json::Value::String(s) if !s.is_empty() => crate::time::parse_iso(s).map(|s| (s * 1000.0).round() as i64),
        _ => None,
    }
}

/// The mix of the over colour at a gap: 0 just ahead, 1 at OVER_FULL points and past.
pub fn over_mix(gap: f64) -> f64 {
    (gap / OVER_FULL).clamp(0.0, 1.0)
}

/// Two "#rrggbb" colours mixed at `t`, each channel rounded half up, written as the web writes it.
pub fn mix_hex(from: u32, to: u32, t: f64) -> String {
    let ch = |s: u32| {
        let (a, b) = (((from >> s) & 0xff) as f64, ((to >> s) & 0xff) as f64);
        round_half_up(a + (b - a) * t).clamp(0, 255) as u32
    };
    format!("#{:06x}", (ch(16) << 16) | (ch(8) << 8) | ch(0))
}

/// What is left of a window: "3d 10h" over a day, "4h 12m" over an hour, "42m" under it, "<1m" in its last minute.
pub fn reset_text(ms: i64) -> String {
    if ms <= 0 {
        return String::new();
    }
    if ms < MS_MIN {
        return "<1m".into();
    }
    let (d, h, m) = (ms / MS_DAY, ms % MS_DAY / MS_HOUR, ms % MS_HOUR / MS_MIN);
    if d > 0 {
        format!("{d}d {h}h")
    } else if h > 0 {
        format!("{h}h {m}m")
    } else {
        format!("{m}m")
    }
}

/// One meter's model.
pub fn pace(o: PaceIn) -> Pace {
    let n = if o.segments > 0 { o.segments } else { 7 };
    let u = if o.used.is_finite() { o.used.clamp(0.0, 100.0) } else { 0.0 };
    let known = matches!(o.resets_at, Some(r) if o.window_ms > 0 && r > o.now);
    let mut m = Pace {
        known,
        past: matches!(o.resets_at, Some(r) if r <= o.now),
        used: u,
        gone: None,
        gap: None,
        tick: None,
        over: false,
        ahead: false,
        word: String::new(),
        over_mix: None,
        reset: String::new(),
        segs: Vec::with_capacity(n),
    };
    let mut neutral = u;
    if let (true, Some(r)) = (known, o.resets_at) {
        let win = o.window_ms as f64;
        let gone = ((o.now - (r - o.window_ms)) as f64 / win * 100.0).clamp(0.0, 100.0);
        let gap = u - gone;
        let at = gone * n as f64 / 100.0;
        let si = (at.floor() as usize).min(n - 1);
        let rd = round_half_up(gap);
        m.gone = Some(gone);
        m.gap = Some(gap);
        m.tick = Some(Tick { seg: si, at: at - si as f64 });
        m.over = gap > 0.0;
        m.ahead = rd >= 1;
        m.word = word(rd);
        m.over_mix = m.over.then(|| over_mix(gap));
        m.reset = reset_text(r - o.now);
        neutral = u.min(gone);
    }
    for i in 0..n {
        let (lo, hi) = (i as f64 * 100.0 / n as f64, (i + 1) as f64 * 100.0 / n as f64);
        let f = ((neutral - lo) / (hi - lo)).clamp(0.0, 1.0);
        let w = if m.over { ((u - lo) / (hi - lo)).clamp(0.0, 1.0) - f } else { 0.0 };
        m.segs.push(Seg { fill: f, over: w });
    }
    m
}

fn word(r: i64) -> String {
    if r >= 1 {
        format!("{r} ahead")
    } else if r <= -1 {
        format!("{} under", -r)
    } else {
        "on pace".into()
    }
}

fn plural(k: i64, one: &str) -> String {
    format!("{k} {one}{}", if k == 1 { "" } else { "s" })
}

/// "Updated just now", "Updated 2 minutes ago", "… 3 hours ago", "… 2 days ago", for a sample `ms` old.
pub fn ago_text(ms: i64) -> String {
    let s = (ms / 1000).max(0);
    if s < 60 {
        return "Updated just now".into();
    }
    let mins = s / 60;
    if mins < 60 {
        return format!("Updated {} ago", plural(mins, "minute"));
    }
    let h = mins / 60;
    if h < 24 {
        return format!("Updated {} ago", plural(h, "hour"));
    }
    format!("Updated {} ago", plural(h / 24, "day"))
}

/// A server's raw error as a lower-case plain clause (F284): brackets go (nested too), a dash between words is a
/// comma, the end's stop goes, a bare status is "status 429", the first letter is lowered unless the first word is
/// a name ("Claude", "OAuth"). "Not signed in to Claude (no OAuth token found)" is "not signed in to Claude".
pub fn plain_reason(err: Option<&str>) -> String {
    let raw = err.unwrap_or("").trim();
    if raw.is_empty() {
        return String::new();
    }
    if raw.to_lowercase().starts_with("not signed in to claude") {
        return "not signed in to Claude".into();
    }
    let mut r = raw.to_string();
    loop {
        let next = drop_brackets(&r);
        if next == r {
            break;
        }
        r = next;
    }
    r = dash_commas(&r);
    let r = r.trim().trim_end_matches(['.', ';', ':', ',', ' ']).to_string();
    if r.is_empty() {
        return String::new();
    }
    if r.chars().all(|c| c.is_ascii_digit()) {
        return format!("status {r}");
    }
    let first = r.split(' ').next().unwrap_or("");
    let keep = first == "Claude" || (first.chars().count() > 1 && first.chars().skip(1).any(|c| c.is_ascii_uppercase()));
    if keep {
        return r;
    }
    let mut c = r.chars();
    match c.next() {
        Some(f) => f.to_lowercase().chain(c).collect(),
        None => r,
    }
}

/// One pass of /\s*\([^()]*\)/g: every innermost bracket and the white space before it.
fn drop_brackets(s: &str) -> String {
    let b: Vec<char> = s.chars().collect();
    let mut out: Vec<char> = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == '(' {
            if let Some(j) = b[i + 1..].iter().position(|&c| c == '(' || c == ')') {
                if b[i + 1 + j] == ')' {
                    while out.last().is_some_and(|c| c.is_whitespace()) {
                        out.pop();
                    }
                    i += j + 2;
                    continue;
                }
            }
        }
        out.push(b[i]);
        i += 1;
    }
    out.into_iter().collect()
}

/// /\s+[—–-]\s+/g -> ", ".
fn dash_commas(s: &str) -> String {
    let b: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < b.len() {
        if b[i].is_whitespace() {
            let mut j = i;
            while j < b.len() && b[j].is_whitespace() {
                j += 1;
            }
            if j < b.len() && matches!(b[j], '—' | '–' | '-') {
                let mut k = j + 1;
                while k < b.len() && b[k].is_whitespace() {
                    k += 1;
                }
                if k > j + 1 {
                    out.push_str(", ");
                    i = k;
                    continue;
                }
            }
        }
        out.push(b[i]);
        i += 1;
    }
    out
}

/// When the sample is from and why it is the last known one, for the end of a sentence.
#[derive(Clone, Copy, Debug, Default)]
pub struct Age<'a> {
    pub updated_at: Option<i64>,
    pub stale: bool,
    pub error: Option<&'a str>,
    pub now: i64,
    /// What has gone: "the week" for "Week" and "the window" otherwise by default ("Week, Opus" passes "the week").
    pub span: Option<&'a str>,
}

fn stale_words(a: &Age) -> String {
    let why = plain_reason(a.error);
    if why.is_empty() { "Last known: the live refresh failed".into() } else { format!("Last known: the live refresh failed, {why}") }
}

fn age_parts(a: &Age) -> Vec<String> {
    let mut parts = Vec::new();
    if let Some(at) = a.updated_at {
        parts.push(ago_text(a.now - at));
    }
    if a.stale {
        parts.push(stale_words(a));
    }
    parts
}

/// How old the sample is and why it is the last known one, "Updated 2 minutes ago. Last known: the live refresh
/// failed, status 429"; "" when neither is said (the web's paceAge).
pub fn age_text(a: &Age) -> String {
    age_parts(a).join(". ")
}

/// The hover sentence: "Week: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h. Updated
/// 2 minutes ago", no full stop at the end.
pub fn pace_sentence(name: &str, p: &Pace, a: &Age) -> String {
    let span = a.span.unwrap_or(if name == "Week" { "the week" } else { "the window" });
    let mut parts = Vec::new();
    if let (true, Some(gap), Some(gone)) = (p.known, p.gap, p.gone) {
        let r = round_half_up(gap);
        let said = if r >= 1 {
            format!("{} ahead of pace", plural(r, "point"))
        } else if r <= -1 {
            format!("{} under pace", plural(-r, "point"))
        } else {
            "on pace".into()
        };
        parts.push(format!("{name}: {}% used, {}% of {span} gone, {said}", round_half_up(p.used), round_half_up(gone)));
        parts.push(if p.reset == "<1m" { "Resets in under a minute".into() } else { format!("Resets in {}", p.reset) });
    } else {
        parts.push(format!("{name}: {}% used", round_half_up(p.used)));
        parts.push(if p.past { "It has reset since this sample" } else { "When it resets is not known" }.into());
    }
    parts.extend(age_parts(a));
    parts.join(". ")
}

/// One side of the pair. `model` None: the sample does not have this side ("5 hours: not known yet", never "0%").
#[derive(Clone, Debug)]
pub struct Side<'a> {
    pub label: &'a str,
    pub model: Option<&'a Pace>,
}

fn side_sentence(s: &Side, a: &Age) -> String {
    match s.model {
        Some(m) => pace_sentence(s.label, m, a),
        None => std::iter::once(format!("{}: not known yet", s.label)).chain(age_parts(a)).collect::<Vec<_>>().join(". "),
    }
}

fn lower_first(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        Some(f) => f.to_lowercase().chain(c).collect(),
        None => String::new(),
    }
}

/// One side in short, for a label: "week 70%, 19 ahead of pace", "5 hours unknown" (the web's meterLabel).
pub fn spoken(s: &Side) -> String {
    let Some(p) = s.model else { return format!("{} unknown", lower_first(s.label)) };
    let w = match p.gap {
        Some(g) if p.known => {
            let r = round_half_up(g);
            if r >= 1 {
                format!(", {r} ahead of pace")
            } else if r <= -1 {
                format!(", {} under pace", -r)
            } else {
                ", on pace".into()
            }
        }
        _ => String::new(),
    };
    format!("{} {}%{w}", lower_first(s.label), round_half_up(p.used))
}

/// The pair's title (two lines) and label, as `CrundiDS.meters` writes them. `unavailable` with its reason: never
/// a sample ("Usage unavailable: …"). When the sample is from and why it is stale are said once, on the week's line.
pub fn meters_words(five: &Side, week: &Side, unavailable: Option<Option<&str>>, last: &Age) -> (String, String) {
    if let Some(reason) = unavailable {
        let t = match reason {
            Some(r) if !r.is_empty() => format!("Usage unavailable: {r}"),
            _ => "Usage unavailable".to_string(),
        };
        return (t.clone(), t);
    }
    let first = Age { now: last.now, ..Age::default() };
    let title = format!("{}\n{}", side_sentence(five, &first), side_sentence(week, last));
    let label = format!("Usage: {}, {}{}", spoken(five), spoken(week), if last.stale { ", last known" } else { "" });
    (title, label)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{json, near};

    /// The web's two ends of the over colour, only to hold `over_mix` to the fixture's "#rrggbb".
    const JUST_AHEAD: u32 = 0xf59e0b;
    const BAD: u32 = 0xd0736c;

    #[test]
    fn usage_pace_fixture() {
        let f = json("usage-pace.json");
        let now = f["now"].as_i64().unwrap();
        let cases = f["cases"].as_array().unwrap();
        assert!(cases.len() >= 20);
        let mut wrong = Vec::new();
        for c in cases {
            let (i, e) = (&c["input"], &c["expect"]);
            let m = pace(PaceIn {
                used: i["used"].as_f64().unwrap(),
                resets_at: to_ms(&i["resetsAt"]),
                window_ms: i["windowMs"].as_i64().unwrap(),
                segments: i["segments"].as_u64().unwrap() as usize,
                now,
            });
            let opt = |v: &serde_json::Value| v.as_f64();
            let same = |a: Option<f64>, b: Option<f64>| match (a, b) {
                (Some(a), Some(b)) => near(a, b),
                (a, b) => a.is_none() && b.is_none(),
            };
            let name = c["name"].as_str().unwrap();
            let mut bad = |what: String| wrong.push(format!("{name}: {what}"));
            if m.known != e["known"].as_bool().unwrap() { bad(format!("known {}", m.known)); }
            if m.past != e["past"].as_bool().unwrap() { bad(format!("past {}", m.past)); }
            if !same(m.gone, opt(&e["gone"])) { bad(format!("gone {:?}", m.gone)); }
            if !same(m.gap, opt(&e["gap"])) { bad(format!("gap {:?}", m.gap)); }
            match (&m.tick, e["tick"].is_null()) {
                (None, true) => {}
                (Some(t), false) => {
                    if t.seg as u64 != e["tick"]["seg"].as_u64().unwrap() || !near(t.at, e["tick"]["at"].as_f64().unwrap()) { bad(format!("tick {t:?}")); }
                }
                (t, _) => bad(format!("tick {t:?}")),
            }
            if m.over != e["over"].as_bool().unwrap() { bad(format!("over {}", m.over)); }
            if m.ahead != e["ahead"].as_bool().unwrap() { bad(format!("ahead {}", m.ahead)); }
            if m.word != e["word"].as_str().unwrap() { bad(format!("word {}", m.word)); }
            let col = m.over_mix.map(|t| mix_hex(JUST_AHEAD, BAD, t));
            if col.as_deref() != e["overColor"].as_str() { bad(format!("colour {col:?}")); }
            if m.reset != e["reset"].as_str().unwrap() { bad(format!("reset {}", m.reset)); }
            let es = e["segs"].as_array().unwrap();
            if es.len() != m.segs.len() || m.segs.iter().zip(es).any(|(s, x)| !near(s.fill, x["fill"].as_f64().unwrap()) || !near(s.over, x["over"].as_f64().unwrap())) {
                bad(format!("segs {:?}", m.segs));
            }
            let s = pace_sentence(
                i["name"].as_str().unwrap(),
                &m,
                &Age { now, updated_at: i["updatedAgoMs"].as_i64().map(|a| now - a), stale: i["stale"].as_bool().unwrap_or(false), error: i["error"].as_str(), span: None },
            );
            if s != e["sentence"].as_str().unwrap() { bad(format!("sentence {s}")); }
        }
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }

    #[test]
    fn the_rules_in_plain_numbers() {
        let now = 1_797_249_600_000;
        // The server sends ISO: it reads as the same ms.
        assert_eq!(to_ms(&serde_json::json!("2026-12-17T22:19:12.000Z")), Some(1_797_545_952_000));
        let m = pace(PaceIn { used: 70.0, resets_at: to_ms(&serde_json::json!("2026-12-17T22:19:12Z")), window_ms: WEEK_MS, segments: 7, now });
        assert!(m.known && round_half_up(m.gone.unwrap()) == 51 && m.word == "19 ahead" && m.reset == "3d 10h");
        let w = |u: f64| pace(PaceIn { used: u, resets_at: Some(now + WEEK_MS / 2), window_ms: WEEK_MS, segments: 7, now });
        assert_eq!(w(50.0).over_mix, None);
        assert_eq!(mix_hex(JUST_AHEAD, BAD, w(100.0).over_mix.unwrap()), "#d0736c");
        assert_eq!(mix_hex(JUST_AHEAD, BAD, w(50.01).over_mix.unwrap()), "#f59e0b");
        assert_eq!(reset_text(42 * 60_000), "42m");
        assert_eq!(reset_text(4 * 3_600_000 + 12 * 60_000), "4h 12m");
        assert_eq!(reset_text(3 * 86_400_000 + 10 * 3_600_000 + 59 * 60_000), "3d 10h");
        assert_eq!(reset_text(30_000), "<1m");
        assert_eq!(reset_text(0), "");
        assert!(!pace(PaceIn { used: f64::NAN, resets_at: to_ms(&serde_json::json!("not a time")), window_ms: WEEK_MS, segments: 7, now }).known);
    }

    #[test]
    fn the_pair_title_and_label() {
        let now = 1_797_249_600_000;
        let five = pace(PaceIn { used: 3.0, resets_at: Some(now + (0.84 * FIVE_HOURS_MS as f64) as i64), window_ms: FIVE_HOURS_MS, segments: 5, now });
        let week = pace(PaceIn { used: 70.0, resets_at: Some(now + (0.49 * WEEK_MS as f64) as i64), window_ms: WEEK_MS, segments: 7, now });
        let last = Age { now, updated_at: Some(now - 120_000), ..Age::default() };
        let (t, l) = meters_words(&Side { label: "5 hours", model: Some(&five) }, &Side { label: "Week", model: Some(&week) }, None, &last);
        assert_eq!(t, "5 hours: 3% used, 16% of the window gone, 13 points under pace. Resets in 4h 12m\nWeek: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h. Updated 2 minutes ago");
        assert_eq!(l, "Usage: 5 hours 3%, 13 under pace, week 70%, 19 ahead of pace");
        let (t, l) = meters_words(&Side { label: "5 hours", model: None }, &Side { label: "Week", model: Some(&week) }, None, &last);
        assert_eq!(t.split('\n').next().unwrap(), "5 hours: not known yet");
        assert_eq!(l, "Usage: 5 hours unknown, week 70%, 19 ahead of pace");
        let stale = Age { stale: true, error: Some("429"), ..last };
        let (t, _) = meters_words(&Side { label: "5 hours", model: Some(&five) }, &Side { label: "Week", model: None }, None, &stale);
        assert_eq!(t.split('\n').nth(1).unwrap(), "Week: not known yet. Updated 2 minutes ago. Last known: the live refresh failed, status 429");
        let (t, l) = meters_words(&Side { label: "5 hours", model: None }, &Side { label: "Week", model: None }, Some(Some("the server has no Claude sign-in")), &last);
        assert_eq!((t.as_str(), l.as_str()), ("Usage unavailable: the server has no Claude sign-in", "Usage unavailable: the server has no Claude sign-in"));
        assert_eq!(meters_words(&Side { label: "5 hours", model: None }, &Side { label: "Week", model: None }, Some(None), &last).0, "Usage unavailable");
    }

    #[test]
    fn plain_reasons() {
        assert_eq!(plain_reason(Some("Not signed in to Claude (no OAuth token found)")), "not signed in to Claude");
        assert_eq!(plain_reason(Some("429")), "status 429");
        assert_eq!(plain_reason(Some("Rate limited (try (again) later) — slow down.")), "rate limited, slow down");
        assert_eq!(plain_reason(Some("OAuth refresh failed")), "OAuth refresh failed");
        assert_eq!(plain_reason(Some("Claude is busy.")), "Claude is busy");
        assert_eq!(plain_reason(None), "");
    }
}
