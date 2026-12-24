//! This PC: the app, its terminals, this PC as a worker, widgets and the browser.

use super::{frame, kit::*, local, pages::PageView};
use crundi_shell::lifecycle;
use crundi_theme::Ico;
use crundi_widgets::{self as w, Tone};
use gpui::*;
use serde_json::{json, Value};

pub fn make(_: &mut Window, cx: &mut App) -> Box<dyn PageView> {
    let know = frame::know_ent(cx);
    held(cx, |cx| {
        // What the updater says: the rest of what the list knows is not this page's.
        cx.observe(&know, |p: &mut Device, k, cx| if k.read(cx).app != p.app { p.app = k.read(cx).app.clone(); cx.notify(); }).detach();
        Device { base: Base::new(), app: know.read(cx).app.clone(), launch: false, newline: local::load().newline_key() }
    })
}

pub fn news(cx: &App) -> Option<SharedString> {
    frame::know(cx, |k| t(&k.app, "available").then(|| { let v = s(&k.app, "version"); format!("{} of the app is available", if v.is_empty() { "An update".into() } else { v }).into() }))
}

struct Device {
    base: Base,
    /// The updater's last word; Null while it has said nothing (a build that does not update itself).
    app: Value,
    launch: bool,
    newline: String,
}

fn update_words(u: &Value) -> String {
    let v = s(u, "version");
    if t(u, "downloading") { format!("Downloading, {}%", u["percent"].as_f64().unwrap_or(0.).round()) }
    else if t(u, "available") { format!("{}{v}{}", if s(u, "channel") == "dev" && s(u, "latestKind") != "production" { "Dev build " } else { "" }, if t(u, "downloaded") { " is ready to install" } else { " is available" }) }
    else { "Up to date".into() }
}

const SYSTEM: &str = if cfg!(target_os = "windows") { "Windows" } else if cfg!(target_os = "macos") { "the Mac" } else { "Linux" };

impl Device {
    /// (Its file says so before the updater does.)
    fn auto(&self) -> bool { self.app["enabled"].as_bool().unwrap_or_else(lifecycle::auto_update) }
    fn dev(&self) -> bool { self.app["channel"].as_str().map_or_else(|| lifecycle::channel() == "dev", |c| c == "dev") }
    fn learn(&mut self, k: &'static str, v: Value, cx: &mut Context<Self>) {
        if self.app.is_object() { self.app[k] = v; }
        let app = self.app.clone();
        cx.notify();
        cx.defer(move |cx| frame::learn(cx, |k| if k.app.is_object() { k.app = app; }));
    }
    fn set_auto(&mut self, on: bool, cx: &mut Context<Self>) {
        lifecycle::set_auto_update(on);
        self.learn("enabled", on.into(), cx);
        lifecycle::updater(if on { "enabled-on" } else { "enabled-off" });
    }
    fn set_launch(&mut self, on: bool, cx: &mut Context<Self>) {
        let why = lifecycle::set_launch(on).err().unwrap_or_default();
        self.base.say("launch", why);
        self.launch = lifecycle::launch_enabled();
        cx.notify();
    }
    fn set_channel(&mut self, dev: bool, window: &mut Window, cx: &mut Context<Self>) {
        if self.dev() == dev { return; }
        let me = cx.weak_entity();
        to_channel("the PC app", dev, window, cx, move |cx| { let _ = me.update(cx, |p, cx| {
            // Saved, the offer forgotten, and looked for again.
            lifecycle::set_channel(dev);
            p.learn("channel", if dev { "dev" } else { "production" }.into(), cx);
            lifecycle::updater("channel");
        }); });
    }
    fn set_newline(&mut self, ctrl: bool, cx: &mut Context<Self>) {
        let key = if ctrl { "ctrl" } else { "shift" };
        local::update(|l| l.newline = key.into());
        self.newline = key.into();
        // The terminals' feet follow at once (their hint, their Enter).
        crundi_workspace::terms::newline_changed(cx);
        cx.notify();
    }
}
/// The updater answers with its status, or its prompt.
fn check(cx: &mut App) { if !lifecycle::updater("check") { crate::skills::common::toast(cx, "Update checks run in the installed app only."); } }

impl Body for Device {
    fn base(&self) -> &Base { &self.base }
    fn base_mut(&mut self) -> &mut Base { &mut self.base }
    /// Nothing of it is the server's.
    fn load(&mut self, cx: &mut Context<Self>) {
        self.base.read_now();
        (self.launch, self.newline) = (lifecycle::launch_enabled(), local::load().newline_key());
        cx.notify();
    }
    fn act(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> bool {
        let a = args.first().map(String::as_str).unwrap_or("");
        match name {
            "launch-toggle" => self.set_launch(a == "true", cx),
            "update-toggle" => self.set_auto(a == "true", cx),
            "upd-set-channel" => self.set_channel(a == "1", window, cx),
            "update-check" => check(cx),
            "update-install" => { lifecycle::updater("install"); }
            "set-newline-key" => self.set_newline(a == "1", cx),
            _ => return false,
        }
        true
    }
    fn state(&self, _: &App) -> Value {
        json!({ "launch": self.launch, "launchWhy": self.base.why("launch").to_string(), "autoUpdate": self.auto(), "channel": self.dev() as u8, "words": update_words(&self.app), "available": t(&self.app, "available"), "downloading": t(&self.app, "downloading"), "downloaded": t(&self.app, "downloaded"), "newlineKey": (self.newline == "ctrl") as u8 })
    }
}

impl Render for Device {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("settings-device");
        // A part whose slot nobody filled is not there.
        let [worker, widgets] = ["device-worker", "device-widgets"].map(|slot| crate::compat::settings_parts(window, cx, slot));
        page(self, "settings-device-col", "this PC", || {
            let (u, me) = (&self.app, cx.entity());
            let mut out = vec![];
            if t(u, "available") && !t(u, "downloading") {
                let ready = t(u, "downloaded");
                out.push(w::notice("settings-app-update", Tone::Info, format!("Crundi app {}{}", s(u, "version"), if ready { " is ready" } else { " is available" })).icon(Ico::Download)
                    .action(if ready { "Restart and install" } else { "Download and install" }, None, |_, _| { lifecycle::updater("install"); }).into_any_element());
            }
            let toggle = |id: &'static str, on: bool, f: fn(&mut Self, bool, &mut Context<Self>)| { let me = me.clone(); w::switch(id, on, move |on, _, cx| me.update(cx, |p, cx| f(p, *on, cx))) };
            let press = |on: bool, f: fn(&mut Self, bool, &mut Context<Self>)| { let me = me.clone(); move |_: &mut Window, cx: &mut App| me.update(cx, |p, cx| f(p, !on, cx)) };
            let (auto, launch, me1, me2) = (self.auto(), self.launch, me.clone(), me.clone());
            out.push(part("settings-app", "App", w::list_card()
                .row(w::set_row("settings-app-version", format!("Crundi app {}", lifecycle::version())).desc(update_words(u)).clip().off(t(u, "downloading")).control(w::disabled(w::button("settings-app-check", "Check"), t(u, "downloading")).on_click(|_, _, cx| check(cx))))
                .row(channel("settings-app-channel", self.dev(), "", "".into(), move |dev, window, cx| me1.update(cx, |p, cx| p.set_channel(dev, window, cx))))
                .row(w::set_row("settings-app-auto", "Look for updates by itself").desc("When it starts and once a day. It always asks before it installs.").control(toggle("settings-app-auto-on", auto, Self::set_auto)).press(press(auto, Self::set_auto)))
                .row(w::set_row("settings-app-launch", format!("Start with {SYSTEM}")).desc("Quietly, in the tray.").error(self.base.why("launch")).control(toggle("settings-app-launch-on", launch, Self::set_launch)).press(press(launch, Self::set_launch))), "").into_any_element());
            if !worker.is_empty() { out.push(part("settings-worker", "Worker", stack(worker), "This server then uses this PC for heavy work: builds, renders and whole chats. It shows in Workers, with a terminal on it for you.").into_any_element()); }
            out.push(part("settings-terminals", "Terminals", w::list_card().row(w::set_row("settings-newline", "New line key").desc("Starts a new line in a terminal. The other key sends.")
                .control(w::segmented("settings-newline-key", &["Shift + Enter", if cfg!(target_os = "macos") { "Control + Enter" } else { "Ctrl + Enter" }], (self.newline == "ctrl") as usize, move |i, _, cx| me2.update(cx, |p, cx| p.set_newline(*i == 1, cx))))), "").into_any_element());
            if !widgets.is_empty() { out.push(part("settings-widgets", "Widgets and browser", stack(widgets), "").into_any_element()); }
            out
        }, cx)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use ::core::prelude::v1::test;

    #[test]
    fn what_the_app_says_of_itself() {
        for (u, want) in [
            (json!(null), "Up to date"), (json!({ "available": true, "version": "1.24.0" }), "1.24.0 is available"), (json!({ "available": true, "version": "1.24.0", "downloaded": true }), "1.24.0 is ready to install"),
            (json!({ "available": true, "version": "1.24.0-dev.3", "channel": "dev", "latestKind": "dev" }), "Dev build 1.24.0-dev.3 is available"), (json!({ "available": true, "version": "1.24.0", "channel": "dev", "latestKind": "production" }), "1.24.0 is available"),
            (json!({ "available": true, "downloading": true, "percent": 41.6 }), "Downloading, 42%"),
        ] { assert_eq!(update_words(&u), want, "{u}"); }
    }
}
