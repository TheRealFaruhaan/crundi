//! The tab against a small server of its own: what the driver does, what the
//! server was asked and what it has afterwards.

use super::{kit, props, rules::*, store, test_ui};
use crate::homepool::testkit;
use crundi_widgets as w;
use core::prelude::v1::test;
use gpui::{prelude::*, *};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc, sync::{Arc, Mutex}, time::Duration};

/// What the server has, and what it refuses.
#[derive(Default)]
struct Has {
    forwards: Vec<Value>,
    tunnel: bool,
    /// A new forward, a new service, the tunnel: why not ("" for yes).
    no_forward: &'static str,
    no_service: &'static str,
    no_tunnel: &'static str,
    /// What is public, and a new service, waits for the owner.
    asks_owner: bool,
    status: &'static str,
    /// Each write, oldest first: "add web", "drop web", "tunnel on".
    did: Vec<String>,
}

struct Srv { has: Arc<Mutex<Has>>, fake: testkit::Fake }

fn no(why: &str) -> Option<Value> { (!why.is_empty()).then(|| json!({ "ok": false, "error": why })) }

/// (The real one is a 202 with its words in `error`.)
fn waits() -> Value { json!({ "ok": false, "pendingApproval": true, "requestId": "r1" }) }

impl Srv {
    /// demo:web on port 3000, reached as `forwards` say.
    fn new(forwards: Vec<Value>) -> Srv {
        let has = Arc::new(Mutex::new(Has { forwards, status: "running", ..Default::default() }));
        let h = has.clone();
        let fake = testkit::Fake::start(move |path, body| {
            let mut h = h.lock().unwrap();
            let (read, host) = (body.is_null(), path.strip_prefix("/api/forwards/").unwrap_or("").to_string());
            match path {
                "/api/services" if read => json!({ "services": [{ "key": "demo:web", "alias": "demo", "name": "web", "command": "npm run dev", "status": h.status, "pid": 42, "uptime": "2m", "tunnelPort": 3000,
                    "tunnelEnabled": h.tunnel, "tunnelStatus": if h.tunnel { json!("active") } else { Value::Null }, "tunnelUrl": if h.tunnel { json!("https://quick.example.com") } else { Value::Null } }] }),
                "/api/services" if h.asks_owner => waits(),
                "/api/services" => no(h.no_service).unwrap_or(json!({ "ok": true })),
                "/api/forwards" if read => json!({ "ok": true, "forwards": h.forwards }),
                "/api/forwards/options" => json!({ "ok": true, "domain": "example.com", "choices": [{ "id": "subdomain", "available": true, "suggestedDomain": "example.com" }, { "id": "path", "available": true }] }),
                "/api/forwards" if h.asks_owner && body["public"] == true => waits(),
                "/api/forwards" => {
                    if let Some(n) = no(h.no_forward) { return n; }
                    let name = body["name"].as_str().unwrap_or("").to_string();
                    if h.forwards.iter().any(|f| f["host"] == name.as_str()) { return json!({ "ok": false, "error": format!("{name} is taken") }); }
                    let f = json!({ "host": name, "port": body["port"], "mode": body["mode"], "public": body["public"], "project": body["project"], "description": body["description"], "url": format!("/tunnel/{name}/") });
                    h.did.push(format!("add {name}"));
                    h.forwards.push(f.clone());
                    json!({ "ok": true, "forward": f })
                }
                _ if !host.is_empty() && read => { h.did.push(format!("drop {host}")); h.forwards.retain(|f| f["host"] != host.as_str()); json!({ "ok": true }) }
                _ if !host.is_empty() => { h.did.push(format!("change {host} {body}")); json!({ "ok": true }) }
                "/api/services/demo%3Aweb/tunnel" if h.asks_owner && body["enabled"] == true => waits(),
                "/api/services/demo%3Aweb/tunnel" => {
                    let on = body["enabled"] == true;
                    if on && let Some(n) = no(h.no_tunnel) { return n; }
                    if on != h.tunnel { h.did.push(if on { "tunnel on" } else { "tunnel off" }.into()); }
                    h.tunnel = on;
                    json!({ "ok": true })
                }
                _ => json!({ "ok": true }),
            }
        });
        Srv { has, fake }
    }
    fn did(&self) -> Vec<String> { std::mem::take(&mut self.has.lock().unwrap().did) }
    fn hosts(&self) -> Vec<String> { self.has.lock().unwrap().forwards.iter().map(|f| f["host"].as_str().unwrap_or("").to_string()).collect() }
}

fn forward(host: &str, mode: &str) -> Value { json!({ "host": host, "port": 3000, "mode": mode, "public": false, "project": "demo", "url": format!("/tunnel/{host}/") }) }

fn ui(name: &str, args: &[&str], cx: &mut VisualTestContext) {
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    assert!(cx.update(|window, cx| test_ui(name, &args, window, cx)).is_some(), "{name} is the driver's");
    cx.run_until_parked();
}
fn shown(cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); cx.update(props) }
/// The question over the window, by its title ("" for none), and its answer.
fn asked(cx: &mut VisualTestContext) -> String { cx.run_until_parked(); cx.update(|_, cx| kit::s(&w::ask_props(cx), "title")) }
fn answer(yes: bool, cx: &mut VisualTestContext) { cx.update(|window, cx| w::ask_answer(yes, None, window, cx)); cx.run_until_parked(); }
/// demo's web as a state push has it.
fn push(status: &str, pid: i64, up: &str, tunnel: bool, cx: &mut VisualTestContext) {
    let v = json!({ "services": [{ "key": "demo:web", "alias": "demo", "name": "web", "command": "npm run dev", "status": status, "pid": pid, "uptime": up, "tunnelPort": 3000, "tunnelEnabled": tunnel }] });
    cx.update(|_, cx| store::pushed(&v, cx));
    cx.run_until_parked();
}
fn word(cx: &mut VisualTestContext) -> String { kit::s(&shown(cx)["cards"][0], "status") }

/// The tab in a window this wide.
fn tab(wide: f32, cx: &mut VisualTestContext) {
    cx.simulate_resize(size(px(wide), px(700.)));
    let v = cx.update(|window, cx| { window.activate_window(); super::on_tab("services", cx); super::view("services", window, cx).unwrap() });
    let v = cx.update(|_, cx| cx.new(|_| Win(v)).into());
    testkit::show(cx, v);
    cx.run_until_parked();
}
struct Win(AnyView);
impl Render for Win { fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { div().size_full().flex().flex_col().child(self.0.clone()).child(w::modal_layer(cx)).child(w::ask_layer(cx)) } }

/// H12: the address there was stays when the new one is refused.
#[gpui::test]
fn a_refused_address_leaves_the_old_one(cx: &mut TestAppContext) {
    let s = Srv::new(vec![forward("web", "path")]);
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    // Another name.
    s.has.lock().unwrap().no_forward = "That name is reserved";
    ui("services-expose", &["demo:web", "subdomain"], cx);
    assert_eq!(shown(cx)["form"]["name"], "web");
    ui("services-edit-name", &["shop"], cx);
    ui("services-edit-save", &[], cx);
    assert_eq!((s.hosts(), s.did()), (vec!["web".to_string()], vec![]), "a new name refused");
    let form = shown(cx)["form"].clone();
    assert_eq!((form["name"].as_str(), form["errors"]["name"].as_str(), form["busy"].as_bool()), (Some("shop"), Some("That name is reserved"), Some(false)), "the form stays, and says why");
    ui("services-edit-cancel", &[], cx);
    assert!(shown(cx)["form"].is_null());
    // A tunnel in its place.
    s.has.lock().unwrap().no_tunnel = "cloudflared is not installed";
    ui("services-expose", &["demo:web", "tunnel"], cx);
    assert_eq!((s.hosts(), s.did()), (vec!["web".to_string()], vec![]), "a tunnel refused");
}

/// Not known whether the server can replace (its handshake not answered):
/// the same name goes in one step with `replace`, as the web's does; nothing
/// is taken down first.
#[gpui::test]
fn not_known_it_replaces(cx: &mut TestAppContext) {
    let s = Srv::new(vec![forward("web", "path")]);
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    ui("services-expose", &["demo:web", "subdomain"], cx);
    ui("services-edit-save", &[], cx);
    let f = s.fake.posts("/api/forwards");
    assert_eq!((f.len(), &f[0]["replace"], &f[0]["mode"]), (1, &json!(true), &json!("subdomain")));
    assert!(!s.did().iter().any(|d| d.starts_with("drop")), "nothing taken down first");
}

/// The new one is there before the old one goes; the same name goes first,
/// and comes back as it was when it is refused.
#[gpui::test]
fn one_address_for_another(cx: &mut TestAppContext) {
    let mut had = forward("web", "path");
    (had["watch"], had["description"]) = (json!(true), json!("The shop"));
    let s = Srv::new(vec![had]);
    let cx = testkit::window(cx, &s.fake);
    // An older server: it holds one forward of a name, and says it has no `forward-replace`.
    cx.update(|_, cx| crundi_shell::caps::answered(cx, 0, Some(vec![])));
    ui("services-load", &[], cx);
    s.has.lock().unwrap().no_forward = "No";
    ui("services-expose", &["demo:web", "subdomain"], cx);
    ui("services-edit-save", &[], cx);
    // (Its words name no field: they stand over them all. The old one is asked for again.)
    let f = s.fake.posts("/api/forwards");
    assert_eq!((f.len(), &f[0]["mode"], &f[1]["mode"], &f[1]["description"]), (2, &json!("subdomain"), &json!("path"), &json!("The shop")));
    assert_eq!(shown(cx)["form"]["alert"], "No");
    s.did();
    // Taken: another name, then a tunnel, then none.
    { let mut h = s.has.lock().unwrap(); h.no_forward = ""; h.forwards = vec![forward("web", "path")]; h.forwards[0]["watch"] = json!(true); }
    ui("services-load", &[], cx);
    ui("services-edit-name", &["shop"], cx);
    ui("services-edit-save", &[], cx);
    assert_eq!(s.did(), ["add shop", "drop web", "change shop {\"watch\":true}"]);
    assert!(shown(cx)["form"].is_null());
    ui("services-expose", &["demo:web", "tunnel"], cx);
    assert_eq!(s.did(), ["tunnel on", "drop shop"]);
    // Nothing happens to the one that is on.
    ui("services-expose", &["demo:web", "tunnel"], cx);
    assert_eq!((s.did(), asked(cx).as_str()), (vec![], ""));
    ui("services-expose", &["demo:web", "path"], cx);
    ui("services-edit-save", &[], cx);
    assert_eq!(s.did(), ["add web", "tunnel off"]);
    // Off asks, when it takes a forward.
    ui("services-expose", &["demo:web", "off"], cx);
    assert_eq!((asked(cx).as_str(), s.did()), ("Remove web?", vec![]));
    answer(true, cx);
    assert_eq!((s.did(), asked(cx).as_str(), shown(cx)["cards"][0]["mode"].as_str()), (vec!["drop web".to_string()], "", Some("off")));
}

/// H13: a refused service leaves the form open, with what was typed.
#[gpui::test]
fn a_refused_service_keeps_its_form(cx: &mut TestAppContext) {
    let s = Srv::new(vec![]);
    s.has.lock().unwrap().no_service = "web is registered already";
    let cx = testkit::window(cx, &s.fake);
    ui("services-register", &["web", "npm run dev"], cx);
    assert_eq!(s.fake.posts("/api/services").len(), 1);
    assert_eq!(shown(cx)["regOpen"], true, "refused, it stays");
    let f = cx.update(|_, cx| w::ask_props(cx));
    assert_eq!((f["alert"].as_str(), f["fields"][1]["value"].as_str(), f["busy"].as_bool()), (Some("web is registered already"), Some("npm run dev"), Some(false)));
    s.has.lock().unwrap().no_service = "";
    answer(true, cx);
    assert_eq!((shown(cx)["regOpen"].as_bool(), asked(cx).as_str()), (Some(false), ""));
    // A port that is none is said under its field, and nothing is sent.
    ui("services-register", &["web", "npm run dev", "", "", "80x"], cx);
    assert_eq!((s.fake.posts("/api/services").len(), cx.update(|_, cx| w::ask_props(cx))["fields"][4]["error"].as_str().map(str::to_string)), (2, Some(super::reach::NO_PORT.into())));
}

/// What the owner is asked first (`ok: false`, `pendingApproval`) is a line
/// that waits, no refusal: a service, a tunnel, a public address.
#[gpui::test]
fn sent_to_the_owner(cx: &mut TestAppContext) {
    let s = Srv::new(vec![forward("old", "path")]);
    s.has.lock().unwrap().asks_owner = true;
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    let note = |cx: &mut VisualTestContext| kit::s(&shown(cx), "note");

    ui("services-register", &["api", "npm start"], cx);
    assert_eq!((note(cx).as_str(), shown(cx)["regOpen"].as_bool()), ("Sent to the owner to approve. The service is registered once they do.", Some(false)));
    cx.update(|_, cx| store::drop_note(cx));

    ui("services-expose", &["demo:web", "tunnel"], cx);
    assert_eq!((note(cx).as_str(), s.hosts()), ("Sent to the owner to approve: a tunnel is public, so it needs their OK.", vec!["old".to_string()]), "the address it has stays until then");
    push("running", 42, "2m 1s", true, cx);
    assert_eq!(note(cx), "", "it is on: the line goes");
    push("running", 42, "2m 1s", false, cx);

    ui("services-expose", &["demo:web", "path"], cx);
    ui("services-edit-name", &["shop"], cx);
    ui("services-edit-public", &["true"], cx);
    ui("services-edit-save", &[], cx);
    answer(true, cx);
    assert_eq!((note(cx).as_str(), s.hosts(), shown(cx)["form"].is_null()), ("Sent to the owner to approve: a public address needs their OK.", vec!["old".to_string()], true));
    s.has.lock().unwrap().forwards.push(json!({ "host": "shop", "port": 3000, "mode": "path", "public": true, "url": "/tunnel/shop/" }));
    ui("services-load", &[], cx);
    assert_eq!(note(cx), "");
}

/// Signed out: nothing of that server stays, the open form neither.
#[gpui::test]
fn signed_out(cx: &mut TestAppContext) {
    let s = Srv::new(vec![]);
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    ui("services-expose", &["demo:web", "path"], cx);
    assert_eq!(shown(cx)["form"]["name"], "web");
    cx.update(|_, cx| super::on_signed_out(cx));
    let p = shown(cx);
    assert!(p["form"].is_null() && p["loaded"] == false && p["cards"].as_array().unwrap().is_empty());
}

/// Public is asked about; not published, the form is as it was and nothing is sent.
#[gpui::test]
fn publishing_asks(cx: &mut TestAppContext) {
    let s = Srv::new(vec![]);
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    ui("services-add-forward", &["0", "demo"], cx);
    for (field, v) in [("name", "Shop"), ("public", "true"), ("watch", "true")] { ui(&format!("services-edit-{field}"), &[v], cx); }
    ui("services-edit-save", &[], cx);
    assert_eq!((shown(cx)["form"]["errors"]["port"].as_str(), asked(cx).as_str()), (Some("Give the port to forward, 1 to 65535"), ""), "no port yet");
    ui("services-edit-port", &["5000"], cx);
    ui("services-edit-save", &[], cx);
    assert_eq!((asked(cx).as_str(), s.fake.posts("/api/forwards").len()), ("Publish shop?", 0));
    answer(false, cx);
    let f = shown(cx)["form"].clone();
    assert_eq!((f["errors"]["public"].as_str(), f["public"].as_bool(), f["name"].as_str()), (Some("Not published. Untick Public to add it for signed-in people only."), Some(true), Some("Shop")));
    ui("services-edit-save", &[], cx);
    answer(true, cx);
    assert_eq!(s.did(), ["add shop", "change shop {\"watch\":true}"]);
    let sent = &s.fake.posts("/api/forwards")[0];
    assert_eq!((&sent["port"], &sent["mode"], &sent["public"], shown(cx)["form"].is_null()), (&json!(5000), &json!("subdomain"), &json!(true), true));
    // It is no service's: under the list, where Remove asks.
    assert_eq!(shown(cx)["others"][0]["host"], "shop");
    ui("services-fwd-act", &["remove", "shop"], cx);
    assert_eq!((asked(cx).as_str(), s.hosts().len()), ("Remove shop?", 1));
    answer(true, cx);
    assert!(s.hosts().is_empty());
}

/// "Starting" until the state says so; a crash is said, and the figures go.
#[gpui::test]
fn its_state_until_it_is_so(cx: &mut TestAppContext) {
    let s = Srv::new(vec![]);
    s.has.lock().unwrap().status = "stopped";
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    assert_eq!(word(cx), "Stopped");
    ui("services-act", &["start", "demo:web"], cx);
    assert_eq!(word(cx), "Starting");
    ui("services-act", &["start", "demo:web"], cx);
    assert_eq!(s.fake.posts("/api/services/demo%3Aweb/start").len(), 1, "once");
    push("stopped", 42, "5m 1s", false, cx);
    assert_eq!(word(cx), "Starting", "a push that knows nothing of it");
    push("running", 43, "0s", false, cx);
    assert_eq!(word(cx), "Running");
    cx.update(|_, cx| store::set_stats(json!({ "demo:web": { "cpuPct": 12.5, "memory": 2048 } }), cx));
    assert_eq!(shown(cx)["cards"][0]["cpu"], "12.5%");
    ui("services-act", &["restart", "demo:web"], cx);
    assert_eq!(word(cx), "Restarting");
    push("running", 43, "8s", false, cx);
    assert_eq!(word(cx), "Restarting", "the same process still");
    push("crashed", 44, "0s", false, cx);
    assert_eq!((word(cx).as_str(), shown(cx)["cards"][0]["cpu"].as_str(), shown(cx)["cards"][0]["tone"].as_str()), ("Failed", Some(""), Some("bad")));
    // Asked and never told: it is let go.
    ui("services-act", &["start", "demo:web"], cx);
    assert_eq!(word(cx), "Starting");
    cx.executor().advance_clock(Duration::from_secs(16));
    assert_ne!(word(cx), "Starting");
}

/// Beside its list a service is always open; where they do not stand side by
/// side the page has Back, and is made of the same parts.
#[gpui::test]
fn the_list_and_the_page(cx: &mut TestAppContext) {
    let s = Srv::new(vec![forward("hook", "path"), json!({ "host": "loose", "port": 9999, "mode": "path", "url": "/tunnel/loose/" })]);
    let cx = testkit::window(cx, &s.fake);
    tab(1100., cx);
    assert_eq!((shown(cx)["wide"].as_bool(), shown(cx)["sel"].as_str()), (Some(true), Some("demo:web")));
    assert_eq!(shown(cx)["count"], "1 of 1 running");
    cx.simulate_resize(size(px(600.), px(700.)));
    assert_eq!((shown(cx)["wide"].as_bool(), shown(cx)["sel"].is_null()), (Some(false), true), "it gives way to the list");
    ui("services-act", &["logs", "demo:web"], cx);
    assert_eq!(shown(cx)["sel"], "demo:web");
    ui("services-back", &[], cx);
    assert!(shown(cx)["sel"].is_null());
    // Its page's questions.
    for (what, title) in [("port", "Port of web"), ("delete", "Delete web?")] {
        ui("services-act", &[what, "demo:web"], cx);
        assert_eq!(asked(cx), title);
        answer(false, cx);
    }
    ui("services-fwd-act", &["project", "loose"], cx);
    assert_eq!(shown(cx)["form"]["title"], "Which project does loose serve?");
}

/// The same answer again tells nobody; another tells the figure alone.
#[gpui::test]
fn an_unchanged_poll_draws_nothing(cx: &mut TestAppContext) {
    let s = Srv::new(vec![]);
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    let of = |cpu: f64, mem: i64| json!({ "demo:web": { "cpuPct": cpu, "memory": mem } });
    cx.update(|_, cx| store::set_stats(of(1.5, 2048), cx));
    cx.run_until_parked();
    let (all, cpu, mem) = (Rc::new(Cell::new(0)), Rc::new(Cell::new(0)), Rc::new(Cell::new(0)));
    let _subs = cx.update(|_, cx| {
        let count = |n: &Rc<Cell<i32>>| { let n = n.clone(); move || n.set(n.get() + 1) };
        let e = store::ent(cx);
        let f = e.read(cx).figs["demo:web"].clone();
        let (a, c, m) = (count(&all), count(&cpu), count(&mem));
        [cx.observe(&e, move |_, _| a()), cx.observe(&f.cpu, move |_, _| c()), cx.observe(&f.mem, move |_, _| m())]
    });
    let mut poll = |cpu: f64, mem: i64| { let told = cx.update(|_, cx| store::set_stats(of(cpu, mem), cx)); cx.run_until_parked(); told };
    assert!(!poll(1.5, 2048), "the same numbers again");
    assert!(poll(2., 2048));
    assert!(poll(2., 4096));
    assert_eq!((all.get(), cpu.get(), mem.get()), (0, 1, 1), "each leaf its own change, the list none");
    // Nor does the same list, asked for again, or pushed again.
    ui("services-load", &[], cx);
    assert_eq!(all.get(), 0, "the same list");
}

/// Its start read again a little nearer the truth (the words are whole
/// seconds) draws nothing; a new start does (the uptime leaf's once a minute).
#[gpui::test]
fn a_nearer_start_draws_nothing(cx: &mut TestAppContext) {
    let s = Srv::new(vec![]);
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    push("running", 7, "40s", true, cx);
    let told = Rc::new(Cell::new(0));
    let _sub = cx.update(|_, cx| { let (n, e) = (told.clone(), store::ent(cx)); cx.observe(&e, move |_, _| n.set(n.get() + 1)) });
    let since = |cx: &mut VisualTestContext| cx.update(|_, cx| store::ent(cx).read(cx).since["demo:web"]);
    let first = since(cx);
    push("running", 7, "43s", true, cx);
    assert_eq!(told.get(), 0, "three seconds nearer: nothing drawn");
    assert!(since(cx) < first, "the start held is the earliest read");
    push("running", 7, "2s", true, cx);
    assert_eq!(told.get(), 1, "started again: drawn");
    assert!(since(cx) > first + 30_000);
}

/// A level line that only grows longer as the server's history fills is the
/// same line, spread across its box: its figure, the row and the list are
/// not drawn again (a `sleep` at 0%). A new number is.
#[gpui::test]
fn a_line_that_only_grows_draws_nothing(cx: &mut TestAppContext) {
    let s = Srv::new(vec![]);
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    push("running", 7, "40s", true, cx);
    let stats = |n: usize, cpu: f64| json!({ "demo:web": { "pid": "7", "cpuPct": cpu, "cpuHistory": vec![0.; n], "memory": 4096, "memHistory": vec![4096; n] } });
    cx.update(|_, cx| store::set_stats(stats(2, 0.), cx));
    let told = Rc::new(Cell::new(0));
    let _subs = cx.update(|_, cx| {
        let f = store::ent(cx).read(cx).figs["demo:web"].clone();
        let (a, b, c) = (told.clone(), told.clone(), told.clone());
        let e = store::ent(cx);
        [cx.observe(&f.cpu, move |_, _| a.set(a.get() + 1)), cx.observe(&f.mem_line, move |_, _| b.set(b.get() + 1)), cx.observe(&e, move |_, _| c.set(c.get() + 1))]
    });
    for n in 3..12 { cx.update(|_, cx| store::set_stats(stats(n, 0.), cx)); }
    cx.run_until_parked();
    assert_eq!(told.get(), 0, "the same line, longer: nothing drawn");
    cx.update(|_, cx| store::set_stats(stats(12, 3.), cx));
    cx.run_until_parked();
    assert!(told.get() >= 1, "a new number: its figure");
    assert_eq!(store::as_drawn(&[1., 2., 2.]), [1., 2., 2.]);
    assert_eq!(store::as_drawn(&[2.]), [2.]);
}

/// An outside collaborator: another's service they start and stop, no more;
/// the forwards no service shows are the owner's.
#[gpui::test]
fn what_a_collaborator_may(cx: &mut TestAppContext) {
    let s = Srv::new(vec![json!({ "host": "loose", "port": 9999, "mode": "path", "url": "/tunnel/loose/" })]);
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    assert_eq!(shown(cx)["others"].as_array().unwrap().len(), 1);
    cx.update(|_, cx| { let p = crundi_shell::stores(cx).projects; p.update(cx, |p, _| p.role = "collaborator".into()); store::sync_projects(cx); });
    let (mine, theirs) = (json!({ "key": "demo:mine", "alias": "demo", "name": "mine", "status": "stopped", "tunnelPort": 0, "mine": true }), json!({ "key": "demo:web", "alias": "demo", "name": "web", "status": "stopped", "tunnelPort": 3000 }));
    cx.update(|_, cx| store::set_list(vec![mine, theirs], cx));
    let p = shown(cx);
    assert_eq!((p["others"].as_array().unwrap().len(), &p["cards"][0]["mayEdit"], &p["cards"][1]["mayEdit"]), (0, &json!(true), &json!(false)));
    for what in ["port", "delete"] { ui("services-act", &[what, "demo:web"], cx); assert_eq!(asked(cx), "", "{what} of the owner's"); }
    ui("services-expose", &["demo:web", "path"], cx);
    assert!(shown(cx)["form"].is_null());
    ui("services-act", &["port", "demo:mine"], cx);
    assert_eq!(asked(cx), "Port of mine");
    answer(false, cx);
    ui("services-act", &["start", "demo:web"], cx);
    assert_eq!(shown(cx)["cards"][1]["status"], "Starting");
    assert_eq!(Act::of("start"), Some(Act::Start));
}

/// A move never takes a working address down (`forward-replace`): each case
/// against a server that answers as told, and what it was asked.
#[test]
fn a_move_keeps_the_working_address() {
    use super::reach::{self, How, Standing};
    use crundi_core::api::{Api, Tokens};
    #[derive(Default)]
    struct Fw { hosts: Vec<Value>, answer: &'static str, did: Vec<String> }
    let run = |answer: &'static str, how: How, had_public: bool, body: Value| {
        let mut web = forward("web", "path");
        web["public"] = json!(had_public);
        let has = Arc::new(Mutex::new(Fw { hosts: vec![web.clone()], answer, ..Default::default() }));
        let h = has.clone();
        let fake = testkit::Fake::start(move |path, b| {
            let mut h = h.lock().unwrap();
            if let Some(host) = path.strip_prefix("/api/forwards/") { h.did.push(format!("drop {host}")); h.hosts.retain(|f| f["host"] != host); return json!({ "ok": true }); }
            let name = b["name"].as_str().unwrap_or("").to_string();
            let replace = b["replace"] == true;
            // The put-back of the old one is always taken.
            let back = b["mode"] == "path" && !h.hosts.iter().any(|f| f["host"] == name.as_str()) && h.did.iter().any(|d| d == &format!("drop {name}"));
            if !back {
                match h.answer { "202" => { h.did.push(format!("asked {name}")); return waits(); } "400" => { h.did.push(format!("refused {name}")); return json!({ "ok": false, "error": "That name is reserved" }); } _ => {} }
            }
            if !replace && h.hosts.iter().any(|f| f["host"] == name.as_str()) { return json!({ "ok": false, "error": format!("{name} is taken") }); }
            h.hosts.retain(|f| f["host"] != name.as_str());
            let f = json!({ "host": name, "port": b["port"], "mode": b["mode"], "public": b["public"], "url": format!("/tunnel/{name}/") });
            h.did.push(format!("{} {name}", if replace { "replaced" } else if back { "back" } else { "add" }));
            h.hosts.push(f.clone());
            json!({ "ok": true, "forward": f })
        });
        let api = Api::new(&fake.base, Tokens::from_answer(&json!({ "token": "t", "refreshToken": "r" })).unwrap(), |_| {});
        let at = Standing { key: "demo:web".into(), port: 3000, tunnel: false, fwd: Some(Fwd::of(&web)) };
        let sent = reach::send(&api, Some(&at), &body, false, how).unwrap();
        let h = has.lock().unwrap();
        let hosts: Vec<String> = h.hosts.iter().map(|f| format!("{}:{}", f["host"].as_str().unwrap_or(""), f["mode"].as_str().unwrap_or(""))).collect();
        (sent, h.did.clone(), hosts)
    };
    let to = |name: &str, mode: &str, public: bool| json!({ "name": name, "port": 3000, "mode": mode, "public": public, "project": "demo" });
    let now = How { replace: true, guest: false };
    let old = How { replace: false, guest: false };
    // With forward-replace, the same name: one POST with `replace`, never a DELETE.
    let (s, did, hosts) = run("200", now, false, to("web", "subdomain", false));
    assert_eq!((did, hosts, s.refused), (vec!["replaced web".to_string()], vec!["web:subdomain".to_string()], None), "changed in one step");
    let (s, did, hosts) = run("202", now, false, to("web", "subdomain", true));
    assert!(kit::waits(&s.answer) && s.kept.is_none());
    assert_eq!((did, hosts), (vec!["asked web".to_string()], vec!["web:path".to_string()]), "waiting for the owner: the old one still stands");
    let (s, did, hosts) = run("400", now, false, to("web", "subdomain", false));
    assert_eq!((did, hosts, s.refused.as_deref()), (vec!["refused web".to_string()], vec!["web:path".to_string()], Some("That name is reserved")), "refused: the old one still stands");
    // Another name: the new one first; waiting, the old one is left up.
    let (_, did, hosts) = run("202", now, false, to("shop", "subdomain", true));
    assert_eq!((did, hosts), (vec!["asked shop".to_string()], vec!["web:path".to_string()]));
    let (_, did, hosts) = run("200", old, false, to("shop", "subdomain", false));
    assert_eq!((did, hosts), (vec!["add shop".to_string(), "drop web".to_string()], vec!["shop:subdomain".to_string()]), "made, then the old one goes");
    // An older server, the same name: it goes first, and comes back when refused or waiting.
    let (s, did, hosts) = run("400", old, false, to("web", "subdomain", false));
    assert_eq!((did, hosts, s.refused.is_some()), (vec!["drop web".to_string(), "refused web".to_string(), "back web".to_string()], vec!["web:path".to_string()], true));
    let (s, did, hosts) = run("202", old, false, to("web", "subdomain", true));
    assert!(kit::waits(&s.answer));
    assert_eq!((did, hosts), (vec!["drop web".to_string(), "asked web".to_string(), "back web".to_string()], vec!["web:path".to_string()]), "put back while the owner decides");
    // …and the owner's line says that it stands, as the web's does.
    assert_eq!(s.kept.as_deref(), Some("web"));
    assert_eq!(reach::owner_asked(s.kept.as_deref()), "Sent to the owner to approve. web stays as it is; if this server then says the name is in use, ask again with another name.");
    assert_eq!(reach::owner_asked(None), "Sent to the owner to approve: a public address needs their OK.");
    // There, a collaborator's public address for a new public one of its name: not taken down at all.
    let (s, did, hosts) = run("202", How { replace: false, guest: true }, true, to("web", "subdomain", true));
    assert_eq!((did, hosts, s.refused), (vec![], vec!["web:path".to_string()], Some(reach::would_drop("web"))));
    assert_eq!(reach::would_drop("web"), "This server would take web down until the owner answers. Give the new address another name.");
    // With forward-replace the collaborator's goes in one step, and waits with the old one up.
    let (_, did, hosts) = run("202", How { replace: true, guest: true }, true, to("web", "subdomain", true));
    assert_eq!((did, hosts), (vec!["asked web".to_string()], vec!["web:path".to_string()]));
}

/// The owner's note waits for the new address: the old public one of the same name, still standing, does not end it.
#[test]
fn the_note_waits_for_the_new_address() {
    let mut s = store::Store::default();
    let mut f = forward("web", "path");
    f["public"] = json!(true);
    s.forwards = vec![Fwd::of(&f)];
    let u = store::Until::Public { host: "web".into(), mode: "subdomain".into(), port: 3000 };
    assert!(!s.waited_for(&u), "the old one of that name is not it");
    f["mode"] = json!("subdomain");
    s.forwards = vec![Fwd::of(&f)];
    assert!(s.waited_for(&u));
}
