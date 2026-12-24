//! Typing in the boxes of the editor and of a run's pane, key by key, in a
//! window: what stands in the box, what the model has. No server.

// (No glob: gpui's own `test` would come with it.)
use crate::factories::{act, editor as edit, answers::s, parts, redraw_tests, testing, view, with, Screen, TabRoot};
use gpui::{TestAppContext, VisualTestContext};
use serde_json::{json, Value};

/// The Factories tab in a window, on the editor (no step picked: the settings).
fn editing(cx: &mut TestAppContext) -> &mut VisualTestContext {
    cx.update(gpui_component::init);
    let cx = tab(cx);
    cx.update(|_, cx| {
        with(cx, |f| { f.cur_tab = "factories".into(); f.tab.sub = "editor".into(); });
        edit::test::open(testing::factory(), cx);
        for k in ["limits", "usage", "rules"] { act("e-sect", k, "", cx); }
    });
    cx.run_until_parked();
    cx
}
fn tab(cx: &mut TestAppContext) -> &mut VisualTestContext {
    let (_, cx) = cx.add_window_view(|window, cx| TabRoot(Screen::new(false, window, cx)));
    cx.simulate_resize(gpui::size(gpui::px(1400.), gpui::px(1600.)));
    cx
}

struct Box_<'a> { cx: &'a mut VisualTestContext, key: String }
impl Box_<'_> {
    /// The keys go to it, all its text picked.
    fn pick<'a>(cx: &'a mut VisualTestContext, key: &str) -> Box_<'a> {
        cx.update(|window, cx| match key.strip_prefix("ed|") { Some(k) => edit::fields::focus_key(k, window, cx), None => parts::focus_key(key, window, cx) });
        cx.run_until_parked();
        cx.simulate_keystrokes("secondary-a");
        Box_ { cx, key: key.into() }
    }
    /// One key at a time, each drawn.
    fn keys(&mut self, t: &str) { for c in t.chars() { if c == '\n' { self.cx.simulate_keystrokes("enter"); } else { self.cx.simulate_input(&c.to_string()); } self.cx.run_until_parked(); } }
    /// A key down and up in one go, as the driver sends them: the window is drawn between
    /// the box's new text and the editor hearing of it.
    fn struck(&mut self, c: &str) {
        let keystroke = gpui::Keystroke { key: c.into(), key_char: Some(c.into()), ..Default::default() };
        self.cx.update(|window, cx| { window.dispatch_keystroke(keystroke.clone(), cx); window.dispatch_event(gpui::PlatformInput::KeyUp(gpui::KeyUpEvent { keystroke }), cx); });
        self.cx.run_until_parked();
    }
    fn shows(&mut self) -> String { let k = self.key.clone(); self.cx.update(|_, cx| match k.strip_prefix("ed|") { Some(k) => edit::fields::shown(k, cx), None => parts::shown(&k, cx) }) }
    fn leave(&mut self) { self.cx.update(|window, cx| window.blur(cx)); self.cx.run_until_parked(); }
    fn settings(&mut self) -> Value { self.cx.update(|_, cx| edit::test::factory(cx))["settings"].clone() }
}

#[gpui::test]
fn a_number_is_typed_through_and_clamped_on_leaving(cx: &mut TestAppContext) {
    let mut b = Box_::pick(editing(cx), "ed|l5h");
    b.keys("8");
    assert_eq!((b.shows(), b.settings()["limits"]["pauseAt5h"].clone()), ("8".into(), json!(50)));
    b.keys("0");
    assert_eq!((b.shows(), b.settings()["limits"]["pauseAt5h"].clone()), ("80".into(), json!(80)));
    b.keys("0");
    assert_eq!((b.shows(), b.settings()["limits"]["pauseAt5h"].clone()), ("800".into(), json!(100)));
    b.leave();
    assert_eq!(b.shows(), "100");
    // Drawn before the editor has heard of the key: the old number stays out.
    let mut b = Box_::pick(b.cx, "ed|l5h");
    b.struck("8");
    b.struck("0");
    assert_eq!((b.shows(), b.settings()["limits"]["pauseAt5h"].clone()), ("80".into(), json!(80)));
    // Emptied: what it is without one.
    let mut b = Box_::pick(b.cx, "ed|max-minutes");
    b.keys("90");
    b.cx.simulate_keystrokes("secondary-a backspace");
    b.cx.run_until_parked();
    assert_eq!((b.shows(), b.settings()["caps"]["maxMinutes"].clone()), ("".into(), json!(1)));
    b.leave();
    assert_eq!(b.shows(), "1");
}

/// Text that is no number is an empty box, not the smallest value (J8).
#[gpui::test]
fn what_is_no_number_is_an_empty_box(cx: &mut TestAppContext) {
    let cx = editing(cx);
    let had = Box_::pick(cx, "ed|l5h").settings()["limits"]["pauseAt5h"].clone();
    for (typed, is) in [("80%", json!(80)), ("7.5", json!(50)), ("66.5 %", json!(67)), ("abc", json!(100)), ("", json!(100))] {
        let mut b = Box_::pick(cx, "ed|l5h");
        b.cx.simulate_keystrokes("backspace");
        b.keys(typed);
        assert_eq!(b.settings()["limits"]["pauseAt5h"], is, "{typed:?} (was {had})");
        b.leave();
        assert_eq!(b.shows(), is.to_string(), "{typed:?}");
    }
    for (typed, is) in [("2.6", json!(3)), ("abc", json!(0)), ("inf", json!(0))] {
        let mut b = Box_::pick(cx, "ed|lpar");
        b.cx.simulate_keystrokes("backspace");
        b.keys(typed);
        assert_eq!(b.settings()["limits"]["maxParallel"], is, "{typed:?}");
        b.leave();
    }
}

#[gpui::test]
fn a_list_takes_its_new_lines_commas_and_spaces(cx: &mut TestAppContext) {
    let mut b = Box_::pick(editing(cx), "ed|rules");
    b.keys("Bash(npm test)\n");
    assert_eq!(b.shows(), "Bash(npm test)\n");
    b.keys("WebFetch \n");
    assert_eq!((b.shows(), b.settings()["rules"].clone()), ("Bash(npm test)\nWebFetch \n".into(), json!(["Bash(npm test)", "WebFetch"])));
    b.leave();
    assert_eq!(b.shows(), "Bash(npm test)\nWebFetch");
    b.cx.update(|_, cx| { act("e-person", "e1", "", cx); act("e-more", "", "", cx); });
    b.cx.run_until_parked();
    for (k, typed, left) in [("ed|pinned", "/run, deploy, ", "run, deploy"), ("ed|allow", "Read, Bash(ls ), ", "Read, Bash(ls )"), ("ed|deny", "Edit,", "Edit")] {
        let mut b = Box_::pick(b.cx, k);
        b.keys(typed);
        assert_eq!(b.shows(), typed);
        b.leave();
        assert_eq!(b.shows(), left);
    }
}

#[gpui::test]
fn undo_shows_in_the_box_that_has_the_keys(cx: &mut TestAppContext) {
    let mut b = Box_::pick(editing(cx), "ed|l5h");
    let was = b.shows();
    b.keys("8");
    b.cx.update(|_, cx| act("e-undo", "", "", cx));
    b.cx.run_until_parked();
    assert_eq!(b.shows(), was);
}

#[gpui::test]
fn a_runs_limits_show_what_apply_sends(cx: &mut TestAppContext) {
    cx.update(gpui_component::init);
    let cx = tab(cx);
    cx.update(|_, cx| {
        with(cx, |f| { f.cur_tab = "factories".into(); f.tab.sub = "viewer".into(); f.tab.sub_id = "r1".into(); });
        view::open("r1", false, cx);
        let mut run = testing::a_run();
        run["limits"] = json!({ "pauseAt5h": 90, "pauseAtWeek": 90, "maxParallel": 0, "oneAtATimeAbove": 0 });
        view::test::answer(redraw_tests::answer(run, &[], 0), cx);
        act("v-limits-open", "", "", cx);
    });
    cx.run_until_parked();
    let mut b = Box_::pick(cx, "limits|pauseAt5h");
    assert_eq!(b.shows(), "90");
    b.keys("75");
    // Something else on the pane is news: it is drawn again.
    b.cx.update(|_, cx| { let mut run = view::test::run(cx); run["usage"] = json!({ "turns": 9, "costUsd": 1.5, "chats": 1 }); view::test::read(cx); view::test::answer(redraw_tests::answer(run, &[], 0), cx); });
    b.cx.run_until_parked();
    assert_eq!((b.shows(), b.cx.update(|_, cx| view::test::limits(cx))["pauseAt5h"].clone()), ("75".into(), json!(75)));
    for (typed, is) in [("80%", 80), ("7.5", 8), ("abc", 0)] {
        let mut b = Box_::pick(b.cx, "limits|pauseAt5h");
        b.keys(typed);
        assert_eq!(b.cx.update(|_, cx| view::test::limits(cx))["pauseAt5h"], json!(is), "{typed}");
    }
}

#[gpui::test]
fn the_slash_list_shows_the_names_enter_picks_from(cx: &mut TestAppContext) {
    let cx = editing(cx);
    cx.update(|_, cx| { edit::test::skills(&["deploy", "design", "release", "review"], cx); });
    cx.run_until_parked();
    let mut b = Box_::pick(cx, "ed|description");
    let drawn = |b: &mut Box_| b.cx.update(|_, cx| edit::test::slash(cx));
    b.keys("/de");
    assert_eq!(drawn(&mut b), ["deploy", "design"]);
    // Two others, as many.
    b.cx.simulate_keystrokes("backspace backspace");
    b.cx.update(|window, cx| { edit::fields::slash_type("description", "/de", window, cx); edit::fields::slash_type("description", "/re", window, cx); });
    b.cx.run_until_parked();
    assert_eq!(drawn(&mut b), ["release", "review"]);
    b.cx.simulate_keystrokes("enter");
    assert_eq!((b.shows(), s(&b.cx.update(|_, cx| edit::test::factory(cx)), "description")), ("/release ".into(), "/release ".into()));
}

/// The editor changes the factory by the canvas's rules (core's `flow::edit`; phase 8, job L, G17).
#[gpui::test]
fn the_editor_has_the_canvass_rules(cx: &mut TestAppContext) {
    let cx = editing(cx);
    let f = json!({ "id": "f", "name": "F", "roster": [{ "id": "manager", "name": "Manager" }, { "id": "e1", "name": "Lead", "role": "manager" }, { "id": "e2", "name": "Dev" }],
        "nodes": [{ "id": "s", "type": "start", "position": { "x": 0, "y": 0 } }, { "id": "d", "type": "manager", "position": { "x": 0, "y": 96 } }, { "id": "m", "type": "manager", "employeeId": "e1", "branches": [{ "id": "b1", "name": "Shell" }], "position": { "x": 0, "y": 240 } },
            { "id": "w", "type": "employee", "employeeId": "e2", "position": { "x": 0, "y": 400 } }, { "id": "z", "type": "end", "position": { "x": 400, "y": 96 } }],
        "edges": [{ "id": "a", "kind": "flow", "source": "s", "sourceHandle": "out", "target": "d" }, { "id": "b", "kind": "flow", "source": "d", "sourceHandle": "out", "target": "m" }, { "id": "e", "kind": "flow", "source": "w", "sourceHandle": "out", "target": "m" }], "settings": {} });
    cx.update(|_, cx| edit::test::open(f, cx));
    cx.run_until_parked();
    let led = |cx: &mut VisualTestContext, a: &str, h: &str, b: &str| cx.update(|_, cx| edit::connect_ids(a, h, b, cx));
    let last = |cx: &mut VisualTestContext| cx.update(|_, cx| edit::test::factory(cx))["edges"].as_array().unwrap().last().unwrap().clone();
    // A department's Finish goes to its parent, not to the Result; a branch is no loop.
    assert!(led(cx, "m", "finish", "d") && !led(cx, "m", "finish", "z"));
    assert!(led(cx, "m", "b1", "w"));
    assert_eq!((s(&last(cx), "source"), last(cx)["maxRounds"].clone()), ("m".into(), json!(0)));
    assert!(!led(cx, "m", "b1", "w"), "where it leads already: no edit");
    // What holds people stays; a step goes with its lines.
    let del = |cx: &mut VisualTestContext, id: &str| { cx.update(|_, cx| { edit::select(Some(edit::Sel::Node(id.into())), cx); edit::key("delete", cx); }); cx.update(|_, cx| edit::test::factory(cx))["nodes"].as_array().unwrap().iter().any(|n| n["id"] == json!(id)) };
    assert!(del(cx, "m") && del(cx, "s") && !del(cx, "w"));
}
