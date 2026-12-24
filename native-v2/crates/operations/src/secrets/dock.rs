//! What waits for a yes, over every other tab: the cards at the bottom right
//! (`drawDock`, secrets.css `.sec-dock`). A layer over the whole window that
//! draws nothing, and takes no pointer, while nothing waits.

use super::{request::Cards, sizes, store::{self, Store}};
use crundi_theme::T;
use gpui::*;

pub struct Dock { store: Entity<Store>, cards: Entity<Cards>, scroll: ScrollHandle, _subs: Vec<Subscription> }

impl Dock {
    pub fn new(cards: Entity<Cards>, cx: &mut Context<Self>) -> Self {
        let store = store::ent(cx);
        let mut was = false;
        // (It hears of the tab, too: that one has the cards itself.)
        let on = cx.observe(&store, move |_, s, cx| { let on = up(s.read(cx)); if on != was { was = on; cx.notify(); } });
        Dock { _subs: vec![on, cx.observe(&cards, |_, _, cx| cx.notify())], store, cards, scroll: ScrollHandle::new() }
    }
}

pub fn up(s: &Store) -> bool { !s.shown && !s.requests.is_empty() }

impl Render for Dock {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("vault-dock");
        if !up(self.store.read(cx)) { return div(); }
        let cards = self.cards.update(cx, |c, cx| c.sync(window, cx));
        let tall = window.viewport_size().height - sizes::DOCK_CLEAR;
        let list = div().id("vault-dock-list").size_full().min_h_0().max_h(tall).overflow_y_scroll().track_scroll(&self.scroll).flex().flex_col().gap(T::S_2)
            .children(cards.into_iter().map(|c| div().flex_none().w_full().rounded(T::R_CARD).border_1().border_color(T::line_2()).bg(T::bg2()).child(c)));
        div().absolute().size_full().child(div().id("vault-dock").absolute().right(T::S_4).bottom(T::S_4).w(sizes::DOCK_W).max_w(window.viewport_size().width - T::S_4 * 2.).max_h(tall).flex().flex_col()
            .rounded(T::R_CARD).shadow(T::shadow_float()).occlude().role(Role::Region).aria_label("Secrets Claude asks for").child(list))
    }
}
