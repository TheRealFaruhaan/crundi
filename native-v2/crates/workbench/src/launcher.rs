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
//! Above everything, when a PC that takes chats is there, "Runs on" (the
//! web's fillRunsOn, redesign-8-2.md 9.6): This server, then each PC with its
//! live dot, and under it, for a PC, where the changes come back. All three
//! launches send its `where`; a PC that goes takes its choice with it. The
//! list (POST /api/workers chat-places) is kept 30 s and asked again on the
//! `workers` event. A collaborator sees none of it, and no Empty shell or
//! Terminal (their routes refuse him), as the web's is-collab.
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
/// there, on which PC (None: this server; else its `where`, "worker:<id>"),
/// and which conversation (the chooser decides it after).
#[derive(Clone, Debug, PartialEq)]
pub struct Launch { pub id: crate::PanelId, pub kind: LaunchKind, pub place: Option<String>, pub session: LaunchSession }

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

/// Start a terminal in a launcher's pane (Empty shell or Terminal).
pub type LaunchTerminal = Rc<dyn Fn(&Launch, &mut Window, &mut App)>;
struct TermLauncher(LaunchTerminal);
impl Global for TermLauncher {}
pub fn set_terminal_launcher(cx: &mut App, f: LaunchTerminal) { cx.set_global(TermLauncher(f)); }

/// The launchers on show, by pane key (handles, for the terminal area to
/// show its button busy while its terminal starts).
#[derive(Default)]
struct Launchers(std::collections::HashMap<String, WeakEntity<Launcher>>);
impl Global for Launchers {}

/// What a press on `kind` would launch in the launcher of pane `key` (its
/// Runs on), if one is on show (the driver's).
pub fn launch_of(key: &str, kind: LaunchKind, cx: &App) -> Option<Launch> {
    let l = cx.try_global::<Launchers>()?.0.get(key)?.upgrade()?;
    Some(l.read(cx).launch_of(kind, cx))
}

/// The launcher of pane `key` (the driver's: Runs on's choice, its words).
pub fn find(key: &str, cx: &App) -> Option<Entity<Launcher>> { cx.try_global::<Launchers>()?.0.get(key)?.upgrade() }

/// For the driver: every launcher on show (by pane key): its Runs on
/// (offered, chosen, the hint), the busy button, "Starts in …".
pub fn props(cx: &App) -> serde_json::Value {
    let list = places(cx);
    let starts = cx.try_global::<Starts>().map(|s| s.words.clone()).unwrap_or_default();
    let all: serde_json::Map<String, serde_json::Value> = cx.try_global::<Launchers>().map(|l| l.0.iter().filter_map(|(k, w)| w.upgrade().map(|e| (k.clone(), e))).map(|(k, e)| {
        let l = e.read(cx);
        let place = kept_place(&l.place, &list);
        (k, serde_json::json!({ "place": place, "hint": place_hint(&place, &list), "busy": l.busy, "last": l.last }))
    }).collect()).unwrap_or_default();
    serde_json::json!({ "places": list.iter().map(|p| serde_json::json!({ "where": p.at, "name": p.name })).collect::<Vec<_>>(), "starts": starts, "on": all })
}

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

/// A PC a new chat or terminal can run on (chat-places' `where`, its name).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Place { pub at: String, pub name: String }

/// The PCs that take chats, shared by every launcher, and when they were
/// asked (the web's loadChatPlaces: 30 s; a `workers` event asks again).
#[derive(Default)]
struct Places { list: Vec<Place>, at: Option<std::time::Instant>, asking: bool, again: bool }
impl Global for Places {}

/// chat-places' answer: its places; an older server (no `places`), a
/// refusal or an error, none.
pub fn places_of(v: &serde_json::Value) -> Vec<Place> {
    if v.get("ok").and_then(|o| o.as_bool()) != Some(true) { return vec![]; }
    v.get("places").and_then(|p| p.as_array()).map(|a| a.iter().filter_map(|p| {
        let at = p.get("where").and_then(|x| x.as_str()).unwrap_or("");
        let name = p.get("name").and_then(|x| x.as_str()).unwrap_or("");
        (!at.is_empty()).then(|| Place { at: at.into(), name: if name.is_empty() { "PC".into() } else { name.into() } })
    }).collect()).unwrap_or_default()
}

/// The choice kept when the list changes: a PC still offered, else this server.
pub fn kept_place(chosen: &str, list: &[Place]) -> String {
    if list.iter().any(|p| p.at == chosen) { chosen.to_string() } else { String::new() }
}

/// The hint under Runs on for a PC ("" for this server).
pub fn place_hint(chosen: &str, list: &[Place]) -> String {
    list.iter().find(|p| p.at == chosen).map(|p| format!("Runs on {}: its own Claude, the project cloned there; changes come back to a branch here.", p.name)).unwrap_or_default()
}

fn launchers(cx: &App) -> Vec<Entity<Launcher>> {
    cx.try_global::<Launchers>().map(|l| l.0.values().filter_map(|w| w.upgrade()).collect()).unwrap_or_default()
}

/// Ask which PCs take chats, unless asked in the last 30 s (`fresh`: the
/// `workers` event); every launcher on show follows the answer, once.
fn ask_places(fresh: bool, cx: &mut App) {
    if crundi_shell::collaborator(cx) { return; }
    let p = cx.default_global::<Places>();
    if p.asking { p.again |= fresh; return; }
    if !fresh && p.at.is_some_and(|t| t.elapsed() < std::time::Duration::from_secs(30)) { return; }
    p.asking = true;
    crundi_shell::call(cx, |api| api.post("/api/workers", &serde_json::json!({ "action": "chat-places" })), |r, cx| {
        let p = cx.default_global::<Places>();
        p.asking = false;
        // No answer (not yet online, a drop): nothing is known, so nothing
        // changes and the next launcher or the reconnect asks again.
        let Ok(v) = r else { if std::mem::take(&mut p.again) { ask_places(true, cx); } return; };
        let list = places_of(&v);
        p.at = Some(std::time::Instant::now());
        let again = std::mem::take(&mut p.again);
        let changed = p.list != list;
        p.list = list.clone();
        if changed {
            for l in launchers(cx) {
                l.update(cx, |l, cx| { l.place = kept_place(&l.place, &list); cx.notify(); });
            }
        }
        if again { ask_places(true, cx); }
    });
}

/// The `workers` event: the PCs may have come or gone. Asked again when a
/// launcher shows; else the next one asks.
/// Back online (the first connect too): what a launcher asked before may
/// have gone unanswered, so the launchers on show ask again; else the next.
pub fn reconnected(cx: &mut App) {
    if cx.has_global::<Starts>() { cx.global_mut::<Starts>().at = None; }
    if cx.has_global::<Places>() { cx.global_mut::<Places>().at = None; }
    if launchers(cx).is_empty() { return; }
    ask_starts(cx);
    ask_places(true, cx);
}

pub fn places_changed(cx: &mut App) {
    if launchers(cx).is_empty() { if cx.has_global::<Places>() { cx.global_mut::<Places>().at = None; } return; }
    ask_places(true, cx);
}

/// The PCs offered now (the driver's).
pub fn places(cx: &App) -> Vec<Place> { cx.try_global::<Places>().map(|p| p.list.clone()).unwrap_or_default() }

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
        let s = cx.default_global::<Starts>();
        s.asking = false;
        let Ok(v) = r else { return };
        let words = starts_words(&v);
        s.at = Some(std::time::Instant::now());
        if s.words == words { return; }
        s.words = words;
        for l in launchers(cx) { l.update(cx, |_, cx| cx.notify()); }
    });
}

pub struct Launcher {
    key: String,
    /// The project it launches in (its panel's; redesign-8-windows 6.1).
    project: String,
    /// The pressed button while its launch is under way: 1 Chat, 3 Empty
    /// shell, 4 Terminal.
    busy: u8,
    /// The mode this project launched last ("chat", "normal" or ""; the old
    /// "chat-skip" and "skip" mark their own mode's button), read when the
    /// launcher is made.
    last: String,
    /// Runs on: the chosen PC's `where` ("" this server).
    pub place: String,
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
    pub fn new(id: &crate::PanelId, _window: &mut Window, cx: &mut Context<Self>) -> Self {
        let (key, project) = (id.key.as_str(), id.project.clone());
        let me = cx.entity().downgrade();
        let launchers = cx.default_global::<Launchers>();
        launchers.0.retain(|_, w| w.upgrade().is_some());
        launchers.0.insert(key.to_string(), me);
        let last = match last_mode(&project).as_str() { "chat" | "chat-skip" => "chat", "normal" | "skip" => "normal", _ => "" }.to_string();
        ask_starts(cx);
        ask_places(false, cx);
        Launcher { key: key.to_string(), project, busy: 0, last, place: String::new() }
    }

    /// Runs on's choice, while that PC is still offered.
    fn place_now(&self, cx: &App) -> Option<String> {
        let p = kept_place(&self.place, &places(cx));
        (!p.is_empty()).then_some(p)
    }

    /// Runs on: this server ("") or a PC's `where` (the driver's too).
    pub fn pick_place(&mut self, at: &str, cx: &mut Context<Self>) {
        let p = kept_place(at, &places(cx));
        if p != self.place { self.place = p; cx.notify(); }
    }

    /// What a press on `kind` launches here.
    /// The project (folder) its panel belongs to.
    pub fn project(&self) -> &str { &self.project }

    pub fn launch_of(&self, kind: LaunchKind, cx: &App) -> Launch {
        Launch { id: crate::PanelId { project: self.project.clone(), key: self.key.clone() }, kind, place: self.place_now(cx), session: LaunchSession::New }
    }

    pub fn chat(&mut self, cx: &mut Context<Self>) {
        if self.busy != 0 { return; }
        let project = self.project.clone();
        if project.is_empty() { return; }
        let me = cx.entity().downgrade();
        let go: Rc<dyn Fn(&'static str, String, &mut App)> = Rc::new(move |mode, id, cx| { let _ = me.update(cx, |l, cx| l.create(mode, &id, cx)); });
        match cx.try_global::<Chooser>().map(|c| c.0.clone()) {
            Some(choose) => choose(&project, false, false, cx, go),
            None => go("new", String::new(), cx),
        }
    }

    /// A new conversation at once, nothing asked (a worktree's New chat).
    pub fn chat_new(&mut self, cx: &mut Context<Self>) {
        if self.busy != 0 || self.project.is_empty() { return; }
        self.create("new", "", cx);
    }

    /// POST /api/ui-sessions/create; the chat takes this pane's place.
    fn create(&mut self, mode: &str, resume_id: &str, cx: &mut Context<Self>) {
        let project = self.project.clone();
        remember_mode(&project, "chat");
        self.busy = 1;
        cx.notify();
        let body = crundi_core::resume::create_body(&project, mode, resume_id, self.place_now(cx).as_deref().unwrap_or(""));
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

    pub fn terminal(&mut self, kind: LaunchKind, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy != 0 { return; }
        let Some(f) = cx.try_global::<TermLauncher>().map(|t| t.0.clone()) else { log::info!("launcher: {kind:?}: no terminal area yet"); return };
        if kind == LaunchKind::Terminal { remember_mode(&self.project, "normal"); }
        let l = self.launch_of(kind, cx);
        f(&l, window, cx);
    }

    /// Runs on (the web's .tl-where): "Runs on", the segmented choice (This
    /// server, each PC with its live dot), the hint for a PC. None when no PC
    /// is offered.
    fn runs_on(&self, cx: &mut Context<Self>) -> Option<Div> {
        let list = places(cx);
        if list.is_empty() || crundi_shell::collaborator(cx) { return None; }
        let chosen = kept_place(&self.place, &list);
        let mut all = vec![(String::new(), IconName::Server, "This server".to_string(), "Runs here, on the Crundi server".to_string(), false)];
        all.extend(list.iter().map(|p| (p.at.clone(), IconName::HardDrive, p.name.clone(), format!("{} is online: runs there", p.name), true)));
        let n = all.len();
        let on = all.iter().position(|p| p.0 == chosen).unwrap_or(0);
        let ats: Rc<Vec<String>> = Rc::new(all.iter().map(|p| p.0.clone()).collect());
        let me = cx.entity().downgrade();
        let pick: Rc<dyn Fn(&usize, &mut Window, &mut App)> = Rc::new(move |i, _, cx| {
            let at = ats.get(*i).cloned().unwrap_or_default();
            let _ = me.update(cx, |l, cx| l.pick_place(&at, cx));
        });
        let off = self.busy != 0;
        let mut track = w::seg::track().w_full().flex_wrap();
        for (i, (_, icon, name, tip, dot)) in all.into_iter().enumerate() {
            let item = w::seg::item(("tl-place", i), i == on, pick.clone(), i, n).flex_grow(1.).min_w_0()
                .child(w::icon(icon, T::IC_ROW))
                .child(div().min_w_0().overflow_hidden().text_ellipsis().whitespace_nowrap().child(name.clone()))
                .when(dot, |d| d.child(w::status_dot("ok", false)))
                .child(w::find::label_mark(name));
            let item = w::tip(item, tip).when(off, |d| d.opacity(T::O_OFF));
            track = track.child(w::seg::keys(item, "tl-places", i, n, i == on, pick.clone()));
        }
        let hint = place_hint(&chosen, &list);
        Some(div().flex().flex_col().gap(T::S_2).w(T::LAUNCH_ROW_W).max_w_full().mb(T::S_1)
            .child(div().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child("Runs on"))
            .child(track)
            .when(!hint.is_empty(), |d| d.child(div().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child(hint))))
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
            b.child(div().absolute().top(T::S_1).right(T::S_1).size(T::DOT_DS).rounded_full().bg(if primary { T::bg0() } else { T::t2() }))
                .tooltip("Last used for this project")
        };
        // Busy: the pressed one shows the still ring alone, the others are off (0.4).
        let face = |b: gpui_component::button::Button, me: u8, fg: Hsla| {
            let b = b.disabled(off);
            if busy == me { b.child(div().absolute().inset_0().flex().items_center().justify_center().child(still_ring(fg))).text_color(gpui::transparent_black()) }
            else if off { b.opacity(0.4) } else { b }
        };
        // A collaborator's only way in is Chat (the web's is-collab).
        let collab = crundi_shell::collaborator(cx);
        let shell = (!collab).then(|| face(w::button("empty-shell", "Empty shell").min_w(T::LAUNCH_MIN_W).relative(), 3, T::t2())
            .on_click(cx.listener(|this, _, window, cx| this.terminal(LaunchKind::Shell, window, cx))));
        let chat = face(mark(w::primary_icon("launch-chat", IconName::MessageSquare, "Chat").flex_1().min_w_0().h(T::H_FIELD).relative(), "chat", true), 1, T::bg0())
            .on_click(cx.listener(|this, _, _, cx| this.chat(cx)));
        let term = (!collab).then(|| face(mark(w::icon_label_button("launch-term", IconName::Terminal, "Terminal").flex_1().min_w_0().h(T::H_FIELD).relative(), "normal", false), 4, T::t2())
            .on_click(cx.listener(|this, _, window, cx| this.terminal(LaunchKind::Terminal, window, cx))));
        let starts = cx.try_global::<Starts>().map(|s| s.words.clone()).filter(|w| !w.is_empty() && !collab);
        // The "Claude" group: a `line` edge, the card's radius, 16 by 20 in, 8 apart.
        let claude = div().flex().flex_col().items_center().gap(T::S_2).mt(T::S_1).py(T::S_4).px(T::S_5)
            .rounded(T::R_CARD).border_1().border_color(T::line())
            .child(div().text_size(T::TX_META).text_color(T::t3()).child("Claude"))
            .child(div().flex().gap(T::S_2).w(T::LAUNCH_ROW_W).max_w_full().child(chat).children(term))
            .when_some(starts, |d, w| d.child(div().max_w(T::LAUNCH_ROW_W).text_center().text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child(w)));
        div().id("launcher").size_full().flex().flex_col().items_center().justify_center().gap(T::S_3).text_color(T::t3())
            .child(div().flex().child(w::icon(IconName::Terminal, T::IC_EMPTY)))
            .children(self.runs_on(cx))
            .children(shell)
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

    #[test]
    fn runs_on_with_none_one_and_gone() {
        use super::{kept_place, place_hint, places_of, Place};
        // None: an older server answers without places; a refusal; nothing.
        assert!(places_of(&serde_json::json!({ "ok": true })).is_empty());
        assert!(places_of(&serde_json::json!({ "ok": false, "error": "Only the owner" })).is_empty());
        assert!(places_of(&serde_json::json!({ "ok": true, "places": [] })).is_empty());
        // One.
        let one = places_of(&serde_json::json!({ "ok": true, "places": [{ "id": "w1", "name": "Studio PC", "where": "worker:w1" }] }));
        assert_eq!(one, vec![Place { at: "worker:w1".into(), name: "Studio PC".into() }]);
        assert_eq!(kept_place("worker:w1", &one), "worker:w1");
        assert_eq!(place_hint("worker:w1", &one), "Runs on Studio PC: its own Claude, the project cloned there; changes come back to a branch here.");
        assert_eq!(place_hint("", &one), "");
        // Gone: the PC takes its choice with it.
        assert_eq!(kept_place("worker:w1", &[]), "");
        assert_eq!(kept_place("worker:w9", &one), "");
    }
}
