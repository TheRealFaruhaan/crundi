//! The tab in a window, against a server of its own.

use super::{driver::{state, test_ui}, store::{self, Sched}};
use crate::mindmap::testkit;
use crundi_widgets as w;
use gpui::{Context, TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use core::prelude::v1::test;

fn board(path: &str) -> Value {
    if path.ends_with("demo") { json!({ "ok": true, "board": { "statuses": ["todo", "done"], "tasks": [{ "id": "t1", "title": "Ship it", "todos": [{ "id": "d1", "text": "Tests pass" }] }] } }) }
    else { json!({ "ok": true, "board": { "statuses": ["todo", "done"], "tasks": [] } }) }
}
fn listed() -> Value {
    json!({ "ok": true,
        "services": [{ "key": "demo:web", "name": "web", "alias": "demo" }, { "key": "other:api", "name": "api", "alias": "other" }],
        "schedules": [{
            "id": "s1", "name": "Nightly", "project": "demo", "enabled": true,
            "action": { "kind": "service", "serviceKey": "demo:old", "op": "start" },
            "when": { "mode": "recurring", "time": "09:00", "days": [1] },
            "conditions": [
                { "type": "kanban", "taskId": "gone", "todoId": "", "status": "review" },
                { "type": "kanban", "taskId": "t1", "todoId": "gone", "status": "pending" },
                { "type": "kanban", "taskId": "t1", "todoId": "d1", "status": "done" },
            ],
        }] })
}

/// A server with two projects' services, demo's board (one task, one
/// subtask), and a schedule that points at a service, a card and a subtask
/// that are gone. `other` answers first, where it has an answer.
fn server(other: impl Fn(&str, &Value) -> Option<Value> + Send + Sync + 'static) -> testkit::Fake {
    testkit::Fake::start(move |path, body| other(path, body).unwrap_or_else(|| match path {
        p if p.starts_with("/api/kanban") => board(p),
        "/api/schedules" if body["action"] == "add" => json!({ "ok": true, "schedule": { "id": "n1", "webhook": { "auth": "key", "key": "K1", "secret": "S1" } } }),
        "/api/schedules" if body["action"] == "rotateHook" => json!({ "ok": true, "schedule": { "webhook": { "key": "K2", "secret": "S2" } } }),
        p if p.starts_with("/api/schedules") => listed(),
        _ => json!({ "ok": true }),
    }))
}
fn plain() -> testkit::Fake { server(|_, _| None) }

/// Press without waiting for an answer.
fn now(cx: &mut VisualTestContext, name: &str, args: &[&str]) {
    let args: Vec<String> = args.iter().map(|x| x.to_string()).collect();
    cx.update(|window, cx| { let s = crundi_shell::stores(cx); assert!(test_ui(&s, &format!("schedule-{name}"), &args, window, cx).is_some(), "{name}"); });
}
fn act(cx: &mut VisualTestContext, name: &str, args: &[&str]) { now(cx, name, args); cx.run_until_parked(); }
fn all(cx: &mut VisualTestContext) -> Value { cx.update(|window, cx| { let s = crundi_shell::stores(cx); state(&s, window, cx) }) }
fn page(cx: &mut VisualTestContext) -> Value { all(cx)["dialog"].clone() }
fn on<R>(cx: &mut VisualTestContext, f: impl FnOnce(&mut Sched, &mut Context<Sched>) -> R) -> R { let r = cx.update(|_, cx| store::upd(cx, f).unwrap()); cx.run_until_parked(); r }
fn toast(cx: &mut VisualTestContext) -> String { cx.update(|_, cx| w::toast_text(cx)).to_string() }
/// The page goes from under its save (a sign-out does that; Back waits).
fn shut(cx: &mut VisualTestContext) { cx.update(store::close); }

/// The tab, drawn, with its list there.
fn tab<'a>(cx: &'a mut TestAppContext, f: &testkit::Fake) -> &'a mut VisualTestContext {
    let cx = testkit::window(cx, f);
    let view = cx.update(|window, cx| {
        crundi_shell::stores(cx).projects.update(cx, |p, cx| p.set_projects(vec![json!({ "alias": "other", "name": "Other" }), json!({ "alias": "demo", "name": "Demo" })], cx));
        let s = crundi_shell::stores(cx);
        super::tab(&s, window, cx)
    });
    testkit::show(cx, view);
    cx.run_until_parked();
    cx
}
/// The schedule's page, open and drawn.
fn edit<'a>(cx: &'a mut TestAppContext, f: &testkit::Fake) -> &'a mut VisualTestContext { let cx = tab(cx, f); act(cx, "act", &["edit", "s1"]); cx }

/// Everything of the draft that a list could change.
fn chosen(cx: &mut VisualTestContext) -> Value { let d = page(cx)["draft"].clone(); json!([d["project"], d["action"]["serviceKey"], d["conditions"]]) }
fn saved() -> Value { let s = &listed()["schedules"][0]; json!(["demo", "demo:old", s["conditions"]]) }
/// s1 made savable: a service that is there, a card and a subtask that are
/// (what is gone has a row of its own before them).
fn savable(cx: &mut VisualTestContext) { act(cx, "pick", &["service", "1"]); act(cx, "cond-pick", &["0", "task", "2"]); act(cx, "cond-pick", &["1", "todo", "2"]); }
/// The saves asked for.
fn saves(f: &testkit::Fake) -> Vec<Value> { f.posts("/api/schedules") }

// H11
#[gpui::test]
fn drawing_the_page_never_changes_the_draft(cx: &mut TestAppContext) {
    let f = plain();
    let cx = edit(cx, &f);
    assert_eq!(chosen(cx), saved());
    let d = page(cx);
    assert_eq!((&d["service"]["on"], &d["dirty"]), (&json!("No longer there"), &json!(false)));
    assert_eq!((&d["conds"][0]["card"]["on"], &d["conds"][0]["status"]["on"]), (&json!("No longer there"), &json!("review")));
    assert_eq!((&d["conds"][1]["todo"]["on"], &d["conds"][2]["todo"]["on"]), (&json!("No longer there"), &json!("Tests pass")));
    // Save asks for others, each under its own field, and sends nothing until they are picked.
    act(cx, "save", &[]);
    assert_eq!(page(cx)["errors"], json!({ "service": "This service is no longer there: pick another", "c0": "This card is no longer there: pick another", "c1": "This subtask is no longer there: pick another" }));
    act(cx, "pick", &["service", "1"]);
    act(cx, "cond-pick", &["0", "task", "2"]);
    assert_eq!(page(cx)["errors"], json!({ "c1": "This subtask is no longer there: pick another" }), "a change takes its reason away");
    act(cx, "save", &[]);
    assert!(saves(&f).is_empty());
    act(cx, "cond-pick", &["1", "todo", "2"]);
    act(cx, "save", &[]);
    let sent = saves(&f);
    assert_eq!((sent.len(), &sent[0]["schedule"]["action"]["serviceKey"]), (1, &json!("demo:web")));
    assert_eq!(sent[0]["schedule"]["conditions"][0], json!({ "type": "kanban", "taskId": "t1", "todoId": "", "status": "todo" }));
    // B11: another subtask waits for "done" (the web's), whatever was picked before.
    assert_eq!(sent[0]["schedule"]["conditions"][1], json!({ "type": "kanban", "taskId": "t1", "todoId": "d1", "status": "done" }));
    assert!(sent[0]["schedule"]["tz"].as_str().is_some_and(|z| !z.is_empty()), "the zone goes with every save");
    assert!(page(cx).is_null(), "saved: back to the list");
}

// H11
#[gpui::test]
fn a_board_that_did_not_load_says_so_and_changes_nothing(cx: &mut TestAppContext) {
    let f = server(|p, _| p.starts_with("/api/kanban").then(|| json!({ "error": "The disk is full" })));
    let cx = edit(cx, &f);
    assert_eq!(chosen(cx), saved());
    let d = page(cx);
    assert_eq!((&d["board"], &d["conds"][0]["card"]["on"]), (&json!("failed"), &json!("The board did not load")));
    act(cx, "cond-pick", &["1", "todo", "0"]);
    act(cx, "pick", &["service", "1"]);
    act(cx, "save", &[]);
    assert_eq!(saves(&f)[0]["schedule"]["conditions"], saved()[2], "what cannot be told is saved as it was");
}

// H11
#[gpui::test]
fn another_project_keeps_the_conditions(cx: &mut TestAppContext) {
    let f = plain();
    let cx = edit(cx, &f);
    act(cx, "pick", &["project", "0"]);
    assert_eq!(chosen(cx), json!(["other", "other:api", saved()[2]]));
    assert_eq!(page(cx)["conds"][2]["card"]["on"], "No longer there", "a card of the old project");
    act(cx, "pick", &["project", "1"]);
    assert_eq!(chosen(cx), json!(["demo", "demo:web", saved()[2]]));
}

// H11: what drawing used to put in is put in by the press that asks for it.
#[gpui::test]
fn a_new_one_starts_with_what_its_lists_show(cx: &mut TestAppContext) {
    let f = plain();
    let cx = tab(cx, &f);
    act(cx, "act", &["add"]);
    assert_eq!((page(cx)["title"].clone(), page(cx)["dirty"].clone()), (json!("New schedule"), json!(false)));
    act(cx, "pick", &["project", "1"]);
    act(cx, "seg", &["kind", "service"]);
    act(cx, "add-cond", &["kanban"]);
    act(cx, "cond-pick", &["0", "task", "1"]);
    act(cx, "cond-pick", &["0", "todo", "1"]);
    assert_eq!(chosen(cx), json!(["demo", "demo:web", [{ "type": "kanban", "taskId": "t1", "todoId": "d1", "status": "done" }]]));
    // B11: back to the whole card, the board's first status (not the subtask's "done").
    act(cx, "cond-pick", &["0", "todo", "0"]);
    assert_eq!(chosen(cx)[2][0], json!({ "type": "kanban", "taskId": "t1", "todoId": "", "status": "todo" }));
    act(cx, "cond-pick", &["0", "status", "1"]);
    act(cx, "cond-pick", &["0", "task", "0"]);
    assert_eq!(chosen(cx)[2][0], json!({ "type": "kanban", "taskId": "", "todoId": "", "status": "todo" }), "another card: the first status again");
}

// The numbers when a form opens: shown, and not put in.
#[gpui::test]
fn opening_puts_in_no_number(cx: &mut TestAppContext) {
    let f = server(|p, b| (p.starts_with("/api/schedules") && b.is_null()).then(|| { let mut l = listed(); l["schedules"][0]["conditions"] = json!([{ "type": "usage", "metric": "5h", "op": "below", "value": 40 }, { "type": "terminals", "op": "above" }]); l }));
    let cx = edit(cx, &f);
    let d = page(cx);
    assert_eq!((&d["conds"][0]["value"], &d["conds"][1]["value"], &d["dirty"]), (&json!("40"), &json!("1"), &json!(false)));
    assert_eq!(d["draft"]["conditions"][1], json!({ "type": "terminals", "op": "above" }));
    // The rows keep their own boxes when one before them goes.
    act(cx, "remove-cond", &["0"]);
    act(cx, "cond-value", &["0", "3"]);
    assert_eq!(page(cx)["draft"]["conditions"], json!([{ "type": "terminals", "op": "above", "value": 3 }]));
}

// A2: an answer is for the page it was asked from.
#[gpui::test]
fn a_late_save_closes_only_its_own_page(cx: &mut TestAppContext) {
    let f = plain();
    let cx = edit(cx, &f);
    savable(cx);
    now(cx, "save", &[]);
    shut(cx);
    act(cx, "act", &["add"]);
    let d = page(cx);
    assert_eq!((d["title"].as_str(), d["draft"]["id"].is_null()), (Some("New schedule"), true), "{d}");
    assert_eq!(saves(&f).len(), 1);
}

// A2: two quick presses make one; Back waits for the answer.
#[gpui::test]
fn a_second_press_on_save_is_refused(cx: &mut TestAppContext) {
    let f = plain();
    let cx = edit(cx, &f);
    savable(cx);
    now(cx, "save", &[]);
    now(cx, "save", &[]);
    now(cx, "close", &[]);
    assert_eq!(page(cx)["saving"], json!("Saving…"));
    cx.run_until_parked();
    assert_eq!(saves(&f).len(), 1);
}

// A2: words typed while it is on its way stay.
#[gpui::test]
fn what_is_typed_during_a_save_stays(cx: &mut TestAppContext) {
    let f = plain();
    let cx = edit(cx, &f);
    savable(cx);
    now(cx, "save", &[]);
    act(cx, "type", &["name", "Nightly, later"]);
    let d = page(cx);
    assert_eq!((d["name"].as_str(), d["saving"].is_null(), d["dirty"].as_bool()), (Some("Nightly, later"), true, Some(true)), "{d}");
    assert!(d["notice"].as_str().unwrap().contains("not saved yet"), "{d}");
    // Saved again: nothing more since, so it closes.
    act(cx, "save", &[]);
    assert!(page(cx).is_null());
    assert_eq!(saves(&f)[1]["schedule"]["name"], json!("Nightly, later"));
}

/// A new called one, ready to be saved.
fn hook(cx: &mut VisualTestContext) {
    act(cx, "act", &["add"]);
    act(cx, "type", &["name", "Hook"]);
    act(cx, "seg", &["whenmode", "webhook"]);
    act(cx, "type", &["prompt", "Look"]);
}

// A2: a new webhook's id and key go to it, not to the page open now.
#[gpui::test]
fn a_new_webhook_answer_does_not_adopt_another_draft(cx: &mut TestAppContext) {
    let f = plain();
    let cx = tab(cx, &f);
    hook(cx);
    now(cx, "save", &[]);
    shut(cx);
    act(cx, "act", &["edit", "s1"]);
    let d = page(cx)["draft"].clone();
    assert_eq!((d["id"].as_str(), d["webhook"]["key"].as_str().unwrap_or("")), (Some("s1"), ""), "{d}");
    shut(cx);
    // Its own: it stays open with its address.
    hook(cx);
    act(cx, "save", &[]);
    let d = page(cx);
    assert_eq!((d["id"].as_str(), d["notice"].as_str()), (Some("n1"), Some("Saved. Its address is below.")), "{d}");
    assert!(d["hookUrl"].as_str().unwrap().ends_with("/api/schedule-hook/n1?key=K1"), "{d}");
    assert!(!d["dirty"].as_bool().unwrap());
}

// A2: a new key for one schedule is not put in another; its own gets it.
#[gpui::test]
fn a_late_new_key_stays_with_its_schedule(cx: &mut TestAppContext) {
    let f = plain();
    let cx = edit(cx, &f);
    act(cx, "rotate", &[]);
    assert_eq!(all(cx)["ask"]["title"], "Make a new key?");
    now(cx, "ask-answer", &["true"]);
    shut(cx);
    act(cx, "act", &["add"]);
    assert_eq!(saves(&f).len(), 1, "the key was asked for");
    let d = page(cx)["draft"].clone();
    assert_eq!((d["id"].is_null(), d["webhook"]["key"].as_str().unwrap_or("")), (true, ""), "{d}");
    shut(cx);
    act(cx, "act", &["edit", "s1"]);
    act(cx, "rotate", &[]);
    act(cx, "ask-answer", &["true"]);
    assert_eq!((&page(cx)["draft"]["webhook"]["key"], &page(cx)["dirty"], &all(cx)["ask"]), (&json!("K2"), &json!(false), &Value::Null));
}

// SC14: the server's reason is on the page, with everything that was typed.
#[gpui::test]
fn a_refusal_keeps_what_was_typed(cx: &mut TestAppContext) {
    let f = server(|p, b| (p == "/api/schedules" && b["action"] == "add").then(|| json!({ "ok": false, "error": "The server’s disk is full" })));
    let cx = tab(cx, &f);
    hook(cx);
    act(cx, "save", &[]);
    let d = page(cx);
    assert_eq!((d["refused"].as_str(), d["name"].as_str(), d["dirty"].as_bool(), d["saving"].is_null()), (Some("The server’s disk is full"), Some("Hook"), Some(true), true), "{d}");
    // Leaving asks; staying keeps it.
    act(cx, "close", &[]);
    assert_eq!(all(cx)["ask"]["title"], "Leave this page?");
    act(cx, "ask-answer", &["false"]);
    assert_eq!(page(cx)["name"], "Hook");
    act(cx, "close", &[]);
    act(cx, "ask-answer", &["true"]);
    assert!(page(cx).is_null());
}

// A 202: the owner is asked, neither done nor refused.
#[gpui::test]
fn the_owner_may_have_to_approve(cx: &mut TestAppContext) {
    let f = server(|p, b| (p == "/api/schedules" && !b.is_null()).then(|| json!({ "ok": false, "pendingApproval": true })));
    let cx = tab(cx, &f);
    hook(cx);
    act(cx, "save", &[]);
    let d = page(cx);
    assert_eq!((d["notice"].as_str(), d["refused"].is_null(), d["dirty"].as_bool()), (Some("Sent to the owner to approve"), true, Some(false)), "{d}");
    act(cx, "close", &[]);
    act(cx, "act", &["enable", "s1"]);
    assert_eq!((toast(cx).as_str(), &all(cx)["items"][0]["enabled"]), ("Sent to the owner to approve", &json!(true)));
}

// SC12: "Start a new one" is made at Save.
#[gpui::test]
fn a_new_conversation_starts_at_save(cx: &mut TestAppContext) {
    let f = server(|p, b| (p == "/api/schedules" && b["action"] == "provisionChat").then(|| json!({ "ok": true, "sessionId": "a1b2c3d4" })));
    let cx = tab(cx, &f);
    hook(cx);
    act(cx, "seg", &["session", "resume"]);
    act(cx, "save", &[]);
    let of: Vec<Value> = saves(&f).iter().map(|b| b["action"].clone()).collect();
    assert_eq!(of, ["add", "provisionChat"]);
    assert_eq!((page(cx)["sessionId"].clone(), page(cx)["dirty"].clone(), toast(cx)), (json!("a1b2c3d4"), json!(false), "Conversation started".into()));
    act(cx, "provision", &[]);
    assert_eq!((page(cx)["fresh"].clone(), saves(&f).len()), (json!(true), 2), "nothing is asked for yet");
    act(cx, "save", &[]);
    assert_eq!(saves(&f).last().unwrap()["action"], "provisionChat");
}

// SC5: the switch turns at once, and back when the server says no.
#[gpui::test]
fn a_refused_switch_turns_back(cx: &mut TestAppContext) {
    let f = server(|p, b| (p == "/api/schedules" && b["action"] == "enable").then(|| json!({ "error": "Not now" })));
    let cx = tab(cx, &f);
    now(cx, "act", &["enable", "s1"]);
    now(cx, "act", &["enable", "s1"]);
    assert_eq!(all(cx)["items"][0]["enabled"], false);
    cx.run_until_parked();
    assert_eq!((&all(cx)["items"][0]["enabled"], toast(cx).as_str(), saves(&f).len()), (&json!(true), "Not now", 1));
}

// SC2, SC15: Delete is awaited; a page whose schedule went says so.
#[gpui::test]
fn deleted_here_and_elsewhere(cx: &mut TestAppContext) {
    use std::sync::{atomic::{AtomicU8, Ordering::SeqCst}, Arc};
    let how = Arc::new(AtomicU8::new(0));
    let h = how.clone();
    let f = server(move |p, b| match (h.load(SeqCst), p) {
        (0, "/api/schedules") if b["action"] == "delete" => Some(json!({ "error": "Locked" })),
        (2, p) if p.starts_with("/api/schedules") && b.is_null() => Some(json!({ "ok": true, "services": [], "schedules": [] })),
        _ => None,
    });
    let cx = edit(cx, &f);
    act(cx, "act", &["delete", "s1"]);
    assert_eq!(all(cx)["ask"]["title"], "Delete “Nightly”?");
    act(cx, "ask-answer", &["true"]);
    assert_eq!(all(cx)["ask"]["alert"], "Locked", "it stays, and says why");
    act(cx, "ask-answer", &["false"]);
    // Gone elsewhere, with changes on the page.
    act(cx, "type", &["name", "Mine"]);
    how.store(2, SeqCst);
    act(cx, "reload", &[]);
    assert_eq!((&page(cx)["lost"], &page(cx)["name"]), (&json!(true), &json!("Mine")));
    how.store(1, SeqCst);
    act(cx, "reload", &[]);
    assert_eq!(page(cx)["lost"], false);
    act(cx, "act", &["delete", "s1"]);
    act(cx, "ask-answer", &["true"]);
    assert!(page(cx).is_null() && all(cx)["ask"].is_null());
}

// SC1, SC3: no load takes away a list that is there; the same answer tells nobody.
#[gpui::test]
fn a_failed_load_leaves_the_list(cx: &mut TestAppContext) {
    use std::{cell::Cell, rc::Rc, sync::{atomic::{AtomicBool, Ordering::SeqCst}, Arc}};
    let bad = Arc::new(AtomicBool::new(true));
    let b = bad.clone();
    let f = server(move |p, _| (p.starts_with("/api/schedules") && b.load(SeqCst)).then(|| json!({ "error": "The disk is full" })));
    let cx = tab(cx, &f);
    assert_eq!((&all(cx)["state"], all(cx)["error"].as_str().unwrap().contains("The disk is full")), (&json!("error"), true));
    bad.store(false, SeqCst);
    act(cx, "reload", &[]);
    assert_eq!((&all(cx)["state"], &all(cx)["error"]), (&json!("ok"), &json!("")));
    let told = Rc::new(Cell::new(0));
    let n = told.clone();
    let _sub = cx.update(|_, cx| { let s = store::ensure(cx); cx.observe(&s, move |_, _| n.set(n.get() + 1)) });
    act(cx, "reload", &[]);
    assert_eq!(told.get(), 0, "an equal answer");
    bad.store(true, SeqCst);
    act(cx, "reload", &[]);
    assert_eq!((all(cx)["state"].clone(), all(cx)["items"].as_array().unwrap().len()), (json!("ok"), 1));
}

// SC1: the rows of the project left never stand under the next one's name.
#[gpui::test]
fn another_project_never_shows_the_old_rows(cx: &mut TestAppContext) {
    let f = plain();
    let cx = tab(cx, &f);
    on(cx, |s, cx| { s.set_project("demo", cx); s.load(cx); });
    assert_eq!(on(cx, |s, _| s.rows.as_ref().map(|r| r.len())), Some(1));
    let left = cx.update(|_, cx| store::upd(cx, |s, cx| { s.load(cx); s.set_project("other", cx); s.rows.is_none() }).unwrap());
    cx.run_until_parked();
    assert!(left && on(cx, |s, _| s.rows.is_none()), "nor by an answer that came late");
}

// SC1: an event changes the rows that differ, and the list keeps its place.
#[gpui::test]
fn an_event_keeps_the_place(cx: &mut TestAppContext) {
    use std::sync::{atomic::{AtomicUsize, Ordering::SeqCst}, Arc};
    let n = Arc::new(AtomicUsize::new(80));
    let m = n.clone();
    let f = server(move |p, b| (p.starts_with("/api/schedules") && b.is_null()).then(|| json!({ "ok": true, "services": [], "schedules": (0..m.load(SeqCst)).map(|i| json!({ "id": format!("s{i}"), "name": format!("Job {i}"), "project": "demo", "enabled": i % 2 == 0, "action": { "kind": "command", "command": "ls" }, "when": { "mode": "recurring", "time": "09:00", "days": [1] } })).collect::<Vec<_>>() })));
    let cx = tab(cx, &f);
    act(cx, "scroll", &["900"]);
    let top = on(cx, |s, _| s.list.logical_scroll_top().item_ix);
    assert!(top > 5, "{top}");
    n.store(81, SeqCst);
    act(cx, "reload", &[]);
    assert_eq!((on(cx, |s, _| s.list.logical_scroll_top().item_ix), all(cx)["items"].as_array().unwrap().len()), (top, 81));
}

// SC13: a refused press takes the keys to the first field that is wrong.
#[gpui::test]
fn the_keys_go_to_the_first_reason(cx: &mut TestAppContext) {
    let f = plain();
    let cx = edit(cx, &f);
    fn at(cx: &mut VisualTestContext, f: super::draft::Field) -> (bool, bool) {
        cx.update(|window, cx| { let p = store::get(cx).unwrap().read(cx).page.clone().unwrap(); let k = &p.read(cx).spots[&f].keys; (k.contains_focused(window, cx), k.is_focused(window)) })
    }
    use super::draft::Field::*;
    act(cx, "save", &[]);
    assert_eq!(at(cx, Cond(0)), (true, false), "the card's select, not the row");
    savable(cx);
    act(cx, "day", &["1"]);
    act(cx, "save", &[]);
    assert_eq!((at(cx, Days), page(cx)["errors"].clone()), ((true, false), json!({ "days": "Pick at least one day" })));
    act(cx, "type", &["name", " "]);
    act(cx, "save", &[]);
    assert_eq!(at(cx, Name), (true, false));
    // A row removed: "Add a condition" has them.
    act(cx, "remove-cond", &["2"]);
    assert!(cx.update(|window, cx| { let p = store::get(cx).unwrap().read(cx).page.clone().unwrap(); let k = &p.read(cx).add_keys; k.contains_focused(window, cx) && !k.is_focused(window) }));
}

// Ctrl+Enter saves, from a box and from outside of one; Esc is Back, and asks.
#[gpui::test]
fn the_pages_keys(cx: &mut TestAppContext) {
    let f = plain();
    let cx = tab(cx, &f);
    act(cx, "act", &["add"]);
    act(cx, "type", &["name", "Keys"]);
    cx.simulate_keystrokes("secondary-enter");
    cx.run_until_parked();
    assert_eq!(page(cx)["errors"], json!({ "prompt": "The agent needs a prompt" }), "from the name's box");
    // (The prompt has the keys now: Ctrl+Enter there is no new line.)
    act(cx, "type", &["prompt", "Look"]);
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    assert_eq!((&all(cx)["ask"]["title"], &page(cx)["name"]), (&json!("Leave this page?"), &json!("Keys")));
    act(cx, "ask-answer", &["false"]);
    act(cx, "day", &["1"]);
    act(cx, "remove-cond", &["9"]);
    act(cx, "add-cond", &["terminals"]);
    act(cx, "remove-cond", &["0"]);
    cx.simulate_keystrokes("secondary-enter");
    cx.run_until_parked();
    assert!(page(cx).is_null(), "from a button");
    let sent = saves(&f);
    assert_eq!((sent.len(), &sent[0]["schedule"]["action"]["prompt"]), (1, &json!("Look")));
    // Nothing changed: Esc goes back at once.
    act(cx, "act", &["edit", "s1"]);
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    assert!(page(cx).is_null() && all(cx)["ask"].is_null());
}
