//! Kid mode's page, with no server.

use super::*;
use crate::settings::tests::tab;
use core::prelude::v1::test;

fn some(on: bool) -> Value {
    json!({ "ok": true, "kid": { "ok": true, "on": on, "since": if on { 1 } else { 0 }, "pinSet": true, "parentName": if on { Value::Null } else { json!("Mummy") }, "instructions": if on { Value::Null } else { json!("- Letters first") } },
        "set": { "ok": true, "kidVoice": "", "kidChattiness": "normal", "kidPauseMs": 3600, "kidReflex": false, "kidGames": { "improve": true, "from": "02:00", "to": "04:30" } }, "friend": { "ok": true, "text": if on { "" } else { "Likes boats." } } })
}

fn page(cx: &mut TestAppContext) -> (View, &mut VisualTestContext) {
    let (_, cx) = tab(cx, 1000.);
    let e = cx.update(|_, cx| cx.new(Kid::new));
    read(&e, false, cx);
    (View(e), cx)
}
fn read(e: &Entity<Kid>, on: bool, cx: &mut VisualTestContext) {
    cx.update(|_, cx| e.update(cx, |p, cx| { p.take(&some(on), cx); p.hold.read = kit::Read::Ready; cx.notify(); }));
    cx.run_until_parked();
}

/// What is there, and that a change of the night goes whole.
#[gpui::test]
fn what_it_says(cx: &mut TestAppContext) {
    let (v, cx) = page(cx);
    let st = cx.update(|_, cx| v.state(cx));
    assert_eq!((&st["name"], &st["remembers"], &st["told"]), (&json!("Mummy"), &json!("Likes boats."), &json!("- Letters first")));
    assert_eq!((&st["pause"], &st["reflex"], &st["from"], &st["to"], &st["note"]), (&json!("3600"), &json!(false), &json!("02:00"), &json!("04:30"), &Value::Null));
    assert!(cx.update(|_, cx| v.0.read(cx).night()) == (true, "02:00".into(), "04:30".into()));
}

/// While it runs, the server says nothing of the child: what was read stays, and nothing is asked of it.
#[gpui::test]
fn while_it_runs(cx: &mut TestAppContext) {
    let (v, cx) = page(cx);
    read(&v.0, true, cx);
    let st = cx.update(|_, cx| v.state(cx));
    assert_eq!((&st["on"], &st["name"], &st["remembers"]), (&json!(true), &json!("Mummy"), &json!("Likes boats.")));
    for (name, a) in [("kidVoice", "flux-cole-en"), ("kidReflex", "true"), ("from", "03:00"), ("start", ""), ("clear", "")] {
        assert!(cx.update(|window, cx| v.act(name, &[a.to_string()], window, cx)), "{name}");
    }
    let st = cx.update(|_, cx| v.state(cx));
    assert_eq!((&st["hold"]["busy"], &st["reflex"]), (&json!([]), &json!(false)));
    assert!(!cx.update(|window, cx| w::ask_answer(false, None, window, cx)), "no question is asked");
    // Its end asks first.
    assert!(cx.update(|window, cx| v.act("note", &["end".to_string()], window, cx)));
    assert!(cx.update(|window, cx| w::ask_answer(false, None, window, cx)));
}

/// Choices made one right after the other come to the server in that order, whichever thread is quicker: the night's go whole, so an older one coming last would undo the rest.
#[gpui::test(iterations = 12)]
fn quick_choices_keep_their_order(cx: &mut TestAppContext) {
    use crate::homepool::testkit::{window, Fake};
    let fake = Fake::start(|_, body| if body["kidChattiness"] == "quiet" { json!({ "ok": false, "error": "Not that one" }) } else { some(false)["set"].clone() });
    let cx = window(cx, &fake);
    let e = cx.update(|_, cx| cx.new(Kid::new));
    read(&e, false, cx);
    let v = View(e);
    cx.update(|window, cx| for (name, a) in [("from", "02:30"), ("kidChattiness", "quiet"), ("to", "06:00"), ("improve", "false"), ("kidReflex", "true")] { assert!(v.act(name, &[a.to_string()], window, cx)); });
    cx.run_until_parked();
    let night = |improve: bool, from: &str, to: &str| json!({ "kidGames": { "improve": improve, "from": from, "to": to } });
    assert_eq!(fake.posts("/api/voice/settings"), [night(true, "02:30", "04:30"), json!({ "kidChattiness": "quiet" }), night(true, "02:30", "06:00"), night(false, "02:30", "06:00"), json!({ "kidReflex": true })]);
    let st = cx.update(|_, cx| v.state(cx));
    assert_eq!((&st["hold"]["busy"], &st["hold"]["errors"]), (&json!([]), &json!({ "kidChattiness": "Not that one" })), "one refused does not stop the rest");
}
