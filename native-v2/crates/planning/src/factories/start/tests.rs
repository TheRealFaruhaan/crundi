//! The start form, with no server: its drafts, its files, what it says.

use super::super::store::{self, prefs, Said};
use super::form::Say;
use super::*;
use core::prelude::v1::test;
use gpui::{TestAppContext, VisualTestContext};
use serde_json::json;

fn factory(id: &str, sections: Value) -> Value { json!({ "id": id, "name": id, "runnable": true, "departments": ["Shop"], "autoRecover": false, "crTemplate": sections }) }
fn lists() -> Value {
    let goal = json!({ "id": "goal", "label": "Goal", "required": true, "hint": "Why" });
    json!({ "factories": [factory("f1", json!([goal, { "id": "done", "label": "Done when", "list": true, "hint": "Checks" }])), factory("f2", json!([goal])), { "id": "f3", "name": "f3", "runnable": false, "errorCount": 2 }], "runs": [], "triggers": [] })
}

/// The form in a window, its factories there, the project free.
fn shown(cx: &mut TestAppContext) -> (Entity<Form>, &mut VisualTestContext) {
    cx.update(gpui_component::init);
    cx.update(crundi_theme::init);
    cx.update(w::init);
    cx.update(|cx| super::super::list::put(&lists(), cx));
    let form = cx.update(column);
    let f = form.clone();
    struct Room(Entity<Form>);
    impl Render for Room { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().child(self.0.clone()) } }
    let (_, cx) = cx.add_window_view(|_, _| Room(f));
    cx.simulate_resize(size(px(400.), px(1600.)));
    form.update(cx, |f, cx| { f.pre = Some(json!({ "ok": true, "branch": "dev" })); cx.notify(); });
    cx.run_until_parked();
    (form, cx)
}
fn props(f: &Entity<Form>, cx: &mut VisualTestContext) -> Value { cx.update(|_, cx| f.read(cx).props(cx)) }
fn put(f: &Entity<Form>, k: &str, v: &str, cx: &mut VisualTestContext) { f.update(cx, |f, cx| f.put(k, v, cx)); cx.run_until_parked(); }

#[gpui::test]
fn a_draft_is_kept_for_each_factory(cx: &mut TestAppContext) {
    let (f, cx) = shown(cx);
    assert_eq!(props(&f, cx)["factoryId"], "f1");
    put(&f, "title", "Fix the map", cx);
    put(&f, "sec:goal", "People get lost", cx);
    put(&f, "sec:done", "It opens", cx);
    cx.executor().advance_clock(std::time::Duration::from_millis(300));
    cx.run_until_parked();
    let kept: Value = serde_json::from_str(&prefs::get("crundi.factoryCr.f1")).unwrap();
    assert_eq!((kept["title"].as_str(), kept["sections"]["done"].as_str()), (Some("Fix the map"), Some("It opens")));
    // Another factory with no draft of its own: what matches comes along.
    f.update(cx, |f, cx| f.pick_factory("f2", cx));
    cx.run_until_parked();
    let p = props(&f, cx);
    assert_eq!((p["title"].as_str(), p["sections"].as_array().unwrap().len(), p["sections"][0]["value"].as_str()), (Some("Fix the map"), 1, Some("People get lost")));
    put(&f, "title", "Another", cx);
    // Back: its own draft.
    f.update(cx, |f, cx| f.pick_factory("f1", cx));
    cx.run_until_parked();
    let p = props(&f, cx);
    assert_eq!((p["title"].as_str(), p["sections"][1]["value"].as_str()), (Some("Fix the map"), Some("It opens")));
    // One that is not ready is not chosen.
    f.update(cx, |f, cx| f.pick_factory("f3", cx));
    assert_eq!(props(&f, cx)["factoryId"], "f1");
}

#[gpui::test]
fn what_was_typed_stays_when_it_is_refused(cx: &mut TestAppContext) {
    let (f, cx) = shown(cx);
    put(&f, "title", "Fix the map", cx);
    // A required section is asked for, by its field.
    f.update(cx, |f, cx| f.start(false, cx));
    let p = props(&f, cx);
    assert_eq!((p["sections"][0]["bad"].as_bool(), p["busy"].as_bool()), (Some(true), Some(false)));
    put(&f, "sec:goal", "People get lost", cx);
    assert_eq!(props(&f, cx)["sections"][0]["bad"], false);
    let answered = |f: &Entity<Form>, r: Said, cx: &mut VisualTestContext| { let done = f.update(cx, |f, cx| f.answered(r, cx)); cx.run_until_parked(); (done.is_some(), props(f, cx)) };
    let (done, p) = answered(&f, Said::No("".into(), json!({ "missingSkills": ["house-style"] })), cx);
    assert!(!done && p["info"][1]["kind"] == "anyway" && p["title"] == "Fix the map" && p["goEnabled"] == true, "{p}");
    let (done, p) = answered(&f, Said::Sent, cx);
    assert!(!done && p["info"][0]["text"] == store::SENT && p["sections"][0]["value"] == "People get lost", "{p}");
    let (_, p) = answered(&f, Said::No("Too long".into(), json!({ "field": "title" })), cx);
    assert!(p["titleBad"] == true && p["title"] == "Fix the map", "{p}");
    // Started: the draft goes, the factory stays.
    let (done, p) = answered(&f, Said::Ok(json!({ "ok": true, "run": { "id": "r1" } })), cx);
    assert!(done && p["title"] == "" && p["sections"][0]["value"] == "" && p["factoryId"] == "f1", "{p}");
    assert_eq!(prefs::get("crundi.factoryCr.f1"), "");
}

#[gpui::test]
fn each_file_says_why_it_was_not_taken(cx: &mut TestAppContext) {
    let (f, cx) = shown(cx);
    let dir = std::env::temp_dir().join(format!("crundi-start-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let paths: Vec<_> = (0..11).map(|i| { let p = dir.join(format!("a{i}.png")); std::fs::write(&p, "x").unwrap(); p }).collect();
    let big = dir.join("big.zip");
    std::fs::File::create(&big).unwrap().set_len(form::MAX_BYTES + 1).unwrap();
    f.update(cx, |f, cx| f.add(vec![big, paths[0].clone(), paths[0].clone()], cx));
    let p = props(&f, cx);
    assert_eq!((p["files"].clone(), p["refused"].clone()), (json!(["a0.png"]), json!(["big.zip is over 25 MB"])));
    f.update(cx, |f, cx| f.add(paths.clone(), cx));
    let p = props(&f, cx);
    assert_eq!((p["files"].as_array().unwrap().len(), p["refused"].clone()), (10, json!(["a10.png: up to 10 attachments"])));
    // They are in the draft, those that are still there.
    std::fs::remove_file(&paths[1]).unwrap();
    f.update(cx, |f, cx| f.pick_factory("f2", cx));
    f.update(cx, |f, cx| f.pick_factory("f1", cx));
    assert_eq!(props(&f, cx)["files"].as_array().unwrap().len(), 9);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[gpui::test]
fn a_run_that_is_going_is_offered(cx: &mut TestAppContext) {
    let (f, cx) = shown(cx);
    assert_eq!(props(&f, cx)["goEnabled"], true);
    f.update(cx, |f, _| f.pre = Some(json!({ "ok": true, "branch": "dev", "active": { "id": "r7", "status": "running", "factoryName": "Pair" } })));
    let p = props(&f, cx);
    assert!(p["goEnabled"] == false && p["info"][1]["kind"] == "open" && p["info"][1]["id"] == "r7", "{p}");
    assert!(matches!(f.read_with(cx, |f, _| f.info())[..], [Say::Going(..)]));
}

#[gpui::test]
fn a_title_ends_at_120(cx: &mut TestAppContext) {
    let (f, cx) = shown(cx);
    put(&f, "title", &"x".repeat(200), cx);
    assert_eq!(props(&f, cx)["title"].as_str().unwrap().len(), form::TITLE_MAX);
}
