//! A person's or the Director's chat, live and written in, where a run is
//! shown (9.3, 10.2): over the tab's canvas, over the workbench's panel, and
//! docked at the canvas's right (the Director's). It is the chat's own
//! `ChatPane` under one header (gap K5): the way back in front ("Canvas",
//! "Tree"), whose it is, how its Claude is, Open in Crundi, "…" (the plan,
//! Rename, Secrets, Stop Claude) and Close.
//!
//! Whoever shows one makes a `Talk`, places it and listens to `TalkEvent`.
//! Its hold on the chat's stream goes with it. `heard` feeds the ones there
//! are, one update a frame each.

use super::{panel, run_tree::spot};
use crundi_chat::{pane::ChatPane, store::{ChatStore, HeadMeta}};
use crundi_core::live::Event;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc};

/// Whose chat, and how it stands there.
#[derive(Clone, Default, PartialEq, Debug)]
pub(crate) struct Who {
    pub chat: String,
    pub project: String,
    pub name: String,
    /// Words after the name (the docked chat's: its run's name and id).
    pub sub: String,
    /// The word that leads back ("Canvas", "Tree"); "" for one that lies over nothing.
    pub back: &'static str,
    pub director: bool,
}

pub(crate) enum TalkEvent {
    /// Back to what it lies over; a docked one: closed.
    Close,
    /// The width of the docked one held, or free.
    Pin(bool),
}
impl EventEmitter<TalkEvent> for Talk {}

/// The chats on show here, each fed with its own messages.
#[derive(Default)]
struct Open(Vec<(String, WeakEntity<ChatStore>)>);
impl Global for Open {}

/// The frame's messages for the chats on show, one update each.
pub(super) fn heard(batch: &[Event], cx: &mut App) {
    let open: Vec<_> = match cx.try_global::<Open>() { Some(o) => o.0.iter().filter_map(|(id, s)| Some((id.clone(), s.upgrade()?))).collect(), None => return };
    for (id, store) in open {
        let of = |m: &Value| m.get("id").and_then(|i| i.as_str()).or_else(|| m.pointer("/session/id").and_then(|i| i.as_str())) == Some(id.as_str());
        let msgs: Vec<Value> = batch.iter().filter_map(|e| match e { Event::Chat(m) if of(m) => Some(m.clone()), _ => None }).collect();
        if !msgs.is_empty() { store.update(cx, |s, cx| s.apply_batch(&msgs, cx)); }
    }
}

pub(crate) struct Talk {
    pub(super) who: Who,
    store: Entity<ChatStore>,
    pub(super) pane: ChatPane,
    rename: Option<(Entity<w::InputState>, Subscription)>,
    /// Its name as it was just changed here (the server says it again a moment later).
    named: Option<String>,
    pinned: bool,
    head_at: Rc<Cell<Bounds<Pixels>>>,
    focus: FocusHandle,
    _subs: [Subscription; 2],
    /// Its own hold on the chat's stream: gone with it, unless another place holds one.
    _held: crundi_core::live::Held,
}

impl Talk {
    /// `keys`: the keys go to it.
    pub(super) fn new(who: Who, keys: bool, window: &mut Window, cx: &mut App) -> Entity<Talk> {
        let store = cx.new(|cx| ChatStore::new(&who.chat, cx));
        let pane = ChatPane::plain(store.clone(), window, cx);
        let open = cx.default_global::<Open>();
        open.0.retain(|(_, s)| s.upgrade().is_some());
        open.0.push((who.chat.clone(), store.downgrade()));
        // The server says the conversation again at a first hold; held already, it is asked for.
        let held = crundi_shell::subscribe(cx, &who.chat);
        if !held.first() { crundi_shell::resubscribe(cx, &who.chat); }
        let (head, secrets) = (store.read(cx).head.clone(), crundi_chat::composer::secrets_entity(cx));
        let v = cx.new(|cx| Talk { who, store, pane, rename: None, named: None, pinned: false, head_at: Rc::default(), focus: cx.focus_handle(), _held: held,
            _subs: [cx.observe(&head, |_, _, cx| cx.notify()), cx.observe(&secrets, |_, _, cx| cx.notify())] });
        if keys { let f = v.read(cx).focus.clone(); window.focus(&f, cx); }
        v
    }
    pub(super) fn set_pinned(&mut self, on: bool, cx: &mut Context<Self>) { if self.pinned != on { self.pinned = on; cx.notify(); } }
    pub(super) fn set_sub(&mut self, sub: String, cx: &mut Context<Self>) { if self.who.sub != sub { self.who.sub = sub; cx.notify(); } }

    fn head(&self, cx: &App) -> HeadMeta { self.store.read(cx).head.read(cx).0.clone() }
    /// The chat's own name.
    fn title(&self, cx: &App) -> String {
        if let Some(t) = &self.named { return t.clone(); }
        let listed = crundi_shell::try_stores(cx).and_then(|st| {
            let t = st.projects.read(cx).terminals.iter().find(|t| t["id"] == self.who.chat.as_str()).cloned()?;
            ["longTitle", "title"].iter().filter_map(|k| t[*k].as_str()).find(|t| !t.is_empty()).map(String::from)
        });
        listed.or_else(|| Some(self.head(cx).title).filter(|t| !t.is_empty())).unwrap_or_else(|| "Chat".into())
    }

    fn rename(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.rename.is_some() { return; }
        let title = self.title(cx);
        let input = cx.new(|cx| w::InputState::new(window, cx));
        input.update(cx, |s, cx| { s.set_value(title.clone(), window, cx); s.set_selected_range(0..title.len(), cx); s.focus(window, cx); });
        let sub = cx.subscribe(&input, |t: &mut Talk, _, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::PressEnter { .. } | w::InputEvent::Blur) { t.renamed(true, cx); });
        self.rename = Some((input, sub));
        cx.notify();
    }
    fn renamed(&mut self, save: bool, cx: &mut Context<Self>) {
        let Some((input, _)) = self.rename.take() else { return };
        cx.notify();
        let next: String = input.read(cx).value().trim().chars().take(NAME_MAX).collect();
        if !save || next.is_empty() || next == self.title(cx) { return; }
        let (path, me) = (format!("/api/ui-sessions/{}/rename", self.who.chat), cx.weak_entity());
        let body = json!({ "title": next });
        crundi_shell::call(cx, move |api| api.post(&path, &body), move |r, cx| {
            let why = match r { Ok(v) if v["ok"] == false => Some(v["error"].as_str().unwrap_or("Could not rename it").to_string()), Ok(_) => None, Err(e) => Some(e) };
            match why { Some(e) => crundi_shell::toast(cx, e, w::Toast::Error), None => { let _ = me.update(cx, |t, cx| { t.named = Some(next); cx.notify(); }); } }
        });
    }

    fn rows(&self, cx: &App) -> Vec<w::MenuRow> {
        let head = self.head(cx);
        let mut l = vec![];
        // (The docked one's head has no room for them, as the web's at its width.)
        if self.docked() {
            l.push(w::MenuRow::item("open", "Open in the workbench").icon(IconName::ExternalLink));
            l.push(w::MenuRow::item("pin", if self.pinned { "Unpin (its width is locked)" } else { "Pin its width" }).icon(IconName::Pin).on(self.pinned));
        }
        if head.plan.is_some() { l.push(w::MenuRow::item("plan", "Show the plan").icon(IconName::ListChecks)); }
        l.push(w::MenuRow::item("rename", "Rename").icon(IconName::Pencil));
        if let Some(n) = crundi_chat::composer::secrets_count(&self.who.chat, cx) { l.push(w::MenuRow::item("secrets", if n > 0 { format!("Secrets for this chat ({n})") } else { "Secrets for this chat".into() }).icon(IconName::Lock)); }
        l.push(w::MenuRow::item("stop", "Stop Claude").icon(IconName::Square).danger().sep().off(head.state != "working"));
        l
    }
    fn more(&mut self, keyboard: bool, cx: &mut Context<Self>) {
        // (Under its "…": Close alone stands after it.)
        let h = self.head_at.get();
        let right = h.right() - T::S_1 - T::H_SM - T::S_05;
        let at = Bounds { origin: point(right - T::H_SM, h.top() + (h.size.height - T::H_SM) / 2.), size: size(T::H_SM, T::H_SM) };
        let me = cx.weak_entity();
        let (rows, opts) = (self.rows(cx), w::MenuOpts { keyboard, opener: Some(self.key("more")), ..Default::default() });
        w::open_menu(cx, w::Placement::BelowEnd(at), rows, opts, move |id, window, cx| { let _ = me.update(cx, |t, cx| t.pick(&id, window, cx)); });
    }
    fn pick(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        match id {
            "rename" => self.rename(window, cx),
            "open" => { let c = self.who.chat.clone(); cx.defer(move |cx| panel::open_chat(&c, cx)); }
            "pin" => { self.pinned = !self.pinned; cx.emit(TalkEvent::Pin(self.pinned)); cx.notify(); }
            "plan" => self.pane.log.update(cx, crundi_chat::log::goal::toggle),
            "secrets" => crundi_chat::composer::open_secrets(&self.who.chat, window, cx),
            "stop" => self.store.update(cx, |s, cx| s.stop(cx)),
            _ => {}
        }
    }
    /// It lies over nothing: the Director's, at the canvas's right.
    fn docked(&self) -> bool { self.who.back.is_empty() }
    fn close(&self, cx: &mut Context<Self>) { cx.emit(TalkEvent::Close); }
    fn key(&self, part: &str) -> SharedString { format!("talk-{}-{part}", self.who.chat).into() }

    /// For the driver: "menu", "pick <row>", "rename <words>", "rename-escape", "type <words>", "send", "back".
    pub(super) fn drive(&mut self, what: &str, arg: &str, window: &mut Window, cx: &mut Context<Self>) -> bool {
        match what {
            "menu" => self.more(false, cx),
            "pick" => self.pick(arg, window, cx),
            "rename" | "rename-escape" => {
                self.rename(window, cx);
                if let Some((i, _)) = &self.rename { let i = i.clone(); i.update(cx, |s, cx| s.set_value(arg.to_string(), window, cx)); }
                self.renamed(what == "rename", cx);
            }
            "send" => { let (c, t) = (self.pane.composer.clone(), arg.to_string()); c.update(cx, |c, cx| { c.set_text(&t, window, cx); c.send(window, cx); }); }
            "back" => self.close(cx),
            _ => return false,
        }
        true
    }
    pub(super) fn state(&self, cx: &App) -> Value {
        let h = self.head(cx);
        json!({ "chat": self.who.chat, "name": self.who.name, "title": self.title(cx), "back": self.who.back, "state": h.state, "messages": self.store.read(cx).conv.entries.len(), "menu": self.rows(cx).iter().map(|r| r.label.to_string()).collect::<Vec<_>>() })
    }
}

/// "Orchard website, r2": a run's name and its id, that in the figures' face.
pub(super) fn sub_words(sub: &str) -> AnyElement {
    let (name, id) = sub.rsplit_once(", ").unwrap_or((sub, ""));
    if id.is_empty() { w::words(name).el(None).into_any_element() } else { w::words(name).text(", ").mono(id).el(None).into_any_element() }
}

/// The server's own limit on a chat's name.
const NAME_MAX: usize = 80;

/// A chat's state in the header: its dot's tone, its word, and whether it breathes.
fn state_word(state: &str) -> (&'static str, &'static str, bool) {
    match state { "working" => ("ok", "Working", true), "needs-input" => ("warn", "Needs input", false), "waiting" => ("warn", "Waiting", false), _ => ("ok", "", false) }
}

impl Render for Talk {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("factory-talk");
        let (meta, who) = (self.head(cx), self.who.clone());
        // (What it waits on, from the server, before its own state: as the workbench's heads and the web's.)
        let (tone, word, live) = state_word(match &meta.waiting_on { Some(x) if matches!(x.kind.as_str(), "task" | "limit") => "waiting", Some(_) => "needs-input", None => &meta.state });
        let on = |f: fn(&mut Talk, &ClickEvent, &mut Window, &mut Context<Talk>)| cx.listener(f);
        // (Its head's own order: the name, words after it, how it is.)
        let title = match &self.rename {
            Some((i, _)) => div().w(RENAME_W).flex_initial().min_w_0().child(w::input(i)).into_any_element(),
            None => div().flex().flex_initial().items_baseline().gap(T::S_2).min_w_0()
                .child(w::tip(div().id("talk-name"), self.title(cx)).flex_initial().min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).child(w::find::mark(who.name.clone())).child(who.name.clone()))
                .when(!who.sub.is_empty(), |d| d.child(div().flex_shrink(100.).min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(sub_words(&who.sub)))).into_any_element(),
        };
        let chat = who.chat.clone();
        let docked = self.docked();
        let mut head = w::panel_head(self.key("head"), if who.director { IconName::Crown } else { IconName::User }, who.name.clone()).title_el(title).state(tone, word).live(live).fold(true, true)
            .on_more(on(|t, e, _, cx| t.more(e.is_keyboard(), cx))).on_close(on(|t, _, _, cx| t.close(cx)));
        if let Some(ms) = meta.working_since.filter(|_| live) { head = head.since(ms as i64); }
        if !docked { head = head.tool(w::icon_button(self.key("open"), IconName::ExternalLink, "Open in Crundi").on_click(cx.listener(move |t, _, _, cx| { t.close(cx); let c = chat.clone(); cx.defer(move |cx| panel::open_chat(&c, cx)); }))); }
        // The Director's crown has its colour (.fac-dchat__crown); the shared head's icon has one for all, so this lies on it.
        let crown = who.director.then(|| div().absolute().left(T::S_3).top_0().h(T::PH_H).flex().items_center().child(div().flex().bg(T::bg1()).text_color(T::warn()).child(w::icon(IconName::Crown, T::IC_TAB))));
        let back = (!docked).then(|| div().flex().flex_none().items_center().h(T::PH_H).pl(T::S_1).border_b_1().border_color(T::line())
            .child(w::small_button(self.key("back"), who.back, None, w::Kind::Ghost).icon(w::ico(Ico::ChevronLeft, T::IC)).on_click(on(|t, _, _, cx| t.close(cx)))));
        div().id(self.key("root")).track_focus(&self.focus).size_full().min_h_0().min_w_0().occlude().flex().flex_col().bg(T::bg1()).text_color(T::t1())
            .on_key_down(cx.listener(move |t, e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" {
                // One Esc, one layer: a rename first.
                if t.rename.is_some() { cx.stop_propagation(); t.renamed(false, cx); } else if !docked { cx.stop_propagation(); t.close(cx); }
            }))
            .child(div().relative().w_full().flex_none().flex().children(back).child(div().relative().flex_1().min_w_0().child(head).children(crown)).child(spot(&self.head_at)))
            .child(div().flex().flex_col().flex_1().min_h_0().w_full().child(self.pane.body(cx)))
    }
}

/// The box a name is changed in.
const RENAME_W: Pixels = px(240.);
