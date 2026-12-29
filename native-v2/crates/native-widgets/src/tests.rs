//! Copies drawn in a window with no screen: every sample at the three
//! widths, and what is drawn again when a value changes.

use crate::host::{Do, Doc, Place};
use crate::runtime::Native;
use crate::samples::{self, Memory, COMPONENTS, EXAMPLES};
use core::prelude::v1::test;
use crundi_core::driver;
use gpui::{point, px, size, Context, Entity, IntoElement, Modifiers, ParentElement as _, Render, Styled as _, TestAppContext, VisualTestContext, Window};
use serde_json::{json, Value};
use std::rc::Rc;
use std::sync::Mutex;

/// The counts are the process's: a test that reads them is alone.
static ALONE: Mutex<()> = Mutex::new(());
pub(crate) fn alone() -> std::sync::MutexGuard<'static, ()> { ALONE.lock().unwrap_or_else(|e| e.into_inner()) }

struct Bench { native: Entity<Native>, wide: f32 }
impl Render for Bench {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { gpui::div().w(px(self.wide)).flex().flex_col().child(self.native.clone()) }
}

pub(crate) fn init(cx: &mut TestAppContext) {
    cx.update(|cx| {
        gpui_component::init(cx);
        crundi_theme::init(cx);
        crundi_widgets::init(cx);
    });
}

pub(crate) fn mount<'a>(host: &Rc<Memory>, wide: f32, cx: &'a mut TestAppContext) -> (Entity<Native>, &'a mut VisualTestContext) {
    let native = cx.update(|cx| host.mount(Place::Tab, cx));
    let n = native.clone();
    let (_, cx) = cx.add_window_view(move |_, _| Bench { native: n, wide });
    cx.simulate_resize(size(px(1000.), px(3000.)));
    // Focus comes and goes only in the window in front.
    cx.update(|window, _| window.activate_window());
    cx.run_until_parked();
    (native, cx)
}

pub(crate) fn count(name: &str) -> u64 { driver::renders().get(name).and_then(Value::as_u64).unwrap_or(0) }
/// How many times each part drew while `f` ran.
pub(crate) fn drawn(cx: &mut VisualTestContext, f: impl FnOnce(&mut VisualTestContext)) -> Vec<(String, u64)> {
    let before = driver::renders();
    f(cx);
    cx.run_until_parked();
    let mut out: Vec<(String, u64)> = driver::renders().as_object().unwrap().iter().filter(|(k, _)| k.starts_with("nw:") && *k != "nw:view")
        .map(|(k, n)| (k.clone(), n.as_u64().unwrap() - before.get(k).and_then(Value::as_u64).unwrap_or(0))).filter(|(_, n)| *n > 0).collect();
    out.sort();
    out
}

pub(crate) fn widget(view: Value, data: Value, store: Value) -> Rc<Memory> {
    let sources: serde_json::Map<String, Value> = data.as_object().unwrap().keys().map(|k| (k.clone(), json!({}))).collect();
    let mut doc = Doc::of_manifest("test/one", &json!({ "sources": sources, "view": view, "state": { "a": 1, "open": true } }));
    doc.now = Some(1_766_145_600_000);
    doc.utc = true;
    Memory::new(doc, data, store)
}

#[gpui::test]
fn every_sample_draws_at_every_width(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let all = COMPONENTS.iter().map(|c| format!("components/{c}")).chain(EXAMPLES.iter().map(|e| format!("examples/{e}")));
    for name in all {
        let sample = samples::read(&name).unwrap_or_else(|| panic!("no sample {name}"));
        for wide in [360., 560., 960.] {
            let host = Memory::sample(&name, &sample);
            let (native, cx) = mount(&host, wide, cx);
            let h = native.update(cx, |n, _| n.wide.get());
            assert_eq!(h, wide, "{name}");
            let high = native.update(cx, |n, _| n.high.get());
            assert!(high > 0., "{name} at {wide} drew nothing");
        }
    }
}

#[gpui::test]
fn a_value_redraws_only_what_shows_it(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [
        { "type": "metric", "label": "CPU", "value": "cpu.now" },
        { "type": "text", "text": "Up {{mem.up}}" },
        { "type": "card", "header": { "title": "{{mem.name}}" }, "children": [{ "type": "badge", "text": "{{mem.state}}" }, { "type": "list", "items": "mem.rows", "title": "{{row.t}}" }] },
        { "type": "progress", "value": "cpu.now" },
        { "type": "checklist", "items": [{ "id": 1, "text": "a" }], "bind": "store.done" },
    ] });
    let host = widget(view, json!({ "cpu": { "now": 4 }, "mem": { "up": 1, "name": "x", "state": "ok", "rows": [{ "t": "a" }] } }), json!({}));
    let (native, cx) = mount(&host, 560., cx);
    let one = |s: &str| (s.to_string(), 1);
    assert_eq!(drawn(cx, |cx| cx.update(|_, cx| host.push("cpu", json!({ "now": 5 }), cx))), [one("nw:metric"), one("nw:progress")]);
    assert_eq!(drawn(cx, |cx| cx.update(|_, cx| host.push("cpu", json!({ "now": 5 }), cx))), [], "the same again");
    assert_eq!(drawn(cx, |cx| cx.update(|_, cx| host.push("mem", json!({ "up": 2, "name": "x", "state": "ok", "rows": [{ "t": "a" }] }), cx))), [one("nw:text")], "what came out the same");
    assert_eq!(drawn(cx, |cx| cx.update(|_, cx| host.push("mem", json!({ "up": 2, "name": "y", "state": "ok", "rows": [{ "t": "a" }] }), cx))), [], "a card's title alone");
    assert_eq!(drawn(cx, |cx| cx.update(|_, cx| native.update(cx, |n, cx| n.set_key("store.done", json!([1]), Box::new(|_, _| {}), cx)))), [one("nw:checklist")]);
    assert_eq!(host.stored("done"), Some(json!([1])));
    // A state key nobody reads.
    assert_eq!(drawn(cx, |cx| cx.update(|_, cx| native.update(cx, |n, cx| n.set_key("state.a", json!(9), Box::new(|_, _| {}), cx)))), []);
    // Nothing moves by itself.
    let still = count("nw:view");
    cx.executor().advance_clock(std::time::Duration::from_secs(120));
    cx.run_until_parked();
    assert_eq!(count("nw:view"), still);
}

#[gpui::test]
fn a_press_runs_its_actions_in_order_and_says_what_failed(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "button", "label": "Send", "action": [{ "kind": "set", "key": "store.sent", "value": true }, { "kind": "emit", "name": "go", "payload": { "n": "{{state.a}}" } }, { "kind": "prompt", "text": "Hello {{state.a}}" }] });
    let host = widget(view, json!({}), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let press = |cx: &mut VisualTestContext| { cx.simulate_click(point(px(20.), px(16.)), Modifiers::default()); cx.run_until_parked(); };
    press(cx);
    assert_eq!(host.stored("sent"), Some(json!(true)));
    assert_eq!(*host.asked.borrow(), [Do::Event { name: "go".into(), payload: json!({ "n": 1 }) }, Do::Prompt { text: "Hello 1".into(), attach: vec![] }]);
    assert!(native.update(cx, |n, _| n.acts.borrow().busy.is_empty() && n.acts.borrow().failed.is_empty()));
    // The store takes the first, then Claude cannot be told.
    native.update(cx, |n, _| n.acts.borrow_mut().busy.clear());
    host.asked.borrow_mut().clear();
    let high = native.update(cx, |n, _| n.high.get());
    host.fail_on("event", "the server cannot be reached");
    press(cx);
    assert_eq!(host.asked.borrow().len(), 1, "it stops there");
    let said: Vec<String> = native.update(cx, |n, _| n.acts.borrow().failed.values().map(|w| w.to_string()).collect());
    assert_eq!(said, ["Saved, but could not tell Claude: the server cannot be reached"]);
    assert!(native.update(cx, |n, _| n.high.get()) > high, "the line is under the button");
}

#[gpui::test]
fn tabs_sections_and_rows_do_what_they_say(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "section", "title": "One", "collapsible": true, "children": [{ "type": "list", "items": "d.rows", "key": "id", "title": "{{row.t}}", "action": { "kind": "set", "key": "store.at", "value": "{{row.id}}" } }] });
    let host = widget(view, json!({ "d": { "rows": [{ "id": "a", "t": "A" }, { "id": "b", "t": "B" }] } }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let open = native.update(cx, |n, _| n.high.get());
    assert_eq!(open, 28. + 8. + 64.);
    cx.simulate_click(point(px(40.), px(28. + 8. + 32. + 16.)), Modifiers::default());
    cx.run_until_parked();
    assert_eq!(host.stored("at"), Some(json!("b")));
    cx.simulate_click(point(px(40.), px(14.)), Modifiers::default());
    cx.run_until_parked();
    assert_eq!(native.update(cx, |n, _| n.high.get()), 28.);
}

/// A field by its id, its draft and what it says under itself.
pub(crate) fn field(native: &Entity<Native>, id: &str, cx: &mut VisualTestContext) -> (Value, bool, Option<String>, &'static str) {
    native.update(cx, |n, cx| { let l = n.leaf_of(id, "").unwrap(); let f = l.read(cx).field.as_ref().unwrap(); (f.value.clone(), f.dirty, f.error.as_ref().map(|e| e.to_string()), f.status) })
}
pub(crate) fn focus(native: &Entity<Native>, id: &str, cx: &mut VisualTestContext) {
    native.update(cx, |n, cx| n.leaf_of(id, "").unwrap().update(cx, |l, cx| l.take_focus(cx)));
    cx.run_until_parked();
}
pub(crate) fn wait(ms: u64, cx: &mut VisualTestContext) { cx.executor().advance_clock(std::time::Duration::from_millis(ms)); cx.run_until_parked(); }

#[gpui::test]
fn a_field_saves_once_the_person_stops(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [{ "type": "input", "id": "name", "label": "Name" }, { "type": "text", "text": "{{store.name}}" }, { "type": "text", "text": "other" }, { "type": "input", "id": "two", "label": "Two" }] });
    let host = widget(view, json!({}), json!({ "name": "A" }));
    let (native, cx) = mount(&host, 360., cx);
    assert_eq!(field(&native, "name", cx), (json!("A"), false, None, ""));
    focus(&native, "name", cx);
    // The first key turns the window's focus marks on, which draws it all once.
    cx.simulate_input("d");
    let typed = drawn(cx, |cx| cx.simulate_input("a"));
    assert!(typed.iter().all(|(k, _)| k == "nw:input"), "only the field draws while it is typed in: {typed:?}");
    assert_eq!(field(&native, "name", cx).0, json!("Ada"));
    wait(700, cx);
    assert_eq!(host.stored("name"), Some(json!("A")), "not yet");
    // Another copy's value does not take the draft away.
    cx.update(|_, cx| host.set("name", json!("B"), cx));
    cx.run_until_parked();
    assert_eq!(field(&native, "name", cx).0, json!("Ada"));
    wait(150, cx);
    assert_eq!(host.stored("name"), Some(json!("Ada")));
    assert_eq!(field(&native, "name", cx), (json!("Ada"), false, None, ""), "a quick save says nothing");
    // A save that fails keeps the words; the next one takes the line away.
    host.fail_on("store", "the server cannot be reached");
    cx.simulate_input("x");
    focus(&native, "two", cx);
    assert_eq!(field(&native, "name", cx), (json!("Adax"), true, Some("Not saved: the server cannot be reached".into()), ""));
    host.delay.set(1000);
    focus(&native, "name", cx);
    cx.simulate_input("y");
    cx.simulate_keystrokes("enter");
    assert_eq!(field(&native, "name", cx).3, "");
    wait(450, cx);
    assert_eq!(field(&native, "name", cx).3, "Saving…");
    wait(600, cx);
    assert_eq!(field(&native, "name", cx), (json!("Adaxy"), false, None, "Saved"));
    wait(3100, cx);
    assert_eq!(field(&native, "name", cx).3, "");
    // Not at it any more, it shows what is saved elsewhere.
    host.delay.set(0);
    focus(&native, "two", cx);
    cx.update(|_, cx| host.set("name", json!("C"), cx));
    cx.run_until_parked();
    assert_eq!(field(&native, "name", cx).0, json!("C"));
}

#[gpui::test]
fn a_form_checks_saves_and_sends(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let sample = samples::read("components/form").unwrap();
    let host = Memory::sample("form", &sample);
    let (native, cx) = mount(&host, 360., cx);
    let form = native.update(cx, |n, _| { let k = n.leaf_of("name", "").map(|_| ()); assert!(k.is_some()); crate::model::key_of(0, "") });
    let send = |cx: &mut VisualTestContext| { let f = form.clone(); native.update(cx, |n, cx| n.submit(f, cx)); cx.run_until_parked(); };
    send(cx);
    assert_eq!(field(&native, "name", cx).2.as_deref(), Some("Fill this in first"));
    assert_eq!(field(&native, "qty", cx).2, None, "it may be left out");
    assert_eq!(field(&native, "size", cx).2.as_deref(), Some("Choose one first"));
    assert!(matches!(host.asked.borrow()[..], [Do::Focus { at }] if at.size.width == px(360.)));
    host.asked.borrow_mut().clear();
    // The first field has the keys: what is typed goes there, and Enter sends.
    cx.simulate_input("Ada");
    assert_eq!(field(&native, "name", cx).2, None, "typing takes the line away");
    focus(&native, "qty", cx);
    cx.simulate_input("12");
    wait(2000, cx);
    assert_eq!(host.stored("order"), None, "a form's fields are not saved one by one");
    let at = native.update(cx, |n, cx| n.leaf_of("size", "").unwrap().read(cx).at.get());
    cx.simulate_click(point(at.left() + px(30.), at.top() + px(18. + 4. + 14.)), Modifiers::default());
    cx.run_until_parked();
    assert_eq!(field(&native, "size", cx).0, json!("s"));
    focus(&native, "qty", cx);
    cx.simulate_keystrokes("enter");
    assert_eq!(field(&native, "qty", cx).2.as_deref(), Some("Enter a number from 1 to 10"));
    assert!(host.stored("order").is_none());
    host.asked.borrow_mut().clear();
    cx.simulate_keystrokes("backspace backspace 3 enter");
    cx.run_until_parked();
    assert_eq!(host.stored("order"), Some(json!({ "name": "Ada", "qty": 3, "size": "s" })));
    assert_eq!(*host.asked.borrow(), [Do::Event { name: "order".into(), payload: json!({ "name": "Ada", "qty": 3 }) }]);
    assert_eq!(field(&native, "name", cx).0, Value::Null, "reset");
    // What failed is said under the button, with what was done.
    for (id, v) in [("name", json!("Bo")), ("size", json!("m"))] { native.update(cx, |n, cx| n.leaf_of(id, "").unwrap().update(cx, |l, cx| l.put_in(v, cx))); }
    host.fail_on("event", "the server cannot be reached");
    send(cx);
    assert_eq!(native.update(cx, |n, _| n.acts.borrow().failed.values().map(|w| w.to_string()).collect::<Vec<_>>()), ["Saved, but could not tell Claude: the server cannot be reached"]);
}

#[gpui::test]
fn every_input_is_reached_by_keys(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [
        { "type": "switch", "id": "on", "label": "On" }, { "type": "slider", "id": "level", "label": "Level", "min": 0, "max": 10 }, { "type": "rating", "id": "stars", "label": "Stars" },
        { "type": "color", "id": "tint", "label": "Tint" }, { "type": "choice", "id": "size", "label": "Size", "options": [{ "value": "s", "label": "S" }, { "value": "m", "label": "M" }] },
        { "type": "stepper", "id": "n", "label": "N", "min": 1, "max": 5 }, { "type": "choice", "id": "tags", "label": "Tags", "multiple": true, "options": [{ "value": 1, "label": "One" }, { "value": 2, "label": "Two" }] },
    ] });
    let host = widget(view, json!({}), json!({ "level": 4, "size": "s" }));
    let (native, cx) = mount(&host, 360., cx);
    // Pressed and let go, as a keyboard does it: a button acts on the second.
    let mut keys = |id: &str, keys: &'static str| {
        focus(&native, id, cx);
        for k in keys.split(' ') {
            cx.simulate_keystrokes(k);
            cx.simulate_event(gpui::KeyUpEvent { keystroke: gpui::Keystroke::parse(k).unwrap() });
        }
        cx.run_until_parked();
        host.stored(id)
    };
    assert_eq!(keys("on", "space"), Some(json!(true)));
    assert_eq!(keys("level", "right"), Some(json!(5)));
    assert_eq!(keys("level", "end"), Some(json!(10)));
    assert_eq!(keys("size", "right"), Some(json!("s")), "an arrow moves the keys and chooses nothing");
    assert_eq!(keys("size", "right enter"), Some(json!("m")));
    assert_eq!(keys("tags", "enter"), Some(json!([1])));
    assert_eq!(keys("tags", "enter"), Some(json!([])));
    assert_eq!(keys("tint", "enter"), Some(json!("series-1")));
    assert_eq!(keys("stars", "enter"), Some(json!(1)));
    assert_eq!(keys("n", "9 enter"), Some(json!(5)), "kept to its limits");
}

#[gpui::test]
fn tab_goes_through_the_fields_in_order(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [
        { "type": "input", "id": "name", "label": "Name" }, { "type": "choice", "id": "size", "label": "Size", "options": [{ "value": "s", "label": "S" }, { "value": "m", "label": "M" }] },
        { "type": "switch", "id": "on", "label": "On" }, { "type": "slider", "id": "level", "label": "Level", "min": 0, "max": 10 },
        { "type": "choice", "id": "one", "label": "One", "multiple": true, "options": [{ "value": 1, "label": "One" }] }, { "type": "rating", "id": "stars", "label": "Stars" },
    ] });
    let host = widget(view, json!({}), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    focus(&native, "name", cx);
    let mut at = vec![];
    for _ in 0..5 {
        cx.update(|window, cx| window.focus_next(cx));
        cx.run_until_parked();
        let on = cx.update(|window, cx| ["size", "on", "level", "one", "stars"].into_iter().find(|i| native.read(cx).leaf_of(i, "").is_some_and(|l| l.read(cx).field.as_ref().unwrap().has_keys(window))));
        at.extend(on);
    }
    assert_eq!(at, ["size", "on", "level", "one", "stars"]);
}

#[gpui::test]
fn a_chart_says_what_is_under_the_pointer(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [
        { "type": "chart", "kind": "bar", "items": "run.rows", "x": "d", "series": [{ "name": "In", "y": "a" }, { "name": "Out", "y": "b" }] },
        { "type": "text", "text": "Up {{run.up}}" },
    ] });
    let rows = |last: i64| json!([{ "d": "Mon", "a": 4, "b": 2 }, { "d": "Tue", "a": 8, "b": last }]);
    let host = widget(view, json!({ "run": { "up": 1, "rows": rows(3) } }), json!({}));
    let (_, cx) = mount(&host, 560., cx);
    let one = |s: &str| (s.to_string(), 1);
    let go = |x: f32, y: f32| move |cx: &mut VisualTestContext| cx.simulate_mouse_move(point(px(x), px(y)), None, Modifiers::default());
    assert_eq!(drawn(cx, go(150., 80.)), [one("nw:tip")], "over it, what is said over it alone");
    assert_eq!(drawn(cx, go(151., 90.)), [], "the same bar");
    assert_eq!(drawn(cx, go(150., 80.)), [], "the same place again");
    assert_eq!(drawn(cx, go(150., 900.)), [one("nw:tip")], "and away");
    assert_eq!(drawn(cx, go(160., 900.)), []);
    assert_eq!(drawn(cx, |cx| cx.update(|_, cx| host.push("run", json!({ "up": 1, "rows": rows(5) }), cx))), [one("nw:chart")]);
}

#[gpui::test]
fn a_graphs_node_is_pressed_by_keys_too(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "graph", "nodes": [{ "id": "a", "title": "Plan" }, { "id": "b", "title": "Build", "sub": "running", "tone": "ok" }], "edges": [{ "from": "a", "to": "b", "label": "then" }], "action": { "kind": "prompt", "text": "Tell me of {{row.id}}" } });
    let host = widget(view, json!({}), json!({}));
    let (_, cx) = mount(&host, 560., cx);
    cx.simulate_click(point(px(30.), px(30.)), Modifiers::default());
    cx.run_until_parked();
    assert_eq!(*host.asked.borrow(), [Do::Prompt { text: "Tell me of a".into(), attach: vec![] }]);
    cx.simulate_keystrokes("tab tab enter");
    cx.simulate_event(gpui::KeyUpEvent { keystroke: gpui::Keystroke::parse("enter").unwrap() });
    cx.run_until_parked();
    assert_eq!(host.asked.borrow().len(), 2);
}

struct Bar(Entity<crate::ChipFace>);
impl Render for Bar {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { gpui::div().flex().child(self.0.clone()) }
}

#[gpui::test]
fn a_chip_is_drawn_again_for_its_own_values(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let mut doc = Doc::of_manifest("test/chip", &json!({ "sources": { "ci": {} }, "view": { "type": "text", "text": "x" }, "chip": { "view": [
        { "type": "icon", "name": "bolt" }, { "type": "badge", "text": "{{ci.state}}", "dot": true }, { "type": "text", "text": "{{ci.long}}" }, { "type": "progress", "value": "ci.pct" },
        { "type": "chart", "kind": "spark", "series": [{ "values": "ci.runs" }] }, { "type": "text", "text": "late", "show": "ci.late" },
    ] } }));
    doc.now = Some(1_766_145_600_000);
    let ci = |state: &str, note: &str| json!({ "state": state, "long": "a very long line of words that has no room in the bar", "pct": 40, "runs": [1, 3, 2], "note": note });
    let host = Memory::new(doc, json!({ "ci": ci("ok", "") }), json!({}));
    let face = cx.update(|cx| crate::chip_face(host.clone(), cx));
    let f = face.clone();
    let (_, cx) = cx.add_window_view(move |_, _| Bar(f));
    cx.run_until_parked();
    let push = |v: Value| { let (host, face) = (host.clone(), face.clone()); move |cx: &mut VisualTestContext| cx.update(|_, cx| { host.push("ci", v, cx); face.update(cx, |f, cx| f.data_changed("ci", cx)); }) };
    assert_eq!(drawn(cx, push(ci("failed", ""))), [("nw:chip".to_string(), 1)]);
    assert_eq!(drawn(cx, push(ci("failed", "nobody reads this"))), []);
}

#[gpui::test]
fn a_sound_is_the_hosts_to_play(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "button", "label": "Play", "action": [{ "kind": "sound", "sound": "chime" }, { "kind": "sound", "src": "store.memo", "maxSeconds": 60 }] });
    let host = widget(view, json!({}), json!({ "memo": { "ref": "files/memo.m4a" } }));
    let (native, cx) = mount(&host, 360., cx);
    cx.simulate_click(point(px(20.), px(16.)), Modifiers::default());
    cx.run_until_parked();
    assert_eq!(*host.asked.borrow(), [Do::Sound { name: Some("chime".into()), file: String::new(), seconds: 10. }, Do::Sound { name: None, file: "files/memo.m4a".into(), seconds: 10. }]);
    assert!(native.update(cx, |n, _| n.acts.borrow().failed.is_empty()));
}

#[gpui::test]
fn downloads_are_made_from_the_widgets_own_data(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let get = |label: &str, from: Value| json!({ "type": "download", "label": label, "from": from });
    let view = json!({ "type": "stack", "children": [
        get("Rows", json!({ "table": "t", "as": "csv" })), get("Chart", json!({ "chart": "c", "as": "svg" })), get("Picture", json!({ "chart": "c", "as": "png" })), get("Log", json!({ "path": "./logs/{{d.day}}.log" })), get("Away", json!({ "path": "https://a.b/c" })),
        { "type": "table", "id": "t", "items": "d.rows", "columns": [{ "key": "n", "label": "Name" }] },
        { "type": "chart", "id": "c", "kind": "bar", "items": "d.rows", "x": "n", "series": [{ "name": "V", "y": "v" }] },
    ] });
    let host = widget(view, json!({ "d": { "day": "mon", "rows": [{ "n": "a & b", "v": 1 }, { "n": "c", "v": 2 }] } }), json!({}));
    let (native, cx) = mount(&host, 560., cx);
    // Buttons of 28 with 12 between.
    let mut go = |i: usize| { cx.simulate_click(point(px(20.), px(14. + 40. * i as f32)), Modifiers::default()); cx.run_until_parked(); host.asked.borrow_mut().pop() };
    let made = |d: Option<Do>| match d { Some(Do::Download { name, from: crate::Export::Made(b) }) => (name, b.to_vec()), d => panic!("{d:?}") };
    let (name, csv) = made(go(0));
    assert_eq!((name.as_str(), String::from_utf8(csv).unwrap().as_str()), ("t.csv", "Name\r\na & b\r\nc\r\n"));
    let (name, svg) = made(go(1));
    let svg = String::from_utf8(svg).unwrap();
    assert_eq!(name, "c.svg");
    assert!(svg.contains("a &amp; b") && roxmltree::Document::parse(&svg).is_ok(), "{svg}");
    let (name, png) = made(go(2));
    let pic = image::load_from_memory(&png).unwrap();
    assert_eq!((name.as_str(), pic.width()), ("c.png", 1120));
    assert_eq!(go(3), Some(Do::Download { name: "mon.log".into(), from: crate::Export::File("./logs/mon.log".into()) }));
    assert_eq!(go(4), None);
    let said: Vec<String> = native.update(cx, |n, _| n.acts.borrow().failed.values().map(|w| w.to_string()).collect());
    assert_eq!(said, ["Could not download c: a download names a file of the widget or its project, not a web address"]);
}

/// A text kept to one line (`lines: 1`) draws its line breaks as spaces on
/// that line, never as lines over what is under it (vendor/gpui PATCH.md (m), F58).
#[gpui::test]
fn a_text_kept_to_one_line_lays_its_breaks_out_on_that_line(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let view = json!({ "type": "stack", "children": [
        { "type": "text", "text": "one\ntwo\r\nthree", "lines": 1 },
        { "type": "text", "text": "four\nfive", "lines": 2 },
    ] });
    let host = widget(view, json!({}), json!({}));
    // (Recorded from its first frame: the widget's views are cached after it.)
    gpui::crundi_texts::start();
    let _ = mount(&host, 560., cx);
    let seen = gpui::crundi_texts::take();
    let one = seen.iter().find(|t| t.0.starts_with("one")).expect("the one-line text laid out");
    assert_eq!((one.1.as_str(), one.3), ("one two\u{a0}three", 1), "one line, a space for each break");
    let two = seen.iter().find(|t| t.0.starts_with("four")).expect("the two-line text laid out");
    assert_eq!(two.3, 2, "two lines kept as lines");
}
