//! Phone app: pairing, the push key and the relay.

use super::{form::{self, Field}, kit::*, pages::PageView, pairing};
use crundi_theme::{Ico, IconName};
use crundi_widgets::{self as w, form::FormField, Tone};
use gpui::*;
use serde_json::{json, Value};

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { held(cx, |_| Phone { base: Base::new(), d: Value::Null, testing: false }) }

/// The owner's.
pub fn when(cx: &App) -> bool { super::frame::owner(cx) }

struct Phone {
    base: Base,
    /// `/api/push/mobile`.
    d: Value,
    testing: bool,
}

fn key_words(d: &Value) -> String {
    if !t(d, "hasKey") { return "Not set".into(); }
    let n = d["devices"].as_array().map_or(0, Vec::len);
    format!("{}, {}", s(d, "keyHint"), match n { 0 => "no phone registered yet".into(), 1 => "1 phone registered".into(), n => format!("{n} phones registered") })
}
fn relay_words(d: &Value) -> String {
    let u = s(d, "relayUrl");
    format!("{}{}", u.trim_start_matches("https://").trim_start_matches("http://"), if t(d, "customRelay") { ", your own" } else { "" })
}
fn under(d: &Value) -> String {
    if t(d, "hasKey") { return String::new(); }
    format!("They reach the app through a relay, which needs a key for this server. {}", s(d, "keyHelp").replacen(", then enter it in Settings", "", 1)).trim_end().into()
}

impl Phone {
    fn connect(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.weak_entity();
        // A new phone is a new signed-in device, and may take notifications.
        pairing::open(move |cx| { super::frame::stale("sessions", cx); let _ = me.update(cx, |p, cx| p.load(cx)); }, window, cx);
    }
    fn send(me: WeakEntity<Self>, path: &'static str, body: Value, reply: form::Reply, said: impl FnOnce(&Value) -> (bool, String) + 'static, cx: &mut App) {
        go(cx, move |api| meant(api.post(path, &body)), move |r, cx| match r {
            Err(e) => reply.refused(why(&e), cx),
            Ok(v) => {
                reply.done(cx);
                let (good, text) = said(&v);
                if good { toast_ok(cx, &text) } else { toast_error(cx, &text) }
                let _ = me.update(cx, |p, cx| p.load(cx));
            }
        });
    }
    fn key(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.weak_entity();
        let f = FormField::new("push-key", "Key", "").placeholder(if t(&self.d, "hasKey") { "Paste a new key to replace it" } else { "Paste the key" }).mono().required();
        form::open(form::Form { title: "Push key".into(), fields: vec![Field::secret(f)], ok: "Save", ..Default::default() }, move |v, reply, cx| {
            Self::send(me.clone(), "/api/push/mobile/key", json!({ "key": form::of(&v, "push-key").trim() }), reply, |d| {
                let (label, e) = (s(d, "label"), s(d, "error"));
                if t(d, "accepted") { (true, format!("Push key saved{}", if label.is_empty() { "".into() } else { format!(" ({label})") })) } else { (false, if e.is_empty() { "Saved, but the relay did not take it".into() } else { e }) }
            }, cx);
        }, window, cx);
    }
    fn relay(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let (own, me) = (t(&self.d, "customRelay"), cx.weak_entity());
        let f = FormField::new("relay-url", "Address", if own { s(&self.d, "relayUrl") } else { "".into() }).placeholder("https://your-relay.example").desc(if own { "Empty: the published relay." } else { "" }).mono();
        form::open(form::Form {
            title: "Relay".into(), ok: "Use this relay", fields: vec![Field::text(f)],
            above: vec![form::Above::Words("Only for your own build of the app with its own relay: the published app works with the published relay and no other. Changing it removes the key.".into())],
        }, move |v, reply, cx| {
            Self::send(me.clone(), "/api/push/mobile/relay", json!({ "relayUrl": form::of(&v, "relay-url").trim() }), reply, |d| {
                let e = s(d, "error");
                if d["reachable"] == false { (false, if e.is_empty() { "Saved, but that relay did not answer".into() } else { e }) } else { (true, "Relay changed".into()) }
            }, cx);
        }, window, cx);
    }
    fn test(&mut self, cx: &mut Context<Self>) {
        if self.testing { return; }
        self.testing = true;
        cx.notify();
        let me = cx.weak_entity();
        go(cx, |api| meant(api.post("/api/push/mobile/test", &json!({}))), move |r, cx| {
            match r { Ok(d) => { let n = s(&d, "note"); toast_ok(cx, if t(&d, "sent") { "Test sent" } else if n.is_empty() { "The key is good" } else { &n }) } Err(e) => toast_error(cx, &why(&e)) }
            let _ = me.update(cx, |p, cx| { p.testing = false; cx.notify(); p.load(cx) });
        });
    }
    fn remove(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.weak_entity();
        ask(window, cx, "Remove the push key?", "Phones stop getting notifications from this server.", "Remove", true, move |reply, _, cx| {
            let me = me.clone();
            answer(reply, cx, |api| api.delete("/api/push/mobile/key"), move |_, cx| { let _ = me.update(cx, |p, cx| p.load(cx)); });
        });
    }
}

impl Body for Phone {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    fn load(&mut self, cx: &mut Context<Self>) { read(self, cx, |api| meant(api.get("/api/push/mobile")), |p, d, _| p.d = d); }
    fn act(&mut self, name: &str, _: &[String], window: &mut Window, cx: &mut Context<Self>) -> bool {
        match name {
            "phone-connect" => self.connect(window, cx),
            "push-save" => self.key(window, cx),
            "push-mobile-test" => self.test(cx),
            "push-remove" => self.remove(window, cx),
            "relay-save" => self.relay(window, cx),
            _ => return false,
        }
        true
    }
    fn state(&self, _: &App) -> Value { json!({ "key": key_words(&self.d), "hasKey": t(&self.d, "hasKey"), "relay": relay_words(&self.d), "note": under(&self.d), "lastError": s(&self.d, "lastError"), "missing": matches!(self.base.err, Some(w::LoadError::Missing)) }) }
}

impl Render for Phone {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-phone");
        let mut col = w::view_page("settings-phone-col").form().scroll(&self.base.scroll)
            .section(w::list_card().row(w::set_row("settings-pairing", "Connect a phone").desc("The Crundi app scans a picture: no password is typed on the phone.").control(w::button("settings-connect", "Connect").on_click(cx.listener(|p, _, window, cx| p.connect(window, cx))))));
        if let Some(e) = &self.base.err {
            let me = cx.weak_entity();
            col = col.section(w::not_loaded("settings-push-lost", "phone notifications", e, Some(w::act(move |_, cx| { let _ = me.update(cx, |p, cx| p.load(cx)); }))).icon(Ico::Smartphone).again(self.base.got));
        }
        if !self.base.got { return col; }
        let d = &self.d;
        let (has, me) = (t(d, "hasKey"), cx.entity());
        let small = |id: &'static str, label: &'static str, f: fn(&mut Self, &mut Window, &mut Context<Self>)| { let me = me.clone(); w::small_button(id, label, None, w::Kind::Default).on_click(move |_, window, cx| me.update(cx, |p, cx| f(p, window, cx))).into_any_element() };
        let mut acts = vec![];
        if has { acts.push(if self.testing { w::busy("settings-push-test", "Test", w::Kind::Default, w::Ctl::Small).into_any_element() } else { small("settings-push-test", "Test", |p, _, cx| p.test(cx)) }); }
        acts.push(small("settings-push-key", if has { "Change" } else { "Set" }, |p, window, cx| p.key(window, cx)));
        if has { let me = me.clone(); acts.push(w::row_icon_button("settings-push-remove", IconName::Trash, "Remove the push key").on_click(move |_, window, cx| me.update(cx, |p, cx| p.remove(window, cx))).into_any_element()); }
        let card = w::list_card().row(w::set_row("settings-push", "Push key").desc(key_words(d)).control(ctls(acts)))
            .row(w::set_row("settings-relay", "Relay").value(relay_words(d)).go(move |window, cx| me.update(cx, |p, cx| p.relay(window, cx))));
        let mut out = vec![];
        if !s(d, "lastError").is_empty() { out.push(w::notice("settings-push-error", Tone::Warn, s(d, "lastError")).into_any_element()); }
        out.push(part("settings-push-part", "Notifications on the phone", card, under(d)).into_any_element());
        let c = &d["contact"];
        if !has && !s(c, "url").is_empty() { let tg = s(c, "telegram"); out.push(link("settings-push-ask", if tg.is_empty() { "Ask for a key".into() } else { format!("Message @{tg}") }, s(c, "url")).into_any_element()); }
        col.section(stack(out))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::core::prelude::v1::test;

    #[test]
    fn the_key_and_the_relay_in_words() {
        let d = json!({ "hasKey": true, "keyHint": "ck_…a1", "devices": [1], "relayUrl": "https://push.example.com", "customRelay": true });
        assert_eq!((key_words(&d), relay_words(&d), under(&d)), ("ck_…a1, 1 phone registered".into(), "push.example.com, your own".into(), "".into()));
        let d = json!({ "hasKey": false, "keyHelp": "Ask for one, then enter it in Settings." });
        assert_eq!((key_words(&d), under(&d)), ("Not set".into(), "They reach the app through a relay, which needs a key for this server. Ask for one.".into()));
    }
}
