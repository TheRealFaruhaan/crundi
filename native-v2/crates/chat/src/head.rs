//! The chat's header (docs/build/redesign-8-2.md 8.1; the web's
//! headHtmlLive, updateCellHead, liveState, liveMoreRows, chatOwnRows):
//! what a chat adds to the workbench's panel header (workbench/src/head.rs).
//!
//! - its own icon at 15 (the chat's `icon`), else the kind's;
//! - its state from what it waits on (`chatWaitState`): "Needs input" when
//!   it waits on you, "Waiting" on a background command or the usage limit,
//!   the server's words as the tooltip, no timer;
//! - the PC it runs on, a chip after the kind (it opens Bring changes back);
//! - Agents and Background commands: a count each, hidden at 0, the live dot
//!   while one runs; a press opens its popover under it (`Pops`): the title,
//!   "2 running, 1 finished", Dismiss all, a row each (a press: its
//!   transcript over the log), the closing line;
//! - the plan pill and Secrets (as before);
//! - "…": the session row at its head ("Session 1a2b3c4d · $0.4210", a
//!   press copies the id), then after Rename: Let Claude name it, Icon…
//!   (the picker: icons.rs), Bring changes back from <PC>, Ask on the side,
//!   and at its end Stop Claude (two presses, while it works) and Put away.
//!
//! The popovers are one view over the window (a top overlay), drawn only
//! while one is open and when what it shows changes; nothing on a clock but
//! a running row's time (the one clock, `w::elapsed`, only while shown).

use crate::log::agents as lag;
use crundi_core::agents;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use crundi_workbench as wb;
use gpui::*;
use serde_json::{json, Value};
use std::time::Duration;

/// What a popover is open for.
#[derive(Clone, PartialEq, Debug)]
pub enum Open { Agents { chat: String, task: bool }, Icons { chat: String } }

/// The header's popovers (one at a time) and Stop Claude's arming.
pub struct Pops {
    pub(crate) open: Option<Open>,
    at: Bounds<Pixels>,
    focus: FocusHandle,
    pub(crate) picker: Option<crate::icons::Picker>,
    watch: Option<Subscription>,
    /// Stop Claude pressed once in this chat's "…" (the second press stops), and its arming's number.
    stop: Option<(String, u64)>,
    n: u64,
}

struct Handle(Entity<Pops>);
impl Global for Handle {}

pub fn pops(cx: &mut App) -> Entity<Pops> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|cx| Pops { open: None, at: Bounds::default(), focus: cx.focus_handle(), picker: None, watch: None, stop: None, n: 0 });
    cx.set_global(Handle(e.clone()));
    e
}

fn pops_read(cx: &App) -> Option<&Pops> { cx.try_global::<Handle>().map(|h| h.0.read(cx)) }

/// The open popover, as the driver sees it (Null: none).
pub fn pops_props(cx: &App) -> Value { pops_read(cx).map(|p| p.props(cx)).unwrap_or(Value::Null) }

impl Pops {
    pub fn close(&mut self, cx: &mut Context<Self>) {
        if self.open.is_none() { return; }
        self.open = None;
        self.picker = None;
        self.watch = None;
        cx.notify();
    }

    /// The driver's view: what is open, and its rows.
    pub fn props(&self, cx: &App) -> Value {
        match self.open.clone() {
            None => Value::Null,
            Some(Open::Agents { chat, task }) => {
                let rows = crate::find(cx, &chat).map(|s| lag::list_of(&s.read(cx).conv.agents, task)).unwrap_or_default();
                json!({ "open": if task { "commands" } else { "agents" }, "chat": chat,
                    "rows": rows.iter().map(|a| json!({ "id": s(a, "toolUseId"), "title": agents::label(a), "sub": agents::row_sub(a), "state": lag::state_of(a) })).collect::<Vec<_>>() })
            }
            Some(Open::Icons { chat }) => {
                let k = self.picker.as_ref();
                json!({ "open": "icons", "chat": chat, "current": k.map(|k| k.current.clone()), "error": k.and_then(|k| k.err.clone()), "busy": k.is_some_and(|k| k.busy),
                    "query": k.map(|k| k.query.read(cx).value().to_string()) })
            }
        }
    }
}

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }

/// Agents or Commands for `chat` under what was pressed (`wb::take_head_anchor`);
/// pressed again on the same: closed.
pub fn open_agents(chat: &str, task: bool, at: Option<Bounds<Pixels>>, window: Option<&mut Window>, cx: &mut App) {
    let at = at.or_else(|| wb::take_head_anchor(cx)).unwrap_or_else(|| wb::head_end(cx, &format!("live:{chat}")));
    let p = pops(cx);
    let want = Open::Agents { chat: chat.to_string(), task };
    let store = crate::find(cx, chat);
    p.update(cx, |p, cx| {
        if p.open.as_ref() == Some(&want) { return p.close(cx); }
        p.picker = None;
        p.open = Some(want);
        p.at = at;
        // Its rows follow the chat's records; none left: it closes.
        p.watch = store.map(|st| cx.observe(&st, |p: &mut Pops, st, cx| {
            let Some(Open::Agents { task, .. }) = p.open.clone() else { return };
            if lag::list_of(&st.read(cx).conv.agents, task).is_empty() { p.close(cx); } else { cx.notify(); }
        }));
        cx.notify();
    });
    let f = p.read(cx).focus.clone();
    match window { Some(w) => w.focus(&f, cx), None => { cx.defer(move |cx| { if let Some(w) = cx.active_window() { let _ = w.update(cx, |_, w, cx| w.focus(&f, cx)); } }); } }
}

/// The icon picker for `chat`, under "…".
pub fn open_icons(chat: &str, window: &mut Window, cx: &mut App) { open_icons_of(chat, false, window, cx) }

/// The same for a chat or a terminal (`terminal`: under its "term:" head,
/// saved to /api/terminals/<id>/icon); its current icon, the chat's own or the list's.
pub fn open_icons_of(chat: &str, terminal: bool, window: &mut Window, cx: &mut App) {
    let at = wb::take_head_anchor(cx).unwrap_or_else(|| wb::head_end(cx, &format!("{}{chat}", if terminal { "term:" } else { "live:" })));
    let own = if terminal { None } else { crate::find(cx, chat).and_then(|s| s.read(cx).head.read(cx).0.icon.clone()).filter(|i| !i.is_empty()) };
    let current = own.or_else(|| listed(chat, cx).and_then(|t| crundi_core::chat::listed_icon(&t)).map(|i| i.0)).unwrap_or_default();
    let p = pops(cx);
    p.update(cx, |p, cx| {
        p.watch = None;
        p.open = Some(Open::Icons { chat: chat.to_string() });
        p.at = at;
        p.picker = Some(crate::icons::Picker::new(chat, terminal, &current, window, cx));
        cx.notify();
    });
    if let Some(q) = p.read(cx).picker.as_ref().map(|k| k.query.clone()) { q.update(cx, |s, cx| s.focus(window, cx)); }
}

/// "4 agents, 2 running" and its kin.
fn count_of(list: &[Value], task: bool, open: bool) -> wb::HeadCount {
    let l: Vec<&Value> = list.iter().filter(|a| agents::shown(a) && agents::is_task(a) == task).collect();
    let run = l.iter().filter(|a| agents::running(a)).count();
    wb::HeadCount { action: if task { "chat-tasks" } else { "chat-agents" }, icon: if task { IconName::SquareTerminal } else { IconName::Network },
        n: l.len(), running: run, tip: agents::tooltip(task, l.len(), run).into(), open }
}

fn listed(id: &str, cx: &App) -> Option<Value> {
    crundi_shell::stores(cx).projects.read(cx).terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id)).cloned()
}

fn collaborator(cx: &App) -> bool { crundi_shell::stores(cx).projects.read(cx).collaborator() }

/// "Let Claude name it" is offered (the web's tbyOffered): the person named
/// it (or nobody knows), not a shell, not parked, not a collaborator's.
pub fn name_offered(t: &Value, collab: bool) -> bool { wb::name_offered(t, collab) }

/// The session row's words: "Session 1a2b3c4d · $0.4210" (none without an id).
pub fn session_words(sid: &str, cost: f64) -> Option<String> {
    if sid.is_empty() { return None; }
    let short: String = sid.chars().take(8).collect();
    Some(if cost > 0. { format!("Session {short} \u{b7} ${cost:.4}") } else { format!("Session {short}") })
}

/// A row that hangs on a capability: (shown, unavailable). Unknown: not
/// listed; known without it: listed, unavailable when `off_too` (the web's capOff).
fn cap_row(cx: &App, name: &str, off_too: bool) -> (bool, bool) {
    match crundi_shell::caps::has(cx, name) { None => (false, false), Some(true) => (true, false), Some(false) => (off_too, true) }
}

/// The chat's own rows of "…", after Rename (the web's liveMoreRows and chatOwnRows' end).
fn more_rows(id: &str, cx: &App) -> Vec<w::MenuRow> {
    let Some(t) = listed(id, cx) else { return vec![] };
    let collab = collaborator(cx);
    let running = s(&t, "status") != "exited";
    let mut rows = vec![];
    // The composer's rows (none for a parked chat: its composer is shut).
    let own = if crate::log::parked::item(cx, id).is_some() { None } else { crate::composer_of(cx, id).map(|c| c.read(cx).head_rows()) };
    // Enter sends, where the bar folded its hint (a narrow pane).
    if let Some(h) = own.as_ref().filter(|h| h.keys_folded && running && !h.exited) {
        rows.push(w::MenuRow::item("chat-enter", "Enter sends").ico(crundi_theme::Ico::CornerDownLeft).desc(CHAT_ENTER_DESC).switch(!h.ctrl));
    }
    if name_offered(&t, collab) { rows.push(w::MenuRow::item("title-auto", "Let Claude name it").icon(IconName::Zap)); }
    if !collab || t.get("collaborator").is_some_and(|c| !c.is_null()) {
        let (shown, off) = cap_row(cx, "chat-icons", true);
        if shown { rows.push(if off { w::MenuRow::item("chat-icon", "Icon\u{2026}").ico(crundi_theme::Ico::Smile).unavailable("This server does not support it") } else { w::MenuRow::item("chat-icon", "Icon\u{2026}").ico(crundi_theme::Ico::Smile) }); }
    }
    if let Some(pc) = t.get("pc").filter(|p| p.is_object() && t.get("where").is_some_and(|w| !w.is_null() && w.as_str() != Some(""))) {
        let name = s(pc, "name");
        let name = if name.is_empty() { "the PC".to_string() } else { name };
        let label = if pc.get("pulling").and_then(|v| v.as_bool()).unwrap_or(false) { format!("Bringing changes back from {name}: see how far it is") } else { format!("Bring changes back from {name}") };
        rows.push(w::MenuRow::item("chat-pull", label).icon(IconName::Download));
    }
    if running && cap_row(cx, "chat-aside", false).0 { rows.push(w::MenuRow::item("chat-aside", "Ask on the side").icon(IconName::MessageSquare)); }
    // Scheduled messages after phase 2's items (the web's chatOwnRows' mid, placed after them on a desktop).
    if let Some(h) = &own { rows.push(w::MenuRow::item("chat-sched", "Scheduled messages").ico(crundi_theme::Ico::Clock).value(if h.scheduled > 0 { h.scheduled.to_string() } else { String::new() })); }
    // At its end: Stop Claude while it works (two presses), Put away.
    let mut end = vec![];
    let working = crate::find(cx, id).is_some_and(|st| st.read(cx).meta.read(cx).0.state == "working") || s(&t, "agentState") == "working";
    if running && working {
        let armed = pops_read(cx).and_then(|p| p.stop.as_ref()).is_some_and(|(c, _)| c == id);
        end.push(w::MenuRow::item("chat-stop", if armed { "Click again to stop" } else { "Stop Claude" }).icon(IconName::Square).armed(armed).keep());
    }
    let manager = t.get("factory").and_then(|f| f.get("role")).and_then(|r| r.as_str()) == Some("manager");
    if running && !collab && t.get("collaborator").is_none_or(|c| c.is_null()) && !manager { end.push(w::MenuRow::item("chat-park", "Put away").icon(IconName::Archive)); }
    if let Some(first) = end.first_mut() { if !rows.is_empty() { *first = first.clone().sep(); } }
    rows.extend(end);
    rows
}

/// The session row at the head of "…".
fn top_rows(id: &str, cx: &App) -> Vec<w::MenuRow> {
    let Some(st) = crate::find(cx, id) else { return vec![] };
    let c = &st.read(cx).conv;
    let mut rows: Vec<w::MenuRow> = session_words(&c.session_id, c.cost).map(|t| vec![w::MenuRow::item("chat-sid", t).icon(IconName::Copy)]).unwrap_or_default();
    // Context, once the composer's meter has folded (a pane under 520, F75):
    // a row of information, so a narrow pane still says how full it is.
    if crate::log::parked::item(cx, id).is_none() {
        if let Some(h) = crate::composer_of(cx, id).map(|c| c.read(cx).head_rows()).filter(|h| h.meter_folded) {
            let x = h.ctx;
            if x.tokens.is_some_and(|t| t > 0.) || x.window > 0. {
                let row = w::MenuRow::item("chat-ctx", "Context").ico(crundi_theme::Ico::Layers).value(x.figure(true)).keep();
                rows.push(if rows.is_empty() { row } else { row.sep() });
            }
        }
    }
    rows
}

/// "Enter sends"' second line, the same on every client and width (shared/agreed-chat-sheet-rows.md).
const CHAT_ENTER_DESC: &str = "When off, Enter makes a new line";

/// The chat's head (the workbench's register_head), once at start; and the
/// popovers' view over the window.
pub fn register(cx: &mut App) {
    let p = pops(cx);
    crundi_shell::register_top_overlay(cx, p.into());
    // A terminal's head opens the same picker (workspace/src/term_head.rs).
    wb::on_icon_picker(cx, |id, terminal, window, cx| open_icons_of(id, terminal, window, cx));
    let projects = crundi_shell::stores(cx).projects.clone();
    wb::register_head(cx, "live:", wb::KindHead::new()
        // "Aa": the size now, A− and A+, Reset to 13 (the web's font button on a chat's head).
        .size(|key, cx| crate::find(cx, key.trim_start_matches("live:")).map(|s| wb::TextSize {
            now: crate::store::FONT_BASE + s.read(cx).meta(cx).zoom, base: crate::store::FONT_BASE, lo: crate::store::FONT_LO, hi: crate::store::FONT_HI,
        }))
        // The web's tags (the plan pill with the chat's own plan status,
        // collaborator, factory), the "Secrets for this chat" lock, the PC
        // chip, its own icon, what it waits on and the two counts. Read from
        // the chat's meta, head and records, each observed (`watch`).
        .extra(move |key, cx| {
            let id = key.trim_start_matches("live:");
            let p = projects.read(cx);
            let listed = p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id));
            let plan = crate::log::goal::plan_status(id, cx).map(|(st, _)| st).unwrap_or_default();
            let mut e = wb::HeadExtra::chat_from(listed, &plan);
            // A parked chat's head has no key (the web's headHtmlParked): its composer, which draws the popover, is shut.
            let parked = crate::log::parked::item(cx, id);
            e.secrets = if parked.is_some() { None } else { crate::composer::secrets::secrets_count(id, cx) };
            // Parked (the web's headHtmlParked): why as the kind's word, or
            // the pressed button's echo while it comes back; the hollow dot.
            if let Some(t) = &parked {
                let busy = crate::find(cx, id).map(|st| st.read(cx).log.park_busy.clone()).unwrap_or_default();
                e.parked = Some(wb::parked::head_words(t, &busy));
            }
            e.icon = listed.and_then(crundi_core::chat::listed_icon).map(|i| i.0);
            if let Some(st) = crate::find(cx, id) {
                let st = st.read(cx);
                let h = &st.head.read(cx).0;
                // The chat's own (its meta's), else the list's ({ name, color } or a name).
                e.icon = h.icon.clone().filter(|i| !i.is_empty()).or_else(|| listed.and_then(crundi_core::chat::listed_icon).map(|i| i.0));
                e.waiting = h.waiting_on.as_ref().filter(|w| !w.words.is_empty()).map(|w| (w.kind != "task" && w.kind != "limit", crate::log::wait::tip_of(w)));
                let open = pops_read(cx).and_then(|p| p.open.clone());
                e.counts = vec![
                    count_of(&st.conv.agents, false, open == Some(Open::Agents { chat: id.to_string(), task: false })),
                    count_of(&st.conv.agents, true, open == Some(Open::Agents { chat: id.to_string(), task: true })),
                ];
            }
            e
        })
        .watch(|key, cx| {
            let id = key.trim_start_matches("live:");
            let st = crate::store(cx, id);
            let head = st.read(cx).head.clone();
            let p = pops(cx);
            // (A record changing on every batch costs a compare: `refresh` redraws only on a change.)
            // (The secrets' store too: the grants load after sign-in, and a
            // grant from another place changes the lock's count.)
            let sec = crate::composer::secrets_entity(cx);
            vec![cx.observe(&head, |h: &mut wb::PaneHead, _, cx| h.refresh(cx)), cx.observe(&st, |h: &mut wb::PaneHead, _, cx| h.refresh(cx)), cx.observe(&p, |h: &mut wb::PaneHead, _, cx| h.refresh(cx)),
                cx.observe(&sec, |h: &mut wb::PaneHead, _, cx| h.refresh(cx))]
        })
        .more_top(|key, cx| top_rows(key.trim_start_matches("live:"), cx))
        .more(|key, cx| more_rows(key.trim_start_matches("live:"), cx))
        .on_action(|pid, action, window, cx| { let key = pid.key.as_str();
            let id = key.trim_start_matches("live:").to_string();
            act(&id, action, window, cx);
        }));
}

/// What a head's tag, count, chip or "…" row does.
pub fn act(id: &str, action: &str, window: &mut Window, cx: &mut App) {
    match action {
        "chat-plan" => crate::log::goal::open_plan(id, window, cx),
        "chat-secrets" => crate::composer::secrets::open_secrets(id, window, cx),
        "chat-agents" | "chat-tasks" => open_agents(id, action == "chat-tasks", None, Some(window), cx),
        "chat-pc" | "chat-pull" => {
            let pc = listed(id, cx).and_then(|t| t.get("pc").map(|p| s(p, "name"))).unwrap_or_default();
            wb::pull::open(id, &pc, window, cx);
        }
        "chat-sid" => {
            let sid = crate::find(cx, id).map(|s| s.read(cx).conv.session_id.clone()).unwrap_or_default();
            if !sid.is_empty() { cx.write_to_clipboard(ClipboardItem::new_string(sid)); crundi_shell::toast(cx, "Session id copied", w::Toast::Info); }
        }
        "title-auto" => name_it(id, cx),
        "chat-icon" => open_icons(id, window, cx),
        "chat-aside" => ask_aside(id, window, cx),
        "chat-ctx" => {} // a row of information (3.8)
        "chat-sched" => if let Some(c) = crate::composer_of(cx, id) { cx.defer(move |cx| c.update(cx, |c, cx| crate::composer::later::open_list(c, cx))); },
        "chat-enter" => { let ctrl = crate::composer::enter::mode(cx).read(cx).ctrl; crate::composer::enter::set(cx, !ctrl); }
        "chat-stop" => stop(id, cx),
        "chat-park" => park(id, cx),
        _ => {}
    }
}

/// Let Claude name it (the web's letClaudeNameIt): its three toasts.
fn name_it(id: &str, cx: &mut App) { wb::name_it(format!("/api/ui-sessions/{id}"), cx); }

/// Stop Claude: the first press arms it for 3 s ("Click again to stop", the
/// menu staying open), the second stops the turn (POST …/interrupt).
fn stop(id: &str, cx: &mut App) {
    let p = pops(cx);
    let armed = p.read(cx).stop.as_ref().is_some_and(|(c, _)| c == id);
    if armed {
        p.update(cx, |p, cx| { p.stop = None; cx.notify(); });
        // (After the pick: the menu's model reads the head it came from.)
        cx.defer(w::menu_refresh);
        let path = format!("/api/ui-sessions/{id}/interrupt");
        crundi_shell::call(cx, move |api| api.post(&path, &json!({})), |r, cx| match r {
            Ok(d) if d.get("ok").and_then(|o| o.as_bool()) == Some(false) => crundi_shell::toast(cx, d.get("error").and_then(|e| e.as_str()).unwrap_or("Could not stop Claude").to_string(), w::Toast::Error),
            Ok(_) => crundi_shell::toast(cx, "Stopped", w::Toast::Info),
            Err(_) => crundi_shell::toast(cx, "Could not stop Claude", w::Toast::Error),
        });
        return;
    }
    let g = p.update(cx, |p, cx| { p.n += 1; p.stop = Some((id.to_string(), p.n)); cx.notify(); p.n });
    cx.defer(w::menu_refresh);
    let p2 = p.downgrade();
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(3000)).await;
        let _ = cx.update(|cx| {
            let _ = p2.update(cx, |p, cx| if p.stop.as_ref().is_some_and(|(_, n)| *n == g) { p.stop = None; cx.notify(); });
            w::menu_refresh(cx);
        });
    }).detach();
}

/// Put away (POST /api/panes/<id>/park): ends its Claude, kept to resume.
fn park(id: &str, cx: &mut App) {
    let Some(api) = crundi_shell::api(cx) else { return };
    let path = format!("/api/panes/{id}/park");
    crundi_shell::run(cx, move || api.post(&path, &json!({})), |r, cx| {
        use crundi_core::api::ApiError;
        let (words, kind) = match r {
            Err(ApiError::Status(404 | 405, _)) => ("This server does not support putting a chat away. Update the server to use it.".to_string(), w::Toast::Error),
            Ok(d) if d.get("ok").and_then(|o| o.as_bool()) == Some(false) => (d.get("error").and_then(|e| e.as_str()).unwrap_or("Could not put it away").to_string(), w::Toast::Error),
            Ok(_) => ("Put away. Resume it from the workbench.".to_string(), w::Toast::Info),
            Err(_) => ("Could not put it away".to_string(), w::Toast::Error),
        };
        crundi_shell::toast(cx, words, kind);
    });
}

/// Ask on the side: the question in a form; its answer comes into the log
/// under the newest entry, as `/btw` does (aside.rs). A question under way
/// survives closing the form.
fn ask_aside(id: &str, window: &mut Window, cx: &mut App) {
    let id = id.to_string();
    let f = w::Form { title: "Ask on the side".into(), intro: "Claude answers from this chat\u{2019}s context, without adding to it.".into(), ok: "Ask".into(),
        fields: vec![w::FormField::new("q", "Question", "").placeholder("What do you want to know?").required()], ..Default::default() };
    w::form(window, cx, f, move |vals, reply, window, cx| {
        let q = vals.into_iter().find(|(k, _)| k == "q").map(|(_, v)| v.trim().to_string()).unwrap_or_default();
        if let Some(st) = crate::find(cx, &id) { crate::log::aside::ask(&st, format!("/btw {q}"), q, cx); }
        reply.done(window, cx);
    }, |_, _, _| {});
}

impl Render for Pops {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(open) = self.open.clone() else { return div().into_any_element() };
        let at = self.at;
        let me = cx.entity().downgrade();
        let close = move |_: &mut Window, cx: &mut App| { let _ = me.update(cx, |p, cx| p.close(cx)); };
        let pop = match open {
            Open::Agents { chat, task } => agents_pop(&chat, task, cx),
            Open::Icons { .. } => crate::icons::body(self, cx).into_iter().fold(w::pop("chic-pop").title("Chat icon"), |p, e| p.row(e)),
        };
        let pop = pop.trigger(at).focus(&self.focus).on_close(close);
        deferred(anchored().anchor(gpui::Anchor::TopRight).position(point(at.right(), at.bottom() + T::S_1)).snap_to_window_with_margin(T::S_2).child(pop))
            .with_priority(2).into_any_element()
    }
}

/// A running or finished record's time: m:ss.
fn clock(ms: i64) -> String { let s = (ms / 1000).max(0); if s >= 3600 { format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60) } else { format!("{}:{:02}", s / 60, s % 60) } }

fn agents_pop(chat: &str, task: bool, cx: &mut Context<Pops>) -> w::Pop {
    let list = crate::find(cx, chat).map(|s| lag::list_of(&s.read(cx).conv.agents, task)).unwrap_or_default();
    let run = list.iter().filter(|a| agents::running(a)).count();
    let log = crate::log_of(cx, chat);
    let num = |a: &Value, k: &str| a.get(k).and_then(|v| v.as_f64()).map(|v| v as i64).filter(|v| *v > 0);
    let now = chrono::Utc::now().timestamp_millis();
    let l2 = log.clone();
    let mut p = w::pop(("agpop", task as usize)).title(if task { "Commands" } else { "Agents" }).desc(agents::list_sub(run, list.len() - run))
        .head_act(w::small_button("agpop-all", "Dismiss all", None, w::Kind::Ghost).on_click(move |_, _, cx| { if let Some(l) = &l2 { l.update(cx, |v, cx| lag::dismiss_all(v, task, cx)); } }));
    for (i, a) in list.iter().enumerate() {
        let tid = s(a, "toolUseId");
        let st = lag::state_of(a);
        let (lx, lo, t1, t2) = (log.clone(), log.clone(), tid.clone(), tid.clone());
        let me = cx.entity().downgrade();
        let x = w::row_icon_button(("agpop-x", i), IconName::X, "Dismiss").on_click(move |_, _, cx| { cx.stop_propagation(); if let Some(l) = &lx { l.update(cx, |v, cx| lag::dismiss(v, vec![t1.clone()], cx)); } });
        let mut r = w::row2(("agpop-r", i), agents::label(a)).sub(agents::row_sub(a)).dot(match st { "running" => "ok", "failed" => "bad", _ => "idle" }, st == "running").act(x)
            .on(move |_, cx| { let _ = me.update(cx, |p, cx| p.close(cx)); if let Some(l) = &lo { l.update(cx, |v, cx| lag::open(v, &t2, false, cx)); } });
        match (num(a, "startedAt"), st == "running") {
            (Some(s0), true) => r = r.since(s0),
            (Some(s0), false) => r = r.time(clock(num(a, "endedAt").unwrap_or(now) - s0)),
            _ => {}
        }
        p = p.row(r);
    }
    p.sep().note(if task { "A finished command leaves this list after 5 minutes. Its output stays on its row in the chat. Dismissing one does not stop it." }
        else { "A finished agent leaves this list after 5 minutes. Its transcript stays on its Agent row in the chat." })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn the_session_row_and_who_may_name_it() {
        assert_eq!(session_words("1a2b3c4d5e6f", 0.421).as_deref(), Some("Session 1a2b3c4d \u{b7} $0.4210"));
        assert_eq!(session_words("1a2b3c4d5e6f", 0.).as_deref(), Some("Session 1a2b3c4d"));
        assert_eq!(session_words("", 1.), None);
        assert!(name_offered(&json!({ "titleBy": "person" }), false));
        assert!(name_offered(&json!({ "titleBy": "unknown" }), false));
        assert!(!name_offered(&json!({ "titleBy": "auto" }), false));
        assert!(!name_offered(&json!({ "titleBy": "person", "shellOnly": true }), false));
        assert!(!name_offered(&json!({ "titleBy": "person", "kind": "parked" }), false));
        assert!(!name_offered(&json!({ "titleBy": "person" }), true), "a collaborator does not");
        assert!(!name_offered(&json!({ "titleBy": "person", "collaborator": { "name": "Ana" } }), false), "nor on a collaborator's chat");
        assert_eq!(clock(65_000), "1:05");
        assert_eq!(clock(3_725_000), "1:02:05");
    }

    #[::core::prelude::v1::test]
    fn the_counts_say_how_many_run() {
        let l = vec![json!({ "kind": "agent", "status": "running" }), json!({ "kind": "agent", "status": "done" }), json!({ "kind": "task", "status": "done" }), json!({ "kind": "agent", "dismissed": true })];
        let a = count_of(&l, false, false);
        assert_eq!((a.n, a.running, a.action), (2, 1, "chat-agents"));
        let t = count_of(&l, true, true);
        assert_eq!((t.n, t.running, t.open, t.action), (1, 0, true, "chat-tasks"));
    }
}
