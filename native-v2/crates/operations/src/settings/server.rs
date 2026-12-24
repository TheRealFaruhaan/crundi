//! Updates: Crundi on the server, and Claude Code.

use super::{frame, kit::*, pages::PageView};
use crundi_theme::Ico;
use crundi_widgets::{self as w, LogView, Tone};
use gpui::*;
use serde_json::{json, Value};
use std::time::Duration;

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> {
    held(cx, |cx| Server { base: Base::new(), d: Value::Null, failed: "".into(), asking: false, applying: false, log: cx.new(|cx| LogView::output("The update\u{2019}s log", cx)), claude: Value::Null, cc_failed: "".into(), cc_asking: false, installing: false, wait: None, turn: (0, 0) })
}

/// The notice over the list says a version is out; only one that cannot be taken is said here.
pub fn news(cx: &App) -> Option<SharedString> {
    frame::know(cx, |k| (t(&k.server, "available") && !s(&k.server, "blocker").is_empty()).then(|| format!("{} is available", s(&k.server, "latest")).into()))
}

/// While it installs the server restarts under this page: it is asked again until the new one answers.
const AGAIN: Duration = Duration::from_secs(5);

struct Server {
    base: Base,
    /// `/api/update/status` as it answered last; Null before it did.
    d: Value,
    failed: SharedString,
    asking: bool,
    /// An update was started, here or elsewhere: the server is away while it installs.
    applying: bool,
    log: Entity<LogView>,
    claude: Value,
    cc_failed: SharedString,
    cc_asking: bool,
    installing: bool,
    wait: Option<Task<()>>,
    turn: (u64, u64),
}

/// What Crundi's row says under its name.
fn update_words(u: &Value) -> String {
    let (latest, dev) = (s(u, "latest"), s(u, "channel") == "dev");
    if t(u, "applying") { return "Updating. The server restarts by itself.".into(); }
    if t(u, "available") { return if dev && s(u, "latestKind") == "production" { format!("Production release {latest} is available") } else if dev { format!("Dev build {latest} is available") } else { format!("{latest} is available") }; }
    if !s(u, "error").is_empty() { return format!("The last check failed: {}", s(u, "error")); }
    let when = at(&u["checkedAt"]);
    if when.is_empty() { "Up to date".into() } else { format!("Up to date, checked {when}") }
}

/// What Claude Code's row says under its name.
fn claude_words(c: &Value) -> String {
    if t(c, "applying") { "Installing".into() }
    else if s(c, "installed").is_empty() { "Not installed, or not on the server\u{2019}s PATH".into() }
    else if !s(c, "error").is_empty() { format!("The last check failed: {}", s(c, "error")) }
    else if t(c, "available") { if t(c, "canUpdate") { "".into() } else { format!("{} is available", s(c, "latest")) } }
    else { "Up to date".into() }
}

/// The words under Claude Code's card, and whether each is a warning.
fn claude_notes(c: &Value) -> Vec<(String, bool)> {
    let (tested, offered, beyond) = (s(c, "tested"), t(c, "available"), t(c, "beyondTested"));
    let mut out = vec![];
    if !t(c, "canUpdate") && !s(c, "blocker").is_empty() { out.push((s(c, "blocker"), true)); }
    else if t(c, "needsSudo") { out.push(("Installed for the whole system, so updating uses sudo. That is why Claude Code cannot update itself here.".into(), false)); }
    if t(c, "runningBeyondTested") && !(offered && t(c, "canUpdate") && beyond) { out.push((format!("Newer than the {tested} this Crundi was tested with."), true)); }
    else if !tested.is_empty() && !(offered && beyond) { out.push((format!("This Crundi was tested with {tested}."), false)); }
    if !s(c, "lastResult").is_empty() { out.push((s(c, "lastResult"), false)); }
    out
}

impl Server {
    fn u(&self) -> &Value { &self.d["update"] }
    fn crundi(&mut self, force: bool, cx: &mut Context<Self>) {
        self.wait = None;
        self.turn.0 += 1;
        self.asking = force;
        cx.notify();
        let (turn, me) = (self.turn.0, cx.weak_entity());
        go(cx, move |api| meant(api.get(if force { "/api/update/status?force=1" } else { "/api/update/status" })), move |r, cx| { let _ = me.update(cx, |p, cx| {
            if p.turn.0 != turn { return; }
            p.asking = false;
            match r {
                Ok(d) => {
                    p.applying = t(&d["update"], "applying");
                    p.failed = "".into();
                    let (u, embedded) = (d["update"].clone(), t(&d, "embedded"));
                    let log = s(&d, "log");
                    let from = log.char_indices().rev().nth(3999).map_or(0, |(i, _)| i);
                    p.log.update(cx, |l, cx| l.set(&log[from..], cx));
                    p.d = d;
                    cx.defer(move |cx| frame::learn(cx, |k| { k.server = u; k.embedded = embedded; }));
                }
                // Away while it installs is the update: "Updating" stays, until the new one answers.
                Err(_) if p.applying => {}
                Err(e) => p.failed = format!("Could not check: {}", why(&e)).into(),
            }
            if p.applying { p.poll(cx); }
            cx.notify();
        }); });
    }
    fn poll(&mut self, cx: &mut Context<Self>) {
        self.wait = Some(cx.spawn(async move |me, cx| {
            cx.background_executor().timer(AGAIN).await;
            let _ = me.update(cx, |p, cx| p.crundi(false, cx));
        }));
    }
    fn apply(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let me = cx.weak_entity();
        ask(window, cx, "Update the server now?", "Crundi restarts when it finishes, which ends every running chat and terminal on it.", "Update", true, move |reply, _, cx| {
            let me = me.clone();
            answer(reply, cx, |api| api.post("/api/update/apply", &json!({})), move |v, cx| {
                toast_ok(cx, &format!("Updating to {}", s(&v, "version")));
                let _ = me.update(cx, |p, cx| { p.applying = true; if p.d["update"].is_object() { p.d["update"]["applying"] = true.into(); } p.crundi(false, cx) });
            });
        });
    }
    fn channel(&mut self, dev: bool, window: &mut Window, cx: &mut Context<Self>) {
        if self.base.shown("channel", &s(self.u(), "channel")) == if dev { "dev" } else { "production" } { return; }
        let me = cx.weak_entity();
        to_channel("this server", dev, window, cx, move |cx| { let _ = me.update(cx, |p, cx| {
            let want = if dev { "dev" } else { "production" };
            save(p, cx, "channel", want, move |api| api.post("/api/update/channel", &json!({ "channel": want })), move |p, _, cx| { if p.d["update"].is_object() { p.d["update"]["channel"] = want.into(); } p.crundi(true, cx) });
        }); });
    }

    fn claude(&mut self, force: bool, cx: &mut Context<Self>) {
        self.turn.1 += 1;
        self.cc_asking = force && !self.installing;
        cx.notify();
        let (turn, me) = (self.turn.1, cx.weak_entity());
        go(cx, move |api| meant(api.get(if force { "/api/claude-update/status?force=1" } else { "/api/claude-update/status" })), move |r, cx| { let _ = me.update(cx, |p, cx| {
            if p.turn.1 != turn { return; }
            (p.cc_asking, p.installing) = (false, false);
            match r { Ok(d) => { p.claude = d["claude"].clone(); p.cc_failed = "".into(); } Err(e) => p.cc_failed = format!("Could not check: {}", why(&e)).into() }
            cx.notify();
        }); });
    }
    fn install(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !t(&self.claude, "beyondTested") { return self.install_now(cx); }
        let me = cx.weak_entity();
        ask(window, cx, format!("Install Claude Code {}?", s(&self.claude, "latest")), "It is newer than the version this Crundi was tested with. Every chat and terminal runs on Claude Code, so a problem there affects all of them.", "Install it anyway", true,
            move |reply, window, cx| { reply.done(window, cx); let _ = me.update(cx, |p, cx| p.install_now(cx)); });
    }
    fn install_now(&mut self, cx: &mut Context<Self>) {
        if self.installing { return; }
        self.installing = true;
        cx.notify();
        let (body, me) = (json!({ "version": s(&self.claude, "latest"), "allowBeyondTested": t(&self.claude, "beyondTested") }), cx.weak_entity());
        go(cx, move |api| meant(api.post("/api/claude-update/apply", &body)), move |r, cx| {
            match r { Ok(d) => toast_ok(cx, &format!("Claude Code updated to {}", s(&d, "installed"))), Err(e) => toast_error(cx, &why(&e)) }
            let _ = me.update(cx, |p, cx| p.claude(true, cx));
        });
    }

    /// Why it did not go well, its log, and where to read about the new one.
    fn under(&self) -> Vec<AnyElement> {
        let u = self.u();
        let (failed, notes) = (s(&u["failure"], "reason"), s(u, "notesUrl"));
        let mut out = vec![];
        if !self.applying && !failed.is_empty() { out.push(w::notice("settings-update-failed", Tone::Bad, failed.clone()).into_any_element()); }
        if (self.applying || !failed.is_empty()) && !s(&self.d, "log").is_empty() { out.push(w::output_box(&self.log).into_any_element()); }
        if t(u, "available") && !notes.is_empty() { out.push(link("settings-update-notes", "Release notes", notes).into_any_element()); }
        out
    }
}

impl Body for Server {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    fn load(&mut self, cx: &mut Context<Self>) {
        // (Its two halves say each for itself how their reading went.)
        self.base.read_now();
        self.crundi(false, cx);
        if !self.installing { self.claude(false, cx); }
    }
    fn left(&mut self, _: &mut Context<Self>) { if self.wait.take().is_some() { self.base.stale(); } }
    fn event(&mut self, e: &crate::compat::AreaEvent, cx: &mut Context<Self>) {
        if self.applying && self.base.on && matches!(e, crate::compat::AreaEvent::Connected(true)) { self.crundi(false, cx); }
    }
    fn act(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> bool {
        match name {
            "srv-check" => self.crundi(true, cx),
            "srv-set-channel" => self.channel(args.first().is_some_and(|a| a == "1"), window, cx),
            "srv-apply" => self.apply(window, cx),
            "restart" => restart(window, cx),
            "cc-check" => self.claude(true, cx),
            "cc-apply" => self.install(window, cx),
            _ => return false,
        }
        true
    }
    fn state(&self, cx: &App) -> Value {
        let u = self.u();
        json!({ "body": if self.applying { "applying" } else if !self.failed.is_empty() { "error" } else if self.d.is_null() { "loading" } else { "data" },
            "version": s(u, "current"), "words": self.words(cx).to_string(), "notice": self.notice(cx).map(|n| n.1), "failure": s(&u["failure"], "reason"), "log": self.log.read(cx).buf().text(false), "notes": s(u, "notesUrl"),
            "channel": self.base.shown("channel", &s(u, "channel")), "channelWhy": self.base.why("channel").to_string(), "canRestart": t(&self.d, "canRestart"), "embedded": t(&self.d, "embedded"),
            "claude": { "body": if self.installing { "installing" } else if !self.cc_failed.is_empty() { "error" } else if self.claude.is_null() { "loading" } else { "data" }, "version": s(&self.claude, "installed"), "words": self.cc_words().to_string(), "canUpdate": t(&self.claude, "available") && t(&self.claude, "canUpdate"), "beyond": t(&self.claude, "beyondTested") } })
    }
}

impl Server {
    fn words(&self, _: &App) -> SharedString {
        let u = self.u();
        if !self.failed.is_empty() { return self.failed.clone(); }
        if self.d.is_null() { return "Checking\u{2026}".into(); }
        // The server inside the PC app is updated with the app: one update, not two.
        if t(&self.d, "embedded") { return format!("{}, updates with the app", s(u, "current")).into(); }
        // (The notice over it says the rest.)
        if self.applying || (t(u, "available") && s(u, "blocker").is_empty()) { return "".into(); }
        update_words(u).into()
    }
    /// What stands over the card: its tone, its words, whether Update is there.
    fn notice(&self, _: &App) -> Option<(Tone, String, bool)> {
        let u = self.u();
        if t(&self.d, "embedded") { return None; }
        if self.applying { return Some((Tone::Info, "Updating Crundi. Every chat and terminal on it ends when it restarts.".into(), false)); }
        if !t(u, "available") { return None; }
        let no = s(u, "blocker");
        Some(if no.is_empty() { (Tone::Info, format!("Crundi {} is available", s(u, "latest")), true) } else { (Tone::Warn, no, false) })
    }
    fn cc_words(&self) -> SharedString {
        if self.installing { "Installing. This can take a minute.".into() } else if !self.cc_failed.is_empty() { self.cc_failed.clone() } else if self.claude.is_null() { "Checking\u{2026}".into() } else { claude_words(&self.claude).into() }
    }
}

impl Render for Server {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-server");
        page(self, "settings-server-col", "the updates", || {
            let (u, embedded) = (self.u(), t(&self.d, "embedded"));
            let me = cx.entity();
            let on = |f: fn(&mut Self, &mut Window, &mut Context<Self>)| { let me = me.clone(); move |window: &mut Window, cx: &mut App| me.update(cx, |p, cx| f(p, window, cx)) };
            let check = |id: &'static str, busy: bool, off: bool, f: fn(&mut Self, &mut Window, &mut Context<Self>)| {
                let go = on(f);
                if busy { w::busy(id, "Check", w::Kind::Default, w::Ctl::Normal) } else { w::disabled(w::button(id, "Check"), off).on_click(move |_, window, cx| go(window, cx)) }
            };
            let mut out = vec![];
            if let Some((tone, text, update)) = self.notice(cx) {
                let mut n = w::notice("settings-update", tone, text);
                if tone == Tone::Info { n = n.icon(Ico::Download); }
                if update { n = n.action("Update", None, on(|p, window, cx| p.apply(window, cx))); }
                out.push(n.into_any_element());
            }
            let mut row = w::set_row("settings-crundi", if s(u, "current").is_empty() || embedded { "Crundi".to_string() } else { format!("Crundi {}", s(u, "current")) }).desc(self.words(cx)).clip().off(self.applying);
            if !embedded { row = row.control(check("settings-check", self.asking, self.applying, |p, _, cx| p.crundi(true, cx))); }
            let mut card = w::list_card().row(row);
            if !self.d.is_null() && !embedded {
                // On production while running a dev build nothing older is installed: said, or no update looks like a fault.
                let stuck = s(u, "channel") != "dev" && t(u, "currentIsDev") && !t(u, "available");
                let go = me.clone();
                card = card.row(channel("settings-channel", self.base.shown("channel", &s(u, "channel")) == "dev",
                    if stuck { format!("This server runs a dev build. Updates come again once a production release is newer than {}.", s(u, "current")) } else { "".into() }, self.base.why("channel"),
                    move |dev, window, cx| go.update(cx, |p, cx| p.channel(dev, window, cx))));
            }
            if t(&self.d, "canRestart") {
                card = card.row(w::set_row("settings-restart", "Restart").desc("Some settings, like the port and the Telegram bot, are read when the server starts.")
                    .control(w::button("settings-restart-go", "Restart").icon(icon(Ico::RotateCcw)).on_click(|_, window, cx| restart(window, cx))));
            }
            out.push(stack([card.into_any_element()].into_iter().chain(self.under())).into_any_element());

            // Claude Code, the other thing whose version decides what a chat can do.
            let c = &self.claude;
            let mut cc = vec![];
            if t(c, "available") && t(c, "canUpdate") && !t(c, "applying") && !self.installing {
                let beyond = t(c, "beyondTested");
                let text = format!("Claude Code {} is available{}", s(c, "latest"), if beyond { format!(", newer than the {} this Crundi was tested with", s(c, "tested")) } else { "".into() });
                let mut n = w::notice("settings-cc-update", if beyond { Tone::Warn } else { Tone::Info }, text).action("Update", None, on(|p, window, cx| p.install(window, cx)));
                if !beyond { n = n.icon(Ico::Download); }
                cc.push(n.into_any_element());
            }
            let off = self.installing || t(c, "applying");
            cc.push(w::list_card().row(w::set_row("settings-cc", format!("Claude Code {}", s(c, "installed")).trim().to_string()).desc(self.cc_words()).clip().off(off)
                .control(check("settings-cc-check", self.cc_asking, off, |p, _, cx| p.claude(true, cx)))).into_any_element());
            if !c.is_null() { cc.extend(claude_notes(c).into_iter().map(|(t, bad)| if bad { words(t).text_color(crundi_theme::T::warn()) } else { words(t) }.into_any_element())); }
            out.push(stack(cc).into_any_element());
            out
        }, cx)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::core::prelude::v1::test;

    #[test]
    fn what_is_said_of_the_server() {
        let w = |v: Value| update_words(&v);
        assert_eq!(w(json!({})), "Up to date");
        assert!(w(json!({ "checkedAt": 60000 })).starts_with("Up to date, checked "));
        assert_eq!(w(json!({ "error": "No network" })), "The last check failed: No network");
        assert_eq!(w(json!({ "available": true, "latest": "1.3.0" })), "1.3.0 is available");
        assert_eq!(w(json!({ "available": true, "latest": "1.3.0", "channel": "dev", "latestKind": "production" })), "Production release 1.3.0 is available");
        assert_eq!(w(json!({ "available": true, "latest": "1.3.0-dev.1", "channel": "dev", "latestKind": "dev" })), "Dev build 1.3.0-dev.1 is available");
        assert_eq!(w(json!({ "applying": true, "available": true })), "Updating. The server restarts by itself.");
    }

    #[test]
    fn what_is_said_of_claude_code() {
        assert_eq!(claude_words(&json!({})), "Not installed, or not on the server\u{2019}s PATH");
        assert_eq!(claude_words(&json!({ "installed": "2.1", "available": true, "latest": "2.2", "canUpdate": true })), "");
        assert_eq!(claude_words(&json!({ "installed": "2.1", "available": true, "latest": "2.2" })), "2.2 is available");
        assert_eq!(claude_notes(&json!({ "tested": "2.1", "canUpdate": true, "needsSudo": true })).len(), 2);
        assert_eq!(claude_notes(&json!({ "tested": "2.1", "blocker": "No npm" }))[0], ("No npm".to_string(), true));
        assert_eq!(claude_notes(&json!({ "tested": "2.1", "canUpdate": true, "runningBeyondTested": true })), [("Newer than the 2.1 this Crundi was tested with.".to_string(), true)]);
        // The notice over the card says it already.
        assert!(claude_notes(&json!({ "tested": "2.1", "canUpdate": true, "available": true, "beyondTested": true, "runningBeyondTested": true })).is_empty());
    }
}
