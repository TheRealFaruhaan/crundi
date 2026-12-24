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
//! | kit, form, pairing | what the pages share: a page's loading, controls and boxes; a dialog with fields; Connect a phone |
//! | rules | the pure rules of Cru's page |
//! | legacy | today's bodies, for the pages that are not built yet |
//!
//! Skills and Backup and restore are `skills`'.

mod chats;
mod config;
mod device;
pub(crate) mod frame;
mod form;
mod general;
mod kid;
mod kit;
pub(crate) mod legacy;
mod local;
mod notify;
mod pairing;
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
pub(crate) use frame::parts_changed;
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

pub fn on_event(e: &AreaEvent, cx: &mut App) { frame::event(e, cx); }
pub fn on_project(alias: &str, cx: &mut App) { frame::project(alias, cx); }
pub fn on_signed_in(_cx: &mut App) {}
pub fn on_signed_out(cx: &mut App) { form::shut(cx); pairing::shut(cx); legacy::on_signed_out(cx); frame::forget(cx); }
pub fn on_tab(tab: &str, cx: &mut App) { frame::show(tab == "settings", cx); }

// ─── The driver ───

/// Where a box and a control of a page are, for the driver: a page that was
/// not opened yet is made for it, and a box that is in a dialog now opens it
/// (`does`: the control that does).
const AT: &[(&str, &str, &str)] = &[
    ("chat-id", "notifications", "chat-save"), ("new-password", "signin", "set-password"), ("tg-token", "signin", "tg-save"), ("tg-user", "signin", "tg-save"),
    ("google-id", "signin", "oauth-save google"), ("google-secret", "signin", "oauth-save google"), ("google-allowed", "signin", "oauth-save google"),
    ("github-id", "signin", "oauth-save github"), ("github-secret", "signin", "oauth-save github"), ("github-allowed", "signin", "oauth-save github"),
    ("push-key", "phone", "push-save"), ("relay-url", "phone", "relay-save"),
];
const MADE: &[(&str, &[&str])] = &[
    ("device", &["set-newline-key", "launch-toggle", "update-toggle", "upd-set-channel", "update-check", "update-install"]),
    ("server", &["srv-check", "srv-set-channel", "srv-apply", "cc-check", "cc-apply", "restart"]),
    ("sessions", &["sess-toggle"]), ("phone", &["phone-connect"]),
];

fn field(k: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool {
    let v = args.get(1).map(String::as_str).unwrap_or("");
    if form::type_into(k, v, window, cx) || frame::act("field", args, window, cx) { return true; }
    let Some((_, _, does)) = AT.iter().find(|a| a.0 == k) else { return false };
    let mut does = does.split(' ').map(String::from);
    let name = does.next().unwrap_or_default();
    frame::act(&name, &does.collect::<Vec<_>>(), window, cx) && form::type_into(k, v, window, cx)
}
fn press(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool {
    match name {
        "form-ok" | "form-cancel" => return form::press(name == "form-ok", window, cx),
        "whats-new" => { local::whatsnew(cx); return true; }
        "goto-signin-telegram" => return open("signin", cx),
        "relay-save" if !form::is_open(cx) && args.first().is_some() => return field("relay-url", &["relay-url".into(), args[0].clone()], window, cx) && form::press(true, window, cx),
        // The control that saved a box: its dialog's yes, while that is open.
        _ if form::is_open(cx) && AT.iter().any(|a| a.2.split(' ').next() == Some(name)) => return form::press(true, window, cx),
        _ => {}
    }
    if name.starts_with("pair-") { return pairing::act(name, window, cx); }
    if let Some((id, _)) = MADE.iter().find(|m| m.1.contains(&name)) { frame::have(id, window, cx); }
    frame::act(name, args, window, cx)
}

/// The driver's "ops:settings-*" actions: they do what the controls do.
///   settings-open <page or old section>   its page
///   settings-back                         as Back
///   settings-again                        read everything again
///   settings-field <box> <text>           type into a text box (its dialog opens for it)
///   settings-do <control> <args>          press a control; form-ok and form-cancel are the open dialog's
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let ok = |on: bool, why: &str| Some(if on { json!({ "ok": true }) } else { json!({ "ok": false, "error": why }) });
    if !name.starts_with("settings-") { return None; }
    let first = args.first().map(String::as_str).unwrap_or("");
    match name {
        // (The old driver's "false" folded a section; a page is left for another one.)
        "settings-open" => ok(args.get(1).is_some_and(|a| a == "false") && pages::named(first).is_some() || open(first, cx), "no such page"),
        // Everything read again, as after a new sign-in (a test's server that changed under it).
        "settings-again" => { on_signed_out(cx); if crate::compat::current_tab(cx) == "settings" { on_tab("settings", cx); } ok(true, "") }
        "settings-reload" => { frame::again(cx); ok(true, "") }
        "settings-back" => ok(frame::back(window, cx), "nowhere to go back to"),
        "settings-field" if field(first, args, window, cx) => ok(true, ""),
        "settings-do" if press(first, args.get(1..).unwrap_or(&[]), window, cx) => ok(true, ""),
        _ => legacy::test_ui(name, args, cx),
    }
}

/// This screen's part of the area's props (under "settings"): the frame's and
/// its pages', what dialog is open, and the old names of what is not built yet.
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let on = frame::on_show(cx);
    let mut v = legacy::props(cx);
    if let (Some(o), Value::Object(f)) = (v.as_object_mut(), frame::state(cx)) {
        o.insert("state".into(), on.and_then(|id| f["pages"][id]["state"].as_str()).unwrap_or("loading").into());
        o.extend(f);
        o.insert("open".into(), Value::Object(pages::OLD.iter().map(|(k, id)| (k.to_string(), json!(on == Some(*id)))).collect::<Map<_, _>>()));
        o.insert("form".into(), form::props(cx));
        o.insert("pairing".into(), pairing::props(cx));
        o.insert("opened".into(), crate::skills::common::last_opened().into());
    }
    v
}

#[cfg(test)]
mod tests;
