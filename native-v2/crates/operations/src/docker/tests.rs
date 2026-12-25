//! The tab against a small server of its own: what the driver does, what the
//! server was asked, what is drawn again; and the pure rules of its parts.

use super::{containers, detail, forwards, kit, logs, overview, props, shell, stats, store::{self, Held, V}, system, test_ui};
use crate::{homepool::testkit, services, shell_term::ShellEnd};
use crundi_widgets as w;
use core::prelude::v1::test;
use gpui::{prelude::*, *};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc, sync::{Arc, Mutex}, time::Duration};

/// What the engine has, and what it refuses.
#[derive(Default)]
struct Has { list: Vec<Value>, forwards: Vec<Value>, down: bool, no: &'static str, stays: &'static str, did: Vec<String>, job: Vec<Value>, asks_owner: bool }
struct Srv { has: Arc<Mutex<Has>>, fake: testkit::Fake }

fn ctr(id: &str, state: &str) -> Value {
    json!({ "id": id, "name": format!("{id}-1"), "image": "nginx:alpine", "state": state, "running": state == "running", "status": if state == "running" { "Up 3 hours" } else { "Exited (0) 2 days ago" }, "project": "atlas", "service": id,
        "ports": [{ "private": 80, "type": "tcp", "public": 8080, "ip": "127.0.0.1" }] })
}
fn fwd(host: &str, state: &str) -> Value { json!({ "host": host, "url": format!("/tunnel/{host}/"), "port": 8080, "mode": "path", "state": state, "public": false }) }

impl Srv {
    fn new(list: Vec<Value>, forwards: Vec<Value>) -> Srv {
        let has = Arc::new(Mutex::new(Has { list, forwards, ..Default::default() }));
        let h = has.clone();
        let fake = testkit::Fake::start(move |path, body| {
            let mut h = h.lock().unwrap();
            let (at, read) = (path.split('?').next().unwrap_or(""), body.is_null());
            if !read && !h.no.is_empty() { return json!({ "ok": false, "error": h.no }); }
            match at {
                "/api/docker/status" => json!({ "ok": true, "installed": true, "reachable": true, "version": "27.3.1" }),
                "/api/docker/containers" if h.down => json!({ "ok": false, "error": "The engine is busy" }),
                "/api/docker/containers" => json!({ "ok": true, "containers": h.list }),
                "/api/docker/containers/detail" => { let c = h.list[0].clone(); json!({ "ok": true, "container": c, "overview": { "state": c["state"], "id": "f00d", "ports": c["ports"] }, "inspect": { "Name": "/web-1" } }) }
                "/api/docker/containers/action" => { let v = body["action"].as_str().unwrap_or("").to_string(); h.did.push(v.clone()); if v == "stop" { h.list[0] = ctr("web", "exited"); } json!({ "ok": true, "name": "web-1" }) }
                "/api/docker/containers/remove" => { h.did.push(format!("remove {} {}", body["volumes"], body["force"])); h.list.remove(0); json!({ "ok": true, "name": "web-1" }) }
                "/api/docker/forwards" => json!({ "ok": true, "forwards": h.forwards }),
                "/api/docker/images" => json!({ "ok": true, "images": [] }),
                "/api/docker/images/pull" => json!({ "ok": true, "job": "j1" }),
                "/api/docker/job" => if h.job.len() > 1 { h.job.remove(0) } else { h.job[0].clone() },
                "/api/forwards/options" => json!({ "ok": true, "domain": "example.com", "choices": [{ "id": "subdomain", "available": true, "suggestedDomain": "example.com" }, { "id": "path", "available": true }] }),
                "/api/forwards" if !read && h.asks_owner => json!({ "ok": false, "pendingApproval": true, "requestId": "r1" }),
                "/api/forwards" if !read => { let n = body["name"].as_str().unwrap_or("").to_string(); h.did.push(format!("add {n}")); json!({ "ok": true, "forward": { "host": n, "url": format!("https://{n}.example.com") } }) }
                _ => match at.strip_prefix("/api/forwards/") {
                    Some(host) if host == h.stays => json!({ "ok": false, "error": "it is in use" }),
                    Some(host) => { h.did.push(format!("drop {host}")); let host = host.to_string(); h.forwards.retain(|f| f["host"] != host.as_str()); json!({ "ok": true }) }
                    None => json!({ "ok": true }),
                },
            }
        });
        Srv { has, fake }
    }
    fn did(&self) -> Vec<String> { std::mem::take(&mut self.has.lock().unwrap().did) }
}

fn ui(name: &str, args: &[&str], cx: &mut VisualTestContext) {
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    assert!(cx.update(|window, cx| test_ui(name, &args, window, cx).or_else(|| services::test_ui(name, &args, window, cx))).is_some(), "{name} is the driver's");
    cx.run_until_parked();
}
fn shown(cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); cx.update(props) }
fn ask(cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); cx.update(|_, cx| w::ask_props(cx)) }
fn answer(yes: bool, cx: &mut VisualTestContext) { cx.update(|window, cx| w::ask_answer(yes, None, window, cx)); cx.run_until_parked(); }

struct Win(AnyView);
impl Render for Win { fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { div().size_full().flex().flex_col().child(div().flex_1().min_h_0().child(self.0.clone().cached(StyleRefinement::default().size_full()))).child(w::modal_layer(cx)).child(w::ask_layer(cx)) } }
fn tab(cx: &mut VisualTestContext) {
    cx.simulate_resize(size(px(1200.), px(800.)));
    let v = cx.update(|window, cx| { window.activate_window(); let v = super::view("docker", window, cx).unwrap(); super::on_tab("docker", cx); v });
    let v = cx.update(|_, cx| cx.new(|_| Win(v)).into());
    testkit::show(cx, v);
    cx.run_until_parked();
}
fn wait(ms: u64, cx: &mut VisualTestContext) { cx.executor().advance_clock(Duration::from_millis(ms)); cx.run_until_parked(); }

// ─── A view's store ───

fn held(v: V, cx: &mut TestAppContext) -> impl FnMut(&mut Held, Result<Vec<Value>, w::LoadError>) -> bool + use<'_> { let _ = v; move |h, r| h.take(r, &[], || cx.update(|cx| cx.focus_handle())) }

/// An equal answer tells nobody; a failed one keeps the list (DK14).
#[gpui::test]
fn what_an_answer_changes(cx: &mut TestAppContext) {
    let mut take = held(V::Containers, cx);
    let mut h = Held { v: V::Containers, filter: "web".into(), ..Default::default() };
    let list = vec![ctr("web", "running"), ctr("db", "exited")];
    assert!(take(&mut h, Ok(list.clone())));
    assert_eq!((h.n(), h.shown.clone(), h.keys.len()), (Some(2), vec![0], 2));
    assert!(!take(&mut h, Ok(list.clone())), "the same again");
    let why = w::LoadError::Said("The engine is busy".into());
    assert!(take(&mut h, Err(why.clone())) && !take(&mut h, Err(why)), "a failure is said once");
    assert_eq!(h.n(), Some(2), "and the list stays");
    assert!(take(&mut h, Ok(list)), "the failure is over");
    assert!(h.err.is_none());
    assert!(take(&mut h, Ok(vec![ctr("db", "exited")])));
    // Its figures as they are read: 2.41% a second later is still 2.4%.
    let with = |cpu: f64, at: i64| { let mut c = ctr("db", "running"); c["stats"] = json!({ "at": at, "cpuPct": cpu, "memory": 1024 }); Ok(vec![c]) };
    let mut on = Held { v: V::Containers, ..Default::default() };
    assert!(take(&mut on, with(2.4, 1)) && !take(&mut on, with(2.41, 2)) && take(&mut on, with(2.6, 3)));
    assert_eq!((h.shown.len(), h.keys.len()), (0, 1));
}

/// DK5: a stack by its services' image, a volume by its folder, a forward by its words.
#[gpui::test]
fn the_filter_looks_where_the_web_does(cx: &mut TestAppContext) {
    let mut take = held(V::Stacks, cx);
    let mut finds = |v: V, x: Value, words: &str| { let mut h = Held { v, filter: words.into(), ..Default::default() }; take(&mut h, Ok(vec![x])); h.shown.len() == 1 };
    let stack = json!({ "name": "atlas", "containers": [{ "service": "web", "name": "atlas-web-1", "image": "nginx:alpine" }] });
    assert!(finds(V::Stacks, stack.clone(), "nginx") && !finds(V::Stacks, stack, "redis"));
    assert!(finds(V::Volumes, json!({ "name": "data", "mountpoint": "/var/lib/docker/volumes/data" }), "/var/lib"));
    assert!(finds(V::Forwards, json!({ "host": "shop", "description": "The till", "container": { "name": "till-1" } }), "TILL-1 the"));
}

// ─── The tab ───

/// Rests while nothing changes, says a poll that failed and keeps its list.
#[gpui::test]
fn a_poll_that_says_the_same_draws_nothing(cx: &mut TestAppContext) {
    let s = Srv::new(vec![ctr("web", "running"), ctr("db", "exited")], vec![]);
    let cx = testkit::window(cx, &s.fake);
    tab(cx);
    let p = shown(cx);
    assert_eq!((p["gate"].as_str(), p["rows"].as_array().map(Vec::len), p["sum"].as_str()), (Some("ok"), Some(2), Some("2 containers · 1 running · 1 stopped")));
    // (Its width is told, the forwards come.)
    wait(3100, cx);
    let told = Rc::new(Cell::new(0));
    let _subs = cx.update(|_, cx| {
        let s = store::ent(cx);
        let mut all = vec![{ let t = told.clone(); cx.observe(&s, move |_, _| t.set(t.get() + 1)) }];
        for h in s.read(cx).held.clone() { let t = told.clone(); all.push(cx.observe(&h, move |_, _| t.set(t.get() + 1))); }
        all
    });
    for _ in 0..3 { wait(3100, cx); }
    assert_eq!(told.get(), 0);
    s.has.lock().unwrap().down = true;
    wait(3100, cx);
    let p = shown(cx);
    assert!(p["error"].as_str().unwrap().contains("The engine is busy") && p["rows"].as_array().unwrap().len() == 2, "{p}");
    // Nobody looks: nothing is asked.
    s.has.lock().unwrap().down = false;
    cx.update(|_, cx| super::on_tab("files", cx));
}

/// What ends something is asked about; the page it is done on is read again (DK3, DK10).
#[gpui::test]
fn a_stop_asks_then_the_page_says_so(cx: &mut TestAppContext) {
    let s = Srv::new(vec![ctr("web", "running")], vec![fwd("shop", "container")]);
    let cx = testkit::window(cx, &s.fake);
    tab(cx);
    ui("docker-open", &["web-1"], cx);
    let p = shown(cx)["page"].clone();
    assert_eq!((p["name"].as_str(), &p["acts"], &p["ports"][0]["fwds"], &p["ports"][0]["btn"]), (Some("web-1"), &json!(["Stop", "Restart", "Pause", "Kill"]), &json!(["shop"]), &json!("Another")));
    ui("docker-ctr", &["", "stop"], cx);
    let q = ask(cx);
    assert_eq!((&q["title"], &q["ok"], &q["danger"]), (&json!("Stop web-1?"), &json!("Stop"), &json!(true)));
    assert!(s.did().is_empty());
    s.has.lock().unwrap().no = "No such container";
    answer(true, cx);
    assert_eq!(ask(cx)["alert"], "No such container", "refused, it stays and says why");
    s.has.lock().unwrap().no = "";
    answer(true, cx);
    let p = shown(cx)["page"].clone();
    assert_eq!((s.did(), &p["acts"], &p["ovState"][0]), (vec!["stop".to_string()], &json!(["Start"]), &json!(["Status", "exited"])));
    assert!(ask(cx).is_null());
    // Esc goes back to the list, where the row has the keys.
    cx.simulate_keystrokes("escape");
    assert!(shown(cx)["page"].is_null());
    assert!(cx.update(|window, cx| store::from(V::Containers, cx, |h| h.keys["web"].clone()).is_focused(window)));
}

/// DK4: removed with its choices, and refused, it stays.
#[gpui::test]
fn remove_has_two_choices(cx: &mut TestAppContext) {
    let s = Srv::new(vec![ctr("web", "running"), ctr("db", "exited")], vec![]);
    let cx = testkit::window(cx, &s.fake);
    tab(cx);
    ui("docker-ctr", &["db", "remove"], cx);
    assert_eq!(shown(cx)["remove"]["asksForce"], false);
    cx.simulate_keystrokes("escape");
    assert!(shown(cx)["remove"].is_null());
    ui("docker-ctr", &["web", "remove"], cx);
    let q = shown(cx)["remove"].clone();
    assert_eq!((&q["title"], &q["volumes"], &q["force"]), (&json!("Remove web-1?"), &json!(false), &json!(true)));
    s.has.lock().unwrap().no = "removal in progress";
    ui("docker-remove", &["true", "true"], cx);
    assert_eq!(shown(cx)["remove"]["alert"], "removal in progress");
    s.has.lock().unwrap().no = "";
    ui("docker-remove", &["true", "true"], cx);
    assert_eq!(s.did(), ["remove true true"]);
    let p = shown(cx);
    assert!(p["remove"].is_null() && p["rows"].as_array().unwrap().len() == 1);
}

/// DK16, H13: refused, the form keeps the name; then the job goes on folded, and its end is said.
#[gpui::test]
fn a_refused_pull_keeps_the_name(cx: &mut TestAppContext) {
    let s = Srv::new(vec![], vec![]);
    let cx = testkit::window(cx, &s.fake);
    tab(cx);
    ui("docker-view", &["images"], cx);
    ui("docker-pull", &[], cx);
    s.has.lock().unwrap().no = "invalid reference format";
    cx.simulate_input("ngi nx");
    answer(true, cx);
    let q = ask(cx);
    assert_eq!(q["fields"][0]["value"], "ngi nx");
    assert_eq!((&q["title"], &q["fields"][0]["error"], &q["busy"]), (&json!("Pull an image"), &json!("invalid reference format"), &json!(false)));
    { let mut h = s.has.lock().unwrap(); h.no = ""; h.job = vec![json!({ "ok": true, "text": "Pulling\n", "next": 8, "done": false }), json!({ "ok": true, "text": "Done\n", "next": 13, "done": true, "code": 0 })]; }
    // (Closed first: a form opened over a form stacks.)
    answer(false, cx);
    assert!(ask(cx).is_null());
    ui("docker-pull", &[], cx);
    cx.simulate_input("nginx:alpine");
    answer(true, cx);
    assert!(ask(cx).is_null());
    assert_eq!(s.fake.posts("/api/docker/images/pull").last().unwrap()["reference"], "nginx:alpine");
    ui("docker-job-fold", &[], cx);
    let j = shown(cx)["job"].clone();
    assert_eq!((&j["title"], &j["folded"]), (&json!("Pull nginx:alpine"), &json!(true)));
    wait(5100, cx);
    let j = shown(cx)["job"].clone();
    assert_eq!((&j["word"], &j["text"], &j["tip"]), (&json!("Done"), &json!("Pulling\nDone"), &json!("Show the output")), "{j}");
    ui("docker-job-close", &[], cx);
    assert!(shown(cx)["job"].is_null());
}

/// H8: nothing is public before the answer.
#[gpui::test]
fn a_public_forward_asks_first(cx: &mut TestAppContext) {
    let s = Srv::new(vec![], vec![]);
    let cx = testkit::window(cx, &s.fake);
    tab(cx);
    ui("docker-view", &["forwards"], cx);
    ui("docker-fwd-add", &["0"], cx);
    for (k, v) in [("port", "3000"), ("name", "web"), ("public", "true")] { ui(&format!("services-edit-{k}"), &[v], cx); }
    ui("services-edit-save", &[], cx);
    let q = ask(cx);
    assert_eq!((&q["title"], &q["ok"], &q["danger"], s.did().len()), (&json!("Publish web?"), &json!("Publish"), &json!(true), 0));
    answer(false, cx);
    assert!(s.did().is_empty());
    // The owner is asked: the form goes, and nothing says it is ready (B6).
    s.has.lock().unwrap().asks_owner = true;
    ui("services-edit-save", &[], cx);
    answer(true, cx);
    let p = s.fake.posts("/api/forwards");
    assert_eq!((p.len(), &p[0]["public"], &p[0]["name"]), (1, &json!(true), &json!("web")));
    assert!(ask(cx).is_null() && s.did().is_empty());
}

/// DK8: those with nothing behind them are named, and so is one that stays.
#[gpui::test]
fn orphans_go_by_name(cx: &mut TestAppContext) {
    let s = Srv::new(vec![], vec![fwd("hook", "orphaned"), fwd("shop", "container"), fwd("old", "orphaned")]);
    let cx = testkit::window(cx, &s.fake);
    tab(cx);
    ui("docker-view", &["forwards"], cx);
    let p = shown(cx);
    assert_eq!((&p["sum"], &p["groups"][0]["title"], &p["groups"][1]["title"]), (&json!("3 forwards · 2 with nothing behind them"), &json!("Nothing behind it"), &json!("Running container")));
    s.has.lock().unwrap().stays = "old";
    ui("docker-rm-orphans", &[], cx);
    let q = ask(cx);
    assert_eq!((&q["title"], &q["intro"]), (&json!("Remove 2 orphaned forwards?"), &json!("Nothing is behind them: hook, old.")));
    answer(true, cx);
    assert_eq!((s.did(), &ask(cx)["alert"]), (vec!["drop hook".to_string()], &json!("1 could not be removed: old. it is in use")));
    s.has.lock().unwrap().stays = "";
    answer(true, cx);
    assert_eq!(s.did(), ["drop old"], "again: only the one that stayed");
    assert!(ask(cx).is_null() && shown(cx)["orphans"] == json!([]));
}

/// DK13: 5,000 lines at most, a line in two pieces is one, what was read stays in its place.
#[gpui::test]
fn a_log_at_5000_lines(cx: &mut TestAppContext) {
    let s = Srv::new(vec![ctr("web", "running")], vec![]);
    let cx = testkit::window(cx, &s.fake);
    tab(cx);
    ui("docker-open", &["web"], cx);
    ui("docker-tab", &["logs"], cx);
    let msg = |ty: &str, frames: Value, cx: &mut VisualTestContext| {
        let r = cx.update(|_, cx| detail::current(cx).unwrap().read(cx).log_ref.clone());
        cx.update(|_, cx| logs::take(ty, &json!({ "type": ty, "ref": r, "frames": frames }), cx));
        cx.run_until_parked();
    };
    msg("docker-logs", json!([{ "stream": "stdout", "text": "2026-12-23T19:46:14.123456789Z tick \u{1b}[32mo" }]), cx);
    assert_eq!(shown(cx)["page"]["lines"], 0);
    msg("docker-logs", json!([{ "stream": "stderr", "text": "bad\n" }, { "stream": "stdout", "text": "k\u{1b}[0m\r\n" }]), cx);
    let p = shown(cx)["page"].clone();
    assert_eq!(p["tail"], json!(["bad", "tick ok"]));
    ui("docker-log-filter", &["TICK"], cx);
    assert_eq!(shown(cx)["page"]["logRows"], 1);
    ui("docker-log-filter", &[""], cx);
    let many: String = (0..5200).map(|i| format!("line {i}\n")).collect();
    msg("docker-logs", json!([{ "stream": "stdout", "text": many }]), cx);
    // (Past the most, a tenth goes at once.)
    let n = shown(cx)["page"]["lines"].as_u64().unwrap();
    assert!((4500..=5000).contains(&n), "{n}");
    msg("docker-logs", json!([{ "stream": "stdout", "text": "no end" }]), cx);
    msg("docker-logs-end", Value::Null, cx);
    let p = shown(cx)["page"].clone();
    assert_eq!((&p["tail"][18], &p["tail"][19], &p["logLive"]), (&json!("no end"), &json!("— The log stream ended."), &json!(false)));
}

// ─── The rules of its parts ───

#[test]
fn acts_by_state() {
    let l = |c: Value| containers::verbs(&c).iter().map(|a| a.1).collect::<Vec<_>>().join(",");
    assert_eq!(l(json!({ "state": "running" })), "Stop,Restart,Pause,Kill");
    assert_eq!(l(json!({ "state": "paused" })), "Resume,Stop");
    assert_eq!(l(json!({ "state": "exited" })), "Start");
}

#[gpui::test]
fn port_rows(cx: &mut TestAppContext) {
    let ov = json!({ "ports": [{ "private": 80, "type": "tcp", "public": 8080, "ip": "127.0.0.1" }, { "private": 53, "type": "udp" }] });
    let mut h = Held { v: V::Forwards, ..Default::default() };
    assert_eq!(overview::ports(&ov, &h)[0].button(), "Add forward");
    held(V::Forwards, cx)(&mut h, Ok(vec![fwd("web", "container")]));
    let p = overview::ports(&ov, &h);
    assert_eq!((p[0].public, p[0].at.as_str(), p[0].button(), p[0].fwds.len()), (8080, "127.0.0.1:8080", "Another", 1));
    assert_eq!((p[1].public, p[1].at.as_str(), p[1].button(), p[1].name.as_str()), (0, "Not published", "", "53/udp"));
}

#[test]
fn what_overview_says() {
    let o = json!({ "state": "exited", "exitCode": 1, "oomKilled": true, "env": [{ "key": "A", "value": "1" }, { "key": "T", "value": "x", "hidden": true }], "labels": { "b": "2", "a": "1" },
        "mounts": [{ "type": "volume", "name": "a".repeat(64), "destination": "/data", "rw": false }], "networks": [{ "name": "atlas", "ip": "172.20.0.2", "gateway": "172.20.0.1" }] });
    assert!(overview::state(&o).iter().any(|r| r.k == "Exit code" && r.v == "1 (out of memory)"));
    assert_eq!((overview::env(&o)[1].v.as_str(), overview::env(&o)[1].words), ("hidden", true));
    assert_eq!(overview::labels(&o)[0].k, "a");
    assert_eq!((overview::mounts(&o)[0].v.as_str(), overview::networks(&o)[0].v.as_str()), ("volume aaaaaaaaaaaa… (read-only)", "172.20.0.2 via 172.20.0.1"));
}

#[test]
fn shell_words() {
    assert_eq!(shell::bar(None, true, "c"), ("A shell inside c (bash when the image has it, else sh)".into(), "New shell"));
    assert_eq!(shell::bar(Some(&shell::end_words(&ShellEnd::Exit(Some(0), String::new()))), true, "c"), ("The shell ended (exit 0).".into(), "Open again"));
    assert_eq!(shell::bar(None, false, "c"), ("Start the container to open a shell in it.".into(), ""));
    assert_eq!(shell::end_words(&ShellEnd::Exit(Some(127), String::new())), "This image may not include a shell (exit 127).");
}

/// DK12: grey until it is past its limit; what was measured is kept.
#[test]
fn stats_charts() {
    let one = |at: i64, cpu: f64, rx: i64| json!({ "at": at, "cpuPct": cpu, "cpus": 2, "memory": 95, "memoryLimit": 100, "netRx": rx, "pids": 3 });
    let (c, note) = stats::charts(&[one(0, 1., 0), one(2000, 2., 2048)]);
    assert_eq!(c.iter().map(|x| x.title).collect::<Vec<_>>(), ["CPU", "Memory", "Network", "Disk"]);
    assert_eq!((c[0].a.len(), c[0].of.as_str(), c[0].over, c[1].over, c[1].of.as_str()), (2, "of one core, 2 available", false, true, "of 100 B (95.0%)"));
    assert_eq!((c[2].value.as_str(), c[2].legend[0].as_str()), ("1 KB/s", "in 1 KB/s, 2 KB in all"));
    assert_eq!(note, "3 processes · a sample every 2 seconds, the last 4 seconds");
    assert!(stats::charts(&[one(0, 181., 0)]).0[0].over);
    let mut n = stats::Numbers { id: "web".into(), samples: vec![], state: Default::default() };
    assert!(n.take(Ok(json!({ "running": true, "stats": one(0, 1., 0) }))));
    assert!(n.take(Err(w::LoadError::Said("No".into()))) && n.samples.len() == 1);
    assert!(n.take(Ok(json!({ "running": false }))) && n.samples.is_empty());
    assert!(!n.take(Ok(json!({ "running": false }))), "still not running: nothing to draw");
}

#[test]
fn the_disk_and_the_engine() {
    let d = system::disk_rows(&json!({ "images": { "count": 6, "size": 1610612736u64, "reclaimable": 0 }, "containers": { "count": 1, "size": 0, "reclaimable": 0 }, "build": { "error": "Timed out" } }));
    assert_eq!(d.iter().map(|u| (u.label, u.can)).collect::<Vec<_>>(), [("Images", false), ("Stopped containers", true), ("Build cache", true)]);
    assert_eq!((d[0].desc.as_str(), d[1].desc.split(',').next(), d[2].desc.as_str()), ("6 items · 1.5 GB, 0 B can be freed. Cleaning removes every image no container uses", Some("1 item · 0 B"), "Timed out"));
    let f = system::facts(&json!({ "version": "27.3.1", "apiVersion": "1.47", "cpus": 8, "memory": 16777216000u64, "arch": "x86_64" }));
    assert_eq!((f[0].1.as_str(), f[1].1.as_str(), f[2].1.as_str()), ("27.3.1 (API 1.47)", "not installed", "8 CPUs · 15.6 GB · x86_64"));
}

#[test]
fn which_ones_stayed() {
    let l = |v: &[(&str, &str)]| forwards::not_gone(&v.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect::<Vec<_>>());
    assert_eq!(l(&[("a", ""), ("b", "No")]), "2 could not be removed: a, b. No");
    let _ = kit::s;
}
