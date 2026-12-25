//! What the chats ask for. The tab is there only while some wait.

use super::{editor, networks as net, rules, store::{self, Store}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use crate::services::kit::s;
use serde_json::json;

pub fn view(st: &Store) -> Vec<AnyElement> {
    rules::pending(st.d()).into_iter().map(|r| {
        let (id, nets, why) = (s(r, "id"), rules::nets_of(st.d(), r), s(r, "reason"));
        let title = rules::asked_title(r);
        let head = div().flex().flex_none().items_center().gap(T::S_2).min_w_0().h(T::H_FIELD).px(T::S_3).text_size(T::TX).font_weight(T::W_500).text_color(T::t1())
            .child(w::ico(Ico::Bell, T::IC)).child(w::find::mark(title.clone())).child(div().flex_shrink(1.).min_w_0().truncate().child(title)).child(net::aside("waiting for you".into()));
        let from = rules::asked_from(r, &|a| st.project_name(a), st.now);
        let to = |what: &'static str| { let id = id.clone(); move |_: &ClickEvent, window: &mut Window, cx: &mut App| do_it(&id, what, window, cx) };
        let key = |what: &str| ElementId::Name(format!("hp-req-{what}-{id}").into());
        let busy = st.busy.contains(&id);
        let small = w::Ctl::Small;
        let yes = if busy { w::busy(key("yes"), "Approve", w::Kind::Default, small) } else { w::small_button(key("yes"), "Approve", Some(IconName::Check), w::Kind::Default).on_click(to("approve")) };
        let body = net::body().child(if nets.is_empty() { from } else { format!("{from}. Through {nets}") })
            .when(!why.is_empty(), |d| d.child(div().mt(T::S_2).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1()).child(why)))
            .child(div().flex().flex_wrap().items_center().gap(T::S_2).mt(T::S_3).child(yes)
                .child(w::disabled(w::small_button(key("change"), "Change\u{2026}", Some(IconName::Pencil), w::Kind::Default), busy).on_click(to("change")))
                .child(w::disabled(w::small_button(key("no"), "Refuse", Some(IconName::X), w::Kind::Danger), busy).on_click(to("refuse"))));
        net::card(key("card"), head, vec![body.into_any_element()], true).into_any_element()
    }).collect()
}

pub fn do_it(id: &str, what: &str, window: &mut Window, cx: &mut App) {
    let Some(who) = store::read(cx, |s| s.one("requests", id).map(store::who)) else { return };
    let id = id.to_string();
    match what {
        "approve" => {
            if store::read(cx, |s| s.busy.contains(&id)) { return; }
            store::upd(cx, |s| s.busy.push(id.clone()));
            store::run(json!({ "action": "request-decide", "id": id, "approve": true }), "Approved", cx, move |cx| { store::upd(cx, |s| s.busy.retain(|x| *x != id)); });
        }
        "change" => editor::open(editor::For::Request(id), window, cx),
        "refuse" => net::ask("Refuse this request?".into(), &format!("From {who}. Nothing is made; the chat is told."), "Refuse", json!({ "action": "request-decide", "id": id, "approve": false }), "Refused", window, cx),
        _ => {}
    }
}
