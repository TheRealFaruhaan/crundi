//! The Compose stacks: a tree of each with its services, what can be done
//! with one. Which are folded is remembered on this PC.

use super::{fmt, jobs, kit::{self, arr, n, s as ss, strs, t}, rows, store::{self, Held, V}};
use crundi_theme::{Ico, IconName};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

const NO_FILE: &str = "Needs the compose file, which was not found";

pub fn sum(h: &Held) -> Vec<(String, String)> {
    let all = h.n().unwrap_or(0);
    if all == 0 { return vec![]; }
    let of = |k: &str| h.all().map(|x| n(x, k)).sum::<f64>();
    vec![(all.to_string(), if all == 1 { "stack" } else { "stacks" }.into()), (format!("{} of {}", of("live"), of("total")), "containers running".into())]
}

/// Where its compose file is, and whether that is not so.
fn place(x: &Value) -> (String, bool) {
    let (files, dir) = (strs(x, "files"), ss(x, "directory"));
    let lost = !files.is_empty() && !t(x, "filesPresent");
    let at = if !files.is_empty() { files.join(", ") } else if !dir.is_empty() { dir } else { "compose file unknown".into() };
    (if lost { format!("{at} (not found on this machine)") } else { at }, lost)
}

/// A stack, then its services under it.
pub fn tree(h: &Held) -> Vec<w::TreeRow> {
    let mut out = vec![];
    for x in h.shown_rows() {
        let (name, (at, lost), (live, total)) = (ss(x, "name"), place(x), (n(x, "live"), n(x, "total")));
        let id = format!("s:{name}");
        let (a, b) = (name.clone(), name.clone());
        out.push(w::tree_row(id.clone(), name, 0, w::TreeKind::Step).icon(Ico::Layers).sub(at).sub_tone(if lost { "warn" } else { "" })
            .dot(if live == total { "ok" } else if live > 0. { "warn" } else { "idle" }).says(format!("{live} of {total} running"))
            .menu(move |cx| store::from(V::Stacks, cx, |h| h.row(&a).map(menu_rows).unwrap_or_default()), move |what, window, cx| do_it(&b, &what, window, cx)));
        for c in arr(x, "containers") {
            let ports: Vec<String> = arr(c, "ports").into_iter().filter(|p| t(p, "public")).take(3).map(fmt::port_text).collect();
            let (service, own, image) = (ss(c, "service"), ss(c, "name"), ss(c, "image"));
            let r = w::tree_row(format!("c:{}", ss(c, "id")), if service.is_empty() { own.clone() } else { service.clone() }, 1, w::TreeKind::Step).under(id.clone()).icon(Ico::Docker)
                .sub(if ports.is_empty() { image } else { format!("{image} · {}", ports.join("  ")) }).dot(fmt::dot_of(c)).says(ss(c, "status")).target();
            out.push(if service.is_empty() { r } else { r.k(own) });
        }
    }
    out
}

fn menu_rows(x: &Value) -> Vec<w::MenuRow> {
    let file = |r: w::MenuRow| if t(x, "filesPresent") { r } else { w::cannot(r, NO_FILE) };
    let mut out = vec![file(w::MenuRow::item("up", "Up").icon(IconName::ArrowUp)), file(w::MenuRow::item("pull", "Pull its images").icon(IconName::Download))];
    if n(x, "live") > 0. { out.extend([w::MenuRow::item("restart", "Restart").icon(IconName::RotateCcw), w::MenuRow::item("stop", "Stop").icon(IconName::Square)]); }
    else { out.push(w::MenuRow::item("start", "Start").icon(IconName::Play)); }
    out.push(w::MenuRow::item("down", "Down…").icon(IconName::Trash).danger().desc("Removes its containers").sep());
    out
}

/// One of them, by its name: a job, whose output comes in the drawer.
pub fn do_it(name: &str, what: &str, window: &mut Window, cx: &mut App) {
    let Some(x) = store::from(V::Stacks, cx, |h| h.row(name).cloned()) else { return };
    let q = match what {
        "stop" => Some((format!("Stop {name}?"), format!("Its {} stop. Docker is shared: it may be someone else’s.", fmt::plural(n(&x, "live") as usize, "running container")), "Stop")),
        "restart" => Some((format!("Restart {name}?"), "Its containers stop and start again.".into(), "Restart")),
        "down" => Some((format!("Down {name}?"), "Its containers and networks are removed. Volumes stay.".into(), "Down")),
        "up" | "pull" | "start" => None,
        _ => return,
    };
    let body = json!({ "name": name, "action": what });
    let work = move |api: &crundi_core::api::Api| api.post("/api/docker/stacks/action", &body);
    let title = format!("{name}: compose {what}");
    let then = move |v: Value, cx: &mut App| jobs::watch(&ss(&v, "job"), &title, cx);
    match q {
        Some((title, body, ok)) => rows::ask(title, body, ok, window, cx, work, then),
        None => kit::go(cx, move |api| kit::meant(work(api)), move |r, cx| match r { Ok(v) => then(v, cx), Err(e) => kit::err(cx, &kit::why(&e)) }),
    }
}
