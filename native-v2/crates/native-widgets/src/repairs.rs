//! What reading job I turned up (docs/build/redesign-8-cloud.md, Job O): a
//! test for each point, named by it.

use crate::host::Do;
use crate::model::Model;
use crate::runtime::Native;
use crate::samples::Memory;
use crate::tests::*;
use core::prelude::v1::test;
use gpui::{point, px, Bounds, Entity, Modifiers, Pixels, TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::rc::Rc;

/// Press what is at this place.
fn click(x: f32, y: f32, cx: &mut VisualTestContext) {
    cx.simulate_click(point(px(x), px(y)), Modifiers::default());
    cx.run_until_parked();
}
/// Where the part of this key stands ("2", "2@i:0").
fn at(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> Bounds<Pixels> {
    native.update(cx, |n, cx| n.leaf(key).unwrap_or_else(|| panic!("no part {key}")).read(cx).at.get())
}
fn click_part(native: &Entity<Native>, key: &str, x: f32, y: f32, cx: &mut VisualTestContext) {
    let b = at(native, key, cx);
    click(f32::from(b.left()) + x, f32::from(b.top()) + y, cx);
}
/// A field's draft, by the part's key.
fn draft(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> Option<Value> {
    native.update(cx, |n, cx| n.leaf(key).map(|l| l.read(cx).field.as_ref().unwrap().value.clone()))
}
fn focus_part(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) {
    native.update(cx, |n, cx| n.leaf(key).unwrap().update(cx, |l, cx| l.take_focus(cx)));
    cx.run_until_parked();
}
fn push(host: &Rc<Memory>, source: &str, v: Value, cx: &mut VisualTestContext) {
    cx.update(|_, cx| host.push(source, v, cx));
    cx.run_until_parked();
}
fn press_key(k: &'static str, cx: &mut VisualTestContext) {
    cx.simulate_keystrokes(k);
    cx.simulate_event(gpui::KeyUpEvent { keystroke: gpui::Keystroke::parse(k).unwrap() });
    cx.run_until_parked();
}
fn next(cx: &mut VisualTestContext) { cx.update(|window, cx| window.focus_next(cx)); cx.run_until_parked(); }
fn runs(host: &Rc<Memory>) -> Vec<Value> { host.asked.borrow().iter().filter_map(|d| match d { Do::Run { params, .. } => Some(params.clone()), _ => None }).collect() }
fn run_id() -> Value { json!({ "kind": "run", "name": "open", "params": { "id": "{{row.id}}" } }) }

// ─── Serious ───

#[gpui::test]
fn i1_a_press_acts_on_the_row_that_stands_there_now(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let kinds = [
        json!({ "type": "button", "label": "Open", "action": run_id() }),
        json!({ "type": "alert", "text": "Look", "action": run_id() }),
        json!({ "type": "empty", "text": "None", "action": run_id() }),
    ];
    for item in kinds {
        let view = json!({ "type": "list", "items": "d.rows", "item": [item] });
        let host = widget(view, json!({ "d": { "rows": [{ "id": "a" }] } }), json!({}));
        let (_, cx) = mount(&host, 360., cx);
        // By Tab: a mouse that comes to it or goes down on it, and the first key, draw it again first.
        next(cx);
        press_key("f5", cx);
        push(&host, "d", json!({ "rows": [{ "id": "b" }, { "id": "a" }] }), cx);
        press_key("enter", cx);
        assert_eq!(runs(&host), [json!({ "id": "b" })], "{item}");
    }
}

#[gpui::test]
fn i2_what_was_typed_last_is_saved_when_its_field_goes(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    // Its row goes.
    let view = json!({ "type": "list", "items": "d.rows", "item": [{ "type": "input", "label": "Note", "bind": "store.note" }] });
    let host = widget(view, json!({ "d": { "rows": [1] } }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    focus_part(&native, "1@i:0", cx);
    cx.simulate_input("abc");
    push(&host, "d", json!({ "rows": [] }), cx);
    assert_eq!(host.stored("note"), Some(json!("abc")), "its row went");
}

#[gpui::test]
fn i2_what_was_typed_last_is_saved_when_the_widget_closes(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [
        { "type": "input", "label": "One", "bind": "store.all.one" }, { "type": "input", "label": "Two", "bind": "store.all.two" },
        { "type": "form", "id": "f", "children": [{ "type": "input", "id": "name", "label": "Name" }] },
    ] });
    let host = widget(view, json!({}), json!({ "all": { "kept": 1 } }));
    let (native, cx) = mount(&host, 360., cx);
    for (k, t) in [("1", "ab"), ("2", "cd"), ("4", "ef")] {
        native.update(cx, |n, cx| n.leaf(k).unwrap().update(cx, |l, cx| l.type_in(t, cx)));
        cx.run_until_parked();
    }
    assert_eq!(host.stored("all"), Some(json!({ "kept": 1 })), "not yet");
    cx.update(|window, _| window.remove_window());
    drop(native);
    // The app lets go of what nobody holds at its next turn.
    TestAppContext::update(cx, |_| {});
    cx.run_until_parked();
    assert_eq!(host.stored("all"), Some(json!({ "kept": 1, "one": "ab", "two": "cd" })), "the widget closed");
    assert_eq!(host.stored("f"), None, "a form's draft is not sent");
}

#[gpui::test]
fn i3_a_fold_inside_a_row_keeps_its_parts(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let form = json!({ "type": "form", "id": "f", "children": [{ "type": "input", "id": "name", "label": "Name" }] });
    let folds = [
        json!({ "type": "section", "title": "More", "collapsible": true, "children": [form] }),
        json!({ "type": "tabs", "items": [{ "label": "One", "view": form }, { "label": "Two", "view": { "type": "text", "text": "x" } }] }),
        json!({ "type": "accordion", "items": [{ "title": "One", "open": true, "view": form }] }),
    ];
    for f in folds {
        let host = widget(json!({ "type": "list", "items": "d.rows", "item": [f] }), json!({ "d": { "rows": [1, 2] } }), json!({}));
        let (native, cx) = mount(&host, 360., cx);
        focus_part(&native, "3@i:0", cx);
        cx.simulate_input("abc");
        cx.run_until_parked();
        assert_eq!(draft(&native, "3@i:0", cx), Some(json!("abc")));
        let turn = |away: bool, cx: &mut VisualTestContext| native.update(cx, |n, cx| match f["type"].as_str().unwrap() {
            "section" => n.fold(1, &"1@i:0".into(), !away, cx),
            "tabs" => n.pick_tab(1, &"1@i:0".into(), away as usize, cx),
            _ => n.unfold(1, &"1@i:0".into(), 0, cx),
        });
        turn(true, cx);
        cx.run_until_parked();
        push(&host, "d", json!({ "rows": [1, 3] }), cx);
        turn(false, cx);
        cx.run_until_parked();
        assert_eq!(draft(&native, "3@i:0", cx), Some(json!("abc")), "{f}");
        // Its row is what takes it away.
        push(&host, "d", json!({ "rows": [] }), cx);
        assert_eq!(draft(&native, "3@i:0", cx), None);
    }
}

#[gpui::test]
fn i4_a_form_sends_what_is_folded_away(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "form", "id": "f", "children": [
        { "type": "tabs", "items": [
            { "label": "One", "view": [{ "type": "input", "id": "name", "label": "Name", "required": true }] },
            { "label": "Two", "view": [{ "type": "section", "title": "More", "collapsible": true, "children": [{ "type": "input", "id": "city", "label": "City", "required": true }] }] },
        ] },
        { "type": "input", "id": "why", "label": "Why", "show": "state.open" },
    ] });
    let host = widget(view, json!({}), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let form = || gpui::SharedString::from("0");
    let send = |cx: &mut VisualTestContext| { native.update(cx, |n, cx| n.submit(form(), cx)); cx.run_until_parked(); };
    let tab = |i: usize, cx: &mut VisualTestContext| { native.update(cx, |n, cx| n.pick_tab(1, &"1".into(), i, cx)); cx.run_until_parked(); };
    focus(&native, "why", cx);
    cx.simulate_input("z");
    focus(&native, "name", cx);
    cx.simulate_input("Ada");
    tab(1, cx);
    focus(&native, "city", cx);
    cx.simulate_input("Rome");
    tab(0, cx);
    cx.update(|_, cx| native.update(cx, |n, cx| n.set_key("state.open", json!(false), Box::new(|_, _| {}), cx)));
    cx.run_until_parked();
    send(cx);
    assert_eq!(host.stored("f"), Some(json!({ "name": "Ada", "city": "Rome" })), "the tab that does not show too, and not the hidden one");
    // One that is wrong on a shut tab, in a shut section: both open, and it takes the keys.
    tab(1, cx);
    focus(&native, "city", cx);
    for _ in 0..4 { cx.simulate_keystrokes("backspace"); }
    native.update(cx, |n, cx| n.fold(3, &"3".into(), true, cx));
    tab(0, cx);
    host.asked.borrow_mut().clear();
    send(cx);
    assert_eq!(field(&native, "city", cx).2.as_deref(), Some("Fill this in first"));
    assert!(matches!(host.asked.borrow()[..], [Do::Focus { at }] if at.size.width == px(360.) && at.top() > px(0.)), "{:?}", host.asked.borrow());
    cx.simulate_input("Oslo");
    cx.run_until_parked();
    assert_eq!(field(&native, "city", cx).0, json!("Oslo"), "it has the keys");
}

#[gpui::test]
fn i5_a_control_in_a_card_or_a_row_is_not_the_cards_press(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let o = json!([{ "value": "a", "label": "Aa" }, { "value": "b", "label": "Bb" }]);
    // Each, and a place on it.
    let controls: Vec<(Value, f32, f32)> = vec![
        (json!({ "type": "switch", "label": "On", "bind": "store.x" }), 20., 14.),
        (json!({ "type": "slider", "label": "L", "bind": "store.x" }), 60., 34.),
        (json!({ "type": "choice", "label": "C", "bind": "store.x", "options": o, "style": "pills" }), 12., 34.),
        (json!({ "type": "choice", "label": "C", "bind": "store.x", "options": o, "style": "segmented" }), 60., 34.),
        (json!({ "type": "choice", "label": "C", "bind": "store.x", "options": o, "style": "menu" }), 20., 34.),
        (json!({ "type": "rating", "label": "R", "bind": "store.x" }), 30., 32.),
        (json!({ "type": "color", "label": "T", "bind": "store.x" }), 12., 34.),
        (json!({ "type": "stepper", "label": "N", "bind": "store.x" }), 124., 36.),
        (json!({ "type": "input", "label": "I", "bind": "store.x" }), 60., 36.),
        (json!({ "type": "input", "label": "I", "bind": "store.x" }), 6., 8.),
        (json!({ "type": "input", "kind": "multiline", "label": "I", "bind": "store.x" }), 60., 40.),
        (json!({ "type": "date", "label": "D", "bind": "store.x" }), 60., 36.),
        (json!({ "type": "section", "title": "More", "collapsible": true, "children": [{ "type": "text", "text": "x" }] }), 20., 14.),
        (json!({ "type": "accordion", "items": [{ "title": "More", "view": { "type": "text", "text": "x" } }] }), 20., 14.),
        (json!({ "type": "tabs", "items": [{ "label": "One", "view": { "type": "text", "text": "x" } }, { "label": "Two", "view": { "type": "text", "text": "x" } }] }), 70., 14.),
        (json!({ "type": "table", "items": "d.few", "sortable": true, "columns": [{ "key": "n", "label": "Name" }] }), 20., 16.),
        (json!({ "type": "calendar", "select": { "bind": "store.x" } }), 60., 90.),
        (json!({ "type": "calendar" }), 318., 14.),
        (json!({ "type": "code", "text": "x" }), 320., 14.),
        // (Its last 12 lines, then "Show all".)
        (json!({ "type": "log", "lines": ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m"] }), 40., 244.),
        (json!({ "type": "table", "limit": 1, "items": "d.few", "columns": [{ "key": "n", "label": "Name" }] }), 30., 82.),
        (json!({ "type": "button", "label": "Off", "disabled": "d.yes", "action": { "kind": "prompt", "text": "y" } }), 20., 14.),
    ];
    let tell = json!({ "kind": "prompt", "text": "x" });
    for (c, x, y) in controls {
        // In a card of its own (13 round it), and in a row of a list (4 and 8).
        let rounds = [
            (json!({ "type": "card", "clickable": true, "action": tell, "children": [c] }), 13., 13., ""),
            (json!({ "type": "list", "items": "d.few", "action": tell, "item": [c] }), 8., 4., "@i:0"),
        ];
        for (view, dx, dy, _) in rounds {
            let host = widget(view.clone(), json!({ "d": { "yes": true, "few": [{ "n": "a" }, { "n": "b" }] } }), json!({}));
            let (_, cx) = mount(&host, 360., cx);
            click(x + dx, y + dy, cx);
            assert!(!host.asked.borrow().iter().any(|d| matches!(d, Do::Prompt { .. })), "{view}");
            // And the control had it.
            let picks = c["select"].is_object() || (c["bind"].is_string() && !matches!(c["type"].as_str(), Some("input" | "date")) && c["style"] != "menu");
            assert!(!picks || host.stored("x").is_some(), "{view}");
        }
    }
}

#[gpui::test]
fn i5_the_card_and_the_row_still_are(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let tell = json!({ "kind": "prompt", "text": "x" });
    let host = widget(json!({ "type": "card", "clickable": true, "action": tell, "children": [{ "type": "text", "text": "Words" }] }), json!({}), json!({}));
    let (_, cx) = mount(&host, 360., cx);
    click(30., 22., cx);
    assert_eq!(host.asked.borrow().len(), 1);
    next(cx);
    press_key("f5", cx);
    press_key("enter", cx);
    assert_eq!(host.asked.borrow().len(), 2);
}

#[gpui::test]
fn i5_a_switch_in_a_tables_row(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let tell = json!({ "kind": "prompt", "text": "x" });
    let view = json!({ "type": "table", "items": "d.few", "action": tell, "columns": [{ "key": "n", "label": "Name" }, { "key": "on", "label": "On", "cell": { "type": "switch", "label": "On", "bind": "store.on" } }] });
    let host = widget(view, json!({ "d": { "few": [{ "n": "a" }] } }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    click_part(&native, "1@i:0", 8., 14., cx);
    assert_eq!((host.stored("on"), host.asked.borrow().len()), (Some(json!(true)), 0));
    click(20., 32. + 10., cx);
    assert_eq!(host.asked.borrow().len(), 1);
}

#[gpui::test]
fn i6_a_button_reads_what_was_just_typed_and_may_empty_it(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [
        { "type": "input", "id": "q", "label": "Ask" }, { "type": "stepper", "id": "n", "label": "N", "max": 50 },
        { "type": "button", "label": "Send", "action": [{ "kind": "run", "name": "ask", "params": { "q": "{{store.q}}", "n": "{{store.n}}" } }, { "kind": "set", "key": "store.q", "value": "" }] },
    ] });
    let host = widget(view, json!({}), json!({ "q": "old" }));
    let (native, cx) = mount(&host, 360., cx);
    focus(&native, "n", cx);
    cx.simulate_input("12");
    focus(&native, "q", cx);
    for _ in 0..3 { cx.simulate_keystrokes("backspace"); }
    cx.simulate_input("new");
    cx.run_until_parked();
    assert_eq!(host.stored("q"), Some(json!("old")), "not saved yet");
    click_part(&native, "3", 20., 16., cx);
    assert_eq!(runs(&host), [json!({ "q": "new", "n": 12 })]);
    assert_eq!(field(&native, "q", cx).0, json!(""), "the button emptied it");
    let shown = |cx: &mut VisualTestContext| native.update(cx, |n, cx| n.leaf_of("q").unwrap().read(cx).shown_words(cx));
    assert_eq!(shown(cx), "");
    wait(1000, cx);
    assert_eq!((host.stored("q"), shown(cx)), (Some(json!("")), String::new()));
    // Emptied again, though the key held that already.
    focus(&native, "q", cx);
    cx.simulate_input("x");
    click_part(&native, "3", 20., 16., cx);
    assert_eq!((host.stored("q"), shown(cx)), (Some(json!("")), String::new()));
    // A stepper's figure still being typed is sent too.
    focus(&native, "n", cx);
    cx.simulate_keystrokes("backspace backspace");
    cx.simulate_input("7");
    click_part(&native, "3", 20., 16., cx);
    assert_eq!(runs(&host).last(), Some(&json!({ "q": "", "n": 7 })));
}

#[gpui::test]
fn i7_a_form_in_a_row_knows_its_row(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "list", "items": "d.rows", "key": "id", "item": [{ "type": "form", "id": "f", "children": [{ "type": "input", "id": "note", "label": "Note" }], "submit": { "label": "Send {{row.id}}", "action": run_id() } }] });
    let host = widget(view, json!({ "d": { "rows": [{ "id": "a" }, { "id": "b" }] } }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let send = |cx: &mut VisualTestContext| { native.update(cx, |n, cx| n.submit("1@k:b".into(), cx)); cx.run_until_parked(); };
    send(cx);
    assert_eq!(runs(&host), [json!({ "id": "b" })]);
    host.fail_on("run", "it is away");
    send(cx);
    let said: Vec<String> = native.update(cx, |n, _| n.acts.borrow().failed.values().map(|w| w.to_string()).collect());
    assert_eq!(said, ["Saved, but could not run open: it is away"]);
    host.fail_on("store", "it is away");
    send(cx);
    let said: Vec<String> = native.update(cx, |n, _| n.acts.borrow().failed.values().map(|w| w.to_string()).collect());
    assert_eq!(said, ["Could not send b: it is away"], "its label has the row's words");
}

#[gpui::test]
fn i9_the_answer_of_the_server_is_a_document(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    // As src/widget-api.js answers /api/widgets/doc: no `sources`.
    let answer = json!({
        "ok": true, "html": "<!doctype html>", "rev": 3, "widget": { "id": "ci", "project": "crundi", "title": "CI", "icon": "bolt", "kind": "native", "slot": "dock" }, "problems": [],
        "grant": { "needed": false, "granted": true, "hash": "", "items": [] }, "actions": ["ask"], "kind": "native",
        "view": { "type": "stack", "children": [{ "type": "text", "text": "{{ci.state}}, {{store.name}}, {{state.n}}" }, { "type": "button", "label": "Ask", "action": { "kind": "prompt", "text": "Why {{why.text}}?" } }] },
        "chipView": [{ "type": "badge", "text": "{{face.word}}" }], "when": [{ "if": "alarm.on", "do": { "kind": "sound", "sound": "chime" } }],
        "state": { "n": 4 }, "storeDefaults": { "name": "Ada" }, "density": "compact", "voice": false,
    });
    let doc = crate::Doc::of_answer("crundi/ci", &answer);
    assert_eq!((doc.title.as_str(), doc.icon.as_deref(), doc.compact), ("CI", Some("bolt"), true));
    assert_eq!((&doc.store_defaults, &doc.state), (&json!({ "name": "Ada" }), &json!({ "n": 4 })));
    assert_eq!((&doc.chip_view, &doc.when), (&answer["chipView"], &answer["when"]));
    let host = Memory::new(doc, json!({ "ci": { "state": "green" }, "why": { "text": "now" }, "face": { "word": "ok" }, "alarm": { "on": true }, "nobody": 1 }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let words = native.update(cx, |n, cx| match &n.leaf("1").unwrap().read(cx).model { Model::Text(t) => format!("{t:?}"), _ => String::new() });
    assert!(words.contains("green, Ada, 4"), "{words}");
    click_part(&native, "2", 10., 14., cx);
    assert_eq!(*host.asked.borrow(), [Do::Prompt { text: "Why now?".into(), attach: vec![] }]);
    let had = |n: &str| native.update(cx, |x, _| x.world.data.get(n).is_some());
    let mut had = had;
    assert_eq!(["ci", "why", "face", "alarm", "nobody"].map(&mut had), [true, true, true, true, false]);
    let chip = cx.update(|_, cx| crate::chip_face(host.clone(), cx));
    let face = chip.update(cx, |c, _| format!("{:?}", c.parts));
    assert!(face.contains("ok"), "{face}");
}

#[gpui::test]
fn i10_a_checklist_is_busy_while_it_saves_and_runs(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "checklist", "items": [{ "id": 1, "text": "a" }], "bind": "store.done", "action": { "kind": "emit", "name": "ticked" } });
    let host = widget(view, json!({}), json!({}));
    host.delay.set(500);
    let (_, cx) = mount(&host, 360., cx);
    click(40., 16., cx);
    click(40., 16., cx);
    wait(2000, cx);
    assert_eq!(host.stored("done"), Some(json!([1])), "the second press did nothing");
    assert_eq!(host.asked.borrow().len(), 1);
    click(40., 16., cx);
    wait(2000, cx);
    assert_eq!((host.stored("done"), host.asked.borrow().len()), (Some(json!([])), 2), "and it can be pressed again");
}
