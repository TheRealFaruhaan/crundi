//! A secret's PIN or passphrase, asked for one at a time before a run gets
//! it, and a new lock for one that was sealed with an old PIN
//! (crundi-secret-lock.js). Neither is ever written out, kept, or in what the
//! driver sees.

use super::model::{self, b, s};
use super::parts::{self, btn, P};
use super::start::{modal, set, with};
use super::act as fact;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::fmt;

/// After a start: secrets unlocked with an old lock, offered a passphrase
/// (crundi-secret-lock.js upgrade()), one at a time.
#[derive(Default)]
pub struct Up { pub(super) queue: Vec<(String, String, String, String)>, pub(super) open: bool, pub(super) a: String, pub(super) b: String, pub(super) err: String, pub(super) busy: bool }

#[derive(Default)]
pub struct Pin { pub(super) list: Vec<Value>, pub(super) i: usize, pub(super) pins: serde_json::Map<String, Value>, pub(super) value: String, pub(super) err: String, pub(super) open: bool, pub(super) name: String, pub(super) step: String, pub(super) sub: String, pub(super) pass: bool, pub(super) busy: bool }

pub type PinThen = Box<dyn FnOnce(Option<Value>, &mut App)>;

// ─── The PIN prompt ───

pub(super) fn ask_pins(cx: &mut App, list: Vec<Value>, then: impl FnOnce(Option<Value>, &mut App) + 'static) {
    with(cx, |d| d.pin_then = Some(Box::new(then)));
    with(cx, |d| d.pin = Pin { list, ..Default::default() });
    show_pin_quiet(cx);
}

/// The next secret's prompt; Some(pins) when every one was asked.
fn show_pin_quiet(cx: &mut App) -> Option<Value> {
    let (done, x, i, total) = with(cx, |d| (d.pin.i >= d.pin.list.len(), d.pin.list.get(d.pin.i).cloned().unwrap_or(Value::Null), d.pin.i, d.pin.list.len()));
    if done {
        let pins = with(cx, |d| { let p = std::mem::take(&mut d.pin.pins); d.pin = Pin::default(); p });
        return Some(Value::Object(pins));
    }
    let pass = s(&x, "lock") == "passphrase";
    parts::pwith(cx, |p| parts::forget(p, "pin|"));
    with(cx, |d| { let p = &mut d.pin; p.value.clear(); p.err.clear(); p.open = true; p.name = s(&x, "name"); p.step = if total > 1 { format!("Secret {} of {total}", i + 1) } else { String::new() }; p.sub = model::pin_sub(pass); p.pass = pass; p.busy = false; });
    None
}
fn show_pin(cx: &mut App) { if let Some(p) = show_pin_quiet(cx) { pin_done(Some(p), cx); } }

fn pin_done(v: Option<Value>, cx: &mut App) {
    with(cx, |d| d.pin = Pin::default());
    let then = with(cx, |d| d.pin_then.take());
    if let Some(t) = then { t(v, cx); }
}

fn pin_unlock(cx: &mut App) {
    let (x, value) = with(cx, |d| (d.pin.list.get(d.pin.i).cloned().unwrap_or(Value::Null), d.pin.value.clone()));
    let pass = s(&x, "lock") == "passphrase";
    let pin = if pass { value } else { value.trim().to_string() };
    let ok = if pass { !pin.is_empty() && pin.chars().count() <= 1024 } else { pin.len() == 6 && pin.chars().all(|c| c.is_ascii_digit()) };
    if !ok { with(cx, |d| d.pin.err = if pass { "Enter the passphrase" } else { "Enter a 6-digit PIN" }.into()); return; }
    with(cx, |d| d.pin.busy = true);
    let id = s(&x, "id");
    parts::post(cx, "/api/secrets", json!({ "action": "check", "id": id, "pin": pin }), move |r, cx| {
        if !b(&r, "ok") { let e = parts::err_text(&r, "Failed"); with(cx, |d| { d.pin.busy = false; d.pin.err = e; }); return; }
        with(cx, |d| { d.pin.pins.insert(id, json!(pin)); d.pin.i += 1; });
        show_pin(cx);
    });
}

// ─── A secret's new lock (crundi-secret-lock.js upgrade) ───

pub(super) const RULE: &str = "At least 8 characters, and not only digits";
pub(super) fn passphrase_ok(t: &str) -> bool { t.chars().count() >= 8 && t.chars().any(|c| !c.is_ascii_digit()) }

/// Asked only when the server lists 'secret-upgrade'.
pub(crate) fn upgrade(q: Vec<(String, String, String, String)>, cx: &mut App) {
    parts::caps(cx, move |caps, cx| {
        if !caps.iter().any(|c| c == "secret-upgrade") { return; }
        let show = with(cx, |d| { let idle = !d.up.open && d.up.queue.is_empty(); d.up.queue.extend(q); idle });
        if show { next_upgrade(cx); }
    });
}

fn next_upgrade(cx: &mut App) {
    parts::pwith(cx, |p| parts::forget(p, "up|"));
    with(cx, |d| { let open = !d.up.queue.is_empty(); d.up = Up { queue: std::mem::take(&mut d.up.queue), open, ..Default::default() }; });
}

/// What is wrong with the new passphrase so far ("" nothing yet).
pub(super) fn up_why(a: &str, b: &str) -> String {
    if a.is_empty() { return String::new(); }
    if !passphrase_ok(a) { return format!("{RULE}."); }
    if !b.is_empty() && b != a { return "The two do not match.".into(); }
    String::new()
}

fn up_go(cx: &mut App) {
    let job = with(cx, |d| {
        let u = &d.up;
        if u.busy || !passphrase_ok(&u.a) || u.a != u.b { return None; }
        u.queue.first().map(|x| (x.0.clone(), x.3.clone(), u.a.clone()))
    });
    let Some((id, old, np)) = job else { return };
    with(cx, |d| { d.up.busy = true; d.up.err.clear(); });
    parts::post(cx, "/api/secrets", json!({ "action": "edit", "id": id, "pin": old, "newPin": np }), |r, cx| {
        if !with(cx, |d| d.up.open) { return; }
        if b(&r, "ok") {
            parts::toast_ok(cx, "Lock updated");
            with(cx, |d| { if !d.up.queue.is_empty() { d.up.queue.remove(0); } });
            next_upgrade(cx);
            return;
        }
        let e = { let x = s(&r, "error"); if x.is_empty() { "Could not update it.".to_string() } else if x.contains("Unknown secrets action") { "This server does not support this yet. Update the server to use it.".into() } else { x } };
        with(cx, |d| { d.up.busy = false; d.up.err = e; });
    });
}

fn up_later(cx: &mut App) {
    with(cx, |d| { if !d.up.queue.is_empty() { d.up.queue.remove(0); } });
    next_upgrade(cx);
}

// ─── The buttons and fields ───

pub(super) fn act(a: &str, cx: &mut App) {
    match a {
        "pin-cancel" => pin_done(None, cx),
        "pin-up-later" => up_later(cx),
        "pin-up-go" => up_go(cx),
        "pin-skip" => { with(cx, |d| d.pin.i += 1); show_pin(cx); }
        "pin-unlock" => pin_unlock(cx),
        _ => {}
    }
}

pub(super) fn edit(k: &str, v: &str, cx: &mut App) {
    match k {
        "value" => with(cx, |d| d.pin.value = v.to_string()),
        "up-a" => with(cx, |d| d.up.a = v.to_string()),
        "up-b" => with(cx, |d| d.up.b = v.to_string()),
        _ => {}
    }
}

// ─── Drawing ───

/// The PIN box.
#[derive(Clone, Default, PartialEq)]
pub struct PinForm { pub(super) name: String, pub(super) step: String, pub(super) sub: String, pub(super) pass: bool, pub(super) value: String, pub(super) err: String, pub(super) busy: bool }
impl fmt::Debug for PinForm {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.debug_struct("PinForm").field("name", &self.name).field("step", &self.step).field("pass", &self.pass).field("err", &self.err).field("busy", &self.busy).finish_non_exhaustive() }
}

/// A secret's new lock.
#[derive(Clone, Default, PartialEq)]
pub struct LockForm { pub(super) name: String, pub(super) lock: String, pub(super) a: String, pub(super) b: String, pub(super) err: String, pub(super) busy: bool }
impl fmt::Debug for LockForm {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.debug_struct("LockForm").field("name", &self.name).field("lock", &self.lock).field("err", &self.err).field("busy", &self.busy).finish_non_exhaustive() }
}

pub(super) fn pin_dialog(x: &PinForm, p: &mut P, window: &mut Window, cx: &mut Context<P>) -> AnyElement {
    let PinForm { name, step, sub: subt, pass, value, err, busy } = x.clone();
    let input = parts::line(p, "pin|value", &value, if pass { "Passphrase" } else { "••••••" }, false, true, parts::Commit::Change, window, cx, |v, cx| set("pin", "value", &v, cx));
    parts::on_enter(p, "pin|value", |_, cx| fact("pin-unlock", "", "", cx));
    parts::focus(p, "pin|value", window, cx);
    let body = vec![
        div().flex().items_center().justify_center().gap(T::SP_6).child(w::icon(IconName::Lock, T::ICON_LG)).child(div().text_size(T::TEXT_15).font_weight(T::W_SEMIBOLD).child(name)).into_any_element(),
        div().when(!step.is_empty(), |d| d.flex().justify_center().text_size(T::TEXT_11).text_color(T::text_muted()).child(step)).into_any_element(),
        div().flex().justify_center().text_size(T::TEXT_12).text_color(T::text_secondary()).child(subt).into_any_element(),
        input,
        div().flex().justify_center().min_h(T::SP_16).text_size(T::TEXT_12).text_color(T::red()).child(err).into_any_element(),
        div().flex().gap(T::SP_8)
            .child(div().flex_1().child(btn("pin-cancel", "Cancel", None, "ghost", true, false).on_click(|_, _, cx| fact("pin-cancel", "", "", cx))))
            .child(div().flex_1().child(btn("pin-skip", "Skip", None, "", true, false).on_click(|_, _, cx| fact("pin-skip", "", "", cx))))
            .child(div().flex_1().child(btn("pin-unlock", "Unlock", Some(IconName::Lock), "primary", !busy, false).on_click(|_, _, cx| fact("pin-unlock", "", "", cx)))).into_any_element(),
    ];
    // The web's .fx-pin box: no title; its head is the lock and the secret's name.
    modal("fx-pin", T::FACTORIES_PIN_W, "pin-cancel", "", body, p, window, cx)
}

/// "Update this secret’s lock" (crundi-secret-lock.js drawUpgrade).
pub(super) fn upgrade_dialog(x: &LockForm, p: &mut P, window: &mut Window, cx: &mut Context<P>) -> AnyElement {
    let LockForm { name, lock, a, b: b2, err, busy } = x.clone();
    let why = up_why(&a, &b2);
    let ready = passphrase_ok(&a) && a == b2;
    let first = parts::line(p, "up|a", &a, "New passphrase", false, true, parts::Commit::Change, window, cx, |v, cx| set("pin", "up-a", &v, cx));
    let second = parts::line(p, "up|b", &b2, "Confirm the passphrase", false, true, parts::Commit::Change, window, cx, |v, cx| set("pin", "up-b", &v, cx));
    let body = vec![
        div().flex().items_center().gap(T::SP_8).child(w::icon(IconName::Lock, T::ICON_LG)).child(div().text_size(T::TEXT_15).font_weight(T::W_SEMIBOLD).child("Update this secret\u{2019}s lock")).into_any_element(),
        div().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).child(if name.is_empty() { "This secret".to_string() } else { name }).into_any_element(),
        div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(if lock != "passphrase" { "This secret uses an old 6-digit PIN. Set a new passphrase (8+ characters)." } else { "This secret uses an older, weaker lock. Set a passphrase (8+ characters) to seal it again; it may be the same one." }).into_any_element(),
        first, second,
        div().text_size(T::TEXT_11).text_color(if why.is_empty() { T::text_muted() } else { T::yellow() }).child(if why.is_empty() { format!("{RULE}.") } else { why }).into_any_element(),
        div().min_h(T::SP_16).text_size(T::TEXT_12).text_color(T::red()).child(err).into_any_element(),
        div().flex().justify_end().gap(T::SP_8)
            .child(btn("pin-up-later", "Not now", None, "", !busy, false).on_click(|_, _, cx| fact("pin-up-later", "", "", cx)))
            .child(btn("pin-up-go", if busy { "Updating…" } else { "Update" }, None, "primary", ready && !busy, false).on_click(|_, _, cx| fact("pin-up-go", "", "", cx))).into_any_element(),
    ];
    modal("fx-upgrade", T::FACTORIES_PIN_W, "pin-up-later", "", body, p, window, cx)
}
