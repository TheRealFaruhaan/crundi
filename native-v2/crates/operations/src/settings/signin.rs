//! Sign-in: the ways in, one of which always stays on.

use super::{form::{self, Above, Field}, kit::*, pages::PageView};
use crundi_core::api::ApiResult;
use crundi_theme::IconName;
use crundi_widgets::{self as w, form::FormField, MenuRow, Tone};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Disableable as _;
use serde_json::{json, Map, Value};
use std::{collections::HashMap, time::{Duration, Instant}};

/// Google and GitHub: what is asked for there, and where to make the client.
struct Way { key: &'static str, name: &'static str, who: &'static str, hint: &'static str, make: &'static str, go: (&'static str, &'static str) }
const WAYS: [Way; 2] = [
    Way { key: "google", name: "Google", who: "Allowed Google email", hint: "you@gmail.com", make: "In the Google Cloud console, under APIs and Services, Credentials, make an OAuth client ID of the type Web application with this redirect address:", go: ("Open Google Cloud", "https://console.cloud.google.com/apis/credentials") },
    Way { key: "github", name: "GitHub", who: "Allowed GitHub username", hint: "your-username", make: "On GitHub, under Settings, Developer settings, OAuth Apps, make a new app with this callback address:", go: ("Open GitHub", "https://github.com/settings/applications/new") },
];
fn way(k: &str) -> Option<&'static Way> { WAYS.iter().find(|w| w.key == k) }
fn name_of(k: &str) -> &'static str { match k { "password" => "Password and code", "telegram" => "Telegram", k => way(k).map_or("", |w| w.name) } }

/// How often it is asked what came of a test, and for how long.
const ASK: Duration = Duration::from_millis(1500);
const UNTIL: Duration = Duration::from_secs(600);

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { held(cx, |_| SignIn { base: Base::new(), cfg: Value::Null, code: None, tests: HashMap::new() }) }

struct SignIn {
    base: Base,
    /// `/api/auth/config`.
    cfg: Value,
    /// A new password's code for the authenticator and its link: shown once, until the person has it.
    code: Option<(String, String)>,
    /// The tests that are waited for: their asking.
    tests: HashMap<&'static str, Task<()>>,
}

/// What can be done with a method now. The first, where it is the next step, is a button.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Do { Setup, Edit, Change, Test, Stop, Restart, Copy, Remove }
impl Do {
    fn id(self) -> &'static str { match self { Do::Setup => "setup", Do::Edit => "edit", Do::Change => "change", Do::Test => "test", Do::Stop => "stop", Do::Restart => "restart", Do::Copy => "copy", Do::Remove => "remove" } }
    fn label(self) -> &'static str { match self { Do::Setup => "Set up", Do::Edit => "Edit", Do::Change => "Change", Do::Test => "Test", Do::Stop => "Stop waiting", Do::Restart => "Restart", Do::Copy => "Copy the redirect address", Do::Remove => "Remove" } }
    fn row(self) -> MenuRow {
        let icon = match self { Do::Setup | Do::Edit => IconName::Pencil, Do::Change => IconName::Key, Do::Test => IconName::Check, Do::Stop => IconName::X, Do::Restart => IconName::RotateCcw, Do::Copy => IconName::Copy, Do::Remove => IconName::Trash };
        let r = MenuRow::item(self.id(), self.label()).icon(icon);
        if self == Do::Remove { r.danger().sep() } else { r }
    }
}

/// A method as its row shows it.
#[derive(PartialEq, Debug)]
struct Row { on: bool, can: bool, words: String, next: Option<Do>, more: Vec<Do> }

fn method(cfg: &Value, k: &str, waiting: bool) -> Row {
    let on = t(cfg, k);
    let row = |can: bool, words: String, next: Option<Do>, all: Vec<Do>| Row { on, can: can || on, words, next, more: if all.len() > 1 || all.first().copied() != next { all } else { vec![] } };
    match k {
        "password" => {
            let set = t(cfg, "passwordSet");
            let step = if set { Do::Change } else { Do::Setup };
            row(set, if set { "A password and the 6-digit code of your authenticator" } else { "Not set up" }.into(), Some(step), vec![step])
        }
        "telegram" => {
            let (b, can) = (&cfg["telegramBot"], t(cfg, "telegramAvailable"));
            if !b.is_object() { return row(can, "".into(), None, vec![]); }
            let (set, restart) = (t(b, "tokenSet"), t(b, "restartRequired"));
            let at = |k: &str| { let u = s(b, k); if u.is_empty() { None } else { Some(format!("@{u}")) } };
            let words = if !set { "Not set up".into() } else if restart { "Saved. Restart Crundi to start the bot, then turn it on.".into() }
                else if s(b, "status") == "connected" { format!("Bot {}is connected, for {}", at("botUsername").map(|u| u + " ").unwrap_or_default(), at("allowedUsername").unwrap_or_else(|| "the account you set".into())) }
                else { "The bot is offline. Check its token, and that no other server uses it.".into() };
            let mut all = vec![];
            if restart { all.push(Do::Restart); }
            all.push(if set { Do::Edit } else { Do::Setup });
            if set { all.push(Do::Remove); }
            row(can, words, if restart { Some(Do::Restart) } else if set { None } else { Some(Do::Setup) }, all)
        }
        _ => {
            let o = &cfg["oauth"][k];
            let (set, works) = (t(o, "configured"), t(o, "verified"));
            if waiting { return row(set && works, "Waiting for the sign-in in the other window".into(), Some(Do::Stop), vec![Do::Stop]); }
            let who = { let v = s(o, "verifiedAs"); if v.is_empty() { s(o, "allowed") } else { v } };
            let words = if !set { "Not set up".into() } else if !works { "Saved. Test it to turn it on.".into() } else { format!("For {who}{}", if t(o, "idPinned") { ", held to that account even if it is renamed" } else { "" }) };
            if !set { return row(false, words, Some(Do::Setup), vec![Do::Setup]); }
            let mut all = vec![Do::Test, Do::Edit];
            if !s(&cfg["callbackUrls"], k).is_empty() { all.push(Do::Copy); }
            all.push(Do::Remove);
            row(works, words, if works { None } else { Some(Do::Test) }, all)
        }
    }
}

/// The methods this server has.
fn methods(cfg: &Value) -> Vec<&'static str> { ["password", "telegram"].into_iter().chain(WAYS.iter().map(|w| w.key).filter(|_| cfg["oauth"].is_object())).collect() }

fn config(body: Value) -> impl FnOnce(&crundi_core::api::Api) -> ApiResult + Send + 'static { move |api| meant(api.post("/api/auth/config", &body)) }

impl SignIn {
    /// From a dialog's yes: it is sent, the dialog closes and the page is read again, or it says why not.
    fn send(me: WeakEntity<Self>, body: Value, reply: form::Reply, then: impl FnOnce(&mut Self, &Value, &mut Context<Self>) + 'static, cx: &mut App) {
        go(cx, config(body), move |r, cx| match r {
            Err(e) => reply.refused(why(&e), cx),
            Ok(v) => { reply.done(cx); let _ = me.update(cx, |p, cx| { then(p, &v, cx); p.load(cx); cx.notify(); }); }
        });
    }
    fn toggle(&mut self, k: &'static str, on: bool, cx: &mut Context<Self>) {
        let body = json!({ "action": if on { "enable" } else { "disable" }, "method": k });
        save(self, cx, k, if on { "true" } else { "false" }, config(body), move |p, _, cx| { p.cfg[k] = on.into(); toast_ok(cx, &format!("{} sign-in {}", name_of(k), if on { "on" } else { "off" })); });
    }
    fn act_on(&mut self, k: &'static str, what: Do, window: &mut Window, cx: &mut Context<Self>) {
        match (k, what) {
            (_, Do::Restart) => restart(window, cx),
            (_, Do::Test) => self.test(k, cx),
            (_, Do::Stop) => { self.tests.remove(k); cx.notify(); }
            (_, Do::Copy) => { let url = s(&self.cfg["callbackUrls"], k); w::copy_text(url, "Copied", cx); }
            (_, Do::Remove) => self.remove(k, window, cx),
            ("password", _) => self.password(window, cx),
            ("telegram", _) => self.telegram(window, cx),
            _ => self.oauth(k, window, cx),
        }
    }
    fn password(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let (set, me) = (t(&self.cfg, "passwordSet"), cx.weak_entity());
        let field = Field::secret(FormField::new("new-password", "New password", "").desc("At least 12 characters. It comes with a new code for your authenticator: the old one stops working.").required())
            .check(|v| if v.encode_utf16().count() < 12 { "At least 12 characters" } else { "" });
        form::open(form::Form { title: if set { "Change the password" } else { "Set a password" }.into(), fields: vec![field], ok: if set { "Change" } else { "Set" }, ..Default::default() }, move |v, reply, cx| {
            Self::send(me.clone(), json!({ "action": "set-password", "password": form::of(&v, "new-password") }), reply, |p, v, _| { p.code = Some((s(v, "totpSecret"), s(v, "uri"))).filter(|c| !c.0.is_empty()); p.base.top(); }, cx);
        }, window, cx);
    }
    fn telegram(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let (b, me) = (&self.cfg["telegramBot"], cx.weak_entity());
        form::open(form::Form {
            title: "Telegram".into(), ok: "Save",
            above: vec![Above::Words("In Telegram, message @BotFather, send /newbot, and copy the token it gives you. The same bot sends the Telegram notifications.".into()), Above::Link("Open @BotFather".into(), "https://t.me/BotFather".into())],
            fields: vec![
                Field::secret(FormField::new("tg-token", "Bot token", "").placeholder(if t(b, "tokenSet") { "Saved. Leave empty to keep it" } else { "123456:ABC-DEF..." }).mono()),
                Field::text(FormField::new("tg-user", "Your Telegram username", s(b, "allowedUsername")).placeholder("your-username").required()),
            ],
        }, move |v, reply, cx| {
            Self::send(me.clone(), json!({ "action": "telegram-save", "botToken": form::of(&v, "tg-token"), "allowedUsername": form::of(&v, "tg-user") }), reply, |_, v, cx| toast_ok(cx, if t(v, "restartRequired") { "Saved. The bot starts after a restart." } else { "Saved" }), cx);
        }, window, cx);
    }
    fn oauth(&mut self, k: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(p) = way(k) else { return };
        let (o, url, me) = (&self.cfg["oauth"][k], s(&self.cfg["callbackUrls"], k), cx.weak_entity());
        let mut above = vec![Above::Words(p.make.into()), Above::Address { copy: !url.is_empty(), text: if url.is_empty() { "Unknown until this server has a public address".into() } else { url.clone().into() } }];
        if ["http://localhost/", "http://localhost:"].iter().any(|l| url.starts_with(l)) { above.push(Above::Small("A local address: it works only when signing in on this computer.".into())); }
        above.push(Above::Link(p.go.0.into(), p.go.1.into()));
        let id = |f: &str| format!("{k}-{f}");
        form::open(form::Form { title: p.name.into(), ok: "Save", above, fields: vec![
            Field::text(FormField::new(&id("id"), "Client ID", s(o, "clientId")).mono().required()),
            Field::secret(FormField::new(&id("secret"), "Client secret", "").placeholder(if t(o, "secretSet") { "Saved. Leave empty to keep it" } else { "" }).mono()),
            Field::text(FormField::new(&id("allowed"), p.who, s(o, "allowed")).placeholder(p.hint).required()),
        ] }, move |v, reply, cx| {
            let of = |f: &str| form::of(&v, &format!("{k}-{f}"));
            Self::send(me.clone(), json!({ "action": "oauth-save", "provider": k, "clientId": of("id"), "clientSecret": of("secret"), "allowed": of("allowed") }), reply, move |p, _, _| p.base.say(k, ""), cx);
        }, window, cx);
    }
    fn remove(&mut self, k: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        let (body, what) = if k == "telegram" { ("Telegram sign-in and Telegram notifications both stop after the next restart.", json!({ "action": "telegram-clear" })) } else { ("Its client ID and secret are forgotten.", json!({ "action": "oauth-clear", "provider": k })) };
        let me = cx.weak_entity();
        ask(window, cx, format!("Remove {} sign-in?", name_of(k)), body, "Remove", true, move |reply, _, cx| {
            let me = me.clone();
            answer(reply, cx, config(what.clone()), move |_, cx| { let _ = me.update(cx, |p, cx| { p.base.say(k, ""); p.load(cx) }); });
        });
    }

    /// The person's browser opens the provider's own page, and it is asked what came of it.
    fn test(&mut self, k: &'static str, cx: &mut Context<Self>) {
        let (body, me) = (json!({ "provider": k, "purpose": "test", "origin": crate::services::kit::base(cx), "desktop": true }), cx.weak_entity());
        go(cx, move |api| meant(api.post("/api/auth/oauth/start", &body)), move |r, cx| {
            let d = match r { Ok(d) => d, Err(e) => return toast_error(cx, &why(&e)) };
            let _ = me.update(cx, |p, cx| {
                // (Left while the server was asked: nobody waits for it.)
                if !p.base.on { return; }
                crate::skills::common::open_url(&s(&d, "url"));
                p.base.say(k, "");
                p.wait_for(k, s(&d, "pollId"), cx);
            });
        });
    }
    fn wait_for(&mut self, k: &'static str, poll: String, cx: &mut Context<Self>) {
        let since = Instant::now();
        self.tests.insert(k, cx.spawn(async move |me, cx| loop {
            cx.background_executor().timer(ASK).await;
            if since.elapsed() > UNTIL { let _ = me.update(cx, |p, cx| p.over(k, "The test ran out of time".into(), cx)); return; }
            let Ok(Some(api)) = me.update(cx, |_, cx| crundi_shell::api(cx)) else { return };
            let body = json!({ "pollId": poll });
            let r = cx.background_executor().spawn(async move { api.post("/api/auth/oauth/poll", &body).unwrap_or(Value::Null) }).await;
            let who = s(&r, "account");
            let said = match s(&r, "status").as_str() {
                "done" => { let _ = me.update(cx, |_, cx| toast_ok(cx, &format!("{} sign-in works{}", name_of(k), if who.is_empty() { "".into() } else { format!(" ({who})") }))); String::new() }
                "failed" => { let e = s(&r, "error"); format!("{}{}", if e.is_empty() { "The test did not pass" } else { &e }, if who.is_empty() { "".into() } else { format!(" (signed in as {who})") }) }
                "expired" => "The test ran out of time".into(),
                _ => continue,
            };
            let _ = me.update(cx, |p, cx| p.over(k, said, cx));
            return;
        }));
        cx.notify();
    }
    fn over(&mut self, k: &'static str, said: String, cx: &mut Context<Self>) {
        // (Its own task: it ends by itself.)
        if let Some(t) = self.tests.remove(k) { t.detach(); }
        self.base.say(k, said);
        self.load(cx);
        cx.notify();
    }
}

impl Body for SignIn {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    fn load(&mut self, cx: &mut Context<Self>) { read(self, cx, |api| meant(api.get("/api/auth/config")), |p, d, _| p.cfg = d); }
    fn dirty(&self, _: &App) -> bool { self.code.is_some() || !self.tests.is_empty() }
    fn lost(&self, _: &App) -> Option<SharedString> { Some(if self.code.is_some() { "The new code for your authenticator is not shown again." } else { "A sign-in test is still waiting. Leaving stops it." }.into()) }
    fn left(&mut self, _: &mut Context<Self>) { self.code = None; self.tests.clear(); }
    fn act(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> bool {
        let k = args.first().and_then(|a| methods(&self.cfg).into_iter().find(|m| m == a));
        match (name, k) {
            ("set-password", _) => self.password(window, cx),
            ("method-toggle", Some(k)) => self.toggle(k, args.get(1).is_some_and(|a| a == "true"), cx),
            ("tg-save", _) => self.telegram(window, cx),
            ("tg-clear", _) => self.remove("telegram", window, cx),
            ("oauth-save", Some(k)) => self.oauth(k, window, cx),
            ("oauth-test", Some(k)) => self.test(k, cx),
            ("oauth-stop", Some(k)) => self.act_on(k, Do::Stop, window, cx),
            ("oauth-clear", Some(k)) => self.remove(k, window, cx),
            ("oauth-copy", Some(k)) => self.act_on(k, Do::Copy, window, cx),
            ("have-code", _) => { self.code = None; cx.notify(); }
            _ => return false,
        }
        true
    }
    fn state(&self, _: &App) -> Value {
        json!({ "code": self.code.is_some(), "methods": methods(&self.cfg).into_iter().map(|k| { let r = method(&self.cfg, k, self.tests.contains_key(k)); (k.to_string(), json!({ "on": self.base.on(k, r.on), "can": r.can, "words": r.words, "next": r.next.map(Do::label), "more": r.more.iter().map(|d| d.label()).collect::<Vec<_>>(), "why": self.base.why(k).to_string(), "waiting": self.tests.contains_key(k) })) }).collect::<Map<_, _>>(),
            "user": s(&self.cfg["telegramBot"], "allowedUsername"), "googleId": s(&self.cfg["oauth"]["google"], "clientId"), "callback": self.cfg["callbackUrls"] })
    }
}

impl Render for SignIn {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-signin");
        let rows = methods(&self.cfg).into_iter().map(|k| (k, method(&self.cfg, k, self.tests.contains_key(k)))).map(|(k, r)| {
            let (me, me1, me2) = (cx.entity(), cx.entity(), cx.entity());
            let next = r.next.map(|d| w::small_button(SharedString::from(format!("settings-{k}-next")), d.label(), None, w::Kind::Default).on_click(move |_, window, cx| me.update(cx, |p, cx| p.act_on(k, d, window, cx))).into_any_element());
            let more = (!r.more.is_empty()).then(|| {
                let (rows, all) = (r.more.clone(), r.more.clone());
                w::row_menu(SharedString::from(format!("settings-{k}-more")), name_of(k), move |_| rows.iter().map(|d| d.row()).collect(), move |id, window, cx| if let Some(d) = all.iter().find(|d| d.id() == id) { me1.update(cx, |p, cx| p.act_on(k, *d, window, cx)) })
                    .tip(format!("More for {}", name_of(k))).button(window, cx).into_any_element()
            });
            let on = w::switch(SharedString::from(format!("settings-{k}-on")), self.base.on(k, r.on), move |on, _, cx| me2.update(cx, |p, cx| p.toggle(k, *on, cx))).disabled(!r.can).into_any_element();
            w::set_row(SharedString::from(format!("settings-way-{k}")), name_of(k)).desc(r.words).error(self.base.why(k)).control(ctls(next.into_iter().chain(more).chain([on])))
        }).collect::<Vec<_>>();
        page(self, "settings-signin-col", "the sign-in settings", || {
            let mut out = vec![];
            if let Some((code, uri)) = &self.code {
                let uri = uri.clone();
                let acts = div().flex().flex_wrap().gap(crundi_theme::T::S_2)
                    .when(!uri.is_empty(), |d| d.child(w::button("settings-code-open", "Open the authenticator").icon(IconName::ExternalLink).on_click(move |_, _, cx| open_code(&uri, cx))))
                    .child(w::button("settings-code-have", "I have it").on_click(cx.listener(|p, _, _, cx| { p.code = None; cx.notify(); })));
                out.push(stack([
                    w::notice("settings-code-note", Tone::Warn, "Add this code to your authenticator app now. It is shown once, and you cannot sign in with the new password without it.").into_any_element(),
                    w::list_card().block(w::kv("settings-code", [w::kv_row("Code", code.clone()).copy()])).into_any_element(), acts.into_any_element(),
                ]).into_any_element());
            }
            out.push(part("settings-signin", "", rows.into_iter().fold(w::list_card(), |c, r| c.row(r)), "Any one of these is enough, and one always stays on.").into_any_element());
            out
        }, cx)
    }
}

/// The authenticator on this PC, where it has one (under the test driver nothing is opened).
fn open_code(uri: &str, cx: &mut App) { if uri.starts_with("otpauth://") && std::env::var_os("CRUNDI_TEST_PORT").is_none() { cx.open_url(uri); } }

#[cfg(test)]
mod tests {
    use super::*;
    use ::core::prelude::v1::test;

    #[test]
    fn a_method_and_its_next_step() {
        let cfg = json!({ "password": true, "passwordSet": true, "telegram": false, "telegramAvailable": false, "telegramBot": { "tokenSet": true, "restartRequired": true },
            "google": false, "github": true, "oauth": { "google": { "configured": true }, "github": { "configured": true, "verified": true, "allowed": "octo", "verifiedAs": "octocat", "idPinned": true } }, "callbackUrls": { "google": "https://x/cb" } });
        assert_eq!(methods(&cfg), ["password", "telegram", "google", "github"]);
        let p = method(&cfg, "password", false);
        assert_eq!((p.on, p.can, p.next, p.more), (true, true, Some(Do::Change), vec![]));
        let b = method(&cfg, "telegram", false);
        assert_eq!((b.can, b.next, b.more), (false, Some(Do::Restart), vec![Do::Restart, Do::Edit, Do::Remove]));
        let g = method(&cfg, "google", false);
        assert_eq!((g.can, g.words.as_str(), g.next, g.more), (false, "Saved. Test it to turn it on.", Some(Do::Test), vec![Do::Test, Do::Edit, Do::Copy, Do::Remove]));
        let g = method(&cfg, "google", true);
        assert_eq!((g.words.as_str(), g.next, g.more), ("Waiting for the sign-in in the other window", Some(Do::Stop), vec![]));
        let h = method(&cfg, "github", false);
        assert_eq!((h.words.as_str(), h.next, h.more), ("For octocat, held to that account even if it is renamed", None, vec![Do::Test, Do::Edit, Do::Remove]));
        // An older server: Telegram alone with its switch, and no Google or GitHub.
        let old = json!({ "telegram": true, "telegramAvailable": true });
        assert_eq!(methods(&old), ["password", "telegram"]);
        assert_eq!(method(&old, "telegram", false), Row { on: true, can: true, words: "".into(), next: None, more: vec![] });
    }
}
