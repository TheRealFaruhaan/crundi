//! What the Schedule tab goes by and `core::sched_words` does not say: a new
//! schedule and a new condition, the choices of its selects, the zone and a
//! called one's address (`crundi-schedule.js`).

use super::draft::ss;
use serde_json::{json, Value};

pub const MODELS: [&str; 5] = ["opus", "sonnet", "haiku", "fable", "mythos"];
pub const EFFORTS: [&str; 5] = ["low", "medium", "high", "xhigh", "max"];
/// A condition's comparison, and its words before the number.
pub const OPS: [(&str, &str); 3] = [("below", "is below"), ("above", "is above"), ("equal", "is")];
/// The row of days, Monday first (Sunday is 0).
pub const WEEK: [i64; 7] = [1, 2, 3, 4, 5, 6, 0];
pub const WEEK_WORDS: [&str; 7] = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
/// The board's columns and their names.
const COLUMNS: [(&str, &str); 4] = [("backlog", "Backlog"), ("todo", "To do"), ("in_progress", "In progress"), ("done", "Done")];

/// A new schedule (`defaults`).
pub fn default_schedule(project: &str) -> Value {
    json!({
        "id": Value::Null, "name": "", "project": project, "enabled": true,
        "action": { "kind": "agent", "agent": "claude", "mode": "normal", "model": "", "effort": "", "session": "new", "sessionId": "", "prompt": "", "command": "", "cwd": "", "serviceKey": "", "op": "start" },
        "when": { "mode": "recurring", "time": "09:00", "date": "", "days": [0, 1, 2, 3, 4, 5, 6] },
        "conditions": [],
        "webhook": { "auth": "key", "signatureHeader": "x-crundi-signature", "timestampHeader": "", "idempotency": "" },
    })
}

/// A schedule's `when`, or one made of the condition of the older form
/// (`whenOf`): every day at that time.
pub fn when_of(s: &Value) -> Value {
    let w = &s["when"];
    if !ss(w, "time").is_empty() || w["mode"] == "webhook" { return w.clone(); }
    let at = s["conditions"].as_array().into_iter().flatten().find(|c| c["type"] == "time").map(|c| ss(c, "at")).unwrap_or_default();
    if at.is_empty() { w.clone() } else { json!({ "mode": "recurring", "days": [0, 1, 2, 3, 4, 5, 6], "time": at }) }
}

/// Its conditions, less the older form's time.
pub fn conditions(s: &Value) -> Vec<Value> {
    s["conditions"].as_array().map(|a| a.iter().filter(|c| c["type"] != "time").cloned().collect()).unwrap_or_default()
}

/// A new condition, by the menu's names.
pub fn new_cond(kind: &str, first_status: &str) -> Value {
    match kind {
        "usage" => json!({ "type": "usage", "metric": "5h", "op": "below", "value": 50 }),
        "usage-week" => json!({ "type": "usage", "metric": "week", "op": "below", "value": 50 }),
        "terminals" => json!({ "type": "terminals", "op": "below", "value": 1 }),
        _ => json!({ "type": "kanban", "taskId": "", "todoId": "", "status": first_status }),
    }
}

/// A condition's name.
pub fn cond_name(c: &Value) -> String {
    match ss(c, "type").as_str() {
        "usage" => if c["metric"] == "week" { "Weekly usage".into() } else { "5h usage".into() },
        "terminals" => "Open terminals".into(),
        "kanban" => "Card".into(),
        // One this client does not know: by its own name.
        t => t.into(),
    }
}

/// A column's name (the status itself when unknown).
pub fn label(st: &str) -> String { COLUMNS.iter().find(|(k, _)| *k == st).map_or(st, |(_, l)| l).to_string() }

/// The board's columns (the four known ones while it is not there).
pub fn statuses(board: Option<&Value>) -> Vec<String> {
    let own: Vec<String> = board.and_then(|b| b["statuses"].as_array()).into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect();
    if own.is_empty() { COLUMNS.iter().map(|(k, _)| k.to_string()).collect() } else { own }
}

/// What a select says for a value its list does not have (a deleted service,
/// card, project): it stays as it is until another is picked.
pub const GONE: &str = "No longer there";

/// A select's rows: each its value, its words and whether it can't be
/// picked; and the one it is on.
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Choice { pub ids: Vec<String>, pub words: Vec<String>, pub off: Vec<bool>, pub on: usize }

impl Choice {
    fn put(&mut self, id: &str, words: &str, off: bool) { self.ids.push(id.into()); self.words.push(words.into()); self.off.push(off); }

    /// One row, for a list that is not there: it only says so.
    pub fn only(value: &str, words: &str) -> Self { let mut c = Choice::default(); c.put(value, words, true); c }

    /// `none`: the row of no value ("Pick a card"), and whether it is only
    /// words. A `value` the list does not have is a row of its own, `gone`.
    pub fn of(none: Option<(&str, bool)>, list: impl IntoIterator<Item = (String, String)>, value: &str, gone: &str) -> Self {
        let mut c = Choice::default();
        if let Some((words, off)) = none { c.put("", words, off); }
        let list: Vec<_> = list.into_iter().collect();
        if !value.is_empty() && !list.iter().any(|l| l.0 == value) { c.put(value, gone, false); }
        for (id, words) in &list { c.put(id, words, false); }
        c.on = c.ids.iter().position(|i| i == value).unwrap_or(0);
        c
    }
}

/// A called schedule's address: `?key=` unless it is signed.
pub fn hook_url(base: &str, s: &Value) -> String {
    let w = &s["webhook"];
    let (b, id, key) = (base.trim_end_matches('/'), ss(s, "id"), ss(w, "key"));
    if id.is_empty() || key.is_empty() { return String::new(); }
    if w["auth"] == "signature" { format!("{b}/api/schedule-hook/{id}") } else { format!("{b}/api/schedule-hook/{id}?key={key}") }
}

/// The local IANA zone ("Europe/London"), as the web sends
/// Intl.DateTimeFormat().resolvedOptions().timeZone; "" when unknown (the
/// server then reads the time on its own clock, as for an older browser).
pub fn local_tz() -> String {
    let ok = |z: &str| !z.is_empty() && z.len() <= 64 && z.chars().all(|c| c.is_ascii_alphanumeric() || "_+-/".contains(c));
    if let Ok(z) = std::env::var("TZ") {
        let z = z.trim_start_matches(':').to_string();
        if ok(&z) && z.contains('/') { return z; }
    }
    if let Ok(z) = std::fs::read_to_string("/etc/timezone") {
        let z = z.trim();
        if ok(z) { return z.to_string(); }
    }
    if let Ok(p) = std::fs::read_link("/etc/localtime") {
        let p = p.to_string_lossy().to_string();
        if let Some(i) = p.find("zoneinfo/") {
            let z = &p[i + 9..];
            if ok(z) { return z.to_string(); }
        }
    }
    // (Windows has none of the files: its own name for the zone, turned into the IANA one.)
    iana_time_zone::get_timezone().ok().filter(|z| ok(z)).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::{hook_url, label, new_cond, statuses, when_of, Choice, GONE};
    use serde_json::{json, Value};

    #[test]
    fn the_older_form() {
        let old = json!({ "conditions": [{ "type": "time", "at": "07:30" }] });
        assert_eq!(crundi_core::sched_words::when_words(&chrono::Utc, &when_of(&old), 0), "Every day at 07:30");
        assert_eq!(when_of(&json!({})), Value::Null);
        // Its own time wins, and a called one has none.
        let own = json!({ "mode": "once", "time": "10:00" });
        assert_eq!(when_of(&json!({ "when": own, "conditions": [{ "type": "time", "at": "07:30" }] })), own);
        assert_eq!(when_of(&json!({ "when": { "mode": "webhook" }, "conditions": [{ "type": "time", "at": "07:30" }] }))["mode"], "webhook");
    }

    #[test]
    fn what_is_gone_is_a_row_of_its_own() {
        let list = || [("k".to_string(), "web".to_string())];
        assert_eq!(Choice::of(None, list(), "k", GONE), Choice { ids: vec!["k".into()], words: vec!["web".into()], off: vec![false], on: 0 });
        let c = Choice::of(Some(("Pick a card", true)), list(), "old", GONE);
        assert_eq!((c.words, c.off, c.on), (vec!["Pick a card".to_string(), GONE.into(), "web".into()], vec![true, false, false], 1));
        let c = Choice::of(Some(("Pick a card", true)), list(), "", GONE);
        assert_eq!((c.words.len(), c.on), (2, 0));
    }

    #[test]
    fn board_statuses() {
        assert_eq!(statuses(None), vec!["backlog", "todo", "in_progress", "done"]);
        assert_eq!(statuses(Some(&json!({ "statuses": ["a", "b"] }))), vec!["a", "b"]);
        assert_eq!((label("in_progress"), label("qa")), ("In progress".into(), "qa".into()));
        assert_eq!(new_cond("kanban", "a")["status"], "a");
    }

    #[test]
    fn hook_urls() {
        let s = |auth: &str| json!({ "id": "abc", "webhook": { "auth": auth, "key": "K" } });
        assert_eq!(hook_url("https://h/", &s("key")), "https://h/api/schedule-hook/abc?key=K");
        assert_eq!(hook_url("https://h", &s("signature")), "https://h/api/schedule-hook/abc");
        assert_eq!(hook_url("https://h", &json!({ "id": null, "webhook": {} })), "");
    }
}
