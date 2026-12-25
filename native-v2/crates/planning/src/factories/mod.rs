//! Factories: the Factories tab (the library, the runs, the leftovers), the
//! factory editor, a run's screen, and the project's Factory panel (pane kind
//! "panel:factory"). Spec: app/vendor/crundi-factories.js and
//! factory-flow.js; checked by test/planning/factories.mjs.
//!
//! This file keeps the area's hooks (the tab, the panel, the badge, the live
//! events, the project, the sign-in), the `Screen` that places what is on
//! show, and one chain each for what a button does, what a field takes, the
//! driver's actions and its state. A new thing goes into its module, not here:
//!
//! | module | what |
//! |---|---|
//! | list | the tab's page: the start form, saved factories, runs and triggers, their loads and buttons |
//! | open | a run opened from outside: a notification, a link, the Inbox, a Kanban card |
//! | cleanup | its Clean up dialog |
//! | start, triggers | the start form; a trigger's row and dialog |
//! | secrets | a secret's PIN or passphrase, and its new lock |
//! | editor | the editor |
//! | run, follow | a run's screen: its entries, state and bar; its layout with the canvas and the chats |
//! | detail | the other side of it: handoffs, a department's history, limits, cost, merge, the diff |
//! | transcript | a person's or the Director's chat where a run is shown |
//! | panel | the workbench's panel: its lists, its page with no run going |
//! | cards, run_tree | the factory's cards; the panel's tree and tiles |
//! | run_store | one run, read and kept for every screen that shows it |
//! | canvas | the canvas of the editor, the panel and the run |
//! | store | the state, one entity per thing, each drawn by its own view |
//! | seen | what is on show, and what the events read again |
//!
//! A handler changes the state (`with(cx, …)`), then `publish` works out what
//! each view shows and puts in what differs: only those views draw again.
//! Nothing refreshes the window. A run is read again on the server's events
//! and once a minute while it is on show and live (`run_store`).

mod answers;
mod words;
mod store;
mod sizes;
mod seen;
mod list;
mod open;
mod cleanup;
mod start;
mod triggers;
mod secrets;
mod editor;
mod run;
mod follow;
mod detail;
mod transcript;
mod panel;
mod cards;
mod run_store;
mod run_tree;
mod canvas;
#[cfg(test)]
mod testing;

use crundi_core::live::Event;
use crundi_shell::Stores;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use store::Part;

pub(crate) use list::{close_sub, open_sub};
pub use open::{open_run, open_run_of_chat};
// (A Kanban card's run line, by the name it calls.)
pub(crate) use open::open_run as open_run_in_tab;
pub(crate) use panel::panel_load;
pub(crate) use seen::{panel_visible, tab_visible};
pub(crate) use store::with;

// ─── What is drawn ───

/// What the tab or the panel shows (`Screen`; the panel places its own body, and the dialogs over it by this).
#[derive(Clone, Default, PartialEq)]
pub struct Shape { body: Body, dialogs: bool }

#[derive(Clone, Default, PartialEq)]
pub(crate) enum Body {
    #[default] None,
    Page,
    Error(String),
    Run(Entity<run::Page>),
    Edit(Entity<editor::EditStore>),
}

/// Something may have changed: each part's words are worked out and the ones
/// that differ are put in; their views draw, and no other.
pub(crate) fn publish(cx: &mut App) {
    editor::publish(cx);
    let dialogs = start::publish_dialogs(cx);
    let tab = list::publish_tab(cx);
    let shown = store::handles(cx).shown;
    Part::set(&shown.tab, Shape { body: tab, dialogs }, cx);
    Part::set(&shown.panel, Shape { body: Body::None, dialogs }, cx);
}

/// The Factories tab: layout, placing the views of what it shows and of the dialogs over it.
pub struct Screen {
    shape: Entity<Part<Shape>>,
    page: Entity<list::ListView>,
    run: Option<Entity<run::RunView>>,
    edit: Option<Entity<editor::EditView>>,
    dialogs: AnyView,
    _subs: [Subscription; 3],
}

/// The tab's screen, for the driver.
#[derive(Default)]
struct Tab(Option<WeakEntity<Screen>>);
impl Global for Tab {}
/// The run's view in the tab, while it is placed.
pub(crate) fn tab_run(cx: &mut App) -> Option<Entity<run::RunView>> { cx.default_global::<Tab>().0.clone()?.upgrade()?.read(cx).run.clone() }

impl Screen {
    fn new(window: &mut Window, cx: &mut App) -> Entity<Screen> {
        seen::look(window, cx);
        publish(cx);
        let shape = store::handles(cx).shown.tab;
        let (page, dialogs) = (list::ListView::new(cx), start::dialogs(cx));
        let v = cx.new(|cx| Screen { _subs: [
            cx.observe(&shape, |_, _, cx| cx.notify()),
            cx.observe_window_activation(window, |_, window, cx| seen::look(window, cx)),
            cx.observe_window_visibility(window, |_, _, window, cx| seen::look(window, cx)),
        ], shape, page, run: None, edit: None, dialogs });
        cx.default_global::<Tab>().0 = Some(v.downgrade());
        v
    }
}

impl Render for Screen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let shape = self.shape.read(cx).get();
        let body = match &shape.body {
            Body::None => div().into_any_element(),
            Body::Page => self.page.clone().into_any_element(),
            Body::Error(e) => div().flex().flex_col().p(T::S_4).gap(T::S_3)
                .child(w::notice("fx-sub-error", w::Tone::Bad, e.clone()))
                .child(div().flex().child(w::small_button("fx-sub-back", "Back", None, w::Kind::Default).on_click(|_, _, cx| act("sub-back", "", "", cx)))).into_any_element(),
            // A run or a factory opened: its own views, made once.
            Body::Run(p) => {
                let v = self.run.take().filter(|v| v.read(cx).page == *p).unwrap_or_else(|| run::RunView::new(p, window, cx));
                self.run = Some(v.clone());
                v.cached(StyleRefinement::default().size_full()).into_any_element()
            }
            Body::Edit(s) => {
                let v = self.edit.take().filter(|v| v.read(cx).store == *s).unwrap_or_else(|| editor::EditView::new(s, cx));
                self.edit = Some(v.clone());
                v.into_any_element()
            }
        };
        if !matches!(shape.body, Body::Run(_)) { self.run = None; }
        if !matches!(shape.body, Body::Edit(_)) { self.edit = None; }
        div().relative().flex().flex_col().size_full().min_h_0().bg(T::bg0()).child(body)
            // (All over, though it draws over the window: a view of no size is not drawn.)
            .when(shape.dialogs, |d| d.child(self.dialogs.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full())))
    }
}

/// The tab's root (layout: its screen).
pub struct TabRoot(Entity<Screen>);
impl Render for TabRoot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().child(self.0.clone()) }
}

/// The Factories tab's view (lib.rs's registry).
pub fn tab(_: &Stores, window: &mut Window, cx: &mut App) -> AnyView {
    with(cx, |s| s.cur_tab = "factories".into());
    let screen = Screen::new(window, cx);
    cx.new(|_| TabRoot(screen)).into()
}

/// At start: the tab's badge, the panel's pane kind, the cards in the Director's chat.
pub fn init(cx: &mut App) {
    crundi_shell::session::add_keeper(cx, keeper());
    panel::init(cx);
    run::band::init(cx);
    crundi_shell::jump::on_run_link(cx, open::linked);
    // A Director's or employee's chat waiting on the person (kind "factory",
    // target {runId, id}): its wait line opens the run itself (its project
    // first, a run that is gone saying so, as every way to a run: open.rs),
    // the Director's chat at that card.
    crundi_chat::log::wait::on_factory_open(cx, |wt, _, cx| {
        let g = |k: &str| wt.target.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
        let run_id = g("runId");
        if !run_id.is_empty() { open::open_run_at_card(&run_id, Some(cards::Card(g("id"))), cx); }
    });
    let badge = store::handles(cx).shown.badge;
    let b2 = badge.clone();
    crundi_shell::register_tab_badge(cx, "factories", &badge, move |_, cx| { let b = b2.read(cx).get().to_string(); (!b.is_empty()).then(|| crundi_shell::slots::tab_number(b).into_any_element()) });
}

pub fn on_signed_in(_: &Stores, cx: &mut App) {
    let t = crate::util::current_tab(cx);
    with(cx, |s| { s.caps = None; s.cur_tab = t; });
    if tab_visible(cx) { list::show_tab_view(cx); }
    if panel_visible(cx) { panel_load(cx); }
    // A factory whose last changes could not be saved before is in the editor again.
    editor::on_signed_in(cx);
}

/// Something this person changed in the factory editor is not with the server
/// yet: unfinished work. Their sign-out asks this first, then `save_unsaved`.
pub fn unsaved(cx: &mut App) -> bool { editor::unsaved(cx) }

/// The same for quitting: everybody's (a sign-in that ended keeps what it
/// could not save), each with whose it is.
pub fn unsaved_all(cx: &mut App) -> Vec<Unsaved> { editor::unsaved_all(cx) }
pub use editor::Unsaved;

/// Save it; `then(true)` once all of it is with the server, `then(false)`
/// when it could not be, or a sign-out came first (the caller asks before going on). To be called
/// before the sign-in is let go. It asks nothing and has no limit of time.
pub fn save_unsaved(cx: &mut App, then: impl FnOnce(bool, &mut App) + 'static) { editor::save(cx, then) }

/// The editor's keeper for leaving (crundi_shell::session, B12): quitting
/// and signing out save an edit first, and ask when it could not be.
fn keeper() -> crundi_shell::session::Keeper {
    crundi_shell::session::Keeper {
        send: std::rc::Rc::new(|cx, done| {
            if !unsaved(cx) { return false; }
            save_unsaved(cx, move |_, cx| done(cx));
            true
        }),
        left: std::rc::Rc::new(|cx| editor::left_words(crundi_shell::session::quitting(cx), cx)),
    }
}

pub fn on_signed_out(_: &Stores, cx: &mut App) {
    with(cx, |s| { let view = s.tab.view.clone(); let t = s.cur_tab.clone(); let gn = (s.tab.gn + 1, s.panel.gn + 1); *s = store::fresh(); (s.tab.gn, s.panel.gn) = gn; s.tab.view = if view.is_empty() { "library".into() } else { view }; s.cur_tab = t; });
    store::handles(cx).lists.update(cx, |l, _| *l = Default::default());
    run::close(cx);
    editor::on_signed_out(cx);
    start::close_all(cx);
    publish(cx);
}

pub fn on_project(_: &Stores, alias: &str, cx: &mut App) {
    let p = alias.to_lowercase();
    let old = with(cx, |s| s.panel.project.clone());
    if old == p { return; }
    panel::swap_panel(&old, &p, cx);
    if panel_visible(cx) { panel::panel_shown(cx); }
}

pub fn on_tab(tab: &str, cx: &mut App) {
    with(cx, |s| s.cur_tab = tab.to_string());
    if tab == "factories" {
        let sub = with(cx, |s| s.tab.sub.clone());
        if sub == "viewer" { let id = with(cx, |s| s.tab.sub_id.clone()); run::show(&id, None, cx); } else if sub.is_empty() { list::show_tab_view(cx); }
    } else if tab == "workbench" && panel_visible(cx) {
        panel::panel_shown(cx);
    }
    publish(cx);
}

/// The frame's live events: the runs' badge (the state), a run's change, the
/// library's, a reconnection.
pub fn on_batch(_: &Stores, batch: &[Event], cx: &mut App) {
    // A transcript's conversation, live (its messages in one update a frame).
    transcript::heard(batch, cx);
    for e in batch {
        match e {
            Event::State(v) => {
                if let Some(list) = v.get("factoryRuns").and_then(|x| x.as_array()) {
                    let badge = answers::badge(list);
                    run::band::runs(list, cx);
                    let changed = with(cx, |s| { s.state_runs = list.clone(); let c = s.badge != badge; s.badge = badge; c });
                    if changed { publish(cx); }
                }
            }
            Event::Server(n, d) if n == "factoryRun" => seen::run_event(d, cx),
            Event::Server(n, d) if n == "factories" => { let mut d = if d.is_object() { d.clone() } else { json!({}) }; d["kind"] = json!("factories"); seen::run_event(&d, cx) }
            Event::Connected(true) => {
                if tab_visible(cx) { let sub = with(cx, |s| s.tab.sub.clone()); if sub.is_empty() { list::show_tab_view(cx); } }
                if panel_visible(cx) { panel::panel_shown(cx); }
            }
            _ => {}
        }
    }
}

// ─── The chains: a new action, field or driver's word goes into its module ───

/// Everything a button does.
pub(crate) fn act(a: &str, x: &str, y: &str, cx: &mut App) {
    let _ = editor::on_act(a, x, y, cx) || start::on_act(a, x, y, cx) || triggers::on_act(a, x, y, cx)
        || list::on_act(a, x, y, cx) || cleanup::on_act(a, x, y, cx) || panel::on_act(a, x, y, cx);
    publish(cx);
}

/// Everything a field takes.
pub(crate) fn edit_field(form: &str, k: &str, v: &str, cx: &mut App) {
    let _ = editor::on_edit(form, k, v, cx) || start::on_edit(form, k, v, cx) || triggers::on_edit(form, k, v, cx) || cleanup::on_edit(form, k, v, cx);
    publish(cx);
}

/// The driver's "planning:<name>" actions this screen answers (the Slint client's, prefixed "factories-").
pub fn test_ui(_: &Stores, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let name = name.strip_prefix("factories-")?;
    let r = match name {
        // Any button: factories-act <what> <id> <more>.
        "act" => { act(&a(0), &a(1), &a(2), cx); json!({ "ok": true }) }
        "edit" => { edit_field(&a(0), &a(1), &a(2), cx); json!({ "ok": true }) }
        // GPUI: the confirm and the prompt (the widgets' ask) answered here
        // until the driver's dialog-answer reaches them (shared/requests.md).
        "dialog" => { let ok = a(0) == "true"; let v = a(1); json!({ "ok": w::ask_answer(ok, (!v.is_empty()).then_some(v), window, cx) }) }
        _ => None.or_else(|| list::test_ui(name, args, window, cx))
            .or_else(|| cleanup::test_ui(name, args, window, cx))
            .or_else(|| start::test_ui(name, args, window, cx))
            .or_else(|| triggers::test_ui(name, args, window, cx))
            .or_else(|| editor::test_ui(name, args, window, cx))
            .or_else(|| run::test_ui(name, args, window, cx))
            .or_else(|| panel::test_ui(name, args, window, cx))?,
    };
    publish(cx);
    Some(r)
}

/// This screen's props (props.planningArea.factories, the Slint client's areas.planning.factories).
pub fn state(_: &Stores, _window: &mut Window, cx: &mut App) -> Value {
    let mut f = json!({});
    list::state(&mut f, cx);
    cleanup::state(&mut f, cx);
    start::state(&mut f, cx);
    triggers::state(&mut f, cx);
    editor::state(&mut f, cx);
    run::state(&mut f, cx);
    panel::state(&mut f, cx);
    f["pointerModal"] = json!(start::modal_open(cx) || w::ask_props(cx) != Value::Null);
    // The open confirm or prompt (the Slint client's props.dialog), until the driver carries it.
    f["dialog"] = w::ask_props(cx);
    json!({ "factories": f })
}
