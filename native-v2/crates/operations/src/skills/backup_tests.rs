//! Backup and restore, on its own.

use super::*;
use core::prelude::v1::test;

fn at(v: &Value) -> String { if t(&json!({ "v": v }), "v") { format!("<{}>", v.as_f64().map(num).unwrap_or_else(|| v.as_str().unwrap_or("").into())) } else { String::new() } }
fn words(d: &Value) -> Vec<String> { rows(d, 10_000., &at).into_iter().map(|(k, v)| format!("{k}: {v}")).collect() }
fn set_up() -> Value {
    json!({ "ok": true, "configured": true, "hasPassphrase": true, "keep": 7, "timezone": "UTC", "nextAt": 5000,
        "storage": { "endpoint": "https://s3.example.com", "bucket": "keep", "region": "auto", "prefix": "crundi/", "accessKeyId": "AK", "hasSecret": true, "pathStyle": true },
        "schedule": { "enabled": true, "frequency": "weekly", "time": "04:30", "weekday": 3, "everyHours": 6 } })
}

#[test]
fn the_words_of_what_was_and_what_comes() {
    assert_eq!(words(&json!({ "configured": false })), ["Last: None yet", "Next: Set up the storage and a passphrase below"]);
    assert_eq!(words(&json!({ "configured": true })), ["Last: None yet", "Next: Off"]);
    let d = json!({ "configured": true, "nextAt": 5000, "timezone": "UTC", "last": { "ok": true, "at": 1000, "size": 2048, "files": 12, "reason": "scheduled" },
        "restored": { "at": 9000, "backupCreatedAt": "x", "fromHost": "harbour", "safetyCopy": "pre-restore-1" } });
    assert_eq!(words(&d), ["Last: <1000>, 2.0 KB, 12 files, by schedule", "Next: <5000>, UTC time", "Restored: <9000> from the backup of <x> on harbour. What it replaced is in pre-restore-1."]);
    assert_eq!(words(&json!({ "last": { "ok": false, "at": 1000, "error": "boom" } }))[0], "Last: Failed <1000>: boom");
    // A restore of long ago is no news.
    assert_eq!(rows(&d, 9000. + 8. * 86_400_000., &at).len(), 2);
}

#[test]
fn a_run_says_how_far_it_is_only_where_it_is_known() {
    let r = Run::of(&json!({ "reason": "manual", "phase": "uploading", "done": 65, "total": 100 }));
    assert_eq!((r.text.as_str(), r.part), ("Backing up: uploading, 65%", Some(65)));
    let r = Run::of(&json!({ "reason": "restore", "phase": "unpacking", "done": 1, "total": 4 }));
    assert_eq!((r.text.as_str(), r.part), ("Restoring: decrypting and unpacking", None));
    assert_eq!(Run::of(&json!({})).text, "Backing up: working");
}

#[test]
fn the_form_there_and_back() {
    let f = saved(&set_up());
    assert_eq!((f.boxes[1].as_str(), f.boxes[SECRET].as_str(), f.boxes[HOURS].as_str(), f.boxes[KEEP].as_str()), ("keep", "", "6", "7"));
    assert_eq!(f.set, Set { vhost: false, on: true, often: 1, day: 3, time: "04:30".into() });
    let b = f.body();
    assert_eq!(b["schedule"], json!({ "enabled": true, "frequency": "weekly", "time": "04:30", "weekday": 3, "everyHours": 6 }));
    assert_eq!((&b["keep"], &b["storage"]["pathStyle"], &b["passphrase"]), (&json!(7), &json!(true), &json!("")));
    assert_eq!(saved(&Value::Null).set.time, "03:00");
}

#[test]
fn what_keeps_it_from_being_saved() {
    let mut f = saved(&set_up());
    assert_eq!(f.wrong(), vec![]);
    f.boxes[PASS] = "one".into();
    f.boxes[HOURS] = "200".into();
    f.boxes[KEEP] = "x".into();
    // (By hours it is not, so its box is not asked.)
    assert_eq!(f.wrong(), [("pass2", "The two are not the same".into()), ("keep", "Enter a number".into())]);
    assert_eq!(f.body()["schedule"]["everyHours"], 6);
    f.set.often = 2;
    assert_eq!(f.wrong()[1], ("hours", "From 1 to 168".into()));
    assert_eq!([wrong_number("", 1., 5.), wrong_number("1.5", 1., 5.), wrong_number("5", 1., 5.)], ["", "Enter a whole number", ""]);
}

// ─── With a small server ───

use crate::homepool::testkit::{window, Fake};

fn known_now(cx: &mut VisualTestContext, v: &Value) { cx.update(|_, cx| on_status(cx, v)); cx.run_until_parked(); }
/// The page of a server that says `d`.
fn opened<'a>(cx: &'a mut TestAppContext, fake: &Fake) -> (Box<dyn PageView>, &'a mut VisualTestContext) {
    let cx = window(cx, fake);
    let v = cx.update(|window, cx| make(window, cx));
    crate::homepool::testkit::show(cx, v.view());
    cx.update(|_, cx| v.opened(cx));
    cx.run_until_parked();
    (v, cx)
}
fn st(v: &dyn PageView, cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); cx.update(|_, cx| v.state(cx)) }
fn act_(v: &dyn PageView, name: &str, a: &[&str], cx: &mut VisualTestContext) -> bool {
    let a: Vec<String> = a.iter().map(|x| x.to_string()).collect();
    let on = cx.update(|window, cx| v.act(name, &a, window, cx));
    cx.run_until_parked();
    on
}

/// What was typed stands while the server says more; saved, the hidden boxes are empty again.
#[gpui::test]
fn typed_and_saved(cx: &mut TestAppContext) {
    let fake = Fake::start(|path, _| match path { "/api/backup" => set_up(), "/api/backup/settings" => { let mut d = set_up(); d["storage"]["bucket"] = json!("tides"); json!({ "ok": true, "config": d }) } _ => json!({ "ok": true }) });
    let (v, cx) = opened(cx, &fake);
    let now = st(&*v, cx);
    assert_eq!((&now["state"], &now["boxes"]["bucket"], &now["dirty"], &now["set"]["often"]), (&json!("data"), &json!("keep"), &json!(false), &json!("weekly")));
    assert!(act_(&*v, "field", &["bucket", "tides"], cx) && act_(&*v, "field", &["pass", "long enough"], cx));
    known_now(cx, &json!({ "keep": 9 }));
    let now = st(&*v, cx);
    assert_eq!((&now["boxes"]["bucket"], &now["boxes"]["keep"], &now["dirty"]), (&json!("tides"), &json!("9"), &json!(true)));
    act_(&*v, "save", &[], cx);
    assert_eq!(st(&*v, cx)["hold"]["errors"]["pass2"], "The two are not the same");
    assert!(fake.posts("/api/backup/settings").is_empty(), "nothing is sent");
    act_(&*v, "field", &["pass2", "long enough"], cx);
    act_(&*v, "save", &[], cx);
    assert_eq!(fake.posts("/api/backup/settings")[0]["passphrase"], "long enough");
    let now = st(&*v, cx);
    assert_eq!((&now["boxes"]["pass"], &now["hold"]["errors"]), (&json!(false), &json!({})));
}

/// A run's bar moves by itself: the page is not drawn for it. The end reads the list again where it is on show.
#[gpui::test]
fn a_run_goes_by_itself(cx: &mut TestAppContext) {
    let fake = Fake::start(|path, _| match path { "/api/backup" => set_up(), "/api/backup/list" => json!({ "ok": true, "items": [{ "key": "a", "at": 1000, "size": 10, "reason": "manual", "host": "harbour" }] }), _ => json!({ "ok": true }) });
    let (v, cx) = opened(cx, &fake);
    act_(&*v, "show", &[], cx);
    assert_eq!(st(&*v, cx)["items"][0]["key"], "a");
    let run = |done: i64| json!({ "running": { "reason": "manual", "phase": "uploading", "done": done, "total": 100 } });
    known_now(cx, &run(10));
    let d = st(&*v, cx);
    assert_eq!((&d["running"]["text"], &d["canRun"]), (&json!("Backing up: uploading, 10%"), &json!(false)));
    assert_eq!(look(&json!({ "running": run(10)["running"] })), look(&json!({ "running": run(60)["running"] })), "no word of the page is another one");
    known_now(cx, &json!({ "running": null, "last": { "ok": true, "at": 2000, "size": 10, "files": 1, "reason": "manual" } }));
    assert_eq!(st(&*v, cx)["canRun"], true);
}

/// "A backup is due" comes once a slot, and goes when it is closed, skipped or over.
#[gpui::test]
fn a_backup_is_due(cx: &mut TestAppContext) {
    let fake = Fake::start(|path, _| match path { "/api/backup" => json!({ "ok": true, "waiting": null }), _ => json!({ "ok": true }) });
    let cx = window(cx, &fake);
    cx.update(|_, cx| init(cx));
    let shows = |cx: &mut VisualTestContext| { cx.run_until_parked(); cx.update(|_, cx| due_shows(cx)) };
    known_now(cx, &json!({ "waiting": { "slot": 3 } }));
    assert!(shows(cx));
    assert!(cx.update(|_, cx| due_press("close", cx)));
    known_now(cx, &json!({ "waiting": { "slot": 3 } }));
    assert!(!shows(cx), "closed for this once");
    known_now(cx, &json!({ "waiting": { "slot": 4 } }));
    assert!(shows(cx));
    // It stands in the notices' place, not over the page that says the same.
    let tab = |tab: &'static str, page: &'static str, cx: &mut VisualTestContext| cx.update(|_, cx| {
        crundi_shell::try_stores(cx).unwrap().nav.update(cx, |n, _| n.tab = tab.into());
        frame::want(page, cx);
        fit(cx);
    });
    tab("settings", "backup", cx);
    assert!(!shows(cx) && !cx.update(|_, cx| due_press("run", cx)), "not on its own page");
    cx.update(|_, cx| frame::want("kid", cx));
    assert!(shows(cx), "another page of Settings");
    tab("chat", "backup", cx);
    assert!(shows(cx), "another tab");
    assert!(cx.update(|_, cx| due_press("skip", cx)));
    cx.run_until_parked();
    assert_eq!((fake.posts("/api/backup/skip").len(), shows(cx)), (1, false));
}

/// A server without it: the page says so.
#[gpui::test]
fn a_server_without_backups(cx: &mut TestAppContext) {
    let fake = Fake::start(|_, _| json!({ "error": "no" }));
    let (v, cx) = opened(cx, &fake);
    assert!(!act_(&*v, "run", &[], cx) && !act_(&*v, "test", &[], cx), "nothing is asked of it");
    assert_eq!(st(&*v, cx)["state"], "error");
}
