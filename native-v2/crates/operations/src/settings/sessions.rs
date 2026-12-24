//! Signed-in devices: this one and the others.

use super::{kit::*, pages::PageView};
use crundi_theme::IconName;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { held(cx, |_| Devices { base: Base::new(), list: vec![] }) }

struct Devices { base: Base, list: Vec<Value> }

/// A user agent as the device and what is used on it. This client says "CrundiNative/…".
fn agent(ua: &str) -> String {
    let (low, has) = (ua.to_lowercase(), |n: &str| ua.contains(n));
    let os = if low.contains("android") { "Android" } else if ["iphone", "ipad", "ios"].iter().any(|n| low.contains(n)) { "iOS" } else if low.contains("windows") { "Windows" }
        else if low.contains("mac os x") || low.contains("macintosh") { "macOS" } else if low.contains("linux") { "Linux" } else { "" };
    // In this order: Edge and Opera have "Chrome/" in them too, and Chrome has "Safari/".
    let by = if has("Edg/") { "Edge" } else if has("OPR/") { "Opera" } else if has("Electron/") || has("CrundiNative/") { "PC app" } else if has("Chrome/") { "Chrome" } else if has("Firefox/") { "Firefox" } else if has("Safari/") { "Safari" } else { "" };
    match (by, os) { ("", "") => "Unknown device".into(), (b, "") => b.into(), ("", o) => o.into(), (b, o) => format!("{b} on {o}") }
}

fn name(x: &Value) -> String { let n = s(&x["device"], "name"); if n.is_empty() { agent(&s(x, "userAgent")) } else { n } }
fn said(x: &Value) -> String {
    let last = at(&x["lastSeenAt"]);
    [if s(&x["device"], "name").is_empty() { "".into() } else { "Crundi app".into() }, s(x, "ip"), format!("signed in {}", at(&x["createdAt"])), if last.is_empty() || t(x, "current") { "".into() } else { format!("last used {last}") }]
        .into_iter().filter(|p: &String| !p.is_empty()).collect::<Vec<_>>().join(", ")
}

impl Devices {
    fn others(&self) -> impl Iterator<Item = &Value> { self.list.iter().filter(|x| !t(x, "current")) }
    fn end(&mut self, id: Option<String>, window: &mut Window, cx: &mut Context<Self>) {
        let (title, body, ok, what) = match id {
            Some(id) => { let Some(x) = self.list.iter().find(|x| s(x, "id") == id) else { return }; (format!("Sign out {}?", name(x)), "It has to sign in again.", "Sign it out", json!({ "id": id })) }
            None => (format!("Sign out the other {} devices?", self.others().count()), "Each has to sign in again.", "Sign them out", json!({ "others": true })),
        };
        let me = cx.weak_entity();
        ask(window, cx, title, body, ok, true, move |reply, _, cx| {
            let (me, what) = (me.clone(), what.clone());
            answer(reply, cx, move |api| api.post("/api/auth/sessions/revoke", &what), move |_, cx| { let _ = me.update(cx, |p, cx| p.load(cx)); });
        });
    }
}

/// Sign out on this PC: it is asked first.
fn out(window: &mut Window, cx: &mut App) {
    ask(window, cx, "Sign out here?", "You need to sign in again on this device. Private forwards opened from it stop working too.", "Sign out", true, |reply, window, cx| {
        reply.done(window, cx);
        cx.defer(|cx| crate::compat::session::sign_out(cx, ""));
    });
}

impl Body for Devices {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    fn load(&mut self, cx: &mut Context<Self>) { read(self, cx, |api| meant(api.get("/api/auth/sessions")), |p, d, _| p.list = d["sessions"].as_array().cloned().unwrap_or_default()); }
    fn act(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> bool {
        match name {
            // (It opened the list, which is always there now: it is read again.)
            "sess-toggle" => self.load(cx),
            "sess-revoke" => self.end(Some(args.first().cloned().unwrap_or_default()), window, cx),
            "sess-revoke-others" => self.end(None, window, cx),
            "sign-out" => out(window, cx),
            _ => return false,
        }
        true
    }
    fn state(&self, _: &App) -> Value { json!({ "rows": self.list.iter().map(|x| json!({ "id": s(x, "id"), "label": name(x), "current": t(x, "current"), "desc": said(x) })).collect::<Vec<_>>(), "others": self.others().count() }) }
}

impl Render for Devices {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-sessions");
        page(self, "settings-sessions-col", "the signed-in devices", || {
            let mine = self.list.iter().find(|x| t(x, "current"));
            let me = cx.entity();
            let mut out_ = vec![part("settings-this", "This device", w::list_card().row(w::set_row("settings-mine", mine.map_or_else(|| "PC app".into(), name)).desc(mine.map(said).unwrap_or_default())
                .control(w::button("settings-sign-out", "Sign out").icon(IconName::LogOut).on_click(|_, window, cx| out(window, cx)))), "").into_any_element()];
            let n = self.others().count();
            if n == 0 { return out_; }
            let card = self.others().enumerate().fold(w::list_card(), |c, (i, x)| {
                let (id, me) = (s(x, "id"), me.clone());
                c.row(w::set_row(("settings-dev", i), name(x)).desc(said(x)).control(w::small_button(("settings-revoke", i), "Revoke", None, w::Kind::Default).on_click(move |_, window, cx| me.update(cx, |p, cx| p.end(Some(id.clone()), window, cx)))))
            });
            let mut others = part("settings-others", "Other devices", card, "");
            if n > 1 { others = others.button(w::small_button("settings-revoke-all", "Sign out the others", None, w::Kind::Default).on_click(move |_, window, cx| me.update(cx, |p, cx| p.end(None, window, cx)))); }
            out_.push(others.into_any_element());
            out_
        }, cx)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::core::prelude::v1::test;

    #[test]
    fn a_device_by_its_user_agent() {
        for (ua, want) in [
            ("Mozilla/5.0 (Windows NT 10.0) AppleWebKit Chrome/130 Safari/537 Edg/130", "Edge on Windows"), ("Mozilla/5.0 (Macintosh; Intel Mac OS X 14) Version/17 Safari/605", "Safari on macOS"),
            ("Mozilla/5.0 (Linux; Android 15) Chrome/130 Safari/537", "Chrome on Android"), ("Mozilla/5.0 (X11; Linux x86_64) Chrome/130 Electron/33 Safari/537", "PC app on Linux"),
            ("CrundiNative/1.24 (Windows)", "PC app on Windows"), ("Mozilla/5.0 (iPhone; CPU iPhone OS 18) Safari/604", "Safari on iOS"), ("curl/8", "Unknown device"), ("", "Unknown device"),
        ] { assert_eq!(agent(ua), want, "{ua}"); }
    }

    #[test]
    fn what_is_said_of_a_device() {
        let x = json!({ "ip": "10.0.0.2", "createdAt": 0, "lastSeenAt": 60000, "userAgent": "Firefox/130 (Windows)" });
        let w = said(&x);
        assert!(w.starts_with("10.0.0.2, signed in ") && w.contains(", last used "), "{w}");
        let x = json!({ "device": { "name": "Pixel 9" }, "createdAt": 60000, "lastSeenAt": 60000, "current": true });
        assert_eq!(name(&x), "Pixel 9");
        assert!(said(&x).starts_with("Crundi app, signed in ") && !said(&x).contains("last used"));
    }
}
