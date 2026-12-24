//! The Mind map: the mindmap tab and the workbench's "panel:mindmap" pane.
//! The web's loadMindmap, renderMindmap, layoutMindmap, the keyboard (mmStep,
//! the Delete warning, mmStartDraft / mmDraftCommit, mmStartEdit /
//! mmFinishEdit), zoom, the filter, the project chips, drag to rearrange
//! (mindmapDragHandlers), the idea dialog, the link picker and the shortcut
//! sheet (src/webapp-html.js), as native-gpui's planning/mindmap.rs has them.
//!
//! On v2's rules: the map's state is one entity (`M`, its handle in a
//! Global read by handlers only), laid out once per change (`render`: the
//! tree, every idea's height from its words, the links); the map's pan is
//! its own entity (`Pan`), so a scroll redraws the map alone. The map is
//! global (every project's ideas), loaded whole after each change and on
//! the server's `mindmap` event.
//!
//! store.rs: the state, loading and saving (save.rs: its pure rules);
//! layout.rs: the map laid out (tree.rs: its pure rules), scroll and zoom;
//! map.rs: the views (idea_el.rs: an idea at rest, painted); bar.rs,
//! details.rs, dialogs.rs, help.rs: the bar, an idea's details, the dialogs,
//! the shortcuts; keys.rs, edit.rs, drag.rs: the keys, typing in place, the
//! pointer; driver.rs: the test driver's.

mod bar;
mod details;
mod dialogs;
mod drag;
mod driver;
mod edit;
pub(crate) mod help;
mod idea_el;
mod keys;
mod layout;
mod map;
mod save;
mod store;
pub(crate) mod tree;
#[cfg(test)]
pub(crate) mod testkit;
#[cfg(test)]
mod review_tests;

use bar::*;
use crate::util::{after, in_window};
use crundi_core::live::Event;
use crundi_shell::Stores;
use details::*;
use dialogs::*;
use drag::*;
pub use driver::{state, test_ui};
use edit::*;
use gpui::*;
use help::{h_act, h_toggle, help_sheet, open_help};
use keys::*;
use layout::*;
use map::*;
use save::Kept;
pub use store::reload;
use store::*;
use tree::Node;

/// At start: the store, the map's keys, the workbench pane kind (panel:mindmap).
pub fn init(cx: &mut App) {
    let m = cx.new(|cx| M { state: "loading".into(), zoom: 1.0, pan: Some(cx.new(|_| Pan::default())), ..Default::default() });
    cx.set_global(Handle(m));
    cx.bind_keys([KeyBinding::new("tab", MapTab, Some(MAP_CONTEXT)), KeyBinding::new("shift-tab", MapBackTab, Some(MAP_CONTEXT))]);
    crundi_workbench::register_kind(cx, crundi_workbench::PaneKind {
        prefix: "panel:mindmap",
        chat: false,
        make: std::rc::Rc::new(|_, _, window, cx| {
            let host = host(true, window, cx);
            // The map again as the pane opens, as the tab's (its events are
            // let go while it is not on show; a pane opened on the
            // workbench changes no tab, F260).
            load(cx);
            crundi_workbench::PaneParts {
                body: std::rc::Rc::new(move |cx| host.body(cx)),
                info: std::rc::Rc::new(|_| crundi_workbench::HeadInfo { title: "Mindmap".into(), long: String::new(), state: "idle".into() }),
                watch: Box::new(|_| vec![]),
            }
        }),
        close: None,
        zoom: None,
    });
    // The pane's head as the web's headHtmlPanel: its icon, "?" (the
    // shortcuts), Refresh.
    crundi_workbench::register_head(cx, "panel:mindmap", crundi_workbench::KindHead::new().icon(crundi_theme::IconName::Network)
        .button(crundi_workbench::HeadButton::text("mm-help", "?", "Mindmap shortcuts"))
        .button(crundi_workbench::HeadButton::icon("refresh", crundi_theme::IconName::RefreshCw, "Refresh"))
        .on_action(|_, action, window, cx| match action { "mm-help" => open_help(window, cx), "refresh" => load(cx), _ => {} }));
}

/// A place the map shows (the tab, a pane): its views; loads the map the
/// first time it shows (a pane restored with the layout).
fn host(embedded: bool, window: &mut Window, cx: &mut App) -> Host {
    ensure(window, cx);
    let signed_in = crundi_shell::stores(cx).session.read(cx).signed_in();
    if with(cx, |s| !s.loaded && s.load_gen == 0 && s.state == "loading") && signed_in { load(cx); }
    Host::new(embedded, window, cx)
}

/// The Mindmap tab's view (layout: its body places the cached parts).
pub fn tab(_: &Stores, window: &mut Window, cx: &mut App) -> AnyView {
    let h = host(false, window, cx);
    load(cx);
    cx.new(|_| Tab(h)).into()
}

/// Whether the map is on show: its tab, or a pane on the workbench.
fn visible(cx: &mut App) -> bool {
    let tab = crate::util::current_tab(cx);
    tab == "mindmap" || (tab == "workbench" && crate::util::pane_shown(cx, "panel:mindmap"))
}

pub fn on_batch(_: &Stores, batch: &[Event], cx: &mut App) {
    let again = batch.iter().any(|e| matches!(e, Event::Server(n, _) if n == "mindmap") || matches!(e, Event::Connected(true)));
    if again && visible(cx) { load(cx); }
}

pub fn on_project(_: &Stores, _alias: &str, cx: &mut App) {
    if with(cx, |s| s.loaded) { in_window(cx, render); }
}

/// Signed in: what this person typed before a sign-in that ended comes
/// back, and is sent once the map has loaded (B7).
pub fn on_signed_in(_: &Stores, cx: &mut App) {
    let me = owner(cx).unwrap_or_default();
    let back = with(cx, |s| { s.me = me.clone(); s.held.remove(&me) });
    if let Some(h) = back {
        with(cx, |s| { s.nodes = h.ideas; s.kept = h.kept; s.send_held = true; });
        load(cx);
        return;
    }
    if visible(cx) { load(cx); }
}

pub fn on_signed_out(_: &Stores, cx: &mut App) {
    with(cx, |s| {
        // What the server has not taken stays with the person who typed it:
        // the new ideas (the one on its way too) and the words over ideas it
        // has (refused, or still on their way).
        if !s.me.is_empty() {
            let mut ideas: Vec<Node> = s.nodes.iter().filter(|n| n.pending).cloned().collect();
            for n in &mut ideas { if n.unsaved.is_empty() { n.unsaved = SIGNED_OUT.into(); } }
            let mut kept = std::mem::take(&mut s.kept);
            for (id, newest) in std::mem::take(&mut s.text_busy) {
                let text = newest.or_else(|| s.nodes.iter().find(|n| n.id == id).map(|n| n.text.clone()));
                if let Some(text) = text { kept.insert(id, Kept { text, why: SIGNED_OUT.into() }); }
            }
            if !ideas.is_empty() || !kept.is_empty() { let me = std::mem::take(&mut s.me); s.held.insert(me, Held { ideas, kept }); }
        }
        s.me.clear(); s.text_busy.clear(); s.flying = None; s.send_held = false;
        s.nodes.clear(); s.loaded = false; s.draft = None; s.edit = None; s.sel.clear(); s.anchor.clear(); s.drop = None; s.target = None;
        s.queue.clear(); s.kept.clear(); s.sent.clear(); s.saving = 0; s.busy = false; s.detail = None; s.heights.clear(); s.zoom_init = false; s.pics.clear();
        s.state = "loading".into(); s.d_open = false; s.l_open = false; s.h_shown = false; s.load_gen = 0;
        s.draft_on = false; s.edit_on = false; s.hover = None; s.ring_on = false; s.drag_id.clear(); s.rows.clear(); s.press = None;
    });
    redraw(cx);
}

/// Is the idea on this project's mind map? None: not loaded yet. Added by
/// Desktop (Cru's show_in_crundi, F150).
pub fn has_node(id: &str, cx: &mut App) -> Option<bool> { with(cx, |s| s.loaded.then(|| s.nodes.iter().any(|n| n.id == id))) }

/// Show an idea: unfold what hides it, put the ring on it and flash it;
/// `open` opens its details too. For the Media "jump to source".
pub fn flash_node(id: &str, open: bool, window: &mut Window, cx: &mut App) {
    let id = id.to_string();
    let go = move |window: &mut Window, cx: &mut App| {
        with(cx, |s| {
            let mut cur = s.nodes.iter().find(|n| n.id == id).and_then(|n| n.parent.clone());
            let mut hops = 0;
            while let Some(p) = cur { s.collapsed.remove(&p); hops += 1; if hops > s.nodes.len() { break; } cur = s.nodes.iter().find(|n| n.id == p).and_then(|n| n.parent.clone()); }
        });
        let g_ = with(cx, |s| { s.flash = id.clone(); s.flash_gen += 1; s.flash_gen });
        render(window, cx);
        if with(cx, |s| s.lay.get(&id).is_some()) { select(&id, true, window, cx); }
        after(cx, 2400, move |window, cx| { if with(cx, |s| s.flash_gen == g_) { with(cx, |s| s.flash.clear()); render(window, cx); } });
        if open { open_detail(&id, window, cx); }
    };
    if with(cx, |s| s.loaded) { go(window, cx); } else {
        crate::util::show_tab(cx, "mindmap");
        after(cx, 600, go);
    }
}

#[cfg(test)]
mod tests {
    use super::{d_act, draft_commit, end_draft, ensure, finish_edit, init, load, open_detail, set_area, start_draft, start_edit, state, testkit, with};
    use gpui::{App, TestAppContext, VisualTestContext, Window};
    use serde_json::{json, Value};
    use std::sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex};

    /// A mind map's server with one idea (Trip); while `no` is set it refuses every change.
    fn server() -> (testkit::Fake, Arc<AtomicBool>) {
        let no = Arc::new(AtomicBool::new(true));
        let (stop, nodes) = (no.clone(), Mutex::new(vec![json!({ "id": "trip", "text": "Trip", "parentId": null, "notes": [] })]));
        let f = testkit::Fake::start(move |path, body| {
            let mut nodes = nodes.lock().unwrap();
            if path != "/api/mindmap" { return json!({ "ok": true }); }
            if body.is_null() { return json!({ "ok": true, "mindmap": { "nodes": *nodes } }); }
            if stop.load(Ordering::SeqCst) { return json!({ "ok": false, "error": "The disk is full" }); }
            match body["action"].as_str() {
                Some("addNode") => {
                    let up = body["parentId"].as_str();
                    if up.is_some_and(|u| !nodes.iter().any(|n| n["id"] == u)) { return json!({ "ok": false, "error": "Parent node not found" }); }
                    let n = json!({ "id": format!("n{}", nodes.len()), "text": body["text"], "parentId": up, "notes": [] });
                    nodes.push(n.clone());
                    json!({ "ok": true, "node": n })
                }
                Some("updateNode") => {
                    if let Some(n) = nodes.iter_mut().find(|n| n["id"] == body["id"]) { n["text"] = body["text"].clone(); if !body["notes"].is_null() { n["notes"] = body["notes"].clone(); } }
                    json!({ "ok": true })
                }
                _ => json!({ "ok": true }),
            }
        });
        (f, no)
    }
    fn open<'a>(cx: &'a mut TestAppContext, f: &testkit::Fake) -> &'a mut VisualTestContext {
        let cx = testkit::window(cx, f);
        cx.update(|window, cx| { init(cx); ensure(window, cx); load(cx); });
        cx.run_until_parked();
        cx
    }
    fn at(cx: &mut VisualTestContext, f: impl FnOnce(&mut Window, &mut App)) { cx.update(f); cx.run_until_parked(); }
    fn st(cx: &mut VisualTestContext) -> Value { cx.update(|window, cx| { let s = crundi_shell::stores(cx); state(&s, window, cx) }) }
    /// The ideas on the map: their words, their parent's words, and why they are not saved.
    fn ideas(cx: &mut VisualTestContext) -> Vec<(String, String, String)> {
        let nodes: Vec<Value> = st(cx)["nodes"].as_array().unwrap().iter().filter(|n| n["kind"] == "node").cloned().collect();
        let words = |id: &Value| nodes.iter().find(|n| n["id"] == *id).and_then(|n| n["text"].as_str()).unwrap_or("").to_string();
        nodes.iter().map(|n| (words(&n["id"]), words(&n["parent"]), n["unsaved"].as_str().unwrap_or("").to_string())).collect()
    }
    fn is(a: &str, b: &str, c: &str) -> (String, String, String) { (a.into(), b.into(), c.into()) }
    fn write(area: fn(&super::Ui) -> &gpui::Entity<crundi_widgets::TextareaState>, text: &str, window: &mut Window, cx: &mut App) {
        let e = with(cx, |s| s.ui.as_ref().map(|u| area(u).clone()));
        set_area(e, text, window, cx);
    }

    // H10
    #[gpui::test]
    fn a_refused_idea_stays_with_everything_under_it(cx: &mut TestAppContext) {
        let (f, no) = server();
        let cx = open(cx, &f);
        at(cx, |window, cx| {
            start_draft(Some("trip".into()), None, window, cx);
            write(|u| &u.draft, "Flights", window, cx);
            draft_commit("nested", window, cx);
            write(|u| &u.draft, "Window seat", window, cx);
            draft_commit("next", window, cx);
            end_draft(window, cx);
        });
        let kept = [is("Trip", "", ""), is("Flights", "Trip", "The disk is full"), is("Window seat", "Flights", "the idea above it is not saved")];
        let sorted = |mut v: Vec<(String, String, String)>| { v.sort(); v };
        assert_eq!(sorted(ideas(cx)), sorted(kept.to_vec()));
        // A load does not take them away.
        at(cx, |_, cx| load(cx));
        assert_eq!(sorted(ideas(cx)), sorted(kept.to_vec()));
        assert_eq!(st(cx)["saving"], 0);
        // Written again, all of them are sent, the parent first.
        no.store(false, Ordering::SeqCst);
        let id = with_id("Flights", cx);
        at(cx, |window, cx| { start_edit(&id, window, cx); write(|u| &u.edit, "Flights, both ways", window, cx); finish_edit(true, window, cx); });
        assert_eq!(sorted(ideas(cx)), sorted(vec![is("Trip", "", ""), is("Flights, both ways", "Trip", ""), is("Window seat", "Flights, both ways", "")]));
    }
    fn with_id(text: &str, cx: &mut VisualTestContext) -> String { cx.update(|_, cx| with(cx, |s| s.nodes.iter().find(|n| n.text == text).map(|n| n.id.clone()))).unwrap_or_default() }

    // H10
    #[gpui::test]
    fn a_refused_edit_is_kept(cx: &mut TestAppContext) {
        let (f, no) = server();
        let cx = open(cx, &f);
        at(cx, |window, cx| { start_edit("trip", window, cx); write(|u| &u.edit, "Trip to Rome", window, cx); finish_edit(true, window, cx); });
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "The disk is full")]);
        at(cx, |_, cx| load(cx));
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "The disk is full")], "a load does not take it away");
        // The same words again are a second try, not nothing.
        no.store(false, Ordering::SeqCst);
        at(cx, |window, cx| { start_edit("trip", window, cx); finish_edit(true, window, cx); });
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "")]);
        // Thrown away, the idea reads as the server has it.
        no.store(true, Ordering::SeqCst);
        at(cx, |window, cx| { start_edit("trip", window, cx); write(|u| &u.edit, "Trip to Oslo", window, cx); finish_edit(true, window, cx); });
        at(cx, |window, cx| { start_edit("trip", window, cx); finish_edit(false, window, cx); });
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "")]);
    }

    // H10
    #[gpui::test]
    fn details_close_only_when_the_save_was_accepted(cx: &mut TestAppContext) {
        let (f, no) = server();
        let cx = open(cx, &f);
        at(cx, |window, cx| {
            open_detail("trip", window, cx);
            d_act("edit", window, cx);
            write(|u| &u.d_text, "A long trip", window, cx);
            d_act("save", window, cx);
        });
        let d = st(cx)["detail"].clone();
        assert_eq!((&d["editing"], &d["text"]), (&json!(true), &json!("A long trip")), "refused, it is as it was");
        no.store(false, Ordering::SeqCst);
        at(cx, |window, cx| d_act("save", window, cx));
        assert!(st(cx)["detail"].is_null());
        assert_eq!(ideas(cx), [is("A long trip", "", "")]);
    }

    // H10: the tag is drawn, and a press on it tries again.
    #[gpui::test]
    fn a_press_on_not_saved_tries_again(cx: &mut TestAppContext) {
        let (f, no) = server();
        let cx = open(cx, &f);
        let view = cx.update(|window, cx| { let s = crundi_shell::stores(cx); super::tab(&s, window, cx) });
        testkit::show(cx, view);
        at(cx, |window, cx| { start_edit("trip", window, cx); write(|u| &u.edit, "Trip to Rome", window, cx); finish_edit(true, window, cx); });
        let map = st(cx);
        assert_eq!(map["drawn"], json!(["trip"]));
        let b = map["nodes"][0]["box"].clone();
        let n = |k: &str| b[k].as_f64().unwrap() as f32;
        let tag = gpui::point(gpui::px(n("x") + 30.), gpui::px(n("y") + n("h") - 14.));
        assert_eq!(cx.update(|_, cx| super::hit_name(f32::from(tag.x), f32::from(tag.y), cx)), "retry:trip");
        cx.simulate_click(tag, gpui::Modifiers::default());
        cx.run_until_parked();
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "The disk is full")], "refused again");
        no.store(false, Ordering::SeqCst);
        cx.simulate_click(tag, gpui::Modifiers::default());
        cx.run_until_parked();
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "")]);
        assert_eq!(f.posts("/api/mindmap").len(), 3);
    }
}
