//! What the canvas draws, and when it draws it again (docs/build/redesign-8-4a.md 8.3, 15.1): counted in a window.

use super::draw::kept::{self, Made};
use super::scene::{Hit, Scene, SceneIn};
use super::*;
use core::prelude::v1::test;
use crundi_core::driver::renders;
use crundi_core::flow::model::{canvas, NodeKind};
use crundi_core::flow::route::p;
use gpui::{point, AppContext as _, px, size, Entity, Keystroke, Modifiers, MouseButton, Pixels, Point, TestAppContext, VisualTestContext};
use serde_json::json;
use std::collections::HashSet;
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

/// The counters are the process's: one window at a time counts. (The canvas is the window's root here, so its frame, a
/// layout, renders with every draw of it: it is not counted.)
static ONE: Mutex<()> = Mutex::new(());

fn data() -> Value { serde_json::from_str(include_str!("../../../../../../android/app/src/test/resources/api/factory-canvas.json")).unwrap() }
fn example() -> Value { serde_json::from_str(include_str!("../../../../../../scripts/fixtures/flow-canvas/factories/crundi-redesign.json")).map(|v: Value| v.get("factory").cloned().unwrap_or(v)).unwrap() }

struct Bench<'a> { view: Entity<CanvasView>, source: Entity<Source>, cx: &'a mut VisualTestContext, _one: MutexGuard<'static, ()> }

const VIEWS: [&str; 10] = ["canvas-frame", "canvas-ground", "canvas-content", "canvas-over", "canvas-hand", "canvas-bar", "canvas-map", "canvas-map-window", "canvas-dot", "canvas-clock"];

impl<'a> Bench<'a> {
    fn new(source: Source, mode: Mode, cx: &'a mut TestAppContext) -> Bench<'a> {
        let one = ONE.lock().unwrap_or_else(|e| e.into_inner());
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); });
        let source = cx.update(|cx| cx.new(|_| source));
        let s = source.clone();
        let (view, cx) = cx.add_window_view(move |_, cx| CanvasView::new(s, mode, cx));
        cx.simulate_resize(size(px(1200.), px(800.)));
        let mut b = Bench { view, source, cx, _one: one };
        b.still();
        b
    }
    fn draw(&mut self) { self.cx.run_until_parked(); self.cx.update(|w, cx| w.draw(cx).clear(cx)); self.cx.run_until_parked(); }
    /// Drawn, and every wait of a pan or a glide over. (What is a fast pan is asked of the real clock, which a fast PC may not have moved on.)
    fn still(&mut self) { for _ in 0..3 { self.draw(); } self.cx.executor().advance_clock(Duration::from_millis(600)); std::thread::sleep(Duration::from_millis(30)); self.draw(); self.draw(); }
    /// What `f` made the views do.
    fn drew(&mut self, f: impl FnOnce(&mut Self)) -> (HashMap<String, i64>, Made) {
        self.draw();
        let n = |r: &Value, k: &str| r.get(k).and_then(Value::as_i64).unwrap_or(0);
        let was = renders();
        kept::take();
        f(self);
        self.draw();
        let now = renders();
        (VIEWS.iter().map(|k| (k.to_string(), n(&now, k) - n(&was, k))).filter(|k| k.1 != 0).collect(), kept::take())
    }
    fn act<R>(&mut self, f: impl FnOnce(&mut CanvasView, &mut gpui::Window, &mut Context<CanvasView>) -> R) -> R { let v = self.view.clone(); self.cx.update(|w, cx| v.update(cx, |v, cx| f(v, w, cx))) }
    fn state(&mut self) -> Value { let v = self.view.clone(); self.cx.update(|_, cx| v.read(cx).state(cx)) }
    fn at(&mut self, id: &str, port: &str) -> Point<Pixels> { let v = self.view.clone(); self.cx.update(|_, cx| v.read(cx).place_of(id, port, cx)).unwrap_or_else(|| panic!("{id} {port}")) }
    fn drag(&mut self, from: Point<Pixels>, to: Point<Pixels>) {
        self.press(from);
        for i in 1..=4 { self.cx.simulate_mouse_move(from + (to - from) * (i as f32 / 4.0), MouseButton::Left, Modifiers::default()); self.draw(); }
    }
    fn press(&mut self, at: Point<Pixels>) { self.cx.simulate_mouse_move(at, None, Modifiers::default()); self.cx.simulate_mouse_down(at, MouseButton::Left, Modifiers::default()); }
    fn let_go(&mut self, at: Point<Pixels>) { self.cx.simulate_mouse_up(at, MouseButton::Left, Modifiers::default()); self.draw(); }
    fn key(&mut self, k: &'static str) { self.cx.update(|w, cx| w.dispatch_keystroke(Keystroke::parse(k).unwrap(), cx)); self.draw(); }
    fn factory(&mut self) -> Value { let s = self.source.clone(); self.cx.update(|_, cx| (**s.read(cx).factory.as_ref().unwrap()).clone()) }
}
fn count(d: &HashMap<String, i64>, k: &str) -> i64 { d.get(k).copied().unwrap_or(0) }

/// A run of `f`: its first person at work since a minute ago, doing `what`.
fn a_run(f: &Value, what: &str) -> Value {
    let n = f["nodes"].as_array().unwrap().iter().find(|n| n["type"] == "employee").unwrap();
    let at = chrono::DateTime::from_timestamp_millis(1_700_000_000_000).unwrap().to_rfc3339();
    json!({ "id": "r1", "project": "demo", "status": "running", "task": "Do it", "createdAt": at, "handoffs": 1, "snapshot": f, "history": [],
        "tokens": [{ "id": "t1", "nodeId": n["id"], "status": "work", "employeeId": n["employeeId"], "employee": "Ada", "since": at }],
        "employees": { n["employeeId"].as_str().unwrap(): { "chatId": "c1", "activity": { "text": what, "state": "working" } } }, "usage": {} })
}
fn first_person(f: &Value) -> String { f["nodes"].as_array().unwrap().iter().find(|n| n["type"] == "employee").unwrap()["id"].as_str().unwrap().into() }

#[test]
fn every_case_of_the_web_becomes_a_scene() {
    let d = data();
    for c in d["cases"].as_array().unwrap() {
        let name = c["factory"].as_str().unwrap_or_else(|| panic!("{:?}", c.as_object().unwrap().keys()));
        let (f, v) = (Arc::new(d["factories"][name].clone()), &d["validations"][name]);
        let closed: HashSet<String> = c["closed"].as_array().into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect();
        let i = SceneIn { closed, validation: v.clone(), ..Default::default() };
        let core = canvas(&f, &i.canvas_in());
        let s = Scene::make(f.clone(), &i, &scene::says(&f, v));
        assert_eq!(s.cards.len(), core.nodes.len(), "{name}");
        assert_eq!(s.lines.iter().map(|l| (&l.id, &l.points)).collect::<Vec<_>>(), core.lines.iter().map(|l| (&l.id, &l.points)).collect::<Vec<_>>(), "{name}: the lines are core's");
        // Every card is found where it is drawn, and all of them are seen from far enough.
        for k in &s.cards {
            let h = s.hit(p(k.at.rect.x + 12.0, k.at.rect.y + 6.0), 1.0, false, &[]);
            assert!(h == Hit::Node(k.at.id.clone()) || matches!(h, Hit::Line(_)), "{name}: {} is {h:?}", k.at.id);
        }
        let (cards, lines) = s.seen(&scene::grow(s.bounds, 600.0));
        assert_eq!((cards.len(), lines.len()), (s.cards.len(), s.lines.len()), "{name}: all of it in view");
        assert_eq!(s.walk().len(), s.cards.len() + s.frames.iter().filter(|f| f.at.closed).count());
        // A closed department's box is hit, and stands for all it hides.
        for b in s.frames.iter().filter(|f| f.at.closed) {
            assert_eq!(s.hit(p(b.at.rect.x + 20.0, b.at.rect.b() - 6.0), 1.0, false, &[]), Hit::Node(b.at.id.clone()), "{name}");
            for (hid, by) in s.hidden_by.iter().filter(|h| *h.1 == b.at.id) { assert_eq!(s.rect(hid), Some(b.at.rect), "{hid} by {by}"); }
        }
    }
}

#[gpui::test]
fn a_pan_within_its_margin_draws_nothing(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(example()), Mode::Edit, cx);
    // (Near enough that the factory is larger than the view.)
    b.act(|v, _, cx| v.zoom_at(2.0, 600.0, 400.0, cx));
    b.still();
    let pan = |b: &mut Bench, dx: f32| b.act(|v, _, cx| v.pan_by(dx, 0.0, cx));
    let (d, made) = b.drew(|b| pan(b, 40.0));
    assert_eq!((count(&d, "canvas-content"), count(&d, "canvas-ground"), made), (0, 0, Made::default()), "{d:?}");
    assert_eq!(count(&d, "canvas-map-window"), 1, "the map's window moves: {d:?}");
    assert_eq!((count(&d, "canvas-map"), count(&d, "canvas-bar")), (0, 0), "{d:?}");
    // Past it once, with what comes into view only.
    std::thread::sleep(Duration::from_millis(30));
    let (d, made) = b.drew(|b| pan(b, 300.0));
    assert!(count(&d, "canvas-content") >= 1 && count(&d, "canvas-content") <= 2, "{d:?}");
    assert_eq!(made.texts + made.paths, made.texts + made.paths.min(12), "only what comes into view: {made:?}");
    let (_, made) = b.drew(|b| pan(b, -300.0));
    assert_eq!(made, Made::default(), "back where it was: all of it is kept");
}

#[gpui::test]
fn a_zoom_scales_the_paths_and_shapes_words_by_steps(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(example()), Mode::Edit, cx);
    let zoom = |b: &mut Bench, to: f32| b.act(|v, _, cx| { let z = v.stage.read(cx).zoom; v.zoom_at(to / z, 600.0, 400.0, cx) });
    zoom(&mut b, 1.0);
    b.still();
    let (d, made) = b.drew(|b| zoom(b, 1.01));
    assert!(count(&d, "canvas-content") >= 1);
    assert_eq!(made, Made::default(), "within a twentieth nothing is made");
    zoom(&mut b, 1.3);
    b.still();
    let (_, made) = b.drew(|b| zoom(b, 1.0));
    assert_eq!((made.paths, made.cards), (0, 0), "there and back: all of it is kept");
    let (_, made) = b.drew(|b| zoom(b, 0.8));
    assert_eq!(made.paths, 0, "a path is made once for every zoom");
}

#[gpui::test]
fn a_runs_news_lays_out_one_card(cx: &mut TestAppContext) {
    let f = example();
    let mut b = Bench::new(Source::of_run(a_run(&f, "Reading"), true), Mode::Run, cx);
    let s = b.source.clone();
    let news = |b: &mut Bench, what: &str| { let r = a_run(&f, what); b.cx.update(|_, cx| s.update(cx, |s, cx| s.set_run(r, true, cx))); };
    let (d, made) = b.drew(|b| news(b, "Editing app.rs"));
    assert_eq!((made.cards, made.paths), (1, 0), "{d:?} {made:?}");
    assert_eq!((count(&d, "canvas-content"), count(&d, "canvas-map")), (1, 0), "{d:?}");
    // The same again tells nobody.
    let (d, made) = b.drew(|b| news(b, "Editing app.rs"));
    assert_eq!((count(&d, "canvas-content"), made), (0, Made::default()), "{d:?}");
}

#[gpui::test]
fn the_dots_of_people_out_of_view_stop(cx: &mut TestAppContext) {
    let f = example();
    let mut b = Bench::new(Source::of_run(a_run(&f, "Reading"), true), Mode::Run, cx);
    assert_eq!(b.state()["marks"], 1);
    // A second passing draws the clocks, and nothing of the drawing.
    let (d, made) = b.drew(|b| { b.cx.executor().advance_clock(Duration::from_millis(1100)); b.draw(); });
    assert_eq!((count(&d, "canvas-content"), made), (0, Made::default()), "{d:?}");
    b.act(|v, _, cx| v.pan_by(5000.0, 0.0, cx));
    b.still();
    assert_eq!(b.state()["marks"], 0);
    let (d, _) = b.drew(|b| { b.cx.executor().advance_clock(Duration::from_millis(3000)); b.draw(); });
    assert_eq!((count(&d, "canvas-dot"), count(&d, "canvas-clock"), count(&d, "canvas-content")), (0, 0, 0), "{d:?}");
}

#[gpui::test]
fn a_changed_name_keeps_the_other_cards_and_lines(cx: &mut TestAppContext) {
    let mut f = example();
    // (Its name as wide as it may be before and after: the card's size, and so every line, stays.)
    let i = f["nodes"].as_array().unwrap().iter().position(|n| n["type"] == "employee").unwrap();
    f["nodes"][i]["label"] = json!("A name long enough to fill all of its card, one");
    let mut b = Bench::new(Source::of_factory(f.clone()), Mode::Edit, cx);
    f["nodes"][i]["label"] = json!("A name long enough to fill all of its card, two");
    let s = b.source.clone();
    let (_, made) = b.drew(|b| b.cx.update(|_, cx| s.update(cx, |s, cx| s.change(f, Some("label"), cx))));
    assert_eq!((made.cards, made.paths), (1, 0), "{made:?}");
}

#[gpui::test]
fn the_pointer_moves_a_step_and_chooses(cx: &mut TestAppContext) {
    let f = example();
    let id = first_person(&f);
    let mut b = Bench::new(Source::of_factory(f), Mode::Edit, cx);
    let at = b.at(&id, "");
    // A hover draws its own few lines only.
    let (d, made) = b.drew(|b| b.cx.simulate_mouse_move(at, None, Modifiers::default()));
    assert_eq!((count(&d, "canvas-content"), made), (0, Made::default()), "{d:?}");
    b.press(at);
    b.let_go(at);
    assert_eq!(b.state()["selected"], json!(id));
    let was = b.factory();
    let to = at + point(px(60.), px(35.));
    // In hand, only the hand draws from the second move on.
    b.press(at);
    b.cx.simulate_mouse_move(at + point(px(30.), px(20.)), MouseButton::Left, Modifiers::default());
    b.draw();
    assert_eq!(b.state()["lifted"], json!(id));
    let (d, _) = b.drew(|b| b.cx.simulate_mouse_move(to, MouseButton::Left, Modifiers::default()));
    assert_eq!((count(&d, "canvas-content"), count(&d, "canvas-hand")), (0, 1), "{d:?}");
    b.let_go(to);
    let pos = |f: &Value| { let n = f["nodes"].as_array().unwrap().iter().find(|n| n["id"] == json!(id)).unwrap(); (n["position"]["x"].as_f64().unwrap(), n["position"]["y"].as_f64().unwrap()) };
    let now = b.factory();
    assert_ne!(pos(&was), pos(&now));
    assert_eq!((pos(&now).0 % 16.0, pos(&now).1 % 16.0), (0.0, 0.0), "on the grid");
    assert_eq!(b.state()["lifted"], Value::Null);
    // One step to undo, and to redo.
    b.key("ctrl-z");
    assert_eq!(b.factory(), was);
    b.key("ctrl-shift-z");
    assert_eq!(b.factory(), now);
    // Esc while it is in hand: where it stood.
    let at = b.at(&id, "");
    b.drag(at, at + point(px(50.), px(50.)));
    b.key("escape");
    b.let_go(at);
    assert_eq!(b.factory(), now);
    // A drag of the ground pans.
    let x = b.state()["x"].as_f64().unwrap();
    let bare = point(px(300.), px(790.));
    b.drag(bare, bare + point(px(-80.), px(0.)));
    b.let_go(bare);
    assert!((b.state()["x"].as_f64().unwrap() - x + 80.0).abs() < 1.0);
    assert_eq!(b.factory(), now);
}

#[gpui::test]
fn a_line_drawn_to_a_step_connects_it(cx: &mut TestAppContext) {
    let f = json!({ "id": "f", "roster": [{ "id": "manager", "name": "Director" }, { "id": "e1", "name": "Ada" }, { "id": "e2", "name": "Bo" }],
        "nodes": [{ "id": "s", "type": "start", "position": { "x": 0, "y": 0 } }, { "id": "a", "type": "employee", "employeeId": "e1", "position": { "x": 0, "y": 160 } }, { "id": "b", "type": "employee", "employeeId": "e2", "position": { "x": 0, "y": 320 } }],
        "edges": [{ "id": "x", "kind": "flow", "source": "s", "sourceHandle": "out", "target": "a" }], "settings": {} });
    let mut b = Bench::new(Source::of_factory(f), Mode::Edit, cx);
    let (from, to) = (b.at("a", "out"), b.at("b", ""));
    b.drag(from, to);
    assert_eq!(b.state()["connecting"], true);
    b.let_go(to);
    let f = b.factory();
    let e = f["edges"].as_array().unwrap().last().unwrap().clone();
    assert_eq!((&e["source"], &e["target"], f["edges"].as_array().unwrap().len()), (&json!("a"), &json!("b"), 2));
    assert_eq!(b.state()["connecting"], false);
    // Let go on nothing: nothing.
    let bare = point(px(40.), px(500.));
    b.drag(from, bare);
    b.let_go(bare);
    assert_eq!(b.factory(), f);
    // Delete takes what is chosen (the new line), and a step with its lines.
    b.act(|v, _, cx| v.select(Some(Pick::Edge(e["id"].as_str().unwrap().into())), cx));
    b.key("delete");
    assert_eq!(b.factory()["edges"].as_array().unwrap().len(), 1);
    assert_eq!(b.state()["selected"], Value::Null);
}

#[gpui::test]
fn the_keys_walk_choose_move_and_let_go(cx: &mut TestAppContext) {
    let f = example();
    let mut b = Bench::new(Source::of_factory(f.clone()), Mode::Edit, cx);
    let v = b.view.clone();
    b.cx.update(|w, cx| { let h = gpui::Focusable::focus_handle(v.read(cx), cx); w.focus(&h, cx); });
    b.draw();
    b.key("tab");
    let first = b.state()["ring"].as_str().unwrap().to_string();
    b.key("tab");
    let second = b.state()["ring"].as_str().unwrap().to_string();
    assert_ne!(first, second);
    b.key("shift-tab");
    assert_eq!(b.state()["ring"], json!(first));
    b.key("enter");
    assert_eq!(b.state()["selected"], json!(first));
    let y = |b: &mut Bench| b.factory()["nodes"].as_array().unwrap().iter().find(|n| n["id"] == json!(first)).unwrap()["position"]["y"].as_f64().unwrap();
    let was = y(&mut b);
    b.key("down");
    assert_eq!(y(&mut b), was + 16.0);
    // One Esc for each: what is chosen, then the ring.
    b.key("escape");
    assert_eq!((b.state()["selected"].clone(), b.state()["ring"].clone()), (Value::Null, json!(first)));
    b.key("escape");
    assert_eq!(b.state()["ring"], Value::Null);
}

#[gpui::test]
fn a_run_changes_nothing_and_follows(cx: &mut TestAppContext) {
    let f = example();
    let id = first_person(&f);
    let mut b = Bench::new(Source::of_run(a_run(&f, "Reading"), true), Mode::Panel, cx);
    let s = b.state();
    assert_eq!((s["follow"].clone(), s["active"].clone()), (json!(true), json!([id])));
    // The person at work is about in the middle.
    let at = b.at(&id, "");
    assert!((f32::from(at.x) - 600.0).abs() < 60.0 && (f32::from(at.y) - 400.0).abs() < 60.0, "{at:?}");
    b.act(|v, _, cx| v.select(Some(Pick::Node(id.clone())), cx));
    b.key("delete");
    b.drag(at, at + point(px(90.), px(0.)));
    b.let_go(at);
    assert_eq!(b.factory(), f);
    assert_eq!(b.state()["follow"], false, "a pan by hand ends it");
}

#[gpui::test]
fn departments_close_and_open(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(example()), Mode::Edit, cx);
    let all = b.state()["cards"].as_u64().unwrap();
    b.act(|v, _, cx| v.fold_all(true, cx));
    b.still();
    assert!(b.state()["cards"].as_u64().unwrap() < all);
    b.act(|v, _, cx| v.fold_all(false, cx));
    b.still();
    assert_eq!(b.state()["cards"].as_u64().unwrap(), all);
}

#[gpui::test]
fn the_menus_offer_what_the_mode_allows(cx: &mut TestAppContext) {
    let f = json!({ "id": "f", "roster": [{ "id": "manager", "name": "Director" }, { "id": "e1", "name": "Ada" }],
        "nodes": [{ "id": "s", "type": "start", "position": { "x": 0, "y": 0 } }, { "id": "a", "type": "employee", "employeeId": "e1", "position": { "x": 0, "y": 160 } }, { "id": "z", "type": "end", "position": { "x": 0, "y": 320 } }],
        "edges": [{ "id": "x", "kind": "flow", "source": "s", "sourceHandle": "out", "target": "a" }], "settings": {} });
    let mut b = Bench::new(Source::of_factory(f), Mode::Edit, cx);
    let v = b.view.clone();
    let mut offers = |h: Hit| b.cx.update(|_, cx| v.read(cx).offers(&h, cx));
    let has = |l: &[(String, bool)], w: &str| l.iter().find(|r| r.0 == w).map(|r| r.1);
    let a = offers(Hit::Node("a".into()));
    assert_eq!((has(&a, "Connect to\u{2026}"), has(&a, "Leave a note for\u{2026}"), has(&a, "Delete")), (Some(true), Some(true), Some(true)), "{a:?}");
    assert_eq!(has(&offers(Hit::Node("s".into())), "Delete"), Some(false), "what cannot go says why");
    assert_eq!(has(&offers(Hit::Line("x".into())), "Remove"), Some(true));
    let g = offers(Hit::Ground);
    assert_eq!((has(&g, "Join"), has(&g, "Undo"), has(&g, "Tidy the layout")), (Some(true), Some(false), Some(true)));
    // Added in the middle of the view, and chosen.
    assert!(b.act(|v, _, cx| v.add("wait", None, cx)));
    let n = b.factory()["nodes"].as_array().unwrap().last().unwrap().clone();
    assert_eq!((n["type"].clone(), b.state()["selected"].clone()), (json!("wait"), n["id"].clone()));
}

#[gpui::test]
fn a_dry_run_shows_who_holds_what(cx: &mut TestAppContext) {
    let f = example();
    let id = first_person(&f);
    let mut b = Bench::new(Source::of_factory(f), Mode::Dry, cx);
    let s = b.source.clone();
    let hold = |b: &mut Bench, st: &str| { let d = json!({ "tokens": [{ "nodeId": id, "status": st }] }); b.cx.update(|_, cx| s.update(cx, |s, cx| s.set_dry(&d, cx))); };
    let (d, _) = b.drew(|b| hold(b, "work"));
    assert!(count(&d, "canvas-content") >= 1);
    let (d, made) = b.drew(|b| hold(b, "work"));
    assert_eq!((count(&d, "canvas-content"), made), (0, Made::default()));
    // It changes nothing, and nothing of it moves.
    b.act(|v, _, cx| v.select(Some(Pick::Node(id.clone())), cx));
    let was = b.factory();
    b.key("delete");
    assert_eq!((b.factory(), b.state()["marks"].clone()), (was, json!(0)));
}

#[test]
fn small_kinds() { assert!(scene::small(&NodeKind::Join) && !scene::small(&NodeKind::Manager)); }

#[test]
fn a_fit_is_as_react_flows() {
    // Room to spare: the middle, never nearer than 1.
    let (z, (x, y)) = view::framed(&crundi_core::flow::model::Rect { x: 0.0, y: 0.0, w: 400.0, h: 200.0 }, (1200.0, 800.0), [24.0, 216.0, 24.0, 216.0], 1.0);
    assert_eq!((z, x, y), (1.0, 400.0, 300.0));
    // A tall one with a card at the bottom: moved up clear of it.
    let (z, (_, y)) = view::framed(&crundi_core::flow::model::Rect { x: 0.0, y: 0.0, w: 400.0, h: 1000.0 }, (1200.0, 800.0), [24.0, 216.0, 190.0, 216.0], 1.0);
    assert!((z - 0.586).abs() < 0.001 && (y - 24.0).abs() < 0.01, "{z} {y}");
}
