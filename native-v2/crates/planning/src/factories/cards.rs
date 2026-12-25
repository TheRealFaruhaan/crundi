//! The factory's cards (10.3; the web's app/vendor/crundi-factory-cards.js):
//! what a run waits on the person for, each with the buttons that answer it.
//!
//! - a permission: who asks, in which department, the command and why; Allow
//!   once, Allow for this run (not for a secret, nor where the request cannot
//!   become a rule) and Deny;
//! - an Ask me: the question with its numbered replies, a note under one of
//!   them, Something else and Skip where the run takes them;
//! - one line with one action: a secret's PIN, a limit, a crash, the finished
//!   run, a PC away.
//!
//! `Cards::new(run, cx)` draws them all, 8 apart (the Director's chat's band:
//! its place comes later); `Cards::one(run, key, cx)` draws one item's (the
//! panel opens it under its row). The answers and what became of them are the
//! run's (`run_store::answer`): the pressed button echoes and the others are
//! dead; a refusal brings the card back with the server's words; answered
//! elsewhere, the card goes with the run's next answer. What the person was
//! writing stays over every update, for as long as the question stands.

use super::panel::fit::{self, Fit, Fits};
use super::run_store::{self, Answer, Run, Said};
use crundi_core::flow::live::{self, WaitItem};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::button::Button;
use std::collections::HashMap;

/// One card of a run, by its key (core's `flow::live::card_of`: an ask's
/// token, else the waiting item's id).
#[derive(Clone, PartialEq, Eq, Debug)]
pub(crate) struct Card(pub String);

/// What the person is writing on a question.
struct Writing { note: Entity<w::InputState>, note_for: String, other: Entity<w::InputState>, _subs: [Subscription; 2] }

/// Which of a run's cards.
#[derive(Clone, PartialEq, Debug)]
enum Which {
    /// All of them, but what its Director's chat asks itself.
    All,
    /// One item's.
    One(String),
    /// What is asked of the person: permissions, questions, secrets, a PC away (Detail has the rest itself).
    Asked,
}

/// It asks something of the person: not a limit, a crash or the finished run, which Detail has blocks of its own for.
pub(super) fn asks(w: &WaitItem) -> bool { !matches!(w.kind.as_str(), "cap" | "crash" | "finish") }

/// A run's cards.
pub(super) struct Cards {
    run: Entity<Run>,
    only: Which,
    writing: HashMap<String, Writing>,
    focus: FocusHandle,
    /// The card asked for: the keys go to it, and it is scrolled to.
    aim: Option<(String, ScrollAnchor)>,
    /// The items last drawn: the waiting part also holds the band's line, whose clock moves every second.
    shown: Vec<WaitItem>,
    /// Its height, so that where it stands it is placed cached (`fit::place`): a frame drawn for
    /// something beside it (a clock) does not draw it again.
    fit: Fit,
    _subs: [Subscription; 2],
}

impl Cards {
    /// All of a run's cards, but what its Director's chat asks itself.
    pub(super) fn new(run: &Entity<Run>, cx: &mut App) -> Entity<Cards> { Self::make(run, Which::All, cx) }
    pub(super) fn asked(run: &Entity<Run>, cx: &mut App) -> Entity<Cards> { Self::make(run, Which::Asked, cx) }
    /// One item's card (`WaitItem::key`).
    pub(super) fn one(run: &Entity<Run>, key: &str, cx: &mut App) -> Entity<Cards> { Self::make(run, Which::One(key.into()), cx) }

    fn make(run: &Entity<Run>, only: Which, cx: &mut App) -> Entity<Cards> {
        let (run, parts) = (run.clone(), run.read(cx).parts.clone());
        cx.new(|cx| Cards { run, only, writing: HashMap::new(), focus: cx.focus_handle(), aim: None, shown: vec![], fit: Fit::default(), _subs: [cx.observe(&parts.waiting, |c: &mut Cards, _, cx| c.moved(cx)), cx.observe(&parts.said, |c: &mut Cards, _, cx| c.changed(cx))] })
    }

    /// The keys go to it (its first button is a Tab away).
    pub(super) fn take_keys(&self, window: &mut Window, cx: &mut App) { window.focus(&self.focus, cx); }

    /// The keys go to one card of them (`key`; "" the first), and `scroll` to where it is.
    pub(super) fn show(&mut self, key: &str, scroll: &ScrollHandle, window: &mut Window, cx: &mut Context<Self>) {
        let keys: Vec<String> = self.items(cx).iter().map(|w| w.key()).collect();
        let Some(k) = keys.iter().find(|k| *k == key).or(keys.first()) else { return };
        let anchor = ScrollAnchor::for_handle(scroll.clone());
        anchor.scroll_to(window, cx);
        self.aim = Some((k.clone(), anchor));
        self.take_keys(window, cx);
        self.changed(cx);
    }

    fn items(&self, cx: &App) -> Vec<WaitItem> {
        let waiting = self.run.read(cx).parts.waiting.clone();
        let all = waiting.read(cx).get();
        match &self.only {
            Which::One(k) => all.items.iter().filter(|w| w.key() == *k).cloned().collect(),
            Which::All => live::band_items(&all.items).into_iter().cloned().collect(),
            Which::Asked => all.items.iter().filter(|w| asks(w)).cloned().collect(),
        }
    }

    /// What it shows changed: measured again where it is placed.
    fn changed(&mut self, cx: &mut Context<Self>) { self.fit.changed(); cx.notify(); }

    /// What is not asked any more takes what was written with it.
    fn moved(&mut self, cx: &mut Context<Self>) {
        let items = self.items(cx);
        if items == self.shown { return; }
        let keys: Vec<String> = items.iter().map(|w| w.key()).collect();
        self.writing.retain(|k, _| keys.contains(k));
        self.shown = items;
        self.changed(cx);
    }

    fn answer(&mut self, item: &WaitItem, a: Answer, window: &mut Window, cx: &mut Context<Self>) { let (run, item) = (self.run.clone(), item.clone()); window.defer(cx, move |window, cx| answer(&run, &item, a, window, cx)); }

    /// The boxes of a question, made when it is drawn first.
    fn boxes(&mut self, item: &WaitItem, window: &mut Window, cx: &mut Context<Self>) {
        let key = item.key();
        if self.writing.contains_key(&key) { return; }
        let make = |words: &'static str, window: &mut Window, cx: &mut Context<Self>| cx.new(|cx| w::InputState::new(window, cx).placeholder(words));
        let (note, other) = (make("Note for the team about this choice", window, cx), make("Something else", window, cx));
        let on = |other: bool, key: String| move |c: &mut Cards, _: &Entity<w::InputState>, e: &w::InputEvent, window: &mut Window, cx: &mut Context<Cards>| match e {
            w::InputEvent::PressEnter { .. } => c.enter(&key, other, window, cx),
            // (Send is there while something is written.)
            w::InputEvent::Change if other => c.changed(cx),
            _ => {}
        };
        let subs = [cx.subscribe_in(&note, window, on(false, key.clone())), cx.subscribe_in(&other, window, on(true, key.clone()))];
        self.writing.insert(key, Writing { note, note_for: String::new(), other, _subs: subs });
    }

    fn enter(&mut self, key: &str, other: bool, window: &mut Window, cx: &mut Context<Self>) {
        let Some(item) = self.items(cx).into_iter().find(|w| w.key() == key) else { return };
        if other { self.send_other(&item, window, cx) } else if let Some(id) = self.writing.get(key).map(|x| x.note_for.clone()).filter(|x| !x.is_empty()) { self.reply(&item, &id, window, cx) }
    }

    fn send_other(&mut self, item: &WaitItem, window: &mut Window, cx: &mut Context<Self>) {
        let t = self.writing.get(&item.key()).map(|x| x.other.read(cx).value().trim().to_string()).unwrap_or_default();
        if !t.is_empty() { self.answer(item, Answer::Other(t), window, cx); }
    }

    /// A choice pressed. With a note open under another one, the note moves
    /// to this one: what was written is not sent with the wrong choice, nor lost.
    pub(super) fn reply(&mut self, item: &WaitItem, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let mut note = String::new();
        if let Some(x) = self.writing.get_mut(&item.key()).filter(|x| !x.note_for.is_empty()) {
            if x.note_for != id { x.note_for = id.into(); return self.changed(cx); }
            note = x.note.read(cx).value().to_string();
        }
        self.answer(item, Answer::Reply { id: id.into(), note }, window, cx);
    }

    /// Open the note under a choice, or take it away ("").
    fn note(&mut self, key: &str, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(x) = self.writing.get_mut(key) else { return };
        x.note_for = id.into();
        let box_ = x.note.clone();
        box_.update(cx, |s, cx| if id.is_empty() { s.set_value("", window, cx) } else { s.focus(window, cx) });
        self.changed(cx);
    }

    #[cfg(test)]
    pub(super) fn write(&mut self, key: &str, note_for: &str, note: &str, other: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(x) = self.writing.get_mut(key) else { return };
        x.note_for = note_for.into();
        x.note.update(cx, |s, cx| s.set_value(note.to_string(), window, cx));
        x.other.update(cx, |s, cx| s.set_value(other.to_string(), window, cx));
        self.changed(cx);
    }
    #[cfg(test)]
    pub(super) fn written(&self, key: &str, cx: &App) -> (String, String, String) { self.writing.get(key).map(|x| (x.note_for.clone(), x.note.read(cx).value().to_string(), x.other.read(cx).value().to_string())).unwrap_or_default() }
}

/// Answer a waiting item, wherever its button stands (a card, a row, the
/// chat's band): Move asks first, Unlock and Open the result go to the
/// Director's chat (the PIN and the finish card are there), the rest goes to
/// the server.
pub(super) fn answer(run: &Entity<Run>, item: &WaitItem, a: Answer, window: &mut Window, cx: &mut App) {
    match &a {
        Answer::Act(k) if k == "move" => { let (r2, item, pc) = (run.clone(), item.clone(), item.worker_id.clone()); super::panel::ask_move(run, &pc, window, cx, move |_, cx| run_store::answer(&r2, &item, a.clone(), cx)); }
        Answer::Act(k) if !matches!(k.as_str(), "carry-on" | "recover") => { let chat = run.read(cx).parts.ctl.read(cx).get().director.clone(); super::panel::open_chat(&chat, cx); }
        _ => run_store::answer(run, item, a, cx),
    }
}

impl Fits for Cards { fn fit(&mut self) -> &mut Fit { &mut self.fit } }

impl Render for Cards {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factory-cards");
        let items = self.items(cx);
        let aim = self.aim.clone().filter(|(k, _)| items.iter().any(|w| w.key() == *k));
        let mut d = div().id("factory-cards").when(aim.is_none(), |d| d.track_focus(&self.focus)).w_full().min_w_0().flex().flex_col().gap(T::S_2);
        for item in &items {
            let said = run_store::said(&self.run, &item.key(), cx);
            let key = SharedString::from(item.key());
            let aimed = aim.as_ref().filter(|(k, _)| *k == item.key()).map(|(_, a)| a.clone());
            let card = match item.kind.as_str() { "permission" => self.permission(item, &said, cx), "ask" => { self.boxes(item, window, cx); self.ask(item, &said, cx) } _ => self.line(item, &said, cx) };
            d = d.child(div().id(key).w_full().min_w_0().when(aimed.is_some(), |d| d.track_focus(&self.focus)).anchor_scroll(aimed).when(said == Some(Said::Done), |d| d.opacity(ANSWERED)).child(card));
        }
        fit::frame(d, cx)
    }
}

/// An answer the server took: the card stands still so until the run's next answer (.is-answered).
const ANSWERED: f32 = 0.55;
/// The keycap of a reply, and a reply's least height (.cc-q__key, .cc-q__pick).
const KEYCAP: Pixels = T::S_8;
const REPLY_H: Pixels = px(56.);
/// Under a reply, past its keycap and its gap (.cc-q__note).
const NOTE_IN: Pixels = px(44.);
/// The question's words (.cc-q__title, __label, __desc).
const TX_QUESTION: Pixels = px(20.);
const TX_REPLY: Pixels = px(16.);

/// A button of a card: it echoes when it was the one pressed, and is dead while another's answer is out.
fn button(key: &str, label: SharedString, kind: w::Kind, bad: bool, said: &Option<Said>) -> Button {
    let id = SharedString::from(format!("fc-{key}"));
    match said {
        Some(Said::Busy(k)) if k == key => w::busy(id, live::busy(key), kind, w::Ctl::Small),
        _ => w::disabled(w::small_button(id, label, None, kind).when(bad, |b| b.text_color(T::bad())), matches!(said, Some(Said::Busy(_) | Said::Done))),
    }
}

/// The card's box: `.ds-card`, its edge as given.
fn frame(edge: Hsla) -> Div { div().w_full().min_w_0().flex().flex_col().p(T::S_3).rounded(T::R_CARD).border_1().border_color(edge).bg(T::bg2()).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1()) }

impl Cards {
    /// Why the server did not take it, under the card's buttons.
    fn refusal(&self, item: &WaitItem, said: &Option<Said>) -> Option<Div> {
        let Some(Said::Refused(why)) = said else { return None };
        let (run, key) = (self.run.clone(), item.key());
        Some(div().mt(T::S_2).child(w::notice("fc-alert", w::Tone::Bad, why.clone()).close(move |_, cx| run_store::say(&run, &key, None, cx))))
    }

    fn permission(&mut self, item: &WaitItem, said: &Option<Said>, cx: &mut Context<Self>) -> AnyElement {
        let why = live::perm_why(item);
        let mut acts = div().flex().flex_wrap().items_center().gap(T::S_2).mt(T::S_3);
        let mut all = vec![(Answer::Allow { run: false }, "Allow once", w::Kind::Default)];
        if !item.secret && item.can_rule != Some(false) { all.push((Answer::Allow { run: true }, "Allow for this run", w::Kind::Ghost)); }
        all.push((Answer::Deny, "Deny", w::Kind::Ghost));
        for (a, label, kind) in all {
            let item = item.clone();
            acts = acts.child(button(&a.key(), label.into(), kind, a == Answer::Deny, said).on_click(cx.listener(move |c, _, window, cx| c.answer(&item, a.clone(), window, cx))));
        }
        let head = live::perm_head(item);
        frame(T::line_2()).id("fc-perm").role(Role::Group).aria_label(head.clone())
            .child(div().flex().items_start().gap(T::S_2).min_w_0()
                .child(div().flex_none().mt(ICON_DOWN).text_color(T::warn()).child(w::ico(Ico::Shield, T::IC)))
                .child(div().flex_1().min_w_0().font_weight(T::W_500).child(head)))
            .map(|d| if !item.mono.is_empty() {
                d.child(div().mt(T::S_2).w_full().min_w_0().py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line()).bg(T::bg0()).font_family(T::MONO_DS).text_size(T::TX_META).child(item.mono.clone()))
            } else { d.when(!item.title.is_empty(), |d| d.child(div().mt(T::S_1).text_size(T::TX_DESC).child(item.title.clone()))) })
            .when(!why.is_empty(), |d| d.child(div().mt(T::S_2).text_size(T::TX_META).text_color(T::t2()).child(why)))
            .child(acts).children(self.refusal(item, said)).into_any_element()
    }

    fn ask(&mut self, item: &WaitItem, said: &Option<Said>, cx: &mut Context<Self>) -> AnyElement {
        let key = item.key();
        let Some((note, note_for, other)) = self.writing.get(&key).map(|x| (x.note.clone(), x.note_for.clone(), x.other.clone())) else { return div().into_any_element() };
        let out = matches!(said, Some(Said::Busy(_) | Said::Done));
        let q = if item.prompt.is_empty() { item.title.clone() } else { item.prompt.clone() };
        let mut d = frame(T::line()).id("fc-ask").role(Role::Group).aria_label(q.clone())
            .child(div().flex().items_center().gap(T::S_2).mb(T::S_2).min_h(T::S_5).text_size(T::TX_META).text_color(T::t3()).child(div().flex_none().child(w::ico(Ico::Ask, T::IC_CHEV))).child(div().min_w_0().truncate().child(live::ask_head(item))))
            .child(div().mb(T::S_3).text_size(TX_QUESTION).font_weight(T::W_600).line_height(relative(1.3)).child(q));
        for (i, r) in item.replies.iter().enumerate() {
            let on = note_for == r.id;
            let busy = *said == Some(Said::Busy(format!("reply:{}", r.id)));
            let (pick, id) = (item.clone(), r.id.clone());
            let (k2, id2) = (key.clone(), r.id.clone());
            let cap = div().flex_none().flex().items_center().justify_center().size(KEYCAP).rounded(T::R_CTL).border_1().border_color(if on { T::accent() } else { transparent_black() }).bg(T::bg3())
                .text_color(if on { T::accent() } else { T::t2() }).font_family(T::MONO_DS).text_size(T::TX_TITLE).font_weight(T::W_500)
                .map(|d| if busy { d.child(w::spinner(T::SPIN)) } else if on { d.child(w::icon(IconName::Check, T::IC)) } else { d.when(i < 9, |d| d.child((i + 1).to_string())) });
            let row = div().id(("fc-reply", i)).role(Role::Button).aria_label(r.label.clone()).flex_1().min_w_0().flex().items_center().gap(T::S_3).min_h(REPLY_H).py(T::S_2).rounded(T::R_CTL).relative()
                .child(w::find::mark(r.label.clone())).child(cap)
                .child(div().flex_1().min_w_0().flex().flex_col()
                    .child(div().text_size(TX_REPLY).font_weight(T::W_500).line_height(relative(1.4)).child(if busy { live::busy("").to_string() } else { r.label.clone() }))
                    .when(!r.hint.is_empty(), |d| d.child(div().text_size(T::TX_TITLE).line_height(relative(1.45)).text_color(T::t2()).child(r.hint.clone()))))
                .when(!out, |d| d.cursor_pointer().tab_index(0).focus_visible(|s| s.bg(T::bg2()).shadow(w::looks::ring(T::bg2())))
                    .on_click(cx.listener(move |c, _, window, cx| c.reply(&pick, &id, window, cx))));
            d = d.child(div().w_full().min_w_0().flex().flex_col().when(i > 0, |d| d.border_t_1().border_color(T::line()))
                .child(div().w_full().min_w_0().flex().items_center().gap(T::S_1).child(row)
                    .child(w::disabled(w::icon_toggle(("fc-note", i), IconName::Pencil, "Add a note to this choice", on), out).on_click(cx.listener(move |c, _, window, cx| c.note(&k2, &id2, window, cx)))))
                .when(on, |d| { let k = key.clone(); d.child(div().flex().items_center().gap(T::S_2).ml(NOTE_IN).mb(T::S_2)
                    .child(div().flex_1().min_w_0().child(w::field(&note)))
                    .child(w::row_icon_button("fc-note-x", IconName::X, "Remove the note").on_click(cx.listener(move |c, _, window, cx| c.note(&k, "", window, cx))))) }));
        }
        if item.other || item.skip {
            let empty = other.read(cx).value().trim().is_empty();
            let (skip, send) = (item.clone(), item.clone());
            d = d.child(div().w_full().min_w_0().flex().flex_wrap().items_center().gap(T::S_3).min_h(REPLY_H).when(!item.replies.is_empty(), |d| d.border_t_1().border_color(T::line()))
                .when(item.other, |d| d.child(div().flex_none().flex().items_center().justify_center().size(KEYCAP).rounded(T::R_CTL).bg(T::bg3()).text_color(T::t2()).child(w::icon(IconName::Pencil, T::IC)))
                    .child(div().flex_1().min_w(NOTE_IN * 3.).child(w::field(&other))))
                .child(div().ml_auto().flex().items_center().gap(T::S_2)
                    .when(item.skip, |d| d.child(button("skip", "Skip".into(), w::Kind::Ghost, false, said).on_click(cx.listener(move |c, _, window, cx| c.answer(&skip, Answer::Skip, window, cx)))))
                    .when(item.other && !empty, |d| d.child(button("other", "Send".into(), w::Kind::Primary, false, said).on_click(cx.listener(move |c, _, window, cx| c.send_other(&send, window, cx)))))));
        }
        d.children(self.refusal(item, said)).into_any_element()
    }

    /// A secret's PIN, a limit, a crash, the finished run, a PC away.
    fn line(&mut self, item: &WaitItem, said: &Option<Said>, cx: &mut Context<Self>) -> AnyElement {
        let a = live::line_act(item);
        let (tone, icon) = match item.kind.as_str() { "finish" => (w::Tone::Info, Ico::Flag), "secret" => (w::Tone::Warn, Ico::Key), "cap" | "pc-away" => (w::Tone::Warn, Ico::AlertTriangle), _ => (w::Tone::Bad, Ico::AlertTriangle) };
        let busy = matches!(said, Some(Said::Busy(_)));
        let (me, item2, act) = (cx.entity().downgrade(), item.clone(), a.action.clone());
        let words = if item.sub.is_empty() { item.title.clone() } else { format!("{} {}", live::sentence(&item.title), item.sub) };
        let n = w::notice("fc-line", tone, words).icon(icon).busy(busy);
        let n = if *said == Some(Said::Done) { n } else { n.action(if busy { live::busy(&a.action).to_string() } else { a.label }, None, move |window, cx| { let _ = me.update(cx, |c, cx| c.answer(&item2, Answer::Act(act.clone()), window, cx)); }) };
        div().w_full().min_w_0().child(n).children(self.refusal(item, said)).into_any_element()
    }
}

/// The shield beside the first line of the head (.fac-perm__ic).
const ICON_DOWN: Pixels = px(3.);
