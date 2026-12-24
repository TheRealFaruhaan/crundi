//! The Schedule tab (`crundi-schedule.js`, schedule.css): the list of what
//! runs by itself, at a time or when an address is called, and a page over
//! it for one of them.
//!
//! `store` holds the list and asks the server; `list` draws the bar and the
//! rows; `page` is a schedule's page, `draft` what it holds (pure), `fields`
//! and `called` what it draws. The words are `core::sched_words`'s; `rules`
//! has what those do not say. `driver` is the tests' way in.

mod called;
mod draft;
mod driver;
mod fields;
mod list;
mod net;
mod page;
pub(crate) mod rules;
mod sizes;
mod store;
#[cfg(test)]
mod tests;

use crundi_core::live::Event;
use crundi_shell::Stores;
use crundi_theme::T;
use gpui::*;
pub use driver::{state, test_ui};
use store::{upd, Sched};

/// The tab as it stands: the bar over the list, or a schedule's page in
/// their place. The list keeps where it is scrolled to.
pub struct Tab { store: Entity<Sched>, bar: Entity<list::Bar>, list: Entity<list::List>, _sub: Subscription }

impl Render for Tab {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let full = || StyleRefinement::default().size_full();
        let root = div().flex().flex_col().size_full().min_h_0().bg(T::bg0()).text_color(T::t1());
        if let Some(p) = self.store.read(cx).page.clone() { return root.child(AnyView::from(p).cached(full())); }
        root.child(AnyView::from(self.bar.clone()).cached(StyleRefinement::default().w_full().h(T::H_ROW)))
            .child(div().flex_1().w_full().min_h_0().child(AnyView::from(self.list.clone()).cached(full())))
    }
}

// ─── The part's hooks (lib.rs) ───

/// The Schedule tab's view (Schedules has no workbench panel).
pub fn tab(_: &Stores, _: &mut Window, cx: &mut App) -> AnyView {
    let store = store::ensure(cx);
    store.update(cx, |s, cx| s.load(cx));
    cx.new(|cx| Tab {
        bar: cx.new(|cx| list::Bar::new(store.clone(), cx)),
        list: cx.new(|cx| list::List::new(store.clone(), cx)),
        _sub: cx.observe(&store, |_, _, cx| cx.notify()),
        store,
    }).into()
}

/// The list again (its tab came into view).
pub fn reload(cx: &mut App) { upd(cx, |s, cx| s.load(cx)); }

fn shown(cx: &App) -> bool { crate::util::current_tab(cx) == "schedule" }

pub fn on_batch(_: &Stores, batch: &[Event], cx: &mut App) {
    // Any change to a schedule (here, another client, a tool) reloads the list.
    let again = batch.iter().any(|e| matches!(e, Event::Server(n, _) if n == "schedule") || matches!(e, Event::Connected(true)));
    if again && shown(cx) { reload(cx); }
}

pub fn on_project(_: &Stores, alias: &str, cx: &mut App) {
    let on = shown(cx);
    upd(cx, |s, cx| { s.set_project(alias, cx); if on { s.load(cx); } });
}

pub fn on_signed_in(_: &Stores, cx: &mut App) { if shown(cx) { reload(cx); } }
pub fn on_signed_out(_: &Stores, cx: &mut App) { upd(cx, |s, cx| s.forget(cx)); }
