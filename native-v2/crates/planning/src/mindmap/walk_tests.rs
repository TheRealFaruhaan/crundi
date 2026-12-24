//! The map walked by its keys (every one the shortcuts name, from their own
//! table), and what phase 8 brought: a place of its own for a panel, what is
//! hidden and found, Move and Link, the details beside the map or over it.

use super::{help::{self, Way}, review_tests::{ask, at, d_act, end_draft, finish_edit, open, open_detail, open_link, open_move, select, st, start_draft, write, Area, Shown, Srv}, *};
use core::prelude::v1::test;
use gpui::{TestAppContext, VisualTestContext};
use serde_json::{json, Value};

/// Trip (Flights, Hotel (Near beach), Visa) and Work (Budget).
fn map() -> Vec<Value> {
    [("trip", "Trip", None), ("flights", "Flights", Some("trip")), ("hotel", "Hotel", Some("trip")), ("visa", "Visa", Some("trip")), ("beach", "Near beach", Some("hotel")), ("work", "Work", None), ("budget", "Budget", Some("work"))]
        .into_iter().map(|(id, text, up)| json!({ "id": id, "text": text, "parentId": up, "notes": [] })).collect()
}
fn on_screen<'a>(cx: &'a mut TestAppContext, srv: &Srv) -> &'a mut VisualTestContext {
    srv.set(|m| m.nodes = map());
    let cx = open(cx, srv);
    cx.update(|window, _| window.activate_window());
    let view = cx.update(|window, cx| { let s = crundi_shell::stores(cx); tab(&s, window, cx) });
    cx.update(|window, cx| if let Some(Some(host)) = window.root::<Shown>() { host.update(cx, |h, cx| { h.0 = Some(view); cx.notify(); }); });
    cx.run_until_parked();
    cx
}
/// As it was, nothing chosen or typed.
fn anew(cx: &mut VisualTestContext, srv: &Srv) {
    at(cx, |window, cx| {
        end_draft(window, cx);
        finish_edit(false, window, cx);
        let p = front(window, cx);
        close_detail(&p, cx);
        with(&p, cx, |s| { s.m.collapsed.clear(); s.m.anchor.clear(); s.m.sel.clear(); });
    });
    srv.set(|m| { m.nodes = map(); m.posts.clear(); });
    at(cx, |_, cx| load(cx));
}
fn press(cx: &mut VisualTestContext, keys: &str) { cx.simulate_keystrokes(keys); cx.run_until_parked(); }
fn typed(cx: &mut VisualTestContext, words: &str) { cx.simulate_input(words); cx.run_until_parked(); }
fn chosen(cx: &mut VisualTestContext) -> String { st(cx)["sel"].as_str().unwrap_or("").to_string() }
fn pick(cx: &mut VisualTestContext, id: &'static str) { at(cx, move |window, cx| select(id, true, window, cx)); }
/// The ideas under `up`, in order.
fn under(srv: &Srv, up: Option<&str>) -> Vec<String> { srv.m.lock().unwrap().nodes.iter().filter(|n| n["parentId"].as_str() == up).map(|n| n["text"].as_str().unwrap_or("").to_string()).collect() }
/// The box of a new idea: under which idea (its words), and after which.
fn draft(cx: &mut VisualTestContext) -> Option<(String, String)> {
    let m = st(cx);
    let words = |id: &Value| m["nodes"].as_array().unwrap().iter().find(|n| n["id"] == *id && n["kind"] == "node").and_then(|n| n["text"].as_str()).unwrap_or("").to_string();
    m["draft"].is_object().then(|| (words(&m["draft"]["parent"]), words(&m["draft"]["after"])))
}
fn is(a: &str, b: &str) -> Option<(String, String)> { Some((a.into(), b.into())) }
/// The keys of the table as GPUI has them.
fn stroke(k: &[&str]) -> String { k.iter().map(|k| match *k { "Esc" => "escape".to_string(), "\u{2212}" => "-".into(), k => k.to_lowercase() }).collect::<Vec<_>>().join("-") }

// 22.1, N11: the shortcuts and this walk are one table. A new row of keys
// without a check here fails.
#[gpui::test]
fn every_key_the_shortcuts_name(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = on_screen(cx, &srv);
    let adding = |cx: &mut VisualTestContext| { at(cx, |window, cx| start_draft(Some("trip".into()), Some("hotel".into()), window, cx)); typed(cx, "Car"); };
    let editing = |cx: &mut VisualTestContext| { pick(cx, "hotel"); press(cx, "enter"); typed(cx, " one"); };
    let mut done = 0;
    for g in help::TABLE { for r in g.rows { for way in help::ways(r.keys) {
        let Way::Keys(k) = way else {
            // By the pointer: test/planning/mindmap-press.mjs, or its own check below.
            assert!(["Add idea", "Click", "Double-click", "Drag onto an idea", "Drag to the edge of an idea", "Drag onto empty map", "Drag onto a chat or terminal", "Move", "pinch", "Fit", "Fold button", "Hover", "Filter ideas", "Projects", "Show finished", "Tap", "Tap again", "Hold, then drag", "Pinch", "add idea"].contains(&match way { Way::Word(w) => w, _ => "" }), "{}", r.keys);
            continue;
        };
        anew(cx, &srv);
        done += 1;
        let keys = stroke(&k);
        match (g.name, keys.as_str()) {
            ("Adding ideas", "enter") => { adding(cx); press(cx, "enter"); assert_eq!((draft(cx), under(&srv, Some("trip"))), (None, vec!["Flights".into(), "Hotel".into(), "Car".into(), "Visa".into()])); let s = chosen(cx); assert!(st(cx)["nodes"].as_array().unwrap().iter().any(|n| n["id"] == s && n["text"] == "Car")); }
            ("Adding ideas", "ctrl-enter") => { adding(cx); press(cx, "ctrl-enter"); assert_eq!(draft(cx), is("Trip", "Car")); }
            ("Adding ideas", "tab") => { adding(cx); press(cx, "tab"); assert_eq!(draft(cx), is("Car", "")); }
            ("Adding ideas", "shift-tab") => {
                adding(cx); press(cx, "shift-tab"); assert_eq!(draft(cx), is("", "Trip"));
                // Empty it still steps out; from the top, a new top-level idea.
                at(cx, |window, cx| start_draft(Some("hotel".into()), None, window, cx)); press(cx, "shift-tab"); assert_eq!(draft(cx), is("Trip", "Hotel"));
            }
            ("Adding ideas", "shift-enter") => { adding(cx); press(cx, "shift-enter"); typed(cx, "two"); assert_eq!(st(cx)["draft"]["text"], "Car\ntwo"); }
            ("Adding ideas", "escape") => { adding(cx); press(cx, "escape"); assert_eq!((draft(cx), under(&srv, Some("trip")).len()), (None, 3)); }
            ("Editing", "enter") => { editing(cx); press(cx, "enter"); assert_eq!((under(&srv, Some("trip"))[1].as_str(), chosen(cx).as_str(), st(cx)["edit"].is_null()), ("Hotel one", "hotel", true)); }
            ("Editing", "ctrl-enter") => { editing(cx); press(cx, "ctrl-enter"); assert_eq!((under(&srv, Some("trip"))[1].as_str(), draft(cx)), ("Hotel one", is("Trip", "Hotel one"))); }
            ("Editing", "escape") => { editing(cx); press(cx, "escape"); assert_eq!((under(&srv, Some("trip"))[1].as_str(), st(cx)["edit"].is_null(), chosen(cx).as_str()), ("Hotel", true, "hotel")); }
            ("Editing", "tab") => { editing(cx); press(cx, "tab"); assert_eq!(draft(cx), is("Hotel one", "")); }
            ("Editing", "shift-tab") => { editing(cx); press(cx, "shift-tab"); assert_eq!(draft(cx), is("", "Trip")); }
            ("Moving about", "ctrl-shift-up") => { pick(cx, "budget"); press(cx, "ctrl-shift-up"); assert_eq!(chosen(cx), "visa", "into the parent before"); }
            ("Moving about", "ctrl-shift-down") => { pick(cx, "visa"); press(cx, "ctrl-shift-down"); assert_eq!(chosen(cx), "budget", "into the next parent"); }
            ("Moving about", "ctrl-shift-left") => { pick(cx, "beach"); press(cx, "ctrl-shift-left"); assert_eq!(chosen(cx), "hotel"); }
            ("Moving about", "ctrl-shift-right") => {
                pick(cx, "trip"); press(cx, "-"); assert_eq!(st(cx)["collapsed"], json!(["trip"]));
                press(cx, "ctrl-shift-right"); assert_eq!((chosen(cx).as_str(), st(cx)["collapsed"].as_array().unwrap().len()), ("hotel", 0), "unfolded, then the middle one");
                // While editing: saved, and the editing goes along.
                press(cx, "enter"); typed(cx, " two"); press(cx, "ctrl-shift-right");
                assert_eq!((under(&srv, Some("trip"))[1].as_str(), st(cx)["edit"]["id"].as_str()), ("Hotel two", Some("beach")));
                // While adding too: a new idea only when it has words.
                press(cx, "ctrl-enter"); typed(cx, "Pool"); press(cx, "ctrl-shift-left");
                assert_eq!((under(&srv, Some("hotel")), st(cx)["edit"]["id"].as_str()), (vec!["Near beach".to_string(), "Pool".into()], Some("hotel")));
            }
            ("Moving about", "enter") => { pick(cx, "hotel"); press(cx, "enter"); assert_eq!(st(cx)["edit"]["id"], "hotel"); }
            ("Moving about", "ctrl-enter") => { pick(cx, "hotel"); press(cx, "ctrl-enter"); assert_eq!(draft(cx), is("Trip", "Hotel")); }
            ("Moving about", "tab") => { pick(cx, "hotel"); press(cx, "tab"); assert_eq!(draft(cx), is("Hotel", "")); }
            ("Moving about", "shift-tab") => { pick(cx, "hotel"); press(cx, "shift-tab"); assert_eq!(draft(cx), is("", "Trip")); }
            ("Moving about", "escape") => { pick(cx, "hotel"); press(cx, "escape"); assert_eq!(chosen(cx), ""); }
            ("Moving about", "delete") => {
                pick(cx, "hotel"); press(cx, "delete");
                assert_eq!(st(cx)["ring"], json!({ "warn": true, "msg": "Press Delete again to delete it and the 1 idea under it" }));
                // Any other key: not any more.
                press(cx, "right"); assert_eq!(st(cx)["ring"]["warn"], false); assert_eq!(srv.texts().len(), 7);
                press(cx, "delete delete"); assert_eq!((under(&srv, Some("trip")), chosen(cx).as_str()), (vec!["Flights".to_string(), "Visa".into()], "visa"));
            }
            ("Looking around", "ctrl-scroll") => { let z = st(cx)["zoom"].as_f64().unwrap(); at(cx, |window, cx| { let p = front(window, cx); wheel_zoom(&p, 1., 10., 10., cx); }); assert_ne!(st(cx)["zoom"].as_f64().unwrap(), z); }
            ("Looking around", z @ ("ctrl-+" | "ctrl--")) => for typing in [false, true] {
                pick(cx, "hotel"); if typing { press(cx, "enter"); }
                let was = st(cx)["zoom"].as_f64().unwrap(); press(cx, z);
                let by = st(cx)["zoom"].as_f64().unwrap() / was;
                assert!((by - if z == "ctrl-+" { 1.2 } else { 1. / 1.2 }).abs() < 0.001, "{z} typing {typing}: {by}");
            },
            ("Looking around", "+") => { pick(cx, "trip"); press(cx, "-"); press(cx, "+"); assert!(st(cx)["collapsed"].as_array().unwrap().is_empty()); press(cx, "="); assert!(st(cx)["collapsed"].as_array().unwrap().is_empty(), "only its own half"); }
            ("Looking around", "-") => { pick(cx, "trip"); press(cx, "- -"); assert_eq!(st(cx)["collapsed"], json!(["trip"]), "only its own half"); }
            (g, k) => panic!("no check of {k} ({g})"),
        }
    } } }
    assert_eq!(done, 26);
}

// 8.4: the keys are the map's again when its box closes, not when something
// else has them; Ctrl+Shift and an arrow in the filter choose words there.
#[gpui::test]
fn a_closing_box_leaves_the_keys_where_they_went(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = on_screen(cx, &srv);
    pick(cx, "hotel");
    press(cx, "enter");
    typed(cx, " one");
    at(cx, |window, cx| { let p = front(window, cx); let i = p.read(cx).ui.search.read(cx).input().clone(); i.update(cx, |i, cx| i.focus(window, cx)); });
    assert_eq!((under(&srv, Some("trip"))[1].as_str(), st(cx)["edit"].is_null()), ("Hotel one", true), "a press elsewhere saves");
    typed(cx, "bea");
    assert_eq!(st(cx)["search"], "bea", "and what is typed goes into the filter");
    press(cx, "ctrl-shift-left");
    assert_eq!(chosen(cx), "hotel");
}

// 8.5: the tab and a panel are both alive, each with its own zoom, folds and
// selection; the ideas are the same.
#[gpui::test]
fn two_places_have_their_own_view(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = on_screen(cx, &srv);
    let (tab, pane) = cx.update(|window, cx| (front(window, cx), make(Some("harbour".into()), window, cx)));
    let (t, p) = (tab.clone(), pane.clone());
    at(cx, move |window, cx| {
        super::select(&t, "hotel", false, window, cx);
        super::select(&p, "work", false, window, cx);
        set_zoom(&t, 0.5, 0., 0., cx);
        set_zoom(&p, 2., 0., 0., cx);
        fold(&p, "trip", window, cx);
    });
    let of_place = |at: &At, cx: &mut VisualTestContext| cx.update(|_, cx| { let m = at.read(cx); (m.sel.clone(), m.zoom, m.collapsed.len(), project_of(at, cx)) });
    let here = crundi_project(cx);
    assert_eq!(of_place(&tab, cx), ("hotel".into(), 0.5, 0, here));
    assert_eq!(of_place(&pane, cx), ("work".into(), 2., 1, "harbour".into()));
    // An idea added in one is in the other.
    srv.set(|m| m.nodes.push(json!({ "id": "new", "text": "New", "parentId": null, "notes": [] })));
    at(cx, |_, cx| load(cx));
    at(cx, { let p = pane.clone(); move |window, cx| shown(&p, window, cx) });
    for at in [&tab, &pane] { assert!(cx.update(|_, cx| at.read(cx).rows.iter().any(|r| r.id == "new"))); }
    // A panel that is gone is forgotten.
    drop(pane);
    cx.run_until_parked();
    assert_eq!({ let n = cx.update(|_, cx| places(cx).len()); n }, 1);
}
fn crundi_project(cx: &mut VisualTestContext) -> String { cx.update(|_, cx| crundi_shell::project(cx)) }

// N11: what the filter, the projects and Show finished leave, and how it is counted.
#[gpui::test]
fn what_is_hidden_and_what_is_found(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = on_screen(cx, &srv);
    srv.set(|m| for n in m.nodes.iter_mut() {
        if n["id"] == "work" || n["id"] == "budget" { n["effectiveProject"] = json!("harbour"); n["project"] = if n["id"] == "work" { json!("harbour") } else { json!("") }; }
        if n["id"] == "hotel" { n["linkedTask"] = json!({ "taskId": "k1", "project": "" }); n["linkedTaskInfo"] = json!({ "kind": "task", "title": "Rooms", "status": "done" }); }
    });
    at(cx, |_, cx| load(cx));
    let go = |a: &'static str, id: &'static str, cx: &mut VisualTestContext| at(cx, move |window, cx| { let p = front(window, cx); act(&p, a, id, window, cx); });
    let ideas = |cx: &mut VisualTestContext| st(cx)["nodes"].as_array().unwrap().iter().filter(|n| n["kind"] == "node").count();
    assert_eq!((ideas(cx), &st(cx)["hiddenCount"]), (7, &json!(0)));
    // General last; a project hidden takes its ideas; finished takes what is under it.
    assert_eq!(st(cx)["projects"].as_array().unwrap().iter().map(|p| p["key"].as_str().unwrap()).collect::<Vec<_>>(), ["harbour", ""]);
    go("project", "harbour", cx);
    assert_eq!((ideas(cx), &st(cx)["hiddenCount"]), (5, &json!(2)));
    go("finished", "", cx);
    assert_eq!((ideas(cx), &st(cx)["hiddenCount"], &st(cx)["finished"]), (3, &json!(4), &json!(false)));
    // Asked for from outside, an idea out of view is shown.
    at(cx, |window, cx| flash_node("beach", false, window, cx));
    assert_eq!((ideas(cx), chosen(cx).as_str()), (7, "beach"));
    go("finished", "", cx);
    go("show-all", "", cx);
    assert_eq!((ideas(cx), &st(cx)["finished"]), (7, &json!(true)));
    // The filter: the matches lit, the rest dim, every fold open while it has words.
    at(cx, |window, cx| { let p = front(window, cx); fold(&p, "trip", window, cx); });
    assert_eq!(ideas(cx), 3);
    at(cx, |window, cx| { let p = front(window, cx); set_query(&p, "ROOMS", window, cx); });
    let m = st(cx);
    assert_eq!((ideas(cx), &m["found"]), (7, &json!("1 idea")), "the linked card's words count");
    assert!(m["nodes"].as_array().unwrap().iter().filter(|n| n["kind"] == "node").all(|n| (n["id"] == "hotel") == (n["hit"] == true) && (n["id"] == "hotel") != (n["dim"] == true)));
    at(cx, |window, cx| { let p = front(window, cx); set_query(&p, "zzz", window, cx); });
    assert_eq!(st(cx)["found"], "None found");
    at(cx, |window, cx| { let p = front(window, cx); set_query(&p, "", window, cx); });
    assert_eq!((ideas(cx), &st(cx)["found"]), (3, &Value::Null), "the folds are back");
}

// MM13: a move is asked; refused, the dialog stays and says why.
#[gpui::test]
fn move_waits_for_the_server(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = on_screen(cx, &srv);
    at(cx, |window, cx| open_move("hotel", window, cx));
    let m = st(cx)["move"].clone();
    assert_eq!((&m["title"], &m["up"], &m["down"], &m["top"], &m["rows"]), (&json!("Move \u{201c}Hotel\u{201d}"), &json!(true), &json!(true), &json!(true), &json!(["flights", "visa", "work", "budget"])));
    let go = |how: &'static str, to: &'static str, cx: &mut VisualTestContext| at(cx, move |_, cx| { let Some(Dlg::Move(m)) = of(cx, |d| d.dialog.clone()) else { panic!("no Move") }; m.update(cx, |m, cx| m.go(how, to, cx)); });
    srv.set(|m| m.refuse = true);
    go("down", "", cx);
    assert_eq!(st(cx)["move"]["why"], "Could not move the idea: The disk is full");
    assert_eq!(under(&srv, Some("trip")), ["Flights", "Hotel", "Visa"]);
    srv.set(|m| m.refuse = false);
    go("down", "", cx);
    assert!(st(cx)["move"].is_null());
    assert_eq!(under(&srv, Some("trip")), ["Flights", "Visa", "Hotel"]);
    at(cx, |window, cx| open_move("hotel", window, cx));
    assert_eq!((&st(cx)["move"]["up"], &st(cx)["move"]["down"]), (&json!(true), &json!(false)));
    go("under", "work", cx);
    assert_eq!(under(&srv, Some("work")), ["Budget", "Hotel"]);
    at(cx, |window, cx| open_move("beach", window, cx));
    go("top", "", cx);
    assert_eq!(under(&srv, None), ["Trip", "Work", "Near beach"]);
}

// MM14 to MM16: a card, a subtask, or only the project; refused, it stays.
#[gpui::test]
fn link_waits_for_the_server(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = on_screen(cx, &srv);
    cx.update(|_, cx| { let s = crundi_shell::stores(cx); s.projects.update(cx, |p, cx| p.set_projects(vec![json!({ "alias": "harbour", "name": "Harbour lights" })], cx)); });
    at(cx, |window, cx| open_link("hotel", window, cx));
    let l = st(cx)["link"].clone();
    assert_eq!((&l["names"], &l["scope"], &l["loading"]), (&json!(["Harbour lights"]), &json!("Scope to \u{201c}Harbour lights\u{201d} (no task)"), &json!(false)), "{l}");
    assert_eq!(l["rows"], json!([{ "task": "k1", "todo": "", "text": "Winter lines", "status": "In progress", "done": false }, { "task": "k1", "todo": "t1", "text": "Berth 7", "status": "", "done": false }]));
    let go = |f: fn(&mut LinkTo, &mut gpui::Context<LinkTo>), cx: &mut VisualTestContext| at(cx, move |_, cx| { let Some(Dlg::Link(l)) = of(cx, |d| d.dialog.clone()) else { panic!("no Link") }; l.update(cx, f); });
    srv.set(|m| m.refuse = true);
    go(|l, cx| l.link("k1", "t1", cx), cx);
    assert_eq!(st(cx)["link"]["why"], "Could not link the task: The disk is full");
    srv.set(|m| m.refuse = false);
    go(|l, cx| l.link("k1", "t1", cx), cx);
    assert!(st(cx)["link"].is_null());
    assert_eq!(srv.m.lock().unwrap().posts.last(), Some(&json!({ "action": "linkNode", "id": "hotel", "project": "harbour", "taskId": "k1", "todoId": "t1" })));
    // Under an idea with a project there is no choice.
    srv.set(|m| for n in m.nodes.iter_mut() { n["effectiveProject"] = json!("harbour"); });
    at(cx, |_, cx| load(cx));
    at(cx, |window, cx| open_link("hotel", window, cx));
    assert_eq!(st(cx)["link"]["lockedText"], "Scoped to \u{201c}Harbour lights\u{201d} (inherited from the idea above): only tasks in this project can be linked");
    go(|l, cx| l.scope(cx), cx);
    assert_eq!(srv.m.lock().unwrap().posts.last(), Some(&json!({ "action": "scopeProject", "id": "hotel", "project": "harbour" })));
}

// MM11: beside the map, which stays alive; under 600 over it.
#[gpui::test]
fn the_details_are_beside_the_map_or_over_it(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = on_screen(cx, &srv);
    at(cx, |window, cx| open_detail("trip", window, cx));
    let d = st(cx)["detail"].clone();
    assert_eq!((&d["sheet"], &d["kids"]), (&json!(false), &json!(3)));
    assert!(!cx.update(|_, cx| crundi_widgets::modal_open(cx)));
    // The map takes its keys still, and the details follow what changes.
    pick(cx, "trip");
    press(cx, "-");
    assert_eq!(st(cx)["collapsed"], json!(["trip"]));
    srv.set(|m| m.nodes[0]["text"] = json!("A long trip"));
    at(cx, |_, cx| load(cx));
    assert_eq!(st(cx)["detail"]["title"], "A long trip");
    // One Esc lets go of the idea, the next closes the details.
    press(cx, "escape");
    assert_eq!((chosen(cx).as_str(), st(cx)["detail"].is_null()), ("", false));
    press(cx, "escape");
    assert!(st(cx)["detail"].is_null());
    at(cx, |window, cx| open_detail("trip", window, cx));
    // Too narrow for both: over the map, what is typed with it.
    at(cx, |window, cx| { d_act("edit", window, cx); write(Area::Detail, "Longer", window, cx); });
    cx.simulate_resize(gpui::size(gpui::px(420.), gpui::px(700.)));
    cx.run_until_parked();
    let d = st(cx)["detail"].clone();
    assert_eq!((&d["sheet"], &d["text"]), (&json!(true), &json!("Longer")));
    assert!(cx.update(|_, cx| crundi_widgets::modal_open(cx)));
    // The scrim or Esc asks first.
    at(cx, |window, cx| crundi_widgets::modal_leave(window, cx));
    assert_eq!(ask(cx)["title"], "Leave this page?");
    at(cx, |window, cx| { assert!(crundi_widgets::ask_answer(true, None, window, cx)); });
    assert!(st(cx)["detail"].is_null());
    // Its idea deleted elsewhere: the details go with it.
    at(cx, |window, cx| open_detail("visa", window, cx));
    srv.set(|m| m.nodes.retain(|n| n["id"] != "visa"));
    at(cx, |_, cx| load(cx));
    assert!(st(cx)["detail"].is_null() && !cx.update(|_, cx| crundi_widgets::modal_open(cx)));
}

// "In the hand": a load that comes while an idea is dragged waits.
#[gpui::test]
fn a_load_waits_for_the_idea_in_the_hand(cx: &mut TestAppContext) {
    let srv = Srv::start();
    let cx = on_screen(cx, &srv);
    let b = |id: &str, cx: &mut VisualTestContext| { let m = st(cx); let b = m["nodes"].as_array().unwrap().iter().find(|n| n["id"] == id).unwrap()["box"].clone(); let n = |k: &str| b[k].as_f64().unwrap() as f32; gpui::point(gpui::px(n("x") + n("w") / 2.), gpui::px(n("y") + n("h") / 2.)) };
    let (from, to) = (b("visa", cx), b("work", cx));
    cx.simulate_mouse_down(from, gpui::MouseButton::Left, Default::default());
    cx.simulate_mouse_move(from + gpui::point(gpui::px(12.), gpui::px(0.)), gpui::MouseButton::Left, Default::default());
    cx.simulate_mouse_move(to, gpui::MouseButton::Left, Default::default());
    cx.run_until_parked();
    assert_eq!(st(cx)["drag"]["id"], "visa");
    srv.set(|m| m.nodes[0]["text"] = json!("Read later"));
    at(cx, |_, cx| load(cx));
    let words = |cx: &mut VisualTestContext| st(cx)["nodes"].as_array().unwrap().iter().any(|n| n["text"] == "Read later");
    assert!(!words(cx));
    cx.simulate_mouse_up(to, gpui::MouseButton::Left, Default::default());
    cx.run_until_parked();
    assert!(st(cx)["drag"].is_null() && words(cx));
    assert_eq!(under(&srv, Some("work")), ["Budget", "Visa"]);
}
