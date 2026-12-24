//! Images, volumes and networks: their rows, taking one away, Pull.

use super::{fmt::{ago, bytes, num, plural}, jobs, kit::{self, s as ss, strs, t}, rows::{self, used_by}, store::{self, Held, V}};
use crundi_theme::{Ico, IconName};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

pub fn sum(h: &Held) -> Vec<(String, String)> {
    let n = h.n().unwrap_or(0);
    if n == 0 { return vec![]; }
    let used = h.all().filter(|x| !strs(x, "usedBy").is_empty()).count();
    let first = |one: &str| (n.to_string(), if n == 1 { one.into() } else { format!("{one}s") });
    match h.v {
        V::Images => vec![first("image"), (used.to_string(), "in use".into()), (bytes(Some(h.all().filter_map(|x| num(x, "size")).sum())), String::new())],
        V::Volumes => vec![first("volume"), ((n - used).to_string(), "not used by any container".into()), (String::new(), "sizes are under System".into())],
        _ => vec![first("network")],
    }
}

/// Its name in a list ("anonymous 9f3c1a2b9f3c" for a volume nobody named).
fn name(v: V, x: &Value) -> String { let n = ss(x, "name"); if v == V::Volumes && t(x, "anonymous") { format!("anonymous {}", n.chars().take(12).collect::<String>()) } else { n } }

fn sub(v: V, x: &Value) -> w::Words {
    let used = strs(x, "usedBy");
    let some = |k: &str| Some(ss(x, k)).filter(|s| !s.is_empty());
    let when = x.get("created").map(ago).filter(|s| !s.is_empty());
    let by = |none: &str| if used.is_empty() { none.into() } else { format!("used by {}", plural(used.len(), "container")) };
    match v {
        V::Images => {
            let more = strs(x, "tags").into_iter().skip(1).collect::<Vec<_>>();
            let rest: Vec<String> = when.into_iter().chain((!more.is_empty()).then(|| format!("also {}", more.join(", ")))).collect();
            w::words(by(if t(x, "dangling") { "untagged" } else { "unused" })).text(" · ").mono(bytes(num(x, "size"))).text(rest.iter().map(|r| format!(" · {r}")).collect::<String>())
        }
        V::Volumes => {
            let bits: Vec<String> = [Some(by("unused")), some("driver"), some("project"), when].into_iter().flatten().collect();
            let line = w::words(bits.join(" · "));
            match some("mountpoint") { Some(m) => line.text(" · ").mono(m), None => line }
        }
        _ => {
            let subnet = some("subnet").map(|s| match some("gateway") { Some(g) => format!("{s} via {g}"), None => s });
            let n = if used.is_empty() { "no containers".into() } else { plural(used.len(), "container") };
            w::words([some("driver"), some("scope"), subnet, Some(n)].into_iter().flatten().collect::<Vec<_>>().join(" · "))
        }
    }
}

/// The line under a row's name, plain (for the driver).
pub fn says(v: V, x: &Value) -> String { match v { V::Images | V::Volumes | V::Networks => sub(v, x).plain().to_string(), _ => String::new() } }

/// Why it cannot be taken away ("" when it can).
pub fn held_by(v: V, x: &Value) -> &'static str {
    match (v, t(x, "builtin"), strs(x, "usedBy").is_empty()) { (V::Networks, true, _) => "Docker’s own", (_, _, true) => "", (V::Images, ..) => "In use: remove its containers first", _ => "In use" }
}

pub fn row(v: V, x: &Value, window: &mut Window, cx: &mut App) -> AnyElement {
    let (key, name) = (store::key_of(v, x), name(v, x));
    let mut r = w::lrow("open", name.clone()).icon(match v { V::Images => Ico::Archive, V::Volumes => Ico::HardDrive, _ => Ico::Network }).sub(sub(v, x));
    if v == V::Volumes { r = r.tip(ss(x, "name")); } else { r = r.id(ss(x, "id")); }
    if v == V::Networks { r = r.note([("builtin", "built in"), ("internal", "internal")].into_iter().filter(|n| t(x, n.0)).map(|n| n.1).collect::<Vec<_>>().join(", ")); }
    let (a, b) = (key.clone(), key.clone());
    let m = rows::menu(v, &key, &name, move |cx| store::from(v, cx, |h| h.row(&a).map(|x| menu_rows(v, x)).unwrap_or_default()), move |what, window, cx| do_it(v, &b, &what, window, cx));
    // A press on the row opens its menu, under it.
    let at = w::Anchor::of(ElementId::Name(format!("docker-at-{key}").into()), window, cx);
    let (bounds, m2) = (at.clone(), m.clone());
    let r = r.on(move |window, cx| m2.open(w::Placement::Below(bounds.bounds()), window.last_input_was_keyboard(), cx));
    div().relative().w_full().child(at.measure()).child(rows::line(v, &key, r, used_by(x), false, m, window, cx)).into_any_element()
}

fn menu_rows(v: V, x: &Value) -> Vec<w::MenuRow> {
    let mut out = vec![];
    let folder = ss(x, "mountpoint");
    if v == V::Volumes && !folder.is_empty() { out.push(w::MenuRow::item("copy", "Copy its folder").icon(IconName::Copy).desc(folder)); }
    out.extend(rows::open_rows(&strs(x, "usedBy")));
    let (rm, why) = (w::MenuRow::item("remove", "Remove…").icon(IconName::Trash).danger(), held_by(v, x));
    let rm = if why.is_empty() { rm } else { w::cannot(rm, why) };
    let rm = if out.is_empty() { rm } else { rm.sep() };
    out.push(rm);
    out
}

pub fn do_it(v: V, key: &str, what: &str, window: &mut Window, cx: &mut App) {
    if rows::opened(what, window, cx) { return; }
    let Some(x) = store::from(v, cx, |h| h.row(key).cloned()) else { return };
    match what {
        "copy" => w::copy_text(ss(&x, "mountpoint"), "", cx),
        "remove" if held_by(v, &x).is_empty() => ask_remove(v, &x, window, cx),
        _ => {}
    }
}

fn ask_remove(v: V, x: &Value, window: &mut Window, cx: &mut App) {
    let (one, path, body) = match v {
        V::Images => ("image", "/api/docker/images/remove", json!({ "id": ss(x, "fullId") })),
        V::Volumes => ("volume", "/api/docker/volumes/remove", json!({ "name": ss(x, "name") })),
        _ => ("network", "/api/docker/networks/remove", json!({ "id": ss(x, "fullId") })),
    };
    let name = name(v, x);
    let (means, ok) = if v == V::Volumes { ("Its data is deleted for good.", "Delete") } else { ("This cannot be undone.", "Remove") };
    rows::ask(format!("Remove the {one} {name}?"), means, ok, window, cx, move |api| api.post(path, &body), move |d, cx| { kit::ok(cx, &format!("Removed {}", rows::named(&d, &name))); store::reload(cx); });
}

/// Pull an image: a job, whose output comes in the drawer. Refused, the form
/// keeps the name and says why under it. (`name`: there already, the driver's.)
pub fn ask_pull(name: &str, window: &mut Window, cx: &mut App) {
    let f = w::form::Form { title: "Pull an image".into(), fields: vec![w::FormField::new("reference", "Image", name).placeholder("nginx:alpine").required().mono()], ok: "Pull".into(), ..Default::default() };
    rows::form(window, cx, f, |values, reply, _, cx| {
        let name = values.iter().find(|v| v.0 == "reference").map(|v| v.1.trim().to_string()).unwrap_or_default();
        let body = json!({ "reference": name });
        kit::go(cx, move |api| kit::meant(api.post("/api/docker/images/pull", &body)), move |r, cx| match r {
            Ok(v) => { kit::with_window(cx, |window, cx| reply.done(window, cx)); jobs::watch(&ss(&v, "job"), &format!("Pull {name}"), cx); }
            Err(e) => reply.refused(if kit::missing(&e) { "This server does not support pulling.".into() } else { kit::why(&e) }, Some("reference"), cx),
        });
    });
}
