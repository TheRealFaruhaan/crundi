//! "This PC": its connection lent to the server as a node. The node itself is
//! the desktop's (`node::NodeHost`); without one there is no card.

use super::{networks as net, node, rules::{self, Pc}, sheet, store::{self, Store}};
use crate::services::kit;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// The card, first of all.
pub fn card(s: &Store, log: &Entity<w::LogView>, window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let (p, is) = (s.pc.as_ref()?, s.pc_is()?);
    let mut head = net::head("This PC").child(net::aside(kit::s(p, "name")));
    let mut parts: Vec<AnyElement> = vec![];
    match is {
        Pc::Server => parts.push(net::said("This PC runs the server, so its connection is already the Server network.", "").into_any_element()),
        Pc::NotShared => {
            head = head.child(net::state("idle", "not shared"));
            parts.push(net::body().child(net::para("Lend this PC\u{2019}s internet connection to the server as a node. Only keys you give the network you put it in can use it, and it never opens anything on this PC\u{2019}s own network."))
                .child(div().flex().mt(T::S_2).child(w::small_button("hp-pc-share", "Share this PC\u{2019}s connection", Some(IconName::Share2), w::Kind::Default).on_click(|_, window, cx| share(window, cx)))).into_any_element());
        }
        Pc::Here | Pc::Elsewhere => {
            let names = |i: &str| rules::net_name(s.d(), i);
            let line = rules::pc_line(p, &names, s.now);
            let line = if is == Pc::Elsewhere { format!("Shared with {} · {line}", rules::host_of(&kit::s(p, "server"))) } else { line };
            let on = s.on("pc", "pc", rules::pc_on(p));
            let name = [kit::s(&p["node"], "name"), kit::s(p, "name"), "This PC".into()].into_iter().find(|n| !n.is_empty()).unwrap_or_default();
            let m = menu(is, s.me().is_some());
            let row = net::Row { key: "pc".into(), dot: rules::pc_state(p).0, name, ip: kit::s(p, "publicIp"), sub: line, today: String::new(), mobile: None, on, tip: if on { "Stop sharing for now" } else { "Start sharing" }.into() };
            parts.push(net::row(row, "pc", "pc", &m, window, cx));
            if s.pc_log && is == Pc::Here { parts.push(net::body().child(w::output_box(log)).into_any_element()); }
        }
    }
    Some(net::card("hp-pc", head, parts, false).into_any_element())
}

/// Its log's words.
pub fn log_words(p: &Value) -> String { let l = kit::strs(p, "log"); if l.is_empty() { "Nothing yet.".into() } else { l.join("\n") } }

fn menu(is: Pc, known: bool) -> w::RowMenu {
    w::row_menu("hp-pc-menu", "This PC", move |cx| store::read(cx, |s| {
        let stop = w::MenuRow::item("stop", "Stop sharing\u{2026}").icon(IconName::X).danger().sep();
        // Shared with another server: what that one has is not to be moved or read here.
        if is == Pc::Elsewhere { return vec![w::MenuRow::title("This PC"), stop]; }
        let mut l = vec![w::MenuRow::title("This PC"), w::MenuRow::item("log", if s.pc_log { "Hide its activity" } else { "Show its activity" }).icon(IconName::Clock)];
        if known && let Some(me) = s.me() { l.push(net::move_row(s.d(), &rules::name_of(me), &kit::s(me, "network"))); }
        l.push(stop);
        l
    }), |id, window, cx| do_it(&id, window, cx)).tip("More for this PC")
}

pub fn do_it(what: &str, window: &mut Window, cx: &mut App) {
    match what {
        "log" => { store::upd(cx, |s| s.pc_log = !s.pc_log); }
        "stop" => forget(window, cx),
        "share" => share(window, cx),
        x => if let Some(to) = x.strip_prefix("to:") && let Some(id) = store::read(cx, |s| s.me().map(|m| kit::s(m, "id"))) { net::move_to(&id, to, cx) },
    }
}

fn share(window: &mut Window, cx: &mut App) {
    let (nets, first) = store::read(cx, |s| (rules::places(s.d(), "No network yet"), rules::first_home(s.d())));
    sheet::open(sheet::Opts {
        title: "Share this PC\u{2019}s connection".into(), intro: "This PC becomes a node of this server. Only keys you give its network can leave through it.", ok: "Share", icon: Some(IconName::Share2),
        fields: vec![sheet::Field::new("network", "Network", sheet::Kind::Select(nets), first)], alert: String::new(),
    }, |v, reply, _, cx| {
        let Some(p) = store::read(cx, |s| s.pc.clone()) else { return reply.refused("This PC\u{2019}s node did not answer", cx) };
        let name = Some(kit::s(&p, "name")).filter(|n| !n.is_empty()).unwrap_or_else(|| "PC".into());
        store::send(json!({ "action": "self-node", "deviceId": p["deviceId"], "name": name, "network": v["network"] }), cx, move |r, cx| {
            let v = match r { Ok(v) => v, Err(e) => return reply.refused(e, cx) };
            if kit::waits(&v) { reply.done(cx, |_, _| {}); return store::said(&v, "", cx); }
            let key = kit::s(&v["node"], "key");
            if key.is_empty() { return reply.refused("The server gave no node key", cx); }
            let base = kit::base(cx);
            let r = node::node_host(cx).map_or_else(|| Err("The desktop app could not start the node".into()), |h| h.share(&base, &key));
            if let Err(e) = r { return reply.refused(e, cx); }
            store::read_pc(cx);
            reply.done(cx, |_, _| {});
            kit::ok(cx, "This PC is now a node");
        });
    }, window, cx);
}

/// Asked first: the node stops, and its key goes from here and from the server
/// (from this one: another's keeps its own list).
fn forget(window: &mut Window, cx: &mut App) {
    let Some((is, id, host)) = store::read(cx, |s| Some((s.pc_is()?, s.me().or(s.pc.as_ref().map(|p| &p["node"])).map(|n| kit::s(n, "id")).unwrap_or_default(), rules::host_of(&kit::s(s.pc.as_ref()?, "server"))))) else { return };
    let here = is == Pc::Here;
    let intro = if here { "The node stops, its key is removed from this PC and from the server.".to_string() } else { format!("The node stops and its key is removed from this PC. {host} keeps it in its list until it is removed there.") };
    w::form(window, cx, w::form::Form { title: "Stop sharing this PC?".into(), intro: intro.into(), ok: "Stop sharing".into(), danger: true, ..Default::default() }, move |_, reply, window, cx| {
        if let Some(h) = node::node_host(cx) && let Err(e) = h.forget() { return reply.refused(e, None, cx); }
        store::read_pc(cx);
        let done = |cx: &mut App| kit::ok(cx, "This PC no longer shares its connection");
        if !here || id.is_empty() { reply.done(window, cx); return done(cx); }
        store::send(json!({ "action": "node-remove", "id": id }), cx, move |r, cx| match r {
            Ok(v) => { kit::with_window(cx, |window, cx| reply.done(window, cx)); if kit::waits(&v) { store::said(&v, "", cx) } else { done(cx) } }
            Err(e) => reply.refused(e, None, cx),
        });
    }, |_, _, _| {});
}

/// For the driver (`homepool-pc-is`): a node that only says what it is told,
/// for a picture that may show nothing of the machine it is taken on.
pub struct StandIn(pub std::cell::RefCell<Value>);
impl StandIn { fn set(&self, on: bool) -> Result<(), String> { let mut v = self.0.borrow_mut(); v["enabled"] = json!(on); v["state"] = json!(if on { "connected" } else { "stopped" }); Ok(()) } }
impl node::NodeHost for StandIn {
    fn status(&self) -> Value { self.0.borrow().clone() }
    fn share(&self, server: &str, _: &str) -> Result<(), String> { { let mut v = self.0.borrow_mut(); v["configured"] = json!(true); v["server"] = json!(server); } self.set(true) }
    fn start(&self) -> Result<(), String> { self.set(true) }
    fn stop(&self) -> Result<(), String> { self.set(false) }
    fn forget(&self) -> Result<(), String> { let mut v = self.0.borrow_mut(); v["configured"] = json!(false); v["node"] = Value::Null; Ok(()) }
    fn log(&self) -> Vec<String> { kit::strs(&self.0.borrow(), "log") }
}
