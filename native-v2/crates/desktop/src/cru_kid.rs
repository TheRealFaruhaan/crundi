//! Kid mode (app/vendor/crundi-voice.js kidMode, pinPad, pinTry, kidExit,
//! kidPaused; src/webapp-html.js applyKidMode; capability 'voice-kid'): the
//! child's Cru over the whole window, left only with the grown-ups' PIN.
//!
//! The state comes from GET /api/voice/kid at sign-in and the server's
//! `voice-kid` event (and the voice socket's `kid`). The server says where
//! the kid screen goes (capability `voice-kid-screen`: `screen: { page,
//! device, kind }`, `page` the id this client sends on /ws and with each of
//! Cru's turns): its page here, and this PC is the child's device and opens
//! it, however kid mode was started (Cru asked on the phone, the phone's
//! "Start kid mode on the PC"). A state without a page (an older server, or
//! one started by an older client) goes as before: the kid screen opens on
//! the device that started kid mode (kept in the config folder:
//! kid-device). "Off" closes it anywhere.
//!
//! The kid-device file holds the page id the server named (F16): a run of
//! this client makes a new id, so after a crash, a kill or the PC's restart
//! the server still names the old one, and that one is this PC all the
//! same. And it brings the kid screen back at once, locked, when the client
//! starts again (`resume`), before the server is asked or even reached; the
//! saved login is then asked again by itself until the server answers
//! (nobody can press Try again under the kid screen). A PC that never comes
//! back: the parent ends kid mode from another device (the card's "End kid
//! mode"); this one, back at last, hears it is off and lets go.
//!
//! The file is the server's that started kid mode, beside the page (F56):
//! another server's state neither ends it nor removes the file, and signed
//! in to another server the kid screen steps down with the file kept; back
//! on the first one, with kid mode still on there, it is up and locked again.
//! A file of an older client, with no server, counts as this server's.
//!
//! A server that answers but takes no login (none saved, the saved one
//! refused, a sign-in that ended by itself): the kid screen steps aside for
//! the sign-in page (`sign_in_first`), the only thing there is to use; kid
//! mode stays on for all else (the panel windows shut, the tray's actions
//! and Cru held, the file kept). Signed in, it is up again before anything
//! else is drawn (`signed_in`), and the server's state then says whether it
//! goes on (F36). A server not reached: it stays up. The tray's "Kid mode" starts it
//! here (POST /api/voice/kid/start { by: "tray", page }).
//!
//! The PIN is typed into `w::PinPad` (cru_kid_ui.rs `pad`), the lock's too:
//! the digits stay in it and go to POST /api/voice/kid/exit alone. A wrong
//! one is told in words; too many, and the pad is dead until the server
//! takes one again.

use crate::{cru, cru_kid_ui, ctx as kit};
use crundi_widgets as w;
use serde_json::{json, Value};
use std::{cell::RefCell, time::{Duration, Instant}};

/// The PIN pad closes by itself after this long.
pub const PIN_OPEN: Duration = Duration::from_secs(60);

#[derive(Default)]
pub struct Kid {
    pub on: bool,
    pub paused: bool,
    pub muted: bool,
    /// The pad opened then.
    pub pin_at: Option<Instant>,
    /// A mark for each digit typed (cru_ui.rs reads how many); never the digits.
    pub pin: String,
    pub pin_err: String,
    /// Too many tries: until when the server takes no PIN.
    until: Option<Instant>,
    /// Stepped aside for the sign-in page (F36): kid mode on, its screen not shown.
    pub signin: bool,
}

thread_local! { static K: RefCell<Kid> = RefCell::new(Kid::default()); }
pub fn with<R>(f: impl FnOnce(&mut Kid) -> R) -> R { K.with(|k| f(&mut k.borrow_mut())) }
pub fn on() -> bool { with(|k| k.on) }

fn device_file() -> std::path::PathBuf { crundi_core::store::config_dir().join("kid-device") }
/// The server this client signs in to (the saved login's; at start, before it is reached).
fn this_server() -> String { crundi_core::store::load().server }
/// The kid-device file's words: the page the server named for this PC, and
/// that server ("1" or a page alone, from a client before F16 or F56: no
/// page kept, or no server: this server's all the same).
pub fn parse_device(text: &str) -> (String, Option<String>) {
    let mut lines = text.lines().map(str::trim);
    let page = lines.next().unwrap_or("").to_string();
    let server = lines.next().filter(|s| !s.is_empty()).map(str::to_string);
    (page, server)
}
/// Whether a file kept for `kept` (none: an older client's) belongs to the server `here`.
pub fn same_server(kept: Option<&str>, here: &str) -> bool {
    kept.is_none_or(|k| k.trim_end_matches('/') == here.trim_end_matches('/'))
}
/// The file as kept, if it belongs to the server this client signs in to.
fn device_here() -> Option<String> {
    let (page, server) = parse_device(&std::fs::read_to_string(device_file()).ok()?);
    same_server(server.as_deref(), &this_server()).then_some(page)
}
/// This PC is the kid device for this server (another server's file is not).
fn kid_device() -> bool { device_here().is_some() }
/// The page the server named for this PC, as kept for this server.
fn device_page() -> Option<String> { device_here() }
/// This PC is the kid device for this server, shown as `page` (the server's
/// name for it), or no longer: only this server's file goes (F56).
fn mark_device(page: Option<&str>) {
    match page {
        Some(p) => {
            let text = format!("{p}\n{}", this_server());
            if std::fs::read_to_string(device_file()).ok().as_deref() != Some(text.as_str()) { let _ = std::fs::write(device_file(), text); }
        }
        None => if kid_device() { let _ = std::fs::remove_file(device_file()); },
    }
}

/// At sign-in: what kid mode is now.
pub fn load() {
    kit::call(|api| api.get("/api/voice/kid"), |r| if let Ok(v) = r { if kit::truthy(&v["ok"]) { state(&v); } });
}

/// Where the server says the kid screen goes, as seen from the client whose page is `me`.
#[derive(Debug, PartialEq)]
pub enum Screen { Here, Elsewhere, Unsaid }

/// `me` this run's page, `mine` the one the server named for this PC before (the kid-device file).
pub fn screen_of(st: &Value, me: &str, mine: Option<&str>) -> Screen {
    match st.get("screen").and_then(|s| s.get("page")).and_then(|p| p.as_str()) {
        Some(p) if !p.is_empty() && (p == me || mine == Some(p)) => Screen::Here,
        Some(p) if !p.is_empty() => Screen::Elsewhere,
        _ => Screen::Unsaid,
    }
}

/// Kid mode's state from the server: on (here, when this is the kid device), off, paused.
pub fn state(st: &Value) {
    let on = kit::truthy(st.get("on").unwrap_or(&Value::Null));
    if !on { mark_device(None); if with(|k| k.on) { exit(); } return; }
    let named = st.get("screen").and_then(|s| s.get("page")).and_then(|p| p.as_str()).unwrap_or("").to_string();
    match screen_of(st, crundi_core::api::page_id(), device_page().as_deref()) {
        // This client was named (this run, or this PC in a run before): it is the child's device, whoever started it.
        Screen::Here => mark_device(Some(&named)),
        // Another one was: not this PC (a kid screen already up here stays up: never a child let out by a message).
        Screen::Elsewhere => if !with(|k| k.on) { mark_device(None); return; },
        Screen::Unsaid => {}
    }
    if !kid_device() { return; }
    up();
    paused(kit::truthy(st.get("paused").unwrap_or(&Value::Null)));
    cru::render();
}

/// The kid screen up, over everything, the window locked (once).
fn up() {
    if with(|k| k.on) { return; }
    with(|k| { k.on = true; k.pin_at = None; k.pin.clear(); k.pin_err.clear(); });
    // The window locked to the kid screen (app/main.js kidLockWindow).
    kit::lock_window(true);
    // An open dialog stays under the kid screen, as the web's (F231); its keys are held (F228).
    if cru::with(|c| c.open) { cru::close(); }
    cru::open(false);
}

/// The server answered and no login stands: the kid screen steps aside for
/// the sign-in page, nothing else to be used there (kid mode stays on: the
/// panel windows shut, the tray held, Cru closed and held).
pub fn sign_in_first() {
    if !on() || with(|k| k.signin) { return; }
    with(|k| { k.signin = true; k.pin_at = None; k.pin.clear(); k.pin_err.clear(); });
    kit::on_app(|_, cx| cru_kid_ui::let_go(cx));
    if !crate::pclock::on() { kit::lock_window(false); }
    // (`close` keeps the kid screen; this is the one way it steps aside.)
    if cru::with(|c| c.open) { cru::shut(); }
    cru::render();
}
/// Waiting for the sign-in, the kid screen aside.
pub fn waiting_sign_in() -> bool { with(|k| k.on && k.signin) }

/// Signed in (before anything of the app is drawn): the kid screen up again
/// if it stepped aside for the sign-in; the server's state follows.
/// Signed in to another server than the one kid mode is on (F56): the kid
/// screen steps down, the file kept for that one.
pub fn signed_in() {
    let aside = with(|k| std::mem::take(&mut k.signin));
    if kid_device() {
        if aside { with(|k| k.on = false); }
        up();
    } else if aside || on() {
        down();
        return;
    }
    cru::render();
}

/// Started again on the kid device (the client killed or crashed, the PC
/// restarted, with the kid screen up): the kid screen at once, locked,
/// before the server is asked or reached (F16). Its state, when it comes,
/// says whether it goes on.
pub fn resume() {
    if !kid_device() { return; }
    up();
    cru::render();
}

/// A grown-up paused it from another device: the break scene, a video paused, the mic and the speaker off.
fn paused(on: bool) {
    if with(|k| k.paused == on) { return; }
    with(|k| k.paused = on);
    if !on {
        // Back to the microphone, or to the typing box; muted, it stays off.
        if cru::with(|c| c.keyboard) { cru::with(|c| if c.unavailable.is_empty() { c.phase = "listen".into(); }); cru::render(); } else if with(|k| !k.muted) { cru::listen(); }
        return;
    }
    if crate::cru_screen::video_playing() { crate::cru_screen::talk_over_video(); }
    cru::stop();
    // The typing box lets the keys go: a break takes no words.
    if !pin_shown() { kit::on_app(|win, cx| cru_kid_ui::keys_back(win, cx)); }
}

/// The tray's "Kid mode".
pub fn start(by: &str) {
    let body = json!({ "by": by, "page": crundi_core::api::page_id() });
    kit::call(move |api| api.post("/api/voice/kid/start", &body), |r| match r {
        Ok(v) if kit::truthy(&v["ok"]) => { mark_device(Some(crundi_core::api::page_id())); state(&v); }
        Ok(v) => kit::toast_error(&Some(kit::s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "Kid mode needs a PIN: set one in Settings, PIN and PC lock".into())),
        Err(_) => kit::toast_error("Kid mode needs a PIN: set one in Settings, PIN and PC lock"),
    });
}

/// The grown-ups' lock: the PIN pad, with the keys (it closes after a minute).
pub fn pin_open() {
    if !on() { return; }
    let dead = dead();
    with(|k| { k.pin_at = Some(Instant::now()); k.pin.clear(); if !dead { k.pin_err.clear(); } });
    crundi_webview::later(PIN_OPEN, || if with(|k| k.pin_at.is_some_and(|t| t.elapsed() >= PIN_OPEN)) { pin_close(); });
    kit::on_app(move |win, cx| {
        let pad = cru_kid_ui::pad(cx);
        pad.update(cx, |p, cx| { if !dead { p.clear(cx); } p.take_keys(win, cx); });
    });
    cru::render();
}

pub fn pin_close() {
    with(|k| { k.pin_at = None; k.pin.clear(); });
    kit::on_app(|win, cx| cru_kid_ui::keys_back(win, cx));
    cru::render();
}
pub fn pin_shown() -> bool { with(|k| k.pin_at.is_some()) }

/// Too many tries: the pad takes nothing for now.
fn dead() -> bool { with(|k| k.until.is_some_and(|t| t > Instant::now())) }

/// What the pad says: a digit more or less, a PIN to try, its dead time over.
pub fn pad_event(ev: &w::PinEvent, typed: usize) {
    match ev {
        w::PinEvent::Enter(pin) => leave(pin.digits()),
        w::PinEvent::Typed | w::PinEvent::Alive => with(|k| { k.pin = "-".repeat(typed); k.pin_err.clear(); k.until = None; }),
    }
}

/// A key of the pad: a digit, "Back", or "OK" (the test driver's).
pub fn pin_key(key: &str) {
    let key = key.to_string();
    kit::on_app(move |_, cx| if pin_shown() { cru_kid_ui::pad(cx).update(cx, |p, cx| p.press(&key, cx)) });
}

/// For cru_ui.rs's PIN box of before, which this screen no longer has: the pad holds the PIN itself.
pub fn set_pin(_: &str) {}
pub fn pin_try() { pin_key("OK"); }

/// The PIN typed: out of kid mode, or why not.
fn leave(pin: &str) {
    let body = json!({ "pin": pin });
    kit::call(move |api| api.post("/api/voice/kid/exit", &body), |r| match r {
        Ok(v) if kit::truthy(&v["ok"]) => exit(),
        Ok(v) => refused(Some(kit::s(&v, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "That is not the PIN".into())),
        Err(e) => refused(crate::pclock::error_words(&e).unwrap_or_else(|| "Could not reach the server".into())),
    });
}

/// Not the PIN, or too many tries: the server's words under the pad.
fn refused(words: String) {
    let long = crate::pclock::dead_time(&words);
    with(|k| { k.pin.clear(); k.pin_err = words.clone(); k.until = long.map(|d| Instant::now() + d); });
    kit::on_app(move |_, cx| cru_kid_ui::pad(cx).update(cx, |p, cx| match long { Some(d) => p.dead_for(d, words, cx), None => p.say(words, cx) }));
}

/// Kid mode is over (the PIN, or another screen ended it).
pub fn exit() {
    mark_device(None);
    down();
}

/// The kid screen down, the window let go (the file as it is).
fn down() {
    with(|k| *k = Kid::default());
    kit::on_app(|_, cx| cru_kid_ui::let_go(cx));
    if !crate::pclock::on() { kit::lock_window(false); }
    if cru::with(|c| c.open) { cru::close(); }
    cru::render();
}

/// The kid screen's mute: the microphone off (and on again).
pub fn mute() {
    let m = with(|k| { k.muted = !k.muted; k.muted });
    if m { cru::stop(); } else { cru::listen(); }
    cru::render();
}

pub fn props() -> Value {
    with(|k| json!({ "on": k.on, "signin": k.signin, "paused": k.paused, "muted": k.muted, "pin": k.pin_at.is_some(), "pinLen": k.pin.len(), "pinError": k.pin_err, "pinDead": k.until.is_some_and(|t| t > Instant::now()) }))
}

/// For the test driver: this PC is the kid device (as a start from its tray).
pub fn test_mark(on: bool) { mark_device(on.then(crundi_core::api::page_id)); }

#[cfg(test)]
mod tests {
    use super::{screen_of, Screen};
    use serde_json::json;

    #[test]
    fn the_server_names_the_page_that_shows_the_kid_screen() {
        let on = |screen: serde_json::Value| json!({ "ok": true, "on": true, "screen": screen });
        assert_eq!(screen_of(&on(json!({ "page": "pgme", "device": "farhan-RP-15", "kind": "pc" })), "pgme", None), Screen::Here);
        assert_eq!(screen_of(&on(json!({ "page": "pgother", "device": "office", "kind": "pc" })), "pgme", None), Screen::Elsewhere);
        // Started by an older client, or a browser's own: not said (as before).
        assert_eq!(screen_of(&on(json!({ "page": "", "device": "", "kind": "" })), "pgme", None), Screen::Unsaid);
        // An older server: no `screen` at all.
        assert_eq!(screen_of(&json!({ "ok": true, "on": true }), "pgme", None), Screen::Unsaid);
        // F16: a run before named this PC (the kid-device file keeps its page): this run, with a new page, is it all the same.
        assert_eq!(screen_of(&on(json!({ "page": "pgbefore", "device": "farhan-RP-15", "kind": "pc" })), "pgnow", Some("pgbefore")), Screen::Here);
        assert_eq!(screen_of(&on(json!({ "page": "pgother", "device": "office", "kind": "pc" })), "pgnow", Some("pgbefore")), Screen::Elsewhere);
    }

    #[test]
    fn the_kid_device_file_is_the_servers_that_started_kid_mode() {
        use super::{parse_device, same_server};
        // F56: the page and the server it was named by.
        assert_eq!(parse_device("pgme\nhttp://a:4770\n"), ("pgme".into(), Some("http://a:4770".into())));
        assert!(same_server(Some("http://a:4770"), "http://a:4770/"));
        assert!(!same_server(Some("http://a:4770"), "http://b:4772"));
        // An older client's file (a page alone, or "1"): this server's, whichever.
        assert_eq!(parse_device("pgold"), ("pgold".into(), None));
        assert_eq!(parse_device("1\n"), ("1".into(), None));
        assert!(same_server(None, "http://b:4772"));
    }
}
