//! The fields that give a file (Job P), drawn in a window with no screen,
//! their host the one in memory: it takes 300 ms for each.

use crate::host::Do;
use crate::repairs::{at, click, click_part, next, press_key, runs};
use crate::runtime::Native;
use crate::samples::Memory;
use crate::tests::*;
use core::prelude::v1::test;
use gpui::{ClipboardEntry, ClipboardItem, Entity, ExternalPaths, FileDropEvent, Image, ImageFormat, TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::path::PathBuf;
use std::rc::Rc;

/// Files of this test alone, taken away at its end.
struct Dir(PathBuf);
impl Dir {
    fn new(name: &str) -> Dir { let d = std::env::temp_dir().join(format!("crundi-nw-{name}-{}", std::process::id())); std::fs::create_dir_all(&d).unwrap(); Dir(d) }
    fn file(&self, name: &str, size: usize) -> PathBuf { let p = self.0.join(name); std::fs::write(&p, vec![b'a'; size]).unwrap(); p }
}
impl Drop for Dir { fn drop(&mut self) { std::fs::remove_dir_all(&self.0).ok(); } }

fn choose(host: &Rc<Memory>, native: &Entity<Native>, key: &str, files: &[PathBuf], cx: &mut VisualTestContext) {
    *host.picks.borrow_mut() = files.to_vec();
    // Under the label: 18, 4, and the button of 28.
    click_part(native, key, 30., 18. + 4. + 14., cx);
}
/// In the order of their names: two that went at once come as they come.
fn names(v: Option<Value>) -> Vec<String> { let mut all: Vec<String> = match v { Some(Value::Array(a)) => a, Some(v) if !v.is_null() => vec![v], _ => vec![] }.iter().map(|f| f["name"].as_str().unwrap_or("?").to_string()).collect(); all.sort(); all }
fn refused(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> Vec<String> { native.update(cx, |n, cx| n.leaf(key).unwrap().read(cx).refused().iter().map(|r| r.to_string()).collect()) }
fn high(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> f32 { f32::from(at(native, key, cx).size.height) }
fn one(field: Value) -> Rc<Memory> { widget(json!({ "type": "stack", "children": [field, { "type": "text", "text": "other" }] }), json!({}), json!({})) }

#[gpui::test]
fn a_file_goes_up_and_is_kept(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let d = Dir::new("goes");
    let host = one(json!({ "type": "file", "id": "doc", "label": "Document", "accept": ".pdf,.txt" }));
    let (native, cx) = mount(&host, 360., cx);
    let none = high(&native, "1", cx);
    assert_eq!(none, 18. + 4. + 28.);
    choose(&host, &native, "1", &[d.file("my notes.txt", 2210), d.file("two.txt", 5)], cx);
    assert_eq!(*host.offered.borrow(), Some((false, vec!["pdf".to_string(), "txt".to_string()])));
    let going = high(&native, "1", cx);
    assert_eq!(going, none + 8. + 2. + 24. + 4. + 4. + 2., "its row with the bar");
    assert_eq!(host.stored("doc"), None);
    // The bar is the field's own: nothing else is drawn.
    assert_eq!(drawn(cx, |cx| wait(60, cx)), [("nw:file".to_string(), 1)]);
    wait(300, cx);
    assert_eq!(host.stored("doc"), Some(json!({ "ref": "files/1-my_notes.txt", "name": "my_notes.txt", "size": 2210, "mime": "text/plain", "at": 1_766_145_600_000_i64 })), "the first only, by its safe name");
    assert_eq!(high(&native, "1", cx), none + 8. + 32.);
    // Another in its place; then taken out.
    choose(&host, &native, "1", &[d.file("b.pdf", 9)], cx);
    wait(400, cx);
    assert_eq!(names(host.stored("doc")), ["b.pdf"]);
    let b = at(&native, "1", cx);
    click(f32::from(b.right()) - 12., f32::from(b.bottom()) - 16., cx);
    assert_eq!(host.stored("doc"), Some(Value::Null));
    assert_eq!(high(&native, "1", cx), none);
}

#[gpui::test]
fn what_is_not_taken_says_why_and_the_rest_goes(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let d = Dir::new("not");
    let host = one(json!({ "type": "file", "id": "many", "label": "Files", "multiple": true, "maxSize": 1_048_576, "accept": ".txt,image/*" }));
    let (native, cx) = mount(&host, 360., cx);
    std::fs::create_dir(d.0.join("folder.txt")).unwrap();
    choose(&host, &native, "1", &[d.file("a.txt", 3), d.file("big.txt", 1_048_577), d.file("run.exe", 1), d.0.join("folder.txt"), d.0.join("gone.txt"), d.file("b.txt", 3)], cx);
    assert_eq!(refused(&native, "1", cx), [
        "Could not upload big.txt: it is larger than 1 MB", "Could not upload run.exe: it is not a kind this takes", "Could not upload folder.txt: it is a folder", "Could not upload gone.txt: it could not be read",
    ]);
    wait(400, cx);
    assert_eq!(names(host.stored("many")), ["a.txt", "b.txt"]);
    assert_eq!(refused(&native, "1", cx).len(), 4, "they stay until the next choice");
    choose(&host, &native, "1", &[d.file("c.txt", 3)], cx);
    assert!(refused(&native, "1", cx).is_empty());
    wait(400, cx);
    assert_eq!(names(host.stored("many")), ["a.txt", "b.txt", "c.txt"]);
}

#[gpui::test]
fn one_that_failed_is_sent_again_or_taken_away(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let d = Dir::new("failed");
    let host = one(json!({ "type": "file", "id": "doc", "label": "Document" }));
    let (native, cx) = mount(&host, 360., cx);
    host.fail_on("upload", "the server cannot be reached");
    let p = d.file("a.txt", 3);
    choose(&host, &native, "1", std::slice::from_ref(&p), cx);
    wait(400, cx);
    assert_eq!(host.stored("doc"), None);
    let b = at(&native, "1", cx);
    assert!(f32::from(b.size.height) > 50. + 8. + 32. + 30., "the line is under its row: {b:?}");
    // The same bytes, also when the file is gone by then.
    std::fs::remove_file(&p).unwrap();
    click(f32::from(b.right()) - 30., f32::from(b.bottom()) - 22., cx);
    wait(400, cx);
    assert_eq!(names(host.stored("doc")), ["a.txt"]);
    assert_eq!(host.files.borrow().values().next().unwrap().1.len(), 3);
    // Taken away while it goes: the host stops, the one before stays.
    choose(&host, &native, "1", &[d.file("b.txt", 3)], cx);
    wait(100, cx);
    let b = at(&native, "1", cx);
    click(f32::from(b.right()) - 12., f32::from(b.bottom()) - 22., cx);
    assert_eq!(high(&native, "1", cx), 50. + 8. + 32.);
    wait(400, cx);
    assert_eq!(names(host.stored("doc")), ["a.txt"]);
}

#[gpui::test]
fn dropped_and_pasted_files_are_taken_too(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let d = Dir::new("drop");
    let host = one(json!({ "type": "file", "id": "many", "label": "Files", "multiple": true }));
    let (native, cx) = mount(&host, 360., cx);
    let b = at(&native, "1", cx);
    let position = gpui::point(b.left() + gpui::px(200.), b.top() + gpui::px(36.));
    cx.simulate_event(FileDropEvent::Entered { position, paths: ExternalPaths(vec![d.file("a.txt", 3), d.file("b.png", 3)].into()) });
    cx.simulate_event(FileDropEvent::Pending { position });
    cx.simulate_event(FileDropEvent::Submit { position });
    cx.run_until_parked();
    wait(400, cx);
    assert_eq!(names(host.stored("many")), ["a.txt", "b.png"]);
    // By keys: Tab to its button, then paste.
    next(cx);
    cx.write_to_clipboard(ClipboardItem { entries: vec![ClipboardEntry::ExternalPaths(ExternalPaths(vec![d.file("c.txt", 3)].into()))] });
    press_key(if cfg!(target_os = "macos") { "cmd-v" } else { "ctrl-v" }, cx);
    wait(400, cx);
    cx.write_to_clipboard(ClipboardItem { entries: vec![ClipboardEntry::Image(Image::from_bytes(ImageFormat::Png, vec![1, 2, 3]))] });
    press_key(if cfg!(target_os = "macos") { "cmd-v" } else { "ctrl-v" }, cx);
    wait(400, cx);
    assert_eq!(names(host.stored("many")), ["a.txt", "b.png", "c.txt", "image.png"]);
    cx.write_to_clipboard(ClipboardItem::new_string("words".into()));
    press_key(if cfg!(target_os = "macos") { "cmd-v" } else { "ctrl-v" }, cx);
    wait(400, cx);
    assert_eq!(names(host.stored("many")).len(), 4);
    // Enter opens the dialog.
    host.offered.take();
    press_key("enter", cx);
    assert_eq!(*host.offered.borrow(), Some((true, vec![])));
}

#[gpui::test]
fn a_form_and_a_press_wait_for_a_file_on_its_way(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let d = Dir::new("form");
    let view = json!({ "type": "stack", "children": [
        { "type": "form", "id": "f", "reset": true, "submit": { "label": "Send", "action": { "kind": "run", "name": "go", "params": { "doc": "{{store.f.doc.name}}" } } }, "children": [{ "type": "file", "id": "doc", "label": "Document", "required": true }] },
        { "type": "file", "id": "pic", "label": "Picture" },
        { "type": "button", "label": "Tell", "action": { "kind": "prompt", "text": "Look", "attach": ["store.pic"] } },
    ] });
    let host = widget(view, json!({}), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let form = crate::model::key_of(1, "");
    let send = |cx: &mut VisualTestContext| { let f = form.clone(); native.update(cx, |n, cx| n.submit(f, cx)); cx.run_until_parked(); };
    send(cx);
    assert_eq!(field(&native, "doc", cx).2.as_deref(), Some("Add one first"));
    choose(&host, &native, "2", &[d.file("a.txt", 3)], cx);
    assert_eq!(field(&native, "doc", cx).2, None);
    send(cx);
    assert!(native.update(cx, |n, _| n.acts.borrow().busy.contains(&form)), "it waits for it");
    assert!(runs(&host).is_empty());
    wait(400, cx);
    assert_eq!(runs(&host), [json!({ "doc": "a.txt" })]);
    assert_eq!(field(&native, "doc", cx).0, Value::Null, "the form was emptied");
    // One that does not get there keeps the form.
    host.fail_on("upload", "the server cannot be reached");
    choose(&host, &native, "2", &[d.file("b.txt", 3)], cx);
    send(cx);
    wait(400, cx);
    assert_eq!(runs(&host).len(), 1);
    assert!(native.update(cx, |n, _| n.acts.borrow().busy.is_empty()));
    // A prompt takes along what is still on its way.
    host.asked.borrow_mut().clear();
    choose(&host, &native, "3", &[d.file("c.txt", 3)], cx);
    click_part(&native, "4", 20., 16., cx);
    assert!(host.asked.borrow().is_empty());
    wait(400, cx);
    assert!(matches!(&host.asked.borrow()[..], [Do::Prompt { attach, .. }] if attach == &["files/3-c.txt"]), "{:?}", host.asked.borrow());
}

#[gpui::test]
fn a_file_on_its_way_is_kept_though_the_widget_closes(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let d = Dir::new("closes");
    let view = json!({ "type": "stack", "children": [{ "type": "list", "items": "d.rows", "item": [{ "type": "file", "label": "Files", "bind": "store.many", "multiple": true }] }] });
    let host = widget(view, json!({ "d": { "rows": [1] } }), json!({ "many": [{ "ref": "files/0-z.txt", "name": "z.txt" }] }));
    let (native, cx) = mount(&host, 360., cx);
    let key = native.update(cx, |n, cx| ["2@i:0", "3@i:0"].into_iter().find(|k| n.leaf(k).is_some_and(|l| l.read(cx).field.is_some())).unwrap());
    choose(&host, &native, key, &[d.file("a.txt", 3)], cx);
    wait(100, cx);
    cx.update(|_, cx| host.push("d", json!({ "rows": [] }), cx));
    cx.run_until_parked();
    assert!(native.update(cx, |n, _| n.leaf(key).is_none()));
    wait(400, cx);
    assert_eq!(names(host.stored("many")), ["a.txt", "z.txt"]);
}

// ─── The pad ───

fn pad_of(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> gpui::Bounds<gpui::Pixels> { native.update(cx, |n, cx| n.leaf(key).unwrap().read(cx).pad_at()) }
fn strokes(native: &Entity<Native>, key: &str, cx: &mut VisualTestContext) -> (usize, Option<String>) { native.update(cx, |n, cx| n.leaf(key).unwrap().read(cx).strokes(cx)) }
/// A line over these parts of the pad.
fn stroke(native: &Entity<Native>, key: &str, pts: &[(f32, f32)], cx: &mut VisualTestContext) {
    let b = pad_of(native, key, cx);
    let to = |p: &(f32, f32)| gpui::point(b.left() + b.size.width * p.0, b.top() + b.size.height * p.1);
    let none = gpui::Modifiers::default();
    cx.simulate_mouse_down(to(&pts[0]), gpui::MouseButton::Left, none);
    for p in &pts[1..] { cx.simulate_mouse_move(to(p), gpui::MouseButton::Left, none); }
    cx.simulate_mouse_up(to(pts.last().unwrap()), gpui::MouseButton::Left, none);
    cx.run_until_parked();
}
/// A button of the tools, by its place from the pad's bottom.
fn tool(native: &Entity<Native>, key: &str, x: f32, y: f32, cx: &mut VisualTestContext) { let b = pad_of(native, key, cx); click(f32::from(b.left()) + x, f32::from(b.bottom()) + y, cx); }
fn picture(host: &Rc<Memory>, r: &Value) -> image::RgbaImage { image::load_from_memory(&host.files.borrow()[r["ref"].as_str().unwrap()].1).unwrap().into_rgba8() }
/// The size, and whether something is drawn at this part of it.
fn inked(p: &image::RgbaImage, x: f32, y: f32) -> bool { let g = *p.get_pixel(1, 1); *p.get_pixel((x * p.width() as f32) as u32, (y * p.height() as f32) as u32) != g }

#[gpui::test]
fn a_drawing_is_kept_a_moment_after_the_last_stroke(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!({ "type": "draw", "id": "sketch", "label": "Sketch", "ratio": "4:3" }));
    let (native, cx) = mount(&host, 360., cx);
    let b = pad_of(&native, "1", cx);
    assert_eq!((f32::from(b.size.width), f32::from(b.size.height)), (358., 268.), "inside its edge");
    stroke(&native, "1", &[(0.2, 0.2), (0.5, 0.5), (0.8, 0.2)], cx);
    wait(1000, cx);
    // Another stroke in time: one picture of both.
    stroke(&native, "1", &[(0.5, 0.8)], cx);
    wait(1100, cx);
    assert!(host.files.borrow().is_empty());
    wait(200, cx);
    wait(400, cx);
    let v = host.stored("sketch").unwrap();
    assert_eq!((v["name"].as_str(), v["mime"].as_str()), (Some("drawing.png"), Some("image/png")));
    let p = picture(&host, &v);
    assert_eq!(p.dimensions(), (720, 540), "twice its size");
    assert!(inked(&p, 0.35, 0.35) && inked(&p, 0.5, 0.8) && !inked(&p, 0.1, 0.8));
    // Its own strokes stay on the pad: an undo takes the last one out.
    assert_eq!(strokes(&native, "1", cx), (2, None));
    let tools = |cx: &mut VisualTestContext| tool(&native, "1", 30., 1. + 8. + 30. + 8. + 24. + 8. + 14., cx);
    tools(cx);
    assert_eq!(strokes(&native, "1", cx), (1, None));
    wait(1300, cx);
    wait(400, cx);
    let p = picture(&host, &host.stored("sketch").unwrap());
    assert!(inked(&p, 0.35, 0.35) && !inked(&p, 0.5, 0.8));
    // All undone, nothing is kept.
    tools(cx);
    wait(1300, cx);
    assert_eq!(host.stored("sketch"), Some(Value::Null));
    let n = host.files.borrow().len();
    tools(cx);
    wait(2000, cx);
    assert_eq!(host.files.borrow().len(), n, "with nothing to undo, nothing happens");
}

#[gpui::test]
fn only_the_stroke_under_the_pen_is_drawn(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!({ "type": "draw", "id": "sketch", "label": "Sketch" }));
    let (native, cx) = mount(&host, 360., cx);
    stroke(&native, "1", &[(0.2, 0.2), (0.8, 0.2)], cx);
    let b = pad_of(&native, "1", cx);
    let none = gpui::Modifiers::default();
    let to = |x: f32| gpui::point(b.left() + b.size.width * x, b.center().y);
    cx.simulate_mouse_down(to(0.2), gpui::MouseButton::Left, none);
    cx.run_until_parked();
    let moved = drawn(cx, |cx| for i in 0..5 { cx.simulate_mouse_move(to(0.3 + i as f32 / 10.), gpui::MouseButton::Left, none); cx.run_until_parked(); });
    assert_eq!(moved, [("nw:stroke".to_string(), 5)]);
    // Past the edge it goes on at the edge; it ends where the button is let go.
    cx.simulate_mouse_move(gpui::point(b.right() + gpui::px(50.), b.center().y), gpui::MouseButton::Left, none);
    cx.simulate_mouse_up(gpui::point(b.right() + gpui::px(50.), b.center().y), gpui::MouseButton::Left, none);
    cx.run_until_parked();
    assert_eq!(strokes(&native, "1", cx).0, 2);
    wait(1300, cx);
    wait(400, cx);
    assert!(inked(&picture(&host, &host.stored("sketch").unwrap()), 0.99, 0.5));
}

/// A drawing of one colour, 40 by 30.
fn old(host: &Rc<Memory>) -> Value {
    let mut b = std::io::Cursor::new(vec![]);
    image::RgbaImage::from_pixel(40, 30, image::Rgba([200, 10, 10, 255])).write_to(&mut b, image::ImageFormat::Png).unwrap();
    host.files.borrow_mut().insert("files/old.png".into(), ("image/png".into(), Rc::new(b.into_inner())));
    json!({ "ref": "files/old.png", "name": "old.png", "mime": "image/png", "size": 100 })
}

#[gpui::test]
fn a_drawing_goes_over_the_one_kept_before(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!({ "type": "draw", "id": "sketch", "label": "Sketch" }));
    let was = old(&host);
    cx.update(|cx| host.set("sketch", was, cx));
    let (native, cx) = mount(&host, 360., cx);
    assert_eq!(strokes(&native, "1", cx), (0, Some("files/old.png".into())));
    stroke(&native, "1", &[(0.2, 0.5), (0.8, 0.5)], cx);
    wait(1300, cx);
    wait(400, cx);
    let p = picture(&host, &host.stored("sketch").unwrap());
    assert_eq!(p.dimensions(), (720, 540));
    assert_eq!(p.get_pixel(360, 100).0, [200, 10, 10, 255], "it lies under the strokes");
    assert!(inked(&p, 0.5, 0.5));
    // Taken out, the pad is empty too.
    let b = at(&native, "1", cx);
    click(f32::from(b.right()) - 12., f32::from(b.bottom()) - 16., cx);
    assert_eq!(host.stored("sketch"), Some(Value::Null));
    assert_eq!(strokes(&native, "1", cx), (0, None));
    // One saved elsewhere is what the pad shows, whatever was on it.
    stroke(&native, "1", &[(0.2, 0.5), (0.8, 0.5)], cx);
    wait(1300, cx);
    wait(400, cx);
    let was = old(&host);
    cx.update(|_, cx| host.set("sketch", was, cx));
    cx.run_until_parked();
    assert_eq!(strokes(&native, "1", cx), (0, Some("files/old.png".into())));
}

#[gpui::test]
fn clear_stops_what_is_on_its_way(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!({ "type": "draw", "id": "sketch", "label": "Sketch" }));
    let (native, cx) = mount(&host, 360., cx);
    let clear = |cx: &mut VisualTestContext| tool(&native, "1", 80. + 30., 1. + 8. + 30. + 8. + 24. + 8. + 14., cx);
    stroke(&native, "1", &[(0.2, 0.2), (0.8, 0.2)], cx);
    wait(1300, cx);
    wait(100, cx);
    clear(cx);
    assert_eq!(strokes(&native, "1", cx), (0, None));
    wait(1000, cx);
    assert!(host.stored("sketch").is_none_or(|v| v.is_null()));
    // Before it was even made.
    stroke(&native, "1", &[(0.2, 0.2), (0.8, 0.2)], cx);
    clear(cx);
    wait(2000, cx);
    assert!(host.stored("sketch").is_none_or(|v| v.is_null()));
    // A new drawing takes the place of one on its way.
    stroke(&native, "1", &[(0.2, 0.2), (0.8, 0.2)], cx);
    wait(1250, cx);
    stroke(&native, "1", &[(0.2, 0.8), (0.8, 0.8)], cx);
    wait(1300, cx);
    wait(400, cx);
    assert!(inked(&picture(&host, &host.stored("sketch").unwrap()), 0.5, 0.8));
}

#[gpui::test]
fn a_form_waits_for_its_drawing_and_empties_the_pad(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = one(json!({ "type": "form", "id": "f", "reset": true, "submit": { "label": "Send", "action": { "kind": "run", "name": "go", "params": { "sign": "{{store.f.sign.name}}" } } }, "children": [{ "type": "draw", "id": "sign", "label": "Signature", "ratio": "3:1", "background": "bg2", "required": true }] }));
    let (native, cx) = mount(&host, 360., cx);
    let form = crate::model::key_of(1, "");
    let send = |cx: &mut VisualTestContext| { let f = form.clone(); native.update(cx, |n, cx| n.submit(f, cx)); cx.run_until_parked(); };
    send(cx);
    assert_eq!(field(&native, "sign", cx).2.as_deref(), Some("Add one first"));
    stroke(&native, "2", &[(0.2, 0.2), (0.8, 0.2)], cx);
    assert_eq!(field(&native, "sign", cx).2, None, "a stroke takes the line away");
    // Sent at once: its picture is made at once.
    send(cx);
    wait(400, cx);
    assert_eq!(runs(&host), [json!({ "sign": "drawing.png" })]);
    assert_eq!(strokes(&native, "2", cx), (0, None));
}

#[gpui::test]
fn a_drawing_is_kept_though_the_widget_closes(cx: &mut TestAppContext) {
    let _g = alone();
    init(cx);
    let host = widget(json!({ "type": "stack", "children": [{ "type": "list", "items": "d.rows", "item": [{ "type": "draw", "label": "Sketch", "bind": "store.sketch" }] }] }), json!({ "d": { "rows": [1] } }), json!({}));
    let (native, cx) = mount(&host, 360., cx);
    let key = native.update(cx, |n, cx| ["2@i:0", "3@i:0"].into_iter().find(|k| n.leaf(k).is_some_and(|l| l.read(cx).field.is_some())).unwrap());
    stroke(&native, key, &[(0.2, 0.2), (0.8, 0.2)], cx);
    cx.update(|_, cx| host.push("d", json!({ "rows": [] }), cx));
    cx.run_until_parked();
    wait(400, cx);
    assert!(inked(&picture(&host, &host.stored("sketch").unwrap()), 0.5, 0.2));
}
