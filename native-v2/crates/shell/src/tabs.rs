//! The project bar: the tabs, their fold into More (redesign-8.md 8.5).

use crate::{registry, slots::{self, Slot}, Stores, TABS};
use crundi_core::fit;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap, rc::Rc};

/// The tabs a collaborator has no route to (the web's COLLAB_HIDDEN_TABS;
/// its "widgets" is the Panels tab).
pub const COLLAB_HIDDEN_TABS: &[&str] = &["secrets", "schedule", "docker", "homepool", "workers", "info", "settings", "panels", "factories", "notes"];

/// The tabs the bar has now, in its order (with no project only the global
/// ones; Docker where installed; fewer for a collaborator): the bar, its fold
/// into More and the jump list's Tabs read the same list.
pub fn available(project_open: bool, docker: Option<bool>, collab: bool) -> Vec<&'static str> {
    TABS.iter().map(|t| t.0).filter(|id| crate::nav::tab_shown(id, project_open, docker) && !(collab && COLLAB_HIDDEN_TABS.contains(id))).collect()
}

/// A tab's tooltip (its title in the web's .tab-bar).
pub fn tab_title(id: &str, label: &'static str) -> &'static str {
    match id {
        "panels" => "Widgets built by Claude",
        "factories" => "Factories: teams of Claude employees",
        "homepool" => "Homepool: where traffic leaves from",
        "workers" => "Workers: your PCs that do heavy work for this server",
        _ => label,
    }
}

thread_local! {
    /// The last fold, for the driver.
    static FOLD: RefCell<Value> = const { RefCell::new(Value::Null) };
}

/// The fold as the driver sees it: folded tabs, More shown, the group's label, the room.
pub fn fold_props() -> Value { FOLD.with(|f| f.borrow().clone()) }

/// What the bar measured as it drew: each tab's width, the bar's room, the
/// parts that never fold ("+", Browser), "This server"'s label and More.
#[derive(Default)]
struct Measured { tabs: HashMap<&'static str, f32>, parts: HashMap<&'static str, f32>, room: f32, more_at: Option<Bounds<Pixels>> }

/// A canvas over its parent that records its width under `key` and asks
/// for a refit when it changed (laid out, never on a clock).
fn measure<V: 'static>(m: &Rc<RefCell<Measured>>, me: &WeakEntity<V>, key: &'static str, part: bool, refit: fn(&mut V, &mut Context<V>)) -> impl IntoElement {
    let (m, me) = (m.clone(), me.clone());
    canvas(move |b, _, cx| {
        let w = f32::from(b.size.width);
        let changed = {
            let mut mm = m.borrow_mut();
            let map = if part { &mut mm.parts } else { &mut mm.tabs };
            let old = map.insert(key, w);
            old.is_none_or(|o| (o - w).abs() > 0.5)
        };
        if changed { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |v, cx| refit(v, cx)); }); }
    }, |_, _, _, _| {}).absolute().inset_0()
}

/// The tabs, each with its tooltip and its badge (the areas'), the
/// workbench's "+" after the first, then "This server"'s divider and label
/// before the machine's tabs, and the Browser button at the right while the
/// drawer is closed. They no longer scroll sideways: when they do not fit,
/// the machine's tabs fold into More from the right, then the project's;
/// Workbench, "+" and the open tab never (redesign-8.md 8.5; W 8710 to
/// 8838; core::fit). Widths are measured as the bar draws (a label, a mark
/// or the window changed); nothing is folded before the bar has a width.
pub struct ProjectBar {
    stores: Stores,
    scope: (bool, bool),
    badges: Vec<Slot>,
    measured: Rc<RefCell<Measured>>,
    fold: fit::TabsFold,
    _subs: Vec<Subscription>,
}

/// A tab under the web's name (our Panels tab is its "widgets").
fn web_name(t: &str) -> &str { if t == "panels" { "widgets" } else { t } }

impl ProjectBar {
    pub(crate) fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        // (The nav store also notifies when a project opens or none is: sync_scope.)
        let mut subs = vec![
            cx.observe(&stores.nav, |this: &mut Self, _, cx| { this.refit(cx); cx.notify() }),
            // A collaborator sees fewer tabs.
            cx.observe(&stores.projects, |this: &mut Self, p, cx| { let p = p.read(cx); let s = (!p.open.is_empty(), p.collaborator()); if s != this.scope { this.scope = s; this.refit(cx); cx.notify(); } }),
        ];
        let badges = slots::tab_badges(cx);
        subs.extend(slots::observe_slots(&badges, cx));
        let p = stores.projects.read(cx);
        let scope = (!p.open.is_empty(), p.collaborator());
        ProjectBar { stores, scope, badges, measured: Rc::default(), fold: fit::TabsFold::default(), _subs: subs }
    }

    /// The fold for what was measured (core::fit::fold_tabs); a change redraws the bar.
    fn refit(&mut self, cx: &mut Context<Self>) {
        let nav = self.stores.nav.read(cx);
        let (active, docker, drawer_open) = (nav.tab.clone(), nav.docker, nav.drawer_open);
        let (project_open, collab) = self.scope;
        let ids = available(project_open, docker, collab);
        let m = self.measured.borrow();
        // Not before the first layout (fit's caller's rule): with no room, nothing folds.
        let fold = if m.room <= 0.0 { fit::TabsFold { folded: vec![], more: false, group: ids.iter().any(|t| registry::server_tab(t)) } } else {
            // A tab not drawn yet (folded since it came) keeps a fair guess until it is.
            // Each piece in the row takes its gap after it too (and "This server" its margins), or
            // the row overflows by them and the clipped bar cuts More's chevron.
            let gap = f32::from(T::S_05);
            // The fold's order is the web's, by its names: our Panels tab is its "widgets"
            // (else it never folded, and Media and Mindmap went in its place).
            let tabs: Vec<fit::TabW> = ids.iter().filter(|t| **t != "workbench").map(|t| fit::TabW { key: web_name(t).to_string(), w: m.tabs.get(t).copied().unwrap_or(96.0) + gap, server: registry::server_tab(t) }).collect();
            let part = |k: &str, d: f32| m.parts.get(k).copied().unwrap_or(d);
            let fixed = m.tabs.get("workbench").copied().unwrap_or(120.0) + gap + part("plus", 28.0) + gap + if drawer_open { 0.0 } else { part("browser", 96.0) };
            let f = fit::fold_tabs(&tabs, fit::TabsRoom { fixed, group: part("group", 110.0) + gap + f32::from(T::S_3 + T::MK_GAP), more: part("more", 84.0) + gap, room: m.room }, web_name(&active));
            fit::TabsFold { folded: f.folded.into_iter().map(|k| if k == "widgets" { "panels".to_string() } else { k }).collect(), ..f }
        };
        drop(m);
        FOLD.with(|f| *f.borrow_mut() = json!({ "folded": fold.folded, "more": fold.more, "group": fold.group, "room": self.measured.borrow().room }));
        if fold != self.fold { self.fold = fold; cx.notify(); }
    }

    /// More's menu (the folded tabs, "This server" and its own), under More.
    pub(crate) fn open_more(&mut self, cx: &mut Context<Self>) {
        let Some(at) = self.measured.borrow().more_at else { return };
        let on_tab = self.stores.nav.read(cx).tab.clone();
        let folded: Vec<(&str, bool)> = self.fold.folded.iter().map(|k| (k.as_str(), registry::server_tab(k))).collect();
        let mut rows: Vec<w::MenuRow> = Vec::new();
        for r in fit::more_rows(&folded) {
            match r {
                // (A group's heading carries its own separator.)
                fit::MoreRow::Sep => {}
                fit::MoreRow::Group(g) => rows.push(w::MenuRow::group(g)),
                fit::MoreRow::Tab(k) => {
                    let Some((id, label, icon, _)) = TABS.iter().find(|t| t.0 == k) else { continue };
                    rows.push(w::MenuRow::item(*id, *label).icon(icon.clone()).on(*id == on_tab));
                }
            }
        }
        let nav = self.stores.nav.clone();
        w::open_menu(cx, w::Placement::BelowEnd(at), rows, w::MenuOpts { opener: Some("tab-more".into()), ..Default::default() }, move |id, _, cx| nav.update(cx, |n, cx| n.show_tab(&id, cx)));
    }
}

impl Render for ProjectBar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("project-bar");
        let nav = self.stores.nav.read(cx);
        let (on_tab, drawer_open, docker, running) = (nav.tab.clone(), nav.drawer_open, nav.docker, nav.drawer_running);
        let (project_open, collab) = self.scope;
        let me = cx.entity().downgrade();
        let m = self.measured.clone();
        let refit: fn(&mut Self, &mut Context<Self>) = Self::refit;
        let mut tabs = div().id("tabbar").flex().flex_1().min_w_0().h_full().items_center().gap(T::S_05).overflow_hidden();
        let mut marked: Vec<(&'static str, Option<fit::Mark>)> = Vec::new();
        let mut group_drawn = false;
        for (i, (id, label, icon, _)) in TABS.iter().enumerate() {
            if !crate::nav::tab_shown(id, project_open, docker) || (collab && COLLAB_HIDDEN_TABS.contains(id)) { continue; }
            let badge: Vec<AnyElement> = self.badges.iter().filter(|s| s.name == *id).filter_map(|s| (s.draw)(window, cx)).collect();
            if self.fold.folded.iter().any(|k| k == id) {
                // Its mark, as More reports it: Settings' is the update dot, the others a count.
                marked.push((label, (!badge.is_empty()).then(|| if *id == "settings" { fit::Mark::Update } else { fit::Mark::Count(String::new()) })));
                continue;
            }
            if registry::server_tab(id) && !group_drawn && self.fold.group {
                group_drawn = true;
                // "This server": a divider and the group's label before the machine's tabs.
                // (.shl-tabs__grp: 12 before the line, 12 after it, 6 after the words; 400 12 `t3`.)
                tabs = tabs.child(div().relative().flex_none().flex().items_center().ml(T::S_3).mr(T::MK_GAP).pl(T::S_3).border_l_1().border_color(T::line())
                    .text_size(T::TX_META).line_height(relative(1.)).text_color(T::t3()).whitespace_nowrap().child("This server")
                    .child(measure(&m, &me, "group", true, refit)));
            }
            let badge: Vec<AnyElement> = badge.into_iter().map(|b| div().relative().child(b).into_any_element()).collect();
            let (tid, nav) = (id.to_string(), self.stores.nav.clone());
            tabs = tabs.child(w::tip(w::nav_tab(icon.clone(), *label, on_tab == tid).relative().children(badge).child(measure(&m, &me, id, false, refit)).id(("tab", i)).flex_none().cursor_pointer(),
                tab_title(id, label))
                .on_click(move |_, _, cx| nav.update(cx, |n, cx| n.show_tab(&tid, cx))));
            if i == 0 {
                let s = self.stores.clone();
                tabs = tabs.child(div().relative().flex_none().text_color(T::t3()).child(w::icon_button("add-pane", IconName::Plus, "Add to workbench").text_color(T::t3()).on_click(move |_, window, cx| { registry::run_action(&s, "add-menu", window, cx); }))
                    .child(measure(&m, &me, "plus", true, refit)));
            }
        }
        if self.fold.more {
            let mk = fit::more_marks(&marked, self.fold.folded.iter().any(|k| *k == on_tab));
            let words: Vec<String> = marked.iter().filter_map(|(l, mk)| mk.as_ref().map(|x| match x { fit::Mark::Update => format!("{l}, update available"), fit::Mark::Count(n) if n.is_empty() => l.to_string(), fit::Mark::Count(n) => format!("{l} {n}") })).collect();
            let title = if words.is_empty() { "More tabs".to_string() } else { format!("More tabs: {}", words.join("; ")) };
            let m2 = m.clone();
            // (.shl-tabs__more: the grid, its word, a 12 chevron.)
            tabs = tabs.child(w::tip(w::nav_tab(IconName::LayoutGrid, "More", mk.inside).relative()
                .child(div().flex_none().text_color(T::t3()).child(w::icon(IconName::ChevronDown, T::IC_CHEV)))
                .when_some(mk.dot, |d, warn| d.child(w::status_dot(if warn { "warn" } else { "ok" }, false)))
                .child(measure(&m, &me, "more", true, refit))
                .child(canvas(move |b, _, _| { m2.borrow_mut().more_at = Some(b); }, |_, _, _, _| {}).absolute().inset_0())
                .id("tab-more").flex_none().cursor_pointer(), title)
                .on_click(cx.listener(|this, _, _, cx| this.open_more(cx))));
        }
        // The room the tabs have: the bar's inside, measured as it is laid out.
        let (m3, me3) = (m.clone(), me.clone());
        let room = canvas(move |b, _, cx| {
            let w = f32::from(b.size.width);
            let changed = { let mut mm = m3.borrow_mut(); let c = (mm.room - w).abs() > 0.5; mm.room = w; c };
            if changed { let me = me3.clone(); cx.defer(move |cx| { let _ = me.update(cx, |v: &mut Self, cx| v.refit(cx)); }); }
        }, |_, _, _, _| {}).absolute().inset_0();
        let mut bar = div().relative().flex().size_full().items_center().px(T::SHL_TABS_PAD).bg(T::bg0()).border_b_1().border_color(T::line())
            .child(div().absolute().top_0().bottom_0().left(T::SHL_TABS_PAD).right(T::SHL_TABS_PAD).child(room))
            .child(tabs);
        if !drawer_open {
            let s = self.stores.clone();
            // Hidden with its pages still open: a dot after the label, and the
            // tooltip says so (VD updateToggle, .brd-toggle.brd-running::after).
            bar = bar.child(w::tip(w::nav_tab(IconName::Globe, "Browser", false)
                .when(running, |d| d.child(w::dot(T::accent()).self_start().ml(T::WS_BRD_DOT_GAP - T::WS_BRD_DOT_RING).size(T::WS_BRD_DOT + T::WS_BRD_DOT_RING * 2.).border(T::WS_BRD_DOT_RING).border_color(T::bg0())))
                .relative().child(measure(&m, &me, "browser", true, refit))
                .id("browser").flex_none().cursor_pointer(),
                if running { "Browser: hidden, its pages still open (click to show)" } else { "Browser (desktop app)" })
                .on_click(move |_, window, cx| { if !registry::run_action(&s, "browser", window, cx) { s.nav.update(cx, |n, cx| n.set_drawer(true, cx)); } }));
        }
        // One paint layer (w::layer): the bar is replayed every frame.
        w::layer(bar)
    }
}

#[cfg(test)]
mod tests {
    use super::{available, tab_title, COLLAB_HIDDEN_TABS};
    use crate::{nav::GLOBAL_TABS, registry::{server_tab, TABS}};

    #[test]
    fn the_bars_tabs_in_order_and_scope() {
        let all = available(true, Some(true), false);
        assert_eq!(all.first(), Some(&"workbench"));
        assert!(all.contains(&"docker") && all.contains(&"settings"));
        assert!(!available(true, Some(false), false).contains(&"docker"));
        let none = available(false, None, false);
        assert!(!none.contains(&"workbench") && none.contains(&"info"));
        assert!(!available(true, None, true).contains(&"settings"));
        // Workers after Homepool, with no project too; a collaborator has Git, and neither Notes nor Workers.
        let at = |t: &str| all.iter().position(|x| *x == t).unwrap();
        assert_eq!(at("workers"), at("homepool") + 1);
        assert!(none.contains(&"workers") && server_tab("workers"));
        let theirs = available(true, None, true);
        assert!(theirs.contains(&"git") && !theirs.contains(&"notes") && !theirs.contains(&"workers"));
    }

    #[test]
    fn every_tab_but_the_workbench_folds_in_the_webs_order() {
        // Under the web's names (Panels is its "widgets"): a tab missing from the order never folds.
        for t in available(true, Some(true), false).into_iter().filter(|t| *t != "workbench") {
            assert!(crundi_core::fit::FOLD_ORDER.contains(&super::web_name(t)), "{t} is not in the fold's order");
        }
        assert_eq!(super::web_name("panels"), "widgets");
    }

    fn web() -> String {
        std::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../src/webapp-html.js")).unwrap()
    }

    /// One of the web's lists of tabs, under our names (its "widgets" is our Panels tab), sorted.
    fn webs_list(src: &str, name: &str) -> Vec<String> {
        let (_, rest) = src.split_once(&format!("const {name} = [")).unwrap_or_else(|| panic!("{name} is not in src/webapp-html.js"));
        let mut l: Vec<String> = rest.split_once(']').unwrap().0.split(',').map(|t| t.trim().trim_matches('\'')).filter(|t| !t.is_empty()).map(|t| if t == "widgets" { "panels" } else { t }.to_string()).collect();
        l.sort();
        l
    }

    #[test]
    fn the_hidden_and_the_global_tabs_are_the_webs() {
        let src = web();
        let sorted = |l: &[&str]| { let mut l: Vec<String> = l.iter().map(|t| t.to_string()).collect(); l.sort(); l };
        assert_eq!(sorted(COLLAB_HIDDEN_TABS), webs_list(&src, "COLLAB_HIDDEN_TABS"));
        assert_eq!(sorted(GLOBAL_TABS), webs_list(&src, "GLOBAL_TABS"));
        for t in COLLAB_HIDDEN_TABS.iter().chain(GLOBAL_TABS) { assert!(TABS.iter().any(|x| x.0 == *t), "{t} is no tab"); }
    }

    #[test]
    fn workers_has_the_webs_name_and_tooltip() {
        let src = web();
        let line = src.lines().find(|l| l.contains(r#"data-tab="workers""#)).unwrap();
        assert!(line.contains(&format!("title=\"{}\"", tab_title("workers", ""))) && line.contains(r#"data-grp="server""#) && line.contains(">Workers</span>"), "{line}");
        assert_eq!(crate::registry::tab_label("workers"), "Workers");
    }
}
