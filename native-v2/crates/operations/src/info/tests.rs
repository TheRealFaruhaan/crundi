//! The tab against a small server of its own: what the driver does, what the
//! server was asked, and what is on show afterwards.

use super::{on_signed_out, on_tab, props, store::{self, Part, LOG_KEEP, LOG_VIEW}, test_ui, view};
use crate::homepool::testkit;
use core::prelude::v1::test;
use crundi_widgets as w;
use gpui::{TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::{cell::RefCell, rc::Rc, sync::{atomic::{AtomicUsize, Ordering}, Arc}};

const PATH: &str = "/api/collaborators";

fn ali() -> Value { json!({ "id": "g1", "name": "Ali", "project": "demo", "branch": "collab/ali", "expiresAt": 4102444800000i64, "allowedDomains": ["npm.example"] }) }

/// The server: its collaborators do as `team` says (null: "ok"), the rest is a quiet machine.
fn fake(team: impl Fn(&Value) -> Value + Send + 'static) -> testkit::Fake {
    testkit::Fake::start(move |path, body| match path {
        PATH if body.is_null() => json!({ "ok": true, "collaborators": [ali()], "sandbox": { "ok": true } }),
        PATH => match team(body) { Value::Null => json!({ "ok": true }), v => v },
        "/api/maintenance" => json!({ "ok": true, "tasks": [{ "id": "cache", "label": "Build cache", "available": true, "bytes": 2048, "details": ["a", "b"] }, { "id": "gone", "label": "Images", "available": false, "reason": "No Docker here" }] }),
        "/api/forwards" => json!({ "ok": true, "forwards": [{ "host": "a", "url": "https://a.example.com", "port": 3000, "project": "demo" }, { "host": "b", "url": "https://b.example.com", "port": 4000 }] }),
        "/api/docker/forwards" => json!({ "ok": true, "forwards": [{ "host": "a", "state": "orphaned" }, { "host": "b", "state": "container", "container": { "name": "b-1", "running": true } }] }),
        "/api/server-logs" => json!({ "ok": true, "logs": [{ "time": 1000, "level": "info", "text": "first" }] }),
        "/api/stats" => stats(12),
        _ => json!({ "ok": true }),
    })
}
fn stats(cpu: i32) -> Value { json!({ "ok": true, "system": { "at": 1, "cpu": { "overall": cpu, "cores": [cpu] }, "mem": { "used": 1, "total": 2 }, "disk": { "used": 1, "total": 4 }, "uptimeSec": 90000 } }) }

/// The tab, open and loaded; demo is named "Demo app" in the shell's list.
fn open<'a>(cx: &'a mut TestAppContext, f: &testkit::Fake) -> &'a mut VisualTestContext {
    let cx = testkit::window(cx, f);
    named(cx, true);
    let v = cx.update(|window, cx| view("info", window, cx).unwrap());
    testkit::show(cx, v);
    cx.update(|_, cx| on_tab("info", cx));
    cx.run_until_parked();
    cx
}
fn named(cx: &mut VisualTestContext, on: bool) {
    cx.update(|_, cx| {
        crundi_shell::stores(cx).projects.update(cx, |p, _| p.list = if on { vec![crundi_shell::projects::Project {
            alias: "demo".into(), name: "Demo app".into(), icon: String::new(), icon_source: String::new(), icon_found_at: String::new(), facts: Default::default(), dot: "", heart: None, sched: false, factory: None, worktrees: 0,
        }] } else { vec![] });
        store::sync(cx);
    });
}
fn drive(cx: &mut VisualTestContext, name: &str, a: &str, b: &str) {
    cx.update(|window, cx| test_ui(&format!("info-{name}"), &[a.into(), b.into()], window, cx));
    cx.run_until_parked();
}
fn press(cx: &mut VisualTestContext, action: &str) -> Value { drive(cx, "act", action, "g1"); cx.update(|_, cx| w::ask_props(cx)) }
fn now(cx: &mut VisualTestContext) -> Value { cx.update(|window, cx| props(window, cx)) }
fn sent(f: &testkit::Fake) -> Vec<String> { f.posts(PATH).iter().map(|b| b["action"].as_str().unwrap_or("").to_string()).collect() }
/// The dialog's answer, given while the screen itself is being changed (as a listener of its own does).
fn answer(cx: &mut VisualTestContext, ok: bool) {
    cx.update(|window, cx| store::ent(cx).update(cx, |_, cx| assert!(w::ask_answer(ok, None, window, cx))));
    cx.run_until_parked();
}
/// What waits for a dialog to close looks again every quarter of a second.
fn wait(cx: &mut VisualTestContext) { cx.executor().advance_clock(std::time::Duration::from_millis(300)); cx.run_until_parked(); }
/// The parts that are told of a change, as it happens.
fn told(cx: &mut VisualTestContext) -> (Rc<RefCell<Vec<Part>>>, gpui::Subscription) {
    let all = Rc::new(RefCell::new(vec![]));
    let to = all.clone();
    let sub = cx.update(|_, cx| { let e = store::ent(cx); cx.subscribe(&e, move |_, of: &Part, _| to.borrow_mut().push(*of)) });
    (all, sub)
}
fn shown_log(cx: &mut VisualTestContext) -> String { cx.update(|_, cx| store::read(cx, |s| s.log.clone()).read(cx).buf().text(false).to_string()) }

#[gpui::test]
fn the_server_log_keeps_its_newest_lines(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    cx.update(|_, cx| for i in 0..LOG_KEEP + 25 { store::line(&json!({ "text": format!("line {i}"), "level": "info" }), cx); });
    cx.run_until_parked();
    assert_eq!(now(cx)["logs"], LOG_KEEP);
    let t = shown_log(cx);
    let drawn = t.lines().filter(|l| !l.is_empty()).count();
    assert!((LOG_KEEP..=LOG_VIEW).contains(&drawn), "what is drawn follows the lines: {drawn}");
    assert!(t.trim_end().ends_with(&format!("line {}", LOG_KEEP + 24)));
}

// IN10: a line that comes while the log is read, or while nobody looks, is not lost, and draws nothing meanwhile.
#[gpui::test]
fn lines_that_come_while_nobody_looks_are_kept(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    assert!(shown_log(cx).contains("first"));
    cx.update(|_, cx| { store::load(cx); store::line(&json!({ "time": 2000, "text": "while it is read" }), cx); });
    cx.run_until_parked();
    assert!(shown_log(cx).trim_end().ends_with("while it is read"));
    cx.update(|_, cx| on_tab("chat", cx));
    let (told, _sub) = told(cx);
    drive(cx, "log", "unseen", "");
    assert_eq!((now(cx)["logs"].as_u64(), told.borrow().len(), shown_log(cx).contains("unseen")), (Some(2), 0, false));
    cx.update(|_, cx| on_tab("info", cx));
    cx.run_until_parked();
    assert!(shown_log(cx).trim_end().ends_with("unseen"));
}

// The log on a page of its own holds the same lines, and goes on.
#[gpui::test]
fn the_log_has_a_page_of_its_own(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    drive(cx, "act", "log-open", "");
    drive(cx, "log", "a new one", "warn");
    let t = cx.update(|_, cx| store::read(cx, |s| s.wide.clone()).unwrap().read(cx).buf().text(false).to_string());
    assert!(t.contains("first") && t.trim_end().ends_with("a new one"), "{t}");
    assert_eq!(now(cx)["full"], true);
    drive(cx, "act", "log-back", "");
    assert_eq!(now(cx)["full"], false);
}

// The same answer again draws nothing; a figure draws its own part alone.
#[gpui::test]
fn an_equal_answer_draws_nothing(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    let figures = |cx: &mut VisualTestContext, cpu| cx.update(|_, cx| store::figures(stats(cpu)["system"].clone(), cx));
    figures(cx, 12);
    let (told, _sub) = told(cx);
    cx.update(|_, cx| { store::load_people(cx); store::load_tasks(cx); store::load_forwards(cx); });
    cx.run_until_parked();
    figures(cx, 12);
    assert!(told.borrow().is_empty(), "{:?}", told.borrow());
    figures(cx, 13);
    assert_eq!(*told.borrow(), [Part::Now]);
}

// A part that cannot be read says so, and what is shown stays; a late answer is dropped.
#[gpui::test]
fn a_part_that_is_not_loaded_keeps_what_it_showed(cx: &mut TestAppContext) {
    let n = Arc::new(AtomicUsize::new(0));
    let f = { let n = n.clone(); testkit::Fake::start(move |path, _| match path {
        "/api/maintenance" if n.fetch_add(1, Ordering::SeqCst) == 0 => json!({ "ok": true, "tasks": [{ "id": "cache", "label": "Build cache", "available": true, "bytes": 2048 }] }),
        "/api/maintenance" => json!({ "error": "The disk is busy" }),
        _ => json!({ "ok": true }),
    }) };
    let cx = open(cx, &f);
    assert_eq!(now(cx)["maint"]["state"], "data");
    drive(cx, "act", "load", "");
    let why = cx.update(|_, cx| store::read(cx, |s| format!("{:?}", s.tasks.why)));
    assert!(why.contains("The disk is busy"), "{why}");
    assert_eq!(now(cx)["maint"]["tasks"][0]["id"], "cache");
}

// IN4: it names what goes, and what cannot go cannot be pressed.
#[gpui::test]
fn reclaiming_names_what_goes(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    let m = now(cx)["maint"].clone();
    assert_eq!((&m["total"], &m["tasks"][1]["enabled"], &m["tasks"][1]["under"]), (&json!("2.0 KB can go"), &json!(false), &json!("No Docker here")));
    drive(cx, "act", "maint-run", "gone");
    assert_eq!(now(cx)["modal"], false);
    drive(cx, "act", "maint-run", "cache");
    let q = cx.update(|_, cx| w::ask_props(cx));
    assert_eq!((&q["title"], &q["lose"][0]["name"], &q["lose"][1]["name"]), (&json!("Clear build cache?"), &json!("a"), &json!("b")));
    answer(cx, true);
    assert_eq!(f.posts("/api/maintenance").len(), 1);
}

// IN9
#[gpui::test]
fn forwards_stand_by_what_is_behind_them(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    let g = now(cx)["forwards"]["groups"].clone();
    assert_eq!((&g[0]["title"], &g[0]["rows"][0]["sub"]), (&json!("Nothing behind it"), &json!("port 3000 \u{b7} subdomain \u{b7} Demo app")));
    assert_eq!((&g[1]["title"], &g[1]["rows"][0]["host"], &g[1]["rows"][0]["ctr"]), (&json!("Running container"), &json!("b"), &json!(["b-1", ""])));
    drive(cx, "act", "forward-remove", "a");
    assert!(cx.update(|_, cx| w::ask_props(cx))["title"].as_str().is_some_and(|t| t.contains('a')), "asked first");
}

// H7
#[gpui::test]
fn revoke_and_a_new_passcode_ask_first(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    for (action, posts, title) in [("collab-revoke", "revoke", "Revoke Ali in Demo app?"), ("collab-reissue", "reissue", "Make a new passcode for Ali?"), ("collab-remove", "remove", "Remove Ali from Demo app?")] {
        let had = sent(&f).len();
        assert_eq!(press(cx, action)["title"], title);
        assert_eq!(sent(&f).len(), had, "{posts}: nothing is sent before the answer");
        answer(cx, false);
        assert_eq!(sent(&f).len(), had, "{posts}: nothing on Cancel");
        press(cx, action);
        answer(cx, true);
        assert_eq!(sent(&f)[had..], [posts.to_string()]);
    }
}

// A10: Remove says that work is lost, in the web's words.
#[gpui::test]
fn remove_says_what_is_lost(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    let ask = press(cx, "collab-remove");
    assert_eq!((&ask["title"], &ask["ok"], &ask["danger"]), (&json!("Remove Ali from Demo app?"), &json!("Remove"), &json!(true)));
    assert_eq!(ask["intro"], "Their access ends and their working copy is deleted: what they did not commit is lost. Commits not merged yet stay on their branch.");
    // A project with no name of its own reads as its alias.
    named(cx, false);
    answer(cx, false);
    assert_eq!(press(cx, "collab-remove")["title"], "Remove Ali from demo?");
    answer(cx, false);
    assert!(sent(&f).is_empty());
}

// H7
#[gpui::test]
fn merge_shows_the_commits_and_asks(cx: &mut TestAppContext) {
    let f = fake(|b| match b["action"].as_str() {
        Some("mergePreview") => json!({ "ok": true, "clean": true, "conflicts": [], "commits": 3, "target": "main", "branch": "collab/ali" }),
        Some("merge") => json!({ "ok": true, "merged": "collab/ali", "into": "main" }),
        _ => Value::Null,
    });
    let cx = open(cx, &f);
    let ask = press(cx, "collab-merge-owner");
    assert_eq!(ask["title"], "Merge Ali into main?");
    assert_eq!(ask["intro"], "3 commits from collab/ali in Demo app.", "the project by its name (B12)");
    assert_eq!(sent(&f), ["mergePreview"]);
    answer(cx, true);
    assert_eq!(sent(&f), ["mergePreview", "merge"]);
}

// H7
#[gpui::test]
fn a_merge_that_conflicts_shows_them_and_cannot_be_pressed(cx: &mut TestAppContext) {
    let f = fake(|_| json!({ "ok": true, "clean": false, "conflicts": ["src/a.js", "README.md"], "commits": 1, "target": "main", "branch": "collab/ali" }));
    let cx = open(cx, &f);
    let ask = press(cx, "collab-merge-owner");
    let words = ask["message"].as_str().unwrap_or("");
    assert!(words.starts_with("1 commit from collab/ali in Demo app.") && words.contains("src/a.js") && words.contains("README.md") && words.contains("rebase onto main"), "{words}");
    assert_eq!(ask["buttons"], json!(["Close"]));
    answer(cx, true);
    assert_eq!(sent(&f), ["mergePreview"], "no merge is sent");
}

// A question that is refused stays and says why.
#[gpui::test]
fn a_refused_question_stays(cx: &mut TestAppContext) {
    let f = fake(|_| json!({ "error": "They are writing just now" }));
    let cx = open(cx, &f);
    press(cx, "collab-revoke");
    answer(cx, true);
    let ask = cx.update(|_, cx| w::ask_props(cx));
    assert_eq!((&ask["title"], &ask["alert"], &ask["busy"]), (&json!("Revoke Ali in Demo app?"), &json!("They are writing just now"), &json!(false)));
}

fn fill(cx: &mut VisualTestContext) {
    drive(cx, "act", "inv-open", "");
    drive(cx, "field", "name", "Sam");
    drive(cx, "field", "amount", "3");
    drive(cx, "field", "limit", "2M");
}

// H13: a refused invitation keeps its form and what was typed; then the passcode is shown once.
#[gpui::test]
fn a_refused_invitation_keeps_its_form(cx: &mut TestAppContext) {
    let n = Arc::new(AtomicUsize::new(0));
    let f = { let n = n.clone(); fake(move |b| match b["action"].as_str() {
        Some("create") if n.fetch_add(1, Ordering::SeqCst) == 0 => json!({ "error": "That name is taken" }),
        Some("create") => json!({ "ok": true, "passcode": "brave-otter-41", "collaborators": [{ "id": "g2", "name": "Sam", "project": "demo", "expiresAt": 4102444800000i64 }] }),
        _ => Value::Null,
    }) };
    let cx = open(cx, &f);
    fill(cx);
    drive(cx, "field", "ok", "");
    assert!(sent(&f).is_empty(), "a project first");
    assert_eq!(now(cx)["sheet"]["alert"], "Choose at least one project");
    drive(cx, "act", "inv-project", "demo");
    drive(cx, "field", "ok", "");
    let s = now(cx)["sheet"].clone();
    assert_eq!((&s["alert"], &s["values"]["name"], &s["values"]["amount"], &s["values"]["projects"]), (&json!("That name is taken"), &json!("Sam"), &json!("3"), &json!("demo")));
    drive(cx, "field", "ok", "");
    wait(cx);
    assert_eq!(f.posts(PATH)[1], json!({ "action": "create", "name": "Sam", "telegram": "", "hours": 72.0, "projects": ["demo"], "tokenLimit": 2000000.0 }));
    let p = now(cx);
    assert_eq!((&p["sheet"], &p["cred"]["title"], &p["cred"]["rows"][2]), (&Value::Null, &json!("Access for Sam"), &json!(["Passcode", "brave-otter-41"])));
    assert_eq!(p["cred"]["facts"][0], json!(["Projects", "Demo app"]));
    // It never outlives the sign-in.
    cx.update(|_, cx| on_signed_out(cx));
    cx.run_until_parked();
    let p = now(cx);
    assert_eq!((&p["cred"], &p["modal"], &p["collab"]["state"], &p["logs"]), (&Value::Null, &json!(false), &json!("loading"), &json!(0)));
}

// A project that is no repository yet: Git is offered; Cancel brings the form back as it was.
#[gpui::test]
fn a_project_without_git_is_offered_it(cx: &mut TestAppContext) {
    let git = Arc::new(AtomicUsize::new(0));
    let f = { let git = git.clone(); fake(move |b| match b["action"].as_str() {
        Some("create") if git.load(Ordering::SeqCst) == 0 => json!({ "error": "demo is not a Git repository", "needsGit": ["demo"] }),
        Some("create") => json!({ "ok": true, "passcode": "p1", "collaborators": [] }),
        Some("gitPreview") => json!({ "ok": true, "files": 12, "bytes": 2048, "risky": [{ "path": "id_rsa", "why": "a key" }] }),
        Some("initGit") => { git.store(1, Ordering::SeqCst); json!({ "ok": true }) }
        _ => Value::Null,
    }) };
    let cx = open(cx, &f);
    fill(cx);
    drive(cx, "act", "inv-project", "demo");
    drive(cx, "field", "ok", "");
    wait(cx);
    let q = cx.update(|_, cx| w::ask_props(cx));
    assert_eq!((&q["title"], &q["lose"][0]["name"]), (&json!("Set up Git in Demo app?"), &json!("id_rsa (a key)")));
    drive(cx, "act", "git-cancel", "");
    wait(cx);
    assert_eq!(now(cx)["sheet"]["values"]["name"], "Sam", "back in the form, as it was typed");
    drive(cx, "act", "collab-create", "");
    wait(cx);
    drive(cx, "act", "git-go", "");
    wait(cx);
    assert_eq!(sent(&f), ["create", "gitPreview", "create", "gitPreview", "initGit", "create"]);
    assert_eq!(now(cx)["cred"]["rows"][2], json!(["Passcode", "p1"]));
}

// IN5: a site is taken away once, however often it is pressed.
#[gpui::test]
fn a_site_is_taken_away_once(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    cx.update(|window, cx| for _ in 0..2 { test_ui("info-act", &["collab-domain-remove".into(), "g1\nnpm.example".into()], window, cx); });
    cx.run_until_parked();
    assert_eq!(f.posts(PATH), [json!({ "action": "removeDomain", "id": "g1", "host": "npm.example" })]);
}

// Nobody looks: nothing is asked.
#[gpui::test]
fn off_the_tab_the_machine_is_not_asked(cx: &mut TestAppContext) {
    let f = fake(|_| Value::Null);
    let cx = open(cx, &f);
    assert_eq!(now(cx)["polling"], true);
    cx.update(|_, cx| on_tab("chat", cx));
    assert_eq!((&now(cx)["polling"], &now(cx)["shown"]), (&json!(false), &json!(false)));
}
