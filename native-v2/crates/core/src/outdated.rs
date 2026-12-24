//! This client is too old for the server (src/client-version.js): any
//! answer of 426 with `error: "client_too_old"` is the server's refusal,
//! `{ client: { kind, flavor, version }, minimum, server }`. The first one is
//! kept and the shell told once (a hook it sets), whatever thread saw it:
//! the window is covered by "Update required" from then on.

use serde_json::Value;
use std::sync::Mutex;

static SEEN: Mutex<Option<Value>> = Mutex::new(None);
#[allow(clippy::type_complexity)]
static HOOK: Mutex<Option<Box<dyn Fn() + Send>>> = Mutex::new(None);

/// Whether an answer is the server's refusal of this client.
pub fn is_refusal(status: u16, body: &Value) -> bool {
    status == 426 && body.get("error").and_then(|e| e.as_str()) == Some("client_too_old")
}

/// An answer was the refusal: kept (the first), and the shell told.
pub fn seen(body: &Value) {
    {
        let mut g = SEEN.lock().unwrap_or_else(|e| e.into_inner());
        if g.is_some() { return; }
        *g = Some(body.clone());
    }
    if let Some(f) = HOOK.lock().unwrap_or_else(|e| e.into_inner()).as_ref() { f(); }
}

/// The refusal, once one came.
pub fn get() -> Option<Value> { SEEN.lock().unwrap_or_else(|e| e.into_inner()).clone() }

/// What the shell runs when the first refusal comes (from any thread).
pub fn on_seen(f: impl Fn() + Send + 'static) { *HOOK.lock().unwrap_or_else(|e| e.into_inner()) = Some(Box::new(f)); }

/// (have, needs): the client's version as the server read it, else ours;
/// the oldest the server takes.
pub fn versions(body: &Value, ours: &str) -> (String, String) {
    let have = body.pointer("/client/version").and_then(|v| v.as_str()).filter(|v| !v.is_empty()).unwrap_or(ours).to_string();
    let needs = body.get("minimum").and_then(|v| v.as_str()).unwrap_or("").to_string();
    (have, needs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_refusal_and_its_versions() {
        let b = json!({ "ok": false, "error": "client_too_old", "client": { "kind": "desktop", "flavor": "", "version": "1.21.10" }, "minimum": "1.23.0", "server": "1.24.0" });
        assert!(is_refusal(426, &b));
        assert!(!is_refusal(400, &b));
        assert!(!is_refusal(426, &json!({ "error": "other" })));
        assert_eq!(versions(&b, "0.1.0"), ("1.21.10".into(), "1.23.0".into()));
        // A client the server could not name: its own version.
        assert_eq!(versions(&json!({ "client": { "version": "" }, "minimum": "1.23.0" }), "0.1.0"), ("0.1.0".into(), "1.23.0".into()));
    }
}
