//! One screen of Git (11.1; the web's `mount`): the tab of a project, or one
//! of its panels. From 900 of its own width on it has two halves, the changes
//! or the graph and what is chosen beside them; narrower it is one, and a
//! diff, a commit, a conflict or a comparison is a screen over it with a way
//! back. What is known is the store's; what is chosen, how far it is scrolled
//! and how it is laid out are each screen's own.

use super::{
    acts::{Do, File, Has},
    asks::{self, At},
    bands::{self, Bands},
    branches,
    changes::{self, write_files, Changes},
    commit_view::Screens,
    conflict::{self, ConflictPane},
    diff::pane::{DiffPane, Form, Target, Wants},
    graph::{empty, failed, Says},
    head::Spots,
    keep, seen, sizes as S,
    store::{self, GitStore, Kind, News},
    tool::{self, Show, ToolView},
    windows,
};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{collections::{HashMap, HashSet}, rc::Rc};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Place { Tab, Panel }
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode { Changes, Graph }

/// What stands beside the changes.
enum Side { None, Diff(Entity<DiffPane>, #[allow(dead_code)] Subscription), Conflict(Entity<ConflictPane>, #[allow(dead_code)] Subscription) }
impl Side {
    fn view(&self) -> Option<AnyView> { match self { Side::None => None, Side::Diff(d, _) => Some(d.clone().into()), Side::Conflict(c, _) => Some(c.clone().into()) } }
}

/// What of a file is wanted from elsewhere (`git::show_file`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum FileView { History, Blame, Diff }
/// What another part asked to see: by a path from the project's folder, or a file of a repository it knows.
#[derive(Clone, Debug)]
pub enum Want { Path(Show), File { repo: String, file: String, view: FileView } }

pub struct Git {
    pub project: String,
    pub place: Place,
    pub store: Entity<GitStore>,
    pub repo: String,
    pub(super) mode: Mode,
    area: Bounds<Pixels>,
    /// It is on the screen, in the window that is the active one.
    shown: bool,
    active: bool,
    pub changes: Entity<Changes>,
    pub graph: Option<(Entity<Screens>, Subscription)>,
    pub bands: Entity<Bands>,
    side: Side,
    /// What was chosen in the files in conflict.
    kept: conflict::Kept,
    /// Its conflict was resolved here: the next one is shown once the store knows.
    next: Option<(String, String)>,
    /// A commit's file: its diff, under it when wide, over it when narrow.
    of_commit: Option<(Entity<DiffPane>, Subscription)>,
    /// A comparison, a file's history or its blame, over the changes or the graph.
    tool: Option<(Entity<ToolView>, Subscription)>,
    /// Narrow: a commit opened from it stands over it, and its way back goes there.
    from_tool: bool,
    /// Asked for from elsewhere (`git::show`, `git::show_file`) before what it needs was read.
    wanted: Option<Want>,
    /// Narrow: what is chosen stands over the list; or the diff of a commit's file over the commit.
    over: bool,
    over_commit: bool,
    /// Wide: the diff fills the tab.
    full: bool,
    pub(super) last_branch: HashMap<String, String>,
    pub(super) spots: Spots,
    /// Whose remotes were read once, for what Fetch, Pull and Push can do.
    asked: HashSet<String>,
    /// The act that runs, as the bar shows it.
    run: String,
    pub focus: FocusHandle,
    _subs: Vec<Subscription>,
}

impl Git {
    pub fn new(project: &str, place: Place, window: &mut Window, cx: &mut App) -> Entity<Git> {
        let store = store::of(project, cx);
        let g = cx.new(|cx: &mut Context<Git>| {
            let repo = store.read(cx).list.as_ref().and_then(|l| l.repos.iter().find(|r| r.error.is_empty()).or(l.repos.first())).map(|r| r.repo.clone()).unwrap_or_default();
            let me = cx.weak_entity();
            let (s2, m2) = (store.clone(), me.clone());
            let changes = cx.new(|cx| Changes::new(store.clone(), &repo, Rc::new(move |r| at(&s2, r, &m2)), Self::has(), window, cx));
            let bands = cx.new(|cx| Bands::new(store.clone(), &repo, cx));
            let subs = vec![
                cx.subscribe_in(&store, window, |g: &mut Git, _, n: &News, window, cx| g.heard(n, window, cx)),
                cx.subscribe_in(&changes, window, |g: &mut Git, _, e: &changes::Say, window, cx| g.changed(e, window, cx)),
                cx.subscribe(&bands, |g: &mut Git, _, e: &bands::Say, cx| g.go_on(e, cx)),
                cx.observe_window_activation(window, |g: &mut Git, window, cx| { g.active = window.is_window_active(); seen::look(cx); }),
            ];
            Git { project: project.into(), place, store: store.clone(), repo, mode: Mode::Changes, area: Default::default(), shown: false, active: window.is_window_active(), changes, graph: None, bands, side: Side::None, kept: Default::default(), next: None, of_commit: None, tool: None, from_tool: false, wanted: None, over: false, over_commit: false, full: false,
                last_branch: HashMap::new(), spots: Default::default(), asked: HashSet::new(), run: String::new(), focus: cx.focus_handle(), _subs: subs }
        });
        let me = g.downgrade();
        seen::join(&store, move |cx| {
            let g = me.upgrade()?;
            let (project, place, active) = { let g = g.read(cx); (g.project.clone(), g.place, g.active) };
            let shown = match place { Place::Tab => seen::tab(&project, cx), Place::Panel => seen::panel(&project, cx) };
            g.update(cx, |g, cx| g.set_shown(shown, cx));
            Some((shown, active))
        }, cx);
        g.update(cx, |g, cx| g.settle(window, cx));
        g
    }
    fn has() -> Has { Has { open_file: true, show_in_files: true, pick: true } }
    pub(super) fn wide(&self) -> bool { self.area.size.width >= S::WIDE }
    pub fn mode(&self) -> Mode { self.mode }

    fn set_shown(&mut self, on: bool, cx: &mut Context<Self>) {
        if self.shown == on { return; }
        self.shown = on;
        if on { self.left_conflicts(cx); }
    }
    /// Conflicts an act left after its own screen was gone: this one shows them.
    fn left_conflicts(&mut self, cx: &mut Context<Self>) {
        if !self.shown { return; }
        let (s, me) = (self.store.clone(), cx.weak_entity());
        cx.defer(move |cx| if let Some(repo) = s.update(cx, |s, _| s.take_conflicts()) { crate::with_window(cx, move |window, cx| { let _ = me.update(cx, |g, cx| g.conflicts(&repo, window, cx)); }) });
    }

    // ── What the store tells ──
    fn heard(&mut self, n: &News, window: &mut Window, cx: &mut Context<Self>) {
        match n.kind {
            Kind::Repos => { self.settle(window, cx); if self.store.read(cx).list.is_some() && let Some(w) = self.wanted.take() { self.enter(w, window, cx); } cx.notify(); }
            Kind::Changes if self.wanted.is_some() => if let Some(w) = self.wanted.take() { self.enter(w, window, cx) },
            Kind::Refs if n.repo == self.repo => cx.notify(),
            Kind::Ops if n.repo == self.repo => {
                let run = self.store.read(cx).running(&self.repo).map(|o| o.act.clone()).unwrap_or_default();
                if run != self.run { self.run = run; cx.notify(); }
            }
            Kind::Moved => {
                if let Side::Diff(d, _) = &self.side && d.read(cx).target.repo == n.repo { d.clone().update(cx, |d, cx| d.moved(cx)); }
            }
            Kind::Changes => self.next_conflict(&n.repo, window, cx),
            Kind::Conflicts => self.left_conflicts(cx),
            _ => {}
        }
    }
    /// After "Mark resolved": the next file in conflict, or none.
    fn next_conflict(&mut self, repo: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some((r, file)) = self.next.clone().filter(|n| n.0 == repo) else { return };
        let c = self.store.read(cx).conflicts(&r).cloned();
        if c.as_ref().is_some_and(|c| c.files.iter().any(|f| f.file == file)) { return; }
        self.next = None;
        // (The person chose another one meanwhile.)
        if !self.changes.read(cx).sel().is_none_or(|s| s.conflict && s.repo == r && s.file.file == file) { return; }
        match c.as_ref().and_then(|c| c.files.first()) {
            Some(f) => { let f = File { file: f.file.clone(), status: "conflicted".into(), ..Default::default() }; self.changes.update(cx, |c, cx| c.choose(&r, f, true, window, cx)); }
            None => { self.changes.update(cx, |c, cx| c.leave(cx)); self.side = Side::None; self.over = false; self.focus_list(window, cx); }
        }
        cx.notify();
    }
    /// What hangs on the list of repositories: which one is on show, its remotes, the branches last checked out.
    fn settle(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let now = self.changes.read(cx).repo().to_string();
        if now != self.repo {
            // The list went to another repository: the graph and the screen that stood there were the last one's.
            self.repo = now;
            self.close_graph();
            self.tool = None;
            self.from_tool = false;
            if self.mode == Mode::Graph { self.make_graph(window, cx); }
        }
        let s = self.store.read(cx);
        for r in s.list.iter().flat_map(|l| &l.repos).filter(|r| !r.head.detached && !r.head.branch.is_empty()) { self.last_branch.insert(r.repo.clone(), r.head.branch.clone()); }
        let read = s.has_graph() && s.repo(&self.repo).is_some_and(|r| r.error.is_empty()) && s.refs(&self.repo).is_none_or(|r| r.held.is_none() && !r.reading);
        if read && self.asked.insert(self.repo.clone()) { let (s, r) = (self.store.clone(), self.repo.clone()); cx.defer(move |cx| GitStore::run(&s, cx, |s| s.read_refs(&r))); }
        self.tell_bands(cx);
    }
    fn tell_bands(&mut self, cx: &mut Context<Self>) { let (r, wd) = (self.repo.clone(), self.area.size.width); self.bands.update(cx, |b, cx| b.set(&r, wd, cx)); }

    fn changed(&mut self, e: &changes::Say, window: &mut Window, cx: &mut Context<Self>) {
        match e {
            changes::Say::Graph => self.set_mode(Mode::Graph, window, cx),
            // (`set_repo` is heard here too, after its switch was made: what was opened with it stays.)
            changes::Say::Repo => { self.settle(window, cx); cx.notify(); }
            changes::Say::Chose => { self.over = true; self.beside(window, cx); if !self.wide() { self.focus_side(window, cx); } cx.notify(); }
            changes::Say::Moved => { self.beside(window, cx); cx.notify(); }
        }
    }
    /// The diff, or the conflict, of what is chosen.
    fn beside(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(sel) = self.changes.read(cx).sel().cloned() else {
            self.side = Side::None;
            self.full = false;
            if self.over { self.over = false; self.focus_list(window, cx); }
            return;
        };
        if sel.conflict && self.store.read(cx).has_graph() {
            let narrow = !self.wide();
            if let Side::Conflict(c, _) = &self.side && { let c = c.read(cx); c.repo == sel.repo && c.file == sel.file.file } { return c.clone().update(cx, |c, cx| c.set_narrow(narrow, cx)); }
            let (at, kept) = (self.over_at(&sel.repo, cx), self.kept.clone());
            let c = cx.new(|cx| ConflictPane::new(at, &sel.file.file, narrow, kept, cx));
            let sub = cx.subscribe_in(&c, window, |g: &mut Git, c, e: &conflict::Say, window, cx| match e {
                conflict::Say::Back => { g.back(window, cx); }
                conflict::Say::Resolved => { let c = c.read(cx); let (r, f) = (c.repo.clone(), c.file.clone()); g.next = Some((r.clone(), f)); g.next_conflict(&r, window, cx); }
            });
            self.full = false;
            self.side = Side::Conflict(c, sub);
            return;
        }
        let (t, form) = (Target::of(&sel.repo, &sel.file), self.form());
        if let Side::Diff(d, _) = &self.side { return d.clone().update(cx, |d, cx| { d.set_form(form, cx); d.open(t, cx) }); }
        let at = self.over_at(&sel.repo, cx);
        let d = cx.new(|cx| DiffPane::new(at, t, form, Self::has(), cx));
        let sub = cx.subscribe_in(&d, window, |g: &mut Git, d, e: &Wants, window, cx| g.wants(d.clone(), e.clone(), window, cx));
        self.side = Side::Diff(d, sub);
    }
    fn form(&self) -> Form { if self.wide() { Form { full: Some(self.full), ..Default::default() } } else { Form { narrow: true, compact: true, ..Default::default() } } }
    fn wants(&mut self, d: Entity<DiffPane>, e: Wants, window: &mut Window, cx: &mut Context<Self>) {
        let t = d.read(cx).target.clone();
        match e {
            Wants::Do(x) => self.act(&t.repo, x, Default::default(), window, cx),
            Wants::Back => { self.back(window, cx); }
            Wants::Full => { self.full = !self.full; self.forms(cx); cx.notify(); }
            Wants::Window => { let s = self.store.clone(); cx.defer(move |cx| windows::diff(&s, t, cx)); }
        }
    }
    fn forms(&mut self, cx: &mut Context<Self>) {
        let form = self.form();
        let narrow = !self.wide();
        match &self.side {
            Side::Diff(d, _) => d.clone().update(cx, |d, cx| d.set_form(form, cx)),
            Side::Conflict(c, _) => c.clone().update(cx, |c, cx| c.set_narrow(narrow, cx)),
            Side::None => {}
        }
        if let Some((t, _)) = &self.tool { t.clone().update(cx, |t, cx| t.set_narrow(narrow, cx)); }
        self.commit_form(cx);
    }
    fn commit_form(&mut self, cx: &mut Context<Self>) {
        let wide = self.wide();
        let form = if wide { Form { tool: true, ..Default::default() } } else { Form { narrow: true, compact: true, tool: true, ..Default::default() } };
        let d = self.of_commit.as_ref().map(|d| d.0.clone());
        if let Some(d) = &d { d.update(cx, |d, cx| d.set_form(form, cx)); }
        if let Some(c) = self.graph.as_ref().and_then(|g| g.0.read(cx).commit.clone()) { c.update(cx, |c, cx| c.set_diff(d.filter(|_| wide).map(AnyView::from), cx)); }
    }

    // ── Where one is ──
    pub fn set_repo(&mut self, repo: &str, window: &mut Window, cx: &mut Context<Self>) {
        if self.repo == repo { return; }
        self.over = false;
        self.changes.update(cx, |c, cx| c.set_repo(repo, window, cx));
        self.repo = repo.into();
        self.close_graph();
        self.tool = None;
        self.from_tool = false;
        if self.mode == Mode::Graph { self.make_graph(window, cx); }
        cx.notify();
    }
    fn close_graph(&mut self) { self.graph = None; self.of_commit = None; self.over_commit = false; }
    /// What its screens stand on: the tab on the window's ground, a panel on its own (`.gt-root`, `.gt-root--panel`).
    fn ground(&self) -> Hsla { match self.place { Place::Tab => T::bg0(), Place::Panel => T::bg1() } }
    fn make_graph(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.graph.is_some() { return; }
        let (s, repo, bands) = (self.store.clone(), self.repo.clone(), self.bands.downgrade());
        let (ground, under) = (self.ground(), AnyView::from(self.bands.clone()));
        let g = cx.new(|cx| { let mut g = Screens::new(s, &repo, window, cx); g.set_ground(ground, cx); g.under = Some(under); g.set_failed(Some(Rc::new(move |f, cx| { let _ = bands.update(cx, |b, cx| b.fail(f, cx)); }))); g });
        let sub = cx.subscribe_in(&g, window, |g: &mut Git, _, e: &Says, window, cx| { let r = g.repo.clone(); g.said(&r, e.clone(), window, cx) });
        // A commit opened from a comparison or a history is left: that is there again.
        let left = cx.observe_in(&g, window, |g: &mut Git, s, window, cx| if g.from_tool && s.read(cx).commit.is_none() { g.from_tool = false; if g.wide() { g.tool = None; } else { g.focus_tool(window, cx); } cx.notify(); });
        let sub = Subscription::join(sub, left);
        self.graph = Some((g, sub));
    }
    pub fn set_mode(&mut self, m: Mode, window: &mut Window, cx: &mut Context<Self>) {
        self.full = false;
        self.over = false;
        self.over_commit = false;
        self.tool = None;
        self.from_tool = false;
        self.mode = m;
        if m == Mode::Graph { self.make_graph(window, cx); if !self.wide() { self.changes.update(cx, |c, cx| c.leave(cx)); self.side = Side::None; } }
        self.forms(cx);
        self.focus_list(window, cx);
        cx.notify();
    }
    fn focus_list(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let f = match (&self.graph, self.mode) { (Some(g), Mode::Graph) => g.0.read(cx).graph.read(cx).focus.clone(), _ => self.changes.read(cx).focus.clone() };
        window.focus(&f, cx);
    }
    fn focus_side(&mut self, window: &mut Window, cx: &mut Context<Self>) { let f = match &self.side { Side::Diff(d, _) => d.read(cx).focus.clone(), Side::Conflict(c, _) => c.read(cx).focus.clone(), Side::None => return }; window.focus(&f, cx); }

    // ── A comparison, a history, a blame ──
    /// Show it, of the repository on show; what stood under it is there when it is left.
    pub fn open_tool(&mut self, repo: &str, what: Show, window: &mut Window, cx: &mut Context<Self>) {
        self.set_repo(repo, window, cx);
        self.from_tool = false;
        self.full = false;
        self.over_commit = false;
        let narrow = !self.wide();
        match &self.tool {
            Some((t, _)) => t.clone().update(cx, |t, cx| t.go(what, cx)),
            None => {
                let at = self.over_at(repo, cx);
                let t = cx.new(|cx| ToolView::new(at, what, narrow, cx));
                let sub = cx.subscribe_in(&t, window, |g: &mut Git, t, e: &tool::Say, window, cx| {
                    let r = g.repo.clone();
                    match e {
                        tool::Say::Back => { g.back(window, cx); }
                        tool::Say::Do(d) => g.said(&r, Says::Do(d.clone()), window, cx),
                        tool::Say::Change(f) => { let _ = t; let f = g.file(&r, f, cx); g.said(&r, Says::Do(Do::OpenDiff(f)), window, cx) }
                        tool::Say::Commit(h) => {
                            let kept = g.tool.take().filter(|_| !g.wide());
                            if g.mode != Mode::Graph { g.set_mode(Mode::Graph, window, cx); }
                            g.said(&r, Says::Open(h.clone()), window, cx);
                            // (The commit opens after this: until then nothing is said to be left.)
                            if kept.is_some() { g.tool = kept; let me = cx.weak_entity(); cx.defer(move |cx| cx.defer(move |cx| { let _ = me.update(cx, |g, _| g.from_tool = g.tool.is_some()); })); }
                        }
                    }
                });
                self.tool = Some((t, sub));
            }
        }
        self.focus_tool(window, cx);
        cx.notify();
    }
    fn focus_tool(&mut self, window: &mut Window, cx: &mut Context<Self>) { if let Some((t, _)) = &self.tool { let f = t.read(cx).focus.clone(); window.focus(&f, cx); } }
    /// A changed file as the store has it.
    fn file(&self, repo: &str, file: &str, cx: &App) -> File {
        let s = self.store.read(cx);
        let x = s.info(repo).and_then(|v| v["files"].as_array()).into_iter().flatten().find(|x| x["file"] == *file);
        let t = |k: &str| x.and_then(|x| x[k].as_str()).unwrap_or("").to_string();
        File { file: file.into(), from: t("from"), status: if x.is_some() { t("status") } else { "modified".into() }, staged: x.is_some_and(|x| x["staged"] == true) }
    }
    /// Another part's way in. What it needs may not be read yet: then it opens as soon as it is.
    pub fn enter(&mut self, what: Want, window: &mut Window, cx: &mut Context<Self>) {
        let Some(l) = self.store.read(cx).list.clone() else { self.wanted = Some(what); return };
        let (repo, file, view) = match what { Want::Path(w) => return self.show(w, window, cx), Want::File { repo, file, view } => (repo, file, view) };
        if !l.repos.iter().any(|r| r.repo == repo && r.error.is_empty()) { return self.none_has(&file, cx); }
        match view {
            FileView::History => self.open_tool(&repo, Show::History { file }, window, cx),
            FileView::Blame => self.open_tool(&repo, Show::Blame { file, rev: String::new() }, window, cx),
            FileView::Diff => {
                self.set_repo(&repo, window, cx);
                let Some(changed) = self.store.read(cx).info(&repo).map(|v| v["files"].as_array().is_some_and(|l| l.iter().any(|x| x["file"] == *file))) else {
                    self.wanted = Some(Want::File { repo, file, view });
                    return;
                };
                self.set_mode(Mode::Changes, window, cx);
                if !changed { let t = format!("{file} has no changes"); return cx.defer(move |cx| crate::toast(cx, t, w::Toast::Info)); }
                let f = self.file(&repo, &file, cx);
                self.said(&repo, Says::Do(if f.status == "conflicted" { Do::OpenConflict(f) } else { Do::OpenDiff(f) }), window, cx);
            }
        }
    }
    /// The same for a path from the project's folder, as Files has it: its repository is found first.
    fn show(&mut self, what: Show, window: &mut Window, cx: &mut Context<Self>) {
        let Some(l) = self.store.read(cx).list.clone() else { return };
        let of = |path: &str| {
            let root = crate::wins::root_of(&self.project, cx);
            // (The deepest one that has it; one above the project knows it by its own folder.)
            l.repos.iter().filter(|r| r.error.is_empty()).filter_map(|r| {
                if r.above { return Some((0, r.repo.clone(), format!("{root}/{path}").strip_prefix(&format!("{}/", r.dir.trim_end_matches('/')))?.to_string())); }
                if r.repo.is_empty() { return Some((0, String::new(), path.to_string())); }
                path.strip_prefix(&format!("{}/", r.repo)).map(|f| (r.repo.len(), r.repo.clone(), f.to_string()))
            }).max_by_key(|x| x.0).map(|x| (x.1, x.2))
        };
        let (repo, what) = match what {
            Show::History { file } => { let Some((r, file)) = of(&file) else { return self.none_has(&file, cx) }; (r, Show::History { file }) }
            Show::Blame { file, rev } => { let Some((r, file)) = of(&file) else { return self.none_has(&file, cx) }; (r, Show::Blame { file, rev }) }
            w => (self.repo.clone(), w),
        };
        self.open_tool(&repo, what, window, cx);
    }
    fn none_has(&self, file: &str, cx: &mut Context<Self>) { let t = format!("{file} is in no git repository"); cx.defer(move |cx| crate::toast(cx, t, w::Toast::Info)); }

    /// One back: false when there is nothing to go back from.
    pub fn back(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if let Some((t, _)) = self.tool.as_ref().filter(|_| !self.from_tool) {
            if !t.clone().update(cx, |t, cx| t.back(cx)) { self.tool = None; self.focus_list(window, cx); } else { self.focus_tool(window, cx); }
        }
        else if self.full { self.full = false; self.forms(cx); }
        else if !self.wide() && self.over_commit { self.over_commit = false; if let Some(c) = self.graph.as_ref().and_then(|g| g.0.read(cx).commit.clone()) { let f = c.read(cx).focus.clone(); window.focus(&f, cx); } }
        else if !self.wide() && self.over { self.over = false; self.side = Side::None; self.changes.update(cx, |c, cx| c.leave(cx)); self.focus_list(window, cx); }
        else { return false; }
        cx.notify();
        true
    }
    fn on_key(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        if e.keystroke.key == "escape" && !e.keystroke.modifiers.modified() && self.back(window, cx) { cx.stop_propagation(); }
    }

    // ── What is done ──
    /// The same for a screen that can have the whole width: the bands go with it.
    fn over_at(&self, repo: &str, cx: &mut Context<Self>) -> At { At { under: Some(self.bands.clone().into()), ..self.at(repo, cx) } }
    pub fn at(&self, repo: &str, cx: &mut Context<Self>) -> At { at(&self.store, repo, &cx.weak_entity()) }
    /// Do it, in this repository; `place`: what was pressed.
    pub fn act(&mut self, repo: &str, d: Do, place: Bounds<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        let mut at = self.at(repo, cx);
        at.place = place;
        window.defer(cx, move |window, cx| asks::go(d, &at, window, cx));
    }
    fn go_on(&mut self, e: &bands::Say, cx: &mut Context<Self>) {
        let at = self.at(&self.repo.clone(), cx);
        match e {
            bands::Say::Act(a) => { let a = *a; cx.defer(move |cx| asks::run(&at, a, json!({}), cx)) }
            bands::Say::Continue => {
                // The message is a merge's; it goes from the box only once that is done, never while it may still fail.
                let merge = self.store.read(cx).repo(&self.repo).and_then(|r| r.doing.as_ref()).is_some_and(|d| d.kind == "merge");
                let text = self.changes.read(cx).commit_box(&self.repo).map(|b| b.read(cx).text().trim().to_string()).filter(|t| merge && !t.is_empty());
                let (project, repo, c) = (self.project.clone(), self.repo.clone(), self.changes.downgrade());
                let args = text.as_ref().map_or(json!({}), |t| json!({ "message": t }));
                let done: asks::Then = Rc::new(move |r, cx| {
                    if r.is_err() || text.is_none() { return; }
                    keep::set_message(&project, &repo, "", cx);
                    let (c, repo) = (c.clone(), repo.clone());
                    crate::with_window(cx, move |window, cx| { let _ = c.update(cx, |c, cx| if let Some(b) = c.commit_box(&repo).cloned() { b.update(cx, |b, cx| b.set_text("", window, cx)) }); });
                });
                cx.defer(move |cx| asks::run_then(&at, "continue", args, Some(done), cx));
            }
        }
    }
    /// What an act leaves to the screen it was asked from.
    fn said(&mut self, repo: &str, e: Says, window: &mut Window, cx: &mut Context<Self>) {
        let to = |f: File, conflict: bool, g: &mut Self, window: &mut Window, cx: &mut Context<Self>| {
            if g.mode != Mode::Changes { g.set_mode(Mode::Changes, window, cx); }
            let r = repo.to_string();
            g.changes.update(cx, |c, cx| c.choose(&r, f, conflict, window, cx));
        };
        match e {
            Says::Do(d) => match d {
                Do::Stage(l) | Do::Unstage(l) if l.is_empty() => {}
                Do::Stage(l) => { let at = self.at(repo, cx); cx.defer(move |cx| write_files(&at, true, l, None, cx)) }
                Do::Unstage(l) => { let at = self.at(repo, cx); cx.defer(move |cx| write_files(&at, false, l, None, cx)) }
                Do::OpenDiff(f) => to(f, false, self, window, cx),
                Do::OpenConflict(f) => to(f, true, self, window, cx),
                Do::Conflicts(r) => self.conflicts(&r, window, cx),
                Do::OpenFile(f) => { let (p, path) = (self.project.clone(), self.project_path(repo, &f.file, cx)); cx.defer(move |cx| crate::files::open_path(&p, &path, cx)) }
                Do::ShowInFiles(f) => { let path = self.project_path(repo, &f.file, cx); let dir = path.rsplit_once('/').map(|p| p.0.to_string()).unwrap_or_default(); cx.defer(move |cx| show_in_files(dir, cx)) }
                Do::Compare { from, to } => self.open_tool(repo, Show::Compare { from, to }, window, cx),
                Do::History(file) => self.open_tool(repo, Show::History { file }, window, cx),
                Do::Blame(file) => self.open_tool(repo, Show::Blame { file, rev: String::new() }, window, cx),
                d => self.act(repo, d, Default::default(), window, cx),
            },
            Says::Changes => self.set_mode(Mode::Changes, window, cx),
            Says::File { of, file } => {
                let t = Target { repo: repo.into(), file: file.file.clone(), from: file.from.clone().unwrap_or_default(), status: file.status.clone(), of };
                let again = self.of_commit.as_ref().map(|d| d.0.clone());
                match again {
                    Some(d) => d.update(cx, |d, cx| d.open(t, cx)),
                    None => {
                        let at = self.over_at(repo, cx);
                        let d = cx.new(|cx| DiffPane::new(at, t, Form { narrow: !self.wide(), compact: !self.wide(), tool: true, ..Default::default() }, Self::has(), cx));
                        let sub = cx.subscribe_in(&d, window, |g: &mut Git, d, e: &Wants, window, cx| g.wants(d.clone(), e.clone(), window, cx));
                        self.of_commit = Some((d, sub));
                    }
                }
                self.over_commit = true;
                self.commit_form(cx);
                if !self.wide() && let Some(d) = &self.of_commit { let f = d.0.read(cx).focus.clone(); window.focus(&f, cx); }
                cx.notify();
            }
            // The graph's own: a commit or a stash to show, one that is gone.
            e => {
                let opens = matches!(e, Says::Open(_) | Says::Stash(_));
                if opens && self.mode != Mode::Graph { self.set_mode(Mode::Graph, window, cx); }
                if opens || matches!(e, Says::Close | Says::StashGone(_)) { self.of_commit = None; self.over_commit = false; }
                if let Some(g) = self.graph.as_ref().map(|g| g.0.clone()) { cx.defer(move |cx| crate::with_window(cx, move |window, cx| g.update(cx, |g, cx| g.said(e, window, cx)))); }
                cx.notify();
            }
        }
    }
    /// The files in conflict of this repository: the first one, once they are known.
    fn conflicts(&mut self, repo: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.set_repo(repo, window, cx);
        if self.mode != Mode::Changes { self.set_mode(Mode::Changes, window, cx); }
        let s = self.store.read(cx);
        let file = changes::first(s, repo).filter(|x| x.conflict);
        match file {
            Some(x) => self.changes.update(cx, |c, cx| c.choose(repo, x.file, true, window, cx)),
            // (Not read yet: a wide screen chooses it by itself when it is.)
            None => { self.changes.update(cx, |c, cx| c.leave(cx)); let s = self.store.clone(); cx.defer(move |cx| GitStore::run(&s, cx, |s| s.refresh(true))); }
        }
        cx.notify();
    }
    /// A file's path for Files, which starts from the project's folder.
    fn project_path(&self, repo: &str, file: &str, cx: &App) -> String {
        let Some(r) = self.store.read(cx).repo(repo) else { return file.into() };
        if r.above {
            let root = crate::wins::root_of(&self.project, cx);
            let whole = format!("{}/{file}", r.dir.trim_end_matches('/'));
            return whole.strip_prefix(&format!("{root}/")).map_or(whole.clone(), str::to_string);
        }
        if repo.is_empty() { file.into() } else { format!("{repo}/{file}") }
    }

    fn resized(&mut self, area: Bounds<Pixels>, cx: &mut Context<Self>) {
        if self.area == area { return; }
        let (was, wd) = (self.wide(), self.area.size.width);
        self.area = area;
        if wd == area.size.width { return; }
        if was != self.wide() || wd == px(0.) {
            let wide = self.wide();
            let c = self.changes.clone();
            if wide { self.over_commit = false; } else { self.full = false; }
            self.forms(cx);
            cx.defer(move |cx| crate::with_window(cx, move |window, cx| c.update(cx, |c, cx| c.set_wide(wide, window, cx))));
            cx.notify();
        }
        self.tell_bands(cx);
    }

    pub fn props(&self, cx: &App) -> Value {
        let s = self.store.read(cx);
        let r = s.repo(&self.repo);
        json!({ "project": self.project, "repo": self.repo, "mode": if self.mode == Mode::Graph { "graph" } else { "changes" }, "wide": self.wide(), "width": f32::from(self.area.size.width), "shown": self.shown, "over": self.over || self.over_commit, "full": self.full,
            "older": s.older(), "error": s.error.as_ref().map(|e| e.error.clone()), "head": r.map(|r| json!({ "branch": r.head.branch, "detached": r.head.detached, "short": r.head.short, "ahead": r.ahead, "behind": r.behind, "files": r.counts.files, "stashes": r.stashes })),
            "repos": s.list.iter().flat_map(|l| &l.repos).map(|r| r.repo.clone()).collect::<Vec<_>>(),
            "list": self.changes.read(cx).props(cx), "bands": self.bands.read(cx).props(cx), "graph": self.graph.as_ref().map(|g| g.0.read(cx).props(cx)),
            "diff": match &self.side { Side::Diff(d, _) => d.read(cx).props(cx), _ => Value::Null }, "conflict": match &self.side { Side::Conflict(c, _) => c.read(cx).props(), _ => Value::Null }, "tool": self.tool.as_ref().map(|t| t.0.read(cx).props(cx)), "fromTool": self.from_tool, "commitDiff": self.of_commit.as_ref().map(|d| d.0.read(cx).props(cx)) })
    }
    pub fn diff(&self) -> Option<Entity<DiffPane>> { match &self.side { Side::Diff(d, _) => Some(d.clone()), _ => None } }
    pub fn tool(&self) -> Option<Entity<ToolView>> { self.tool.as_ref().map(|t| t.0.clone()) }
    pub fn conflict(&self) -> Option<Entity<ConflictPane>> { match &self.side { Side::Conflict(c, _) => Some(c.clone()), _ => None } }

    // ── What is drawn ──
    /// There is nothing to show: why, and what can be done.
    fn nothing(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let s = self.store.read(cx);
        let mid = |d: AnyElement| Some(div().size_full().flex().flex_col().child(d).into_any_element());
        let store = self.store.clone();
        let again = move |_: &ClickEvent, _: &mut Window, cx: &mut App| GitStore::run(&store, cx, |s| s.refresh(true));
        let none = s.error.as_ref().is_some_and(|e| e.code == "not-a-repo") || s.list.as_ref().is_some_and(|l| l.repos.is_empty());
        if none {
            return mid(empty(Ico::GitBranch, "This folder is not a git repository", w::words("Run ").mono("git init").text(" in a terminal to start one here. Repositories in its sub-folders show up by themselves."))
                .child(div().mt(T::S_2).flex().gap(T::S_2).child(w::small_button("git-none-terminal", "Open a terminal", Some(IconName::Terminal), w::Kind::Default).on_click(|_, _, cx| crate::open_terminal(cx)))
                    .child(w::small_button("git-none-again", "Look again", Some(IconName::RefreshCw), w::Kind::Ghost).on_click(again))).into_any_element());
        }
        if let Some(e) = s.error.clone().filter(|_| s.list.is_none()) { return mid(failed("git-again", "the repository", &e, again)); }
        if s.list.is_none() { return mid(branches::reading("Reading git").into_any_element()); }
        None
    }
    fn right(&self, cx: &mut Context<Self>) -> AnyElement {
        let full = || StyleRefinement::default().size_full();
        match self.side.view() {
            Some(v) => v.cached(full()).into_any_element(),
            None => {
                let s = self.store.read(cx);
                let done = s.repo(&self.repo).and_then(|r| r.doing.as_ref()).filter(|_| s.conflicts(&self.repo).is_some_and(|c| c.files.is_empty()));
                let e = match done {
                    Some(d) => empty(Ico::Check, "Every conflict is resolved", format!("Continue {}. Until then Abort puts everything back as it was.", if d.kind == "merge" { "commits the merge" } else { "goes on" })),
                    None => empty(Ico::GitCompare, "Choose a file to see its changes", ""),
                };
                div().size_full().flex().flex_col().child(e).into_any_element()
            }
        }
    }
}

/// Where something is asked from, and who hears what it leaves: this screen, while it is there.
fn at(store: &Entity<GitStore>, repo: &str, me: &WeakEntity<Git>) -> At {
    let (m1, m2, m3, r1, r2) = (me.clone(), me.clone(), me.clone(), repo.to_string(), repo.to_string());
    At {
        store: store.clone(), repo: repo.into(), place: Default::default(), under: None,
        pass: Rc::new(move |e, window, cx| { let _ = m1.update(cx, |g, cx| g.said(&r1, e, window, cx)); }),
        failed: Some(Rc::new(move |f, cx| { if let Some(b) = m2.upgrade().map(|g| g.read(cx).bands.clone()) { b.update(cx, |b, cx| b.fail(f, cx)) } })),
        // (A wide list of several has every repository on show.)
        shows: Rc::new(move |cx| m3.upgrade().is_some_and(|g| { let g = g.read(cx); g.shown && (g.repo == r2 || g.wide() && g.mode == Mode::Changes) })),
    }
}

fn show_in_files(dir: String, cx: &mut App) {
    crundi_shell::stores(cx).nav.update(cx, |n, cx| n.show_tab("files", cx));
    crate::with_window(cx, move |window, cx| { let f = crate::files::ensure(window, cx); f.update(cx, |f, cx| f.load(Some(dir), cx)); });
}

/// The right half beside a list: the line between the two is its left edge (the kit's handle draws none).
pub(super) fn beside(e: AnyElement) -> Div { div().size_full().min_w_0().flex().flex_col().border_l_1().border_color(T::line()).child(e) }

impl Render for Git {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git");
        let me = cx.weak_entity();
        let measure = canvas(move |b, _, cx| { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |g, cx| g.resized(b, cx)); }); }, |_, _, _, _| {}).absolute().inset_0();
        let root = div().id("git").track_focus(&self.focus).on_key_down(cx.listener(Self::on_key)).relative().size_full().min_w_0().flex().flex_col().bg(self.ground()).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1()).child(measure);
        if self.area.size.width == px(0.) { return root; }
        if let Some(n) = self.nothing(cx) { return root.child(n); }
        let full = || StyleRefinement::default().size_full();
        let wide = self.wide();
        let bands = AnyView::from(self.bands.clone());
        let fill = |e: AnyElement| div().flex_1().min_h_0().w_full().flex().child(e);
        let layer = branches::layer(cx);
        let tool = self.tool.as_ref().filter(|_| !self.from_tool).map(|t| AnyView::from(t.0.clone()).cached(full()).into_any_element());
        if !wide {
            if let Some(t) = tool { return root.child(fill(t)).child(layer); }
            let over = if self.mode == Mode::Changes { if self.over { self.side.view() } else { None } } else if self.over_commit { self.of_commit.as_ref().map(|d| AnyView::from(d.0.clone())) } else { None };
            if let Some(d) = over { return root.child(fill(d.cached(full()).into_any_element())).child(layer); }
            // (Each has its own bar with a way back, and the bands under it.)
            if let Some((g, _)) = self.graph.as_ref().filter(|g| self.mode == Mode::Graph && g.0.read(cx).commit.is_some()) { return root.child(fill(AnyView::from(g.clone()).cached(full()).into_any_element())).child(layer); }
        }
        let root = root.child(self.bar(wide, cx)).when(!wide, |d| d.child(self.views(cx))).children(self.notes(cx)).child(bands);
        let main = if let Some(t) = tool { fill(t) } else { match (&self.graph, self.mode) {
            (Some((g, _)), Mode::Graph) => fill(AnyView::from(g.clone()).cached(full()).into_any_element()),
            _ if !wide => fill(AnyView::from(self.changes.clone()).cached(full()).into_any_element()),
            _ if self.full => fill(self.right(cx)),
            _ => {
                let many = self.store.read(cx).list.as_ref().is_some_and(|l| l.repos.len() > 1);
                let first = if many { S::LIST_REPOS } else { S::LIST };
                let width = keep::entity(cx).read(cx).list(many).unwrap_or(first);
                let (c, r) = (self.changes.clone(), beside(self.right(cx)));
                let me = cx.weak_entity();
                fill(w::split_pane("git-split", width, move |_, _| AnyView::from(c).cached(StyleRefinement::default().size_full()), move |_, _| r, move |x, _, cx| { keep::set_list(many, x, cx); let _ = me.update(cx, |_, cx| cx.notify()); }).first(first).min(S::LIST_MIN).name("Resize the changes").into_any_element())
            }
        } };
        root.child(main).child(layer)
    }
}
