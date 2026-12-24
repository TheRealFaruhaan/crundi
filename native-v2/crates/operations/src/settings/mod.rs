//! Settings (the Settings tab): a list of pages beside the page opened from
//! it (docs/build/redesign-8-4b.md 16; the web's app/vendor/crundi-settings.js).
//!
//! | module | what |
//! |---|---|
//! | pages | the table of the pages, and what a page is (`PageView`) |
//! | frame | the list, the page on show with its bar and foot, "Leave this page?" |
//! | server, config, chats, prompt, general, notify, signin, sessions, phone, device | a page each |
//! | voice, wakeups, speaker, kid, pin | Cru's page and its parts, Kid mode, PIN and PC lock |
//! | local | what is kept on this PC; the What's new row |
//! | rules | the pure rules |
//! | legacy | today's bodies, for the pages that are not built yet |
//!
//! Skills and Backup and restore are `skills`'.

mod chats;
mod config;
mod device;
pub(crate) mod frame;
mod general;
mod kid;
pub(crate) mod legacy;
mod local;
mod notify;
pub(crate) mod pages;
mod phone;
mod pin;
mod prompt;
pub mod rules;
mod server;
mod sessions;
mod signin;
mod sizes;
mod speaker;
mod voice;
mod wakeups;

use crate::compat::AreaEvent;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Map, Value};

// What the parts of a page reach through here.
pub(crate) use legacy::parts_changed;
use legacy::voice_status;
use rules::js_num;

/// Settings, on a page: by its name, or the name of a section that is on it
/// now (`pages::OLD`). The tab comes on show, wherever the person is; a page
/// that is not there on this server is the tab alone. False: no such page.
pub fn open(page: &str, cx: &mut App) -> bool {
    let Some(p) = pages::named(page) else { return false };
    match p.act { Some(f) => f(cx), None => frame::want(p.id, cx) }
    // (No stores: a test with no shell.)
    if crundi_shell::try_stores(cx).is_some_and(|s| s.nav.read(cx).tab != "settings") { crate::compat::show_tab(cx, "settings"); }
    true
}

/// The PC client's own update (the desktop area's updater): This PC's row and
/// the Settings tab's dot.
pub fn set_update_state(cx: &mut App, u: &Value) {
    frame::learn(cx, |k| k.app = u.clone());
    legacy::set_update_state(cx, u);
}

/// The Settings tab's dot in the shell's tab bar while an update is available.
pub(crate) fn register_badge(cx: &mut App) {
    let e = frame::know_ent(cx);
    crundi_shell::register_tab_badge(cx, "settings", &e, |_, cx| frame::know(cx, |k| k.app["available"] == true).then(|| w::tip(div().id("update-badge").child(w::update_dot()), "Update available").into_any_element()));
}

/// The terminal's newline key ("shift" or "ctrl"), for the terminal panels.
pub fn newline_key() -> String { local::load().newline_key() }

// ─── The registry ───

pub fn view(tab: &str, _window: &mut Window, cx: &mut App) -> Option<AnyView> { (tab == "settings").then(|| frame::ent(cx).into()) }

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    if let AreaEvent::Connected(true) = e { legacy::online(cx); }
    frame::event(e, cx);
}
pub fn on_project(alias: &str, cx: &mut App) { legacy::on_project(cx); frame::project(alias, cx); }
pub fn on_signed_in(_cx: &mut App) {}
pub fn on_signed_out(cx: &mut App) { legacy::on_signed_out(cx); frame::forget(cx); }
pub fn on_tab(tab: &str, cx: &mut App) { legacy::show(tab == "settings", cx); frame::show(tab == "settings", cx); }

// ─── The driver ───

/// The driver's "ops:settings-*" actions: they do what the controls do.
///   settings-open <page or old section>   its page
///   settings-back                         as Back
///   settings-again                        read everything again
///   settings-field <box> <text>           type into a text box
///   settings-do <control> <args>          press a control
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let ok = |on: bool, why: &str| Some(if on { json!({ "ok": true }) } else { json!({ "ok": false, "error": why }) });
    let first = args.first().map(String::as_str).unwrap_or("");
    match name {
        // (The old driver's "false" folded a section; a page is left for another one.)
        "settings-open" => ok(args.get(1).is_some_and(|a| a == "false") && pages::named(first).is_some() || open(first, cx), "no such page"),
        // Everything read again, as after a new sign-in (a test's server that changed under it).
        "settings-again" => { on_signed_out(cx); if crate::compat::current_tab(cx) == "settings" { on_tab("settings", cx); } ok(true, "") }
        "settings-back" => ok(frame::back(window, cx), "nowhere to go back to"),
        "settings-field" if frame::act("field", args, window, cx) => ok(true, ""),
        "settings-do" if frame::act(first, args.get(1..).unwrap_or(&[]), window, cx) => ok(true, ""),
        _ => legacy::test_ui(name, args, window, cx),
    }
}

/// This screen's part of the area's props (under "settings"): the frame's, and
/// the old names of what is not built yet.
pub fn props(window: &mut Window, cx: &mut App) -> Value {
    let on = frame::on_show(cx);
    let mut v = legacy::props(window, cx);
    if let (Some(o), Value::Object(f)) = (v.as_object_mut(), frame::state(cx)) {
        o.extend(f);
        o.insert("open".into(), Value::Object(pages::OLD.iter().map(|(k, id)| (k.to_string(), json!(on == Some(*id)))).collect::<Map<_, _>>()));
    }
    v
}

#[cfg(test)]
mod tests;
