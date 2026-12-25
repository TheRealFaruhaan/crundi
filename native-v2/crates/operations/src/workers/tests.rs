//! The tab against a small server of its own: what the driver does, what the
//! server was asked, and that nothing goes on a guess.

use super::{props, storage, store, test_ui};
use crate::{compat::AreaEvent, homepool::testkit, services::kit};
use core::prelude::v1::test;
use crundi_widgets as w;
use gpui::{prelude::*, *};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

/// What the server has, and what it refuses.
#[derive(Default)]
struct Has { workers: Vec<Value>, codes: Vec<Value>, storage: Value, no: &'static str, busy: bool, jobs: Vec<Value> }

struct Srv { has: Arc<Mutex<Has>>, fake: testkit::Fake }

fn fixture() -> Value { serde_json::from_str(include_str!("../../../../../scripts/fixtures/workers-storage-ui.json")).unwrap() }

fn pc(id: &str, name: &str) -> Value {
    json!({ "id": id, "name": name, "online": true, "supportsStorage": true, "canRunJobs": true, "version": "0.9.1", "kind": "app", "allowChats": true, "allowCommands": false, "paused": false, "notOnBattery": false, "onlyWhenAwayMin": 0, "labels": ["windows", "fast"], "customLabels": ["fast"],
        "info": { "os": "win32", "hostname": id, "idleSec": 5, "tools": { "git": "2.47", "node": "22" } }, "logs": [{ "at": 1000, "level": "warn", "text": "Low disk" }] })
}

impl Srv {
    fn new() -> Srv {
        let f = fixture();
        let has = Arc::new(Mutex::new(Has { workers: vec![pc("w-studio", "Studio PC"), pc("w-lab", "Lab")], storage: f["storage"]["w-studio"].clone(), ..Default::default() }));
        let h = has.clone();
        let fake = testkit::Fake::start(move |path, body| {
            let mut h = h.lock().unwrap();
            if path != "/api/workers" { return json!({ "ok": true }); }
            if body.is_null() { return json!({ "ok": true, "workers": h.workers, "codes": h.codes }); }
            let act = body["action"].as_str().unwrap_or("").to_string();
            let read = ["jobs", "job-log", "worker-storage-status", "history"].contains(&act.as_str());
            if !read && !h.no.is_empty() { return json!({ "ok": false, "error": h.no, "busy": h.busy }); }
            match act.as_str() {
                "worker-storage-status" if body["id"] == "w-studio" => h.storage.clone(),
                "worker-storage-status" => json!({ "ok": true, "online": true, "supported": true, "report": null }),
                "worker-storage-clean" => json!({ "ok": true, "clean": { "req": "c1", "state": "running", "asked": { "copies": body["copies"], "caches": body["caches"] }, "results": [] } }),
                "set" => {
                    let w = h.workers.iter_mut().find(|w| w["id"] == body["id"]).unwrap();
                    for (k, v) in body.as_object().unwrap() { if k != "action" { w[k] = v.clone(); } }
                    json!({ "ok": true, "worker": w.clone() })
                }
                "code" => { let at = w::elapsed::now_ms() + 600_000; h.codes = vec![json!({ "code": "ABCD-1234", "expiresAt": at })]; json!({ "ok": true, "code": "ABCD-1234", "expiresAt": at }) }
                "remove" => { h.workers.retain(|w| w["id"] != body["id"]); json!({ "ok": true }) }
                "jobs" => json!({ "ok": true, "jobs": h.jobs }),
                "job-log" => json!({ "ok": true, "job": { "job": body["job"], "tail": "one\ntwo\n" } }),
                "history" => json!({ "ok": true, "history": [{ "at": 0, "type": "joined" }] }),
                _ => json!({ "ok": true, "code": "NEW-1" }),
            }
        });
        Srv { has, fake }
    }
    fn sent(&self, act: &str) -> Vec<Value> { self.fake.posts("/api/workers").into_iter().filter(|b| b["action"] == act).collect() }
}

fn ui(name: &str, args: &[&str], cx: &mut VisualTestContext) -> Value {
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    let v = cx.update(|window, cx| test_ui(&format!("workers-{name}"), &args, window, cx));
    cx.run_until_parked();
    v.unwrap_or_else(|| panic!("{name} is the driver's"))
}
fn shown(cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); cx.update(props) }
fn page(cx: &mut VisualTestContext) -> Value { shown(cx)["page"].clone() }
fn asked(cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); cx.update(|_, cx| w::ask_props(cx)) }
fn answer(yes: bool, cx: &mut VisualTestContext) { cx.update(|window, cx| w::ask_answer(yes, None, window, cx)); cx.run_until_parked(); }

struct Win(AnyView);
impl Render for Win { fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { div().size_full().flex().flex_col().child(self.0.clone()).child(w::modal_layer(cx)).child(w::ask_layer(cx)) } }

/// The tab in a window this wide.
fn tab(wide: f32, cx: &mut VisualTestContext) {
    cx.simulate_resize(size(px(wide), px(800.)));
    let v = cx.update(|window, cx| { window.activate_window(); super::on_tab("workers", cx); super::view("workers", window, cx).unwrap() });
    let v = cx.update(|_, cx| cx.new(|_| Win(v)).into());
    testkit::show(cx, v);
    cx.run_until_parked();
}

/// Beside the list one PC is always open, and opening one asks how its storage is, never for a new scan.
#[gpui::test]
fn opening_asks_for_the_status_alone(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(1200., cx);
    let v = shown(cx);
    assert_eq!((v["sel"].clone(), v["rows"][1]["name"].clone(), v["page"]["storage"]["state"].clone()), (json!("w-studio"), json!("Lab"), json!("report")), "{v}");
    ui("open", &["w-lab"], cx);
    assert_eq!((page(cx)["storage"]["state"].clone(), s.sent("worker-storage").len()), (json!("empty"), 0));
    assert!(!s.sent("worker-storage-status").is_empty());
    ui("measure", &[], cx);
    assert_eq!(s.sent("worker-storage"), [json!({ "action": "worker-storage", "id": "w-lab" })]);
}

/// Alone it is the list; a page has a way back.
#[gpui::test]
fn narrow_shows_one_at_a_time(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(700., cx);
    assert_eq!(shown(cx)["sel"], Value::Null);
    ui("open", &["w-lab"], cx);
    assert_eq!(shown(cx)["sel"], "w-lab");
    cx.simulate_keystrokes("escape");
    assert_eq!(shown(cx)["sel"], Value::Null);
}

/// A switch goes at once, and comes back with the reason when it is refused.
#[gpui::test]
fn a_refused_switch_comes_back(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(1200., cx);
    ui("set", &["allowCommands", "true"], cx);
    assert_eq!((page(cx)["may"]["allowCommands"].clone(), s.sent("set")[0].clone()), (json!(true), json!({ "action": "set", "id": "w-studio", "allowCommands": true })));
    s.has.lock().unwrap().no = "Not now";
    cx.update(|_, cx| store::set("paused", true, cx));
    assert!(cx.update(|_, cx| store::read(cx, |s| s.on(s.open().unwrap(), "paused"))), "at once");
    assert_eq!(page(cx)["may"]["paused"], false);
}

/// One copy with work in it goes by its folder's whole name alone.
#[gpui::test]
fn a_copy_with_work_is_typed(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(1200., cx);
    let sheet = |cx: &mut VisualTestContext| shown(cx)["sheet"].clone();
    ui("ask", &["copies", "chat:a3c4d5e6f7a8b9c0"], cx);
    let v = sheet(cx);
    assert_eq!((v["title"].clone(), v["waits"].clone()), (json!("Remove Old experiment?"), json!(true)), "{v}");
    ui("sheet", &["ok"], cx);
    for no in ["crundi", "crundi@a3c4d5e6f7a8b9c", "Old experiment"] {
        ui("sheet", &["name", no], cx);
        ui("sheet", &["ok"], cx);
        assert_eq!(sheet(cx)["wrong"], "Type the folder\u{2019}s name as it is shown", "{no}");
    }
    assert_eq!(s.sent("worker-storage-clean").len(), 0);
    // Refused by the server: it stays, with what was typed.
    (s.has.lock().unwrap().no, s.has.lock().unwrap().busy) = ("Busy", true);
    ui("sheet", &["name", " crundi@a3c4d5e6f7a8b9c0 "], cx);
    ui("sheet", &["ok"], cx);
    let v = sheet(cx);
    assert_eq!((v["alert"].clone(), v["typed"].clone(), v["busy"].clone()), (json!(crundi_core::workers::refusal("busy", "")), json!(" crundi@a3c4d5e6f7a8b9c0 "), json!(false)));
    s.has.lock().unwrap().no = "";
    ui("sheet", &["ok"], cx);
    assert_eq!(sheet(cx), Value::Null);
    let id = json!(["chat:a3c4d5e6f7a8b9c0"]);
    assert_eq!(s.sent("worker-storage-clean").last(), Some(&json!({ "action": "worker-storage-clean", "id": "w-studio", "copies": id, "confirm": id })));
    let v = page(cx)["storage"].clone();
    assert_eq!((v["clean"]["head"].clone(), v["clean"]["rows"][0].clone(), v["act"].clone()), (json!("Cleaning up"), json!(["Old experiment (crundi@a3c4d5e6f7a8b9c0)", "Waiting"]), json!(false)));
}

/// Several: those with work are each ticked by name, and one left out stays out.
#[gpui::test]
fn several_are_ticked_by_name(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(1200., cx);
    let (old, lost, over) = ("chat:a3c4d5e6f7a8b9c0", "chat:a4d5e6f7a8b9c0d1", "chat:a1f3c2d4e5b6a7c8");
    for c in [old, lost, "gone"] { ui("choose", &[c, "true"], cx); }
    assert_eq!(page(cx)["storage"]["chosen"], json!([old, lost]), "one that is not there is not chosen");
    ui("ask", &["copies", old, lost], cx);
    ui("sheet", &["ok"], cx);
    assert_eq!((shown(cx)["sheet"]["alert"].clone(), s.sent("worker-storage-clean").len()), (json!("Tick the folders to remove with what they hold."), 0));
    ui("sheet", &["cancel"], cx);
    ui("ask", &["copies", old, lost, over], cx);
    ui("sheet", &["tick", "1"], cx);
    ui("sheet", &["ok"], cx);
    assert_eq!(s.sent("worker-storage-clean"), [json!({ "action": "worker-storage-clean", "id": "w-studio", "copies": [over, lost], "confirm": [lost] })]);
    assert_eq!(page(cx)["storage"]["chosen"], json!([]));
}

/// Free space, the caches and its own files: what each sends.
#[gpui::test]
fn what_frees_space_sends_what_it_says(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(1200., cx);
    let last = |s: &Srv| { let mut v = s.sent("worker-storage-clean").pop().unwrap(); v.as_object_mut().unwrap().retain(|k, _| k != "action" && k != "id"); v };
    let done = |cx: &mut VisualTestContext| { ui("sheet", &["ok"], cx); assert_eq!(shown(cx)["sheet"], Value::Null); cx.update(|_, cx| store::ask_storage("w-studio", cx)); cx.run_until_parked(); };
    ui("ask", &["free"], cx);
    let first = shown(cx)["sheet"]["frees"].clone();
    assert!(first.as_str().unwrap().starts_with("Frees "), "{first}");
    done(cx);
    assert_eq!(last(&s), json!({ "stale": { "finished": true } }));
    ui("ask", &["caches"], cx);
    done(cx);
    assert_eq!(last(&s), json!({ "caches": { "all": true } }));
    ui("ask", &["caches", "clone:crundi"], cx);
    assert_eq!(shown(cx)["sheet"]["files"], json!([["crundi", "3.1 GB"]]));
    done(cx);
    assert_eq!(last(&s), json!({ "caches": { "copies": ["clone:crundi"] } }));
    ui("ask", &["own"], cx);
    done(cx);
    assert_eq!(last(&s), json!({ "caches": { "copies": [], "own": true } }));
}

/// A copy's menu says why something can't be done now.
#[gpui::test]
fn a_menu_says_why_not(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(1200., cx);
    let rows = ui("menu", &["chat:a2b7d9e0f1a2b3c4"], cx);
    assert_eq!((rows[0]["label"].clone(), rows[1]["desc"].clone(), rows[1]["off"].clone()), (json!("Work not brought back"), json!("It has none"), json!(true)), "{rows}");
    let rows = ui("menu", &["clone:crundi"], cx);
    assert_eq!((rows[2]["desc"].clone(), rows[2]["off"].clone()), (json!("Chat folders made from this clone are still on the PC. Remove those first."), json!(true)), "{rows}");
    assert_eq!(ui("menu", &["chat:a3c4d5e6f7a8b9c0"], cx)[2]["desc"], "Asks for its folder\u{2019}s name");
    // Under a cleanup nothing of it can be.
    cx.update(|_, cx| { let mut v = store::read(cx, |s| s.storage["w-studio"].clone()); v["clean"] = json!({ "req": "x", "state": "running" }); store::pushed(&json!({ "id": "w-studio", "storage": v }), cx) });
    assert_eq!(cx.update(|_, cx| store::read(cx, |s| storage::menu_rows(s, "w-studio", "clone:crundi")))[2].desc.as_ref(), "Not now");
    ui("ask", &["free"], cx);
    assert_eq!(shown(cx)["sheet"], Value::Null);
}

/// The code card goes once a PC joined with it.
#[gpui::test]
fn a_code_until_a_pc_joins(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(1200., cx);
    ui("add", &[], cx);
    let v = shown(cx);
    assert_eq!((v["adding"]["code"].clone(), v["waiting"].clone()), (json!("ABCD-1234"), json!([])));
    { let mut h = s.has.lock().unwrap(); h.codes.clear(); h.workers.push(pc("w-new", "New")); }
    // (A list asked for within 5 ms of the code does not judge it.)
    std::thread::sleep(std::time::Duration::from_millis(20));
    ui("load", &[], cx);
    let v = shown(cx);
    assert_eq!((v["adding"].clone(), v["rows"][2]["name"].clone()), (Value::Null, json!("New")));
}

/// Its key: revoking and removing ask, and a PC that is forgotten closes its page.
#[gpui::test]
fn its_key_asks(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(1200., cx);
    ui("ask", &["revoke"], cx);
    assert_eq!(asked(cx)["title"], "Revoke the key of Studio PC?");
    answer(false, cx);
    assert_eq!(s.sent("revoke").len(), 0);
    ui("ask", &["remove"], cx);
    answer(true, cx);
    assert_eq!((s.sent("remove").len(), shown(cx)["sel"].clone()), (1, json!("w-lab")));
    ui("ask", &["rename"], cx);
    assert_eq!(asked(cx)["title"], "Rename Lab");
}

/// An older server, a failed read, and what is said twice told once.
#[gpui::test]
fn what_it_says_when_it_cannot(cx: &mut TestAppContext) {
    let s = Srv::new();
    let cx = testkit::window(cx, &s.fake);
    tab(1200., cx);
    let told = std::rc::Rc::new(std::cell::Cell::new(0));
    let n = told.clone();
    let _sub = cx.update(|_, cx| { let e = store::ent(cx); cx.observe(&e, move |_, _| n.set(n.get() + 1)) });
    for _ in 0..3 { ui("load", &[], cx); }
    let same = cx.update(|_, cx| store::read(cx, |s| s.storage["w-studio"].clone()));
    cx.update(|_, cx| super::on_event(&AreaEvent::Ws("worker-storage", &json!({ "id": "w-studio", "storage": same })), cx));
    cx.run_until_parked();
    assert_eq!(told.get(), 0, "an equal answer tells nobody");
    ui("job", &["j1"], cx);
    assert_eq!(kit::s(&page(cx)["jobs"], "output"), "one\ntwo\n");
    ui("history", &[], cx);
    assert!(page(cx)["history"].as_str().unwrap().contains("joined"));
    cx.update(|_, cx| store::upd(cx, |s, _| s.can = Some(false)));
    ui("load", &[], cx);
    assert_eq!(shown(cx)["error"], "missing");
}
