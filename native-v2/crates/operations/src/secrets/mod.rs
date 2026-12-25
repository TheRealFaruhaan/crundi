//! The Secrets tab, and what Claude asks for over every other one
//! (`crundi-secrets.js`, `crundi-secret-lock.js`, secrets.css).
//!
//! `store` holds and asks; `rules` has the pure rules; `list` draws the tab;
//! `form` is the one dialog (a lock typed, a secret added or changed, a new
//! lock for an old one: `lock` says when); `request` has the card for what
//! Claude asks, drawn in the tab and by `dock` over the others; `hidden` is a
//! hidden box of several lines.
//!
//! A value is on the page only: 30 s after it was shown, when the tab is left
//! and when its secret goes, it is gone. No value and no lock is ever in the
//! driver's `props`, an error or a log.

mod dock;
mod form;
mod hidden;
mod list;
mod lock;
mod request;
mod rules;
mod sizes;
mod store;

use crate::compat::AreaEvent;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

const TAB: &str = "secrets";

/// The tab as it stands: the bar over the page.
struct Screen { store: Entity<store::Store>, bar: Entity<list::Bar>, page: Entity<list::Page>, _subs: Vec<Subscription> }

impl Render for Screen {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("vault");
        let store = self.store.downgrade();
        let tall = if self.bar.read(cx).tall(cx) { T::H_ROW * 2. } else { T::H_ROW };
        div().relative().flex().flex_col().size_full()
            // How wide it stands, told once it is laid out.
            .child(canvas(move |b, _, cx| {
                let narrow = b.size.width < sizes::NARROW;
                cx.defer(move |cx| { let _ = store.update(cx, |s, cx| if s.narrow != narrow { s.narrow = narrow; cx.notify(); }); });
            }, |_, _, _, _| {}).absolute().size_full())
            .child(AnyView::from(self.bar.clone()).cached(StyleRefinement::default().w_full().h(tall).flex_none()))
            .child(div().flex_1().w_full().min_h_0().child(AnyView::from(self.page.clone()).cached(StyleRefinement::default().size_full())))
    }
}

/// The cards of what Claude asks, one set for the tab and the layer; and the tab's search, for the driver.
struct Handle(Entity<request::Cards>);
thread_local! { static SEARCH: std::cell::RefCell<WeakEntity<w::BarSearch>> = std::cell::RefCell::new(WeakEntity::new_invalid()); }
impl Global for Handle {}

fn cards(cx: &mut App) -> Entity<request::Cards> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(request::Cards::new);
    cx.set_global(Handle(e.clone()));
    e
}

// ─── The registry ───

/// The tab's badge (how many requests wait), and the layer they are on over the other tabs.
pub(crate) fn register_badge(cx: &mut App) {
    let e = store::ent(cx);
    crundi_shell::register_tab_badge(cx, TAB, &e, |_, cx| { let n = store::read(cx, |s| s.requests.len()); (n > 0).then(|| crundi_shell::slots::tab_number(n.to_string()).into_any_element()) });
    let cards = cards(cx);
    let dock = cx.new(|cx| dock::Dock::new(cards, cx));
    crundi_shell::register_overlay(cx, dock.into());
}

pub fn view(tab: &str, window: &mut Window, cx: &mut App) -> Option<AnyView> {
    if tab != TAB { return None; }
    let (store, cards) = (store::ent(cx), cards(cx));
    Some(cx.new(|cx| {
        let bar = cx.new(|cx| list::Bar::new(store.clone(), window, cx));
        SEARCH.with(|s| *s.borrow_mut() = bar.read(cx).search.downgrade());
        Screen { page: cx.new(|cx| list::Page::new(store.clone(), cards, cx)), _subs: vec![cx.observe(&bar, |_, _, cx| cx.notify())], bar, store }
    }).into())
}

pub fn on_event(e: &AreaEvent, cx: &mut App) {
    match e {
        AreaEvent::Server("secret-requests", v) => store::pushed(v, cx),
        AreaEvent::Connected(true) => store::load(cx),
        _ => {}
    }
}
pub fn on_project(_alias: &str, _cx: &mut App) {}
pub fn on_signed_in(cx: &mut App) { store::load(cx); }
pub fn on_signed_out(cx: &mut App) { store::forget(cx); lock::forget(); form::shut(cx); }
pub fn on_tab(tab: &str, cx: &mut App) { store::in_front(tab == TAB, cx); }

// ─── The driver ───

/// The driver's "ops:<name>" actions this screen knows (None: not mine).
pub fn test_ui(name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let arg = |i: usize| args.get(i).map(|s| s.as_str()).unwrap_or("");
    let (a, b) = (arg(0), arg(1));
    let id = store::read(cx, |s| s.named(a).map(|x| x.id.clone())).unwrap_or_default();
    let mut done = true;
    match name.strip_prefix("vault-")? {
        "add" => list::add(window, cx),
        "reveal" => if store::read(cx, |s| !s.values.contains_key(&id)) { list::eye(&id, window, cx) },
        "hide" => store::hide(&id, cx),
        "copy" => list::copy(&id, window, cx),
        "edit" => list::edit(&id, window, cx),
        "delete" => list::remove(&id, window, cx),
        "search" => done = SEARCH.with(|s| s.borrow().clone()).update(cx, |s, cx| s.set_value(a, window, cx)).is_ok(),
        // Is this what the clipboard has? (What it has is never said.)
        "clipboard" => done = !a.is_empty() && cx.read_from_clipboard().and_then(|c| c.text()).is_some_and(|t| t == a),
        // The dialog that is up: field, words; its yes; its no.
        "add-set" | "edit-set" | "up-set" => done = form::type_into(a, b, window, cx),
        "pin-type" => done = form::type_into("lock", a, window, cx),
        "edit-relock" => done = form::type_into("relock", a, window, cx),
        "add-save" | "edit-save" | "pin-submit" | "up-go" => done = form::press(true, window, cx),
        "add-cancel" | "edit-cancel" | "pin-cancel" | "up-later" => done = form::press(false, window, cx),
        // name, lock ("pin" | "passphrase"), what was typed: an old lock was accepted.
        "up-offer" => lock::offer(&id, a, rules::Lock::of(b), arg(2), cx),
        // Allow and Reject of the first request for this secret; the field that is there, and for how long.
        what @ ("approve" | "deny" | "ask-type" | "ask-allow") => { let c = cards(cx); request::Cards::drive(&c, what, a, window, cx) }
        _ => return None,
    }
    Some(json!({ "ok": done }))
}

/// The driver's view of this screen. Never a value, and of what is typed
/// hidden only that something is there.
pub fn props(_window: &mut Window, cx: &mut App) -> Value {
    let (form, cards) = (form::props(cx), cards(cx));
    let asks = cards.read(cx).props(cx);
    let now = chrono::Local::now().timestamp_millis();
    store::read(cx, |s| json!({
        "loaded": s.list.is_some(), "error": s.error.as_ref().map(|e| match e { w::LoadError::Missing => "missing".to_string(), w::LoadError::Said(t) => t.to_string() }),
        "count": s.requests.len(), "dock": dock::up(s), "q": s.q, "searches": s.searches(), "narrow": s.narrow, "asks": asks, "form": form,
        "secrets": s.found().map(|x| json!({ "name": x.name, "desc": x.desc, "lock": x.lock.key(), "tag": x.tag().map(|t| t.0), "age": rules::age(&chrono::Local, x.made, now), "shown": s.values.contains_key(&x.id) })).collect::<Vec<_>>(),
    }))
}
