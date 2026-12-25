//! Skills, with a small server.

use super::*;
use crate::homepool::testkit::{show, window, Fake};
use core::prelude::v1::test;

fn skills() -> Value {
    json!({ "ok": true, "scopes": [{ "id": "global", "label": "Every project" }, { "id": "project:a", "label": "Harbour" }], "limits": { "upload": 100 },
        "skills": [{ "scope": "global", "name": "tides", "description": "Reads tables", "origin": "user", "files": 2, "source": { "repo": "a/b", "commit": "abc1234def" } }, { "scope": "synced", "name": "mail", "origin": "synced", "readOnly": true, "files": 1 }] })
}
fn answers(path: &str, body: &Value) -> Value {
    match path.split('?').next().unwrap_or("") {
        "/api/skills" => skills(),
        "/api/skills/detail" => json!({ "ok": true, "files": [{ "path": "SKILL.md", "size": 10 }, { "path": "data.bin", "size": 900 }] }),
        "/api/skills/file" if body.is_null() => if path.contains("data.bin") { json!({ "ok": true, "path": "data.bin", "binary": true }) } else { json!({ "ok": true, "path": "SKILL.md", "text": "# Tides\n" }) },
        "/api/skills/transfer" => if body["overwrite"] == true { json!({ "ok": true, "skill": { "scope": "global", "name": "tides" } }) } else { json!({ "ok": false, "conflict": true, "existing": ["tides"] }) },
        _ => json!({ "ok": true }),
    }
}
fn opened<'a>(cx: &'a mut TestAppContext, fake: &Fake) -> (Box<dyn PageView>, &'a mut VisualTestContext) {
    let cx = window(cx, fake);
    let v = cx.update(|_, cx| make(cx));
    show(cx, v.view());
    cx.update(|_, cx| v.opened(cx));
    cx.run_until_parked();
    (v, cx)
}
fn act(v: &dyn PageView, name: &str, a: &[&str], cx: &mut VisualTestContext) -> bool {
    let a: Vec<String> = a.iter().map(|x| x.to_string()).collect();
    let on = cx.update(|window, cx| v.act(name, &a, window, cx));
    cx.run_until_parked();
    on
}
fn st(v: &dyn PageView, cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); cx.update(|_, cx| v.state(cx)) }
fn up(v: &dyn PageView, cx: &mut VisualTestContext) { cx.update(|window, cx| v.up(window, cx)); cx.run_until_parked(); }

/// In to a file, a change there, and out again: the change is asked for.
#[gpui::test]
fn in_and_out(cx: &mut TestAppContext) {
    let fake = Fake::start(answers);
    let (v, cx) = opened(cx, &fake);
    let step = |v: &dyn PageView, cx: &mut VisualTestContext| cx.update(|_, cx| v.step(cx)).map(|t| t.to_string());
    assert_eq!((st(&*v, cx)["rows"][0]["tag"].clone(), step(&*v, cx)), (json!("from GitHub"), None));
    assert!(act(&*v, "skill", &["tides"], cx));
    assert_eq!(step(&*v, cx), Some("tides".into()));
    assert!(act(&*v, "file", &["SKILL.md"], cx) && act(&*v, "field", &["text", "# Tides, all\n"], cx));
    assert_eq!((step(&*v, cx), st(&*v, cx)["file"]["dirty"].clone()), (Some("tides/SKILL.md".into()), json!(true)));
    up(&*v, cx);
    assert!(cx.update(|window, cx| w::ask_answer(false, None, window, cx)), "it asks");
    cx.run_until_parked();
    assert_eq!(step(&*v, cx), Some("tides/SKILL.md".into()));
    assert!(act(&*v, "save-file", &[], cx));
    assert_eq!((&fake.posts("/api/skills/file")[0]["content"], &st(&*v, cx)["file"]["dirty"]), (&json!("# Tides, all\n"), &json!(false)));
    up(&*v, cx);
    assert_eq!(step(&*v, cx), Some("tides".into()));
    // What is not text is not opened, and SKILL.md is not deleted.
    assert!(act(&*v, "file", &["data.bin"], cx));
    assert_eq!((&st(&*v, cx)["file"]["text"], &st(&*v, cx)["file"]["edit"]), (&Value::Null, &json!(false)));
    assert!(!act(&*v, "save-file", &[], cx));
    up(&*v, cx);
    act(&*v, "file", &["SKILL.md"], cx);
    assert!(!act(&*v, "delete-file", &[], cx));
    cx.update(|_, cx| v.left(cx));
    assert_eq!(step(&*v, cx), None);
}

/// One from the account is only to be read, copied and downloaded.
#[gpui::test]
fn one_that_is_not_ours(cx: &mut TestAppContext) {
    let fake = Fake::start(answers);
    let (v, cx) = opened(cx, &fake);
    assert!(act(&*v, "skill", &["mail"], cx));
    for a in ["move", "rename", "delete"] { assert!(!act(&*v, "more", &[a], cx), "{a}"); }
    assert!(!act(&*v, "update", &[], cx) && !act(&*v, "new-file", &[], cx));
}

/// What is there already is replaced only after a yes.
#[gpui::test]
fn a_copy_asks_before_it_replaces(cx: &mut TestAppContext) {
    let fake = Fake::start(answers);
    let (v, cx) = opened(cx, &fake);
    act(&*v, "skill", &["tides"], cx);
    assert!(act(&*v, "more", &["copy"], cx));
    assert_eq!(st(&*v, cx)["form"]["fields"]["to"], "project:a");
    assert!(act(&*v, "form", &["ok"], cx));
    cx.run_until_parked();
    assert_eq!(fake.posts("/api/skills/transfer").len(), 1);
    assert!(cx.update(|window, cx| w::ask_answer(true, None, window, cx)), "it asks");
    cx.run_until_parked();
    let sent = fake.posts("/api/skills/transfer");
    assert_eq!((sent.len(), &sent[1]["overwrite"], &sent[1]["as"]), (2, &json!(true), &json!("tides")));
}

/// A server without skills says so, and is asked for nothing more.
#[gpui::test]
fn a_server_without_skills(cx: &mut TestAppContext) {
    let fake = Fake::start(|_, _| json!({ "error": "no" }));
    let (v, cx) = opened(cx, &fake);
    assert_eq!(st(&*v, cx)["state"], "error");
    assert!(!act(&*v, "add", &["new"], cx));
    assert!(cx.update(|window, cx| v.tools(window, cx).is_empty()));
}

#[test]
fn what_is_left_out_of_the_files() {
    assert_eq!(left_out(&json!({ "files": [1] })), "");
    assert_eq!(left_out(&json!({ "files": [1, 2], "more": true, "skippedLinks": 1 })), "Only the first 2 are listed. 1 link in this folder is not shown.");
    assert_eq!(left_out(&json!({ "skippedLinks": 3 })), "3 links in this folder are not shown.");
}

#[test]
fn where_a_skill_goes() {
    let mut p = Skills::new();
    p.target = "project:gone".into();
    p.take(json!({ "scopes": [{ "id": "global", "label": "Every project" }, { "id": "project:a", "label": "Harbour" }], "limits": { "upload": 10 } }));
    assert_eq!((p.target.as_str(), p.scope_name("project:a"), p.scope_name("synced"), p.scope_name("x")), ("global", "Harbour".into(), "your Claude account".into(), "x".into()));
    assert_eq!(p.upload_limit(), 10.);
}
