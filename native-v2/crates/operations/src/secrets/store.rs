//! What the Secrets tab asks of the server, and what it is told.

use super::*;

// ─── Loading ───

pub(super) fn load(cx: &mut App) {
    if crundi_shell::api(cx).is_none() { return; }
    crundi_shell::call(cx, |api| api.get("/api/secrets"), |r, cx| with(cx, |s, _| match r {
        Ok(v) => {
            if ok(&v) {
                s.secrets = v.get("secrets").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                s.requests = v.get("requests").and_then(|x| x.as_array()).cloned().unwrap_or_default();
                // A value revealed for a secret that is gone goes with it.
                let ids: Vec<String> = s.secrets.iter().map(|x| rules::s(x, "id")).collect();
                s.revealed.retain(|k, _| ids.contains(k));
            }
            s.loaded = true;
            s.error.clear();
        }
        Err(e) => s.error = e,
    }));
}

/// Does the server list this capability? (Asked once per sign-in.)
pub(super) fn supports(cx: &mut App, cap: &str, then: impl FnOnce(bool, &mut App) + 'static) {
    let known = handle(cx).read(cx).caps.as_ref().map(|c| c.iter().any(|x| x == cap));
    if let Some(k) = known { then(k, cx); return; }
    let first = with(cx, |s, _| { s.caps_wait.push((cap.to_string(), Box::new(then))); s.caps_wait.len() == 1 });
    if !first { return; }
    let Some(base) = crundi_shell::api(cx).map(|a| a.base().to_string()) else { return };
    crundi_shell::run(cx, move || crundi_core::api::handshake(&base).ok().and_then(|h| h.pointer("/server/capabilities").cloned()), |caps, cx| {
        let list: Vec<String> = caps.and_then(|c| c.as_array().cloned()).unwrap_or_default().iter().filter_map(|x| x.as_str().map(String::from)).collect();
        let waiting = with(cx, |s, _| { s.caps = Some(list.clone()); std::mem::take(&mut s.caps_wait) });
        for (cap, f) in waiting { f(list.contains(&cap), cx); }
    });
}

pub(super) fn post(cx: &mut App, body: Value, done: impl FnOnce(Value, &mut App) + 'static) {
    if crundi_shell::api(cx).is_none() { done(json!({ "ok": false, "error": "Not ready" }), cx); return; }
    crundi_shell::call(cx, move |api| api.post("/api/secrets", &body), move |r, cx| done(rules::answer(r), cx));
}
