//! The bar over Files: the folders down to the one on show (each takes a drop), the way up, the search, tree or list,
//! New, Upload and Refresh. Narrow, the folders above the project stand behind "…" and the search on a row of its own.

use super::{list::{paths_of, ring_row}, menus, sizes::*, store::*, *};
use crundi_core::files as rules;
use crundi_theme::Ico;

pub struct Bar { store: Entity<FilesStore>, pub search: Entity<w::BarSearch>, list: Entity<super::list::ListView>, crumbs: ScrollHandle, was: (String, bool), /** Its start is out of sight. */ cut: bool, _subs: Vec<Subscription> }

/// In a workbench panel, not in its tab.
fn in_panel(cx: &App) -> bool { crundi_shell::stores(cx).nav.read(cx).tab != "files" }

impl Bar {
    pub fn new(store: &Entity<FilesStore>, list: &Entity<super::list::ListView>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| w::BarSearch::new("Search files and folders", window, cx));
        let _subs = vec![
            cx.subscribe(&search, |b: &mut Self, _, e: &w::SearchSaid, cx| { let q = e.0.to_string(); b.store.update(cx, |s, cx| s.search(&q, cx)) }),
            // A folder gone to, or a file made, ends the search: its words go out of the field too.
            cx.subscribe_in(store, window, |b, s, e: &Part, window, cx| {
                if *e == Part::Transfers { return; }
                if s.read(cx).q.is_empty() && !b.search.read(cx).value().is_empty() { b.search.update(cx, |f, cx| f.set_value("", window, cx)); }
                cx.notify();
            }),
        ];
        Bar { store: store.clone(), search, list: list.clone(), crumbs: ScrollHandle::new(), was: Default::default(), cut: false, _subs }
    }

    pub fn typing(&self, window: &Window, cx: &App) -> bool { self.search.read(cx).input().read(cx).focus_handle(cx).is_focused(window) }
    pub fn type_words(&self, q: &str, window: &mut Window, cx: &mut Context<Self>) { let q = q.to_string(); self.search.update(cx, |s, cx| s.set_value(&q, window, cx)); }

    fn new_menu(&self, at: Bounds<Pixels>, keyboard: bool, cx: &mut Context<Self>) {
        let dir = self.store.read(cx).target();
        let st = self.store.clone();
        let rename = crundi_shell::caps::has(cx, "files-rename") != Some(false);
        let folder = w::MenuRow::item("folder", "New folder").icon(IconName::Folder);
        let rows = vec![w::MenuRow::item("file", "New file").icon(IconName::File), if rename { folder } else { folder.unavailable(menus::NOT_HERE) }];
        w::open_menu(cx, w::Placement::BelowEnd(at), rows, w::MenuOpts { keyboard, opener: Some("files-new".into()), ..Default::default() }, move |id, window, cx| menus::create(&st, id == "folder", dir.clone(), window, cx));
    }

    /// A step of the way, or the way up: a press goes there, a drop is put there.
    fn takes_drop(&self, el: Stateful<Div>, path: &str) -> Stateful<Div> {
        let (a, b, to, to2) = (self.store.clone(), self.store.clone(), path.to_string(), path.to_string());
        let name = { let n = base_name(path); if n.is_empty() { path.to_string() } else { n } };
        el.can_drop(move |d, _, cx| d.downcast_ref::<w::RefDrag>().and_then(paths_of).is_some_and(|l| a.read(cx).may_drop(&l, &to)))
            .drag_over::<w::RefDrag>(|s, _, _, _| takes(s))
            .on_drop(move |d: &w::RefDrag, window, cx| { cx.stop_propagation(); let at = window.mouse_position(); if let Some(l) = paths_of(d) { b.update(cx, |s, cx| s.drop_on(l, to2.clone(), &name, at, cx)) } })
    }

    fn way(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let s = self.store.read(cx);
        let confined = crundi_shell::stores(cx).projects.read(cx).collaborator();
        let d = s.dir.as_ref();
        let (above, steps) = match d {
            Some(d) => rules::crumbs(&d.crumbs, s.root(), &d.path, s.lost.as_ref().map(|l| l.0.as_str()), s.wide, confined),
            None => (vec![], s.lost.iter().map(|l| rules::Crumb { name: base_name(&l.0), path: l.0.clone() }).collect()),
        };
        let link = |el: Stateful<Div>| el.role(Role::Button).tab_index(0).flex_none().rounded(T::R_KEY).cursor_pointer().focus_visible(ring_row);
        let sep = || div().flex_none().text_color(T::t3()).child("/");
        let mut row = div().id("files-crumbs").track_scroll(&self.crumbs).role(Role::Navigation).aria_label("Folder").flex().items_center().gap(T::S_2).min_w_0().overflow_x_scroll().text_size(T::TX).line_height(relative(T::LH)).whitespace_nowrap();
        if !above.is_empty() {
            let at = w::Anchor::of("files-above", window, cx);
            let (a, st) = (at.clone(), self.store.clone());
            row = row.child(w::tip(link(div().id("crumb-above")), "The folders above").relative().text_color(T::t2()).hover(|s| s.text_color(T::t1())).child(at.measure()).child("\u{2026}")
                .on_click(move |e, _, cx| {
                    let rows = above.iter().rev().map(|c| w::MenuRow::item(c.path.clone(), c.name.clone()).icon(IconName::Folder)).collect();
                    let st = st.clone();
                    w::open_menu(cx, w::Placement::Below(a.bounds()), rows, w::MenuOpts { keyboard: e.is_keyboard(), opener: Some("files-above".into()), ..Default::default() }, move |p, _, cx| st.update(cx, |s, cx| s.go(p, cx)));
                })).child(sep());
        }
        let ground = if in_panel(cx) { T::bg1() } else { T::bg0() };
        let last = steps.len().saturating_sub(1);
        for (i, c) in steps.into_iter().enumerate() {
            if i > 0 { row = row.child(sep()); }
            let (st, p) = (self.store.clone(), c.path.clone());
            let el = link(div().id(("crumb", i))).aria_label(c.name.clone()).map(|d| if i == last { d.text_color(T::t1()).font_weight(T::W_500) } else { d.text_color(T::t2()).hover(|s| s.text_color(T::t1())) });
            row = row.child(self.takes_drop(el, &c.path).child(c.name).on_click(move |_, _, cx| st.update(cx, |s, cx| s.go(p.clone(), cx))));
        }
        // Longer than its place: its end is in sight, and its start fades to say there is more.
        let key = self.store.read(cx).dir.as_ref().map(|d| d.path.clone()).unwrap_or_default();
        let wide = self.store.read(cx).wide;
        let moved = self.was != (key.clone(), wide);
        self.was = (key, wide);
        let (me, h) = (cx.entity().downgrade(), self.crumbs.clone());
        // (How long it is, is known once it is laid out.)
        window.on_next_frame(move |_, cx| {
            let m = h.max_offset().x;
            if moved && h.offset().x != -m { h.set_offset(point(-m, px(0.))); }
            let cut = h.offset().x < px(0.) && m > px(0.);
            let _ = me.update(cx, |b, cx| if moved && m > px(0.) || b.cut != cut { b.cut = cut; cx.notify(); });
        });
        div().relative().flex().min_w_0().flex_shrink(1.).child(row).when(self.cut, |d| d.child(div().absolute().left_0().top_0().bottom_0().w(T::S_6).bg(linear_gradient(90., linear_color_stop(ground, 0.), linear_color_stop(ground.opacity(0.), 1.)))))
    }

    /// Down in the field goes to the list.
    fn field(&self, cx: &mut Context<Self>) -> Div {
        div().w_full().min_w_0().on_key_down(cx.listener(|b, e: &KeyDownEvent, window, cx| if e.keystroke.key == "down" && !e.keystroke.modifiers.modified() { cx.stop_propagation(); b.list.update(cx, |l, cx| l.enter(window, cx)); }))
            .child(w::bar_search(&self.search, false))
    }
}

impl Render for Bar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("files-bar");
        let way = self.way(window, cx);
        let s = self.store.read(cx);
        let (wide, tree, out, lost, here) = (s.wide, s.as_tree, s.dir.as_ref().is_some_and(|d| !d.inside), s.lost.is_some(), s.dir.is_some());
        // In a list the ".." row goes up; a tree has none.
        let up = s.dir.as_ref().and_then(|d| d.parent.clone()).filter(|_| s.tree() && !lost);
        let makes = here && !out && !lost;
        let to = s.said(&s.target());
        let at = w::Anchor::of("files-new-at", window, cx);
        let a = at.clone();
        let bar = w::page_bar().map(|d| if wide { d.gap(T::S_2) } else { d.gap(T::S_1).pr(T::S_2) }).child(way)
            .children(up.map(|p| { let st = self.store.clone(); let p2 = p.clone(); self.takes_drop(div().id("files-up-drop").flex_none().rounded(T::R_CTL), &p).child(w::ico_button("files-up", Ico::ArrowUp, "The folder above").on_click(move |_, _, cx| st.update(cx, |s, cx| s.go(p2.clone(), cx)))) }))
            .child(w::bar_space())
            .when(wide && !out, |d| d.child(div().flex_none().w(FIND_W).child(self.field(cx))))
            .when(wide, |d| { let st = self.store.clone(); d.child(w::segmented_icons("files-as", &[&[IconName::ListTree], &[IconName::List]], if tree { 0 } else { 1 }, move |i, _, cx| { let on = *i == 0; st.update(cx, |s, cx| s.set_tree(on, cx)) })) })
            .when(makes, |d| d
                .child(div().relative().flex_none().child(at.measure()).child(w::icon_button("files-new", IconName::Plus, "New file or folder").on_click(cx.listener(move |b, e: &ClickEvent, _, cx| b.new_menu(a.bounds(), e.is_keyboard(), cx)))))
                .child(w::icon_button("files-upload", IconName::Upload, format!("Upload to {to}")).on_click(cx.listener(|b, _, _, cx| b.store.update(cx, |s, cx| { let t = s.target(); s.pick_upload(t, cx) })))))
            // (A panel's own head has it.)
            .when(!in_panel(cx), |d| d.child(w::icon_button("files-refresh", IconName::RefreshCw, "Refresh").on_click(cx.listener(|b, _, _, cx| { let st = b.store.clone(); cx.defer(move |cx| refresh_all(&st, cx)) }))));
        div().flex().flex_col().w_full().text_color(T::t1()).child(bar).when(!wide && !out, |d| d.child(div().flex().w_full().px(T::S_3).py(T::S_2).child(self.field(cx))))
    }
}

/// Refresh, by hand: the folder, the search, the repositories, and the file on show.
pub(super) fn refresh_all(st: &Entity<FilesStore>, cx: &mut App) {
    let p = st.update(cx, |s, cx| { s.busy = true; s.refresh(cx); s.project.clone() });
    super::git_link::load(&p, true, cx);
    look_again(&p, cx);
}
