//! A secret's PIN or passphrase, asked for one at a time before a run gets
//! it (`askSecretPins`), and a new lock for one that is still sealed with an
//! old PIN (crundi-secret-lock.js, `upgrade`). Neither is ever written out,
//! kept, or in what the driver sees.

use super::answers::{self, arr, s};
use super::sizes as z;
use super::start::{self, field, frame, line, put_up, Boxes, Sheet, Typed};
use super::store::{self, Said};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Map, Value};
use std::{collections::VecDeque, fmt};

/// A secret that has to be unlocked: `pass`, with a passphrase; else a 6-digit PIN.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Lock { pub id: String, pub name: String, pub pass: bool }
/// What was typed: a secret's id to its PIN; None when the person gave up.
pub type Then = Box<dyn FnOnce(Option<Value>, &mut App)>;

const AT: &str = "/api/secrets";

/// A factory's secrets by name, when the server can unlock them for a run.
pub(super) fn to_unlock(ids: Vec<String>, cx: &mut App, then: impl FnOnce(Vec<Lock>, &mut App) + 'static) {
    if ids.is_empty() || crundi_shell::caps::has(cx, "factory-secrets") == Some(false) { return then(vec![], cx); }
    crundi_shell::call(cx, |api| api.get(AT), move |r, cx| then(r.map(|d| known(&ids, &d)).unwrap_or_default(), cx));
}
fn known(ids: &[String], d: &Value) -> Vec<Lock> {
    ids.iter().filter_map(|id| arr(d, "secrets").iter().find(|x| s(x, "id") == *id)).map(|x| Lock { id: s(x, "id"), name: s(x, "name"), pass: s(x, "lock") == "passphrase" }).collect()
}

/// Enough to send.
fn typed_ok(pass: bool, t: &str) -> bool { if pass { !t.is_empty() && t.chars().count() <= 1024 } else { t.len() == 6 && t.chars().all(|c| c.is_ascii_digit()) } }

// ─── The PIN prompt ───

/// Ask for each one's PIN, over what is on show. The run and the checkpoint's
/// request use it too.
pub(super) fn ask(list: Vec<Lock>, cx: &mut App, then: impl FnOnce(Option<Value>, &mut App) + 'static) {
    let f = cx.new(|cx| { let mut f = Unlock { list, i: 0, pins: Map::new(), boxes: Boxes::default(), err: String::new(), busy: false, then: Some(Box::new(then)), trap: cx.focus_handle() }; f.boxes.focus("pin:0"); f });
    start::forms(cx, |d| d.unlock = Some(f.clone()));
    store::window(cx, move |window, cx| { let back = window.focused(cx); put_up(&f, T::ASK_W, back, window, cx); });
}

pub struct Unlock { list: Vec<Lock>, i: usize, pins: Map<String, Value>, boxes: Boxes, err: String, busy: bool, then: Option<Then>, trap: FocusHandle }
/// (What is typed is in none of its words.)
impl fmt::Debug for Unlock { fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.debug_struct("Unlock").field("of", &self.list).field("i", &self.i).field("err", &self.err).field("busy", &self.busy).finish_non_exhaustive() } }

impl Typed for Unlock {
    fn boxes(&mut self) -> &mut Boxes { &mut self.boxes }
    fn typed(&mut self, key: &str, cx: &mut Context<Self>) {
        self.err.clear();
        // (A PIN is digits, six of them: anything else falls away as it is typed.)
        if self.list.get(self.i).is_some_and(|l| !l.pass) {
            let t = self.boxes.text(key, cx);
            self.boxes.put(key, t.chars().filter(|c| c.is_ascii_digit()).take(6).collect::<String>(), cx);
        }
    }
    fn entered(&mut self, _: &str, _: &mut Window, cx: &mut Context<Self>) { self.unlock(cx); }
}
impl Sheet for Unlock {
    fn keys(&self) -> FocusHandle { self.trap.clone() }
    fn gone(&mut self, cx: &mut Context<Self>) { self.finish(None, cx); }
}

impl Unlock {
    fn key(&self) -> String { format!("pin:{}", self.i) }
    /// Answered: whoever asked hears it, once the prompt is gone.
    fn finish(&mut self, v: Option<Value>, cx: &mut Context<Self>) {
        let Some(then) = self.then.take() else { return };
        self.boxes = Boxes::default();
        self.pins.clear();
        let me = cx.entity();
        cx.defer(move |cx| {
            let mine = start::forms(cx, |d| if d.unlock.as_ref() == Some(&me) { d.unlock = None; true } else { false });
            if mine && v.is_some() { start::close_layer(cx); }
            cx.defer(move |cx| then(v, cx));
        });
    }
    /// The next one; after the last, all of them go back.
    fn next(&mut self, cx: &mut Context<Self>) {
        self.boxes.forget(&self.key());
        self.i += 1;
        self.err.clear();
        if self.i >= self.list.len() { let pins = Value::Object(std::mem::take(&mut self.pins)); return self.finish(Some(pins), cx); }
        let k = self.key();
        self.boxes.focus(&k);
        cx.notify();
    }
    fn unlock(&mut self, cx: &mut Context<Self>) {
        let Some(l) = self.list.get(self.i).cloned().filter(|_| !self.busy && self.then.is_some()) else { return };
        let pin = { let t = self.boxes.text(&self.key(), cx); if l.pass { t } else { t.trim().to_string() } };
        if !typed_ok(l.pass, &pin) { return self.wrong(if l.pass { "Enter the passphrase" } else { "Enter a 6-digit PIN" }.into(), cx); }
        self.busy = true;
        cx.notify();
        let (me, at) = (cx.weak_entity(), self.i);
        crundi_shell::call(cx, { let (id, pin) = (l.id.clone(), pin.clone()); move |api| api.post(AT, &json!({ "action": "check", "id": id, "pin": pin })) }, move |r, cx| { let _ = me.update(cx, |f, cx| {
            f.busy = false;
            if f.i != at || f.then.is_none() { return; }
            match Said::of(r) {
                Said::Ok(_) => { f.pins.insert(l.id, json!(pin)); f.next(cx); }
                r => f.wrong(match r { Said::No(why, _) if !why.is_empty() => why, _ => "That did not unlock it".into() }, cx),
            }
        }); });
    }
    fn wrong(&mut self, why: String, cx: &mut Context<Self>) { self.err = why; let k = self.key(); self.boxes.focus(&k); cx.notify(); }
}

impl Render for Unlock {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factories-pin");
        let l = self.list.get(self.i).cloned().unwrap_or_default();
        let (key, bad) = (self.key(), !self.err.is_empty());
        let hint = if l.pass { "Passphrase" } else { "6 digits" };
        let box_ = line(self, &key, |e| w::secret_state(e.placeholder(hint)), window, cx);
        let mut body = vec![];
        if self.list.len() > 1 { body.push(start::hint(format!("Secret {} of {}", self.i + 1, self.list.len())).into_any_element()); }
        body.push(start::words(answers::pin_sub(l.pass)).into_any_element());
        body.push(field(if l.pass { "Passphrase" } else { "PIN" }, false, "", w::invalid(w::input(&box_).font_family(T::MONO_DS), bad)).into_any_element());
        body.push(div().id("err").role(Role::Alert).min_h(z::ERR_H).text_size(T::TX_META).line_height(relative(z::LH_META)).text_color(T::bad()).child(self.err.clone()).into_any_element());
        let foot = (vec![w::ghost("pin-skip", "Skip").on_click(cx.listener(|f, _, _, cx| if !f.busy { f.next(cx) })).into_any_element()], vec![
            w::button("pin-cancel", "Cancel").on_click(|_, window, cx| window.defer(cx, w::modal_leave)).into_any_element(),
            if self.busy { w::busy("pin-unlock", "Unlock", w::Kind::Primary, w::Ctl::Normal).into_any_element() } else { w::primary_icon("pin-unlock", IconName::Lock, "Unlock").on_click(cx.listener(|f, _, _, cx| f.unlock(cx))).into_any_element() },
        ]);
        frame("fac-pin", l.name, &self.trap, None, body, Some(foot))
    }
}

// ─── A secret's new lock ───

const RULE: &str = "At least 8 characters, and not only digits";
fn passphrase_ok(t: &str) -> bool { t.chars().count() >= 8 && t.chars().any(|c| !c.is_ascii_digit()) }
/// What is wrong with the two so far.
fn lock_why(a: &str, b: &str) -> (&'static str, &'static str) {
    (if a.is_empty() || passphrase_ok(a) { "" } else { RULE }, if b.is_empty() || a == b { "" } else { "The two do not match." })
}

/// A secret that was opened with an old lock: its id, its name, the lock's
/// kind, and the lock just typed (it lives in this form only).
type Old = (String, String, String, String);

/// Offer a passphrase in an old lock's place, one after the other. Only where the server can.
pub(crate) fn upgrade(q: Vec<Old>, cx: &mut App) {
    if q.is_empty() || crundi_shell::caps::has(cx, "secret-upgrade") == Some(false) { return; }
    if let Some(f) = start::forms(cx, |d| d.lock.clone()) { return f.update(cx, |f, _| f.queue.extend(q)); }
    let f = cx.new(|cx| { let mut f = NewLock { queue: q.into(), n: 0, boxes: Boxes::default(), err: String::new(), busy: false, trap: cx.focus_handle() }; f.boxes.focus("a:0"); f });
    start::forms(cx, |d| d.lock = Some(f.clone()));
    store::window(cx, move |window, cx| { let back = window.focused(cx); put_up(&f, T::ASK_W, back, window, cx); });
}

pub struct NewLock { queue: VecDeque<Old>, n: usize, boxes: Boxes, err: String, busy: bool, trap: FocusHandle }
impl fmt::Debug for NewLock { fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result { f.debug_struct("NewLock").field("name", &self.queue.front().map(|x| &x.1)).field("err", &self.err).field("busy", &self.busy).finish_non_exhaustive() } }

impl Typed for NewLock {
    fn boxes(&mut self) -> &mut Boxes { &mut self.boxes }
    fn typed(&mut self, _: &str, _: &mut Context<Self>) { self.err.clear(); }
    fn entered(&mut self, _: &str, _: &mut Window, cx: &mut Context<Self>) { self.save(cx); }
}
impl Sheet for NewLock {
    fn keys(&self) -> FocusHandle { self.trap.clone() }
    fn busy(&self) -> bool { self.busy }
    fn gone(&mut self, cx: &mut Context<Self>) {
        (self.queue, self.boxes) = (VecDeque::new(), Boxes::default());
        let me = cx.entity();
        cx.defer(move |cx| start::forms(cx, |d| if d.lock.as_ref() == Some(&me) { d.lock = None }));
    }
}

impl NewLock {
    fn both(&self, cx: &App) -> (String, String) { (self.boxes.text(&format!("a:{}", self.n), cx), self.boxes.text(&format!("b:{}", self.n), cx)) }
    fn ready(&self, cx: &App) -> bool { let (a, b) = self.both(cx); !self.busy && passphrase_ok(&a) && a == b }
    /// Done with this one, or not now: the next, or none.
    fn next(&mut self, cx: &mut Context<Self>) {
        self.queue.pop_front();
        for k in ["a", "b"] { let k = format!("{k}:{}", self.n); self.boxes.forget(&k); }
        self.n += 1;
        self.err.clear();
        if self.queue.is_empty() { return start::close_layer(cx); }
        let k = format!("a:{}", self.n);
        self.boxes.focus(&k);
        cx.notify();
    }
    fn save(&mut self, cx: &mut Context<Self>) {
        let Some((id, _, _, old)) = self.queue.front().cloned().filter(|_| self.ready(cx)) else { return };
        let (me, new) = (cx.weak_entity(), self.both(cx).0);
        self.busy = true;
        cx.notify();
        crundi_shell::call(cx, move |api| api.post(AT, &json!({ "action": "edit", "id": id, "pin": old, "newPin": new })), move |r, cx| { let _ = me.update(cx, |f, cx| {
            f.busy = false;
            match Said::of(r) {
                Said::Ok(_) => { store::toast(cx, "Lock updated", w::Toast::Success); f.next(cx); }
                Said::Sent => { store::toast(cx, store::SENT, w::Toast::Info); f.next(cx); }
                Said::No(why, _) => { f.err = if why.is_empty() { "Could not update it.".into() } else if why.contains("Unknown secrets action") { "This server does not support this yet. Update the server to use it.".into() } else { why }; cx.notify(); }
            }
        }); });
    }
}

impl Render for NewLock {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factories-lock");
        let (_, name, lock, _) = self.queue.front().cloned().unwrap_or_default();
        let (ka, kb) = (format!("a:{}", self.n), format!("b:{}", self.n));
        let (a, b2) = (line(self, &ka, w::secret_state, window, cx), line(self, &kb, w::secret_state, window, cx));
        let (va, vb) = self.both(cx);
        let (wa, wb) = lock_why(&va, &vb);
        let under = |id: &'static str, why: &'static str| (!why.is_empty()).then(|| w::field_msg(id, why));
        let mut body = vec![];
        if !self.err.is_empty() { body.push(w::notice("lock-err", w::Tone::Bad, self.err.clone()).into_any_element()); }
        body.push(start::words(if lock != "passphrase" { "It uses an old 6-digit PIN. Set a passphrase in its place." } else { "It uses an older, weaker lock. Set a passphrase to seal it again; it may be the same one." }).into_any_element());
        body.push(field("New passphrase", false, "", w::invalid(w::secret_field(&a), !wa.is_empty())).children(under("lock-a", wa))
            .when(wa.is_empty(), |d| d.child(start::hint(format!("{RULE}. It is never stored: lost, the secret can only be deleted and made again.")).mt(T::S_1))).into_any_element());
        body.push(field("The same again", false, "", w::invalid(w::secret_field(&b2), !wb.is_empty())).children(under("lock-b", wb)).into_any_element());
        let foot = (vec![], vec![
            w::disabled(w::button("lock-later", "Not now"), self.busy).on_click(cx.listener(|f, _, _, cx| f.next(cx))).into_any_element(),
            if self.busy { w::busy("lock-save", "Update", w::Kind::Primary, w::Ctl::Normal).into_any_element() } else { w::disabled(w::primary("lock-save", "Update"), !self.ready(cx)).on_click(cx.listener(|f, _, _, cx| f.save(cx))).into_any_element() },
        ]);
        frame("fac-lock", format!("A new lock for {}", if name.is_empty() { "this secret" } else { &name }), &self.trap, None, body, Some(foot))
    }
}

// ─── The driver ───

pub(super) fn act(a: &str, cx: &mut App) {
    let (pin, lock) = start::forms(cx, |d| (d.unlock.clone(), d.lock.clone()));
    if let Some(f) = pin { match a {
        "pin-cancel" => start::close_layer(cx),
        "pin-skip" => f.update(cx, |f, cx| f.next(cx)),
        "pin-unlock" => f.update(cx, |f, cx| f.unlock(cx)),
        _ => {}
    } }
    if let Some(f) = lock { match a { "pin-up-later" => f.update(cx, |f, cx| f.next(cx)), "pin-up-go" => f.update(cx, |f, cx| f.save(cx)), _ => {} } }
}

pub(super) fn edit(k: &str, v: &str, cx: &mut App) {
    let (pin, lock) = start::forms(cx, |d| (d.unlock.clone(), d.lock.clone()));
    if let Some(f) = pin.filter(|_| k == "value") { f.update(cx, |f, cx| { let k = f.key(); f.boxes.put(&k, v, cx); f.typed(&k, cx); cx.notify(); }); }
    if let (Some(f), Some(k)) = (lock, k.strip_prefix("up-")) { f.update(cx, |f, cx| { let k = format!("{k}:{}", f.n); f.boxes.put(&k, v, cx); f.typed(&k, cx); cx.notify(); }); }
}

/// Never what was typed.
pub(super) fn state(out: &mut Value, cx: &mut App) {
    let (pin, lock) = start::forms(cx, |d| (d.unlock.clone(), d.lock.clone()));
    out["pin"] = pin.map(|f| { let f = f.read(cx); let l = f.list.get(f.i).cloned().unwrap_or_default(); json!({ "open": true, "name": l.name, "pass": l.pass, "step": if f.list.len() > 1 { format!("Secret {} of {}", f.i + 1, f.list.len()) } else { String::new() }, "err": f.err, "busy": f.busy }) }).unwrap_or(json!({ "open": false }));
    out["upgrade"] = lock.map(|f| { let f = f.read(cx); json!({ "open": true, "name": f.queue.front().map(|x| x.1.clone()).unwrap_or_default(), "err": f.err, "ready": f.ready(cx) }) }).unwrap_or(json!({ "open": false }));
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_is_written_out_of_a_form_has_no_secret() {
        let k = "k3y-never-shown";
        let t = gpui::TestApp::new().update(|cx| {
            let trap = cx.focus_handle();
            let mut u = Unlock { list: vec![Lock { id: "s".into(), name: "DEPLOY".into(), pass: true }], i: 0, pins: Map::new(), boxes: Boxes::default(), err: String::new(), busy: false, then: None, trap: trap.clone() };
            u.pins.insert("s".into(), json!(k));
            u.boxes.put("pin:0", k, cx);
            let mut l = NewLock { queue: VecDeque::from([("s".to_string(), "DEPLOY".to_string(), "pin".to_string(), k.to_string())]), n: 0, boxes: Boxes::default(), err: String::new(), busy: false, trap };
            l.boxes.put("a:0", k, cx);
            format!("{u:?} {l:?}")
        });
        assert!(!t.contains(k) && t.contains("DEPLOY"), "{t}");
    }

    #[test]
    fn enough_to_send() {
        assert!(typed_ok(false, "123456") && !typed_ok(false, "12345") && !typed_ok(false, "12345a") && typed_ok(true, "x") && !typed_ok(true, ""));
        assert!(passphrase_ok("12345678a") && !passphrase_ok("123456789") && !passphrase_ok("short"));
        assert_eq!(lock_why("short", ""), (RULE, ""));
        assert_eq!(lock_why("long enough", "long"), ("", "The two do not match."));
        assert_eq!(lock_why("long enough", "long enough"), ("", ""));
    }

    #[test]
    fn a_secret_the_server_does_not_know_is_not_asked_for() {
        let d = json!({ "secrets": [{ "id": "a", "name": "A", "lock": "pin" }, { "id": "b", "name": "B", "lock": "passphrase" }] });
        assert_eq!(known(&["b".into(), "gone".into(), "a".into()], &d), [Lock { id: "b".into(), name: "B".into(), pass: true }, Lock { id: "a".into(), name: "A".into(), pass: false }]);
    }
}
