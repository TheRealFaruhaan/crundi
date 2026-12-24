//! The screen, with no server: what an answer draws, and what stays as it is
//! when one does not come.

use super::super::store::{self, with};
use super::super::{act, publish, Screen, TabRoot};
use super::*;
use core::prelude::v1::test;
use gpui::{TestAppContext, VisualTestContext};
use std::{cell::RefCell, rc::Rc};

fn factory(id: &str, name: &str) -> Value { json!({ "id": id, "name": name, "runnable": true, "employeeCount": 3, "nodeCount": 5, "updatedAt": "2026-01-01T00:00:00Z", "departments": [], "crTemplate": [{ "id": "goal", "label": "Goal", "required": true, "hint": "Why" }] }) }
fn a_run(id: &str, line: &str) -> Value { json!({ "id": id, "factoryId": "f1", "factoryName": "Pair", "project": "demo", "status": "running", "task": "Do it", "createdAt": "2026-01-01T00:00:00Z", "usage": { "costUsd": 0.5 }, "view": { "runLine": line } }) }
fn answer(runs: Vec<Value>) -> Value { json!({ "factories": [factory("f1", "Pair"), factory("f2", "Solo")], "runs": runs, "triggers": [{ "id": "t1", "name": "Mondays", "project": "demo", "enabled": true, "kind": "schedule", "factoryId": "f1", "schedule": { "at": "09:00", "days": [1] } }] }) }

/// The tab in a window, with a first answer.
fn on_show(cx: &mut TestAppContext) -> &mut VisualTestContext {
    cx.update(gpui_component::init);
    cx.update(crundi_theme::init);
    cx.update(w::init);
    cx.update(|cx| with(cx, |f| f.cur_tab = "factories".into()));
    let (_, cx) = cx.add_window_view(|window, cx| TabRoot(Screen::new(false, window, cx)));
    cx.simulate_resize(gpui::size(gpui::px(1440.), gpui::px(900.)));
    cx.update(|_, cx| { put(&answer(vec![a_run("r1", ""), a_run("r2", "")]), cx); publish(cx); });
    cx.run_until_parked();
    cx
}

/// Which of the screen's rows told their views, by name.
fn told(cx: &mut VisualTestContext) -> Rc<RefCell<Vec<&'static str>>> {
    let out = Rc::new(RefCell::new(vec![]));
    cx.update(|_, cx| {
        let home = store::handles(cx).shown.home;
        let (r1, r2) = { let h = home.read(cx); (h.run_part("r1").unwrap().clone(), h.run_part("r2").unwrap().clone()) };
        for (n, p) in [("r1", r1), ("r2", r2)] { let o = out.clone(); cx.observe(&p, move |_, _| o.borrow_mut().push(n)).detach(); }
        let o = out.clone();
        cx.observe(&home, move |_, _| o.borrow_mut().push("home")).detach();
    });
    out
}

#[gpui::test]
fn a_run_that_goes_on_draws_its_row_alone(cx: &mut TestAppContext) {
    let cx = on_show(cx);
    let t = told(cx);
    // An equal answer: nobody.
    cx.update(|_, cx| { put(&answer(vec![a_run("r1", ""), a_run("r2", "")]), cx); publish(cx); });
    cx.run_until_parked();
    assert!(t.borrow().is_empty(), "{:?}", t.borrow());
    // One run asks for something: its row.
    let mut r1 = a_run("r1", "");
    r1["status"] = json!("paused");
    cx.update(|_, cx| { put(&answer(vec![r1.clone(), a_run("r2", "")]), cx); publish(cx); });
    cx.run_until_parked();
    assert_eq!(*t.borrow(), ["r1"]);
    // One more run: the list places it, the others are as they were.
    t.borrow_mut().clear();
    cx.update(|_, cx| { put(&answer(vec![a_run("r3", ""), r1, a_run("r2", "")]), cx); publish(cx); });
    cx.run_until_parked();
    assert_eq!(*t.borrow(), ["home"]);
}

#[gpui::test]
fn what_did_not_come_leaves_what_is_shown(cx: &mut TestAppContext) {
    let cx = on_show(cx);
    cx.update(|_, cx| { put(&json!({ "error": "HTTP 500" }), cx); publish(cx); });
    let mut out = json!({});
    cx.update(|_, cx| state(&mut out, cx));
    assert_eq!((arr(&out["library"], "factories").len(), arr(&out["runs"], "items").len(), s(&out["library"], "failed")), (2, 2, String::new()));
    // With nothing yet, why is told.
    cx.update(|_, cx| { store::handles(cx).lists.update(cx, |l, _| *l = Default::default()); put(&json!({ "error": "HTTP 500" }), cx); state(&mut out, cx) });
    assert_eq!((s(&out["library"], "failed"), s(&out["runs"], "failed")), ("HTTP 500".into(), "HTTP 500".into()));
}

#[gpui::test]
fn the_places_of_before_are_in_the_one_screen(cx: &mut TestAppContext) {
    let cx = on_show(cx);
    let view = |cx: &mut VisualTestContext| { let mut out = json!({}); cx.update(|_, cx| state(&mut out, cx)); s(&out, "view") };
    assert_eq!(view(cx), "library");
    cx.update(|_, cx| act("view", "runs", "", cx));
    assert_eq!(view(cx), "runs");
    cx.update(|_, cx| act("view", "cleanup", "", cx));
    assert_eq!(view(cx), "cleanup");
    cx.update(|_, cx| act("view", "library", "", cx));
    assert_eq!(view(cx), "library");
}

#[gpui::test]
fn the_first_is_chosen_and_a_closed_one_stays_closed(cx: &mut TestAppContext) {
    let cx = on_show(cx);
    let sel = |cx: &mut VisualTestContext| cx.update(|_, cx| with(cx, |f| f.tab.sel.clone()));
    assert_eq!(sel(cx), "f1");
    cx.update(|_, cx| act("pick", "f1", "", cx));
    assert_eq!(sel(cx), "");
    cx.update(|_, cx| { put(&answer(vec![]), cx); publish(cx); });
    assert_eq!(sel(cx), "");
    cx.update(|_, cx| act("pick", "f2", "", cx));
    assert_eq!(sel(cx), "f2");
}

#[gpui::test]
fn lists_are_compared_before_they_are_put_in(cx: &mut TestAppContext) {
    let lists = cx.update(|cx| store::handles(cx).lists);
    lists.update(cx, |l, _| {
        assert!(store::put_list(&mut l.factories, vec![]), "the first answer, though empty");
        assert!(!store::put_list(&mut l.factories, vec![]));
        assert!(store::put_list(&mut l.factories, vec![json!({ "id": "f1", "name": "Pair" })]));
        assert_eq!(l.factory("f1").unwrap()["name"], "Pair");
        // By project: one's answer leaves the other's.
        assert!(l.put_project("a", vec![json!({ "id": "r1" })], Some(vec![])));
        assert!(!l.put_project("a", vec![json!({ "id": "r1" })], Some(vec![])));
        assert!(l.put_project("b", vec![], Some(vec![json!({ "id": "t1" })])));
        assert_eq!((l.of("a").runs.len(), l.of("b").runs.len(), l.of("c").runs.len()), (1, 0, 0));
    });
    // An equal list stays the one it was: nothing made from it is made again.
    let mut have = store::Shared::from(vec![1, 2]);
    let was = have.clone();
    assert!(!have.put(vec![1, 2]) && std::ptr::eq(&*have, &*was));
}
