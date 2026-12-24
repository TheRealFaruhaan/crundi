//! The Secrets tab's pure rules (`crundi-secrets.js`, `crundi-secret-lock.js`):
//! a secret as the server lists it, how old it is, what a new lock must be,
//! what an edit asks and sends, whose fault a refusal is.

use chrono::{DateTime, Datelike, NaiveDate, TimeZone, Utc};
use serde_json::{json, Value};

pub const RULE: &str = "At least 8 characters, and not only digits";
pub const NOT_SAME: &str = "The two do not match.";
pub use crate::services::kit::TOO_OLD as UNSUPPORTED;

/// The search is there from this many secrets on.
pub const SEARCH_FROM: usize = 8;

fn st(v: &Value, k: &str) -> String { v.get(k).and_then(Value::as_str).unwrap_or("").to_string() }

/// What a secret is locked with: a passphrase, or an old secret's 6-digit PIN.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Lock { #[default] Pass, Pin }

impl Lock {
    pub fn of(v: &str) -> Lock { if v == "passphrase" { Lock::Pass } else { Lock::Pin } }
    /// As the server and `crundi_core` say it.
    pub fn key(self) -> &'static str { match self { Lock::Pass => "passphrase", Lock::Pin => "pin" } }
    pub fn word(self) -> &'static str { match self { Lock::Pass => "passphrase", Lock::Pin => "PIN" } }
    /// Its field's label.
    pub fn label(self) -> &'static str { match self { Lock::Pass => "Passphrase", Lock::Pin => "6-digit PIN" } }
    /// Enough to send? Else what is asked for.
    pub fn check(self, typed: &str) -> Result<(), &'static str> {
        if crundi_core::secrets::lock_ok(self.key(), typed) { return Ok(()); }
        Err(match self { Lock::Pass => "Enter the passphrase", Lock::Pin => "Enter a 6-digit PIN" })
    }
}

/// A secret as the server lists it: never its value.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Secret { pub id: String, pub name: String, pub desc: String, pub lock: Lock, pub old: bool, pub made: Option<i64> }

impl Secret {
    pub fn of(v: &Value) -> Secret {
        let made = match v.get("createdAt") { Some(Value::Number(n)) => n.as_i64(), Some(Value::String(t)) => DateTime::parse_from_rfc3339(t).ok().map(|d| d.timestamp_millis()), _ => None };
        Secret { id: st(v, "id"), name: st(v, "name"), desc: st(v, "description"), lock: Lock::of(&st(v, "lock")), old: v.get("needsUpgrade").and_then(Value::as_bool).unwrap_or(false), made }
    }
    /// An old lock's tag, and what it says of it.
    pub fn tag(&self) -> Option<(&'static str, &'static str)> {
        self.old.then_some(match self.lock {
            Lock::Pass => ("Old lock", "Sealed with an older, weaker lock. Edit it to seal it again."),
            Lock::Pin => ("Old PIN", "Locked with an old 6-digit PIN. Edit it to set a passphrase."),
        })
    }
    /// Is it one the search looks for (`q` in small letters)?
    pub fn meets(&self, q: &str) -> bool { q.is_empty() || format!("{} {}", self.name, self.desc).to_lowercase().contains(q) }
}

/// "today", "yesterday", "5 days ago", then the day: true for as long as the day lasts.
pub fn age<Z: TimeZone>(tz: &Z, at: Option<i64>, now: i64) -> String {
    let day = |ms: i64| DateTime::<Utc>::from_timestamp_millis(ms).map(|d| d.with_timezone(tz).date_naive());
    let (Some(a), Some(n)) = (at.and_then(day), day(now)) else { return String::new() };
    match (n - a).num_days() {
        ..=0 => "today".into(),
        1 => "yesterday".into(),
        d @ 2..30 => format!("{d} days ago"),
        _ => date(a, n),
    }
}

/// "Tue 24 Nov", or "24 Nov 2025" when not of this year (`CrundiDS.dayLabel`).
fn date(a: NaiveDate, now: NaiveDate) -> String { a.format(if a.year() == now.year() { "%a %-d %b" } else { "%-d %b %Y" }).to_string() }

/// A new lock: 8 characters or more, and not only digits (the server's rule).
pub fn passphrase_ok(t: &str) -> bool { t.chars().count() >= 8 && t.chars().any(|c| !c.is_ascii_digit()) }

/// What an edit holds, beside what was there.
#[derive(Clone, Copy)]
pub struct Edit<'a> { pub was: &'a Secret, pub name: &'a str, pub desc: &'a str, pub value: &'a str, pub relock: bool, pub new: &'a str, pub lock: &'a str }

#[derive(Debug, PartialEq)]
pub enum Send { Nothing, Post(Value), Ask(&'static str) }

impl Edit<'_> {
    /// Its lock is asked for only when the value or the lock changes.
    pub fn needs_lock(&self) -> bool { self.relock || !self.value.is_empty() }
    /// What Save sends: the name and the description alone need no lock.
    pub fn send(&self) -> Send {
        let (name, meta) = (self.name.trim(), self.name.trim() != self.was.name || self.desc != self.was.desc);
        if !self.needs_lock() {
            return if meta { Send::Post(json!({ "action": "updateMeta", "id": self.was.id, "name": name, "description": self.desc })) } else { Send::Nothing };
        }
        if let Err(ask) = self.was.lock.check(self.lock) { return Send::Ask(ask); }
        let mut b = json!({ "action": "edit", "id": self.was.id, "pin": self.lock });
        if meta { b["name"] = json!(name); b["description"] = json!(self.desc); }
        if self.relock { b["newPin"] = json!(self.new); }
        if !self.value.is_empty() { b["value"] = json!(self.value); }
        Send::Post(b)
    }
}

/// Is an edit's refusal about the lock it has now?
pub fn of_the_lock(why: &str) -> bool {
    let l = why.to_lowercase();
    l.contains("incorrect") || l.contains("pin must") || l.ends_with("passphrase")
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::FixedOffset;

    #[::core::prelude::v1::test]
    fn a_new_passphrase() {
        for no in ["", "abc", "1234567", "12345678"] { assert!(!passphrase_ok(no), "{no}"); }
        for ok in ["1234567a", "ééééééé1", "open sesame"] { assert!(passphrase_ok(ok), "{ok}"); }
    }

    #[::core::prelude::v1::test]
    fn a_lock_as_it_is_typed() {
        assert_eq!((Lock::of("passphrase"), Lock::of("pin"), Lock::of("")), (Lock::Pass, Lock::Pin, Lock::Pin));
        assert_eq!((Lock::Pass.check(""), Lock::Pass.check(" ")), (Err("Enter the passphrase"), Ok(())));
        assert_eq!((Lock::Pin.check("12345"), Lock::Pin.check("123456")), (Err("Enter a 6-digit PIN"), Ok(())));
    }

    #[::core::prelude::v1::test]
    fn a_row() {
        let x = Secret::of(&json!({ "id": "1", "name": "STRIPE_KEY", "description": "Test mode", "lock": "pin", "needsUpgrade": true, "createdAt": "2026-11-24T10:00:00Z" }));
        assert_eq!((x.lock, x.tag().unwrap().0, x.made), (Lock::Pin, "Old PIN", Some(1_795_514_400_000)));
        assert_eq!(Secret { lock: Lock::Pass, ..x.clone() }.tag().unwrap().0, "Old lock");
        assert_eq!(Secret { old: false, ..x.clone() }.tag(), None);
        assert!(x.meets("") && x.meets("stripe") && x.meets("test m") && !x.meets("aws"));
    }

    #[::core::prelude::v1::test]
    fn how_old() {
        let tz = FixedOffset::east_opt(5 * 3600).unwrap();
        let at = |t: &str| Some(DateTime::parse_from_rfc3339(t).unwrap().timestamp_millis());
        let now = at("2026-12-24T00:30:00+05:00").unwrap();
        for (t, says) in [("2026-12-24T00:01:00+05:00", "today"), ("2026-12-25T09:00:00+05:00", "today"), ("2026-12-23T23:59:00+05:00", "yesterday"), ("2026-12-19T08:00:00+05:00", "5 days ago"),
            ("2026-11-25T08:00:00+05:00", "29 days ago"), ("2026-11-24T08:00:00+05:00", "Tue 24 Nov"), ("2025-11-04T08:00:00+05:00", "4 Nov 2025")] {
            assert_eq!(age(&tz, at(t), now), says, "{t}");
        }
        assert_eq!(age(&tz, None, now), "");
    }

    #[::core::prelude::v1::test]
    fn what_an_edit_asks() {
        let was = Secret { id: "x".into(), name: "A".into(), desc: "d".into(), ..Default::default() };
        let e = Edit { was: &was, name: "A", desc: "d", value: "", relock: false, new: "", lock: "" };
        assert_eq!((e.needs_lock(), e.send()), (false, Send::Nothing));
        // The name or the description alone: no lock.
        assert_eq!(Edit { name: " B ", ..e }.send(), Send::Post(json!({ "action": "updateMeta", "id": "x", "name": "B", "description": "d" })));
        // The value, or the lock: the one it has now.
        let v = Edit { value: "v2", ..e };
        assert_eq!((v.needs_lock(), v.send()), (true, Send::Ask("Enter the passphrase")));
        assert_eq!(Edit { lock: "pass", ..v }.send(), Send::Post(json!({ "action": "edit", "id": "x", "pin": "pass", "value": "v2" })));
        assert_eq!(Edit { relock: true, new: "brand new one", lock: "pass", desc: "e", ..e }.send(), Send::Post(json!({ "action": "edit", "id": "x", "pin": "pass", "newPin": "brand new one", "name": "A", "description": "e" })));
        let was = Secret { lock: Lock::Pin, ..was.clone() };
        assert_eq!(Edit { was: &was, value: "v", lock: "12345", ..e }.send(), Send::Ask("Enter a 6-digit PIN"));
    }

    #[::core::prelude::v1::test]
    fn whose_fault_a_refusal_is() {
        for lock in ["Incorrect passphrase", "Incorrect PIN", "PIN must be 6 digits", "Enter the passphrase"] { assert!(of_the_lock(lock), "{lock}"); }
        assert!(!of_the_lock("That name is taken"));
    }
}
