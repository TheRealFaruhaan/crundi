//! PIN and PC lock, under Access (docs/build/redesign-8-4b.md 16.5; the web's
//! `crundi-settings-cru.js`, "PIN and PC lock"): the one PIN that opens the PC
//! lock and ends kid mode, Lock now, and the auto lock.
//!
//! The lock itself is Desktop's (`pclock`): it hears of everything done here
//! by the server's `pc-lock`, as of what a phone did. The words on the keys
//! are the slot `pin-keys`, filled by who holds them. A PIN is sent and
//! forgotten: nothing here keeps, logs or tells one.

use super::{frame, pages::PageView};
use crate::compat::AreaEvent;
use crate::skills::{kit::{self, Held, Hold}, sheet::{self, Field, Kind, Spec}};
use crundi_core::api::ApiError;
use crundi_theme::Ico;
use crundi_widgets::{self as w, IconName};
use gpui::*;
use serde_json::{json, Value};

/// Where the server has the one PIN.
pub fn when(cx: &App) -> bool { super::kid::when(cx) }
pub fn news(cx: &App) -> Option<SharedString> { frame::know(cx, |k| (k.kid.is_object() && k.kid["pinSet"] != true).then(|| "Not set".into())) }

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> {
    let know = frame::know_ent(cx);
    let e = cx.new(|cx| Pin { hold: Hold::new("the PIN and the PC lock"), set: frame::know(cx, |k| k.kid["pinSet"] == true), lock: Value::Null, _sub: cx.observe(&know, |_, _, cx| cx.notify()) });
    Box::new(View(e))
}

const VISIBLE: &str = "Screen visible";
const FULL: &str = "Full";
const OPENS: &str = "Opens the PC lock and ends kid mode";
const RULES: &str = "4 to 8 digits. Five wrong tries lock it for a minute, then longer.";
/// The web's, where nobody here can say which keys are held.
const KEYS: &str = "On the PC: Ctrl + Shift + L locks it with the screen visible, Super + Shift + L in full. There only the PIN opens it; from here or the phone you can unlock it at once. Hey Cru still works while it is locked.";
/// Where the server does not say.
const MINUTES: [f64; 7] = [1., 2., 5., 10., 15., 30., 60.];

/// What is wrong with a PIN as typed.
fn wrong(pin: &str) -> &'static str { if (4..=8).contains(&pin.len()) && pin.bytes().all(|b| b.is_ascii_digit()) { "" } else { "4 to 8 digits" } }

/// The PC lock's line.
fn lock_line(set: bool, lock: &Value) -> String {
    if lock["on"] == true {
        let since = kit::at(&lock["since"]);
        return format!("Locked{}{}", if since.is_empty() || kit::n(lock, "since") <= 0. { String::new() } else { format!(" since {since}") }, if lock["mode"] == "visible" { ", screen visible" } else { "" });
    }
    if set { "Unlocked" } else { "Set a PIN first" }.into()
}

fn after(m: f64) -> String { if m >= 60. { format!("{} hour", kit::num(m / 60.)) } else { format!("{} min", kit::num(m)) } }

pub struct Pin {
    hold: Hold,
    /// There is a PIN.
    set: bool,
    /// `/api/lock` as last told; Null where the server has no PC lock.
    lock: Value,
    _sub: Subscription,
}

impl Pin {
    fn take(&mut self, v: &Value) -> bool {
        let was = (self.set, self.lock.clone());
        if let Some(set) = v.get("pinSet").and_then(Value::as_bool) { self.set = set; }
        if let (Some(l), Some(v)) = (self.lock.as_object_mut(), v.as_object()) { l.extend(v.clone().into_iter().filter(|(k, _)| k != "ok")); }
        was != (self.set, self.lock.clone())
    }
    fn auto(&self) -> (bool, f64, &'static str) {
        let a = &self.lock["auto"];
        (a["on"] == true, a["minutes"].as_f64().unwrap_or(10.), if a["mode"] == "visible" { "visible" } else { "full" })
    }
    /// The auto lock with one thing of it changed: the server takes it whole.
    fn save_auto(me: &Entity<Self>, row: &'static str, shown: Value, cx: &mut App) {
        // With what the other two show: one of them may still be on its way.
        let (mut on, mut minutes, mut mode) = { let p = me.read(cx); let (a, b, c) = p.auto(); (p.hold.on("auto", a), p.hold.text("after", &kit::num(b)).parse().unwrap_or(b), p.hold.text("as", c)) };
        match row {
            "auto" => on = shown == true,
            "after" => minutes = shown.as_str().and_then(|v| v.parse().ok()).unwrap_or(minutes),
            _ => mode = shown.as_str().unwrap_or("full").to_string(),
        }
        let body = json!({ "on": on, "minutes": minutes, "mode": mode });
        kit::save(me, row, shown, move |api| api.post("/api/lock/auto", &body), |p, v, _| { p.take(&v); }, cx);
    }
}

/// Set, or Change: the form. What the server says to it stands in it (400, and 423 while kid mode runs).
fn ask(me: &Entity<Pin>, window: &mut Window, cx: &mut App) {
    let has = me.read(cx).set;
    let me = me.downgrade();
    let pin = Field::new("pin", Kind::Digits(8), if has { "New PIN" } else { "PIN" }, "").desc(RULES).required().check(|v| wrong(v).into());
    sheet::open(Spec { title: if has { "Change the PIN" } else { "Set a PIN" }.into(), ok: if has { "Change" } else { "Set" }, fields: vec![pin], ..Default::default() }, move |vals, reply, cx| {
        let body = json!({ "pin": vals.get("pin").map(String::as_str).unwrap_or("") });
        let me = me.clone();
        crate::services::kit::go(cx, move |api| api.post("/api/voice/kid/pin", &body), move |r, cx| match crate::services::kit::meant(r) {
            Ok(_) => {
                reply.done(cx);
                crate::services::kit::ok(cx, "PIN saved");
                // The server tells nobody of it: the list learns it here, and both are read again.
                frame::learn(cx, |k| if let Some(k) = k.kid.as_object_mut() { k.insert("pinSet".into(), json!(true)); });
                if let Some(me) = me.upgrade() { me.update(cx, |p, cx| { p.set = true; cx.notify(); }); load(&me, cx); }
            }
            Err(e) => reply.refused(refusal(&e), cx),
        });
    }, window, cx);
}

fn refusal(e: &ApiError) -> String {
    match e { ApiError::Status(423, m) if m.is_empty() => "Kid mode is on: end it to change the PIN".into(), e => kit::why(e) }
}

fn load(me: &Entity<Pin>, cx: &mut App) {
    kit::read(me, |api| {
        // No PC lock on this server: the PIN alone, which kid mode's answer tells of.
        let kid = api.get("/api/voice/kid")?;
        match crate::services::kit::meant(api.get("/api/lock")) {
            Err(e) if crate::services::kit::missing(&e) => Ok(json!({ "pinSet": kid["pinSet"], "kid": kid })),
            r => r.map(|l| json!({ "pinSet": l.get("pinSet").unwrap_or(&kid["pinSet"]), "lock": l, "kid": kid })),
        }
    }, |p, v, cx| {
        let was = (p.set, p.lock.clone());
        p.set = v["pinSet"] == true;
        p.lock = v["lock"].clone();
        let kid = v["kid"].clone();
        cx.defer(move |cx| frame::learn(cx, |k| k.kid = kid));
        was != (p.set, p.lock.clone())
    }, cx);
}

impl Held for Pin {
    fn hold(&self) -> &Hold { &self.hold }
    fn hold_mut(&mut self) -> &mut Hold { &mut self.hold }
    fn choose(me: &Entity<Self>, name: &str, v: &str, window: &mut Window, cx: &mut App) -> bool {
        let p = me.read(cx);
        let kid = frame::know(cx, |k| k.kid["on"] == true);
        match name {
            "pin" => if !kid { ask(me, window, cx) },
            "lock" if p.lock.is_object() => {
                if !p.set || p.lock["on"] == true { return true; }
                let mode = if v == "visible" { "visible" } else { "full" };
                kit::save(me, "lock", json!(mode), move |api| api.post("/api/lock/start", &json!({ "mode": mode, "by": "settings" })), |p, v, _| { p.take(&v); }, cx);
            }
            "unlock" if p.lock["on"] == true => kit::save(me, "lock", Value::Null, |api| api.post("/api/lock/end", &json!({})), |p, v, _| { p.lock["on"] = json!(false); p.take(&v); }, cx),
            "auto" if p.lock.is_object() => if p.set && !p.hold.busy("auto") { Pin::save_auto(me, "auto", json!(v == "true"), cx) },
            "after" if p.lock.is_object() => Pin::save_auto(me, "after", json!(v), cx),
            "as" if p.lock.is_object() => Pin::save_auto(me, "as", json!(if v == "visible" { "visible" } else { "full" }), cx),
            _ => return false,
        }
        true
    }
}

impl Render for Pin {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-pin");
        let page = w::view_page("settings-pin-page").form().scroll(&self.hold.scroll);
        let me = cx.weak_entity();
        if let Some(e) = kit::waiting(self, Ico::Lock, move |_, cx| if let Some(me) = me.upgrade() { load(&me, cx) }) { return page.section(e); }
        let (set, kid) = (self.set, frame::know(cx, |k| k.kid["on"] == true));
        let change = w::disabled(w::button("pin-set", if set { "Change" } else { "Set" }), kid).on_click(kit::press(cx, "pin", ""));
        let pin = w::set_row("row-pin", "PIN").desc(if kid { "Kid mode is on: end it to change the PIN" } else { OPENS }).value(if set { "Set" } else { "Not set" }).off(kid).control(change);
        let page = page.section(w::list_card().row(pin));
        if !self.lock.is_object() { return page; }

        let locked = self.lock["on"] == true;
        let row = w::set_row("row-lock", "PC lock").desc(lock_line(set, &self.lock)).error(self.hold.wrong("lock")).off(!set && !locked);
        let row = if locked { row.control(kit::button(self, cx, "unlock", "Unlock", w::Kind::Default, false, None, false)) } else {
            let (me, busy) = (cx.weak_entity(), self.hold.busy("lock"));
            row.control(kit::opens("pin-lock-now", move |a| {
                if busy { return w::busy("pin-lock", "Lock now", w::Kind::Default, w::Ctl::Normal).into_any_element(); }
                w::disabled(w::button("pin-lock", "Lock now"), !set).on_click(move |e, _, cx| {
                    let me = me.clone();
                    let rows = vec![
                        w::MenuRow::item("visible", VISIBLE).desc("What is on it stays in view, and nothing can be pressed.").icon(IconName::Eye),
                        w::MenuRow::item("full", FULL).desc("Only the lock screen shows.").icon(IconName::Lock),
                    ];
                    kit::menu(&a, e.is_keyboard(), rows, cx, move |mode, window, cx| if let Some(me) = me.upgrade() { Pin::choose(&me, "lock", &mode, window, cx); });
                }).into_any_element()
            }, window, cx))
        };
        let (on, minutes, mode) = self.auto();
        let auto = kit::switch_row(self, cx, "auto", "Auto lock", "With no key or mouse used on the PC, and when the PC itself locks.", on, !set);
        let mut card = w::list_card().row(row).row(auto);
        if set && self.hold.on("auto", on) {
            let list: Vec<f64> = self.lock["autoMinutes"].as_array().map(|l| l.iter().filter_map(Value::as_f64).collect()).filter(|l: &Vec<f64>| !l.is_empty()).unwrap_or_else(|| MINUTES.into());
            card = card.row(kit::In(kit::pick_row(self, cx, "after", "After", "", kit::numbers(&list, minutes, after), &kit::num(minutes), false)))
                .row(kit::In(kit::pick_row(self, cx, "as", "As", "", vec![("visible".into(), VISIBLE.into()), ("full".into(), FULL.into())], mode, false)));
        }
        let keys = crate::compat::settings_parts(window, cx, "pin-keys");
        let mut part = kit::part("pin-pc", "").child(card);
        if keys.is_empty() { part = part.words(KEYS); }
        for k in keys { part = part.child(k); }
        page.section(part)
    }
}

struct View(Entity<Pin>);
impl PageView for View {
    fn view(&self) -> AnyView { self.0.clone().into() }
    // Each time it is opened: the server tells nobody that the PIN changed.
    fn opened(&self, cx: &mut App) { load(&self.0, cx); }
    fn stale(&self, cx: &mut App) { self.0.update(cx, |p, _| p.hold.old()); }
    fn dirty(&self, _: &App) -> bool { false }
    fn save(&self, _: &mut Window, _: &mut App) {}
    fn act(&self, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> bool {
        let a = |i: usize| args.get(i).map(String::as_str).unwrap_or("");
        if name == "form" { return sheet::drive(a(0), a(1), window, cx); }
        Pin::choose(&self.0, name, a(0), window, cx)
    }
    fn event(&self, e: &AreaEvent, cx: &mut App) {
        let lock = match e { AreaEvent::Server("pc-lock", v) => *v, AreaEvent::Ws("pc-lock", v) => &v["lock"], _ => return };
        self.0.update(cx, |p, cx| if p.lock.is_object() && p.take(lock) { cx.notify(); });
    }
    fn state(&self, cx: &App) -> Value {
        let p = self.0.read(cx);
        let kid = frame::know(cx, |k| k.kid["on"] == true);
        let (on, minutes, mode) = p.auto();
        json!({ "state": p.hold.word(), "hold": p.hold.state(), "set": p.set, "kid": kid, "lock": p.lock.is_object().then(|| lock_line(p.set, &p.lock)), "locked": p.lock["on"] == true, "mode": p.lock["mode"], "since": p.lock["since"],
            "auto": { "on": p.hold.on("auto", on), "minutes": p.hold.text("after", &kit::num(minutes)), "mode": p.hold.text("as", mode), "off": !p.set }, "form": sheet::state(cx) })
    }
}

#[cfg(test)]
#[path = "pin_tests.rs"]
mod tests;
