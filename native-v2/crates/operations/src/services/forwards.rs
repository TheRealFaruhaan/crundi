//! The forwards no service shows: made directly (by Claude, say) on a port
//! no service has. Their rows, their menu, and what it does.

use super::{forward_form, kit, rules::*, store::{self, Store}};
use crundi_core::api::ApiError;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::json;

fn path(host: &str) -> String { format!("/api/forwards/{}", kit::enc(host)) }

/// Under the list: a head, a line of what they are, their rows.
pub fn section(s: &Store, list: &[Fwd], window: &mut Window, cx: &mut App) -> AnyElement {
    let rows: Vec<AnyElement> = list.iter().map(|f| row(s, f, window, cx)).collect();
    div().flex().flex_col().flex_none().mt(T::S_4).pt(T::S_3).border_t_1().border_color(T::line())
        .child(div().px(T::S_2).child(w::sect("services-fwds", "Forwards").n(list.len()).into_any_element()))
        .child(div().mt(-T::S_1).px(T::S_2).pb(T::S_1).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t3()).child("Not tied to a service. Outside collaborators on a forward’s project can open it."))
        .child(div().id("services-fwd-rows").flex().flex_col().role(Role::List).children(rows)).into_any_element()
}

fn menu(host: &str) -> w::RowMenu {
    let (h, h2) = (host.to_string(), host.to_string());
    w::row_menu(ElementId::Name(format!("services-fwd-{host}").into()), host, move |cx| store::read(cx, |s| s.forward(&h).map(|f| vec![
        w::MenuRow::item("open", "Open").icon(IconName::ExternalLink),
        w::MenuRow::item("copy", "Copy the address").icon(IconName::Copy),
        w::MenuRow::item("project", "Project…").icon(IconName::Folder).value(if f.project.is_empty() { "None".to_string() } else { s.project_name(&f.project) }),
        w::MenuRow::item("watch", if f.watch { "Stop warning" } else { "Warn me if it goes down" }).icon(IconName::Bell),
        w::MenuRow::item("remove", "Remove…").icon(IconName::Trash).danger().sep(),
    ]).unwrap_or_default()), move |id, window, cx| do_it(&h2, &id, window, cx)).tip(format!("What to do with {host}"))
}

fn row(s: &Store, f: &Fwd, window: &mut Window, cx: &mut App) -> AnyElement {
    let m = menu(&f.host);
    // A press on the row opens its menu, under it.
    let at = w::Anchor::of(ElementId::Name(format!("services-fwd-at-{}", f.host).into()), window, cx);
    let (a, m2, url) = (at.clone(), m.clone(), f.url.clone());
    let mut r = w::lrow("open", f.host.clone()).icon(Ico::Globe).sub(w::mono(&f.url))
        .rt(w::words("port ").mono(f.port.to_string()), if f.project.is_empty() { "No project".to_string() } else { s.project_name(&f.project) })
        .on(move |window, cx| m2.open(w::Placement::Below(a.bounds()), window.last_input_was_keyboard(), cx));
    if f.public { r = r.note("public"); }
    let line = div().id(ElementId::Name(format!("services-fwd-row-{}", f.host).into())).flex().items_center().gap(T::S_05).w_full().min_w_0().rounded(T::R_CTL)
        .child(div().relative().flex_1().min_w_0().child(at.measure()).child(r))
        .child(div().flex().flex_none().items_center().gap(T::S_05).pr(T::S_1)
            .child(w::copy_button("copy", format!("Copy the address of {}", f.host), move |cx| kit::full_url(cx, &url))).child(m.button(window, cx)));
    m.on(line, window, cx).into_any_element()
}

/// One of them, by its name (the menu's, the driver's `services-fwd-act`).
pub fn do_it(host: &str, what: &str, window: &mut Window, cx: &mut App) {
    let Some(f) = store::read(cx, |s| s.forward(host).cloned()) else { return };
    match what {
        "open" => store::open_url(&f.url, cx),
        "copy" => { let u = kit::full_url(cx, &f.url); w::copy_text(u, "", cx) }
        "project" => ask_project(&f, window, cx),
        "watch" => watch(&f, cx),
        "remove" => ask_remove(&f.host, window, cx),
        _ => {}
    }
}

/// Its address stops working: asked first, wherever it is taken away.
pub fn ask_remove(host: &str, window: &mut Window, cx: &mut App) {
    if host.is_empty() { return; }
    let h = host.to_string();
    let f = w::form::Form { title: format!("Remove {host}?").into(), intro: "Its address stops working. The service itself keeps running.".into(), ok: "Remove".into(), danger: true, ..Default::default() };
    let f = super::kit::with_icon(f, crundi_theme::IconName::Trash);
    w::form(window, cx, f, move |_, reply, _, cx| {
        let (p, h) = (path(&h), h.clone());
        kit::go(cx, move |api| kit::meant(api.delete(&p)), move |r, cx| {
            match r {
                Ok(_) => { kit::with_window(cx, |window, cx| reply.done(window, cx)); kit::ok(cx, &format!("Removed {h}")); }
                Err(e) => reply.refused(kit::why(&e), None, cx),
            }
            store::load(cx);
        });
    }, |_, _, _| {});
}

/// Which project's outside collaborators may open it while it is private.
fn ask_project(f: &Fwd, window: &mut Window, cx: &mut App) {
    let host = f.host.clone();
    forward_form::pick_project(format!("Which project does {host} serve?"), "Outside collaborators on that project may open it while it is private.", &f.project, move |to, reply, cx| set_project(&host, to, Some(reply), cx), window, cx);
}

pub fn set_project(host: &str, to: &str, reply: Option<forward_form::Reply>, cx: &mut App) {
    let (h, p, to) = (host.to_string(), path(host), to.to_string());
    let body = json!({ "project": to });
    kit::go(cx, move |api| kit::meant(api.patch(&p, &body)), move |r, cx| {
        match (r, reply) {
            (Ok(_), reply) => {
                if let Some(r) = reply { r.done(cx); }
                let name = store::read(cx, |s| s.project_name(&to));
                kit::ok(cx, &if to.is_empty() { format!("{h} is not linked to a project") } else { format!("{h} now serves {name}") });
            }
            (Err(e), Some(r)) => r.refused(kit::why(&e), "", cx),
            (Err(e), None) => kit::err(cx, &kit::why(&e)),
        }
        store::load(cx);
    });
}

fn watch(f: &Fwd, cx: &mut App) {
    let (h, p, on) = (f.host.clone(), path(&f.host), !f.watch);
    kit::go(cx, move |api| kit::meant(api.patch(&p, &json!({ "watch": on }))), move |r, cx| {
        match r {
            Ok(_) => kit::ok(cx, &if on { format!("You will be warned when {h} goes down") } else { format!("No longer watching {h}") }),
            Err(e) => kit::err(cx, &kit::why(&e)),
        }
        store::load(cx);
    });
}

/// `dropForward`: it goes. One that is gone already is no fault.
pub fn drop_it(api: &crundi_core::api::Api, host: &str) -> Result<(), ApiError> {
    match kit::meant(api.delete(&path(host))) { Err(ApiError::Status(404, _)) | Ok(_) => Ok(()), Err(e) => Err(e) }
}

/// It is watched, or the words of why not.
pub fn watch_it(api: &crundi_core::api::Api, host: &str) -> Result<(), ApiError> { kit::meant(api.patch(&path(host), &json!({ "watch": true }))).map(|_| ()) }
