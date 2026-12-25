//! Workers (the Workers tab): the owner's PCs that do heavy work for this
//! server (docs/build/redesign-8-4b.md 13; the web's
//! app/vendor/crundi-workers.js and workers.css). The list beside one PC's
//! page: what it is and may do, what Crundi keeps on it and cleaning that up,
//! its jobs, a terminal on it, its key.
//!
//! `store` holds and asks; the rules and the words are `crundi_core::workers`,
//! which the web's and Android's fixture holds. Nothing is removed on a guess:
//! what a removal asks and sends is `Removal`, there.

mod clean;
mod dialogs;
mod in_view;
mod jobs;
mod kit;
mod list;
mod page;
mod sizes;
mod storage;
mod store;
mod term;
#[cfg(test)]
mod tests;

use crate::{compat::AreaEvent, services::kit as val};
use crundi_core::workers as rules;
use crundi_shell::caps;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// The tab as it stands: the bar over the list and the page.
struct Screen { store: Entity<store::Store>, bar: Entity<list::Bar>, list: Entity<list::List>, page: Entity<page::Page>, _subs: [Subscription; 2] }

impl Render for Screen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("workers");
        let s = self.store.read(cx);
        let full = || StyleRefinement::default().size_full();
        let open = s.open().is_some();
        let (list, page) = (AnyView::from(self.list.clone()), open.then(|| AnyView::from(self.page.clone())));
        let mut cols = w::cols("workers-cols", open, &s.list_scroll, move |_, _, _| list.cached(full()), move |_, _, _| div().size_full().children(page.map(|p| p.cached(full()))))
            .list_w(T::COLS_WIDE).bar(AnyView::from(self.bar.clone()).cached(StyleRefinement::default().w_full().h(T::H_ROW))).list_scrolls();
        if let Some(h) = &s.back_to { cols = cols.back_to(h); }
        div().relative().flex().flex_col().size_full().bg(T::bg0())
            // How wide it stands, told once it is laid out.
            .child(canvas(|b, _, cx| { let wide = w::cols_beside(b.size.width); cx.defer(move |cx| store::set_wide(wide, cx)); }, |_, _, _, _| {}).absolute().size_full())
            .child(cols)
    }
}

// ─── The registry ───

pub fn view(tab: &str, _window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != "workers" { return None; }
    let (store, caps) = (store::ent(cx), caps::entity(cx));
    Some(cx.new(|cx| {
        // The frame is another only when a page opens or goes.
        let of = |s: &store::Store| (s.open().is_some(), s.wide, s.back_to.clone());
        let mut stood = of(store.read(cx));
        Screen {
            bar: cx.new(|cx| list::Bar::new(store.clone(), cx)),
            list: cx.new(|cx| list::List::new(store.clone(), cx)),
            page: cx.new(|cx| page::Page::new(store.clone(), cx)),
            _subs: [cx.observe(&store, move |_, s, cx| { let now = of(s.read(cx)); if now != stood { stood = now; cx.notify(); } }), cx.observe(&caps, |_, _, cx| cx.defer(store::sync_caps))],
            store,
        }
    }).into())
}

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::Connected(on) => store::link(*on, cx),
        // (Over the socket, or the event stream: the same words.)
        AreaEvent::Ws("workers", _) | AreaEvent::Server("workers", _) => store::soon(cx),
        AreaEvent::Ws("worker-storage", v) | AreaEvent::Server("worker-storage", v) => store::pushed(v, cx),
        AreaEvent::Ws(ty, v) if ty.starts_with("worker-term-") => { term::take(ty, v, cx); }
        _ => {}
    }
}
pub fn on_project(_alias: &str, _cx: &mut App) {}
pub fn on_signed_in(cx: &mut App) { if store::read(cx, |s| s.shown) { store::load(cx); } }
pub fn on_signed_out(cx: &mut App) { dialogs::shut(cx); store::forget(cx); }
pub fn on_tab(tab: &str, cx: &mut App) { store::show(tab == "workers", cx); }

// ─── The driver ───

fn arg(args: &[String], i: usize) -> &str { args.get(i).map(|s| s.as_str()).unwrap_or("") }

/// The driver's "ops:workers-*" actions (None: not mine).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let (a, b) = (arg(args, 0), arg(args, 1));
    let open = store::read(cx, |s| s.sel.clone()).unwrap_or_default();
    match name.strip_prefix("workers-")? {
        "load" => store::load(cx),
        // id: its page. Back to the list.
        "open" => store::open(a, cx),
        "back" => store::back(cx),
        "add" => store::add(cx),
        "add-close" => store::add_close(cx),
        "measure" => store::measure(&open, cx),
        // copy, "true" or "false".
        "choose" => store::choose(&open, a, b != "false", cx),
        "choose-none" => store::choose_none(&open, cx),
        // One of `page::SWITCHES`, "true" or "false"; minutes.
        "set" => store::set(page::SWITCHES.into_iter().find(|k| *k == a)?, b == "true", cx),
        "away" => store::set_away(a.parse().unwrap_or(0), cx),
        "job" => store::open_job(a, cx),
        "job-cancel" => store::cancel_job(a, cx),
        "history" => store::read_history(cx),
        "term" => term::open(&open, cx),
        "term-close" => term::close(cx),
        "term-type" => term::type_in(a, cx),
        "clean-seen" => { let req = store::read(cx, |s| s.storage.get(&open).map(|v| val::s(&v["clean"], "req"))).unwrap_or_default(); store::put_away(&req, cx) }
        "reissue" => store::reissue(cx),
        // The questions: over the page, or over the copies named.
        "ask" => match a {
            "rename" => dialogs::rename(window, cx),
            "labels" => dialogs::labels(window, cx),
            "revoke" => dialogs::revoke(window, cx),
            "remove" => dialogs::remove(window, cx),
            "free" => dialogs::free(window, cx),
            "own" => dialogs::own(window, cx),
            "caches" => { let ids = &args[1..]; dialogs::caches((!ids.is_empty()).then_some(ids), window, cx) }
            "copies" => dialogs::copies(&args[1..], window, cx),
            _ => return None,
        },
        "sheet" => dialogs::drive(a, b, window, cx),
        // What a copy's menu offers.
        "menu" => { let rows = store::read(cx, |s| storage::menu_rows(s, &open, a)); return Some(json!(rows.iter().map(|r| json!({ "id": r.id, "label": r.label.to_string(), "desc": r.desc.to_string(), "value": r.value.to_string(), "off": r.off })).collect::<Vec<_>>())); }
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// This screen's part of the area's state (`areas.ops.workers`).
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let e = store::ent(cx);
    let s = e.read(cx);
    let rows: Vec<Value> = s.pcs().iter().map(|pc| { let m = rules::row_model(pc, s.storage.get(&val::s(pc, "id")), s.now); json!({ "id": m.id, "dot": m.dot.key(), "name": m.name, "sub": m.sub, "rt": m.rt }) }).collect();
    json!({
        "shown": s.shown, "wide": s.wide, "loaded": s.list.is_some(), "error": s.error.as_ref().map(|e| match e { w::LoadError::Missing => "missing".to_string(), w::LoadError::Said(t) => t.to_string() }),
        "rows": rows, "sel": s.open().map(|w| val::s(w, "id")),
        "adding": s.adding.as_ref().map(|a| json!({ "code": a.code, "until": rules::clock(a.expires) })), "waiting": s.codes_waiting().into_iter().map(|c| c.0).collect::<Vec<_>>(),
        "page": page::props(s), "scroll": f32::from(s.page_scroll.offset().y), "sheet": dialogs::props(cx),
        "screen": s.term.shell.as_ref().map(|t| t.0.read(cx).text()),
    })
}
