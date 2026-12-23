//! Ports the Homepool tab's words (app/vendor/crundi-homepool.js, "The pure parts": bytes, stamp, localValue, plural,
//! exitOf, nodeState, poolWhy, overCap, logWords, answeredWhere, chatName and plainOf; and the tab's netName, named,
//! whoOf and whoLine; redesign-7c.md 3.8), held by scripts/fixtures/homepool-words.json, made from the web's own
//! functions by native-v2/tools/fixtures/gen-homepool-words.mjs. `homepool.rs` is the chat's request card (another
//! file, crundi-chat-homepool.js) and shares no rule with these. What a value does not say is left out or said in
//! words ("A node connected", "a chat"), never "undefined" or a gap; a thing with no name goes by its id.
//!
//! Where the web writes markup (chatName, whoOf, whoLine) this gives the text: the web only escapes it, there is no
//! bold or mono part in it (the tab's mono figures are its drawing's, around bytes). Values stay JSON as the server
//! sends them, read as JavaScript reads them (sched_words' js_num, js_str, js_truthy). `now` and the zone are arguments.

use chrono::{Datelike, TimeZone, Timelike};
use serde_json::Value;

use crate::nw_format::js_number;
use crate::sched_words::{js_num, js_str, js_truthy};

/// A state's dot: a tone by name, the theme gives its colour.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dot {
    Ok,
    Warn,
    Bad,
    Idle,
}

impl Dot {
    /// The web's name for it ("ok", "warn", "bad", "idle").
    pub fn key(self) -> &'static str {
        match self {
            Dot::Ok => "ok",
            Dot::Warn => "warn",
            Dot::Bad => "bad",
            Dot::Idle => "idle",
        }
    }
}

/// A dot and its word, never the dot alone.
#[derive(Clone, Debug, PartialEq)]
pub struct State {
    pub dot: Dot,
    pub word: String,
}

fn state(dot: Dot, word: impl Into<String>) -> State {
    State { dot, word: word.into() }
}

/// 412 B, 3.1 KB, 820 MB, 14.2 GB: one decimal under 100, whole from 100; TB is the largest. Not a number is 0 B.
pub fn bytes(b: &Value) -> String {
    let b = js_num(b);
    let b = if b.is_nan() { 0.0 } else { b };
    if b < 1024.0 {
        return format!("{} B", crate::pace::round_half_up(b).max(0));
    }
    let (units, mut v, mut i) = (["KB", "MB", "GB", "TB"], b / 1024.0, 0);
    while v >= 1024.0 && i < units.len() - 1 {
        v /= 1024.0;
        i += 1;
    }
    let n = if v < 100.0 {
        let f = crate::gauge::to_fixed(crate::pace::round_half_up(v * 10.0) as f64 / 10.0, 1);
        f.strip_suffix(".0").map(String::from).unwrap_or(f)
    } else {
        js_number(crate::pace::round_half_up(v) as f64)
    };
    format!("{n} {}", units[i])
}

/// A time (ms or ISO) as the web's Date reads it, local; None for one that is not a time ("Invalid Date").
fn date<Tz: TimeZone>(tz: &Tz, t: &Value) -> Option<chrono::DateTime<Tz>> {
    crate::pace::to_ms(t).and_then(|ms| tz.timestamp_millis_opt(ms).earliest())
}

fn two(n: u32) -> String {
    format!("{n:02}")
}

/// A clock time that stays true: "14:05" today, else "24 Dec, 14:05" ("24 Dec 2025, 14:05" another year), as
/// `day::date_text`; "" for none (0, "", null) and for what is not a time.
pub fn stamp<Tz: TimeZone>(tz: &Tz, t: &Value, now: i64) -> String {
    if !js_truthy(Some(t)) {
        return String::new();
    }
    crate::pace::to_ms(t).map(|at| crate::day::date_text(tz, at, now, crate::day::DateOpts::default())).unwrap_or_default()
}

/// For the date picker: a time as local "YYYY-MM-DDTHH:MM"; "" for none and for what is not a time.
pub fn local_value<Tz: TimeZone>(tz: &Tz, ms: &Value) -> String {
    if !js_truthy(Some(ms)) {
        return String::new();
    }
    match date(tz, ms) {
        Some(d) => format!("{}-{}-{}T{}:{}", d.year(), two(d.month()), two(d.day()), two(d.hour()), two(d.minute())),
        None => String::new(),
    }
}

/// "1 slot", "3 slots", "2 children" (`many` when the plural is not one + "s").
pub fn plural(n: f64, one: &str, many: Option<&str>) -> String {
    let word = if n == 1.0 { one.to_string() } else { many.filter(|m| !m.is_empty()).map_or_else(|| format!("{one}s"), String::from) };
    format!("{} {word}", js_number(n))
}

/// A key's exit now: "off", "none, <why>" (refused), "using the server", "up", or "none" (with the status's why).
pub fn exit_of(k: &Value) -> State {
    let st = k.get("status").unwrap_or(&Value::Null);
    if k.get("enabled") == Some(&Value::Bool(false)) {
        state(Dot::Idle, "off")
    } else if js_truthy(k.get("refusal")) {
        state(Dot::Bad, format!("none, {}", js_str(k.get("refusal"))))
    } else if js_truthy(st.get("fallbackInUse")) {
        state(Dot::Warn, "using the server")
    } else if js_truthy(st.get("egressAvailable")) {
        state(Dot::Ok, "up")
    } else if js_truthy(st.get("refusal")) {
        state(Dot::Bad, format!("none, {}", js_str(st.get("refusal"))))
    } else {
        state(Dot::Bad, "none")
    }
}

/// A node's state: "Switched off", "Paused" (": <why>"), "Connected", "Offline, last seen <stamp>", "Never connected".
pub fn node_state<Tz: TimeZone>(tz: &Tz, n: &Value, now: i64) -> State {
    let i = n.get("info").unwrap_or(&Value::Null);
    let up = js_truthy(n.get("up"));
    if n.get("enabled") == Some(&Value::Bool(false)) {
        state(Dot::Idle, "Switched off")
    } else if up && js_truthy(n.get("paused")) {
        let why = if js_truthy(i.get("pauseReason")) { format!(": {}", js_str(i.get("pauseReason"))) } else { String::new() };
        state(Dot::Warn, format!("Paused{why}"))
    } else if up {
        state(Dot::Ok, "Connected")
    } else if js_truthy(n.get("lastSeenAt")) {
        state(Dot::Idle, format!("Offline, last seen {}", stamp(tz, &n["lastSeenAt"], now)))
    } else {
        state(Dot::Idle, "Never connected")
    }
}

/// Where "ECONNREFUSED <where>" says nothing listens (the first such with a where after it).
fn refused_at(e: &str) -> Option<&str> {
    e.match_indices("ECONNREFUSED").find_map(|(i, m)| {
        let rest = &e[i + m.len()..];
        let after = rest.trim_start();
        let end = after.find(char::is_whitespace).unwrap_or(after.len());
        (after.len() < rest.len() && end > 0).then(|| &after[..end])
    })
}

/// The standalone bridge's error in words ("connect ECONNREFUSED 127.0.0.1:1099" is not for people); one it does
/// not know as it is. `e` "" for none.
pub fn pool_why(e: &str) -> String {
    let low = e.to_ascii_lowercase();
    if let Some(at) = refused_at(e) {
        format!("It does not answer: nothing listens on {at}. Start homepool-relay there, or switch the bridge off.")
    } else if ["etimedout", "timeout", "timedout", "time out", "timed out"].iter().any(|w| low.contains(w)) {
        "It did not answer in time.".into()
    } else if e.contains("ENOTFOUND") || e.contains("EAI_AGAIN") {
        "Its address could not be found.".into()
    } else if low.contains("econnreset") || low.contains("socket hang up") {
        "It closed the connection.".into()
    } else {
        e.into()
    }
}

/// A node's mobile data is at or over its daily cap (info.mobileCapMb, MB; none: never).
pub fn over_cap(n: &Value) -> bool {
    let i = n.get("info").unwrap_or(&Value::Null);
    let used = i.get("mobileBytesToday").map_or(0.0, js_num);
    js_truthy(i.get("mobileCapMb")) && (if used.is_nan() { 0.0 } else { used }) >= js_num(&i["mobileCapMb"]) * 1_048_576.0
}

/// An id as the lookups are given it: its text, "" when there is none.
fn id_of(v: Option<&Value>) -> String {
    if js_truthy(v) { js_str(v) } else { String::new() }
}

/// One line of the change log in words: "Node Living room PC added to Home Wi-Fi", "Access scraper revoked". The
/// lookups name a node, a key and a network by id ([`named`], [`net_name`]) and a project by its alias
/// ([`proj_name`]); what is gone is named by its id, and what the entry does not say is left out ("A node connected",
/// "Network removed"). A kind it does not know is its own words with its details: "Pool bridge up (port 1099, host
/// relay)".
pub fn log_words(e: &Value, node: &dyn Fn(&str) -> String, key: &dyn Fn(&str) -> String, net: &dyn Fn(&str) -> String, proj: &dyn Fn(&str) -> String) -> String {
    // A field's text through its lookup, with what comes before it; "" when the entry has none.
    let named = |f: &str, before: &str, look: &dyn Fn(&str) -> String| if js_truthy(e.get(f)) { format!("{before}{}", look(&js_str(e.get(f)))) } else { String::new() };
    let given = |f: &str, before: &str| named(f, before, &|s| s.to_string());
    let or = |s: String, other: &str| if s.is_empty() { other.to_string() } else { s };
    let n = or(named("node", "", node), "A node");
    let nd = if js_truthy(e.get("node")) { format!("Node {n}") } else { "A node".into() };
    let k = format!("Access{}", named("key", " ", key));
    let nw = format!("Network{}", named("network", " ", net));
    match e.get("what").and_then(Value::as_str).unwrap_or("") {
        "network-added" => format!("{nw} added"),
        "network-renamed" => format!("{nw} renamed"),
        "network-removed" => format!("Network{} removed", given("network", " ")),
        "node-added" => format!("{nd} added{}", named("network", " to ", net)),
        "node-up" => format!("{n} connected"),
        "node-down" => format!("{n} disconnected"),
        "node-moved" => format!("{n} moved{} to {}", named("from", " from ", net), if js_truthy(e.get("to")) { named("to", "", net) } else { "no network".into() }),
        "node-enabled" => format!("{n} switched on"),
        "node-disabled" => format!("{n} switched off"),
        "node-key-reissued" => format!("{n} given a new key"),
        "node-removed" => format!("{nd} removed"),
        "key-added" => {
            let through: Vec<String> = e.get("networks").and_then(Value::as_array).into_iter().flatten().map(|x| net(&id_of(Some(x)))).collect();
            let through = if through.is_empty() { String::new() } else { format!(" through {}", through.join(", ")) };
            format!("{k} granted{}{through}", given("by", " by "))
        }
        "key-changed" => format!("{k} changed"),
        "key-reissued" => format!("{k} given a new secret"),
        "key-revoked" => format!("{k} revoked"),
        "browser-revoked" => "Access to the PC browser taken back".into(),
        "request" => format!("A chat{} asked for {} access", named("project", " in ", proj), or(given("kind", ""), "chat")),
        "request-approved" => format!("Request approved{}", named("key", ": ", key)),
        "request-refused" => "Request refused".into(),
        "settings-changed" => "Settings changed".into(),
        "refused-login" => format!("Refused a proxy login{}{}", given("user", " as "), given("from", " from ")),
        _ => {
            let w = or(given("what", ""), "an event").replace('-', " ");
            let mut c = w.chars();
            let head: String = c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default();
            let says = |v: &Value| match v {
                Value::Null | Value::Object(_) => None,
                Value::String(s) if s.is_empty() => None,
                Value::Array(a) => Some(a.iter().map(|x| text(Some(x))).collect::<Vec<_>>().join(", ")),
                _ => Some(js_str(Some(v))),
            };
            let more: Vec<String> = e.as_object().into_iter().flatten().filter(|(f, _)| *f != "at" && *f != "what").filter_map(|(f, v)| Some(format!("{f} {}", says(v)?))).collect();
            if more.is_empty() { head } else { format!("{head} ({})", more.join(", ")) }
        }
    }
}

/// Where and when a request was answered, after its line: ". Approved in the chat, 14:05", ". Refused here";
/// "" when neither is known (a request answered before the server kept them).
pub fn answered_where<Tz: TimeZone>(tz: &Tz, r: &Value, now: i64) -> String {
    let place = match js_str(r.get("decidedBy")).as_str() {
        "chat" => "in the chat",
        "settings" => "here",
        "approvals" => "in Things waiting on you",
        _ => "",
    };
    let at = r.get("decidedAt").filter(|t| js_truthy(Some(*t)));
    if place.is_empty() && at.is_none() {
        return String::new();
    }
    format!(
        ". {}{}{}",
        if r.get("status").and_then(Value::as_str) == Some("approved") { "Approved" } else { "Refused" },
        if place.is_empty() { String::new() } else { format!(" {place}") },
        at.map(|t| format!(", {}", stamp(tz, t, now))).unwrap_or_default()
    )
}

/// A chat by its title ("the chat “Read the posts”", bare: "“Read the posts”"), or by its id's first 8 ("chat 1a2b3c4d"),
/// or "a chat".
pub fn chat_name(x: &Value, bare: bool) -> String {
    if js_truthy(x.get("chatTitle")) {
        format!("{}\u{201c}{}\u{201d}", if bare { "" } else { "the chat " }, js_str(x.get("chatTitle")))
    } else if js_truthy(x.get("chatId")) {
        format!("chat {}", js_str(x.get("chatId")).chars().take(8).collect::<String>())
    } else {
        "a chat".into()
    }
}

/// Markup as text: every tag dropped, then &amp; &lt; &gt; &quot; &#39; read in that order (so "&amp;lt;" is "<").
pub fn plain_of(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut rest = html;
    while let Some(lt) = rest.find('<') {
        match rest[lt..].find('>') {
            Some(gt) => {
                out.push_str(&rest[..lt]);
                rest = &rest[lt + gt + 1..];
            }
            None => break,
        }
    }
    out.push_str(rest);
    out.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'")
}

/// The name of the first of a list whose `field` is `id`; `id` itself when none is there or it has no name.
fn name_by(list: &Value, field: &str, id: &str) -> String {
    let x = list.as_array().into_iter().flatten().find(|x| x.get(field).and_then(Value::as_str) == Some(id));
    let name = x.and_then(|x| x.get("name"));
    if js_truthy(name) { js_str(name) } else { id.into() }
}

/// An entry of a list ([{ id, name }]) by its id: its name, else the id itself.
pub fn named(list: &Value, id: &str) -> String {
    name_by(list, "id", id)
}

/// A project of `projects` ([{ alias, name }]) by its alias: its name, else the alias itself (projName).
pub fn proj_name(projects: &Value, alias: &str) -> String {
    name_by(projects, "alias", alias)
}

/// A network by its id in `networks`: "No network" for "", else as `named`.
pub fn net_name(networks: &Value, id: &str) -> String {
    if id.is_empty() { "No network".into() } else { named(networks, id) }
}

/// `esc(v)`'s text: null and missing are "".
fn text(v: Option<&Value>) -> String {
    v.filter(|x| !x.is_null()).map(|x| js_str(Some(x))).unwrap_or_default()
}

/// Who a key is for: "“Read the posts” in atlas", "every chat of atlas", "the PC browser", "a port block",
/// "its own login". `proj` names a project by its alias ([`proj_name`]).
pub fn who_of(k: &Value, proj: &dyn Fn(&str) -> String) -> String {
    let project = js_truthy(k.get("project")).then(|| proj(&js_str(k.get("project"))));
    match k.get("kind").and_then(Value::as_str) {
        Some("chat") => format!("{}{}", chat_name(k, true), project.map(|p| format!(" in {p}")).unwrap_or_default()),
        Some("project") => format!("every chat of {}", project.unwrap_or_else(|| "a project".into())),
        Some("browser") => "the PC browser".into(),
        _ if js_truthy(k.get("portBlock")) => "a port block".into(),
        _ => "its own login".into(),
    }
}

/// Who a key is for, in one line: "Chat: “Read the posts” in atlas", "Project: every chat of atlas",
/// "Software, own login", "The PC browser"; a kind it does not know by its own name, none "Access".
pub fn who_line(k: &Value, proj: &dyn Fn(&str) -> String) -> String {
    match k.get("kind").and_then(Value::as_str) {
        Some("software") => return (if js_truthy(k.get("portBlock")) { "Software, port block" } else { "Software, own login" }).into(),
        Some("browser") => return "The PC browser".into(),
        _ => {}
    }
    let kind = id_of(k.get("kind"));
    let word = match kind.as_str() {
        "chat" => "Chat",
        "project" => "Project",
        "" => "Access",
        other => other,
    };
    format!("{word}: {}", who_of(k, proj))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::fixtures::{json, local, zones};
    use serde_json::json;

    /// The fixture's times in an input: { "$local": t } as ms, { "$iso": t } as ISO in UTC, t local in `tz`.
    fn localise<Tz: TimeZone>(v: &Value, tz: &Tz) -> Value {
        match v {
            Value::Object(m) if m.contains_key("$local") => json!(local(tz, m["$local"].as_str().unwrap())),
            Value::Object(m) if m.contains_key("$iso") => {
                let ms = local(tz, m["$iso"].as_str().unwrap());
                json!(chrono::DateTime::from_timestamp_millis(ms).unwrap().to_rfc3339_opts(chrono::SecondsFormat::Millis, true))
            }
            Value::Object(m) => Value::Object(m.iter().map(|(k, x)| (k.clone(), localise(x, tz))).collect()),
            Value::Array(a) => Value::Array(a.iter().map(|x| localise(x, tz)).collect()),
            _ => v.clone(),
        }
    }

    /// The web's esc: what it writes for a text in markup.
    fn esc(s: &str) -> String {
        s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
    }

    fn st(s: State) -> Value {
        json!({ "dot": s.dot.key(), "word": s.word })
    }

    #[test]
    fn homepool_words_fixture() {
        let f = json("homepool-words.json");
        let d = &f["data"];
        let node = |id: &str| named(&d["nodes"], id);
        let key = |id: &str| named(&d["keys"], id);
        let net = |id: &str| net_name(&d["networks"], id);
        // The fixture's page knows no projects: each by its alias.
        let proj = |alias: &str| proj_name(&Value::Null, alias);
        let cases = f["cases"].as_array().unwrap();
        let mut wrong = Vec::new();
        let mut runs = 0;
        for tz in zones() {
            let now = local(&tz, f["now"].as_str().unwrap());
            for c in cases {
                let i = localise(&c["input"], &tz);
                let got = match c["fn"].as_str().unwrap() {
                    "bytes" => json!(bytes(&i["b"])),
                    "stamp" => json!(stamp(&tz, &i["t"], now)),
                    "localValue" => json!(local_value(&tz, &i["ms"])),
                    "plural" => json!(plural(i["n"].as_f64().unwrap(), i["one"].as_str().unwrap(), i["many"].as_str())),
                    "exitOf" => st(exit_of(&i["k"])),
                    "nodeState" => st(node_state(&tz, &i["n"], now)),
                    "poolWhy" => json!(pool_why(i["e"].as_str().unwrap_or(""))),
                    "overCap" => json!(over_cap(&i["n"])),
                    "logWords" => json!(log_words(&i["e"], &node, &key, &net, &proj)),
                    "answeredWhere" => json!(answered_where(&tz, &i["r"], now)),
                    "chatName" => json!(esc(&chat_name(&i["x"], i["bare"] == true))),
                    "plainOf" => json!(plain_of(i["html"].as_str().unwrap())),
                    "whoOf" => json!(esc(&who_of(&i["k"], &proj))),
                    "whoLine" => json!(esc(&who_line(&i["k"], &proj))),
                    "netName" => json!(net_name(&d["networks"], i["id"].as_str().unwrap())),
                    "named" => json!(named(&d[i["list"].as_str().unwrap()], i["id"].as_str().unwrap())),
                    other => panic!("no function {other}"),
                };
                runs += 1;
                if got != c["expect"] {
                    wrong.push(format!("{tz} {} {}: {got}, not {}", c["fn"], c["name"], c["expect"]));
                }
            }
        }
        assert!(wrong.is_empty(), "{} of {runs} wrong:\n{}", wrong.len(), wrong.join("\n"));
    }

    /// A project is named by its name where the page knows it (the fixture's page knows none).
    #[test]
    fn projects_by_their_names() {
        let list = json!([{ "alias": "atlas", "name": "Atlas app" }, { "alias": "bare" }]);
        let proj = |alias: &str| proj_name(&list, alias);
        let own = |id: &str| id.to_string();
        assert_eq!(who_line(&json!({ "kind": "chat", "chatTitle": "Read", "project": "atlas" }), &proj), "Chat: \u{201c}Read\u{201d} in Atlas app");
        assert_eq!(who_of(&json!({ "kind": "project", "project": "bare" }), &proj), "every chat of bare");
        assert_eq!(log_words(&json!({ "what": "request", "project": "atlas" }), &own, &own, &own, &proj), "A chat in Atlas app asked for chat access");
    }
}
