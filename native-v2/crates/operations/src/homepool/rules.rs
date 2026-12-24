//! Homepool's pure rules (app/vendor/crundi-homepool.js): what the access form
//! holds as the server takes it, and the rows of the page out of GET
//! /api/homepool. The words are `core::hp_words`.

use crate::services::kit::{arr, n, s, strs, t};
use crundi_core::hp_words::{self as hp, Dot, State};
use serde_json::{json, Value};

/// A local "YYYY-MM-DD HH:MM" (or with a T) as ms since 1970; None when empty or unreadable.
pub fn parse_local(s: &str) -> Option<f64> {
    use chrono::TimeZone;
    local_ms(s, |n| match chrono::Local.from_local_datetime(n) {
        // An hour the clocks repeat is the first of the two.
        chrono::LocalResult::Single(d) | chrono::LocalResult::Ambiguous(d, _) => Some(d.timestamp_millis() as f64),
        chrono::LocalResult::None => None,
    })
}

/// parse_local with the zone given: a time in the hour the clocks skip is
/// taken an hour on (as a browser's date box does), not an error.
fn local_ms(s: &str, at: impl Fn(&chrono::NaiveDateTime) -> Option<f64>) -> Option<f64> {
    let s = s.trim().replace('T', " ");
    if s.is_empty() { return None; }
    let n = chrono::NaiveDateTime::parse_from_str(&s, "%Y-%m-%d %H:%M").ok()?;
    at(&n).or_else(|| at(&(n + chrono::Duration::hours(1))))
}

pub fn show_local(ms: f64) -> String {
    chrono::DateTime::from_timestamp_millis(ms as i64).map(|d| d.with_timezone(&chrono::Local).format("%Y-%m-%dT%H:%M").to_string()).unwrap_or_default()
}

/// The access dialog's name, numbers and time, as they stand in its boxes.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Typed { pub expires: String, pub cap: String, pub slots: String, pub name: String }

/// What is wrong with them, a line under each ("" for none).
pub type TypedErrs = Typed;

/// A number box's wrong() in the design system (crundi-ds.js field, kind
/// "number"): its words, or "" when it is right or empty.
fn wrong(s: &str, min: f64, max: Option<f64>) -> String {
    let s = s.trim();
    if s.is_empty() { return String::new(); }
    let Some(n) = s.parse::<f64>().ok().filter(|x| x.is_finite()) else { return "Enter a number".into() };
    if n.fract() != 0.0 { return "Enter a whole number".into(); }
    match max {
        Some(hi) if n < min || n > hi => format!("From {min} to {hi}"),
        None if n < min => format!("At least {min}"),
        _ => String::new(),
    }
}

/// The boxes as the server takes them (`expiresAt`, `dailyCapMb`, `slots`), or
/// what is wrong with them, in the web's words (crundi-homepool.js, the
/// editor's Save). `was`: what a key being changed opened with; a box left
/// as it was is not sent, so what it cannot show exactly (the seconds, a
/// part of a MB, an expiry gone by) stays as the server has it. `now`: ms.
/// `software`: the key is for software and needs a name of its own (not for
/// a request's approval, whose name is the chat's).
pub fn read_typed(typed: &Typed, was: Option<&Typed>, now: f64, software: bool) -> Result<serde_json::Map<String, Value>, TypedErrs> {
    let mut out = serde_json::Map::new();
    let mut errs = TypedErrs::default();
    let same = |f: fn(&Typed) -> &String| was.is_some_and(|w| f(w).trim() == f(typed).trim());
    if !same(|t| &t.expires) {
        if typed.expires.trim().is_empty() { out.insert("expiresAt".into(), Value::Null); }
        else if let Some(ms) = parse_local(&typed.expires) {
            if ms <= now { errs.expires = "Pick a time still to come, or Never".into(); } else { out.insert("expiresAt".into(), ms.into()); }
        }
        else { errs.expires = "Write it as YYYY-MM-DD HH:MM, or leave it empty".into(); }
    }
    // Empty: no cap (0) and 8 slots, as the web's.
    if !same(|t| &t.cap) {
        errs.cap = wrong(&typed.cap, 0.0, None);
        if errs.cap.is_empty() { out.insert("dailyCapMb".into(), typed.cap.trim().parse::<f64>().unwrap_or(0.0).into()); }
    }
    if !same(|t| &t.slots) {
        errs.slots = wrong(&typed.slots, 0.0, Some(32.0));
        if errs.slots.is_empty() { out.insert("slots".into(), typed.slots.trim().parse::<f64>().unwrap_or(8.0).into()); }
    }
    // A software key needs a name of its own: an empty one made a key called "software".
    if software && typed.name.trim().is_empty() { errs.name = "Give it a name: the software it is for".into(); }
    if errs == TypedErrs::default() { Ok(out) } else { Err(errs) }
}

/// The QR's dark runs (x, y, width; one module high) and its size in
/// modules, from the server's SVG (src/qr.js toSvg: "M{x} {y}h{run}v1h-{run}z").
pub fn qr_runs(svg: &str) -> Option<(Vec<(f32, f32, f32)>, f32)> {
    let vb = svg.split("viewBox=\"").nth(1)?.split('"').next()?;
    let size: f32 = vb.split_whitespace().nth(2)?.parse().ok()?;
    let d = svg.split(" d=\"").nth(1)?.split('"').next()?;
    let mut runs = vec![];
    for part in d.split('M').filter(|p| !p.is_empty()) {
        let (xy, rest) = part.split_once('h')?;
        let mut it = xy.split_whitespace();
        let x: f32 = it.next()?.parse().ok()?;
        let y: f32 = it.next()?.parse().ok()?;
        let w: f32 = rest.split('v').next()?.parse().ok()?;
        runs.push((x, y, w));
    }
    if runs.is_empty() { return None; }
    Some((runs, size))
}

// ─── The page out of the answer ───

/// How often the page asks.
pub const EVERY: std::time::Duration = std::time::Duration::from_secs(3);

/// The parts of the page. Requests is there only while some wait.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tab { Requests, Networks, Access, Activity }
impl Tab {
    pub fn key(self) -> &'static str { match self { Tab::Requests => "requests", Tab::Networks => "networks", Tab::Access => "access", Tab::Activity => "activity" } }
    pub fn of(k: &str) -> Option<Tab> { [Tab::Requests, Tab::Networks, Tab::Access, Tab::Activity].into_iter().find(|t| t.key() == k) }
    pub fn name(self) -> &'static str { match self { Tab::Requests => "Requests", Tab::Networks => "Networks", Tab::Access => "Access", Tab::Activity => "Activity" } }
    /// Those shown, in their order.
    pub fn shown(waiting: usize) -> Vec<Tab> { if waiting > 0 { vec![Tab::Requests, Tab::Networks, Tab::Access, Tab::Activity] } else { vec![Tab::Networks, Tab::Access, Tab::Activity] } }
    /// Where the page is: on what waits when it opens; and once nothing waits, from there to the keys.
    pub fn settle(now: Option<Tab>, waiting: usize, keys: usize) -> Tab {
        match now {
            None => if waiting > 0 { Tab::Requests } else { Tab::Networks },
            Some(Tab::Requests) if waiting == 0 => if keys > 0 { Tab::Access } else { Tab::Networks },
            Some(t) => t,
        }
    }
}

pub fn now_ms() -> i64 { crundi_widgets::elapsed::now_ms() }
pub fn stamp(v: &Value, now: i64) -> String { hp::stamp(&chrono::Local, v, now) }
fn some(v: String) -> Option<String> { Some(v).filter(|v| !v.is_empty()) }

/// The entry of a list with this id.
pub fn one<'a>(d: &'a Value, list: &str, id: &str) -> Option<&'a Value> { arr(d, list).into_iter().find(|x| s(x, "id") == id) }
pub fn off(v: &Value) -> bool { v.get("enabled") == Some(&Value::Bool(false)) }
pub fn pending(d: &Value) -> Vec<&Value> { arr(d, "requests").into_iter().filter(|r| s(r, "status") == "pending").collect() }
pub fn net_name(d: &Value, id: &str) -> String { hp::net_name(&d["networks"], id) }
pub fn nets_of(d: &Value, x: &Value) -> String { strs(x, "networks").iter().map(|i| net_name(d, i)).collect::<Vec<_>>().join(", ") }
/// The owner's own networks (not the server, not the bridge): id and name.
pub fn home_nets(d: &Value) -> Vec<(String, String)> { arr(d, "networks").into_iter().map(|n| (s(n, "id"), s(n, "name"))).filter(|n| n.0 != "server" && n.0 != "pool").collect() }
/// Where a node may be put, no network first.
pub fn places(d: &Value, none: &str) -> Vec<(String, String)> { std::iter::once((String::new(), none.to_string())).chain(home_nets(d)).collect() }
/// Where a new node is put at first.
pub fn first_home(d: &Value) -> &'static str { if home_nets(d).iter().any(|n| n.0 == "home") { "home" } else { "" } }

/// The four figures over the page.
#[derive(Clone, Debug, PartialEq)]
pub struct Sums { pub up: usize, pub nodes: usize, pub used: usize, pub keys: usize, pub today: String, pub waiting: usize }
pub fn sums(d: &Value) -> Sums {
    let (nodes, keys) = (arr(d, "nodes"), arr(d, "keys"));
    Sums {
        up: nodes.iter().filter(|x| t(x, "up") && !t(x, "paused") && !off(x)).count(), nodes: nodes.len(),
        used: keys.iter().filter(|k| !t(k, "refusal")).count(), keys: keys.len(),
        today: hp::bytes(&json!(keys.iter().map(|k| n(&k["usage"], "bytes")).sum::<f64>())), waiting: pending(d).len(),
    }
}

/// A node's mobile data and its cap.
#[derive(Clone, Debug, PartialEq)]
pub struct Mobile { pub share: f32, pub used: String, pub cap: String, pub over: bool }
#[derive(Clone, Debug, PartialEq)]
pub struct Node { pub id: String, pub name: String, pub net: String, pub dot: &'static str, pub ip: String, pub sub: String, pub today: String, pub on: bool, pub mobile: Option<Mobile> }

pub fn node(x: &Value, now: i64) -> Node {
    let (i, st) = (&x["info"], hp::node_state(&chrono::Local, x, now));
    let plat = some(s(i, "platform")).or_else(|| some(s(x, "platform")));
    let mut bits = vec![st.word, format!("{}{}", if s(x, "kind") == "crundi-app" { "Crundi app" } else { "Standalone node" }, plat.map(|p| format!(", {p}")).unwrap_or_default())];
    if t(x, "up") {
        bits.extend(some(s(i, "network")));
        if t(x, "connectedAt") { bits.push(format!("up since {}", stamp(&x["connectedAt"], now))); }
        bits.push(format!("{} open", n(x, "streams")));
    }
    bits.push(hp::plural(n(x, "slots"), "slot", None));
    let mobile = t(i, "mobileCapMb").then(|| {
        let (used, cap) = (n(i, "mobileBytesToday"), n(i, "mobileCapMb") * 1_048_576.);
        Mobile { share: (used / cap).clamp(0., 1.) as f32, used: hp::bytes(&json!(used)), cap: hp::bytes(&json!(cap)), over: hp::over_cap(x) }
    });
    Node { id: s(x, "id"), name: s(x, "name"), net: s(x, "network"), dot: st.dot.key(), ip: s(i, "publicIp"), sub: bits.join(" · "), today: hp::bytes(&x["usage"]["bytes"]), on: !off(x), mobile }
}

/// A network's card.
#[derive(Clone, Debug, PartialEq)]
pub struct Net { pub id: String, pub name: String, pub dot: &'static str, pub word: String, /** The bridge's switch. */ pub on: Option<bool>, pub body: String, pub bad: String, pub nodes: Vec<Node> }

pub fn nets(d: &Value, now: i64) -> Vec<Net> {
    arr(d, "networks").into_iter().map(|x| {
        let id = s(x, "id");
        let mut c = Net { name: s(x, "name"), dot: "ok", word: String::new(), on: None, body: String::new(), bad: String::new(), nodes: vec![], id };
        match c.id.as_str() {
            "server" => { c.word = "always up".into(); c.body = "This server\u{2019}s own connection. The default for every key.".into(); }
            "pool" => {
                let p = &x["pool"];
                (c.dot, c.word) = if off(x) { ("idle", "bridge off".into()) } else if t(p, "up") { ("ok", format!("{} up", hp::plural(n(p, "liveCount"), "node", None))) } else { ("warn", "down".into()) };
                c.on = Some(!off(x));
                let up: Vec<String> = arr(p, "nodes").into_iter().filter_map(|y| some(s(y, "name")).or_else(|| some(s(y, "id")))).collect();
                c.body = format!("The standalone homepool (homepool-relay) as it runs today. A key on this network keeps the same slots, so the same identities keep the same home lines.{}", if up.is_empty() { String::new() } else { format!(" Up: {}.", up.join(", ")) });
                c.bad = some(s(p, "error")).map(|e| hp::pool_why(&e)).unwrap_or_default();
            }
            _ => {
                let live = n(x, "live");
                (c.dot, c.word) = (if live > 0. { "ok" } else { "idle" }, format!("{live} up"));
                c.nodes = arr(d, "nodes").into_iter().filter(|y| s(y, "network") == c.id).map(|y| node(y, now)).collect();
                if c.nodes.is_empty() { c.body = "No node in this network yet. Add one, or move one here.".into(); }
            }
        }
        c
    }).collect()
}
/// The nodes that are in no network there is.
pub fn loose(d: &Value, now: i64) -> Vec<Node> { arr(d, "nodes").into_iter().filter(|x| one(d, "networks", &s(x, "network")).is_none()).map(|x| node(x, now)).collect() }

/// A key's row.
#[derive(Clone, Debug, PartialEq)]
pub struct Key { pub id: String, pub name: String, pub exit: State, pub who: String, pub sub: String, pub today: String, pub used: String, pub on: bool }
pub fn key(d: &Value, k: &Value, proj: &dyn Fn(&str) -> String, now: i64) -> Key {
    let (exit, u) = (hp::exit_of(k), &k["usage"]);
    let through = some(nets_of(d, k)).unwrap_or_else(|| "no network".into());
    let end = if t(k, "expiresAt") { format!("{} {}", if n(k, "expiresAt") <= now as f64 { "expired" } else { "expires" }, stamp(&k["expiresAt"], now)) } else { "no expiry".into() };
    Key {
        id: s(k, "id"), name: name_of(k), who: hp::who_line(k, proj), sub: format!("Through {through} · {} · {} · {end}", exit.word, hp::plural(n(k, "slots"), "slot", None)),
        today: hp::bytes(&u["bytes"]), used: if t(u, "lastUsedAt") { format!("used {}", stamp(&u["lastUsedAt"], now)) } else { "never used".into() }, on: !off(k), exit,
    }
}
/// A thing's name; its id where it has none.
pub fn name_of(x: &Value) -> String { some(s(x, "name")).unwrap_or_else(|| s(x, "id")) }

/// A request's title ("Chat “prices”"), and where it is from and through what.
pub fn kind_word(k: &str) -> String { match k { "chat" => "Chat", "project" => "Project", "software" => "Software", "browser" => "PC browser", x => x }.into() }
pub fn asked_title(r: &Value) -> String { format!("{}{}", kind_word(&s(r, "kind")), some(s(r, "name")).map(|n| format!(" \u{201c}{n}\u{201d}")).unwrap_or_default()) }
pub fn asked_from(r: &Value, proj: &dyn Fn(&str) -> String, now: i64) -> String {
    format!("From {}{}, at {}", hp::chat_name(r, false), some(s(r, "project")).map(|p| format!(" in {}", proj(&p))).unwrap_or_default(), stamp(&r["createdAt"], now))
}

/// An answered request in Activity: its dot, title, line and answer.
pub fn answered(d: &Value, proj: &dyn Fn(&str) -> String, now: i64) -> Vec<(String, &'static str, String, String, &'static str)> {
    arr(d, "requests").into_iter().filter(|r| s(r, "status") != "pending").map(|r| {
        let yes = s(r, "status") == "approved";
        (s(r, "id"), if yes { Dot::Ok } else { Dot::Idle }.key(), asked_title(r), format!("{}{}", asked_from(r, proj, now), hp::answered_where(&chrono::Local, r, now)), if yes { "Approved" } else { "Refused" })
    }).collect()
}
/// The changes, one line each, and whether it is a refused login.
pub fn changes(d: &Value, proj: &dyn Fn(&str) -> String, now: i64) -> Vec<(String, bool)> {
    let (node, key, net) = (|i: &str| hp::named(&d["nodes"], i), |i: &str| hp::named(&d["keys"], i), |i: &str| net_name(d, i));
    arr(d, "log").into_iter().map(|e| (format!("{}  {}", stamp(&e["at"], now), hp::log_words(e, &node, &key, &net, proj)), s(e, "what") == "refused-login")).collect()
}

/// What this PC's node is to the server that is signed in to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pc { /** It runs that server. */ Server, NotShared, /** Shared with this server. */ Here, /** With another one. */ Elsewhere }
pub fn pc_is(p: &Value, base: &str, local: bool) -> Pc {
    let same = |a: &str| a.trim_end_matches('/').to_lowercase();
    if t(p, "configured") && !s(p, "server").is_empty() && same(&s(p, "server")) != same(base) { return Pc::Elsewhere; }
    if local { Pc::Server } else if t(p, "configured") { Pc::Here } else { Pc::NotShared }
}
/// Its dot and word.
pub fn pc_state(p: &Value) -> (&'static str, &'static str) {
    match s(p, "state").as_str() { "connected" => ("ok", "Connected"), "connecting" => ("warn", "Connecting"), "refused" => ("bad", "The server refused this node key"), _ => ("idle", "Stopped") }
}
pub fn pc_on(p: &Value) -> bool { t(p, "enabled") && s(p, "state") != "refused" }
/// Its line. `net`: the name of a network of this server.
pub fn pc_line(p: &Value, net: &dyn Fn(&str) -> String, now: i64) -> String {
    let (me, v) = (&p["node"], &p["serverView"]);
    let mut bits = vec![pc_state(p).1.to_string()];
    if me.is_object() { bits.push(format!("node {} in {}", s(me, "name"), some(s(me, "networkName")).unwrap_or_else(|| net(&s(me, "network"))))); }
    if t(p, "connectedAt") { bits.push(format!("up since {}", stamp(&p["connectedAt"], now))); }
    bits.push(format!("{} open now", n(p, "streams")));
    bits.push(format!("{} since start", hp::bytes(&json!(n(p, "bytesUp") + n(p, "bytesDown")))));
    if !v["slots"].is_null() { bits.push(format!("{} carried", hp::plural(n(v, "slots"), "slot", None))); }
    if !v["bytesToday"].is_null() { bits.push(format!("{} and {} today", hp::bytes(&v["bytesToday"]), hp::plural(n(v, "connsToday"), "connection", None))); }
    if !arr(v, "keys").is_empty() { bits.push(format!("used by {}", strs(v, "keys").join(", "))); }
    bits.join(" · ")
}
/// "harbour.example.com" of a server's address.
pub fn host_of(url: &str) -> String { url.split("://").last().unwrap_or("").trim_end_matches('/').to_string() }

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn page() -> Value {
        json!({
            "networks": [{ "id": "server", "name": "Server" }, { "id": "pool", "name": "Standalone homepool", "enabled": true, "pool": { "up": false, "error": "connect ECONNREFUSED 127.0.0.1:1099" } }, { "id": "home", "name": "Home", "live": 1 }, { "id": "ines", "name": "Ines" }],
            "nodes": [
                { "id": "n1", "name": "Phone", "network": "home", "slots": 4, "up": true, "streams": 3, "kind": "crundi-app", "usage": { "bytes": 540 * 1048576 }, "info": { "platform": "Android 16", "network": "mobile", "publicIp": "203.0.113.7", "mobileCapMb": 500, "mobileBytesToday": 540 * 1048576 } },
                { "id": "n2", "name": "Box", "network": "gone", "slots": 1, "enabled": false, "up": true },
            ],
            "keys": [
                { "id": "k1", "name": "tide-reader", "kind": "software", "networks": ["home", "server"], "slots": 8, "status": { "egressAvailable": true, "fallbackInUse": true }, "usage": { "bytes": 1024 } },
                { "id": "k2", "kind": "chat", "chatTitle": "Read the notices", "project": "demo", "refusal": "over its cap", "expiresAt": 1000 },
            ],
            "requests": [{ "id": "r1", "kind": "chat", "name": "prices", "status": "pending", "chatTitle": "Compare", "networks": ["home"] }, { "id": "r2", "kind": "project", "project": "demo", "status": "refused", "decidedBy": "chat" }],
            "log": [{ "what": "node-moved", "node": "n1", "to": "home", "at": 1000 }, { "what": "refused-login", "user": "x", "at": 1000 }],
        })
    }
    fn proj(a: &str) -> String { if a == "demo" { "Demo app".into() } else { a.into() } }

    #[::core::prelude::v1::test]
    fn the_page_in_words() {
        let (d, now) = (page(), now_ms());
        assert_eq!(sums(&d), Sums { up: 1, nodes: 2, used: 1, keys: 2, today: "1 KB".into(), waiting: 1 });
        let c = nets(&d, now);
        assert_eq!((c[0].word.as_str(), c[0].on), ("always up", None));
        assert_eq!((c[1].word.as_str(), c[1].dot, c[1].on), ("down", "warn", Some(true)));
        assert!(c[1].bad.starts_with("It does not answer"), "never ECONNREFUSED: {}", c[1].bad);
        let phone = &c[2].nodes[0];
        assert_eq!(phone.sub, "Connected · Crundi app, Android 16 · mobile · 3 open · 4 slots");
        assert_eq!(phone.mobile, Some(Mobile { share: 1., used: "540 MB".into(), cap: "500 MB".into(), over: true }));
        assert_eq!(c[3].body, "No node in this network yet. Add one, or move one here.");
        let l = loose(&d, now);
        assert_eq!((l[0].name.as_str(), l[0].on, l[0].dot), ("Box", false, "idle"), "its network is gone");
        let (a, b) = (key(&d, &d["keys"][0], &proj, now), key(&d, &d["keys"][1], &proj, now));
        assert_eq!((a.who.as_str(), a.sub.as_str(), a.used.as_str()), ("Software, own login", "Through Home, Server · using the server · 8 slots · no expiry", "never used"));
        assert_eq!((b.name.as_str(), b.who.as_str(), b.exit.word.as_str()), ("k2", "Chat: \u{201c}Read the notices\u{201d} in Demo app", "none, over its cap"));
        assert!(b.sub.contains("expired 1 Jan 1970"), "{}", b.sub);
        assert_eq!(asked_title(&d["requests"][0]), "Chat \u{201c}prices\u{201d}");
        let r = answered(&d, &proj, now);
        assert_eq!((r[0].2.as_str(), r[0].4), ("Project", "Refused"));
        assert!(r[0].3.ends_with(". Refused in the chat"), "{}", r[0].3);
        let l = changes(&d, &proj, now);
        assert!(l[0].0.ends_with("  Phone moved to Home") && !l[0].1);
        assert!(l[1].1, "a refused login stands out");
    }

    // HP1
    #[::core::prelude::v1::test]
    fn it_opens_on_what_waits() {
        assert_eq!((Tab::settle(None, 2, 1), Tab::settle(None, 0, 1)), (Tab::Requests, Tab::Networks));
        assert_eq!((Tab::settle(Some(Tab::Requests), 0, 1), Tab::settle(Some(Tab::Requests), 0, 0)), (Tab::Access, Tab::Networks));
        assert_eq!(Tab::settle(Some(Tab::Activity), 3, 1), Tab::Activity, "it is not taken from where the person is");
        assert_eq!((Tab::shown(0).len(), Tab::shown(1)[0]), (3, Tab::Requests));
    }

    // HP4
    #[::core::prelude::v1::test]
    fn this_pc_and_which_server_it_is_shared_with() {
        let p = json!({ "configured": true, "enabled": true, "server": "https://harbour.example.com/", "state": "connected", "streams": 2, "bytesUp": 1024, "bytesDown": 1024,
            "node": { "name": "Desk PC", "network": "home" }, "serverView": { "slots": 1, "bytesToday": 2048, "connsToday": 1, "keys": ["tide-reader"] } });
        assert_eq!(pc_is(&p, "https://Harbour.example.com", false), Pc::Here);
        assert_eq!(pc_is(&p, "https://quay.example.com", false), Pc::Elsewhere);
        assert_eq!(pc_is(&p, "http://localhost:3000", true), Pc::Elsewhere);
        assert_eq!((pc_is(&json!({ "configured": false }), "http://localhost:3000", true), pc_is(&json!({}), "https://a", false)), (Pc::Server, Pc::NotShared));
        assert_eq!(pc_line(&p, &|i| format!("<{i}>"), 0), "Connected · node Desk PC in <home> · 2 open now · 2 KB since start · 1 slot carried · 2 KB and 1 connection today · used by tide-reader");
        assert!(pc_on(&p) && !pc_on(&json!({ "enabled": true, "state": "refused" })));
        assert_eq!(host_of("https://harbour.example.com/"), "harbour.example.com");
    }

    #[::core::prelude::v1::test]
    fn times_and_qr() {
        let ms = parse_local("2026-11-15 10:30").unwrap();
        assert_eq!(show_local(ms), "2026-11-15T10:30");
        assert_eq!(parse_local("2026-11-15T10:30"), Some(ms));
        assert_eq!(parse_local(""), None);
        assert_eq!(parse_local("soon"), None);
        let svg = r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 29 29" shape-rendering="crispEdges"><rect width="29" height="29" fill="#fff"/><path d="M4 4h7v1h-7zM12 5h1v1h-1z" fill="#000"/></svg>"##;
        assert_eq!(qr_runs(svg), Some((vec![(4.0, 4.0, 7.0), (12.0, 5.0, 1.0)], 29.0)));
        assert_eq!(qr_runs(""), None);
    }

    #[::core::prelude::v1::test]
    fn typed() {
        let t = |e: &str, c: &str, s: &str| Typed { expires: e.into(), cap: c.into(), slots: s.into(), name: "bot".into() };
        let now = parse_local("2026-12-24 12:00").unwrap();
        let read = |x: &Typed, was: Option<&Typed>| read_typed(x, was, now, true);
        let all = read(&t("", "", "8"), None).unwrap();
        assert_eq!((&all["expiresAt"], &all["dailyCapMb"], &all["slots"]), (&Value::Null, &json!(0.0), &json!(8.0)));
        let was = t("2030-01-01 10:00", "100", "8");
        assert!(read(&was, Some(&was)).unwrap().is_empty());
        assert_eq!(read(&t("2030-01-01 10:00", "200", "8"), Some(&was)).unwrap().len(), 1);
        for bad in ["100MB", "1,000", "NaN", "inf"] { assert_eq!(read(&t("", bad, "8"), None).unwrap_err().cap, "Enter a number", "{bad}"); }
        let e = read(&t("2030-13-01 10:00", "1", "many"), None).unwrap_err();
        assert!(!e.expires.is_empty() && e.cap.is_empty() && e.slots == "Enter a number");
    }

    // A4: an empty Slots box is 8, as the web's.
    #[::core::prelude::v1::test]
    fn empty_slots_are_eight() {
        let x = Typed { slots: " ".into(), name: "bot".into(), ..Default::default() };
        assert_eq!(read_typed(&x, None, 0.0, true).unwrap()["slots"], json!(8.0));
    }

    // A5: the web's checks and words.
    #[::core::prelude::v1::test]
    fn what_the_web_refuses_is_refused() {
        let now = parse_local("2026-12-24 12:00").unwrap();
        let t = |e: &str, c: &str, s: &str, n: &str| Typed { expires: e.into(), cap: c.into(), slots: s.into(), name: n.into() };
        let err = |x: &Typed, was: Option<&Typed>, sw: bool| read_typed(x, was, now, sw).unwrap_err();
        assert_eq!(err(&t("2026-12-24 11:59", "", "", "bot"), None, true).expires, "Pick a time still to come, or Never");
        assert_eq!(err(&t("", "", "33", "bot"), None, true).slots, "From 0 to 32");
        assert_eq!(err(&t("", "", "-1", "bot"), None, true).slots, "From 0 to 32");
        assert_eq!(err(&t("", "", "2.5", "bot"), None, true).slots, "Enter a whole number");
        assert_eq!(err(&t("", "0.5", "", "bot"), None, true).cap, "Enter a whole number");
        assert_eq!(err(&t("", "-5", "", "bot"), None, true).cap, "At least 0");
        assert_eq!(err(&t("", "", "", " "), None, true).name, "Give it a name: the software it is for");
        assert!(read_typed(&t("", "", "", ""), None, now, false).is_ok(), "not software (or a request): no name needed");
        // What a key opened with passes as it is: an expiry gone by, half a MB.
        let was = t("2026-01-01 10:00", "0.5", "8", "old");
        assert!(read_typed(&was, Some(&was), now, true).unwrap().is_empty());
        assert_eq!(read_typed(&t("2026-12-24 12:01", "", "32", "bot"), None, now, true).unwrap()["slots"], json!(32.0));
    }

    // B13: a time in the hour the clocks skip is the hour after it.
    #[::core::prelude::v1::test]
    fn a_skipped_hour_is_the_next() {
        use chrono::Timelike;
        let zone = |n: &chrono::NaiveDateTime| if n.hour() == 2 { None } else { Some(n.and_utc().timestamp_millis() as f64) };
        let after = local_ms("2027-03-28 03:30", zone).unwrap();
        assert_eq!(local_ms("2027-03-28 02:30", zone), Some(after));
        assert_eq!(local_ms("2027-03-28 2:30x", zone), None);
    }
}
