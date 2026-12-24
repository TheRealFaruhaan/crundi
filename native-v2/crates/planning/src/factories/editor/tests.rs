//! What an edit draws, what the panels do to the factory, the Dry run by the server's answers, an older server. No
//! server: its answers are given by hand.

// (No glob: gpui's own `test` would come with it.)
use super::{connect_ids, dry, dry_props, flow_view, props, select, test as hand, with, InSide, Sel};
use crate::factories::{act, edit_field, publish, redraw_tests::{factory, Told}, store, with as tab, Screen, TabRoot};
use gpui::{px, size, TestAppContext, VisualTestContext};
use serde_json::{json, Value};

fn s(v: &Value, k: &str) -> String { super::s(v, k) }

/// A department: Lead runs Shell (Dev, then back) and hands its Finish to the Director; Ada works for the Director.
fn departments() -> Value {
    let edge = |id: &str, a: &str, h: &str, b: &str| json!({ "id": id, "kind": "flow", "source": a, "sourceHandle": h, "target": b, "maxRounds": 0 });
    json!({ "id": "f1", "name": "Pair", "version": 3, "settings": {},
        "roster": [{ "id": "manager", "name": "Manager" }, { "id": "e1", "name": "Lead", "role": "manager", "department": "Web" }, { "id": "e2", "name": "Dev" }, { "id": "e3", "name": "Ada" }],
        "nodes": [{ "id": "s", "type": "start", "position": { "x": 0, "y": 0 } }, { "id": "d", "type": "manager", "position": { "x": 0, "y": 160 } },
            { "id": "m", "type": "manager", "employeeId": "e1", "branches": [{ "id": "b1", "name": "Shell" }], "position": { "x": 0, "y": 480 } },
            { "id": "w", "type": "employee", "employeeId": "e2", "position": { "x": 0, "y": 800 } }, { "id": "x", "type": "employee", "employeeId": "e3", "position": { "x": 480, "y": 480 } },
            { "id": "z", "type": "end", "position": { "x": 480, "y": 160 } }],
        "edges": [edge("a", "s", "out", "d"), edge("b", "d", "out", "m"), edge("c", "m", "b1", "w"), edge("e", "w", "out", "m"), edge("f", "m", "finish", "d"), edge("g", "d", "finish", "z")] })
}

/// What this server can do.
fn can(cx: &mut VisualTestContext, list: Option<&[&str]>) {
    let list = list.map(|l| l.iter().map(|x| x.to_string()).collect::<Vec<_>>());
    cx.update(|_, cx| { let _ = crundi_shell::caps::entity(cx); let turn = crundi_shell::caps::turn(cx); crundi_shell::caps::answered(cx, turn, list); });
    cx.run_until_parked();
}
const NEW: &[&str] = &["factory-branches", "factory-finish-onward", "factory-autocompact", "factory-dry-run"];

/// The tab in a window, on the editor with `f`.
fn editing(f: Value, cx: &mut TestAppContext) -> &mut VisualTestContext {
    cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crundi_widgets::init(cx); });
    let (_, cx) = cx.add_window_view(|window, cx| TabRoot(Screen::new(false, window, cx)));
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.update(|_, cx| { tab(cx, |t| { t.cur_tab = "factories".into(); t.tab.sub = "editor".into(); }); hand::open(f, cx); });
    draw(cx);
    cx
}
fn draw(cx: &mut VisualTestContext) { for _ in 0..2 { cx.run_until_parked(); cx.update(|w, cx| w.draw(cx).clear(cx)); } cx.run_until_parked(); }
fn go(cx: &mut VisualTestContext, a: &str, x: &str) { cx.update(|_, cx| act(a, x, "", cx)); draw(cx); }
fn put(cx: &mut VisualTestContext, k: &str, v: &str) { cx.update(|_, cx| edit_field("ed", k, v, cx)); draw(cx); }
fn see(cx: &mut VisualTestContext) -> Value { cx.update(|_, cx| props(cx)) }
fn has(cx: &mut VisualTestContext) -> Value { cx.update(|_, cx| hand::factory(cx)) }
fn person(f: &Value, id: &str) -> Value { f["roster"].as_array().unwrap().iter().find(|r| r["id"] == id).cloned().unwrap_or_default() }
fn node(f: &Value, id: &str) -> Value { f["nodes"].as_array().unwrap().iter().find(|r| r["id"] == id).cloned().unwrap_or_default() }

// ─── What is drawn ───

#[gpui::test]
fn the_editor_draws_what_an_edit_changed(cx: &mut TestAppContext) {
    cx.update(|cx| { tab(cx, |f| { f.cur_tab = "factories".into(); f.tab.sub = "editor".into(); }); hand::open(factory(), cx); });
    let h = cx.update(store::handles);
    let p = cx.update(|cx| h.edit.read(cx).parts.clone());
    let told = Told::default();
    told.watch("frame", &p.frame, cx); told.watch("top", &p.top, cx); told.watch("notes", &p.notes, cx); told.watch("left", &p.left, cx); told.watch("side", &p.side, cx);
    told.watch("page", &h.shown.page, cx); told.watch("dialogs", &h.shown.dialogs, cx); told.watch("tab", &h.shown.tab, cx);
    // The same value again: nothing at all.
    cx.update(|cx| edit_field("ed", "name", "Pair", cx));
    assert!(told.take(cx).is_empty());
    // The setup command is on the pane, and makes it unsaved; the team does not show it.
    cx.update(|cx| edit_field("ed", "setup", "npm ci", cx));
    assert_eq!(told.take(cx), ["side", "top"]);
    // More of it: the bar said "Unsaved" already.
    cx.update(|cx| edit_field("ed", "setup", "npm ci -s", cx));
    assert_eq!(told.take(cx), ["side"]);
    // A step moved (its own panel beside it) is the canvas's alone.
    cx.update(|cx| { select(Some(Sel::Node("w".into())), cx); publish(cx); });
    told.take(cx);
    cx.update(|cx| { super::edit(super::Edit::Move { id: "w".into(), x: 64.0, y: 432.0 }, cx); publish(cx); });
    assert_eq!(told.take(cx), Vec::<&str>::new());
    // A person's name is in the team and on the pane.
    cx.update(|cx| act("e-person", "e1", "", cx));
    told.take(cx);
    cx.update(|cx| edit_field("ed", "p-name", "Grace", cx));
    assert_eq!(told.take(cx), ["left", "side"]);
}

/// Still: nothing of it draws, whatever stands in the side.
#[gpui::test]
fn nothing_draws_while_nothing_happens(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    for x in [None, Some(Sel::Node("m".into())), Some(Sel::Node("x".into())), Some(Sel::Edge("c".into()))] {
        cx.update(|_, cx| { select(x, cx); publish(cx); });
        draw(cx);
        cx.executor().advance_clock(std::time::Duration::from_secs(2));
        draw(cx);
        let drew = || super::view::DREW.with_borrow_mut(std::mem::take);
        assert!(drew().contains_key("fx-edit-side"));
        cx.executor().advance_clock(std::time::Duration::from_secs(3));
        draw(cx);
        // (The frame around them is drawn with the test's window, which `draw` asks for.)
        assert_eq!(drew().into_keys().filter(|k| *k != "fx-edit").collect::<Vec<_>>(), Vec::<&str>::new());
    }
}

/// A long description stands with all its lines when its panel opens: the box counts them by its real width.
#[gpui::test]
fn a_description_opens_with_all_its_lines(cx: &mut TestAppContext) {
    let cx = editing(factory(), cx);
    let words = "Takes a change from an idea to the branch, one careful step after the other, and shows what it made. ";
    for n in 1..=7 {
        let mut f = factory();
        f["settings"]["x"] = json!(n);
        f["description"] = json!(words.repeat(n));
        cx.update(|_, cx| hand::open(f, cx));
        draw(cx);
        let (line, height, rows) = cx.update(|_, cx| super::fields::lines_of("description", cx));
        assert!(rows >= 3 && height >= line * rows.min(12) as f32, "{n}: {rows} rows of {line:?} in {height:?}");
    }
}

// ─── What the panels do ───

#[gpui::test]
fn a_person_becomes_a_manager_with_branches_and_back(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    can(cx, Some(NEW));
    go(cx, "e-person", "e3");
    assert_eq!(s(&see(cx), "sel"), "person:e3");
    go(cx, "e-role", "manager");
    let f = has(cx);
    assert_eq!((s(&person(&f, "e3"), "role"), s(&node(&f, "x"), "type")), ("manager".into(), "manager".into()));
    go(cx, "e-branch-add", "");
    let f = has(cx);
    let b = node(&f, "x")["branches"].as_array().unwrap().last().unwrap().clone();
    assert!(!s(&b, "id").is_empty());
    // Its name is typed in the row, the keys there already.
    go(cx, "e-branch-rename", &s(&b, "id"));
    let key = format!("branch-name:{}", s(&b, "id"));
    put(cx, &key, "Docs");
    assert_eq!(s(node(&has(cx), "x")["branches"].as_array().unwrap().last().unwrap(), "name"), "Docs");
    go(cx, "e-branch-remove", &s(&b, "id"));
    let left = node(&has(cx), "x")["branches"].as_array().map_or(0, |l| l.iter().filter(|x| x["id"] == b["id"]).count());
    assert_eq!(left, 0);
    go(cx, "e-role", "employee");
    let f = has(cx);
    assert_eq!((s(&person(&f, "e3"), "role") == "manager", s(&node(&f, "x"), "type")), (false, "employee".into()));
    // One with somebody in its department stays a manager, and the panel says why.
    go(cx, "e-person", "e1");
    go(cx, "e-role", "employee");
    assert_eq!(s(&person(&has(cx), "e1"), "role"), "manager");
}

#[gpui::test]
fn reports_to_opens_the_one_above(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    go(cx, "e-person", "e2");
    go(cx, "e-reports", "");
    assert_eq!(s(&see(cx), "sel"), "person:e1");
    go(cx, "e-reports", "");
    assert_eq!(s(&see(cx), "sel"), "person:manager");
}

#[gpui::test]
fn a_finish_goes_to_a_step_after_it_where_the_server_runs_that(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    can(cx, Some(NEW));
    go(cx, "e-person", "e1");
    go(cx, "e-finish-to", "+");
    let f = has(cx);
    let fin = f["edges"].as_array().unwrap().iter().find(|e| e["source"] == "m" && e["sourceHandle"] == "finish").unwrap().clone();
    assert_ne!(fin["target"], json!("d"));
    assert_eq!(s(&node(&f, fin["target"].as_str().unwrap()), "type"), "employee");
    // (The new step comes back to the parent.)
    assert!(f["edges"].as_array().unwrap().iter().any(|e| e["source"] == fin["target"] && e["target"] == "d"));
}

#[gpui::test]
fn auto_compact_and_a_model_by_its_name(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    can(cx, Some(NEW));
    go(cx, "e-person", "e3");
    put(cx, "autocompact", "200000");
    put(cx, "model", "fable");
    assert_eq!((person(&has(cx), "e3")["autocompact"].clone(), s(&person(&has(cx), "e3"), "model")), (json!(200_000), "fable".into()));
    put(cx, "model", "claude-next-7");
    put(cx, "p-name", "Ada L.");
    assert_eq!((s(&person(&has(cx), "e3"), "model"), s(&person(&has(cx), "e3"), "name")), ("claude-next-7".into(), "Ada L.".into()));
    put(cx, "autocompact", "auto");
    assert_eq!(person(&has(cx), "e3")["autocompact"], json!("auto"));
}

/// Esc closes one thing at a time: the side's view, then the choice. Ctrl+Z and Ctrl+Shift+Z anywhere in it.
#[gpui::test]
fn the_keys(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    go(cx, "e-tab", "issues");
    assert_eq!(s(&see(cx), "tab"), "issues");
    cx.update(|w, cx| { let c = flow_view(cx).unwrap(); let h = gpui::Focusable::focus_handle(c.read(cx), cx); w.focus(&h, cx); });
    draw(cx);
    cx.simulate_keystrokes("escape");
    draw(cx);
    assert_eq!(s(&see(cx), "tab"), "edit");
    cx.update(|_, cx| { select(Some(Sel::Node("x".into())), cx); publish(cx); });
    go(cx, "e-tab", "team");
    cx.simulate_keystrokes("escape");
    draw(cx);
    assert_eq!((s(&see(cx), "tab"), s(&see(cx), "sel")), ("edit".into(), "node:x".into()), "the team alone");
    cx.simulate_keystrokes("right");
    draw(cx);
    assert_eq!(node(&has(cx), "x")["position"]["x"], json!(496));
    cx.simulate_keystrokes("secondary-z");
    draw(cx);
    assert_eq!(node(&has(cx), "x")["position"]["x"], json!(480));
    cx.simulate_keystrokes("secondary-shift-z");
    draw(cx);
    assert_eq!(node(&has(cx), "x")["position"]["x"], json!(496));
    assert_eq!(s(&see(cx), "sel"), "node:x");
    cx.simulate_keystrokes("escape");
    draw(cx);
    assert_eq!(s(&see(cx), "sel"), "");
    cx.update(|_, cx| { select(Some(Sel::Node("x".into())), cx); publish(cx); });
    draw(cx);
    cx.simulate_keystrokes("delete");
    draw(cx);
    assert!(node(&has(cx), "x").is_null());
}

/// A new step for a person opens the team beside it; the one picked there does it, and the ground lets it go.
#[gpui::test]
fn a_step_asks_whose_it_is(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    go(cx, "e-add", "employee:");
    assert_eq!(s(&see(cx), "tab"), "team");
    let id = s(&see(cx), "sel").trim_start_matches("node:").to_string();
    go(cx, "e-seat", "e3");
    assert_eq!(s(&node(&has(cx), &id), "employeeId"), "e3");
    go(cx, "e-add", "employee:");
    let id = s(&see(cx), "sel").trim_start_matches("node:").to_string();
    go(cx, "e-add-person", "fullstack");
    let f = has(cx);
    let who = s(&node(&f, &id), "employeeId");
    assert_eq!(s(&person(&f, &who), "name"), "Developer");
}

/// The issues are the server's; a press on one chooses it. Their number stays while a save is out.
#[gpui::test]
fn the_issues_are_what_the_server_said(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    let v = json!({ "ok": false, "errors": [{ "message": "Dev has nothing to do", "nodeId": "w" }, { "message": "Give Ada a persona", "employeeId": "e3" }], "warnings": [{ "message": "This loop has no limit", "edgeId": "e" }] });
    cx.update(|_, cx| hand::open_checked(departments(), v, cx));
    draw(cx);
    let e = see(cx);
    assert_eq!((e["bad"].clone(), e["warn"].clone(), s(&e, "issuesLabel"), e["draft"].clone()), (json!(2), json!(1), "Fix 2".into(), json!(true)));
    put(cx, "name", "Pair 2");
    assert_eq!(s(&see(cx), "issuesLabel"), "Fix 2", "until the next save's answer");
    go(cx, "e-tab", "issues");
    assert_eq!(s(&see(cx), "tab"), "issues");
    go(cx, "e-issue", "node:w");
    assert_eq!(s(&see(cx), "sel"), "node:w");
    go(cx, "e-issue", "edge:e");
    assert_eq!(s(&see(cx), "sel"), "edge:e");
    go(cx, "e-issue", "emp:e3");
    assert_eq!(s(&see(cx), "sel"), "person:e3");
}

// ─── An older server ───

#[gpui::test]
fn an_older_server_keeps_what_it_can(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    // Not known yet: nothing is taken away, nothing that needs a yes is offered.
    let c = |cx: &mut VisualTestContext| cx.update(|_, cx| super::Can::now(cx));
    assert!(c(cx).branch() && c(cx).compact.is_none());
    can(cx, Some(&["something-else"]));
    assert!(!c(cx).branch() && c(cx).dry == Some(false));
    // The Dry run is not asked for (no 404), a manager's node stays and can still be moved and saved.
    go(cx, "e-tab", "dry");
    go(cx, "e-dry-start", "");
    assert_eq!(cx.update(|_, cx| dry_props(cx)), json!({ "on": false, "error": "", "busy": false }));
    go(cx, "e-person", "e1");
    put(cx, "p-name", "Lead 2");
    let f = has(cx);
    assert_eq!((s(&person(&f, "e1"), "name"), s(&node(&f, "m"), "type")), ("Lead 2".into(), "manager".into()));
    // Finish goes to its parent alone there.
    assert!(!cx.update(|_, cx| connect_ids("m", "finish", "x", cx)));
}

// ─── The Dry run ───

fn answer(state: &str, node: &str, log: &[&str]) -> Value {
    json!({ "ok": true, "state": { "status": state, "handoffs": log.len(), "tokens": [{ "id": "t1", "nodeId": node, "status": "work" }], "edgeCounts": { "a": 1 } },
        "needs": if state == "finishing" { json!([]) } else { json!([{ "tokenId": "t1", "nodeId": node, "who": "e3", "name": "Ada", "status": "work", "mode": "work", "canFinish": false,
            "route": { "edgeId": "e", "decision": { "id": "q", "kind": "many", "label": "Which?", "question": "Which parts?", "options": [{ "id": "o1", "label": "Web" }, { "id": "o2", "label": "Docs" }], "branches": [], "lastPicks": ["o1"] } }, "noteTargets": [{ "key": "n1", "to": "Dev", "label": "" }] }]) },
        "log": log })
}

#[gpui::test]
fn a_dry_run_is_the_servers_and_an_edit_ends_it(cx: &mut TestAppContext) {
    let cx = editing(departments(), cx);
    let on = |cx: &mut VisualTestContext| cx.update(|_, cx| dry_props(cx));
    let hear = |cx: &mut VisualTestContext, r: Value| { cx.update(|_, cx| { dry::hear(&r, cx); publish(cx); }); draw(cx); };
    hear(cx, answer("running", "x", &["Started"]));
    let d = on(cx);
    assert_eq!((d["on"].clone(), d["handoffs"].clone(), d["log"].clone(), d["tokens"][0]["nodeId"].clone()), (json!(true), json!(1), json!(["Started"]), json!("x")));
    // Nothing on the canvas is edited in it.
    let before = has(cx);
    cx.update(|_, cx| { select(Some(Sel::Node("x".into())), cx); });
    go(cx, "e-delete", "");
    go(cx, "e-tidy", "");
    go(cx, "e-add", "wait");
    assert_eq!(has(cx), before);
    // Pick any: last time's picks until one is pressed; None is an answer too.
    go(cx, "e-tab", "dry");
    let ans = |cx: &mut VisualTestContext, h: &str| { cx.update(|_, cx| act("e-dry-answer", "q", h, cx)); on(cx)["answers"]["q"].clone() };
    assert_eq!((ans(cx, "o2"), ans(cx, "o1"), ans(cx, "")), (json!(["o1", "o2"]), json!(["o2"]), json!([])));
    // A step that failed leaves it as it was, and says why.
    hear(cx, json!({ "ok": false, "error": "A note is needed" }));
    let d = on(cx);
    assert_eq!((d["on"].clone(), d["error"].clone(), d["handoffs"].clone()), (json!(true), json!("A note is needed"), json!(1)));
    hear(cx, answer("finishing", "x", &["Started", "Ada handed off", "Done"]));
    assert_eq!((on(cx)["status"].clone(), on(cx)["error"].clone()), (json!("finishing"), json!("")));
    // Another panel does not end it; a change does.
    go(cx, "e-settings", "");
    assert!(on(cx)["on"] == true && cx.update(|_, cx| with(cx, |e| e.side)) == InSide::Settings);
    put(cx, "name", "Pair 2");
    assert_eq!((on(cx)["on"].clone(), s(&has(cx), "name")), (json!(false), "Pair 2".into()));
}
