//! Settings' frame, with no server.

use super::{frame, on_signed_out, on_tab, open, pages::{self, PAGES}, props, test_ui, view};
use crate::homepool::testkit;
use core::prelude::v1::test;
use gpui::*;
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc, sync::{Arc, Mutex}};

pub(super) struct Host(AnyView, Pixels);
impl Render for Host { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().w(self.1).h(px(600.)).flex().flex_col().child(self.0.clone()) } }

/// The tab in a window, `w` wide.
pub(super) fn tab(cx: &mut TestAppContext, w: f32) -> (Entity<Host>, &mut VisualTestContext) {
    cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); });
    let v = cx.update(|cx| AnyView::from(frame::ent(cx)));
    let (h, cx) = cx.add_window_view(move |_, _| Host(v, px(w)));
    cx.run_until_parked();
    (h, cx)
}
fn on(cx: &mut VisualTestContext) -> Option<&'static str> { cx.run_until_parked(); cx.update(|_, cx| frame::on_show(cx)) }

#[gpui::test]
fn beside_the_list_the_first_page_is_open_and_alone_the_list(cx: &mut TestAppContext) {
    let (h, cx) = tab(cx, 1000.);
    assert_eq!(on(cx), Some("server"));
    h.update(cx, |h, cx| { h.1 = px(500.); cx.notify(); });
    assert_eq!(on(cx), Some("server"), "made narrow, the page stays");
    assert!(cx.update(|window, cx| frame::back(window, cx)));
    assert_eq!(on(cx), None);
    assert!(!cx.update(|window, cx| frame::back(window, cx)), "the list has nowhere to go back to");
    h.update(cx, |h, cx| { h.1 = px(1000.); cx.notify(); });
    assert_eq!(on(cx), Some("server"), "made wide with nothing open");
}

/// Every name opens its page, the old sections' too; one that is not there
/// yet waits until it is known, and gives way when it is known that it is not.
#[gpui::test]
fn a_page_opens_by_its_new_and_its_old_name(cx: &mut TestAppContext) {
    let (_, cx) = tab(cx, 1000.);
    for name in PAGES.iter().map(|p| p.id).chain(pages::OLD.iter().map(|o| o.0)) {
        let p = pages::named(name).unwrap();
        if p.act.is_some() || !cx.update(|_, cx| (p.when)(cx)) { continue; }
        assert!(cx.update(|_, cx| open(name, cx)), "{name}");
        assert_eq!(on(cx), Some(p.id), "{name}");
    }
    assert!(!cx.update(|_, cx| open("nothing-such", cx)));
    cx.update(|_, cx| { open("server", cx); });
    on(cx);
    cx.update(|_, cx| { open("pin", cx); });
    assert_eq!(cx.update(|_, cx| { let f = frame::state(cx); f["page"].clone() }), "server", "not known yet: what was open stays");
    cx.update(|_, cx| frame::learn(cx, |k| k.kid = serde_json::json!({ "ok": true, "pinSet": true })));
    assert_eq!(on(cx), Some("pin"));
}

/// What the list knows draws it again only when it is something new, and is
/// forgotten with the sign-in, but for this app's own update.
#[gpui::test]
fn the_list_draws_only_news(cx: &mut TestAppContext) {
    let n = Rc::new(Cell::new(0));
    cx.update(|cx| { let (n, e) = (n.clone(), frame::know_ent(cx)); cx.observe(&e, move |_, _| n.set(n.get() + 1)).detach(); });
    let u = serde_json::json!({ "available": true, "version": "1.24.0" });
    let news = |id: &str, cx: &App| (pages::page(id).unwrap().news)(cx).map(|s| s.to_string());
    cx.update(|cx| super::set_update_state(cx, &u));
    cx.update(|cx| super::set_update_state(cx, &u));
    assert_eq!(n.get(), 1);
    cx.update(|cx| {
        assert_eq!(news("device", cx).as_deref(), Some("1.24.0 of the app is available"));
        frame::learn(cx, |k| { k.kid = serde_json::json!({ "on": true }); k.server = serde_json::json!({ "available": true, "blocker": "No room", "latest": "1.24.0" }); });
        assert_eq!(news("kid", cx).as_deref(), Some("On now"));
        assert_eq!(news("pin", cx).as_deref(), Some("Not set"));
        assert_eq!(news("server", cx).as_deref(), Some("1.24.0 is available"));
        on_signed_out(cx);
        assert_eq!((news("kid", cx), news("server", cx)), (None, None));
        assert!(news("device", cx).is_some());
    });
}

// ─── The pages, with a small server ───

/// It answers as Settings needs it, `over` first; every path it was asked for is kept.
fn server(over: impl Fn(&str, &Value) -> Option<Value> + Send + 'static) -> (testkit::Fake, Arc<Mutex<Vec<String>>>) {
    let asked = Arc::new(Mutex::new(vec![]));
    let a = asked.clone();
    let f = testkit::Fake::start(move |path, body| {
        a.lock().unwrap().push(path.to_string());
        if let Some(v) = over(path, body) { return v; }
        match path {
            "/api/settings" => json!({ "ok": true, "systemPrompt": "Saved words.", "systemPromptMax": 40, "settings": { "WEB_PORT": "4000", "PROJECTS_DIR": "/srv/projects" }, "envPath": "/srv/.env", "autoParkMinutes": 60, "autoParkMin": 10, "limitWarmup": { "enabled": false }, "notifyPrefs": { "finished": "always" } }),
            "/api/auth/config" => json!({ "ok": true, "password": true, "passwordSet": true, "telegram": false, "telegramAvailable": true, "telegramBot": { "tokenSet": true, "status": "connected" }, "oauth": {} }),
            "/api/notify/channels" => json!({ "ok": true, "channels": [{ "id": "telegram", "label": "Telegram", "enabled": true, "available": true, "describe": "To the chat", "telegram": { "tokenSet": true, "chatId": "1" } }] }),
            "/api/update/status" => json!({ "ok": true, "update": { "current": "1.0.0", "channel": "production" }, "canRestart": true }),
            "/api/claude-update/status" => json!({ "ok": true, "claude": { "installed": "2.1", "canUpdate": true } }),
            "/api/auth/sessions" => json!({ "ok": true, "sessions": [{ "id": "a", "current": true, "createdAt": 1 }, { "id": "b", "createdAt": 1, "ip": "10.0.0.2" }, { "id": "c", "createdAt": 1 }] }),
            "/api/push/mobile" => json!({ "ok": true, "hasKey": true, "keyHint": "ck_1", "relayUrl": "https://push.example.com" }),
            "/api/voice/kid" => json!({ "error": "no kid mode" }),
            _ => json!({ "ok": true }),
        }
    });
    (f, asked)
}

fn opened<'a>(cx: &'a mut TestAppContext, f: &testkit::Fake) -> &'a mut VisualTestContext {
    let cx = testkit::window(cx, f);
    let v = cx.update(|window, cx| { on_tab("settings", cx); view("settings", window, cx).unwrap() });
    testkit::show(cx, v);
    cx
}
fn try_ui(name: &str, args: &[&str], cx: &mut VisualTestContext) -> bool {
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    let said = cx.update(|window, cx| test_ui(name, &args, window, cx));
    cx.run_until_parked();
    said.is_some_and(|v| v["ok"] == true)
}
fn ui(name: &str, args: &[&str], cx: &mut VisualTestContext) { assert!(try_ui(name, args, cx), "{name} {args:?}"); }
/// A value of the settings' props, by its path.
fn at(path: &str, cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); cx.update(|window, cx| props(window, cx)).pointer(path).cloned().unwrap_or(Value::Null) }
fn yes(on: bool, cx: &mut VisualTestContext) { assert!(cx.update(|window, cx| crundi_widgets::ask_answer(on, None, window, cx)), "it asks"); cx.run_until_parked(); }

/// H9: what is typed on one page is still there after another one is saved,
/// and after the tab was away, when the page is not read again.
#[gpui::test]
fn typed_words_stay_when_another_page_is_saved(cx: &mut TestAppContext) {
    let (f, asked) = server(|_, _| None);
    let cx = opened(cx, &f);
    ui("settings-open", &["config"], cx);
    assert_eq!(at("/pages/config/fields/web-port", cx), "4000");
    ui("settings-open", &["prompt"], cx);
    assert_eq!(at("/pages/prompt/all", cx), "Saved words.");
    ui("settings-field", &["sysprompt", "Typed and not saved"], cx);
    // Another page's own box, its Save, and one that saves at once.
    ui("settings-field", &["web-port", "4100"], cx);
    ui("settings-do", &["save-config"], cx);
    assert_eq!(f.posts("/api/settings").last().unwrap()["settings"]["WEB_PORT"], "4100");
    ui("settings-do", &["update-check"], cx);
    let n = asked.lock().unwrap().len();
    cx.update(|_, cx| { frame::stale("prompt", cx); on_tab("services", cx); on_tab("settings", cx); });
    assert_eq!(at("/pages/prompt/all", cx), "Typed and not saved");
    assert!(!asked.lock().unwrap()[n..].contains(&"/api/settings".to_string()), "touched: not read again");
    assert_eq!(at("/dirty", cx), true);
    ui("settings-do", &["save-prompts"], cx);
    assert_eq!(f.posts("/api/settings").last().unwrap(), &json!({ "systemPrompt": "Typed and not saved" }));
    assert_eq!(at("/dirty", cx), false);
}

/// Something typed and not saved: Stay keeps the page and the words, Leave
/// goes and the words are those that are saved.
#[gpui::test]
fn leaving_with_a_change_asks(cx: &mut TestAppContext) {
    let (f, _) = server(|_, _| None);
    let cx = opened(cx, &f);
    ui("settings-open", &["config"], cx);
    ui("settings-field", &["web-port", "4100"], cx);
    ui("settings-open", &["prompt"], cx);
    yes(false, cx);
    assert_eq!((at("/page", cx), at("/pages/config/fields/web-port", cx)), (json!("config"), json!("4100")));
    ui("settings-open", &["prompt"], cx);
    yes(true, cx);
    assert_eq!((at("/page", cx), at("/pages/config/fields/web-port", cx)), (json!("prompt"), json!("4000")));
    ui("settings-open", &["config"], cx);
    assert_eq!(at("/page", cx), "config", "nothing changed: no question");
}

/// "Hey Cru" being trained on this PC (Desktop's part of Voice assistant):
/// leaving the page asks first, in the web's words; Stay stays.
#[gpui::test]
fn leaving_while_hey_cru_trains_asks(cx: &mut TestAppContext) {
    use std::sync::atomic::{AtomicBool, Ordering};
    static TRAINING: AtomicBool = AtomicBool::new(false);
    let (f, _) = server(|_, _| None);
    let cx = opened(cx, &f);
    cx.update(|_, cx| crate::register_settings_busy(cx, "voice-device", |_| TRAINING.load(Ordering::Relaxed)));
    ui("settings-open", &["voice"], cx);
    TRAINING.store(true, Ordering::Relaxed);
    ui("settings-open", &["config"], cx);
    let asked = cx.update(|_, cx| crundi_widgets::ask_props(cx));
    assert_eq!((asked["title"].as_str(), asked["intro"].as_str()), (Some("Leave this page?"), Some("The recording is not finished.")));
    yes(false, cx);
    assert_eq!(at("/page", cx), "voice");
    TRAINING.store(false, Ordering::Relaxed);
    ui("settings-open", &["config"], cx);
    assert_eq!(at("/page", cx), "config", "no training: no question");
}

/// Too long is said and not cut, and is not sent.
#[gpui::test]
fn a_prompt_that_is_too_long_is_said(cx: &mut TestAppContext) {
    let (f, _) = server(|_, _| None);
    let cx = opened(cx, &f);
    ui("settings-open", &["sysprompt"], cx);
    assert_eq!(at("/pages/prompt/count", cx), "12 of 40");
    let long = "x".repeat(43);
    ui("settings-field", &["sysprompt", &long], cx);
    ui("settings-do", &["save-prompts"], cx);
    assert_eq!((at("/pages/prompt/all", cx), at("/pages/prompt/count", cx)), (json!(long), json!("43 of 40, 3 too long")));
    assert!(f.posts("/api/settings").is_empty());
}

/// Only the kind that was changed is sent; one that is refused goes back,
/// with the reason in its row.
#[gpui::test]
fn one_kind_of_notification_at_a_time(cx: &mut TestAppContext) {
    let (f, _) = server(|path, body| (path == "/api/settings" && body["notifyPrefs"].get("serviceUp").is_some()).then(|| json!({ "error": "Not now" })));
    let cx = opened(cx, &f);
    ui("settings-open", &["notify"], cx);
    let on = |k: &str, cx: &mut VisualTestContext| at(&format!("/pages/notifications/events/{k}"), cx);
    assert_eq!((on("finished", cx), on("serviceDown", cx), on("factory", cx)), (json!("always"), json!("always"), Value::Null), "a server from before factories");
    ui("settings-do", &["notify-pref", "finished", "never"], cx);
    assert_eq!(f.posts("/api/settings"), [json!({ "notifyPrefs": { "finished": "never" } })]);
    assert_eq!(on("finished", cx), "never");
    ui("settings-do", &["notify-pref", "serviceUp", "always"], cx);
    assert_eq!((on("serviceUp", cx), at("/pages/notifications/why/serviceUp", cx)), (json!("away"), json!("Not now")));
}

/// A page that did not load says why, and Retry (or coming back online) reads that page alone.
#[gpui::test]
fn each_page_has_its_own_failure(cx: &mut TestAppContext) {
    let up = Arc::new(Mutex::new(false));
    let u = up.clone();
    let (f, asked) = server(move |path, _| (path == "/api/auth/sessions" && !*u.lock().unwrap()).then(|| json!({ "error": "Down" })));
    let cx = opened(cx, &f);
    ui("settings-open", &["general"], cx);
    ui("settings-open", &["session"], cx);
    assert_eq!((at("/pages/sessions/state", cx), at("/pages/general/state", cx)), (json!("error"), json!("data")));
    *up.lock().unwrap() = true;
    asked.lock().unwrap().clear();
    ui("settings-do", &["sess-toggle"], cx);
    assert_eq!((at("/pages/sessions/state", cx), at("/pages/sessions/others", cx)), (json!("data"), json!(2)));
    assert_eq!(*asked.lock().unwrap(), ["/api/auth/sessions"]);
}

/// What ends something is asked for first; a No sends nothing.
#[gpui::test]
fn what_ends_something_asks(cx: &mut TestAppContext) {
    let (f, _) = server(|_, _| None);
    let cx = opened(cx, &f);
    ui("settings-open", &["session"], cx);
    ui("settings-do", &["sess-revoke", "b"], cx);
    yes(false, cx);
    assert!(f.posts("/api/auth/sessions/revoke").is_empty());
    ui("settings-do", &["sess-revoke", "b"], cx);
    yes(true, cx);
    ui("settings-do", &["sess-revoke-others"], cx);
    yes(true, cx);
    assert_eq!(f.posts("/api/auth/sessions/revoke"), [json!({ "id": "b" }), json!({ "others": true })]);
    ui("settings-do", &["restart"], cx);
    yes(false, cx);
    assert!(f.posts("/api/restart").is_empty());
}

/// A dialog's box is opened by its old name; it waits for what will do, and a
/// refusal stays in it with the words.
#[gpui::test]
fn a_dialog_with_a_hidden_box(cx: &mut TestAppContext) {
    let (f, _) = server(|path, body| (path == "/api/auth/config" && body["action"] == "set-password").then(|| if body["password"] == "123456789012" { json!({ "error": "Too easy" }) } else { json!({ "ok": true, "totpSecret": "ABCD", "uri": "otpauth://totp/x" }) }));
    let cx = opened(cx, &f);
    ui("settings-open", &["signin"], cx);
    ui("settings-field", &["new-password", "short"], cx);
    assert_eq!((at("/form/title", cx), at("/form/fields/new-password/why", cx), at("/form/waits", cx)), (json!("Change the password"), json!("At least 12 characters"), json!(true)));
    ui("settings-field", &["new-password", "123456789012"], cx);
    ui("settings-do", &["set-password"], cx);
    assert_eq!((at("/form/alert", cx), at("/form/busy", cx)), (json!("Too easy"), json!(false)));
    ui("settings-field", &["new-password", "correct horse battery"], cx);
    ui("settings-do", &["set-password"], cx);
    assert_eq!((at("/form", cx), at("/pages/signin/code", cx)), (Value::Null, json!(true)));
    // The code is shown once: leaving asks.
    ui("settings-open", &["general"], cx);
    yes(false, cx);
    ui("settings-do", &["have-code"], cx);
    ui("settings-open", &["general"], cx);
    assert_eq!(at("/page", cx), "general");
}

/// An older server keeps the Telegram bot in Configuration: three fields more, both or neither.
#[gpui::test]
fn an_older_servers_telegram_fields(cx: &mut TestAppContext) {
    let (f, _) = server(|path, body| (path == "/api/auth/config" && body.is_null()).then(|| json!({ "ok": true, "password": true })));
    let cx = opened(cx, &f);
    ui("settings-open", &["config"], cx);
    ui("settings-field", &["bot-token", " 1:A "], cx);
    ui("settings-do", &["save-config"], cx);
    assert!(f.posts("/api/settings").is_empty(), "the username is missing");
    ui("settings-field", &["bot-user", "me"], cx);
    ui("settings-field", &["bot-chat", " 77 "], cx);
    ui("settings-do", &["save-config"], cx);
    let sent = f.posts("/api/settings").pop().unwrap();
    assert_eq!((&sent["chatId"], &sent["settings"]["TELEGRAM_BOT_TOKEN"], &sent["settings"]["ALLOWED_USERNAME"], &sent["settings"]["PROJECTS_DIR"]), (&json!("77"), &json!("1:A"), &json!("me"), &json!("/srv/projects")));
    assert_eq!((at("/pages/config/fields/bot-chat", cx), at("/dirty", cx), at("/pages/config/saved", cx)), (json!("77"), json!(false), json!(true)));
}

/// Every page of the table can be opened alone, and says it has its data.
#[gpui::test]
fn each_page_alone(cx: &mut TestAppContext) {
    let (f, _) = server(|_, _| None);
    let cx = opened(cx, &f);
    for p in PAGES.iter().filter(|p| p.act.is_none()) {
        if !cx.update(|_, cx| (p.when)(cx)) { continue; }
        ui("settings-again", &[], cx);
        ui("settings-open", &[p.id], cx);
        assert_eq!((at("/page", cx), at("/state", cx)), (json!(p.id), json!("data")), "{}", p.id);
    }
}

/// Back to production asks nothing and is sent at once, from the control that
/// is being pressed (for the server, and for this app).
#[gpui::test]
fn back_to_production_is_sent_at_once(cx: &mut TestAppContext) {
    let (f, _) = server(|path, _| (path == "/api/update/status").then(|| json!({ "ok": true, "update": { "current": "1.0.0", "channel": "dev" }, "canRestart": true })));
    let cx = opened(cx, &f);
    assert_eq!(at("/pages/server/channel", cx), "dev");
    ui("settings-do", &["srv-set-channel", "0"], cx);
    assert_eq!(f.posts("/api/update/channel"), vec![json!({ "channel": "production" })]);
    cx.update(|_, cx| super::set_update_state(cx, &json!({ "channel": "dev" })));
    ui("settings-open", &["device"], cx);
    assert_eq!(at("/pages/device/channel", cx), 1);
    ui("settings-do", &["upd-set-channel", "0"], cx);
    assert_eq!(at("/pages/device/channel", cx), 0);
}

/// Back on the tab: the page on show and the list are read again and show what
/// is new, but a page that was read just now is not.
#[gpui::test]
fn back_on_the_tab_it_is_read_again(cx: &mut TestAppContext) {
    let now = Arc::new(Mutex::new("Saved words.".to_string()));
    let said = now.clone();
    let (f, asked) = server(move |path, _| (path == "/api/settings").then(|| json!({ "ok": true, "systemPrompt": *said.lock().unwrap(), "systemPromptMax": 40 })));
    let cx = opened(cx, &f);
    ui("settings-open", &["prompt"], cx);
    assert_eq!(at("/pages/prompt/all", cx), "Saved words.");
    let since = |n: usize, path: &str| asked.lock().unwrap()[n..].iter().filter(|p| *p == path).count();
    *now.lock().unwrap() = "From another device.".into();
    let n = asked.lock().unwrap().len();
    cx.update(|_, cx| { on_tab("services", cx); on_tab("settings", cx); });
    assert_eq!((at("/pages/prompt/all", cx), since(n, "/api/settings")), (json!("Saved words."), 0), "read a moment ago");
    assert_eq!(since(n, "/api/voice/kid"), 1, "the list's own words");
    cx.update(|_, cx| { frame::stale("prompt", cx); on_tab("services", cx); });
    let n = asked.lock().unwrap().len();
    cx.run_until_parked();
    assert_eq!(asked.lock().unwrap().len(), n, "away, it asks for nothing");
    cx.update(|_, cx| on_tab("settings", cx));
    assert_eq!(at("/pages/prompt/all", cx), "From another device.");
    assert_eq!((since(n, "/api/settings"), at("/page", cx), at("/dirty", cx)), (1, json!("prompt"), json!(false)));
}
