//! The chat area (ARCHITECTURE.md; AREAS.md): every open chat's store
//! (`Chats`), the chat pane kind ("live:<chat id>") and its views (pane.rs),
//! the streaming path (the live hub's batch, grouped by chat, to each
//! store's `apply_batch`: one update per chat per frame), keeping the
//! workbench's panes in step with the project's running chats, and the
//! chat's driver actions.

pub mod band;
pub mod composer;
// The chat's header (docs/build/redesign-8-2.md 8.1; N4).
pub mod head;
// The chat's icon picker (8.1; N4).
pub mod icons;
pub mod log;
pub mod pane;
// Settings: Chats (9.8; P1c).
pub mod settings;
pub mod store;
pub mod widgets;

use crundi_core::live::Event;
use crundi_shell::{Area, Stores};
use crundi_workbench::{self as wb, HeadInfo, PaneHead, PaneKind, PaneParts};
use gpui::*;
use pane::ChatPane;
use serde_json::{json, Value};
use std::{collections::HashMap, rc::Rc};
use store::ChatStore;

/// Every open chat's store and pane view, by chat id. Lives in a Global as
/// a handle registry (read in handlers, never in render: views hold their
/// store's handle).
#[derive(Default)]
pub struct Chats {
    stores: HashMap<String, Entity<ChatStore>>,
    panes: HashMap<String, ChatPane>,
    /// Each store's hold on its stream (the last holder dropped unsubscribes).
    held: HashMap<String, crundi_core::live::Held>,
}
impl Global for Chats {}

/// A chat's store, made (and subscribed on /ws) the first time.
pub fn store(cx: &mut App, id: &str) -> Entity<ChatStore> {
    if let Some(s) = cx.default_global::<Chats>().stores.get(id) { return s.clone(); }
    let s = cx.new(|cx| ChatStore::new(id, cx));
    let held = crundi_shell::subscribe(cx, id);
    // Held already (a factory's transcript): its history again, for this store.
    if !held.first() { crundi_shell::resubscribe(cx, id); }
    let c = cx.global_mut::<Chats>();
    c.stores.insert(id.to_string(), s.clone());
    c.held.insert(id.to_string(), held);
    s
}

pub fn find(cx: &App, id: &str) -> Option<Entity<ChatStore>> { cx.try_global::<Chats>().and_then(|c| c.stores.get(id).cloned()) }

/// A chat's pane log, if its pane was made (the log's driver actions).
pub fn log_of(cx: &App, id: &str) -> Option<Entity<log::LogView>> { cx.try_global::<Chats>().and_then(|c| c.panes.get(id)).map(|p| p.log.clone()) }

/// A chat's composer, if its pane was made (Peek gives it the keyboard).
pub(crate) fn composer_of(cx: &App, id: &str) -> Option<Entity<composer::Composer>> { cx.try_global::<Chats>().and_then(|c| c.panes.get(id)).map(|p| p.composer.clone()) }

fn pane_view(cx: &mut App, id: &str, window: &mut Window) -> ChatPane {
    if let Some(p) = cx.default_global::<Chats>().panes.get(id) { return p.clone(); }
    let s = store(cx, id);
    let p = ChatPane::new(s, window, cx);
    cx.global_mut::<Chats>().panes.insert(id.to_string(), p.clone());
    p
}

fn drop_chat(cx: &mut App, id: &str) {
    let c = cx.default_global::<Chats>();
    c.panes.remove(id);
    c.stores.remove(id);
    // Its stream goes when nobody else holds it.
    c.held.remove(id);
}

fn clear(cx: &mut App) {
    let ids: Vec<String> = cx.default_global::<Chats>().stores.keys().cloned().collect();
    for id in ids { drop_chat(cx, &id); }
}

/// The live hub's batch: each chat's messages to its store, in one update.
fn route(cx: &mut App, batch: &[Event]) {
    let mut by: Vec<(String, Vec<Value>)> = vec![];
    for e in batch {
        let Event::Chat(m) = e else { continue };
        let id = m.get("id").and_then(|i| i.as_str()).or_else(|| m.pointer("/session/id").and_then(|i| i.as_str())).unwrap_or("").to_string();
        match by.iter_mut().find(|(i, _)| *i == id) { Some((_, v)) => v.push(m.clone()), None => by.push((id, vec![m.clone()])) }
    }
    for (id, msgs) in by {
        if let Some(s) = find(cx, &id) { s.update(cx, |s, cx| s.apply_batch(&msgs, cx)); }
    }
}

/// A terminal of the event stream that is a chat pane (kind "ui", or parked
/// from one; a factory's employees are not panes, its Manager is).
fn is_chat(t: &Value) -> bool {
    match t.get("kind").and_then(|k| k.as_str()) {
        Some("ui") => true,
        Some("parked") => t.get("paneKind").and_then(|k| k.as_str()).unwrap_or("ui") == "ui",
        _ => false,
    }
}

/// A chat's folder (its row's: a worktree's alias, else its project), else the open one (the web's
/// `t.project || currentProject`; the Director's shapes of 30 Dec).
pub(crate) fn project_of_chat(id: &str, cx: &App) -> String {
    let p = crundi_shell::stores(cx).projects.read(cx);
    p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id))
        .map(crundi_core::worktrees::folder).filter(|x| !x.is_empty())
        .map(str::to_string).unwrap_or_else(|| p.open.clone())
}

/// The open project's running chats.
fn live_chats(stores: &Stores, cx: &App) -> Vec<Value> {
    let p = stores.projects.read(cx);
    // A worktree's chats are listed in their project's workbench too (next-4.md E).
    p.terminals.iter().filter(|t| is_chat(t) && crundi_core::worktrees::listed_in(t, &p.open, p.open_parent(), true)).cloned().collect()
}

/// The running chats of every kept project (redesign-8-2.md 7.2): (chat id, project).
fn kept_chats(stores: &Stores, cx: &App) -> Vec<(String, String)> {
    let p = stores.projects.read(cx);
    let mut kept = crundi_shell::keep::kept(cx);
    if !p.open.is_empty() && !kept.contains(&p.open) { kept.push(p.open.clone()); }
    p.terminals.iter().filter(|t| is_chat(t)).filter_map(|t| {
        let id = t.get("id").and_then(|i| i.as_str())?;
        // Its folder's; a worktree's chat shows in its project's workbench too while that is open (next-4.md E): the
        // same panel; while another is open it is kept with its folder or, a worktree's, with its project.
        crundi_core::worktrees::kept_in(t, &p.open, p.open_parent(), &kept).map(|project| (id.to_string(), project.to_string()))
    }).collect()
}

/// Every running chat of the open project has a pane, and panes of chats
/// that are gone close. Every kept project's chats keep their store, its
/// stream and its pane's views (a switch back shows them as they were);
/// only the open project's are shown, the others only follow (7.7.2).
pub fn sync(stores: &Stores, cx: &mut App) {
    let open = stores.projects.read(cx).open.clone();
    let all = kept_chats(stores, cx);
    let ids: Vec<String> = all.iter().filter(|(_, p)| *p == open).map(|(i, _)| i.clone()).collect();
    if let Some(w) = wb::workbench(cx) {
        w.update(cx, |w, cx| {
            let keep = ids.clone();
            w.retain(move |k| !k.starts_with("live:") || keep.iter().any(|i| k == format!("live:{i}")), cx);
            for id in &ids { w.place(&format!("live:{id}"), cx); }
        });
    }
    for (id, p) in &all {
        let s = store(cx, id);
        let on = *p == open;
        if s.read(cx).shown() != on { s.update(cx, |s, cx| s.set_shown(on, cx)); }
    }
    let gone: Vec<String> = cx.default_global::<Chats>().stores.keys().filter(|k| !all.iter().any(|(i, _)| i == *k)).cloned().collect();
    for id in gone { drop_chat(cx, &id); }
}

/// "Send to chat" (the browser drawer's BD11; the web's `brdSendToChat`):
/// `text`, and a picture if one is given (PNG bytes, uploaded as
/// browser-<ms>.png, its path put in after the text once it is up), into
/// the composer of the chat that is seen (the Workbench on show, its focused
/// panel a chat), at the caret, kept apart by a space from what is typed
/// there; that panel takes the focus. false: no chat is seen (the caller
/// copies and says so).
pub fn send_to_chat(text: &str, png: Option<Vec<u8>>, window: &mut Window, cx: &mut App) -> bool {
    if crundi_shell::stores(cx).nav.read(cx).tab != "workbench" { return false; }
    let id = focused_chat(cx);
    if id.is_empty() || find(cx, &id).is_none() { return false; }
    let comp = pane_view(cx, &id, window).composer.clone();
    comp.update(cx, |c, cx| c.focus_box(window, cx));
    // (After this update of the window: the text goes in through it.)
    let (c1, t) = (comp.clone(), text.trim_end().to_string());
    let png = png.filter(|b| !b.is_empty());
    cx.defer(move |cx| {
        if !t.trim().is_empty() { composer::attach::insert_text(&c1, &t, cx); }
        if let Some(bytes) = png { composer::attach::upload(&c1, format!("browser-{}.png", crundi_widgets::elapsed::now_ms()), bytes, cx); }
    });
    true
}

/// The chat in the focused pane (else the first).
pub fn focused_chat(cx: &mut App) -> String {
    // In a panel window of its own: that window's chat (windows spec 3.10).
    if let Some(id) = cx.crundi_window_now().and_then(|w| wb::window::name_of(cx, w)) { return id.key.strip_prefix("live:").map(String::from).unwrap_or_default(); }
    wb::workbench(cx).and_then(|w| w.update(cx, |w, _| w.focused_key())).and_then(|k| k.strip_prefix("live:").map(String::from)).unwrap_or_default()
}

/// The chat's head: its title and long title from the event stream's list
/// (a rename reaches every client there, live, as native-gpui's title_of);
/// its state exited from that list, else its own (the chat's events).
/// Public for the bubble's bar (F65).
pub fn head_info(stores: &Stores, id: &str, meta: &store::Meta, cx: &App) -> HeadInfo {
    let p = stores.projects.read(cx);
    let listed = p.terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id));
    let field = |k: &str| listed.and_then(|t| t.get(k)).and_then(|v| v.as_str()).unwrap_or("").to_string();
    let mut title = field("title");
    if title.is_empty() { title = meta.title.clone(); }
    if title.is_empty() { title = "Chat".into(); }
    let state = match listed {
        Some(t) if t.get("kind").and_then(|k| k.as_str()) == Some("parked") => "parked".into(),
        Some(t) if crundi_core::head::chat_state(t) == "exited" => "exited".into(),
        _ => crundi_core::head::composer_state(&meta.state, meta.sending),
    };
    HeadInfo { title, long: field("longTitle"), state }
}

pub fn init(cx: &mut App) {
    composer::init(cx);
    // The log's features: the launcher's resume picker (F76), its driver.
    log::driver::init(cx);
    wb::register_kind(cx, PaneKind {
        prefix: "live:",
        chat: true,
        make: Rc::new(|pid, stores, window, cx| { let key = pid.key.as_str();
            let id = key.trim_start_matches("live:").to_string();
            let view = pane_view(cx, &id, window);
            let s = store(cx, &id);
            let meta = s.read(cx).meta.clone();
            let (m2, stores2, id2) = (meta.clone(), stores.clone(), id.clone());
            let projects = stores.projects.clone();
            PaneParts {
                body: Rc::new(move |cx| view.body(cx)),
                info: Rc::new(move |cx| {
                    let m = m2.read(cx).0.clone();
                    head_info(&stores2, &id2, &m, cx)
                }),
                // The head redraws on the chat's meta and on the projects
                // store (an exited chat), never on its streamed text.
                // (`refresh` redraws it only when its title or state changed.)
                watch: Box::new(move |cx| {
                    let sec = composer::secrets::secrets_entity(cx);
                    vec![cx.observe(&meta, |h: &mut PaneHead, _, cx| h.refresh(cx)), cx.observe(&projects, |h: &mut PaneHead, _, cx| h.refresh(cx)), cx.observe(&sec, |h: &mut PaneHead, _, cx| h.refresh(cx))]
                }),
            }
        }),
        close: Some(Rc::new(|key, cx, done| {
            let id = key.trim_start_matches("live:").to_string();
            let path = format!("/api/ui-sessions/{id}/close");
            let Some(api) = crundi_shell::api(cx) else { return done(false, cx) };
            crundi_shell::run(cx, move || api.post(&path, &json!({})), move |r, cx| match crundi_core::head::close_outcome(r) {
                crundi_core::head::Closed::Yes => { drop_chat(cx, &id); done(true, cx) }
                crundi_core::head::Closed::SignedOut => { let s = crundi_shell::stores(cx); s.session.update(cx, |s, cx| s.sign_out("Your sign-in ended. Sign in again.", cx)); }
                crundi_core::head::Closed::No(why) => { ::log::warn!("close refused: {why}"); done(false, cx) }
            });
        })),
        zoom: Some(Rc::new(|key, d, cx| { if let Some(s) = find(cx, key.trim_start_matches("live:")) { s.update(cx, |s, cx| s.zoom(d, cx)); } })),
    });
    // A project let go: its chats' stores, views and streams go (sync keeps only the kept projects').
    crundi_shell::keep::on_release(cx, |_, cx| if let Some(s) = crundi_shell::try_stores(cx) { sync(&s, cx) });
    // The chat's header (N4 fills chat/src/head.rs).
    head::register(cx);
    // The chat settings' rows (P1c fills chat/src/settings.rs).
    settings::register(cx);
    crundi_shell::register(cx, Area::new("chat")
        .on_batch(|stores, batch, cx| {
            route(cx, batch);
            if batch.iter().any(|e| matches!(e, Event::State(_))) { sync(stores, cx); }
        })
        // A switch keeps every kept project's chats (7.3): the open one's shown, the one left hidden.
        .on_project(|stores, _, cx| sync(stores, cx))
        .action("workbench-ready", |stores, _, cx| sync(stores, cx))
        .on_signed_out(|_, cx| clear(cx))
        .test_ui(|stores, name, args, window, cx| match name {
            // A message to the focused chat, as typed in its box and sent.
            "send" => {
                let id = focused_chat(cx);
                if id.is_empty() { return Some(json!({ "ok": false, "error": "no chat" })); }
                let p = pane_view(cx, &id, window);
                let comp = p.composer.clone();
                let text = args.first().cloned().unwrap_or_default();
                comp.update(cx, |c, cx| { c.set_text(&text, window, cx); c.send(window, cx); });
                Some(json!({ "ok": true }))
            }
            "stop" => {
                let id = focused_chat(cx);
                if let Some(s) = find(cx, &id) { s.update(cx, |s, cx| s.stop(cx)); }
                Some(json!({ "ok": true }))
            }
            // The focused chat's header (8.1): what a count, the PC chip or a
            // "…" row of its own does ("chat-agents", "chat-icon", "chat-stop"…).
            "chat-head" => {
                let id = focused_chat(cx);
                if id.is_empty() { return Some(json!({ "ok": false, "error": "no chat" })); }
                head::act(&id, &args.first().cloned().unwrap_or_default(), window, cx);
                Some(json!({ "ok": true }))
            }
            // The icon picker open: type in its search, pick an icon ("" No icon), close.
            "chat-icon-search" => {
                let q = args.first().cloned().unwrap_or_default();
                let k = head::pops(cx).read(cx).picker.as_ref().map(|k| k.query.clone());
                match k { Some(k) => { k.update(cx, |s, cx| s.set_value(q, window, cx)); Some(json!({ "ok": true })) } None => Some(json!({ "ok": false, "error": "no picker" })) }
            }
            "chat-icon-pick" => {
                let n = args.first().cloned().unwrap_or_default();
                head::pops(cx).update(cx, |p, cx| icons::pick(p, &n, window, cx));
                Some(json!({ "ok": true }))
            }
            "chat-pop-close" => { head::pops(cx).update(cx, |p, cx| p.close(cx)); Some(json!({ "ok": true })) }
            // A new chat in the project (a new conversation, as UI Mode's
            // "New conversation"); its pane is placed and focused.
            "new-chat" => {
                let project = stores.projects.read(cx).open.clone();
                let s = stores.clone();
                let body = crundi_core::resume::create_body(&project, "new", "", "");
                crundi_shell::call(cx, move |api| api.post("/api/ui-sessions/create", &body), move |r, cx| {
                    if let Some(id) = r.ok().and_then(|v| v.get("id").and_then(|i| i.as_str()).map(String::from)) {
                        let _ = store(cx, &id);
                        if let Some(w) = wb::workbench(cx) { w.update(cx, |w, cx| { let k = format!("live:{id}"); w.place(&k, cx); w.focus_key(&k, cx); }); }
                    }
                    sync(&s, cx);
                });
                Some(json!({ "ok": true }))
            }
            // The focused chat's log: the texts on screen and where they are
            // (to aim a drag), its selection, and the clipboard (F15).
            "log-texts" => {
                let id = focused_chat(cx);
                if id.is_empty() { return Some(json!({ "ok": false, "error": "no chat" })); }
                let log = pane_view(cx, &id, window).log.clone();
                let log = log.read(cx);
                let texts: Vec<Value> = log.text_rects().into_iter().map(|(row, part, b, text)| json!({ "row": row, "part": part, "x": f32::from(b.left()), "y": f32::from(b.top()), "w": f32::from(b.size.width), "h": f32::from(b.size.height), "text": text })).collect();
                let clip = cx.read_from_clipboard().and_then(|c| c.text()).unwrap_or_default();
                Some(json!({ "ok": true, "texts": texts, "selection": log.selected_text(cx), "clipboard": clip }))
            }
            // Scroll the focused chat's log by dy px (the frame harness).
            "log-scroll" => {
                let id = focused_chat(cx);
                let dy: f32 = args.first().and_then(|a| a.parse().ok()).unwrap_or(0.);
                if id.is_empty() { return Some(json!({ "ok": false, "error": "no chat" })); }
                // The pane's log draws the list: it alone is notified (a
                // wheel does the same through the list's own handler).
                let log = pane_view(cx, &id, window).log.clone();
                let l = store(cx, &id).read(cx).list.clone();
                l.scroll_by(px(dy));
                log.update(cx, |_, cx| cx.notify());
                Some(json!({ "ok": true }))
            }
            // "Send to chat" as the browser drawer calls it: whether a chat took it.
            "send-to-chat" => Some(json!({ "ok": true, "took": send_to_chat(args.first().map(|a| a.as_str()).unwrap_or(""), None, window, cx) })),
            // The composer's own (composer/…): the focused chat's.
            _ => {
                let id = focused_chat(cx);
                if id.is_empty() || find(cx, &id).is_none() { return None; }
                let comp = pane_view(cx, &id, window).composer.clone();
                composer::test_ui_for(&comp, name, args, window, cx)
            }
        })
        .state(|stores, _, cx| {
            let id = focused_chat(cx);
            let rows = find(cx, &id).map_or(0, |s| s.read(cx).rows.len());
            let (entries, st, batches, spliced) = match find(cx, &id) {
                Some(s) => {
                    let s = s.read(cx);
                    let e: Vec<Value> = s.entry_rows_shown().map(|r| json!({ "id": r.id, "kind": r.shown.kind, "text": r.shown.text, "title": r.shown.title, "status": r.shown.status, "error": r.shown.error })).collect();
                    (e, s.conv.state.clone(), s.batches, s.spliced)
                }
                None => (vec![], String::new(), 0, 0),
            };
            let chats: Vec<Value> = live_chats(stores, cx).iter().map(|c| json!({ "id": c.get("id"), "title": c.get("title"), "state": c.get("state") })).collect();
            // The focused chat's head as drawn, and whether its log follows the end.
            let (head, following) = match find(cx, &id) {
                Some(s) => { let s = s.read(cx); let h = head_info(stores, &id, &s.meta.read(cx).0, cx); (json!({ "title": h.title, "long": h.long, "state": h.state }), s.list.is_following_tail()) }
                None => (Value::Null, false),
            };
            let comp = cx.try_global::<Chats>().and_then(|c| c.panes.get(&id)).map(|p| p.composer.read(cx).state(cx)).unwrap_or(Value::Null);
            // Every chat store held (the kept projects' too, 7.2): shown or only following, its rows and batches.
            let held: Vec<Value> = cx.try_global::<Chats>().map(|c| c.stores.iter().map(|(i, s)| { let s = s.read(cx); json!({ "id": i, "shown": s.shown(), "rows": s.rows.len(), "batches": s.batches }) }).collect()).unwrap_or_default();
            json!({ "chatStores": held, "composer": comp, "chat": id, "entries": entries, "rows": rows, "chatState": st, "chats": chats, "batches": batches, "spliced": spliced, "head": head, "logFollowing": following, "headPop": head::pops_props(cx) })
        }));
}
