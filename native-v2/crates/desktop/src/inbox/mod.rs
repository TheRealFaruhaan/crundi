//! The Inbox (`crundi-inbox.js`, inbox.css): what the server meant for the
//! owner, in conversations: a chat's, a project's, Cru's and Crundi's own.
//! The rail's envelope opens it (tab id "inbox", with no button in the bar).
//!
//! `store` holds and asks; `threads` draws the bar and the conversations,
//! `thread` the open one, `message` one of its messages; `text` has the words'
//! and the times' rules. The three are cached leaves, each told by the store
//! only of its own part, and both lists draw only what is on the screen.
//!
//! An older server has none, and says so here; a collaborator's client is
//! refused (403) and says nothing: the envelope is not there.

mod message;
mod sizes;
mod store;
#[cfg(test)]
mod tests;
mod text;
mod thread;
mod threads;

pub use store::{delete_item, delete_thread, events, load, mark_all, mark_read, open_chat, open_page, open_thread, props, to_chat, signed_out, with};

use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use store::{Store, Told};

/// The tab as it stands: the bar over the conversations and the open one.
pub struct InboxPage { store: Entity<Store>, bar: Entity<threads::Bar>, threads: Entity<threads::Threads>, talk: Entity<thread::Conversation>, _subs: Vec<Subscription>, active: Option<Subscription> }

impl InboxPage {
    pub fn new(cx: &mut Context<Self>) -> Self {
        let store = store::ent(cx);
        // The page coming on show loads: the shell's tab, heard here (no render runs for it).
        let nav = crundi_shell::stores(cx).nav.clone();
        InboxPage {
            bar: cx.new(|cx| threads::Bar::new(store.clone(), cx)),
            threads: cx.new(|cx| threads::Threads::new(store.clone(), cx)),
            talk: cx.new(|cx| thread::Conversation::new(store.clone(), cx)),
            _subs: vec![
                cx.subscribe(&store, |_, _, t: &Told, cx| if t.has(Told::SHAPE) { cx.notify() }),
                cx.observe(&nav, |_, nav, cx| { let on = nav.read(cx).tab == "inbox"; cx.defer(move |cx| store::on_show(on, cx)); }),
            ],
            active: None,
            store,
        }
    }

    /// The area's logic moved (lib.rs): a lock may have gone from over the page.
    pub fn pump(&mut self, cx: &mut Context<Self>) { cx.defer(store::look); }
}

impl Render for InboxPage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("inbox");
        // (Made without a window: it is first known here.)
        if self.active.is_none() {
            self.active = Some(cx.observe_window_activation(window, |_, window, cx| { let on = window.is_window_active(); cx.defer(move |cx| store::on_active(on, cx)); }));
            let on = window.is_window_active();
            cx.defer(move |cx| store::on_active(on, cx));
        }
        let s = self.store.read(cx);
        let full = || StyleRefinement::default().size_full();
        let (threads, talk) = (AnyView::from(self.threads.clone()), AnyView::from(self.talk.clone()));
        // The web's list is min(400, 42 %) wide here (inbox.css .ibx-cols).
        let mut cols = w::cols("inbox-cols", s.talk.is_some(), &ScrollHandle::new(), move |_, _, _| threads.cached(full()), move |_, _, _| talk.cached(full()))
            .list_up_to(T::INBOX_LIST_W, T::INBOX_LIST_SHARE).bar(AnyView::from(self.bar.clone()).cached(StyleRefinement::default().w_full().h(T::H_ROW))).list_scrolls();
        if let Some(h) = s.keys.get(&s.last) { cols = cols.back_to(h); }
        div().relative().flex().flex_col().size_full().bg(T::bg0())
            // How wide it stands, told once it is laid out.
            .child(canvas(|b, _, cx| { let beside = w::cols_beside(b.size.width); cx.defer(move |cx| store::on_shape(beside, cx)); }, |_, _, _, _| {}).absolute().size_full())
            .child(cols)
    }
}
