//! The project bar: the tabs (cut from views.rs, nothing changed on screen).

use crate::{registry, slots::{self, Slot}, Stores, TABS};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};

/// The tabs a collaborator has no route to (the web's COLLAB_HIDDEN_TABS;
/// its "widgets" is the Panels tab).
pub const COLLAB_HIDDEN_TABS: &[&str] = &["git", "secrets", "schedule", "docker", "homepool", "info", "settings", "panels", "factories"];

/// The tabs the bar has now, in its order (with no project only the global
/// ones; Docker where installed; fewer for a collaborator): the bar, its fold
/// into More and the jump list's Tabs read the same list.
pub fn available(project_open: bool, docker: Option<bool>, collab: bool) -> Vec<&'static str> {
    TABS.iter().map(|t| t.0).filter(|id| crate::nav::tab_shown(id, project_open, docker) && !(collab && COLLAB_HIDDEN_TABS.contains(id))).collect()
}

/// A tab's tooltip (its title in the web's .tab-bar).
pub fn tab_title(id: &str, label: &'static str) -> &'static str {
    match id {
        "panels" => "Panels built by Claude",
        "factories" => "Factories: teams of Claude employees",
        "homepool" => "Homepool: where traffic leaves from",
        _ => label,
    }
}

/// The tabs (scrolling sideways when they don't fit, cut at the edge as the
/// web's .tab-bar), each with its tooltip and its badge (the areas'), the
/// workbench's "+" after the first, and the Browser button at the right
/// while the drawer is closed.
pub struct ProjectBar { stores: Stores, scroll: ScrollHandle, scope: (bool, bool), badges: Vec<Slot>, _subs: Vec<Subscription> }

impl ProjectBar {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        // (The nav store also notifies when a project opens or none is: sync_scope.)
        let mut subs = vec![
            cx.observe(&stores.nav, |_, _, cx| cx.notify()),
            // A collaborator sees fewer tabs.
            cx.observe(&stores.projects, |this: &mut Self, p, cx| { let p = p.read(cx); let s = (!p.open.is_empty(), p.collaborator()); if s != this.scope { this.scope = s; cx.notify(); } }),
        ];
        let badges = slots::tab_badges(cx);
        subs.extend(slots::observe_slots(&badges, cx));
        let p = stores.projects.read(cx);
        let scope = (!p.open.is_empty(), p.collaborator());
        let scroll = ScrollHandle::new();
        ProjectBar { stores, scroll, scope, badges, _subs: subs }
    }
}

impl Render for ProjectBar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("project-bar");
        let nav = self.stores.nav.read(cx);
        let (on_tab, drawer_open, docker, running) = (nav.tab.clone(), nav.drawer_open, nav.docker, nav.drawer_running);
        let (project_open, collab) = self.scope;
        let mut tabs = div().id("tabbar").flex().flex_1().min_w_0().h_full().items_center().overflow_x_scroll().track_scroll(&self.scroll);
        for (i, (id, label, icon, _)) in TABS.iter().enumerate() {
            // With no project, only the global tabs (and no "+"); Docker only where installed.
            if !crate::nav::tab_shown(id, project_open, docker) { continue; }
            if collab && COLLAB_HIDDEN_TABS.contains(id) { continue; }
            let badge: Vec<AnyElement> = self.badges.iter().filter(|s| s.name == *id).filter_map(|s| (s.draw)(window, cx)).collect();
            let badge: Vec<AnyElement> = badge.into_iter().map(|b| div().relative().child(b).into_any_element()).collect();
            let (tid, nav) = (id.to_string(), self.stores.nav.clone());
            tabs = tabs.child(w::tip(w::nav_tab(icon.clone(), *label, on_tab == tid).relative().children(badge).id(("tab", i)).flex_none().cursor_pointer(),
                tab_title(id, label))
                .on_click(move |_, _, cx| nav.update(cx, |n, cx| n.show_tab(&tid, cx))));
            if i == 0 {
                let s = self.stores.clone();
                tabs = tabs.child(w::icon_button("add-pane", IconName::Plus, "Add to workbench").on_click(move |_, window, cx| { registry::run_action(&s, "add-menu", window, cx); }));
            }
        }
        // The wheel scrolls the tabs sideways; this bar alone redraws.
        tabs = tabs.on_scroll(cx.listener(|this, e: &ScrollEvent, window, cx| {
            let sh = &this.scroll;
            let d = e.delta.pixel_delta(window.line_height());
            if d.x.abs() >= d.y.abs() || sh.max_offset().x <= px(0.) { return; }
            let o = sh.offset();
            sh.set_offset(point((o.x + d.y).clamp(-sh.max_offset().x, px(0.)), o.y));
            cx.stop_propagation();
            cx.notify();
        }));
        // The web's strip: tabs past the edge are cut there (no fade) and
        // scroll in sideways; the Browser button stays at the right over it.
        let scroller = div().relative().flex().flex_1().min_w_0().h_full().child(tabs);
        let mut bar = div().flex().size_full().items_center().px(T::SP_12).bg(T::bg_secondary()).border_b_1().border_color(T::border())
            .child(scroller);
        if !drawer_open {
            let s = self.stores.clone();
            // Hidden with its pages still open: a dot after the label, and the
            // tooltip says so (VD updateToggle, .brd-toggle.brd-running::after).
            bar = bar.child(w::tip(w::nav_tab(IconName::Globe, "Browser", false)
                .when(running, |d| d.child(w::dot(T::accent()).self_start().ml(T::WS_BRD_DOT_GAP - T::WS_BRD_DOT_RING).size(T::WS_BRD_DOT + T::WS_BRD_DOT_RING * 2.).border(T::WS_BRD_DOT_RING).border_color(T::bg_secondary())))
                .id("browser").flex_none().cursor_pointer(),
                if running { "Browser: hidden, its pages still open (click to show)" } else { "Browser (desktop app)" })
                .on_click(move |_, window, cx| { if !registry::run_action(&s, "browser", window, cx) { s.nav.update(cx, |n, cx| n.set_drawer(true, cx)); } }));
        }
        // One paint layer (w::layer): the bar is replayed every frame.
        w::layer(bar)
    }
}
