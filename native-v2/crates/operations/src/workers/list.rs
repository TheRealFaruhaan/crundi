//! The bar over the tab, and the list (`drawBar`, `drawList`, `addCard`): a
//! row for each PC, and over them the card a new one joins by.

use super::{kit::{command, figure, meta_box, para}, sizes, store::{self, Store}};
use crate::services::kit;
use crundi_core::workers as rules;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;

// ─── The bar ───

pub struct Bar { store: Entity<Store>, _sub: Subscription }

impl Bar {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self {
        let mut said = Self::said(store.read(cx));
        // (Its own few figures: a cleanup's progress draws nothing of it.)
        let sub = cx.observe(&store, move |_, s, cx| { let now = Bar::said(s.read(cx)); if now != said { said = now; cx.notify(); } });
        Bar { _sub: sub, store }
    }
    /// How many there are, how many are online, and whether a code is asked for.
    fn said(s: &Store) -> (usize, usize, bool, bool) { (s.pcs().len(), s.pcs().iter().filter(|w| kit::t(w, "online")).count(), s.asking_code, s.error == Some(w::LoadError::Missing)) }
}

fn add_button(key: &'static str, busy: bool) -> gpui_component::button::Button {
    if busy { w::busy(key, "Add a PC", w::Kind::Primary, w::Ctl::Small) } else { w::small_button(key, "Add a PC", Some(IconName::Plus), w::Kind::Primary).on_click(|_, _, cx| store::add(cx)) }
}

impl Render for Bar {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("workers-bar");
        let (all, on, busy, none) = Self::said(self.store.read(cx));
        w::page_bar().text_size(T::TX).line_height(relative(T::LH))
            .when(all > 0, |d| d.child(w::bar_meta(vec![vec![w::mono(all.to_string()).text(if all == 1 { " PC" } else { " PCs" })], vec![w::mono(on.to_string()).text(" online")]])))
            .child(w::bar_space())
            .when(!none, |d| d.child(add_button("workers-add", busy)))
    }
}

// ─── The list ───

pub struct List { store: Entity<Store>, _sub: Subscription }

impl List {
    pub fn new(store: Entity<Store>, cx: &mut Context<Self>) -> Self { List { _sub: cx.observe(&store, |_, _, cx| cx.notify()), store } }
}

fn row(s: &Store, pc: &Value) -> AnyElement {
    let m = rules::row_model(pc, s.storage.get(&kit::s(pc, "id")), s.now);
    let id = m.id.clone();
    let mut r = w::lrow(ElementId::Name(format!("workers-pc-{}", m.id).into()), m.name).dot(m.dot.key(), false).sub(m.sub).rt(figure(&m.rt[0]), figure(&m.rt[1]))
        .sel(s.wide && s.sel.as_ref() == Some(&m.id)).off(kit::t(pc, "revoked")).on(move |_, cx| store::open(&id, cx));
    if let Some(h) = s.rows.get(&m.id) { r = r.keys(h); }
    r.into_any_element()
}

/// In the list's place, or over it: why there is none, or why it is not newer.
fn state(s: &Store) -> Option<AnyElement> {
    let again = || w::act(|_, cx| store::load(cx));
    if let Some(e) = &s.error { return Some(w::not_loaded("workers-failed", "the workers", e, Some(again())).name("workers").icon(Ico::Workers).again(s.list.is_some()).into_any_element()); }
    match &s.list {
        None => Some(div().flex().items_center().justify_center().py(T::S_6).child(w::spinner(T::SPIN)).into_any_element()),
        Some(l) if l.is_empty() => Some(w::empty_state("No PCs yet").icon(Ico::Workers)
            .body("A worker is a PC or a Linux server this server can use for heavy work: builds, renders and whole chats. The Crundi PC client has a switch for it; other machines run the small crundi-worker program.")
            .action(add_button("workers-add-first", s.asking_code)).into_any_element()),
        _ => None,
    }
}

/// The join code, each letter with its room.
fn code(t: &str, live: bool) -> Div {
    div().mt(T::S_2).mb(T::S_1).relative().flex().font_family(T::MONO_DS).font_weight(T::W_500).text_size(sizes::CODE).line_height(relative(sizes::CODE_LH)).text_color(if live { T::t1() } else { T::t3() })
        .child(w::find::mark(t.to_string())).children(t.chars().map(|c| div().mr(sizes::CODE_GAP).child(c.to_string())))
}

/// Add a PC: the way without a code first, then the code, and those still waiting.
fn add_card(s: &Store, base: &str) -> AnyElement {
    let waiting = s.codes_waiting();
    let mut d = w::card().id("workers-add-card").role(Role::Group).aria_label("Add a PC").flex_none().mb(T::S_2).p(T::S_3).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
        .child(div().flex().items_center().gap(T::S_2).min_h(T::H_PILL).child(div().flex_1().font_weight(T::W_500).child("Add a PC"))
            .children(s.adding.as_ref().map(|_| w::row_icon_button("workers-add-close", IconName::X, "Close").on_click(|_, _, cx| store::add_close(cx)))))
        .child(para("On a PC with the Crundi PC client: Settings, Use this PC as a worker. No code needed."))
        .child(super::kit::acts().child(w::small_button("workers-add-this", "Use this PC", Some(IconName::Settings), w::Kind::Default).tooltip("Opens Settings, This PC").on_click(|_, _, cx| { crate::settings::open("pcworker", cx); })));
    if let Some(a) = &s.adding {
        let live = a.expires > w::elapsed::now_ms();
        let until = if live { w::words("Works once, until ").mono(rules::clock(a.expires)).text(".") } else { w::words("This code has expired.") };
        d = d.child(para("On any other PC or a Linux server, run the crundi-worker program with this code (the tray app asks for it on its first run):"))
            .child(code(&a.code, live)).child(command("workers-add-cmd", format!("crundi-worker join {base} {}", a.code)))
            .child(meta_box().child(until.text(" On a Linux server, add ").mono("crundi-worker install-service").text(" to keep it running.").el(None)))
            .when(!live, |d| d.child(super::kit::acts().child(if s.asking_code { w::busy("workers-new-code", "New code", w::Kind::Default, w::Ctl::Small) } else { w::small_button("workers-new-code", "New code", Some(IconName::RefreshCw), w::Kind::Default).on_click(|_, _, cx| store::add(cx)) })));
    }
    if !waiting.is_empty() {
        d = d.child(div().mt(T::S_3).mb(T::S_1).text_size(T::TX_META).text_color(T::t2()).child("Join codes waiting"))
            .children(waiting.into_iter().enumerate().map(|(i, (c, until))| div().flex().items_center().gap(T::S_2).min_h(T::H_SM)
                .child(div().flex_1().font_family(T::MONO_DS).child(w::find::mark(c.clone())).child(c.clone()))
                .child(div().text_size(T::TX_META).text_color(T::t3()).child(w::words("until ").mono(rules::clock(until)).el(None)))
                .child(w::copy_button(("workers-code-copy", i), format!("Copy the code {c}"), move |_| c.clone()))));
    }
    d.into_any_element()
}

impl Render for List {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("workers-list");
        let base = kit::base(cx);
        let s = self.store.read(cx);
        let scroll = s.list_scroll.clone();
        let failed = s.error.is_some();
        // (With no rows under it, it stands in the middle.)
        let alone = s.pcs().is_empty();
        let state = state(s).map(|e| div().flex().flex_col().flex_shrink_0().when(alone, |d| d.flex_grow(1.).justify_center()).mb(T::S_2).child(e));
        let card = (s.adding.is_some() || !s.codes.is_empty()).then(|| add_card(s, &base));
        let rows: Vec<AnyElement> = s.pcs().iter().map(|pc| row(s, pc)).collect();
        // (A failure stands over the card, an empty list under it.)
        let (over, under) = if failed { (state, None) } else { (None, state) };
        div().relative().size_full().min_h_0().text_color(T::t1())
            .child(div().id("workers-list").size_full().min_h_0().flex().flex_col().overflow_y_scroll().track_scroll(&scroll).p(T::S_2)
                .children(over).children(card).children(under)
                .when(!rows.is_empty(), |d| d.child(div().id("workers-rows").flex().flex_col().flex_none().role(Role::List).children(rows))))
            .child(w::bar_over("workers-list-y", &scroll))
    }
}
