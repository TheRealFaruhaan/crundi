//! A run opened from outside: which project and which screen come of it.

use super::*;
use crate::factories::{init, on_batch, run, testing};
use core::prelude::v1::test;
use crundi_core::live::Event;
use crundi_testkit::{window, Fake};
use std::sync::{Arc, Mutex};

/// A server with two projects and three runs, one of them deleted, and what it was asked for.
fn server() -> (Fake, Arc<Mutex<Vec<String>>>) {
    let asked: Arc<Mutex<Vec<String>>> = Arc::default();
    let log = asked.clone();
    let of = |id: &str, project: &str, chat: &str| { let mut r = testing::a_run(); r["id"] = json!(id); r["project"] = json!(project); r["managerChatId"] = json!(chat); r };
    let fake = Fake::start(move |path, _| {
        log.lock().unwrap().push(path.to_string());
        match path {
            "/api/factory-runs/get?id=r1" => json!({ "ok": true, "run": of("r1", "Demo", "c-1") }),
            "/api/factory-runs/get?id=r2" => json!({ "ok": true, "run": of("r2", "other", "c-2") }),
            "/api/factory-runs/get?id=broken" => json!({ "error": "The disk is full" }),
            "/api/factory-runs" => json!({ "ok": true, "runs": [of("r1", "Demo", "c-1"), of("r2", "other", "c-2")] }),
            p if p.starts_with("/api/factory-runs/get") => json!({ "ok": false, "error": "Run not found" }),
            _ => json!({ "ok": true }),
        }
    });
    (fake, asked)
}

fn on<'a>(cx: &'a mut TestAppContext, fake: &Fake) -> &'a mut VisualTestContext {
    let cx = window(cx, fake);
    cx.update(|_, cx| {
        init(cx);
        crundi_shell::stores(cx).projects.update(cx, |p, cx| { p.set_projects(vec![json!({ "alias": "demo", "name": "Demo" }), json!({ "alias": "Other", "name": "Other" })], cx); p.open = "demo".into(); });
    });
    cx
}

/// The open project, the tab and the run on it, and the toast.
fn at(cx: &mut VisualTestContext) -> (String, String, String) {
    cx.run_until_parked();
    cx.update(|_, cx| {
        let st = crundi_shell::stores(cx);
        (st.projects.read(cx).open.clone(), st.nav.read(cx).tab.clone(), run::page(cx).map(|p| p.read(cx).id.clone()).unwrap_or_default())
    })
}
fn is(p: &str, t: &str, r: &str) -> (String, String, String) { (p.into(), t.into(), r.into()) }
fn toast(cx: &mut VisualTestContext) -> String { cx.run_until_parked(); cx.update(|_, cx| w::toast_text(cx).to_string()) }

#[gpui::test]
fn a_run_opens_in_its_own_project(cx: &mut TestAppContext) {
    let (fake, asked) = server();
    let cx = on(cx, &fake);
    let from = at(cx).1;
    cx.update(|_, cx| open_run("r1", cx));
    assert_eq!(at(cx), is("demo", "factories", "r1"));
    // Another project's: that one first, however it is written.
    cx.update(|_, cx| open_run("r2", cx));
    assert_eq!(at(cx), is("Other", "factories", "r2"));
    // One that is known is not asked for first (its screen reads it).
    cx.update(|_, cx| { let st = crundi_shell::stores(cx); on_batch(&st, &[Event::State(json!({ "factoryRuns": [{ "id": "r9", "project": "demo" }] }))], cx); });
    asked.lock().unwrap().clear();
    cx.update(|_, cx| { open_run("r9", cx); assert_eq!(run::page(cx).unwrap().read(cx).id, "r9"); });
    assert_eq!(at(cx), is("demo", "factories", "r9"));
    assert_ne!(from, "factories");
}

#[gpui::test]
fn one_that_is_gone_says_so_and_goes_nowhere(cx: &mut TestAppContext) {
    let (fake, asked) = server();
    let cx = on(cx, &fake);
    let was = at(cx);
    cx.update(|_, cx| open_run("r-old", cx));
    assert_eq!((at(cx), toast(cx).as_str()), (was.clone(), "That factory run is not there any more"));
    cx.update(|_, cx| open_run("broken", cx));
    assert_eq!((at(cx), toast(cx).as_str()), (was.clone(), "Could not open the run: The disk is full"));
    // Not an id at all: nothing is asked.
    asked.lock().unwrap().clear();
    cx.update(|_, cx| { open_run("../r1", cx); open_run("", cx); });
    assert_eq!((at(cx), asked.lock().unwrap().len()), (was, 0));
}

#[gpui::test]
fn the_last_one_asked_for_is_the_one(cx: &mut TestAppContext) {
    let (fake, _) = server();
    let cx = on(cx, &fake);
    cx.update(|_, cx| { open_run("r2", cx); open_run("r1", cx); });
    assert_eq!(at(cx), is("demo", "factories", "r1"));
}

#[gpui::test]
fn never_for_a_collaborator_or_signed_out(cx: &mut TestAppContext) {
    let (fake, _) = server();
    let cx = on(cx, &fake);
    let was = at(cx);
    cx.update(|_, cx| crundi_shell::stores(cx).projects.update(cx, |p, _| p.role = "collaborator".into()));
    let link = |cx: &mut VisualTestContext| cx.update(|_, cx| crundi_shell::jump::open_link("/#factory-run=r1", cx));
    cx.update(|_, cx| open_run("r1", cx));
    assert_eq!((at(cx), link(cx)), (was.clone(), false));
    let other = std::rc::Rc::new(std::cell::Cell::new(false));
    let o = other.clone();
    cx.update(|_, cx| open_run_of_chat("c-1", move |_| o.set(true), cx));
    assert!(other.get() && at(cx) == was, "the chat as before");
    cx.update(|_, cx| { let st = crundi_shell::stores(cx); st.projects.update(cx, |p, _| p.role = "owner".into()); st.session.update(cx, |s, _| s.api = None); });
    cx.update(|_, cx| open_run("r1", cx));
    assert_eq!((at(cx), link(cx)), (was, false));
}

#[gpui::test]
fn a_directors_chat_leads_to_its_run(cx: &mut TestAppContext) {
    let (fake, _) = server();
    let cx = on(cx, &fake);
    let other = std::rc::Rc::new(std::cell::Cell::new(0));
    let go = |chat: &'static str, cx: &mut VisualTestContext| { let o = other.clone(); cx.update(|_, cx| open_run_of_chat(chat, move |_| o.set(o.get() + 1), cx)); at(cx) };
    assert_eq!((go("c-2", cx), other.get()), (is("Other", "factories", "r2"), 0));
    assert_eq!((go("c-1", cx), other.get()), (is("demo", "factories", "r1"), 0));
    // Not a run's: what it was before.
    assert_eq!((go("c-9", cx), other.get()), (is("demo", "factories", "r1"), 1));
}

#[gpui::test]
fn a_link_to_a_run_stays_in_the_client(cx: &mut TestAppContext) {
    let (fake, _) = server();
    let cx = on(cx, &fake);
    let link = |l: String, cx: &mut VisualTestContext| { let took = cx.update(|_, cx| crundi_shell::jump::open_link(&l, cx)); (took, at(cx).2) };
    assert_eq!(link(format!("{}/#factory-run=r2", fake.base), cx), (true, "r2".into()));
    assert_eq!(link("#factory-run=r1".into(), cx), (true, "r1".into()));
    // Another server's is the browser's, unless the run is known here (its other name).
    assert_eq!(link("https://crundi.example.com/#factory-run=r2".into(), cx), (false, "r1".into()));
    cx.update(|_, cx| { let st = crundi_shell::stores(cx); on_batch(&st, &[Event::State(json!({ "factoryRuns": [{ "id": "r2", "project": "other" }] }))], cx); });
    assert_eq!(link("https://crundi.example.com/#factory-run=r2".into(), cx), (true, "r2".into()));
    for l in ["https://example.com", "/chat/c-1", "#factory-run="] { assert!(!link(l.into(), cx).0, "{l}"); }
}
