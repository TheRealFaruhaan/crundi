//! The host against a small server on this machine: what it asks, and what
//! two copies of one widget hear of the answers.

use super::*;
use crundi_native_widgets::{Host as _, Native};
use crundi_testkit::{show, window, Fake};
use std::{cell::Cell, rc::Rc, sync::{Arc, Mutex}};
use super::widget::State;
use core::prelude::v1::test;

/// What the server has: the document's answer, the values and the store.
#[derive(Clone)]
struct Has(Arc<Mutex<Value>>);
impl Has {
    fn new(view: Value, data: Value, store: Value) -> Has {
        Has(Arc::new(Mutex::new(json!({
            "doc": { "ok": true, "kind": "native", "view": view, "chipView": [], "when": [], "state": {}, "storeDefaults": {}, "widget": { "id": "w", "project": "demo", "title": "W" }, "grant": { "needed": false } },
            "data": data, "store": store, "list": [{ "id": "w", "state": "open" }], "refuse": null,
        }))))
    }
    fn set(&self, at: &str, v: Value) { *self.0.lock().unwrap().pointer_mut(at).unwrap() = v; }
    fn get(&self, at: &str) -> Value { self.0.lock().unwrap().pointer(at).cloned().unwrap_or(Value::Null) }
    fn serve(&self) -> (Fake, Arc<Mutex<Vec<String>>>) {
        let (me, asked) = (self.clone(), Arc::new(Mutex::new(Vec::<String>::new())));
        let log = asked.clone();
        let f = Fake::start(move |path, body| {
            log.lock().unwrap().push(path.into());
            let mut h = me.0.lock().unwrap();
            let p = path.split('?').next().unwrap();
            match p {
                "/api/widgets/doc" => h["doc"].clone(),
                "/api/widgets/data" if path.contains("storeOnly") => json!({ "ok": true, "data": {}, "store": h["store"] }),
                "/api/widgets/data" => match path.split("source=").nth(1) {
                    Some(s) => json!({ "ok": true, "data": { s: h["data"][s] } }),
                    None => json!({ "ok": true, "data": h["data"], "store": h["store"] }),
                },
                "/api/widgets" => json!({ "ok": true, "widgets": h["list"] }),
                "/api/widgets/call" => {
                    if !h["refuse"].is_null() { return json!({ "ok": false, "said": h["refuse"], "error": h["refuse"] }); }
                    if body["op"] == "store.set" { let k = body["args"]["key"].as_str().unwrap().to_string(); h["store"][k] = body["args"]["value"].clone(); }
                    json!({ "ok": true })
                }
                _ => json!({ "ok": true }),
            }
        });
        (f, asked)
    }
}

/// A frame with copies of the widget in it, some of them or none.
struct Two { places: Vec<Place> }
impl Render for Two {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div().size_full().flex().flex_col().children(self.places.clone().into_iter().map(|p| body("demo", "w", p, window, cx)))
    }
}
fn two(cx: &mut VisualTestContext) -> Entity<Two> {
    let v = cx.new(|_| Two { places: vec![Place::Cell, Place::Dock] });
    show(cx, v.clone().into());
    v
}
fn the(cx: &mut VisualTestContext) -> Entity<Widget> { cx.update(|_, cx| find("demo", "w", cx)).expect("the host") }
fn event(kind: &str, source: &str, cx: &mut VisualTestContext) { cx.update(|_, cx| on_event(&json!({ "project": "demo", "id": "w", "kind": kind, "source": source }), cx)); }
fn copies(cx: &mut VisualTestContext) -> Vec<Entity<Native>> { let w = the(cx); cx.update(|_, cx| w.read(cx).live.natives()) }

#[gpui::test]
fn one_host_for_two_copies(cx: &mut TestAppContext) {
    let has = Has::new(json!([{ "type": "text", "text": "{{d.n}}" }]), json!({ "d": { "value": { "n": 1 }, "rev": 4 } }), json!({ "k": 1 }));
    let (f, asked) = has.serve();
    let cx = window(cx, &f);
    let v = two(cx);
    assert_eq!(asked.lock().unwrap().iter().filter(|p| p.contains("/doc?")).count(), 1, "one reading for both");
    let (w, all) = (the(cx), copies(cx));
    assert_eq!(all.len(), 2);
    cx.update(|_, cx| { let l = &w.read(cx).live; assert_eq!((l.rev("d"), l.loaded(), l.data("d").map(|v| (*v).clone())), (Some(4), true, Some(json!({ "n": 1 })))); });
    // One goes and comes back: the same copy, with what it had.
    v.update(cx, |v, cx| { v.places.pop(); cx.notify(); });
    cx.run_until_parked();
    // (What a frame lets go of is told with the next update.)
    cx.update(|_, _| {});
    assert_eq!(cx.update(|_, cx| w.read(cx).props(cx)["onScreen"].clone()), 1);
    v.update(cx, |v, cx| { v.places.push(Place::Dock); cx.notify(); });
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).props(cx)["onScreen"].clone()), 2);
    assert_eq!(copies(cx), all);
}

#[gpui::test]
fn why_it_is_not_there_and_retry(cx: &mut TestAppContext) {
    let has = Has::new(json!([]), json!({}), json!({}));
    let good = has.get("/doc");
    has.set("/doc", json!({ "ok": false, "error": "No such widget" }));
    let (f, _) = has.serve();
    let cx = window(cx, &f);
    two(cx);
    let w = the(cx);
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Failed("No such widget".into()));
    has.set("/doc", json!({ "ok": true, "kind": "native", "view": null }));
    cx.update(|_, cx| reload("demo", "w", cx));
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Refused(String::new()));
    has.set("/doc", good);
    event("doc", "", cx);
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Ready);
}

#[gpui::test]
fn the_values_are_there_before_the_copies_are_told(cx: &mut TestAppContext) {
    let has = Has::new(json!([{ "type": "text", "text": "{{d.n}}" }]), json!({ "d": { "value": { "n": 1 }, "rev": 1 }, "e": { "value": 1, "rev": 1 } }), json!({}));
    let (f, asked) = has.serve();
    let cx = window(cx, &f);
    let v = cx.new(|_| Two { places: vec![Place::Cell, Place::Dock] });
    // Drawn, and an event comes before the first answer: it is asked after that one.
    let w = cx.update(|_, cx| host("demo", "w", cx));
    event("data", "d", cx);
    assert!(!cx.update(|_, cx| w.read(cx).live.loaded()));
    show(cx, v.into());
    assert_eq!(asked.lock().unwrap().iter().map(|p| p.split('?').next().unwrap().to_string() + if p.contains("source=d") { " d" } else { "" }).collect::<Vec<_>>(), ["/api/widgets/doc", "/api/widgets/data", "/api/widgets/data d"]);
    has.set("/data/d", json!({ "value": { "n": 2 }, "rev": 2 }));
    let revs = Rc::new(Cell::new(0));
    let subs: Vec<Subscription> = copies(cx).iter().map(|n| cx.update(|_, cx| { let (w, revs) = (w.clone(), revs.clone()); cx.observe(n, move |_, cx| { assert_eq!(w.read(cx).live.rev("d"), Some(2)); revs.set(revs.get() + 1); }) })).collect();
    event("data", "d", cx);
    cx.run_until_parked();
    drop(subs);
    assert_eq!(cx.update(|_, cx| w.read(cx).live.rev("d")), Some(2));
    assert!(revs.get() <= 2);
}

#[gpui::test]
fn saves_of_one_key_go_one_after_the_other(cx: &mut TestAppContext) {
    let has = Has::new(json!([]), json!({}), json!({ "k": 0 }));
    let (f, _) = has.serve();
    let cx = window(cx, &f);
    two(cx);
    let w = the(cx);
    let live = cx.update(|_, cx| w.read(cx).live.clone());
    let said = Rc::new(std::cell::RefCell::new(vec![]));
    for n in 1..=3 { let said = said.clone(); cx.update(|_, cx| live.store_set("k", json!(n), Box::new(move |r, _| said.borrow_mut().push((n, r.is_ok()))), cx)); }
    // An older echo meanwhile is not taken for the newer value.
    cx.update(|_, cx| live.take_store(&json!({ "k": 0, "other": 5 }), cx));
    cx.run_until_parked();
    assert_eq!(*said.borrow(), [(1, true), (2, true), (3, true)]);
    assert_eq!(f.posts("/api/widgets/call").iter().map(|p| p["args"]["value"].clone()).collect::<Vec<_>>(), [json!(1), json!(2), json!(3)]);
    assert_eq!(cx.update(|_, _| live.data("store")).unwrap()["k"], json!(3));
    // Refused: the server's words, and the other copies keep what it has.
    has.set("/refuse", json!("the store is full"));
    let why = Rc::new(std::cell::RefCell::new(None));
    let to = why.clone();
    cx.update(|_, cx| live.store_set("k", json!(9), Box::new(move |r, _| *to.borrow_mut() = r.err()), cx));
    cx.run_until_parked();
    assert_eq!(why.borrow().as_deref(), Some("the store is full"));
    assert_eq!(cx.update(|_, _| live.data("store")).unwrap()["k"], json!(3));
}

#[gpui::test]
fn closed_and_signed_out_it_ends(cx: &mut TestAppContext) {
    let has = Has::new(json!([]), json!({}), json!({}));
    let (f, _) = has.serve();
    let cx = window(cx, &f);
    two(cx);
    let w = the(cx);
    has.set("/list", json!([{ "id": "w", "state": "closed" }]));
    event("list", "", cx);
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Ended);
    has.set("/list", json!([{ "id": "w", "state": "open" }]));
    event("list", "", cx);
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Ready, "opened again");
    cx.update(|_, cx| signed_out(cx));
    assert_eq!(cx.update(|_, cx| w.read(cx).state.clone()), State::Ended);
    assert!(cx.update(|_, cx| every(cx)).is_empty());
}
