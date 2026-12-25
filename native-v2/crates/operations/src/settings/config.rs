//! Configuration: what the server reads when it starts, kept in its file.

use super::{kit::*, pages::PageView};
use crundi_theme::{IconName, T};
use crundi_widgets::{self as w, InputState, Tone};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Map, Value};

/// A field: its name in the file, its label, an example, what it is for, whether it is hidden; the driver's name.
struct Env { key: &'static str, label: &'static str, hint: &'static str, desc: &'static str, secret: bool, drive: &'static str }
const fn env(key: &'static str, label: &'static str, hint: &'static str, desc: &'static str, secret: bool, drive: &'static str) -> Env { Env { key, label, hint, desc, secret, drive } }

/// The first three only on an older server, which keeps the Telegram bot here;
/// a newer one has it under Sign-in and Notifications.
const TELEGRAM: usize = 3;
const ENV: [Env; 8] = [
    env("TELEGRAM_BOT_TOKEN", "Telegram bot token", "123456:ABC-DEF...", "From @BotFather. Optional.", true, "bot-token"),
    env("ALLOWED_USERNAME", "Allowed Telegram username", "your-username", "Who may sign in with it and gets its messages.", false, "bot-user"),
    env("chatId", "Telegram chat ID", "Filled in when you send /start to the bot", "", false, "bot-chat"),
    env("PROJECTS_DIR", "Projects folder", "", "Every folder in it is a project. Empty: projects are added one by one.", false, "projects-dir"),
    env("WEB_PORT", "Web port", "0", "0 picks a free one.", false, "web-port"),
    env("CLOUDFLARE_TUNNEL_TOKEN", "Cloudflare tunnel token", "Optional", "For your own domain. Empty: a quick tunnel with a random address.", true, "tunnel-token"),
    env("CLOUDFLARE_TUNNEL_URL", "Cloudflare tunnel URL", "https://crundi.example.com", "The address that token serves.", false, "tunnel-url"),
    env("DATA_DIR", "Data folder", "The default folder", "Where Crundi keeps its data.", false, "data-dir"),
];

/// A projects folder as the server's own system writes one, by the path of its file.
fn example(env_path: &str) -> &'static str {
    let p = env_path.as_bytes();
    if env_path.contains('\\') || (p.len() > 1 && p[0].is_ascii_alphabetic() && p[1] == b':') { "C:\\Users\\you\\projects" } else if env_path.starts_with("/Users/") { "/Users/you/projects" } else { "/home/you/projects" }
}

pub fn make(window: &mut Window, cx: &mut App) -> Box<dyn PageView> {
    let boxes = ENV.each_ref().map(|e| cx.new(|cx| { let st = InputState::new(window, cx).placeholder(e.hint); if e.secret { w::secret_state(st) } else { st } }));
    held(cx, |cx| Config { base: Base::new(), at: boxes.each_ref().map(|b| Typed::line(b.clone(), cx)), boxes, path: "".into(), older: false, saving: false, saved: false })
}

struct Config { base: Base, boxes: [Entity<InputState>; 8], at: [Typed; 8], path: SharedString, older: bool, saving: bool, saved: bool }

impl Config {
    fn from(&self) -> usize { if self.older { 0 } else { TELEGRAM } }
}

impl Body for Config {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    fn load(&mut self, cx: &mut Context<Self>) {
        read(self, cx, |api| Ok((meant(api.get("/api/settings"))?, api.get("/api/auth/config").unwrap_or(Value::Null))), |p, (d, auth), cx| {
            p.older = !auth["telegramBot"].is_object();
            p.path = s(&d, "envPath").into();
            for (i, e) in ENV.iter().enumerate() { p.at[i].fill(&if e.key == "chatId" { s(&d, "chatId") } else { s(&d["settings"], e.key) }, cx); }
            let (b, hint) = (p.boxes[TELEGRAM].clone(), example(&p.path));
            with_window(cx, move |window, cx| b.update(cx, |b, cx| b.set_placeholder(hint, window, cx)));
        });
    }
    fn dirty(&self, cx: &App) -> bool { self.at[self.from()..].iter().any(|t| t.touched(cx)) }
    fn forget(&mut self, cx: &mut Context<Self>) { for t in &self.at { t.back(cx); } }
    fn save(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        if self.saving || !self.base.got { return; }
        let typed = self.at.each_ref().map(|t| t.value(cx));
        let (mut settings, mut out, from) = (Map::new(), json!({}), self.from());
        for (e, v) in ENV.iter().zip(&typed).skip(from) { if e.key == "chatId" { out["chatId"] = v.trim().into(); } else { settings.insert(e.key.into(), v.trim().into()); } }
        if self.older && typed[0].trim().is_empty() != typed[1].trim().is_empty() { return toast_error(cx, "Give both the bot token and the username, or leave both empty"); }
        out["settings"] = Value::Object(settings);
        self.saving = true;
        cx.notify();
        let me = cx.weak_entity();
        go(cx, move |api| meant(api.post("/api/settings", &out)), move |r, cx| { let _ = me.update(cx, |p, cx| {
            p.saving = false;
            match r {
                Ok(_) => {
                    // What was typed since stays; the rest stands as it was sent, trimmed.
                    for (t, v) in p.at.iter().zip(&typed).skip(from) { let same = t.value(cx) == *v; t.saved(v.trim()); if same { t.back(cx); } }
                    p.saved = true;
                    p.base.top();
                }
                Err(e) => toast_error(cx, &format!("Not saved: {}", why(&e))),
            }
            cx.notify();
        }); });
    }
    fn foot(&mut self, _: &mut Window, cx: &mut Context<Self>) -> Vec<AnyElement> { vec![save_button("settings-save-config", self.saving, cx)] }
    fn act(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> bool {
        match (name, args) {
            ("field", [k, v, ..]) => { let Some(i) = ENV.iter().position(|e| e.drive == k) else { return false }; self.at[i].set(v, window, cx); cx.notify(); }
            ("save-config", _) => self.save(window, cx),
            _ => return false,
        }
        true
    }
    fn state(&self, cx: &App) -> Value {
        json!({ "envPath": self.path.to_string(), "example": example(&self.path), "older": self.older, "saved": self.saved, "saving": self.saving,
            "fields": ENV.iter().zip(&self.at).skip(self.from()).map(|(e, t)| (e.drive.to_string(), if e.secret { json!(!t.value(cx).is_empty()) } else { json!(t.value(cx)) })).collect::<Map<_, _>>() })
    }
}

impl Render for Config {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-config");
        page(self, "settings-config-col", "the configuration", || {
            let mut out = vec![];
            if self.saved { out.push(w::notice("settings-saved", Tone::Warn, "Saved. The server reads it when it starts.").action("Restart", Some(IconName::RotateCcw), restart).into_any_element()); }
            let mut card = w::list_card();
            for (e, b) in ENV.iter().zip(&self.boxes).skip(self.from()) {
                let field = if e.secret { w::secret_field(b) } else { w::input(b) }.when(true, |i| i.font_family(T::MONO_DS));
                card = card.row(w::set_row(e.drive, e.label).desc(e.desc).stack().field(field));
            }
            out.push(part("settings-config", "", card, if self.path.is_empty() { SharedString::default() } else { format!("Saved in {}.", self.path).into() }).into_any_element());
            out
        }, cx)
    }
}

#[cfg(test)]
mod tests {
    #[::core::prelude::v1::test]
    fn the_example_is_the_servers_system() {
        for (path, want) in [("C:\\Users\\me\\.crundi\\.env", "C:\\Users\\you\\projects"), ("D:/crundi/.env", "C:\\Users\\you\\projects"), ("/Users/me/.crundi/.env", "/Users/you/projects"), ("/root/.env", "/home/you/projects"), ("", "/home/you/projects")] {
            assert_eq!(super::example(path), want, "{path}");
        }
    }
}
