//! The run's screen in a window, its answers given by hand: what a change
//! tells and draws, what the person does with it, what is sent.

// (No glob: gpui's own `test` would come with it.)
use super::page::{Page, View};
use crate::factories::{answers::{arr, s}, cards::Card, close_sub, detail::DetailView, list::open_run_in_tab, open_sub, run, run_store::{by_hand, tests::of}, tab_run, testing::{self, Told}, with, Screen, TabRoot};
use crundi_widgets as w;
use gpui::{px, size, Entity, Focusable as _, TestAppContext, VisualTestContext};
use serde_json::{json, Value};

/// The Factories tab in a window, on the run `v`.
fn on<'a>(v: Value, events: &[Value], cx: &'a mut TestAppContext) -> (&'a mut VisualTestContext, Entity<Page>) {
    cx.update(|cx| { crundi_shell::init(cx); gpui_component::init(cx); });
    let (_, cx) = cx.add_window_view(|window, cx| TabRoot(Screen::new(window, cx)));
    cx.simulate_resize(size(px(1400.), px(900.)));
    let id = s(&v, "id");
    cx.update(|_, cx| { with(cx, |f| { f.cur_tab = "factories".into(); f.state_runs = vec![json!({ "id": id, "project": "Demo" })]; }); open_sub("viewer", &id, cx); });
    cx.run_until_parked();
    let page = cx.update(|_, cx| run::page(cx)).unwrap();
    give(&page, v, events, cx);
    (cx, page)
}
/// The run waiting on two answers, with a history of five lines.
fn past() -> Value {
    let mut v = of("r7-running");
    let line = |i: i64, node: &str, by: &str, what: &str| json!({ "seq": i, "at": format!("2026-12-20T10:{i:02}:00.000Z"), "type": "handoff", "nodeId": node, "by": by, "summary": what, "cost": f64::from(i as i32) });
    v["history"] = json!([line(1, "m", "manager", "Go"), line(2, "w", "e1", "Built"), line(3, "m", "manager", "Again"), line(4, "w", "e1", "Built twice"), line(5, "m", "manager", "Once more")]);
    v
}
fn give(page: &Entity<Page>, v: Value, events: &[Value], cx: &mut VisualTestContext) {
    cx.update(|_, cx| { let r = page.read(cx).run.clone(); by_hand::give(&r, v, events, cx); });
    cx.run_until_parked();
}
fn told(page: &Entity<Page>, cx: &mut VisualTestContext) -> Told {
    let t = Told::default();
    let (p, d) = cx.update(|_, cx| { let x = page.read(cx); (x.parts.clone(), x.detail.parts.clone()) });
    t.watch("frame", &p.frame, cx); t.watch("top", &p.top, cx); t.watch("lines", &p.lines, cx); t.watch("strip", &p.strip, cx); t.watch("replay", &p.replay, cx); t.watch("step", &p.step, cx); t.watch("drawn", &p.drawn, cx);
    t.watch("hand", &d.hand, cx); t.watch("history", &d.history, cx); t.watch("limits", &d.lims, cx); t.watch("needs", &d.needs, cx); t.watch("cost", &d.cost, cx); t.watch("found", &d.found, cx); t.watch("merged", &d.merged, cx);
    t
}
fn state(cx: &mut VisualTestContext) -> Value { cx.update(|_, cx| { let mut v = json!({}); run::state(&mut v, cx); v["viewer"].take() }) }
fn act(page: &Entity<Page>, cx: &mut VisualTestContext, f: impl FnOnce(&mut Page, &mut gpui::Context<Page>)) { cx.update(|_, cx| page.update(cx, f)); cx.run_until_parked(); }
fn detail(cx: &mut VisualTestContext) -> Entity<DetailView> { cx.update(|_, cx| tab_run(cx).unwrap().read(cx).detail()).expect("Detail is on show") }

#[gpui::test]
fn an_equal_answer_tells_nobody(cx: &mut TestAppContext) {
    let (cx, page) = on(testing::a_run(), &[], cx);
    let t = told(&page, cx);
    let v = cx.update(|_, cx| (*page.read(cx).value(cx)).clone());
    give(&page, v.clone(), &[], cx);
    assert!(t.take(cx).is_empty());
    // Nor one that differs in what no part shows (the run's own clock).
    let mut v = v;
    v["view"]["figures"]["elapsedMs"] = json!(61_000);
    v["view"]["figures"]["since"] = json!(crate::factories::answers::now_ms() as i64 - 61_000);
    give(&page, v.clone(), &[], cx);
    t.take(cx);
    v["view"]["figures"]["elapsedMs"] = json!(62_000);
    v["updatedAt"] = json!("2026-12-20T12:00:00.000Z");
    give(&page, v, &[], cx);
    assert_eq!(t.take(cx), Vec::<&str>::new());
}

#[gpui::test]
fn a_token_count_never_reaches_the_canvas(cx: &mut TestAppContext) {
    let (cx, page) = on(testing::a_run(), &[], cx);
    let t = told(&page, cx);
    let mut v = cx.update(|_, cx| (*page.read(cx).value(cx)).clone());
    v["usage"] = json!({ "turns": 3, "costUsd": 0.75, "chats": 1 });
    give(&page, v.clone(), &[], cx);
    assert_eq!(t.take(cx), ["top"]);
    // Someone hands off: news to the canvas and the replay; the next cost is not.
    v["history"].as_array_mut().unwrap().push(json!({ "type": "handoff", "nodeId": "w", "by": "e1", "summary": "Built" }));
    v["tokens"][0]["nodeId"] = json!("m");
    give(&page, v.clone(), &[], cx);
    let now = t.take(cx);
    assert!(now.contains(&"drawn") && now.contains(&"replay"), "{now:?}");
    v["usage"] = json!({ "turns": 4, "costUsd": 0.8, "chats": 1 });
    give(&page, v.clone(), &[], cx);
    assert_eq!(t.take(cx), ["top"]);
    // In Detail it is the cost's, and nothing's beside it.
    act(&page, cx, |p, cx| p.show(View::Detail, cx));
    t.take(cx);
    v["usage"] = json!({ "turns": 5, "costUsd": 0.9, "chats": 1 });
    give(&page, v, &[], cx);
    assert_eq!(t.take(cx), ["cost", "top"]);
}

#[gpui::test]
fn moving_the_canvas_draws_the_canvas_alone(cx: &mut TestAppContext) {
    let (cx, page) = on(of("r7-running"), &[], cx);
    let t = told(&page, cx);
    let v = cx.update(|_, cx| tab_run(cx).unwrap().read(cx).canvas()).unwrap();
    cx.update(|_, cx| v.update(cx, |v, cx| v.fold_all(true, cx)));
    cx.run_until_parked();
    assert_eq!(t.take(cx), Vec::<&str>::new());
}

/// Its Wait steps' words change with the time: theirs alone.
#[gpui::test]
fn a_waits_countdown_is_the_waits_alone(cx: &mut TestAppContext) {
    let (cx, page) = on(testing::a_run(), &[], cx);
    let mut v = cx.update(|_, cx| (*page.read(cx).value(cx)).clone());
    let soon = chrono::DateTime::from_timestamp_millis(crate::factories::answers::now_ms() as i64 + 30_000).unwrap().to_rfc3339();
    v["tokens"][0] = json!({ "id": "t2", "nodeId": "w", "status": "wait", "label": "CI", "wait": { "kind": "signal", "what": "CI", "timeoutAt": soon } });
    act(&page, cx, |p, cx| p.show(View::Detail, cx));
    give(&page, v.clone(), &[], cx);
    let t = told(&page, cx);
    let extra = cx.update(|_, cx| page.read(cx).run.read(cx).parts.extra.clone());
    t.watch("waits", &extra, cx);
    std::thread::sleep(std::time::Duration::from_millis(1100));
    give(&page, v, &[], cx);
    assert_eq!(t.take(cx), ["waits"]);
}

#[gpui::test]
fn the_canvas_and_the_chat_are_let_go_with_live(cx: &mut TestAppContext) {
    let (cx, page) = on(of("r7-running"), &[], cx);
    let v = cx.update(|_, cx| tab_run(cx)).unwrap();
    let st = state(cx);
    assert_eq!((st["view"].clone(), st["director"].clone(), st["shown"]["canvas"].is_object(), st["shown"]["dock"].is_object()), (json!("live"), json!("c-dir"), true, true), "{st}");
    act(&page, cx, |p, cx| p.show(View::Detail, cx));
    assert!(cx.update(|_, cx| v.read(cx).canvas().is_none() && v.read(cx).talk().is_none() && v.read(cx).detail().is_some()));
    act(&page, cx, |p, cx| p.show(View::Live, cx));
    assert!(cx.update(|_, cx| v.read(cx).canvas().is_some() && v.read(cx).talk().is_some() && v.read(cx).detail().is_none()));
    // Put away, it stays away for the next run too.
    act(&page, cx, |p, cx| p.hide_chat(true, cx));
    assert_eq!(state(cx)["shown"]["dock"], Value::Null);
    cx.update(|_, cx| { let q = Page::new("r9", "demo", None, cx); assert!(q.read(cx).dock.hidden); });
    // Asked for at a card, it comes.
    cx.update(|_, cx| { let q = Page::new("r9", "demo", Some(Card("t1".into())), cx); assert!(!q.read(cx).dock.hidden); });
}

#[gpui::test]
fn a_run_opens_at_the_card_asked_for(cx: &mut TestAppContext) {
    let (cx, page) = on(of("r7-running"), &[], cx);
    act(&page, cx, |p, cx| { p.hide_chat(true, cx); p.show(View::Detail, cx); });
    cx.update(|_, cx| run::open("r7", Some(Card("p1".into())), cx));
    cx.run_until_parked();
    let same = cx.update(|_, cx| run::page(cx)).unwrap();
    assert!(same == page, "the run on show is not made again");
    assert_eq!(cx.update(|_, cx| (page.read(cx).view, page.read(cx).dock.hidden, page.read(cx).card.clone())), (View::Live, false, Some("p1".into())));
    // Without one: as it was left.
    act(&page, cx, |p, cx| p.hide_chat(true, cx));
    cx.update(|_, cx| open_run_in_tab("r7", cx));
    cx.run_until_parked();
    assert!(cx.update(|_, cx| page.read(cx).dock.hidden));
    // Another run is a page of its own; closed, there is none.
    cx.update(|_, cx| open_run_in_tab("r8", cx));
    cx.run_until_parked();
    assert_eq!(cx.update(|_, cx| run::page(cx).unwrap().read(cx).id.clone()), "r8");
    cx.update(|_, cx| close_sub(cx));
    assert!(cx.update(|_, cx| run::page(cx).is_none()));
}

#[gpui::test]
fn a_past_moment_has_no_clock_and_no_actions(cx: &mut TestAppContext) {
    let (cx, page) = on(past(), &[], cx);
    let total = cx.update(|_, cx| page.read(cx).total(cx));
    assert!(total > 2, "{total}");
    let st = state(cx);
    assert_eq!((st["live"].clone(), st["clock"].clone(), st["slider"]["n"].clone(), st["slider"]["total"].clone()), (json!(true), json!(true), json!(total), json!(total)));
    act(&page, cx, |p, cx| p.go(1, cx));
    let st = state(cx);
    assert_eq!((st["live"].clone(), st["clock"].clone(), st["slider"]["n"].clone(), st["need"].clone(), st["working"].clone()), (json!(false), json!(false), json!(1), Value::Null, json!([])), "{st}");
    // Its time stands still while the run goes on.
    let time = |cx: &mut VisualTestContext| cx.update(|_, cx| page.read(cx).parts.top.read(cx).get().time.elapsed_ms);
    let was = time(cx);
    let mut v = past();
    v["usage"]["costUsd"] = json!(99.0);
    give(&page, v, &[], cx);
    assert_eq!(time(cx), was);
    // The last line is now; so is "Back to live"; a row of Detail goes to its line.
    act(&page, cx, |p, cx| p.go(total, cx));
    assert_eq!(state(cx)["live"], json!(true));
    act(&page, cx, |p, cx| { p.show(View::Detail, cx); p.jump(2, cx); });
    assert_eq!((state(cx)["view"].clone(), state(cx)["slider"]["n"].clone()), (json!("live"), json!(2)));
    act(&page, cx, |p, cx| p.back_to_live(cx));
    assert_eq!(state(cx)["live"], json!(true));
}

#[gpui::test]
fn a_step_shows_its_card_and_esc_closes_one_layer_at_a_time(cx: &mut TestAppContext) {
    let (cx, page) = on(past(), &[], cx);
    let step = cx.update(|_, cx| { let v = page.read(cx).value(cx); arr(&v["snapshot"], "nodes").iter().find(|n| s(n, "type") == "employee").map(|n| s(n, "id")) }).unwrap();
    act(&page, cx, |p, cx| { p.go(1, cx); p.choose(Some(step.clone()), cx); });
    assert_eq!(state(cx)["step"]["id"], json!(step));
    let v = cx.update(|_, cx| tab_run(cx)).unwrap();
    let keys = |cx: &mut VisualTestContext| { let c = cx.update(|_, cx| v.read(cx).canvas()).unwrap(); cx.update(|window, cx| { let f = c.focus_handle(cx); window.focus(&f, cx); }); cx.simulate_keystrokes("escape"); cx.run_until_parked(); };
    keys(cx);
    assert_eq!((state(cx)["step"].clone(), state(cx)["live"].clone()), (Value::Null, json!(false)));
    keys(cx);
    assert_eq!(state(cx)["live"], json!(true));
}

#[gpui::test]
fn the_first_read_says_why_it_failed(cx: &mut TestAppContext) {
    let (cx, page) = on(of("r7-running"), &[], cx);
    cx.update(|_, cx| open_run_in_tab("r8", cx));
    cx.run_until_parked();
    let page2 = cx.update(|_, cx| run::page(cx)).unwrap();
    assert!(page2 != page);
    assert_eq!(state(cx)["first"], json!(""));
    cx.update(|_, cx| { let r = page2.read(cx).run.clone(); by_hand::refuse(&r, "Run not found", cx); });
    cx.run_until_parked();
    assert_eq!(state(cx)["first"], json!("Run not found"));
}

/// Its project is the list's or the state's; with neither, what the run says.
#[gpui::test]
fn a_run_opened_by_its_id_learns_its_project(cx: &mut TestAppContext) {
    let (cx, page) = on(of("r7-running"), &[], cx);
    assert_eq!(cx.update(|_, cx| page.read(cx).run.read(cx).project.clone()), "demo");
    cx.update(|_, cx| open_run_in_tab("r8", cx));
    cx.run_until_parked();
    let page = cx.update(|_, cx| run::page(cx)).unwrap();
    assert_eq!(cx.update(|_, cx| page.read(cx).run.read(cx).project.clone()), "");
    let mut v = of("r7-running");
    (v["id"], v["project"]) = (json!("r8"), json!("Other"));
    give(&page, v, &[], cx);
    assert_eq!(cx.update(|_, cx| page.read(cx).run.read(cx).project.clone()), "other");
}

// ─── Detail ───

#[gpui::test]
fn a_runs_limits_show_what_apply_sends(cx: &mut TestAppContext) {
    let mut v = testing::a_run();
    v["limits"] = json!({ "pauseAt5h": 90, "pauseAtWeek": 90, "maxParallel": 0, "oneAtATimeAbove": 0 });
    let (cx, page) = on(v.clone(), &[], cx);
    act(&page, cx, |p, cx| { p.show(View::Detail, cx); p.change(true, cx); });
    let lims = detail(cx).read_with(cx, |d, _| d.limits());
    let field = |cx: &mut VisualTestContext| cx.update(|_, cx| lims.read(cx).boxes().into_iter().find(|b| b.0 == "pauseAt5h").unwrap().1);
    let shows = |cx: &mut VisualTestContext| { let b = field(cx); cx.update(|_, cx| b.read(cx).value().to_string()) };
    let sends = |cx: &mut VisualTestContext| cx.update(|_, cx| lims.read(cx).state(cx))["usage"]["limits"]["pauseAt5h"].clone();
    let typed = |t: &str, cx: &mut VisualTestContext| {
        let b = field(cx);
        cx.update(|window, cx| { let f = b.focus_handle(cx); window.focus(&f, cx); });
        cx.run_until_parked();
        cx.simulate_keystrokes("secondary-a backspace");
        for c in t.chars() { cx.simulate_input(&c.to_string()); cx.run_until_parked(); }
    };
    assert_eq!(shows(cx), "90");
    typed("75", cx);
    // Something else of the run is news: it is drawn again, what is typed stays.
    v["usage"] = json!({ "turns": 9, "costUsd": 1.5, "chats": 1 });
    give(&page, v, &[], cx);
    assert_eq!((shows(cx), sends(cx).as_f64()), ("75".into(), Some(75.)));
    // Held to what the server takes (50 to 100), as the web's fields are.
    for (t, is) in [("80", 80), ("7.5", 50), ("abc", 50), ("800", 100)] { typed(t, cx); assert_eq!(sends(cx).as_f64(), Some(f64::from(is)), "{t}"); }
    // Apply sends it; Done puts the boxes away.
    typed("80", cx);
    by_hand::sent();
    cx.update(|_, cx| lims.update(cx, |l, cx| assert!(l.apply("usage", cx))));
    cx.run_until_parked();
    let sent = by_hand::sent();
    assert_eq!((sent.len(), sent[0]["action"].clone(), sent[0]["id"].clone(), sent[0]["limits"]["pauseAt5h"].as_f64()), (1, json!("limits"), json!("r1"), Some(80.)));
    act(&page, cx, |p, cx| p.change(false, cx));
    assert!(cx.update(|_, cx| lims.read(cx).boxes().is_empty()));
}

#[gpui::test]
fn a_crash_is_recovered_with_a_note(cx: &mut TestAppContext) {
    let mut v = testing::a_run();
    (v["status"], v["crash"]) = (json!("crashed"), json!({ "reason": "The server restarted" }));
    let (cx, page) = on(v, &[], cx);
    act(&page, cx, |p, cx| p.show(View::Detail, cx));
    assert_eq!(state(cx)["detail"]["crash"], json!("The server restarted"));
    by_hand::sent();
    let d = detail(cx);
    cx.update(|window, cx| d.update(cx, |d, cx| { d.drive("note", "Try the other port", "", window, cx); d.drive("recover-note", "", "", window, cx); }));
    cx.run_until_parked();
    let sent = by_hand::sent();
    assert_eq!((sent.len(), sent[0]["action"].clone(), sent[0]["note"].clone()), (1, json!("recover"), json!("Try the other port")));
}

#[gpui::test]
fn discarding_and_undoing_are_asked_first(cx: &mut TestAppContext) {
    let mut v = testing::a_run();
    (v["status"], v["parentBranch"], v["branch"]) = (json!("finishing"), json!("dev"), json!("factory/x-1"));
    let (cx, page) = on(v, &[], cx);
    act(&page, cx, |p, cx| p.show(View::Detail, cx));
    let press = |what: &str, cx: &mut VisualTestContext| { let d = detail(cx); cx.update(|window, cx| d.update(cx, |d, cx| { d.drive("press", what, "", window, cx); })); cx.run_until_parked(); };
    by_hand::sent();
    press("discard", cx);
    assert!(by_hand::sent().is_empty());
    cx.update(|window, cx| assert!(w::ask_answer(false, None, window, cx)));
    cx.run_until_parked();
    assert!(by_hand::sent().is_empty(), "not discarded");
    press("changes", cx);
    cx.update(|window, cx| assert!(w::ask_answer(true, Some("  A darker header ".into()), window, cx)));
    cx.run_until_parked();
    let sent = by_hand::sent();
    assert_eq!(sent.iter().map(|b| (s(b, "action"), s(b, "choice"), s(b, "note"))).collect::<Vec<_>>(), [("finish".into(), "changes".into(), "A darker header".into())]);
}

/// A run at work has a clock; one that ended or stands still, and a past moment, have none.
#[gpui::test]
fn its_clock_counts_only_while_it_works(cx: &mut TestAppContext) {
    let mut v = past();
    v["view"]["figures"]["since"] = json!(crate::factories::answers::now_ms() as i64 - 65_000);
    let (cx, page) = on(v.clone(), &[], cx);
    let ticking = |cx: &mut VisualTestContext| { for _ in 0..3 { cx.executor().advance_clock(std::time::Duration::from_millis(1100)); cx.run_until_parked(); } cx.update(|_, cx| w::elapsed::ticking(cx)) };
    // (Its chat and its people's rows have none of their own here.)
    act(&page, cx, |p, cx| p.hide_chat(true, cx));
    assert!(ticking(cx));
    act(&page, cx, |p, cx| p.go(2, cx));
    assert!(!ticking(cx), "a past moment");
    act(&page, cx, |p, cx| p.back_to_live(cx));
    assert!(ticking(cx));
    let mut done = of("r7-paused");
    done["view"]["figures"]["since"] = Value::Null;
    give(&page, done, &[], cx);
    assert!(!ticking(cx), "paused");
}

/// Every answer of the server's we have draws, and so do the engine's own runs
/// (every kind of step and line): Live, Detail, each past moment, narrow and wide.
#[gpui::test]
fn every_kind_of_run_draws(cx: &mut TestAppContext) {
    let (cx, _) = on(of("r7-running"), &[], cx);
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../..");
    let mut all: Vec<Value> = ["branched-finished", "department-escalated", "r7-paused", "waiting-kinds", "waiting-on"].iter().map(|n| of(n)).filter(|v| v["view"].is_object()).collect();
    let engine: Value = serde_json::from_str(&std::fs::read_to_string(root.join("android/app/src/test/resources/api/factory-replay.json")).unwrap()).unwrap();
    for c in arr(&engine, "cases") {
        let r = arr(c, "runs").iter().max_by_key(|r| arr(r, "history").len()).unwrap();
        let mut v = of("r7-running");
        (v["snapshot"], v["history"], v["view"]) = (c["factory"].clone(), r["history"].clone(), json!({ "tree": [], "figures": {} }));
        all.push(v);
    }
    assert!(all.len() > 10, "{}", all.len());
    for (i, mut v) in all.into_iter().enumerate() {
        v["id"] = json!(format!("x{i}"));
        cx.update(|_, cx| open_run_in_tab(&s(&v, "id"), cx));
        cx.run_until_parked();
        let page = cx.update(|_, cx| run::page(cx)).unwrap();
        give(&page, v, &[], cx);
        assert_eq!(state(cx)["first"], Value::Null, "{i}");
        act(&page, cx, |p, cx| p.show(View::Detail, cx));
        let total = cx.update(|_, cx| page.read(cx).total(cx));
        for n in 1..=total.min(12) { act(&page, cx, |p, cx| p.jump(n, cx)); }
        for width in [1000., 700., 1400.] { cx.simulate_resize(size(px(width), px(800.))); cx.run_until_parked(); }
    }
}
