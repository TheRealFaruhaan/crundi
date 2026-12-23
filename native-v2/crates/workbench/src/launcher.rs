//! A new pane's launcher (F18; the web's pending cell, src/webapp-html.js
//! buildCellEl's 'pending', Q24 and `redesign-3.md` 3.12): the terminal
//! icon, Empty shell, then the "Claude" group: Chat (primary) and Terminal
//! side by side, one button per mode (no Skip permissions halves: every
//! Claude starts able to switch to Bypass checks). Nothing moves on its own:
//! no drift, no peek, and the busy look is still (the 18 redraws a second
//! while a terminal could not start came from the old drift).
//! The workbench puts one in when it has no panes (the web's "a project
//! with no cells gets one placeholder"): the first screen of a fresh
//! project, and after the last pane closes.
//!
//! Chat starts a chat in this pane's place (the resume picker, when the
//! chat area registers one with `set_chooser`, asks which conversation
//! first, as the web's openSessionChooser). Empty shell and Terminal are
//! the terminal area's (`set_terminal_launcher`; PLAN.md): until it is in,
//! they do nothing.
//!
//! Under the group, the mode a new chat starts in ("Starts in Plan", or
//! "Starts with Claude Code's own setting"; the web's fillStarts), from
//! GET /api/chat-defaults, asked once a minute at most for every launcher;
//! a server without it, or one that refuses, shows nothing.
//!
//! The button this project launched last carries the web's "last used"
//! mark (tl-last: a 6 dot, and "Last used for this project" in its tooltip).
//! As the web's localStorage crundi_last_mode_<project>, it is kept on this
//! computer (launch-modes.json in the config folder); Empty shell is not
//! recorded (it is not a Claude mode).

use crate::{workbench, Workbench};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Disableable as _;
use std::rc::Rc;

/// One launch (docs/build/redesign-8-2.md 3.5): the pane's key, what starts
/// there, on which PC (None: this server), and which conversation. P1d moves
/// `set_chooser` and `set_terminal_launcher` onto it.
#[derive(Clone, Debug, PartialEq)]
pub struct Launch { pub key: String, pub kind: LaunchKind, pub place: Option<String>, pub session: LaunchSession }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LaunchKind { Chat, Terminal, Shell }

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum LaunchSession { New, Resume(String), Compact(String) }

/// Ask which conversation (project, skip, terminal?), then `go(mode, id)`.
pub type Choose = Rc<dyn Fn(&str, bool, bool, &mut App, Rc<dyn Fn(&'static str, String, &mut App)>)>;
struct Chooser(Choose);
impl Global for Chooser {}
/// The resume picker (the chat area's).
pub fn set_chooser(cx: &mut App, f: Choose) { cx.set_global(Chooser(f)); }
/// The resume picker, if the chat area registered one (the terminal area
/// asks it too before Terminal starts, as the web's openSessionChooser).
pub fn chooser(cx: &App) -> Option<Choose> { cx.try_global::<Chooser>().map(|c| c.0.clone()) }

/// Start a terminal in a launcher's pane (its key, mode shell | normal | skip).
pub type LaunchTerminal = Rc<dyn Fn(&str, &'static str, &mut Window, &mut App)>;
struct TermLauncher(LaunchTerminal);
impl Global for TermLauncher {}
pub fn set_terminal_launcher(cx: &mut App, f: LaunchTerminal) { cx.set_global(TermLauncher(f)); }

/// The launchers on show, by pane key (handles, for the terminal area to
/// show its button busy while its terminal starts).
#[derive(Default)]
struct Launchers(std::collections::HashMap<String, WeakEntity<Launcher>>);
impl Global for Launchers {}

/// The pressed terminal button of a launcher while its start is under way
/// (3 Empty shell, 4 Terminal; 0 when done), as the web shows the button
/// busy until the server answers.
pub fn set_busy(cx: &mut App, key: &str, busy: u8) {
    let Some(l) = cx.try_global::<Launchers>().and_then(|l| l.0.get(key)).and_then(|w| w.upgrade()) else { return };
    l.update(cx, |l, cx| if l.busy != busy { l.busy = busy; cx.notify(); });
}

/// The words under the group, shared by every launcher, and when they were
/// asked (the web's chatDefaultsGet: a minute).
#[derive(Default)]
struct Starts { words: String, at: Option<std::time::Instant>, asking: bool }
impl Global for Starts {}

/// The web's CHAT_MODE_WORDS and chatStartsWords.
fn starts_words(v: &serde_json::Value) -> String {
    if v.get("ok").and_then(|o| o.as_bool()) != Some(true) { return String::new(); }
    let word = match v.get("permissionMode").and_then(|m| m.as_str()).unwrap_or("") {
        "default" => "Manual", "acceptEdits" => "Accept edits", "plan" => "Plan", "auto" => "Auto", "dontAsk" => "Don\u{2019}t ask", "bypassPermissions" => "Bypass checks", _ => "",
    };
    if word.is_empty() { "Starts with Claude Code\u{2019}s own setting".into() } else { format!("Starts in {word}") }
}

/// Ask the server what a new chat starts in, unless asked in the last
/// minute; every launcher on show draws the answer (once, when it changes).
fn ask_starts(cx: &mut App) {
    let s = cx.default_global::<Starts>();
    if s.asking || s.at.is_some_and(|t| t.elapsed() < std::time::Duration::from_secs(60)) { return; }
    s.asking = true;
    crundi_shell::call(cx, |api| api.get("/api/chat-defaults"), |r, cx| {
        let words = r.map(|v| starts_words(&v)).unwrap_or_default();
        let s = cx.default_global::<Starts>();
        s.asking = false;
        s.at = Some(std::time::Instant::now());
        if s.words == words { return; }
        s.words = words;
        let all: Vec<_> = cx.try_global::<Launchers>().map(|l| l.0.values().filter_map(|w| w.upgrade()).collect()).unwrap_or_default();
        for l in all { l.update(cx, |_, cx| cx.notify()); }
    });
}

pub struct Launcher {
    key: String,
    /// The pressed button while its launch is under way: 1 Chat, 3 Empty
    /// shell, 4 Terminal.
    busy: u8,
    /// The mode this project launched last ("chat", "normal" or ""; the old
    /// "chat-skip" and "skip" mark their own mode's button), read when the
    /// launcher is made.
    last: String,
}

/// The modes the mark knows (the web's LAUNCH_MODES).
const LAUNCH_MODES: [&str; 4] = ["chat", "chat-skip", "normal", "skip"];

fn modes_file() -> std::path::PathBuf { crundi_core::store::config_dir().join("launch-modes.json") }

/// The mode this project launched last ("" for none).
pub fn last_mode(project: &str) -> String {
    let m = std::fs::read_to_string(modes_file()).ok().and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .and_then(|v| v.get(project).and_then(|m| m.as_str()).map(String::from)).unwrap_or_default();
    if LAUNCH_MODES.contains(&m.as_str()) { m } else { String::new() }
}

/// Remember a launch's mode for this project (the web's rememberLaunchMode).
pub fn remember_mode(project: &str, mode: &str) {
    if project.is_empty() || !LAUNCH_MODES.contains(&mode) { return; }
    let path = modes_file();
    let mut v = std::fs::read_to_string(&path).ok().and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok()).filter(|v| v.is_object()).unwrap_or_else(|| serde_json::json!({}));
    v[project] = serde_json::Value::String(mode.to_string());
    let _ = std::fs::create_dir_all(crundi_core::store::config_dir());
    let _ = std::fs::write(path, v.to_string());
}

impl Launcher {
    pub fn new(key: &str, _window: &mut Window, cx: &mut Context<Self>) -> Self {
        let me = cx.entity().downgrade();
        let launchers = cx.default_global::<Launchers>();
        launchers.0.retain(|_, w| w.upgrade().is_some());
        launchers.0.insert(key.to_string(), me);
        let last = match last_mode(&crundi_shell::project(cx)).as_str() { "chat" | "chat-skip" => "chat", "normal" | "skip" => "normal", _ => "" }.to_string();
        ask_starts(cx);
        Launcher { key: key.to_string(), busy: 0, last }
    }

    fn chat(&mut self, skip: bool, cx: &mut Context<Self>) {
        if self.busy != 0 { return; }
        let project = crundi_shell::project(cx);
        if project.is_empty() { return; }
        let me = cx.entity().downgrade();
        let go: Rc<dyn Fn(&'static str, String, &mut App)> = Rc::new(move |mode, id, cx| { let _ = me.update(cx, |l, cx| l.create(skip, mode, &id, cx)); });
        match cx.try_global::<Chooser>().map(|c| c.0.clone()) {
            Some(choose) => choose(&project, skip, false, cx, go),
            None => go("new", String::new(), cx),
        }
    }

    /// POST /api/ui-sessions/create; the chat takes this pane's place.
    fn create(&mut self, skip: bool, mode: &str, resume_id: &str, cx: &mut Context<Self>) {
        let project = crundi_shell::project(cx);
        remember_mode(&project, if skip { "chat-skip" } else { "chat" });
        self.busy = 1;
        cx.notify();
        let body = crundi_core::resume::create_body(&project, skip, mode, resume_id);
        let me = cx.entity().downgrade();
        let key = self.key.clone();
        // A refusal is told in the window the launcher is in.
        let h = workbench(cx).and_then(|wb| wb.read(cx).window_of());
        crundi_shell::call(cx, move |api| api.post("/api/ui-sessions/create", &body), move |r, cx| {
            let _ = me.update(cx, |l, cx| { l.busy = 0; cx.notify(); });
            let err = match &r {
                Ok(v) if v.get("ok").and_then(|o| o.as_bool()) == Some(false) => Some(v.get("error").and_then(|e| e.as_str()).filter(|e| !e.is_empty()).unwrap_or("Failed to launch").to_string()),
                Ok(_) => None,
                Err(e) => Some(format!("Failed to launch: {e}")),
            };
            if let Some(e) = err {
                if let Some(h) = h { let _ = h.update(cx, |_, window, cx| w::toast(window, cx, e, w::Toast::Error)); }
                return;
            }
            let Some(id) = r.ok().and_then(|v| v.get("id").and_then(|i| i.as_str()).map(String::from)) else { return };
            if let Some(wb) = workbench(cx) { wb.update(cx, |w: &mut Workbench, cx| w.replace(&key, &format!("live:{id}"), cx)); }
        });
    }

    fn terminal(&mut self, mode: &'static str, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy != 0 { return; }
        let Some(f) = cx.try_global::<TermLauncher>().map(|t| t.0.clone()) else { log::info!("launcher: {mode}: no terminal area yet"); return };
        remember_mode(&crundi_shell::project(cx), mode);
        f(&self.key, mode, window, cx);
    }

}

/// A launch button's busy look, still (DS › Spinner as under reduced
/// motion): the ring with its top quarter, in the button's place, nothing
/// turning (rule 2: a start that never answers draws nothing more).
fn still_ring(fg: Hsla) -> impl IntoElement {
    canvas(|_, _, _| {}, move |b, _, window, _| {
        let w = 1.5f32;
        let r = f32::from(b.size.width.min(b.size.height)) / 2. - w / 2.;
        let c = b.center();
        let pts = |a0: f32, a1: f32| (0..=24).map(|i| { let a = a0 + (a1 - a0) * i as f32 / 24.; point(c.x + px(r * a.sin()), c.y - px(r * a.cos())) }).collect::<Vec<_>>();
        let tau = std::f32::consts::TAU;
        let mut ring = PathBuilder::stroke(px(w));
        ring.add_polygon(&pts(0., tau), true);
        if let Ok(p) = ring.build() { window.paint_path(p, T::line_2()); }
        let mut top = PathBuilder::stroke(px(w));
        top.add_polygon(&pts(-tau / 8., tau / 8.), false);
        if let Ok(p) = top.build() { window.paint_path(p, fg); }
    }).size(T::SPIN).flex_none()
}

impl Render for Launcher {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("launcher");
        let (busy, off) = (self.busy, self.busy != 0);
        let last = self.last.clone();
        // The last-used mark: a 6 dot 4 in from the top right, `t2` (`bg0` on
        // the primary), and its words in the tooltip.
        let mark = move |b: gpui_component::button::Button, mode: &str, primary: bool| {
            if last != mode { return b; }
            b.child(div().absolute().top(T::S_1).right(T::S_1).size(px(6.)).rounded_full().bg(if primary { T::bg0() } else { T::t2() }))
                .tooltip("Last used for this project")
        };
        // Busy: the pressed one shows the still ring alone, the others are off (0.4).
        let face = |b: gpui_component::button::Button, me: u8, fg: Hsla| {
            let b = b.disabled(off);
            if busy == me { b.child(div().absolute().inset_0().flex().items_center().justify_center().child(still_ring(fg))).text_color(gpui::transparent_black()) }
            else if off { b.opacity(0.4) } else { b }
        };
        let shell = face(w::button("empty-shell", "Empty shell").min_w(T::LAUNCH_MIN_W).relative(), 3, T::t2())
            .on_click(cx.listener(|this, _, window, cx| this.terminal("shell", window, cx)));
        let chat = face(mark(w::primary_icon("launch-chat", IconName::MessageSquare, "Chat").flex_1().min_w_0().h(T::H_FIELD).relative(), "chat", true), 1, T::bg0())
            .on_click(cx.listener(|this, _, _, cx| this.chat(false, cx)));
        let term = face(mark(w::icon_label_button("launch-term", IconName::Terminal, "Terminal").flex_1().min_w_0().h(T::H_FIELD).relative(), "normal", false), 4, T::t2())
            .on_click(cx.listener(|this, _, window, cx| this.terminal("normal", window, cx)));
        // The "Claude" group: a `line` edge, the card's radius, 16 by 20 in, 8 apart.
        let claude = div().flex().flex_col().items_center().gap(T::S_2).mt(T::S_1).py(T::S_4).px(T::S_5)
            .rounded(T::R_CARD).border_1().border_color(T::line())
            .child(div().text_size(T::TX_META).text_color(T::t3()).child("Claude"))
            .child(div().flex().gap(T::S_2).w(T::LAUNCH_ROW_W).max_w_full().child(chat).child(term))
            .when_some(cx.try_global::<Starts>().map(|s| s.words.clone()).filter(|w| !w.is_empty()), |d, w| d.child(div().text_size(T::TX_META).text_color(T::t3()).child(w)));
        div().id("launcher").size_full().flex().flex_col().items_center().justify_center().gap(T::S_3).text_color(T::t3())
            .child(div().flex().child(w::icon(IconName::Terminal, T::IC_EMPTY)))
            .child(shell)
            .child(claude)
            .when(off, |d| d.cursor_default())
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn starts_words_as_the_web() {
        let w = |v: serde_json::Value| super::starts_words(&v);
        assert_eq!(w(serde_json::json!({ "ok": true, "permissionMode": "plan" })), "Starts in Plan");
        assert_eq!(w(serde_json::json!({ "ok": true, "permissionMode": "bypassPermissions" })), "Starts in Bypass checks");
        assert_eq!(w(serde_json::json!({ "ok": true, "permissionMode": "" })), "Starts with Claude Code\u{2019}s own setting");
        assert_eq!(w(serde_json::json!({ "ok": false, "error": "no" })), "");
    }
}
