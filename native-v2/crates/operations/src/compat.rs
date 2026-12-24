//! What the screens (ported from native-gpui's operations crate) ask of the
//! shell, on v2's stores (AREAS.md: handles, read in handlers, never in a
//! view's render): the live batch as native-gpui's `AreaEvent`s, the
//! session's projects and terminals, the tab on show, a project picked.

use crundi_core::live::Event;
use gpui::*;
use serde_json::Value;

/// One live event as a screen hears it (native-gpui's `AreaEvent`).
pub enum AreaEvent<'a> {
    /// /ws and /api/events are up again (true) or lost.
    Connected(bool),
    /// The event stream's "state" (projects, terminals, services…): the
    /// last of the batch only (each is the whole state).
    State(&'a Value),
    /// Another /api/events event by name ("usage", "inbox", …).
    Server(&'a str, &'a Value),
    /// Another /ws message by type (the whole message).
    Ws(&'a str, &'a Value),
}

/// A frame's batch as the screens' events, in order; of the states only the
/// last is kept (ARCHITECTURE.md: the state event is the whole state).
pub fn events(batch: &[Event]) -> Vec<AreaEvent<'_>> {
    let last_state = batch.iter().rposition(|e| matches!(e, Event::State(_)));
    batch.iter().enumerate().filter_map(|(i, e)| Some(match e {
        Event::Connected(on) => AreaEvent::Connected(*on),
        Event::State(v) if Some(i) == last_state => AreaEvent::State(v),
        Event::Usage(v) => AreaEvent::Server("usage", v),
        Event::Inbox(v) => AreaEvent::Server("inbox", v),
        Event::ChatSecrets(v) => AreaEvent::Server("chat-secrets", v),
        Event::SecretRequests(v) => AreaEvent::Server("secret-requests", v),
        Event::Server(n, v) => AreaEvent::Server(n.as_str(), v),
        Event::Ws(t, v) => AreaEvent::Ws(t.as_str(), v),
        _ => return None,
    })).collect()
}

/// The session as the screens read it (in handlers).
pub mod session {
    use super::*;

    pub struct Snapshot { pub projects: Vec<Value>, pub terminals: Vec<Value>, pub online: bool, pub project: String, pub server: String }

    pub fn get(cx: &App) -> Snapshot {
        let s = crundi_shell::stores(cx);
        let p = s.projects.read(cx);
        let ss = s.session.read(cx);
        Snapshot { projects: p.raw().to_vec(), terminals: p.terminals.clone(), online: ss.online, project: p.open.clone(), server: ss.server.clone() }
    }

    /// Open a project (as the sidebar does); the areas hear it.
    pub fn select_project(cx: &mut App, alias: &str) {
        let s = crundi_shell::stores(cx);
        let a = alias.to_string();
        s.projects.update(cx, |p, cx| p.pick(&a, cx));
    }

    pub fn ws_send(cx: &App, msg: &Value) { crundi_shell::ws_send(cx, msg) }

    /// The sign-in screen's server step with this address (a restore that
    /// moved the server).
    pub fn check_server(cx: &mut App, base: &str) {
        let s = crundi_shell::stores(cx);
        let b = base.to_string();
        s.session.update(cx, |s, cx| s.check_server(&b, cx));
    }

    pub fn sign_out(cx: &mut App, why: &str) {
        let s = crundi_shell::stores(cx);
        let w = why.to_string();
        s.session.update(cx, |s, cx| s.sign_out(&w, cx));
    }
}

/// The tab on show.
pub fn current_tab(cx: &App) -> String { crundi_shell::stores(cx).nav.read(cx).tab.clone() }

/// Show a tab (deferred: a caller may be inside the shell's own update).
pub fn show_tab(cx: &mut App, tab: &str) {
    let t = tab.to_string();
    cx.defer(move |cx| { let s = crundi_shell::stores(cx); s.nav.update(cx, |n, cx| n.show_tab(&t, cx)); });
}

/// Settings' slots another area fills (docs/build/redesign-8-4b.md 3.3), each
/// drawn by its page: `chats` (the chat area: the permission mode and
/// auto-compact of new chats), `voice-device` (Desktop: the microphone and
/// speaker of this device), `device-app`, `device-widgets` and `device-worker`
/// (This PC: the app, widget pages, this PC as a worker), `pin-keys` (the keys
/// that lock the PC). Today's page draws `voice-device`, `device-widgets` and
/// `device-worker`; the others' pages are to come.
pub const SETTINGS_SLOTS: [&str; 6] = ["chats", "voice-device", "device-app", "device-widgets", "device-worker", "pin-keys"];

/// A slot by its name; Desktop still calls `device-worker` "pc-worker" and `chats` "new-chats".
fn slot_named(name: &str) -> Option<&'static str> {
    let name = match name { "pc-worker" => "device-worker", "new-chats" => "chats", n => n };
    SETTINGS_SLOTS.iter().find(|s| **s == name).copied()
}

pub type SettingsPart = std::rc::Rc<dyn Fn(&mut Window, &mut App) -> AnyElement>;
#[derive(Default)]
struct SettingsParts(Vec<(&'static str, SettingsPart)>);
impl Global for SettingsParts {}

/// Fill a Settings slot (`SETTINGS_SLOTS`; at init).
pub fn register_settings_part(cx: &mut App, slot: &'static str, f: impl Fn(&mut Window, &mut App) -> AnyElement + 'static) {
    let Some(slot) = slot_named(slot) else { debug_assert!(false, "Settings has no slot {slot}"); return };
    cx.default_global::<SettingsParts>().0.push((slot, std::rc::Rc::new(f)));
}

/// Whether a slot's part is in the middle of something that leaving would end (Hey Cru's training):
/// its page then asks before it is left, as the web's `p.dirty` with its words.
#[derive(Default)]
struct SettingsBusy(Vec<(&'static str, std::rc::Rc<dyn Fn(&App) -> bool>)>);
impl Global for SettingsBusy {}
pub fn register_settings_busy(cx: &mut App, slot: &'static str, f: impl Fn(&App) -> bool + 'static) {
    let Some(slot) = slot_named(slot) else { debug_assert!(false, "Settings has no slot {slot}"); return };
    cx.default_global::<SettingsBusy>().0.push((slot, std::rc::Rc::new(f)));
}
pub fn settings_busy(cx: &App, slot: &str) -> bool { cx.try_global::<SettingsBusy>().is_some_and(|b| b.0.iter().any(|(s, f)| *s == slot && f(cx))) }

/// A part's own state changed: Settings draws its parts again (the part's
/// owner calls this, as a part's state is its own, not Settings').
pub fn settings_part_changed(cx: &mut App) { crate::settings::parts_changed(cx); }

/// Has somebody filled `slot`?
pub fn has_settings_part(cx: &App, slot: &str) -> bool { cx.try_global::<SettingsParts>().is_some_and(|p| p.0.iter().any(|(s, _)| *s == slot)) }

/// What the parts put in `slot`, drawn now.
pub fn settings_parts(window: &mut Window, cx: &mut App, slot: &str) -> Vec<AnyElement> {
    let fs: Vec<SettingsPart> = cx.try_global::<SettingsParts>().map(|p| p.0.iter().filter(|(s, _)| *s == slot).map(|(_, f)| f.clone()).collect()).unwrap_or_default();
    fs.iter().map(|f| f(window, cx)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[::core::prelude::v1::test]
    fn the_slots_and_the_old_name() {
        for s in SETTINGS_SLOTS { assert_eq!(slot_named(s), Some(s)); }
        assert_eq!(slot_named("pc-worker"), Some("device-worker"));
        assert_eq!(slot_named("new-chats"), Some("chats"));
        assert_eq!(slot_named("nowhere"), None);
    }

    #[::core::prelude::v1::test]
    fn only_the_last_state() {
        let b = vec![Event::State(json!({ "n": 1 })), Event::Connected(true), Event::State(json!({ "n": 2 })), Event::Server("widget".into(), json!({}))];
        let ev = events(&b);
        assert_eq!(ev.len(), 3);
        let states: Vec<i64> = ev.iter().filter_map(|e| if let AreaEvent::State(v) = e { v["n"].as_i64() } else { None }).collect();
        assert_eq!(states, vec![2]);
        assert!(matches!(ev[2], AreaEvent::Server("widget", _)));
    }
}
