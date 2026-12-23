//! Ports CrundiDS.uploadError (app/vendor/crundi-ds.js, "An upload that failed"; redesign-3.md 3.3.6, U3), held by
//! scripts/fixtures/upload-error.json, the cases the web and Android pass.
//!
//! "Could not upload Screenshot.jpg: <why>", the reason said once. In order: no project; no connection; 5xx; 413;
//! 401 or 403; else the server's own words, their first sentence without its full stop, any "Could not upload …:",
//! "Upload failed:" or "Error:" they start with taken off.

use serde_json::Value;

const NO_CONNECTION: [&str; 10] = [
    "failed to fetch", "networkerror", "network error", "network request failed", "load failed",
    "err_internet_disconnected", "err_network", "offline", "timed out", "timeout",
];

/// The first sentence: white space made one, up to the first . ! or ? that ends a word, its full stops gone.
pub fn first_sentence(s: &str) -> String {
    let s = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let b: Vec<char> = s.chars().collect();
    let mut cut = b.len();
    for (i, c) in b.iter().enumerate() {
        if matches!(c, '.' | '!' | '?') && b.get(i + 1).is_none_or(|n| n.is_whitespace()) {
            cut = i + 1;
            break;
        }
    }
    b[..cut].iter().collect::<String>().trim_end_matches('.').trim().to_string()
}

/// One leading "could not upload …:", "upload failed:" / "upload failed" or "error:" (any case) and the white
/// space round it; None when there is none.
fn strip_lead(s: &str) -> Option<String> {
    let t = s.trim_start();
    let low = t.to_lowercase();
    let rest = if low.starts_with("could not upload") {
        let i = t.find(':')?;
        &t[i + 1..]
    } else if low.starts_with("upload failed") {
        let r = &t["upload failed".len()..];
        r.strip_prefix(':').unwrap_or(r)
    } else if low.starts_with("error:") {
        &t["error:".len()..]
    } else {
        return None;
    };
    Some(rest.trim_start().to_string())
}

/// The line for an upload of `name` ("" is "the file") that failed with `err`: a status (a number), the server's
/// words (a string), or `{ status, message | error, offline, code: "no-project", name: "TypeError", ok, answered }`.
pub fn line(name: &str, err: &Value) -> String {
    let who = if name.is_empty() { "the file" } else { name };
    let head = format!("Could not upload {who}: ");
    let obj;
    let e = match err {
        Value::Number(_) => {
            obj = serde_json::json!({ "status": err });
            &obj
        }
        Value::String(s) => {
            obj = serde_json::json!({ "message": s });
            &obj
        }
        Value::Object(_) => err,
        _ => {
            obj = serde_json::json!({});
            &obj
        }
    };
    let s = |k: &str| e.get(k).and_then(|v| v.as_str()).unwrap_or("");
    let truthy = |k: &str| e.get(k).is_some_and(|v| !matches!(v, Value::Null | Value::Bool(false)) && v.as_str() != Some("") && v.as_f64() != Some(0.0));
    let status = e.get("status").and_then(|v| v.as_f64()).filter(|f| f.is_finite()).map(|f| f as i64).unwrap_or(0);
    let msg = if !s("message").is_empty() { s("message") } else { s("error") };
    if s("code") == "no-project" || truthy("noProject") {
        return head + "this chat has no project";
    }
    // The server answered (a status, or an answer's body { ok: false }): never "cannot be reached" then (F47).
    let answered = status > 0 || e.get("ok") == Some(&Value::Bool(false)) || truthy("answered");
    let low = msg.to_lowercase();
    if truthy("offline") || (!answered && (s("name") == "TypeError" || NO_CONNECTION.iter().any(|w| low.contains(w)) || msg.is_empty())) {
        return head + "the server cannot be reached. Check the connection and try again";
    }
    if status >= 500 {
        return format!("{head}the server had a problem ({status}). Try again");
    }
    if status == 413 {
        return head + "the file is too large for the server";
    }
    if status == 401 || status == 403 {
        return head + "you are signed out. Sign in again";
    }
    let mut said = msg.to_string();
    for _ in 0..3 {
        match strip_lead(&said) {
            Some(r) => said = r,
            None => break,
        }
    }
    let said = first_sentence(&said);
    if said.is_empty() {
        return format!("{head}the server refused it{}", if status != 0 { format!(" ({status})") } else { String::new() });
    }
    let mut c = said.chars();
    let (a, b) = (c.next(), c.next());
    if a.is_some_and(|x| x.is_ascii_uppercase()) && b.is_some_and(|x| x.is_ascii_lowercase()) {
        let mut out: String = a.unwrap().to_lowercase().collect();
        out.push_str(&said[1..]);
        return head + &out;
    }
    head + &said
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::json;
    use serde_json::json;

    #[test]
    fn upload_error_fixture() {
        let f = json("upload-error.json");
        let wrong: Vec<String> = f["cases"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|c| {
                let got = line(c["file"].as_str().unwrap_or(""), &c["err"]);
                (got != c["line"].as_str().unwrap()).then(|| format!("{}: {got}", c["name"]))
            })
            .collect();
        assert!(wrong.is_empty(), "{}", wrong.join("\n"));
    }

    #[test]
    fn the_other_forms() {
        assert_eq!(line("a.png", &json!({ "status": 0, "message": "", "answered": true })), "Could not upload a.png: the server refused it");
        assert_eq!(line("a.png", &json!({ "status": 0, "message": "" })), "Could not upload a.png: the server cannot be reached. Check the connection and try again");
        assert_eq!(line("a.png", &json!(520)), "Could not upload a.png: the server had a problem (520). Try again");
        assert_eq!(line("a.png", &json!("File type not allowed. Only pictures.")), "Could not upload a.png: file type not allowed");
        assert_eq!(line("a.png", &json!({ "ok": false })), "Could not upload a.png: the server refused it");
        assert_eq!(line("a.png", &json!({ "ok": false, "status": 400 })), "Could not upload a.png: the server refused it (400)");
        assert_eq!(line("a.png", &json!(null)), "Could not upload a.png: the server cannot be reached. Check the connection and try again");
        assert_eq!(first_sentence("  Version 1.2 is out.  Next "), "Version 1.2 is out");
    }
}
