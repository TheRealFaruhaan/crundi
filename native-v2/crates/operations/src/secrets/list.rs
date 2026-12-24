//! The bar over the tab, and its page: what waits for a yes, then a row for
//! each secret (`shell`, `row`, `draw`).

use super::{form::{self, Job}, request::Cards, rules::*, sizes, store::{self, Store}};
use crate::services::kit;
use crundi_shell::caps;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;

// ─── What is done with one ───

/// The eye: its lock is asked for, or its value goes.
pub fn eye(id: &str, window: &mut Window, cx: &mut App) {
    if store::read(cx, |s| s.values.contains_key(id)) { return store::hide(id, cx); }
    unlock(id, false, window, cx);
}
/// To the clipboard: at once while it is on show, else its lock is asked for and nothing is shown.
pub fn copy(id: &str, window: &mut Window, cx: &mut App) {
    match store::read(cx, |s| s.value(id).map(str::to_string)) { Some(v) => w::copy_text(v, "", cx), None => unlock(id, true, window, cx) }
}
fn unlock(id: &str, copy: bool, window: &mut Window, cx: &mut App) {
    let Some(x) = store::read(cx, |s| s.secret(id).cloned()) else { return };
    form::open(Job::Unlock { id: x.id, name: x.name, lock: x.lock, copy }, window, cx);
}
pub fn add(window: &mut Window, cx: &mut App) {
    let pass = caps::has(cx, "secret-passphrase") != Some(false);
    form::open(Job::Add { pass }, window, cx);
}
pub fn edit(id: &str, window: &mut Window, cx: &mut App) {
    if caps::has(cx, "secret-edit") == Some(false) { return kit::err(cx, UNSUPPORTED); }
    if let Some(x) = store::read(cx, |s| s.secret(id).cloned()) { form::open(Job::Edit(x), window, cx); }
}
pub fn remove(id: &str, window: &mut Window, cx: &mut App) {
    let Some(x) = store::read(cx, |s| s.secret(id).cloned()) else { return };
    let f = w::form::Form { title: format!("Delete {}?", x.name).into(), intro: "Its value cannot be brought back. Chats and factories that use it will no longer find it.".into(), ok: "Delete".into(), danger: true, ..Default::default() };
    let id = x.id;
    w::form(window, cx, f, move |_, reply, _, cx| {
        let id = id.clone();
        store::post(cx, json!({ "action": "delete", "id": id }), move |r, cx| match r {
            Ok(_) => { store::hide(&id, cx); store::load(cx); kit::with_window(cx, |window, cx| reply.done(window, cx)); }
            Err(why) => reply.refused(if why.is_empty() { "Could not delete it".into() } else { why }, None, cx),
        });
    }, |_, _, _| {});
}

// ─── The bar ───

pub struct Bar { store: Entity<Store>, pub search: Entity<w::BarSearch>, _subs: Vec<Subscription> }

impl Bar {
    pub fn new(store: Entity<Store>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| w::BarSearch::new("Search secrets", window, cx));
        let mut was = (false, false);
        Bar { _subs: vec![
            cx.observe(&store, move |_, s, cx| { let now = { let s = s.read(cx); (s.searches(), s.narrow) }; if now != was { was = now; cx.notify(); } }),
            cx.observe(&search, |_, _, cx| cx.notify()),
            cx.subscribe(&search, |_, _, said: &w::SearchSaid, cx| { let q = said.0.to_string(); cx.defer(move |cx| store::upd(cx, |s, _| s.q = q)); }),
        ], store, search }
    }
    /// The search's own row is under the bar.
    pub fn tall(&self, cx: &App) -> bool { let s = self.store.read(cx); s.narrow && s.searches() && self.search.read(cx).is_open() }
}

impl Render for Bar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("vault-bar");
        let (searches, narrow) = { let s = self.store.read(cx); (s.searches(), s.narrow) };
        let bar = w::page_bar().child(w::bar_space()).when(searches, |d| d.child(w::bar_search(&self.search, narrow)))
            .child(w::small_button("vault-add", "Add", Some(IconName::Plus), w::Kind::Primary).on_click(|_, window, cx| add(window, cx)));
        if searches { w::search_bar(bar, &self.search, narrow) } else { div().child(bar) }
    }
}

// ─── The page ───

/// The rows: a leaf of its own height, so a lock typed above it draws none of them.
pub struct Rows { store: Entity<Store>, page: WeakEntity<Page>, _sub: Subscription }

pub struct Page { store: Entity<Store>, cards: Entity<Cards>, rows: Entity<Rows>, tall: Pixels, scroll: ScrollHandle, _subs: Vec<Subscription> }

impl Page {
    pub fn new(store: Entity<Store>, cards: Entity<Cards>, cx: &mut Context<Self>) -> Self {
        let page = cx.weak_entity();
        let rows = cx.new(|cx| Rows { page, _sub: cx.observe(&store, |_, _, cx| cx.notify()), store: store.clone() });
        Page { _subs: vec![cx.observe(&store, |_, _, cx| cx.notify()), cx.observe(&cards, |_, _, cx| cx.notify())], store, cards, rows, tall: px(1.), scroll: ScrollHandle::new() }
    }
}

fn menu(x: &Secret, whole: bool) -> w::RowMenu {
    let (a, b) = (x.id.clone(), x.id.clone());
    w::row_menu(ElementId::Name(format!("vault-{}-{}", if whole { "row" } else { "more" }, x.id).into()), &x.name, move |cx| {
        let shown = store::read(cx, |s| s.values.contains_key(&a));
        let edit = w::MenuRow::item("edit", "Edit").icon(IconName::Pencil);
        let edit = if caps::has(cx, "secret-edit") == Some(false) { w::cannot(edit, UNSUPPORTED) } else { edit };
        let mut rows = vec![];
        if whole {
            rows.push(if shown { w::MenuRow::item("eye", "Hide the value").icon(IconName::EyeOff) } else { w::MenuRow::item("eye", "Show the value").icon(IconName::Eye) });
            rows.push(w::MenuRow::item("copy", "Copy the value").icon(IconName::Copy));
        }
        rows.push(if whole { edit.sep() } else { edit });
        rows.push(w::MenuRow::item("delete", "Delete").icon(IconName::Trash).danger());
        rows
    }, move |id, window, cx| match id.as_str() { "eye" => eye(&b, window, cx), "copy" => copy(&b, window, cx), "edit" => edit(&b, window, cx), "delete" => remove(&b, window, cx), _ => {} }).tip("More")
}

fn row(s: &Store, x: &Secret, now: i64, window: &mut Window, cx: &mut App) -> AnyElement {
    let shown = s.values.get(&x.id);
    let (a, b) = (x.id.clone(), x.id.clone());
    let (icon, word) = if shown.is_some() { (IconName::EyeOff, "Hide") } else { (IconName::Eye, "Show") };
    let more = menu(x, false).button(window, cx).into_any_element();
    let acts = div().flex().flex_none().gap(T::S_1)
        .child(w::row_icon_button("eye", icon, word).on_click(move |_, window, cx| eye(&a, window, cx)))
        .child(w::row_icon_button("copy", IconName::Copy, "Copy").on_click(move |_, window, cx| copy(&b, window, cx)))
        .child(more);
    let tag = x.tag().map(|(t, tip)| w::tip(div().id("tag").flex_none(), tip).child(w::tag(t, "")));
    let at = age(&chrono::Local, x.made, now);
    let at = (!at.is_empty()).then(|| div().flex_none().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).whitespace_nowrap().child(at));
    let name = div().flex().items_center().gap(T::S_2).min_w_0()
        .child(w::tip(div().id("name").min_w_0().truncate().font_family(T::MONO_DS).font_weight(T::W_500).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1()), x.name.clone()).child(w::find::mark(x.name.clone())).child(x.name.clone()))
        .children(tag);
    let words = div().flex().flex_col().flex_1().min_w_0().child(name)
        .when(!x.desc.is_empty(), |d| d.child(div().min_w_0().text_size(T::TX_DESC).line_height(relative(T::LH)).text_color(T::t2()).child(x.desc.clone())));
    let (under, beside) = if s.narrow { (at, None) } else { (None, at) };
    let line = div().flex().items_center().gap(T::S_3).min_h(sizes::ROW_MIN_H)
        .child(div().flex().flex_none().text_color(T::t3()).child(w::ico(Ico::Key, T::IC))).child(words.children(under)).children(beside).child(acts);
    let whole = div().id(ElementId::Name(format!("vault-row-{}", x.id).into())).flex().flex_col().w_full().min_w_0().py(T::S_2).pl(T::S_3).pr(T::S_2).role(Role::ListItem).child(line)
        .children(shown.map(|v| div().flex().flex_col().min_w_0().mt(T::S_2).mb(T::S_1).mr(T::S_1).ml(if s.narrow { T::S_1 } else { sizes::VALUE_ML }).child(w::output_box(&v.log).no_copy())));
    menu(x, true).on(whole, window, cx).into_any_element()
}

/// In the list's place, or over it: why there is none.
fn state(s: &Store) -> Option<AnyElement> {
    let again = || w::act(|_, cx| store::load(cx));
    if let Some(e) = &s.error {
        let there = s.list.is_some();
        // (Once a list was there, a server without it is only one that fails now.)
        let e = match e { w::LoadError::Missing if there => w::LoadError::Said("Not found".into()), e => e.clone() };
        return Some(w::not_loaded("vault-failed", "the secrets", &e, Some(again())).name("secrets").icon(Ico::Key).again(there).into_any_element());
    }
    let Some(list) = &s.list else { return Some(div().id("vault-loading").flex().items_center().justify_center().py(T::S_6).role(Role::Status).aria_label("Loading the secrets").child(w::spinner(T::SPIN)).into_any_element()) };
    if list.is_empty() {
        return Some(w::empty_state("No secrets yet").icon(Ico::Key).body("A key or a password kept here is sealed with your passphrase. Claude has to ask before it uses one.")
            .action(w::small_button("vault-add-first", "Add", Some(IconName::Plus), w::Kind::Primary).on_click(|_, window, cx| add(window, cx))).into_any_element());
    }
    s.found().next().is_none().then(|| w::empty_state(format!("Nothing matches \u{201c}{}\u{201d}", s.q)).icon(Ico::Search).into_any_element())
}

impl Render for Rows {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("vault-list");
        let now = chrono::Local::now().timestamp_millis();
        let rows: Vec<AnyElement> = self.store.update(cx, |s, cx| s.found().map(|x| row(s, x, now, window, cx)).collect());
        let page = self.page.clone();
        // As high as it is: the page makes the room it asks for.
        div().relative().size_full().child(div().absolute().top_0().left_0().w_full()
            .child(canvas(move |b, _, cx| { let tall = b.size.height; cx.defer(move |cx| { let _ = page.update(cx, |p, cx| if p.tall != tall { p.tall = tall; cx.notify(); }); }); }, |_, _, _, _| {}).absolute().size_full())
            .when(!rows.is_empty(), |d| d.child(rows.into_iter().fold(w::list_card(), |c, r| c.block(r)))))
    }
}

/// What waits, as the rows of one card.
fn waiting(cards: Vec<Entity<super::request::Card>>) -> impl IntoElement {
    // 4a: `list_card().head(…).warn()` draws no dot before its words.
    let head = div().flex().items_center().gap(T::S_2).h(T::H_FIELD).px(T::S_3).text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(T::warn())
        .child(w::status_dot("warn", false)).child("Waiting for you").child(div().font_family(T::MONO_DS).font_weight(T::W_400).text_size(T::TX_META).text_color(T::t3()).child(cards.len().to_string()));
    div().id("vault-waiting").w_full().role(Role::Region).aria_label("Waiting for you").child(cards.into_iter().fold(w::list_card().warn().block(head), |c, e| c.block(e)))
}

impl Render for Page {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("vault-page");
        let cards = self.cards.update(cx, |c, cx| c.sync(window, cx));
        let state = state(self.store.read(cx));
        let rows = AnyView::from(self.rows.clone()).cached(StyleRefinement::default().w_full().h(self.tall.max(px(1.))));
        let mut page = w::view_page("vault").scroll(&self.scroll);
        if !cards.is_empty() { page = page.section(waiting(cards)); }
        if let Some(e) = state { page = page.section(e); }
        if self.store.read(cx).found().next().is_some() { page = page.section(rows); }
        page
    }
}
