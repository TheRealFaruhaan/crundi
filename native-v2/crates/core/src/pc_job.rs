//! A command a chat runs on one of the owner's PCs (worker_run; entry kind
//! `worker-job`), as the web's workerJobNode words it (claude-chat.js, 3.2.2;
//! redesign-8-2.md 8.3): the state's word and dot, the meta line (branch or
//! source, files sent, how long, files back), the output's tail and where
//! the files back were saved. Pure; the chat draws it (chat/src/log/pc_job.rs).

use serde_json::Value;

fn s<'a>(v: &'a Value, k: &str) -> &'a str { v.get(k).and_then(|x| x.as_str()).unwrap_or("") }
fn b(v: &Value, k: &str) -> bool { v.get(k).and_then(|x| x.as_bool()).unwrap_or(false) }
fn n(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(|x| x.as_f64()) }

/// A number as JavaScript writes it (2, 2.5, -1).
fn num(v: Option<&Value>) -> String {
    match v {
        Some(Value::Number(x)) => match x.as_i64() { Some(i) => i.to_string(), None => x.as_f64().map(|f| f.to_string()).unwrap_or_default() },
        Some(Value::String(t)) => t.clone(),
        Some(Value::Null) | None => "undefined".into(),
        Some(o) => o.to_string(),
    }
}

pub fn running(e: &Value) -> bool { b(e, "running") }

/// The PC's name ("a PC" when the entry has none).
pub fn pc(e: &Value) -> String { let w = s(e, "worker"); if w.is_empty() { "a PC".into() } else { w.into() } }

/// The state's word: running, its phase or state ("starting"), or "PC away";
/// ended, "failed (exit 2)" or the state ("done", "lost", "cancelled").
pub fn word(e: &Value) -> String {
    let state = s(e, "state");
    if running(e) {
        if b(e, "offline") { return "PC away".into(); }
        let p = s(e, "phase");
        return if !p.is_empty() { p.into() } else if !state.is_empty() { state.into() } else { "starting".into() };
    }
    if state == "failed" { format!("failed (exit {})", num(e.get("exitCode"))) } else { state.into() }
}

/// The dot's tone and whether it is live: running ok and live; the PC away
/// warn; failed, lost, an error or refused bad; done ok; else idle.
pub fn dot(e: &Value) -> (&'static str, bool) {
    let st = s(e, "state");
    if running(e) { return if b(e, "offline") { ("warn", false) } else { ("ok", true) }; }
    if ["failed", "lost", "error", "refused"].contains(&st) { ("bad", false) } else if st == "done" { ("ok", false) } else { ("idle", false) }
}

/// How long it ran: "42 s", "2 min 11 s" (None before it is known).
pub fn duration(e: &Value) -> Option<String> {
    let secs = (n(e, "durationMs")? / 1000.0).round() as i64;
    Some(if secs < 60 { format!("{secs} s") } else { format!("{} min {} s", secs / 60, secs % 60) })
}

/// The meta line: the branch (and short commit) or the source, the files
/// sent, how long, the files back with their size, " · " between.
pub fn meta(e: &Value) -> String {
    let mut m: Vec<String> = vec![];
    let br = s(e, "branch");
    if !br.is_empty() {
        let c = s(e, "commit");
        m.push(if c.is_empty() { br.to_string() } else { format!("{br} {}", &c[..c.len().min(7)]) });
    } else if !s(e, "source").is_empty() {
        m.push(s(e, "source").into());
    }
    if let Some(c) = e.get("copy").filter(|c| c.is_object()) { m.push(format!("{} of {} files sent", num(c.get("sent")), num(c.get("files")))); }
    if let Some(d) = duration(e) { m.push(d); }
    if let Some(a) = e.get("artifacts") {
        let count = n(a, "count").unwrap_or(0.0) as i64;
        if count > 0 {
            let mb = (n(a, "bytes").unwrap_or(0.0) / 104_857.6).round() / 10.0;
            m.push(format!("{count} file{} back ({} MB)", if count == 1 { "" } else { "s" }, num(Some(&serde_json::json!(mb)))));
        }
    }
    m.join(" \u{b7} ")
}

/// The output's tail, or what stands in: "Waiting for output…" while it
/// runs, "(no output)" after.
pub fn tail(e: &Value) -> String {
    let t = s(e, "tail");
    if !t.is_empty() { t.into() } else if running(e) { "Waiting for output\u{2026}".into() } else { "(no output)".into() }
}

/// Where the files back were saved on the server (None: none came back).
pub fn saved_at(e: &Value) -> Option<String> {
    let a = e.get("artifacts")?;
    (n(a, "count").unwrap_or(0.0) > 0.0 && !s(a, "path").is_empty()).then(|| s(a, "path").to_string())
}

/// Cancel is offered while it runs and the entry names its job.
pub fn can_cancel(e: &Value) -> bool { running(e) && !s(e, "job").is_empty() }

/// The one line that stands for the card (a copy, a search): where, what, and how it stands.
pub fn line(e: &Value) -> String {
    let cmd = s(e, "command");
    if cmd.is_empty() { format!("On {} \u{b7} {}", pc(e), word(e)) } else { format!("On {}: {cmd} \u{b7} {}", pc(e), word(e)) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn words_and_dots() {
        let run = json!({ "running": true, "state": "running", "phase": "copying" });
        assert_eq!((word(&run), dot(&run)), ("copying".into(), ("ok", true)));
        assert_eq!(word(&json!({ "running": true })), "starting");
        let away = json!({ "running": true, "offline": true, "state": "running" });
        assert_eq!((word(&away), dot(&away)), ("PC away".into(), ("warn", false)));
        let failed = json!({ "running": false, "state": "failed", "exitCode": 2 });
        assert_eq!((word(&failed), dot(&failed)), ("failed (exit 2)".into(), ("bad", false)));
        assert_eq!(dot(&json!({ "state": "lost" })), ("bad", false));
        assert_eq!(dot(&json!({ "state": "done" })), ("ok", false));
        assert_eq!(dot(&json!({ "state": "cancelled" })), ("idle", false));
    }

    #[test]
    fn meta_line() {
        let e = json!({ "branch": "crundi/night-market", "commit": "9c2e417ab0", "copy": { "sent": 12, "files": 40 }, "durationMs": 131000, "artifacts": { "count": 3, "bytes": 4.6e6, "path": "dist-studio" } });
        assert_eq!(meta(&e), "crundi/night-market 9c2e417 \u{b7} 12 of 40 files sent \u{b7} 2 min 11 s \u{b7} 3 files back (4.4 MB)");
        assert_eq!(meta(&json!({ "source": "~/lantern", "durationMs": 4200 })), "~/lantern \u{b7} 4 s");
        assert_eq!(meta(&json!({ "artifacts": { "count": 1, "bytes": 1048576 } })), "1 file back (1 MB)");
        assert_eq!(saved_at(&e).as_deref(), Some("dist-studio"));
        assert_eq!(saved_at(&json!({ "artifacts": { "count": 0, "path": "x" } })), None);
    }

    #[test]
    fn tail_and_cancel() {
        assert_eq!(tail(&json!({ "running": true })), "Waiting for output\u{2026}");
        assert_eq!(tail(&json!({ "running": false })), "(no output)");
        assert!(can_cancel(&json!({ "running": true, "job": "j1" })));
        assert!(!can_cancel(&json!({ "running": false, "job": "j1" })));
        assert_eq!(line(&json!({ "worker": "pc", "command": "make", "state": "failed", "exitCode": 2 })), "On pc: make \u{b7} failed (exit 2)");
    }
}
