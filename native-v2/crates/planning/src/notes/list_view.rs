//! The list of pages as it is drawn: the tab's side (its bar, the pages or the
//! trash, the way to the trash at its foot) and the rows a pane's chooser
//! shares with it.

use super::{list::*, menus::page_row_menu, sizes, store::*};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::{collections::HashMap, hash::{Hash, Hasher}, ops::Range, rc::Rc};

pub(super) fn sig(x: &impl Hash) -> u64 { let mut h = std::collections::hash_map::DefaultHasher::new(); x.hash(&mut h); h.finish() }

/// What changed between two signature vectors: the old rows that go, and how
/// many come (the common head and tail are kept, measured as they were).
fn changed_rows(old: &[u64], new: &[u64]) -> Option<(Range<usize>, Range<usize>)> {
    let pre = old.iter().zip(new.iter()).take_while(|(a, b)| a == b).count();
    if pre == old.len() && pre == new.len() { return None; }
    let max_suf = old.len().min(new.len()) - pre;
    let suf = old.iter().rev().zip(new.iter().rev()).take(max_suf).take_while(|(a, b)| a == b).count();
    Some((pre..old.len() - suf, pre..new.len() - suf))
}

/// Splice a list for what changed between two signature vectors.
pub(super) fn splice_diff(list: &ListState, old: &[u64], new: &[u64]) {
    if let Some((gone, come)) = changed_rows(old, new) { list.splice(gone, come.len()); }
}

/// The thin bar over a virtual list: a child of the same relative box, after it.
pub(super) fn list_bar(id: &'static str, list: &ListState) -> impl IntoElement {
    let list = list.clone();
    canvas(move |b, window, cx| {
        let view = window.current_view();
        let (len, most, at) = (b.size.height, list.max_offset_for_scrollbar().y, -list.scroll_px_offset_for_scrollbar().y);
        let to = list.clone();
        let bar = w::scrollbar(id, true, len.into(), (len + most).into(), at.into(), px(0.), window, cx, move |y, _, cx| {
            to.set_offset_from_scrollbar(point(px(0.), -px(y).clamp(px(0.), most)));
            cx.notify(view);
        })?;
        let mut bar = div().relative().size_full().child(bar).into_any_element();
        bar.prepaint_as_root(b.origin, b.size.map(AvailableSpace::Definite), window, cx);
        Some(bar)
    }, |_, bar, window, cx| if let Some(mut bar) = bar { bar.paint(window, cx); }).absolute().size_full()
}

/// The keys' way into each row, by its page.
#[derive(Default)]
pub(super) struct RowKeys(HashMap<String, FocusHandle>);

impl RowKeys {
    pub(super) fn of(&mut self, id: &str, cx: &mut App) -> FocusHandle { self.0.entry(id.to_string()).or_insert_with(|| cx.focus_handle().tab_index(0).tab_stop(true)).clone() }
    fn keep(&mut self, items: &[Item]) { self.0.retain(|id, _| items.iter().any(|i| i.id == *id)); }
}

/// The rows of a virtual list: the pages in it, and each one's keys.
pub(super) struct Rows { pub(super) list: ListState, pub(super) items: Rc<Vec<Item>>, sigs: Vec<u64>, keys: RowKeys }

impl Rows {
    pub(super) fn new() -> Rows { Rows { list: ListState::new(0, ListAlignment::Top, T::H_ROW * 4.), items: Rc::new(vec![]), sigs: vec![], keys: RowKeys::default() } }

    /// Another list: from its top.
    pub(super) fn reset(&mut self) { self.list.reset(0); self.items = Rc::new(vec![]); self.sigs.clear(); }

    /// The pages as they are now (`look`: what else their rows draw from).
    pub(super) fn set(&mut self, items: Vec<Item>, look: &impl Hash, cx: &mut App) {
        let n = items.len();
        let sigs: Vec<u64> = items.iter().enumerate().map(|(i, it)| sig(&(it, look, i == 0, i + 1 == n))).collect();
        if let Some((gone, come)) = changed_rows(&self.sigs, &sigs) {
            let keys: Vec<_> = items[come].iter().map(|it| Some(self.keys.of(&it.id, cx))).collect();
            // (A row with the keys stays drawn when it is scrolled away.)
            self.list.splice_focusable(gone, keys);
            self.keys.keep(&items);
        }
        self.sigs = sigs;
        if *self.items != items { self.items = Rc::new(items); }
    }

    pub(super) fn keys_of(&mut self, id: &str, cx: &mut App) -> FocusHandle { self.keys.of(id, cx) }
}

/// One page in a list (`w::lrow`): `more` keeps its right end free for the "…".
pub(super) fn page_row(key: ElementId, it: &Item, more: bool) -> w::LRow {
    let time = div().when(more, |d| d.pr(sizes::ROW_MORE_W)).child(it.at.clone());
    let sub = if it.busy { "Open in a workbench pane".to_string() } else if it.preview.trim().is_empty() { "Empty".into() } else { it.preview.clone() };
    w::lrow(key, it.title.clone()).icon(Ico::FileText).sub(sub.as_str()).rt(w::RtLine::El(time.into_any_element()), "").sel(it.cur).quiet(!it.busy && it.preview.trim().is_empty())
        .tip(if it.busy { "Already open in a workbench pane: one page, one pane" } else { "" })
}

/// A list that could not be read: why, and Retry.
pub(super) fn list_failed(key: &str, why: &str, again: bool) -> impl IntoElement {
    let k = key.to_string();
    w::not_loaded(ElementId::Name(format!("nt-nl-{key}").into()), "the notes", &load_err(why), Some(w::act(move |_, cx| retry_list(&k, cx)))).name("notes").icon(Ico::FileText).again(again)
}

/// Why a list has no rows.
pub(super) fn bare(what: &Bare, new: Option<AnyElement>) -> AnyElement {
    match what {
        Bare::Reading => loading(),
        Bare::Nothing(_) => w::empty_state(what.words()).icon(Ico::Search).into_any_element(),
        Bare::Trash => w::empty_state(what.words()).icon(Ico::Trash).body("Pages moved to the trash wait here until they are deleted for good.").into_any_element(),
        Bare::Pages => { let e = w::empty_state(what.words()).icon(Ico::FileText).body(FIRST_PAGE); match new { Some(b) => e.action(b), None => e }.into_any_element() }
    }
}

pub(super) const FIRST_PAGE: &str = "Start this project\u{2019}s first page.";

/// Something is read: the spinner in the middle of its place.
pub(super) fn loading() -> AnyElement { div().flex_1().w_full().min_h_0().flex().items_center().justify_center().p(T::S_6).child(w::spinner(T::SPIN)).into_any_element() }

/// "New page", greyed while one is made.
/// The same where there are no pages: as high as an empty place's buttons are.
pub(super) fn first_page_button(id: impl Into<ElementId>, key: &str, busy: bool) -> impl IntoElement {
    let k = key.to_string();
    w::disabled(w::looks::look(w::icon_label_button(id, IconName::Plus, "New page"), w::Kind::Primary).tooltip("Start a new page"), busy).on_click(move |_, _, cx| new_page(&k, cx))
}

pub(super) fn new_page_button(id: impl Into<ElementId>, key: &str, busy: bool) -> impl IntoElement {
    let k = key.to_string();
    w::disabled(w::small_button(id, "New page", Some(IconName::Plus), w::Kind::Primary).tooltip("Start a new page"), busy).on_click(move |_, _, cx| new_page(&k, cx))
}

/// The tab's side.
pub(crate) struct SideView {
    store: Entity<S>,
    search: Entity<w::BarSearch>,
    rows: Rows,
    trash: bool,
    /// The search as it was last taken away.
    search_gen: u32,
    /// The bar's width, for a search that stands behind its button.
    width: Pixels,
    foot: FocusHandle,
    _sub: Subscription,
}

impl SideView {
    pub(super) fn new(store: Entity<S>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| w::BarSearch::new("Search pages", window, cx));
        let _sub = cx.subscribe(&search, |_, _, q: &w::SearchSaid, cx| { let q = q.0.to_string(); cx.defer(move |cx| search_said(&q, cx)); });
        SideView { store, search, rows: Rows::new(), trash: false, search_gen: 0, width: px(0.), foot: cx.focus_handle(), _sub }
    }

    /// The keys' way back to the row of the page that is open.
    pub(super) fn current_row(&self, cx: &App) -> Option<FocusHandle> { self.store.read(cx).tab.current.as_ref().and_then(|id| self.rows.keys.0.get(id).cloned()) }
}

fn search_said(q: &str, cx: &mut App) { if rd(cx, |s| s.tab.search != q) { search("", q, cx); } }

impl Render for SideView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("notes-side");
        let (items, why, trash, busy, err, wide, gone, q_gen) = {
            let s = self.store.read(cx);
            let (items, why) = tab_list(s);
            (items, why, s.tab.view == "trash", s.tab.new_busy, tab_err(s), s.tab.wide, trash_count(s), s.tab.search_gen)
        };
        if q_gen != self.search_gen { self.search_gen = q_gen; self.search.update(cx, |b, cx| { b.set_value("", window, cx); b.close(false, window, cx); }); }
        if trash != self.trash { self.trash = trash; self.rows.reset(); }
        self.rows.set(items, &(wide, trash), cx);

        // The bar. Beside the page, the search fills it; alone, the list has its name.
        let narrow = !wide && w::search_narrow(self.width);
        let bar = w::page_bar()
            .when(trash, |d| d.child(w::icon_button("nt-pages", IconName::ArrowLeft, "Back to the pages").on_click(|_, _, cx| set_view("pages", cx))))
            .when(trash || !wide, |d| d.child(div().flex_none().text_size(T::TX_BAR).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(if trash { "Trash" } else { "Notes" })))
            .when(!wide, |d| d.child(w::bar_space()))
            .child(if wide { div().flex_1().min_w_0().grid().grid_cols(1).child(w::bar_search(&self.search, false)).into_any_element() } else { w::bar_search(&self.search, narrow).into_any_element() })
            .when(!trash, |d| d.child(new_page_button("nt-new", "", busy)));

        let n = self.rows.items.len();
        let pad = if wide { T::S_2 } else { px(0.) };
        let again = !err.0.is_empty() && err.1;
        let failed = (!err.0.is_empty()).then(|| div().when(again, |d| d.flex_none()).when(!again, |d| d.flex_1().min_h_0().flex().flex_col())
            .map(|d| if wide { d.px(T::S_2).pt(T::S_2) } else { d.p(T::S_3) }).child(list_failed("", &err.0, err.1)));
        // (Beside the page's place, that place says there are none: once is enough.)
        let why = why.filter(|b| !(wide && *b == Bare::Pages));
        let body = if let Some(b) = &why { bare(b, Some(first_page_button("nt-new-first", "", busy).into_any_element())) } else {
            let me = cx.weak_entity();
            let rows = list(self.rows.list.clone(), move |i, window, cx| {
                let Some((it, keys)) = me.update(cx, |v, cx| { let it = v.rows.items.get(i).cloned()?; let k = v.rows.keys_of(&it.id, cx); Some((it, k)) }).ok().flatten() else { return div().into_any_element() };
                let row = if trash { trash_row(&it, wide).into_any_element() } else { side_row(&it, wide, &keys, window, cx) };
                div().w_full().px(pad).when(i == 0, |d| d.pt(pad)).when(i + 1 == n, |d| d.pb(pad))
                    .when(i > 0 && (trash || !wide), |d| d.child(div().h(px(1.)).w_full().bg(T::line()))).child(row).into_any_element()
            }).size_full();
            div().relative().flex_1().min_h_0().child(rows).child(list_bar("nt-pages-y", &self.rows.list)).into_any_element()
        };

        let me = cx.weak_entity();
        let root = div().id("nt-side").relative().size_full().flex().flex_col().text_color(T::t1())
            .on_key_down(move |e: &KeyDownEvent, _, cx| if trash && e.keystroke.key == "escape" && !e.keystroke.modifiers.modified() { cx.stop_propagation(); set_view("pages", cx); })
            .child(canvas(move |b, _, cx| { let _ = me.update(cx, |v, cx| if v.width != b.size.width { v.width = b.size.width; if !wide { cx.notify(); } }); }, |_, _, _, _| {}).absolute().size_full())
            .child(w::search_bar(bar, &self.search, narrow))
            .children(failed)
            .child(body);
        if trash { return root; }
        // The trash: a row of its own at the foot, with how many wait there.
        let count = if gone > 0 { gone.to_string() } else { String::new() };
        let label = format!("Trash, {gone} {}", if gone == 1 { "page" } else { "pages" });
        root.child(div().flex_none().border_t_1().border_color(T::line()).px(T::S_2).when(!wide, |d| d.py(sizes::FOOT_PY))
            .child(div().id("nt-foot").role(Role::Group).aria_label(label).child(w::lrow("nt-trash", "Trash").icon(Ico::Trash).rt(count, "").quiet(true).keys(&self.foot).on(|_, cx| set_view("trash", cx)))))
    }
}

/// A page in the tab's list: a click opens it, "…" and a right click what else
/// can be done with it.
fn side_row(it: &Item, wide: bool, keys: &FocusHandle, window: &mut Window, cx: &mut App) -> AnyElement {
    let id = it.id.clone();
    let menu = page_row_menu(it);
    let row = page_row(ElementId::Name(format!("nt-ti-{id}").into()), it, true).keys(keys).on(move |_, cx| pick("", &id, cx));
    let more = menu.button(window, cx);
    let out = div().id(ElementId::Name(format!("nt-item-{}", it.id).into())).w_full().when(!wide, |d| d.px(px(0.)))
        .child(row).child(div().absolute().top_0().bottom_0().right(sizes::ROW_MORE_X).flex().items_center().child(more));
    menu.on(out, window, cx).into_any_element()
}

/// A page in the trash: when it went there, and its two ways out.
fn trash_row(it: &Item, wide: bool) -> Div {
    let line = |t: String| div().min_w_0().truncate().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t);
    let (back, gone) = (it.id.clone(), it.id.clone());
    let name = |a: &str| ElementId::Name(format!("nt-{a}-{}", it.id).into());
    let at = w::tip(div().id(name("at")).flex_none().ml_auto().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).whitespace_nowrap().child(it.at.clone()), it.tip.clone());
    div().w_full().flex().flex_col().gap(T::S_1).map(|d| if wide { d.p(T::S_2) } else { d.py(T::S_3).px(T::S_4) })
        .child(div().flex().items_baseline().gap(T::S_2).min_w_0()
            .child(div().min_w_0().truncate().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::t1()).child(it.title.clone()))
            .when(!it.at.is_empty(), |d| d.child(at)))
        .child(line(if it.preview.trim().is_empty() { "Empty".into() } else { it.preview.clone() }))
        .child(div().flex().flex_wrap().gap(T::S_2).mt(T::S_1)
            .child(w::disabled(w::small_button(name("restore"), "Restore", Some(IconName::Undo2), w::Kind::Default), it.waits).on_click(move |_, _, cx| restore(&back, cx)))
            .child(w::small_button(name("purge"), "Delete for good", Some(IconName::Trash), w::Kind::Danger).on_click(move |_, window, cx| ask_purge(&gone, window, cx))))
}
