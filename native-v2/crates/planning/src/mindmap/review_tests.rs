//! The review's findings on the Mind map (A8, A9, B6 to B9): each test fails
//! on the code before the fix. Their own small server (testkit's answers one
//! request at a time and keeps no map of its own).

use super::{delete_words, detail_of, front, init, load, on_signed_in, on_signed_out, set_area, state};
use crundi_core::api::{Api, Tokens};
use crundi_widgets as w;
use gpui::{div, App, Context, IntoElement, ParentElement as _, Render, Styled as _, TestAppContext, VisualTestContext, Window};
use serde_json::{json, Value};
use std::{
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    sync::{Arc, Mutex},
};

/// The server's map and how it answers.
#[derive(Default)]
pub(super) struct Map { pub(super) nodes: Vec<Value>, pub(super) refuse: bool, fail_get: bool, pub(super) posts: Vec<Value>, seq: usize }

pub(super) struct Srv { base: String, pub(super) m: Arc<Mutex<Map>> }

impl Srv {
    /// A map with one idea, Trip.
    pub(super) fn start() -> Srv {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        let m = Arc::new(Mutex::new(Map { nodes: vec![json!({ "id": "trip", "text": "Trip", "parentId": null, "notes": [] })], ..Default::default() }));
        let m2 = m.clone();
        std::thread::spawn(move || for c in l.incoming() {
            let Ok(c) = c else { return };
            let mut r = BufReader::new(c);
            let mut line = String::new();
            if r.read_line(&mut line).is_err() || line.is_empty() { continue; }
            let mut words = line.split_whitespace().map(str::to_string);
            let (method, path) = (words.next().unwrap_or_default(), words.next().unwrap_or_default());
            let mut len = 0;
            loop {
                let mut h = String::new();
                if r.read_line(&mut h).is_err() || h.trim().is_empty() { break; }
                if let Some((k, v)) = h.split_once(':') { if k.eq_ignore_ascii_case("content-length") { len = v.trim().parse().unwrap_or(0); } }
            }
            let mut body = vec![0; len];
            let _ = r.read_exact(&mut body);
            let body: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            let a = answer(&mut m2.lock().unwrap(), &method, &path, &body);
            let code = if a.get("error").is_some() { "400 Bad Request" } else { "200 OK" };
            let a = a.to_string();
            let _ = write!(r.get_mut(), "HTTP/1.1 {code}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{a}", a.len());
        });
        Srv { base, m }
    }
    pub(super) fn set(&self, f: impl FnOnce(&mut Map)) { f(&mut self.m.lock().unwrap()); }
    pub(super) fn texts(&self) -> Vec<String> { self.m.lock().unwrap().nodes.iter().map(|n| n["text"].as_str().unwrap_or("").to_string()).collect() }
    /// The words of every updateNode, in turn.
    fn updates(&self) -> Vec<String> {
        self.m.lock().unwrap().posts.iter().filter(|b| b["action"] == "updateNode").map(|b| b["text"].as_str().unwrap_or("").to_string()).collect()
    }
}

fn answer(m: &mut Map, method: &str, path: &str, body: &Value) -> Value {
    if method != "POST" {
        if path.starts_with("/api/kanban") { return json!({ "ok": true, "board": { "tasks": [{ "id": "k1", "title": "Winter lines", "status": "in_progress", "todos": [{ "id": "t1", "text": "Berth 7" }] }] } }); }
        if path != "/api/mindmap" { return json!({ "ok": true, "items": [] }); }
        return if m.fail_get { json!({ "ok": false, "error": "The server is restarting" }) } else { json!({ "ok": true, "mindmap": { "nodes": m.nodes } }) };
    }
    m.posts.push(body.clone());
    if m.refuse { return json!({ "ok": false, "error": "The disk is full" }); }
    match body["action"].as_str() {
        Some("addNode") => {
            m.seq += 1;
            let n = json!({ "id": format!("n{}", m.seq), "text": body["text"], "parentId": body["parentId"], "notes": [] });
            m.nodes.push(n.clone());
            json!({ "ok": true, "node": n })
        }
        Some("updateNode") => {
            if let Some(n) = m.nodes.iter_mut().find(|n| n["id"] == body["id"]) { n["text"] = body["text"].clone(); }
            json!({ "ok": true })
        }
        Some("moveNode") => {
            let Some(i) = m.nodes.iter().position(|n| n["id"] == body["id"]) else { return json!({ "ok": false, "error": "Node not found" }) };
            let mut n = m.nodes.remove(i);
            n["parentId"] = body["parentId"].clone();
            let at = body["index"].as_u64().and_then(|k| m.nodes.iter().enumerate().filter(|(_, x)| x["parentId"] == body["parentId"]).nth(k as usize).map(|(i, _)| i)).unwrap_or(m.nodes.len());
            m.nodes.insert(at, n);
            json!({ "ok": true })
        }
        Some("deleteNode") => {
            let mut gone = vec![body["id"].clone()];
            while let Some(more) = m.nodes.iter().find(|n| gone.contains(&n["parentId"]) && !gone.contains(&n["id"])).map(|n| n["id"].clone()) { gone.push(more); }
            m.nodes.retain(|n| !gone.contains(&n["id"]));
            json!({ "ok": true })
        }
        _ => json!({ "ok": true }),
    }
}

pub(super) struct Shown(pub(super) Option<gpui::AnyView>);
impl Render for Shown {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().children(self.0.clone()) }
}

fn sign_in(srv: &Srv, who: &str, cx: &mut App) {
    let s = crundi_shell::stores(cx);
    let tokens = Tokens::from_answer(&json!({ "token": "t", "refreshToken": "r" })).unwrap();
    let api = Api::new(&srv.base, tokens, |_| {});
    let who = who.to_string();
    s.session.update(cx, |x, _| { x.api = Some(api); x.who = format!("collab:{who}"); x.username = who; });
}

/// The map, signed in to `srv` as "ann", loaded.
pub(super) fn open<'a>(cx: &'a mut TestAppContext, srv: &Srv) -> &'a mut VisualTestContext {
    cx.update(|cx| {
        gpui_component::init(cx);
        crundi_theme::init(cx);
        crundi_widgets::init(cx);
        crundi_shell::init(cx);
        sign_in(srv, "ann", cx);
    });
    let cx = cx.add_window_view(|_, _| Shown(None)).1;
    cx.update(|window, cx| { init(cx); crundi_shell::stores(cx).nav.update(cx, |n, cx| n.show_tab("mindmap", cx)); front(window, cx); let s = crundi_shell::stores(cx); on_signed_in(&s, cx); load(cx); });
    cx.run_until_parked();
    cx
}
pub(super) fn at(cx: &mut VisualTestContext, f: impl FnOnce(&mut Window, &mut App)) { cx.update(f); cx.run_until_parked(); }
pub(super) fn st(cx: &mut VisualTestContext) -> Value { cx.update(|window, cx| { let s = crundi_shell::stores(cx); state(&s, window, cx) }) }
pub(super) fn ask(cx: &mut VisualTestContext) -> Value { cx.update(|_, cx| w::ask_props(cx)) }
/// The ideas on the map: their words, their parent's words, and why they are not saved.
fn ideas(cx: &mut VisualTestContext) -> Vec<(String, String, String)> {
    let nodes: Vec<Value> = st(cx)["nodes"].as_array().unwrap().iter().filter(|n| n["kind"] == "node").cloned().collect();
    let words = |id: &Value| nodes.iter().find(|n| n["id"] == *id).and_then(|n| n["text"].as_str()).unwrap_or("").to_string();
    let mut v: Vec<_> = nodes.iter().map(|n| (words(&n["id"]), words(&n["parent"]), n["unsaved"].as_str().unwrap_or("").to_string())).collect();
    v.sort();
    v
}
fn is(a: &str, b: &str, c: &str) -> (String, String, String) { (a.into(), b.into(), c.into()) }
/// What is done on the place on show (the tab's).
macro_rules! here { ($($name:ident($($a:ident: $t:ty),*);)*) => { $(pub(super) fn $name($($a: $t,)* window: &mut Window, cx: &mut App) { let at = front(window, cx); super::$name(&at, $($a,)* window, cx); })* } }
here! { start_draft(parent: Option<String>, after: Option<String>); draft_commit(mode: &str); end_draft(); start_edit(id: &str); finish_edit(save: bool); open_detail(id: &str); d_act(a: &str); select(id: &str, follow: bool); delete_key(); open_move(id: &str); open_link(id: &str); }
/// The boxes words are typed in.
#[derive(Clone, Copy)]
pub(super) enum Area { Draft, Edit, Detail }
pub(super) fn write(area: Area, text: &str, window: &mut Window, cx: &mut App) {
    let at = front(window, cx);
    let e = match area { Area::Draft => at.read(cx).ui.draft.clone(), Area::Edit => at.read(cx).ui.edit.clone(), Area::Detail => detail_of(&at, cx).and_then(|d| d.read(cx).boxes()).unwrap().0 };
    set_area(&e, text, window, cx);
}
/// A new idea under Trip, typed and committed.
fn add_under_trip(text: &'static str, cx: &mut VisualTestContext) {
    at(cx, move |window, cx| {
        start_draft(Some("trip".into()), None, window, cx);
        write(Area::Draft, text, window, cx);
        draft_commit("next", window, cx);
        end_draft(window, cx);
    });
}

// A9: a refused deletion by the Delete key loses nothing.
#[gpui::test]
fn a_refused_delete_puts_back_the_unsaved_ideas_under_it(cx: &mut TestAppContext) {
    let srv = Srv::start();
    srv.set(|m| m.refuse = true);
    let cx = open(cx, &srv);
    add_under_trip("Flights", cx);
    let kept = vec![is("Flights", "Trip", "The disk is full"), is("Trip", "", "")];
    assert_eq!(ideas(cx), kept);
    let del = |cx: &mut VisualTestContext| at(cx, |window, cx| { select("trip", false, window, cx); delete_key(window, cx); delete_key(window, cx); });
    del(cx);
    assert_eq!(srv.m.lock().unwrap().posts.last().map(|b| b["action"].clone()), Some(json!("deleteNode")));
    assert_eq!(ideas(cx), kept, "refused: Trip is back with the load, Flights where it was");
    // Accepted, both go.
    srv.set(|m| m.refuse = false);
    del(cx);
    assert_eq!(ideas(cx), vec![]);
    assert!(srv.texts().is_empty());
}

// B6: a refresh that fails leaves the map, and the box being typed in, as they are.
#[gpui::test]
fn a_failed_refresh_keeps_the_new_idea_box(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = open(cx, &srv);
    at(cx, |window, cx| { start_draft(Some("trip".into()), None, window, cx); write(Area::Draft, "Half typ", window, cx); });
    srv.set(|m| m.fail_get = true);
    at(cx, |_, cx| load(cx));
    let m = st(cx);
    assert_eq!((&m["state"], &m["draft"]["text"]), (&json!("map"), &json!("Half typ")), "{m}");
    assert_eq!(ideas(cx), vec![is("Trip", "", "")]);
}

// B7: what the server did not take stays with the person over a sign-in
// that ended, and goes when he is signed in again; not to someone else.
#[gpui::test]
fn refused_words_are_kept_over_a_sign_in(cx: &mut TestAppContext) {
    let srv = Srv::start();
    srv.set(|m| m.refuse = true);
    let cx = open(cx, &srv);
    add_under_trip("Flights", cx);
    at(cx, |window, cx| { start_edit("trip", window, cx); write(Area::Edit, "Trip to Rome", window, cx); finish_edit(true, window, cx); });
    assert_eq!(ideas(cx), vec![is("Flights", "Trip to Rome", "The disk is full"), is("Trip to Rome", "", "The disk is full")]);
    let out = |cx: &mut VisualTestContext| at(cx, |_, cx| {
        let s = crundi_shell::stores(cx);
        s.session.update(cx, |x, _| x.api = None);
        on_signed_out(&s, cx);
    });
    let back = |who: &'static str, srv: &Srv, cx: &mut VisualTestContext| at(cx, |_, cx| { sign_in(srv, who, cx); let s = crundi_shell::stores(cx); on_signed_in(&s, cx); load(cx); });
    out(cx);
    srv.set(|m| m.refuse = false);
    // Someone else: the map as the server has it, and nothing of Ann's is sent.
    back("bob", &srv, cx);
    assert_eq!(ideas(cx), vec![is("Trip", "", "")]);
    assert_eq!(srv.texts(), ["Trip"]);
    out(cx);
    back("ann", &srv, cx);
    assert_eq!(ideas(cx), vec![is("Flights", "Trip to Rome", ""), is("Trip to Rome", "", "")]);
    assert_eq!(srv.texts(), ["Trip to Rome", "Flights"]);
}

// B8: one save at a time per idea; words typed meanwhile wait, the newest only.
#[gpui::test]
fn quick_edits_of_one_idea_go_one_after_another(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = open(cx, &srv);
    at(cx, |window, cx| for t in ["One", "Two", "Three"] {
        start_edit("trip", window, cx);
        write(Area::Edit, t, window, cx);
        finish_edit(true, window, cx);
    });
    assert_eq!(srv.updates(), ["One", "Three"], "Two waited, and Three took its place");
    assert_eq!(srv.texts(), ["Three"]);
    assert_eq!(ideas(cx), vec![is("Three", "", "")]);
}

// B9: the delete question in the web's words.
#[gpui::test]
fn the_delete_question_counts_what_goes(cx: &mut TestAppContext) {
    assert_eq!(delete_words(0), "Delete this idea?");
    assert_eq!(delete_words(1), "Delete this idea and the 1 idea under it?");
    assert_eq!(delete_words(3), "Delete this idea and the 3 ideas under it?");
    let srv = Srv::start();
    let cx = open(cx, &srv);
    add_under_trip("Flights", cx);
    at(cx, |window, cx| { open_detail("trip", window, cx); d_act("delete", window, cx); });
    let a = ask(cx);
    assert_eq!((&a["title"], &a["intro"], &a["ok"], &a["danger"]), (&json!("Delete idea"), &json!("Delete this idea and the 1 idea under it?"), &json!("Delete"), &json!(true)), "{a}");
    // Refused: the question stays, and says why. Accepted: it goes, and the details with their idea.
    srv.set(|m| m.refuse = true);
    at(cx, |window, cx| { assert!(w::ask_answer(true, None, window, cx)); });
    assert!(ask(cx).to_string().contains("The disk is full"), "{}", ask(cx));
    assert_eq!(ideas(cx).len(), 2);
    srv.set(|m| m.refuse = false);
    at(cx, |window, cx| { assert!(w::ask_answer(true, None, window, cx)); });
    assert!(ask(cx).is_null() && st(cx)["detail"].is_null());
    assert_eq!((ideas(cx), srv.texts()), (vec![], vec![]));
}

// A8: the details' editor does not throw away what is typed without asking.
#[gpui::test]
fn the_details_ask_before_dropping_what_is_typed(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = open(cx, &srv);
    let edit = |text: &'static str, cx: &mut VisualTestContext| at(cx, move |window, cx| { open_detail("trip", window, cx); d_act("edit", window, cx); write(Area::Detail, text, window, cx); });
    let detail = |cx: &mut VisualTestContext| st(cx)["detail"].clone();
    // Nothing typed: closed.
    edit("Trip", cx);
    at(cx, |window, cx| d_act("close", window, cx));
    assert!(detail(cx).is_null() && ask(cx).is_null());
    // Typed: it asks; Stay keeps it all.
    edit("Trip to Rome", cx);
    at(cx, |window, cx| d_act("close", window, cx));
    let a = ask(cx);
    assert_eq!((&a["title"], &a["intro"], &a["ok"], &a["cancel"]), (&json!("Leave this page?"), &json!("What you changed here is not saved."), &json!("Leave"), &json!("Stay")), "{a}");
    at(cx, |window, cx| { assert!(w::ask_answer(false, None, window, cx)); });
    assert_eq!((&detail(cx)["editing"], &detail(cx)["text"]), (&json!(true), &json!("Trip to Rome")));
    // Leave closes.
    at(cx, |window, cx| d_act("close", window, cx));
    at(cx, |window, cx| { assert!(w::ask_answer(true, None, window, cx)); });
    assert!(detail(cx).is_null());
    assert_eq!(srv.updates(), Vec::<String>::new(), "nothing was saved");
    // Cancel: back to the idea as it is.
    edit("Trip to Oslo", cx);
    at(cx, |window, cx| d_act("cancel", window, cx));
    assert_eq!((&detail(cx)["editing"], &detail(cx)["title"]), (&json!(false), &json!("Trip")));
}

/// H10: the idea a new one was being typed under is deleted elsewhere; the
/// words stay, in a box at the top, and go in from there.
#[gpui::test]
fn a_new_idea_under_one_deleted_elsewhere_keeps_its_words(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = open(cx, &srv);
    at(cx, |window, cx| { start_draft(Some("trip".into()), None, window, cx); write(Area::Draft, "Visa", window, cx); });
    srv.set(|m| m.nodes.clear());
    at(cx, |_, cx| load(cx));
    let d = st(cx)["draft"].clone();
    assert!(d.is_object() && d["parent"].is_null(), "the box stays, at the top: {d}");
    at(cx, |window, cx| draft_commit("next", window, cx));
    assert_eq!(srv.texts(), ["Visa"]);
}

/// The same for an idea whose words were being changed: the new words
/// become an idea of their own; an edit with nothing changed just goes.
#[gpui::test]
fn an_edit_of_an_idea_deleted_elsewhere_keeps_its_words(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = open(cx, &srv);
    at(cx, |window, cx| { start_edit("trip", window, cx); write(Area::Edit, "Trip to Rome", window, cx); });
    srv.set(|m| m.nodes.clear());
    at(cx, |_, cx| load(cx));
    assert!(st(cx)["draft"].is_object(), "a box with the words");
    at(cx, |window, cx| draft_commit("next", window, cx));
    assert_eq!(srv.texts(), ["Trip to Rome"]);
    // Nothing typed: nothing made.
    srv.set(|m| m.nodes = vec![json!({ "id": "x", "text": "X", "parentId": null, "notes": [] })]);
    at(cx, |_, cx| load(cx));
    at(cx, |window, cx| start_edit("x", window, cx));
    srv.set(|m| m.nodes.clear());
    at(cx, |_, cx| load(cx));
    assert!(st(cx)["draft"].is_null());
}
