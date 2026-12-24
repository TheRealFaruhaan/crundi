//! The bar over the tab, and the list: a row for each service, the forwards
//! no service shows under them (`drawBar`, `drawList`, `drawForwards`).

use super::{choice::{choice, Item}, forwards, reach, register, rules::*, store::{self, Store}};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

// ─── The bar ───

pub struct Bar { store: Entity<Store>, scope: [FocusHandle; 2], _sub: Subscription }

impl Bar {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self { Bar { _sub: cx.observe(&store, |_, _, cx| cx.notify()), scope: [cx.focus_handle(), cx.focus_handle()], store } }
}

impl Render for Bar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("services-bar");
        let s = self.store.read(cx);
        let (on, all) = count(s.view());
        let scope = (!s.project.is_empty()).then(|| {
            let items = vec![Item { label: s.project_name(&s.project).into(), off: false, tip: "".into() }, Item { label: "All projects".into(), off: false, tip: "".into() }];
            choice("services-scope", "Which services", items, s.all as usize, &self.scope, |i, _, cx| store::set_scope(i == 1, cx), window)
        });
        w::page_bar().text_size(T::TX).line_height(relative(T::LH))
            .child(div().flex_none().font_weight(T::W_500).child(w::find::mark("Services")).child("Services"))
            .when(all > 0, |d| d.child(w::bar_meta(vec![vec![w::mono(on.to_string()).text(" of ").mono(all.to_string()).text(" running")]])))
            .children(scope)
            .child(w::bar_space())
            .child(w::small_button("services-add", "Add", Some(IconName::Plus), w::Kind::Primary).tooltip("Register a service").on_click(|_, window, cx| register::open(window, cx)))
    }
}

// ─── The list ───

pub struct List { store: Entity<Store>, _sub: Subscription }

impl List {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self { List { _sub: cx.observe(&store, |_, _, cx| cx.notify()), store } }
}

/// What can be done with a service, from its row and from its page.
pub fn menu(key: &str, name: &str, place: &'static str) -> w::RowMenu {
    let (k, k2) = (key.to_string(), key.to_string());
    w::row_menu(ElementId::Name(format!("services-menu-{place}-{key}").into()), name, move |cx| store::read(cx, |s| s.svc(&k).map(|x| menu_rows(x, s.may_edit(x))).unwrap_or_default()),
        move |id, window, cx| do_it(&k2, &id, window, cx)).tip(format!("What to do with {name}"))
}

fn menu_rows(x: &Svc, may: bool) -> Vec<w::MenuRow> {
    const THEIRS: &str = "Only for services you added";
    let guard = |r: w::MenuRow| if may { r } else { w::cannot(r, THEIRS) };
    let restart = w::MenuRow::item("restart", "Restart").icon(IconName::RefreshCw);
    vec![
        if x.running() { w::MenuRow::item("stop", "Stop").icon(IconName::Square) } else { w::MenuRow::item("start", "Start").icon(IconName::Play) },
        if x.running() { restart } else { w::cannot(restart, "It is not running") },
        guard(w::MenuRow::item("port", "Port…").icon(IconName::Globe).value(if x.port != 0 { x.port.to_string() } else { String::new() }).sep()),
        w::MenuRow::item("logs", "Log").icon(IconName::FileText),
        guard(w::MenuRow::item("delete", "Delete…").icon(IconName::Trash).danger().sep()),
    ]
}

/// One of them, by its name (the menu's, the driver's `services-act`).
pub fn do_it(key: &str, what: &str, window: &mut Window, cx: &mut App) {
    if let Some(a) = Act::of(what) { return store::act(key, a, cx); }
    // Another's service is not theirs to change, by the menu or without it.
    if matches!(what, "port" | "delete") && !store::read(cx, |s| s.svc(key).is_some_and(|x| s.may_edit(x))) { return; }
    match what {
        "port" => reach::ask_port(key, window, cx),
        "logs" => { store::quiet(cx, |s| s.to_log = true); store::open(key, cx); }
        "delete" => super::page::ask_delete(key, window, cx),
        _ => {}
    }
}

/// Start or Stop, 24: waits while something asked of it is on its way.
fn toggle(x: &Svc, busy: bool) -> impl IntoElement {
    let (icon, act, word) = if x.running() { (IconName::Square, Act::Stop, "Stop") } else { (IconName::Play, Act::Start, "Start") };
    let k = x.key.clone();
    w::disabled(w::row_icon_button(("services-toggle", 0usize), icon, format!("{word} {}", x.name)), busy).on_click(move |_, _, cx| { cx.stop_propagation(); store::act(&k, act, cx) })
}

fn row(s: &Store, x: &Svc, window: &mut Window, cx: &mut App) -> AnyElement {
    let busy = s.act(&x.key);
    let (dot, word) = state_of(x, busy);
    let k = x.key.clone();
    let m = menu(&x.key, &x.name, "row");
    let mut r = w::lrow("open", x.name.clone()).dot(dot, false).sub(w::mono(&x.command)).sel(s.wide && s.sel.as_deref() == Some(&x.key)).tip(word).on(move |_, cx| store::open(&k, cx));
    if s.mixed() { r = r.note(s.project_name(&x.alias)); }
    if let Some(h) = s.rows.get(&x.key) { r = r.keys(h); }
    let known = s.usage.get(&x.key).is_some_and(|u| u.cpu.is_some() || u.mem.is_some());
    if let Some(f) = s.figs.get(&x.key).filter(|_| known) { r = r.rt(f.cpu.clone().into_any_element(), f.mem.clone().into_any_element()); }
    let line = div().id(ElementId::Name(format!("services-row-{}", x.key).into())).flex().items_center().gap(T::S_05).w_full().min_w_0().rounded(T::R_CTL)
        .child(div().flex_1().min_w_0().child(r))
        .child(div().flex().flex_none().items_center().gap(T::S_05).pr(T::S_1).child(toggle(x, busy.is_some())).child(m.button(window, cx)));
    m.on(line, window, cx).into_any_element()
}

/// In the list's place: why there is none.
fn state(s: &Store, none: bool) -> Option<AnyElement> {
    let again = || w::act(|_, cx| store::load(cx));
    if let Some(e) = &s.error {
        // A server that has no services: once a list was there, it is only one that fails now.
        if s.list.is_none() || *e != w::LoadError::Missing {
            return Some(w::not_loaded("services-failed", "the services", e, Some(again())).name("services").icon(Ico::Server).into_any_element());
        }
    }
    if s.list.is_none() { return Some(div().flex().flex_1().items_center().justify_center().py(T::S_6).child(w::spinner(T::SPIN)).into_any_element()); }
    none.then(|| w::empty_state(if s.mixed() { "No services yet".to_string() } else { format!("No services in {}", s.project_name(&s.project)) }).icon(Ico::Server)
        .body("Register a dev server, a worker or a compose stack to start, stop and reach it from here.")
        .action(w::small_button("services-add-first", "Register a service", Some(IconName::Plus), w::Kind::Default).on_click(|_, window, cx| register::open(window, cx))).into_any_element())
}

impl Render for List {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("services-list");
        let (rows, state, note, forwards, scroll) = self.store.update(cx, |s, cx| {
            let rows: Vec<AnyElement> = s.view().map(|x| row(s, x, window, cx)).collect();
            let loose = s.loose();
            let forwards = (!loose.is_empty()).then(|| forwards::section(s, &loose, window, cx));
            (rows, state(s, s.view().next().is_none()), s.note.as_ref().map(|n| n.text), forwards, s.list_scroll.clone())
        });
        let alone = rows.is_empty() && forwards.is_none();
        div().relative().size_full().min_h_0().text_color(T::t1())
            .child(div().id("services-list").size_full().min_h_0().flex().flex_col().overflow_y_scroll().track_scroll(&scroll).p(T::S_2)
                .children(note.map(|t| div().flex_none().mb(T::S_2).child(w::notice("services-note", w::Tone::Info, t).close(|_, cx| store::drop_note(cx)))))
                .children(state.map(|e| div().flex().flex_col().map(|d| if alone { d.flex_1() } else { d.flex_none().mb(T::S_2) }).child(e)))
                .child(div().id("services-rows").flex().flex_col().flex_none().role(Role::List).children(rows))
                .children(forwards))
            .child(w::bar_over("services-list-y", &scroll))
    }
}
