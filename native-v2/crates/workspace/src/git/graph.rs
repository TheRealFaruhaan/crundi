//! The graph of a repository's commits (docs/build/redesign-8-4a.md 11.3; the
//! web's `GraphView`): search and the branches shown, the rows with their
//! lanes, the changes not committed on top, the commits chosen for one
//! cherry-pick.
//!
//! - The lanes come from the server; where they run is the core's
//!   (crundi_core::git_graph). Nothing of either is worked out here.
//! - A row is one painted element: its lines, its dot, its marks and its words.
//!   Its words are laid out once for a width and kept (`Laid`); its lines are
//!   the few shapes there are, each kept once and moved to its place (`Paths`).
//!   Every line ends on a row's edge, and the edge on a whole pixel, so rows
//!   join without a seam.
//! - Only what is in view exists (`uniform_list`). No element has a clock: how
//!   long ago a commit was is worked out when its row is drawn.
//!
//! It asks for nothing itself: what it wants done it says (`Says`).

use super::{acts::{self, plural, Do, Has, Now, What}, branches, menus, sizes as S, store::{Fail, GitStore, Graph, Kind, News}};
use crundi_core::git_graph::{self as lanes, DotKind, Form, Geometry, GraphRow, MarkKind, MarkMenu, RefMark, Shapes, Stroke, WorkLine, WorkPlan};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets::{self as w, paint::Txt};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::IconNamed as _;
use std::{cell::RefCell, collections::HashMap, ops::Range, rc::Rc, time::Duration};

/// How long after the last letter a search is asked for.
const SEARCH_AFTER: Duration = Duration::from_millis(250);
/// The next page is asked for so many rows before the end.
const AHEAD: usize = 12;
/// The filter's button, and its list's opener.
const FILTER: &str = "git-filter";

/// What the person wants of the graph.
#[derive(Clone, Debug)]
pub enum Says {
    /// A commit opened.
    Open(String),
    /// The changes not committed.
    Changes,
    Do(Do),
    /// The cherry-pick of the commits chosen is under way or done: they are chosen no more.
    Picked,
    /// What is open is closed.
    Close,
    /// The stash of this hash was popped, dropped or made a branch: it is not there to show any more.
    StashGone(String),
    /// A file of a commit or a stash, for its diff.
    File { of: super::diff::model::Of, file: super::diff::model::Changed },
    /// A stash opened.
    Stash(super::store::Stash),
}
impl EventEmitter<Says> for GraphView {}

/// What the rows are of: made again when the graph or the repository changed.
#[derive(Default)]
struct Shown {
    rows: Vec<Rc<GraphRow>>,
    /// The changes not committed stand on top: how many, and where their line goes.
    work: Option<(usize, WorkPlan)>,
    /// No lanes: a search's answer, or an older server's.
    flat: bool,
    head: String,
    /// The lanes' columns in use.
    cols: usize,
}

impl Shown {
    fn new(g: &Graph, n: &Now) -> Shown {
        let set = Geometry::DEFAULT.of(Form::Wide);
        let head = n.repo.head.hash.clone();
        let work = lanes::shows_work(n.repo.counts.files, &g.search, g.refs.is_some(), g.flat).then(|| {
            let at = g.rows.iter().position(|r| !head.is_empty() && r.hash == head);
            (n.repo.counts.files, at.map_or(WorkPlan::default(), |i| WorkPlan { head: Some(i), ..lanes::work_plan(std::slice::from_ref(&g.rows[i]), &head) }))
        });
        let one = |r: &Rc<GraphRow>| lanes::columns(std::slice::from_ref(&**r), None, &set);
        let cols = g.rows.iter().map(one).chain(work.map(|(_, p)| p.lane + 1)).max().unwrap_or(1);
        Shown { rows: g.rows.to_vec(), work, flat: g.flat || !g.search.is_empty(), head, cols }
    }
    fn len(&self) -> usize { self.rows.len() + usize::from(self.work.is_some()) }
    /// The commit in a place of the list (none: the changes not committed, or the end).
    fn at(&self, i: usize) -> Option<&Rc<GraphRow>> { i.checked_sub(usize::from(self.work.is_some())).and_then(|i| self.rows.get(i)) }
    fn place(&self, hash: &str) -> Option<usize> { self.rows.iter().position(|r| r.hash == hash).map(|i| i + usize::from(self.work.is_some())) }
}

pub struct GraphView {
    store: Entity<GitStore>,
    pub repo: String,
    shown: Rc<Shown>,
    /// The commit open beside it, by its hash.
    open: String,
    /// The row under the keys.
    key: Option<usize>,
    picks: Vec<Rc<GraphRow>>,
    has: Has,
    wide: bool,
    /// What the rows stand on: the ring round a dot is of it.
    ground: Hsla,
    /// The branches' list was pressed for before they were read: where it opens once they are, and by which hand.
    filter: Option<(Bounds<Pixels>, bool)>,
    /// Where that list was opened last.
    filter_at: Option<(Bounds<Pixels>, bool)>,
    search: Entity<w::InputState>,
    /// A search about to be asked for.
    typing: Option<Task<()>>,
    list: UniformListScrollHandle,
    pub focus: FocusHandle,
    laid: Rc<RefCell<Laid>>,
    paths: Rc<RefCell<Paths>>,
    _subs: Vec<Subscription>,
}

impl GraphView {
    pub fn new(store: Entity<GitStore>, repo: &str, wide: bool, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| w::InputState::new(window, cx).placeholder("Message, author or hash"));
        let q = store.read(cx).graph(repo).map(|g| g.search.clone()).unwrap_or_default();
        if !q.is_empty() { search.update(cx, |s, cx| s.set_value(q, window, cx)); }
        let subs = vec![
            cx.subscribe(&store, |v, _, n: &News, cx| v.told(n, cx)),
            cx.subscribe_in(&search, window, |v, s, e: &w::InputEvent, _, cx| if matches!(e, w::InputEvent::Change) { let q = s.read(cx).value().trim().to_string(); v.type_search(q, cx) }),
        ];
        let mut v = GraphView {
            store, repo: repo.into(), shown: Default::default(), open: String::new(), key: None, picks: vec![], has: Has { pick: true, ..Default::default() }, wide, ground: T::bg0(), filter: None, filter_at: None, search, typing: None,
            list: UniformListScrollHandle::new(), focus: branches::stop(cx), laid: Default::default(), paths: Default::default(), _subs: subs,
        };
        v.derive(cx);
        v.see(cx);
        v
    }

    /// It is on view: the branches are read for the menus' reasons, and the graph when it never was, or moved.
    pub fn see(&mut self, cx: &mut Context<Self>) {
        let (s, repo) = (self.store.clone(), self.repo.clone());
        cx.defer(move |cx| GitStore::run(&s, cx, |s| {
            s.see_graph(&repo);
            if s.refs(&repo).is_none_or(|r| r.held.is_none() && r.error.is_none() && !r.reading) { s.read_refs(&repo); }
        }));
    }

    fn told(&mut self, n: &News, cx: &mut Context<Self>) {
        if n.repo != self.repo && !(n.repo.is_empty() && n.kind == Kind::Repos) { return; }
        match n.kind {
            Kind::Moved => { self.see(cx); let (s, r) = (self.store.clone(), self.repo.clone()); cx.defer(move |cx| GitStore::run(&s, cx, |s| s.read_refs(&r))); }
            Kind::Graph | Kind::Repos | Kind::Ops => { self.derive(cx); cx.notify(); }
            Kind::Refs => self.filter_read(cx),
            _ => {}
        }
    }

    /// The rows from what the store holds: the first in view keeps its place, and so does the one under the keys.
    fn derive(&mut self, cx: &mut Context<Self>) {
        let st = self.store.read(cx);
        let Some(g) = st.graph(&self.repo) else { self.shown = Default::default(); return };
        let new = Shown::new(g, &Now::of(st, &self.repo));
        let h = self.row_h();
        let base = self.list.0.borrow().base_handle.clone();
        let top = -base.offset().y;
        let (first, part) = ((top / h).floor().max(0.) as usize, px(f32::from(top) % f32::from(h)));
        let at = |i: usize| self.shown.at(i).and_then(|r| new.place(&r.hash));
        if top > px(0.) && let Some(now) = at(first) && now != first { base.set_offset(point(px(0.), -(h * now as f32 + part))); }
        self.key = self.key.and_then(|k| if self.shown.at(k).is_some() { at(k) } else { new.work.map(|_| 0) });
        // What was laid out for a commit that is as it was stays.
        self.laid.borrow_mut().keep(&new.rows);
        // (A commit chosen stays so when a search or the branches shown hide it: Clear, Esc and the pick itself end it.)
        self.shown = Rc::new(new);
    }

    fn form(&self) -> Form { if self.wide { Form::Wide } else { Form::Panel } }
    fn row_h(&self) -> Pixels { px(Geometry::DEFAULT.of(self.form()).row) }
    fn lanes_w(&self) -> Pixels {
        if self.shown.flat { return S::FLAT; }
        px(lanes::width_of(self.shown.cols, &Geometry::DEFAULT.of(self.form()), self.wide))
    }

    pub fn set_ground(&mut self, ground: Hsla, cx: &mut Context<Self>) { if self.ground != ground { self.ground = ground; cx.notify(); } }
    pub fn set_wide(&mut self, wide: bool, cx: &mut Context<Self>) {
        if self.wide == wide { return; }
        self.wide = wide;
        self.laid.borrow_mut().rows.clear();
        cx.notify();
    }
    /// The commit open beside it ("" for none).
    pub fn set_open(&mut self, hash: &str, cx: &mut Context<Self>) { if self.open != hash { self.open = hash.into(); cx.notify(); } }
    pub fn picks(&self) -> &[Rc<GraphRow>] { &self.picks }
    pub fn clear_picks(&mut self, cx: &mut Context<Self>) { if !self.picks.is_empty() { self.picks.clear(); cx.notify(); } }
    pub fn pick(&mut self, hash: &str, cx: &mut Context<Self>) {
        match self.picks.iter().position(|p| p.hash == hash) {
            Some(i) => { self.picks.remove(i); }
            None => if let Some(r) = self.shown.rows.iter().find(|r| r.hash == hash) { self.picks.push(r.clone()); },
        }
        cx.notify();
    }

    fn now(&self, cx: &App) -> Now { Now { wide: self.wide, has: self.has, picks: self.picks.clone(), ..Now::of(self.store.read(cx), &self.repo) } }

    // ── the search and the branches shown ──

    fn type_search(&mut self, q: String, cx: &mut Context<Self>) {
        if self.store.read(cx).graph(&self.repo).is_some_and(|g| g.search == q) { self.typing = None; return; }
        self.typing = Some(cx.spawn(async move |this: WeakEntity<GraphView>, cx: &mut AsyncApp| {
            cx.background_executor().timer(SEARCH_AFTER).await;
            let _ = this.update(cx, |v, cx| { if let Some(t) = v.typing.take() { t.detach(); } v.ask(cx, move |s, r| s.search_graph(r, &q)); });
        }));
    }
    pub fn clear_search(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.typing = None;
        self.search.update(cx, |s, cx| s.set_value("", window, cx));
        self.ask(cx, |s, r| s.search_graph(r, ""));
    }
    /// Another question of the graph: from the top.
    fn ask(&mut self, cx: &mut Context<Self>, f: impl FnOnce(&mut GitStore, &str) + 'static) {
        self.list.scroll_to_item(0, ScrollStrategy::Top);
        self.key = None;
        let (s, repo) = (self.store.clone(), self.repo.clone());
        cx.defer(move |cx| GitStore::run(&s, cx, |s| f(s, &repo)));
    }

    /// The filter's button: its list of the branches as they are held, read again meanwhile; with none held, once they are read.
    fn filter_press(&mut self, at: Bounds<Pixels>, keyboard: bool, cx: &mut Context<Self>) {
        let (s, r) = (self.store.clone(), self.repo.clone());
        // (Where they could not be read it opens with what there is.)
        let held = s.read(cx).refs(&r).is_some_and(|x| x.held.is_some() || x.error.is_some());
        if held { let me = cx.entity(); cx.defer(move |cx| Self::filter_menu(&me, at, keyboard, cx)); } else { self.filter = Some((at, keyboard)); }
        cx.defer(move |cx| GitStore::run(&s, cx, |s| s.read_refs(&r)));
    }
    /// The branches were read, or could not be: the list that waits for them opens, and one that is open is drawn again with them.
    fn filter_read(&mut self, cx: &mut Context<Self>) {
        let me = cx.entity();
        let wait = self.filter.take();
        cx.defer(move |cx| {
            if let Some((at, key)) = wait { return Self::filter_menu(&me, at, key, cx); }
            if w::menu_opener(cx).as_deref() != Some(FILTER) { return; }
            if let Some((at, key)) = me.read(cx).filter_at { Self::filter_menu(&me, at, key, cx); }
        });
    }

    /// The branches to show: it opens again after each choice, so several are chosen in one go. (The shared menu closes
    /// at a pick; one that stays is not there yet.)
    fn filter_menu(this: &Entity<Self>, at: Bounds<Pixels>, keyboard: bool, cx: &mut App) {
        let v = this.read(cx);
        let st = v.store.read(cx);
        let cur = st.graph(&v.repo).and_then(|g| g.refs.clone()).unwrap_or_default();
        let n = Now::of(st, &v.repo);
        let item = |label: &str, key: String, on: bool| w::MenuRow::item(key, label.to_string()).on(on);
        let mut rows = vec![item("All branches", "all".into(), cur.is_empty())];
        if !n.branch().is_empty() { rows.push(item("Current branch", "current".into(), cur.len() == 1 && cur[0] == n.branch())); }
        if let Some(r) = &n.refs {
            let own = r.branches.iter().map(|b| b.name.as_str());
            let theirs = r.remotes.iter().flat_map(|m| &m.branches).filter(|b| b.local.is_none()).map(|b| b.name.as_str());
            for list in [own.collect::<Vec<_>>(), theirs.collect()] {
                rows.extend(list.into_iter().enumerate().map(|(i, b)| { let r = item(b, format!("b:{b}"), cur.iter().any(|c| c == b)); if i == 0 { r.sep() } else { r } }));
            }
        }
        let (me, here) = (this.clone(), n.branch().to_string());
        me.update(cx, |v, _| v.filter_at = Some((at, keyboard)));
        w::open_menu(cx, w::Placement::Below(at), rows, w::MenuOpts { keyboard, opener: Some(FILTER.into()), ..Default::default() }, move |id, window, cx| {
            let key = window.last_input_was_keyboard();
            let refs = match id.strip_prefix("b:") {
                Some(b) => { let mut c = cur.clone(); match c.iter().position(|x| x == b) { Some(i) => { c.remove(i); } None => c.push(b.into()) } c }
                None if id == "current" => vec![here.clone()],
                None => vec![],
            };
            let again = id.starts_with("b:");
            me.update(cx, |v, cx| v.ask(cx, move |s, r| s.filter_graph(r, Some(refs))));
            if again { let me = me.clone(); cx.defer(move |cx| cx.defer(move |cx| Self::filter_menu(&me, at, key, cx))); }
        });
    }

    // ── the rows ──

    fn open_row(&mut self, i: usize, cx: &mut Context<Self>) {
        self.key = Some(i);
        match self.shown.at(i) {
            Some(r) => { let h = r.hash.clone(); cx.emit(Says::Open(h)) }
            None if self.shown.work.is_some() && i == 0 => cx.emit(Says::Changes),
            None => {}
        }
        cx.notify();
    }

    /// A box of a row, in the window's own places.
    fn in_window(&self, i: usize, b: Bounds<Pixels>) -> Bounds<Pixels> {
        let l = self.list.0.borrow().base_handle.clone();
        Bounds { origin: l.bounds().origin + point(px(0.), l.offset().y + self.row_h() * i as f32) + b.origin, size: b.size }
    }
    /// A row's menu under its words, as its key opens it.
    pub fn menu_at(&mut self, k: usize, keyboard: bool, cx: &mut Context<Self>) {
        let at = self.in_window(k, Bounds { origin: point(self.lanes_w() + T::S_2, px(0.)), size: size(px(0.), self.row_h()) });
        let me = cx.entity();
        cx.defer(move |cx| Self::row_menu(&me, k, w::Placement::Below(at), keyboard, cx));
    }

    fn row_menu(this: &Entity<Self>, i: usize, place: w::Placement, keyboard: bool, cx: &mut App) {
        let v = this.read(cx);
        // A collaborator's history has no menus: nothing of the owner's is done to a commit from it.
        if v.store.read(cx).collab { return; }
        let Some(r) = v.shown.at(i).cloned() else { return };
        let items = menus::commit(&r, "", &v.now(cx));
        Self::menu(this, items, r.subject.clone(), place, keyboard, cx);
    }
    /// The menu of a mark: of its branch, remote branch or tag; HEAD on no branch has its commit's.
    fn mark_menu(this: &Entity<Self>, i: usize, m: &RefMark, place: w::Placement, cx: &mut App) {
        let v = this.read(cx);
        if v.store.read(cx).collab { return; }
        let n = v.now(cx);
        let hash = v.shown.at(i).map(|r| r.hash.clone()).unwrap_or_default();
        let items = match lanes::mark_on(m) {
            MarkMenu::Commit => return Self::row_menu(this, i, place, false, cx),
            MarkMenu::Branch => menus::branch(&m.name, &n),
            MarkMenu::Remote => menus::remote(&m.name, &n),
            MarkMenu::Tag => menus::tag(&super::store::Tag { name: m.name.clone(), hash, ..Default::default() }, &n),
        };
        Self::menu(this, items, m.name.clone(), place, false, cx);
    }
    fn menu(this: &Entity<Self>, items: Vec<menus::Item>, title: String, place: w::Placement, keyboard: bool, cx: &mut App) {
        let me = this.downgrade();
        menus::open(items, Some(title.into()), place, w::MenuOpts { keyboard, ..Default::default() }, cx, move |act, _, cx| {
            let _ = me.update(cx, |v, cx| match act { Do::Pick(h) => v.pick(&h, cx), act => cx.emit(Says::Do(act)) });
        });
    }

    fn press(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let n = self.shown.len();
        if n == 0 { return; }
        let (h, m) = (self.row_h(), &e.keystroke.modifiers);
        let view = self.list.0.borrow().base_handle.bounds().size.height;
        let page = ((view / h) as usize).saturating_sub(1).max(1);
        let k = self.key;
        let to = match e.keystroke.key.as_str() {
            "down" => k.map_or(0, |k| k + 1),
            "up" => k.map_or(0, |k| k.saturating_sub(1)),
            "home" => 0,
            "end" => n - 1,
            "pagedown" => k.unwrap_or(0) + page,
            "pageup" => k.unwrap_or(0).saturating_sub(page),
            "enter" => { if let Some(k) = k { cx.stop_propagation(); self.open_row(k, cx); } return; }
            "menu" | "f10" if e.keystroke.key == "menu" || m.shift => {
                let Some(k) = k else { return };
                cx.stop_propagation();
                self.menu_at(k, true, cx);
                return;
            }
            "escape" if !self.picks.is_empty() => { cx.stop_propagation(); return self.clear_picks(cx); }
            "escape" if !self.search.read(cx).value().is_empty() => { cx.stop_propagation(); return self.clear_search(window, cx); }
            _ => return,
        }.min(n - 1);
        cx.stop_propagation();
        self.key = Some(to);
        self.list.scroll_to_item(to, ScrollStrategy::Nearest);
        cx.notify();
    }

    fn row(&self, i: usize, ring: Option<bool>, cx: &mut Context<Self>) -> AnyElement {
        let h = self.row_h();
        let r = self.shown.at(i).cloned();
        let sel = r.as_ref().is_some_and(|r| r.hash == self.open || self.picks.iter().any(|p| p.hash == r.hash));
        let el = RowEl {
            row: r.clone(), i, shown: self.shown.clone(), wide: self.wide, ground: self.ground, lanes_w: self.lanes_w(), sel, ring,
            search: self.store.read(cx).graph(&self.repo).map(|g| g.search.to_lowercase()).unwrap_or_default().into(),
            laid: self.laid.clone(), paths: self.paths.clone(),
        };
        let me = cx.entity();
        let row = div().id(("git-graph-row", i)).relative().w_full().h(h).rounded(T::R_CTL).cursor_pointer()
            .when(sel, |d| d.bg(T::bg2())).hover(|s| s.bg(T::bg2()))
            .on_click(cx.listener(move |v, e: &ClickEvent, window, cx| {
                window.focus(&v.focus, cx);
                let hash = v.shown.at(i).map(|r| r.hash.clone());
                // (A collaborator picks nothing to cherry-pick.)
                match hash { Some(h) if { let m = e.modifiers(); (m.control || m.platform) && !v.store.read(cx).collab } => { v.key = Some(i); v.pick(&h, cx) } _ => v.open_row(i, cx) }
            }))
            .on_mouse_down(MouseButton::Right, { let me = me.clone(); move |e, _, cx| { cx.stop_propagation(); let (me, at) = (me.clone(), e.position); cx.defer(move |cx| Self::row_menu(&me, i, w::Placement::At(at), false, cx)); } })
            .child(el);
        let Some(r) = r else { return row.into_any_element() };
        // The marks take the press for their own menus. (Their places are known once the row was laid out for this width.)
        let marks = self.laid.borrow().rows.get(&r.hash).map(|l| l.marks.clone()).unwrap_or_default();
        let marks = marks.into_iter().enumerate().filter(|(_, (b, _))| b.size.width > px(0.)).map(|(k, (b, _))| {
            let (m, me, m2, me2) = (r.refs[k].clone(), me.clone(), r.refs[k].clone(), me.clone());
            let el = div().id(("git-mark", k)).absolute().left(b.origin.x).top(b.origin.y).w(b.size.width).h(b.size.height)
                .on_click(move |_, _, cx| { cx.stop_propagation(); let (m, me) = (m.clone(), me.clone()); cx.defer(move |cx| { let at = me.read(cx).in_window(i, b); Self::mark_menu(&me, i, &m, w::Placement::Below(at), cx) }); })
                .on_mouse_down(MouseButton::Right, move |e, _, cx| { cx.stop_propagation(); let (m, me, at) = (m2.clone(), me2.clone(), e.position); cx.defer(move |cx| Self::mark_menu(&me, i, &m, w::Placement::At(at), cx)); });
            w::tip(w::inner(el), mark_tip(&r.refs[k]))
        }).collect::<Vec<_>>();
        let who = if r.email.is_empty() { String::new() } else { format!(", {} <{}>", r.author, r.email) };
        w::tip(row, format!("{}, {}{who}", r.short, acts::long_time(&r.date))).children(marks).into_any_element()
    }

    /// The line over the graph: the commits chosen, or that no branch is checked out.
    fn note(&self, n: &Now, cx: &mut Context<Self>) -> Option<AnyElement> {
        if let k @ 1.. = self.picks.len() {
            let off = !n.can(What::Write);
            let go = w::small_button("git-picks-go", if k > 1 { format!("Cherry-pick {k} commits") } else { "Cherry-pick".into() }, None, w::Kind::Primary);
            return Some(note(Ico::GitCherryPick, false, format!("{} chosen. Ctrl-click adds or takes out one more", plural(k, "commit")))
                .child(w::disabled(go, off).when(off, |b| b.tooltip(n.why(What::Write))).on_click(cx.listener(|v, _, _, cx| { let p = v.picks.clone(); cx.emit(Says::Do(Do::CherryPick(p))) })))
                .child(branches::row_ib("git-picks-x", IconName::X, "Clear").on_click(cx.listener(|v, _, _, cx| v.clear_picks(cx)))).into_any_element());
        }
        if n.repo.head.detached {
            let head = n.repo.head.clone();
            let off = !n.can(What::Graph);
            return Some(note(Ico::AlertTriangle, true, "No branch is checked out. A commit made here is on no branch until you give it one.")
                .child(w::disabled(w::small_button("git-detached-new", "New branch here…", None, w::Kind::Default), off).when(off, |b| b.tooltip(n.why(What::Graph)))
                    .on_click(cx.listener(move |_, _, _, cx| cx.emit(Says::Do(Do::NewBranch { at: head.hash.clone(), label: head.short.clone() }))))).into_any_element());
        }
        None
    }

    fn bar(&self, g: Option<&Graph>, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let q = g.map(|g| g.search.as_str()).unwrap_or("");
        let refs = g.and_then(|g| g.refs.as_deref()).unwrap_or(&[]);
        let label = match refs { [] => if self.wide { "All branches".into() } else { "All".into() }, [one] => one.clone(), more => plural(more.len(), "branch") };
        let count = g.filter(|g| !q.is_empty() && !(g.loading && g.rows.is_empty())).map(|g| format!("{}{}", g.rows.len(), if g.done { "" } else { "+" }));
        let anchor = w::Anchor::of("git-filter-at", window, cx);
        let (me, at) = (cx.entity(), anchor.clone());
        let filter = w::small_button(FILTER, label, Some(IconName::Funnel), w::Kind::Default)
            .dropdown_caret(true)
            .on_click(move |_, window, cx| {
                let (me, at, key) = (me.clone(), at.bounds(), window.last_input_was_keyboard());
                me.update(cx, |v, cx| v.filter_press(at, key, cx));
            });
        div().flex().flex_none().items_center().gap(T::S_2).h(S::BAR).px(if self.wide { T::S_3 } else { T::S_2 })
            .child(div().when(self.wide, |d| d.w(S::SEARCH)).when(!self.wide, |d| d.flex_1().flex_grow(2.)).min_w_0().child(
                w::search_field(&self.search).h(T::H_SM).suffix(div().when_some(count, |d, c| d.text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t3()).child(c)))))
            .child(div().relative().flex_none().max_w(S::SEARCH).child(filter).child(anchor.measure()))
            .when(!refs.is_empty() && q.is_empty(), |d| d.child(branches::row_ib("git-filter-x", IconName::X, "Show every branch").on_click(cx.listener(|v, _, _, cx| v.ask(cx, |s, r| s.filter_graph(r, None))))))
            .child(div().flex_1())
            .when(self.wide, |d| d.child(w::small_button("git-compare", "Compare", Some(IconName::GitCompare), w::Kind::Ghost).tooltip("Compare two branches, tags or commits").on_click(cx.listener(|v, _, _, cx| {
                let from = v.now(cx).on().to_string();
                cx.emit(Says::Do(Do::Compare { from, to: String::new() }))
            }))))
    }

    /// The end of the list: older commits on their way, or why there are none.
    fn end(&self, g: &Graph, cx: &mut Context<Self>) -> AnyElement {
        let d = div().w_full().h(self.row_h()).flex().items_center().gap(T::S_2).pl(T::S_3).text_size(T::TX_META).text_color(T::t3());
        match &g.error {
            // (Its words cut to one line; in full in its tooltip: a git error can run long.)
            Some(f) => d.child(div().flex().items_center().gap(T::S_1).min_w_0().text_color(T::bad()).child(w::icon(IconName::CircleAlert, T::IC_ROW)).child(div().id("git-graph-error").min_w_0().truncate().tooltip(w::tooltip(f.error.clone())).child(f.error.clone())))
                .child(w::small_button("git-graph-again", "Try again", Some(IconName::RefreshCw), w::Kind::Ghost).on_click(cx.listener(|v, _, _, cx| { let (s, r) = (v.store.clone(), v.repo.clone()); cx.defer(move |cx| GitStore::run(&s, cx, |s| s.retry_graph(&r))); }))).into_any_element(),
            None => d.child(w::spinner(T::SPIN)).child(if self.shown.len() > 0 { "Older commits" } else { "Reading the history" }).into_any_element(),
        }
    }

    /// For the driver: what is on show.
    pub fn props(&self, cx: &App) -> serde_json::Value {
        let g = self.store.read(cx).graph(&self.repo).cloned().unwrap_or_default();
        let b = self.list.0.borrow().base_handle.clone();
        serde_json::json!({ "rows": self.shown.len(), "work": self.shown.work.map(|(n, _)| n), "lanes": self.shown.cols, "key": self.key, "open": self.open, "picks": self.picks.len(), "done": g.done, "loading": g.loading,
            "search": g.search, "refs": g.refs, "error": g.error.map(|e| e.error), "top": -f32::from(b.offset().y), "rowH": f32::from(self.row_h()),
            "box": [f32::from(b.bounds().origin.x), f32::from(b.bounds().origin.y), f32::from(b.bounds().size.width), f32::from(b.bounds().size.height)],
            "first": self.shown.rows.iter().take(40).map(|r| serde_json::json!({ "hash": r.hash, "subject": r.subject })).collect::<Vec<_>>() })
    }
}

impl Render for GraphView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-graph");
        let g = self.store.read(cx).graph(&self.repo).cloned();
        let n = self.now(cx);
        let root = div().id("git-graph").flex().flex_col().size_full().min_w_0().text_color(T::t1()).when({ let s = self.store.read(cx); !s.collab && s.caps.is_none_or(|c| c.graph) }, |d| d.child(self.bar(g.as_ref(), window, cx)))
            .children(self.note(&n, cx));
        let Some(g) = g else { return root };
        let rows = self.shown.len();
        // (Read again quietly, no row of its own says so.)
        let end = rows > 0 && g.error.is_some() || g.error.is_none() && (!g.done && (g.loading || rows > 0) || g.loading && !g.quiet);
        if g.error.is_some() && g.rows.is_empty() || !end && rows == 0 {
            let retry = cx.listener(|v, _: &ClickEvent, _, cx| { let (s, r) = (v.store.clone(), v.repo.clone()); cx.defer(move |cx| GitStore::run(&s, cx, |s| s.retry_graph(&r))); });
            return root.child(match &g.error {
                Some(f) => failed("git-graph-retry", "the graph", f, retry),
                None if n.repo.head.unborn => empty(Ico::GitCommit, "No commits yet", "The first commit starts the graph.").child(w::small_button("git-graph-changes", "See the changes", None, w::Kind::Default).mt(T::S_3).on_click(cx.listener(|_, _, _, cx| cx.emit(Says::Changes)))).into_any_element(),
                None if !g.search.is_empty() => empty(Ico::Search, "No commit matches", "Search looks at the message, the author and the hash.").child(w::small_button("git-graph-clear", "Clear the search", None, w::Kind::Default).mt(T::S_3).on_click(cx.listener(|v, _, window, cx| v.clear_search(window, cx)))).into_any_element(),
                None => empty(Ico::GitCommit, "No commits", "").into_any_element(),
            });
        }
        let focused = self.focus.is_focused(window);
        // The ring of the row under the keys: the accent's while the list has the focus by key.
        let ring = focused && window.last_input_was_keyboard();
        let list = uniform_list("git-graph-list", rows + usize::from(end), cx.processor(move |v, range: Range<usize>, _, cx| {
            if v.shown.rows.len() + AHEAD > 0 && range.end + AHEAD >= rows && end {
                let (s, r) = (v.store.clone(), v.repo.clone());
                if s.read(cx).graph(&r).is_some_and(|g| !g.done && g.error.is_none() && (!g.loading || g.quiet)) { cx.defer(move |cx| GitStore::run(&s, cx, |s| s.more_graph(&r))); }
            }
            range.map(|i| if i < rows { v.row(i, (v.key == Some(i)).then_some(ring), cx) } else { let g = v.store.read(cx).graph(&v.repo).cloned().unwrap_or_default(); v.end(&g, cx) }).collect::<Vec<_>>()
        })).track_scroll(&self.list).size_full().pb(T::S_3);
        root.child(div().flex_1().min_h_0().px(T::S_2).track_focus(&self.focus).tab_index(0).on_key_down(cx.listener(Self::press)).child(list))
    }
}

// ─── A row ───

/// A row's words laid out for a width, and where its marks are.
struct LaidRow { row: Rc<GraphRow>, width: Pixels, lanes_w: Pixels, search: SharedString, when: String, words: w::paint::Draw, icons: Vec<(SharedString, Bounds<Pixels>, Hsla)>, marks: Vec<(Bounds<Pixels>, bool)> }

/// What was laid out, by commit.
#[derive(Default)]
struct Laid { rows: HashMap<String, Rc<LaidRow>> }
/// So many rows are kept laid out (a page or two of the screen's).
const LAID: usize = 400;

impl Laid {
    /// Those of commits that are as they were stay.
    fn keep(&mut self, rows: &[Rc<GraphRow>]) {
        if self.rows.is_empty() { return; }
        let now: HashMap<&str, &Rc<GraphRow>> = rows.iter().map(|r| (r.hash.as_str(), r)).collect();
        self.rows.retain(|h, l| now.get(h.as_str()).is_some_and(|r| Rc::ptr_eq(r, &l.row)));
    }
}

/// The lines' shapes: each once, from its own first point; its colour is given when it is painted.
#[derive(Default)]
struct Paths(HashMap<(Vec<(i32, i32)>, bool), Path<Pixels>>);

impl Paths {
    fn paint(&mut self, s: &Stroke, at: Point<Pixels>, color: Hsla, window: &mut Window) {
        let p0 = s.points[0];
        let k = |v: f32| (v * 100.).round() as i32;
        let mut key: Vec<_> = s.points.iter().map(|p| (k(p.x - p0.x), k(p.y - p0.y))).collect();
        key.push((k(s.corner), 0));
        let path = self.0.entry((key, s.dashed)).or_insert_with(|| {
            let mut b = PathBuilder::stroke(px(Geometry::DEFAULT.stroke));
            if s.dashed { b = b.dash_array(&[px(2.), px(3.)]); }
            let at = |p: lanes::Pt| point(px(p.x - p0.x), px(p.y - p0.y));
            b.move_to(at(p0));
            for c in s.corners() { b.line_to(at(c.from)); b.curve_to(at(c.to), at(c.at)); }
            b.line_to(at(s.points[s.points.len() - 1]));
            b.build().unwrap_or_else(|_| Path::new(Point::default()))
        });
        let mut path = path.clone();
        let by = at + point(px(p0.x), px(p0.y));
        path.bounds.origin += by;
        for v in &mut path.vertices { v.xy_position += by; }
        window.paint_path(path, color);
    }
}

struct RowEl { row: Option<Rc<GraphRow>>, i: usize, shown: Rc<Shown>, wide: bool, ground: Hsla, lanes_w: Pixels, sel: bool, ring: Option<bool>, search: SharedString, laid: Rc<RefCell<Laid>>, paths: Rc<RefCell<Paths>> }

impl IntoElement for RowEl { type Element = Self; fn into_element(self) -> Self { self } }

impl RowEl {
    /// Its lines and its dot.
    fn shapes(&self) -> Shapes {
        let set = Geometry::DEFAULT.of(if self.wide { Form::Wide } else { Form::Panel });
        match (&self.row, &self.shown.work) {
            (Some(r), w) => {
                let line = w.map_or(WorkLine::None, |(_, p)| p.line(self.i - 1));
                lanes::shapes(r, &set, 1., !self.shown.head.is_empty() && r.hash == self.shown.head, line)
            }
            (None, w) => lanes::work(&w.map(|(_, p)| p).unwrap_or_default(), self.shown.rows.first().map(|r| &**r), &set, 1.),
        }
    }

    /// The lines, then the dots over them: two layers, since in one GPUI paints every shape over every box.
    fn paint_lanes(&self, b: Bounds<Pixels>, o: Point<Pixels>, ground: Hsla, window: &mut Window) {
        let s = self.shapes();
        let fade = |c: Hsla, f: bool| if f { c.opacity(lanes::FADED) } else { c };
        let mut paths = self.paths.borrow_mut();
        window.paint_layer(b, |window| for l in &s.strokes { paths.paint(l, o, fade(l.color.map_or(T::t3(), T::series), l.faded), window); });
        window.paint_layer(b, |window| Self::paint_dot(&s, o, ground, window));
    }

    fn paint_dot(s: &Shapes, o: Point<Pixels>, ground: Hsla, window: &mut Window) {
        let g = Geometry::DEFAULT;
        let fade = |c: Hsla, f: bool| if f { c.opacity(lanes::FADED) } else { c };
        let c = o + point(px(s.dot.x), px(s.dot.y));
        let disc = |r: f32| Bounds { origin: c - point(px(r), px(r)), size: size(px(r * 2.), px(r * 2.)) };
        let mut full = |r: f32, col: Hsla| window.paint_quad(fill(disc(r), col).corner_radii(px(r)));
        full(lanes::KNOCK, ground);
        let ink = fade(s.dot.color.map_or(T::t2(), T::series), s.dot.faded);
        // (A ring's line lies half on each side of its radius, as the web's.)
        let ring = |r: f32, col: Hsla, style, window: &mut Window| { let r = r + g.stroke / 2.; window.paint_quad(quad(disc(r), px(r), transparent_black(), px(g.stroke), col, style)) };
        match s.dot.kind {
            DotKind::Plain => full(g.dot + g.stroke / 2., ink),
            DotKind::Merge => ring(g.merge, ink, BorderStyle::Solid, window),
            DotKind::Head => { let ink = fade(T::t1(), s.dot.faded); full(g.head_dot, ink); ring(g.head, ink, BorderStyle::Solid, window); }
            DotKind::Work => ring(g.dot, ink, BorderStyle::Dashed, window),
        }
    }

    fn lay(&self, width: Pixels, window: &mut Window, cx: &App) -> Rc<LaidRow> {
        let work = Rc::new(GraphRow { subject: format!("{} changed, not committed", plural(self.shown.work.map_or(0, |w| w.0), "file")), ..Default::default() });
        let row = self.row.clone().unwrap_or(work);
        let when = if self.row.is_some() { acts::ago(&row.date) } else { String::new() };
        let key = if self.row.is_some() { row.hash.clone() } else { String::new() };
        if let Some(l) = self.laid.borrow().rows.get(&key).filter(|l| l.width == width && l.lanes_w == self.lanes_w && l.when == when && l.search == self.search && (self.row.is_none() && l.row == row || Rc::ptr_eq(&l.row, &row))) { return l.clone(); }
        let mut l = LaidRow { row: row.clone(), width, lanes_w: self.lanes_w, search: self.search.clone(), when, words: Default::default(), icons: vec![], marks: vec![] };
        let h = px(Geometry::DEFAULT.of(if self.wide { Form::Wide } else { Form::Panel }).row);
        let mut lay = Lay { l: &mut l, window, cx };
        let x = self.lanes_w;
        let ink = if self.row.is_none() || row.is_merge() { T::t2() } else { T::t1() };
        let who = row.author.split_whitespace().next().unwrap_or("").to_string();
        if self.wide {
            let end = width - T::S_2;
            let cols = [(S::HASH, true), (S::WHEN, width > S::NO_WHEN), (S::WHO, width > S::NO_WHO)];
            let right: Pixels = cols.iter().filter(|c| c.1).fold(px(0.), |a, c| a + c.0);
            let room = (end - right - x - T::S_4).max(px(0.));
            let used = lay.marks(&row.refs, x, h / 2., (room - S::SUBJECT_MIN).max(px(0.)));
            lay.subject(&row.subject, &self.search, ink, x + used, h / 2., (room - used).max(px(0.)));
            if self.row.is_some() {
                let mut at = end - S::HASH;
                let hash = lay.text(&row.short, T::MONO_DS, T::TX_META, T::t3(), Some(S::HASH));
                lay.put(hash.clone(), end - hash.w, h / 2.);
                if cols[1].1 { at -= S::WHEN; let t = lay.l.when.clone(); let t = lay.text(&t, T::SANS, T::TX_META, T::t3(), Some(S::WHEN)); lay.put(t, at, h / 2.); }
                if cols[2].1 { at -= S::WHO; let t = lay.text(&who, T::SANS, T::TX_META, T::t2(), Some(S::WHO)); lay.put(t, at, h / 2.); }
            }
        } else {
            let room = width - T::S_2 - x;
            // Two lines, the block in the row's middle: the subject's 13 and the rest's 12, at 1.5.
            let (a, b) = (T::TX * T::LH, S::MARK_H);
            let top = if self.row.is_some() { (h - a - b) / 2. } else { (h - a) / 2. };
            lay.subject(&row.subject, &self.search, ink, x, top + a / 2., room - T::S_4);
            if self.row.is_some() {
                let y = top + a + b / 2.;
                let who = lay.text(&who, T::SANS, T::TX_META, T::t2(), None);
                let when = lay.l.when.clone();
                let when = lay.text(&when, T::SANS, T::TX_META, T::t3(), None);
                let used = lay.marks(&row.refs, x, y, (room - who.w - when.w - S::GAP).max(px(0.)));
                let after = x + used + who.w + if who.w > px(0.) { S::GAP } else { px(0.) };
                lay.put(who, x + used, y);
                lay.put(when, after, y);
            }
        }
        let l = Rc::new(l);
        let mut laid = self.laid.borrow_mut();
        if laid.rows.len() > LAID { laid.rows.clear(); }
        laid.rows.insert(key, l.clone());
        l
    }
}

/// The hand that lays a row's words out.
struct Lay<'a> { l: &'a mut LaidRow, window: &'a mut Window, cx: &'a App }

impl Lay<'_> {
    fn text(&mut self, t: &str, font: &'static str, size: Pixels, color: Hsla, max: Option<Pixels>) -> Rc<Txt> {
        Rc::new(Txt::shape_in(font, t, size, T::W_400, color, T::LH, max, max.map(|_| 1), self.window, self.cx))
    }
    /// A text from x, its middle at y.
    fn put(&mut self, t: Rc<Txt>, x: Pixels, y: Pixels) { let at = self.window.pixel_snap_point(point(x, y - t.h / 2.)); self.l.words.text(t, at); }

    /// The subject; what a search found in it stands on a ground of its own.
    fn subject(&mut self, s: &str, search: &str, color: Hsla, x: Pixels, y: Pixels, room: Pixels) {
        if room <= px(0.) { return; }
        let t = self.text(s, T::SANS, T::TX, color, Some(room));
        if !search.is_empty() && let Some(line) = t.lines.first() {
            // (By its lower case where that keeps every letter's place.)
            let low = s.to_lowercase();
            if low.len() == s.len() {
                for (i, m) in low.match_indices(search) {
                    let a = line.unwrapped_layout.x_for_index(i);
                    let b = line.unwrapped_layout.x_for_index(i + m.len()).min(t.w);
                    if b > a { self.l.words.bg(Bounds { origin: point(x + a, y - t.h / 2. + px(1.)), size: size(b - a, t.h - px(2.)) }, px(2.), T::accent().opacity(0.28)); }
                }
            }
        }
        self.put(t, x, y);
    }

    /// The marks from x on in `room`: how far what follows starts from x.
    fn marks(&mut self, refs: &[RefMark], x: Pixels, y: Pixels, room: Pixels) -> Pixels {
        if refs.is_empty() { return px(0.); }
        let edge = px(1.);
        // What each would take.
        let want: Vec<(Rc<Txt>, Option<Rc<Txt>>, Pixels)> = refs.iter().map(|r| {
            let ink = mark_ink(r);
            let name = Rc::new(Txt::shape_in(T::MONO_DS, if r.kind == MarkKind::Head { "HEAD" } else { &r.name }, T::TX_SMALL, T::W_500, ink, 1., None, None, self.window, self.cx));
            let tree = r.worktree.as_ref().map(|w| Rc::new(Txt::shape_in(T::MONO_DS, &w.name, T::TX_SMALL, T::W_500, T::t3(), 1., None, None, self.window, self.cx)));
            let icon = if r.kind == MarkKind::Head { px(0.) } else { S::MARK_IC + T::S_1 };
            let more = |t: Option<&Rc<Txt>>| T::S_1 + px(1.) + edge + S::MARK_PX + S::MARK_IC + t.map_or(px(0.), |t| T::S_1 + t.w);
            let full = (edge + S::MARK_PX) * 2. + icon + name.w + r.remote.as_ref().map_or(px(0.), |_| more(None)) + tree.as_ref().map_or(px(0.), |t| more(Some(t)));
            (name, tree, full.min(S::MARK_MAX))
        }).collect();
        let gaps = S::GAP * want.len() as f32;
        let sum: Pixels = want.iter().fold(px(0.), |a, m| a + m.2);
        let fit = ((room - gaps) / sum).clamp(0., 1.);
        let mut at = x;
        for (r, (name, tree, full)) in refs.iter().zip(want) {
            let width = (full * fit).max(S::MARK_MIN).floor();
            // (One with no room left at all is not drawn: it would lie over the subject.)
            if at + width > x + room && at > x { self.l.marks.push(Default::default()); continue; }
            let b = Bounds { origin: self.window.pixel_snap_point(point(at, y - S::MARK_H / 2.)), size: size(width, S::MARK_H) };
            self.mark(r, name, tree, b);
            self.l.marks.push((b, true));
            at += width + S::GAP;
        }
        at - x
    }

    fn mark(&mut self, r: &RefMark, name: Rc<Txt>, tree: Option<Rc<Txt>>, b: Bounds<Pixels>) {
        let (cur, ink) = (r.current || r.kind == MarkKind::Head, mark_ink(r));
        let edge = px(1.);
        if cur { self.l.words.bg(b, T::R_KEY, T::t1()); } else { self.l.words.border(b, T::R_KEY, edge, if matches!(r.kind, MarkKind::Remote | MarkKind::Tag) { T::line() } else { T::line_2() }); }
        let (mid, end) = (b.origin.y + b.size.height / 2., b.right() - edge - S::MARK_PX);
        let mut x = b.origin.x + edge + S::MARK_PX;
        let icon = |me: &mut Self, i: Ico, x: Pixels, c: Hsla| me.l.icons.push((i.path(), Bounds { origin: point(x, mid - S::MARK_IC / 2.), size: size(S::MARK_IC, S::MARK_IC) }, c));
        if r.kind != MarkKind::Head { icon(self, mark_icon(r), x, if cur { ink } else { T::t3() }); x += S::MARK_IC + T::S_1; }
        // The parts after its name keep their room (their icons, and the worktree's folder name); the name is cut.
        // A folder's long name gives way too (owner, 31 Dec: a PC chat's "5eed0001-7ee5-…" left the mark blank):
        // a short name stays whole, two long ones have half the room each.
        let part = T::S_1 + px(1.) + edge + S::MARK_PX + S::MARK_IC;
        let after = r.remote.as_ref().map_or(px(0.), |_| part) + tree.as_ref().map_or(px(0.), |_| part + T::S_1);
        let avail = (end - x - after).max(px(0.));
        let tw = tree.as_ref().map_or(px(0.), |t| t.w);
        let room = (avail - tw).max(name.w.min(avail / 2.)).max(px(0.));
        let cut = name.w > room;
        let name = if cut { self.cut(if r.kind == MarkKind::Head { "HEAD" } else { &r.name }, name.w, room, ink) } else { name };
        if room > px(0.) { let wd = if cut { room } else { name.w }; self.put(name, x, mid); x += wd; }
        for (i, t) in [(Ico::Cloud, r.remote.as_ref().map(|_| None)), (Ico::Layers, tree.map(Some))] {
            let Some(t) = t else { continue };
            x += T::S_1 + px(1.);
            if x + S::MARK_PX + S::MARK_IC > end { break; }
            self.l.words.bg(Bounds { origin: point(x, b.origin.y + edge), size: size(edge, b.size.height - edge * 2.) }, px(0.), T::line_2());
            x += edge + S::MARK_PX;
            icon(self, i, x, T::t3());
            x += S::MARK_IC;
            if let Some(t) = t {
                x += T::S_1;
                let room = end - x;
                let t = if t.w <= room { t } else if room > px(0.) { self.cut(r.worktree.as_ref().map_or("", |w| w.name.as_str()), t.w, room, T::t3()) } else { continue };
                let w = t.w.min(room);
                self.put(t, x, mid);
                x += w;
            }
        }
    }

    /// `all` (of one width a letter, `full` wide) cut to `room` with its "…": how many letters go in beside it is
    /// counted (GPUI's own cut leaves one out).
    fn cut(&mut self, all: &str, full: Pixels, room: Pixels, ink: Hsla) -> Rc<Txt> {
        let n = ((room / full) * all.chars().count() as f32) as usize;
        let some: String = all.chars().take(n.saturating_sub(1)).chain(['…']).collect();
        Rc::new(Txt::shape_in(T::MONO_DS, &some, T::TX_SMALL, T::W_500, ink, 1., None, None, self.window, self.cx))
    }
}

fn mark_ink(r: &RefMark) -> Hsla { if r.current || r.kind == MarkKind::Head { T::bg0() } else if matches!(r.kind, MarkKind::Remote | MarkKind::Tag) { T::t3() } else { T::t2() } }
fn mark_icon(r: &RefMark) -> Ico { match r.kind { MarkKind::Tag => Ico::Tag, MarkKind::Remote => Ico::Cloud, _ if r.current => Ico::Check, _ => Ico::GitBranch } }

/// What a mark says under the pointer.
pub fn mark_tip(r: &RefMark) -> String {
    let name = match r.kind {
        MarkKind::Head => return "No branch is checked out".into(),
        MarkKind::Tag => format!("Tag {}", r.name),
        MarkKind::Remote => r.name.clone(),
        MarkKind::Branch if r.current => format!("The branch you are on: {}", r.name),
        MarkKind::Branch => r.name.clone(),
    };
    let level = r.remote.as_ref().map(|u| format!("Level with {u}"));
    let tree = r.worktree.as_ref().map(|w| format!("Checked out in {}", w.place()));
    [Some(name), level, tree].into_iter().flatten().collect::<Vec<_>>().join(". ")
}

/// A mark by itself, as the graph draws it (a commit's own screen).
pub fn mark(r: &RefMark) -> Div {
    let (cur, ink) = (r.current || r.kind == MarkKind::Head, mark_ink(r));
    let part = |i: Ico| div().flex().flex_none().items_center().gap(T::S_1).h_full().ml(px(1.)).pl(S::MARK_PX).border_l_1().border_color(T::line_2()).text_color(T::t3()).child(ico(i, S::MARK_IC));
    div().flex().flex_none().items_center().gap(T::S_1).h(S::MARK_H).px(S::MARK_PX).max_w(S::MARK_MAX).overflow_hidden().rounded(T::R_KEY).border_1()
        .border_color(if cur { transparent_black() } else if matches!(r.kind, MarkKind::Remote | MarkKind::Tag) { T::line() } else { T::line_2() })
        .when(cur, |d| d.bg(T::t1())).text_color(ink).text_size(T::TX_SMALL).font_weight(T::W_500).font_family(T::MONO_DS).line_height(relative(1.))
        .when(r.kind != MarkKind::Head, |d| d.child(div().flex_none().text_color(if cur { ink } else { T::t3() }).child(ico(mark_icon(r), S::MARK_IC))))
        .child(div().min_w_0().truncate().child(if r.kind == MarkKind::Head { "HEAD".to_string() } else { r.name.clone() }))
        .when(r.remote.is_some(), |d| d.child(part(Ico::Cloud)))
        .when_some(r.worktree.as_ref(), |d, w| d.child(part(Ico::Layers).child(w.name.clone())))
}

impl Element for RowEl {
    type RequestLayoutState = ();
    type PrepaintState = (Hitbox, Rc<LaidRow>);
    fn id(&self) -> Option<ElementId> { None }
    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> { None }
    fn request_layout(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, window: &mut Window, cx: &mut App) -> (LayoutId, ()) {
        let mut s = Style::default();
        s.size = size(relative(1.).into(), relative(1.).into());
        (window.request_layout(s, [], cx), ())
    }
    fn prepaint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), window: &mut Window, cx: &mut App) -> Self::PrepaintState {
        (window.insert_hitbox(b, HitboxBehavior::Normal), self.lay(b.size.width, window, cx))
    }
    fn paint(&mut self, _: Option<&GlobalElementId>, _: Option<&InspectorElementId>, b: Bounds<Pixels>, _: &mut (), (hit, laid): &mut Self::PrepaintState, window: &mut Window, cx: &mut App) {
        // A whole pixel, so that this row's edge is the next one's.
        let o = window.pixel_snap_point(b.origin);
        let ground = if self.sel || hit.is_hovered(window) { T::bg2() } else { self.ground };
        if !self.shown.flat { self.paint_lanes(b, o, ground, window); }
        // (In layers of its own: rows lie beside each other, never over.)
        window.paint_layer(b, |window| {
            w::paint::paint_draw(&laid.words, o, window, cx);
            for (path, at, color) in &laid.icons { let _ = window.paint_svg(Bounds { origin: at.origin + o, size: at.size }, path.clone(), None, TransformationMatrix::unit(), *color, cx); }
            if self.sel {
                let bar = Bounds { origin: o + point(px(0.), S::SEL_INSET), size: size(S::SEL_W, b.size.height - S::SEL_INSET * 2.) };
                window.paint_quad(fill(bar, T::accent()).corner_radii(px(1.)));
            }
            if let Some(focus) = self.ring {
                let (width, c) = if focus { (px(2.), T::accent()) } else { (px(1.), T::line_2()) };
                window.paint_quad(quad(Bounds { origin: o, size: b.size }, T::R_CTL, transparent_black(), width, c, BorderStyle::Solid));
            }
        });
    }
}

// ─── What Git's screens share ───

/// An icon of Crundi's own set.
pub fn ico(i: Ico, size: Pixels) -> Svg { svg().flex_none().path(i.path()).size(size).text_color(window_ink()) }
fn window_ink() -> Hsla { T::t3() }

/// The line over a list: an icon (`warn`: in its colour), the words, then its acts.
pub fn note(icon: Ico, warn: bool, words: impl Into<SharedString>) -> Div {
    div().flex().flex_none().items_center().gap(T::S_2).py(T::S_2).pl(T::S_4).pr(T::S_3).border_b_1().border_color(T::line()).text_size(T::TX_DESC).text_color(T::t2())
        .child(ico(icon, T::IC).text_color(if warn { T::warn() } else { T::t3() }))
        .child(div().flex_1().min_w_0().child(words.into()))
}

/// Nothing to show, and what that means.
pub fn empty(icon: Ico, title: impl Into<SharedString>, words: impl Into<w::Words>) -> Div {
    let words: w::Words = words.into();
    div().flex_1().flex().flex_col().items_center().justify_center().gap(T::S_1).p(T::S_6).text_center().text_size(T::TX)
        .child(ico(icon, T::IC_EMPTY))
        .child(div().mt(T::S_1).font_weight(T::W_500).child(title.into()))
        .when(!words.is_empty(), |d| d.child(div().max_w(S::EMPTY_MAX).text_size(T::TX_DESC).text_color(T::t2()).child(words.el(None))))
}

/// What could not be read, in the server's words, with Retry; or that the server has none of it.
pub fn failed(id: impl Into<ElementId>, what: &str, f: &Fail, retry: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> AnyElement {
    // (The web's words: Git for the repository itself.)
    if f.code == "unsupported-server" { return empty(Ico::GitBranch, format!("This server does not support {}", if what == "the repository" { "Git" } else { what }), "Update the server to use it.").into_any_element(); }
    let why = [if f.error == "Git could not do it" && !f.detail.is_empty() { "" } else { &f.error }, &f.detail].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(". ");
    div().p(T::S_3).child(w::alert_line(format!("Could not load {what}: {why}")).child(w::small_button(id, "Retry", Some(IconName::RefreshCw), w::Kind::Default).on_click(retry))).into_any_element()
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use super::super::store::tests::{again, filled};
    use core::prelude::v1::test;
    use serde_json::{json, Value};

    pub fn rows_of(name: &str) -> Value {
        let p = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../scripts/fixtures/git-graph/");
        serde_json::from_str::<Value>(&std::fs::read_to_string(format!("{p}{name}.json")).unwrap()).unwrap()["rows"].take()
    }
    fn shown(s: &GitStore) -> Shown { Shown::new(s.graph("").unwrap(), &Now::of(s, "")) }

    /// What runs over a row's lower edge goes on at the upper edge of the next one, for every history and both forms.
    #[test]
    fn lines_go_on_from_row_to_row() {
        let ends = |s: &Shapes, y: f32| { let mut v: Vec<i32> = s.strokes.iter().flat_map(|l| [l.points[0], *l.points.last().unwrap()]).filter(|p| (p.y - y).abs() < 0.01).map(|p| (p.x * 10.).round() as i32).collect(); v.sort(); v.dedup(); v };
        let mut seen = 0;
        for name in ["crossing", "detached", "linear", "many-branches", "octopus", "one-merge", "paged", "two-roots"] {
            let rows = rows_of(name);
            let head = rows[0]["hash"].clone();
            let sh = Rc::new(shown(&filled(rows, |r| r["head"]["hash"] = head)));
            assert!(sh.work.is_some() && sh.at(0).is_none() && sh.place(&sh.rows[0].hash) == Some(1));
            for wide in [true, false] {
                let h = Geometry::DEFAULT.of(if wide { Form::Wide } else { Form::Panel }).row;
                let of = |i: usize| RowEl { row: sh.at(i).cloned(), i, shown: sh.clone(), wide, ground: T::bg0(), lanes_w: px(0.), sel: false, ring: None, search: "".into(), laid: Default::default(), paths: Default::default() }.shapes();
                for i in 0..sh.len() - 1 { let (a, b) = (ends(&of(i), h), ends(&of(i + 1), 0.)); assert_eq!(a, b, "{name}, row {i}, wide {wide}"); seen += a.len(); }
            }
        }
        assert!(seen > 100);
    }

    #[test]
    fn what_a_mark_says() {
        let m = |v: Value| mark_tip(&RefMark::from_json(&v).unwrap());
        assert_eq!(m(json!({ "name": "dev", "kind": "branch", "current": true, "remote": "origin/dev" })), "The branch you are on: dev. Level with origin/dev");
        assert_eq!(m(json!({ "name": "fix", "kind": "branch", "worktree": { "dir": "../demo-fix", "name": "demo-fix" } })), "fix. Checked out in ../demo-fix");
        assert_eq!((m(json!({ "name": "v1", "kind": "tag" })), m(json!({ "name": "HEAD", "kind": "head" }))), ("Tag v1".into(), "No branch is checked out".into()));
    }

    /// Of a hundred commits only those in view are laid out; the keys, the choice, the place kept when it is read again.
    #[gpui::test]
    fn on_the_screen(cx: &mut TestAppContext) {
        let many = |from: usize| Value::Array((from..100).map(|i| json!({ "hash": format!("h{i}"), "short": format!("h{i}"), "subject": format!("Commit {i}"), "author": "Ada", "date": "2026-01-01T09:00:00Z", "parents": [], "lane": 0, "color": 0, "width": 1, "segs": [], "refs": if i == 3 { json!([{ "name": "dev", "kind": "branch", "current": true }]) } else { json!([]) } })).collect());
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let store = cx.update(|cx| cx.new(|_| filled(many(3), |r| r["counts"]["files"] = json!(0))));
        let s2 = store.clone();
        let (v, cx) = cx.add_window_view(|window, cx| GraphView::new(s2, "", true, window, cx));
        cx.simulate_resize(size(px(1000.), px(500.)));
        cx.run_until_parked();
        let said: Rc<RefCell<Vec<String>>> = Default::default();
        let to = said.clone();
        let _s = cx.update(|_, cx| cx.subscribe(&v, move |_, e: &Says, _| to.borrow_mut().push(format!("{e:?}"))));
        let laid = |v: &GraphView| v.laid.borrow().rows.len();
        v.read_with(cx, |v, _| { assert_eq!(v.shown.len(), 97); assert!((5..60).contains(&laid(v)), "{}", laid(v)); });
        assert_eq!(v.read_with(cx, |v, _| v.laid.borrow().rows["h3"].marks.len()), 1);

        cx.update(|window, cx| { let f = v.read(cx).focus.clone(); window.focus(&f, cx) });
        cx.simulate_keystrokes("down down enter");
        assert_eq!((v.read_with(cx, |v, _| v.key), said.borrow().as_slice()), (Some(1), ["Open(\"h4\")".to_string()].as_slice()));
        cx.simulate_keystrokes("end");
        cx.run_until_parked();
        let first = |v: &GraphView| { let y = -v.list.0.borrow().base_handle.offset().y; (v.shown.at((y / v.row_h()).floor() as usize).unwrap().hash.clone(), f32::from(y) % f32::from(v.row_h())) };
        let was = v.read_with(cx, |v, _| { assert_eq!(v.key, Some(96)); first(v) });
        assert_ne!(was.0, "h3");

        // Three newer ones, and a choice made before: both stay where they were.
        v.update(cx, |v, cx| { v.pick("h50", cx); v.pick("h51", cx); v.pick("h50", cx); });
        cx.update(|_, cx| GitStore::run(&store, cx, |s| again(s, many(0))));
        cx.run_until_parked();
        v.read_with(cx, |v, _| {
            assert_eq!((first(v), v.key, v.shown.len()), (was, Some(99), 100));
            assert_eq!(v.picks.iter().map(|p| p.hash.as_str()).collect::<Vec<_>>(), ["h51"]);
        });
        // A search or other branches hide it: it stays chosen, until Esc.
        cx.update(|_, cx| GitStore::run(&store, cx, |s| again(s, many(60))));
        cx.run_until_parked();
        assert_eq!(v.read_with(cx, |v, _| (v.shown.len(), v.picks.len())), (40, 1));
        cx.simulate_keystrokes("escape");
        assert!(v.read_with(cx, |v, _| v.picks.is_empty()));
    }

    /// The owner's try (31 Dec): a branch checked out in a worktree whose folder has a long name (a PC's chat,
    /// "5eed0001-7ee5-…") drew a blank mark: the folder's whole name was kept room for, so the branch had none,
    /// and then the folder's name did not fit either. Both names share the mark now, each cut with "…".
    #[gpui::test]
    fn a_long_worktree_name_leaves_the_mark_readable(cx: &mut TestAppContext) {
        let tree = "5eed0001-7ee5-4c0d-9a11-000000000001";
        let rows = json!([{ "hash": "h1", "short": "h1", "subject": "Brought back from Trees PC", "author": "Ada", "date": "2026-01-01T09:00:00Z", "parents": [], "lane": 0, "color": 0, "width": 1, "segs": [],
            "refs": [{ "name": "pc/trees-pc/5eed0001", "kind": "branch", "worktree": { "dir": format!("/srv/data/workers/worktrees/trees/{tree}"), "name": tree } }] }]);
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let store = cx.update(|cx| cx.new(|_| filled(rows, |r| r["counts"]["files"] = json!(0))));
        let (v, cx) = cx.add_window_view(|window, cx| GraphView::new(store, "", true, window, cx));
        cx.simulate_resize(size(px(700.), px(400.)));
        cx.run_until_parked();
        let (mark, texts) = v.read_with(cx, |v, _| {
            let l = v.laid.borrow().rows["h1"].clone();
            let texts: Vec<(String, Bounds<Pixels>)> = l.words.ops.iter().filter_map(|o| match o { w::paint::Op::Text { t, b } => Some((t.lines.iter().map(|l| l.text.to_string()).collect::<String>(), *b)), _ => None }).collect();
            (l.marks[0].0, texts)
        });
        let inside = |b: &Bounds<Pixels>| b.left() >= mark.left() && b.right() <= mark.right() + px(1.);
        let name = texts.iter().find(|(t, _)| t.starts_with("pc/")).unwrap_or_else(|| panic!("the branch's name is drawn in its mark {mark:?}: {texts:?}"));
        let folder = texts.iter().find(|(t, _)| t.starts_with("5eed")).unwrap_or_else(|| panic!("the folder's name is drawn in its mark {mark:?}: {texts:?}"));
        assert!(name.0.chars().count() >= 4 && folder.0.chars().count() >= 4, "some letters of each: {name:?} {folder:?}");
        assert!(inside(&name.1) && inside(&folder.1) && folder.1.left() > name.1.right(), "both in the mark, the name first: {mark:?} {name:?} {folder:?}");
    }

    /// The filter pressed before the branches were read: its list opens once they are, with them in it.
    #[gpui::test]
    fn the_filter_waits_for_the_branches(cx: &mut TestAppContext) {
        use super::super::store::{wired, Caps};
        wired::start();
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let caps = Caps { repos: true, graph: true, commit_act: true, stash_parts: true };
        let store = cx.update(|cx| cx.new(|_| { let mut s = filled(json!([]), |_| {}); s.forget_refs_for_tests(); s.caps = Some(caps); s }));
        let s2 = store.clone();
        let (v, cx) = cx.add_window_view(|window, cx| GraphView::new(s2, "", true, window, cx));
        cx.run_until_parked();
        v.update(cx, |v, cx| v.filter_press(Bounds::default(), true, cx));
        cx.run_until_parked();
        let on = |cx: &mut gpui::VisualTestContext| cx.update(|_, cx| (w::menu_opener(cx).as_deref() == Some(FILTER), w::menu_props(cx).to_string().contains("feature/x")));
        assert_eq!(on(cx), (false, false));
        let mut refs = super::super::diff::web::fixture("refs");
        refs["ok"] = json!(true);
        // (The view asks for them itself too; only the last answer counts.)
        while !wired::waiting().is_empty() { let r = refs.clone(); cx.update(|_, cx| wired::answer("", caps, Some(Ok(r)), cx)); cx.run_until_parked(); }
        cx.run_until_parked();
        assert_eq!(on(cx), (true, true));
    }
}
