//! What waits for the person, over the limits: a crash with a note for the
//! team, a limit it reached, what is asked (the factory's own cards), a Wait
//! that can be ended.

use super::{sizes as z, Needs};
use crate::factories::{cards::Cards, run::{bar::to_page, page::Page}, run_store, run_tree, store::Part};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::json;

pub struct NeedsView { page: Entity<Page>, run: Entity<run_store::Run>, part: Entity<Part<Needs>>, cards: Entity<Cards>, note: Entity<w::TextareaState>, _subs: [Subscription; 3] }

impl NeedsView {
    pub fn new(page: &Entity<Page>, part: &Entity<Part<Needs>>, window: &mut Window, cx: &mut App) -> Entity<NeedsView> {
        let (page, part) = (page.clone(), part.clone());
        let run = page.read(cx).run.clone();
        let (cards, p) = (Cards::asked(&run, cx), run.read(cx).parts.clone());
        cx.new(|cx| NeedsView {
            _subs: [cx.observe(&part, |_, _, cx| cx.notify()), cx.observe(&p.extra, |v: &mut NeedsView, _, cx| if v.part.read(cx).get().waits { cx.notify(); }), cx.observe(&p.said, |v: &mut NeedsView, _, cx| if v.part.read(cx).get().waits { cx.notify(); })],
            note: cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(2, 8).placeholder("Anything the team should know (optional)")), page, run, part, cards,
        })
    }
    pub fn put(&mut self, note: &str, window: &mut Window, cx: &mut Context<Self>) { let t = note.to_string(); self.note.update(cx, |n, cx| n.set_value(t, window, cx)); }
    pub fn recover(&mut self, cx: &mut Context<Self>) {
        let (page, note) = (self.page.clone(), self.note.read(cx).value().to_string());
        cx.defer(move |cx| page.update(cx, |p, cx| p.act("ctl:recover", json!({ "action": "recover", "note": note }), cx)));
    }
}

impl Render for NeedsView {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("fx-run-needs");
        let d = self.part.read(cx).get();
        let waits = run_store::Run::waits(&self.run, cx);
        div().w_full().min_w_0().flex().flex_col().gap(T::S_4)
            .children(d.crash.as_ref().map(|why| {
                let busy = d.busy.as_deref() == Some("recover");
                let words = if why.is_empty() { "It stopped".to_string() } else { format!("It stopped: {why}") };
                div().id("run-crash").role(Role::Group).aria_label(words.clone()).w_full().min_w_0().flex().flex_col().gap(T::S_2).p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line_2()).bg(T::bg2()).text_size(T::TX).line_height(relative(T::LH))
                    .child(div().flex().items_start().gap(z::HEAD_GAP).child(div().flex_none().pt(z::ICON_DOWN).text_color(T::bad()).child(w::ico(Ico::AlertCircle, T::IC))).child(div().flex_1().min_w_0().font_weight(T::W_500).child(words)))
                    .child(w::textarea(&self.note).aria_label("A note for the team"))
                    .child(div().flex().child(if busy { w::busy("run-recover", "Recovering", w::Kind::Primary, w::Ctl::Small) } else { w::disabled(w::small_button("run-recover", "Recover", Some(IconName::RotateCcw), w::Kind::Primary), d.busy.is_some()).on_click(cx.listener(|v, _, _, cx| v.recover(cx))) }))
            }))
            .children(d.cap.as_ref().map(|words| w::notice("run-cap", w::Tone::Warn, words.clone()).busy(d.busy.is_some()).action("Let it carry on", None, to_page(|p, cx| p.act("ctl:resume", json!({ "action": "resume" }), cx)))))
            .when(d.asked, |x| x.child(self.cards.clone()))
            .children(waits.iter().enumerate().map(|(i, x)| run_tree::wait_card(&self.run, i, x, cx)))
    }
}
