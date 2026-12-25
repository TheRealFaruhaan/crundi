//! Notifications: where they go, and which of them come when.

use super::{form, kit::*, pages::PageView};
use crundi_widgets as w;
use gpui::*;
use gpui_component::Disableable as _;
use serde_json::{json, Map, Value};

const MODES: [(&str, &str); 3] = [("always", "Always"), ("away", "When away"), ("never", "Never")];
/// What there is to tell: its key, its words, and what an older server that says nothing of it does.
const EVENTS: [(&str, &str, &str); 19] = [
    ("finished", "Claude finishes", "away"), ("needsInput", "Claude needs an answer", "away"),
    ("kanbanTask", "A Kanban card changes column", "never"), ("kanbanSubtask", "A sub task is ticked", "never"),
    ("scheduleRun", "A schedule runs", "away"), ("scheduledChat", "A scheduled chat has its result", "always"),
    ("factory", "A factory run starts, needs you or ends", "always"),
    ("serviceDown", "A service stops or crashes", "always"), ("serviceUp", "A service starts", "away"),
    ("forwardDown", "A watched forward goes down", "always"), ("forwardUp", "A watched forward is back", "away"),
    ("mindmapAdd", "A mindmap node is added", "never"), ("mindmapDelete", "A mindmap node is deleted", "never"),
    ("browserLaunch", "Claude opens a browser", "never"), ("browserStop", "A browser of Claude\u{2019}s closes", "never"),
    ("secretRequest", "A secret is asked for", "always"), ("collabPermission", "A collaborator\u{2019}s Claude asks for permission", "away"),
    ("updateAvailable", "A new Claude Code version is out", "away"), ("limitReset", "A usage limit resets", "always"),
];

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> { held(cx, |_| Notify { base: Base::new(), prefs: Map::new(), chans: vec![] }) }

struct Notify { base: Base, prefs: Map<String, Value>, chans: Vec<Value> }

/// How the Telegram bot stands, in a word or two.
fn bot_words(b: &Value) -> String {
    let status = { let x = s(b, "botStatus"); if x.is_empty() { s(b, "status") } else { x } };
    if !t(b, "tokenSet") { "Not set up".into() } else if t(b, "restartRequired") { "Saved, waiting for a restart".into() }
    else if status == "connected" { let u = s(b, "botUsername"); if u.is_empty() { "Connected".into() } else { format!("Connected as @{u}") } } else { "Offline".into() }
}

/// What a way of telling says of itself, in this screen's words.
fn about(c: &Value) -> String {
    let d = s(c, "describe");
    if t(c, "alwaysOn") { return d.strip_prefix("Always on.").map(|r| r.trim_start().to_string()).unwrap_or(d); }
    if t(c, "available") { return d; }
    let why = s(c, "unavailableReason");
    if why.is_empty() { d } else { why }.replace("enter it in Settings", "enter it under Phone app")
}

impl Notify {
    fn mode(&self, k: &str) -> &str { self.prefs.get(k).and_then(Value::as_str).unwrap_or_else(|| EVENTS.iter().find(|e| e.0 == k).map_or("never", |e| e.2)) }
    /// (A server from before factories tells none of it.)
    fn events(&self) -> impl Iterator<Item = &'static (&'static str, &'static str, &'static str)> + '_ { EVENTS.iter().filter(|e| e.0 != "factory" || self.prefs.contains_key("factory")) }
    fn pick(&mut self, key: &'static str, mode: &'static str, cx: &mut Context<Self>) {
        if self.base.shown(key, self.mode(key)) == mode { return; }
        // Only this one: the others may have been changed from another device since the page was read.
        save(self, cx, key, mode, move |api| api.post("/api/settings", &json!({ "notifyPrefs": { key: mode } })), move |p, _, _| { p.prefs.insert(key.into(), mode.into()); });
    }
    fn channel(&mut self, id: &str, on: bool, cx: &mut Context<Self>) {
        let (id, body) = (id.to_string(), json!({ "id": id, "enabled": on }));
        save(self, cx, &format!("ch-{id}"), if on { "true" } else { "false" }, move |api| api.post("/api/notify/channels", &body), move |p, _, _| if let Some(c) = p.chans.iter_mut().find(|c| s(c, "id") == id) { c["enabled"] = on.into(); });
    }
    fn chat(&self) -> String { self.chans.iter().find(|c| s(c, "id") == "telegram").map(|c| s(&c["telegram"], "chatId")).unwrap_or_default() }
    fn send_chat(me: WeakEntity<Self>, id: String, done: impl FnOnce(Result<(), SharedString>, &mut App) + 'static, cx: &mut App) {
        go(cx, move |api| meant(api.post("/api/notify/telegram/chat", &json!({ "chatId": id.trim() }))), move |r, cx| {
            done(r.as_ref().map(|_| ()).map_err(why), cx);
            if r.is_ok() { let _ = me.update(cx, |p, cx| p.load(cx)); }
        });
    }
    fn chat_form(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.weak_entity();
        let f = w::form::FormField::new("chat-id", "Chat ID", self.chat()).desc("Where the messages go. Send /start to the bot and it fills itself in.").mono();
        form::open(form::Form { title: "Telegram chat".into(), fields: vec![form::Field::text(f)], ok: "Save", ..Default::default() },
            move |v, reply, cx| Self::send_chat(me.clone(), form::of(&v, "chat-id"), move |r, cx| match r { Ok(()) => reply.done(cx), Err(e) => reply.refused(e, cx) }, cx), window, cx);
    }
}

impl Body for Notify {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    fn load(&mut self, cx: &mut Context<Self>) {
        read(self, cx, |api| Ok((meant(api.get("/api/settings"))?, api.get("/api/notify/channels").unwrap_or(Value::Null))), |p, (d, c), _| {
            p.prefs = d["notifyPrefs"].as_object().cloned().unwrap_or_default();
            p.chans = c["channels"].as_array().cloned().unwrap_or_default();
        });
    }
    fn act(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> bool {
        match (name, args) {
            ("notify-pref", [k, m, ..]) => { let (Some(e), Some(m)) = (EVENTS.iter().find(|e| e.0 == k), MODES.iter().find(|x| x.0 == m)) else { return false }; self.pick(e.0, m.0, cx); }
            ("channel-toggle", [id, on, ..]) => self.channel(id, on == "true", cx),
            ("chat-save", _) => self.chat_form(window, cx),
            _ => return false,
        }
        true
    }
    fn state(&self, _: &App) -> Value {
        json!({ "events": self.events().map(|e| (e.0.to_string(), json!(self.base.shown(e.0, self.mode(e.0))))).collect::<Map<_, _>>(),
            "why": self.events().filter(|e| !self.base.why(e.0).is_empty()).map(|e| (e.0.to_string(), json!(self.base.why(e.0).to_string()))).collect::<Map<_, _>>(),
            "channels": self.chans.iter().map(|c| { let id = s(c, "id"); json!({ "id": id, "enabled": t(c, "alwaysOn") || self.base.on(&format!("ch-{id}"), t(c, "enabled")), "canToggle": !t(c, "alwaysOn") && t(c, "available"), "words": about(c), "why": self.base.why(&format!("ch-{id}")).to_string(), "bot": if c["telegram"].is_object() { json!(bot_words(&c["telegram"])) } else { Value::Null }, "chatId": s(&c["telegram"], "chatId") }) }).collect::<Vec<_>>() })
    }
}

impl Render for Notify {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-notifications");
        page(self, "settings-notify-col", "the notifications", || {
            let me = cx.entity();
            let mut card = w::list_card();
            for c in &self.chans {
                let id = s(c, "id");
                let row = w::set_row(SharedString::from(format!("settings-ch-{id}")), s(c, "label")).desc(about(c));
                // (The system's own notifications are this PC's "This browser": no row for it.)
                card = card.row(if t(c, "alwaysOn") { row.value("Always on") } else {
                    let (key, me, id1) = (format!("ch-{id}"), me.clone(), id.clone());
                    row.error(self.base.why(&key)).control(w::switch(SharedString::from(format!("settings-{key}")), self.base.on(&key, t(c, "enabled")), move |on, _, cx| me.update(cx, |p, cx| p.channel(&id1, *on, cx))).disabled(!t(c, "available")))
                });
                if id == "telegram" && c["telegram"].is_object() {
                    let (b, me, chat) = (&c["telegram"], me.clone(), s(&c["telegram"], "chatId"));
                    card = card.row(w::set_row("settings-bot", "Telegram bot").value(bot_words(b)).go(|_, cx| { super::open("signin", cx); }))
                        .row(w::set_row("settings-chat", "Telegram chat").value(if chat.is_empty() { "Not set".into() } else { chat }).go(move |window, cx| me.update(cx, |p, cx| p.chat_form(window, cx))));
                }
            }
            let mut when = w::list_card();
            for e in self.events() {
                let (key, me) = (e.0, me.clone());
                let on = MODES.iter().position(|m| m.0 == self.base.shown(key, self.mode(key))).unwrap_or(2);
                let pick = w::dropdown_of(SharedString::from(format!("settings-on-{key}")), MODES.iter().map(|m| m.1.into()).collect(), on, false, true, move |i, _, cx| me.update(cx, |p, cx| p.pick(key, MODES[i].0, cx)));
                when = when.row(w::set_row(SharedString::from(format!("settings-ev-{key}")), e.1).error(self.base.why(key)).control(div().w(super::sizes::WHEN_W).child(pick)));
            }
            let mut out = vec![];
            if !self.chans.is_empty() { out.push(part("settings-where", "Where", card, "").into_any_element()); }
            out.push(part("settings-when", "When", when, "When away: only while no Crundi window has your attention.").into_any_element());
            out
        }, cx)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::core::prelude::v1::test;

    /// Every kind of event the web has, in its order, its words and its defaults.
    #[test]
    fn the_events_are_the_webs() {
        let src = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../../../app/vendor/crundi-settings.js")).unwrap();
        let list = src.split_once("var EVENTS = [").unwrap().1.split_once("\n  ];").unwrap().0;
        let web: Vec<Vec<&str>> = list.split("['").skip(1).map(|e| e.split(']').next().unwrap().trim_end_matches('\'').split("', '").collect()).collect();
        assert_eq!(web, EVENTS.iter().map(|e| vec![e.0, e.1, e.2]).collect::<Vec<_>>());
    }

    #[test]
    fn a_way_of_telling_in_words() {
        let c = |v: Value| about(&v);
        assert_eq!(c(json!({ "alwaysOn": true, "describe": "Always on. In every open window." })), "In every open window.");
        assert_eq!(c(json!({ "available": false, "unavailableReason": "Get a key, then enter it in Settings", "describe": "To the phone" })), "Get a key, then enter it under Phone app");
        assert_eq!(bot_words(&json!({ "tokenSet": true, "botStatus": "connected", "botUsername": "crundi_bot" })), "Connected as @crundi_bot");
        assert_eq!(bot_words(&json!({ "tokenSet": true, "restartRequired": true })), "Saved, waiting for a restart");
        assert_eq!((bot_words(&json!({})), bot_words(&json!({ "tokenSet": true, "status": "offline" }))), ("Not set up".into(), "Offline".into()));
    }
}
