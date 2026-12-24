//! What a change draws, and what is asked of the server when: the parts a
//! change notifies, the timers, the reads (store.rs, view.rs, edit.rs). With
//! no server: the answers are given by hand.

use super::store::{self, Part};
use super::{editor as edit, model, parts, view, with};
use gpui::{Entity, TestAppContext};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::BTreeMap, rc::Rc, time::Duration};

/// How often each part told its view.
#[derive(Clone, Default)]
struct Told(Rc<RefCell<BTreeMap<&'static str, usize>>>);
impl Told {
    fn watch<T: 'static>(&self, name: &'static str, part: &Entity<Part<T>>, cx: &mut TestAppContext) {
        let to = self.0.clone();
        cx.update(|cx| cx.observe(part, move |_, _| *to.borrow_mut().entry(name).or_default() += 1).detach());
    }
    /// The parts that told since the last look, by name.
    fn take(&self, cx: &mut TestAppContext) -> Vec<&'static str> { cx.run_until_parked(); std::mem::take(&mut *self.0.borrow_mut()).into_keys().collect() }
}

pub(super) fn factory() -> Value {
    json!({ "id": "f1", "name": "Pair", "version": 3, "roster": [{ "id": "manager", "name": "Manager" }, { "id": "e1", "name": "Ada" }],
        "nodes": [
            { "id": "s", "type": "start", "position": { "x": 0, "y": 0 } },
            { "id": "m", "type": "manager", "position": { "x": 0, "y": 200 } },
            { "id": "w", "type": "employee", "employeeId": "e1", "position": { "x": 0, "y": 400 } },
            { "id": "z", "type": "end", "position": { "x": 400, "y": 400 } }],
        "edges": [
            { "id": "a", "kind": "flow", "source": "s", "sourceHandle": "out", "target": "m" },
            { "id": "b", "kind": "flow", "source": "m", "sourceHandle": "out", "target": "w" },
            { "id": "c", "kind": "flow", "source": "w", "sourceHandle": "out", "target": "m" },
            { "id": "d", "kind": "flow", "source": "m", "sourceHandle": "finish", "target": "z" }],
        "settings": {} })
}

/// A run going, started a minute and a bit ago.
pub(super) fn a_run() -> Value {
    let at = chrono::DateTime::from_timestamp_millis(model::now_ms() as i64 - 65_000).unwrap().to_rfc3339();
    json!({ "id": "r1", "project": "demo", "status": "running", "task": "Do it", "createdAt": at, "handoffs": 1, "snapshot": factory(),
        "history": [{ "type": "handoff", "nodeId": "m", "by": "manager", "summary": "Go" }],
        "tokens": [{ "id": "t1", "nodeId": "w", "status": "work", "employeeId": "e1", "employee": "Ada" }],
        "employees": { "e1": { "chatId": "c1", "activity": { "text": "Reading", "state": "working" } } },
        "usage": { "turns": 2, "costUsd": 0.5, "chats": 1 }, "view": { "tree": [{ "id": "m" }], "figures": { "elapsedMs": 1000 } } })
}
pub(super) fn answer(run: Value, events: &[Value], from: usize) -> Option<Value> {
    Some(json!({ "e": { "ok": true, "from": from, "total": from + events.len(), "events": events }, "r": { "ok": true, "run": run } }))
}
fn event(i: usize) -> Value { json!({ "type": "start", "at": "2026-01-01T10:00:00.000Z", "n": i }) }

/// The tab on show, on a run whose first answer came; what its parts tell.
fn on_show(cx: &mut TestAppContext) -> Told {
    cx.update(|cx| {
        with(cx, |f| { f.cur_tab = "factories".into(); f.tab.sub = "viewer".into(); f.tab.sub_id = "r1".into(); });
        view::open("r1", false, cx);
        view::test::answer(answer(a_run(), &[event(1)], 0), cx);
    });
    let told = Told::default();
    let h = cx.update(store::handles);
    let p = cx.update(|cx| h.run.read(cx).parts.clone());
    told.watch("frame", &p.frame, cx); told.watch("figures", &p.figures, cx); told.watch("canvas", &p.canvas, cx); told.watch("tabs", &p.tabs, cx);
    told.watch("facts", &p.facts, cx); told.watch("waiting", &p.waiting, cx); told.watch("detail", &p.detail, cx); told.watch("step", &p.step, cx);
    told.watch("timeline", &p.timeline, cx); told.watch("replay", &p.replay, cx); told.watch("tree", &p.tree, cx);
    told.watch("page", &h.shown.page, cx); told.watch("idle", &h.shown.idle, cx); told.watch("dialogs", &h.shown.dialogs, cx);
    told.watch("sheet", &h.shown.sheet, cx); told.watch("tab", &h.shown.tab, cx); told.watch("badge", &h.shown.badge, cx);
    told
}

/// The next answer of the read that is asked for now.
fn next(run: Value, events: &[Value], cx: &mut TestAppContext) -> bool {
    cx.update(|cx| { let from = view::test::events(cx); view::test::read(cx); view::test::answer(answer(run, events, from), cx) })
}

#[gpui::test]
fn an_equal_answer_tells_nobody(cx: &mut TestAppContext) {
    let told = on_show(cx);
    let run = cx.update(|cx| view::test::run(cx));
    assert!(!next(run.clone(), &[], cx));
    assert!(told.take(cx).is_empty());
    // Nor one that differs in what no view shows (the run's own clock).
    let mut run = run;
    run["view"]["figures"]["elapsedMs"] = json!(61_000);
    next(run, &[], cx);
    assert_eq!(told.take(cx), Vec::<&str>::new());
}

#[gpui::test]
fn a_token_count_never_reaches_the_canvas(cx: &mut TestAppContext) {
    let told = on_show(cx);
    let mut run = cx.update(|cx| view::test::run(cx));
    run["usage"] = json!({ "turns": 3, "costUsd": 0.75, "chats": 1 });
    next(run.clone(), &[], cx);
    assert_eq!(told.take(cx), ["facts", "figures"]);
    // Someone hands off: the canvas is news then, and once more when the
    // mark on the connection just taken goes, with the next change.
    run["history"].as_array_mut().unwrap().push(json!({ "type": "handoff", "nodeId": "w", "by": "e1", "summary": "Built" }));
    run["tokens"][0]["nodeId"] = json!("m");
    next(run.clone(), &[event(2)], cx);
    let t = told.take(cx);
    assert!(t.contains(&"canvas") && t.contains(&"timeline"), "{t:?}");
    run["usage"]["turns"] = json!(4);
    next(run.clone(), &[], cx);
    assert_eq!(told.take(cx), ["canvas", "facts", "figures"]);
    run["usage"]["turns"] = json!(5);
    next(run, &[], cx);
    assert_eq!(told.take(cx), ["facts", "figures"]);
}

#[gpui::test]
fn moving_the_graph_draws_the_graph_alone(cx: &mut TestAppContext) {
    let told = on_show(cx);
    cx.update(|cx| { view::pan(cx, 10.0, 0.0); super::publish(cx); });
    assert_eq!(told.take(cx), ["canvas"]);
    cx.update(|cx| super::act("v-tab", "timeline", "", cx));
    assert_eq!(told.take(cx), ["frame", "tabs"]);
}

#[gpui::test]
fn a_dialog_and_a_list_are_their_own(cx: &mut TestAppContext) {
    let told = on_show(cx);
    cx.update(|cx| { with(cx, |f| { f.tab.view = "runs".into(); f.tab.run_rows.put(vec![parts::RunRow { id: "r9".into(), ..Default::default() }]); }); super::publish(cx); });
    assert_eq!(told.take(cx), ["page"]);
    cx.update(|cx| { with(cx, |f| f.badge = "2".into()); super::publish(cx); });
    assert_eq!(told.take(cx), ["badge"]);
}

#[gpui::test]
fn what_happens_during_a_read_is_asked_once_more(cx: &mut TestAppContext) {
    on_show(cx);
    let run = cx.update(|cx| view::test::run(cx));
    cx.update(|cx| {
        assert!(view::test::read(cx));
        // Three events while it is out: no other read starts…
        for _ in 0..3 { assert!(!view::test::read(cx)); }
        // …and one more follows it, only one.
        assert!(view::test::answer(answer(run.clone(), &[], 1), cx));
        assert!(view::test::read(cx));
        assert!(!view::test::answer(answer(run.clone(), &[], 1), cx));
    });
}

#[gpui::test]
fn a_shorter_journal_starts_over_and_a_late_answer_is_dropped(cx: &mut TestAppContext) {
    on_show(cx);
    let run = cx.update(|cx| view::test::run(cx));
    cx.update(|cx| {
        view::test::read(cx);
        assert!(view::test::answer(Some(json!({ "e": { "ok": true, "from": 0, "total": 0, "events": [] }, "r": { "ok": true, "run": run } })), cx));
        assert_eq!(view::test::events(cx), 0);
        // Another run is opened while a read of this one is out.
        view::test::read(cx);
        let late = view::test::asked(cx);
        view::open("r2", false, cx);
        assert!(!view::test::answer_to(&late, answer(run, &[event(1)], 0), cx));
        assert!(view::test::run(cx).is_null());
        assert_eq!(view::run_id(cx), "r2");
    });
}

#[gpui::test]
fn it_ticks_only_while_on_show_and_live(cx: &mut TestAppContext) {
    on_show(cx);
    let ticking = |cx: &mut TestAppContext| cx.update(view::test::ticking);
    // One read a minute and the duration; no Wait, no countdown.
    assert_eq!(ticking(cx), [true, true, false]);
    cx.update(view::test::forget_reads);
    cx.executor().advance_clock(Duration::from_secs(50));
    cx.run_until_parked();
    assert_eq!(cx.update(view::test::reads), 0, "no read every few seconds");
    cx.executor().advance_clock(Duration::from_secs(12));
    cx.run_until_parked();
    assert_eq!(cx.update(view::test::reads), 1);
    // Another tab: nothing ticks. Back: it does.
    cx.update(|cx| super::on_tab("kanban", cx));
    assert_eq!(ticking(cx), [false, false, false]);
    cx.update(|cx| super::on_tab("factories", cx));
    assert_eq!(ticking(cx), [true, true, false]);
    // The run ended: no more.
    let mut run = cx.update(|cx| view::test::run(cx));
    run["status"] = json!("merged");
    next(run, &[], cx);
    assert_eq!(ticking(cx), [false, false, false]);
}

#[gpui::test]
fn a_waits_countdown_is_the_waits_alone(cx: &mut TestAppContext) {
    let told = on_show(cx);
    let mut run = cx.update(|cx| view::test::run(cx));
    let soon = chrono::DateTime::from_timestamp_millis(model::now_ms() as i64 + 30_000).unwrap().to_rfc3339();
    run["tokens"][0] = json!({ "id": "t2", "nodeId": "w", "status": "wait", "wait": { "kind": "signal", "what": "CI", "timeoutAt": soon } });
    next(run, &[], cx);
    assert_eq!(cx.update(view::test::ticking), [true, true, true]);
    told.take(cx);
    // (The words come from the system's clock.)
    std::thread::sleep(Duration::from_millis(1100));
    cx.executor().advance_clock(Duration::from_millis(1000));
    assert_eq!(told.take(cx), ["waiting"]);
}

/// The editor on a factory, and what its parts tell.
fn editing(cx: &mut TestAppContext) -> Told {
    cx.update(|cx| {
        with(cx, |f| { f.cur_tab = "factories".into(); f.tab.sub = "editor".into(); });
        edit::test::open(factory(), cx);
    });
    let h = cx.update(store::handles);
    let p = cx.update(|cx| h.edit.read(cx).parts.clone());
    let told = Told::default();
    told.watch("frame", &p.frame, cx); told.watch("top", &p.top, cx); told.watch("palette", &p.palette, cx); told.watch("doc", &p.doc, cx);
    told.watch("sel", &p.sel, cx); told.watch("foot", &p.foot, cx); told.watch("page", &h.shown.page, cx); told.watch("dialogs", &h.shown.dialogs, cx); told.watch("tab", &h.shown.tab, cx);
    told
}

#[gpui::test]
fn the_editor_draws_what_an_edit_changed(cx: &mut TestAppContext) {
    let told = editing(cx);
    cx.update(|cx| { edit::pan(cx, 5.0, 5.0); super::publish(cx); });
    assert_eq!(told.take(cx), ["doc"]);
    // The same value again: nothing at all.
    cx.update(|cx| super::edit_field("ed", "name", "Pair", cx));
    assert!(told.take(cx).is_empty());
    // The setup command is on the pane, and makes it unsaved; no step shows it.
    cx.update(|cx| super::edit_field("ed", "setup", "npm ci", cx));
    assert_eq!(told.take(cx), ["sel", "top"]);
    // A person's name is on their step, in the palette, on the pane.
    cx.update(|cx| super::act("e-person", "e1", "", cx));
    told.take(cx);
    cx.update(|cx| super::edit_field("ed", "p-name", "Grace", cx));
    let t = told.take(cx);
    assert!(t.contains(&"doc") && t.contains(&"palette") && t.contains(&"sel"), "{t:?}");
    assert!(!t.contains(&"page") && !t.contains(&"dialogs") && !t.contains(&"tab"), "{t:?}");
}

#[gpui::test]
fn lists_are_compared_before_they_are_put_in(cx: &mut TestAppContext) {
    let lists = cx.update(|cx| store::handles(cx).lists);
    lists.update(cx, |l, _| {
        assert!(store::put_list(&mut l.factories, vec![]), "the first answer, though empty");
        assert!(!store::put_list(&mut l.factories, vec![]));
        assert!(store::put_list(&mut l.factories, vec![json!({ "id": "f1", "name": "Pair" })]));
        assert_eq!(l.factory("f1").unwrap()["name"], "Pair");
        // By project: one's answer leaves the other's.
        assert!(l.put_project("a", vec![json!({ "id": "r1" })], Some(vec![])));
        assert!(!l.put_project("a", vec![json!({ "id": "r1" })], Some(vec![])));
        assert!(l.put_project("b", vec![], Some(vec![json!({ "id": "t1" })])));
        assert_eq!((l.of("a").runs.len(), l.of("b").runs.len(), l.of("c").runs.len()), (1, 0, 0));
    });
    // An equal list stays the one it was: nothing made from it is made again.
    let mut have = store::Shared::from(vec![1, 2]);
    let was = have.clone();
    assert!(!have.put(vec![1, 2]) && std::ptr::eq(&*have, &*was));
}
