//! Networks: this PC, each network's card with its nodes, and what is done
//! with them. The pieces of a card are the other parts' too.

use super::{once, rules::{self, Net, Node}, sheet, sizes, store::{self, Store}};
use crate::services::kit;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

const INTRO: &str = "Traffic leaves only through a network a key was given. Put each node in the network it really is on: two phones on one home Wi-Fi share one address.";

pub fn view(s: &Store, log: &Entity<w::LogView>, window: &mut Window, cx: &mut App) -> Vec<AnyElement> {
    let d = s.d();
    let pc = super::this_pc::card(s, log, window, cx);
    let has_pc = pc.is_some();
    let mut out: Vec<AnyElement> = pc.into_iter().collect();
    out.push(para(INTRO).into_any_element());
    out.extend(rules::nets(d, s.now).iter().map(|n| net_card(s, n, window, cx)));
    let loose = rules::loose(d, s.now);
    if !loose.is_empty() {
        let rows = loose.iter().map(|n| node_row(s, n, window, cx)).collect();
        out.push(card("hp-loose", head("Not in a network").child(aside("carry nothing until you put them in one".into())), rows, false).into_any_element());
    }
    if kit::arr(d, "nodes").is_empty() && !has_pc {
        out.push(w::empty_state("No nodes yet").icon(Ico::Network).body("A node lends its connection to this server: a PC, a phone, a friend\u{2019}s line or a box running Docker.")
            .action(w::button("hp-node-first", "Add a node").icon(IconName::Plus).on_click(|_, window, cx| add_node(window, cx))).into_any_element());
    }
    out
}

// ─── The pieces of a card (homepool.css) ───

pub fn para(t: impl Into<SharedString>) -> Div { div().min_w_0().text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()).child(t.into()) }
/// Its body under the head's hairline.
pub fn body() -> Div { div().flex().flex_col().min_w_0().pt(T::S_2).px(T::S_3).pb(T::S_3).text_size(T::TX_DESC).line_height(relative(T::LH_DESC)).text_color(T::t2()) }
/// Words in it, and what is wrong after them.
pub fn said(t: impl Into<String>, bad: &str) -> Div {
    let t: String = t.into();
    if bad.is_empty() { return body().child(t); }
    let all = format!("{t} {bad}");
    let at = t.len() + 1..all.len();
    body().child(StyledText::new(all).with_highlights([(at, HighlightStyle { color: Some(T::bad()), ..Default::default() })]))
}
/// A card's name; what follows is put after it.
pub fn head(name: impl Into<SharedString>) -> Div {
    let name = name.into();
    div().flex().flex_none().items_center().gap(T::S_2).min_w_0().h(T::H_FIELD).px(T::S_3).text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1())
        .child(w::find::mark(name.clone())).child(div().flex_shrink(1.).min_w_0().truncate().child(name))
}
pub fn aside(t: String) -> Div { div().when(!t.is_empty(), |d| d.flex_shrink(1000.).min_w_0().truncate().text_size(T::TX_META).font_weight(T::W_400).text_color(T::t3()).child(t)) }
/// A dot and its word.
pub fn state(dot: &str, word: impl Into<SharedString>) -> Div {
    div().flex().flex_none().items_center().gap(sizes::STATE_GAP).text_size(T::TX_META).font_weight(T::W_400).text_color(T::t2()).whitespace_nowrap().child(w::status_dot(dot, false)).child(word.into())
}
/// The colour of a dot's tone.
pub fn tone(dot: &str) -> Hsla { match dot { "ok" => T::ok(), "warn" => T::warn(), "bad" => T::bad(), _ => T::t3() } }
/// A card of parts between hairlines (`w::list_card`, whose head is words alone).
pub fn card(key: impl Into<ElementId>, head: Div, parts: Vec<AnyElement>, warn: bool) -> Stateful<Div> {
    div().id(key).w_full().min_w_0().flex().flex_col().flex_none().rounded(T::R_CARD).border_1().border_color(if warn { let c = T::warn(); Hsla { a: c.a * 0.35, ..c } } else { T::line() }).bg(T::bg2()).overflow_hidden()
        .child(head.when(warn, |d| d.text_color(T::warn())))
        .children(parts.into_iter().map(|p| div().w_full().flex_none().border_t_1().border_color(T::line()).child(p)))
}

/// A node's row, this PC's too.
pub struct Row { pub key: String, pub dot: &'static str, pub name: String, pub ip: String, pub sub: String, pub today: String, pub mobile: Option<rules::Mobile>, pub on: bool, pub tip: String }

/// `kind`, `id`: whose switch it is (`store::flip`).
pub fn row(r: Row, kind: &'static str, id: &str, menu: &w::RowMenu, window: &mut Window, cx: &mut App) -> AnyElement {
    let id = id.to_string();
    let words = div().flex_1().min_w_0().flex().flex_col()
        .child(div().flex().items_baseline().gap(T::S_2).min_w_0().child(w::find::mark(r.name.clone())).child(div().flex_shrink(1.).min_w_0().truncate().font_weight(T::W_500).text_color(T::t1()).child(r.name))
            .when(!r.ip.is_empty(), |d| d.child(div().flex_shrink(1000.).min_w_0().truncate().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(r.ip))))
        .child(div().text_size(T::TX_META).text_color(T::t2()).child(r.sub))
        .when_some(r.mobile, |d, m| d.child(mobile(m)));
    let line = div().id(ElementId::Name(format!("hp-row-{}", r.key).into())).flex().items_start().gap(T::S_2).w_full().min_h(T::H_ROW - px(1.)).py(sizes::STATE_GAP).px(T::S_3).text_size(T::TX).line_height(relative(T::LH))
        .child(div().flex().flex_none().items_center().justify_center().w(sizes::DOT_COL_W).h(sizes::DOT_COL_H).child(w::status_dot(r.dot, false)))
        .child(words)
        .child(div().flex().flex_none().items_center().gap(T::S_2).self_center()
            .when(!r.today.is_empty(), |d| d.child(div().text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap().child(w::mono(&r.today).text(" today").el(None))))
            .child(w::tip(div().id("switch"), r.tip).child(w::switch(ElementId::Name(format!("hp-sw-{}", r.key).into()), r.on, move |on, _, cx| store::flip(kind, &id, *on, cx))))
            .child(menu.button(window, cx)));
    menu.on(line, window, cx).into_any_element()
}

/// Mobile data: a line of its cap, `bad` past it.
fn mobile(m: rules::Mobile) -> Div {
    let words = w::words("Mobile ").mono(&m.used).text(" of ").mono(&m.cap).text(if m.over { ", over its cap" } else { "" });
    div().flex().flex_wrap().items_center().gap_x(T::S_2).gap_y(T::S_1).mt(T::S_1)
        .child(div().flex_none().w(sizes::MOB_W).child(w::meter_line(m.share, None, if m.over { "bad" } else { "" })))
        .child(div().text_size(T::TX_META).text_color(if m.over { T::bad() } else { T::t3() }).child(words.el(Some(if m.over { T::bad() } else { T::t2() }))))
}

fn node_row(s: &Store, n: &Node, window: &mut Window, cx: &mut App) -> AnyElement {
    let on = s.on("node", &n.id, n.on);
    let r = Row { key: n.id.clone(), dot: n.dot, name: n.name.clone(), ip: n.ip.clone(), sub: n.sub.clone(), today: n.today.clone(), mobile: n.mobile.clone(), on, tip: format!("{} {}", if on { "Switch off" } else { "Switch on" }, n.name) };
    row(r, "node", &n.id, &node_menu(&n.id, &n.name), window, cx)
}

fn net_card(s: &Store, n: &Net, window: &mut Window, cx: &mut App) -> AnyElement {
    let mut h = head(n.name.clone()).child(div().flex_shrink(1000.).min_w_0().truncate().font_family(T::MONO_DS).text_size(T::TX_META).font_weight(T::W_400).text_color(T::t3()).child(n.id.clone())).child(state(n.dot, n.word.clone()));
    if let Some(on) = n.on {
        h = h.child(w::bar_space()).child(w::tip(div().id("hp-pool-tip"), "Use the standalone homepool").child(w::switch("hp-pool", s.on("pool", "pool", on), |on, _, cx| store::flip("pool", "pool", *on, cx))));
    } else if n.id != "server" {
        h = h.child(w::bar_space()).child(net_menu(&n.id, &n.name).button(window, cx));
    }
    let parts = if n.nodes.is_empty() { vec![said(n.body.clone(), &n.bad).into_any_element()] } else { n.nodes.iter().map(|x| node_row(s, x, window, cx)).collect() };
    card(ElementId::Name(format!("hp-net-{}", n.id).into()), h, parts, false).into_any_element()
}

// ─── What is done with them ───

fn net_menu(id: &str, name: &str) -> w::RowMenu {
    let (id, title) = (id.to_string(), name.to_string());
    w::row_menu(ElementId::Name(format!("hp-net-menu-{id}").into()), name, move |_| vec![
        w::MenuRow::title(title.clone()),
        w::MenuRow::item("rename", "Rename\u{2026}").icon(IconName::Pencil),
        w::MenuRow::item("remove", "Remove\u{2026}").icon(IconName::Trash).danger().sep(),
    ], move |what, window, cx| net_do(&id, &what, window, cx)).tip(format!("More for {name}"))
}

pub fn net_do(id: &str, what: &str, window: &mut Window, cx: &mut App) {
    let Some(name) = store::read(cx, |s| s.one("networks", id).map(rules::name_of)) else { return };
    let id = id.to_string();
    match what {
        "rename" => name_form(format!("Rename {name}"), "Rename", &name, "", None, "Renamed", move |v| json!({ "action": "network-rename", "id": id, "name": v }), window, cx),
        "remove" => ask(format!("Remove {name}?"), "Its nodes stay, but carry nothing until you put them in another network. Keys lose this network.", "Remove", json!({ "action": "network-remove", "id": id }), "Removed", window, cx),
        _ => {}
    }
}

/// "Move to…" with the networks in it.
pub fn move_row(d: &Value, name: &str, now: &str) -> w::MenuRow {
    let places = rules::places(d, "No network").into_iter().map(|(id, name)| w::MenuRow::item(format!("to:{id}"), name).on(id == now));
    let kids = std::iter::once(w::MenuRow::title(format!("Move {name} to"))).chain(places).collect();
    w::MenuRow::item("move", "Move to\u{2026}").icon(IconName::MoveHorizontal).value(rules::net_name(d, now)).more(kids)
}

fn node_menu(id: &str, name: &str) -> w::RowMenu {
    let (id, id2, title) = (id.to_string(), id.to_string(), name.to_string());
    w::row_menu(ElementId::Name(format!("hp-node-menu-{id}").into()), name, move |cx| store::read(cx, |s| s.one("nodes", &id).map(|n| vec![
        w::MenuRow::title(title.clone()),
        w::MenuRow::item("rename", "Rename\u{2026}").icon(IconName::Pencil),
        move_row(s.d(), &title, &kit::s(n, "network")),
        w::MenuRow::item("reissue", "New key\u{2026}").icon(IconName::Key).desc("The old one stops working"),
        w::MenuRow::item("remove", "Remove\u{2026}").icon(IconName::Trash).danger().sep(),
    ]).unwrap_or_default()), move |what, window, cx| node_do(&id2, &what, window, cx)).tip(format!("More for {name}"))
}

pub fn node_do(id: &str, what: &str, window: &mut Window, cx: &mut App) {
    let Some(name) = store::read(cx, |s| s.one("nodes", id).map(rules::name_of)) else { return };
    if let Some(to) = what.strip_prefix("to:") { return move_to(id, to, cx); }
    let id = id.to_string();
    match what {
        "rename" => name_form(format!("Rename {name}"), "Rename", &name, "", Some(|v| if v["name"].chars().count() > 60 { "At most 60 characters".into() } else { String::new() }), "Renamed", move |v| json!({ "action": "node-update", "id": id, "name": v }), window, cx),
        "reissue" => {
            let f = w::form::Form { title: format!("New key for {name}?").into(), intro: "The old key stops working now and the node disconnects. Set it up again with the new code.".into(), ok: "New key".into(), ..Default::default() };
            w::form(window, cx, f, move |_, reply, _, cx| {
                let name = name.clone();
                store::send(json!({ "action": "node-reissue", "id": id }), cx, move |r, cx| match r {
                    Err(e) => reply.refused(e, None, cx),
                    Ok(v) => {
                        kit::with_window(cx, |window, cx| reply.done(window, cx));
                        if kit::waits(&v) { return store::said(&v, "", cx); }
                        once::node(&v["node"], &format!("New key for \u{201c}{name}\u{201d}"), &name, cx);
                    }
                });
            }, |_, _, _| {});
        }
        "remove" => ask(format!("Remove {name}?"), "It disconnects now and its key stops working for good.", "Remove", json!({ "action": "node-remove", "id": id }), "Removed", window, cx),
        _ => {}
    }
}

pub fn move_to(id: &str, to: &str, cx: &mut App) {
    let Some((now, name)) = store::read(cx, |s| s.one("nodes", id).map(|n| (kit::s(n, "network"), rules::net_name(s.d(), to)))) else { return };
    if now != to { store::run(json!({ "action": "node-update", "id": id, "network": to }), &format!("Moved to {name}"), cx, |_| {}); }
}

/// A question; its yes is sent, and said why when it is refused.
pub fn ask(title: String, intro: &str, ok: &'static str, payload: Value, words: &'static str, window: &mut Window, cx: &mut App) {
    let f = w::form::Form { title: title.into(), intro: intro.to_string().into(), ok: ok.into(), danger: true, ..Default::default() };
    w::form(window, cx, f, move |_, reply, _, cx| store::send(payload.clone(), cx, move |r, cx| match r {
        Ok(v) => { kit::with_window(cx, |window, cx| reply.done(window, cx)); store::said(&v, words, cx); }
        Err(e) => reply.refused(e, None, cx),
    }), |_, _, _| {});
}

/// A form of one name.
#[allow(clippy::too_many_arguments)]
fn name_form(title: String, ok: &'static str, now: &str, hint: &'static str, check: Option<fn(&sheet::Values) -> String>, words: &'static str, payload: impl Fn(&str) -> Value + 'static, window: &mut Window, cx: &mut App) {
    let mut f = sheet::Field::new("name", "Name", sheet::Kind::Words { hint }, now).required();
    if let Some(c) = check { f = f.check(c); }
    sheet::open(sheet::Opts { title, intro: "", ok, icon: None, fields: vec![f], alert: String::new() }, move |v, reply, _, cx| {
        store::send(payload(v["name"].trim()), cx, move |r, cx| match r {
            Ok(v) => { reply.done(cx, |_, _| {}); store::said(&v, words, cx); }
            Err(e) => reply.refused(e, cx),
        });
    }, window, cx);
}

pub fn add_net(window: &mut Window, cx: &mut App) {
    name_form("Add a network".into(), "Add", "", "Home, Ali\u{2019}s place, Office", None, "Network added", |v| json!({ "action": "network-add", "name": v }), window, cx);
}

pub fn add_node(window: &mut Window, cx: &mut App) {
    let (nets, first) = store::read(cx, |s| (rules::places(s.d(), "No network yet"), rules::first_home(s.d())));
    sheet::open(sheet::Opts { title: "Add a node".into(), intro: "", ok: "Make node", icon: None, alert: String::new(), fields: vec![
        sheet::Field::new("name", "Name", sheet::Kind::Words { hint: "e.g. Ali\u{2019}s PC" }, "").required(),
        sheet::Field::new("network", "Network", sheet::Kind::Select(nets), first).desc("A friend\u{2019}s line is a network of its own: add one first if it is not there (Add, A network)."),
    ] }, |v, reply, _, cx| {
        let name = v["name"].trim().to_string();
        store::send(json!({ "action": "node-add", "name": name, "network": v["network"] }), cx, move |r, cx| match r {
            Err(e) => reply.refused(e, cx),
            Ok(v) => {
                reply.done(cx, |_, _| {});
                if kit::waits(&v) { return store::said(&v, "", cx); }
                once::node(&v["node"], &format!("Node \u{201c}{name}\u{201d} is ready"), &name, cx);
            }
        });
    }, window, cx);
}
