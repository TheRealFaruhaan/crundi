//! Copies drawn in a window with no screen: every sample at the three
//! widths, and what is drawn again when a value changes.

use crate::host::{Do, Doc, Place};
use crate::runtime::Native;
use crate::samples::{self, Memory, COMPONENTS, EXAMPLES};
use core::prelude::v1::test;
use crundi_core::driver;
use gpui::{point, px, size, AppContext as _, Context, Entity, IntoElement, Modifiers, ParentElement as _, Render, Styled as _, TestAppContext, VisualTestContext, Window};
use serde_json::{json, Value};
use std::rc::Rc;
use std::sync::Mutex;

/// The counts are the process's: a test that reads them is alone.
static ALONE: Mutex<()> = Mutex::new(());
fn alone() -> std::sync::MutexGuard<'static, ()> { ALONE.lock().unwrap_or_else(|e| e.into_inner()) }

struct Bench { native: Entity<Native>, wide: f32 }
impl Render for Bench {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { gpui::div().w(px(self.wide)).flex().flex_col().child(self.native.clone()) }
}

fn init(cx: &mut TestAppContext) {
    cx.update(|cx| {
        gpui_component::init(cx);
        crundi_theme::init(cx);
        crundi_widgets::init(cx);
    });
}

fn mount<'a>(host: &Rc<Memory>, wide: f32, cx: &'a mut TestAppContext) -> (Entity<Native>, &'a mut VisualTestContext) {
    let native = cx.update(|cx| host.mount(Place::Tab, cx));
    let n = native.clone();
    let (_, cx) = cx.add_window_view(move |_, _| Bench { native: n, wide });
    cx.simulate_resize(size(px(1000.), px(3000.)));
    cx.run_until_parked();
    (native, cx)
}

fn count(name: &str) -> u64 { driver::renders().get(name).and_then(Value::as_u64).unwrap_or(0) }
/// How many times each part drew while `f` ran.
fn drawn(cx: &mut VisualTestContext, f: impl FnOnce(&mut VisualTestContext)) -> Vec<(String, u64)> {
    let before = driver::renders();
    f(cx);
    cx.run_until_parked();
    let mut out: Vec<(String, u64)> = driver::renders().as_object().unwrap().iter().filter(|(k, _)| k.starts_with("nw:") && *k != "nw:view")
        .map(|(k, n)| (k.clone(), n.as_u64().unwrap() - before.get(k).and_then(Value::as_u64).unwrap_or(0))).filter(|(_, n)| *n > 0).collect();
    out.sort();
    out
}

fn widget(view: Value, data: Value, store: Value) -> Rc<Memory> {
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
