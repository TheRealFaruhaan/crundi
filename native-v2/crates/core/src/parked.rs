//! Ports CrundiDS.parkedModel and its agoWords (app/vendor/crundi-ds.js, "Parked card"; redesign-4.md 1.2, O2, O5),
//! held by scripts/fixtures/parked-card.json, the cases the web and Android pass.
//!
//! A parked pane's card from its row of the state broadcast (or GET /api/panes/<id>): its kind, why and when it was
//! closed, what Resume does, its gauge, whether it is long (by size only), the note, the primary action and the
//! actions in their order, whether it can be peeked, and the peek strip's words. `resume.rs` keeps today's card
//! words for its callers; this is the redesign's card. `now` and the time zone are arguments.

use chrono::{Datelike, TimeZone};
use serde_json::Value;

use crate::gauge::{GaugeIn, HEAVY_TOKENS};

const MS_MIN: i64 = 60_000;
const MS_HOUR: i64 = 3_600_000;
const MS_DAY: i64 = 86_400_000;

pub const LEAD: &str = "A long conversation";
pub const NOTE_CHAT: &str = ". Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small.";
pub const NOTE_TERM: &str = ". Resuming reloads all of it on every turn.";

/// The card's actions.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Act {
    Resume,
    Compact,
    New,
}

impl Act {
    /// The fixture's and the server's name (the create call's mode).
    pub fn key(self) -> &'static str {
        match self {
            Act::Resume => "resume",
            Act::Compact => "compact",
            Act::New => "new",
        }
    }
    pub fn label(self) -> &'static str {
        match self {
            Act::Resume => "Resume",
            Act::Compact => "Compact and resume",
            Act::New => "New session",
        }
    }
    /// The pressed button's words while it runs.
    pub fn busy(self) -> &'static str {
        match self {
            Act::Resume => "Resuming…",
            Act::Compact => "Compacting…",
            Act::New => "Starting…",
        }
    }
}

/// What kind of pane it was.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Chat,
    Terminal,
    Shell,
}

impl Kind {
    pub fn key(self) -> &'static str {
        match self {
            Kind::Chat => "chat",
            Kind::Terminal => "terminal",
            Kind::Shell => "shell",
        }
    }
}

/// The card's model.
#[derive(Clone, Debug, PartialEq)]
pub struct Parked {
    pub kind: Kind,
    pub why: String,
    pub when: String,
    pub what: String,
    pub gauge: Option<GaugeIn>,
    /// Long by its size (O2): the note shows and a chat's primary is Compact and resume.
    pub long: bool,
    pub lead: String,
    pub note: String,
    pub primary: Act,
    pub actions: Vec<Act>,
    pub peek: bool,
    pub strip: String,
}

/// Why it was closed: "Closed while idle", "Closed", else "Closed when Crundi restarted".
pub fn why(reason: &str) -> &'static str {
    match reason {
        "idle" => "Closed while idle",
        "manual" => "Closed",
        _ => "Closed when Crundi restarted",
    }
}

fn plural(k: i64, one: &str) -> String {
    format!("{k} {one}{}", if k == 1 { "" } else { "s" })
}

/// When: "just now", "5 minutes ago", "3 hours ago" (under a day), then by local days "yesterday", "3 days ago"
/// up to 6, else "14 Dec" ("14 Dec 2025" another year); "" when not known (0).
pub fn ago_words<Tz: TimeZone>(tz: &Tz, at: i64, now: i64) -> String {
    if at == 0 {
        return String::new();
    }
    let ms = now - at;
    if ms < MS_MIN {
        return "just now".into();
    }
    if ms < MS_HOUR {
        return format!("{} ago", plural(ms / MS_MIN, "minute"));
    }
    if ms < MS_DAY {
        return format!("{} ago", plural(ms / MS_HOUR, "hour"));
    }
    let (Some(a), Some(n)) = (tz.timestamp_millis_opt(at).earliest(), tz.timestamp_millis_opt(now).earliest()) else { return String::new() };
    let days = n.date_naive().signed_duration_since(a.date_naive()).num_days();
    if days <= 1 {
        return "yesterday".into();
    }
    if days < 7 {
        return format!("{days} days ago");
    }
    let m = crate::days::MONTHS[a.month0() as usize];
    if a.year() != n.year() { format!("{} {m} {}", a.day(), a.year()) } else { format!("{} {m}", a.day()) }
}

fn truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) | Some(Value::Bool(false)) => false,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0 && !f.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        _ => true,
    }
}

/// The card for a parked row; its `parkedAt` ms since 1970 or ISO (0: unknown).
pub fn model<Tz: TimeZone>(row: &Value, now: i64, tz: &Tz) -> Parked {
    let s = |k: &str| row.get(k).and_then(|v| v.as_str()).unwrap_or("");
    let kind = if s("paneKind") == "ui" { Kind::Chat } else if truthy(row.get("shellOnly")) { Kind::Shell } else { Kind::Terminal };
    let conv = kind != Kind::Shell && truthy(row.get("hasSession"));
    let at = row.get("parkedAt").and_then(crate::pace::to_ms).unwrap_or(0);
    let what = match (kind, conv) {
        (Kind::Chat, true) => "Resume picks up this conversation",
        (Kind::Chat, false) => "Resume starts a new conversation",
        (Kind::Shell, _) => "Resume opens a new shell in the same folder",
        (Kind::Terminal, true) => "Resume picks up this conversation in the terminal",
        (Kind::Terminal, false) => "Resume starts a new Claude session",
    };
    let g = row.get("gauge").filter(|g| g.is_object());
    let tokens_of = |v: Option<&Value>| v.and_then(|t| t.as_f64()).filter(|f| f.is_finite());
    let gauge = match (conv, g) {
        (true, Some(g)) if tokens_of(g.get("tokens")).is_some() => {
            let r = |k: &str| crate::pace::round_half_up(tokens_of(g.get(k)).unwrap_or(0.0)).max(0) as f64;
            Some(GaugeIn { tokens: r("tokens"), window: r("window"), compact_at: r("compactAt"), model_name: g.get("modelName").and_then(|v| v.as_str()).unwrap_or("").into() })
        }
        _ => match tokens_of(row.get("tokens")) {
            Some(t) if conv && t > 0.0 => Some(GaugeIn { tokens: crate::pace::round_half_up(t) as f64, ..GaugeIn::default() }),
            _ => None,
        },
    };
    let long = conv
        && match row.get("long") {
            Some(l) if l.is_object() => truthy(l.get("tokens")),
            _ => match row.get("heavy") {
                Some(h) => truthy(Some(h)),
                None => gauge.as_ref().is_some_and(|g| g.tokens > HEAVY_TOKENS as f64),
            },
        };
    let (actions, peek, primary) = match (conv, kind) {
        (true, Kind::Chat) => (vec![Act::Resume, Act::Compact, Act::New], true, if long { Act::Compact } else { Act::Resume }),
        (true, _) => (vec![Act::Resume, Act::New], false, Act::Resume),
        _ => (vec![Act::Resume], false, Act::Resume),
    };
    let why = why(s("reason")).to_string();
    let when = ago_words(tz, at, now);
    let strip = if when.is_empty() { why.clone() } else { format!("{why} \u{b7} {when}") };
    Parked {
        kind,
        why,
        when,
        what: what.into(),
        gauge,
        long,
        lead: if long { LEAD.into() } else { String::new() },
        note: if !long { String::new() } else if kind == Kind::Chat { NOTE_CHAT.into() } else { NOTE_TERM.into() },
        primary,
        actions,
        peek,
        strip,
    }
}

/// The why's tooltip, which carries the when too: "Closed while idle, 3 hours ago".
pub fn why_title(p: &Parked) -> String {
    if p.when.is_empty() { p.why.clone() } else { format!("{}, {}", p.why, p.when) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{json, local, zones};

    #[test]
    fn parked_card_fixture() {
        let f = json("parked-card.json");
        for tz in zones() {
            let now = local(&tz, f["now"].as_str().unwrap());
            let mut wrong = Vec::new();
            for c in f["cases"].as_array().unwrap() {
                let mut row = c["row"].clone();
                if let Some(t) = row["parkedAt"].as_str().map(String::from) {
                    row["parkedAt"] = serde_json::json!(local(&tz, &t));
                }
                let m = model(&row, now, &tz);
                let o = &c["out"];
                let gauge = m.gauge.as_ref().map(|g| serde_json::json!({ "tokens": g.tokens as i64, "window": g.window as i64, "compactAt": g.compact_at as i64, "modelName": g.model_name }));
                let got = serde_json::json!({
                    "kind": m.kind.key(), "why": m.why, "when": m.when, "what": m.what, "gauge": gauge,
                    "long": if m.long { "tokens" } else { "" }, "lead": m.lead, "note": m.note, "primary": m.primary.key(),
                    "actions": m.actions.iter().map(|a| a.key()).collect::<Vec<_>>(), "peek": m.peek, "strip": m.strip,
                });
                if &got != o {
                    wrong.push(format!("{}: {got}", c["name"]));
                }
            }
            assert!(wrong.is_empty(), "{tz}: {}", wrong.join("\n"));
        }
    }

    #[test]
    fn words() {
        let utc = chrono::Utc;
        let m = model(&serde_json::json!({ "paneKind": "ui", "hasSession": true, "reason": "idle", "parkedAt": 1000, "tokens": 5 }), 1000 + 3 * MS_HOUR, &utc);
        assert_eq!(why_title(&m), "Closed while idle, 3 hours ago");
        assert_eq!((Act::Compact.label(), Act::Compact.busy()), ("Compact and resume", "Compacting…"));
        assert_eq!(ago_words(&utc, 0, 5), "");
    }
}
