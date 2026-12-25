//! Somebody is there (the web's reportPresence, src/webapp-html.js 7915 to
//! 7940; redesign-8-2.md 7.6, D8): `{type: "presence", active, engaged,
//! project}` on /ws, so the server neither puts away the chats of the project
//! open here nor sends "while you are away" messages to someone sitting at it.
//!
//! Sent when the window's activation or the open project changes, on every new
//! socket, and every 25 s only while active (the server's presence lapses after
//! 150 s). `active`: the window has the focus and no lock screen is up (the PC
//! lock and the kid screen are Desktop's: `register_away`; an OS lock takes the
//! window's focus). `engaged`: a key, click, wheel or move in the last 10
//! minutes, anywhere in the window (a page in the drawer included: its input
//! comes through the window). Input is noted as a time and never notifies or
//! draws; no timer runs while nobody is there.

use gpui::*;
use serde_json::{json, Value};
use std::time::{Duration, Instant};

/// The heartbeat while active.
pub const BEAT: Duration = Duration::from_secs(25);
/// Input within this long is "engaged".
pub const ENGAGED: Duration = Duration::from_secs(600);

/// What was last sent, and what is known now.
pub struct Presence {
    /// The window has the focus.
    focused: bool,
    /// A panel window of ours has it (windows spec 3.10): its window and project.
    panel: Option<(WindowId, String)>,
    /// The socket is up.
    online: bool,
    project: String,
    last_input: Instant,
    sent: Option<(bool, String)>,
    /// Bumped when the heartbeat stops (a sleeping beat of an older run ends).
    beat_gen: u64,
    beating: bool,
    /// Desktop's lock screens (the PC lock, the kid screen): nobody is there.
    away: Option<Box<dyn Fn(&App) -> bool>>,
}

impl Global for Presence {}

impl Default for Presence {
    fn default() -> Self { Presence { focused: false, panel: None, online: false, project: String::new(), last_input: Instant::now(), sent: None, beat_gen: 0, beating: false, away: None } }
}

/// The message for these facts (the web's).
pub fn message(active: bool, engaged: bool, project: &str) -> Value {
    json!({ "type": "presence", "active": active, "engaged": engaged, "project": project })
}

fn state(cx: &mut App) -> &mut Presence { cx.default_global::<Presence>() }

fn active(cx: &App) -> bool {
    let Some(p) = cx.try_global::<Presence>() else { return false };
    (p.focused || p.panel.is_some()) && !p.away.as_ref().is_some_and(|f| f(cx))
}

/// The project of the window with the focus: a panel window's, else the main one's.
fn shown(p: &Presence) -> String { p.panel.as_ref().map(|(_, pr)| pr.clone()).unwrap_or_else(|| p.project.clone()) }

/// Report what is true now; `force` sends it even when nothing changed (a new
/// socket, the heartbeat). What it would send, for the tests.
pub fn report(force: bool, cx: &mut App) -> Option<Value> {
    let act = active(cx);
    let p = state(cx);
    if !p.online { p.sent = None; return None; }
    let now = (act, shown(p));
    if !force && p.sent.as_ref() == Some(&now) { return None; }
    let engaged = act && p.last_input.elapsed() < ENGAGED;
    let msg = message(act, engaged, &now.1);
    p.sent = Some(now);
    crate::ws_send(cx, &msg);
    beat(act, cx);
    Some(msg)
}

/// The heartbeat runs while active and stops when not (never while away).
fn beat(on: bool, cx: &mut App) {
    let p = state(cx);
    if !on { if p.beating { p.beating = false; p.beat_gen += 1; } return; }
    if p.beating { return; }
    p.beating = true;
    let g = p.beat_gen;
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(BEAT).await;
        let _ = cx.update(|cx| {
            let p = state(cx);
            if p.beat_gen != g || !p.beating { return; }
            p.beating = false;
            // Still active: report() starts the next beat.
            report(true, cx);
        });
    }).detach();
}

/// A key, click, wheel or move in the window: noted, nothing else.
pub fn note_input(cx: &mut App) { if cx.has_global::<Presence>() { cx.global_mut::<Presence>().last_input = Instant::now(); } }

/// The window gained or lost the focus.
pub fn set_focused(on: bool, cx: &mut App) {
    if state(cx).focused == on { return; }
    state(cx).focused = on;
    if on { note_input(cx); }
    report(false, cx);
}

/// A panel window gained or lost the focus (any of our windows counts, with
/// its own project).
pub fn set_panel_focused(id: WindowId, project: &str, on: bool, cx: &mut App) {
    let p = state(cx);
    let was = p.panel.clone();
    if on { p.panel = Some((id, project.to_string())); } else if p.panel.as_ref().is_some_and(|(w, _)| *w == id) { p.panel = None; }
    if p.panel == was { return; }
    if on { note_input(cx); }
    report(false, cx);
}

/// The open project changed.
pub fn set_project(alias: &str, cx: &mut App) {
    if state(cx).project == alias { return; }
    state(cx).project = alias.to_string();
    report(false, cx);
}

/// The socket came up (re-assert on a fresh one) or went down.
pub fn set_online(on: bool, cx: &mut App) {
    if state(cx).online == on { return; }
    state(cx).online = on;
    if on { report(true, cx); } else { beat(false, cx); state(cx).sent = None; }
}

/// Desktop's lock screens: while `f` says true nobody is there. Desktop calls
/// `away_changed` when one goes up or down.
pub fn register_away(cx: &mut App, f: impl Fn(&App) -> bool + 'static) { state(cx).away = Some(Box::new(f)); }
pub fn away_changed(cx: &mut App) { report(false, cx); }

/// For the driver: what is known and what was last sent.
pub fn props(cx: &App) -> Value {
    let Some(p) = cx.try_global::<Presence>() else { return Value::Null };
    json!({ "active": active(cx), "focused": p.focused, "online": p.online, "project": p.project, "beating": p.beating,
        "inputAgoMs": p.last_input.elapsed().as_millis() as u64, "sent": p.sent.as_ref().map(|(a, pr)| json!({ "active": a, "project": pr })) })
}

#[cfg(test)]
mod tests {
    use super::{away_changed, message, props, register_away, report, set_focused, set_online, set_project, state, BEAT};
    use gpui::TestAppContext;
    use serde_json::{json, Value};
    use std::time::Duration;

    #[gpui::test]
    fn sent_on_a_change_a_new_socket_and_a_beat_only_while_active(cx: &mut TestAppContext) {
        // Offline: nothing is sent.
        assert!(cx.update(|cx| { set_focused(true, cx); report(true, cx) }).is_none());
        // A new socket re-asserts.
        cx.update(|cx| set_online(true, cx));
        let sent = cx.update(|cx| props(cx));
        assert_eq!(sent["sent"], json!({ "active": true, "project": "" }));
        assert_eq!(sent["beating"], json!(true));
        // Nothing changed: nothing sent; the project changes: sent, engaged (input just now).
        assert!(cx.update(|cx| report(false, cx)).is_none());
        cx.update(|cx| set_project("atlas", cx));
        assert_eq!(cx.update(|cx| props(cx))["sent"]["project"], json!("atlas"));
        assert_eq!(cx.update(|cx| report(true, cx)).unwrap(), message(true, true, "atlas"));
        // The beat: one 25 s later, while active.
        cx.update(|cx| state(cx).sent = None);
        cx.executor().advance_clock(BEAT + Duration::from_millis(10));
        cx.run_until_parked();
        assert_eq!(cx.update(|cx| props(cx))["sent"]["active"], json!(true));
        // A lock screen up: not active, and the beat stops.
        cx.update(|cx| { register_away(cx, |_| true); away_changed(cx); });
        let p = cx.update(|cx| props(cx));
        assert_eq!((p["active"].clone(), p["beating"].clone(), p["sent"]["active"].clone()), (json!(false), json!(false), json!(false)));
        cx.update(|cx| state(cx).sent = None);
        cx.executor().advance_clock(BEAT * 4);
        cx.run_until_parked();
        assert_eq!(cx.update(|cx| props(cx))["sent"], Value::Null, "no beat while away");
        // Back, the window loses the focus: not active.
        cx.update(|cx| { register_away(cx, |_| false); set_focused(false, cx); });
        assert_eq!(cx.update(|cx| props(cx))["sent"]["active"], json!(false));
    }
}
