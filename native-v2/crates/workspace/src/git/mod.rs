//! Git (docs/build/redesign-8-4a.md section 11): its tab and its panel.
//!
//!   store.rs     what is known of a project's git; poll.rs: when it is asked; seen.rs: which screens are on show
//!   screen.rs    one screen of Git, the tab's or a panel's: its two halves and the way back; head.rs its bar
//!   changes.rs, commit.rs  the changes and the commit box; bands.rs what goes on, and what failed
//!   acts.rs      what can be done, and why not; asks.rs: doing it, and its questions
//!   menus.rs     the menus of a file, a commit, a branch, a tag, and "…"
//!   graph.rs, commit_view.rs, branches.rs, stashes.rs  the graph and what opens from it
//!   diff/        a file's diff; windows.rs: in a window of its own
//!
//! Here: the tab, which keeps a screen for each project, the panels, and the driver's doors.

mod poll;
pub mod acts;
pub mod asks;
pub mod bands;
pub mod branches;
pub mod changes;
pub mod commit;
pub mod commit_view;
pub mod conflict;
pub mod diff;
mod driver;
pub mod graph;
mod head;
pub mod keep;
pub mod menus;
pub mod screen;
pub mod seen;
pub mod sizes;
pub mod stashes;
pub mod store;
pub mod tool;
pub mod windows;

pub use driver::act;

use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::Button;
use screen::{Git, Place};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc};

/// What the tab keeps of a project that is left: its screen, as it was.
pub type Shown = Entity<Git>;

/// Git's tab: the screen of the project that is open.
pub struct GitTab { pub git: Option<Entity<Git>> }
struct Handle(Entity<GitTab>);
impl Global for Handle {}

pub fn view(cx: &App) -> Option<Entity<GitTab>> { cx.try_global::<Handle>().map(|h| h.0.clone()) }
/// The tab's screen.
pub fn current(cx: &App) -> Option<Entity<Git>> { view(cx)?.read(cx).git.clone() }

pub fn ensure(window: &mut Window, cx: &mut App) -> Entity<GitTab> {
    if let Some(v) = view(cx) { return v; }
    let v = cx.new(|_| GitTab { git: None });
    cx.set_global(Handle(v.clone()));
    open(&v, window, cx);
    v
}
/// The tab shows the open project's screen, made when it is the first time.
fn open(v: &Entity<GitTab>, window: &mut Window, cx: &mut App) {
    let project = crundi_shell::project(cx);
    if v.read(cx).git.as_ref().is_some_and(|g| g.read(cx).project == project) { return; }
    let g = (!project.is_empty()).then(|| Git::new(&project, Place::Tab, window, cx));
    v.update(cx, |v, cx| { v.git = g; cx.notify(); });
}

/// Another project is open: the screen of the one left is kept as it was, and this one's comes back.
pub fn project_switched(kept: &crundi_shell::keep::Kept<Shown>, cx: &mut App) {
    let Some(v) = view(cx) else { return };
    if let Some(g) = v.update(cx, |v, _| v.git.take()) { let p = g.read(cx).project.clone(); if p != crundi_shell::project(cx) { kept.put(&p, g); } else { v.update(cx, |v, _| v.git = Some(g)); } }
    let project = crundi_shell::project(cx);
    if let Some(g) = kept.take(&project) { v.update(cx, |v, _| v.git = Some(g)); }
    v.update(cx, |_, cx| cx.notify());
    branches::pop_close(cx);
    crate::with_window(cx, move |window, cx| open(&v, window, cx));
    seen::look(cx);
}

/// A panel of Git, of the project it is made for.
pub fn panel(project: &str, window: &mut Window, cx: &mut App) -> AnyView { Git::new(project, Place::Panel, window, cx).into() }

/// Another part's way in (Files' menu): a file's history or blame, by its path from the project's folder, or a comparison
/// in the repository on show. It opens Git's tab on it; Back leads to what was there.
pub fn show(project: &str, what: tool::Show, cx: &mut App) { enter(project, screen::Want::Path(what), cx) }

/// The same where the file's repository is known (`repo`: "" for the project's own; `file`: its path in it): its
/// history, its blame, or its changes.
pub fn show_file(project: &str, repo: &str, file: &str, view: screen::FileView, cx: &mut App) {
    enter(project, screen::Want::File { repo: repo.into(), file: file.into(), view }, cx)
}
fn enter(project: &str, what: screen::Want, cx: &mut App) {
    if project != crundi_shell::project(cx) { return; }
    crundi_shell::stores(cx).nav.update(cx, |n, cx| n.show_tab("git", cx));
    crate::with_window(cx, move |window, cx| {
        ensure(window, cx);
        if let Some(g) = current(cx) { g.update(cx, |g, cx| g.enter(what, window, cx)); }
    });
}

/// Read this project's git again now (a panel's Refresh).
pub fn refresh(project: &str, cx: &mut App) {
    if project.is_empty() { return; }
    let s = store::of(project, cx);
    store::GitStore::run(&s, cx, |s| s.refresh(true));
}

impl Render for GitTab {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div().size_full().flex().flex_col().bg(T::bg0()).text_color(T::t1()).map(|d| match &self.git {
            Some(g) => d.child(AnyView::from(g.clone()).cached(StyleRefinement::default().size_full())),
            None => d.child(graph::empty(Ico::GitBranch, "No project", "Choose a project to see its repositories.")),
        })
    }
}

/// The tab as the driver sees it: the screen, and as before it the branch and the files.
pub fn props(cx: &App) -> Value {
    let Some(g) = current(cx) else { return json!({ "state": "loading" }) };
    let g = g.read(cx);
    let mut p = g.props(cx);
    let s = g.store.read(cx);
    let info = s.info(&g.repo);
    let files = |staged: bool| info.and_then(|v| v["files"].as_array()).into_iter().flatten().filter(|f| (f["staged"] == true) == staged).map(|f| json!({ "file": f["file"], "status": f["status"], "xy": f["xy"], "add": f["add"], "del": f["del"], "box": g.changes.read(cx).box_of(f["file"].as_str().unwrap_or(""), staged) })).collect::<Vec<_>>();
    let state = if s.list.is_some() && (info.is_some() || s.repo(&g.repo).is_none()) { "ok" } else if s.error.is_some() { "error" } else { "loading" };
    let run = |act: &str| s.running(&g.repo).is_some_and(|o| o.act == act);
    for (k, v) in [("state", json!(state)), ("branch", p["head"]["branch"].clone()), ("staged", json!(files(true))), ("changes", json!(files(false))), ("pulling", json!(run("pull"))), ("pushing", json!(run("push"))), ("rows", json!(p["list"]["rows"].as_array().map_or(0, |l| l.iter().filter(|r| matches!(r["k"].as_str(), Some("part" | "Staged" | "Changes" | "Conflicts"))).count()))), ("wins", json!(windows::props(cx)))] { p[k] = v; }
    p
}

/// Where a button stands, for the menu that opens under it.
pub type Spot = Rc<Cell<Bounds<Pixels>>>;
pub fn spot(at: &Spot, b: impl IntoElement) -> Div {
    let at = at.clone();
    div().relative().flex_none().child(b).child(canvas(move |b, _, _| at.set(b), |_, _, _, _| {}).absolute().inset_0())
}

/// A small button with one of Crundi's own icons (`.ds-btn--sm`): its words, cut short where they are too long, a
/// figure after them, and a chevron where a menu opens.
#[derive(Default)]
pub struct Face { pub icon: Option<Ico>, /** The icon is a quiet one. */ pub faint: bool, pub words: SharedString, pub mono: bool, pub n: usize, pub chevron: bool, pub max: Option<Pixels> }
pub fn button(id: impl Into<ElementId>, f: Face, kind: w::Kind) -> Button {
    w::look(Button::new(id), kind).h(T::BTN_H_SM).px(T::BTN_PAD_X_SM).gap(T::BTN_GAP).rounded(T::BTN_RADIUS).flex_none().when_some(f.max, |b, m| b.max_w(m)).child(w::find::mark(f.words.clone()))
        .when_some(f.icon, |b, i| b.child(if f.faint { w::ico(i, T::BTN_ICON).text_color(T::t3()) } else { w::ico(i, T::BTN_ICON) }))
        .when(!f.words.is_empty(), |b| b.child(div().min_w_0().truncate().text_size(T::BTN_TEXT_SM).font_weight(T::W_500).when(f.mono, |d| d.font_family(T::MONO_DS)).child(f.words)))
        .when(f.n > 0, |b| b.child(div().flex_none().text_size(T::TX_META).font_family(T::MONO_DS).when(kind != w::Kind::Primary, |d| d.text_color(T::t1())).child(f.n.to_string())))
        .when(f.chevron, |b| b.child(div().flex_none().text_color(T::t3()).child(w::ico(Ico::ChevronDown, T::IC_CHEV))))
}
