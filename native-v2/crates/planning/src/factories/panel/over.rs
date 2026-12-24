//! A person's transcript over the panel (the web's `overChat`): a bar with
//! the way back ("Tree", "Canvas"), whose it is and Open in Crundi, then the
//! chat's own header, its secret requests and its conversation, live. Esc
//! goes back too.

use super::{close_over, open_chat, sizes as z, Bench};
use crate::factories::cp_head::ChatHead;
use crundi_chat::{pane::ChatPane, store::ChatStore};
use crundi_core::live::Event;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;

/// The transcripts on show, each fed with its chat's messages.
#[derive(Default)]
struct Open(Vec<(String, WeakEntity<ChatStore>)>);
impl Global for Open {}

pub(super) struct Over {
    bench: Entity<Bench>,
    pub(super) chat: String,
    name: String,
    back: &'static str,
    pane: ChatPane,
    head: Entity<ChatHead>,
    focus: FocusHandle,
    /// Its own hold on the chat's stream: gone with it, unless another place holds one.
    _held: crundi_core::live::Held,
}

impl Over {
    pub(super) fn new(bench: &Entity<Bench>, chat: &str, name: &str, back: &'static str, window: &mut Window, cx: &mut App) -> Entity<Over> {
        let project = bench.read(cx).project.clone();
        let store = cx.new(|cx| ChatStore::new(chat, cx));
        let pane = ChatPane::plain(store.clone(), window, cx);
        let head = cx.new(|cx| ChatHead::new(store.clone(), chat, "panel-over-back", &project, window, cx));
        // ("Show the plan" of its menu opens this transcript's.)
        let log = pane.log.downgrade();
        head.update(cx, |h, _| h.plan_log = Some(log));
        let open = cx.default_global::<Open>();
        open.0.retain(|(_, s)| s.upgrade().is_some());
        open.0.push((chat.into(), store.downgrade()));
        // The server says the conversation again at a first hold; held already, it is asked for.
        let held = crundi_shell::subscribe(cx, chat);
        if !held.first() { crundi_shell::resubscribe(cx, chat); }
        let bench = bench.clone();
        let v = cx.new(|cx| Over { bench, chat: chat.into(), name: name.into(), back, pane, head, focus: cx.focus_handle(), _held: held });
        let f = v.read(cx).focus.clone();
        window.focus(&f, cx);
        v
    }
    fn back(&self, cx: &mut Context<Self>) { let b = self.bench.clone(); cx.defer(move |cx| close_over(&b, cx)); }
}

/// The frame's messages for the transcripts on show, one update each.
pub(super) fn heard(batch: &[Event], cx: &mut App) {
    let open: Vec<_> = match cx.try_global::<Open>() { Some(o) => o.0.iter().filter_map(|(id, s)| Some((id.clone(), s.upgrade()?))).collect(), None => return };
    for (id, store) in open {
        let of = |m: &Value| m.get("id").and_then(|i| i.as_str()).or_else(|| m.pointer("/session/id").and_then(|i| i.as_str())) == Some(id.as_str());
        let msgs: Vec<Value> = batch.iter().filter_map(|e| match e { Event::Chat(m) if of(m) => Some(m.clone()), _ => None }).collect();
        if !msgs.is_empty() { store.update(cx, |s, cx| s.apply_batch(&msgs, cx)); }
    }
}

impl Render for Over {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let asks = self.head.read(cx).asks.clone();
        let chat = self.chat.clone();
        div().id("fac-over").track_focus(&self.focus).absolute().inset_0().occlude().flex().flex_col().bg(T::bg1())
            .on_key_down(cx.listener(|o, e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" { cx.stop_propagation(); o.back(cx); }))
            .child(div().flex_none().w_full().h(z::BAR_H).flex().items_center().gap(T::S_2).px(T::S_1).border_b_1().border_color(T::line())
                .child(w::small_button("fo-back", self.back, Some(IconName::ChevronLeft), w::Kind::Ghost).on_click(cx.listener(|o, _, _, cx| o.back(cx))))
                .child(div().flex_1().min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).child(self.name.clone()))
                .child(w::icon_button("fo-open", IconName::ExternalLink, "Open in Crundi").on_click(cx.listener(move |o, _, _, cx| { let c = chat.clone(); o.back(cx); cx.defer(move |cx| open_chat(&c, cx)); }))))
            .child(div().w_full().flex_none().child(asks))
            .child(div().flex().flex_col().flex_1().min_h_0().w_full().child(self.pane.body(cx)))
    }
}
