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
    fn drag_on(&mut self, to: Point<Pixels>) { self.cx.simulate_mouse_move(to, MouseButton::Left, Modifiers::default()); self.draw(); }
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

// ─── Phase 8, job L ───

/// A chain of `n` people after the start, each 160 under the last.
fn chain(n: usize) -> Value {
    let mut nodes = vec![json!({ "id": "s", "type": "start", "position": { "x": 0, "y": 0 } })];
    let mut edges = vec![];
    for i in 0..n {
        nodes.push(json!({ "id": format!("p{i}"), "type": "employee", "employeeId": "e1", "position": { "x": (i % 8) * 320, "y": 160 * (i + 1) } }));
        edges.push(json!({ "id": format!("l{i}"), "kind": "flow", "source": if i == 0 { "s".into() } else { format!("p{}", i - 1) }, "sourceHandle": "out", "target": format!("p{i}") }));
    }
    json!({ "id": "f", "roster": [{ "id": "manager", "name": "Director" }, { "id": "e1", "name": "Ada" }], "nodes": nodes, "edges": edges, "settings": {} })
}
/// The Director, a department (a manager with two people of one name) and one after it.
fn dept() -> Value {
    json!({ "id": "f", "name": "F", "roster": [{ "id": "manager", "name": "Manager" }, { "id": "e1", "name": "Lead", "role": "manager", "department": "Shell" }, { "id": "e2", "name": "Dev" }],
        "nodes": [
            { "id": "s", "type": "start", "position": { "x": 0, "y": 0 } }, { "id": "d", "type": "manager", "position": { "x": 0, "y": 96 } },
            { "id": "m", "type": "manager", "employeeId": "e1", "branches": [{ "id": "b1", "name": "Panel" }], "position": { "x": 0, "y": 320 } },
            { "id": "w", "type": "employee", "employeeId": "e2", "position": { "x": 0, "y": 480 } }, { "id": "q", "type": "decision", "label": "Good?", "decision": { "kind": "yesno", "question": "Does it build?", "answeredBy": "e2" }, "position": { "x": 0, "y": 640 } },
            { "id": "v", "type": "employee", "employeeId": "e2", "position": { "x": 320, "y": 640 } }, { "id": "z", "type": "end", "position": { "x": 480, "y": 96 } }],
        "edges": [
            { "id": "a", "kind": "flow", "source": "s", "sourceHandle": "out", "target": "d" }, { "id": "b", "kind": "flow", "source": "d", "sourceHandle": "out", "target": "m" },
            { "id": "c", "kind": "flow", "source": "m", "sourceHandle": "b1", "target": "w" }, { "id": "e", "kind": "flow", "source": "w", "sourceHandle": "out", "target": "q" },
            { "id": "g", "kind": "flow", "source": "q", "sourceHandle": "yes", "target": "m" }, { "id": "i", "kind": "flow", "source": "q", "sourceHandle": "no", "target": "v" }, { "id": "k", "kind": "flow", "source": "v", "sourceHandle": "out", "target": "m" },
            { "id": "h", "kind": "flow", "source": "m", "sourceHandle": "finish", "target": "d" }, { "id": "j", "kind": "flow", "source": "d", "sourceHandle": "finish", "target": "z" }], "settings": {} })
}
fn pos(f: &Value, id: &str) -> (f64, f64) { let n = f["nodes"].as_array().unwrap().iter().find(|n| n["id"] == json!(id)).unwrap(); (n["position"]["x"].as_f64().unwrap(), n["position"]["y"].as_f64().unwrap()) }
impl Bench<'_> {
    fn look(&mut self) -> (f64, f64, f64) { let s = self.state(); (s["zoom"].as_f64().unwrap(), s["x"].as_f64().unwrap(), s["y"].as_f64().unwrap()) }
    fn hover(&mut self, at: Point<Pixels>) -> Value { self.cx.simulate_mouse_move(at, None, Modifiers::default()); self.draw(); self.state()["tip"].clone() }
    /// A press or its release by hand: nothing that waits runs between two of them.
    fn grab(&mut self, at: Point<Pixels>, to: Point<Pixels>) { self.act(|v, w, cx| { v.down(&gpui::MouseDownEvent { button: MouseButton::Left, position: at, click_count: 1, ..Default::default() }, w, cx); v.moved(to, cx); }); }
    fn focus(&mut self) { let v = self.view.clone(); self.cx.update(|w, cx| { let h = gpui::Focusable::focus_handle(v.read(cx), cx); w.focus(&h, cx); }); self.draw(); }
}

/// G1: only a press that began on the map moves the view, as far as the pointer goes on it.
#[gpui::test]
fn the_map_moves_the_view_only_for_a_press_on_it(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(example()), Mode::Edit, cx);
    let map = |x: f32, y: f32| point(px(1200. - 15. - 200. + x), px(15. + y));
    // A step carried over it stays in hand, and the view where it is.
    let id = first_person(&b.factory());
    let (from, was) = (b.at(&id, ""), b.look());
    b.drag(from, map(50., 40.));
    assert_eq!((b.look(), b.state()["lifted"].clone()), (was, json!(id)));
    b.key("escape");
    b.let_go(map(50., 40.));
    // A pan that goes over it is a pan.
    let bare = point(px(700.), px(790.));
    b.drag(bare, map(100., 75.));
    b.let_go(map(100., 75.));
    let went = b.look();
    let want = (was.1 + f64::from(f32::from(map(100., 75.).x - bare.x)), was.2 + f64::from(f32::from(map(100., 75.).y - bare.y)));
    assert!((went.1 - want.0).abs() < 1.0 && (went.2 - want.1).abs() < 1.0, "{went:?} {want:?}");
    // Dragged on the map: from where the view is, wherever it was pressed, also past the map's edge.
    let k = b.act(|v, _, cx| map::per_px(&v.stage.read(cx).scene.as_ref().unwrap().bounds)) as f64;
    b.drag(map(20., 20.), map(10., 20.));
    b.drag_on(map(-20., 20.));
    b.let_go(map(-20., 20.));
    let now = b.look();
    assert!((now.1 - (went.1 + 40.0 * k * went.0)).abs() < 1.0 && (now.2 - went.2).abs() < 1.0, "{went:?} {now:?} {k}");
    // The wheel over it zooms about the middle.
    b.cx.simulate_event(gpui::ScrollEvent { position: map(50., 50.), delta: gpui::ScrollDelta::Lines(point(0., 3.)), ..Default::default() });
    b.draw();
    let mid = |l: (f64, f64, f64)| (600.0 - l.1) / l.0;
    assert!((b.look().0 / now.0 - 1.1487).abs() < 0.01 && (mid(b.look()) - mid(now)).abs() < 1.0, "{:?} {now:?}", b.look());
}

/// G2: a step dropped in a large factory is not in hand when its scene comes, whatever is pressed by then.
#[gpui::test]
fn a_dropped_step_is_not_left_in_hand(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(chain(70)), Mode::Edit, cx);
    let (at, bare) = (b.at("p1", ""), point(px(1100.), px(700.)));
    let to = at + point(px(60.), px(40.));
    b.grab(at, to);
    b.act(|v, w, cx| {
        v.up(to, cx);
        // Its scene is on its way: the ground is pressed and dragged.
        v.down(&gpui::MouseDownEvent { button: MouseButton::Left, position: bare, click_count: 1, ..Default::default() }, w, cx);
        v.moved(bare + point(px(20.), px(0.)), cx);
    });
    b.draw();
    assert_eq!((b.state()["lifted"].clone(), b.state()["hand"].clone()), (Value::Null, json!(false)));
    b.let_go(bare);
    // Another taken up meanwhile goes on from where it stands.
    let was = pos(&b.factory(), "p2");
    let (at, other) = (b.at("p1", ""), b.at("p2", ""));
    b.grab(at, at + point(px(60.), px(40.)));
    b.act(|v, w, cx| {
        v.up(at + point(px(60.), px(40.)), cx);
        v.down(&gpui::MouseDownEvent { button: MouseButton::Left, position: other, click_count: 1, ..Default::default() }, w, cx);
        v.moved(other + point(px(50.), px(0.)), cx);
    });
    b.draw();
    assert_eq!((b.state()["lifted"].clone(), b.state()["hand"].clone()), (json!("p2"), json!(true)));
    b.act(|v, _, cx| v.up(other + point(px(50.), px(0.)), cx));
    b.draw();
    let now = pos(&b.factory(), "p2");
    assert!(now.0 > was.0 && now.1 == was.1 && b.state()["lifted"].is_null(), "{was:?} {now:?}");
}

/// G4: an arrow held down is one step to undo.
#[gpui::test]
fn arrow_presses_close_together_are_one_undo(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(dept()), Mode::Edit, cx);
    b.focus();
    let was = b.factory();
    b.act(|v, _, cx| v.select(Some(Pick::Node("w".into())), cx));
    for _ in 0..4 { b.key("right"); }
    b.key("down");
    assert_eq!(pos(&b.factory(), "w"), (64.0, 496.0));
    // Another step's are its own.
    b.act(|v, _, cx| v.select(Some(Pick::Node("v".into())), cx));
    b.key("down");
    b.key("ctrl-z");
    assert_eq!((pos(&b.factory(), "w"), pos(&b.factory(), "v")), ((64.0, 496.0), (320.0, 640.0)));
    b.key("ctrl-z");
    assert_eq!(b.factory(), was);
}

/// G5: the editor's view stays while the factory changes; Tidy and Fit fit it, also when its scene comes late.
#[gpui::test]
fn the_editors_view_is_fitted_only_when_asked(cx: &mut TestAppContext) {
    for f in [dept(), chain(70)] {
        let mut b = Bench::new(Source::of_factory(f), Mode::Edit, cx);
        let was = b.look();
        let s = b.source.clone();
        let mut f = b.factory();
        f["nodes"][2]["position"] = json!({ "x": -900, "y": 2000 });
        b.cx.update(|_, cx| s.update(cx, |s, cx| s.change(f, None, cx)));
        b.still();
        assert_eq!(b.look(), was, "a step far out");
        b.act(|v, _, cx| v.fit(false, cx));
        let fitted = b.look();
        assert_ne!(fitted, was);
        b.act(|v, _, cx| v.tidy(cx));
        b.still();
        let tidied = b.look();
        b.act(|v, _, cx| v.fit(false, cx));
        assert_eq!(b.look(), tidied, "tidied is fitted");
        b.cx.simulate_resize(size(px(1000.), px(700.)));
        b.still();
        assert_ne!(b.look(), tidied, "a new size");
        b.cx.simulate_resize(size(px(1200.), px(800.)));
        b.still();
    }
}

/// G9: closing a department moves the choice to it, and Delete takes nothing that is not seen.
#[gpui::test]
fn a_closed_department_takes_the_choice(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(dept()), Mode::Edit, cx);
    b.focus();
    let heard = std::rc::Rc::new(std::cell::RefCell::new(vec![]));
    let (h, v) = (heard.clone(), b.view.clone());
    let _sub = b.cx.update(|_, cx| cx.subscribe(&v, move |_, e: &CanvasEvent, _| if let CanvasEvent::Picked(p) = e { h.borrow_mut().push(p.clone()); }));
    let was = b.factory();
    b.act(|v, _, cx| v.select(Some(Pick::Node("w".into())), cx));
    b.act(|v, _, cx| v.fold(&["m".into()], true, cx));
    b.draw();
    assert_eq!((b.state()["selected"].clone(), heard.borrow().last().cloned()), (json!("m"), Some(Some(Pick::Node("m".into())))));
    b.key("delete");
    assert_eq!(b.factory(), was, "a department with a branch stays");
    // Chosen from outside, inside it: not seen, so not deleted.
    b.act(|v, _, cx| v.show_step("w", cx));
    b.key("delete");
    assert_eq!((b.factory(), b.state()["selected"].clone()), (was.clone(), json!("w")));
    // A connection that went inside is not chosen, and whoever shows it hears so.
    b.act(|v, _, cx| { v.fold(&["m".into()], false, cx); v.select(Some(Pick::Edge("e".into())), cx); v.fold(&["m".into()], true, cx); });
    assert_eq!((b.state()["selected"].clone(), heard.borrow().last().cloned()), (Value::Null, Some(None)));
}

/// G3, G11: no glide where the PC asks for none; a press alone does not stop one.
#[gpui::test]
fn a_glide_obeys_the_pc_and_a_click_leaves_it(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(example()), Mode::Edit, cx);
    let fitted = b.look();
    b.act(|v, _, cx| v.pan_by(-400.0, 0.0, cx));
    b.act(|v, _, cx| v.fit(true, cx));
    let bare = point(px(600.), px(795.));
    b.cx.executor().advance_clock(Duration::from_millis(60));
    b.act(|v, w, cx| v.down(&gpui::MouseDownEvent { button: MouseButton::Left, position: bare, click_count: 1, ..Default::default() }, w, cx));
    b.act(|v, _, cx| v.up(bare, cx));
    b.still();
    assert_eq!(b.look(), fitted, "it got there");
    // A drag stops it, and goes on from where it is.
    b.act(|v, _, cx| v.pan_by(-400.0, 0.0, cx));
    b.act(|v, _, cx| v.fit(true, cx));
    b.grab(bare, bare + point(px(10.), px(0.)));
    let x = b.look().1;
    b.still();
    assert_eq!(b.look().1, x);
    b.act(|v, _, cx| v.up(bare, cx));
    b.cx.update(|_, cx| cx.set_reduce_motion(true));
    b.act(|v, _, cx| v.fit(true, cx));
    assert_eq!(b.look(), fitted, "at once");
}

/// G7: the web's words over what they are about, and none over the rest.
#[gpui::test]
fn the_canvas_has_the_webs_tooltips(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(dept()), Mode::Edit, cx);
    let s = b.source.clone();
    let v = json!({ "errors": [{ "nodeId": "v", "message": "Nobody works here", "fix": "Assign someone" }], "warnings": [{ "nodeId": "w", "message": "No output is read", "fix": "Lead it on" }, { "nodeId": "w", "message": "It keeps no memory" }, { "nodeId": "v", "message": "Unseen" }] });
    b.cx.update(|_, cx| s.update(cx, |s, cx| s.set_validation(v, cx)));
    b.act(|v, _, cx| v.fit(false, cx));
    b.still();
    let q = b.at("q", "");
    assert_eq!(b.hover(q), json!("Does it build? \u{b7} Dev answers \u{b7} Yes / no"));
    let z = b.look().0 as f32;
    let (w, m) = (b.at("w", ""), b.at("m", ""));
    assert_eq!(b.hover(w), Value::Null);
    let n = b.at("w", "note");
    assert_eq!(b.hover(n), json!("Drag to leave a note for someone"));
    let n = b.at("w", "notein");
    assert_eq!(b.hover(n - point(px(2. * z), px(0.))), json!("Notes arrive here"));
    let f = b.at("m", "finish");
    b.hover(m);
    assert_eq!(b.hover(f), json!("Finish"));
    let rect = |b: &mut Bench, id: &str| b.act(|v, _, cx| { let s = v.stage.read(cx); let r = s.scene.as_ref().unwrap().rect(id).unwrap(); let at = |x: f64, y: f64| { let (x, y) = s.screen(p(x, y)); s.at + point(px(x), px(y)) }; (at(r.x, r.y), at(r.r(), r.y)) });
    let warn = rect(&mut b, "w").1;
    assert_eq!(b.hover(warn), json!("No output is read\n  Lead it on\nIt keeps no memory"));
    let bad = rect(&mut b, "v").1 + point(px(20. * z), px(8. * z));
    assert_eq!(b.hover(bad), json!("Nobody works here\n  Assign someone"));
    let (head, toggle, dir) = b.act(|v, _, cx| {
        let s = v.stage.read(cx);
        let c = s.scene.as_ref().unwrap();
        let at = |x: f64, y: f64| { let (x, y) = s.screen(p(x, y)); s.at + point(px(x), px(y)) };
        let (r, d) = (c.frame("m").unwrap().at.rect, c.frames.iter().find(|f| f.at.director).unwrap().at.rect);
        let t = scene::toggle_rect(&r);
        (at(r.x + 30.0, r.y + 20.0), at(t.cx(), t.cy()), at(d.x + 30.0, d.y + 20.0))
    });
    assert_eq!(b.hover(head), json!("Shell \u{2014} Lead, 1 branch, 2 people. A department: its manager and the steps of its branches. Tap to edit its manager."));
    assert_eq!(b.hover(toggle), json!("Close Shell"));
    assert!(b.hover(dir).as_str().is_some_and(|t| !t.is_empty()));
    // It shows after a rest there, and draws nothing of the drawing.
    let (d, made) = b.drew(|b| { b.hover(q); });
    assert_eq!((count(&d, "canvas-content"), made), (0, Made::default()), "{d:?}");
    b.hover(q + point(px(2.), px(0.)));
    b.cx.executor().advance_clock(Duration::from_millis(700));
    b.draw();
    assert_eq!(crundi_widgets::tip::last_drawn()["text"], json!("Does it build? \u{b7} Dev answers \u{b7} Yes / no"));
    // G8: a closed department has its manager's note ports, and a note starts there.
    b.act(|v, _, cx| v.fold(&["m".into()], true, cx));
    b.still();
    let m = b.at("m", "");
    b.hover(m);
    let (from, to) = (b.at("m", "note"), b.at("d", ""));
    assert_eq!(b.hover(from), json!("Drag to leave a note for someone"));
    b.drag(from, to);
    b.let_go(to);
    let e = b.factory()["edges"].as_array().unwrap().last().unwrap().clone();
    assert_eq!((e["kind"].clone(), e["source"].clone(), e["target"].clone()), (json!("note"), json!("m"), json!("d")));
}

/// G10: Out now takes its room, and gives it back.
#[gpui::test]
fn a_run_is_fitted_again_when_out_now_comes_or_goes(cx: &mut TestAppContext) {
    let f = dept();
    let mut b = Bench::new(Source::of_run(a_run(&f, "Reading"), true), Mode::Run, cx);
    let s = b.source.clone();
    let was = b.look();
    let m = f["nodes"].as_array().unwrap().iter().find(|n| n["branches"].as_array().is_some_and(|l| !l.is_empty())).unwrap();
    let br = json!({ "nodeId": m["id"], "name": "Lead", "list": [{ "id": m["branches"][0]["id"], "name": "UI", "out": true, "round": 1 }], "unread": 0 });
    let mut r = a_run(&f, "Reading");
    r["branches"] = json!([br]);
    let set = |b: &mut Bench, r: Value| { b.cx.update(|_, cx| s.update(cx, |s, cx| s.set_run(r, true, cx))); b.still(); };
    set(&mut b, r.clone());
    assert_ne!(b.look(), was, "clear of the card");
    set(&mut b, a_run(&f, "Reading"));
    assert_eq!(b.look(), was);
    // Moved by hand it stays.
    b.act(|v, _, cx| v.pan_by(30.0, 0.0, cx));
    let by_hand = b.look();
    set(&mut b, r);
    assert_eq!(b.look(), by_hand);
}

/// G6, G13: an output is not offered the step it leads to; two steps of one name say where each is.
#[test]
fn where_an_output_may_lead_is_said_once() {
    let f = dept();
    let l = menus::lead_offers(&f, "q", "no");
    assert!(l.iter().any(|r| r.0 == "Dev") && !l.iter().any(|r| r.1.contains("(No)")), "{l:?}");
    let l = menus::lead_offers(&f, "d", "out");
    let devs: Vec<&str> = l.iter().filter(|r| r.0 == "Dev").map(|r| r.1.as_str()).collect();
    assert_eq!(devs, ["In Shell, after Lead (Panel)", "In Shell, after Good? (No)"]);
    assert!(!l.iter().any(|r| r.0 == "Lead"), "it leads there: {l:?}");
    assert!(l.iter().filter(|r| r.0 != "Dev").all(|r| r.1.is_empty()), "{l:?}");
}

/// G14: a line break or a control character in a name is one space, wherever the canvas says it.
#[test]
fn a_name_is_one_line() {
    let mut f = dept();
    f["roster"][1]["department"] = json!("Web\r\nshell");
    f["nodes"][3]["label"] = json!("Fix\nthe\tpanel\u{7}now");
    f["nodes"][2]["branches"][0]["name"] = json!("Pa\nnel");
    let says = scene::says(&f, &Value::Null);
    assert_eq!((says["w"].title.as_str(), say::name_of(&f, "w").as_str(), say::dept_name(&f, "m").as_str()), ("Fix the panel now", "Fix the panel now", "Web shell"));
    assert_eq!(menus::lead_offers(&f, "d", "out").iter().find(|r| r.0.starts_with("Fix")).unwrap().0, "Fix the panel now");
    let s = Scene::make(Arc::new(f), &SceneIn::default(), &says);
    assert_eq!(s.frame("m").unwrap().name, "Web shell");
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

/// What the editor asks of it (job AB): words no card shows make no new drawing, a press on the ground is told, a
/// problem's step comes to the middle, and its Dry run is the same canvas.
#[gpui::test]
fn words_no_card_shows_make_no_new_drawing(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(dept()), Mode::Edit, cx);
    let write = |b: &mut Bench, f: &dyn Fn(&mut Value)| { let mut v = b.factory(); f(&mut v); let s = b.source.clone(); b.cx.update(|_, cx| s.update(cx, |s, cx| { s.change(v, Some("k"), cx); })); };
    let (_, made) = b.drew(|b| write(b, &|f| { f["roster"][1]["persona"] = json!("Careful"); f["settings"]["rules"] = json!(["Read"]); }));
    assert_eq!(made, Made::default());
    assert_eq!(b.factory()["roster"][1]["persona"], "Careful");
    // A name is on the card: that is made again, and what was typed before it is still there.
    let (_, made) = b.drew(|b| write(b, &|f| f["roster"][1]["name"] = json!("Somebody else")));
    assert!(made != Made::default());
    assert_eq!(b.factory()["roster"][1]["persona"], "Careful");
}

#[gpui::test]
fn the_editor_hears_of_the_ground_and_goes_to_a_step(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(chain(12)), Mode::Edit, cx);
    let heard = std::rc::Rc::new(std::cell::RefCell::new(vec![]));
    let (v, h) = (b.view.clone(), heard.clone());
    b.cx.update(|_, cx| cx.subscribe(&v, move |_, e: &CanvasEvent, _| h.borrow_mut().push(e.clone())).detach());
    let id = first_person(&b.factory());
    b.act(|v, _, cx| v.go_to(&id, cx));
    for _ in 0..40 { b.cx.executor().advance_clock(Duration::from_millis(16)); std::thread::sleep(Duration::from_millis(10)); b.draw(); }
    b.still();
    assert!(b.look().0 > 0.89, "{:?}", b.look());
    let at = b.at(&id, "");
    assert!((f32::from(at.x) - 600.).abs() < 3., "{at:?}");
    assert!(matches!(&heard.borrow()[..], [CanvasEvent::Picked(Some(Pick::Node(n)))] if *n == id));
    heard.borrow_mut().clear();
    let empty = point(px(40.), px(200.));
    b.press(empty); b.let_go(empty);
    b.press(empty); b.let_go(empty);
    assert!(matches!(&heard.borrow()[..], [CanvasEvent::Picked(None), CanvasEvent::Ground, CanvasEvent::Ground]), "{:?}", heard.borrow());
}

#[gpui::test]
fn the_dry_run_is_the_same_canvas(cx: &mut TestAppContext) {
    let mut b = Bench::new(Source::of_factory(dept()), Mode::Edit, cx);
    let id = first_person(&b.factory());
    b.act(|v, _, cx| v.zoom_by(1.2, cx));
    b.still();
    let (was, look) = (b.factory(), b.look());
    b.act(|v, _, cx| v.set_mode(Mode::Dry, cx));
    b.still();
    assert_eq!(b.look(), look, "it stands where it stood");
    let at = b.at(&id, "");
    b.drag(at, at + point(px(120.), px(0.))); b.let_go(at + point(px(120.), px(0.)));
    b.key("delete");
    assert_eq!(b.factory(), was, "nothing in it can be edited");
    b.act(|v, _, cx| v.set_mode(Mode::Edit, cx));
    b.still();
    let at = b.at(&id, "");
    b.drag(at, at + point(px(120.), px(0.))); b.let_go(at + point(px(120.), px(0.)));
    assert_ne!(b.factory(), was);
}
/// A glide takes its time by the clock, and ends where it was going.
#[gpui::test]
fn a_glide_is_over_in_its_time(cx: &mut TestAppContext) {
    let f = example();
    let id = first_person(&f);
    let mut b = Bench::new(Source::of_factory(f), Mode::Edit, cx);
    let zoom = |b: &mut Bench| b.state()["zoom"].as_f64().unwrap();
    let was = zoom(&mut b);
    b.act(|c, _, cx| c.go_to(&id, cx));
    let wait = |b: &mut Bench, ms| { b.cx.run_until_parked(); b.cx.executor().advance_clock(Duration::from_millis(ms)); b.cx.run_until_parked(); };
    wait(&mut b, 150);
    let mid = zoom(&mut b);
    wait(&mut b, 170);
    let to = super::sizes::GO_TO_ZOOM as f64;
    assert!(was < mid && mid < to && (zoom(&mut b) - to).abs() < 1e-6, "{was} {mid}");
}
