//! The projects sidebar (the rail; cut from views.rs, nothing changed on
//! screen).

use crate::{registry, worktrees as wts, Project, Stores};
use crundi_core::worktrees::{self as wt, Kind, List};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;
use std::{cell::RefCell, rc::Rc, sync::Arc, time::Instant};

/// A project being dragged to a new place (the web's projectDragHandlers).
struct Drag { alias: String, from: Pixels, active: bool, target: Option<usize> }

/// The projects sidebar: the header (PROJECTS and the fold button) the top
/// bar's height; rows 32 high, 2 apart, each with its marks (scheduled
/// tasks, a factory, the services heartbeat); a right-click opens its menu
/// (project_menu.rs: Open, Icon…, Remove project…); dragged, a row moves (a line shows where); folded, a
/// rail of avatars with their marks under them; + Add project and Inbox at the foot.
pub struct Sidebar {
    stores: Stores,
    folded: Option<bool>,
    /// The Inbox button's state, copied when it changed.
    ib: crate::InboxBadge,
    /// What it draws of the projects, copied when it changed (not every state
    /// event). Render reads no entity (F244): GPUI redraws a view when any
    /// entity it read while rendering notifies, and Projects notifies on
    /// every terminals change, most of which the sidebar doesn't show.
    seen: (Vec<Project>, String, String, usize, bool),
    /// Each row's icon, copied with `seen`.
    icons: Vec<Option<Arc<Image>>>,
    /// Where each row was drawn (the drag's targets).
    rows: Rc<RefCell<Vec<(String, Bounds<Pixels>)>>>,
    drag: Option<Drag>,
    drag_end: Option<Instant>,
    /// The worktrees under the projects (next-4.md E), copied when what is drawn of them changed.
    wt: WtSeen,
    /// The projects whose rows are on screen, as told to the worktrees store (it asks only for those).
    shown: Vec<String>,
    /// The narrow rail's worktree menu: the project it is open for (its rows are on screen), and whether it
    /// still waits for the list to open.
    narrow: Option<(String, bool)>,
    _subs: Vec<Subscription>,
}

/// What the rail draws of the worktrees.
#[derive(Clone, Default, PartialEq)]
struct WtSeen {
    /// The server has them and the owner is signed in.
    on: bool,
    /// The projects whose arrow is open.
    open: Vec<String>,
    /// Each open project's list (None until read) and its error.
    lists: Vec<(String, Option<List>, Option<String>)>,
    groups: Vec<(String, Kind)>,
    /// Each listed worktree's dot (its chats).
    dots: Vec<(String, &'static str)>,
    /// The project of the open folder.
    home: String,
}

impl WtSeen {
    fn list(&self, project: &str) -> Option<&(String, Option<List>, Option<String>)> { self.lists.iter().find(|l| l.0 == project) }
    fn dot(&self, alias: &str) -> &'static str { self.dots.iter().find(|d| d.0 == alias).map(|d| d.1).unwrap_or("") }
    fn group_open(&self, project: &str, kind: Kind) -> bool { self.groups.iter().any(|g| g.0 == project && g.1 == kind) }
}

fn wt_seen(stores: &Stores, narrow: Option<&str>, cx: &mut App) -> WtSeen {
    if !wts::on(cx) { return WtSeen::default(); }
    let s = wts::store(cx);
    let (p, w) = (stores.projects.read(cx), s.read(cx));
    let open: Vec<String> = p.list.iter().filter(|x| x.worktrees > 0 && w.is_open(&x.alias)).map(|x| x.alias.clone()).collect();
    let (mut lists, mut dots) = (vec![], vec![]);
    for a in open.iter().map(String::as_str).chain(narrow.filter(|n| !open.iter().any(|o| o == n))) {
        let l = w.list(a).cloned();
        if let Some(l) = &l { dots.extend(l.worktrees.iter().map(|t| (t.alias.clone(), p.folder_dot(&t.alias)))); }
        lists.push((a.to_string(), l, w.error(a).map(str::to_string)));
    }
    let groups = open.iter().flat_map(|a| [Kind::Factory, Kind::Collaborator, Kind::Worker].into_iter().filter(|k| w.group_open(a, *k)).map(|k| (a.clone(), k))).collect();
    WtSeen { on: true, open, lists, groups, dots, home: p.open_parent().to_string() }
}

/// The strongest dot of a group's worktrees: needs you, then working, waiting, running, parked.
pub(crate) fn strongest<'a>(dots: impl Iterator<Item = &'a str>) -> &'a str {
    const ORDER: &[&str] = &["needs-input", "working", "waiting", "running", "parked"];
    dots.filter(|d| !d.is_empty()).min_by_key(|d| ORDER.iter().position(|o| o == d).unwrap_or(ORDER.len())).unwrap_or("")
}

/// A line's width as it is drawn.
fn text_w(window: &Window, s: &str, size: Pixels, family: &'static str) -> Pixels {
    if s.is_empty() { return px(0.) }
    let run = TextRun { len: s.len(), font: font(family), color: T::t1(), background_color: None, underline: None, strikethrough: None };
    window.text_system().shape_line(s.to_string().into(), size, &[run], None).width
}

/// A worktree row's room for its name and marks: the list's width less its padding, the row's own, its icon and the
/// gap after it, and its dot with a gap. The gap between the name and the marks is the fit's own (`fit_marks`).
fn wt_room(indent: Pixels, dot: bool) -> Pixels {
    crate::nav::sidebar_width(false) - T::S_2 * 2. - indent - T::S_2 - T::IC_ROW - T::S_2 - if dot { T::DOT_DS + T::S_2 } else { px(0.) }
}

/// The marks that fit beside the title in `room`, as they give way (`Worktree::fit_marks`, F80).
fn fit_marks(window: &Window, title: &str, t: &wt::Worktree, room: Pixels) -> String {
    let tw = text_w(window, title, T::TX, T::SANS);
    t.fit_marks(f32::from(tw), f32::from(room), f32::from(T::ROW_NAME_KEEP), f32::from(T::S_2), |m| f32::from(text_w(window, m, T::TX_META, T::MONO_DS)))
}

/// Which of a project's marks (schedule, factory, services) stand beside a name kept at its least: short of `room`
/// they give way in this order, schedule, services, then a factory that does not need you; one that needs you stays.
/// The widths are each mark's own (None: it has none); `gap` lies between two.
pub(crate) fn shown_marks(room: f32, sched: Option<f32>, factory: Option<(f32, bool)>, heart: Option<f32>, gap: f32) -> [bool; 3] {
    let w = [sched, factory.map(|f| f.0), heart];
    let mut on = [sched.is_some(), factory.is_some(), heart.is_some()];
    let total = |on: &[bool; 3]| {
        let n = on.iter().filter(|x| **x).count();
        (0..3).filter(|i| on[*i]).map(|i| w[i].unwrap_or(0.)).sum::<f32>() + gap * n.saturating_sub(1) as f32
    };
    for i in [0usize, 2, 1] {
        if total(&on) <= room { break }
        if i == 1 && factory.is_some_and(|f| f.1) { continue }
        on[i] = false;
    }
    on
}

/// A worktree row's icon: a branch for one of its own, the group's for the others.
fn group_icon(k: Kind) -> IconName {
    match k { Kind::Factory => IconName::Factory, Kind::Collaborator => IconName::Users, Kind::Worker => IconName::Monitor, Kind::Crundi | Kind::Hand => IconName::GitBranch }
}

fn seen_of(p: &crate::Projects) -> (Vec<Project>, String, String, usize, bool) { (p.list.clone(), p.open.clone(), p.mode.clone(), p.icons_ready(), p.collaborator()) }
fn icons_of(p: &crate::Projects) -> Vec<Option<Arc<Image>>> { p.list.iter().map(|r| p.icon_of(&r.alias)).collect() }

impl Sidebar {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let inbox = crate::inbox_badge(cx);
        let wt_store = wts::store(cx);
        let subs = vec![
            cx.observe(&stores.projects, |this: &mut Self, p, cx| { let s = seen_of(p.read(cx)); if s != this.seen { this.seen = s; this.icons = icons_of(p.read(cx)); cx.notify(); } this.wt_changed(cx); }),
            // Only the fold changes the sidebar's own drawing (not the tab).
            cx.observe(&stores.nav, |this: &mut Self, nav, cx| { let f = nav.read(cx).folded; if this.folded != Some(f) { this.folded = Some(f); cx.notify(); this.wt_changed(cx); } }),
            cx.observe(&wt_store, |this: &mut Self, _, cx| this.wt_changed(cx)),
            // The Inbox button's count (Desktop's).
            cx.observe(&inbox, |this: &mut Self, b, cx| { let b = b.read(cx).clone(); if b != this.ib { this.ib = b; cx.notify(); } }),
        ];
        let seen = seen_of(stores.projects.read(cx));
        let icons = icons_of(stores.projects.read(cx));
        let ib = inbox.read(cx).clone();
        let folded = Some(stores.nav.read(cx).folded);
        let rows: Rc<RefCell<Vec<(String, Bounds<Pixels>)>>> = Rc::default();
        ROWS.with(|r| *r.borrow_mut() = Some(rows.clone()));
        let wt = wt_seen(&stores, None, cx);
        let mut me = Sidebar { stores, folded, ib, seen, icons, rows, drag: None, drag_end: None, wt, shown: vec![], narrow: None, _subs: subs };
        me.sync_shown(cx);
        me
    }

    /// The worktrees' state changed: copied when what is drawn changed, and the rows on screen told to the store.
    fn wt_changed(&mut self, cx: &mut Context<Self>) {
        let narrow = self.narrow.as_ref().map(|n| n.0.clone());
        let wt = wt_seen(&self.stores, narrow.as_deref(), cx);
        if wt != self.wt { self.wt = wt; cx.notify(); }
        self.sync_shown(cx);
        // The narrow menu waited for its list: it opens now.
        if let Some((p, true)) = self.narrow.clone() {
            if self.wt.list(&p).is_some_and(|l| l.1.is_some() || l.2.is_some()) { self.narrow = Some((p.clone(), false)); self.open_narrow(&p, cx); }
        }
    }

    /// Which projects' rows are on screen: the open arrows in the names list, the narrow menu's.
    fn sync_shown(&mut self, cx: &mut App) {
        let wide = !self.folded.unwrap_or(false);
        let mut want: Vec<String> = if wide && self.wt.on { self.wt.open.clone() } else { vec![] };
        if let Some((p, _)) = &self.narrow { if !want.contains(p) { want.push(p.clone()); } }
        if want == self.shown { return; }
        let before = std::mem::replace(&mut self.shown, want.clone());
        for p in before.iter().filter(|p| !want.contains(p)) { wts::show(p, false, cx); }
        for p in want.iter().filter(|p| !before.contains(p)) { wts::show(p, true, cx); }
    }

    /// The narrow rail's chevron: the project's worktrees as a menu beside it, read first if they are not yet.
    fn narrow_menu(&mut self, project: &str, cx: &mut Context<Self>) {
        self.narrow = Some((project.to_string(), true));
        self.wt_changed(cx);
    }

    fn open_narrow(&mut self, project: &str, cx: &mut Context<Self>) {
        let Some((_, list, err)) = self.wt.list(project).cloned() else { return };
        let place = self.rows.borrow().iter().find(|(a, _)| a == project).map(|(_, b)| w::Placement::Beside(*b)).unwrap_or(w::Placement::At(point(T::RAIL_W, px(0.))));
        let name = self.seen.0.iter().find(|p| p.alias == project).map(|p| p.name.clone()).unwrap_or_else(|| project.to_string());
        let open = self.seen.1.clone();
        let mut items = vec![w::MenuRow::title(name)];
        if let Some(e) = err { items.push(w::MenuRow::desc_line(e)); }
        if let Some(l) = &list {
            let row = |t: &wt::Worktree, grouped: bool| {
                let mut m = w::MenuRow::item(format!("wt:{}", t.alias), t.title(grouped).to_string()).icon(if grouped { IconName::GitBranch } else { group_icon(t.kind) }).value(t.marks()).current(t.alias == open).off(t.gone);
                if t.gone { m = m.desc(wt::GONE); }
                if let Some(tn) = tone(self.wt.dot(&t.alias)) { m = m.dot(tn); }
                m
            };
            for r in wt::rows(l).iter().cloned() {
                match r {
                    wt::Row::One(i) => items.push(row(&l.worktrees[i], false)),
                    // A group folded, one row with its count; its worktrees open in place (a hundred stay one row).
                    wt::Row::Group { kind, members } => {
                        let kids: Vec<w::MenuRow> = members.iter().map(|i| row(&l.worktrees[*i], true)).collect();
                        let mut g = w::MenuRow::item(format!("group:{}", kind.group()), kind.group()).icon(group_icon(kind)).value(members.len().to_string()).more(kids);
                        if let Some(tn) = tone(strongest(members.iter().map(|i| self.wt.dot(&l.worktrees[*i].alias)))) { g = g.dot(tn); }
                        items.push(g);
                    }
                }
            }
            if l.gone > 0 { items.push(w::MenuRow::item("prune", "Clean up").icon(IconName::Trash).sep()); }
        }
        if !self.seen.4 { items.push(w::MenuRow::item("new", "New worktree\u{2026}").icon(IconName::Plus).sep()); }
        let (s, p) = (self.stores.clone(), project.to_string());
        let me = cx.entity().downgrade();
        let closed: Rc<dyn Fn(&mut Window, &mut App)> = Rc::new(move |_, cx| { let _ = me.update(cx, |this, cx| { this.narrow = None; this.wt_changed(cx); }); });
        // A right-click on a worktree: its own menu, as in the wide rail.
        let (s2, p2) = (s.clone(), p.clone());
        let secondary: Rc<dyn Fn(&str, Point<Pixels>, &mut Window, &mut App)> = Rc::new(move |id, at, _, cx| if let Some(a) = id.strip_prefix("wt:") { crate::wt_menu::open_for(&s2, &p2, a, w::Placement::At(at), cx); });
        w::open_menu(cx, place, items, w::MenuOpts { closed: Some(closed), secondary: Some(secondary), ..Default::default() }, move |id, window, cx| {
            if let Some(a) = id.strip_prefix("wt:") { let _ = crate::wt_menu::open(&s, &p, a, cx); }
            else if id == "new" { crate::wt_menu::new_worktree(&p, window, cx); }
            else if id == "prune" { crate::wt_menu::clean_up(&p, window, cx); }
        });
    }

    /// The arrow at a project row's end: its worktrees open under it, or closed (kept on this device).
    fn arrow(&self, i: usize, project: &str, open: bool, n: usize, cx: &mut Context<Self>) -> Stateful<Div> {
        let p = project.to_string();
        let tip = if open { "Hide its worktrees".to_string() } else { format!("Show its {n} worktree{}", if n == 1 { "" } else { "s" }) };
        div().id(("wt-arrow", i)).flex().flex_none().items_center().justify_center().size(T::S_5).rounded(T::R_CTL)
            .text_color(T::t3()).hover(|s| s.bg(T::bg3()).text_color(T::t1()))
            .child(w::icon(if open { IconName::ChevronDown } else { IconName::ChevronRight }, T::IC_CHEV))
            .child(w::find::label_mark(tip.clone()))
            .tooltip(w::tooltip(tip))
            // Not the row's drag, nor its pick.
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_click(cx.listener(move |_, _, _, cx| { cx.stop_propagation(); wts::toggle(&p, cx); }))
    }

    /// The rows under an open project: its own worktrees by name, the groups, the gone ones; what could not be read.
    fn wt_rows(&self, project: &str, open: &str, window: &Window, cx: &mut Context<Self>) -> Vec<AnyElement> {
        let Some((_, list, err)) = self.wt.list(project) else { return vec![] };
        let mut out: Vec<AnyElement> = vec![];
        // Under the name: past the picture.
        let indent = T::S_2 + T::PIC_24 + T::S_2;
        if let Some(e) = err {
            out.push(div().pl(indent).pr(T::S_2).py(T::S_1).text_size(T::TX_META).text_color(T::t3()).child(e.clone()).into_any_element());
        }
        let Some(l) = list else { return out };
        for r in wt::rows(l).iter().cloned() {
            match r {
                wt::Row::One(i) => out.push(self.wt_row(project, &l.worktrees[i], false, indent, open, window, cx)),
                wt::Row::Group { kind, members } => {
                    let g_open = self.wt.group_open(project, kind);
                    let dot = tone(strongest(members.iter().map(|i| self.wt.dot(&l.worktrees[*i].alias))));
                    let (p, label) = (project.to_string(), kind.group());
                    out.push(div().id(SharedString::from(format!("wt-group:{project}:{label}"))).flex().items_center().gap(T::S_2).w_full().h(T::H_CTL).pl(indent).pr(T::S_2).rounded(T::R_CTL)
                        .text_size(T::TX).text_color(T::t2()).cursor_pointer().hover(|s| s.bg(T::bg2()).text_color(T::t1()))
                        .child(w::icon(group_icon(kind), T::IC_ROW).text_color(T::t3()))
                        .child(div().flex_1().min_w_0().truncate().child(label))
                        .when_some(dot, |d, t| d.child(w::status_dot(t, false)))
                        .child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(members.len().to_string()))
                        .child(w::icon(if g_open { IconName::ChevronDown } else { IconName::ChevronRight }, T::IC_CHEV).text_color(T::t3()))
                        .child(w::find::mark(label))
                        .on_click(move |_, _, cx| wts::toggle_group(&p, kind, cx))
                        .into_any_element());
                    if g_open { out.extend(members.iter().map(|i| self.wt_row(project, &l.worktrees[*i], true, indent + T::S_4, open, window, cx))); }
                }
            }
        }
        out
    }

    /// One worktree's row: its branch (in a group, who it belongs to), its dot, its marks; a click opens it, a
    /// right-click its menu. A gone one is dimmed and has Clean up only.
    fn wt_row(&self, project: &str, t: &wt::Worktree, in_group: bool, indent: Pixels, open: &str, window: &Window, cx: &mut Context<Self>) -> AnyElement {
        let on = t.alias == open;
        let title = t.title(in_group).to_string();
        let dot = tone(self.wt.dot(&t.alias));
        // Short of room, the marks give way before the name is cut (next-4.md E): the row's room for its words.
        let room = wt_room(indent, dot.is_some());
        let marks = fit_marks(window, &title, t, room);
        let (p1, p2, a1, a2) = (project.to_string(), project.to_string(), t.alias.clone(), t.alias.clone());
        div().id(SharedString::from(format!("wt:{}", t.alias))).flex().items_center().gap(T::S_2).w_full().h(T::H_CTL).pl(indent).pr(T::S_2).rounded(T::R_CTL)
            .text_size(T::TX).cursor_pointer()
            .map(|d| if on { d.bg(T::bg3()).text_color(T::t1()) } else if t.gone { d.text_color(T::t3()).hover(|s| s.bg(T::bg2())) } else { d.text_color(T::t2()).hover(|s| s.bg(T::bg2()).text_color(T::t1())).active(|s| s.bg(T::bg3())) })
            .child(w::icon(if in_group { IconName::GitBranch } else { group_icon(t.kind) }, T::IC_ROW).text_color(T::t3()))
            .child(div().flex_1().min_w_0().truncate().child(title.clone()))
            .when_some(dot, |d, tn| d.child(w::status_dot(tn, false)))
            .when(!marks.is_empty(), |d| d.child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(marks)))
            .child(w::find::mark(title))
            .tooltip(w::tooltip(t.words()))
            .on_mouse_down(MouseButton::Right, cx.listener(move |this, e: &MouseDownEvent, _, cx| crate::wt_menu::open_for(&this.stores, &p1, &a1, w::Placement::At(e.position), cx)))
            .on_click(cx.listener({ let gone = t.gone; move |this, e: &ClickEvent, _, cx| {
                // A gone one opens nothing: its menu (Clean up) instead.
                if gone { return crate::wt_menu::open_for(&this.stores, &p2, &a2, w::Placement::At(e.position()), cx); }
                let _ = crate::wt_menu::open(&this.stores, &p2, &a2, cx);
            } }))
            .into_any_element()
    }

    /// Where the dragged project would land among the others (projectReorderTarget).
    fn target_at(&self, y: Pixels, alias: &str) -> usize {
        let rows = self.rows.borrow();
        let others: Vec<&Bounds<Pixels>> = rows.iter().filter(|(a, _)| a != alias).map(|(_, b)| b).collect();
        others.iter().position(|b| y < b.origin.y + b.size.height / 2.).unwrap_or(others.len())
    }

    fn drag_move(&mut self, e: &MouseMoveEvent, cx: &mut Context<Self>) {
        let Some(d) = self.drag.as_ref() else { return };
        if e.pressed_button != Some(MouseButton::Left) { self.drag = None; cx.notify(); return; }
        let active = d.active || f32::from((e.position.y - d.from).abs()) >= 4.;
        let target = if active { Some(self.target_at(e.position.y, &d.alias)) } else { None };
        let d = self.drag.as_mut().unwrap();
        if d.active != active || d.target != target { d.active = active; d.target = target; cx.notify(); }
    }

    /// The drag ends: the new order, at once and on the server.
    fn drag_end(&mut self, cx: &mut Context<Self>) {
        let Some(d) = self.drag.take() else { return };
        if !d.active { return; }
        self.drag_end = Some(Instant::now());
        cx.notify();
        let Some(t) = d.target else { return };
        let mut order: Vec<String> = self.seen.0.iter().map(|p| p.alias.clone()).filter(|a| *a != d.alias).collect();
        order.insert(t.min(order.len()), d.alias.clone());
        self.stores.projects.update(cx, |p, cx| p.reorder(&order, cx));
        crate::call(cx, move |api| api.post("/api/projects/reorder", &json!({ "order": order })), |_, _| {});
    }
}

/// "a/b" → "a%2Fb": a project's alias in a path.
pub(crate) fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

thread_local! { static ROWS: RefCell<Option<Rc<RefCell<Vec<(String, Bounds<Pixels>)>>>>> = const { RefCell::new(None) }; }

/// Where each project's row was last drawn, for the test driver (its drag).
pub fn rows_props() -> serde_json::Value {
    ROWS.with(|r| r.borrow().as_ref().map(|rows| rows.borrow().iter().map(|(a, b)| serde_json::json!({ "alias": a, "x": f32::from(b.origin.x), "y": f32::from(b.origin.y), "w": f32::from(b.size.width), "h": f32::from(b.size.height) })).collect::<Vec<_>>()))
        .map(serde_json::Value::from).unwrap_or(serde_json::Value::Null)
}

/// A project's dot tone on the rail (DS: needs input and waiting `warn`,
/// working and running `ok`, parked hollow, none otherwise).
pub(crate) fn tone(dot: &str) -> Option<&'static str> {
    match dot { "needs-input" | "waiting" => Some("warn"), "working" | "running" => Some("ok"), "parked" => Some("parked"), _ => None }
}

/// Its marks in the names list (.shl-rail__marks): schedule, factory (`warn`
/// while it needs you), services "2/3" with a still heartbeat (`ok` while one runs).
fn marks(i: usize, pr: &Project, show: [bool; 3]) -> Div {
    use crundi_theme::Ico;
    let mk = |c: Hsla| div().flex().flex_none().items_center().gap(T::S_05).text_size(T::TX_META).text_color(c);
    div().flex().flex_none().items_center().gap(T::MK_GAP).text_color(T::t3())
        .when(pr.sched && show[0], |d| d.child(w::tip(mk(T::t3()).id(("sched", i)).child(w::ico(Ico::Clock, T::IC_MK)), "Has scheduled tasks")))
        .when_some(pr.factory.as_ref().filter(|_| show[1]), |d, f| d.child(w::tip(mk(if f.1 { T::warn() } else { T::t3() }).id(("fx", i)).child(w::ico(Ico::Factory, T::IC_MK)), pr.factory_tip())))
        .when_some(pr.heart.filter(|_| show[2]), |d, (r, n)| d.child(w::tip(mk(if r > 0 { T::ok() } else { T::t3() }).id(("heart", i)).child(w::ico(Ico::Heartbeat, T::IC_MK))
            .child(div().font_family(T::MONO_DS).text_color(T::t3()).child(format!("{r}/{n}"))), pr.heart_tip())))
}

impl Render for Sidebar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("sidebar");
        let folded = self.folded.unwrap_or(false);
        let wide = !folded;
        let (list_, open, _, _, _) = self.seen.clone();
        let dragging = self.drag.as_ref().filter(|d| d.active).map(|d| (d.alias.clone(), d.target));
        self.rows.borrow_mut().clear();
        // Under 1024 the names list lies over the workbench and closes after a choice (F224).
        let over = wide && window.viewport_size().width < T::RAIL_OVER_BELOW;
        let mut list = div().id("projects").flex().flex_col().w_full().gap(T::S_1).overflow_y_scroll().when(!wide, |d| d.items_center());
        let dropline = || div().flex_none().h(px(2.)).rounded(px(1.)).bg(T::t1()).map(|d| if wide { d.w_full() } else { d.w(T::RAIL_IT) });
        let mut k = 0usize; // the row's place among those not dragged
        let home = self.wt.home.clone();
        for (i, pr) in list_.iter().enumerate() {
            let has_wt = self.wt.on && pr.worktrees > 0;
            let wt_open = wide && has_wt && self.wt.open.contains(&pr.alias);
            // A worktree open: its project is lit while its row is not on show.
            let on = pr.alias == open || (pr.alias == home && !wt_open);
            let image = self.icons.get(i).cloned().flatten().map(ImageSource::from);
            let is_dragged = dragging.as_ref().is_some_and(|(a, _)| *a == pr.alias);
            if !is_dragged {
                if dragging.as_ref().is_some_and(|(_, t)| *t == Some(k)) { list = list.child(dropline()); }
                k += 1;
            }
            let letters = w::letters(&pr.name);
            let dot = tone(pr.dot);
            let item = if wide {
                // The name keeps ROW_NAME_KEEP; short of room the marks give way before it (schedule, services, a
                // factory that does not need you). The arrow and the dot never go.
                let room = crate::nav::sidebar_width(false) - T::S_2 * 2. - T::S_2 * 2. - T::PIC_24 - T::S_2 - T::ROW_NAME_KEEP - T::S_2
                    - if has_wt { T::S_5 + T::S_2 } else { px(0.) };
                let heart_w = pr.heart.map(|(r, n)| f32::from(T::IC_MK + T::S_05 + text_w(window, &format!("{r}/{n}"), T::TX_META, T::MONO_DS)));
                let show = shown_marks(f32::from(room), pr.sched.then_some(f32::from(T::IC_MK)), pr.factory.as_ref().map(|f| (f32::from(T::IC_MK), f.1)), heart_w, f32::from(T::MK_GAP));
                // 36 high, the picture at 24 with its dot on the corner, the name, the marks.
                div().id(("project", i)).relative().flex().items_center().gap(T::S_2).w_full().h(T::H_CTL + T::S_1).px(T::S_2).rounded(T::R_CTL)
                    .text_size(T::TX).font_weight(T::W_500).cursor_pointer()
                    .map(|d| if on { d.bg(T::bg3()).text_color(T::t1()) } else { d.text_color(T::t2()).hover(|s| s.bg(T::bg2()).text_color(T::t1())).active(|s| s.bg(T::bg3())) })
                    .child(div().relative().flex().flex_none().child(w::project_pic(letters, image, w::Pic::S24)).when_some(dot, |d, t| d.child(w::rail_dot(t))))
                    .child(div().flex_1().min_w_0().truncate().child(pr.name.clone()))
                    .child(marks(i, pr, show))
                    .when(has_wt, |d| d.child(self.arrow(i, &pr.alias, wt_open, pr.worktrees, cx)))
            } else {
                w::rail_item(("project", i), w::project_pic(letters, image, w::Pic::Rail), on, dot)
            };
            let projects = self.stores.projects.clone();
            let rows = self.rows.clone();
            let (alias, a2) = (pr.alias.clone(), pr.alias.clone());
            list = list.child(item.when(is_dragged, |d| d.opacity(0.4))
                .child(w::find::mark(pr.name.clone()))
                // Where it was drawn: the drag's targets.
                .child(canvas(move |b, _, _| rows.borrow_mut().push((a2.clone(), b)), |_, _, _, _| {}).absolute().inset_0())
                .tooltip(w::tooltip(pr.line()))
                .on_mouse_down(MouseButton::Left, cx.listener({ let alias = pr.alias.clone(); move |this, e: &MouseDownEvent, _, _| {
                    this.drag = Some(Drag { alias: alias.clone(), from: e.position.y, active: false, target: None });
                } }))
                // The project's menu, beside the item (8.3).
                .on_mouse_down(MouseButton::Right, cx.listener({ let alias = pr.alias.clone(); move |this, e: &MouseDownEvent, _, cx| {
                    let place = this.rows.borrow().iter().find(|(a, _)| *a == alias).map(|(_, b)| w::Placement::Beside(*b)).unwrap_or(w::Placement::At(e.position));
                    crate::project_menu::open_for(&this.stores, &alias, place, cx);
                } }))
                .on_click(cx.listener(move |this, _, _, cx| {
                    // The click that trails a drag is not a pick.
                    if this.drag_end.is_some_and(|t| t.elapsed().as_millis() < 300) { return; }
                    projects.update(cx, |p, cx| p.pick(&alias, cx));
                    // T12: choosing a project (the open one too) leaves the Inbox for its
                    // workbench, as the web's selectProject leaves the inbox view.
                    this.stores.nav.update(cx, |n, cx| { if n.tab == "inbox" { n.show_tab("workbench", cx); } if over { n.toggle_fold(cx); } });
                })));
            // Narrow: a small chevron under the square opens its worktrees beside the rail.
            if has_wt && !wide {
                let alias = pr.alias.clone();
                list = list.child(div().id(("wt-more", i)).flex().flex_none().items_center().justify_center().w(T::RAIL_IT).h(T::S_3).rounded(T::R_CTL)
                    .text_color(T::t3()).cursor_pointer().hover(|s| s.bg(T::bg2()).text_color(T::t1()))
                    .child(w::icon(IconName::ChevronDown, T::IC_CHEV))
                    .child(w::find::label_mark(format!("{} worktrees", pr.name)))
                    // (No tip over its own open menu.)
                    .when(self.narrow.is_none(), |d| d.tooltip(w::tooltip(format!("{} worktree{}", pr.worktrees, if pr.worktrees == 1 { "" } else { "s" }))))
                    .on_click(cx.listener(move |this, _, _, cx| this.narrow_menu(&alias, cx))));
            }
            if wt_open { list = list.children(self.wt_rows(&pr.alias, &open, window, cx)); }
        }
        if dragging.as_ref().is_some_and(|(_, t)| *t == Some(k)) { list = list.child(dropline()); }
        let (s1, s2, s3, nav) = (self.stores.clone(), self.stores.clone(), self.stores.clone(), self.stores.nav.clone());
        let ib = self.ib.clone();
        // Add project: the dashed square; in the names list a row with its words.
        // Narrow, it is found by its tip, as the foot's buttons are.
        let add = w::rail_add("add-project").when(wide, |d| d.w_full().h(T::H_CTL + T::S_1).justify_start().gap(T::S_2).px(T::S_2).rounded(T::R_CTL)
            .child(div().flex_1().text_size(T::TX).text_color(T::t2()).child("Add project")))
            .when(!wide, |d| d.child(w::find::label_mark("Add project")))
            .tooltip(w::tooltip("Add project")).on_click(move |_, window, cx| { registry::run_action(&s1, "add-project", window, cx); });
        // A collaborator adds no project and has no Settings (the web's is-collab rules).
        let collab = self.seen.4;
        if !collab { list = list.child(add); }
        let count = (ib.unread > 0).then(|| SharedString::from(if ib.unread > 99 { "99+".to_string() } else { ib.unread.to_string() }));
        let foot = w::rail_foot_box().when(wide, |d| d.flex_row().justify_start().w_full())
            .when(!collab, |d| d.child(w::rail_foot("app-settings", IconName::Settings, None).child(w::find::label_mark("App settings")).tooltip(w::tooltip("App settings"))
                .on_click(move |_, _, cx| s3.nav.update(cx, |n, cx| n.show_tab("settings", cx)))))
            .child(w::rail_foot("names", if wide { IconName::ChevronsLeft } else { IconName::ChevronsRight }, None)
                .child(w::find::label_mark(if wide { "Hide project names" } else { "Show project names" }))
                .tooltip(w::tooltip(if wide { "Hide project names" } else { "Show project names" }))
                .on_click(move |_, _, cx| nav.update(cx, |n, cx| n.toggle_fold(cx))))
            .when(ib.supported, |d| d.child(w::rail_foot("inbox", IconName::Mail, count)
                // (Its tip is its name, as the shared icon buttons': what finds it by its words.)
                .child(w::find::label_mark("Inbox"))
                .tooltip(w::tooltip(if ib.unread > 0 { format!("Inbox, {} new", ib.unread) } else { "Inbox".to_string() }))
                .on_click(move |_, _, cx| s2.nav.update(cx, |n, cx| n.show_tab("inbox", cx)))));
        // One paint layer (w::layer): the rail is replayed every frame.
        w::layer(w::rail().id("sidebar").size_full().overflow_hidden()
            .when(wide, |d| d.items_stretch().p(T::S_2))
            .when(over, |d| d.border_color(T::line_2()).shadow(T::shadow_float()))
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| this.drag_move(e, cx)))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, cx| this.drag_end(cx)))
            .on_mouse_up_out(MouseButton::Left, cx.listener(|this, _, _, cx| this.drag_end(cx)))
            .child(list.flex_1().min_h_0())
            .child(foot))
    }
}

#[cfg(test)]
mod tests {
    use super::shown_marks;

    /// F80: a worktree row's room counts the gap between its name and its marks once (the fit adds it): with its dot,
    /// "login-page ● 3 changed" fits the 240 list as on the web.
    #[test]
    fn a_worktree_rows_room() {
        use crundi_theme::T;
        let indent = T::S_2 + T::PIC_24 + T::S_2;
        assert_eq!(f32::from(super::wt_room(indent, false)), 240. - 16. - 40. - 8. - 13. - 8.);
        assert_eq!(f32::from(super::wt_room(indent, true)), f32::from(super::wt_room(indent, false)) - 14.);
    }

    /// A project's row short of room: schedule goes first, then services, then a factory that does not need you;
    /// one that needs you never goes (the Director's rule for the 240 list).
    #[test]
    fn a_project_rows_marks_give_way() {
        let (s, f, h, g) = (Some(13.), Some((13., false)), Some(40.), 6.);
        assert_eq!(shown_marks(100., s, f, h, g), [true, true, true], "all fit: 13+13+40+12");
        assert_eq!(shown_marks(70., s, f, h, g), [false, true, true], "schedule first");
        assert_eq!(shown_marks(50., s, f, h, g), [false, true, false], "then services");
        assert_eq!(shown_marks(5., s, f, h, g), [false, false, false], "then the factory");
        assert_eq!(shown_marks(5., s, Some((13., true)), h, g), [false, true, false], "a factory that needs you stays");
        assert_eq!(shown_marks(5., None, None, None, g), [false, false, false]);
    }
}
