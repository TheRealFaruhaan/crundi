//! The panel: whose run it shows, what its reads change, its cards, its
//! folds. With no server: the answers are given by hand.

use super::{answered, bench, fold, head::folds, heard, live_on, open_person, put, run_of, set_view, show_card, swap_panel, view::PanelView, Bench, Show};
use crate::factories::{run_store::{self, by_hand::{give, sent}, tests::of, Run, Said}, store::with};
use crundi_core::live::Event;
use gpui::{App, Entity, TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc};

/// A run of a project's, as the lists name it and as the server gives it.
fn run(id: &str, project: &str, file: &str) -> Value { let mut v = of(file); (v["id"], v["short"], v["project"]) = (json!(id), json!(id), json!(project)); v }
fn going(id: &str, project: &str) -> Value { json!({ "r": { "ok": true, "runs": [{ "id": id, "project": project, "status": "running" }] }, "t": null }) }
fn none() -> Value { json!({ "r": { "ok": true, "runs": [{ "id": "old", "project": "demo", "status": "stopped", "factoryName": "Pair" }] }, "t": { "ok": true, "triggers": [{ "id": "t1", "name": "Cards", "enabled": true }] } }) }

/// A project's panel with its run come.
fn live(project: &str, id: &str, file: &str, cx: &mut App) -> (Entity<Bench>, Entity<Run>) {
    let b = bench(project, cx);
    put(&b, &going(id, project), cx);
    let r = run_of(&b, cx).unwrap();
    give(&r, run(id, project, file), &[], cx);
    (b, r)
}
/// The panel drawn in a window.
fn drawn<'a>(b: &Entity<Bench>, cx: &'a mut TestAppContext) -> (Entity<PanelView>, &'a mut VisualTestContext) { drawn_at(b, 560., cx) }
fn drawn_at<'a>(b: &Entity<Bench>, width: f32, cx: &'a mut TestAppContext) -> (Entity<PanelView>, &'a mut VisualTestContext) {
    let b = b.clone();
    let cx = cx.add_empty_window();
    let v = cx.update(|window, cx| PanelView::new(&b, window, cx));
    let v2 = v.clone();
    cx.draw(gpui::point(gpui::px(0.), gpui::px(0.)), gpui::size(gpui::AvailableSpace::Definite(gpui::px(width)), gpui::AvailableSpace::Definite(gpui::px(760.))), move |_, _| gpui::div().size_full().child(v2));
    cx.run_until_parked();
    (v, cx)
}
use gpui::{ParentElement as _, Styled as _};

#[test]
fn what_a_header_has_room_for() {
    // The web's steps (factory.css): the clock and "Factory" under 504, the words of Tree and Canvas under 447.
    assert_eq!([600., 504., 503.9, 447., 446.9, 300.].map(folds), [(true, true), (true, true), (false, true), (false, true), (false, false), (false, false)]);
}

#[gpui::test]
fn two_projects_panels_each_with_its_own_run(cx: &mut TestAppContext) {
    cx.update(|cx| {
        let (a, ra) = live("demo", "r7", "r7-running", cx);
        let (b, rb) = live("other", "x1", "r7-paused", cx);
        assert!(ra != rb && bench("demo", cx) == a);
        assert_eq!((ra.read(cx).project.as_str(), rb.read(cx).project.as_str()), ("demo", "other"));
        // One's view, fold of a run and transcript are its own.
        set_view(&a, true, cx);
        open_person("other", "c9", "Ada", "Tree", cx);
        assert_eq!((a.read(cx).canvas, a.read(cx).over.is_some(), b.read(cx).canvas, b.read(cx).over.as_ref().unwrap().0.as_str()), (true, false, false, "c9"));
        // The other project is opened: neither loses its run, and the area's panel is that one's.
        swap_panel("", "demo", cx);
        assert_eq!(with(cx, |f| f.panel.active.clone()).as_deref(), Some("r7"));
        swap_panel("demo", "other", cx);
        assert_eq!(with(cx, |f| (f.panel.active.clone(), f.panel.state.clone())), (Some("x1".into()), "live".into()));
        assert!(run_of(&a, cx) == Some(ra) && run_of(&b, cx) == Some(rb));
        // One's run ends: the other's stays.
        put(&b, &none(), cx);
        assert!(b.read(cx).show == Show::Idle && matches!(a.read(cx).show, Show::Live(_)));
    });
}

#[gpui::test]
fn a_switch_there_and_back_shows_the_run_kept(cx: &mut TestAppContext) {
    cx.update(|cx| {
        swap_panel("", "demo", cx);
        let (a, r) = live("demo", "r7", "r7-running", cx);
        swap_panel("demo", "empty", cx);
        // Never another project's run: this one's is not known yet.
        assert_eq!(with(cx, |f| (f.panel.project.clone(), f.panel.active.clone(), f.panel.state.clone())), ("empty".into(), None, "loading".into()));
        swap_panel("empty", "demo", cx);
        assert!(bench("demo", cx) == a && run_of(&a, cx) == Some(r.clone()) && r.read(cx).came());
        assert_eq!(with(cx, |f| f.panel.state.clone()), "live");
    });
}

#[gpui::test]
fn a_late_answer_is_dropped_and_an_equal_one_tells_nobody(cx: &mut TestAppContext) {
    let b = cx.update(|cx| bench("demo", cx));
    let told = Rc::new(Cell::new(0));
    cx.update(|cx| {
        let rest = b.read(cx).rest.clone();
        for t in [told.clone(), told.clone()].into_iter().enumerate() { let (i, t) = t; if i == 0 { cx.observe(&b, move |_, _| t.set(t.get() + 1)).detach(); } else { cx.observe(&rest, move |_, _| t.set(t.get() + 1)).detach(); } }
        b.update(cx, |b, _| b.gn = 5);
        // Asked before a sign-out or another read: nobody's.
        assert!(!answered(&b, 4, &none(), cx) && b.read(cx).show == Show::Loading);
        // An event under the read: once more after it.
        b.update(cx, |b, _| b.again = true);
        assert!(answered(&b, 5, &none(), cx) && b.read(cx).show == Show::Idle);
        assert!(!answered(&b, 5, &none(), cx));
    });
    cx.run_until_parked();
    assert_eq!(told.take(), 2, "the page and its lists, once each");
    cx.update(|cx| { answered(&b, 5, &none(), cx); });
    cx.run_until_parked();
    assert_eq!(told.take(), 0);
    cx.update(|cx| {
        // A read that fails leaves what is drawn; the folds are kept.
        answered(&b, 5, &json!({ "r": { "ok": false, "error": "The disk is full" } }), cx);
        assert!(b.read(cx).show == Show::Idle);
        let rest = b.read(cx).rest.clone();
        assert!(rest.read(cx).get().triggers_open && rest.read(cx).get().runs_open, "the first triggers open their part");
        fold(&b, false, None, cx);
        answered(&b, 5, &none(), cx);
        assert!(!rest.read(cx).get().triggers_open);
        // Nothing drawn yet: why, instead.
        let c = bench("bare", cx);
        put(&c, &json!({ "r": { "ok": false, "error": "The disk is full" } }), cx);
        assert!(c.read(cx).show == Show::Failed("The disk is full".into()));
    });
}

#[gpui::test]
fn an_event_is_its_own_runs(cx: &mut TestAppContext) {
    let (ra, rb) = cx.update(|cx| {
        let (_, ra) = live("demo", "r7", "r7-running", cx);
        let (_, rb) = live("other", "x1", "r7-running", cx);
        heard(&[Event::Server("factoryRun".into(), json!({ "id": "x1", "project": "other" }))], cx);
        (ra, rb)
    });
    cx.executor().advance_clock(std::time::Duration::from_secs(2));
    cx.run_until_parked();
    // (No window shows either: the one it was about waits for its next look.)
    cx.update(|cx| assert_eq!((ra.read(cx).due, rb.read(cx).due), (false, true)));
}

#[gpui::test]
fn what_is_written_stays_and_an_answer_elsewhere_takes_the_card(cx: &mut TestAppContext) {
    cx.update(|cx| { crundi_shell::init(cx); gpui_component::init(cx); });
    let (b, r) = cx.update(|cx| live("demo", "r7", "waiting-kinds", cx));
    cx.update(|cx| set_view(&b, false, cx));
    let items = cx.update(|cx| r.read(cx).parts.waiting.read(cx).get().items.clone());
    let ask = items.iter().find(|w| w.kind == "ask").unwrap().clone();
    let (_v, cx) = drawn(&b, cx);
    cx.update(|window, cx| show_card("demo", &ask.key(), window, cx));
    cx.run_until_parked();
    let view = cx.update(|_, cx| b.read(cx).view.as_ref().unwrap().upgrade().unwrap());
    let cards = cx.update(|_, cx| view.read(cx).waiting.read(cx).card()).expect("its card is open under its row");
    // (Its boxes are made as it is drawn first.)
    let c2 = cards.clone();
    cx.draw(gpui::point(gpui::px(0.), gpui::px(0.)), gpui::size(gpui::AvailableSpace::Definite(gpui::px(500.)), gpui::AvailableSpace::MaxContent), move |_, _| gpui::div().child(c2));
    let first = ask.replies[0].id.clone();
    cx.update(|window, cx| cards.update(cx, |c, cx| c.write(&ask.key(), &first, "Use the blue one", "Neither", window, cx)));
    // The run moves on: the same card, and what was written in it.
    cx.update(|_, cx| { let mut v = run("r7", "demo", "waiting-kinds"); v["view"]["figures"]["costUsd"] = json!(99.5); v["view"]["waiting"].as_array_mut().unwrap().retain(|w| w["id"] != "p7"); give(&r, v, &[], cx); });
    cx.run_until_parked();
    cx.update(|_, cx| {
        assert!(view.read(cx).waiting.read(cx).card().as_ref() == Some(&cards));
        assert_eq!(cards.read(cx).written(&ask.key(), cx), (first.clone(), "Use the blue one".into(), "Neither".into()));
    });
    // A press on another choice takes the note along and sends nothing; a press on that one sends both.
    if let Some(second) = ask.replies.get(1).map(|r| r.id.clone()) {
        sent();
        cx.update(|window, cx| cards.update(cx, |c, cx| c.reply(&ask, &second, window, cx)));
        cx.run_until_parked();
        assert!(sent().is_empty());
        cx.update(|window, cx| cards.update(cx, |c, cx| c.reply(&ask, &second, window, cx)));
        cx.run_until_parked();
        assert_eq!(sent().iter().map(|x| (x["replyId"].clone(), x["note"].clone())).collect::<Vec<_>>(), [(json!(second), json!("Use the blue one"))]);
        // Refused: the card is back, with what was written.
        cx.update(|_, cx| run_store::say(&r, &ask.key(), Some(Said::Refused("The run is paused".into())), cx));
        cx.run_until_parked();
        cx.update(|_, cx| assert_eq!((run_store::said(&r, &ask.key(), cx), cards.read(cx).written(&ask.key(), cx).1), (Some(Said::Refused("The run is paused".into())), "Use the blue one".to_string())));
    }
    // Answered elsewhere: the card goes with its row, here and nowhere else.
    cx.update(|_, cx| { let mut v = run("r7", "demo", "waiting-kinds"); v["view"]["waiting"].as_array_mut().unwrap().retain(|w| w["id"] != ask.id); v["view"]["waiting"].as_array_mut().unwrap().retain(|w| w["kind"] != "ask"); give(&r, v, &[], cx); });
    cx.run_until_parked();
    cx.update(|_, cx| assert!(view.read(cx).waiting.read(cx).card().is_none()));
}

#[gpui::test]
fn the_panel_keeps_its_view_of_a_run_and_makes_another_for_another(cx: &mut TestAppContext) {
    cx.update(|cx| { crundi_shell::init(cx); gpui_component::init(cx); });
    let (b, r) = cx.update(|cx| live("demo", "r7", "r7-running", cx));
    let (v, cx) = drawn(&b, cx);
    let first = cx.update(|_, cx| v.read(cx).live.clone().unwrap());
    cx.update(|_, cx| { give(&r, run("r7", "demo", "r7-paused"), &[], cx); live_on(&b, "r7", cx); });
    cx.run_until_parked();
    cx.update(|_, cx| assert!(v.read(cx).live.as_ref() == Some(&first)));
    cx.update(|_, cx| put(&b, &going("r8", "demo"), cx));
    cx.run_until_parked();
    cx.update(|_, cx| assert!(v.read(cx).live.as_ref().is_some_and(|l| *l != first && l.read(cx).run.read(cx).id == "r8")));
    cx.update(|_, cx| put(&b, &none(), cx));
    cx.run_until_parked();
    cx.update(|_, cx| assert!(v.read(cx).live.is_none()));
}

#[gpui::test]
fn what_comes_after_a_finish_stands_in_its_department(cx: &mut TestAppContext) {
    cx.update(|cx| { crundi_shell::init(cx); gpui_component::init(cx); });
    let (b, r) = cx.update(|cx| { let x = live("demo", "r7", "finish-onward-after", cx); set_view(&x.0, false, cx); x });
    let (_v, cx) = drawn(&b, cx);
    for file in ["finish-onward-after", "finish-onward-round2"] {
        cx.update(|_, cx| { give(&r, run("r7", "demo", file), &[], cx); });
        cx.run_until_parked();
        cx.update(|_, cx| {
            let tree = b.read(cx).view.as_ref().unwrap().upgrade().unwrap().read(cx).tree.clone();
            let rows = r.read(cx).parts.tree.read(cx).get();
            let after: Vec<_> = rows.iter().filter(|x| x.kind == "after").collect();
            assert!(!after.is_empty(), "{file}");
            // (A department the server gives closed is opened by "Open all".)
            tree.update(cx, |t, cx| t.all(true, cx));
            for a in &after {
                let dept = rows.iter().find(|x| x.id == a.parent).unwrap_or_else(|| panic!("{file}: {} stands in nothing", a.id));
                assert!(dept.kind == "department" && a.level == dept.level + 1, "{file}: {} in {}", a.name, dept.name);
                assert!(tree.read(cx).ids(cx).iter().any(|id| *id == a.id), "{file}: {} is not drawn", a.name);
            }
            // Folded away with it.
            tree.update(cx, |t, cx| t.all(false, cx));
            assert!(after.iter().all(|a| !tree.read(cx).ids(cx).iter().any(|id| *id == a.id)), "{file}");
        });
    }
}

#[gpui::test]
fn at_440_the_time_stands_over_its_limit_and_the_tiles_are_told(cx: &mut TestAppContext) {
    cx.update(|cx| { crundi_shell::init(cx); gpui_component::init(cx); });
    let (b, r) = cx.update(|cx| live("demo", "r7", "r7-running", cx));
    let (v, vcx) = drawn_at(&b, 440., cx);
    vcx.update(|_, cx| assert!(v.read(cx).live.clone().unwrap().read(cx).tiles().read(cx).narrow()));
    // (They are placed cached: a width that crosses 480 notifies them, once.)
    let t = vcx.update(|_, cx| crate::factories::run_tree::Tiles::new(&r, cx));
    let told = Rc::new(Cell::new(0));
    let n = told.clone();
    let _sub = vcx.update(|_, cx| cx.observe(&t, move |_, _| n.set(n.get() + 1)));
    vcx.update(|_, cx| t.update(cx, |t, cx| { t.set_narrow(true, cx); t.set_narrow(true, cx); }));
    vcx.run_until_parked();
    assert_eq!(told.get(), 1);
}
