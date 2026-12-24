//! The folder's rows: a list, a tree in one flat list, or what a search found; a row's menu, its keys, choosing several,
//! dragging and dropping (F1 to F3, F5). Only the rows in sight are made (`uniform_list`: each is 28 high).

use super::{menus, sizes::*, store::*, *};
use crundi_core::files as rules;
use crundi_theme::Ico;
use std::path::PathBuf;

pub struct ListView {
    store: Entity<FilesStore>,
    pub focus: FocusHandle,
    /// The ring is on the row the keys are at: they came by the keyboard, or moved.
    ring: bool,
    _in: Option<Subscription>,
    pub scroll: UniformListScrollHandle,
    /// The folder and the search the rows are of: at another, from the top.
    of: (String, Option<String>),
    /// Where each drawn row is in the window (the driver clicks it as a person would).
    pub at: std::rc::Rc<std::cell::RefCell<std::collections::HashMap<String, Bounds<Pixels>>>>,
    _sub: Subscription,
}

/// The ring inside the row the keys are on.
pub(super) fn ring_row(s: StyleRefinement) -> StyleRefinement { ring_in(s) }

/// The files dragged, if files they are.
pub(super) fn paths_of(d: &w::RefDrag) -> Option<Vec<String>> { matches!(d.kind.as_ref(), "file" | "folder").then(|| d.value.split('\n').filter(|p| !p.is_empty()).map(String::from).collect()) }

/// What goes with the pointer while rows are dragged: the file's name, or how many (`.fl-ghost`), at the pointer.
struct Ghost { icon: Ico, words: SharedString, grab: Point<Pixels> }
impl Render for Ghost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        // (gpui draws it where the row was taken from: moved to the pointer.)
        div().pl(self.grab.x).pt(self.grab.y).child(div().flex().items_center().gap(T::S_2).max_w(GHOST_W).h(ROW).pl(T::S_2).pr(T::S_3).border_1().border_color(T::line_2()).rounded(T::R_CTL).bg(T::bg3()).text_color(T::t1()).text_size(T::TX).shadow(T::shadow_float())
            .child(div().flex().flex_none().text_color(T::t3()).child(w::ico(self.icon, T::IC))).child(div().min_w_0().truncate().child(self.words.clone())))
    }
}

/// What is dragged with the row of `e`: every chosen one when it is one of them.
fn drag_of(l: &[Entry]) -> w::RefDrag {
    let kind = |e: &Entry| if e.is_dir { "folder" } else { "file" };
    let label = match l { [e] => e.name.clone(), l => format!("{} items", l.len()) };
    let value = l.iter().map(|e| e.path.as_str()).collect::<Vec<_>>().join("\n");
    w::RefDrag { text: l.iter().map(|e| w::ref_text(kind(e), &e.path)).collect::<Vec<_>>().join(" ").into(), label: label.into(), kind: l.first().map_or("file", kind).into(), value: value.into() }
}

/// A name with what was looked for marked in it.
fn name_words(name: &str, q: Option<&str>) -> AnyElement {
    let hit = q.filter(|q| !q.is_empty()).and_then(|q| { let (l, q) = (name.to_lowercase(), q.to_lowercase()); if l.len() != name.len() { return None; } l.find(&q).map(|i| i..i + q.len()) }).filter(|r| name.is_char_boundary(r.start) && name.is_char_boundary(r.end));
    match hit {
        Some(r) => StyledText::new(name.to_string()).with_highlights([(r, HighlightStyle { background_color: Some(T::accent().opacity(HIT_O)), ..Default::default() })]).into_any_element(),
        None => name.to_string().into_any_element(),
    }
}

impl ListView {
    pub fn new(store: &Entity<FilesStore>, cx: &mut Context<Self>) -> Self {
        let _sub = cx.subscribe(store, |l: &mut Self, s, e: &Part, cx| {
            if *e == Part::Transfers { return; }
            let of = { let s = s.read(cx); (s.dir.as_ref().map(|d| d.path.clone()).unwrap_or_default(), s.found.as_ref().map(|f| f.q.clone())) };
            if l.of != of { l.of = of; l.scroll.scroll_to_item(0, ScrollStrategy::Top); }
            cx.notify();
        });
        ListView { store: store.clone(), focus: cx.focus_handle().tab_index(0).tab_stop(true), ring: false, _in: None, scroll: UniformListScrollHandle::new(), of: Default::default(), at: Default::default(), _sub }
    }

    /// The keys come to it (Down in the search).
    pub fn enter(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.store.read(cx).rows.is_empty() { return; }
        self.focus.focus(window, cx);
        self.go(0, false, cx);
    }

    fn go(&mut self, i: usize, shift: bool, cx: &mut Context<Self>) {
        self.ring = true;
        self.store.update(cx, |s, cx| s.go_row(i, shift, cx));
        self.scroll.scroll_to_item(i, ScrollStrategy::Nearest);
        cx.notify();
    }

    fn open_row(&mut self, r: &Row, cx: &mut Context<Self>) {
        let st = self.store.clone();
        match r { Row::Up(p) => { let p = p.clone(); st.update(cx, |s, cx| s.go(p, cx)) } Row::Entry { e, .. } => { let e = e.clone(); cx.defer(move |cx| menus::open_entry(&st, &e, false, false, cx)) } _ => {} }
    }

    /// The web's keys (`onKey`).
    fn key(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let (k, m) = (e.keystroke.key.as_str(), &e.keystroke.modifiers);
        if m.alt { return; }
        let st = self.store.clone();
        let (rows, at, inside, tree, target) = { let s = st.read(cx); (s.rows.clone(), s.at(), s.inside(), s.tree(), s.target()) };
        let Some(i) = at else { return };
        let Some(r) = rows.get(i).cloned() else { return };
        let en = r.entry().cloned();
        if w::is_menu_key(&e.keystroke) && en.is_some() { cx.stop_propagation(); return self.menu_at_row(i, cx); }
        let paths = |cx: &App| en.as_ref().map(|e| st.read(cx).acting(&e.path).into_iter().map(|e| e.path).collect::<Vec<_>>()).unwrap_or_default();
        if (m.control || m.platform) && !m.shift {
            match k {
                "a" => st.update(cx, |s, cx| s.choose_all(cx)),
                "c" | "x" if en.is_some() && inside => { let p = paths(cx); st.update(cx, |s, cx| s.set_clip(k == "x", p, cx)) }
                "v" if inside && st.read(cx).clip_here().is_some() => st.update(cx, |s, cx| s.paste(target, cx)),
                _ => return,
            }
            return cx.stop_propagation();
        }
        let ends = |from: Option<usize>, by: isize| st.read(cx).step(from.unwrap_or(usize::MAX), by);
        let mut to = None;
        match k {
            "down" => to = ends(Some(i), 1),
            "up" => to = ends(Some(i), -1),
            "home" => to = rows.iter().position(|r| r.path().is_some()),
            "end" => to = rows.iter().rposition(|r| r.path().is_some()),
            "enter" => if !e.is_held { self.open_row(&r, cx) },
            "backspace" => { let s = st.read(cx); let Some(p) = s.dir.as_ref().and_then(|d| d.parent.clone()).filter(|_| s.found.is_none()) else { return }; st.update(cx, |s, cx| s.go(p, cx)); }
            "space" => { let Some(e) = &en else { return }; st.update(cx, |s, cx| s.toggle(&e.path, cx)); }
            "delete" => { let Some(e) = en.clone().filter(|_| inside) else { return }; let l = st.read(cx).acting(&e.path); menus::remove(&st, l, window, cx); }
            "f2" => { let Some(e) = en.clone().filter(|_| inside && crundi_shell::caps::has(cx, "files-rename") != Some(false)) else { return }; menus::rename(&st, e, window, cx); }
            "escape" => {
                let s = st.read(cx);
                let (some, clip) = (s.pick || !s.sel.is_empty(), s.clip_here().is_some());
                if !some && !clip { return; }
                st.update(cx, |s, cx| if some { s.choose(vec![], false, cx) } else { s.forget_clip(cx) });
            }
            "right" if tree => match &r { Row::Entry { e, open: false, .. } if e.is_dir => st.update(cx, |s, cx| s.fold(&e.path, Some(true), cx)), Row::Entry { e, .. } if e.is_dir => to = ends(Some(i), 1), _ => return },
            "left" if tree => match &r { Row::Entry { e, open: true, .. } => st.update(cx, |s, cx| s.fold(&e.path, Some(false), cx)), _ => to = st.read(cx).above(i) },
            _ => return,
        }
        cx.stop_propagation();
        if let Some(to) = to { self.go(to, m.shift, cx); }
    }

    /// Where row `i` stands in the window.
    fn row_bounds(&self, i: usize) -> Bounds<Pixels> {
        let h = self.scroll.0.borrow().base_handle.clone();
        let b = h.bounds();
        Bounds::new(point(b.left() + T::S_2, b.top() + T::S_1 + h.offset().y + ROW * i as f32), size(b.size.width - T::S_4, ROW))
    }
    fn menu_at_row(&self, i: usize, cx: &mut Context<Self>) { let b = self.row_bounds(i); let p = self.store.read(cx).rows.get(i).and_then(|r| r.path().map(String::from)); if let Some(p) = p { open_row_menu(&self.store, &p, w::Placement::At(point(b.left() + T::S_6, b.bottom())), true, cx); } }

    /// A folder's row under the pointer takes a drop itself, not the list round it.
    fn over_folder(&self, p: Point<Pixels>, cx: &App) -> bool {
        let y = p.y - self.row_bounds(0).top();
        y >= px(0.) && matches!(self.store.read(cx).rows.get((y / ROW) as usize), Some(Row::Entry { e, .. }) if e.is_dir)
    }

    fn row(&self, i: usize, r: &Row, ring: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let st = &self.store;
        let (tree, found) = { let s = st.read(cx); (s.tree(), s.found.as_ref().map(|f| f.q.clone())) };
        let base = |level: usize| div().relative().flex().flex_none().items_center().gap(T::S_2).h(ROW).w_full().min_w_0().pl(T::S_2 + STEP * level as f32).pr(T::S_1).rounded(T::R_CTL).text_size(T::TX)
            .when(tree, |mut d| { for g in 0..level { d = d.child(div().absolute().top_0().bottom_0().left(GUIDE_X + STEP * g as f32).w(px(1.)).bg(T::line())); } d });
        let (p, level) = match r {
            Row::Note { text, level } => return base(*level).text_size(T::TX_META).text_color(T::t3()).child(div().when(tree, |d| d.pl(STEP)).min_w_0().flex_1().truncate().child(text.clone())).into_any_element(),
            Row::Up(p) => (p.clone(), 0),
            Row::Entry { e, level, .. } => (e.path.clone(), *level),
        };
        let e = r.entry();
        let (name, dir) = (e.map_or("..", |e| &e.name), e.is_none_or(|e| e.is_dir));
        let (on, pick, cut, open) = { let s = st.read(cx); (e.is_some() && s.is_on(&p), e.is_some() && s.pick, e.is_some() && s.is_cut(&p), matches!(r, Row::Entry { open: true, .. })) };
        // Several are being chosen: a box each, no bar and no "…".
        let sel = on && !pick;
        let menu_open = w::menu_opener(cx).is_some_and(|o| o.as_ref() == format!("file:{p}"));
        let tip = match e { None => "The folder above", Some(_) if tree && dir => "Double-click to unfold. Drag onto a chat or a terminal to insert its path", Some(_) => "Double-click to open. Drag onto a chat or a terminal to insert its path" };
        let mut d = w::tip(base(level).id(("file", i)), tip).group("fl-row").text_color(T::t1()).cursor_pointer().hover(|s| s.bg(T::bg2()))
            .role(if tree { Role::TreeItem } else { Role::ListBoxOption }).aria_label(name.to_string()).aria_selected(on)
            .when(on, |d| d.bg(T::bg2()))
            .when(sel, |d| d.child(div().absolute().left_0().top(BAR_IN).bottom(BAR_IN).w(T::S_05).rounded(px(1.)).bg(T::accent())))
            .when(cut, |d| d.opacity(CUT_O))
            .when(ring, |d| d.child(div().absolute().inset_0().rounded(T::R_CTL).border(T::S_05).border_color(T::accent())));
        if pick { let (s2, p2) = (st.clone(), p.clone()); d = d.child(div().id("box").flex().flex_none().on_click(|_, _, cx| cx.stop_propagation()).child(w::check("check", "", on, move |_, _, cx| { cx.stop_propagation(); s2.update(cx, |s, cx| s.toggle(&p2, cx)) }))); }
        if tree {
            let (s2, p2) = (st.clone(), p.clone());
            d = d.child(div().id("fold").flex().flex_none().items_center().justify_center().w(STEP).h_full().ml(-T::S_05).mr(-T::S_1).text_color(T::t3())
                .when(dir, |d| d.child(w::ico(if open { Ico::ChevronDown } else { Ico::ChevronRight }, T::IC_CHEV)).on_click(move |_, _, cx| { cx.stop_propagation(); s2.update(cx, |s, cx| s.fold(&p2, None, cx)) })));
        }
        let icon = if e.is_none() { Ico::ArrowUp } else { Ico::from_name(rules::icon(name, dir)).unwrap_or(Ico::File) };
        let size = e.filter(|e| !e.is_dir && e.size >= 0).map(|e| rules::size(e.size));
        let folder = e.map(|e| e.dir.clone()).filter(|d| !d.is_empty());
        d = d.child(div().flex().flex_none().text_color(T::t3()).child(w::ico(icon, T::IC)))
            .child(div().flex().items_center().flex_1().min_w_0().overflow_hidden().whitespace_nowrap()
                .child(div().min_w_0().truncate().child(name_words(name, found.as_deref())))
                .children(folder.map(|f| div().ml(T::S_2).min_w_0().flex_shrink(1000.).truncate().text_size(T::TX_META).text_color(T::t3()).child(f))))
            .children(size.map(|z| div().flex_none().pr(T::S_1).font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).map(|d| if pick { d } else if sel || menu_open { d.invisible() } else { d.group_hover("fl-row", |s| s.invisible()) }).child(z)));
        // What a drop on a folder's row does, rows of Files or files of the computer.
        if dir {
            let (a, b, c) = (st.clone(), st.clone(), st.clone());
            let (to, to2, to3, n2) = (p.clone(), p.clone(), p.clone(), if e.is_none() { base_name(&p) } else { name.to_string() });
            d = d.can_drop(move |x, _, cx| match x.downcast_ref::<w::RefDrag>() { Some(x) => paths_of(x).is_some_and(|l| a.read(cx).may_drop(&l, &to)), None => x.is::<ExternalPaths>() && a.read(cx).inside() })
                .drag_over::<w::RefDrag>(|s, _, _, _| takes(s)).drag_over::<ExternalPaths>(|s, _, _, _| takes(s))
                .on_drop(move |x: &w::RefDrag, window, cx| { cx.stop_propagation(); let at = window.mouse_position(); if let Some(l) = paths_of(x) { b.update(cx, |s, cx| s.drop_on(l, to2.clone(), &n2, at, cx)) } })
                .on_drop(move |x: &ExternalPaths, _, cx| { cx.stop_propagation(); let l: Vec<PathBuf> = x.paths().to_vec(); c.update(cx, |s, cx| s.add_files(l, to3.clone(), cx)) });
        }
        if e.is_some() {
            let drag = drag_of(&st.read(cx).acting(&p));
            let gi = if drag.value.contains('\n') { Ico::Copy } else { icon };
            d = d.on_drag(drag, move |x, grab, _, cx| { let words = x.label.clone(); cx.new(|_| Ghost { icon: gi, words, grab }) });
            let (s2, p2) = (st.clone(), p.clone());
            d = d.on_mouse_down(MouseButton::Right, move |e, _, cx| { cx.stop_propagation(); open_row_menu(&s2, &p2, w::Placement::At(e.position), false, cx) });
            if !pick {
            let at = w::Anchor::of(ElementId::Name(format!("more:{p}").into()), window, cx);
            let (s2, p2, a) = (st.clone(), p.clone(), at.clone());
            d = d.child(div().absolute().right(T::S_05).top(T::S_05).child(at.measure()).map(|d| if sel || menu_open { d } else { d.invisible().group_hover("fl-row", |s| s.visible()) })
                .child(w::row_icon_button("more", IconName::Ellipsis, "More").on_click(move |e, _, cx| { cx.stop_propagation(); open_row_menu(&s2, &p2, w::Placement::BelowEnd(a.bounds()), e.is_keyboard(), cx) })));
            }
        }
        let (seen, p3) = (self.at.clone(), p.clone());
        d = d.child(canvas(move |b, _, _| { seen.borrow_mut().insert(p3.clone(), b); }, |_, _, _, _| {}).absolute().inset_0());
        let r2 = r.clone();
        d.on_click(cx.listener(move |l, e: &ClickEvent, window, cx| {
            cx.stop_propagation();
            l.focus.focus(window, cx);
            l.ring = false;
            let m = e.modifiers();
            let plain = !(m.control || m.platform || m.shift);
            if e.click_count() == 2 && plain { return l.open_row(&r2, cx); }
            let st = l.store.clone();
            let Some(p) = r2.path().map(String::from) else { return };
            st.update(cx, |s, cx| match &r2 {
                Row::Up(_) => { s.cur = p; let pick = s.pick; if !pick { s.choose(vec![], false, cx) } cx.emit(Part::Choice) }
                _ if m.control || m.platform => s.toggle(&p, cx),
                _ if m.shift => s.range(&p, cx),
                _ => s.pick_one(&p, cx),
            });
        })).into_any_element()
    }

    /// In the rows' place: nothing here, not read, not found.
    fn instead(&self, cx: &mut Context<Self>) -> Option<AnyElement> {
        let s = self.store.read(cx);
        let mid = |e: AnyElement| Some(div().flex().flex_col().flex_1().min_h_0().child(e).into_any_element());
        if s.project.is_empty() { return mid(w::empty_state("No project is open").icon(Ico::Folder).body("Open one to see its files.").into_any_element()); }
        if let Some((at, why)) = &s.lost {
            let (st, at) = (self.store.clone(), at.clone());
            return Some(div().p(T::S_3).child(w::not_loaded("files-lost", "the folder", why, Some(w::act(move |_, cx| st.update(cx, |s, cx| s.go(at.clone(), cx))))).icon(Ico::Folder).name("files")).into_any_element());
        }
        let Some(d) = &s.dir else { return mid(super::doc_view::loading().into_any_element()) };
        if let Some(f) = &s.found {
            if let Some(why) = &f.err { let st = self.store.clone(); return Some(div().p(T::S_3).child(w::not_loaded("files-unfound", "what the search found", why, Some(w::act(move |_, cx| st.update(cx, |s, cx| s.run_search(cx))))).icon(Ico::Search)).into_any_element()); }
            if f.entries.is_empty() { let e = w::empty_state(format!("Nothing here is called \u{201c}{}\u{201d}", f.q)).icon(Ico::Search); return mid(if f.ignored { e.body("Ignored files are not searched.") } else { e }.into_any_element()); }
            return None;
        }
        if !d.entries.is_empty() { return None; }
        let mut e = w::empty_state("This folder is empty").icon(Ico::Folder);
        if d.inside {
            let (a, b, p, p2) = (self.store.clone(), self.store.clone(), d.path.clone(), d.path.clone());
            e = e.action(w::icon_label_button("empty-new", IconName::Plus, "New file").on_click(move |_, window, cx| menus::create(&a, false, p.clone(), window, cx)))
                .action(w::icon_label_button("empty-upload", IconName::Upload, "Upload").on_click(move |_, _, cx| b.update(cx, |s, cx| s.pick_upload(p2.clone(), cx))));
        }
        mid(e.into_any_element())
    }

    /// Said over the list.
    pub fn note(&self, cx: &App) -> String {
        let s = self.store.read(cx);
        if s.lost.is_some() { return String::new(); }
        match &s.found {
            Some(f) if f.err.is_none() && !f.entries.is_empty() => found_note(f.entries.len(), f.more, f.ignored),
            None if s.dir.as_ref().is_some_and(|d| !d.inside) => "Outside this project. Search, New file and Upload work inside it.".into(),
            _ => String::new(),
        }
    }
}

/// "12 matches", "400+ matches".
fn found_note(n: usize, more: bool, ignored: bool) -> String { format!("{n}{}{}", if more { "+" } else { "" }, if n == 1 && !more { " match" } else { " matches" }) + if ignored { ". Ignored files are not searched." } else { "" } }

/// A row's menu, from its "…", a right click or the keys.
fn open_row_menu(st: &Entity<FilesStore>, path: &str, at: w::Placement, keyboard: bool, cx: &mut App) {
    let rows = st.update(cx, |s, cx| s.menu_rows(path, cx));
    if rows.is_empty() { return; }
    let opener = matches!(at, w::Placement::BelowEnd(_)).then(|| SharedString::from(format!("file:{path}")));
    let (st, path) = (st.clone(), path.to_string());
    w::open_menu(cx, at, rows, w::MenuOpts { keyboard, opener, ..Default::default() }, move |id, window, cx| menus::run(&st, &id, &path, window, cx));
}

impl Render for ListView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("files-list");
        if self._in.is_none() { let f = self.focus.clone(); self._in = Some(cx.on_focus_in(&f, window, |l, window, cx| { let on = window.last_input_was_keyboard(); if l.ring != on { l.ring = on; cx.notify(); } })); }
        self.at.borrow_mut().clear();
        let (n, tree, stale) = { let s = self.store.read(cx); (s.rows.len(), s.tree(), s.stale.clone().filter(|_| s.lost.is_none())) };
        let note = self.note(cx);
        let instead = self.instead(cx);
        let (st, st2, st3) = (self.store.clone(), self.store.clone(), self.store.clone());
        let me = cx.entity().downgrade();
        let rows = (n > 0).then(|| uniform_list("files-rows", n, cx.processor(|l, range: std::ops::Range<usize>, window, cx| {
            let (rows, at) = { let s = l.store.read(cx); (s.rows.clone(), s.at()) };
            let ring = l.ring && l.focus.is_focused(window);
            range.filter_map(|i| rows.get(i).map(|r| l.row(i, r, ring && at == Some(i), window, cx))).collect::<Vec<_>>()
        })).track_scroll(&self.scroll).px(T::S_2).pt(T::S_1).pb(T::S_3).map(|l| if instead.is_some() { l.w_full().h(ROW + T::S_4).flex_none() } else { l.size_full() }));
        div().flex().flex_col().size_full().min_h_0().text_color(T::t1()).text_size(T::TX).line_height(relative(T::LH))
            .when(!note.is_empty(), |d| d.child(div().flex_none().px(T::S_4).py(T::S_2).text_size(T::TX_META).text_color(T::t3()).child(note)))
            .children(stale.map(|why| div().flex_none().p(T::S_3).child(w::not_loaded("files-stale", "the folder", &w::LoadError::Said(why.into()), Some(w::act(move |_, cx| super::bar::refresh_all(&st, cx)))).again(true))))
            .child(w::edge_scroll::<w::RefDrag>(div().id("files-list"), w::Scroller::Uniform(self.scroll.clone()), false, true, cx.entity_id())
                .track_focus(&self.focus).role(if tree { Role::Tree } else { Role::ListBox }).aria_label("Files").relative().flex().flex_col().flex_1().w_full().min_h_0()
                .on_key_down(cx.listener(Self::key))
                // The empty space: nothing chosen, and its own menu.
                .on_click(cx.listener(|l, _, window, cx| { l.focus.focus(window, cx); l.store.update(cx, |s, cx| if !s.pick { s.choose(vec![], false, cx) }) }))
                .on_mouse_down(MouseButton::Right, cx.listener(|l, e: &MouseDownEvent, _, cx| {
                    let rows = l.store.read(cx).space_rows(cx);
                    let st = l.store.clone();
                    if !rows.is_empty() { w::open_menu(cx, w::Placement::At(e.position), rows, w::MenuOpts::default(), move |id, window, cx| menus::run_space(&st, &id, window, cx)); }
                }))
                // Files of the computer, for the folder on show.
                .can_drop(move |d, window, cx| d.is::<ExternalPaths>() && st2.read(cx).inside() && !me.upgrade().is_some_and(|l| l.read(cx).over_folder(window.mouse_position(), cx)))
                .drag_over::<ExternalPaths>(|s, _, _, _| takes(s))
                .on_drop(move |d: &ExternalPaths, _, cx| { let l = d.paths().to_vec(); st3.update(cx, |s, cx| { let to = s.dir.as_ref().map(|d| d.path.clone()).unwrap_or_default(); s.add_files(l, to, cx) }) })
                .children(rows).children(instead))
            .into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn what_a_search_says() {
        assert_eq!(found_note(12, false, true), "12 matches. Ignored files are not searched.");
        assert_eq!((found_note(1, false, false).as_str(), found_note(400, true, false).as_str(), found_note(1, true, false).as_str()), ("1 match", "400+ matches", "1+ matches"));
    }

    #[test]
    fn what_a_drag_gives() {
        let e = |n: &str, d| Entry { name: n.into(), path: format!("/p/{n}"), is_dir: d, size: 1, dir: String::new() };
        let one = drag_of(&[e("a.js", false)]);
        assert_eq!((one.text.as_ref(), one.label.as_ref(), one.plain().as_ref()), ("[File Path: /p/a.js]", "a.js", "/p/a.js"));
        let two = drag_of(&[e("src", true), e("a.js", false)]);
        assert_eq!((two.text.as_ref(), two.label.as_ref()), ("[Folder Path: /p/src] [File Path: /p/a.js]", "2 items"));
        assert_eq!(paths_of(&two), Some(vec!["/p/src".to_string(), "/p/a.js".to_string()]));
        assert_eq!(paths_of(&w::RefDrag::new("kanban-task", "ab12", "x")), None);
    }
}
