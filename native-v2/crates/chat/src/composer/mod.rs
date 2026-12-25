//! The chat's composer (redesign-8-2.md 9.1; the web's claude-chat.js
//! `mount`, `paintSend`, `doStop`, chat-composer.css; DS › Composer bar).
//!
//! Above the box, in this order: the queue drawers, this chat's scheduled
//! rows, the voice line, the uploads and the alert line; the slash list
//! floats over the field. The box (`ds-composer`: `bg2`, a `line_2` edge,
//! radius 12, the focus ring on the box) holds the field (it grows to 40%
//! of the panel) over its bar: Attach · mode pill · model pill · context
//! meter · space · send key · Voice · Stop (while it works) · Send with its
//! chevron (Send later). The old status row went: the state is in the
//! header, the session id and cost in the header's "…", the rest in the pills.
//!
//! A cached leaf (ARCHITECTURE.md rule 3): it observes the chat's
//! `ComposerMeta` (never the streamed text, nor a title), the projects
//! store for "exited", the Enter setting, the voice state for this chat,
//! the shared model lists and Send later's pings, so a streaming log never
//! redraws it.
//!
//! Send trims trailing whitespace and a blank field does nothing; idle, the
//! chat shows working at once; working, the message is handed over; needing
//! input, held. A refused send puts the server's words in the alert line
//! with Retry and gives the text back. Stop shows only while working: one
//! click arms it ("Sure?") for 3 s, a second interrupts. Ended: the box
//! disabled, "Session ended".

pub mod attach;
pub mod drafts;
pub mod enter;
pub mod later;
pub mod menus;
pub mod queue;
pub mod secrets;
pub mod slash;
pub mod voice;

/// 2.12, for the workbench's head ("Secrets for this chat"): open the
/// dialog, the lock's count, and the entity to observe for its redraws.
pub use secrets::{open_secrets, secrets_count, secrets_entity, secrets_tip, Secrets};

use crate::store::{scale, ChatComposer, ChatStore, ComposerMeta, Retry};
use crundi_core::{chat as cchat, head};
use crundi_shell::Stores;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::input::{Enter, Escape, IndentInline, InputEvent, MoveDown, MoveUp};
use crundi_core::models::Win;
use serde_json::{json, Value};
use std::time::Duration;

pub struct Composer {
    pub(crate) store: Entity<ChatStore>,
    pub(crate) id: String,
    /// The chat's composer half of its meta, as last observed (what this view draws).
    pub(crate) meta: ComposerMeta,
    pub(crate) input: Entity<w::TextareaState>,
    stores: Stores,
    /// The event stream lists the chat as ended.
    pub(crate) exited: bool,
    /// The Enter setting (enter.rs), as last observed.
    ctrl: bool,
    /// The pointer is over the send-key hint (its hover look).
    enter_hover: Entity<bool>,
    pub(crate) stop_armed: bool,
    stop_gen: u64,
    /// Its content's size and place, as last laid out: the height is its
    /// cached box's (the pane's body reads it), the width decides the folds.
    pub height: Pixels,
    pub width: Pixels,
    origin: Point<Pixels>,
    /// The panel's height (the field grows to 40% of it).
    pub panel_h: Pixels,
    last_text: String,
    /// The pane is parked: its draft is its own (9.1, `draftParked`).
    parked: bool,
    /// Its model from its row while parked (the pill in Peek).
    pub(crate) pk_model: String,
    /// What the field was last set to: submit on Enter, placeholder, disabled.
    shown: (Option<bool>, String, Option<bool>),
    pub(crate) slash: slash::State,
    pub(crate) queue: queue::State,
    pub(crate) attach: attach::State,
    pub(crate) later: later::State,
    /// The pill whose menu is open ("mode" | "model").
    pub(crate) menu: Option<String>,
    /// Its rows as they are now (the menu's model reads them; `menus::follow`).
    pub(crate) menu_rows: std::rc::Rc<std::cell::RefCell<Vec<w::MenuRow>>>,
    /// The pill menu's generation (as later.rs's): a late `closed` of a menu
    /// already replaced leaves the new one alone.
    pub(crate) menu_gen: u64,
    /// Where the pills and Send are drawn (their own measurers): a menu the
    /// driver opens stands where a click puts it.
    pub(crate) anchors: [w::Anchor; 3],
    /// A typed /autocompact the server holds for the turn's end (F73): its
    /// drawer, until its context comes or the chat ends.
    pub(crate) held_cmd: Option<String>,
    /// An Auto-compact size held for the turn's end.
    pub(crate) ac_pending: Option<Win>,
    /// This chat's secrets popover was drawn (the next close redraws).
    sec_shown: bool,
    _subs: Vec<Subscription>,
}

impl Composer {
    pub fn new(store: Entity<ChatStore>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let id = store.read(cx).id.clone();
        let stores = crundi_shell::stores(cx);
        let em = enter::mode(cx);
        let ctrl = em.read(cx).ctrl;
        let input = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, 12).placeholder(enter::placeholder(false, false, false)));
        let meta_e = store.read(cx).composer.clone();
        let sh = menus::shared(cx);
        let pings = later::pings(cx);
        let pop = secrets::pop_host(cx);
        let mut subs = vec![
            cx.observe_in(&meta_e, window, |this: &mut Self, m: Entity<ChatComposer>, window, cx| { let n = m.read(cx).0.clone(); this.meta_changed(n, window, cx); }),
            // The lists or the defaults came: an open menu shows them (its rows were made when it opened).
            cx.observe(&sh, |this: &mut Self, _, cx| { menus::follow(this, cx); cx.notify(); }),
            // The secrets popover opened or closed: drawn by its chat's composer (9.5).
            cx.observe(&pop, |this: &mut Self, _, cx| {
                let mine = secrets::pop_chat(cx).as_deref() == Some(this.id.as_str());
                crundi_workbench::secrets_open(cx, &format!("live:{}", this.id), mine);
                if mine || this.sec_shown { cx.notify(); }
            }),
            cx.observe(&pings, |this: &mut Self, p, cx| { let p = p.read(cx); let (chats, projects, seq) = (p.chats.clone(), p.projects.clone(), p.seq); let _ = seq; later::pinged(this, &later::Pings { seq, chats, projects }, cx); }),
            cx.observe_in(&stores.projects, window, |this: &mut Self, _, window, cx| {
                let ex = exited_in(&this.stores, &this.id, cx);
                if ex != this.exited { this.exited = ex; this.state_moved(cx); this.sync_box(window, cx); cx.notify(); }
                let pk = crate::log::parked::item(cx, &this.id).is_some();
                if pk != this.parked { this.parked = pk; drafts::set_parked(this, pk, window, cx); }
                let pm = if pk { parked_model(cx, &this.id) } else { String::new() };
                if pm != this.pk_model { this.pk_model = pm; cx.notify(); }
            }),
            cx.observe_in(&em, window, |this: &mut Self, e, window, cx| {
                let c = e.read(cx).ctrl;
                if c != this.ctrl { this.ctrl = c; this.sync_box(window, cx); cx.notify(); }
            }),
            cx.subscribe_in(&input, window, |this, _, ev: &InputEvent, window, cx| match ev {
                InputEvent::PressEnter { shift: false, secondary } => if *secondary == this.ctrl { this.send(window, cx); },
                InputEvent::Change => { this.text_changed(cx); let t = this.last_text.clone(); later::text_changed(this, &t, window, cx); }
                _ => {}
            }),
        ];
        // The send-key hint's hover: an enter or a leave redraws the composer.
        let enter_hover = cx.new(|_| false);
        subs.push(cx.observe(&enter_hover, |_, _, cx| cx.notify()));
        subs.extend(w::watch_focus(&input.focus_handle(cx), window, cx));
        subs.extend(voice::watch(&id, cx));
        // The pane gone: its draft's claim on the project's copy goes (2.8).
        let chat = id.clone();
        cx.on_release(move |_, cx| drafts::release(cx, &chat)).detach();
        let exited = exited_in(&stores, &id, cx);
        let parked = crate::log::parked::item(cx, &id).is_some();
        let pk_model = if parked { parked_model(cx, &id) } else { String::new() };
        let meta = meta_e.read(cx).0.clone();
        let mut c = Composer {
            store, id, meta, input, stores, exited, ctrl, enter_hover, stop_armed: false, stop_gen: 0, height: px(96.), width: px(0.), origin: Point::default(), panel_h: px(0.),
            last_text: String::new(), parked, pk_model, shown: (None, String::new(), None), slash: Default::default(), queue: Default::default(), attach: attach::State::new(),
            later: Default::default(), menu: None, menu_rows: Default::default(), menu_gen: 0, anchors: Default::default(), held_cmd: None, ac_pending: None, sec_shown: false, _subs: subs,
        };
        if parked { drafts::set_parked(&mut c, true, window, cx); }
        drafts::restore(&mut c, window, cx);
        c.sync_box(window, cx);
        // The server's lists, once a chat runs; this chat's scheduled rows.
        if c.meta.running { menus::load(cx, false); }
        later::load_rows(&mut c, cx);
        c
    }

    pub fn chat_id(&self) -> &str { &self.id }

    /// The pane's text scale (A- / A+).
    pub fn fs(&self) -> f32 { scale(self.meta.zoom) }

    /// Narrower than composer-stack (its own width, as the web's).
    pub fn narrow(&self) -> bool { self.width > px(0.) && self.width < T::COMPOSER_STACK }

    /// The chat's state as the composer reads it: exited (the event
    /// stream's list), else the chat's own, working at once after a send.
    pub fn state_now(&self) -> String {
        if self.exited { "exited".into() } else { head::composer_state(&self.meta.state, self.meta.sending) }
    }

    fn meta_changed(&mut self, n: ComposerMeta, window: &mut Window, cx: &mut Context<Self>) {
        if n == self.meta { return; }
        let was = self.state_now();
        let ran = self.meta.running;
        // A size held for the turn's end has gone to Claude Code once its context comes again.
        if (self.ac_pending.is_some() || self.held_cmd.is_some()) && (n.context != self.meta.context || !n.running) { self.ac_pending = None; self.held_cmd = None; }
        self.meta = n;
        if self.meta.running && !ran { menus::load(cx, false); }
        // An open menu shows what has changed (a `meta` that arrived, a choice taken back).
        menus::follow(self, cx);
        // Retry's bytes are kept only while their line shows.
        let up = match self.meta.alert.as_ref().and_then(|a| a.retry.as_ref()) { Some(Retry::Upload(id)) => Some(id.clone()), _ => None };
        self.attach.line_shows(up.as_deref());
        self.state_moved(cx);
        let now = self.state_now();
        // A message scheduled for the turn's end has just gone: the rows follow.
        if was != now && (now == "idle" || !self.later.items.is_empty()) { later::load_rows(self, cx); }
        self.sync_box(window, cx);
        cx.notify();
    }

    /// The state may have moved: Stop disarms when it leaves working; held
    /// lines go out (2.9).
    fn state_moved(&mut self, cx: &mut Context<Self>) {
        let now = self.state_now();
        if self.stop_armed && now != "working" { self.stop_armed = false; }
        queue::on_state(self, &now, cx);
        if now == "exited" { voice::chat_ended(cx, &self.id); self.held_cmd = None; self.ac_pending = None; }
    }

    fn text_changed(&mut self, cx: &mut Context<Self>) {
        let t = self.text(cx);
        if t == self.last_text { return; }
        self.last_text = t.clone();
        drafts::changed(self, &t, cx);
        slash::changed(self, &t);
        cx.notify();
    }

    /// The box was changed in code (an insertion): the draft and the menu follow.
    pub(crate) fn text_edited(&mut self, cx: &mut Context<Self>) { self.text_changed(cx); }

    /// The text the box was given without an edit (a draft taken back).
    pub(crate) fn last_text_set(&mut self, t: String) { self.last_text = t; }

    pub fn text(&self, cx: &App) -> String { self.input.read(cx).value().to_string() }

    /// Put text in the box, the caret at its end (the driver, drafts, a give-back).
    pub fn set_text(&mut self, text: &str, window: &mut Window, cx: &mut Context<Self>) {
        let n = text.len();
        self.input.update(cx, |st, cx| { st.set_value(text.to_string(), window, cx); st.set_selected_range(n..n, cx); });
        self.text_changed(cx);
    }

    /// The field grows to 40% of the panel (9.1), then scrolls.
    fn field_max(&self) -> Pixels { if self.panel_h > px(0.) { (self.panel_h * 0.4).max(px(96.)) } else { px(240.) } }

    pub fn focus_box(&self, window: &mut Window, cx: &mut Context<Self>) {
        self.input.update(cx, |st, cx| st.focus(window, cx));
    }

    /// Send what is in the box (Send, Enter, the driver's "send").
    pub fn send(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let text = self.text(cx).trim_end().to_string();
        if text.trim().is_empty() { return; }
        // `/btw <question>` is asked on the side (2.21: the log's aside).
        if crate::log::aside::ask_from_box(cx, &self.id.clone(), &text) { self.set_text("", window, cx); return; }
        self.set_text("", window, cx);
        // A scheduled message being edited and sent now: its old copy is cancelled (never sent twice).
        if self.later.editing.is_some() { later::end_edit(self, crundi_core::sched::EditEnd::Sent, window, cx); }
        // The log goes to the end and follows it again.
        self.store.read(cx).list.set_follow_mode(FollowMode::Tail);
        self.send_text(text, cx);
    }

    /// A message by the chat's state: idle a plain send (working at once),
    /// working handed over, needing input held (2.9).
    pub fn send_text(&mut self, text: String, cx: &mut Context<Self>) {
        let text = text.trim_end().to_string();
        if text.trim().is_empty() { return; }
        // Parked (a send in Peek): the chat is resumed first and then it goes
        // (the web's peekFetch); refused, the card says why and the words come back.
        if self.parked { return self.send_resumed(text, cx); }
        match self.state_now().as_str() {
            "needs-input" => queue::hold(self, text, cx),
            "working" => self.post(text, true, cx),
            _ => {
                let mut m = self.store.read(cx).meta(cx);
                m.sending = true;
                self.store.update(cx, |s, cx| s.set_meta(m, cx));
                self.post(text, false, cx);
            }
        }
        cx.notify();
    }

    /// A send while parked: Resume, then the message to the chat it is live
    /// as (its id may be new). One resume at a time: a second send while it
    /// comes back is given back.
    fn send_resumed(&mut self, text: String, cx: &mut Context<Self>) {
        let me = cx.entity().downgrade();
        let (id, t) = (self.id.clone(), text.clone());
        let started = crate::log::parked::go(&id.clone(), "resume", cx, move |r, cx| match r {
            Ok(live) if live == id => { let _ = me.update(cx, |c, cx| { c.parked = false; c.post(t, false, cx); }); }
            Ok(live) => {
                let path = format!("/api/ui-sessions/{live}/send");
                crundi_shell::call(cx, move |api| api.post(&path, &json!({ "text": t })), |_, _| {});
            }
            Err(_) => { let _ = me.update(cx, |c, cx| c.give_back(&t, cx)); }
        });
        if !started { self.give_back(&text, cx); }
    }

    /// POST /send. Handed over, its slot shows at once; the answer gives it
    /// its id, or drops it (the server was idle). Refused: given back.
    pub fn post(&mut self, text: String, handed: bool, cx: &mut Context<Self>) {
        if handed { let t = text.clone(); self.store.update(cx, |s, cx| s.edit_conv(|c| c.add_slot(&t), cx)); }
        let stub = crundi_core::driver::take_stub("send");
        let path = format!("/api/ui-sessions/{}/send", self.id);
        let body = text.clone();
        let me = cx.entity().downgrade();
        crundi_shell::call(cx, move |api| match stub { Some(v) => Ok(v), None => api.post(&path, &json!({ "text": body })) }, move |r, cx| {
            let _ = me.update(cx, |this, cx| match r {
                // A typed /autocompact held for the turn's end: its drawer, and the
                // model menu's Auto-compact row shows the size "From the end of this turn".
                Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) && v.get("command").and_then(|c| c.as_str()) == Some("autocompact") && v.get("from").and_then(|f| f.as_str()) == Some("turn-end") => {
                    this.held_cmd = Some(v.get("text").and_then(|t| t.as_str()).filter(|t| !t.is_empty()).unwrap_or(&text).to_string());
                    match v.get("autocompact") {
                        Some(Value::String(a)) if a == "auto" => this.ac_pending = Some(crundi_core::models::Win::Auto),
                        Some(x) => if let Some(n) = x.as_u64().or_else(|| x.as_str().and_then(|t| t.parse().ok())) { this.ac_pending = Some(crundi_core::models::Win::Size(n)); },
                        None => {}
                    }
                    let mut m = this.store.read(cx).meta(cx);
                    m.sending = false;
                    this.store.update(cx, |s, cx| { s.set_meta(m, cx); s.edit_conv(|c| c.drop_slot(&text), cx); s.clear_alert(cx); });
                    cx.notify();
                }
                Ok(v) if v.get("ok").and_then(|o| o.as_bool()) != Some(false) => {
                    let injected = v.get("injected").and_then(|x| x.as_bool()).unwrap_or(false);
                    let uuid = v.get("uuid").and_then(|x| x.as_str()).unwrap_or("").to_string();
                    this.store.update(cx, |s, cx| { s.edit_conv(|c| c.sent(&text, injected, &uuid), cx); s.clear_alert(cx); });
                }
                // A refused command in the server's own words; a message as the web says it.
                Ok(v) => {
                    let said = v.get("error").and_then(|e| e.as_str()).filter(|e| !e.is_empty());
                    let e = if v.get("command").is_some_and(|c| !c.is_null()) { said.unwrap_or("The server refused it.").to_string() }
                        else { format!("The message did not go: {}", menus::plain(said.unwrap_or("the server refused it"))) };
                    this.refused(text, e, cx)
                }
                Err(e) => this.refused(text, format!("The message did not go: {}", menus::plain(&e)), cx),
            });
        });
    }

    fn refused(&mut self, text: String, error: String, cx: &mut Context<Self>) {
        let mut m = self.store.read(cx).meta(cx);
        m.sending = false;
        let t = text.clone();
        self.store.update(cx, |s, cx| { s.set_meta(m, cx); s.edit_conv(|c| c.drop_slot(&text), cx); s.alert(error, Some(Retry::Send(t)), cx); });
        self.give_back(&text, cx);
    }

    /// The alert line's Retry: a refused message sent again (out of the
    /// field, where it was given back), or a failed file uploaded again.
    fn retry(&mut self, r: Retry, window: &mut Window, cx: &mut Context<Self>) {
        match r {
            Retry::Send(t) => {
                self.store.update(cx, |s, cx| s.clear_alert(cx));
                let field = self.text(cx);
                if field.trim_end() == t.trim_end() { self.set_text("", window, cx); }
                self.send_text(t, cx);
            }
            Retry::Upload(id) => attach::retry(self, &id, cx),
        }
    }

    /// Text back in front of what the box holds (a refused send, an exit's
    /// held lines), the caret at the end.
    pub fn give_back(&mut self, text: &str, cx: &mut Context<Self>) {
        let back = cchat::given_back(text, &self.text(cx));
        let me = cx.entity();
        cx.defer(move |cx| in_window(cx, move |window, cx| me.update(cx, |c, cx| c.set_text(&back, window, cx))));
    }

    /// An error row in the chat's log (the client's own, as the web's).
    pub fn push_error(&mut self, error: &str, cx: &mut Context<Self>) {
        let e = error.to_string();
        let id = format!("local-error-{}", drafts::now_ms());
        self.store.update(cx, |s, cx| s.edit_conv(|c| { c.apply(&json!({ "type": "entry", "entry": { "id": id, "kind": "error", "text": e } })); }, cx));
    }

    /// Stop: the first click arms it for 3 s; a second within them interrupts.
    pub fn stop(&mut self, cx: &mut Context<Self>) {
        if !self.stop_armed {
            self.stop_armed = true;
            self.stop_gen += 1;
            let turn = self.stop_gen;
            cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
                cx.background_executor().timer(Duration::from_secs(3)).await;
                let _ = this.update(cx, |c, cx| if c.stop_gen == turn && c.stop_armed { c.stop_armed = false; cx.notify(); });
            }).detach();
            cx.notify();
            return;
        }
        self.stop_armed = false;
        cx.notify();
        let path = format!("/api/ui-sessions/{}/interrupt", self.id);
        let st = self.store.downgrade();
        crundi_shell::call(cx, move |api| api.post(&path, &json!({})), move |r, cx| if let Err(e) = r {
            let e = format!("Could not stop it: {}", e.trim_end_matches('.'));
            let _ = st.update(cx, |s, cx| s.alert(e, None, cx));
        });
    }

    /// The placeholder, the Enter key's behaviour and the disabled look
    /// follow the state and the setting.
    fn sync_box(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let (ctrl, exited) = (self.ctrl, self.exited);
        let busy = matches!(self.state_now().as_str(), "working" | "needs-input");
        let director = self.store.read(cx).conv.info.factory_role.as_deref() == Some("manager");
        let ph = enter::placeholder(busy, director, exited);
        if self.shown.0 != Some(ctrl) { self.shown.0 = Some(ctrl); self.input.update(cx, |st, cx| st.set_submit_on_enter(!ctrl, cx)); }
        if self.shown.1 != ph { self.shown.1 = ph.to_string(); self.input.update(cx, |st, cx| st.set_placeholder(ph, window, cx)); }
        if self.shown.2 != Some(exited) { self.shown.2 = Some(exited); self.input.update(cx, |st, cx| st.set_disabled(exited, cx)); }
    }

    /// Its size and place as laid out (after the frame): a new height
    /// notifies (the pane's body places it at that height), a new width may fold the bar.
    fn measured(&mut self, b: Bounds<Pixels>, _window: &mut Window, cx: &mut Context<Self>) {
        let mut changed = false;
        if (self.height - b.size.height).abs() > px(0.5) { self.height = b.size.height; changed = true; }
        if (self.width - b.size.width).abs() > px(0.5) { self.width = b.size.width; changed = true; }
        self.origin = b.origin;
        if changed { cx.notify(); }
    }

    /// The session id: copied, and a toast says so.
    fn copy_sid(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let full = self.meta.session_id.clone();
        cx.write_to_clipboard(ClipboardItem::new_string(full.clone()));
        w::toast(window, cx, format!("Session id copied: {full}"), w::Toast::Info);
    }

    // ─── The test driver ───

    /// A driver action on this composer: its own, then each feature's.
    pub fn test_ui(&mut self, name: &str, args: &[String], window: &mut Window, cx: &mut Context<Self>) -> Option<Value> {
        let a = |i: usize| args.get(i).cloned().unwrap_or_default();
        match name {
            // Text into the box as typed (each change as an edit).
            "composer-type" => { let t = a(0); self.focus_box(window, cx); self.input.update(cx, |st, cx| { let n = st.value().len(); st.set_selected_range(n..n, cx); st.replace(t, window, cx); }); }
            "composer-text" => { let t = a(0); self.set_text(&t, window, cx); }
            "composer-focus" => self.focus_box(window, cx),
            "composer-blur" => window.blur(cx),
            "composer-send" => self.send(window, cx),
            "composer-stop" => self.stop(cx),
            "composer-sid" => self.copy_sid(window, cx),
            "chat-enter" => { enter::set(cx, a(0) == "newline"); }
            "alert-retry" => { if let Some(r) = self.meta.alert.as_ref().and_then(|x| x.retry.clone()) { self.retry(r, window, cx); } }
            "alert-dismiss" => self.store.update(cx, |s, cx| s.clear_alert(cx)),
            // A reference dragged from another panel, dropped on this chat.
            "composer-ref-drop" => { let (me, t) = (cx.entity(), a(0)); cx.defer(move |cx| ref_drop(&me, &t, cx)); }
            // An event played into the chat as the server would send it.
            "composer-event" => {
                let ev: Value = serde_json::from_str(&a(0)).unwrap_or(Value::Null);
                let id = self.id.clone();
                self.store.update(cx, |s, cx| s.apply_batch(&[json!({ "type": "ui-event", "id": id, "event": ev })], cx));
            }
            _ => return menus::test_ui(self, name, args, window, cx)
                .or_else(|| slash::test_ui(self, name, args, window, cx))
                .or_else(|| queue::test_ui(self, name, args, window, cx))
                .or_else(|| attach::test_ui(self, name, args, window, cx))
                .or_else(|| later::test_ui(self, name, args, window, cx))
                .or_else(|| voice::test_ui(self, name, args, window, cx)),
        }
        Some(json!({ "ok": true }))
    }

    /// What the driver's state shows of this composer.
    pub fn state(&self, cx: &App) -> Value {
        let m = &self.meta;
        let st = self.state_now();
        let mut o = json!({
            "text": self.text(cx), "state": st, "placeholder": self.shown.1, "disabled": self.exited,
            "send": if matches!(st.as_str(), "working" | "needs-input") { "Queue" } else { "Send" },
            "stop": st == "working", "stopArmed": self.stop_armed,
            "sessionFull": m.session_id, "model": m.model, "cost": if m.cost > 0.0 { format!("${:.4}", m.cost) } else { String::new() },
            "width": f32::from(self.width), "height": f32::from(self.height), "bar": f32::from(self.bar_w()),
            "folds": { "keys": !self.shows_keys(), "meter": !self.shows_meter() },
            "enter": if self.ctrl { "newline" } else { "enter" },
            "enterHover": *self.enter_hover.read(cx),
            "alert": m.alert.as_ref().map(|a| json!({ "text": a.text, "retry": a.retry.as_ref().map(|r| match r { Retry::Send(_) => "send", Retry::Upload(_) => "upload" }) })),
        });
        for v in [menus::state(self, cx), slash::state(self, cx), queue::state(self, cx), attach::state(self, cx), later::state(self, cx), voice::state(self, cx), drafts::state(self, cx)] {
            if let (Value::Object(o), Value::Object(x)) = (&mut o, v) { o.extend(x); }
        }
        o
    }

    /// What the head's "…" shows of it (the web's chatOwnRows): this chat's
    /// scheduled messages, whether the bar folded the send-key hint and the
    /// meter, and the meter's values.
    pub(crate) fn head_rows(&self) -> HeadRows {
        HeadRows { scheduled: self.later.items.len(), keys_folded: !self.shows_keys(), meter_folded: !self.shows_meter(), ctx: self.ctx(), ctrl: self.ctrl, exited: self.exited }
    }

    /// The bar's content width (the web's container query on `cc-bar`: the
    /// box's 1 + 1 border and 12 + 6 padding off the composer's content).
    fn bar_w(&self) -> Pixels { (self.width - T::S_2 * 2. - px(20.)).max(px(0.)) }
    /// The send-key hint folds under 569 of the bar, the meter under 483.
    fn shows_keys(&self) -> bool { self.width == px(0.) || self.bar_w() > px(569.) }
    fn shows_meter(&self) -> bool { self.width == px(0.) || self.bar_w() > px(483.) }

    /// The context meter's values (no tokens: not drawn).
    fn ctx(&self) -> w::Ctx {
        let c = self.meta.context.as_ref();
        w::Ctx { tokens: c.map(|c| c.tokens as f64), window: c.map_or(0., |c| c.window as f64), compact_at: c.map_or(0., |c| c.compact_at as f64), raised_from: c.and_then(|c| c.raised_from).map_or(0., |r| r as f64) }
    }
}

/// The chat is listed as ended by the event stream (a parked one is not:
/// in Peek its composer is the live one's, as the web's applyHistory
/// `running`, and a send resumes it first).
fn exited_in(stores: &Stores, id: &str, cx: &App) -> bool {
    stores.projects.read(cx).terminals.iter().find(|t| t.get("id").and_then(|i| i.as_str()) == Some(id))
        .is_some_and(|t| head::chat_state(t) == "exited" && t.get("kind").and_then(|k| k.as_str()) != Some("parked"))
}

/// A parked chat's model, from its row (the web's `gauge.model || model`):
/// the model pill in Peek, before any live session says it.
fn parked_model(cx: &App, id: &str) -> String {
    crate::log::parked::item(cx, id).map(|r| {
        let g = r.get("gauge").and_then(|g| g.get("model")).and_then(|v| v.as_str()).unwrap_or("");
        if g.is_empty() { r.get("model").and_then(|v| v.as_str()).unwrap_or("").to_string() } else { g.to_string() }
    }).unwrap_or_default()
}

/// Something in the window being updated, else the main one (a give-back, a toast) from a callback with only the App.
pub(crate) fn in_window(cx: &mut App, f: impl FnOnce(&mut Window, &mut App) + 'static) {
    if let Some(h) = crundi_widgets::win::here(cx) { let _ = cx.update_window(h, |_, window, cx| f(window, cx)); }
}

/// The same, with what `f` answers (None: no window).
pub(crate) fn in_window_ret<R>(cx: &mut App, f: impl FnOnce(&mut Window, &mut App) -> R) -> Option<R> {
    let h = crundi_widgets::win::here(cx)?;
    cx.update_window(h, |_, window, cx| f(window, cx)).ok()
}

/// The composer's parts that live beside the panes (lib.rs's init): voice
/// (Claude's spoken replies, Esc), the chat secrets (2.12).
pub fn init(cx: &mut App) {
    voice::init(cx);
    secrets::init(cx);
    later::init(cx);
}

/// Later, on the UI thread.
pub(crate) fn after(cx: &mut App, ms: u64, f: impl FnOnce(&mut App) + 'static) {
    cx.spawn(async move |cx: &mut AsyncApp| {
        cx.background_executor().timer(Duration::from_millis(ms)).await;
        let _ = cx.update(f);
    }).detach();
}

/// A toast from a callback with only the App.
pub(crate) fn toast(cx: &mut App, text: &str, error: bool) {
    let t = text.to_string();
    in_window(cx, move |window, cx| w::toast(window, cx, t, if error { w::Toast::Error } else { w::Toast::Info }));
}

impl Render for Composer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("composer");
        let st = self.state_now();
        let exited = st == "exited";
        let fs = self.fs();
        let recording = voice::recording(self, cx);
        let busy = matches!(st.as_str(), "working" | "needs-input");

        // The field (or, recording, the words heard in its place), with its
        // keys: the slash list's (↑ ↓ Enter Tab Esc) and ↑'s take-back come
        // before the field's own.
        let focus = self.input.focus_handle(cx);
        let focused = focus.is_focused(window);
        let field = if recording { voice::rec_box(self, cx) } else {
            // The field has no box of its own: the composer's card is its box (DS › Composer bar).
            // (`.cc-input`: 13/1.5, at least 36 high.)
            // The text box pads itself (gpui-component's medium size): taken back,
            // so the text stands where the card's padding puts it, as on the web
            // (its most height is the text's, the padding added).
            let (fx, fy) = (gpui_component::Size::Medium.input_px(), gpui_component::Size::Medium.input_py());
            let mbox = w::message_box(&self.input, fs).appearance(false).bg(gpui::transparent_black()).border_0().rounded_none().p_0()
                .line_height(relative(T::LH)).min_h(px(0.)).max_h(self.field_max() + fy * 2.).on_paste(attach::paste_handler(cx));
            // (The least height on the wrapper: the text box centres a short text in a taller box.)
            div().flex_1().min_w_0().min_h(T::COMPOSER_TEXT_MIN + fy * 2.).mx(-fx).my(-fy)
                .capture_action(cx.listener(|this, a: &Enter, window, cx| {
                    if slash::enter(this, window, cx) { cx.stop_propagation(); return; }
                    // The Enter that would send, in a blank field: nothing (no send, no newline).
                    if !a.shift && a.secondary == this.ctrl && this.text(cx).trim().is_empty() { cx.stop_propagation(); }
                }))
                .capture_action(cx.listener(|this, _: &IndentInline, window, cx| if slash::enter(this, window, cx) { cx.stop_propagation(); }))
                .capture_action(cx.listener(|this, _: &MoveUp, window, cx| if slash::step(this, -1, cx) || queue::up(this, window, cx) { cx.stop_propagation(); }))
                .capture_action(cx.listener(|this, _: &MoveDown, _, cx| if slash::step(this, 1, cx) { cx.stop_propagation(); }))
                .capture_action(cx.listener(|this, _: &Escape, _, cx| if slash::escape(this, cx) { cx.stop_propagation(); }))
                .capture_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| if attach::shift_insert(this, e, window, cx) { cx.stop_propagation(); }))
                .child(w::text_box(&focus, mbox, window, cx))
                .into_any_element()
        };

        // The bar: Attach · mode · model · meter · space · send key · Voice · Stop · Send.
        let input = self.input.clone();
        let keys = self.shows_keys().then(|| enter::switch(self.ctrl, move |window, cx| input.update(cx, |st, cx| st.focus(window, cx)), self.enter_hover.clone(), cx));
        let stop = (st == "working").then(|| {
            let b = if self.stop_armed {
                div().id("stop").flex().flex_none().items_center().h(T::H_SM).px(T::S_2).rounded(T::R_CTL).bg(T::bad_dim()).text_color(T::bad())
                    .text_size(T::TX_META).font_weight(T::W_500).cursor_pointer().child("Sure?").into_any_element()
            } else { w::icon_button("stop", IconName::Square, "Stop this turn (press twice)").into_any_element() };
            w::tip(div().id("stop-w").child(b).on_click(cx.listener(|this, _, _, cx| this.stop(cx))), if self.stop_armed { "Press again to stop this turn" } else { "Stop this turn (press twice)" }).into_any_element()
        });
        let send = {
            let me = cx.entity().downgrade();
            let me2 = me.clone();
            let off = exited;
            let tip = if busy { "Queue: it goes in after this step" } else { "Send" };
            let send_a = w::Anchor::of("cc-send-a", window, cx);
            self.anchors[2] = send_a.clone();
            div().relative().flex_none().child(w::split("cc-send", if busy { IconName::Layers } else { IconName::ArrowUp }, tip).open(self.later.menu_open).off(off)
                .on_main(move |_, window, cx| { let _ = me.update(cx, |c, cx| c.send(window, cx)); })
                .on_more(move |b, _, window, cx| { let _ = me2.update(cx, |c, cx| { c.later.at = b; later::open_menu(c, window, cx); }); }))
                .child(send_a.measure()).into_any_element()
        };
        // (`.cc-bar`: 4 apart, 4 under the field.)
        let bar = div().flex().items_center().gap(T::S_1).min_w_0().mt(T::S_1)
            .child(attach::button(self, cx))
            .child(menus::mode_pill(self, window, cx))
            .child(menus::model_pill(self, window, cx))
            // DS › Context meter: hidden while unknown and where the bar has no room.
            .when(self.shows_meter(), |d| d.child(w::ctx_meter("cc-ctx", self.ctx(), false)))
            .child(div().flex_1().min_w_0())
            .children(keys)
            .children(voice::mic(self, cx))
            .children(stop)
            .child(send);

        // (The web's `.cc-inrow`: 8 in all round over the DS's 10 6 6 12;
        // recording, the recorder stands 4 under the box's top: `.is-rec`.)
        let the_box = div().relative().flex().flex_col().min_w_0().p(T::S_2).when(recording, |d| d.pt(T::S_1))
            .border_1().border_color(T::line_2()).rounded(T::R_CARD).bg(T::bg2())
            .when(exited, |d| d.opacity(T::O_OFF))
            .when(focused, |d| d.child(w::looks::ring_box(T::R_CARD)))
            .child(div().relative().flex().min_w_0().max_h(self.field_max()).child(field)
                // (`.cc-slash`: over the box, its edges the box's, 4 above it: out past the 8 padding and the 1 edge.)
                .children(slash::render(self, cx).map(|l| { let out = T::S_2 + px(1.); div().absolute().bottom_full().left(-out).right(-out).mb(out + T::S_1).child(l) })))
            .child(w::layer(bar));

        // The alert line (9.4): the words, Retry where it can, Dismiss.
        let alert = self.meta.alert.clone().map(|a| {
            let retry = a.retry.clone();
            let (me, me2) = (cx.entity().downgrade(), cx.entity().downgrade());
            w::alert("cc-alert", a.text.clone())
                .when_some(retry, |d, r| d.act("Retry", move |window, cx| { let _ = me.update(cx, |this, cx| this.retry(r.clone(), window, cx)); }))
                .dismiss(move |_, cx| { let _ = me2.update(cx, |this, cx| this.store.update(cx, |s, cx| s.clear_alert(cx))); })
                .into_any_element()
        });

        // Its size and place, after layout (a notify while drawing would not draw again).
        let me = cx.entity().downgrade();
        let (h0, w0) = (self.height, self.width);
        let measure = canvas(move |b, window, cx| {
            if (h0 - b.size.height).abs() > px(0.5) || (w0 - b.size.width).abs() > px(0.5) {
                let me = me.clone();
                window.defer(cx, move |window, cx| { let _ = me.update(cx, |c, cx| c.measured(b, window, cx)); });
            }
        }, |_, _, _, _| {}).absolute().size_full();

        // The project's scheduled messages, over the composer's foot (its own card).
        // Over "and N more", its end at the link's (the composer's corner when the link is not drawn).
        let more = self.later.more_at.bounds();
        let at = if more.size.width > px(0.) && self.later.items.len() > 3 { point(more.right(), more.top() - T::S_1) } else { point(self.origin.x + self.width - T::S_2, self.origin.y) };
        let list = later::list(self, cx).map(|l| deferred(anchored().anchor(gpui::Anchor::BottomRight)
            .position(at).snap_to_window_with_margin(T::S_2)
            // (As wide as its rows, up to the popover's widest: long messages are cut there.)
            .child(div().when(matches!(&self.later.list, Some(Ok(_))), |d| d.w(T::POP_MAX_W)).child(l))).with_priority(1));

        // The secrets popover (9.5), under the pane's header at its right end, as the header's menus.
        let sec = secrets::pop_for(&self.id, cx);
        self.sec_shown = sec.is_some();
        // Under the key (its right edge at the key's, 4 below), or, the key in
        // "…", under the header's end; no header known: under the body's top.
        let at = match crundi_workbench::secrets_spot(cx, &format!("live:{}", self.id)) {
            Some((_, Some(k))) if k.size.width > px(0.) => point(k.right(), k.bottom() + T::S_1),
            Some((h, _)) if h.size.width > px(0.) => point(h.right() - T::S_1, h.bottom() + T::S_1),
            _ => point(self.origin.x + self.width - T::S_1, self.origin.y + self.height - self.panel_h.max(self.height) + T::S_1),
        };
        let sec = sec.map(|v| deferred(anchored().anchor(gpui::Anchor::TopRight).position(at).snap_to_window_with_margin(T::S_2).child(v)).with_priority(1));

        let col = div().relative().flex().flex_col().w_full().max_w(T::FULL_CHAT_W + T::S_2 * 2.).mx_auto().px(T::S_2).pb(T::S_2).gap(T::S_1)
            .children(voice::vline(self, cx))
            .children(crate::band::place(&self.id.clone(), window, cx))
            .children(queue::render(self, cx))
            .children(later::rows(self, window, cx))
            .children(attach::rows(self))
            .children(alert)
            .child(the_box)
            .child(measure);
        div().w_full()
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" && this.later.list_open { later::close_list(this, cx); cx.stop_propagation(); }))
            .child(col).children(list).children(sec)
    }
}

// ─── The chat area's hooks ───

/// The driver's composer actions, for the focused chat's composer.
pub fn test_ui_for(c: &Entity<Composer>, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    c.update(cx, |c, cx| c.test_ui(name, args, window, cx))
}

/// Files dropped from the system on a chat pane (the pane's body).
pub fn os_drop(c: &Entity<Composer>, paths: Vec<std::path::PathBuf>, cx: &mut App) {
    if parked_shut(c, cx) { return; }
    attach::drop_files(c, paths, false, cx);
}

/// A drop on a parked pane's card (not peeking): "Resume this pane first,
/// then drop it in" (the web's); peeking, the chat takes it.
fn parked_shut(c: &Entity<Composer>, cx: &mut App) -> bool {
    use crundi_workbench::parked::DROP_PARKED;
    let id = c.read(cx).id.clone();
    let shut = crate::log_of(cx, &id).is_some_and(|l| l.read(cx).hides_composer());
    if shut { toast(cx, DROP_PARKED, false); }
    shut
}

/// A reference dragged from another panel ("[File Path: …]") dropped on a
/// chat pane: in at the box's caret, spaced; the pane takes the focus and a
/// toast says "Added to chat" (the web's insertRefToTarget → insertText).
pub fn ref_drop(c: &Entity<Composer>, text: &str, cx: &mut App) {
    if text.is_empty() || parked_shut(c, cx) { return; }
    attach::insert_text(c, text, cx);
    let key = format!("live:{}", c.read(cx).id);
    if let Some(wb) = crundi_workbench::workbench(cx) { wb.update(cx, |w, cx| w.focus_key(&key, cx)); }
    toast(cx, "Added to chat", false);
}

/// The composer's part of the head's "…" (`Composer::head_rows`).
pub(crate) struct HeadRows { pub scheduled: usize, pub keys_folded: bool, pub meter_folded: bool, pub ctx: w::Ctx, pub ctrl: bool, pub exited: bool }
