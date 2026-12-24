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
mod place;
mod save;
mod sizes;
mod store;
pub(crate) mod tree;
#[cfg(test)]
pub(crate) mod testkit;
#[cfg(test)]
mod review_tests;
#[cfg(test)]
mod walk_tests;

use bar::*;
use crundi_core::live::Event;
use crundi_shell::Stores;
use crundi_workbench as wb;
use details::*;
use dialogs::*;
use drag::*;
pub use driver::{state, test_ui};
use edit::*;
use gpui::*;
use help::open_help;
use keys::*;
use layout::*;
use map::*;
use place::*;
use save::Kept;
use std::rc::Rc;
use store::*;
use tree::Node;

/// The workbench's pane kind.
const PANEL: &str = "panel:mindmap";

/// At start: the ideas' one copy, the map's keys, the workbench's pane.
pub fn init(cx: &mut App) {
    let d = cx.new(|_| Data::default());
    cx.set_global(Handle(d));
    cx.bind_keys([KeyBinding::new("tab", MapTab, Some(MAP_CONTEXT)), KeyBinding::new("shift-tab", MapBackTab, Some(MAP_CONTEXT))]);
    wb::register_kind(cx, wb::PaneKind {
        prefix: PANEL,
        chat: false,
        make: Rc::new(|_, _, window, cx| {
            // (The panel is its project's for as long as it lives.)
            let project = crundi_shell::project(cx);
            let host = Host::new(make(Some(project), window, cx), cx);
            // The map again as the pane opens, as the tab's (its events are
            // let go while it is not on show; a pane opened on the
            // workbench changes no tab, F260).
            load(cx);
            wb::PaneParts {
                body: Rc::new(move |cx| host.body(cx)),
                info: Rc::new(|_| wb::HeadInfo { title: "Mindmap".into(), long: String::new(), state: "idle".into() }),
                watch: Box::new(|_| vec![]),
            }
        }),
        close: None,
        zoom: None,
    });
    wb::register_head(cx, PANEL, wb::KindHead::new().icon(crundi_theme::IconName::Waypoints)
        .button(wb::HeadButton::text("mm-help", "?", "Mindmap shortcuts"))
        .button(wb::HeadButton::icon("refresh", crundi_theme::IconName::RefreshCw, "Refresh"))
        .on_action(|_, action, window, cx| match action { "mm-help" => open_help(window, cx), "refresh" => load(cx), _ => {} }));
}

/// The Mindmap tab's view (layout: its body places the cached parts).
pub fn tab(_: &Stores, window: &mut Window, cx: &mut App) -> AnyView {
    let at = tab_place(window, cx);
    shown(&at, window, cx);
    load(cx);
    let h = Host::new(at, cx);
    cx.new(|_| Tab(h)).into()
}

/// Whether the map is on show: its tab, or a pane on the workbench.
fn visible(cx: &mut App) -> bool { crate::util::current_tab(cx) == "mindmap" || places(cx).iter().any(|at| on_show(at, cx)) }

/// Back on its tab, or its panel: what changed meanwhile, and the map again.
pub fn reload(cx: &mut App) {
    for at in places(cx) { if on_show(&at, cx) { soon(&at, cx, shown); } }
    load(cx);
}

pub fn on_batch(_: &Stores, batch: &[Event], cx: &mut App) {
    let again = batch.iter().any(|e| matches!(e, Event::Server(n, _) if n == "mindmap") || matches!(e, Event::Connected(true)));
    if again && visible(cx) { load(cx); }
}

/// The open project changed: what a place shows of the projects' names.
pub fn on_project(_: &Stores, _alias: &str, cx: &mut App) { if of(cx, |d| d.loaded) { change(cx, |_| ()); } }

/// Signed in: what this person typed before a sign-in that ended comes
/// back, and is sent once the map has loaded (B7).
pub fn on_signed_in(_: &Stores, cx: &mut App) { if !signed_in(cx) && visible(cx) { load(cx); } }

pub fn on_signed_out(_: &Stores, cx: &mut App) {
    for at in places(cx) { forget_place(&at, cx); }
    signed_out(cx);
}

/// Is the idea on the mind map? None: not loaded yet. (Cru's
/// show_in_crundi, F150.)
pub fn has_node(id: &str, cx: &mut App) -> Option<bool> { of(cx, |d| d.loaded.then(|| d.nodes.iter().any(|n| n.id == id))) }

/// Show an idea: unfold what hides it, choose it, bring it into view and
/// flash it; `open` opens its details too. For the Media "jump to source".
pub fn flash_node(id: &str, open: bool, window: &mut Window, cx: &mut App) {
    if !of(cx, |d| d.loaded) {
        crate::util::show_tab(cx, "mindmap");
        let (at, id) = (tab_place(window, cx), id.to_string());
        after(&at, cx, 600, move |at, window, cx| flash_at(at, &id, open, window, cx));
        return;
    }
    let at = front(window, cx);
    flash_at(&at, id, open, window, cx);
}

fn flash_at(at: &At, id: &str, open: bool, window: &mut Window, cx: &mut App) {
    if node(id, cx).is_none() { return; }
    let mine = with(at, cx, |s| {
        let up: Vec<String> = std::iter::successors(s.d.nodes.iter().find(|n| n.id == id), |n| s.d.nodes.iter().find(|x| Some(&x.id) == n.parent.as_ref())).skip(1).take(s.d.nodes.len()).map(|n| n.id.clone()).collect();
        for p in up { s.m.collapsed.remove(&p); }
        // Of a hidden project, or finished: all are shown again.
        if !tree::shown(&s.d.nodes, &s.m.hide).contains(id) { s.m.hide = Default::default(); }
        s.m.flash = id.to_string();
        s.m.flash_gen += 1;
        s.m.flash_gen
    });
    render_still(at, window, cx);
    select(at, id, true, window, cx);
    after(at, cx, 2400, move |at, _, cx| if at.read(cx).flash_gen == mine { at.update(cx, |m, _| m.flash.clear()); marked(at, cx); });
    if open { open_detail(at, id, window, cx); }
}

#[cfg(test)]
mod tests {
    use super::{front, init, load, of, review_tests::{d_act, draft_commit, end_draft, finish_edit, open_detail, start_draft, start_edit, write, Area}, state, testkit};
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
        cx.update(|window, cx| { init(cx); crundi_shell::stores(cx).nav.update(cx, |n, cx| n.show_tab("mindmap", cx)); front(window, cx); load(cx); });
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
    // H10
    #[gpui::test]
    fn a_refused_idea_stays_with_everything_under_it(cx: &mut TestAppContext) {
        let (f, no) = server();
        let cx = open(cx, &f);
        at(cx, |window, cx| {
            start_draft(Some("trip".into()), None, window, cx);
            write(Area::Draft, "Flights", window, cx);
            draft_commit("nested", window, cx);
            write(Area::Draft, "Window seat", window, cx);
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
        at(cx, |window, cx| { start_edit(&id, window, cx); write(Area::Edit, "Flights, both ways", window, cx); finish_edit(true, window, cx); });
        assert_eq!(sorted(ideas(cx)), sorted(vec![is("Trip", "", ""), is("Flights, both ways", "Trip", ""), is("Window seat", "Flights, both ways", "")]));
    }
    fn with_id(text: &str, cx: &mut VisualTestContext) -> String { cx.update(|_, cx| of(cx, |d| d.nodes.iter().find(|n| n.text == text).map(|n| n.id.clone()))).unwrap_or_default() }

    // H10
    #[gpui::test]
    fn a_refused_edit_is_kept(cx: &mut TestAppContext) {
        let (f, no) = server();
        let cx = open(cx, &f);
        at(cx, |window, cx| { start_edit("trip", window, cx); write(Area::Edit, "Trip to Rome", window, cx); finish_edit(true, window, cx); });
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "The disk is full")]);
        at(cx, |_, cx| load(cx));
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "The disk is full")], "a load does not take it away");
        // The same words again are a second try, not nothing.
        no.store(false, Ordering::SeqCst);
        at(cx, |window, cx| { start_edit("trip", window, cx); finish_edit(true, window, cx); });
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "")]);
        // Thrown away, the idea reads as the server has it.
        no.store(true, Ordering::SeqCst);
        at(cx, |window, cx| { start_edit("trip", window, cx); write(Area::Edit, "Trip to Oslo", window, cx); finish_edit(true, window, cx); });
        at(cx, |window, cx| { start_edit("trip", window, cx); finish_edit(false, window, cx); });
        assert_eq!(ideas(cx), [is("Trip to Rome", "", "")]);
    }

    // H10
    #[gpui::test]
    fn the_editor_closes_only_when_the_save_was_accepted(cx: &mut TestAppContext) {
        let (f, no) = server();
        let cx = open(cx, &f);
        at(cx, |window, cx| {
            open_detail("trip", window, cx);
            d_act("edit", window, cx);
            write(Area::Detail, "A long trip", window, cx);
            d_act("save", window, cx);
        });
        let d = st(cx)["detail"].clone();
        assert_eq!((&d["editing"], &d["text"]), (&json!(true), &json!("A long trip")), "refused, it is as it was");
        assert_eq!(d["why"], "Could not save the idea: The disk is full");
        no.store(false, Ordering::SeqCst);
        at(cx, |window, cx| d_act("save", window, cx));
        let d = st(cx)["detail"].clone();
        assert_eq!((&d["editing"], &d["title"]), (&json!(false), &json!("A long trip")), "taken: the idea reads as it was saved");
        assert_eq!(ideas(cx), [is("A long trip", "", "")]);
    }

    // H10: the tag is drawn, and a press on it tries again.
    #[gpui::test]
    fn a_press_on_not_saved_tries_again(cx: &mut TestAppContext) {
        let (f, no) = server();
        let cx = open(cx, &f);
        let view = cx.update(|window, cx| { let s = crundi_shell::stores(cx); super::tab(&s, window, cx) });
        testkit::show(cx, view);
        at(cx, |window, cx| { start_edit("trip", window, cx); write(Area::Edit, "Trip to Rome", window, cx); finish_edit(true, window, cx); });
        // (It glides to its place first.)
        std::thread::sleep(crundi_theme::T::ENTER);
        let map = st(cx);
        assert_eq!(map["drawn"], json!(["trip"]));
        let b = map["nodes"][0]["tags"][0]["box"].clone();
        let n = |k: &str| b[k].as_f64().unwrap() as f32;
        let tag = gpui::point(gpui::px(n("x") + n("w") / 2.), gpui::px(n("y") + n("h") / 2.));
        assert_eq!(cx.update(|_, cx| super::hit_name(&super::of(cx, |d| d.tab.clone()).unwrap(), f32::from(tag.x), f32::from(tag.y), cx)), "retry:trip");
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
