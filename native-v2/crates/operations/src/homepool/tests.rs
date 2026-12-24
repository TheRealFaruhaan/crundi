//! The tab against a small server of its own: what the driver does, what the
//! server was asked, and what is on show afterwards.

use super::{editor, on_signed_out, on_tab, props, set_node_host, store, test_ui, testkit, this_pc, view};
use core::prelude::v1::test;
use crundi_widgets as w;
use gpui::{TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc};

const PATH: &str = "/api/homepool";

/// Homepool as the server tells it: a browsing key with its lists, one of a
/// program, and a chat's request.
fn overview() -> Value {
    json!({
        "ok": true,
        "networks": [{ "id": "server", "name": "Server" }, { "id": "home", "name": "Home", "live": 1 }],
        "nodes": [{ "id": "n1", "name": "Desk", "network": "home", "up": true, "slots": 1 }],
        "keys": [
            { "id": "b1", "name": "PC browser", "kind": "browser", "networks": ["home"], "slots": 8, "browserChats": ["c1"], "browserProjects": ["demo"] },
            { "id": "s1", "name": "scraper", "kind": "software", "networks": ["server"], "slots": 4, "dailyCapMb": 0.5, "expiresAt": 1893553445678i64 }
        ],
        "requests": [{ "id": "r1", "kind": "software", "name": "bot", "status": "pending", "chatId": "abcdef123456", "networks": ["home"] }],
    })
}
/// `overview`, and what is made has its secret.
fn fake() -> testkit::Fake {
    testkit::Fake::start(|_, b| match b["action"].as_str() {
        Some("key-add") => json!({ "ok": true, "key": { "id": "k9", "name": "bot" }, "secret": "s3cret", "overview": overview() }),
        Some("self-node") => json!({ "ok": true, "node": { "id": "n1", "key": "node-key" }, "overview": overview() }),
        Some("network-add") => json!({ "ok": false, "error": "There is one with that name" }),
        Some("node-add") => json!({ "ok": true, "node": { "name": b["name"], "code": "hp1:abc", "server": "" } }),
        _ => overview(),
    })
}

/// The tab, open and loaded.
fn open<'a>(cx: &'a mut TestAppContext, f: &testkit::Fake) -> &'a mut VisualTestContext {
    let cx = testkit::window(cx, f);
    let v = cx.update(|window, cx| view("homepool", window, cx).unwrap());
    testkit::show(cx, v);
    cx.update(|_, cx| on_tab("homepool", cx));
    cx.run_until_parked();
    cx
}
fn act(cx: &mut VisualTestContext, name: &str, args: &[&str]) -> Value {
    let args: Vec<String> = args.iter().map(|s| s.to_string()).collect();
    let r = cx.update(|window, cx| test_ui(&format!("homepool-{name}"), &args, window, cx)).unwrap_or(Value::Null);
    cx.run_until_parked();
    r
}
fn now(cx: &mut VisualTestContext) -> Value { cx.update(|window, cx| props(window, cx)) }
fn sent(f: &testkit::Fake, action: &str) -> Vec<Value> { f.posts(PATH).into_iter().filter(|b| b["action"] == action).collect() }
/// Changes to a key, in order.
fn changes(f: &testkit::Fake) -> Vec<Value> { sent(f, "key-update").into_iter().map(|b| b["key"].clone()).collect() }
/// What waits for a dialog to close looks again every quarter of a second.
fn wait(cx: &mut VisualTestContext) { cx.executor().advance_clock(std::time::Duration::from_millis(300)); cx.run_until_parked(); }

// H5
#[gpui::test]
fn a_change_of_a_key_keeps_its_kind_and_its_lists(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    act(cx, "key", &["edit", "b1"]);
    let e = now(cx)["edit"].clone();
    assert_eq!((&e["title"], &e["locked"], &e["name"]), (&json!("Change PC browser"), &json!(true), &json!("PC browser")));
    act(cx, "edit", &["kind", "software"]);
    act(cx, "edit", &["fb", "true"]);
    act(cx, "edit", &["ok"]);
    let sent = changes(&f);
    assert_eq!(sent.len(), 1);
    for k in ["kind", "project", "chatId", "portBlock", "allowFrom", "browserChats", "browserProjects"] { assert!(sent[0].get(k).is_none(), "{k} is not the page's to send: {}", sent[0]); }
    assert_eq!((&sent[0]["fallbackToServer"], &sent[0]["networks"]), (&json!(true), &json!(["home"])));
    assert_eq!(now(cx)["view"], "list", "saved: back to where it was");
}

// H5: what the boxes cannot hold exactly (half a MB, the seconds) is not sent back rounded.
#[gpui::test]
fn what_was_not_changed_in_a_key_is_not_sent(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    act(cx, "key", &["edit", "s1"]);
    act(cx, "edit", &["name", "scraper two"]);
    act(cx, "edit", &["ok"]);
    let sent = changes(&f);
    assert_eq!(sent[0]["name"], "scraper two");
    for k in ["kind", "expiresAt", "dailyCapMb", "slots"] { assert!(sent[0].get(k).is_none(), "{k}: {}", sent[0]); }
}

// H6
#[gpui::test]
fn an_expiry_or_a_cap_that_cannot_be_read_is_an_error_under_its_field(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    act(cx, "key", &["edit", "s1"]);
    act(cx, "edit", &["expires", "next friday"]);
    act(cx, "edit", &["cap", "1 GB"]);
    act(cx, "edit", &["nets", ""]);
    act(cx, "edit", &["ok"]);
    assert!(changes(&f).is_empty(), "nothing is sent");
    let e = now(cx)["edit"].clone();
    assert!(e["errs"]["expires"].as_str().is_some_and(|e| !e.is_empty()), "the page stays: {e}");
    assert_eq!((&e["errs"]["cap"], &e["errs"]["slots"], &e["errs"]["nets"]), (&json!("Enter a number"), &json!(""), &json!("Pick at least one network")));
    act(cx, "edit", &["quick", "Never"]);
    act(cx, "edit", &["cap", "200"]);
    act(cx, "edit", &["nets", "home"]);
    assert_eq!(now(cx)["edit"]["errs"], json!({ "expires": "", "cap": "", "slots": "", "name": "", "nets": "" }), "each goes once its field is put right");
    act(cx, "edit", &["ok"]);
    let sent = changes(&f);
    assert_eq!((&sent[0]["expiresAt"], &sent[0]["dailyCapMb"]), (&Value::Null, &json!(200.0)));
    assert!(sent[0].as_object().unwrap().contains_key("expiresAt"), "never is said, not left out");
}

// H8, and HP1: it opens on what waits.
#[gpui::test]
fn refuse_asks_first(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    let hp = now(cx);
    assert_eq!((&hp["tab"], &hp["tabs"]), (&json!("requests"), &json!(["Requests", "Networks", "Access", "Activity"])));
    for yes in [false, true] {
        act(cx, "request", &["refuse", "r1"]);
        assert!(f.posts(PATH).is_empty(), "nothing is sent before the answer");
        assert_eq!(cx.update(|_, cx| w::ask_props(cx))["title"], "Refuse this request?");
        // The answer comes while the page itself is being changed.
        cx.update(|window, cx| store::ent(cx).update(cx, |_, cx| { w::ask_answer(yes, None, window, cx); }));
        cx.run_until_parked();
    }
    assert_eq!(f.posts(PATH), [json!({ "action": "request-decide", "id": "r1", "approve": false })]);
}

// A3: Give access pressed twice gives one key, and its secret is the one shown.
#[gpui::test]
fn a_second_press_while_the_first_waits_does_nothing(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    act(cx, "add", &["access"]);
    act(cx, "edit", &["name", "bot"]);
    cx.update(|window, cx| {
        let ok = |window: &mut _, cx: &mut _| { test_ui("homepool-edit", &["ok".into()], window, cx); };
        ok(window, cx);
        assert_eq!(props(window, cx)["edit"]["busy"], true);
        ok(window, cx);
    });
    cx.run_until_parked();
    assert_eq!(sent(&f, "key-add").len(), 1);
    let hp = now(cx);
    assert_eq!((&hp["view"], &hp["tab"]), (&json!("list"), &json!("access")), "a new key is shown where keys are");
    assert_eq!(hp["once"]["rows"][1], json!(["Password", "s3cret"]));
    assert_eq!(act(cx, "once", &["Password"])["text"], "s3cret");
    assert_eq!(act(cx, "once", &["copy"])["text"], "Homepool access \u{201c}bot\u{201d}\nuser: k9\npassword: s3cret");
    act(cx, "once", &["done"]);
    assert_eq!(now(cx)["once"], Value::Null, "once");
}

// A3: an answer for a page that was left changes nothing on screen; a secret,
// shown once, waits for the dialog on show to close.
#[gpui::test]
fn a_late_answer_leaves_what_is_open_alone(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    act(cx, "add", &["access"]);
    act(cx, "edit", &["name", "bot"]);
    cx.update(|window, cx| {
        test_ui("homepool-edit", &["ok".into()], window, cx);
        editor::leave(window, cx);
        test_ui("homepool-add", &["node".into()], window, cx);
        test_ui("homepool-sheet", &["name".into(), "typed meanwhile".into()], window, cx);
    });
    cx.run_until_parked();
    wait(cx);
    let hp = now(cx);
    assert_eq!((&hp["sheet"]["values"]["name"], &hp["once"], &hp["tab"]), (&json!("typed meanwhile"), &Value::Null, &json!("requests")), "the form stays open");
    act(cx, "sheet", &["cancel"]);
    wait(cx);
    assert_eq!(now(cx)["once"]["rows"][1], json!(["Password", "s3cret"]), "the secret, once the form is closed");
    // And it is gone with the sign-in.
    cx.update(|_, cx| on_signed_out(cx));
    cx.run_until_parked();
    let hp = now(cx);
    assert_eq!((&hp["once"], &hp["modal"], &hp["state"]), (&Value::Null, &json!(false), &json!("loading")));
}

// A5: a software key needs a name, on a change too.
#[gpui::test]
fn a_software_key_without_a_name_is_an_error_under_it(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    act(cx, "key", &["edit", "s1"]);
    act(cx, "edit", &["name", " "]);
    act(cx, "edit", &["ok"]);
    assert!(changes(&f).is_empty());
    assert_eq!(now(cx)["edit"]["errs"]["name"], "Give it a name: the software it is for");
}

// HP11: what would be lost is asked about.
#[gpui::test]
fn a_changed_form_asks_before_it_is_left(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    act(cx, "key", &["open", "s1"]);
    act(cx, "key", &["edit", "s1"]);
    act(cx, "back", &[]);
    assert_eq!((&now(cx)["view"], &now(cx)["key"]), (&json!("key"), &json!("s1")), "nothing changed: it goes back to the key's page");
    act(cx, "key", &["edit", "s1"]);
    act(cx, "edit", &["slots", "5"]);
    act(cx, "back", &[]);
    assert_eq!((&cx.update(|_, cx| w::ask_props(cx))["title"], &now(cx)["view"]), (&json!("Leave this page?"), &json!("edit")));
    cx.update(|window, cx| w::ask_answer(true, None, window, cx));
    cx.run_until_parked();
    assert_eq!(now(cx)["view"], "key");
}

// HP13: a switch stands as it was pressed until the server has answered.
#[gpui::test]
fn a_switch_holds_until_it_is_answered(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    cx.update(|window, cx| {
        test_ui("homepool-toggle", &["key".into(), "s1".into(), "false".into()], window, cx);
        assert_eq!(props(window, cx)["keys"][1]["on"], false);
        test_ui("homepool-toggle", &["key".into(), "s1".into(), "true".into()], window, cx);
    });
    cx.run_until_parked();
    assert_eq!(changes(&f), [json!({ "enabled": false })], "a second press waits for the first");
    assert_eq!(now(cx)["keys"][1]["on"], true, "as the server has it");
}

// A refusal keeps the form, with what was typed in it; the node's code is shown once.
#[gpui::test]
fn a_refused_form_stays_and_says_why(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    act(cx, "add", &["network"]);
    assert_eq!(now(cx)["sheet"]["waits"], true, "a name first");
    act(cx, "sheet", &["name", "Home"]);
    act(cx, "sheet", &["ok"]);
    let s = now(cx)["sheet"].clone();
    assert_eq!((&s["alert"], &s["values"]["name"], &s["busy"]), (&json!("There is one with that name"), &json!("Home"), &json!(false)));
    act(cx, "sheet", &["cancel"]);
    act(cx, "add", &["node"]);
    assert_eq!((&now(cx)["sheet"]["values"]["network"], &now(cx)["sheet"]["choices"]["network"]), (&json!("home"), &json!("No network yet, Home")));
    act(cx, "sheet", &["name", "Ines"]);
    act(cx, "sheet", &["ok"]);
    let o = now(cx)["once"].clone();
    assert_eq!((&o["title"], &o["rows"][0]), (&json!("Node \u{201c}Ines\u{201d} is ready"), &json!(["Code", "hp1:abc"])));
    assert!(o["note"].as_str().unwrap().starts_with("This server has no public address set"));
}

// HP4: shared, moved by the server, and stopped: the node is forgotten here and removed there.
#[gpui::test]
fn this_pc_is_shared_and_stopped(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    assert_eq!(now(cx)["pc"], Value::Null, "no node in this build: no card");
    let host = Rc::new(this_pc::StandIn(std::cell::RefCell::new(json!({ "configured": false, "name": "Desk PC", "deviceId": "d1", "node": { "id": "n1", "name": "Desk PC", "network": "home" } }))));
    cx.update(|_, cx| { set_node_host(cx, host.clone()); store::read_pc(cx) });
    assert_eq!(now(cx)["pc"]["is"], "Server", "the server is on this machine");
    act(cx, "local", &["false"]);
    assert_eq!(now(cx)["pc"]["is"], "NotShared");
    act(cx, "pc", &["share"]);
    act(cx, "sheet", &["ok"]);
    assert_eq!(sent(&f, "self-node"), [json!({ "action": "self-node", "deviceId": "d1", "name": "Desk PC", "network": "home" })]);
    let p = now(cx)["pc"].clone();
    assert_eq!((&p["is"], &p["on"], &p["state"], &p["known"]), (&json!("Here"), &json!(true), &json!("Connected"), &json!(true)));
    act(cx, "toggle", &["pc", "", "false"]);
    assert_eq!(now(cx)["pc"]["on"], false);
    act(cx, "pc", &["to:"]);
    assert_eq!(sent(&f, "node-update"), [json!({ "action": "node-update", "id": "n1", "network": "" })], "the server moves it");
    act(cx, "pc", &["stop"]);
    assert!(sent(&f, "node-remove").is_empty(), "asked first");
    cx.update(|window, cx| w::ask_answer(true, None, window, cx));
    cx.run_until_parked();
    assert_eq!(sent(&f, "node-remove").len(), 1);
    assert_eq!(now(cx)["pc"]["is"], "NotShared");
}

// Stopped before its node ever connected: the server's node is found by this PC's id, and goes too.
#[gpui::test]
fn a_pc_stopped_before_it_connected_leaves_no_node(cx: &mut TestAppContext) {
    let f = testkit::Fake::start(|_, _| { let mut o = overview(); o["nodes"][0]["deviceId"] = json!("d1"); o });
    let cx = open(cx, &f);
    act(cx, "local", &["false"]);
    act(cx, "pc-is", &[&json!({ "configured": true, "enabled": true, "state": "connecting", "server": f.base, "deviceId": "d1" }).to_string()]);
    assert_eq!((&now(cx)["pc"]["is"], &now(cx)["pc"]["known"]), (&json!("Here"), &json!(true)));
    act(cx, "pc", &["stop"]);
    cx.update(|window, cx| w::ask_answer(true, None, window, cx));
    cx.run_until_parked();
    assert_eq!(sent(&f, "node-remove"), [json!({ "action": "node-remove", "id": "n1" })]);
}

// 15.3: shared with another server, it is that one's: stopping it tells this one nothing.
#[gpui::test]
fn a_pc_shared_with_another_server(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    act(cx, "pc-is", &[&json!({ "configured": true, "enabled": true, "state": "connected", "server": "https://quay.example.com", "node": { "id": "n1", "name": "Desk PC" } }).to_string()]);
    assert_eq!(now(cx)["pc"]["is"], "Elsewhere");
    act(cx, "pc", &["stop"]);
    assert!(cx.update(|_, cx| w::ask_props(cx))["intro"].as_str().is_some_and(|t| t.contains("quay.example.com keeps it in its list")), "{}", cx.update(|_, cx| w::ask_props(cx)));
    cx.update(|window, cx| w::ask_answer(true, None, window, cx));
    cx.run_until_parked();
    assert!(f.posts(PATH).is_empty(), "a node of the same id here is another one");
    assert_eq!(now(cx)["pc"]["is"], "Server");
}

// The same answer again tells nobody.
#[gpui::test]
fn an_equal_answer_draws_nothing(cx: &mut TestAppContext) {
    let f = fake();
    let cx = open(cx, &f);
    let told = Rc::new(Cell::new(0));
    let n = told.clone();
    let _sub = cx.update(|_, cx| { let e = store::ent(cx); cx.observe(&e, move |_, _| n.set(n.get() + 1)) });
    act(cx, "load", &[]);
    act(cx, "load", &[]);
    assert_eq!(told.get(), 0);
    act(cx, "tab", &["access"]);
    assert_eq!(told.get(), 1);
}
