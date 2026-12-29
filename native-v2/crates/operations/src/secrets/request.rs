//! What Claude asks of a secret (`CrundiChatSecrets.requests`): a card for
//! each request, in the tab and over every other one. One card at a time has
//! the field its lock is typed in: the first by itself, or the one whose Allow
//! was pressed. Each card is its own view: a letter typed draws it alone.

use super::{form::keep, lock, rules::Lock, sizes, store::{self, Store}};
use crate::services::kit;
use crundi_core::sreq::{self, Req};
use crundi_shell::caps;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};

/// Every request's card, and which of them has the field.
pub struct Cards { store: Entity<Store>, cards: Vec<Entity<Card>>, armed: String, _subs: Vec<Subscription> }

pub struct Card {
    r: Req,
    cards: WeakEntity<Cards>,
    /// Which chat or project asks, in words.
    who: String,
    /// "Allow for this chat" may be offered.
    can: bool,
    /// The lock's field, while this card is the one that has it.
    field: Option<(Entity<w::InputState>, Subscription)>,
    command: Option<Entity<w::LogView>>,
    /// For this chat too, and for how long (its place in `ALLOW_FOR`).
    allow: (bool, usize),
    err: SharedString,
    busy: bool,
}

/// Who asks: the chat's name, and the project's.
fn who(r: &Req, terminals: &[Value], projects: &[crundi_shell::projects::Project]) -> String {
    let t = terminals.iter().find(|t| !r.session.is_empty() && kit::s(t, "id") == r.session);
    let chat = t.map(|t| { let long = kit::s(t, "longTitle"); if long.is_empty() { kit::s(t, "title") } else { long } }).unwrap_or_default();
    let project = projects.iter().find(|p| p.alias.eq_ignore_ascii_case(&r.project)).map(|p| p.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| r.project.clone());
    [chat, project].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(", ")
}

impl Cards {
    pub fn new(cx: &mut Context<Self>) -> Self {
        let (store, projects, caps) = (store::ent(cx), crundi_shell::stores(cx).projects, caps::entity(cx));
        let _subs = vec![cx.observe(&store, |me: &mut Self, s, cx| {
            if me.same(&s.read(cx).requests, cx) { return; }
            // One that is answered goes at once, with what was typed on it; a new one is made as it is drawn.
            let list = s.read(cx).requests.clone();
            me.cards.retain(|c| list.contains(&c.read(cx).r));
            cx.notify();
        }), cx.observe(&projects, |me, _, cx| me.told(cx)), cx.observe(&caps, |me, _, cx| me.told(cx))];
        Cards { store, cards: vec![], armed: String::new(), _subs }
    }
    fn same(&self, list: &[Req], cx: &App) -> bool { self.cards.len() == list.len() && self.cards.iter().zip(list).all(|(c, r)| c.read(cx).r == *r) }

    /// Who asks can become known later, and whether it may be allowed for the chat.
    fn told(&mut self, cx: &mut Context<Self>) {
        let (projects, pre) = (crundi_shell::stores(cx).projects, caps::has(cx, "chat-secret-preauth") == Some(true));
        for c in &self.cards {
            let (name, can) = {
                let (p, r) = (projects.read(cx), &c.read(cx).r);
                let theirs = p.terminals.iter().find(|t| kit::s(t, "id") == r.session).is_some_and(|t| kit::t(t, "collaborator"));
                (who(r, &p.terminals, &p.list), sreq::can_allow(r, pre, theirs))
            };
            c.update(cx, |c, cx| if c.who != name || c.can != can { (c.who, c.can) = (name, can); cx.notify(); });
        }
    }

    /// A card for each request, as they are now. Called as it is drawn: a field needs its window.
    pub fn sync(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Vec<Entity<Card>> {
        let list = self.store.read(cx).requests.clone();
        if !self.same(&list, cx) {
            let mut had = std::mem::take(&mut self.cards);
            let me = cx.weak_entity();
            self.cards = list.into_iter().map(|r| match had.iter().position(|c| c.read(cx).r == r) { Some(i) => had.remove(i), None => cx.new(|cx| Card::new(r, me.clone(), cx)) }).collect();
            self.told(cx);
        }
        if !self.cards.iter().any(|c| c.read(cx).r.id == self.armed) {
            let first = self.cards.first().map(|c| c.read(cx).r.id.clone()).unwrap_or_default();
            self.arm(&first, false, window, cx);
        }
        self.cards.clone()
    }

    /// `hand`: its Allow was pressed, so it has the keys.
    fn arm(&mut self, id: &str, hand: bool, window: &mut Window, cx: &mut Context<Self>) {
        self.armed = id.into();
        for c in self.cards.clone() { c.update(cx, |c, cx| c.arm(c.r.id == id, hand, window, cx)); }
    }
    fn named(&self, name: &str, cx: &App) -> Option<Entity<Card>> { self.cards.iter().find(|c| c.read(cx).r.name == name).cloned() }
    fn on(&self, cx: &App) -> Option<Entity<Card>> { self.cards.iter().find(|c| c.read(cx).r.id == self.armed).cloned() }

    // ─── For the driver ───

    pub fn props(&self, cx: &App) -> Value {
        json!(self.cards.iter().map(|c| { let c = c.read(cx); json!({ "id": c.r.id, "name": c.r.name, "run": c.r.run, "who": c.who, "reason": c.r.reason, "command": c.r.command, "lock": c.r.lock,
            "field": c.field.is_some(), "filled": c.field.as_ref().is_some_and(|f| !f.0.read(cx).value().is_empty()), "can": c.can, "allow": c.allow.0, "for": sreq::ALLOW_FOR[c.allow.1].0, "error": c.err.to_string(), "busy": c.busy }) }).collect::<Vec<_>>())
    }
    pub fn drive(e: &Entity<Self>, what: &str, a: &str, window: &mut Window, cx: &mut App) {
        e.update(cx, |c, cx| { c.sync(window, cx); });
        let card = if matches!(what, "approve" | "deny") { e.read(cx).named(a, cx) } else { e.read(cx).on(cx) };
        let Some(card) = card else { return };
        let a = a.to_string();
        card.update(cx, |c, cx| match what {
            "approve" => c.yes(window, cx),
            "deny" => c.no(cx),
            "ask-type" => if let Some((f, _)) = &c.field { f.update(cx, |f, cx| f.set_value(a, window, cx)) },
            "ask-allow" => { c.allow = (a != "off", sreq::ALLOW_FOR.iter().position(|x| x.0 == a).unwrap_or(c.allow.1)); cx.notify(); }
            _ => {}
        });
    }
}

impl Card {
    fn new(r: Req, cards: WeakEntity<Cards>, cx: &mut Context<Self>) -> Self {
        let text = r.command.clone();
        // Read from its first line, as the web's (a log follows its end; a command to allow is read from its top).
        let command = r.run.then(|| cx.new(|cx| { let mut l = w::LogView::output("The command", cx).with(&text); l.set_wrap(true, cx); l.set_follow(false, cx); l }));
        Card { r, cards, who: String::new(), can: false, field: None, command, allow: (false, 1), err: "".into(), busy: false }
    }
    fn lock(&self) -> Lock { Lock::of(&self.r.lock) }

    fn arm(&mut self, on: bool, hand: bool, window: &mut Window, cx: &mut Context<Self>) {
        if on == self.field.is_some() { return; }
        cx.notify();
        if !on { (self.field, self.err, self.allow) = (None, "".into(), (false, 1)); return; }
        let lock = self.lock();
        let e = cx.new(|cx| w::secret_state(w::InputState::new(window, cx).placeholder(if lock == Lock::Pin { "PIN" } else { "Passphrase" })));
        let sub = cx.subscribe_in(&e, window, move |c: &mut Card, e, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::PressEnter { .. } => c.yes(window, cx),
            w::InputEvent::Change => { keep(e, lock, window, cx); if !c.busy && !c.err.is_empty() { c.err = "".into(); } cx.notify(); }
            _ => {}
        });
        if hand { e.update(cx, |e, cx| e.focus(window, cx)); }
        self.field = Some((e, sub));
    }

    /// Allow: the field comes to this card, or what is in it goes to the server.
    fn yes(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy { return; }
        let Some((field, _)) = &self.field else {
            let (cards, id) = (self.cards.clone(), self.r.id.clone());
            return window.defer(cx, move |window, cx| { let _ = cards.update(cx, |c, cx| c.arm(&id, true, window, cx)); });
        };
        let typed = field.read(cx).value().to_string();
        if let Err(ask) = self.lock().check(&typed) { self.err = ask.into(); field.update(cx, |f, cx| f.focus(window, cx)); return cx.notify(); }
        let allow = (self.can && self.allow.0).then_some(sreq::ALLOW_FOR[self.allow.1].0);
        let body = sreq::approve_body(&self.r, &typed, allow);
        (self.busy, self.err) = (true, "".into());
        cx.notify();
        let (me, r, lock) = (cx.weak_entity(), self.r.clone(), self.lock());
        cx.defer(move |cx| store::post(cx, body, move |d, cx| {
            let old = r.upgrade || d.as_ref().is_ok_and(|d| kit::t(d, "needsUpgrade"));
            match sreq::answer(d.map(|v| (200, v)), allow.is_some()) {
                Ok(said) => { store::drop_request(&r.id, cx); kit::ok(cx, said); if old { lock::offer(&r.secret, &r.name, lock, &typed, cx); } store::load(cx); }
                // A wrong lock leaves the request waiting: the card says why, and what was typed is chosen.
                Err(why) => kit::with_window(cx, |window, cx| { let _ = me.update(cx, |c, cx| {
                    (c.busy, c.err) = (false, if why.is_empty() { "Wrong PIN".into() } else { why.into() });
                    if let Some((f, _)) = &c.field { f.update(cx, |f, cx| { f.focus(window, cx); f.select_all(window, cx); }); }
                    cx.notify();
                }); }),
            }
        }));
    }

    fn no(&mut self, cx: &mut Context<Self>) {
        if self.busy { return; }
        (self.busy, self.err) = (true, "".into());
        cx.notify();
        let (me, id) = (cx.weak_entity(), self.r.id.clone());
        cx.defer(move |cx| store::post(cx, json!({ "action": "deny", "reqId": id }), move |d, cx| match d {
            Ok(_) => { store::drop_request(&id, cx); kit::ok(cx, "Rejected"); store::load(cx); }
            Err(why) => { let _ = me.update(cx, |c, cx| { (c.busy, c.err) = (false, if why.is_empty() { "Could not reject it".into() } else { why.into() }); cx.notify(); }); }
        }));
    }

    fn allow_row(&self, cx: &mut Context<Self>) -> Div {
        let (on, at) = self.allow;
        let me = cx.weak_entity();
        div().flex().flex_wrap().items_center().gap(T::S_2)
            .child(div().flex_1().min_w_0().child(w::check("for-chat", "Allow for this chat", on, cx.listener(|c, on: &bool, _, cx| { c.allow.0 = *on; cx.notify(); }))))
            .child(div().flex_none().w(sizes::ALLOW_W).child(w::dropdown_of("for-how-long", sreq::ALLOW_FOR.iter().map(|x| x.1.into()).collect(), at, !on, true, move |i, _, cx| { let _ = me.update(cx, |c, cx| { c.allow.1 = i; cx.notify(); }); })))
            .when(on, |d| d.child(note("It may then run commands with this secret without asking. The value is never shown.", T::t2()).w_full()))
    }
}

fn note(t: impl Into<SharedString>, tone: Hsla) -> Div { div().min_w_0().text_size(T::TX_DESC).text_color(tone).child(t.into()) }

impl Render for Card {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("vault-ask");
        let (r, busy) = (&self.r, self.busy);
        let name: SharedString = r.name.clone().into();
        let does = if r.run { "Run a command with " } else { "Read " };
        let field = self.field.as_ref().map(|(e, _)| {
            let at = e.clone();
            // Esc takes the reason away and lets go of the field: the request stays.
            div().flex_1().min_w(sizes::FIELD_MIN_W).on_key_down(cx.listener(move |c, e: &KeyDownEvent, window, cx| if e.keystroke.key == "escape" && at.focus_handle(cx).is_focused(window) { cx.stop_propagation(); c.err = "".into(); window.blur(cx); cx.notify(); }))
                .child(w::invalid(w::secret_field(e), !self.err.is_empty()))
        });
        let yes = if busy { w::busy("yes", "Allow", w::Kind::Primary, w::Ctl::Normal) } else { w::primary("yes", "Allow").on_click(cx.listener(|c, _, window, cx| c.yes(window, cx))) };
        div().id(ElementId::Name(format!("vault-ask-{}", r.id).into())).w_full().min_w_0().flex().flex_col().gap(T::S_2).p(T::S_3).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
            .role(Role::Group).aria_label(format!("A secret Claude asks for: {name}"))
            .child(div().flex().items_start().gap(T::S_2).child(div().flex_none().mt(sizes::KEY_MT).text_color(T::warn()).child(w::ico(Ico::Key, T::IC)))
                .child(div().min_w_0().font_weight(T::W_500).child(w::find::mark(format!("{does}{name}")))
                    .child(StyledText::new(format!("{does}{name}")).with_highlights([(does.len()..does.len() + name.len(), HighlightStyle::default())]).with_font_family_overrides([(does.len()..does.len() + name.len(), SharedString::from(T::MONO_DS))]))))
            .when(!self.who.is_empty(), |d| d.child(note(self.who.clone(), T::t2())))
            .when(!r.reason.is_empty(), |d| d.child(div().min_w_0().child(r.reason.clone())))
            .children(self.command.as_ref().map(|c| w::output_box(c).no_copy().max_h(sizes::COMMAND_MAX_H)))
            .child(if r.run { note(format!("It has the value as ${}. Claude does not see it.", if r.env.is_empty() { "SECRET" } else { &r.env }), T::t2()) } else { note("Claude will be able to read this value.", T::warn()) })
            .when(self.can && self.field.is_some(), |d| d.child(self.allow_row(cx)))
            .child(div().flex().flex_wrap().items_center().justify_end().gap(T::S_2).children(field)
                .child(w::disabled(w::button("no", "Reject"), busy).on_click(cx.listener(|c, _, _, cx| c.no(cx)))).child(yes))
            .when(!self.err.is_empty(), |d| d.child(div().id("why").role(Role::Alert).aria_label(self.err.clone()).text_size(T::TX_META).text_color(T::bad()).child(self.err.clone())))
    }
}

#[cfg(test)]
mod overlap_tests {
    use super::{sizes, Card, Req};
    use crundi_testkit::overlap::{crossing, find, texts};
    use crundi_widgets as w;
    use gpui::{div, prelude::*, px, size, Context, Entity, IntoElement, Render, TestAppContext, WeakEntity, Window};

    struct Holder(Entity<Card>);
    impl Render for Holder {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().flex().flex_col().p(px(16.)).child(self.0.clone()).child(div().child("Under the card")) }
    }

    /// A command of 20 lines in the prompt (next-2.md, E): its box wraps,
    /// scrolls within its own height and pushes the rest down; nothing is
    /// drawn over it, narrow (the dock's 380) and wide.
    #[gpui::test]
    fn a_long_command_pushes_what_is_under_it_down(cx: &mut TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); });
        let cmd = (1..=20).map(|i| format!("echo \"step {i} of the deploy, with words enough to wrap where the box is narrow\"")).collect::<Vec<_>>().join("\n");
        for wide in [380., 1100.] {
            let r = Req { id: "r1".into(), name: "DEPLOY_KEY".into(), run: true, command: cmd.clone(), env: "KEY".into(), reason: "To deploy the site".into(), ..Default::default() };
            let (holder, vcx) = cx.add_window_view(|_, cx| Holder(cx.new(|cx| Card::new(r, WeakEntity::new_invalid(), cx))));
            vcx.simulate_resize(size(px(wide), px(900.)));
            let all = texts(vcx);
            let log = vcx.update(|_, cx| holder.read(cx).0.read(cx).command.clone().unwrap().read(cx).drawn_at());
            let (note, reject, under) = (find(&all, "It has the value as"), find(&all, "Reject"), find(&all, "Under the card"));
            assert!(log.size.height > px(0.) && log.size.height <= sizes::COMMAND_MAX_H, "{wide}: the command's box is at most its 140 ({:?})", log);
            assert!(log.bottom() <= note.at.top(), "{wide}: the command ({:?}) ends above the line under it ({:?})", log, note.at);
            assert!(log.bottom() <= reject.at.top() && log.bottom() <= under.at.top(), "{wide}: and above the buttons and what is under the card");
            assert_eq!(crossing(&all), vec![], "{wide}: no text over another");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[::core::prelude::v1::test]
    fn who_asks() {
        let r = |session: &str, project: &str| Req { session: session.into(), project: project.into(), ..Default::default() };
        let t = [json!({ "id": "c1", "title": "Chat 1", "longTitle": "Publish the tides page" }), json!({ "id": "c2", "title": "Chat 2" })];
        assert_eq!(who(&r("c1", "harbour"), &t, &[]), "Publish the tides page, harbour");
        assert_eq!(who(&r("c2", ""), &t, &[]), "Chat 2");
        assert_eq!((who(&r("gone", "harbour"), &t, &[]), who(&r("", ""), &t, &[])), ("harbour".into(), String::new()));
    }
}
