//! "Forwards": every name that reaches a port of this machine, by what is
//! behind it.

use super::{ask, card, rules::Forward, sizes, store::{self, Store}, tag, Ask};
use crate::services::{forward_form, kit};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;
use std::rc::Rc;

pub fn view(s: &Store, window: &mut Window, cx: &mut App) -> Vec<AnyElement> {
    let mut out: Vec<AnyElement> = vec![];
    if let Some(e) = &s.forwards.why { out.push(w::not_loaded("info-forwards-why", "the forwards", e, Some(w::act(|_, cx| store::load_forwards(cx)))).name("forwards").icon(Ico::Server).again(s.forwards.is.is_some()).into_any_element()); }
    let Some(groups) = &s.forwards.is else { return out };
    if groups.is_empty() {
        out.push(card::empty(w::empty_state("No forwards").icon(Ico::Share).body("A forward reaches a port on this machine by name, through Crundi: for a container, or for anything else listening here.")
            .action(w::button("info-forward-first", "Add a forward").icon(IconName::Plus).on_click(|_, window, cx| add(window, cx)))));
    }
    for (i, g) in groups.iter().enumerate() {
        let rows = g.rows.iter().fold(w::list_card(), |c, f| c.block(row(s, f, window, cx)));
        out.push(div().flex().flex_col().gap(T::S_2).when(i > 0, |d| d.mt(T::S_4))
            .when(!g.title.is_empty(), |d| d.child(div().mb(-T::S_1).child(w::sect(("info-fwd-group", i), g.title).n(g.rows.len()))))
            .when(!g.help.is_empty(), |d| d.child(div().mb(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(g.help)))
            .child(rows).into_any_element());
    }
    out
}

fn row(s: &Store, f: &Forward, window: &mut Window, cx: &mut App) -> AnyElement {
    let (host, host2, url) = (f.host.clone(), f.host.clone(), f.url.clone());
    let menu = w::row_menu(ElementId::Name(format!("info-fwd-{}", f.host).into()), &f.host, move |cx| store::read(cx, |s| s.forward(&host).map(|f| {
        let open = w::MenuRow::item("open", "Open").icon(IconName::ExternalLink);
        vec![
            if f.url.is_empty() { w::cannot(open, "It has no address yet") } else { open },
            w::MenuRow::item("copy", "Copy the address").icon(IconName::Copy).off(f.url.is_empty()),
            w::MenuRow::item("watch", if f.watch { "Stop warning" } else { "Warn me if it goes down" }).icon(IconName::Bell),
            w::MenuRow::item("project", "Project").icon(IconName::Folder).value(if f.project.is_empty() { "None".into() } else { s.project_name(&f.project) }),
            w::MenuRow::item("remove", "Remove").icon(IconName::Trash).danger().sep(),
        ]
    }).unwrap_or_default()), move |what, window, cx| do_it(&host2, &what, window, cx)).tip(format!("More for {}", f.host));
    let project = if f.project.is_empty() { String::new() } else { s.project_name(&f.project) };
    let words = div().flex().flex_col().flex_1().min_w_0()
        .child(div().flex().items_center().gap(T::S_2).min_w_0().child(w::find::mark(f.host.clone())).child(div().min_w_0().truncate().font_weight(T::W_500).text_color(T::t1()).child(f.host.clone()))
            .when(f.public, |d| d.child(w::tip(div().id("public"), "Open to anyone with the address, without signing in to Crundi").flex_none().child(tag("public")))))
        .child(div().text_size(T::TX_META).text_color(T::t2()).child(f.sub(&project)))
        .when(!f.url.is_empty() || f.ctr.is_some(), |d| d.child(div().flex().flex_wrap().gap(T::S_1).mt(T::S_1).min_w_0()
            // The address and the container, as tags.
            .when(!f.url.is_empty(), |d| d.child(w::tip(div().id("open"), format!("Open {}", f.url)).min_w_0().max_w_full().rounded(T::R_KEY).role(Role::Link).aria_label(f.url.clone()).cursor_pointer().tab_index(0)
                .focus_visible(|s| s.shadow(w::looks::ring(T::bg2()))).on_click(move |_, _, cx| { kit::open_url(cx, &url); }).child(tag(f.shown().to_string()).truncate().text_color(T::accent()).hover(|s| s.border_color(T::t3())))))
            .children(f.ctr.as_ref().map(|(name, bad)| if bad.is_empty() { tag(name.clone()) } else { tag(format!("{name} \u{b7} {bad}")).text_color(T::bad()) }.truncate()))));
    let line = div().id(ElementId::Name(format!("info-fwd-row-{}", f.host).into())).flex().items_start().gap(T::S_2).min_h(T::H_ROW - px(1.)).py(sizes::ROW_PY).px(T::S_3).text_size(T::TX).line_height(relative(T::LH))
        .child(div().flex().flex_none().items_center().justify_center().w(sizes::DOT_COL_W).h(sizes::DOT_COL_H).child(w::status_dot(f.dot, false)))
        .child(words)
        .child(div().flex().flex_none().items_center().gap(T::S_2).self_center().child(card::end(if f.watch { "watched" } else { "" }.into(), false)).child(menu.button(window, cx)));
    menu.on(line, window, cx).into_any_element()
}

fn path(host: &str) -> String { format!("/api/forwards/{}", kit::enc(host)) }

/// open | copy | watch | project | remove.
pub fn do_it(host: &str, what: &str, window: &mut Window, cx: &mut App) {
    let Some(f) = store::read(cx, |s| s.forward(host).cloned()) else { return };
    let at = path(host);
    match what {
        "open" => { kit::open_url(cx, &f.url); }
        "copy" => { let u = kit::full_url(cx, &f.url); w::copy_text(u, "", cx) }
        "watch" => store::send(move |api| api.patch(&at, &json!({ "watch": !f.watch })), cx, |r, cx| { if let Err(e) = r { kit::err(cx, &e); } store::load_forwards(cx); }),
        "project" => forward_form::pick_project(format!("Project of {host}"), "", &f.project, move |to, reply, cx| {
            let (at, to) = (at.clone(), to.to_string());
            store::send(move |api| api.patch(&at, &json!({ "project": to })), cx, move |r, cx| match r { Ok(_) => { reply.done(cx); store::load_forwards(cx); } Err(e) => reply.refused(e, "project", cx) });
        }, window, cx),
        "remove" => ask(Ask { title: format!("Remove {host}?"), words: format!("Its address stops working. What runs on port {} is not touched.", f.port), ok: "Remove", danger: true, names: vec![] },
            move |cx, done| { let at = at.clone(); store::send(move |api| api.delete(&at), cx, done) }, |_, cx| store::load_forwards(cx), window, cx),
        _ => {}
    }
}

/// The form Services has, for any port.
pub fn add(window: &mut Window, cx: &mut App) {
    let project = store::read(cx, |s| s.project.as_ref().map(|p| p.alias.clone()).unwrap_or_default());
    forward_form::open(forward_form::Opts { project, ..Default::default() }, Rc::new(|a, cx| { if a.pending { kit::info(cx, "Sent to the owner to approve"); } store::load_forwards(cx) }), window, cx);
}
