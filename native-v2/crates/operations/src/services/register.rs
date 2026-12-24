//! Register a service: a form that stays, with what was typed, until the
//! server has it (H13).

use super::{kit, store};
use crundi_widgets as w;
use gpui::*;
use serde_json::json;

const FIELDS: [&str; 5] = ["name", "command", "cwd", "stop", "port"];

pub fn open(window: &mut Window, cx: &mut App) { open_with(&[], window, cx) }

/// With words in it already (the driver's, in the fields' order).
pub fn open_with(values: &[String], window: &mut Window, cx: &mut App) {
    if store::read(cx, |s| s.registering) { return; }
    let (alias, name) = store::read(cx, |s| (s.project.clone(), s.project_name(&s.project)));
    let field = |i: usize, label: &str, hint: &str, desc: &str| w::form::FormField::new(FIELDS[i], label.to_string(), values.get(i).cloned().unwrap_or_default()).placeholder(hint.to_string()).desc(desc.to_string());
    let f = w::form::Form {
        title: "Register a service".into(),
        intro: if alias.is_empty() { "It is not started until you start it.".into() } else { format!("In {name}. It is not started until you start it.").into() },
        fields: vec![
            field(0, "Name", "web", "").required(),
            field(1, "Command", "npm run dev", "").mono().required(),
            field(2, "Working folder", "The project’s folder", "Optional").mono(),
            field(3, "Stop command", "docker compose down", "Optional: what stops it, when stopping the process is not enough").mono(),
            field(4, "Port", "", "Optional: the port it listens on, to reach it from outside"),
        ],
        ok: "Register".into(),
        ..Default::default()
    };
    let f = super::kit::with_icon(f, crundi_theme::IconName::Check);
    store::quiet(cx, |s| s.registering = true);
    w::form(window, cx, f, move |v, reply, _, cx| send(&alias, &v, reply, cx), |_, _, cx| store::quiet(cx, |s| s.registering = false));
}

/// "" and digits up to 65535; anything else is no port.
pub fn port(v: &str) -> Option<u16> { let v = v.trim(); if v.is_empty() { Some(0) } else { v.parse().ok() } }

fn send(alias: &str, v: &[(String, String)], reply: w::form::FormReply, cx: &mut App) {
    let of = |k: &str| v.iter().find(|x| x.0 == k).map(|x| x.1.trim().to_string()).unwrap_or_default();
    let (name, project) = (of("name"), alias.to_string());
    let Some(port) = port(&of("port")) else { return reply.refused(super::reach::NO_PORT, Some("port"), cx) };
    let body = json!({ "alias": alias, "name": name, "command": of("command"), "cwd": of("cwd"), "stopCommand": of("stop"), "tunnelPort": port });
    kit::go(cx, move |api| kit::meant(api.post("/api/services", &body)), move |r, cx| {
        let v = match r { Ok(v) => v, Err(e) => return reply.refused(kit::why(&e), None, cx) };
        kit::with_window(cx, |window, cx| reply.done(window, cx));
        if kit::waits(&v) { store::note("Sent to the owner to approve. The service is registered once they do.", store::Until::Service { name, project }, cx); }
        else { kit::ok(cx, &format!("Registered {name}")); }
        store::load(cx);
    });
}
