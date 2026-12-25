//! The Services tab: the list beside one service's page (`crundi-services.js`,
//! services.css). Its services and who may do what to them, how each is
//! reached from outside, the forwards no service shows, and the figures of
//! those that run.
//!
//! `store` holds and asks; `rules` has the pure rules; `list` and `page` draw,
//! each told by the store; a figure is a leaf that redraws alone. The form
//! that adds a forward (`forward_form`) is Docker's, Info's and Homepool's too.

mod choice;
pub(crate) mod forward_form;
mod forwards;
pub(crate) mod kit;
mod list;
mod page;
mod reach;
mod register;
mod rules;
mod sizes;
mod store;
#[cfg(test)]
mod tests;

use crate::compat::AreaEvent;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use rules::*;
use serde_json::{json, Value};

/// The tab as it stands: the bar over the list and the page.
struct Screen { store: Entity<store::Store>, bar: Entity<list::Bar>, list: Entity<list::List>, page: Entity<page::Page>, _sub: Subscription }

impl Render for Screen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("services");
        let s = self.store.read(cx);
        let full = || StyleRefinement::default().size_full();
        let (list, page) = (AnyView::from(self.list.clone()), s.open().is_some().then(|| AnyView::from(self.page.clone())));
        let mut cols = w::cols("services-cols", s.sel.is_some(), &s.list_scroll, move |_, _, _| list.cached(full()), move |_, _, _| div().size_full().children(page.map(|p| p.cached(full()))))
            .bar(AnyView::from(self.bar.clone()).cached(StyleRefinement::default().w_full().h(T::H_ROW))).list_scrolls();
        cols = cols.list_w(T::COLS_WIDE);
        if let Some(h) = &s.back_to { cols = cols.back_to(h); }
        div().relative().flex().flex_col().size_full().when_some(s.watch.as_ref(), |d, w| d.child(w.mark()))
            // How wide it stands, told once it is laid out.
            .child(canvas(|b, _, cx| {
                let wide = w::cols_beside(b.size.width);
                let lines = !wide && b.size.width >= sizes::LINES_FROM;
                cx.defer(move |cx| store::set_shape(wide, lines, cx));
            }, |_, _, _, _| {}).absolute().size_full())
            .child(cols)
    }
}

// ─── The registry ───

pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != "services" { return None; }
    let store = store::ent(cx);
    let watch = w::watch(store::EVERY, window, cx, store::ask_stats);
    store::quiet(cx, |s| s.watch = Some(watch));
    Some(cx.new(|cx| Screen {
        bar: cx.new(|cx| list::Bar::new(store.clone(), cx)),
        list: cx.new(|cx| list::List::new(store.clone(), cx)),
        page: cx.new(|cx| page::Page::new(store.clone(), cx)),
        _sub: cx.observe(&store, |_, _, cx| cx.notify()),
        store,
    }).into())
}

fn load_if_shown(cx: &mut App) { if store::read(cx, |s| s.shown) { store::load(cx); } }

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::State(v) => store::pushed(v, cx),
        AreaEvent::Connected(true) => { store::quiet(cx, |s| s.options_old = true); load_if_shown(cx) }
        _ => {}
    }
}
pub fn on_project(_alias: &str, cx: &mut App) { store::sync_projects(cx); load_if_shown(cx); }
pub fn on_signed_in(cx: &mut App) { store::sync_projects(cx); load_if_shown(cx); }
pub fn on_signed_out(cx: &mut App) { store::forget(cx); forward_form::shut(cx); }
pub fn on_tab(tab: &str, cx: &mut App) { store::show(tab == "services", cx); }

// ─── The driver ───

fn arg(args: &[String], i: usize) -> &str { args.get(i).map(|s| s.as_str()).unwrap_or("") }

/// The driver's "ops:<name>" actions this screen knows (None: not mine).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let (a, b) = (arg(args, 0), arg(args, 1));
    match name.strip_prefix("services-")? {
        "load" => store::load(cx),
        // key: its page. Back to the list. Every project's, or the open one's.
        "open" => store::open(a, cx),
        "back" => store::back(cx),
        "scope" => store::set_scope(a == "all", cx),
        "register-open" => register::open(window, cx),
        "register-cancel" => { w::ask_answer(false, None, window, cx); }
        // name, command, cwd, stop command, port; then Register.
        "register" => { register::open_with(args, window, cx); w::ask_answer(true, None, window, cx); }
        // start | stop | restart | logs | port | delete, key.
        "act" => list::do_it(b, a, window, cx),
        // key, off | tunnel | subdomain | path.
        "expose" => reach::expose(a, b, window, cx),
        // The forward form's fields and buttons.
        "edit-name" => forward_form::drive("name", a, window, cx),
        "edit-port" => forward_form::drive("port", a, window, cx),
        "edit-mode" => forward_form::drive("mode", a, window, cx),
        "edit-public" => forward_form::drive("public", a, window, cx),
        "edit-watch" => forward_form::drive("watch", a, window, cx),
        "edit-project" => forward_form::drive("project", a, window, cx),
        "edit-save" => forward_form::drive("save", "", window, cx),
        "edit-cancel" => forward_form::drive("cancel", "", window, cx),
        // port (0: asked for), project: the form as Docker and Info open it.
        "add-forward" => forward_form::open(forward_form::Opts { port: a.parse().unwrap_or(0), project: b.into(), ..Default::default() }, std::rc::Rc::new(|_, cx| store::load(cx)), window, cx),
        // open | copy | project | watch | remove, host.
        "fwd-act" => forwards::do_it(b, a, window, cx),
        "fwd-remove" => forwards::ask_remove(a, window, cx),
        // host, alias ("" none).
        "fwd-project" => forwards::set_project(a, b, None, cx),
        "open-url" => store::open_url(a, cx),
        _ => return None,
    }
    Some(json!({ "ok": true }))
}

/// The driver's view of this screen.
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let form = forward_form::props(cx);
    let e = store::ent(cx);
    let s = e.read(cx);
    let cards: Vec<Value> = s.view().map(|x| {
        let ((dot, word), now, u) = (state_of(x, s.act(&x.key)), reach(x, &s.forwards), s.usage.get(&x.key));
        json!({ "key": x.key, "name": x.name, "project": s.project_name(&x.alias), "status": word, "tone": dot, "running": x.running(), "command": x.command, "since": s.since.get(&x.key), "mayEdit": s.may_edit(x),
            "cpu": pct(u.and_then(|u| u.cpu)), "mem": bytes(u.and_then(|u| u.mem)), "measured": u.map(Usage::measured), "port": x.port,
            "mode": if now.mode.is_empty() { "off" } else { now.mode }, "link": now.url, "public": now.public, "stateWord": now.words, "fwdHost": now.fwd.map(|f| f.host),
            "log": s.logs.get(&x.key).and_then(|l| l.lines.as_ref()).map(|l| l.join("\n").chars().take(400).collect::<String>()) })
    }).collect();
    let others: Vec<Value> = s.loose().iter().map(|f| json!({ "host": f.host, "url": f.url, "port": f.port, "public": f.public, "project": f.project, "watch": f.watch })).collect();
    let (on, all) = count(s.view());
    json!({
        "shown": s.shown, "loaded": s.list.is_some(), "loading": s.loading, "error": s.error.as_ref().map(|e| match e { w::LoadError::Missing => "missing".to_string(), w::LoadError::Said(t) => t.to_string() }),
        "count": format!("{on} of {all} running"), "all": s.mixed(), "wide": s.wide, "sel": s.open().map(|x| x.key.clone()), "note": s.note.as_ref().map(|n| n.text.to_string()),
        "regOpen": s.registering, "form": form, "cards": cards, "others": others, "polling": s.watch.as_ref().is_some_and(|w| w.asking(cx)),
        "lastUrl": s.last_url, "projects": s.projects.iter().map(|p| p.0.clone()).collect::<Vec<_>>(),
    })
}
