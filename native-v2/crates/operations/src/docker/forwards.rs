//! Crundi's own forwards, by what is behind each: a running container, a
//! stopped one, another program, or nothing, which makes it an orphan.

use super::{fmt::{plural, Group, GROUPS}, kit::{self, enc, s as ss, t}, rows::{self, Chip, To}, store::{self, Held, V}};
use crate::services::forward_form as form;
use crundi_core::api::Api;
use crundi_theme::IconName;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

pub const WAITS: &str = "Sent to the owner to approve";

fn path(host: &str) -> String { format!("/api/forwards/{}", enc(host)) }
fn orphaned(f: &Value) -> bool { ss(f, "state") == "orphaned" }
/// Those with nothing behind them, by name.
pub fn orphans(cx: &mut App) -> Vec<String> { store::from(V::Forwards, cx, |h| h.all().filter(|f| orphaned(f)).map(|f| ss(f, "host")).collect()) }

pub fn sum(h: &Held) -> Vec<(String, String)> {
    let (n, lost) = (h.n().unwrap_or(0), h.all().filter(|f| orphaned(f)).count());
    let mut out = vec![];
    if n > 0 { out.push((n.to_string(), if n == 1 { "forward" } else { "forwards" }.into())); }
    if lost > 0 { out.push((lost.to_string(), "with nothing behind them".into())); }
    out
}

/// The shown ones of each group that has any, by their place.
pub fn groups(h: &Held) -> Vec<(&'static Group, Vec<usize>)> {
    let rows = h.rows.as_deref().unwrap_or_default();
    GROUPS.iter().map(|g| (g, h.shown.iter().copied().filter(|i| ss(&rows[*i], "state") == g.state).collect::<Vec<_>>())).filter(|g| !g.1.is_empty()).collect()
}

/// The line under its address.
fn sub(f: &Value, cx: &mut App) -> w::Words {
    let (project, said, c) = (ss(f, "project"), ss(f, "description"), &f["container"]);
    let ctr = ss(c, "name");
    let project = if project.is_empty() { "no project".into() } else { format!("project {}", store::read(cx, |s| store::name_of(&s.projects, &project))) };
    let mut sub = w::words("port ").mono(ss(f, "port")).text(format!(" · {} · {project}", if ss(f, "mode") == "path" { "path" } else { "subdomain" }));
    if !ctr.is_empty() { sub = sub.text(format!(" · {} {ctr}{}", if t(c, "running") { "container" } else { "stopped container" }, if ss(c, "health") == "unhealthy" { ", unhealthy" } else { "" })); }
    if !said.is_empty() && said != format!("Container {ctr}") { sub = sub.text(format!(" · {said}")); }
    sub
}
/// The same, plain (for the driver).
pub fn says(f: &Value, cx: &mut App) -> String { sub(f, cx).plain().to_string() }

pub fn row(f: &Value, window: &mut Window, cx: &mut App) -> AnyElement {
    let (host, url, c) = (ss(f, "host"), ss(f, "url"), &f["container"]);
    let (ctr, sick, sub) = (ss(c, "name"), ss(c, "health") == "unhealthy", sub(f, cx));
    let dot = if sick { "warn" } else { GROUPS.iter().find(|g| g.state == ss(f, "state")).map_or("idle", |g| g.dot) };
    let notes = [("public", "public"), ("watch", "watched")].into_iter().filter(|n| t(f, n.0)).map(|n| n.1).collect::<Vec<_>>().join(", ");
    let mut chips = vec![];
    if !ctr.is_empty() { chips.push(Chip::container(&ctr)); }
    chips.push(Chip { text: "Open".into(), tip: url.clone(), to: To::Url(url) });
    let (a, b) = (host.clone(), host.clone());
    let m = rows::menu(V::Forwards, &host, &host, move |cx| one(&a, cx).map(|f| menu_rows(&f, cx)).unwrap_or_default(), move |what, window, cx| do_it(&b, &what, window, cx));
    let at = w::Anchor::of(ElementId::Name(format!("docker-at-{host}").into()), window, cx);
    let (bounds, m2) = (at.clone(), m.clone());
    let r = w::lrow("open", host.clone()).dot(dot, false).note(notes).sub(sub).on(move |window, cx| m2.open(w::Placement::Below(bounds.bounds()), window.last_input_was_keyboard(), cx));
    div().relative().w_full().child(at.measure()).child(rows::line(V::Forwards, &host, r, chips, false, m, window, cx)).into_any_element()
}

fn one(host: &str, cx: &mut App) -> Option<Value> { store::from(V::Forwards, cx, |h| h.row(host).cloned()) }

fn menu_rows(f: &Value, cx: &mut App) -> Vec<w::MenuRow> {
    let (host, url, ctr, project) = (ss(f, "host"), ss(f, "url"), ss(&f["container"], "name"), ss(f, "project"));
    let project = if project.is_empty() { "None".into() } else { store::read(cx, |s| store::name_of(&s.projects, &project)) };
    let mut out = vec![w::MenuRow::item(format!("url:{url}"), format!("Open {host}")).icon(IconName::ExternalLink).desc(url.clone())];
    // (Android's Forwards.kt and the web's: the address to paste elsewhere.)
    let copy = w::MenuRow::item("copy", "Copy the address").icon(IconName::Copy);
    out.push(if url.is_empty() { copy.unavailable("It has no address yet") } else { copy });
    if !ctr.is_empty() { out.push(w::MenuRow::item(format!("open:{ctr}"), format!("Open {ctr}")).icon(IconName::Container)); }
    out.push(w::MenuRow::item("watch", "Warn me when it goes down").icon(IconName::Bell).on(t(f, "watch")).desc("Its container stops or fails its health check, or nothing answers on the port").sep());
    out.push(w::MenuRow::item("project", "Project…").icon(IconName::Folder).value(project));
    out.push(w::MenuRow::item("remove", "Remove…").icon(IconName::Trash).danger().sep());
    out
}

/// One of them, by its name (the menu's, the driver's).
pub fn do_it(host: &str, what: &str, window: &mut Window, cx: &mut App) {
    if rows::opened(what, window, cx) { return; }
    let Some(f) = one(host, cx) else { return };
    match what {
        "copy" => { let u = ss(&f, "url"); if !u.is_empty() { cx.write_to_clipboard(ClipboardItem::new_string(u)); kit::ok(cx, "Copied"); } }
        "watch" => set_watch(host, !t(&f, "watch"), cx),
        "project" => ask_project(&f, window, cx),
        "remove" => ask_remove(&f, window, cx),
        _ => {}
    }
}

/// What a write of a forward says once it is through: done, or sent to the owner.
fn said(v: &Value, words: &str, cx: &mut App) {
    if kit::waits(v) { kit::info(cx, WAITS) } else { kit::ok(cx, words) }
    store::reload(cx);
}

pub fn set_watch(host: &str, on: bool, cx: &mut App) {
    let (p, h) = (path(host), host.to_string());
    kit::go(cx, move |api| kit::meant(api.patch(&p, &json!({ "watch": on }))), move |r, cx| match r {
        Ok(v) => said(&v, &if on { format!("You will be warned when {h} goes down") } else { format!("No longer watching {h}") }, cx),
        Err(e) => kit::err(cx, &kit::why(&e)),
    });
}

fn ask_project(f: &Value, window: &mut Window, cx: &mut App) {
    let host = ss(f, "host");
    form::pick_project(format!("Which project does {host} serve?"), "Outside collaborators on that project can open it.", &ss(f, "project"), move |to, reply, cx| {
        let (p, h, to) = (path(&host), host.clone(), to.to_string());
        let body = json!({ "project": to });
        kit::go(cx, move |api| kit::meant(api.patch(&p, &body)), move |r, cx| match r {
            Ok(v) => {
                reply.done(cx);
                let name = store::read(cx, |s| store::name_of(&s.projects, &to));
                said(&v, &if to.is_empty() { format!("{h} is not linked to a project") } else { format!("{h} now serves {name}") }, cx);
            }
            Err(e) => reply.refused(kit::why(&e), "", cx),
        });
    }, window, cx);
}

fn ask_remove(f: &Value, window: &mut Window, cx: &mut App) {
    let host = ss(f, "host");
    let p = path(&host);
    rows::ask(format!("Remove the forward {host}?"), format!("{} stops answering. What runs behind it is left alone.", ss(f, "url")), "Remove", window, cx,
        move |api| api.delete(&p), move |v, cx| said(&v, &format!("Removed {host}"), cx));
}

/// Each taken away; those that stay, and why.
fn drop_all(api: &Api, hosts: &[String]) -> Vec<(String, String)> {
    hosts.iter().filter_map(|h| match kit::meant(api.delete(&path(h))) { Ok(v) if !kit::waits(&v) => None, Ok(_) => Some((h.clone(), WAITS.into())), Err(e) => Some((h.clone(), kit::why(&e))) }).collect()
}
/// "2 could not be removed: hook, old-api: it is in use".
pub fn not_gone(left: &[(String, String)]) -> String {
    let names = left.iter().map(|l| l.0.as_str()).collect::<Vec<_>>().join(", ");
    let why = left.last().map(|l| l.1.as_str()).filter(|w| !w.is_empty());
    format!("{} could not be removed: {names}{}", left.len(), why.map(|w| format!(". {w}")).unwrap_or_default())
}

/// Those with nothing behind them, by name; which of them stayed is said.
pub fn ask_remove_orphans(window: &mut Window, cx: &mut App) {
    let hosts = orphans(cx);
    if hosts.is_empty() { return; }
    let (one, all) = (hosts.len() == 1, hosts.len());
    let f = w::form::Form {
        title: format!("Remove {}?", plural(all, "orphaned forward")).into(),
        intro: format!("Nothing is behind {}: {}.", if one { "it" } else { "them" }, hosts.join(", ")).into(),
        ok: "Remove".into(), danger: true, ..Default::default()
    };
    rows::form(window, cx, f, move |_, reply, _, cx| {
        // (Pressed again after some stayed: only those.)
        let there = orphans(cx);
        let hosts: Vec<String> = hosts.iter().filter(|h| there.contains(h)).cloned().collect();
        kit::go(cx, move |api| { let left = drop_all(api, &hosts); Ok((hosts.len() - left.len(), left)) }, move |r, cx| {
            let Ok((n, left)) = r else { return };
            let words = format!("Removed {}", plural(n, "orphaned forward"));
            if left.is_empty() { kit::with_window(cx, |window, cx| reply.done(window, cx)); kit::ok(cx, &words); } else { kit::err(cx, &words); reply.refused(not_gone(&left), None, cx); }
            store::reload(cx);
        });
    });
}

/// Add a forward: to a container's port, or (`port` 0) to any on this machine.
pub fn ask_add(port: u16, container: Option<(String, String)>, project: String, window: &mut Window, cx: &mut App) {
    let opts = form::Opts { port, container: container.map(|(name, service)| form::Container { name, service }), project, ..Default::default() };
    form::open(opts, std::rc::Rc::new(|a: &form::Added, cx: &mut App| {
        if a.pending { kit::info(cx, WAITS) } else { kit::ok(cx, &format!("Forward ready: {}", a.url)) }
        store::load(V::Forwards, None, cx);
    }), window, cx);
}
