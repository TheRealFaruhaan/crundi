//! The player and the rules that play by themselves (Job P), drawn in a
//! window with no screen, their host the one in memory.

use crate::host::{Do, Doc, Place, Track};
use crate::repairs::{at, click, click_part, next, press_key};
use crate::runtime::Native;
use crate::samples::Memory;
use crate::tests::*;
use core::prelude::v1::test;
use gpui::{Entity, TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::rc::Rc;

/// Whether it plays, and its time as it stands.
fn says(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> (bool, String) { native.update(cx, |n, cx| n.leaf(key).unwrap().read(cx).sound.as_ref().unwrap().says()) }
fn asks(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> bool { native.update(cx, |n, cx| n.leaf(key).unwrap().read(cx).sound.as_ref().unwrap().asks()) }
fn failed(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> Option<String> { native.update(cx, |n, cx| n.leaf(key).unwrap().read(cx).sound.as_ref().unwrap().failed.as_ref().map(|f| f.to_string())) }
fn is(on: bool, t: &str) -> (bool, String) { (on, t.into()) }
fn one(kids: Value, store: Value) -> Rc<Memory> { widget(json!({ "type": "stack", "children": kids }), json!({ "d": { "src": "./a.mp3", "open": true, "n": 0 } }), store) }

#[gpui::test]
fn a_sound_plays_pauses_and_ends(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!([{ "type": "audio", "src": "./chime.mp3", "title": "Chime" }, { "type": "text", "text": "other" }]), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    assert_eq!(f32::from(at(&native, "1", cx).size.height), 32.);
    assert_eq!(says(&native, "1", cx), is(false, "0:00"));
    assert!(host.played.borrow().is_empty(), "never by itself");
    click_part(&native, "1", 14., 16., cx);
    assert_eq!(*host.played.borrow(), [Track::File("./chime.mp3".into())]);
    assert_eq!(says(&native, "1", cx), is(true, "0:00 / 1:04"));
    wait(3000, cx);
    assert_eq!(says(&native, "1", cx).1, "0:03 / 1:04");
    // A second's four ticks: only its own row is drawn, and only when it looks different.
    let ticks = drawn(cx, |cx| for _ in 0..8 { wait(250, cx) });
    assert!(ticks.iter().all(|(k, _)| k == "nw:audio"), "{ticks:?}");
    assert!((2..=8).contains(&ticks[0].1), "{ticks:?}");
    // Paused, nothing goes on.
    click_part(&native, "1", 14., 16., cx);
    assert_eq!(says(&native, "1", cx), is(false, "0:05 / 1:04"));
    assert!(!asks(&native, "1", cx));
    assert_eq!(drawn(cx, |cx| wait(5000, cx)), []);
    // On from there, to its end; then from the beginning.
    click_part(&native, "1", 14., 16., cx);
    assert_eq!(host.played.borrow().len(), 1, "the same sound goes on");
    for _ in 0..240 { wait(250, cx); }
    assert_eq!(says(&native, "1", cx), is(false, "1:04 / 1:04"));
    assert!(!asks(&native, "1", cx));
    click_part(&native, "1", 14., 16., cx);
    assert_eq!(says(&native, "1", cx), is(true, "0:00 / 1:04"));
}

#[gpui::test]
fn the_bar_moves_it_by_pointer_and_by_keys(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!([{ "type": "audio", "src": "https://a.b/c.mp3" }]), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    // Before it began there is no place to go to.
    click_part(&native, "1", 200., 16., cx);
    assert_eq!(says(&native, "1", cx), is(false, "0:00"));
    click_part(&native, "1", 14., 16., cx);
    assert_eq!(*host.played.borrow(), [Track::Web("https://a.b/c.mp3".into())]);
    click_part(&native, "1", 36. + 8., 16., cx);
    assert_eq!(says(&native, "1", cx).1, "0:00 / 1:04");
    // Its row: 28, 8, the bar, 8, and "0:00 / 1:04" in 12 mono.
    click_part(&native, "1", 150., 16., cx);
    let (on, t) = says(&native, "1", cx);
    let secs: u32 = t[2..4].parse().unwrap();
    assert!(on && (20..45).contains(&secs), "{t}");
    // Tab reaches the button, then the bar.
    next(cx);
    press_key("space", cx);
    let here = says(&native, "1", cx);
    assert!(!here.0, "Space pauses it");
    next(cx);
    press_key("home", cx);
    assert_eq!(says(&native, "1", cx), is(false, "0:00 / 1:04"));
    press_key("end", cx);
    assert_eq!(says(&native, "1", cx), is(false, "1:04 / 1:04"));
    press_key("pagedown", cx);
    assert_eq!(says(&native, "1", cx), is(false, "0:57 / 1:04"));
}

#[gpui::test]
fn one_sound_at_a_time_and_none_after_its_file_changed(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!([{ "type": "audio", "src": "{{d.src}}" }, { "type": "audio", "src": "./b.mp3", "loop": true }, { "type": "button", "label": "Beep", "action": { "kind": "sound", "sound": "chime" } }, { "type": "audio", "src": "store.none" }]), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    click_part(&native, "1", 14., 16., cx);
    click_part(&native, "2", 14., 16., cx);
    assert_eq!((says(&native, "1", cx).0, says(&native, "2", cx).0), (false, true));
    // One in a loop goes round.
    for _ in 0..280 { wait(250, cx); }
    assert_eq!(says(&native, "2", cx), is(true, "0:06 / 1:04"));
    click_part(&native, "1", 14., 16., cx);
    assert_eq!((says(&native, "1", cx).0, says(&native, "2", cx).0), (true, false));
    click_part(&native, "3", 20., 16., cx);
    assert!(!says(&native, "1", cx).0, "a button's sound stops it too");
    click_part(&native, "1", 14., 16., cx);
    cx.update(|_, cx| host.push("d", json!({ "src": "./c.mp3" }), cx));
    cx.run_until_parked();
    assert_eq!(says(&native, "1", cx), is(false, "0:00"));
    assert!(!asks(&native, "1", cx));
    click_part(&native, "1", 14., 16., cx);
    assert_eq!(host.played.borrow().last(), Some(&Track::File("./c.mp3".into())));
    // Nothing to play: its button is off.
    let n = host.played.borrow().len();
    click_part(&native, "4", 14., 16., cx);
    assert_eq!(host.played.borrow().len(), n);
}

#[gpui::test]
fn what_could_not_play_says_so_and_is_tried_again(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!([{ "type": "audio", "src": "./chime.mp3", "title": "Chime" }]), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    host.fail_on("sound", "");
    click_part(&native, "1", 14., 16., cx);
    assert_eq!(failed(&native, "1", cx).as_deref(), Some("it could not be fetched"));
    assert_eq!(says(&native, "1", cx), is(false, "0:00"));
    let b = at(&native, "1", cx);
    assert!(f32::from(b.size.height) >= 32. + 4. + 32., "the line is under it: {b:?}");
    // Retry, at the end of the line.
    click(f32::from(b.right()) - 30., f32::from(b.bottom()) - 20., cx);
    assert_eq!(failed(&native, "1", cx), None);
    assert!(says(&native, "1", cx).0);
    assert_eq!(f32::from(at(&native, "1", cx).size.height), 32.);
}

#[gpui::test]
fn out_of_view_its_place_is_not_asked(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!([{ "type": "section", "title": "Sound", "collapsible": true, "children": [{ "type": "audio", "src": "./a.mp3" }] }]), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let key = "2";
    click_part(&native, key, 14., 16., cx);
    wait(1000, cx);
    assert!(asks(&native, key, cx));
    // Its section is shut: the sound goes on, its place is not asked.
    click(40., 14., cx);
    for _ in 0..8 { wait(250, cx); }
    assert!(!asks(&native, key, cx));
    assert_eq!(drawn(cx, |cx| wait(5000, cx)), []);
    assert!(says(&native, key, cx).0);
    click(40., 14., cx);
    // It opens in its time.
    wait(400, cx);
    cx.update(|window, cx| window.simulate_next_frame(cx));
    cx.run_until_parked();
    assert!(asks(&native, key, cx), "and again once it shows");
    // The same with the widget hidden.
    native.update(cx, |n, cx| n.set_seen(false, cx));
    for _ in 0..4 { wait(250, cx); }
    assert!(!asks(&native, key, cx));
    native.update(cx, |n, cx| n.set_seen(true, cx));
    cx.run_until_parked();
    assert!(asks(&native, key, cx));

}

// ─── What plays by itself ───

fn ruled(when: Value, data: Value, store: Value) -> Rc<Memory> {
    let sources: serde_json::Map<String, Value> = data.as_object().unwrap().keys().map(|k| (k.clone(), json!({}))).collect();
    let mut doc = Doc::of_manifest("test/rules", &json!({ "sources": sources, "when": when, "view": { "type": "text", "text": "x" }, "state": { "a": 0 } }));
    (doc.now, doc.utc) = (Some(1_766_145_600_000), true);
    Memory::new(doc, data, store)
}
fn failing() -> Value { json!([{ "if": { "path": "demo.state", "eq": "failed" }, "do": [{ "kind": "sound", "sound": "error" }, { "kind": "run", "name": "no" }, { "kind": "speak", "text": "The build {{demo.state}} {{store.n}}" }] }]) }
fn tell(host: &Rc<Memory>, state: &str, cx: &mut VisualTestContext) { cx.update(|_, cx| host.push("demo", json!({ "state": state }), cx)); cx.run_until_parked(); }
/// What was asked for since.
fn heard(host: &Rc<Memory>) -> Vec<String> { host.asked.borrow_mut().drain(..).map(|d| match d { Do::Sound { name, .. } => name.unwrap_or_default(), Do::Speak { text } => text, d => format!("{d:?}") }).collect() }

#[gpui::test]
fn a_rule_plays_as_it_turns_true_and_not_at_first(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = ruled(failing(), json!({ "demo": { "state": "failed" } }), json!({ "n": 1 }));
    host.counts.set(true);
    let (_, cx) = mount(&host, 360., cx);
    assert!(heard(&host).is_empty(), "never at the first values");
    tell(&host, "failed", cx);
    assert!(heard(&host).is_empty(), "it was so already");
    tell(&host, "passed", cx);
    assert!(heard(&host).is_empty());
    tell(&host, "failed", cx);
    assert_eq!(heard(&host), ["error", "The build failed 1"], "and nothing but what is heard");
    // Its words are those of the moment it turned, though more came at once.
    tell(&host, "passed", cx);
    cx.update(|_, cx| { host.push("demo", json!({ "state": "failed" }), cx); host.push("demo", json!({ "state": "passed" }), cx); });
    cx.run_until_parked();
    assert_eq!(heard(&host), ["error", "The build failed 1"]);
}

#[gpui::test]
fn all_copies_play_a_change_once(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let when = json!([failing()[0].clone(), { "if": { "path": "store.n", "gt": 5 }, "do": { "kind": "sound", "sound": "chime" } }, { "if": "state.a", "do": { "kind": "sound", "sound": "tick" } }]);
    let host = ruled(when, json!({ "demo": { "state": "passed" } }), json!({ "n": 1 }));
    host.counts.set(true);
    let (one, cx) = mount(&host, 360., cx);
    let two = cx.update(|_, cx| host.mount(Place::Pop, cx));
    tell(&host, "failed", cx);
    assert_eq!(heard(&host).len(), 2, "one of the two");
    // One that opens later counts as the others do.
    tell(&host, "passed", cx);
    let three = cx.update(|_, cx| host.mount(Place::Dock, cx));
    tell(&host, "failed", cx);
    assert_eq!(heard(&host).len(), 2, "one of the three, at once after the last");
    // A key saved in one of them is one change too.
    one.update(cx, |n, cx| n.set_key("store.n", json!(9), Box::new(|_, _| {}), cx));
    cx.run_until_parked();
    assert_eq!(heard(&host), ["chime"]);
    // True, false and true again with no change between plays twice.
    for v in [1, 0, 1] { two.update(cx, |n, cx| n.set_key("state.a", json!(v), Box::new(|_, _| {}), cx)); cx.run_until_parked(); }
    assert_eq!(heard(&host), ["tick", "tick"]);
    drop(three);
}

#[gpui::test]
fn without_revisions_two_seconds_are_one_change(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = ruled(failing(), json!({ "demo": { "state": "passed" } }), json!({}));
    let (_, cx) = mount(&host, 360., cx);
    let _two = cx.update(|_, cx| host.mount(Place::Pop, cx));
    tell(&host, "failed", cx);
    assert_eq!(heard(&host).len(), 2);
    tell(&host, "passed", cx);
    wait(1000, cx);
    tell(&host, "failed", cx);
    assert!(heard(&host).is_empty());
    tell(&host, "passed", cx);
    wait(1500, cx);
    tell(&host, "failed", cx);
    assert_eq!(heard(&host).len(), 2);
}

#[gpui::test]
fn what_comes_before_the_first_values_are_there_makes_no_sound(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = ruled(failing(), json!({ "demo": null }), json!({}));
    host.loaded.set(false);
    let (_, cx) = mount(&host, 360., cx);
    tell(&host, "passed", cx);
    tell(&host, "failed", cx);
    host.loaded.set(true);
    assert!(heard(&host).is_empty());
    tell(&host, "passed", cx);
    tell(&host, "failed", cx);
    assert_eq!(heard(&host).len(), 2);
}
