//! One key, opened: what it is, what it is for, how to use it.

use super::{access, editor, networks as net, rules, sizes, store::{self, Store}};
use crate::services::kit::{arr, n, s, strs, t};
use crundi_core::hp_words as hp;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

pub fn page(st: &Store, k: &Value, compose: &Entity<w::LogView>, window: &mut Window, cx: &mut App) -> w::ViewPage {
    let (id, name) = (s(k, "id"), rules::name_of(k));
    let edit = id.clone();
    let bar = w::page_bar().child(div().min_w_0().child(w::crumbs("hp-here", None, vec![w::crumb("Access", access::back), w::crumb_here(name.clone())]))).child(w::bar_space())
        .child(w::small_button("hp-key-edit", "Edit", Some(IconName::Pencil), w::Kind::Ghost).on_click(move |_, window, cx| editor::open(editor::For::Key(edit.clone()), window, cx)))
        .child(access::menu(&id, &name, "page").button(window, cx));
    w::view_page("hp-key").bar(bar).scroll(&st.key_scroll).alone(true).back(access::back)
        .section(div().flex().flex_col().gap(T::S_3).min_w_0().child(head(st, k, &id, name)).children(parts(st, k, compose)))
}

fn head(st: &Store, k: &Value, id: &str, name: String) -> Div {
    let (x, on) = (hp::exit_of(k), st.on("key", id, !rules::off(k)));
    let id = id.to_string();
    div().flex().items_center().gap(T::S_3).min_w_0()
        .child(div().flex_none().size(sizes::HEAD_DOT).rounded_full().bg(net::tone(x.dot.key())))
        .child(div().flex_1().min_w_0().child(w::find::mark(name.clone())).child(div().truncate().text_size(T::TX_BAR).font_weight(T::W_500).line_height(relative(sizes::LH_HEAD)).text_color(T::t1()).child(name))
            .child(net::para(format!("{} \u{b7} exit {}", hp::who_line(k, &|a| st.project_name(a)), x.word))))
        .child(w::tip(div().id("hp-key-on-tip"), if on { "Switch off: its connections are cut at once" } else { "Switch on" }).child(w::switch("hp-key-on", on, move |on, _, cx| store::flip("key", &id, *on, cx))))
}

/// The lines of the port block for docker compose.
pub fn compose(k: &Value) -> String { strs(&k["use"]["block"], "compose").join("\n") }

/// A row, when there is something in it.
fn some(name: &str, v: String, how: fn(w::Kv) -> w::Kv) -> Option<w::Kv> { (!v.is_empty()).then(|| how(w::kv_row(name.to_string(), v))) }
fn list(key: &'static str, rows: Vec<w::Kv>) -> AnyElement { w::list_card().block(w::kv(key, rows)).into_any_element() }
/// A section under its name, 16 under its words (the shared name has 8 of them).
fn titled(name: impl IntoElement, body: impl IntoElement) -> AnyElement { div().child(name).child(div().mt(T::S_2).child(body)).into_any_element() }

fn parts(st: &Store, k: &Value, lines: &Entity<w::LogView>) -> Vec<AnyElement> {
    let (id, now, x, u, how, status) = (s(k, "id"), st.now, hp::exit_of(k), &k["usage"], &k["use"], &k["status"]);
    let soft = s(k, "kind") == "software";
    let proj = |a: &str| st.project_name(a);
    let or = |v: String, none: &str| if v.is_empty() { none.to_string() } else { v };
    let words = |name: &str, v: String| w::kv_row(name.to_string(), v).words();
    // A figure, or a word where there is none.
    let maybe = |name: &str, v: Option<String>, none: &str| v.map_or_else(|| words(name, none.into()), |v| w::kv_row(name.to_string(), v));
    let mut rows = vec![
        words("For", hp::who_line(k, &proj)),
        words("Networks", or(rules::nets_of(st.d(), k), "none")),
        words("Exit now", format!("{}{}", x.word, if t(status, "fallbackInUse") { " (no home exit is up)" } else { "" })),
        words("Falls back", if t(k, "fallbackToServer") { "To the server, when none of its networks is up" } else { "No: with no exit up it is refused" }.into()),
        w::kv_row("Slots", n(k, "slots").to_string()),
        maybe("Expires", t(k, "expiresAt").then(|| format!("{}{}", rules::stamp(&k["expiresAt"], now), if n(k, "expiresAt") <= now as f64 { ", expired" } else { "" })), "Never"),
        maybe("Data cap", t(k, "dailyCapMb").then(|| format!("{} MB a day", n(k, "dailyCapMb"))), "None"),
        w::kv_row("Today", format!("{} \u{b7} {} \u{b7} {} refused{}", hp::bytes(&u["bytes"]), hp::plural(n(u, "conns"), "connection", None), n(u, "refused"), if t(k, "open") { format!(" \u{b7} {} open now", n(k, "open")) } else { String::new() })),
        maybe("Last used", t(u, "lastUsedAt").then(|| rules::stamp(&u["lastUsedAt"], now)), "Never"),
    ];
    if soft && t(k, "portBlock") {
        let p = &k["ports"];
        if p.is_object() { rows.push(w::kv_row("Port block", format!("{}-{}, status {}", n(p, "base"), n(p, "base") + n(k, "slots"), n(p, "status")))); }
        rows.push(w::kv_row("Only from", strs(k, "allowFrom").join(", ")));
    }
    let mut out = vec![list("hp-key-facts", rows)];
    if !soft {
        let whose = match s(k, "kind").as_str() {
            "project" => format!("Every chat of {} leaves through it", proj(&s(k, "project"))),
            "chat" => format!("Only {} leaves through it", hp::chat_name(k, false)),
            _ => "The PC browser\u{2019}s homepool tabs leave through it".into(),
        };
        out.push(titled(w::sect("hp-key-for", "What it is for"), net::para(format!("{whose}, with the MCP tools homepool_proxy and homepool_fetch. Nothing to copy: Crundi gives the chat its key itself."))));
    }
    let (open, fold) = (st.how_open(&id), id.clone());
    let sect = w::sect("hp-key-how", "How to use it").folds(open, move |window, cx| access::do_it(&fold, "how", window, cx));
    if !open { out.push(sect.into_any_element()); } else {
        let copy = |r: w::Kv| r.copy();
        let rows = [some("Login", s(how, "login"), |r| r.words()), some("SOCKS5", s(how, "socks"), copy), some("HTTP proxy", s(how, "http"), copy), some("Status", s(how, "status"), copy), some("From a container", s(how, "fromDocker"), |r| r.words())];
        out.push(titled(sect, list("hp-key-use", rows.into_iter().flatten().collect())));
        if soft { out.push(net::para("The software checks the status before it starts. Its password is the key\u{2019}s secret, shown once when it was made; New secret gives another.").into_any_element()); }
    }
    let b = &how["block"];
    if soft && b.is_object() {
        out.push(titled(w::sect("hp-key-block", "Port block, no login"), list("hp-key-block-rows", vec![w::kv_row("Any slot", s(b, "any")).copy(), w::kv_row("Slots", s(b, "slots")), w::kv_row("Status", s(b, "status")).copy(), w::kv_row("Only from", strs(b, "from").join(", "))])));
        out.push(net::para("For docker compose:").into_any_element());
        out.push(w::output_box(lines).into_any_element());
    }
    let slots = arr(status, "slots");
    if !slots.is_empty() {
        let rows = slots.iter().map(|x| {
            let at = chrono::DateTime::parse_from_rfc3339(&s(x, "boundAt")).map_or(Value::Null, |d| json!(d.timestamp_millis()));
            words(&format!("Slot {}", n(x, "slot")), format!("{}, since {}", hp::named(&st.d()["nodes"], &s(x, "node")), rules::stamp(&at, now)))
        }).collect();
        out.push(titled(w::sect("hp-key-slots", "Slots in use").n(slots.len()), list("hp-key-slot-rows", rows)));
    }
    out
}
