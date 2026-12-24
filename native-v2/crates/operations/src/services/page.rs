//! A service's page (`drawPage`): what it is and since when, what it runs and
//! where, its figures, how it is reached, its containers and its log.

use super::{kit, list, reach, rules::*, sizes, store::{self, Store}};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;
use std::{cell::Cell, rc::Rc};

pub struct Page {
    store: Entity<Store>,
    log: Entity<w::LogView>,
    /// What the log shows: whose, and its lines.
    logged: Option<(String, store::Log, bool)>,
    ways: [FocusHandle; 4],
    log_at: ScrollAnchor,
    /// How long the open one has been up (its own leaf: a minute's change redraws it alone).
    up: Entity<Up>,
    _sub: Subscription,
}

impl Page {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |p: &mut Page, _, cx| {
            // No time shown any more (Back, or it stopped): the leaf's
            // minute passes without a frame.
            let timed = { let s = p.store.read(cx); s.open().is_some_and(|x| s.since.contains_key(&x.key)) };
            if !timed { p.up.read(cx).seen.set(false); }
            p.fill(cx);
            cx.notify()
        });
        let at = ScrollAnchor::for_handle(store.read(cx).page_scroll.clone());
        let up = cx.new(|_| Up { key: String::new(), since: 0, seen: Rc::new(Cell::new(false)), armed: Rc::new(Cell::new(false)) });
        let mut p = Page { log: cx.new(|cx| w::LogView::output("Log", cx)), logged: None, ways: std::array::from_fn(|_| cx.focus_handle()), log_at: at, up, _sub: sub, store };
        p.fill(cx);
        p
    }

    /// The log's lines, put in when they are others than it has.
    fn fill(&mut self, cx: &mut Context<Self>) {
        let s = self.store.read(cx);
        let Some(x) = s.open() else { return };
        let mut l = s.logs.get(&x.key).cloned().unwrap_or_default();
        l.settled();
        let now = Some((x.key.clone(), l, x.running()));
        if self.logged == now { return; }
        self.logged = now.clone();
        let Some((_, l, running)) = now else { return };
        self.log.update(cx, |v, cx| {
            v.clear(cx);
            if !l.error.is_empty() { return v.append(&format!("{}\n", l.error), w::LineKind::Bad, cx); }
            let Some(lines) = l.lines else { return };
            if lines.is_empty() { return v.append(if running { "(nothing logged yet)\n" } else { "(no log: it has not run since Crundi started)\n" }, w::LineKind::Plain, cx); }
            for line in &lines { let (t, bad) = log_line(line); v.append(&format!("{t}\n"), if bad { w::LineKind::Bad } else { w::LineKind::Plain }, cx); }
        });
    }
}

/// Asked first: it is stopped and taken off the list.
pub fn ask_delete(key: &str, window: &mut Window, cx: &mut App) {
    let Some(x) = store::read(cx, |s| s.svc(key).cloned()) else { return };
    let f = w::form::Form { title: format!("Delete {}?", x.name).into(), intro: "It is stopped and taken off this list. Its project and files stay.".into(), ok: "Delete".into(), danger: true, ..Default::default() };
    let f = kit::with_icon(f, IconName::Trash);
    w::form(window, cx, f, move |_, reply, _, cx| {
        let (path, x) = (format!("/api/services/{}/delete", kit::enc(&x.key)), x.clone());
        kit::go(cx, move |api| kit::meant(api.post(&path, &json!({}))), move |r, cx| {
            match r {
                Err(e) => return reply.refused(kit::why(&e), None, cx),
                Ok(_) => { kit::with_window(cx, |window, cx| reply.done(window, cx)); kit::ok(cx, &format!("Deleted {}", x.name)); }
            }
            store::upd(cx, |s, _| if s.sel.as_ref() == Some(&x.key) { s.sel = None; });
            store::load(cx);
        });
    }, |_, _, _| {});
}

/// A fact's row, as `w::kv`'s, whose value is drawn and may have tools at its
/// end. 4a: goes once `w::kv_row` takes an element.
pub fn fact(key: &'static str, name: impl IntoElement, value: impl IntoElement, tools: Option<AnyElement>, tip: &'static str) -> Stateful<Div> {
    w::tip(div().id(key), tip).flex().items_start().gap(T::S_3).min_w_0().min_h(sizes::FACT_MIN_H).py(sizes::FACT_PY).px(T::S_3).text_size(T::TX_DESC).line_height(relative(T::LH))
        .child(div().flex_none().w(T::KV_KEY_W).text_color(T::t2()).child(name))
        .child(div().flex_1().min_w_0().child(value))
        .children(tools.map(|t| div().flex_none().mt(-T::S_05).mr(-T::S_1).mb(sizes::FACT_TOOLS_MB).child(t)))
}

/// A section under its name, 4 apart (services.css `.sv-sect`).
pub fn titled(name: impl IntoElement, card: impl IntoElement) -> Div { div().child(name).child(div().mt(-T::S_1).child(card)) }

/// A figure and its line on the page ("—" for nothing known). Its line alone
/// says that it is past its limit.
pub fn meter(f: &w::Fig) -> Div {
    div().flex().items_center().justify_between().gap(T::S_3).font_family(T::MONO_DS)
        .child(if f.words.is_empty() { "—".into() } else { f.words.clone() }).children(w::figure_line(f))
}

/// A figure whose words are a service's, over a hairline but the first.
fn ruled(i: usize, d: Stateful<Div>) -> Stateful<Div> { d.when(i > 0, |d| d.border_t_1().border_color(T::line())) }

fn who(s: &Store, x: &Svc) -> String {
    match (s.guest, x.by_collaborator, x.mine) {
        (false, true, _) => format!("Added by {}", if x.by_name.is_empty() { "an outside collaborator" } else { &x.by_name }),
        (false, false, _) => String::new(),
        (true, _, true) => "Added by you".into(),
        (true, _, false) => "Added by the owner: you can start and stop it and read its log".into(),
    }
}

/// How long it has been up, in the web's words ("2h 3m"): drawn again once a
/// minute after it started, and only while it is on screen (a tick finds it
/// painted since the last one, or stops; painting it starts it again).
pub struct Up { key: String, since: i64, seen: Rc<Cell<bool>>, armed: Rc<Cell<bool>> }

impl Render for Up {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("services-up");
        let (since, seen, armed, me) = (self.since, self.seen.clone(), self.armed.clone(), cx.weak_entity());
        div().relative().flex_none().whitespace_nowrap().child(up_words(w::elapsed::now_ms() - since))
            .child(canvas(|_, _, _| {}, move |b, _, window, cx| {
                if b.intersect(&window.visible_mask()).is_empty() { return; }
                seen.set(true);
                if armed.replace(true) { return; }
                let (seen, armed, me) = (seen.clone(), armed.clone(), me.clone());
                // At the next whole minute it has been up, when "2h 3m" turns.
                let wait = 60_000 - (w::elapsed::now_ms() - since).rem_euclid(60_000) + 5;
                cx.spawn(async move |cx: &mut AsyncApp| {
                    cx.background_executor().timer(std::time::Duration::from_millis(wait as u64)).await;
                    armed.set(false);
                    if seen.replace(false) { let _ = me.update(cx, |_, cx| cx.notify()); }
                }).detach();
            }).absolute().inset_0())
    }
}

/// Its dot, its word, since when, and who added it.
fn head(s: &Store, x: &Svc, told: bool, up: &Entity<Up>) -> Div {
    let (dot, word) = state_of(x, s.act(&x.key));
    // (`told`: an older server does not say who added it, and then neither do we.)
    let who = if told { who(s, x) } else { String::new() };
    let since = s.since.get(&x.key).filter(|_| x.running() && s.act(&x.key).is_none()).copied();
    let said = match since { Some(_) => format!("{word}, up "), None if x.failed() && s.act(&x.key).is_none() => format!("{word}: it ended with an error. Its log says why."), None => word.into() };
    div().flex().items_center().gap(T::S_3).min_w_0().child(w::status_dot(dot, false))
        .child(div().flex().flex_wrap().min_w_0().text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2())
            .child(w::find::mark(said.clone())).child(said).children(since.map(|_| up.clone())).when(!who.is_empty(), |d| d.child(div().min_w_0().child(format!("\u{a0}\u{b7} {who}")))))
}

/// Start, or Stop with Restart beside the list, and the rest behind "…".
fn bar(s: &Store, x: &Svc, window: &mut Window, cx: &mut App) -> Div {
    let busy = s.act(&x.key);
    let to = |a: Act| { let k = x.key.clone(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| store::act(&k, a, cx) };
    let small = w::Ctl::Small;
    let acts: Vec<AnyElement> = if x.running() {
        let stop = if busy.is_some() { w::busy("services-stop", "Stop", w::Kind::Default, small) } else { w::small_button("services-stop", "Stop", Some(IconName::Square), w::Kind::Default).on_click(to(Act::Stop)) };
        let again = s.wide.then(|| w::disabled(w::small_button("services-restart", "Restart", Some(IconName::RefreshCw), w::Kind::Default), busy.is_some()).on_click(to(Act::Restart)).into_any_element());
        [stop.into_any_element()].into_iter().chain(again).collect()
    } else {
        vec![if busy.is_some() { w::busy("services-start", "Start", w::Kind::Primary, small) } else { w::small_button("services-start", "Start", Some(IconName::Play), w::Kind::Primary).on_click(to(Act::Start)) }.into_any_element()]
    };
    w::page_bar()
        .when(!s.wide, |d| d.child(w::icon_button("services-back", IconName::ArrowLeft, "Back to the services").on_click(|_, _, cx| store::back(cx))))
        .child(div().min_w_0().child(w::crumbs("services-here", None, vec![w::crumb_here(x.name.clone())])))
        .child(w::bar_space()).children(acts).child(list::menu(&x.key, &x.name, "page").button(window, cx))
}

impl Render for Page {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("services-page");
        let store = self.store.clone();
        let me = cx.weak_entity();
        let told = crundi_shell::caps::has(cx, "service-created-by") != Some(false);
        let since = { let s = store.read(cx); s.open().and_then(|x| s.since.get(&x.key).map(|t| (x.key.clone(), *t))) };
        // Another service, or a new start: drawn now. A start read a little
        // nearer the truth (the words are whole seconds or minutes) is drawn
        // at the leaf's next minute, as everything else of it.
        if let Some((k, t)) = since.filter(|(k, t)| { let u = self.up.read(cx); *k != u.key || *t != u.since }) {
            self.up.update(cx, |u, cx| {
                let anew = k != u.key || t > u.since + 2000 || u.since - t >= 60_000;
                u.key = k; u.since = t;
                if anew { cx.notify(); }
            });
        }
        let up = self.up.clone();
        store.update(cx, |s, cx| {
            let Some(x) = s.open().cloned() else { return div().into_any_element() };
            if std::mem::take(&mut s.to_log) {
                // Laid out with its log first, then the page goes to it.
                let at = self.log_at.clone();
                window.on_next_frame(move |window, cx| { at.scroll_to(window, cx); window.on_next_frame(move |_, cx| { let _ = me.update(cx, |_, cx| cx.notify()); }); let _ = me; });
            }
            let on = x.running();
            let u = s.usage.get(&x.key).cloned().unwrap_or_default();
            let mut facts = vec![w::kv_row("Project", s.project_name(&x.alias)).words(), w::kv_row("Command", x.command.clone()).copy()];
            if !x.folder.is_empty() { facts.push(w::kv_row("Folder", x.folder.clone()).copy()); }
            facts.push(if x.port != 0 { w::kv_row("Port", x.port.to_string()) } else { w::kv_row("Port", "Not set").words() });
            let measured = u.measured();
            if on && !measured.is_empty() { let r = w::kv_row("Measured", measured); facts.push(if u.ctrs.is_some() { r.words() } else { r }); }
            let mut page = w::view_page("services-page").scroll(&s.page_scroll).alone(!s.wide).bar(bar(s, &x, window, cx))
                .section(head(s, &x, told, &up)).section(w::list_card().block(w::kv("services-facts", facts)));
            if !s.wide { page = page.back(|_, cx| store::back(cx)); }
            let figs = s.figs.get(&x.key).cloned();
            if let Some(f) = &figs {
                let mem = if u.ctrs.is_some() { "Total across the containers this service started" } else { "Resident memory across the whole process tree" };
                page = page.section(titled(w::sect("services-usage", "Usage"), w::list_card().block(div().flex().flex_col()
                    .child(ruled(0, fact("services-cpu", "CPU", f.cpu_line.clone(), None, "Share of one CPU core, as top reports it")))
                    .child(ruled(1, fact("services-mem", "Memory", f.mem_line.clone(), None, mem))))));
            }
            page = page.section(reach::section(s, &x, &self.ways, window));
            if let Some(f) = figs.filter(|f| !f.ctrs.is_empty()) {
                page = page.section(titled(w::sect("services-ctrs", "Containers").n(f.ctrs.len()), w::list_card().block(div().flex().flex_col()
                    .children(f.ctrs.iter().enumerate().map(|(i, (name, fig))| ruled(i, div().id(i)).child(fact("services-ctr", div().font_family(T::MONO_DS).truncate().child(name.clone()), fig.clone(), None, "")))))));
            }
            let (k, reading) = (x.key.clone(), s.logs.get(&x.key).is_some_and(|l| l.busy));
            let again = if reading { w::busy("services-log-again", "Refresh", w::Kind::Ghost, w::Ctl::Small) } else { w::small_button("services-log-again", "Refresh", Some(IconName::RefreshCw), w::Kind::Ghost).on_click(move |_, _, cx| store::read_log(&k, cx)) };
            page.section(div().id("services-log-at").anchor_scroll(Some(self.log_at.clone())).child(titled(w::sect("services-log", "Log").right(again), w::output_box(&self.log)))).into_any_element()
        })
    }
}
