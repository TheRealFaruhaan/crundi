//! Kid mode (app/vendor/crundi-voice.js kidMode, pinPad, pinTry, kidExit,
//! kidPaused; src/webapp-html.js applyKidMode; capability 'voice-kid'): the
//! child's Cru over the whole window, left only with the grown-ups' PIN.
//!
//! The state comes from GET /api/voice/kid at sign-in and the server's
//! `voice-kid` event (and the voice socket's `kid`). As the web, the kid
//! screen opens on the device that started kid mode (kept in the config
//! folder: kid-device); "off" closes it anywhere. The tray's "Kid mode"
//! starts it here (POST /api/voice/kid/start { by: "tray" }).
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
}

thread_local! { static K: RefCell<Kid> = RefCell::new(Kid::default()); }
pub fn with<R>(f: impl FnOnce(&mut Kid) -> R) -> R { K.with(|k| f(&mut k.borrow_mut())) }
pub fn on() -> bool { with(|k| k.on) }

fn device_file() -> std::path::PathBuf { crundi_core::store::config_dir().join("kid-device") }
fn kid_device() -> bool { device_file().exists() }
fn mark_device(on: bool) { if on { let _ = std::fs::write(device_file(), "1"); } else { let _ = std::fs::remove_file(device_file()); } }

/// At sign-in: what kid mode is now.
pub fn load() {
    kit::call(|api| api.get("/api/voice/kid"), |r| if let Ok(v) = r { if kit::truthy(&v["ok"]) { state(&v); } });
}

/// Kid mode's state from the server: on (here, when this is the kid device), off, paused.
pub fn state(st: &Value) {
    let on = kit::truthy(st.get("on").unwrap_or(&Value::Null));
    if !on { mark_device(false); if with(|k| k.on) { exit(); } return; }
    if !kid_device() { return; }
    if !with(|k| k.on) {
        with(|k| { k.on = true; k.pin_at = None; k.pin.clear(); k.pin_err.clear(); });
        // The window locked to the kid screen (app/main.js kidLockWindow).
        kit::lock_window(true);
        // An open dialog stays under the kid screen, as the web's (F231); its keys are held (F228).
        if cru::with(|c| c.open) { cru::close(); }
        cru::open(false);
    }
    paused(kit::truthy(st.get("paused").unwrap_or(&Value::Null)));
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
    let body = json!({ "by": by });
    kit::call(move |api| api.post("/api/voice/kid/start", &body), |r| match r {
        Ok(v) if kit::truthy(&v["ok"]) => { mark_device(true); state(&v); }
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
    mark_device(false);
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
    with(|k| json!({ "on": k.on, "paused": k.paused, "muted": k.muted, "pin": k.pin_at.is_some(), "pinLen": k.pin.len(), "pinError": k.pin_err, "pinDead": k.until.is_some_and(|t| t > Instant::now()) }))
}

/// For the test driver: this PC is the kid device (as a start from its tray).
pub fn test_mark(on: bool) { mark_device(on); }
