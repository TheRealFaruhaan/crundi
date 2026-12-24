//! Reading the server's answers, and the words of the factories' lists that
//! need nothing but them (the web's app/vendor/crundi-factories.js). Pure.

use serde_json::Value;

pub fn s(v: &Value, k: &str) -> String {
    match v.get(k) {
        Some(Value::String(x)) => x.clone(),
        Some(Value::Null) | None => String::new(),
        Some(o) => o.to_string(),
    }
}
pub fn n(v: &Value, k: &str) -> f64 { v.get(k).and_then(|x| x.as_f64()).unwrap_or(0.0) }
pub fn b(v: &Value, k: &str) -> bool { v.get(k).map(truthy).unwrap_or(false) }
pub fn arr<'a>(v: &'a Value, k: &str) -> &'a [Value] { v.get(k).and_then(|x| x.as_array()).map(|a| a.as_slice()).unwrap_or(&[]) }
pub fn truthy(v: &Value) -> bool {
    match v { Value::Null => false, Value::Bool(b) => *b, Value::String(x) => !x.is_empty(), Value::Number(n) => n.as_f64() != Some(0.0), _ => true }
}

/// An ISO date as milliseconds since 1970 (None when it does not parse).
pub fn iso_ms(iso: &str) -> Option<f64> {
    chrono::DateTime::parse_from_rfc3339(iso.trim()).ok().map(|d| d.timestamp_millis() as f64)
}
pub fn now_ms() -> f64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as f64).unwrap_or(0.0) }
/// The first line, at most n characters ("…" when cut).
pub fn first(s: &str, n: usize) -> String {
    let t = s.split('\n').next().unwrap_or("");
    if t.chars().count() > n { t.chars().take(n - 1).collect::<String>() + "…" } else { t.to_string() }
}
/// A wait's time left (WaitCard's left()).
pub fn left(iso: &str, now: f64) -> String {
    let ms = iso_ms(iso).map(|t| t - now).unwrap_or(-1.0);
    if ms <= 0.0 { return "any moment".into(); }
    let m = (ms / 60000.0).floor() as i64;
    if m >= 60 { format!("{} h {} min", m / 60, m % 60) } else if m >= 1 { format!("{m} min") } else { format!("{} s", (ms / 1000.0).ceil() as i64) }
}

// ─── The badge ───

/// factoryNeedsYou() (webapp-html.js): the badge counts these.
pub fn needs_you(r: &Value) -> bool {
    let st = s(r, "status");
    st == "crashed" || st == "finishing" || st == "waiting" || !s(r, "waitingOn").is_empty()
}
pub fn badge(runs: &[Value]) -> String { let n = runs.iter().filter(|r| needs_you(r)).count(); if n == 0 { String::new() } else { n.to_string() } }

// ─── Triggers ───

pub const DAYS: [&str; 7] = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
pub const COLUMNS: [(&str, &str); 4] = [("backlog", "Backlog"), ("todo", "To do"), ("in_progress", "In progress"), ("done", "Done")];
fn column_label(k: &str) -> String { COLUMNS.iter().find(|c| c.0 == k).map(|c| c.1.to_string()).unwrap_or_else(|| k.to_string()) }

pub fn trigger_when(t: &Value) -> String {
    let kind = s(t, "kind");
    let w = if kind == "schedule" {
        let sc = &t["schedule"];
        let days: Vec<i64> = arr(sc, "days").iter().filter_map(|d| d.as_i64()).collect();
        format!("At {}{}", s(sc, "at"), if !days.is_empty() && days.len() < 7 { format!(" on {}", days.iter().map(|d| DAYS.get(*d as usize).copied().unwrap_or("")).collect::<Vec<_>>().join(", ")) } else { " every day".into() })
    } else if kind == "kanban" { format!("When a card enters {}", column_label(&s(&t["kanban"], "status"))) } else { "When its webhook is called".into() };
    let nc = s(t, "needsCards");
    match COLUMNS.iter().find(|c| c.0 == nc) { Some(c) => format!("{w}, if {} has a card", c.1), None => w }
}

// ─── The leftovers ───

pub fn cleanup_title(it: &Value) -> String {
    match s(it, "kind").as_str() { "kept-branch" => format!("Kept branch {}", s(it, "branch")), "orphan" => "Unknown worktree folder".into(), _ => format!("Worktree of a {} run", s(it, "status")) }
}
pub fn cleanup_meta(it: &Value) -> String {
    let (f, p) = (s(it, "factoryName"), s(it, "path"));
    format!("{}{}{}", s(it, "project"), if f.is_empty() { String::new() } else { format!(" · {f}") }, if p.is_empty() { String::new() } else { format!(" · {p}") })
}
/// crundi-factories.js size(): "0", "512 B", "1.2 MB".
pub fn fx_size(bytes: f64) -> String {
    if bytes <= 0.0 { return "0".into(); }
    let u = ["B", "KB", "MB", "GB"];
    let i = ((bytes.ln() / 1024f64.ln()).floor() as usize).min(3);
    let v = bytes / 1024f64.powi(i as i32);
    if i == 0 { format!("{v:.0} {}", u[i]) } else { format!("{v:.1} {}", u[i]) }
}
pub fn cleanup_size(it: &Value) -> String {
    if s(it, "kind") == "kept-branch" { "-".into() } else { format!("{}{}", fx_size(n(it, "bytes")), if b(it, "sizeCapped") { "+" } else { "" }) }
}
pub fn cleanup_age(it: &Value) -> String { format!("{}d", (n(it, "ageMs") / 86400000.0).floor() as i64) }

// ─── The library, the start form ───

pub fn export_name(name: &str) -> String {
    let base = if name.is_empty() { "factory" } else { name };
    let mut out = String::new();
    let mut dash = false;
    for c in base.chars() {
        if c.is_ascii_alphanumeric() || c == '-' { out.push(c.to_ascii_lowercase()); dash = false; } else if !dash { out.push('-'); dash = true; }
    }
    format!("{out}.factory.json")
}
pub fn missing_skills_text(list: &[String]) -> String {
    let one = list.len() == 1;
    format!("This factory names skill{} the project does not have: {}. You can install {} in Settings, under Skills, or start without.", if one { "" } else { "s" }, list.iter().map(|x| format!("/{x}")).collect::<Vec<_>>().join(", "), if one { "it" } else { "them" })
}
pub fn pin_sub(pass: bool) -> String {
    format!("This factory may use this secret. Its {} is kept in memory for this run only, so the team does not stop to ask; the value is never shown. Skip to be asked when it is first used.", if pass { "passphrase" } else { "PIN" })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_badge_counts_what_needs_the_person() {
        let runs = [json!({ "status": "running", "waitingOn": "ask" }), json!({ "status": "running", "waitingOn": "" }), json!({ "status": "crashed" }), json!({ "status": "finished" })];
        assert_eq!((badge(&runs).as_str(), badge(&[]).as_str()), ("2", ""));
    }

    #[test]
    fn words() {
        assert_eq!((first("abc\ndef", 160).as_str(), first("abcdef", 4).as_str()), ("abc", "abc…"));
        assert_eq!((fx_size(0.0).as_str(), fx_size(2048.0).as_str()), ("0", "2.0 KB"));
        assert_eq!(export_name("My Team!"), "my-team-.factory.json");
        assert_eq!(cleanup_title(&json!({ "kind": "kept-branch", "branch": "x" })), "Kept branch x");
    }

    #[test]
    fn triggers() {
        let t = json!({ "kind": "schedule", "schedule": { "at": "09:00", "days": [1, 3] }, "needsCards": "todo" });
        assert_eq!(trigger_when(&t), "At 09:00 on Mon, Wed, if To do has a card");
        assert_eq!(trigger_when(&json!({ "kind": "kanban", "kanban": { "status": "in_progress" } })), "When a card enters In progress");
        assert_eq!(trigger_when(&json!({ "kind": "webhook" })), "When its webhook is called");
        assert_eq!(trigger_when(&json!({ "kind": "schedule", "schedule": { "at": "07:30", "days": [] } })), "At 07:30 every day");
    }
}
