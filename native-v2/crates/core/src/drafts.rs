//! Drafts (2.8, specs/attachments-drafts.md): what each chat's message box
//! keeps when it isn't sent, as the web's (claude-chat.js writeDraft /
//! readDraft / saveDraft): the chat's own draft and a copy per project, so a
//! draft outlives its chat (a closed chat, a server restart). The project's
//! copy belongs to one open chat at a time (a claim, in memory only).
//! Pure: the app keeps one per server and writes it to the saved settings
//! (src/store.rs Saved.drafts).

use serde_json::{json, Map, Value};
use std::collections::HashMap;

/// 30 days, in ms: older drafts are dropped.
pub const TTL_MS: u64 = 30 * 24 * 3600 * 1000;

#[derive(Default, Debug, Clone)]
pub struct Drafts {
    /// "chat:<id>" and "project:<alias>" → (text, when written, ms).
    entries: HashMap<String, (String, Option<u64>)>,
    /// Project alias → the chat that owns its copy.
    claims: HashMap<String, String>,
    /// "ans:<chat>:<entry>" → a question card's picks (2.13: the web's
    /// crundi_chat_ans_<chat>_<entry>, `{v: picks[], t}`), apart from the
    /// text drafts and their claims.
    answers: HashMap<String, (Value, Option<u64>)>,
    /// The question on show of a card of several ("ans:<chat>:<entry>" →
    /// its index; the web's `at`), kept with its picks.
    answer_at: HashMap<String, usize>,
    /// Chats whose view is a parked chat's: their draft is their own alone
    /// (the web's chatDrafts().parked, F65), in memory only.
    parked: std::collections::HashSet<String>,
    /// Chats that took the project's copy at restore (given back when parked).
    adopted: std::collections::HashSet<String>,
}

impl Drafts {
    /// From the saved settings: {"chat:<id>": {v, t}, …}; a bare string is
    /// read as a draft with no time (never pruned), as the web reads one.
    pub fn from_saved(v: &Value) -> Drafts {
        let mut d = Drafts::default();
        if let Some(o) = v.as_object() {
            for (k, e) in o {
                if k.starts_with("ans:") {
                    let v = e.get("v").cloned().unwrap_or(Value::Null);
                    if v.as_array().is_some_and(|a| !a.is_empty()) {
                        d.answers.insert(k.clone(), (v, e.get("t").and_then(|x| x.as_u64())));
                        if let Some(at) = e.get("at").and_then(|x| x.as_u64()).filter(|a| *a > 0) { d.answer_at.insert(k.clone(), at as usize); }
                    }
                    continue;
                }
                let (text, t) = match e {
                    Value::String(s) => (s.clone(), None),
                    o => (o.get("v").and_then(|x| x.as_str()).unwrap_or("").to_string(), o.get("t").and_then(|x| x.as_u64())),
                };
                if !text.is_empty() { d.entries.insert(k.clone(), (text, t)); }
            }
        }
        d
    }

    pub fn to_saved(&self) -> Value {
        let mut o = Map::new();
        for (k, (v, t)) in &self.entries {
            o.insert(k.clone(), match t { Some(t) => json!({ "v": v, "t": t }), None => json!({ "v": v }) });
        }
        for (k, (v, t)) in &self.answers {
            let mut e = match t { Some(t) => json!({ "v": v, "t": t }), None => json!({ "v": v }) };
            if let Some(at) = self.answer_at.get(k).filter(|a| **a > 0) { e["at"] = json!(at); }
            o.insert(k.clone(), e);
        }
        Value::Object(o)
    }

    /// A chat's own draft.
    pub fn own(&self, chat: &str) -> Option<&str> {
        self.entries.get(&format!("chat:{chat}")).map(|e| e.0.as_str())
    }

    pub fn project(&self, alias: &str) -> Option<&str> {
        self.entries.get(&format!("project:{alias}")).map(|e| e.0.as_str())
    }

    #[cfg(test)]
    pub fn owner(&self, alias: &str) -> Option<&str> {
        self.claims.get(alias).map(String::as_str)
    }

    fn put(&mut self, key: String, text: &str, now: u64) {
        if text.is_empty() { self.entries.remove(&key); } else { self.entries.insert(key, (text.to_string(), Some(now))); }
    }

    /// The box changed (typing, a path put in, a send, a refused send): its
    /// text is the chat's draft; the project's copy follows unless another
    /// chat owns it. Empty removes.
    pub fn save(&mut self, chat: &str, alias: &str, text: &str, now: u64) {
        self.put(format!("chat:{chat}"), text, now);
        if alias.is_empty() || self.parked.contains(chat) { return; }
        match self.claims.get(alias).map(String::as_str) {
            Some(owner) if owner != chat => {}
            owned => {
                if !text.is_empty() {
                    self.put(format!("project:{alias}"), text, now);
                    self.claims.insert(alias.to_string(), chat.to_string());
                } else if owned == Some(chat) {
                    self.entries.remove(&format!("project:{alias}"));
                    self.claims.remove(alias);
                }
            }
        }
    }

    /// A chat's composer is built: its own draft, else the project's copy if
    /// no open chat owns it. Found, this chat claims the copy and it is saved
    /// again (under this chat, with a new time).
    pub fn restore(&mut self, chat: &str, alias: &str, now: u64) -> Option<String> {
        self.prune(now);
        let own = self.own(chat).map(str::to_string);
        let from_project = own.is_none();
        let text = own.or_else(|| {
            if alias.is_empty() || self.parked.contains(chat) || self.claims.get(alias).is_some_and(|o| o != chat) { return None; }
            self.project(alias).map(str::to_string)
        })?;
        if from_project { self.adopted.insert(chat.to_string()); }
        if !alias.is_empty() { self.claims.insert(alias.to_string(), chat.to_string()); }
        self.save(chat, alias, &text, now);
        Some(text)
    }

    /// The view turned out to be a parked chat's (redesign-8-2.md 9.1,
    /// `draftParked`): from now on nothing it holds or types goes under the
    /// project. A project draft it adopted at restore is given back (the box
    /// is emptied: ""); a copy it left there while live goes. Answers the
    /// box's text from now on.
    pub fn parked(&mut self, chat: &str, alias: &str, text: &str) -> String {
        self.parked.insert(chat.to_string());
        let claimed = self.claims.get(alias).is_some_and(|o| o == chat);
        if claimed { self.claims.remove(alias); }
        if self.adopted.remove(chat) {
            self.entries.remove(&format!("chat:{chat}"));
            return String::new();
        }
        if claimed && self.project(alias) == Some(text) { self.entries.remove(&format!("project:{alias}")); }
        text.to_string()
    }

    /// A parked chat came back live under the same id: its draft follows the project again.
    pub fn unparked(&mut self, chat: &str) { self.parked.remove(chat); }

    /// A chat's held lines (2.9), kept with the drafts so a quit (or a kill)
    /// doesn't lose them; empty removes.
    pub fn set_held(&mut self, chat: &str, text: &str, now: u64) {
        self.put(format!("held:{chat}"), text, now);
    }

    /// Held lines saved by an earlier run, taken (once).
    pub fn take_held(&mut self, chat: &str) -> Option<String> {
        self.entries.remove(&format!("held:{chat}")).map(|e| e.0)
    }

    /// A chat's composer went (closed, another project): its claim is let go;
    /// nothing is removed.
    pub fn release(&mut self, chat: &str, alias: &str) {
        if self.claims.get(alias).is_some_and(|o| o == chat) { self.claims.remove(alias); }
    }

    /// Drop drafts older than 30 days (those with no time stay).
    pub fn prune(&mut self, now: u64) {
        self.entries.retain(|_, (_, t)| t.is_none_or(|t| now.saturating_sub(t) <= TTL_MS));
        self.answers.retain(|_, (_, t)| t.is_none_or(|t| now.saturating_sub(t) <= TTL_MS));
        let answers = &self.answers;
        self.answer_at.retain(|k, _| answers.contains_key(k));
    }

    /// A question card's saved picks (2.13).
    pub fn answer(&self, chat: &str, entry: &str) -> Option<&Value> {
        self.answers.get(&format!("ans:{chat}:{entry}")).map(|e| &e.0)
    }

    /// A question card's picks changed: kept with the time; None removes
    /// (nothing picked, or answered).
    pub fn set_answer(&mut self, chat: &str, entry: &str, picks: Option<Value>, now: u64) {
        let k = format!("ans:{chat}:{entry}");
        match picks { Some(v) => { self.answers.insert(k, (v, Some(now))); } None => { self.answers.remove(&k); self.answer_at.remove(&k); } }
    }

    /// The question on show of a card of several (0: the first).
    pub fn answer_at(&self, chat: &str, entry: &str) -> usize {
        self.answer_at.get(&format!("ans:{chat}:{entry}")).copied().unwrap_or(0)
    }

    /// The card's picks and the question on show, together.
    pub fn set_answer_at(&mut self, chat: &str, entry: &str, picks: Option<Value>, at: usize, now: u64) {
        let has = picks.is_some();
        self.set_answer(chat, entry, picks, now);
        let k = format!("ans:{chat}:{entry}");
        if has && at > 0 { self.answer_at.insert(k, at); } else { self.answer_at.remove(&k); }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const DAY: u64 = 24 * 3600 * 1000;

    #[test]
    fn drafts_as_the_web() {
        let mut d = Drafts::default();
        // Typing: own and project copy, claimed.
        d.save("a", "demo", "hello", 1);
        assert_eq!((d.own("a"), d.project("demo"), d.owner("demo")), (Some("hello"), Some("hello"), Some("a")));
        // Another chat types: its own only (a owns the copy).
        d.save("b", "demo", "other", 2);
        assert_eq!((d.own("b"), d.project("demo")), (Some("other"), Some("hello")));
        // Sent: own and the owned copy removed, the claim let go.
        d.save("a", "demo", "", 3);
        assert_eq!((d.own("a"), d.project("demo"), d.owner("demo")), (None, None, None));
        // Closing keeps everything but the claim.
        d.save("c", "demo", "keep me", 4);
        d.release("c", "demo");
        assert_eq!((d.own("c"), d.project("demo"), d.owner("demo")), (Some("keep me"), Some("keep me"), None));
        // A new chat adopts the unclaimed copy and claims it.
        assert_eq!(d.restore("n", "demo", 5).as_deref(), Some("keep me"));
        assert_eq!((d.own("n"), d.owner("demo")), (Some("keep me"), Some("n")));
        // Its own wins over the copy; a claimed copy isn't taken by another.
        assert_eq!(d.restore("b", "demo", 6).as_deref(), Some("other"));
        assert_eq!(d.owner("demo"), Some("b"));
        assert_eq!(d.restore("z", "demo", 7), None);
    }

    #[test]
    fn saved_and_pruned() {
        let now = 100 * DAY;
        let d0 = Drafts::from_saved(&json!({ "chat:old": { "v": "x", "t": now - 31 * DAY }, "chat:new": { "v": "y", "t": now - 29 * DAY }, "chat:bare": "z", "chat:empty": { "v": "" } }));
        let mut d = d0.clone();
        d.prune(now);
        assert_eq!((d.own("old"), d.own("new"), d.own("bare"), d.own("empty")), (None, Some("y"), Some("z"), None));
        let back = Drafts::from_saved(&d.to_saved());
        assert_eq!((back.own("new"), back.own("bare")), (Some("y"), Some("z")));
    }

    #[test]
    fn answers_kept_apart() {
        let now = 100 * DAY;
        let mut d = Drafts::default();
        d.set_answer("c", "e1", Some(json!([{ "chosen": ["A"] }])), now - 31 * DAY);
        d.set_answer("c", "e2", Some(json!([{ "other": "x" }])), now);
        let mut back = Drafts::from_saved(&d.to_saved());
        assert_eq!(back.own("c"), None);
        assert_eq!(back.answer("c", "e2"), Some(&json!([{ "other": "x" }])));
        back.prune(now);
        assert_eq!(back.answer("c", "e1"), None);
        let mut at = Drafts::default();
        at.set_answer_at("c", "e3", Some(json!([{ "chosen": ["A"] }, {}])), 1, now);
        let at = Drafts::from_saved(&at.to_saved());
        assert_eq!((at.answer_at("c", "e3"), at.answer_at("c", "e2")), (1, 0));
        back.set_answer("c", "e2", None, now);
        assert_eq!(back.answer("c", "e2"), None);
    }

    #[test]
    fn held_lines_kept() {
        let mut d = Drafts::default();
        d.set_held("a", "x\ny", 1);
        let back = Drafts::from_saved(&d.to_saved());
        let mut back = back;
        assert_eq!(back.take_held("a").as_deref(), Some("x\ny"));
        assert_eq!(back.take_held("a"), None);
        d.set_held("a", "", 2);
        assert_eq!(d.take_held("a"), None);
    }

    #[test]
    fn a_parked_chats_draft_is_its_own() {
        let mut d = Drafts::default();
        // A stranded project draft adopted by a view that turns out parked: given back, untouched.
        d.save("old", "p", "for the next chat", 1);
        d.release("old", "p");
        assert_eq!(d.restore("c1", "p", 2).as_deref(), Some("for the next chat"));
        assert_eq!(d.parked("c1", "p", "for the next chat"), "");
        assert_eq!(d.own("c1"), None);
        assert_eq!(d.project("p"), Some("for the next chat"));
        assert_eq!(d.owner("p"), None);
        // What it types now stays its own.
        d.save("c1", "p", "mine", 3);
        assert_eq!((d.own("c1"), d.project("p")), (Some("mine"), Some("for the next chat")));
        // A chat that left its own copy under the project while live: the copy goes.
        let mut e = Drafts::default();
        e.save("c2", "q", "typed live", 1);
        assert_eq!(e.restore("c2", "q", 2).as_deref(), Some("typed live"));
        assert_eq!(e.parked("c2", "q", "typed live"), "typed live");
        assert_eq!((e.own("c2"), e.project("q")), (Some("typed live"), None));
        e.unparked("c2");
        e.save("c2", "q", "live again", 3);
        assert_eq!(e.project("q"), Some("live again"));
    }
}
