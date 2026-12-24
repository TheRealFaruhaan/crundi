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
pub(crate) fn click(x: f32, y: f32, cx: &mut VisualTestContext) {
    cx.simulate_click(point(px(x), px(y)), Modifiers::default());
    cx.run_until_parked();
}
/// Where the part of this key stands ("2", "2@i:0").
pub(crate) fn at(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> Bounds<Pixels> {
    native.update(cx, |n, cx| n.leaf(key).unwrap_or_else(|| panic!("no part {key}")).read(cx).at.get())
}
pub(crate) fn click_part(native: &Entity<Native>, key: &str, x: f32, y: f32, cx: &mut VisualTestContext) {
    let b = at(native, key, cx);
    click(f32::from(b.left()) + x, f32::from(b.top()) + y, cx);
}
/// A field's draft, by the part's key.
pub(crate) fn draft(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> Option<Value> {
    native.update(cx, |n, cx| n.leaf(key).map(|l| l.read(cx).field.as_ref().unwrap().value.clone()))
}
pub(crate) fn focus_part(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) {
    native.update(cx, |n, cx| n.leaf(key).unwrap().update(cx, |l, cx| l.take_focus(cx)));
    cx.run_until_parked();
}
pub(crate) fn push(host: &Rc<Memory>, source: &str, v: Value, cx: &mut VisualTestContext) {
    cx.update(|_, cx| host.push(source, v, cx));
    cx.run_until_parked();
}
pub(crate) fn press_key(k: &'static str, cx: &mut VisualTestContext) {
    cx.simulate_keystrokes(k);
    cx.simulate_event(gpui::KeyUpEvent { keystroke: gpui::Keystroke::parse(k).unwrap() });
    cx.run_until_parked();
}
pub(crate) fn next(cx: &mut VisualTestContext) { cx.update(|window, cx| window.focus_next(cx)); cx.run_until_parked(); }
pub(crate) fn runs(host: &Rc<Memory>) -> Vec<Value> { host.asked.borrow().iter().filter_map(|d| match d { Do::Run { params, .. } => Some(params.clone()), _ => None }).collect() }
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
    let shown = |cx: &mut VisualTestContext| native.update(cx, |n, cx| n.leaf_of("q", "").unwrap().read(cx).shown_words(cx));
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

// ─── Medium ───

/// How many times Tab stops in the window.
fn stops(cx: &mut VisualTestContext) -> usize {
    let mut seen = vec![];
    loop {
        next(cx);
        let Some(f) = cx.update(|window, cx| window.focused(cx)) else { return 0 };
        if seen.contains(&f) { return seen.len(); }
        seen.push(f);
    }
}

#[gpui::test]
fn i11_what_a_press_names_is_looked_for_in_its_row_first(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let send = |check: Value| json!({ "type": "button", "label": "Send", "check": check, "action": run_id() });
    let view = json!({ "type": "stack", "children": [
        { "type": "list", "items": "d.rows", "key": "id", "item": [{ "type": "input", "id": "note", "label": "Note", "required": true, "bind": "state.a" }, send(json!("note")), send(json!("top"))] },
        { "type": "input", "id": "top", "label": "Top", "required": true },
        { "type": "input", "id": "away", "label": "Away", "required": true, "show": "state.never" }, send(json!(["away"])),
    ] });
    let host = widget(view, json!({ "d": { "rows": [{ "id": "a" }, { "id": "b" }] } }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    cx.update(|_, cx| native.update(cx, |n, cx| n.set_key("state.a", Value::Null, Box::new(|_, _| {}), cx)));
    cx.run_until_parked();
    let said = |key: &str, cx: &mut VisualTestContext| native.update(cx, |n, cx| n.leaf(key).and_then(|l| l.read(cx).field.as_ref().unwrap().error.as_ref().map(|e| e.to_string())));
    click_part(&native, "3@k:b", 20., 16., cx);
    assert_eq!((runs(&host), said("2@k:a", cx), said("2@k:b", cx).as_deref()), (vec![], None, Some("Fill this in first")), "its own row's");
    click_part(&native, "4@k:b", 20., 16., cx);
    assert_eq!((runs(&host), said("5", cx).as_deref()), (vec![], Some("Fill this in first")), "one in no row");
    click_part(&native, "7", 20., 16., cx);
    assert_eq!(runs(&host).len(), 1, "one that does not show is not asked for");
}

#[gpui::test]
fn i12_one_stop_a_group_and_arrows_inside(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let tab = |l: &str| json!({ "label": l, "view": { "type": "text", "text": l } });
    let o = json!([{ "value": "a", "label": "Aa" }, { "value": "b", "label": "Bb" }, { "value": "c", "label": "Cc" }]);
    // What, how many stops, the keys, and what is held or shown after.
    let groups: Vec<(Value, usize, &'static [&'static str], Value)> = vec![
        (json!({ "type": "tabs", "items": [tab("One"), tab("Two"), tab("Three")], "selected": "store.x" }), 1, &["right", "right", "enter"], json!(2)),
        (json!({ "type": "tabs", "items": [tab("The first of the tabs"), tab("The second of the tabs"), tab("The third of the tabs"), tab("The last of the tabs")], "selected": "store.x" }), 1, &["end", "left", "enter"], json!(2)),
        (json!({ "type": "choice", "label": "C", "bind": "store.x", "options": o, "style": "segmented" }), 1, &["right", "right", "enter"], json!("c")),
        (json!({ "type": "choice", "label": "C", "bind": "store.x", "options": o, "style": "pills" }), 1, &["end", "home", "right", "enter"], json!("b")),
        (json!({ "type": "rating", "label": "R", "bind": "store.x" }), 1, &["right", "right", "enter"], json!(3)),
        (json!({ "type": "color", "label": "T", "bind": "store.x", "other": true }), 1, &["right", "enter"], json!("series-2")),
        (json!({ "type": "calendar", "month": "2025-12", "select": { "bind": "store.x" } }), 3, &["right", "down", "pagedown", "end", "enter"], json!("2026-02-01")),
        (json!({ "type": "calendar", "month": "2025-12", "select": { "bind": "store.x" } }), 3, &["pageup", "home", "enter"], json!("2025-11-17")),
    ];
    for (view, many, keys, holds) in groups {
        let host = widget(view.clone(), json!({}), json!({}));
        let (_, cx) = mount(&host, 360., cx);
        assert_eq!(stops(cx), many, "{view}");
        // Tab is on the last of them again: the calendar's days, or the group.
        for _ in 1..many { next(cx); }
        press_key("f5", cx);
        for k in keys { press_key(k, cx); }
        assert_eq!(host.stored("x"), Some(holds), "{view}");
    }
}

#[gpui::test]
fn i13_the_wheel_goes_on_to_the_page(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let long = "a very long line of words that has no room in three hundred and sixty of width";
    let tab = |l: &str| json!({ "label": l, "view": { "type": "text", "text": "x" } });
    let nodes: Vec<Value> = (0..6).map(|i| json!({ "id": i, "title": "A node of some width" })).collect();
    let edges: Vec<Value> = (0..5).map(|i| json!({ "from": i, "to": i + 1 })).collect();
    let days: Vec<Value> = (0..55).map(|i| json!({ "date": 1_700_000_000_000i64 + i * 7 * 86_400_000, "v": 1 })).collect();
    let wide = [
        json!({ "type": "table", "items": [{ "a": long, "b": long }], "narrowAs": "table", "columns": [{ "key": "a" }, { "key": "b" }] }),
        json!({ "type": "log", "lines": [long, long] }),
        json!({ "type": "code", "text": format!("{long}\n{long}") }),
        json!({ "type": "graph", "nodes": nodes, "edges": edges }),
        json!({ "type": "heatmap", "value": "v", "items": days }),
        json!({ "type": "tabs", "items": [tab("The first of the tabs"), tab("The second of the tabs"), tab("The third of the tabs"), tab("The last of the tabs")] }),
        json!({ "type": "choice", "label": "C", "bind": "store.x", "style": "segmented", "options": [{ "value": 1, "label": long }, { "value": 2, "label": long }] }),
    ];
    let wheel = |x: f32, y: f32, at: f32, cx: &mut VisualTestContext| {
        let before = (count("nw:view"), drawn(cx, |cx| cx.simulate_event(gpui::ScrollEvent { position: point(px(100.), px(at)), delta: gpui::ScrollDelta::Pixels(point(px(x), px(y))), ..Default::default() })));
        count("nw:view") - before.0 + before.1.iter().map(|d| d.1).sum::<u64>()
    };
    for view in wide {
        let host = widget(view.clone(), json!({}), json!({}));
        let (_, cx) = mount(&host, 360., cx);
        let at = if view["type"] == "tabs" { 14. } else { 34. };
        cx.simulate_mouse_move(point(px(100.), px(at)), None, Modifiers::default());
        cx.run_until_parked();
        assert_eq!(wheel(0., -40., at, cx), 0, "{view}");
        assert!(wheel(-40., 0., at, cx) > 0, "sideways it still goes: {view}");
    }
}

#[gpui::test]
fn i14_a_menu_picks_what_it_showed(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "choice", "label": "C", "bind": "store.x", "style": "menu", "from": { "items": "d.rows", "value": "v", "label": "l" } });
    let row = |v: &str| json!({ "v": v, "l": v.to_uppercase() });
    let host = widget(view.clone(), json!({ "d": { "rows": [row("a"), row("b")] } }), json!({}));
    let (_, cx) = mount(&host, 360., cx);
    click(20., 34., cx);
    let mine = cx.update(|_, cx| crundi_widgets::menu_opener(cx)).unwrap();
    push(&host, "d", json!({ "rows": [row("c"), row("a"), row("b")] }), cx);
    assert!(cx.update(|window, cx| crundi_widgets::menu_pick("0", window, cx)));
    cx.run_until_parked();
    assert_eq!(host.stored("x"), Some(json!("a")));
    // Another widget's, whose part has the same place in its view.
    let other = widget(view, json!({ "d": { "rows": [row("a")] } }), json!({}));
    let (_, cx) = mount(&other, 360., cx);
    click(20., 34., cx);
    assert_ne!(cx.update(|_, cx| crundi_widgets::menu_opener(cx)).unwrap(), mine);
}

#[gpui::test]
fn i17_what_came_meanwhile_shows_once_he_leaves(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [{ "type": "input", "id": "one", "label": "One" }, { "type": "input", "id": "two", "label": "Two" }] });
    let host = widget(view, json!({}), json!({ "one": "a" }));
    let (native, cx) = mount(&host, 360., cx);
    focus(&native, "one", cx);
    cx.update(|_, cx| host.set("one", json!("b"), cx));
    cx.run_until_parked();
    assert_eq!(field(&native, "one", cx).0, json!("a"), "not while he is there");
    focus(&native, "two", cx);
    assert_eq!(field(&native, "one", cx).0, json!("b"));
    assert_eq!(native.update(cx, |n, cx| n.leaf_of("one", "").unwrap().read(cx).shown_words(cx)), "b");
    assert_eq!(host.stored("one"), Some(json!("b")));
}

#[gpui::test]
fn i18_a_second_save_waits_for_the_one_under_way(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [{ "type": "input", "id": "q", "label": "Q" }, { "type": "button", "label": "Go", "action": [{ "kind": "save", "keys": ["store.q"] }, { "kind": "run", "name": "x" }] }] });
    let host = widget(view, json!({}), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    for fails in [true, false] {
        focus(&native, "q", cx);
        cx.simulate_input("a");
        host.delay.set(1000);
        if fails { host.fail_on("store", "it is away"); }
        // Enter saves it, and the button asks for the same save while it goes.
        cx.simulate_keystrokes("enter");
        cx.run_until_parked();
        click_part(&native, "2", 20., 16., cx);
        assert_eq!(runs(&host).len(), 0, "the save is still under way");
        wait(1100, cx);
        let said: Vec<String> = native.update(cx, |n, _| n.acts.borrow().failed.values().map(|w| w.to_string()).collect());
        if fails { assert_eq!((runs(&host).len(), said), (0, vec!["Could not do that: it is away".to_string()])); } else { assert_eq!((runs(&host).len(), said.len()), (1, 0)); }
    }
}

#[gpui::test]
fn i15_the_pointer_draws_no_chart_again(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let rows = |last: i64| json!([{ "d": "Mon", "a": 4 }, { "d": "Tue", "a": 8 }, { "d": "Wed", "a": last }]);
    let view = json!({ "type": "chart", "id": "c", "kind": "line", "items": "run.rows", "x": "d", "series": [{ "name": "In", "y": "a" }] });
    let host = widget(view, json!({ "run": { "rows": rows(3) } }), json!({}));
    let (native, cx) = mount(&host, 560., cx);
    let go = |x: f32| move |cx: &mut VisualTestContext| cx.simulate_mouse_move(point(px(x), px(80.)), None, Modifiers::default());
    let says = |cx: &mut VisualTestContext| native.update(cx, |n, cx| n.leaf_of("c", "").unwrap().read(cx).tip.as_ref().unwrap().read(cx).says());
    let tip = [("nw:tip".to_string(), 1)];
    assert_eq!(drawn(cx, go(530.)), tip);
    assert_eq!(says(cx).as_deref(), Some("In 3"));
    assert_eq!(drawn(cx, go(520.)), [], "the same point");
    assert_eq!(drawn(cx, go(60.)), tip, "another");
    assert_eq!(says(cx).as_deref(), Some("In 4"));
    go(530.)(cx);
    // New data under a resting pointer: what it says is of the new.
    push(&host, "run", json!({ "rows": rows(5) }), cx);
    assert_eq!(says(cx).as_deref(), Some("In 5"));
    push(&host, "run", json!({ "rows": [] }), cx);
    assert_eq!(says(cx), None);
}

/// Which of these parts stand somewhere: laid out and put in their place.
fn stand(native: &Entity<Native>, keys: impl Iterator<Item = String>, cx: &mut VisualTestContext) -> Vec<String> {
    native.update(cx, |n, cx| keys.filter(|k| n.leaf(k).is_some_and(|l| l.read(cx).at.get() != Bounds::default())).collect())
}
fn place(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> Bounds<Pixels> { native.update(cx, |n, cx| n.leaf(key).unwrap().read(cx).at.get()) }

#[gpui::test]
fn i16_only_the_rows_that_show_are_built(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let rows = |mark: &str| json!({ "rows": (0..300).map(|i| json!({ "id": i, "t": if i == 3 { mark.to_string() } else { format!("Row {i}") } })).collect::<Vec<_>>() });
    let one = json!([{ "type": "text", "text": "{{row.t}}" }]);
    for view in [json!({ "type": "list", "items": "d.rows", "key": "id", "item": one }), json!({ "type": "grid", "items": "d.rows", "key": "id", "columns": 2, "item": one })] {
        let host = widget(view.clone(), json!({ "d": rows("Row 3") }), json!({}));
        let (native, cx) = mount(&host, 360., cx);
        let many = stand(&native, (0..300).map(|i| format!("1@k:{i}")), cx).len();
        assert!((10..240).contains(&many), "{many} of 300: {view}");
        // As high as all of them, and a taller row moves those under it.
        let high = native.update(cx, |n, _| n.high.get());
        assert!(high > 300. / 2. * 19., "{high}");
        let under = place(&native, "1@k:8", cx).top();
        assert_eq!(drawn(cx, |cx| cx.update(|_, cx| host.push("d", rows(&"many words ".repeat(20)), cx))), [("nw:text".to_string(), 1)]);
        assert!(place(&native, "1@k:8", cx).top() > under);
        assert!(native.update(cx, |n, _| n.high.get()) > high);
    }
}

#[gpui::test]
fn i16_a_field_far_down_still_gets_the_keys(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let rows: Vec<Value> = (0..200).map(|i| json!({ "id": i })).collect();
    let view = json!({ "type": "stack", "children": [
        { "type": "button", "label": "Go", "action": { "kind": "run", "name": "x" }, "check": "note" },
        { "type": "form", "id": "f", "submit": { "label": "Send", "action": { "kind": "run", "name": "x" } }, "children": [{ "type": "list", "items": "d.rows", "key": "id", "item": [{ "type": "input", "id": "note", "label": "Note", "required": "row.id == 150" }] }] },
    ] });
    let host = widget(view, json!({ "d": { "rows": rows } }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let key = "4@k:150";
    assert!(stand(&native, [key.to_string()].into_iter(), cx).is_empty());
    cx.update(|_, cx| native.update(cx, |n, cx| n.leaf(key).unwrap().clone().update(cx, |l, cx| l.go_to(cx))));
    cx.run_until_parked();
    assert_eq!(stand(&native, (148..153).map(|i| format!("4@k:{i}")), cx), ["4@k:149", "4@k:150", "4@k:151"], "it and its neighbours, which Tab goes to");
    assert!(cx.update(|window, cx| native.read(cx).leaf(key).unwrap().read(cx).held(window, cx)));
    assert!(host.asked.borrow().iter().any(|a| matches!(a, Do::Focus { at } if at.top() > px(3000.))), "it is brought into view");
    cx.simulate_input("hello");
    assert_eq!(native.update(cx, |n, cx| n.leaf(key).unwrap().read(cx).field.as_ref().unwrap().value.clone()), json!("hello"));
}

#[gpui::test]
fn i16_words_from_data_have_an_end(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let many = "word ".repeat(100_000);
    for view in [json!({ "type": "text", "text": "{{d.t}}" }), json!({ "type": "code", "text": "{{d.t}}", "wrap": true }), json!({ "type": "log", "lines": "d.l", "wrap": true, "max": 500 })] {
        let host = widget(view.clone(), json!({ "d": { "t": many, "l": [many, "the newest"] } }), json!({}));
        let (native, cx) = mount(&host, 360., cx);
        let high = f32::from(place(&native, "0", cx).size.height);
        assert!(high < 12_000., "{high}: {view}");
    }
    let long: String = "x".repeat(20_001);
    assert_eq!(crate::look::cut(long.clone()).chars().count(), 20_001);
    assert!(crate::look::cut(long).ends_with("x…"));
    assert_eq!(crate::look::cut("é".repeat(20_000)).chars().count(), 20_000);
}

#[gpui::test]
fn i16_code_builds_the_lines_that_show(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let text = (0..100_000).map(|i| format!("line {i}")).collect::<Vec<_>>().join("\n");
    let host = widget(json!({ "type": "code", "text": "{{d.t}}" }), json!({ "d": { "t": text } }), json!({}));
    let began = std::time::Instant::now();
    let (native, cx) = mount(&host, 360., cx);
    assert!(began.elapsed().as_secs() < 4, "{:?}", began.elapsed());
    assert!(f32::from(place(&native, "0", cx).size.height) >= 100_000. * 18.);
}

#[gpui::test]
fn i26_a_tables_row_is_as_high_as_its_own_cells(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let rows: Vec<Value> = (0..24).map(|i| json!({ "id": i, "n": if i == 20 { "" } else { "some words" }, "tags": vec!["tag"; if i == 20 { 4 } else { 1 }] })).collect();
    let view = json!({ "type": "table", "items": "d.rows", "key": "id", "columns": [{ "key": "id" }, { "key": "n", "cell": { "type": "list", "items": "row.tags" } }] });
    let host = widget(view, json!({ "d": { "rows": rows } }), json!({}));
    let (native, cx) = mount(&host, 560., cx);
    let (tall, next, first, second) = (place(&native, "1@k:20", cx), place(&native, "1@k:21", cx), place(&native, "1@k:0", cx), place(&native, "1@k:1", cx));
    assert!(tall.size.height >= px(4. * 32.), "{tall:?}");
    assert!(next.top() >= tall.bottom(), "{next:?} is under {tall:?}");
    assert!(second.top() - first.top() < px(40.), "and the others no higher than theirs");
}

fn failed_at(native: &Entity<Native>, cx: &mut VisualTestContext) -> Vec<String> {
    let mut all: Vec<String> = native.update(cx, |n, _| n.acts.borrow().failed.keys().map(|k| k.to_string()).collect());
    all.sort();
    all
}

#[gpui::test]
fn i19_every_row_that_failed_says_so(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let act = run_id();
    let rows = |ids: &[&str]| json!({ "rows": ids.iter().map(|i| json!({ "id": i, "n": format!("Row {i}"), "title": i })).collect::<Vec<_>>() });
    let all = [
        json!({ "type": "list", "items": "d.rows", "key": "id", "title": "{{row.n}}", "action": act }),
        json!({ "type": "checklist", "items": "d.rows", "key": "id", "text": "{{row.n}}", "action": act }),
        json!({ "type": "table", "items": "d.rows", "key": "id", "columns": [{ "key": "n" }], "action": act }),
        json!({ "type": "graph", "nodes": "d.rows", "action": act }),
    ];
    for view in all {
        let host = widget(view.clone(), json!({ "d": rows(&["a", "b", "c"]) }), json!({}));
        let (native, cx) = mount(&host, 560., cx);
        let high = |cx: &mut VisualTestContext| f32::from(place(&native, "0", cx).size.height);
        let press = |id: &str, cx: &mut VisualTestContext| {
            let row = crate::eval::keyed(vec![json!({ "id": id, "n": format!("Row {id}"), "title": id })], Some("id")).remove(0);
            host.fail_on("run", "it is away");
            cx.update(|_, cx| native.update(cx, |n, cx| n.pressed(crate::leaf::Press { node: 0, key: format!("0/{}", row.key).into(), row: Some(row), owner: "0".into() }, cx)));
            cx.run_until_parked();
        };
        let none = high(cx);
        press("a", cx);
        let one = high(cx);
        press("c", cx);
        assert_eq!(failed_at(&native, cx), ["0/k:a", "0/k:c"], "{view}");
        assert!(one > none + 20., "{view}");
        assert_eq!(high(cx) - one, one - none, "two rows, two lines: {view}");
        // One goes, and what failed of it.
        push(&host, "d", rows(&["b", "c"]), cx);
        assert_eq!(failed_at(&native, cx), ["0/k:c"], "{view}");
        push(&host, "d", rows(&["b"]), cx);
        assert_eq!(failed_at(&native, cx), Vec::<String>::new(), "{view}");
        push(&host, "d", rows(&["a", "b", "c"]), cx);
        assert_eq!(high(cx), none, "and it does not come back with its row: {view}");
    }
}

#[gpui::test]
fn i19_a_row_known_by_its_place_takes_its_failure_along(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let lists = [
        (json!({ "type": "list", "items": "d.rows", "title": "{{row}}", "action": run_id() }), "0", "0/i:1", "0/i:2"),
        (json!({ "type": "list", "items": "d.rows", "item": [{ "type": "button", "label": "Go", "action": run_id() }] }), "1@i:1", "1@i:1", "1@i:2"),
        (json!({ "type": "table", "items": "d.rows", "columns": [{ "key": "n", "cell": { "type": "button", "label": "Go", "action": run_id() } }] }), "0", "1@i:1", "1@i:2"),
    ];
    for (view, owner, was, then) in lists {
        let row = |t: &str| if owner == "0" && was.starts_with('0') { json!(t) } else { json!({ "n": t }) };
        let rows = |all: &[&str]| json!({ "rows": all.iter().map(|t| row(t)).collect::<Vec<_>>() });
        let host = widget(view.clone(), json!({ "d": rows(&["x", "y", "z"]) }), json!({}));
        let (native, cx) = mount(&host, 560., cx);
        host.fail_on("run", "it is away");
        let r = crate::eval::keyed(vec![row("x"), row("y")], None).remove(1);
        let node = if was.starts_with('0') { 0 } else { 1 };
        cx.update(|_, cx| native.update(cx, |n, cx| n.pressed(crate::leaf::Press { node, key: was.into(), row: Some(r), owner: owner.into() }, cx)));
        cx.run_until_parked();
        assert_eq!(failed_at(&native, cx), [was], "{view}");
        push(&host, "d", rows(&["new", "x", "y", "z"]), cx);
        assert_eq!(failed_at(&native, cx), [then], "{view}");
        push(&host, "d", rows(&["x", "z", "v", "w"]), cx);
        assert_eq!(failed_at(&native, cx), Vec::<String>::new(), "{view}");
    }
}

#[gpui::test]
fn i19_the_first_bad_field_is_the_first_one_seen(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "form", "submit": { "label": "Send", "action": run_id() }, "children": [{ "type": "list", "items": "d.rows", "item": [{ "type": "input", "id": "q", "label": "Q", "required": true }] }] });
    let host = widget(view, json!({ "d": { "rows": (0..12).collect::<Vec<_>>() } }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    for i in 0..2 { cx.update(|_, cx| native.update(cx, |n, cx| n.leaf(&format!("2@i:{i}")).unwrap().clone().update(cx, |l, cx| l.put_in(json!("ok"), cx)))); }
    cx.update(|_, cx| native.update(cx, |n, cx| n.submit("0".into(), cx)));
    cx.run_until_parked();
    let has: Vec<usize> = cx.update(|window, cx| { let n = native.read(cx); (0..12).filter(|i| n.leaf(&format!("2@i:{i}")).unwrap().read(cx).held(window, cx)).collect() });
    assert_eq!(has, [2]);
}

#[gpui::test]
fn i20_a_section_opens_in_its_time_once(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let body = json!([{ "type": "text", "text": "One" }, { "type": "text", "text": "Two" }, { "type": "text", "text": "Three" }]);
    let views = [
        json!({ "type": "section", "title": "More", "collapsible": true, "collapsed": true, "children": body }),
        json!({ "type": "accordion", "items": [{ "title": "More", "view": { "type": "stack", "children": body } }] }),
    ];
    for (still, view) in [false, true].into_iter().flat_map(|s| views.iter().map(move |v| (s, v))) {
        cx.update(|cx| cx.set_reduce_motion(still));
        let host = widget(view.clone(), json!({ "n": 1 }), json!({}));
        let (native, cx) = mount(&host, 360., cx);
        let high = |cx: &mut VisualTestContext| native.update(cx, |n, _| n.high.get());
        let frame = |ms: u64, cx: &mut VisualTestContext| { cx.executor().advance_clock(std::time::Duration::from_millis(ms)); let n = cx.update(|window, cx| window.simulate_next_frame(cx)); cx.run_until_parked(); n };
        let shut = high(cx);
        click(20., 14., cx);
        if still {
            assert!(high(cx) > shut + 60., "at once: {view}");
            assert_eq!(frame(20, cx), 0, "{view}");
            continue;
        }
        assert!(high(cx) < shut + 5., "{view}");
        frame(40, cx);
        let mid = high(cx);
        assert!(mid > shut + 5., "{mid}: {view}");
        frame(90, cx);
        let open = high(cx);
        assert!(open > mid && open > shut + 60., "{open}: {view}");
        frame(20, cx);
        assert_eq!((frame(20, cx), high(cx)), (0, open), "and then it is still: {view}");
        // Something else changes: it does not open again.
        cx.update(|_, cx| native.update(cx, |_, cx| cx.notify()));
        cx.run_until_parked();
        assert_eq!((high(cx), frame(20, cx)), (open, 0));
    }
}

// ─── Small ───

#[gpui::test]
fn i21_a_hint_that_reads_data_goes_with_it(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = widget(json!({ "type": "input", "id": "q", "label": "Q", "placeholder": "Like {{d.x}}" }), json!({ "d": { "x": "tea" } }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let hint = |cx: &mut VisualTestContext| native.update(cx, |n, cx| n.leaf("0").unwrap().read(cx).field.as_ref().unwrap().hint.to_string());
    assert_eq!(hint(cx), "Like tea");
    push(&host, "d", json!({ "x": "milk" }), cx);
    assert_eq!(hint(cx), "Like milk");
}

#[gpui::test]
fn i22_past_the_most_the_caret_stays(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = widget(json!({ "type": "input", "id": "q", "label": "Q", "maxLength": 6 }), json!({}), json!({ "q": "abcdé" }));
    let (native, cx) = mount(&host, 360., cx);
    focus(&native, "q", cx);
    let st = native.update(cx, |n, cx| n.leaf("0").unwrap().read(cx).box_of().unwrap());
    cx.update(|_, cx| st.update(cx, |st, cx| st.set_selected_range(2..2, cx)));
    for c in ["x", "y"] { cx.simulate_input(c); cx.run_until_parked(); }
    assert_eq!(st.read_with(cx, |st, _| (st.value().to_string(), st.cursor())), ("abxcdé".to_string(), 3), "the second had no room");
    assert_eq!(field(&native, "q", cx).0, json!("abxcdé"));
    // Pasted: as much of it as fits.
    cx.update(|_, cx| st.update(cx, |st, cx| st.set_selected_range(1..3, cx)));
    cx.simulate_input("12345");
    cx.run_until_parked();
    assert_eq!(st.read_with(cx, |st, _| (st.value().to_string(), st.cursor())), ("a12cdé".to_string(), 3));
}

#[gpui::test]
fn i23_what_was_typed_while_the_form_went_stays(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    for reset in [false, true] {
        let form = json!({ "type": "form", "reset": reset, "submit": { "label": "Send" }, "children": [{ "type": "input", "id": "a", "label": "A" }, { "type": "input", "id": "b", "label": "B" }] });
        let host = widget(form, json!({}), json!({}));
        let (native, cx) = mount(&host, 360., cx);
        let key = |id: &str, cx: &mut VisualTestContext| native.update(cx, |n, cx| n.leaf_of(id, "").unwrap().read(cx).hand.key.to_string());
        let (a, b) = (key("a", cx), key("b", cx));
        let typed = |k: &str, t: &str, cx: &mut VisualTestContext| { cx.update(|_, cx| native.update(cx, |n, cx| n.leaf(k).unwrap().clone().update(cx, |l, cx| l.type_in(t, cx)))); cx.run_until_parked(); };
        typed(&a, "one", cx);
        typed(&b, "two", cx);
        host.delay.set(1000);
        cx.update(|_, cx| native.update(cx, |n, cx| n.submit("0".into(), cx)));
        wait(200, cx);
        typed(&a, "one more", cx);
        wait(1200, cx);
        assert_eq!(draft(&native, &a, cx), Some(json!("one more")), "reset: {reset}");
        assert_eq!(draft(&native, &b, cx), Some(if reset { Value::Null } else { json!("two") }), "reset: {reset}");
        let dirty = |k: &str, cx: &mut VisualTestContext| native.update(cx, |n, cx| n.leaf(k).unwrap().read(cx).field.as_ref().unwrap().dirty);
        assert_eq!((dirty(&a, cx), dirty(&b, cx)), (true, false), "reset: {reset}");
    }
}

#[gpui::test]
fn i28_a_slider_let_go_unheard_is_let_go(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = widget(json!({ "type": "slider", "id": "s", "label": "S", "min": 0, "max": 100 }), json!({}), json!({ "s": 0 }));
    let (native, cx) = mount(&host, 360., cx);
    let low = f32::from(place(&native, "0", cx).bottom()) - 10.;
    let to = |x: f32| point(px(x), px(low));
    cx.simulate_mouse_move(to(100.), None, Modifiers::default());
    cx.simulate_mouse_down(to(100.), gpui::MouseButton::Left, Modifiers::default());
    cx.simulate_mouse_move(to(180.), Some(gpui::MouseButton::Left), Modifiers::default());
    cx.run_until_parked();
    assert_eq!(field(&native, "s", cx).0, json!(50));
    // The button came up outside the window; then the pointer is back.
    cx.simulate_mouse_move(to(300.), None, Modifiers::default());
    cx.run_until_parked();
    assert_eq!(host.stored("s"), Some(json!(50)), "it saved what it was at");
    cx.update(|_, cx| host.set("s", json!(20), cx));
    cx.run_until_parked();
    assert_eq!(field(&native, "s", cx).0, json!(20), "and hears of others again");
}

#[gpui::test]
fn i26_what_does_not_show_in_a_cell_takes_no_room(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let hidden = json!({ "type": "text", "text": "x", "show": "row.no" });
    let table = |kids: Value| json!({ "type": "table", "items": [{ "a": 1 }, { "a": 2 }], "columns": [{ "key": "a", "cell": { "type": "stack", "children": kids } }] });
    let mut high = vec![];
    for kids in [json!([{ "type": "text", "text": "A few words" }]), json!([{ "type": "text", "text": "A few words" }, hidden, hidden, hidden])] {
        let host = widget(table(kids), json!({}), json!({}));
        let (native, cx) = mount(&host, 560., cx);
        high.push(f32::from(place(&native, "0", cx).size.height));
    }
    assert_eq!(high, [96., 96.], "a head and two rows of one line");
}

/// A log's own `show` is how many lines it shows, not a condition.
#[gpui::test]
fn a_log_with_a_number_in_show_is_drawn(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let log = |n: u32| json!({ "type": "stack", "children": [{ "type": "log", "lines": "d.lines", "show": n }] });
    let mut high = vec![];
    for n in [1, 3] {
        let host = widget(log(n), json!({ "d": { "lines": ["alpha", "beta", "gamma"] } }), json!({}));
        let (native, cx) = mount(&host, 560., cx);
        high.push(f32::from(at(&native, "1", cx).size.height));
    }
    assert!(high[0] > 0. && high[1] > high[0], "one line, then three: {high:?}");
}
