//! The Homepool tab (`crundi-homepool.js`, homepool.css): networks and their
//! nodes, this PC as one of them, who may use them, the chats' requests, and
//! what happened. What is shown once is shown once (`once.rs`).
//!
//! `store` holds and asks; `rules` has the pure rules, the words are
//! `core::hp_words`; a module a part draws it. `sheet` is a form that Info
//! uses too, and so is `once`. The node on this PC is the desktop's (`node`).

mod access;
mod activity;
mod editor;
mod key;
mod networks;
pub mod node;
pub(crate) mod once;
mod requests;
mod rules;
pub(crate) mod sheet;
mod sizes;
mod store;
#[cfg(test)]
mod tests;
#[cfg(test)]
pub(crate) mod testkit;
mod this_pc;

pub use node::{node_host, set_node_host, NodeHost};

use crate::compat::AreaEvent;
use crate::services::kit;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use rules::Tab;
use serde_json::{json, Value};
use store::{Store, View};

const STEM: &str = "homepool";

/// The tab as it stands.
struct Screen {
    store: Entity<Store>,
    /// The changes, this PC's activity, a key's lines for docker compose, and what each holds.
    logs: [Entity<w::LogView>; 3],
    changes: Vec<(String, bool)>,
    _sub: Subscription,
}

impl Screen {
    fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |s: &mut Screen, _, cx| { s.fill(cx); cx.notify() });
        let logs = ["Homepool changes", "This PC\u{2019}s activity", "Compose lines"].map(|l| cx.new(|cx| w::LogView::output(l, cx)));
        let mut s = Screen { store, logs, changes: vec![], _sub: sub };
        s.fill(cx);
        s
    }
    /// The logs' lines, put in when they are others than they have; and a
    /// handle for every key's row.
    fn fill(&mut self, cx: &mut Context<Self>) {
        let store = self.store.clone();
        let (changes, pc, compose) = store.update(cx, |s, cx| {
            let ids: Vec<String> = kit::arr(s.d(), "keys").iter().map(|k| kit::s(k, "id")).collect();
            s.rows.retain(|k, _| ids.contains(k));
            for id in ids { s.rows.entry(id).or_insert_with(|| cx.focus_handle()); }
            let key = if let View::Key(id) = &s.view { s.one("keys", id).map(key::compose) } else { None };
            (rules::changes(s.d(), &|a| s.project_name(a), s.now), s.pc.as_ref().map(this_pc::log_words), key)
        });
        if changes != self.changes {
            self.logs[0].update(cx, |v, cx| { v.clear(cx); for (l, bad) in &changes { v.append(&format!("{l}\n"), if *bad { w::LineKind::Bad } else { w::LineKind::Plain }, cx); } });
            self.changes = changes;
        }
        for (i, t) in [(1, pc), (2, compose)] { if let Some(t) = t { self.logs[i].update(cx, |v, cx| v.set(&t, cx)); } }
    }
}

/// Its parts, and what can be added.
fn bar(s: &Store, window: &mut Window, cx: &mut App) -> Div {
    let shown = Tab::shown(s.waiting());
    let on = shown.iter().position(|t| *t == s.tab()).unwrap_or(0);
    let tabs = shown.iter().map(|t| {
        // (Activity's is "history" on the web, which is not among the client's names: a clock.)
        let icon = match t { Tab::Requests => IconName::Bell, Tab::Networks => IconName::Network, Tab::Access => IconName::Key, Tab::Activity => IconName::Clock };
        let n = if *t == Tab::Requests { s.waiting().to_string() } else { String::new() };
        w::SegTab { icon: Some(icon), label: t.name().into(), count: n.into(), alert: *t == Tab::Requests }
    }).collect();
    let at = w::Anchor::of("hp-add-at", window, cx);
    let a = at.clone();
    w::page_bar().child(w::seg_tabs("hp-tabs", tabs, on, move |i, _, cx| store::set_tab(shown[i], cx))).child(w::bar_space())
        .when(s.data.is_some(), |d| d.child(div().relative().flex_none().child(at.measure()).child(w::small_button("hp-add", "Add", Some(IconName::Plus), w::Kind::Primary)
            .on_click(move |e, _, cx| w::open_menu(cx, w::Placement::BelowEnd(a.bounds()), add_rows(), w::MenuOpts { keyboard: e.is_keyboard(), opener: Some("hp-add".into()), ..Default::default() }, |id, window, cx| add(&id, window, cx))))))
}
fn add_rows() -> Vec<w::MenuRow> {
    vec![
        w::MenuRow::item("node", "A node").icon(IconName::Monitor).desc("A PC, a phone or a box that lends its connection"),
        w::MenuRow::item("network", "A network").icon(IconName::Network).desc("Where nodes are: Home, Ali\u{2019}s place, Office"),
        w::MenuRow::item("access", "Access").icon(IconName::Key).desc("For a chat, a project or a piece of software")]
}
fn add(what: &str, window: &mut Window, cx: &mut App) {
    match what { "node" => networks::add_node(window, cx), "network" => networks::add_net(window, cx), "access" => editor::open(editor::For::New, window, cx), _ => {} }
}

impl Render for Screen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("homepool");
        let (store, logs, n) = (self.store.clone(), self.logs.clone(), self.changes.len());
        let retry = || Some(w::act(|_, cx| store::load(None, cx)));
        let page = store.update(cx, |s, cx| -> AnyElement {
            if s.old {
                let none = w::empty_state("This server does not support Homepool").icon(Ico::Homepool).body("Update the server to use it.");
                return w::view_page("hp-old").section(none).into_any_element();
            }
            match &s.view {
                View::Edit => if let Some(e) = &s.edit { return e.clone().into_any_element(); },
                View::Key(id) => if let Some(k) = s.one("keys", id).cloned() {
                    let page = key::page(s, &k, &logs[2], window, cx);
                    return if s.error.is_empty() { page } else { page.notice(before(&s.error, retry())) }.into_any_element();
                },
                View::List => {}
            }
            let page = w::view_page("hp-page").scroll(&s.scroll).bar(bar(s, window, cx));
            if s.data.is_none() {
                return if s.error.is_empty() { page.section(div().flex().items_center().justify_center().py(T::S_6).child(w::spinner(T::SPIN))) } else { page.section(w::failed("hp-failed", s.error.clone(), retry())) }.into_any_element();
            }
            let sum = rules::sums(s.d());
            let stats = div().grid().grid_cols(sizes::SUM_COLS).gap(T::S_2)
                .child(w::stat("Nodes up", sum.up.to_string()).of(format!("of {}", sum.nodes))).child(w::stat("Keys in use", sum.used.to_string()).of(format!("of {}", sum.keys)))
                .child(w::stat("Data today", sum.today)).child(w::stat("Waiting for you", sum.waiting.to_string()));
            let body = match s.tab() { Tab::Requests => requests::view(s), Tab::Networks => networks::view(s, &logs[1], window, cx), Tab::Access => access::view(s, window, cx), Tab::Activity => activity::view(s, &logs[0], n) };
            let page = page.section(stats).section(div().flex().flex_col().gap(T::S_3).min_w_0().children(body));
            if s.error.is_empty() { page } else { page.notice(before(&s.error, retry())) }.into_any_element()
        });
        div().relative().size_full().when_some(self.store.read(cx).watch.as_ref(), |d, w| d.child(w.mark())).child(page)
    }
}
/// A load that failed, over what is still shown.
fn before(why: &str, retry: Option<w::Act>) -> w::notice::Notice { w::failed("hp-before", format!("{why}. What is shown is from before."), retry) }

// ─── The registry ───

pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != STEM { return None; }
    let store = store::ent(cx);
    let watch = w::watch(rules::EVERY, window, cx, |asked, cx| store::load(Some(asked), cx));
    store::quiet(cx, |s| s.watch = Some(watch));
    Some(cx.new(|cx| Screen::new(store, cx)).into())
}

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    if !store::read(cx, |s| s.shown) { return; }
    match e { AreaEvent::State(_) => store::sync(cx), AreaEvent::Connected(true) => { store::sync(cx); store::load(None, cx) } _ => {} }
}
pub fn on_project(_alias: &str, cx: &mut App) { if store::read(cx, |s| s.shown) { store::sync(cx) } }
pub fn on_signed_in(cx: &mut App) { if store::read(cx, |s| s.shown) { store::sync(cx); store::load(None, cx) } }
pub fn on_signed_out(cx: &mut App) { store::forget(cx); once::shut(cx); sheet::shut(cx); }
pub fn on_tab(tab: &str, cx: &mut App) { store::show(tab == STEM, cx); }

// ─── The driver ───

/// The driver's "ops:<name>" actions this screen knows (None: not mine).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let arg = |i: usize| args.get(i).map(|s| s.as_str()).unwrap_or("");
    let (a, b) = (arg(0), arg(1));
    match name.strip_prefix("homepool-")? {
        "load" => store::load(None, cx),
        "tab" => if let Some(t) = Tab::of(a) { store::set_tab(t, cx) },
        // node | network | access.
        "add" => add(a, window, cx),
        // rename | remove, id.
        "net" => networks::net_do(b, a, window, cx),
        // rename | reissue | remove | to:<network>, id.
        "node" => networks::node_do(b, a, window, cx),
        // open | edit | on | off | how | reissue | remove, id.
        "key" => access::do_it(b, a, window, cx),
        "back" => if store::read(cx, |s| s.view == View::Edit) { editor::leave(window, cx) } else { access::back(window, cx) },
        // approve | change | refuse, id.
        "request" => requests::do_it(b, a, window, cx),
        // share | log | stop | to:<network>.
        "pc" => this_pc::do_it(a, window, cx),
        // pool | node | key | pc, id, true | false.
        "toggle" => store::flip(a, b, arg(2) == "true", cx),
        // A field of the open form and what goes in it; ok, cancel.
        "sheet" => return Some(json!({ "ok": sheet::drive(a, b, window, cx) })),
        // A row of the access page and what goes in it; ok.
        "edit" => { let e = store::read(cx, |s| s.edit.clone())?; let (a, b) = (a.to_string(), b.to_string()); e.update(cx, |e, cx| e.drive(&a, &b, window, cx)) }
        // done | copy | the name of a row to copy.
        "once" => { let t = once::drive(a, window, cx); return Some(json!({ "ok": t.is_some(), "text": t })) }
        // What this PC's node says of itself ("" for none): for a picture.
        "pc-is" => { set_node_host(cx, std::rc::Rc::new(this_pc::StandIn(std::cell::RefCell::new(serde_json::from_str(a).unwrap_or(Value::Null))))); store::read_pc(cx) }
        // Whether the server runs on this PC, whatever its address says.
        "local" => { store::quiet(cx, |s| s.said_local = Some(a == "true")); store::sync(cx) }
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// The driver's view of this screen.
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let (sheet, once, modal) = (sheet::props(cx), once::props(cx), once::busy(cx));
    let e = store::ent(cx);
    let s = e.read(cx);
    let (d, now, proj) = (s.d(), s.now, |a: &str| s.project_name(a));
    let node = |n: &rules::Node| json!({ "id": n.id, "name": n.name, "net": n.net, "dot": n.dot, "ip": n.ip, "sub": n.sub, "today": n.today, "on": s.on("node", &n.id, n.on), "mobile": n.mobile.as_ref().map(|m| json!([m.used, m.cap, m.over])) });
    let sum = rules::sums(d);
    let pc = s.pc.as_ref().map(|p| json!({ "is": s.pc_is().map(|i| format!("{i:?}")), "on": rules::pc_on(p), "state": rules::pc_state(p).1, "line": rules::pc_line(p, &|i| rules::net_name(d, i), now), "log": s.pc_log.then(|| this_pc::log_words(p)), "known": s.me().is_some() }));
    let (view, key) = match &s.view { View::List => ("list", ""), View::Key(id) => ("key", id.as_str()), View::Edit => ("edit", "") };
    json!({
        "shown": s.shown, "polling": s.watch.is_some() && s.shown, "state": if s.old { "old" } else if s.data.is_some() { "data" } else if s.error.is_empty() { "loading" } else { "error" }, "error": s.error,
        "tab": s.tab().key(), "view": view, "key": key, "how": s.how_open(key), "tabs": Tab::shown(s.waiting()).iter().map(|t| t.name()).collect::<Vec<_>>(), "waiting": s.waiting(),
        "sum": { "up": sum.up, "nodes": sum.nodes, "used": sum.used, "keys": sum.keys, "today": sum.today }, "pc": pc,
        "nets": rules::nets(d, now).iter().map(|n| json!({ "id": n.id, "name": n.name, "dot": n.dot, "word": n.word, "on": n.on.map(|o| s.on("pool", "pool", o)), "body": n.body, "bad": n.bad, "nodes": n.nodes.iter().map(node).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        "loose": rules::loose(d, now).iter().map(node).collect::<Vec<_>>(),
        "keys": kit::arr(d, "keys").into_iter().map(|k| { let k = rules::key(d, k, &proj, now); json!({ "id": k.id, "name": k.name, "who": k.who, "dot": k.exit.dot.key(), "exit": k.exit.word, "sub": k.sub, "today": k.today, "used": k.used, "on": s.on("key", &k.id, k.on) }) }).collect::<Vec<_>>(),
        "requests": rules::pending(d).into_iter().map(|r| json!({ "id": kit::s(r, "id"), "title": rules::asked_title(r), "from": rules::asked_from(r, &proj, now), "nets": rules::nets_of(d, r), "reason": kit::s(r, "reason"), "busy": s.busy.contains(&kit::s(r, "id")) })).collect::<Vec<_>>(),
        "answered": rules::answered(d, &proj, now).into_iter().map(|(id, _, t, sub, said)| json!({ "id": id, "title": t, "sub": sub, "said": said })).collect::<Vec<_>>(),
        "log": rules::changes(d, &proj, now), "edit": s.edit.as_ref().filter(|_| s.view == View::Edit).map(|e| e.read(cx).props(cx)), "sheet": sheet, "once": once, "modal": modal,
    })
}
