//! Services and their forwards (the Services tab; the web's loadServices /
//! renderServices, src/webapp-html.js ~12860-14125; Slint:
//! native-client/src/ops/services.rs, ui/ops/services.slint,
//! specs/ops/services.md): the list, register, start/stop/restart, logs,
//! delete, exposure (port, tunnel, subdomain and path forwards), the forwards
//! no card shows, and the live usage strip (/api/stats every 2s while the tab
//! is on show).
//!
//! The native client is the owner's (invitees use the web, DESIGN.md rule 4),
//! so every card can be edited and "Other forwards" is always offered.

pub(crate) mod kit;
mod forwards;
mod list;
mod page;
mod reach;
mod register;
mod store;

use crate::compat::AreaEvent;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use kit::{n, s, t};
use serde_json::{json, Value};
use std::{collections::HashMap, time::Duration};
use {forwards::*, page::*, reach::*, register::*, store::*};

// ─── The registry ───

pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != "services" { return None; }
    let e = ent(cx);
    e.update(cx, |s, cx| s.ensure_inputs(window, cx));
    Some(e.into())
}

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::State(v) => {
            // The web refreshes the cards on its own actions only; the state
            // stream here also brings a service that started, stopped or was
            // registered elsewhere (by Claude, say) onto the open tab.
            sync_projects(cx);
            let Some(list) = v.get("services").and_then(|x| x.as_array()) else { return };
            let sig = signature(list);
            let (changed, live) = quiet(cx, |s| { let c = s.sig != sig; s.sig = sig; (c, s.shown && s.loaded) });
            if changed && live { load(cx); }
        }
        AreaEvent::Connected(true) => if read(cx, |s, _| s.shown) { load(cx); },
        _ => {}
    }
}

pub fn on_project(_alias: &str, cx: &mut App) {
    // The list is filtered by the project (and the title says "all projects"
    // without one); the edit form belongs to a card that may be gone.
    sync_projects(cx);
    let shown = upd(cx, |s, _| { s.edit = None; s.shown });
    if shown { load(cx); }
}

pub fn on_signed_in(cx: &mut App) {
    sync_projects(cx);
    if read(cx, |s, _| s.shown) { load(cx); }
}

pub fn on_signed_out(cx: &mut App) {
    upd(cx, |s, _| {
        s.loaded = false; s.loading = false; s.error.clear(); s.services.clear(); s.forwards.clear();
        s.opts = None; s.stats = None; s.edit = None; s.logs.clear(); s.sig.clear(); s.reg_open = false;
    });
}

pub fn on_tab(tab: &str, cx: &mut App) {
    let on = tab == "services";
    let was = quiet(cx, |s| std::mem::replace(&mut s.shown, on));
    if on && !was { sync_projects(cx); load(cx); }
    polling(on, cx);
}

// ─── The driver ───

fn arg(args: &[String], i: usize) -> &str { args.get(i).map(|s| s.as_str()).unwrap_or("") }

/// The driver's "ops:<name>" actions this screen knows (None: not mine).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if !name.starts_with("services-") { return None; }
    ent(cx).update(cx, |s, cx| s.ensure_inputs(window, cx));
    match name {
        "services-load" => load(cx),
        "services-register-open" => register_open(window, cx),
        "services-register-cancel" => register_cancel(cx),
        // name, command, cwd, stop command, tunnel port; then Register.
        "services-register" => {
            register_open(window, cx);
            let inputs = read(cx, |st, _| st.reg.clone());
            for (i, inp) in inputs.iter().enumerate() { kit::set_value(inp, arg(args, i), window, cx); }
            register_submit(cx);
        }
        // start | stop | restart | logs | port | delete, key.
        "services-act" => act(arg(args, 1), arg(args, 0), window, cx),
        // key, off | tunnel | subdomain | path.
        "services-expose" => expose(arg(args, 0), mode_index(arg(args, 1)), window, cx),
        "services-edit-name" => { let i = read(cx, |st, _| st.edit_name.clone()); kit::set_value(&i, arg(args, 0), window, cx); }
        "services-edit-public" => { let on = arg(args, 0) == "true"; upd(cx, |st, _| if let Some(e) = st.edit.as_mut() { e.public = on; }); }
        "services-edit-save" => if let Some(k) = read(cx, |st, _| st.edit.as_ref().map(|e| e.key.clone())) { save_expose(&k, window, cx); },
        "services-edit-cancel" => { upd(cx, |st, _| st.edit = None); }
        "services-fwd-remove" => remove_forward(arg(args, 0), cx),
        // host, alias ("" none).
        "services-fwd-project" => set_forward_project(arg(args, 0), arg(args, 1), cx),
        "services-open-url" => open_url(arg(args, 0), cx),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// The driver's view of this screen (the Slint client's names).
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let project = crundi_shell::project(cx);
    let al = aliases(cx);
    read(cx, |st, cx| {
        let edit_name = kit::value(&st.edit_name, cx);
        let cards: Vec<Value> = st.cards(&project).iter().map(|c| { let edit_name = if c.editing { edit_name.clone() } else { String::new() }; json!({
            "key": c.key, "name": c.name, "status": c.status, "tone": c.tone,
            "running": c.running, "command": c.command, "uptime": c.uptime,
            "stats": if c.stats { json!({ "cpu": c.cpu, "mem": c.mem, "badge": c.badge, "cpuLine": c.cpu_hist.len() >= 2 }) } else { Value::Null },
            "tunnelBtn": c.tunnel_btn, "expose": c.expose, "portLabel": c.port_label, "mode": c.mode,
            "link": c.link, "public": c.public, "stateWord": c.state_word, "fwdHost": c.fwd_host,
            "editing": c.editing, "editPrefix": c.edit_prefix, "editSuffix": c.edit_suffix,
            "editName": edit_name.clone(), "editPublic": c.edit_public,
            "logsOpen": c.logs_open, "logs": c.logs.chars().take(400).collect::<String>(),
        }) }).collect();
        let others: Vec<Value> = other_forwards(&st.services, &st.forwards, &project).iter().map(|f| {
            let p = s(f, "project");
            let url = { let u = s(f, "url"); if u.is_empty() { s(f, "host") } else { u } };
            let proj = if al.contains(&p) { p } else { String::new() };
            json!({ "host": s(f, "host"), "url": url, "port": s(f, "port"), "public": t(f, "public"), "project": proj })
        }).collect();
        let mut projects = vec!["No project".to_string()];
        projects.extend(al.iter().cloned());
        json!({
            "shown": st.shown, "loaded": st.loaded, "loading": st.loading, "error": st.error,
            "title": if project.is_empty() { "Services \u{b7} all projects" } else { "Services" },
            "empty": if project.is_empty() { "No services registered" } else { "No services registered for this project" },
            "regOpen": st.reg_open, "cards": cards, "others": others, "polling": st.poll.is_some(),
            "lastUrl": st.last_url, "projects": projects,
        })
    })
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod rules_tests {
    use super::{list::*, *};

    #[::core::prelude::v1::test]
    fn bytes_and_percent() {
        assert_eq!(fmt_bytes(None), "\u{2014}");
        assert_eq!(fmt_bytes(Some(512.0)), "512 B");
        assert_eq!(fmt_bytes(Some(2048.0)), "2.0 KB");
        assert_eq!(fmt_bytes(Some(150.0 * 1024.0 * 1024.0)), "150 MB");
        assert_eq!(fmt_pct(None), "\u{2014}");
        assert_eq!(fmt_pct(Some(3.14159)), "3.1%");
        assert_eq!(fmt_pct(Some(201.4)), "201%");
    }

    #[::core::prelude::v1::test]
    fn levels() {
        assert_eq!(level(10.0), "ok");
        assert_eq!(level(60.0), "warn");
        assert_eq!(level(85.0), "error");
    }

    #[::core::prelude::v1::test]
    fn forward_names() {
        assert_eq!(default_forward_name(&json!({ "key": "playground:Test App" })), "test-app");
        assert_eq!(default_forward_name(&json!({ "name": "!!!" })), "app");
        assert_eq!(default_forward_name(&json!({ "name": "demo:web_dev" })), "web-dev");
        assert!(valid_name("my-app1") && valid_name("a"));
        assert!(!valid_name("-app") && !valid_name("app-") && !valid_name("App") && !valid_name(""));
    }

    #[::core::prelude::v1::test]
    fn ints() {
        assert_eq!(parse_int(" 4561 "), 4561);
        assert_eq!(parse_int("80abc"), 80);
        assert_eq!(parse_int(""), 0);
        assert_eq!(parse_int(" "), 0);
        assert_eq!(parse_int("x"), 0);
    }

    #[::core::prelude::v1::test]
    fn card_states() {
        let fwds = vec![json!({ "host": "web", "port": 4561, "mode": "path", "url": "/tunnel/web/", "public": true })];
        let x = json!({ "key": "demo:web", "name": "web", "status": "running", "command": "sleep 600", "uptime": "2m", "pid": 42, "memory": 2048, "cpuPct": 1.5, "tunnelPort": 4561 });
        let c = card(&x, &fwds, None, None, None, None);
        assert_eq!(c.status, "RUNNING");
        assert_eq!(c.uptime, "\u{b7} up 2m");
        assert!(c.stats && c.expose && !c.tunnel_btn);
        assert_eq!(c.badge, "pid 42");
        assert_eq!((c.mode, c.link.as_str(), c.public, c.fwd_host.as_str(), c.port_label.as_str()), (3, "/tunnel/web/", true, "web", "Port 4561"));

        let c2 = card(&json!({ "key": "demo:w", "status": "stopped", "tunnelPort": 0 }), &[], None, None, None, None);
        assert!(!c2.stats && !c2.expose && c2.tunnel_btn && c2.mode == 0);
        assert_eq!(c2.name, "demo:w");

        let x3 = json!({ "key": "demo:t", "status": "stopped", "tunnelPort": 3000, "tunnelEnabled": true, "tunnelStatus": "connecting" });
        let c3 = card(&x3, &[], None, None, None, None);
        assert_eq!((c3.mode, c3.state_word.as_str(), c3.state_tone.as_str()), (1, "starting…", "warn"));

        let e = Edit { key: "demo:t".into(), port: 3000, mode: "path".into(), public: false };
        let c4 = card(&x3, &[], None, None, Some(&e), Some(&"line".to_string()));
        assert!(c4.editing && c4.logs_open);
        assert_eq!((c4.edit_prefix.as_str(), c4.edit_suffix.as_str()), ("/tunnel/", "/"));
        let opts = json!({ "choices": [{ "id": "subdomain", "available": true, "suggestedDomain": "x.dev" }] });
        let e5 = Edit { mode: "subdomain".into(), ..e };
        assert_eq!(card(&x3, &[], Some(&opts), None, Some(&e5), None).edit_suffix, ".x.dev");
    }

    #[::core::prelude::v1::test]
    fn containers_badge() {
        let x = json!({ "key": "k", "status": "running", "containers": [] });
        assert_eq!(card(&x, &[], None, None, None, None).badge, "no containers");
        let stats = json!({ "k": { "containers": [{ "name": "a" }, { "name": "b" }], "cpuPct": 70.0, "cpuHistory": [1, 2, 3] } });
        let c = card(&x, &[], None, Some(&stats), None, None);
        assert_eq!(c.badge, "2 containers");
        assert_eq!(c.cpu_tone, "warn");
        assert_eq!(c.cpu_hist.len(), 3);
    }

    #[::core::prelude::v1::test]
    fn loose_forwards() {
        let svcs = vec![json!({ "tunnelPort": 3000 })];
        let fwds = vec![json!({ "host": "a", "port": 3000 }), json!({ "host": "b", "port": 4000, "project": "other" }), json!({ "host": "c", "port": 5000 })];
        let hosts = |p: &str| other_forwards(&svcs, &fwds, p).iter().map(|f| s(f, "host")).collect::<Vec<_>>();
        assert_eq!(hosts(""), vec!["b", "c"]);
        assert_eq!(hosts("demo"), vec!["c"]);
    }

    #[::core::prelude::v1::test]
    fn signatures() {
        let a = signature(&[json!({ "key": "k", "status": "running", "tunnelPort": 1 })]);
        let b = signature(&[json!({ "key": "k", "status": "stopped", "tunnelPort": 1 })]);
        assert_ne!(a, b);
    }
}

#[cfg(test)]
mod gpui_tests {
    use super::{ent, set_stats};
    use serde_json::json;
    use std::{cell::Cell, rc::Rc};

    #[gpui::test]
    fn an_unchanged_poll_draws_nothing(cx: &mut gpui::TestAppContext) {
        let n = Rc::new(Cell::new(0));
        let n2 = n.clone();
        let _sub = cx.update(|cx| { let e = ent(cx); cx.observe(&e, move |_, _| n2.set(n2.get() + 1)) });
        let a = json!({ "demo:web": { "cpuPct": 1.5 } });
        // (Each in its own update: an observer hears an update's notifies once.)
        assert!(cx.update(|cx| set_stats(Some(a.clone()), cx)));
        cx.run_until_parked();
        assert!(!cx.update(|cx| set_stats(Some(a.clone()), cx)), "the same numbers again");
        cx.run_until_parked();
        assert!(cx.update(|cx| set_stats(Some(json!({ "demo:web": { "cpuPct": 2.0 } })), cx)));
        cx.run_until_parked();
        assert_eq!(n.get(), 2, "one notify per change, none for the repeat");
    }
}
