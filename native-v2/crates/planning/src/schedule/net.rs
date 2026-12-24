//! The server's answers: what one means, and why it was refused.

use crundi_core::api::{Api, ApiError, ApiResult};
use crundi_widgets as w;
use gpui::App;
use serde_json::Value;

pub const TO_OWNER: &str = "Sent to the owner to approve";

/// The owner is asked first (202): neither done nor refused.
pub fn waits(v: &Value) -> bool { v["pendingApproval"] == true }

/// `ok: false` is a refusal whatever its status (the schedules' answers
/// carry it with a 200), unless it waits for the owner.
fn meant(r: ApiResult) -> ApiResult {
    match r {
        Ok(v) if !waits(&v) && v["ok"] != true => Err(ApiError::Status(400, v["error"].as_str().unwrap_or("").into())),
        r => r,
    }
}

/// Why it was refused, in the server's words; `or` where it gave none.
pub fn why(e: &ApiError, or: &str) -> String {
    match e {
        ApiError::Status(_, m) if m.is_empty() => or.into(),
        ApiError::Status(_, m) => m.clone(),
        e => e.to_string(),
    }
}

/// Why a list did not load.
pub fn load_error(e: &ApiError) -> w::LoadError {
    match e {
        ApiError::Status(400, m) if m.is_empty() => w::LoadError::Said("The server said no".into()),
        ApiError::Status(code, m) => w::LoadError::of(*code, m),
        e => w::LoadError::Said(e.to_string().into()),
    }
}

/// Work with the server off the UI thread, then `done` on it with what the
/// answer means. An ended sign-in signs out.
pub fn go(cx: &mut App, work: impl FnOnce(&Api) -> ApiResult + Send + 'static, done: impl FnOnce(ApiResult, &mut App) + 'static) {
    let Some(api) = crundi_shell::api(cx) else { return };
    crundi_shell::run(cx, move || work(&api), move |r, cx| {
        if matches!(r, Err(ApiError::SignedOut)) { let s = crundi_shell::stores(cx); s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); }
        done(meant(r), cx)
    });
}

pub fn post(body: Value, cx: &mut App, done: impl FnOnce(ApiResult, &mut App) + 'static) {
    go(cx, move |api| api.post("/api/schedules", &body), done);
}

/// encodeURIComponent.
pub fn enc(v: &str) -> String {
    v.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

/// A short message, from where there is no window.
pub fn toast(cx: &mut App, text: String, kind: w::Toast) {
    cx.defer(move |cx| crate::util::in_window(cx, move |window, cx| w::toast(window, cx, text, kind)));
}

#[cfg(test)]
mod tests {
    use super::{load_error, meant, why};
    use crundi_core::api::ApiError;
    use crundi_widgets::LoadError;
    use serde_json::json;

    #[test]
    fn what_an_answer_means() {
        let of = |v| meant(Ok(v)).map_err(|e| why(&e, "No answer"));
        assert_eq!(of(json!({ "ok": true })), Ok(json!({ "ok": true })));
        assert_eq!(of(json!({ "ok": false, "error": "Schedule not found" })), Err("Schedule not found".into()));
        assert_eq!(of(json!({ "ok": false })), Err("No answer".into()));
        let asked = json!({ "ok": false, "pendingApproval": true });
        assert_eq!(of(asked.clone()), Ok(asked));
        assert_eq!(load_error(&ApiError::Status(404, "Not found".into())), LoadError::Missing);
        assert_eq!(load_error(&ApiError::Status(400, String::new())), LoadError::Said("The server said no".into()));
    }
}
