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
/// tasks, a factory, the services heartbeat) and, in multi mode, its remove
/// button on hover; dragged, a row moves (a line shows where); folded, a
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
    seen: (Vec<Project>, String, String, usize),
    /// Each row's icon, copied with `seen`.
    icons: Vec<Option<Arc<Image>>>,
    /// Where each row was drawn (the drag's targets).
    rows: Rc<RefCell<Vec<(String, Bounds<Pixels>)>>>,
    drag: Option<Drag>,
    drag_end: Option<Instant>,
    _subs: Vec<Subscription>,
}

fn seen_of(p: &crate::Projects) -> (Vec<Project>, String, String, usize) { (p.list.clone(), p.open.clone(), p.mode.clone(), p.icons_ready()) }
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
        Sidebar { stores, folded, ib, seen, icons, rows: Rc::default(), drag: None, drag_end: None, _subs: subs }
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

/// Remove a project (removeProject): asked first; the files stay.
pub fn remove_project(stores: &Stores, alias: String, name: String, window: &mut Window, cx: &mut App) {
    let s = stores.clone();
    w::ask_confirm(window, cx, w::Ask {
        title: format!("Remove \"{name}\" from Crundi?").into(),
        message: "This only removes the project reference and its services — your files on disk are kept.".into(),
        danger: true, ..Default::default()
    }, move |ok, _, cx| {
        if !ok { return; }
        let (s, alias, name) = (s.clone(), alias.clone(), name.clone());
        let path = format!("/api/projects/{}", enc(&alias));
        crate::call(cx, move |api| api.delete(&path), move |r, cx| match r {
            Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) => {
                s.projects.update(cx, |p, cx| p.removed(&alias, cx));
                crate::load_projects(&s, cx);
                let n = v.get("servicesRemoved").and_then(|n| n.as_u64()).unwrap_or(0);
                crate::toast(cx, format!("Removed \"{name}\"{}", if n > 0 { format!(" and {n} service(s)") } else { String::new() }), w::Toast::Success);
            }
            Ok(v) => crate::toast(cx, format!("Failed to remove project: {}", v.get("error").and_then(|e| e.as_str()).unwrap_or("Unknown error")), w::Toast::Error),
            Err(e) => crate::toast(cx, format!("Failed to remove project: {e}"), w::Toast::Error),
        });
    });
}

impl Render for Sidebar {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("sidebar");
        let folded = self.folded.unwrap_or(false);
        let (list_, open, mode, _) = self.seen.clone();
        let can_remove = mode != "single";
        let dragging = self.drag.as_ref().filter(|d| d.active).map(|d| (d.alias.clone(), d.target));
        self.rows.borrow_mut().clear();
        let mut list = div().id("projects").flex().flex_col().flex_1().pt(T::SP_4).pb(T::SP_4).px(if folded { T::SP_6 } else { T::SP_8 }).gap(T::SP_2).overflow_y_scroll();
        let mut k = 0usize; // the row's place among those not dragged
        for (i, pr) in list_.iter().enumerate() {
            let on = pr.alias == open;
            let icon = self.icons.get(i).cloned().flatten();
            let is_dragged = dragging.as_ref().is_some_and(|(a, _)| *a == pr.alias);
            if !is_dragged {
                if dragging.as_ref().is_some_and(|(_, t)| *t == Some(k)) { list = list.child(w::drop_line()); }
                k += 1;
            }
            // Its marks (renderProjects): scheduled tasks, a factory, the services' heartbeat.
            let sched = pr.sched.then(|| w::tip(div().id(("sched", i)).child(w::sched_mark(on && !folded)), "Has scheduled tasks"));
            let fx = pr.factory.as_ref().map(|f| w::tip(div().id(("fx", i)).child(w::factory_mark(f.1)), pr.factory_tip()));
            let heart = pr.heart.map(|(r, _)| w::tip(div().id(("heart", i)).flex().items_center().child(w::ecg_mark(r > 0)), pr.heart_tip()));
            let row = if folded {
                div().flex().flex_col().items_center().justify_center().gap(T::SP_4 + px(1.)).py(T::SP_8)
                    .child(w::rail_avatar(crundi_core::head::project_initials(&pr.name), pr.dot, on, icon).id(("avatar", i)))
                    .children(sched).children(fx).children(heart)
                    .into_any_element()
            } else {
                let group: SharedString = format!("prow{i}").into();
                let (alias, name, stores) = (pr.alias.clone(), pr.name.clone(), self.stores.clone());
                let rm = can_remove.then(|| w::tip(w::remove_mark(("remove", i)).opacity(0.).group_hover(group.clone(), |s| s.opacity(1.))
                    .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                    .on_click(move |_, window, cx| { cx.stop_propagation(); remove_project(&stores, alias.clone(), name.clone(), window, cx); }),
                    "Remove project (keeps files)"));
                w::sidebar_item(pr.name.clone(), pr.dot, on, icon).group(group)
                    .children(sched).children(fx).children(heart).children(rm)
                    .into_any_element()
            };
            let alias = pr.alias.clone();
            let projects = self.stores.projects.clone();
            let rows = self.rows.clone();
            let a2 = pr.alias.clone();
            list = list.child(div().id(("project", i)).relative().cursor_pointer().when(is_dragged, |d| d.opacity(0.4)).child(row)
                // Where it was drawn: the drag's targets.
                .child(canvas(move |b, _, _| rows.borrow_mut().push((a2.clone(), b)), |_, _, _, _| {}).absolute().inset_0())
                .tooltip(w::tooltip(pr.line()))
                .on_mouse_down(MouseButton::Left, cx.listener({ let alias = pr.alias.clone(); move |this, e: &MouseDownEvent, _, _| {
                    this.drag = Some(Drag { alias: alias.clone(), from: e.position.y, active: false, target: None });
                } }))
                .on_click(cx.listener(move |this, _, _, cx| {
                    // The click that trails a drag is not a pick.
                    if this.drag_end.is_some_and(|t| t.elapsed().as_millis() < 300) { return; }
                    projects.update(cx, |p, cx| p.pick(&alias, cx));
                    // T12: choosing a project (the open one too) leaves the Inbox for its
                    // workbench, as the web's selectProject leaves the inbox view.
                    this.stores.nav.update(cx, |n, cx| if n.tab == "inbox" { n.show_tab("workbench", cx); });
                })));
        }
        if dragging.as_ref().is_some_and(|(_, t)| *t == Some(k)) { list = list.child(w::drop_line()); }
        let nav = self.stores.nav.clone();
        let fold = w::icon_button("fold", if folded { IconName::ChevronsRight } else { IconName::ChevronsLeft }, if folded { "Expand panel" } else { "Collapse panel" })
            .on_click(move |_, _, cx| nav.update(cx, |n, cx| n.toggle_fold(cx)));
        let head = div().flex().flex_none().items_center().h(T::TOPBAR_H).border_b_1().border_color(T::border_subtle());
        let head = if folded { head.justify_center().child(fold) } else {
            head.pl(T::SP_16).pr(T::SP_12)
                .child(div().flex_1().text_size(T::TEXT_12).font_weight(T::W_SEMIBOLD).text_color(T::text_muted()).child("PROJECTS"))
                .child(fold)
        };
        let (s1, s2) = (self.stores.clone(), self.stores.clone());
        let ib = self.ib.clone();
        // One paint layer (w::layer): the sidebar is replayed every frame.
        w::layer(div().id("sidebar")
            .flex().flex_col().size_full().overflow_hidden().bg(T::bg_secondary()).border_r_1().border_color(T::border())
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| this.drag_move(e, cx)))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, cx| this.drag_end(cx)))
            .on_mouse_up_out(MouseButton::Left, cx.listener(|this, _, _, cx| this.drag_end(cx)))
            .child(head)
            .child(list)
            .child(div().flex().flex_col().gap(T::SP_8).py(T::SP_10).px(if folded { T::SP_6 } else { T::SP_8 }).border_t_1().border_color(T::border_subtle())
                .child(w::tip(w::dashed_button("add-project", if folded { "+" } else { "+ Add project" }), "Add project").on_click(move |_, window, cx| { registry::run_action(&s1, "add-project", window, cx); }))
                .when(ib.supported, |d| d.child(w::tip(w::outline_button("inbox", IconName::Mail, if folded { "" } else { "Inbox" })
                    // The web's .has-unread: brighter, an accent edge, the count's badge; its title.
                    .when(ib.unread > 0, |b| b.border_color(T::accent()).text_color(T::text()).child(w::count_badge(if ib.unread > 99 { "99+".to_string() } else { ib.unread.to_string() }))),
                    if ib.unread > 0 { format!("Inbox: {} unread", ib.unread) } else { "Inbox".to_string() })
                    .on_click(move |_, _, cx| s2.nav.update(cx, |n, cx| n.show_tab("inbox", cx)))))))
    }
}
