//! The projects sidebar (the rail; cut from views.rs, nothing changed on
//! screen).

use crate::{registry, Project, Stores};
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
    _subs: Vec<Subscription>,
}

fn seen_of(p: &crate::Projects) -> (Vec<Project>, String, String, usize, bool) { (p.list.clone(), p.open.clone(), p.mode.clone(), p.icons_ready(), p.collaborator()) }
fn icons_of(p: &crate::Projects) -> Vec<Option<Arc<Image>>> { p.list.iter().map(|r| p.icon_of(&r.alias)).collect() }

impl Sidebar {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        let inbox = crate::inbox_badge(cx);
        let subs = vec![
            cx.observe(&stores.projects, |this: &mut Self, p, cx| { let s = seen_of(p.read(cx)); if s != this.seen { this.seen = s; this.icons = icons_of(p.read(cx)); cx.notify(); } }),
            // Only the fold changes the sidebar's own drawing (not the tab).
            cx.observe(&stores.nav, |this: &mut Self, nav, cx| { let f = nav.read(cx).folded; if this.folded != Some(f) { this.folded = Some(f); cx.notify(); } }),
            // The Inbox button's count (Desktop's).
            cx.observe(&inbox, |this: &mut Self, b, cx| { let b = b.read(cx).clone(); if b != this.ib { this.ib = b; cx.notify(); } }),
        ];
        let seen = seen_of(stores.projects.read(cx));
        let icons = icons_of(stores.projects.read(cx));
        let ib = inbox.read(cx).clone();
        let folded = Some(stores.nav.read(cx).folded);
        let rows: Rc<RefCell<Vec<(String, Bounds<Pixels>)>>> = Rc::default();
        ROWS.with(|r| *r.borrow_mut() = Some(rows.clone()));
        Sidebar { stores, folded, ib, seen, icons, rows, drag: None, drag_end: None, _subs: subs }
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
fn marks(i: usize, pr: &Project) -> Div {
    use crundi_theme::Ico;
    let mk = |c: Hsla| div().flex().flex_none().items_center().gap(T::S_05).text_size(T::TX_META).text_color(c);
    div().flex().flex_none().items_center().gap(T::MK_GAP).text_color(T::t3())
        .when(pr.sched, |d| d.child(w::tip(mk(T::t3()).id(("sched", i)).child(w::ico(Ico::Clock, T::IC_MK)), "Has scheduled tasks")))
        .when_some(pr.factory.as_ref(), |d, f| d.child(w::tip(mk(if f.1 { T::warn() } else { T::t3() }).id(("fx", i)).child(w::ico(Ico::Factory, T::IC_MK)), pr.factory_tip())))
        .when_some(pr.heart, |d, (r, n)| d.child(w::tip(mk(if r > 0 { T::ok() } else { T::t3() }).id(("heart", i)).child(w::ico(Ico::Heartbeat, T::IC_MK))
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
        for (i, pr) in list_.iter().enumerate() {
            let on = pr.alias == open;
            let image = self.icons.get(i).cloned().flatten().map(ImageSource::from);
            let is_dragged = dragging.as_ref().is_some_and(|(a, _)| *a == pr.alias);
            if !is_dragged {
                if dragging.as_ref().is_some_and(|(_, t)| *t == Some(k)) { list = list.child(dropline()); }
                k += 1;
            }
            let letters = w::letters(&pr.name);
            let dot = tone(pr.dot);
            let item = if wide {
                // 36 high, the picture at 24 with its dot on the corner, the name, the marks.
                div().id(("project", i)).relative().flex().items_center().gap(T::S_2).w_full().h(T::H_CTL + T::S_1).px(T::S_2).rounded(T::R_CTL)
                    .text_size(T::TX).font_weight(T::W_500).cursor_pointer()
                    .map(|d| if on { d.bg(T::bg3()).text_color(T::t1()) } else { d.text_color(T::t2()).hover(|s| s.bg(T::bg2()).text_color(T::t1())).active(|s| s.bg(T::bg3())) })
                    .child(div().relative().flex().flex_none().child(w::project_pic(letters, image, w::Pic::S24)).when_some(dot, |d, t| d.child(w::rail_dot(t))))
                    .child(div().flex_1().min_w_0().truncate().child(pr.name.clone()))
                    .child(marks(i, pr))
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
