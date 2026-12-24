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
//! | list | the tab's page: Library and Runs, their loads and buttons |
//! | cleanup | its Cleanup page |
//! | start, triggers | the start form; a trigger's row and dialog |
//! | secrets | a secret's PIN or passphrase, and its new lock |
//! | editor | the editor |
//! | run, transcript | a run's screen; a person's transcript over it (today's: view.rs, cp_head.rs) |
//! | panel | the panel: the switch of projects, its lists, its page with no run going |
//! | cards, run_tree, detail | the panel's and the run screen's parts to come |
//! | canvas | the canvas of the editor and the panel; the run's screen takes it next |
//! | store | the state, one entity per thing, each drawn by its own view |
//! | seen | what is on show, and what the events read again |
//!
//! The entries of these modules are the way in: nothing outside view.rs
//! and cp_head.rs calls into those files.
//!
//! A handler changes the state (`with(cx, …)`), then `publish` works out what
//! each view shows and puts in what differs: only those views draw again.
//! Nothing refreshes the window. The graph builds and paints only the steps,
//! connections and labels on screen; its paths are parsed once per layout
//! (parts.rs `parsed`). A run is read again on the server's events and once
//! a minute while it is on show and live (view.rs `Tick`).

mod answers;
mod model;
mod words;
mod store;
mod sizes;
mod seen;
#[allow(dead_code)] // The editor of before was the last to call some of it; job AD deletes the file.
mod parts;
mod list;
mod cleanup;
mod start;
mod triggers;
mod secrets;
mod editor;
#[allow(dead_code)] // The editor of before was the last to call some of it; job AD deletes the file.
mod valid;
#[allow(dead_code)] // The editor of before was the last to call some of it; job AD deletes the file.
mod engine;
mod run;
mod transcript;
mod detail;
mod view;
mod cp_head;
mod journal;
mod panel;
mod cards;
mod run_store;
mod run_tree;
mod canvas;
#[cfg(test)]
mod redraw_tests;
#[cfg(test)]
mod testing;

use crundi_core::live::Event;
use crundi_shell::Stores;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use parts::{btn, note};
use serde_json::{json, Value};
use store::Part;

pub(crate) use list::{close_sub, open_run_in_tab, open_sub};
pub(crate) use panel::panel_load;
pub(crate) use seen::{in_front, panel_visible, tab_visible};
pub(crate) use store::with;

// ─── What is drawn ───

/// What the tab or the panel shows (`Screen`).
#[derive(Clone, Default, PartialEq)]
pub struct Shape { body: Body, dialogs: bool, sheet: bool }

#[derive(Clone, Default, PartialEq)]
pub(crate) enum Body {
    /// Nothing: as the web, while the panel loads, or with no project open.
    #[default] None,
    Page,
    Idle,
    Error(String),
    Run(Entity<store::RunStore>),
    Edit(Entity<editor::EditStore>),
}

/// Something may have changed: each part's words are worked out and the ones
/// that differ are put in; their views draw, and no other.
pub(crate) fn publish(cx: &mut App) {
    // A transcript closed lets go of its chat.
    transcript::release_chats(cx);
    run::publish(cx);
    editor::publish(cx);
    let (dialogs, sheet) = (start::publish_dialogs(cx), transcript::publish_sheet(cx));
    let (tab, panel) = (list::publish_tab(cx), panel::publish_panel(cx));
    let shown = store::handles(cx).shown;
    Part::set(&shown.tab, Shape { body: tab, dialogs, sheet }, cx);
    Part::set(&shown.panel, Shape { body: panel, dialogs, sheet }, cx);
}

/// The Factories tab, or the Factory panel's body: layout, placing the views
/// of what it shows and of the dialogs over it.
pub struct Screen {
    panel: bool,
    shape: Entity<Part<Shape>>,
    page: Entity<list::ListView>,
    idle: Entity<panel::PanelLeaf>,
    run: Option<Entity<run::RunView>>,
    edit: Option<Entity<editor::EditView>>,
    dialogs: AnyView,
    sheet: AnyView,
    _subs: [Subscription; 3],
}

impl Screen {
    fn new(panel: bool, window: &mut Window, cx: &mut App) -> Entity<Screen> {
        seen::look(window, cx);
        publish(cx);
        let h = store::handles(cx);
        let shape = if panel { h.shown.panel } else { h.shown.tab };
        let (page, idle) = (list::ListView::new(cx), panel::PanelLeaf::new(cx));
        let (dialogs, sheet) = (start::dialogs(cx), transcript::sheet(cx));
        cx.new(|cx| Screen { panel, _subs: [
            cx.observe(&shape, |_, _, cx| cx.notify()),
            cx.observe_window_activation(window, |_, window, cx| seen::look(window, cx)),
            cx.observe_window_visibility(window, |_, _, window, cx| seen::look(window, cx)),
        ], shape, page, idle, run: None, edit: None, dialogs, sheet })
    }
}

impl Render for Screen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // The panel, drawn before anyone loaded it (placed while on show): load now, after this frame.
        if self.panel && !with(cx, |f| std::mem::replace(&mut f.panel.asked, true)) { cx.defer(panel::panel_shown); }
        let shape = self.shape.read(cx).get();
        let body = match &shape.body {
            Body::None => div().into_any_element(),
            Body::Page => self.page.clone().into_any_element(),
            Body::Idle => self.idle.clone().into_any_element(),
            Body::Error(e) => div().flex().flex_col().p(T::SP_16).gap(T::SP_10)
                .child(note("err", e.clone()))
                .child(div().child(btn("fx-sub-back", "Back", None, "", true, false).on_click(|_, _, cx| act("sub-back", "", "", cx)))).into_any_element(),
            // A run or a factory opened: its own views, made once.
            Body::Run(s) => {
                let v = self.run.take().filter(|v| v.read(cx).store == *s).unwrap_or_else(|| run::RunView::new(s, cx));
                self.run = Some(v.clone());
                v.into_any_element()
            }
            Body::Edit(s) => {
                let v = self.edit.take().filter(|v| v.read(cx).store == *s).unwrap_or_else(|| editor::EditView::new(s, cx));
                self.edit = Some(v.clone());
                v.into_any_element()
            }
        };
        if !matches!(shape.body, Body::Run(_)) { self.run = None; }
        if !matches!(shape.body, Body::Edit(_)) { self.edit = None; }
        div().relative().flex().flex_col().size_full().min_h_0().bg(T::bg()).child(body)
            .when(shape.sheet, |d| d.child(self.sheet.clone()))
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
    let screen = Screen::new(false, window, cx);
    cx.new(|_| TabRoot(screen)).into()
}

/// At start: the tab's badge, the panel's pane kind.
pub fn init(cx: &mut App) {
    crundi_shell::session::add_keeper(cx, keeper());
    panel::init(cx);
    let badge = store::handles(cx).shown.badge;
    let b2 = badge.clone();
    crundi_shell::register_tab_badge(cx, "factories", &badge, move |_, cx| { let b = b2.read(cx).get().to_string(); (!b.is_empty()).then(|| w::tab_count(b).into_any_element()) });
    crundi_workbench::register_kind(cx, crundi_workbench::PaneKind {
        prefix: "panel:factory",
        chat: false,
        make: std::rc::Rc::new(|_, _stores, window, cx| {
            // Placed (again): read on its first draw.
            with(cx, |s| s.panel.asked = false);
            let screen = Screen::new(true, window, cx);
            let shape = store::handles(cx).shown.panel;
            let s2 = shape.clone();
            crundi_workbench::PaneParts {
                // (Layout, in a cached view of its own: a change in the pane's head replays it.)
                body: std::rc::Rc::new(move |_| screen.clone().cached(StyleRefinement::default().size_full()).into_any_element()),
                info: std::rc::Rc::new(move |cx| crundi_workbench::HeadInfo { title: "Factory".into(), long: String::new(),
                    state: if matches!(s2.read(cx).get().body, Body::Run(_)) { "working".to_string() } else { "idle".to_string() } }),
                watch: Box::new(move |cx| vec![cx.observe(&shape, |h, _, cx| h.refresh(cx))]),
            }
        }),
        close: None,
        zoom: None,
    });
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
    run::reset(cx);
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
        if sub == "viewer" { let id = with(cx, |s| s.tab.sub_id.clone()); run::show(&id, false, cx); } else if sub.is_empty() { list::show_tab_view(cx); }
    } else if tab == "workbench" && panel_visible(cx) {
        panel::panel_shown(cx);
    }
    // What ticks does so only while the run is on show (F52).
    run::sync_ticks(cx);
    publish(cx);
}

/// The frame's live events: the runs' badge (the state), a run's change, the
/// library's, a reconnection.
pub fn on_batch(_: &Stores, batch: &[Event], cx: &mut App) {
    // A transcript's conversation, live (its messages in one update a frame).
    transcript::route_chat(batch, cx);
    for e in batch {
        match e {
            Event::State(v) => {
                if let Some(list) = v.get("factoryRuns").and_then(|x| x.as_array()) {
                    let badge = answers::badge(list);
                    let changed = with(cx, |s| { s.state_runs = list.clone(); let c = s.badge != badge; s.badge = badge; c });
                    if changed { publish(cx); }
                }
            }
            Event::Server(n, d) if n == "factoryRun" => seen::run_event(d, cx),
            Event::Server(n, d) if n == "factories" => { let mut d = if d.is_object() { d.clone() } else { json!({}) }; d["kind"] = json!("factories"); seen::run_event(&d, cx) }
            Event::Connected(true) => {
                if tab_visible(cx) { let sub = with(cx, |s| s.tab.sub.clone()); if sub.is_empty() { list::show_tab_view(cx); } else if sub == "viewer" { run::fetch(cx); } }
                if panel_visible(cx) { panel::panel_shown(cx); }
            }
            _ => {}
        }
    }
}

// ─── The chains: a new action, field or driver's word goes into its module ───

/// Everything a button does.
pub(crate) fn act(a: &str, x: &str, y: &str, cx: &mut App) {
    let _ = run::on_act(a, x, y, cx) || editor::on_act(a, x, y, cx) || start::on_act(a, x, y, cx) || triggers::on_act(a, x, y, cx)
        || transcript::on_act(a, x, y, cx) || list::on_act(a, x, y, cx) || cleanup::on_act(a, x, y, cx) || panel::on_act(a, x, y, cx);
    publish(cx);
}

/// Everything a field takes.
pub(crate) fn edit_field(form: &str, k: &str, v: &str, cx: &mut App) {
    let _ = run::on_edit(form, k, v, cx) || editor::on_edit(form, k, v, cx) || start::on_edit(form, k, v, cx) || triggers::on_edit(form, k, v, cx) || cleanup::on_edit(form, k, v, cx);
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
        // The new canvas by itself, until the editor and the run take it: factories-canvas <open|...> (canvas/demo.rs).
        "canvas" => canvas::drive(args, cx),
        _ => None.or_else(|| list::test_ui(name, args, window, cx))
            .or_else(|| cleanup::test_ui(name, args, window, cx))
            .or_else(|| start::test_ui(name, args, window, cx))
            .or_else(|| triggers::test_ui(name, args, window, cx))
            .or_else(|| editor::test_ui(name, args, window, cx))
            .or_else(|| run::test_ui(name, args, window, cx))
            .or_else(|| transcript::test_ui(name, args, window, cx))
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
    transcript::state(&mut f, cx);
    panel::state(&mut f, cx);
    f["pointerModal"] = json!(start::modal_open(cx) || w::ask_props(cx) != Value::Null);
    // The open confirm or prompt (the Slint client's props.dialog), until the driver carries it.
    f["dialog"] = w::ask_props(cx);
    json!({ "factories": f })
}
