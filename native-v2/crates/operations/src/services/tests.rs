//! The tab against a small server of its own: what the driver does, what the
//! server was asked and what it has afterwards.

use super::{props, test_ui};
use crate::homepool::testkit;
use gpui::{TestAppContext, VisualTestContext};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};

/// What the server has, and what it refuses.
#[derive(Default)]
struct Has {
    forwards: Vec<Value>,
    tunnel: bool,
    /// A new forward, a new service, the tunnel: why not ("" for yes).
    no_forward: &'static str,
    no_service: &'static str,
    no_tunnel: &'static str,
    /// Each write, oldest first: "add web", "drop web", "tunnel on".
    did: Vec<String>,
}

struct Srv { has: Arc<Mutex<Has>>, fake: testkit::Fake }

fn no(why: &str) -> Option<Value> { (!why.is_empty()).then(|| json!({ "ok": false, "error": why })) }

impl Srv {
    /// demo:web on port 3000, reached as `forwards` say.
    fn new(forwards: Vec<Value>) -> Srv {
        let has = Arc::new(Mutex::new(Has { forwards, ..Default::default() }));
        let h = has.clone();
        let fake = testkit::Fake::start(move |path, body| {
            let mut h = h.lock().unwrap();
            let (read, host) = (body.is_null(), path.strip_prefix("/api/forwards/").unwrap_or("").to_string());
            match path {
                "/api/services" if read => json!({ "services": [{ "key": "demo:web", "alias": "demo", "name": "web", "command": "npm run dev", "status": "running", "pid": 42, "tunnelPort": 3000,
                    "tunnelEnabled": h.tunnel, "tunnelStatus": if h.tunnel { json!("active") } else { Value::Null }, "tunnelUrl": if h.tunnel { json!("https://quick.example.com") } else { Value::Null } }] }),
                "/api/services" => no(h.no_service).unwrap_or(json!({ "ok": true })),
                "/api/forwards" if read => json!({ "ok": true, "forwards": h.forwards }),
                "/api/forwards/options" => json!({ "ok": true, "domain": "example.com", "choices": [{ "id": "subdomain", "available": true, "suggestedDomain": "example.com" }, { "id": "path", "available": true }] }),
                "/api/forwards" => {
                    if let Some(n) = no(h.no_forward) { return n; }
                    let name = body["name"].as_str().unwrap_or("").to_string();
                    if h.forwards.iter().any(|f| f["host"] == name.as_str()) { return json!({ "ok": false, "error": format!("{name} is taken") }); }
                    let f = json!({ "host": name, "port": body["port"], "mode": body["mode"], "public": body["public"], "project": body["project"], "url": format!("/tunnel/{name}/") });
                    h.did.push(format!("add {name}"));
                    h.forwards.push(f.clone());
                    json!({ "ok": true, "forward": f })
                }
                _ if !host.is_empty() && read => { h.did.push(format!("drop {host}")); h.forwards.retain(|f| f["host"] != host.as_str()); json!({ "ok": true }) }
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
    fn hosts(&self) -> Vec<String> { self.has.lock().unwrap().forwards.iter().map(|f| f["host"].as_str().unwrap_or("").to_string()).collect() }
}

fn forward(host: &str, mode: &str) -> Value { json!({ "host": host, "port": 3000, "mode": mode, "public": false, "project": "demo", "url": format!("/tunnel/{host}/") }) }

fn ui(name: &str, args: &[&str], cx: &mut VisualTestContext) {
    let args: Vec<String> = args.iter().map(|a| a.to_string()).collect();
    assert!(cx.update(|window, cx| test_ui(name, &args, window, cx)).is_some(), "{name} is the driver's");
    cx.run_until_parked();
}
fn shown(cx: &mut VisualTestContext) -> Value { cx.update(props) }

/// H12: the address there was stays when the new one is refused.
#[gpui::test]
fn a_refused_address_leaves_the_old_one(cx: &mut TestAppContext) {
    let s = Srv::new(vec![forward("web", "path")]);
    let cx = testkit::window(cx, &s.fake);
    ui("services-load", &[], cx);
    // Another name.
    s.has.lock().unwrap().no_forward = "That name is reserved";
    ui("services-expose", &["demo:web", "subdomain"], cx);
    ui("services-edit-name", &["shop"], cx);
    ui("services-edit-save", &[], cx);
    assert_eq!(s.hosts(), ["web"], "a new name refused");
    // A tunnel in its place.
    s.has.lock().unwrap().no_tunnel = "cloudflared is not installed";
    ui("services-expose", &["demo:web", "tunnel"], cx);
    assert_eq!(s.hosts(), ["web"], "a tunnel refused");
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
}
