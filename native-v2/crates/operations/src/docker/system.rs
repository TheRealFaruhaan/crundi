//! The engine, what is on it, the disk use, and the clean-ups.

use super::{fmt::{bytes, num, plural, PRUNES}, kit::{self, arr, n, s as ss, strs}, rows, store};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// What the engine says of itself: a name, its value, whether it is words, whether it is copied.
pub fn facts(e: &Value) -> Vec<(&'static str, String, bool, bool)> {
    let api = ss(e, "apiVersion");
    let some = |s: String, or: &str| if s.is_empty() { or.into() } else { s };
    let machine = [Some(n(e, "cpus") as usize).filter(|n| *n > 0).map(|n| plural(n, "CPU")), num(e, "memory").filter(|m| *m > 0.).map(|m| bytes(Some(m))), Some(ss(e, "arch")).filter(|a| !a.is_empty())];
    [
        ("Engine", format!("{}{}", ss(e, "version"), if api.is_empty() { String::new() } else { format!(" (API {api})") }), false, false),
        ("Compose", some(ss(e, "compose"), "not installed"), false, false),
        ("System", ss(e, "os"), true, false),
        ("Kernel", ss(e, "kernel"), false, false),
        ("Machine", machine.into_iter().flatten().collect::<Vec<_>>().join(" · "), false, false),
        ("Storage", ss(e, "storageDriver"), false, false),
        ("Cgroups", ss(e, "cgroup"), false, false),
        ("Data", ss(e, "rootDir"), false, true),
        ("Name", ss(e, "name"), false, false),
    ].into_iter().filter(|r| !r.1.is_empty()).collect()
}
pub fn contents(e: &Value) -> [(&'static str, String); 2] {
    let k = |k: &str| n(e, k) as i64;
    [("Containers", format!("{} ({} running, {} paused, {} stopped)", k("containers"), k("running"), k("paused"), k("stopped"))), ("Images", k("images").to_string())]
}

/// Its disk use, by kind: its name, what is said, the clean-up, and whether there is something to free.
pub struct Use { pub label: &'static str, pub desc: String, pub tip: String, pub kind: &'static str, pub can: bool }
pub fn disk_rows(d: &Value) -> Vec<Use> {
    [("Images", "images", "images-all", "Cleaning removes every image no container uses"), ("Stopped containers", "containers", "containers", "Their writable layers; running ones are kept"),
     ("Volumes", "volumes", "volumes", "Data in volumes no container uses. Deleted for good"), ("Build cache", "build", "build", "Made again by the next build")]
        .into_iter().filter_map(|(label, key, kind, more)| {
            let x = d.get(key).filter(|x| !x.is_null())?;
            let (err, free) = (ss(x, "error"), num(x, "reclaimable"));
            let desc = if err.is_empty() { format!("{} · {}, {} can be freed. {more}", plural(n(x, "count") as usize, "item"), bytes(num(x, "size")), bytes(free)) } else { err.clone() };
            Some(Use { label, desc, tip: if err.is_empty() { String::new() } else { ss(x, "detail") }, kind, can: !err.is_empty() || free.unwrap_or(0.) > 0. || kind == "containers" })
        }).collect()
}

/// A name, then its card.
pub fn section(key: &'static str, title: &'static str, card: impl IntoElement) -> Div { div().flex().flex_col().min_w_0().child(w::sect(key, title)).child(card) }
/// Two of them side by side where there is room.
pub fn two(wide: bool, a: Div, b: Div) -> Div { let d = div().flex().min_w_0(); if wide { d.items_start().gap(T::S_4).child(a.flex_1()).child(b.flex_1()) } else { d.flex_col().gap(T::S_6).child(a).child(b) } }
pub fn help(text: impl Into<SharedString>) -> Div { div().text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2()).child(text.into()) }

pub fn sections(e: Option<&Value>, disk: Option<&Result<Value, w::LoadError>>, wide: bool) -> Vec<AnyElement> {
    let Some(e) = e else { return vec![] };
    let warns = strs(e, "warnings");
    let mut out: Vec<AnyElement> = vec![];
    if !warns.is_empty() { out.push(div().flex().flex_col().gap(T::S_2).children(warns.into_iter().enumerate().map(|(i, t)| w::notice(("docker-warn", i), w::Tone::Warn, t))).into_any_element()); }
    let eng = w::kv("docker-engine", facts(e).into_iter().map(|(k, v, words, copy)| { let r = w::kv_row(k, v); let r = if words { r.words() } else { r }; if copy { r.copy() } else { r } }));
    let cont = w::kv("docker-contents", contents(e).into_iter().map(|(k, v)| w::kv_row(k, v)));
    out.push(two(wide, section("docker-s-engine", "Engine", w::list_card().block(eng)), section("docker-s-contents", "Contents", w::list_card().block(cont))).into_any_element());
    if let Some(Err(w::LoadError::Missing)) = disk { out.push(w::empty_state("This server does not support measuring disk use").icon(Ico::HardDrive).into_any_element()); return out; }
    let body = match disk {
        None => div().flex().child(w::empty_state("Measuring").icon(Ico::HardDrive).body("Docker walks every layer for this, which can take a while.")),
        Some(Err(e)) => { let why = match e { w::LoadError::Said(s) => s.clone(), _ => "".into() }; div().child(w::failed("docker-disk-err", if why.is_empty() { "Could not measure".into() } else { why }, Some(w::act(|_, cx| store::load_disk(cx))))) }
        Some(Ok(d)) => div().flex().flex_col().gap(T::S_2).child(disk_rows(d).into_iter().fold(w::list_card(), |card, u| {
            let kind = u.kind;
            let b = w::small_button(ElementId::Name(format!("docker-clean-{kind}").into()), "Clean", Some(IconName::Trash), w::Kind::Danger);
            let b = if u.can { b.on_click(move |_, window, cx| ask_prune(kind, window, cx)) } else { w::disabled(b, true).tooltip("Nothing to free") };
            card.row(w::set_row(u.label, u.label).desc(u.desc).tip(u.tip).control(b))
        })).child(help("Docker is shared by every project on this machine. A stopped container may be one someone means to start again.")),
    };
    out.push(section("docker-s-disk", "Disk use", body).into_any_element());
    out
}

/// A clean-up, asked first; then what is on show is read again.
pub fn ask_prune(kind: &str, window: &mut Window, cx: &mut App) {
    let Some(p) = PRUNES.iter().find(|p| p.kind == kind) else { return };
    let body = json!({ "kind": p.kind });
    rows::ask(p.title.into(), format!("{} Docker is shared by every project on this machine.", p.body), p.ok, window, cx, move |api| api.post("/api/docker/prune", &body), |d, cx| {
        let freed = num(&d, "reclaimed").filter(|b| *b > 0.).map(|b| format!(", freed {}", bytes(Some(b)))).unwrap_or_default();
        kit::ok(cx, &format!("Removed {}{freed}", ss(&d, "removed")));
        store::forget_disk(cx);
        store::reload(cx);
    });
}

/// For the driver.
pub fn props(e: Option<&Value>, disk: Option<&Result<Value, w::LoadError>>) -> Value {
    json!({
        "engine": e.map(|e| facts(e).into_iter().map(|f| json!([f.0, f.1])).collect::<Vec<_>>()).unwrap_or_default(),
        "contents": e.map(|e| contents(e).into_iter().map(|f| json!([f.0, f.1])).collect::<Vec<_>>()).unwrap_or_default(),
        "warnings": e.map(|e| arr(e, "warnings").len()).unwrap_or(0),
        "disk": match disk { None => json!("measuring"), Some(Err(_)) => json!("error"), Some(Ok(d)) => disk_rows(d).into_iter().map(|u| json!({ "label": u.label, "desc": u.desc, "can": u.can })).collect() },
    })
}
