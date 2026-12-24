//! The forwards no service shows.

use super::*;

/// otherForwardsHtml: forwards on ports no service records, in this project (or in none).
pub(super) fn other_forwards(services: &[Value], forwards: &[Value], project: &str) -> Vec<Value> {
    let shown: Vec<i64> = services.iter().map(|x| port_of(x, "tunnelPort")).filter(|p| *p > 0).collect();
    forwards.iter()
        .filter(|f| !shown.contains(&port_of(f, "port")))
        .filter(|f| { let p = s(f, "project"); project.is_empty() || p.is_empty() || p == project })
        .cloned()
        .collect()
}

/// removeForward.
pub(super) fn remove_forward(host: &str, cx: &mut App) {
    if host.is_empty() { return; }
    let path = format!("/api/forwards/{}", kit::enc(host));
    crundi_shell::call(cx, move |api| api.delete(&path), |r, cx| {
        match kit::refused(r, "Could not remove it") {
            Ok(_) => kit::ok(cx, "Removed"),
            Err(e) => kit::err(cx, &format!("Failed: {e}")),
        }
        load(cx);
    });
}

/// setForwardProject: which project a loose forward serves.
pub(super) fn set_forward_project(host: &str, project: &str, cx: &mut App) {
    let (h, p) = (host.to_string(), project.to_string());
    let path = format!("/api/forwards/{}", kit::enc(&h));
    let body = json!({ "project": p });
    crundi_shell::call(cx, move |api| api.patch(&path, &body), move |r, cx| {
        match kit::refused(r, "Could not save that") {
            Ok(_) => kit::ok(cx, &if p.is_empty() { format!("{h} is not linked to a project") } else { format!("{h} now serves {p}") }),
            Err(e) => kit::err(cx, &e),
        }
        load(cx);
    });
}

pub(super) fn open_url(url: &str, cx: &mut App) {
    let full = kit::open_url(cx, url);
    if !full.is_empty() { upd(cx, |st, _| st.last_url = full); }
}
