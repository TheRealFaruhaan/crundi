//! Branches, remotes and tags (G8; the web's `branchesPop`, `remotesDialog`
//! and `tagsMenu`), and the layer Git's own lists open in.
//!
//! - The branches: find one, check it out, or make one of the name typed. The
//!   keys stay in the field: ↑ ↓ go over the rows, Enter takes the one they are
//!   on, Shift F10 opens its menu. A branch that is checked out in another
//!   folder says where and is not taken from here.
//! - Only the rows in view exist.

use super::{
    acts::{self, plural, Do, Now},
    asks::{self, At},
    graph::ico,
    menus, sizes as S,
    store::{Branch, GitStore, Kind, News, Refs, RemoteBranch},
};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::{input::{MoveDown, MoveUp}, FocusTrapElement as _};
use serde_json::{json, Value};
use std::{ops::Range, rc::Rc};

// ─── The layer ───

struct Shown { at: Bounds<Pixels>, body: AnyView, focus: FocusHandle, back: Option<FocusHandle> }
/// A list of Git's own under what opened it, over everything but the menus. (The kit has no popover that holds
/// buttons and a field yet.) The view that has Git's screens draws it once: `layer`.
#[derive(Default)]
pub struct PopLayer(Option<Shown>);
struct Host(Entity<PopLayer>);
impl Global for Host {}

pub fn layer(cx: &mut App) -> Entity<PopLayer> {
    if let Some(h) = cx.try_global::<Host>() { return h.0.clone(); }
    let e = cx.new(|_| PopLayer::default());
    cx.set_global(Host(e.clone()));
    e
}
/// Open `body` under `at`, its keys starting at `first`.
pub fn pop(at: Bounds<Pixels>, body: AnyView, first: &FocusHandle, window: &mut Window, cx: &mut App) {
    let l = layer(cx);
    let back = l.read(cx).0.as_ref().map_or_else(|| window.focused(cx), |o| o.back.clone());
    let focus = cx.focus_handle();
    l.update(cx, |l, cx| { l.0 = Some(Shown { at, body, focus, back }); cx.notify(); });
    window.focus(first, cx);
}
/// A popover is open.
pub fn popped(cx: &App) -> bool { cx.try_global::<Host>().is_some_and(|h| h.0.read(cx).0.is_some()) }
/// Close it (deferred: what is pressed in it may close it); the keys go back to where they were.
pub fn pop_close(cx: &mut App) {
    let l = layer(cx);
    crate::with_window(cx, move |window, cx| {
        let Some(o) = l.update(cx, |l, cx| { let o = l.0.take(); if o.is_some() { cx.notify(); } o }) else { return };
        // (Something else has them already, a dialog the pick opened: they stay there.)
        if let Some(b) = o.back.filter(|_| window.focused(cx).is_none() || o.focus.contains_focused(window, cx)) { window.focus(&b, cx); }
    });
}
pub fn pop_open(cx: &App) -> bool { cx.try_global::<Host>().is_some_and(|h| h.0.read(cx).0.is_some()) }

impl Render for PopLayer {
    fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let Some(o) = &self.0 else { return div().into_any_element() };
        let vp = window.viewport_size();
        let card = div().id("git-pop").occlude().w(S::POP).max_w(vp.width - T::S_4).max_h(vp.height - T::S_4).flex().flex_col().p(S::POP_PAD)
            .bg(T::bg2()).border_1().border_color(T::line_2()).rounded(T::R_CARD).shadow(T::shadow_float()).text_color(T::t1())
            // (A row's menu lies over it: a press there is the menu's.)
            .on_mouse_down_out(|_, _, cx| if w::menu_props(cx).is_null() { pop_close(cx) })
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_key_down(|e, _, cx| if e.keystroke.key == "escape" { cx.stop_propagation(); pop_close(cx); })
            .child(o.body.clone())
            .focus_trap("git-pop-trap", &o.focus);
        let at = point(o.at.origin.x, o.at.bottom() + T::S_1);
        deferred(anchored().position(at).snap_to_window_with_margin(T::S_2).child(card)).with_priority(1).into_any_element()
    }
}

/// A focus Tab stops at. (An element's own `tab_index` does not reach a handle it is given.)
pub fn stop(cx: &mut App) -> FocusHandle { cx.focus_handle().tab_index(0).tab_stop(true) }

/// The icon button of a row (`.ds-ib--row`). (Without the shared one's side padding, which cuts its icon.)
pub fn row_ib(id: impl Into<ElementId>, icon: IconName, tip: impl Into<SharedString>) -> gpui_component::button::Button { w::row_icon_button(id, icon, tip).px(px(0.)) }

/// A line of words in a list: there is nothing, or it could not be read.
pub fn words(t: impl Into<SharedString>) -> Div { div().pt(T::S_1).px(T::S_2).pb(T::S_2).text_size(T::TX).text_color(T::t1()).child(t.into()) }
/// It is being read.
pub fn reading(t: &'static str) -> Div { div().flex().items_center().gap(T::S_2).h(S::LOADING).pl(T::S_3).text_size(T::TX_META).text_color(T::t3()).child(w::spinner(T::SPIN)).child(t) }
/// The line between two parts of a list.
pub fn sep() -> Div { div().flex_none().h(px(1.)).my(T::S_1).bg(T::line()) }

// ─── The branches ───

#[derive(Clone, Debug, PartialEq)]
enum Row {
    Create(String),
    CreateAt(String),
    Branch(Branch),
    /// "On origin only".
    Group(String),
    Remote(String, RemoteBranch),
}
impl Row {
    /// Whether it is the same one after another read: by what it is and its name, for its count and its date may have moved.
    fn is(&self, o: &Row) -> bool {
        match (self, o) {
            (Row::Create(a), Row::Create(b)) | (Row::CreateAt(a), Row::CreateAt(b)) | (Row::Group(a), Row::Group(b)) => a == b,
            (Row::Branch(a), Row::Branch(b)) => a.name == b.name,
            (Row::Remote(r, a), Row::Remote(s, b)) => r == s && a.name == b.name,
            _ => false,
        }
    }
    /// Its place is taken by the keys and a press.
    fn takes(&self) -> bool { match self { Row::Branch(b) => b.current || b.worktree.is_none(), Row::Group(_) => false, _ => true } }
}

/// The rows for what is typed.
fn rows(r: &Refs, typed: &str) -> Vec<Row> {
    let name = typed.trim();
    let q = typed.to_lowercase();
    let has = |n: &str| q.is_empty() || n.to_lowercase().contains(&q);
    let mut out = vec![];
    if !name.is_empty() && !r.branches.iter().any(|b| b.name == name) { out.extend([Row::Create(name.into()), Row::CreateAt(name.into())]); }
    out.extend(r.branches.iter().filter(|b| has(&b.name)).cloned().map(Row::Branch));
    for m in &r.remotes {
        let mut only = m.branches.iter().filter(|b| b.local.is_none() && has(&b.name)).peekable();
        if only.peek().is_some() { out.push(Row::Group(format!("On {} only", m.name))); }
        out.extend(only.map(|b| Row::Remote(m.name.clone(), b.clone())));
    }
    out
}

pub struct Branches {
    at: At,
    find: Entity<w::InputState>,
    rows: Rc<Vec<Row>>,
    key: Option<usize>,
    /// The one under the keys is no longer there: Enter takes nothing in its place until something else is chosen or typed.
    lost: bool,
    /// Why the name typed will not do.
    bad: &'static str,
    list: UniformListScrollHandle,
    _subs: Vec<Subscription>,
}

/// The branch switcher, under `at.place`.
pub fn open(at: &At, window: &mut Window, cx: &mut App) {
    let at = at.clone();
    let place = at.place;
    { let r = at.repo.clone(); GitStore::run(&at.store, cx, |s| s.read_refs(&r)); }
    let v = cx.new(|cx| Branches::new(at, window, cx));
    let f = v.read(cx).focus(cx);
    pop(place, v.into(), &f, window, cx);
}

impl Branches {
    pub(super) fn focus(&self, cx: &App) -> FocusHandle { self.find.focus_handle(cx) }
    pub(super) fn new(at: At, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let find = cx.new(|cx| w::InputState::new(window, cx).placeholder("Find a branch, or name a new one"));
        let subs = vec![
            cx.subscribe(&at.store, |v: &mut Branches, _, n: &News, cx| if n.repo == v.at.repo && matches!(n.kind, Kind::Refs | Kind::Repos) || n.repo.is_empty() && n.kind == Kind::Repos { v.derive(cx); cx.notify(); }),
            cx.subscribe_in(&find, window, |v, _, e: &w::InputEvent, _, cx| match e {
                w::InputEvent::Change => { v.bad = ""; v.derive(cx); v.lost = false; v.key = matches!(v.rows.first(), Some(Row::Create(_)) if v.rows.len() == 2).then_some(0); v.list.scroll_to_item(0, ScrollStrategy::Top); cx.notify(); }
                // What the keys are on, or, once something is typed, the first.
                w::InputEvent::PressEnter { .. } => { let typed = !v.find.read(cx).value().trim().is_empty(); if let Some(i) = v.key.or((typed && !v.lost).then_some(0)) { v.take(i, cx); } }
                _ => {}
            }),
        ];
        let mut v = Branches { at, find, rows: Default::default(), key: None, lost: false, bad: "", list: UniformListScrollHandle::new(), _subs: subs };
        v.derive(cx);
        v
    }
    fn derive(&mut self, cx: &mut Context<Self>) {
        let q = self.find.read(cx).value().to_string();
        let was = self.key.and_then(|k| self.rows.get(k).cloned());
        self.rows = Rc::new(self.at.store.read(cx).refs(&self.at.repo).and_then(|r| r.held.as_ref()).map(|r| rows(r, &q)).unwrap_or_default());
        self.lost |= was.is_some();
        self.key = was.and_then(|w| self.rows.iter().position(|r| r.is(&w)));
        self.lost &= self.key.is_none();
    }

    fn take(&mut self, i: usize, cx: &mut Context<Self>) {
        let Some(r) = self.rows.get(i).cloned().filter(Row::takes) else { return };
        let at = self.at.clone();
        match r {
            Row::Branch(b) if b.current => {}
            Row::Branch(Branch { name, .. }) | Row::Remote(_, RemoteBranch { name, .. }) => { pop_close(cx); cx.defer(move |cx| asks::checkout(&at, json!({ "ref": name }), &name, cx)); }
            Row::Create(name) => {
                // A name git will not take: the list stays, with what was typed and the reason.
                self.bad = asks::bad_name(&name);
                if !self.bad.is_empty() { return cx.notify(); }
                pop_close(cx);
                cx.defer(move |cx| asks::make_branch(&at, name, None, true, cx));
            }
            Row::CreateAt(name) => { pop_close(cx); cx.defer(move |cx| asks::new_branch_from(&at, name, cx)); }
            Row::Group(_) => {}
        }
    }

    fn step(&mut self, down: bool, cx: &mut Context<Self>) {
        let n = self.rows.len();
        let mut i = self.key;
        self.lost = false;
        loop {
            i = match (i, down) { (None, true) => Some(0), (Some(i), true) => Some(i + 1), (Some(i), false) => i.checked_sub(1), (None, false) => None };
            // Over the first: back to the field alone.
            let Some(at) = i else { self.key = None; break };
            if at >= n { break; }
            if !matches!(self.rows[at], Row::Group(_)) { self.key = Some(at); self.list.scroll_to_item(at, ScrollStrategy::Nearest); break; }
        }
        cx.notify();
    }

    fn menu(this: &Entity<Self>, i: usize, place: w::Placement, keyboard: bool, cx: &mut App) {
        let v = this.read(cx);
        let n = Now::of(v.at.store.read(cx), &v.at.repo);
        let (items, title) = match v.rows.get(i) {
            Some(Row::Branch(b)) => (menus::branch(&b.name, &n), b.name.clone()),
            Some(Row::Remote(_, b)) => (menus::remote(&b.name, &n), b.name.clone()),
            _ => return,
        };
        let at = v.at.clone();
        // What it does closes the list: it would lie over what comes, and its rows would be old.
        menus::open(items, Some(title.into()), place, w::MenuOpts { keyboard, ..Default::default() }, cx, move |act, window, cx| { pop_close(cx); asks::go(act, &at, window, cx) });
    }

    fn row(&self, i: usize, dir: &Now, cx: &mut Context<Self>) -> AnyElement {
        let r = &self.rows[i];
        let muted = || div().text_size(T::TX_META).text_color(T::t3());
        if let Row::Group(t) = r { return muted().w_full().h(S::BRANCH_ROW).flex().items_end().px(T::S_2).pb(T::S_1).child(t.clone()).into_any_element(); }
        let count = |i: IconName, n: usize| div().flex().items_center().gap(T::S_05).child(w::icon(i, S::COUNT_IC)).child(n.to_string());
        let end = muted().flex().flex_none().items_center().gap(S::GAP).font_family(T::MONO_DS);
        let (icon, name, note, end) = match r {
            Row::Branch(b) => {
                let away = b.worktree.as_ref().filter(|_| !b.current);
                let note = away.map(|w| format!("in {}", w.place())).unwrap_or_else(|| if b.upstream.is_none() { "not pushed".into() } else if b.gone { "gone on the remote".into() } else { String::new() });
                (if b.current { Ico::Check } else if away.is_some() { Ico::Layers } else { Ico::GitBranch }, b.name.clone(), note,
                    end.when(b.behind > 0, |d| d.child(count(IconName::ArrowDown, b.behind))).when(b.ahead > 0, |d| d.child(count(IconName::ArrowUp, b.ahead))).when(!b.current, |d| d.child(acts::ago(&b.date))))
            }
            Row::Remote(m, b) => (Ico::Cloud, b.name.strip_prefix(&format!("{m}/")).unwrap_or(&b.name).to_string(), String::new(), end.child(acts::ago(&b.date))),
            Row::Create(n) => (Ico::Plus, format!("Create {n}"), format!("from {}", if dir.branch().is_empty() { if dir.repo.head.short.is_empty() { "here" } else { &dir.repo.head.short } } else { dir.branch() }), end.child(w::kbd("Enter"))),
            Row::CreateAt(_) => (Ico::GitCommit, "Create it from another place…".into(), String::new(), end),
            Row::Group(_) => return div().into_any_element(),
        };
        // (A virtualised list with its search, a "…" on hover and a right-click menu: not the set's menu rows, which a floating menu holds.)
        let (on, key, off) = (matches!(r, Row::Branch(b) if b.current), self.key == Some(i), !r.takes());
        let more = matches!(r, Row::Branch(_) | Row::Remote(..));
        let me = cx.entity();
        let grp = SharedString::from(format!("git-branch-{i}"));
        // A line over the first branch, under what makes one.
        let line = i > 0 && matches!(self.rows[i - 1], Row::CreateAt(_));
        let tip = match r { Row::Branch(Branch { subject, .. }) | Row::Remote(_, RemoteBranch { subject, .. }) => subject.clone(), _ => String::new() };
        let el = div().id(("git-branch", i)).group(grp.clone()).relative().w_full().h(S::BRANCH_ROW).flex().items_center().gap(T::S_2).px(T::S_2).rounded(S::POP_PAD)
            .when(on || key, |d| d.bg(T::bg3())).when(!off, |d| d.cursor_pointer().hover(|d| d.bg(T::bg3())))
            .when(line, |d| d.child(div().absolute().top_0().left(T::S_1).right(T::S_1).h(px(1.)).bg(T::line())))
            .text_size(T::TX).text_color(if off { T::t3() } else { T::t1() })
            .child(div().flex_none().w(S::BRANCH_IC_W).flex().justify_center().child(ico(icon, T::IC).text_color(if on { T::t1() } else { T::t3() })))
            .child(div().min_w_0().truncate().child(name.clone()))
            .child(muted().flex_1().min_w_0().truncate().child(note))
            .child(end)
            .on_click(cx.listener(move |v, _, _, cx| v.take(i, cx)))
            .when(more, |d| {
                let (m1, m2) = (me.clone(), me);
                d.on_mouse_down(MouseButton::Right, move |e, _, cx| { cx.stop_propagation(); let (me, at) = (m1.clone(), e.position); cx.defer(move |cx| Self::menu(&me, i, w::Placement::At(at), false, cx)); })
                    .child(div().absolute().right(T::S_1).top_0().h_full().flex().items_center().invisible().group_hover(grp, |s| s.visible())
                        .child(row_ib(("git-branch-more", i), IconName::Ellipsis, format!("More for {name}")).bg(T::bg3())
                            .on_click(move |e, _, cx| { cx.stop_propagation(); let (me, at) = (m2.clone(), e.position()); cx.defer(move |cx| Self::menu(&me, i, w::Placement::At(at), false, cx)); })))
            });
        if tip.is_empty() { el.into_any_element() } else { w::tip(el, tip).into_any_element() }
    }

    /// For the driver.
    pub fn props(&self, cx: &App) -> Value {
        json!({ "find": self.find.read(cx).value().to_string(), "key": self.key, "bad": self.bad, "rows": self.rows.iter().map(|r| match r {
            Row::Create(n) => format!("create {n}"), Row::CreateAt(n) => format!("create-at {n}"), Row::Group(t) => format!("# {t}"), Row::Remote(_, b) => b.name.clone(),
            Row::Branch(b) => format!("{}{}{}", if b.current { "* " } else { "" }, b.name, b.worktree.as_ref().filter(|_| !b.current).map(|w| format!(" in {}", w.place())).unwrap_or_default()),
        }).collect::<Vec<_>>() })
    }
}

impl Render for Branches {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-branches");
        let st = self.at.store.read(cx);
        let refs = st.refs(&self.at.repo).cloned().unwrap_or_default();
        let n = Now::of(st, &self.at.repo);
        let dirty = n.repo.counts.files;
        let typed = matches!(self.rows.first(), Some(Row::Create(_)));
        let max = S::POP_LIST.min(window.viewport_size().height * 0.6);
        let list = if let Some(f) = refs.error.as_ref().filter(|_| refs.held.is_none()) { words(if f.error.is_empty() { "Git could not do it".to_string() } else { f.error.clone() }).into_any_element() }
            else if refs.held.is_none() { reading("Reading the branches").into_any_element() }
            else if self.rows.is_empty() { words("No branch here yet").into_any_element() }
            else {
                let h = (S::BRANCH_ROW * self.rows.len() as f32).min(max);
                uniform_list("git-branch-list", self.rows.len(), cx.processor(move |v, r: Range<usize>, _, cx| { let n = Now::of(v.at.store.read(cx), &v.at.repo); r.map(|i| v.row(i, &n, cx)).collect::<Vec<_>>() })).track_scroll(&self.list).h(h).w_full().into_any_element()
            };
        let note = if !self.bad.is_empty() { self.bad.to_string() } else if typed && dirty > 0 { format!("Your {} come with you.", plural(dirty, "changed file")) } else { String::new() };
        let me = cx.entity();
        div().flex().flex_col().w_full()
            .capture_action(cx.listener(|v, _: &MoveDown, _, cx| { cx.stop_propagation(); v.step(true, cx) }))
            .capture_action(cx.listener(|v, _: &MoveUp, _, cx| { cx.stop_propagation(); v.step(false, cx) }))
            .on_key_down(cx.listener(move |v, e: &KeyDownEvent, _, cx| {
                if !(e.keystroke.key == "menu" || e.keystroke.key == "f10" && e.keystroke.modifiers.shift) { return; }
                let Some(i) = v.key else { return };
                cx.stop_propagation();
                let b = v.list.0.borrow().base_handle.clone();
                let at = Bounds { origin: b.bounds().origin + point(T::S_5, b.offset().y + S::BRANCH_ROW * i as f32), size: size(px(0.), S::BRANCH_ROW) };
                let me = me.clone();
                cx.defer(move |cx| Self::menu(&me, i, w::Placement::Below(at), true, cx));
            }))
            // (A field with the search icon, as the web's: no clear button; what it holds may become a branch's name.)
            .child(div().pt(T::S_1).px(T::S_1).pb(T::S_2).child(w::input(&self.find).prefix(div().flex().flex_none().text_color(T::t3()).child(w::icon(IconName::Search, T::IC)))))
            .child(div().px(T::S_1).pb(T::S_1).child(list))
            .when(!note.is_empty(), |d| d.child(div().pt(S::POP_PAD).px(T::S_2).pb(T::S_1).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(note)))
    }
}

// ─── The tags ───

/// Every tag, each with its menu; and a new one where the branch is.
pub fn tags(at: &At, cx: &mut App) {
    asks::with_refs(at, true, "tags", cx, |at, r, cx| {
        let n = at.now(cx);
        let mut rows: Vec<w::MenuRow> = r.tags.iter().enumerate().map(|(i, t)| w::MenuRow::item(format!("t{i}"), t.name.clone()).icon(IconName::Flag).value(t.short.clone()).desc(t.message.clone())).collect();
        if rows.is_empty() { rows.push(w::MenuRow::desc_line("No tags yet")); }
        let head = &n.repo.head;
        let off = if head.unborn { Some("No commits yet".to_string()) } else { n.off(acts::What::Graph) };
        let new = w::MenuRow::item("new", format!("New tag at {}…", if head.short.is_empty() { "HEAD" } else { &head.short })).icon(IconName::Plus).off(off.is_some());
        rows.push(match off { Some(o) if !o.is_empty() => new.desc(o), _ => new }.sep());
        let (at, hash, short) = (at.clone(), head.hash.clone(), head.short.clone());
        let place = w::Placement::Below(at.place);
        w::open_menu(cx, place, rows, w::MenuOpts::default(), move |id, window, cx| {
            if id == "new" { return asks::go(Do::NewTag { at: hash.clone(), label: short.clone() }, &at, window, cx); }
            let Some(t) = id.strip_prefix('t').and_then(|i| i.parse::<usize>().ok()).and_then(|i| r.tags.get(i)).cloned() else { return };
            let (at, key) = (at.clone(), window.last_input_was_keyboard());
            // (Once the first menu is gone.)
            cx.defer(move |cx| {
                let items = menus::tag(&t, &at.now(cx));
                menus::open(items, Some(t.name.into()), w::Placement::Below(at.place), w::MenuOpts { keyboard: key, ..Default::default() }, cx, move |act, window, cx| asks::go(act, &at, window, cx));
            });
        });
    });
}

// ─── The remotes ───

struct Remotes { at: At, refs: Rc<Refs>, trap: FocusHandle, focus: FocusHandle, _sub: Subscription }

pub fn remotes(at: &At, cx: &mut App) {
    asks::with_refs(at, true, "remotes", cx, |at, refs, cx| {
        let at = at.clone();
        crate::with_window(cx, move |window, cx| {
            let v = cx.new(|cx| {
                // A fetch from here moves the counts and the times: they are read again.
                let _sub = cx.subscribe(&at.store, |v: &mut Remotes, s, n: &News, cx| if n.repo == v.at.repo { match n.kind {
                    Kind::Refs => { if let Some(r) = s.read(cx).refs(&v.at.repo).and_then(|r| r.held.clone()) { v.refs = r; } cx.notify(); }
                    Kind::Ops => { let (s, r) = (s.clone(), n.repo.clone()); if s.read(cx).running(&r).is_none() { cx.defer(move |cx| GitStore::run(&s, cx, |s| s.read_refs(&r))); } cx.notify(); }
                    _ => {}
                } });
                Remotes { at, refs, trap: cx.focus_handle(), focus: stop(cx), _sub }
            });
            let (f, back) = (v.read(cx).focus.clone(), window.focused(cx));
            w::modal_pinned(window, cx, T::FORM_W_WIDE, v.into(), move |window, cx| if let Some(b) = &back { window.focus(b, cx) });
            window.focus(&f, cx);
        });
    });
}

/// "Fetch and prune", for as many remotes as there are.
fn fetch_all(n: usize) -> &'static str { match n { 2 => "Fetch both and prune", 0 | 1 => "Fetch and prune", _ => "Fetch all and prune" } }

impl Render for Remotes {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-remotes");
        let n = self.at.now(cx);
        let off = n.off(acts::What::Fetch);
        let fetch = |remote: String, prune: bool| cx.listener(move |v: &mut Remotes, _: &ClickEvent, window, cx| {
            if prune { w::close_dialog(window, cx); }
            let (at, remote) = (v.at.clone(), remote.clone());
            cx.defer(move |cx| asks::run(&at, "fetch", if prune { json!({ "prune": true }) } else { json!({ "remote": remote }) }, cx));
        });
        let sub = |t: String| div().min_w_0().truncate().text_size(T::TX_META).text_color(T::t2()).child(t);
        let list = div().flex().flex_col().rounded(T::R_CARD).border_1().border_color(T::line()).children(self.refs.remotes.iter().enumerate().map(|(i, r)| {
            let when = r.fetched_at.as_deref().and_then(crundi_core::time::parse_iso).map(|t| format!(", fetched {}", acts::since(t as i64, acts::now()))).unwrap_or_default();
            let url = r.url.clone();
            div().flex().items_center().gap(T::S_2).min_h(S::REMOTE_ROW).py(S::POP_PAD).px(T::S_3).when(i > 0, |d| d.border_t_1().border_color(T::line()))
                .child(div().flex_none().w(S::REMOTE_IC_W).flex().justify_center().child(ico(Ico::Server, S::REMOTE_IC)))
                .child(div().flex_1().min_w_0().flex().flex_col()
                    .child(div().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(r.name.clone()))
                    .child(w::tip(div().id(("git-remote-url", i)).min_w_0().truncate().text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t2()).child(r.url.clone()), r.url.clone()))
                    .child(sub(format!("{}{when}", plural(r.branches.len(), "branch")))))
                .child(row_ib(("git-remote-copy", i), IconName::Copy, "Copy the address").on_click(move |_, window, cx| { cx.write_to_clipboard(ClipboardItem::new_string(url.clone())); w::toast(window, cx, "Copied the address", w::Toast::Success); }))
                .child(w::disabled(w::small_button(("git-remote-fetch", i), "Fetch", None, w::Kind::Default), off.is_some()).when_some(off.clone().filter(|o| !o.is_empty()), |b, o| b.tooltip(o)).on_click(fetch(r.name.clone(), false)))
        }));
        let some = !self.refs.remotes.is_empty();
        asks::card("git-remotes").on_key_down(|e, window, cx| if e.keystroke.key == "escape" { cx.stop_propagation(); window.defer(cx, |window, cx| w::close_dialog(window, cx)); })
            .child(div().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).child("Remotes"))
            .child(div().px(T::S_3).py(T::S_1).child(if some { list } else { div().text_size(T::TX_DESC).text_color(T::t2()).child("This repository has no remote") }))
            .child(div().flex().justify_end().gap(T::S_2).pt(T::S_3).px(T::S_3)
                .child(w::button("git-remotes-done", "Done").track_focus(&self.focus).on_click(|_, window, cx| window.defer(cx, |window, cx| w::close_dialog(window, cx))))
                .when(some, |d| d.child(w::disabled(w::icon_label_button("git-remotes-all", IconName::RefreshCw, fetch_all(self.refs.remotes.len())), off.is_some()).on_click(fetch(String::new(), true)))))
            .focus_trap("git-remotes-trap", &self.trap)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::diff::web::fixture;
    use core::prelude::v1::test;

    #[test]
    fn what_a_word_finds() {
        let r = Refs::read(&fixture("refs"));
        let say = |t: &str| rows(&r, t).into_iter().map(|r| match r { Row::Create(n) => format!("+{n}"), Row::CreateAt(_) => "+at".into(), Row::Group(g) => g, Row::Branch(b) => format!("{}{}", b.name, if b.current || b.worktree.is_none() { "" } else { " (away)" }), Row::Remote(_, b) => b.name }).collect::<Vec<_>>();
        let all = say("");
        assert_eq!(all.iter().filter(|r| r.starts_with('+')).count(), 0);
        assert!(all.iter().any(|r| r == "fix/login (away)"), "{all:?}");
        let i = all.iter().position(|r| r == "On origin only");
        // Those with a branch of this folder's own are not said twice.
        if let Some(i) = i { assert!(all[i + 1..].iter().all(|r| r.starts_with("origin/"))); }
        assert_eq!(say(" fix/login ").iter().filter(|r| r.starts_with('+')).count(), 0, "it is there: no new one");
        let some = say("LOGIN");
        assert_eq!((some[0].as_str(), some[1].as_str(), some[2].as_str()), ("+LOGIN", "+at", "fix/login (away)"));
        assert!(!rows(&r, "").iter().find(|r| matches!(r, Row::Branch(b) if b.name == "fix/login")).unwrap().takes());
        assert_eq!((fetch_all(1), fetch_all(2), fetch_all(3)), ("Fetch and prune", "Fetch both and prune", "Fetch all and prune"));
    }
}
