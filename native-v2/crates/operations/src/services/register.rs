//! A service registered by hand.

use super::*;

pub(super) fn register_open(window: &mut Window, cx: &mut App) {
    // As the web's: a second click leaves the open form as it is.
    let (open, inputs) = read(cx, |st, _| (st.reg_open, st.reg.clone()));
    if open { return; }
    for i in &inputs { kit::set_value(i, "", window, cx); }
    upd(cx, |st, _| st.reg_open = true);
    if let Some(i) = &inputs[0] { i.update(cx, |s, cx| s.focus(window, cx)); }
}

pub(super) fn register_cancel(cx: &mut App) { upd(cx, |st, _| st.reg_open = false); }

pub(super) fn register_submit(cx: &mut App) {
    let v: Vec<String> = read(cx, |st, cx| st.reg.iter().map(|i| kit::value(i, cx).trim().to_string()).collect());
    let (name, command) = (v[0].clone(), v[1].clone());
    if name.is_empty() { kit::err(cx, "Service name is required"); return; }
    if command.is_empty() { kit::err(cx, "Command is required"); return; }
    let body = json!({
        "alias": crundi_shell::project(cx), "name": name, "command": command,
        "cwd": v[2], "stopCommand": v[3], "tunnelPort": parse_int(&v[4]).max(0),
    });
    crundi_shell::call(cx, move |api| api.post("/api/services", &body), move |r, cx| {
        match kit::refused(r, "Failed") {
            Ok(_) => kit::ok(cx, &format!("Registered {name}")),
            Err(e) => kit::err(cx, &e),
        }
        // The web's list is drawn again, form and all.
        register_cancel(cx);
        reload_soon(500, cx);
    });
}
