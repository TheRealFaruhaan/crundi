//! A commit, or a stash (G7; the web's `Detail`): its words, its marks, who and
//! when, its parents, its files; and `Screens`, the graph with the commit
//! beside it, or over it where it is narrow.
//!
//! - A file's diff is another part's (git/diff has its rows, no screen yet): the
//!   place under the files is `set_diff`'s, and the file wanted is said
//!   (`Says::File`).
//! - The files are rows of a `list`: only those in view exist, and the words
//!   over them scroll away with them.

use super::{
    acts::{self, plural, Do, Now, What},
    asks::{self, At, Failure},
    branches,
    diff::model::{Changed, Commit, Of, Refused},
    graph::{failed, mark, mark_tip, GraphView, Says},
    menus, sizes as S,
    store::{Answer, Fail, GitStore, Kind, News, Stash},
};
use crundi_core::git_graph::{GraphRow, MarkKind, RefMark};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::rc::Rc;

/// What is open.
#[derive(Clone, Debug, PartialEq)]
pub enum Open { Commit(String), Stash(Stash) }
impl Open { pub fn hash(&self) -> &str { match self { Open::Commit(h) => h, Open::Stash(s) => &s.hash } } }

pub struct CommitView {
    store: Entity<GitStore>,
    repo: String,
    pub open: Open,
    data: Option<Rc<Commit>>,
    error: Option<Fail>,
    /// Which read an answer is of.
    load: u64,
    /// For a merge: the parent it is compared with.
    parent: usize,
    /// Its files against each parent that was chosen, and how many are past the limit.
    sides: std::collections::HashMap<usize, (Vec<Changed>, u32)>,
    file: Option<usize>,
    /// It has a head of its own (Close, "…"); narrow, the bar over it has them.
    head: bool,
    diff: Option<AnyView>,
    list: ListState,
    pub focus: FocusHandle,
    _sub: Subscription,
}
impl EventEmitter<Says> for CommitView {}

/// A letter for how a file changed, its colour, and what it says.
pub fn letter(status: &str) -> (&'static str, Hsla, &'static str) {
    match status {
        "added" => ("A", T::ok(), "New"), "untracked" => ("U", T::ok(), "New, not tracked"), "deleted" => ("D", T::bad(), "Deleted"), "renamed" => ("R", T::t2(), "Renamed"),
        "copied" => ("C", T::t2(), "Copied"), "conflicted" => ("!", T::warn(), "Conflicts"), "typechange" => ("T", T::t2(), "Type changed"), _ => ("M", T::t2(), "Changed"),
    }
}
/// A path's last part and its folder.
pub fn parts(p: &str) -> (&str, &str) { let p = p.trim_end_matches('/'); p.rsplit_once('/').map_or((p, ""), |(d, n)| (n, d)) }
/// What stands after a file's name: where it is, and what it was called.
fn place(f: &Changed) -> String {
    let dir = parts(&f.file).1;
    match &f.from { Some(from) => { let was = format!("was {}", parts(from).0); if dir.is_empty() { was } else { format!("{was}, {dir}") } } None => dir.into() }
}
/// What is said under the files: those not shown, and that the commit was cut short.
fn ends(c: &Commit) -> Vec<String> {
    [(c.more > 0).then(|| format!("and {}, not shown", plural(c.more as usize, "more file"))), c.truncated.then(|| "Cut short: the commit is too large to show whole".to_string())].into_iter().flatten().collect()
}
pub fn plus(add: u32, del: u32) -> Div {
    div().flex().flex_none().gap(S::GAP).text_size(T::TX_META).font_family(T::MONO_DS).when(add > 0, |d| d.child(div().text_color(T::ok()).child(format!("+{add}")))).when(del > 0, |d| d.child(div().text_color(T::bad()).child(format!("\u{2212}{del}"))))
}

/// The bar of what is chosen, at the start of its row (`.is-sel::after`).
pub fn sel_bar() -> Div { div().absolute().left_0().top(S::SEL_INSET).bottom(S::SEL_INSET).w(S::SEL_W).rounded(px(1.)).bg(T::accent()) }
/// The row the keys are on.
pub fn ring() -> Div { div().absolute().inset_0().rounded(T::R_CTL).border_2().border_color(T::accent()) }
/// A changed file of a commit, or of a comparison.
pub fn file_row(id: impl Into<ElementId>, f: &Changed, sel: bool, keys: bool) -> Stateful<Div> {
    let (l, ink, _) = letter(&f.status);
    div().id(id).relative().h(S::FILE).flex().items_center().gap(T::S_2).px(T::S_2).rounded(T::R_CTL).text_size(T::TX).text_color(T::t1()).cursor_pointer()
        .when(sel, |d| d.bg(T::bg2()).child(sel_bar())).hover(|d| d.bg(T::bg2())).when(keys, |d| d.child(ring()))
        .child(w::find::mark(f.file.clone()))
        .child(div().flex_none().w(S::BRANCH_IC_W).flex().justify_center().text_size(T::TX_META).font_weight(T::W_500).font_family(T::MONO_DS).text_color(ink).child(l))
        .child(div().min_w_0().truncate().child(parts(&f.file).0.to_string()))
        .child(div().flex_1().min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(place(f)))
        .child(plus(f.add, f.del))
}

impl CommitView {
    pub fn new(store: Entity<GitStore>, repo: &str, open: Open, head: bool, cx: &mut Context<Self>) -> Self {
        let _sub = cx.subscribe(&store, |v: &mut CommitView, _, n: &News, cx| if n.repo == v.repo && matches!(n.kind, Kind::Ops | Kind::Refs) || n.kind == Kind::Repos { cx.notify() });
        let mut v = CommitView { store, repo: repo.into(), open, data: None, error: None, load: 0, parent: 0, sides: Default::default(), file: None, head, diff: None, list: ListState::new(0, ListAlignment::Top, S::FILE * 8.), focus: branches::stop(cx), _sub };
        v.read(cx);
        v
    }
    /// Another one in its place.
    pub fn show(&mut self, open: Open, cx: &mut Context<Self>) {
        if self.open == open && self.error.is_none() { return; }
        self.open = open;
        self.read(cx);
    }
    pub fn set_head(&mut self, on: bool, cx: &mut Context<Self>) { if self.head != on { self.head = on; cx.notify(); } }
    /// The view of its file's diff, under the files.
    pub fn set_diff(&mut self, v: Option<AnyView>, cx: &mut Context<Self>) { self.diff = v; cx.notify(); }

    fn read(&mut self, cx: &mut Context<Self>) {
        self.load += 1;
        (self.data, self.error, self.parent, self.file) = (None, None, 0, None);
        self.sides.clear();
        self.list.reset(0);
        cx.notify();
        let (load, s, me) = (self.load, self.store.clone(), cx.weak_entity());
        let (repo, hash) = (self.repo.clone(), self.open.hash().to_string());
        // (How it is asked for hangs on what the server can do.)
        cx.defer(move |cx| GitStore::known(&s.clone(), cx, move |ok, cx| {
            if !ok { return; }
            let st = s.read(cx);
            let path = st.route("show", &repo, &[("hash", hash), ("parts", if st.has_graph() { "1".into() } else { String::new() })]);
            GitStore::get(&s, path, cx, move |r, cx| { let _ = me.update(cx, |v, cx| if v.load == load { v.took(r, cx) }); });
        }));
    }
    fn took(&mut self, r: Answer, cx: &mut Context<Self>) {
        // (An older server's answer is the commit itself.)
        let r = r.map(|v| if v["commit"].is_object() { v } else { json!({ "ok": true, "commit": v }) });
        match r.and_then(|v| Commit::read(&v).map_err(|Refused { code, error, detail }| Fail { code, error, detail, ..Default::default() })) {
            Ok(c) => { self.list.reset(1 + c.files.len() + ends(&c).len()); self.data = Some(Rc::new(c)); if self.head { self.pick(0, cx); } }
            Err(f) => self.error = Some(f),
        }
        cx.notify();
    }

    fn stash(&self) -> Option<&Stash> { match &self.open { Open::Stash(s) => Some(s), _ => None } }
    /// What its files' diffs are of.
    fn of(&self, c: &Commit) -> Of { match self.stash() { Some(s) => Of::Stash(s.hash.clone()), None => c.of(self.parent) } }

    fn pick(&mut self, i: usize, cx: &mut Context<Self>) {
        let Some((c, f)) = self.data.clone().and_then(|c| c.files.get(i).cloned().map(|f| (c, f))) else { return };
        self.file = Some(i);
        cx.emit(Says::File { of: self.of(&c), file: f });
        cx.notify();
    }
    /// A merge against its other parent: its files are that parent's own, read when it is chosen the first time.
    pub fn against(&mut self, i: usize, cx: &mut Context<Self>) {
        let Some((c, p)) = self.data.clone().and_then(|c| c.parents.get(i).cloned().map(|p| (c, p))).filter(|_| self.parent != i) else { return };
        self.sides.entry(self.parent).or_insert_with(|| (c.files.clone(), c.more));
        self.parent = i;
        self.load += 1;
        if self.sides.contains_key(&i) { return self.side(cx); }
        cx.notify();
        let (load, s, me) = (self.load, self.store.clone(), cx.weak_entity());
        let s2 = self.store.read(cx);
        let path = s2.route("show", &self.repo, &[("hash", c.hash.clone()), ("parts", if s2.has_graph() { "1".into() } else { String::new() }), ("against", p.clone())]);
        // (A server that does not know `against` answers with the first parent's: the comparison of the two has them.)
        let other = s2.route("compare", &self.repo, &[("from", p.clone()), ("to", c.hash.clone())]);
        GitStore::get(&s.clone(), path, cx, move |r, cx| {
            let got = r.ok().and_then(|v| Commit::read(&v).ok()).filter(|c| c.against == p);
            if let Some(c) = got { let _ = me.update(cx, |v, cx| if v.load == load { v.sides.insert(i, (c.files, c.more)); v.side(cx) }); return; }
            GitStore::get(&s, other, cx, move |r, cx| {
                let _ = me.update(cx, |v, cx| {
                    if v.load != load { return; }
                    match r {
                        Ok(a) if a["ok"] == true => {
                            let files: Vec<Changed> = a["files"].as_array().into_iter().flatten().map(Changed::read).collect();
                            let more = (a["filesCount"].as_u64().unwrap_or(0) as usize).saturating_sub(files.len()) as u32;
                            v.sides.insert(i, (files, more));
                            v.side(cx);
                        }
                        r => {
                            let why = match r { Err(f) if !f.error.is_empty() => f.error, _ => "Could not read the files".into() };
                            v.parent = 0;
                            v.side(cx);
                            crate::with_window(cx, move |window, cx| w::toast(window, cx, why, w::Toast::Error));
                        }
                    }
                });
            });
        });
    }
    /// The files of the parent that is chosen; the open one stays open when that side changed it too, else the first is.
    fn side(&mut self, cx: &mut Context<Self>) {
        let (Some(c), Some((files, more))) = (self.data.clone(), self.sides.get(&self.parent).cloned()) else { return };
        let was = self.file.and_then(|i| c.files.get(i)).map(|f| f.file.clone());
        let c = Commit { files, more, ..(*c).clone() };
        let at = c.files.iter().position(|f| Some(&f.file) == was.as_ref());
        self.list.reset(1 + c.files.len() + ends(&c).len());
        self.file = None;
        self.data = Some(Rc::new(c));
        if self.head || was.is_some() { self.pick(at.unwrap_or(0), cx); }
        cx.notify();
    }
    fn press(&mut self, e: &KeyDownEvent, _: &mut Window, cx: &mut Context<Self>) {
        let n = self.data.as_ref().map_or(0, |c| c.files.len());
        let to = match e.keystroke.key.as_str() {
            "down" => self.file.map_or(0, |f| f + 1), "up" => self.file.map_or(0, |f| f.saturating_sub(1)), "home" => 0, "end" => n.saturating_sub(1),
            "escape" => { cx.stop_propagation(); return cx.emit(Says::Close); }
            _ => return,
        };
        cx.stop_propagation();
        if n == 0 { return; }
        self.pick(to.min(n - 1), cx);
        self.list.scroll_to_reveal_item(1 + to.min(n - 1));
    }

    /// The commit as a row of the graph, for its menu.
    fn as_row(c: &Commit) -> Rc<GraphRow> { Rc::new(GraphRow { hash: c.hash.clone(), short: c.short.clone(), parents: c.parents.clone(), author: c.author.clone(), email: c.email.clone(), date: c.date.clone(), subject: c.subject.clone(), ..Default::default() }) }
    fn menu(this: &Entity<Self>, place: w::Placement, keyboard: bool, cx: &mut App) {
        let v = this.read(cx);
        let Some(c) = v.data.clone() else { return };
        let n = Now { wide: true, ..Now::of(v.store.read(cx), &v.repo) };
        let me = this.downgrade();
        menus::open(menus::commit(&Self::as_row(&c), &c.body, &n), Some(c.subject.clone().into()), place, w::MenuOpts { keyboard, ..Default::default() }, cx, move |act, _, cx| { let _ = me.update(cx, |_, cx| cx.emit(Says::Do(act))); });
    }

    /// All that stands over the files.
    fn over(&self, c: &Rc<Commit>, cx: &mut Context<Self>) -> Div {
        let n = Now::of(self.store.read(cx), &self.repo);
        let stash = self.stash();
        let meta = |t: String| div().flex_none().child(t);
        let when = |i: usize, date: &str| w::tip(meta(acts::ago(date)).id(("git-commit-when", i)), acts::long_time(date));
        let title = stash.map(|s| s.message.clone()).filter(|m| !m.is_empty()).unwrap_or_else(|| c.subject.clone());
        let me = cx.entity();
        // (A collaborator's commit has no menu: nothing of the owner's is done to it.)
        let collab = self.store.read(cx).collab;
        let say = |d: Do| cx.listener(move |_, _: &ClickEvent, _, cx| cx.emit(Says::Do(d.clone())));
        let hash_button = |id: ElementId| div().id(id).flex().flex_none().items_center().gap(T::S_1).cursor_pointer().text_color(T::t2()).font_family(T::MONO_DS).rounded(T::R_KEY).tab_index(0).focus_visible(|d| d.bg(T::bg3())).hover(|d| d.text_color(T::t1()));
        let head = div().flex().items_start().gap(T::S_1)
            .child(div().flex_1().min_w_0().mt(S::TITLE_DOWN).text_size(S::TITLE).line_height(relative(1.45)).font_weight(T::W_500).text_color(T::t1()).child(title))
            .when(self.head && stash.is_none() && !collab, |d| d.child(w::icon_button("git-commit-more", IconName::Ellipsis, "What to do with it").on_click(move |e, window, cx| { let (me, at, key) = (me.clone(), e.position(), window.last_input_was_keyboard()); cx.defer(move |cx| Self::menu(&me, w::Placement::At(at), key, cx)); })))
            .when(self.head, |d| d.child(w::icon_button("git-commit-x", IconName::X, "Close").on_click(cx.listener(|_, _, _, cx| cx.emit(Says::Close)))));
        let line = div().flex().flex_wrap().items_center().gap_x(T::S_3).gap_y(T::S_2).mt(T::S_3).text_size(T::TX_META).text_color(T::t3());
        let line = match stash {
            Some(s) => line.child(meta(format!("Stashed on {}", s.branch))).child(when(0, if c.date.is_empty() { &s.date } else { &c.date })),
            None => {
                let refs = c.refs.iter().enumerate().map(|(i, m)| {
                    let kind = MarkKind::parse(&m.kind);
                    let mut r = RefMark { name: m.name.clone(), kind, current: kind == MarkKind::Branch && m.name == n.branch(), ..Default::default() };
                    r.worktree = super::store::mark_elsewhere(Some(&n.repo), &r).cloned();
                    w::tip(mark(&r).id(("git-commit-mark", i)), mark_tip(&r))
                }).collect::<Vec<_>>();
                let parents = c.parents.iter().enumerate().map(|(i, p)| {
                    let to = p.clone();
                    let tip = if c.parents.len() < 2 { "Its parent".to_string() } else if i == 0 { "Its first parent".into() } else { format!("Parent {}", i + 1) };
                    w::tip(hash_button(("git-commit-parent", i).into()).child(w::icon(IconName::ArrowDown, S::HASH_IC).text_color(T::t3())).child(p.chars().take(7).collect::<String>()).on_click(cx.listener(move |_, _, _, cx| cx.emit(Says::Open(to.clone())))), tip)
                }).collect::<Vec<_>>();
                let author = meta(c.author.clone()).id("git-commit-author").text_color(T::t2()).font_weight(T::W_500);
                line.children(refs)
                    .child(if c.email.is_empty() { author.into_any_element() } else { w::tip(author, c.email.clone()).into_any_element() })
                    .when(!c.committer.is_empty() && c.committer != c.author, |d| d.child(meta(format!("committed by {}", c.committer))))
                    .child(when(0, &c.date))
                    .when(self.head, |d| d.child(w::tip(hash_button("git-commit-hash".into()).child(c.short.clone()).child(w::icon(IconName::Copy, S::HASH_IC).text_color(T::t3())).on_click(say(Do::Copy { text: c.hash.clone(), said: "Copied the hash" })), "Copy the whole hash")))
                    .children(parents)
            }
        };
        let acts_of = stash.map(|s| {
            let off = n.off(What::Checkout);
            let b = |b: gpui_component::button::Button| { let b = w::disabled(b, off.is_some()); match off.clone().filter(|o| !o.is_empty()) { Some(o) => b.tooltip(o), None => b } };
            let h = || s.hash.clone();
            div().flex().flex_wrap().gap(T::S_2).mt(T::S_4)
                .child(b(w::small_button("git-stash-apply", "Apply", None, w::Kind::Default)).on_click(say(Do::StashApply(h()))))
                .child(b(w::small_button("git-stash-pop", "Pop", None, w::Kind::Default)).on_click(say(Do::StashPop(h()))))
                .child(b(w::small_button("git-stash-branch", "New branch from this stash…", None, w::Kind::Ghost)).on_click(say(Do::StashBranch(h()))))
                .child(b(w::small_button("git-stash-drop", "Drop…", None, w::Kind::Ghost).text_color(T::bad())).on_click(say(Do::StashDrop(h()))))
        });
        let (add, del) = c.totals();
        let count = format!("{}{}", c.files.len(), if c.more > 0 { "+" } else { "" });
        let against = (c.parents.len() > 1 && stash.is_none()).then(|| {
            let opts: Vec<(String, String)> = c.parents.iter().enumerate().map(|(i, p)| (i.to_string(), format!("Against {}", p.chars().take(7).collect::<String>()))).collect();
            let opts: Vec<(&str, &str)> = opts.iter().map(|o| (o.0.as_str(), o.1.as_str())).collect();
            let me = cx.weak_entity();
            div().flex().px(T::S_4).pb(T::S_3).child(w::option_buttons("git-commit-against", &opts, &self.parent.to_string(), false, move |v, _, cx| { let i = v.parse().unwrap_or(0); let _ = me.update(cx, |v, cx| v.against(i, cx)); }))
        });
        div().flex().flex_col().w_full()
            .child(div().pt(T::S_4).pl(T::S_4).pr(T::S_3).pb(T::S_3).child(head)
                .when(!c.body.is_empty() && stash.is_none(), |d| d.child(div().max_w(S::BODY_MAX).mt(T::S_2).text_size(T::TX_DESC).line_height(relative(1.55)).text_color(T::t2()).child(c.body.clone())))
                .child(line).children(acts_of))
            .children(against)
            .child(div().flex().items_center().gap(T::S_2).h(T::H_CTL).mx(T::S_3).text_size(T::TX_META).text_color(T::t2())
                .child("Files").child(div().font_family(T::MONO_DS).text_color(T::t3()).child(count)).child(div().flex_1()).child(plus(add, del).pr(T::S_1)))
    }

    fn row(&self, i: usize, f: &Changed, ring: bool, cx: &mut Context<Self>) -> AnyElement {
        let sel = self.file == Some(i);
        let el = file_row(("git-commit-file", i), f, sel, sel && ring).on_click(cx.listener(move |v, _, window, cx| { window.focus(&v.focus, cx); v.pick(i, cx) }));
        div().w_full().px(T::S_2).child(w::tip(el, format!("{}. {}", f.file, letter(&f.status).2))).into_any_element()
    }

    fn item(&self, i: usize, ring: bool, cx: &mut Context<Self>) -> AnyElement {
        let Some(c) = self.data.clone() else { return div().into_any_element() };
        match i.checked_sub(1) {
            None => self.over(&c, cx).into_any_element(),
            Some(f) => match c.files.get(f) { Some(x) => self.row(f, x, ring, cx), None => div().p(T::S_2).pl(T::S_4).text_size(T::TX_META).text_color(T::t3()).children(ends(&c).into_iter().nth(f - c.files.len())).into_any_element() },
        }
    }

    pub fn props(&self) -> Value {
        json!({ "open": self.open.hash(), "stash": self.stash().is_some(), "error": self.error.as_ref().map(|e| e.error.clone()), "parent": self.parent, "file": self.file,
            "commit": self.data.as_ref().map(|c| json!({ "subject": c.subject, "body": c.body, "parents": c.parents, "files": c.files.iter().map(|f| f.file.clone()).collect::<Vec<_>>(), "more": c.more })) })
    }
}

impl Render for CommitView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-commit");
        // (The keys are the whole screen's: Escape leaves it while it is still being read.)
        let root = div().id("git-commit").track_focus(&self.focus).tab_index(0).on_key_down(cx.listener(Self::press)).size_full().min_w_0().flex().flex_col().bg(T::bg1()).text_color(T::t1());
        if let Some(f) = &self.error { return root.child(failed("git-commit-retry", "the commit", f, cx.listener(|v, _, _, cx| v.read(cx)))); }
        if self.data.is_none() { return root.child(branches::reading("Reading the commit")); }
        let ring = self.focus.is_focused(window) && window.last_input_was_keyboard();
        let me = cx.weak_entity();
        let files = list(self.list.clone(), move |i, _, cx| me.update(cx, |v, cx| v.item(i, ring, cx)).unwrap_or_else(|_| div().into_any_element()));
        // (Over a diff it is as high as its files, and gives way to the least a diff keeps: `.gt-cdwrap`.)
        let files = if self.diff.is_some() { files.with_sizing_behavior(ListSizingBehavior::Infer).w_full().flex_initial().min_h_0().pb(T::S_3) } else { files.size_full().flex_1().min_h_0().pb(T::S_3) };
        root.child(files)
            .when_some(self.diff.clone(), |d, v| d.child(div().flex_1().min_h(S::DIFF_MIN).border_t_1().border_color(T::line()).child(v.cached(StyleRefinement::default().size_full()))))
    }
}

// ─── The graph and what is open in it ───

/// Git's graph with the commit beside it from 900 on, over it with a way back below that. What it does not do itself
/// it says on (`Says`), for whoever puts Git's tab together.
pub struct Screens {
    store: Entity<GitStore>,
    repo: String,
    pub graph: Entity<GraphView>,
    pub commit: Option<Entity<CommitView>>,
    width: Pixels,
    /// Where a list opens: what was pressed last.
    place: Bounds<Pixels>,
    /// Where this screen is, for a list that the keys open.
    area: Bounds<Pixels>,
    /// Shows what failed, with its detail and its ways on.
    failed: Option<Rc<dyn Fn(Failure, &mut App)>>,
    /// The bands, under the bar of a commit that has the whole width.
    pub under: Option<AnyView>,
    subs: Vec<Subscription>,
}
impl EventEmitter<Says> for Screens {}

impl Screens {
    pub fn new(store: Entity<GitStore>, repo: &str, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let graph = cx.new(|cx| GraphView::new(store.clone(), repo, true, window, cx));
        let subs = vec![
            cx.subscribe_in(&graph, window, |v: &mut Screens, _, e: &Says, window, cx| v.said(e.clone(), window, cx)),
        ];
        Screens { store, repo: repo.into(), graph, commit: None, width: px(0.), place: Default::default(), area: Default::default(), failed: None, under: None, subs }
    }
    /// Who shows what failed (the bands over the changes): the act's words, git's own, and what can be done about it, Try
    /// again among them. With none, a question says it.
    pub fn set_failed(&mut self, f: Option<Rc<dyn Fn(Failure, &mut App)>>) { self.failed = f; }
    fn wide(&self) -> bool { self.width >= S::WIDE }

    /// What Git's acts need to know, said to this screen's listeners.
    pub fn at(&self, cx: &mut Context<Self>) -> At {
        let (me, m2, repo) = (cx.weak_entity(), cx.weak_entity(), self.repo.clone());
        At { store: self.store.clone(), repo: self.repo.clone(), place: self.place, under: None, failed: self.failed.clone(), shows: Rc::new(move |cx| m2.upgrade().is_some_and(|v| v.read(cx).repo == repo)), pass: Rc::new(move |s, window, cx| { let _ = me.update(cx, |v, cx| v.said(s, window, cx)); }) }
    }
    /// Do what was picked. A list of its own (the stashes, the tags) opens where the mouse is; by the keys, which have no
    /// such place, under this screen's bar. Who knows the button says it: `act_from`.
    pub fn act(&mut self, d: Do, window: &mut Window, cx: &mut Context<Self>) {
        let place = if window.last_input_was_keyboard() { Bounds { origin: self.area.origin + point(T::S_3, px(0.)), size: size(px(0.), S::BAR) } } else { Bounds { origin: window.mouse_position(), size: Default::default() } };
        self.act_from(d, place, window, cx)
    }
    /// The same from a button: `place` is its bounds, and what it opens stands under it.
    pub fn act_from(&mut self, d: Do, place: Bounds<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        self.place = place;
        let at = self.at(cx);
        window.defer(cx, move |window, cx| asks::go(d, &at, window, cx));
    }

    pub fn said(&mut self, s: Says, window: &mut Window, cx: &mut Context<Self>) {
        match s {
            Says::Open(h) => self.show(Open::Commit(h), window, cx),
            Says::Stash(s) => self.show(Open::Stash(s), window, cx),
            Says::Close => self.close(window, cx),
            Says::StashGone(h) => if self.commit.as_ref().is_some_and(|c| matches!(&c.read(cx).open, Open::Stash(s) if s.hash == h)) { self.close(window, cx) },
            Says::Picked => self.graph.update(cx, |g, cx| g.clear_picks(cx)),
            Says::Do(Do::Pick(h)) => self.graph.update(cx, |g, cx| g.pick(&h, cx)),
            // Another screen's: whoever has it.
            Says::Do(d @ (Do::Compare { .. } | Do::Conflicts(_) | Do::OpenDiff(_) | Do::OpenConflict(_) | Do::OpenFile(_) | Do::ShowInFiles(_) | Do::History(_) | Do::Blame(_) | Do::Stage(_) | Do::Unstage(_))) => cx.emit(Says::Do(d)),
            Says::Do(d) => self.act(d, window, cx),
            s @ (Says::Changes | Says::File { .. }) => cx.emit(s),
        }
    }
    pub fn show(&mut self, open: Open, window: &mut Window, cx: &mut Context<Self>) {
        self.graph.update(cx, |g, cx| g.set_open(open.hash(), cx));
        match &self.commit {
            Some(c) => c.update(cx, |c, cx| c.show(open, cx)),
            None => {
                let (s, r, head) = (self.store.clone(), self.repo.clone(), self.wide());
                let c = cx.new(|cx| CommitView::new(s, &r, open, head, cx));
                self.subs.push(cx.subscribe_in(&c, window, |v: &mut Screens, _, e: &Says, window, cx| v.said(e.clone(), window, cx)));
                self.commit = Some(c);
            }
        }
        // Over the graph it has the keys.
        if !self.wide() && let Some(c) = &self.commit { let f = c.read(cx).focus.clone(); window.focus(&f, cx); }
        cx.notify();
    }
    pub fn close(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.commit = None;
        self.graph.update(cx, |g, cx| g.set_open("", cx));
        let f = self.graph.read(cx).focus.clone();
        window.focus(&f, cx);
        cx.notify();
    }
    fn resized(&mut self, area: Bounds<Pixels>, cx: &mut Context<Self>) {
        self.area = area;
        let width = area.size.width;
        if self.width == width { return; }
        let was = self.wide();
        self.width = width;
        let wide = self.wide();
        self.graph.update(cx, |g, cx| g.set_wide(wide, cx));
        if let Some(c) = &self.commit { c.update(cx, |c, cx| c.set_head(wide, cx)); }
        if was != wide { cx.notify(); }
    }

    /// Narrow: the way back over the commit, and its menu.
    fn back_bar(&self, c: &Entity<CommitView>, cx: &mut Context<Self>) -> Div {
        let v = c.read(cx);
        let stash = v.stash().is_some();
        let short: String = v.data.as_ref().map(|d| d.short.clone()).unwrap_or_else(|| v.open.hash().chars().take(7).collect());
        let hash = v.open.hash().to_string();
        let c = c.clone();
        div().flex().flex_none().items_center().gap(T::S_2).h(S::SUB).pl(T::S_2).pr(T::S_2).border_b_1().border_color(T::line()).text_size(T::TX)
            .child(w::icon_button("git-commit-back", IconName::ArrowLeft, "Back").on_click(cx.listener(|v, _, window, cx| v.close(window, cx))))
            .child(div().flex_1().min_w_0().truncate().font_weight(T::W_500).when(!stash, |d| d.font_family(T::MONO_DS)).child(if stash { "Stash".to_string() } else { short }))
            .when(!stash, |d| d.child(w::icon_button("git-commit-copy", IconName::Copy, "Copy the hash").on_click(cx.listener(move |v, _, window, cx| v.act(Do::Copy { text: hash.clone(), said: "Copied the hash" }, window, cx)))))
            .when(!stash && !self.store.read(cx).collab, |d| d.child(w::icon_button("git-commit-more", IconName::Ellipsis, "What to do with it").on_click(move |e, window, cx| { let (c, at, key) = (c.clone(), e.position(), window.last_input_was_keyboard()); cx.defer(move |cx| CommitView::menu(&c, w::Placement::At(at), key, cx)); })))
    }

    pub fn set_ground(&self, ground: Hsla, cx: &mut App) { self.graph.update(cx, |g, cx| g.set_ground(ground, cx)); }
    pub fn props(&self, cx: &App) -> Value { json!({ "repo": self.repo, "width": f32::from(self.width), "wide": self.wide(), "graph": self.graph.read(cx).props(cx), "commit": self.commit.as_ref().map(|c| c.read(cx).props()) }) }
}

impl Render for Screens {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-screens");
        let me = cx.weak_entity();
        let measure = canvas(move |b, _, cx| { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |v, cx| v.resized(b, cx)); }); }, |_, _, _, _| {}).absolute().size_full();
        let full = || StyleRefinement::default().size_full();
        let graph = || AnyView::from(self.graph.clone()).cached(full());
        let root = div().id("git-screens").relative().size_full().min_w_0().flex().child(measure);
        let root = match self.commit.clone() {
            None => root.child(div().flex_1().min_w_0().h_full().child(graph())),
            Some(c) if self.wide() => root.child(div().flex_1().min_w_0().h_full().child(graph()))
                .child(div().flex_none().w(S::DETAIL.min(self.width * 0.62)).h_full().border_l_1().border_color(T::line()).child(AnyView::from(c).cached(full()))),
            Some(c) => root.flex_col().child(self.back_bar(&c, cx)).children(self.under.clone()).child(div().flex_1().min_h_0().w_full().child(AnyView::from(c).cached(full()))),
        };
        root
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_a_file_says() {
        let f = |file: &str, from: Option<&str>| Changed::read(&json!({ "file": file, "from": from, "status": "renamed" }));
        assert_eq!((place(&f("src/a.js", None)), place(&f("a.js", None))), ("src".into(), String::new()));
        assert_eq!((place(&f("docs/new.md", Some("docs/old.md"))), place(&f("new.md", Some("old.md")))), ("was old.md, docs".into(), "was old.md".into()));
        assert_eq!((letter("added").0, letter("renamed").0, letter("what").0, parts("lib/").0), ("A", "R", "M", "lib"));
    }

    #[test]
    fn what_stands_under_the_files() {
        let c = |more: u32, cut: bool| ends(&Commit::read(&json!({ "ok": true, "commit": { "hash": "a", "more": more, "truncated": cut } })).unwrap());
        assert_eq!((c(0, false).len(), c(2, false)), (0, vec!["and 2 more files, not shown".to_string()]));
        assert_eq!(c(1, true), ["and 1 more file, not shown", "Cut short: the commit is too large to show whole"]);
    }

    /// A stash that is gone is not on show any more; another one stays.
    #[gpui::test]
    fn a_stash_that_is_gone_closes(cx: &mut gpui::TestAppContext) {
        super::super::store::wired::start();
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let store = cx.update(|cx| cx.new(|_| super::super::store::tests::filled(json!([]), |_| {})));
        let (v, cx) = cx.add_window_view(|window, cx| Screens::new(store, "", window, cx));
        let mut say = |e: Says| { cx.update(|window, cx| v.update(cx, |v, cx| v.said(e, window, cx))); cx.run_until_parked(); v.read_with(cx, |v, _| v.commit.is_some()) };
        assert!(say(Says::Stash(super::super::store::Stash { hash: "s1".into(), ..Default::default() })));
        assert!(say(Says::StashGone("s2".into())));
        assert!(!say(Says::StashGone("s1".into())));

        // By the keys a list opens under this screen's bar, not where the mouse was left; from a button, under that.
        cx.simulate_mouse_move(point(px(300.), px(400.)), None, gpui::Modifiers::default());
        let mut place = |keys: bool, from: Option<Bounds<Pixels>>| {
            if keys { cx.simulate_keystrokes("a") } else { cx.simulate_click(point(px(300.), px(400.)), gpui::Modifiers::default()) }
            cx.update(|window, cx| v.update(cx, |v, cx| match from { Some(b) => v.act_from(Do::Refresh, b, window, cx), None => v.act(Do::Refresh, window, cx) }));
            v.read_with(cx, |v, _| (v.area, v.place))
        };
        let (area, at) = place(true, None);
        assert_eq!((at.origin, at.size.height), (area.origin + point(T::S_3, px(0.)), S::BAR));
        assert_eq!(place(false, None).1.origin, point(px(300.), px(400.)));
        let b = Bounds { origin: point(px(9.), px(8.)), size: size(px(7.), px(6.)) };
        assert_eq!(place(true, Some(b)).1, b);
    }
}
