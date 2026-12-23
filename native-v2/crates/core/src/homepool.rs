//! Ports the homepool request card's model (app/vendor/crundi-chat-homepool.js: homepoolTitle, homepoolUntil,
//! homepoolAnswered, draftOf, capValid and decide's body; redesign-3.md 3.14), held by
//! scripts/fixtures/homepool-card.json, the cases the web and Android pass. `now` and the time zone are arguments.

use chrono::{Datelike, TimeZone, Timelike};
use serde_json::{Value, json};

/// The expiry choices: key, words, length (0: never).
pub const EXPIRY: [(&str, &str, i64); 5] = [("1h", "1 hour", 3_600_000), ("1d", "1 day", 86_400_000), ("7d", "7 days", 7 * 86_400_000), ("30d", "30 days", 30 * 86_400_000), ("never", "Never", 0)];
const DAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

fn s<'a>(v: &'a Value, k: &str) -> &'a str {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("")
}

/// The card's title by the request's kind.
pub fn title(req: &Value) -> String {
    match s(req, "kind") {
        "software" => format!("This chat asks for a software key \u{201c}{}\u{201d}", if s(req, "name").is_empty() { "software" } else { s(req, "name") }),
        "project" => "This chat asks for access for its whole project".into(),
        "browser" => "This chat asks to browse through the PC browser\u{2019}s homepool tabs".into(),
        _ => "This chat asks for access".into(),
    }
}

/// Until when, local: the time on the same day, the weekday and time within six days after it, else the day and
/// month with the time, or the day, month and year when the year is not now's.
pub fn until<Tz: TimeZone>(tz: &Tz, at: i64, now: i64) -> String {
    let (Some(a), Some(n)) = (tz.timestamp_millis_opt(at).earliest(), tz.timestamp_millis_opt(now).earliest()) else { return String::new() };
    let hm = format!("{:02}:{:02}", a.hour(), a.minute());
    let days = a.date_naive().signed_duration_since(n.date_naive()).num_days();
    let mon = crate::days::MONTHS[a.month0() as usize];
    if days == 0 {
        hm
    } else if (1..=6).contains(&days) {
        format!("{} {hm}", DAYS[a.weekday().num_days_from_sunday() as usize])
    } else if a.year() != n.year() {
        format!("{} {mon} {}", a.day(), a.year())
    } else {
        format!("{} {mon} {hm}", a.day())
    }
}

/// Networks by name ("Home Wi-Fi, Standalone homepool and office"); an id the entry does not name stays its id.
pub fn names(ids: &[String], choices: &Value) -> String {
    let list: Vec<String> = ids
        .iter()
        .map(|id| {
            choices
                .as_array()
                .and_then(|c| c.iter().find(|n| s(n, "id") == id))
                .map(|n| s(n, "name"))
                .filter(|n| !n.is_empty())
                .unwrap_or(id)
                .to_string()
        })
        .collect();
    match list.len() {
        0 => String::new(),
        1 => list[0].clone(),
        k => format!("{} and {}", list[..k - 1].join(", "), list[k - 1]),
    }
}

fn str_list(v: Option<&Value>) -> Vec<String> {
    v.and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default()
}

/// The answered line: "Homepool access approved, through Home Wi-Fi, until Fri 14:00", then where it was answered
/// when not here (" in Settings", " in Things waiting on you"); "" while it waits. `expiresAt` ms or ISO.
pub fn answered<Tz: TimeZone>(entry: &Value, now: i64, tz: &Tz) -> String {
    let d = entry.get("decided").cloned().unwrap_or(Value::Null);
    let place = match s(&d, "by") {
        "settings" => " in Settings",
        "approvals" => " in Things waiting on you",
        _ => "",
    };
    match s(entry, "status") {
        "refused" => return format!("Homepool request refused{place}"),
        "approved" => {}
        _ => return String::new(),
    }
    let req = entry.get("req").cloned().unwrap_or(Value::Null);
    if s(&req, "kind") == "browser" {
        return format!("Homepool browsing approved{place}");
    }
    let k = d.get("key").cloned().unwrap_or(Value::Null);
    let head = if s(&req, "kind") == "software" {
        format!("Homepool key \u{201c}{}\u{201d} approved", if s(&req, "name").is_empty() { "software" } else { s(&req, "name") })
    } else {
        "Homepool access approved".to_string()
    };
    let mut line = head.clone();
    let through = names(&str_list(k.get("networks")), entry.get("networks").unwrap_or(&Value::Null));
    if !through.is_empty() {
        line += &format!(", through {through}");
    }
    if let Some(at) = k.get("expiresAt").and_then(crate::pace::to_ms).filter(|t| *t != 0) {
        line += &format!(", until {}", until(tz, at, now));
    }
    format!("{line}{}{place}", if !place.is_empty() && line != head { "," } else { "" })
}

/// What the owner sets on a card that waits, before Approve.
#[derive(Clone, Debug, PartialEq)]
pub struct Draft {
    pub networks: Vec<String>,
    /// An EXPIRY key.
    pub expiry: String,
    /// The daily cap's text, MB.
    pub cap: String,
    pub fallback: bool,
    /// The browser kind's "This chat" or "The whole project": chat | project.
    pub scope: String,
}

impl Draft {
    /// The card's first draft: the networks asked for that are offered, else the server when offered, else the first.
    pub fn of(entry: &Value) -> Self {
        let choices: Vec<String> = entry.get("networks").and_then(|n| n.as_array()).map(|a| a.iter().map(|n| s(n, "id").to_string()).collect()).unwrap_or_default();
        let asked: Vec<String> = str_list(entry.get("req").and_then(|r| r.get("networks"))).into_iter().filter(|n| choices.contains(n)).collect();
        let networks = if !asked.is_empty() {
            asked
        } else if choices.iter().any(|c| c == "server") {
            vec!["server".into()]
        } else {
            choices.into_iter().take(1).collect()
        };
        Draft { networks, expiry: "never".into(), cap: String::new(), fallback: false, scope: "chat".into() }
    }

    /// A network pressed: on, or off.
    pub fn toggle(&mut self, id: &str) {
        if let Some(i) = self.networks.iter().position(|n| n == id) {
            self.networks.remove(i);
        } else {
            self.networks.push(id.into());
        }
    }

    /// Why Approve is held back, or None: "Pick at least one network", "The daily cap is a number of megabytes".
    pub fn why_not(&self, browser: bool) -> Option<&'static str> {
        if browser {
            None
        } else if self.networks.is_empty() {
            Some("Pick at least one network")
        } else if !cap_valid(&self.cap) {
            Some("The daily cap is a number of megabytes")
        } else {
            None
        }
    }

    /// The expiry pill's words: "Never", "In 7 days".
    pub fn expiry_words(&self) -> String {
        let e = EXPIRY.iter().find(|x| x.0 == self.expiry).unwrap_or(&EXPIRY[EXPIRY.len() - 1]);
        if e.0 == "never" { "Never".into() } else { format!("In {}", e.1) }
    }

    /// `POST /api/homepool`'s body for Approve or Refuse of request `id`, at `now`.
    pub fn decide_body(&self, id: &str, approve: bool, browser: bool, now: i64) -> Value {
        let changes = if approve && browser {
            json!({ "scope": self.scope })
        } else if approve {
            let exp = EXPIRY.iter().find(|x| x.0 == self.expiry).map(|x| x.2).unwrap_or(0);
            json!({
                "networks": self.networks,
                "expiresAt": if exp > 0 { json!(now + exp) } else { Value::Null },
                "dailyCapMb": self.cap.trim().parse::<i64>().unwrap_or(0),
                "fallbackToServer": self.fallback,
            })
        } else {
            json!({})
        };
        json!({ "action": "request-decide", "id": id, "approve": approve, "changes": changes, "by": "chat" })
    }
}

/// A daily cap is up to seven digits, or nothing.
pub fn cap_valid(v: &str) -> bool {
    let t = v.trim();
    t.len() <= 7 && t.chars().all(|c| c.is_ascii_digit())
}

/// The server's answer to Approve or Refuse as the card's error: 403 and 404/405 have their own words.
pub fn decide_error(status: u16, body: Option<&Value>) -> Option<String> {
    match status {
        403 => Some("Only the owner can answer this".into()),
        404 | 405 => Some("This server does not support it".into()),
        _ => match body {
            None => Some("The server answered in a way this page does not understand".into()),
            Some(b) if b.get("ok").and_then(|o| o.as_bool()) == Some(true) => None,
            Some(b) => Some(b.get("error").and_then(|e| e.as_str()).filter(|e| !e.is_empty()).unwrap_or("That could not be applied").into()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{json as fixture, local, zones};

    /// A fixture's local times ("YYYY-MM-DD HH:MM" strings) in an entry, made ms.
    fn localise<Tz: TimeZone>(v: &mut Value, tz: &Tz) {
        match v {
            Value::Object(m) => {
                for (k, x) in m.iter_mut() {
                    if k == "expiresAt" {
                        if let Some(t) = x.as_str().map(String::from) {
                            *x = json!(local(tz, &t));
                        }
                    } else {
                        localise(x, tz);
                    }
                }
            }
            Value::Array(a) => a.iter_mut().for_each(|x| localise(x, tz)),
            _ => {}
        }
    }

    #[test]
    fn homepool_card_fixture() {
        let f = fixture("homepool-card.json");
        for c in f["titles"].as_array().unwrap() {
            assert_eq!(title(&c["req"]), c["title"].as_str().unwrap());
        }
        for tz in zones() {
            for c in f["until"].as_array().unwrap() {
                let got = until(&tz, local(&tz, c["at"].as_str().unwrap()), local(&tz, c["now"].as_str().unwrap()));
                assert_eq!(got, c["words"].as_str().unwrap(), "{tz} {}", c["name"]);
            }
            for c in f["answered"].as_array().unwrap() {
                let mut e = c["entry"].clone();
                localise(&mut e, &tz);
                let got = answered(&e, local(&tz, c["now"].as_str().unwrap()), &tz);
                assert_eq!(got, c["line"].as_str().unwrap(), "{tz} {}", c["name"]);
            }
        }
    }

    #[test]
    fn the_draft() {
        let e = json!({ "requestId": "r1", "req": { "kind": "chat", "networks": ["home", "gone"] }, "networks": [{ "id": "server" }, { "id": "home" }] });
        let mut d = Draft::of(&e);
        assert_eq!(d.networks, ["home"]);
        assert_eq!(Draft::of(&json!({ "networks": [{ "id": "home" }, { "id": "server" }] })).networks, ["server"]);
        assert_eq!(Draft::of(&json!({ "networks": [{ "id": "home" }, { "id": "pool" }] })).networks, ["home"]);
        assert!(Draft::of(&json!({})).networks.is_empty());
        d.toggle("home");
        assert_eq!(d.why_not(false), Some("Pick at least one network"));
        assert_eq!(d.why_not(true), None);
        d.toggle("server");
        d.cap = "12a".into();
        assert_eq!(d.why_not(false), Some("The daily cap is a number of megabytes"));
        d.cap = " 50 ".into();
        assert_eq!(d.why_not(false), None);
        assert!(cap_valid("") && cap_valid("1234567") && !cap_valid("12345678"));
        assert_eq!(d.expiry_words(), "Never");
        d.expiry = "7d".into();
        assert_eq!(d.expiry_words(), "In 7 days");
        let b = d.decide_body("r1", true, false, 1000);
        assert_eq!(b, json!({ "action": "request-decide", "id": "r1", "approve": true, "changes": { "networks": ["server"], "expiresAt": 1000 + 7 * 86_400_000_i64, "dailyCapMb": 50, "fallbackToServer": false }, "by": "chat" }));
        assert_eq!(d.decide_body("r1", true, true, 0)["changes"], json!({ "scope": "chat" }));
        assert_eq!(d.decide_body("r1", false, false, 0)["changes"], json!({}));
        assert_eq!(decide_error(403, None).as_deref(), Some("Only the owner can answer this"));
        assert_eq!(decide_error(200, Some(&json!({ "ok": true }))), None);
        assert_eq!(decide_error(200, Some(&json!({ "ok": false }))).as_deref(), Some("That could not be applied"));
    }
}
