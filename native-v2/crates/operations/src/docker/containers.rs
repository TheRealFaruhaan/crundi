//! The containers: their count line, their rows, what can be done with one.

use super::{detail, fmt::{self, bytes, num, pct}, kit::{self, arr, s as ss}, remove, rows::{self, Chip}, store::{self, Held, V}};
use crundi_theme::IconName;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// "7 containers · 3 running · 64.4% CPU, of one core".
pub fn sum(h: &Held) -> Vec<(String, String)> {
    let n = h.n().unwrap_or(0);
    if n == 0 { return vec![]; }
    let state = |s: &str| h.all().filter(|c| ss(c, "state") == s).count();
    let (on, paused) = (state("running"), state("paused"));
    let mut p = vec![(n.to_string(), if n == 1 { "container" } else { "containers" }.to_string()), (on.to_string(), "running".into())];
    if paused > 0 { p.push((paused.to_string(), "paused".into())); }
    if n > on + paused { p.push(((n - on - paused).to_string(), "stopped".into())); }
    let stats: Vec<&Value> = h.all().filter_map(|c| c.get("stats")).filter(|s| !s.is_null()).collect();
    if !stats.is_empty() {
        let all = |k: &str| Some(stats.iter().filter_map(|s| num(s, k)).sum::<f64>());
        p.push((pct(all("cpuPct")), "CPU, of one core".into()));
        p.push((bytes(all("memory")), "memory".into()));
    }
    p
}

/// Its forwards, each once.
fn forwards(c: &Value, cx: &mut App) -> Vec<Value> {
    store::from(V::Forwards, cx, |h| {
        let mut out: Vec<Value> = vec![];
        for p in arr(c, "ports") { for f in store::on_port(h, &ss(p, "public")) { if !out.contains(f) { out.push(f.clone()); } } }
        out
    })
}

/// Its ports and its forwards, three of each.
pub fn chips(c: &Value, cx: &mut App) -> Vec<Chip> {
    let ports = arr(c, "ports").into_iter().filter(|p| kit::t(p, "public")).take(3).map(Chip::port);
    ports.chain(forwards(c, cx).iter().take(3).map(Chip::forward)).collect()
}

pub fn row(c: &Value, window: &mut Window, cx: &mut App) -> AnyElement {
    let (id, name, project) = (ss(c, "id"), ss(c, "name"), ss(c, "project"));
    let mut sub = format!("{} · {}", ss(c, "status"), ss(c, "image"));
    if !project.is_empty() { sub.push_str(&format!(" · {project}")); }
    let go = id.clone();
    let mut r = w::lrow("open", name.clone()).id(id.clone()).dot(fmt::dot_of(c), false).sub(sub).sub_tone(if fmt::state_key(c) == "unhealthy" || ss(c, "state") == "dead" { "warn" } else { "" })
        .on(move |window, cx| detail::open(&go, window, cx));
    if let Some(s) = c.get("stats").filter(|s| !s.is_null()) { r = r.rt(w::mono(pct(num(s, "cpuPct"))).text(" CPU"), w::mono(bytes(num(s, "memory")))); }
    let (a, b) = (id.clone(), id.clone());
    let m = rows::menu(V::Containers, &id, &name, move |cx| known(&a, cx).map(|c| menu_rows(&c, cx)).unwrap_or_default(), move |what, window, cx| do_it(&b, &what, window, cx));
    let chips = chips(c, cx);
    rows::line(V::Containers, &id, r, chips, true, m, window, cx)
}

/// A container as it was read last: the one whose page is open, or the list's.
pub fn known(id: &str, cx: &mut App) -> Option<Value> {
    let is = |c: &Value| ss(c, "id") == id || ss(c, "name") == id;
    detail::container(cx).filter(is).or_else(|| store::from(V::Containers, cx, |h| h.all().find(|c| is(c)).cloned()))
}

/// What its state allows, in the menu's order: its id, its words, its icon.
pub fn verbs(c: &Value) -> Vec<(&'static str, &'static str, IconName)> {
    let (stop, start) = (("stop", "Stop", IconName::Square), IconName::Play);
    match ss(c, "state").as_str() {
        "running" => vec![stop, ("restart", "Restart", IconName::RotateCcw), ("pause", "Pause", IconName::Pause), ("kill", "Kill", IconName::Zap)],
        "paused" => vec![("unpause", "Resume", start), stop],
        _ => vec![("start", "Start", start)],
    }
}
pub fn verb_rows(c: &Value, but: &[&str]) -> Vec<w::MenuRow> { verbs(c).into_iter().filter(|v| v.0 != "kill" && !but.contains(&v.0)).map(|v| w::MenuRow::item(v.0, v.1).icon(v.2)).collect() }
/// Rename, then what ends it.
pub fn end_rows(c: &Value) -> Vec<w::MenuRow> {
    let kill = verbs(c).into_iter().find(|v| v.0 == "kill").map(|v| w::MenuRow::item(v.0, v.1).icon(v.2).danger());
    kill.into_iter().chain([w::MenuRow::item("remove", "Remove…").icon(IconName::Trash).danger()]).collect()
}
pub fn rename_row() -> w::MenuRow { w::MenuRow::item("rename", "Rename…").icon(IconName::Pencil) }
/// A line over the first of them.
pub fn apart(mut rows: Vec<w::MenuRow>) -> Vec<w::MenuRow> { if !rows.is_empty() { let r = rows.remove(0).sep(); rows.insert(0, r); } rows }

fn menu_rows(c: &Value, cx: &mut App) -> Vec<w::MenuRow> {
    let mut out = vec![w::MenuRow::item(format!("open:{}", ss(c, "id")), "Open").icon(IconName::Container)];
    out.extend(apart(verb_rows(c, &[])));
    out.extend(apart(forwards(c, cx).iter().map(|f| w::MenuRow::item(format!("url:{}", ss(f, "url")), format!("Open {}", ss(f, "host"))).icon(IconName::ExternalLink).desc(ss(f, "url"))).collect()));
    out.extend(apart(vec![rename_row()]));
    out.extend(end_rows(c));
    out
}

/// One of them, by its name (a menu's, a button's, the driver's).
pub fn do_it(id: &str, what: &str, window: &mut Window, cx: &mut App) {
    if rows::opened(what, window, cx) { return; }
    let Some(c) = known(id, cx) else { return };
    match what {
        "rename" => ask_rename(&c, window, cx),
        "remove" => remove::ask(&c, window, cx),
        _ => verb(&c, what, window, cx),
    }
}

fn act(api: &crundi_core::api::Api, id: &str, verb: &str) -> crundi_core::api::ApiResult { api.post("/api/docker/containers/action", &json!({ "id": id, "action": verb })) }

/// What ends or stops something is asked about; the rest is done.
fn verb(c: &Value, what: &str, window: &mut Window, cx: &mut App) {
    let (id, name) = (ss(c, "id"), ss(c, "name"));
    let Some((what, done)) = [("start", "Started"), ("stop", "Stopped"), ("restart", "Restarted"), ("pause", "Paused"), ("unpause", "Resumed"), ("kill", "Killed")].into_iter().find(|v| v.0 == what) else { return };
    let q = match what {
        "stop" => Some((format!("Stop {name}?"), "What runs in it ends. Docker is shared: it may be someone else’s.", "Stop")),
        "restart" => Some((format!("Restart {name}?"), "What runs in it ends and starts again.", "Restart")),
        "kill" => Some((format!("Kill {name} now?"), "It is ended at once, with no time to tidy up.", "Kill")),
        _ => None,
    };
    let (i2, n2) = (id.clone(), name);
    let then = move |v: Value, cx: &mut App| { kit::ok(cx, &format!("{done} {}", rows::named(&v, &n2))); detail::changed(&i2, what, cx); };
    match q {
        Some((title, body, ok)) => rows::ask(title, body, ok, window, cx, move |api| act(api, &id, what), then),
        None => kit::go(cx, move |api| kit::meant(act(api, &id, what)), move |r, cx| match r { Ok(v) => then(v, cx), Err(e) => kit::err(cx, &kit::why(&e)) }),
    }
}

fn ask_rename(c: &Value, window: &mut Window, cx: &mut App) {
    let (id, name) = (ss(c, "id"), ss(c, "name"));
    let f = w::form::Form { title: format!("Rename {name}").into(), fields: vec![w::FormField::new("name", "New name", name).required().mono()], ok: "Rename".into(), ..Default::default() };
    rows::form(window, cx, f, move |values, reply, _, cx| {
        let to = values.iter().find(|v| v.0 == "name").map(|v| v.1.trim().to_string()).unwrap_or_default();
        let (id, body) = (id.clone(), json!({ "id": id, "name": to }));
        kit::go(cx, move |api| kit::meant(api.post("/api/docker/containers/rename", &body)), move |r, cx| match r {
            Ok(v) => { kit::with_window(cx, |window, cx| reply.done(window, cx)); kit::ok(cx, &format!("Renamed to {}", rows::named(&v, &to))); detail::changed(&id, "rename", cx); }
            Err(e) => reply.refused(kit::why(&e), Some("name"), cx),
        });
    });
}
