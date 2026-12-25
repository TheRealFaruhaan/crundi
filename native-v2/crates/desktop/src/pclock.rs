//! The PC lock (capability 'pc-lock'; src/webapp-html.js applyPcLock, the
//! #pc-lock screen; app/main.js pcLockAsk, the auto lock, wirePcLockKeys):
//! this app's window locked behind the owner's PIN (the kid mode PIN).
//! "visible": the app stays in view under a clear sheet that takes every
//! press, with a strip at the foot (Locked, the PIN, Unlock); "full": the
//! time, the date and the PIN pad on the app's darkest ground (the web's
//! app/vendor/crundi-kid.js `lock`, src/design-system/kid.css). "Hey Cru"
//! works as always: Cru's screen is an overlay above this one.
//!
//! The PIN pad is `w::PinPad`, the kid screen's too: the digits stay in it.
//! A wrong PIN is told in words; too many tries, and the pad is dead until
//! the server takes one again. Nothing moves; the clock is written by one
//! timer, for the next full minute.
//!
//! The state is the server's: GET /api/lock at sign-in, the `pc-lock` event
//! (SSE) and the desktop socket's { type: "pc-lock", lock }. The tray's
//! "Lock (visible)" / "Lock (full)", Ctrl+Shift+L and Super+Shift+L ask
//! POST /api/lock/start; the PIN goes to POST /api/lock/unlock. While it is
//! locked the window is locked as kid mode's (`ctx::lock_window`).
//!
//! Auto lock ({ on, minutes, mode } from the server): after that long with
//! no keyboard or mouse anywhere on the PC (or when the OS's screen locks),
//! once per idle stretch. The idle time is read on a thread of its own every
//! 15 s, and only while auto lock is on (`idle.rs`); the UI hears of it only
//! when it fires.

use crate::{ctx, cru_kid};
use chrono::{DateTime, Local};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::RefCell, time::{Duration, Instant}};

#[derive(Clone, Default, PartialEq, Debug)]
pub struct Lock {
    pub on: bool,
    /// "visible" or "full".
    pub mode: String,
    pub err: String,
    /// Bumped by a PIN the server refused.
    pub tries: u32,
    /// Too many tries: until when the server takes no PIN.
    pub until: Option<Instant>,
    pub auto: Auto,
    /// There is a PIN, as last told (the server tells nobody of a new one).
    pub pin_set: bool,
    /// When it was locked (ms), and by what: "settings", "tray", "shortcut", "phone", "auto".
    pub since: i64,
    pub by: String,
    /// The minutes the auto lock can take.
    pub auto_minutes: Vec<u64>,
}

impl Lock {
    /// Its screen shows the time.
    fn clock(&self) -> bool { self.on && self.mode == "full" }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Auto { pub on: bool, pub minutes: u64, pub mode: String }
impl Default for Auto { fn default() -> Self { Auto { on: false, minutes: 10, mode: "full".into() } } }

thread_local! { static L: RefCell<Lock> = RefCell::new(Lock::default()); }
pub fn with<R>(f: impl FnOnce(&mut Lock) -> R) -> R { L.with(|l| f(&mut l.borrow_mut())) }
pub fn on() -> bool { with(|l| l.on) }

/// The error the web shows when the server says no without a reason.
pub const NEEDS_PIN: &str = "The PC lock needs your PIN: set it in Settings, PIN and PC lock";

/// At sign-in: the lock as the server keeps it (a restarted app locks again).
/// Answered either way, the lock's state is known (panel windows wait for it, S4).
pub fn load() {
    KNOWN.set(false);
    ctx::call(|api| api.get("/api/lock"), |r| {
        KNOWN.set(true);
        ctx::dirty();
        let Ok(st) = r else { return };
        if !ctx::truthy(&st["ok"]) { return; }
        if ctx::truthy(&st["on"]) { apply(&st); } else { keep(&st); set_auto(&st["auto"]); }
    });
}

thread_local! { static KNOWN: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }

/// The server has said whether it is locked, since the last sign-in.
pub fn known() -> bool { KNOWN.get() }

/// The server's lock state (its `pc-lock` event, an answer).
pub fn apply(st: &Value) {
    keep(st);
    set_auto(&st["auto"]);
    let on = ctx::truthy(st.get("on").unwrap_or(&Value::Null));
    let was = on_now();
    if !on {
        with(|l| { l.on = false; l.err.clear(); l.until = None; });
        if was && !cru_kid::on() { ctx::lock_window(false); }
        ctx::dirty();
        return;
    }
    let mode = if ctx::s(st, "mode") == "visible" { "visible" } else { "full" };
    with(|l| { l.on = true; l.mode = mode.into(); });
    ctx::lock_window(true);
    ctx::dirty();
}
fn on_now() -> bool { on() }

/// What the state says beside the lock itself (an answer without a part of it leaves that).
fn keep(st: &Value) {
    with(|l| {
        if let Some(p) = st["pinSet"].as_bool() { l.pin_set = p; }
        if let Some(t) = st["since"].as_i64() { l.since = t; }
        if let Some(b) = st["by"].as_str() { l.by = b.into(); }
        if let Some(m) = st["autoMinutes"].as_array() { l.auto_minutes = m.iter().filter_map(Value::as_u64).collect(); }
    });
}

fn set_auto(a: &Value) {
    if !a.is_object() { return; }
    let auto = Auto {
        on: a["on"].as_bool().unwrap_or(false),
        minutes: a["minutes"].as_u64().unwrap_or(10).max(1),
        mode: if ctx::s(a, "mode") == "visible" { "visible".into() } else { "full".into() },
    };
    with(|l| l.auto = auto.clone());
    crate::idle::set(auto.on, Duration::from_secs(auto.minutes * 60));
}

/// The tray's items, the shortcuts, the auto lock: ask the server to lock
/// ("visible" or "full"; `by` "shortcut", "tray" or "auto"). Not while kid
/// mode holds the window, nor when it is already locked.
pub fn ask(mode: &str, by: &str) {
    if cru_kid::on() { return; }
    ctx::raise();
    if on() { return; }
    let body = json!({ "mode": if mode == "visible" { "visible" } else { "full" }, "by": if matches!(by, "auto" | "tray") { by } else { "shortcut" } });
    ctx::call(move |api| api.post("/api/lock/start", &body), |r| match r {
        Ok(d) if ctx::truthy(&d["ok"]) => apply(&d),
        Ok(d) => ctx::toast_error(&Some(ctx::s(&d, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| NEEDS_PIN.into())),
        // The server's refusal comes as an error with its words.
        Err(e) => ctx::toast_error(&error_words(&e).unwrap_or_else(|| NEEDS_PIN.into())),
    });
}

/// An API error's own words (the body's "error"), when the server gave them.
pub(crate) fn error_words(e: &str) -> Option<String> {
    let generic = e.is_empty() || e.starts_with("The server answered") || e.starts_with("Cannot reach") || e.starts_with("Signed out") || e.starts_with("Not supported");
    (!generic).then(|| e.to_string())
}

/// How long the server takes no PIN, by its own words ("Too many tries. Try again in 28 seconds.").
pub(crate) fn dead_time(words: &str) -> Option<Duration> {
    let rest = words.strip_prefix("Too many tries")?;
    let n: String = rest.chars().skip_while(|c| !c.is_ascii_digit()).take_while(|c| c.is_ascii_digit()).collect();
    n.parse().ok().filter(|n| *n > 0).map(Duration::from_secs)
}

/// The PIN typed: unlocked, or the server's reason ("That is not the PIN",
/// "Too many tries…").
pub fn try_pin(pin: &str) {
    let pin = pin.trim().to_string();
    if pin.is_empty() { return; }
    let body = json!({ "pin": pin });
    ctx::call(move |api| api.post("/api/lock/unlock", &body), |r| match r {
        Ok(d) if ctx::truthy(&d["ok"]) => apply(&d),
        Ok(d) => wrong(Some(ctx::s(&d, "error")).filter(|e| !e.is_empty()).unwrap_or_else(|| "That did not work".into())),
        Err(e) => wrong(error_words(&e).unwrap_or_else(|| "That did not work".into())),
    });
}

fn wrong(err: String) {
    with(|l| { l.until = dead_time(&err).map(|d| Instant::now() + d); l.err = err; l.tries += 1; });
    ctx::dirty();
}

fn clear_error() { if with(|l| !l.err.is_empty() || l.until.is_some()) { with(|l| { l.err.clear(); l.until = None; }); ctx::dirty(); } }

pub fn props() -> Value {
    let typed = TYPED.get();
    with(|l| json!({ "on": l.on, "mode": l.mode, "error": l.err, "tries": l.tries, "dead": l.until.is_some_and(|t| t > Instant::now()), "auto": { "on": l.auto.on, "minutes": l.auto.minutes, "mode": l.auto.mode }, "idleWatch": crate::idle::watching(), "pinLen": typed,
        "pinSet": l.pin_set, "since": l.since, "by": l.by, "autoMinutes": l.auto_minutes }))
}

// ─── The lock screen (#pc-lock) ───

// How many digits stand on its pad, for the driver (never which).
thread_local! { static TYPED: std::cell::Cell<usize> = const { std::cell::Cell::new(0) }; }

/// The clock: 13:40, on every PC (the web's DS.dateText), and the date under it: "Wednesday 23 December".
fn clock_words(t: &DateTime<Local>) -> (String, String) { (t.format("%H:%M").to_string(), t.format("%A %-d %B").to_string()) }

/// From now to the next full minute (a hair into it, as the web's).
fn to_next_minute(t: &DateTime<Local>) -> Duration { Duration::from_millis((60_000 - t.timestamp_millis().rem_euclid(60_000)) as u64 + 20) }

/// The keys of Cru's screen while it is open here: typing, editing words, push to talk.
pub(crate) fn hers(k: &Keystroke) -> bool {
    const EDIT: [&str; 19] = ["a", "c", "v", "x", "z", "y", "backspace", "delete", "left", "right", "up", "down", "home", "end", "enter", "space", "control", "alt", "shift"];
    let m = &k.modifiers;
    if k.key == "tab" { return false; }
    !(m.control || m.platform || m.alt) || EDIT.contains(&k.key.as_str()) || (m.alt && !m.control && !m.platform && k.key_char.is_some())
}

/// The screen over the window while locked (an overlay under Cru's).
pub struct PcLockScreen {
    copy: Lock,
    pad: Entity<w::PinPad>,
    /// What the clock says; written again at each full minute, only while the full lock is on.
    time: (String, String),
    /// The one timer, for the next full minute (let go, it does not fire).
    clock: Option<Task<()>>,
    /// "Hey Cru" listens on this PC.
    hey: bool,
    /// The window the keys are watched in (again for a window the tray's × closed and Open made).
    win: Option<AnyWindowHandle>,
    _subs: Vec<Subscription>,
}

impl PcLockScreen {
    pub fn new(cx: &mut Context<Self>) -> Self {
        let pad = cx.new(|cx| w::PinPad::new(w::PinLook::Lock, cx));
        cx.subscribe(&pad, |_, pad, ev: &w::PinEvent, cx| {
            TYPED.set(pad.read(cx).len());
            match ev {
                w::PinEvent::Enter(pin) => try_pin(pin.digits()),
                w::PinEvent::Typed | w::PinEvent::Alive => clear_error(),
            }
        }).detach();
        PcLockScreen { copy: Lock::default(), pad, time: Default::default(), clock: None, hey: false, win: None, _subs: vec![] }
    }

    /// With the window: the keys stay in the lock (F248; the web drops every key whose target is outside
    /// #pc-lock). The pad keeps them while it has the focus (Tab too); a key with the focus anywhere else
    /// is the pad's before any binding, and puts the focus back. Cru's screen over the lock keeps its keys (`hers`).
    pub fn attach(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let win = window.window_handle();
        if self.win == Some(win) { return; }
        self.win = Some(win);
        self._subs.clear();
        let pad = self.pad.clone();
        self._subs.push(cx.intercept_keystrokes(move |ev, window, cx| {
            if !on() || window.window_handle() != win { return; }
            if crate::cru::with(|c| c.open) { if !hers(&ev.keystroke) { cx.stop_propagation(); } return; }
            let f = pad.read(cx).focus_handle(cx);
            if f.is_focused(window) { return; }
            cx.stop_propagation();
            window.focus(&f, cx);
            pad.update(cx, |p, cx| p.stroke(&ev.keystroke, cx));
        }));
    }

    /// The pump: the copy taken again; notified only when it moved.
    pub fn pump(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let now = with(|l| l.clone());
        // Something under the lock (a dialog that opened, Cru's screen as it closed) had the focus.
        if now.on && !crate::cru::with(|c| c.open) && !self.pin_focused(window, cx) { let f = self.pad.read(cx).focus_handle(cx); window.focus(&f, cx); }
        let hey = now.on && crate::wake::status()["enabled"] == true;
        if now == self.copy && hey == self.hey { return; }
        self.hey = hey;
        let look = if now.mode == "visible" { w::PinLook::Strip } else { w::PinLook::Lock };
        let (turned, refused) = (now.on != self.copy.on, now.tries != self.copy.tries);
        // The clock starts with the full lock, also where a visible one turned into it.
        let (clock, had) = (now.clock(), self.copy.clock());
        self.copy = now;
        if turned && self.copy.on { w::menu_close(window, cx); }
        let (err, until) = (self.copy.err.clone(), self.copy.until);
        self.pad.update(cx, |p, cx| {
            p.set_look(look, cx);
            if turned { p.clear(cx); }
            if refused { match until { Some(t) => p.dead_for(t.saturating_duration_since(Instant::now()), err, cx), None => p.say(err, cx) } }
        });
        TYPED.set(self.pad.read(cx).len());
        if clock && !had { self.tick(cx); } else if !clock { self.clock = None; }
        cx.notify();
    }

    /// The clock is written, and once more at the next full minute.
    fn tick(&mut self, cx: &mut Context<Self>) {
        let now = Local::now();
        self.time = clock_words(&now);
        let wait = to_next_minute(&now);
        self.clock = Some(cx.spawn(async move |this, cx| {
            cx.background_executor().timer(wait).await;
            let _ = this.update(cx, |s, cx| if s.copy.clock() { s.tick(cx); cx.notify(); });
        }));
    }

    /// The driver's state: the PIN box has the keys (F253: no Tab takes them to the title bar).
    pub fn pin_focused(&self, window: &Window, cx: &App) -> bool { self.pad.read(cx).focus_handle(cx).is_focused(window) }

    /// A key of the pad (the driver's; `w::pin_pad::KEYS`).
    pub fn press(&self, key: &'static str, window: &mut Window, cx: &mut App) {
        let f = self.pad.read(cx).focus_handle(cx);
        window.focus(&f, cx);
        self.pad.update(cx, |p, cx| p.press(key, cx));
    }
}

impl Render for PcLockScreen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // Above every dialog (F212): the web's z-order, the deferred layer over overlay.rs (1) and ask.rs (2).
        let body = self.body(window, cx);
        crate::top_layer(window, body)
    }
}

impl PcLockScreen {
    fn body(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if !self.copy.on { return div().id("pc-lock-off").into_any_element(); }
        crundi_core::driver::rendered("pc-lock");
        let focus = self.pad.read(cx).focus_handle(cx);
        // A press anywhere goes nowhere but back to the PIN.
        let root = div().id("pc-lock").absolute().inset_0().occlude().flex().flex_col().items_center()
            .role(Role::Dialog).aria_label("Locked").font_family(T::SANS).text_color(T::t1()).text_size(T::TX).line_height(relative(T::LH))
            .on_mouse_down(MouseButton::Left, move |_, window, cx| { cx.stop_propagation(); window.focus(&focus, cx); });
        if self.copy.mode == "visible" {
            let strip = div().flex().flex_wrap().items_center().justify_center().gap(T::S_3).w_full().px(T::S_4).py(T::S_3)
                .border_t_1().border_color(T::line_2()).bg(T::bg2())
                .child(w::icon(IconName::Lock, T::IC_TAB).text_color(T::t2()))
                .child(div().font_weight(T::W_500).child("Locked"))
                .child(self.pad.clone());
            return root.justify_end().child(strip).into_any_element();
        }
        let low = window.viewport_size().height <= T::PIN_LOW;
        root.justify_center().gap(T::S_3).px(T::S_4).py(T::S_6).bg(T::bg0())
            .child(div().font_features(FontFeatures(std::sync::Arc::new(vec![("tnum".into(), 1)]))).font_weight(T::PCL_CLOCK_W)
                .text_size(if low { T::PCL_CLOCK_LOW } else { T::PCL_CLOCK }).line_height(relative(T::PCL_CLOCK_LH)).child(self.time.0.clone()))
            .child(div().mb(if low { T::S_2 } else { T::S_6 }).text_size(T::TX_BAR).text_color(T::t2()).child(self.time.1.clone()))
            .child(self.pad.clone())
            .when(self.hey, |d| d.child(div().text_size(T::TX_META).text_color(T::t3()).child("Say Hey Cru to talk to Cru")))
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::{clock_words, dead_time, hers, to_next_minute, Duration, Keystroke};
    use chrono::{DateTime, Local};
    use chrono::TimeZone as _;

    fn at(h: u32, m: u32, s: u32, ms: u32) -> DateTime<Local> { Local.with_ymd_and_hms(2026, 12, 23, h, m, s).unwrap() + chrono::Duration::milliseconds(ms as i64) }

    #[test]
    fn the_keys_of_crus_screen() {
        let k = |s: &'static str| Keystroke::parse(s).unwrap();
        for own in ["h", "7", "shift-a", "space", "enter", "shift-enter", "escape", "backspace", "up", "ctrl-a", "ctrl-c", "ctrl-v", "ctrl-x", "ctrl-z", "ctrl-shift-z", "ctrl-left", "ctrl-backspace", "ctrl-space"] {
            assert!(hers(&k(own)), "{own}");
        }
        for other in ["tab", "shift-tab", "ctrl-tab", "ctrl-k", "ctrl-s", "ctrl-f", "ctrl-w", "ctrl-1", "ctrl-shift-l", "alt-2", "alt-f4", "super-k"] {
            assert!(!hers(&k(other)), "{other}");
        }
        // A letter that a keyboard writes with Alt is typing.
        assert!(hers(&Keystroke { key_char: Some("@".into()), ..k("alt-q") }));
    }

    #[test]
    fn the_clock_is_24_h_with_the_date_in_words() {
        assert_eq!(clock_words(&at(13, 40, 5, 0)), ("13:40".into(), "Wednesday 23 December".into()));
        assert_eq!(clock_words(&at(2, 9, 0, 0)).0, "02:09");
    }

    #[test]
    fn the_wait_is_for_the_next_full_minute() {
        assert_eq!(to_next_minute(&at(13, 40, 0, 0)), Duration::from_millis(60_020));
        assert_eq!(to_next_minute(&at(13, 40, 59, 900)), Duration::from_millis(120));
        assert_eq!(to_next_minute(&at(13, 40, 30, 0)), Duration::from_millis(30_020));
        // When it fires the clock says the next minute, wherever in this one it was set.
        for ms in (0..60_000).step_by(997) {
            let t = at(13, 40, 0, 0) + chrono::Duration::milliseconds(ms);
            assert_eq!(clock_words(&(t + chrono::Duration::from_std(to_next_minute(&t)).unwrap())).0, "13:41");
        }
    }

    #[test]
    fn how_long_the_pad_is_dead() {
        assert_eq!(dead_time("Too many tries. Try again in 28 seconds."), Some(Duration::from_secs(28)));
        assert_eq!(dead_time("Too many tries. Try again in 3600 seconds."), Some(Duration::from_secs(3600)));
        assert_eq!(dead_time("That is not the PIN"), None);
        assert_eq!(dead_time("Too many tries"), None);
    }
}
