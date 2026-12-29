//! Cru's screen, floating (crundi-voice.js markup, render, renderChat, drawMenu; src/design-system/cru.css;
//! redesign-8-3.md 6): 10 in from the left under the top bar's mark, 400 x min(600, 100vh - 60); 580 x 760 with a
//! live screen; Full view min(1000, 100vw - 20). Her own edge (`line_2`), radius 16 and shadow; `bg0` inside.
//!
//! - The header (48): her head 20, "Cru", the state's dot and word (Listening, Thinking, Speaking, Waking, Asleep;
//!   Ready in keyboard mode; Unavailable, Offline), then the admin shield, her voice off, Normal view (Full view),
//!   "…" (its dot while there is news) and close. In the chat view a glow of the state's colour behind it.
//! - "…" (`w::menu_card`, drawn in her layer, over every dialog): what she cost this month (a note), Chat view
//!   (ticked), Cru's voice off (a switch: the menu stays), Compact the conversation (asks first, under the header).
//! - The voice view: the field (`cru_field.rs`, a leaf with its own frames under the one gate) or the live screen in
//!   its place; the words: what was heard "in quotes" (`t3`) with its cross, what is queued, the reply (16, four
//!   lines, then a Chat view button), the detail folded under it (Details), Yes and No, the note, Resend. The hint
//!   under them: "Say Hey Cru, or hold the mic or Ctrl Space to talk", while held what letting go does.
//! - The chat view: the live screen above, the conversation (days, his on the right on `bg3`, hers across the
//!   column with its time and the speaker; media and cards; Resend; what is queued and being heard, faded).
//! - The bar (`cru_bar.rs`): Attach and Keyboard at the left, the mic in the middle, Chat view and Stop listening at
//!   the right; in keyboard mode Back to voice, Attach and the typing box with Send (Stop while a typed turn runs).
//!
//! It renders from its own copy (`Copy`, rule 1) of the logic's state, taken in `pump` and compared: it notifies only
//! when the copy changed. Closed, the copy is the empty one. Nothing here asks for frames: the field and the mic
//! move by `cru_field::moving` alone. Kid mode (cru_kid_ui.rs) draws the kid screen from this screen's copy.

use crate::cru_bar::MicView;
use crate::cru_field::{FieldIn, FieldView};
use crate::cru_kid_ui::Kid;
use crate::{cru, cru_blocks, cru_field, cru_frame::CruFrame, cru_kid, cru_kid_ui, cru_screen};
use crundi_core::cru_rings::{self, Rings, RingsIn};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::Value;
use std::time::{Duration, Instant};

/// One message of the chat view: mine or Cru's, its text, its detail, its time (ms), its media, lost.
#[derive(Clone, PartialEq)]
pub(crate) struct Turn { mine: bool, text: String, show: String, at: f64, media: Vec<Value>, lost: bool, key: String, workings: Vec<Value> }

/// What the screen draws (rule 1): a copy of the logic's state, taken in `pump` when it changed. Closed, it is the
/// default (nothing drawn).
#[derive(Clone, PartialEq, Default)]
pub(crate) struct Copy {
    pub open: bool,
    pub kid: Option<Kid>,
    pub phase: String, pub reply: String, pub detail: String, pub notice: String, pub question: bool,
    pub keyboard: bool, pub voice_off: bool, pub chat_view: bool, pub more: bool, pub unavailable: String,
    pub menu: bool, pub confirm: bool, pub interim: String, pub heard: String, pub unread: bool, pub saying: String,
    pub att: Vec<cru::Att>, pub admin: bool,
    /// The PC lock is on: no chat view, no chat or attach button (.crv.locked; the web's chatOn() is false then).
    pub locked: bool,
    /// The usage dialog her rings opened is over her (she is drawn under the dialogs till it closes).
    pub under: bool,
    pub turns: Vec<Turn>, pub pending_len: usize,
    pub queued: String, pub hearing: String, pub can_cancel: bool, pub cancellable: bool,
    /// The words heard, as the header line under the field shows them (cru::words: in quotes, or the invitation).
    pub words: String,
    pub cells: Vec<cru::Cell>,
    /// What she cost this month (the menu's note).
    pub spend: String,
    /// The live screen: what is up, a page in the frame, Cru's full view.
    pub screen: Option<Value>, pub target: bool, pub full: bool, pub folded: bool,
    /// The push-to-talk shortcut's keys.
    pub ptt: String,
    /// A video on the live screen is playing (the kid screen's "Talk to Cru").
    pub video: bool,
    /// The last turn was lost: Resend beside the note (C13).
    pub resend: bool,
    /// The detail under the reply opened; the mic held ("held", "cancel").
    pub detail_open: bool,
    pub hold: &'static str,
    /// The turn under way's steps (its key), and the Workings rows and step results opened.
    pub running: Option<(String, Vec<Value>)>,
    pub open_w: Vec<String>,
    pub open_step: Vec<String>,
    pub open_d: Vec<String>,
    /// Docked at the moment, and why she floats when docking was asked (the dock button's words).
    pub dock: bool,
    pub why: crundi_core::cru_forms::Why,
}

impl Copy {
    fn take() -> Copy {
        if !cru::with(|c| c.open) { return Copy::default(); }
        let kid = cru_kid::on().then(|| cru_kid::with(|k| Kid { paused: k.paused, muted: k.muted, pin: k.pin_at.is_some(), pin_len: k.pin.len(), pin_err: k.pin_err.clone() }));
        let turns = cru::turns().into_iter().map(|(mine, text, show, at, media, lost, key, workings)| Turn { mine, text, show, at, media, lost, key, workings }).collect();
        let (screen, target, folded) = cru_screen::with(|s| (s.screen.clone(), !s.target.is_empty(), s.folded));
        // A new detail starts folded.
        cru::with(|c| if c.detail != c.detail_was { c.detail_was = c.detail.clone(); c.detail_open = false; });
        let mut c = cru::with(|c| Copy {
            open: true, kid,
            phase: cru::shown_phase(c), reply: c.reply.clone(), detail: c.detail.clone(), notice: c.notice.clone(), question: !c.question.is_empty(),
            keyboard: c.keyboard, voice_off: c.voice_off, chat_view: c.chat_view && !crate::pclock::on(), more: c.more, unavailable: c.unavailable.clone(),
            locked: crate::pclock::on(),
            under: c.usage_over,
            menu: c.menu, confirm: c.confirm, interim: c.interim.clone(), heard: c.heard.clone(), unread: c.unread > 0, saying: c.saying.clone(),
            att: c.att.clone(), admin: c.settings.get("adminMode").and_then(|a| a.as_bool()) == Some(true),
            turns, pending_len: c.pending.len(),
            queued: cru::queued(c), hearing: cru::hearing(c), can_cancel: cru::can_cancel(c), cancellable: !c.no_cancel,
            screen, target, full: false, folded, detail_open: c.detail_open, hold: c.hold,
            running: cru::running_steps(c), open_w: { let mut v: Vec<String> = c.open_w.iter().cloned().collect(); v.sort(); v }, open_step: { let mut v: Vec<String> = c.open_step.iter().cloned().collect(); v.sort(); v }, open_d: { let mut v: Vec<String> = c.open_d.iter().cloned().collect(); v.sort(); v },
            dock: c.form == crundi_core::cru_forms::Form::Dock && !cru_kid::on(), why: c.why,
            ..Default::default()
        });
        c.full = cru_screen::full();
        c.video = cru_screen::video_playing();
        c.resend = cru::with(|k| k.lost && k.notice == cru::LOST && k.phase != "think");
        c.words = cru::words();
        c.cells = cru::cells();
        c.spend = cru::spend_line();
        c.ptt = crundi_shell::ptt::label(&crundi_shell::ptt::get());
        c
    }
}

/// The usage rings from the top bar's store (drawRings): worked out on a new sample only.
fn rings_of(u: &crundi_shell::Usage) -> Rings {
    let side = |k: &str| u.usage.as_ref().and_then(|(v, _)| v.get(k)).filter(|w| w.get("utilization").is_some_and(|x| x.is_number()))
        .map(|w| cru_rings::Window { used: w["utilization"].as_f64().unwrap_or(0.), resets_at: w.get("resetsAt").and_then(crundi_core::pace::to_ms) });
    let (updated_at, stale) = u.age();
    let now = (crundi_core::time::now_secs() * 1000.) as i64;
    cru_rings::cru_rings(&RingsIn { five: side("fiveHour"), week: side("week"), now, updated_at, stale: stale.is_some(), error: stale })
}

pub struct CruScreen {
    /// Keyboard mode's typing box (made with the window: `attach`).
    pub(crate) input: Option<Entity<w::TextareaState>>,
    /// The kid screen's PIN box (the shared masked input, as the PC lock's).
    pub(crate) pin_in: Option<Entity<w::InputState>>,
    frame: Entity<CruFrame>,
    /// The field and the mic: leaves of their own, moving by the one gate.
    fieldv: Entity<FieldView>,
    micv: Entity<MicView>,
    pub(crate) focus: FocusHandle,
    shown: bool,
    /// The chat view's virtualised list (C11) and what each of its rows last showed (a change is measured again).
    list: ListState,
    row_sigs: Vec<u64>,
    /// How many turns it last drew, and the jump button's dot (a new one came while up the list).
    count: usize,
    jump_new: bool,
    /// The live screen's box, scrolled when its blocks are taller (its scrollbar reads it), and what the bar was
    /// last drawn for.
    scr_scroll: ScrollHandle,
    scr_seen: std::cell::Cell<(f32, f32)>,
    pub(crate) start: Instant,
    /// What had the keys before Cru opened.
    prev: Option<FocusHandle>,
    /// The copy it draws, the usage rings, the microphone's level (the kid screen's, read each of its frames).
    pub(crate) copy: Copy,
    rings: Rings,
    pub(crate) level: f32,
    /// A kid screen's frame is asked for (at most T::ANIM_FPS).
    frame_due: bool,
    /// The keyboard was on at the last pump (its box takes the keys as it turns on).
    kb: bool,
    /// Full view's button and the header's Normal view, and whether the last picture was the full view: the keys move
    /// from one to the other as it changes (the web's crv-scr-full and crv-fullx).
    full_b: FocusHandle,
    normal_b: FocusHandle,
    was_full: bool,
    /// The window the boxes were made in (a window the tray's × closed and Open made again gets boxes of its own).
    win: Option<AnyWindowHandle>,
    _subs: Vec<Subscription>,
}

impl CruScreen {
    /// The chat's list: its end followed; the top reached asks for older ones (once at a time).
    fn chat_list() -> ListState {
        let l = ListState::new(0, ListAlignment::Top, T::LOG_OVERDRAW);
        l.set_follow_mode(FollowMode::Tail);
        l.set_scroll_handler(|e: &ListScrollEvent, _, _| if e.is_scrolled && e.visible_range.start == 0 { cru::older_on_top(); });
        l
    }

    /// Made at the area's init (no window yet): the overlay is registered before the Shell is made.
    pub fn new(cx: &mut Context<Self>) -> Self {
        let frame = cx.new(CruFrame::new);
        let fieldv = cx.new(FieldView::new);
        let micv = { let f = fieldv.clone(); cx.new(|cx| MicView::new(f, cx)) };
        let stores = crundi_shell::stores(cx);
        let rings = rings_of(stores.usage.read(cx));
        // The top bar's usage: the rings (drawn again only when they changed).
        let sub = cx.observe(&stores.usage, |this: &mut Self, u, cx| {
            let r = rings_of(u.read(cx));
            if r == this.rings { return; }
            this.rings = r;
            if this.copy.open { this.feed(cx); }
        });
        // The client's own connection: her socket waits while the server is gone and comes back with it (cru::link).
        cru::link(stores.session.read(cx).online);
        let link = cx.observe(&stores.session, |_: &mut Self, s, cx| cru::link(s.read(cx).online));
        CruScreen { input: None, pin_in: None, frame, fieldv, micv, focus: cx.focus_handle(), shown: false, list: Self::chat_list(), row_sigs: vec![], count: 0, jump_new: false, scr_scroll: ScrollHandle::new(), scr_seen: Default::default(),
            start: Instant::now(), prev: None, copy: Copy::default(), rings, level: 0., frame_due: false, win: None, kb: false, full_b: cx.focus_handle(), normal_b: cx.focus_handle(), was_full: false, _subs: vec![sub, link] }
    }

    /// The window opened: the typing box (Enter sends; Shift+Enter is a new line).
    pub fn attach(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let win = window.window_handle();
        if self.win == Some(win) { return; }
        self.win = Some(win);
        // (The first two are the usage and connection watches, made with the view; the rest heard the old window.)
        self._subs.truncate(2);
        self.prev = None;
        // What may move her (cruRefit): the window resized, the drawer opened, closed or resized, the rail folded.
        // (Deferred: the refit updates this view.)
        self._subs.push(cx.observe_window_bounds(window, |_, window, cx| if cru::with(|c| c.open) { window.defer(cx, crate::cru_dock::refit); }));
        let nav = crundi_shell::stores(cx).nav;
        self._subs.push(cx.observe_in(&nav, window, |_, _, window, cx| if cru::with(|c| c.open) { window.defer(cx, crate::cru_dock::refit); }));
        let input = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, 4).placeholder("Type to Cru"));
        self._subs.push(cx.subscribe_in(&input, window, |_, st, ev: &w::InputEvent, window, cx| match ev {
            w::InputEvent::PressEnter { shift: false, .. } => {
                let t = st.read(cx).value().to_string();
                st.update(cx, |s, cx| s.set_value("", window, cx));
                crundi_chat::composer::drafts::keep(cx, DRAFT, "");
                cru::utter(&t, true);
            }
            // What is typed is kept (C12): over a close and a restart, never the kid screen's.
            w::InputEvent::Change if !cru_kid::on() => { let t = st.read(cx).value().to_string(); crundi_chat::composer::drafts::keep(cx, DRAFT, &t); }
            _ => {}
        }));
        // The box out of its paint layer while it has the caret.
        let fh = input.read(cx).focus_handle(cx);
        self._subs.extend(w::watch_focus(&fh, window, cx));
        self.input = Some(input);
        // The kid PIN: digits, eight at most; Enter tries it; typing is the pad's keys.
        let pin = cx.new(|cx| w::InputState::new(window, cx).masked(true).validate(|s, _| s.chars().count() <= 8 && s.chars().all(|c| c.is_ascii_digit())));
        self._subs.push(cx.subscribe_in(&pin, window, |_, st, ev: &w::InputEvent, _, cx| match ev {
            w::InputEvent::PressEnter { .. } => cru_kid::pin_try(),
            w::InputEvent::Change => cru_kid::set_pin(&st.read(cx).value()),
            _ => {}
        }));
        self.pin_in = Some(pin);
    }

    fn retake(&mut self, cx: &mut Context<Self>) {
        let c = Copy::take();
        if c != self.copy { self.copy = c; cx.notify(); }
        self.feed(cx);
    }

    /// The field and the mic are told what they show (they draw again only when it changed, and move by the gate).
    fn feed(&mut self, cx: &mut Context<Self>) {
        let c = &self.copy;
        let un = !c.unavailable.is_empty();
        let full = c.full && c.screen.is_some();
        let chat = c.open && (c.chat_view || c.dock) && !full && c.kid.is_none();
        let inp = if !c.open || c.kid.is_some() { FieldIn::default() } else {
            FieldIn {
                st: cru::tone(&c.phase, un).into(), phase: if un { "ended".into() } else { c.phase.clone() },
                field: !chat && c.screen.is_none(), chat, mic: !c.keyboard,
                cells: c.cells.clone(), rings: Some(self.rings.clone()), frozen: cru_field::frozen(),
            }
        };
        let tap_only = c.keyboard || c.kid.is_some();
        self.fieldv.update(cx, |f, cx| f.set(inp, cx));
        self.micv.update(cx, |m, _| m.set_tap_only(tap_only));
    }

    /// After each pump: the copy taken again when the logic said something changed; opened, it takes the keys (the
    /// box in keyboard mode); the frame draws again when its page moved; his voice wakes the field's frames.
    pub fn pump(&mut self, dirty: bool, window: &mut Window, cx: &mut Context<Self>) {
        if dirty { self.retake(cx); }
        let (open, kb) = (self.copy.open, self.copy.keyboard);
        if open {
            self.level = cru::with(|c| c.level);
            if !cru_field::running() { self.fieldv.update(cx, |f, cx| f.wake(cx)); }
        }
        if open != self.shown {
            self.shown = open;
            if open {
                self.prev = window.focused(cx).filter(|f| f != &self.focus);
                self.row_sigs.clear();
                // The draft back in the box (draftGet), not on the kid screen.
                if self.copy.kid.is_none() && let Some(i) = self.input.clone() && i.read(cx).value().is_empty() && let Some(t) = crundi_chat::composer::drafts::kept(cx, DRAFT) {
                    i.update(cx, |s, cx| s.set_value(t, window, cx));
                }
                // Docked she is a column beside the page: the keys stay where they are (focusIn).
                // Opened by hovering, the keys stay where they are too; else the field when typing, or the mic (focusIn).
                if self.copy.dock || cru::with(|c| c.how == "hover") {} else if kb && self.copy.kid.is_none() { self.focus_box(window, cx); }
                else if self.copy.kid.is_none() { let f = self.micv.read(cx).focus.clone(); window.focus(&f, cx); } else { window.focus(&self.focus, cx); }
            } else if let Some(f) = self.prev.take() {
                // Back to what had the keys (a chat's composer, as the web). Gone meanwhile, the shell's focus-lost
                // rule gives them to the window's root.
                window.focus(&f, cx);
            }
            cx.notify();
        }
        // The keyboard turned on: the box takes the keys (as the web's setKeyboard); off, Cru's screen has them.
        if open && kb != self.kb && self.copy.kid.is_none() {
            if kb { self.focus_box(window, cx); } else if self.input.as_ref().is_some_and(|i| i.read(cx).focus_handle(cx).is_focused(window)) { window.focus(&self.focus, cx); }
        }
        self.kb = kb;
        if open { self.frame.update(cx, |f, cx| f.pump(cx)); }
        // The kid PIN box shows what the pad typed; it takes the keys as it opens.
        if let Some(i) = self.pin_in.clone() {
            let (shown, pin) = cru_kid::with(|k| (k.pin_at.is_some(), k.pin.clone()));
            if shown && i.read(cx).value() != pin.as_str() { i.update(cx, |s, cx| s.set_value(pin, window, cx)); }
            let f = i.read(cx).focus_handle(cx);
            if shown && !f.is_focused(window) && dirty { window.focus(&f, cx); }
        }
    }

    /// Her form changed (cru_dock::refit): the live session moves as it is (setForm); docked, her chat is loaded if it
    /// was not, and it starts at its end.
    pub(crate) fn form_changed(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        if crate::cru_dock::docked() && cru::with(|c| c.turns.is_empty()) { cru::load_chat(); }
        self.row_sigs.clear();
        cx.notify();
    }

    /// The kid screen's next frame, at most T::ANIM_FPS: asked only by a kid screen that moves (cru_field::moving).
    pub(crate) fn next_frame(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.frame_due { return; }
        self.frame_due = true;
        let every = Duration::from_secs_f32(1. / T::ANIM_FPS);
        cx.spawn_in(window, async move |this, cx| {
            cx.background_executor().timer(every).await;
            let _ = this.update(cx, |this, cx| {
                this.frame_due = false;
                if this.copy.open { this.level = cru::with(|c| c.level); cx.notify(); }
            });
        }).detach();
    }

    /// Keyboard mode's box takes the keys (the web focuses it as it opens).
    pub(crate) fn focus_box(&self, window: &mut Window, cx: &mut Context<Self>) { if let Some(i) = &self.input { i.update(cx, |s, cx| s.focus(window, cx)); } }

    /// Docked, Esc gives the keys back to the workbench (cruFocusWorkbench, C20): to what had them before she took
    /// them, else they leave her (the shell's root has them, and the window's own keys work).
    fn focus_workbench(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        match self.prev.clone() { Some(f) => window.focus(&f, cx), None => window.blur(cx) }
    }

    /// The mic is held (Esc lets it go, cancelled).
    fn held(&self, cx: &App) -> bool { self.micv.read(cx).held() }

    /// The live screen's panel (.crv-scr): its head (the title; Fold the panel in the chat view; Full view; Close the
    /// panel) and its body (blocks, then the frame). In Cru's full view and on the kid screen, no head; folded (the
    /// chat view), the head alone.
    pub(crate) fn screen_panel(&self, full: bool, kid: bool, chat: bool, window: &mut Window, cx: &mut Context<Self>) -> Option<Div> {
        let scr = self.copy.screen.as_ref()?;
        let title = scr.get("title").and_then(|t| t.as_str()).unwrap_or("").to_string();
        let video = scr.get("video").is_some();
        let target = self.copy.target;
        let folded = chat && !full && self.copy.folded;
        let blocks = scr.get("blocks").and_then(|b| b.as_array()).cloned().unwrap_or_default();
        let head = div().flex().flex_none().items_center().gap(T::S_1).pb(T::S_2)
            .child(div().flex_1().min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(title))
            .when(chat, |d| d.child(w::icon_button("cru-scr-min", IconName::ChevronUp, "Fold the panel").on_click(|_, _, _| cru_screen::fold())))
            .when(!video, |d| d.child(w::ico_button("cru-full", crundi_theme::Ico::Maximize, "Full view: Cru's screen over the whole area").track_focus(&self.full_b).on_click(|_, _, _| cru_screen::full_view())))
            .child(w::icon_button("cru-scr-x", IconName::X, "Close the panel").on_click(|_, _, _| cru_screen::close_screen()));
        // (.crv-scr: it fills the room in the voice view, Full view and docked (300 high there); in the chat view it is
        // as tall as it holds, 42vh at most. .crv-scr-b: the blocks in a box, 12 in, the line's edge, bg2, 13 at 1.5,
        // scrolled when they are taller.)
        let grow = full || kid || !chat || self.copy.dock;
        let mut body = div().flex().flex_col().gap(T::S_2).min_h_0().when(grow, |d| d.flex_1());
        if !blocks.is_empty() {
            let bx = div().id("cru-blocks").flex().flex_col().min_h_0().overflow_y_scroll().track_scroll(&self.scr_scroll).when(grow, |d| d.flex_1())
                .when(!kid, |d| d.p(T::S_3).rounded(T::R_CARD).bg(T::bg2()).border_1().border_color(T::line()).text_size(T::TX).line_height(relative(1.5)))
                .child(cru_blocks::blocks(&blocks, kid));
            // Its scrollbar (the web's 6 px one), inside the edge, shown only when the blocks are taller than the box.
            let h = &self.scr_scroll;
            let (vh, max, off) = (f32::from(h.bounds().size.height), f32::from(h.max_offset().y).max(0.), -f32::from(h.offset().y));
            // (Measured as the last frame laid it out: once more when that changed, then still.)
            if self.scr_seen.get() != (vh, max) { self.scr_seen.set((vh, max)); window.request_animation_frame(); }
            let (h2, me) = (h.clone(), cx.entity_id());
            let bar = (!kid).then(|| w::scrollbar("cru-blocks-bar", true, vh, vh + max, off, px(0.), window, cx, move |to, _, cx| {
                h2.set_offset(point(px(0.), -px(to.clamp(0., max)))); cx.notify(me);
            })).flatten().map(|b| div().absolute().top(T::CRV_SCR_BAR_IN).bottom(T::CRV_SCR_BAR_IN).right(T::CRV_SCR_BAR_IN).w(T::CRV_BAR_W).child(b));
            body = body.child(div().relative().flex().flex_col().min_h_0().when(grow, |d| d.flex_1()).child(bx).children(bar));
        }
        if target { body = body.child(div().when(grow, |d| d.flex_1().min_h_0()).when(!grow, |d| d.h(T::CRU_SCREEN_H)).child(self.frame.clone())); }
        Some(div().flex().flex_col().min_h_0().when(grow, |d| d.flex_1()).when(!kid && !full, |d| d.child(head)).when(!folded, |d| d.child(body)))
    }
}

/// The state's word in the header (render: STATE_WORD; Ready while keyboard mode waits for typing).
pub fn head_word(phase: &str, unavailable: bool, keyboard: bool) -> &'static str {
    match cru::tone(phase, unavailable) {
        "problem" => "Unavailable",
        "offline" => "Offline",
        "listen" | "start" if keyboard => "Ready",
        "listen" => "Listening",
        "think" => "Thinking",
        "speak" => "Speaking",
        "start" => "Waking",
        _ => "Asleep",
    }
}

/// The hint's words while the mic is held (HOLD_WORDS).
pub fn hold_words(k: &str) -> &'static str {
    match k { "held" => "Listening while held: let go to send, slide away to cancel", "cancel" => "Let go to cancel", _ => "" }
}

/// The menu's rows (drawMenu): what she cost (a note), Chat view (ticked; "(new)" while there is news), Cru's voice
/// off (a switch), Compact. Full view has no Chat view.
pub fn menu_rows(spend: &str, chat: bool, voice_off: bool, unread: bool, full: bool) -> Vec<w::MenuRow> {
    let mut rows = vec![];
    if !spend.is_empty() { rows.push(w::MenuRow::note(spend.to_string())); }
    if !full {
        let new = unread && !chat;
        let r = w::MenuRow::item("chat", if new { "Chat view (new)" } else { "Chat view" }).icon(IconName::MessageSquare).on(chat);
        rows.push(if spend.is_empty() { r } else { r.sep() });
    }
    rows.push(w::MenuRow::item("quiet", "Cru's voice off").icon(IconName::VolumeX).switch(voice_off));
    rows.push(w::MenuRow::item("compact", "Compact the conversation").icon(IconName::Archive));
    rows
}

impl CruScreen {
    /// The header (.crv-head, 48; 12 16 0 16).
    fn head(&self, c: &Copy, word: &'static str, dot: Hsla, full: bool, chat: bool) -> Stateful<Div> {
        let news = c.unread && !chat;
        // Docked, the 40 of the tab band is her header (.shl-cru-dock .crv-head).
        let form = if c.dock { crundi_core::cru_forms::Form::Dock } else { crundi_core::cru_forms::Form::Float };
        let (dock_ico, dock_tip, dock_ok) = crate::cru_dock::button(form, c.why);
        div().id("cru-head").relative().flex().flex_none().items_center().gap(T::S_2).map(|d| if c.dock { d.h(T::SHL_TABS) } else { d.h(T::CRV_HEAD_H).pt(T::S_3) }).px(T::S_4)
            // The chat view's glow: the state's colour at 22% fading out from the header's top middle.
            .when(chat, |d| d.child(canvas(|_, _, _| {}, move |b, _, window, _| {
                let c0 = point(b.center().x, b.origin.y);
                w::radial_glow(window, c0, f32::from(b.size.width) / 2., dot, 0.22);
            }).absolute().left_0().right_0().top_0().h(px(96.))))
            .child(div().id("cru-mark").child(w::brand_head(T::CRV_MARK)))
            .child(div().flex_none().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child("Cru"))
            .child(div().id("cru-state").flex().items_center().gap(px(6.)).min_w_0().text_size(T::TX_META).text_color(T::t2()).whitespace_nowrap().overflow_hidden()
                .child(div().flex_none().size(T::DOT_DS).rounded_full().bg(dot))
                .child(div().truncate().child(word)))
            .child(div().flex_1().min_w_0())
            .when(c.admin, |d| d.child(div().id("cru-admin").flex().flex_none().items_center().justify_center().size(T::H_SM).rounded(T::R_CTL).text_color(T::bad())
                .child(w::icon(IconName::ShieldAlert, T::IC_ROW + px(1.)))
                .child(w::find::label_mark("Admin mode is on"))
                .tooltip(w::tooltip("Admin mode is on: Cru can run any command on the server. Turn it off in Settings, or say \"admin mode off\"."))))
            .when(c.voice_off, |d| d.child(div().id("cru-voff").flex().flex_none().text_color(T::t3()).child(w::icon(IconName::VolumeX, T::IC_ROW + px(1.)))
                .child(w::find::label_mark("Cru's voice is off"))
                .tooltip(w::tooltip("Cru's voice is off: she answers in writing. Turn it on in the menu"))))
            .when(full, |d| d.child(w::small_ico_button("cru-normal", "Normal view", crundi_theme::Ico::Minimize, w::Kind::Default).track_focus(&self.normal_b).tooltip("Back to the normal view")
                .on_click(|_, _, _| cru_screen::normal_view())))
            // Dock or Float (dockButton): unavailable, with its reason, while there is no room.
            .child(w::ico_button("cru-dockb", dock_ico, dock_tip).when(!dock_ok, |b| b.opacity(T::O_OFF))
                .on_click(|_, window, cx| crate::cru_dock::toggle(window, cx)))
            .child(div().relative().flex_none().child(w::icon_button("cru-more", IconName::Ellipsis, "More")
                .on_click(|_, _, _| cru::menu_toggle()))
                .when(news, |d| d.child(div().absolute().top(T::S_1).right(T::S_1).p(T::S_05).rounded_full().bg(T::bg0()).child(div().size(T::DOT_DS).rounded_full().bg(T::cru_listen()))))
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation()))
            .child(w::icon_button("cru-x", IconName::X, "Close (Esc)").on_click(|_, _, _| cru::close()))
    }

    /// The chat view's conversation (renderChat, C11): a virtualised list like the chat log's, one row a turn (a day's
    /// marker before its first), then a row for what is live (thinking, queued, being heard, Yes and No, a note).
    /// Following the end it keeps it in view; up the list it keeps its place, a new turn lights the jump's dot, and the
    /// top reached asks for older ones, put above with the place kept.
    fn chat(&mut self, phase: &str, interim: &str, more: bool, saying: &str, window: &mut Window, cx: &mut Context<Self>) -> Stateful<Div> {
        // A picture that loaded takes its own height: its row is measured again (media.rs notifies this view).
        let pics = crundi_chat::log::media::state(CRU_MEDIA, cx)["pics"].to_string();
        self.sync_rows(phase, interim, more, saying, &pics);
        let dist = self.chat_dist();
        if dist < 60. { self.jump_new = false; }
        // "Go to the newest message" (the chat log's own button and rule: beyond max(240, a third of the height)).
        let view_h = f32::from(self.list.viewport_bounds().size.height);
        let jump = crundi_chat::log::prose::shown(dist, view_h).then(|| div().absolute().bottom(T::S_3).left_0().right_0().flex().justify_center()
            .child(w::log_jump("cru-jump", self.jump_new).child(w::find::label_mark("Go to the newest message")).tooltip(w::tooltip("Go to the newest message"))
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .on_click(cx.listener(|this, _, _, cx| { this.jump_new = false; this.list.set_follow_mode(FollowMode::Tail); cx.notify(); }))));
        cru::with(|c| c.jump = serde_json::json!({ "shown": jump.is_some(), "new": self.jump_new, "dist": dist }));
        let lst = list(self.list.clone(), cx.processor(|this, ix: usize, window, cx| this.chat_row(ix, window, cx))).size_full().pt(T::S_3).px(T::S_4).pb(T::S_2);
        // Its scrollbar, as the web's chat has (the shared one, shown only when the conversation is longer than the view).
        let (vh, max, off) = (self.list.viewport_bounds().size.height, self.list.max_offset_for_scrollbar().y.max(px(0.)), -self.list.scroll_px_offset_for_scrollbar().y);
        let (l, me) = (self.list.clone(), cx.entity_id());
        let bar = w::scrollbar("cru-chat-bar", true, vh.into(), (vh + max).into(), off.into(), px(0.), window, cx, move |to, _, cx| { l.set_offset_from_scrollbar(point(px(0.), px(-to))); cx.notify(me); })
            .map(|bar| div().absolute().top_0().bottom_0().right(T::CRV_BAR_EDGE).w(T::CRV_BAR_W).child(bar));
        div().id("cru-chat-box").relative().flex().flex_col().flex_1().min_h_0().w_full()
            .child(div().id("cru-chat").relative().flex_1().min_h_0().w_full().child(lst).children(bar))
            .children(jump)
    }

    /// How far the list is from its end, in pixels.
    fn chat_dist(&self) -> f32 {
        let max = f32::from(self.list.max_offset_for_scrollbar().y);
        let off = -f32::from(self.list.scroll_px_offset_for_scrollbar().y);
        (max - off).max(0.)
    }

    /// The rows the list holds, told to it: a turn that changed is measured again, older ones put above keep the
    /// place, a new one at the end is followed while following (or lights the dot), his own always.
    fn sync_rows(&mut self, phase: &str, interim: &str, more: bool, saying: &str, pics: &str) {
        use std::hash::{Hash, Hasher};
        let hash = |f: &dyn Fn(&mut std::collections::hash_map::DefaultHasher)| { let mut h = std::collections::hash_map::DefaultHasher::new(); f(&mut h); h.finish() };
        let now = (crundi_core::time::now_secs() * 1000.) as i64;
        let tz = chrono::Local;
        let c = &self.copy;
        let mut last_day = String::new();
        let mut sigs: Vec<u64> = Vec::with_capacity(c.turns.len() + 2);
        sigs.push(hash(&|h| more.hash(h)));
        for t in &c.turns {
            let day = crundi_core::days::label(&tz, t.at as i64, now);
            let marker = day != last_day;
            last_day = day.clone();
            let on = !t.mine && phase == "speak" && !t.text.is_empty() && t.text.trim() == saying.trim();
            let dk = format!("d{}", t.key);
            let running = c.running.as_ref().filter(|(k, _)| *k == t.key).map(|(_, s)| serde_json::Value::Array(s.clone()).to_string());
            sigs.push(hash(&|h| {
                (t.mine, &t.text, &t.show, t.at.to_bits(), t.lost, &t.key, marker.then_some(&day), on).hash(h);
                serde_json::Value::Array(t.media.clone()).to_string().hash(h);
                if t.media.iter().any(|m| m["kind"] != "card") { pics.hash(h); }
                serde_json::Value::Array(t.workings.clone()).to_string().hash(h);
                (c.open_w.contains(&t.key), c.open_step.iter().filter(|s| s.starts_with(&format!("{}:", t.key))).collect::<Vec<_>>(), c.open_d.contains(&dk), &running).hash(h);
            }));
        }
        sigs.push(hash(&|h| (phase == "think", interim, &c.queued, &c.hearing, c.cancellable, c.question, c.keyboard, &c.notice, c.resend, c.turns.is_empty()).hash(h)));
        let old = std::mem::take(&mut self.row_sigs);
        if old == sigs { self.row_sigs = old; return; }
        let first = old.is_empty();
        // What stayed at each end; the middle is told again.
        let pre = old.iter().zip(&sigs).take_while(|(a, b)| a == b).count();
        let suf = old.iter().rev().zip(sigs.iter().rev()).take_while(|(a, b)| a == b).count().min(old.len().min(sigs.len()) - pre);
        let (a, b) = (pre..old.len() - suf, sigs.len() - suf - pre);
        // The same rows changed (words streaming, a picture loaded): measured again in place, the place kept.
        if first { self.list.reset(sigs.len()); self.list.set_follow_mode(FollowMode::Tail); } else if a.len() == b { self.list.remeasure_items(a); } else { self.list.splice(a, b); }
        // A new turn at the end: his own takes the list to it; hers lights the dot while he reads up the list.
        let grew = c.turns.len() > self.count && !first && pre >= old.len().saturating_sub(1);
        if grew && c.turns.last().is_some_and(|t| t.mine) { self.list.set_follow_mode(FollowMode::Tail); self.jump_new = false; }
        else if grew && !self.list.is_following_tail() && self.chat_dist() > 60. { self.jump_new = true; }
        self.count = c.turns.len();
        self.row_sigs = sigs;
    }

    /// One row of the list: "Earlier messages" (0), a turn, or what is live (the last).
    fn chat_row(&mut self, ix: usize, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let n_turns = self.copy.turns.len();
        if ix == 0 {
            if !self.copy.more { return div().into_any_element(); }
            return div().flex().justify_center().pb(T::S_2).child(w::small_button("cru-older", "Earlier messages", None, w::Kind::Ghost).on_click(|_, _, _| cru::older())).into_any_element();
        }
        if ix > n_turns { return self.chat_tail().into_any_element(); }
        let n = ix - 1;
        let host = cx.entity().entity_id();
        let (phase, saying) = (self.copy.phase.clone(), self.copy.saying.clone());
        let Turn { mine, text, show, at, media, lost, key, workings } = self.copy.turns[n].clone();
        let now = (crundi_core::time::now_secs() * 1000.) as i64;
        let tz = chrono::Local;
        let day = crundi_core::days::label(&tz, at as i64, now);
        let prev_day = n.checked_sub(1).map(|p| crundi_core::days::label(&tz, self.copy.turns[p].at as i64, now));
        let mut row = div().flex().flex_col().gap(T::S_2).w_full().pb(T::S_2);
        if prev_day.as_ref() != Some(&day) && !day.is_empty() {
            row = row.child(div().id(("cru-day", n)).flex().justify_center().py(T::S_1).font_family(T::MONO_DS).text_size(T::TX_SMALL).font_weight(T::W_500).text_color(T::t3()).child(day));
        }
        let when = cru::when(at);
        if mine {
            row = row.child(div().flex().justify_end().w_full().child(me_bubble(("cru-me", n), text, Some(when), false)));
            // His turn's workings, right under his words: live while it runs, else finished (C10).
            match &self.copy.running {
                Some((k, steps)) if *k == key => { if let Some(wk) = workings_row(n, &key, steps, None, true, &self.copy) { row = row.child(wk); } }
                _ => if let Some(wk) = workings_row(n, &key, &workings, Some(at), false, &self.copy) { row = row.child(wk); },
            }
            // It never got an answer: said so in its place, and sent again from here (.crv-again).
            if lost { row = row.child(div().flex().w_full().child(resend_row(("cru-again", n)))); }
            return row.into_any_element();
        }
        let on = phase == "speak" && !text.is_empty() && text.trim() == saying.trim();
        let t2 = text.clone();
        let has_words = !text.is_empty() || !show.is_empty();
        if has_words {
            let say = (!t2.is_empty()).then(|| w::row_icon_button(("cru-say", n), IconName::Speech, if on { "Cru is saying this: tap to stop" } else { "Say it aloud" })
                .when(on, |b| b.text_color(T::cru_speak()))
                .on_click(move |_, _, _| if cru::with(|c| c.phase == "speak" && c.saying.trim() == t2.trim()) { cru::mic(); } else if cru::with(|c| c.phase == "listen" && c.interim.is_empty()) { cru::say(&t2, false); }));
            // What she showed, folded under her words as a Details row (detailRow), opened by turn; alone, open.
            let dk = format!("d{key}");
            let d_open = text.is_empty() || self.copy.open_d.iter().any(|k| *k == dk);
            let dk2 = dk.clone();
            let d_row = (!show.is_empty() && !text.is_empty()).then(|| fold_head(("cru-dt-c", n), "Details", detail_count(&show), d_open, false).mt(T::S_05).ml(-T::S_1)
                .on_click(move |_, _, _| cru::toggle_detail(&dk2)));
            row = row.child(div().id(("cru-reply", n)).w_full().text_size(px(15.)).line_height(relative(1.5)).text_color(T::t1())
                .when(!text.is_empty(), |d| d.child(text.clone()))
                .children(d_row)
                .when(!show.is_empty() && d_open, |d| d.child(div().id(("cru-d", n)).mt(px(6.)).text_size(T::TX).text_color(T::t1()).child(detail_md(("cru-d-md", n), show.clone()))))
                .child(div().flex().items_center().gap(T::S_2).min_h(T::H_PILL).mt(T::S_05).child(chat_time(when.clone()).mt_0()).child(div().flex_1()).children(say)));
        }
        // What the reply showed, under its words (.crv-mm): Cru's cards drawn with the live screen's blocks; the
        // rest with the chat's media drawing (crundi_chat's reply_media, its session's).
        if !media.is_empty() { row = row.child(reply_media(n, &media, (!has_words).then_some(when), host, window, cx)); }
        row.into_any_element()
    }

    /// The list's last row: she thinks, what is queued, what is being heard, Yes and No, a note; none at all yet.
    fn chat_tail(&self) -> Div {
        let c = &self.copy;
        let mut tail = div().flex().flex_col().gap(T::S_2).w_full();
        let mut any = !c.turns.is_empty();
        if c.phase == "think" {
            any = true;
            // Still dots, as the web's (.crv-typing): she is thinking.
            let dot = || div().size(T::DOT_DS).rounded_full().bg(T::t3());
            tail = tail.child(div().id("cru-typing").flex().gap(T::S_1).py(T::S_2).child(dot()).child(dot()).child(dot())
                .child(w::find::label_mark("Cru is thinking")));
        }
        // What is queued for next, then the words being heard: faded, each with its × (dropLive).
        let (queued, hearing, cancellable) = (c.queued.clone(), c.hearing.clone(), c.cancellable);
        let drop_x = |which: &'static str| w::row_icon_button(("cru-drop", which.len()), IconName::X, "Cancel this: it is not sent").on_click(move |_, _, _| cru::drop_live(which));
        if !queued.is_empty() {
            any = true;
            tail = tail.child(div().id("cru-queued").flex().w_full().justify_end().items_center().gap(px(6.)).child(drop_x("queued"))
                .child(me_bubble(("cru-queued-m", 0), queued, Some("Queued: Cru answers it next".into()), true)));
        }
        if !hearing.is_empty() {
            any = true;
            tail = tail.child(div().id("cru-hearing").flex().w_full().justify_end().items_center().gap(px(6.)).when(cancellable, |d| d.child(drop_x("hearing")))
                .child(me_bubble(("cru-hearing-m", 0), hearing, None, true)));
        }
        // A question's Yes and No, and a note, as under the voice view's reply.
        if c.question && c.phase != "think" { tail = tail.child(yes_no(c.keyboard)); }
        if !c.notice.is_empty() && !c.resend { tail = tail.child(div().id("cru-chat-note").text_size(px(12.5)).text_color(T::t2()).child(c.notice.clone())); }
        if !any { tail = tail.child(div().id("cru-empty").w_full().py(T::S_4).text_center().text_size(px(12.5)).text_color(T::t3()).child("No messages yet.")); }
        tail
    }

    /// Cru's latest words under its full view (.crv.full .crv-words): one short line, read, not said.
    fn full_words(c: &Copy) -> Stateful<Div> {
        div().id("cru-words").flex_none().w_full().max_h(T::CRU_FULL_WORDS_H).overflow_hidden().px(px(18.)).pt(T::S_1).text_center()
            .when(!c.reply.is_empty(), |d| d.child(div().mt(T::S_05).text_size(T::TX).text_color(T::t2()).child(c.reply.clone())))
    }

    /// The voice view's words (.crv-words): heard, queued, the reply, the detail, Yes and No, the note, Resend.
    fn words(c: &Copy, note: String, max_h: Pixels, line_chars: usize) -> Stateful<Div> {
        let (phase, reply, detail) = (c.phase.as_str(), c.reply.clone(), c.detail.clone());
        let qd = queued_line(c);
        // More than four lines: the chat view takes over (a button to it under the reply).
        let over = !reply.is_empty() && reply.chars().count() > line_chars * T::CRV_REPLY_LINES;
        let folded = !reply.is_empty() && !detail.is_empty();
        let open = !folded || c.detail_open;
        div().id("cru-words").flex().flex_col().items_center().flex_none().max_h(max_h).w_full().overflow_y_scroll().pt(T::S_3).px(T::S_6).pb(T::S_4).text_center()
            .child(div().id("cru-heard").flex().items_center().justify_center().gap(px(6.)).min_h(px(19.5)).text_size(T::TX).text_color(T::t3()).child(c.words.clone())
                .when(c.can_cancel, |d| d.child(w::row_icon_button("cru-cx", IconName::X, "Cancel what I said").on_click(|_, _, _| cru::cancel_words()))))
            .when(!qd.is_empty(), |d| d.child(div().id("cru-q").mt(T::S_1).text_size(T::TX_META).text_color(T::t2()).child(format!("Queued, answered next: “{qd}”"))))
            // (The column scrolls past its height; what is in it keeps its own height, never squeezed.)
            .when(!reply.is_empty(), |d| d.child(div().id("cru-reply").flex_none().mt(px(6.)).text_size(T::CRV_REPLY).line_height(relative(1.5)).text_color(T::t1()).line_clamp(T::CRV_REPLY_LINES).text_ellipsis().child(reply)))
            .when(over, |d| d.child(div().mt(T::S_1).child(w::small_button("cru-overb", "Chat view", Some(IconName::MessageSquare), w::Kind::Ghost).on_click(|_, _, _| cru::menu_pick("chat-view")))))
            .when(!detail.is_empty(), |d| d.child(div().id("cru-detail").flex_none().mt(T::S_2).flex().flex_col().items_center().w_full()
                .when(folded, |d| d.child(fold_head("cru-dt", "Details", detail_count(&detail), c.detail_open, false).w_auto().on_click(|_, _, _| cru::detail_toggle())))
                .when(open, |d| d.child(div().id("cru-detail-b").w_full().mt(T::S_1).max_h(px(240.)).overflow_y_scroll().px(T::S_3).py(px(10.)).rounded(T::R_CARD).bg(T::bg2()).border_1().border_color(T::line())
                    .text_left().text_size(T::TX).line_height(relative(1.5)).text_color(T::t1()).child(detail_md("cru-detail-md", detail.clone()))))))
            .when(c.question && phase != "think", |d| d.child(yes_no(c.keyboard)))
            .when(!note.is_empty() && !c.resend, |d| d.child(div().id("cru-note").mt(T::S_2).text_size(px(12.5)).text_color(T::t2()).child(note)))
            .when(c.resend, |d| d.child(div().mt(T::S_2).child(resend_row("cru-resend"))))
    }
}

/// A step's icon by its tool's name (STEP_ICON, the Android app's CruChat.icon).
pub fn step_icon(tool: &str) -> crundi_theme::Ico {
    use crundi_theme::Ico;
    let t = tool.to_lowercase();
    if t.is_empty() { return Ico::More; }
    let has = |ws: &[&str]| ws.iter().any(|w| t.contains(w));
    if has(&["kanban", "board", "card", "task"]) { Ico::Kanban }
    else if has(&["terminal", "command", "shell", "bash", "run"]) { Ico::Terminal }
    else if has(&["search", "find", "grep"]) { Ico::Search }
    else if has(&["web", "fetch", "browse", "url"]) { Ico::Globe }
    else if has(&["memory", "notebook", "note"]) { Ico::Book }
    else if has(&["schedule", "remind", "wake"]) { Ico::Clock }
    else if has(&["say", "speak", "message", "send"]) { Ico::MessageSquare }
    else if has(&["show", "screen", "image", "picture"]) { Ico::Image }
    else if has(&["service", "server"]) { Ico::Server }
    else if has(&["file", "read", "write"]) { Ico::FileText }
    else { Ico::Tool }
}

/// A finished step's value (stepValue): "failed", "1.2s" from a second, else "done"; "" while it runs.
pub fn step_value(s: &Value) -> String {
    if s["running"] == serde_json::json!(true) { return String::new(); }
    if s["ok"] == serde_json::json!(false) { return "failed".into(); }
    let ms = s["ms"].as_f64().unwrap_or(0.);
    if ms >= 1000. { format!("{:.1}s", ms / 1000.) } else { "done".into() }
}

fn plural(n: usize, one: &str) -> String { format!("{n} {one}{}", if n == 1 { "" } else { "s" }) }

/// How long a written detail is (detailCount): in items when it is a list of two or more, else in lines.
pub(crate) fn detail_count(t: &str) -> String {
    let lines: Vec<&str> = t.lines().filter(|l| !l.trim().is_empty()).collect();
    let item = |l: &&&str| { let l = l.trim_start(); l.starts_with("- ") || l.starts_with("* ") || l.starts_with("\u{2022} ") || { let d = l.chars().take_while(|c| c.is_ascii_digit()).count(); d > 0 && (l[d..].starts_with(". ") || l[d..].starts_with(") ")) } };
    let items = lines.iter().filter(item).count();
    if items >= 2 { plural(items, "item") } else { plural(lines.len().max(1), "line") }
}

/// The folded row of Workings and of a written detail (.crv-wk__h): the chevron (or the spinner while it runs), the
/// words, how many in mono, then what `rest` adds.
// (Cru's work list head, .crv-wk__h: a filled row with a count and a spinner, not w::disclosure's text link.)
fn fold_head(id: impl Into<ElementId>, words: &'static str, count: String, open: bool, running: bool) -> Stateful<Div> {
    div().id(id).flex().items_center().gap(px(6.)).w_full().h(T::H_SM).px(T::S_1).rounded(T::R_CTL).cursor_pointer().hover(|d| d.bg(T::bg3()))
        .text_size(T::TX_META).font_weight(T::W_500).text_color(T::t2())
        .child(if running { w::spinner(px(11.)).into_any_element() } else { div().text_color(T::t3()).child(w::icon(if open { IconName::ChevronDown } else { IconName::ChevronRight }, px(13.))).into_any_element() })
        .child(words).child(div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).font_weight(T::W_400).text_color(T::t3()).child(count))
}

/// A written detail as markdown, its links opened in the browser.
fn detail_md(id: impl Into<ElementId>, t: String) -> AnyElement {
    w::markdown(id, t, |u, _, _| { if !crate::pclock::on() { let _ = crundi_shell::session::open_url(u); } }).into_any_element()
}

/// One turn's Workings row (workingsHtml): the spinner while it runs (with the step under way), else the chevron; "N
/// steps"; the time. Opened, a row per step (its icon, words, how long or failed, a spinner while running), and a
/// step's result under it when that is opened. None without steps.
fn workings_row(n: usize, key: &str, steps: &[Value], at: Option<f64>, running: bool, c: &Copy) -> Option<Stateful<Div>> {
    let list: Vec<&Value> = steps.iter().filter(|s| s.is_object()).collect();
    if list.is_empty() { return None; }
    let open = c.open_w.iter().any(|k| k == key);
    let now = running.then(|| list.iter().rev().find(|s| s["running"] == serde_json::json!(true)).map(|s| s["what"].as_str().unwrap_or("").to_string())).flatten();
    let k1 = key.to_string();
    let mono = |t: String| div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(T::t3()).child(t);
    let head = fold_head(("cru-wk", n), "Workings", plural(list.len(), "step"), open, running)
        .child(match now { Some(t) => div().flex_1().min_w_0().truncate().font_weight(T::W_400).text_color(T::t2()).child(t), None => div().flex_1() })
        .children(at.map(|a| mono(cru::when(a))))
        .on_click(move |_, _, _| cru::toggle_workings(&k1));
    let mut d = div().id(("cru-wk-box", n)).flex().flex_col().w_full().ml(-T::S_1).child(head);
    if open {
        for (i, s) in list.iter().enumerate() {
            let sk = format!("{key}:{i}");
            let so = c.open_step.iter().any(|k| *k == sk);
            let v = step_value(s);
            let what = s["what"].as_str().filter(|w| !w.is_empty()).or(s["tool"].as_str()).unwrap_or("").to_string();
            let sk2 = sk.clone();
            d = d.child(div().id(("cru-wk-s", n * 1000 + i)).flex().items_center().gap(T::S_2).w_full().h(T::H_SM).px(T::S_1).rounded(T::R_CTL).cursor_pointer().hover(|d| d.bg(T::bg3()))
                .child(div().flex_none().text_color(T::t3()).child(w::ico(step_icon(s["tool"].as_str().unwrap_or("")), px(14.))))
                .child(div().flex_1().min_w_0().truncate().text_size(px(12.5)).text_color(T::t1()).child(what))
                .child(if s["running"] == serde_json::json!(true) { w::spinner(px(11.)).into_any_element() } else { div().flex_none().font_family(T::MONO_DS).text_size(T::TX_META).text_color(if v == "failed" { T::bad() } else { T::t3() }).child(v).into_any_element() })
                .on_click(move |_, _, _| cru::toggle_step(&sk2)));
            if so && let Some(r) = s["result"].as_str().filter(|r| !r.is_empty()) {
                d = d.child(div().id(("cru-wk-r", n * 1000 + i)).ml(px(25.)).mb(T::S_1).px(T::S_2).py(px(6.)).max_h(px(12. * 18. + 12.)).overflow_y_scroll().rounded(T::R_CTL).bg(T::bg2())
                    .font_family(T::MONO_DS).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(r.to_string()));
            }
        }
    }
    Some(d)
}

/// A question's Yes and No (.crv-yesno): "Say yes or no", "Type yes or no" in keyboard mode.
fn yes_no(kb: bool) -> Div {
    div().mt(T::S_2).flex().items_center().justify_center().gap(T::S_2).text_size(px(12.5)).text_color(T::t2())
        .child(if kb { "Type yes or no" } else { "Say yes or no" })
        .child(w::small_button("cru-yes", "Yes", None, w::Kind::Default).on_click(|_, _, _| cru::utter("Yes, go ahead.", true)))
        .child(w::small_button("cru-no", "No", None, w::Kind::Default).on_click(|_, _, _| cru::utter("No, don't.", true)))
}

/// A lost turn's line (.crv-again): the words, and the small Resend button beside them.
fn resend_row(id: impl Into<ElementId>) -> Div {
    div().flex().items_center().justify_center().gap(T::S_2).text_size(px(12.5)).text_color(T::t2())
        .child(cru::LOST)
        .child(w::small_button(id, "Resend", None, w::Kind::Default).on_click(|_, _, _| cru::resend()))
}

/// The queued words and the words being heard, as the voice view's "Queued, answered next" line (while she listens
/// the words being heard are the line above already).
fn queued_line(c: &Copy) -> String {
    let hearing = if c.phase == "listen" { String::new() } else { c.hearing.clone() };
    [c.queued.clone(), hearing].into_iter().filter(|x| !x.is_empty()).collect::<Vec<_>>().join(" ")
}

impl Render for CruScreen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // Floating, above every dialog (F212): the web's z-order (crate::layer_at).
        // Docked, she fills the shell's column (cru_dock.rs).
        let body = self.body(window, cx);
        if self.copy.dock && self.copy.open { return body; }
        // Over the PC lock while it is up, and the kid screen over everything; under the usage dialog her rings opened, till it closes; else over the
        // page's dialogs, menus and pictures and under a toast (the web's 1900).
        let at = if self.copy.locked || self.copy.kid.is_some() { crate::LOCK_LAYER } else if self.copy.under { 0 } else { crate::CRU_LAYER };
        crate::layer_at(window, body, at)
    }
}

impl CruScreen {
    fn body(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        crundi_core::driver::rendered("cru");
        let c = self.copy.clone();
        if !c.open { return div().into_any_element(); }
        // The first picture with her on it, for the road's timing (5.4).
        cru::mark_time("drawn");
        if c.kid.is_some() { return cru_kid_ui::view(self, window, cx); }
        // Cru's full view (.crv.full): over the whole content area on a wide enough window; the header (with
        // "Normal view"), Cru's screen without its head, its latest words as a short line, and the bar.
        let vp = window.viewport_size();
        let full = c.full && c.screen.is_some() && vp.width >= T::CRU_FULL_MIN_W;
        if full != self.was_full {
            self.was_full = full;
            let (from, to) = if full { (&self.full_b, &self.normal_b) } else { (&self.normal_b, &self.full_b) };
            if from.is_focused(window) { let to = to.clone(); window.focus(&to, cx); }
        }
        let (phase, keyboard) = (c.phase.clone(), c.keyboard);
        // Docked is always the chat (chatOn): no field, no words, no chat toggle, no "Chat view" in the menu.
        let dock = c.dock;
        let chat_view = (c.chat_view || dock) && !full;
        let un = !c.unavailable.is_empty();
        let tone = cru::tone(&phase, un);
        let word = head_word(&phase, un, keyboard);
        let dot = self.fieldv.read(cx).colors_now().0;
        // A blocked screen's reason is its notice (the web's block()).
        let note = if un { c.unavailable.clone() } else { c.notice.clone() };
        let panel = self.screen_panel(full, false, chat_view, window, cx);
        let has_scr = panel.is_some();
        let field_shown = !chat_view && !has_scr;
        // The floating form's size: 400 x min(600, 100vh - 60); 580 x 760 with a screen; Full view wider still.
        let room_h = vp.height - T::CRV_ROOM_Y;
        let (pw, ph) = if full { (T::CRV_W_FULL.min(vp.width - T::CRV_ROOM_X), room_h) }
            else if has_scr { (T::CRV_W_SCR.min(vp.width - T::CRV_ROOM_X), T::CRV_H_SCR.min(room_h)) } else { (T::CRV_W, T::CRV_H.min(room_h)) };
        let (left, top) = (T::CRV_FLOAT_X, T::CRV_FLOAT_Y);
        // Docked: the shell's column under the top bar, at the window's right edge.
        let (pw, ph, left, top) = match crundi_shell::cru_column_width(cx).filter(|_| dock) {
            Some(cw) => (cw, vp.height - T::SHL_TOP, vp.width - cw, T::SHL_TOP),
            None => (pw, ph, left, top),
        };

        let mut col = div().flex().flex_col().size_full().child(w::layer(self.head(&c, word, dot, full, chat_view)));
        if c.confirm {
            col = col.child(w::layer(div().id("cru-confirm").flex().flex_wrap().flex_none().items_center().gap(T::S_2).mx(T::S_4).mt(T::S_2).px(T::S_3).py(T::S_2)
                .rounded(T::R_CTL).bg(T::bg2()).border_1().border_color(T::line_2()).text_size(px(12.5)).text_color(T::t1())
                .child(div().flex_1().min_w(px(180.)).child("Compact Cru's conversation? It carries on from a summary; its notebook and memory search keep everything."))
                .child(w::small_button("cru-compact-yes", "Compact", None, w::Kind::Primary).on_click(|_, _, _| cru::menu_pick("compact-yes")))
                .child(w::small_button("cru-compact-no", "Cancel", None, w::Kind::Ghost).on_click(|_, _, _| cru::menu_pick("compact-no")))));
        }
        let mut panel = panel;
        if chat_view {
            // The chat view: the live screen above the messages.
            if let Some(p) = panel.take() { col = col.child(div().flex().flex_col().flex_none().w_full().map(|d| if dock { d.h(T::CRV_DOCK_SCR_H) } else { d.max_h(vp.height * 0.42) }).px(T::S_4).pt(T::S_2).child(p)); }
            let chat = self.chat(&phase, &c.interim, c.more, &c.saying, window, cx);
            col = col.child(w::layer(chat));
            // A picture opened from a reply, the files being saved (the chat's own).
            col = col.children(crundi_chat::log::media::host_overlay(CRU_MEDIA, window, cx));
        } else {
            // The voice view: the live screen takes the field's place.
            if let Some(p) = panel.take() {
                // (.crv-scr: 8 16 0; in Full view 10 12 0.)
                col = col.child(div().flex().flex_col().flex_1().min_h_0().w_full().map(|d| if full { d.px(T::S_3).pt(T::S_25) } else { d.px(T::S_4).pt(T::S_2) }).child(p));
            } else {
                col = col.child(div().flex_1().min_h(T::CRV_FIELD_MIN).w_full().child(self.fieldv.clone().cached(StyleRefinement::default().size_full())));
            }
            let line_chars = ((f32::from(pw) - 48.) / 8.).max(20.) as usize;
            col = col.child(w::layer(if full { Self::full_words(&c) } else { Self::words(&c, note.clone(), ph * T::CRV_WORDS_SHARE, line_chars) }));
        }
        // The hint (voice view, not keyboard mode): how to talk; while held, what letting go does.
        let hold = hold_words(c.hold);
        // Docked it stays above the bar (no mic to hold while unavailable or offline); in the chat view, while held.
        let hint_shown = !keyboard && !full && (!chat_view || (dock && !matches!(tone, "problem" | "offline")) || !hold.is_empty());
        if hint_shown {
            let keys: Vec<AnyElement> = c.ptt.split('+').map(|k| w::kbd(k.to_string()).mx(T::S_05).into_any_element()).collect();
            let hint = div().id("cru-hint").flex().flex_none().flex_wrap().items_center().justify_center().pt(px(10.)).px(T::S_4).pb(T::S_2).text_size(T::TX_META).text_color(T::t3())
                .map(|d| if hold.is_empty() {
                    d.child("Say").child(w::kbd("Hey Cru").mx(T::S_05)).child(", or hold the mic or").children(keys).child("to talk")
                } else {
                    d.child(div().text_color(if c.hold == "cancel" { T::bad() } else { T::t2() }).child(hold))
                });
            col = col.child(w::layer(hint));
        }
        if !c.att.is_empty() {
            // (.crv-chip: a picture's thumbnail, the name, and its × alone removes it.)
            let mut chips = div().flex().flex_wrap().flex_none().justify_center().gap(px(6.)).px(T::S_4).pt(T::S_2);
            for (i, a) in c.att.iter().enumerate() {
                let a = w::AttChip { name: a.name.clone().into(), bad: a.bad.clone().into(), up: a.up, thumb: a.thumb.clone() };
                chips = chips.child(w::att_chip(("cru-att", i), ("cru-att-x", i), a, move |_, _, _| cru::unattach(i)));
            }
            col = col.child(w::layer(chips));
        }
        // The bar (.crv-bot: 1fr auto 1fr; 8 12 16).
        let att_btn = (!c.locked).then(|| w::icon_button("cru-attach", IconName::Paperclip, "Attach a file, photo or video (or drop it here)").on_click(|_, _, _| cru::attach()));
        let bottom = if keyboard {
            let stop = phase == "think" && c.can_cancel;
            let send = w::icon_button("cru-send", if stop { IconName::Square } else { IconName::Send }, if stop { "Stop" } else { "Send" })
                .on_click(cx.listener(move |this, _, window, cx| {
                    if stop { cru::cancel_words(); return; }
                    let Some(input) = this.input.clone() else { return };
                    let t = input.read(cx).value().to_string();
                    input.update(cx, |s, cx| s.set_value("", window, cx));
                    crundi_chat::composer::drafts::keep(cx, DRAFT, "");
                    cru::utter(&t, true);
                    this.focus_box(window, cx);
                }));
            let voice = w::icon_button("cru-voice", IconName::Mic, "Back to voice")
                .on_click(cx.listener(|this, _, window, cx| { cru::set_keyboard(false); window.focus(&this.focus, cx); }));
            div().id("cru-bar").flex().flex_none().w_full().items_center().gap(T::S_2).pt(T::S_2).px(T::S_3).pb(T::S_4)
                .child(w::layer(div().flex().flex_none().items_center().gap(T::S_1).child(voice).children(att_btn)))
                .children(self.input.as_ref().map(|i| type_box(i, send.into_any_element(), window, cx)))
                .into_any_element()
        } else {
            let kb_btn = w::icon_button("cru-kb", IconName::Keyboard, "Type to Cru")
                .on_click(cx.listener(|this, _, window, cx| { cru::set_keyboard(true); this.focus_box(window, cx); }));
            let asleep = phase == "ended" || un;
            // (.crv-ib.is-on: t1 on bg3; on, it reads as the way back.)
            let chat_on = chat_view && !full;
            let chat_b = w::icon_toggle("cru-chatb", IconName::MessageSquare, if chat_on { "Back to the voice view" } else { "Chat view" }, chat_on)
                .when(chat_on, |b| b.bg(T::bg3())).on_click(|_, _, _| cru::menu_pick("chat-view"));
            let sleep_b = w::icon_button("cru-sleep", IconName::MicOff, if asleep { "The mic is asleep: tap the mic or say Hey Cru" } else { "Stop listening: the mic sleeps until Hey Cru or a tap on the mic" })
                .when(asleep, |b| b.opacity(T::O_OFF)).on_click(|_, _, _| cru::stop_listening());
            div().id("cru-bar").flex().flex_none().w_full().items_center().gap(T::S_2).pt(T::S_2).px(T::S_3).pb(T::S_4)
                .child(w::layer(div().flex().flex_1().min_w_0().items_center().gap(T::S_1).children(att_btn).child(kb_btn)))
                .child(self.micv.clone().cached(StyleRefinement::default().flex_none().size(T::CRV_MIC)))
                .child(w::layer(div().flex().flex_1().min_w_0().items_center().justify_end().gap(T::S_1).when(!full && !dock && !c.locked, |d| d.child(chat_b)).child(sleep_b)))
                .into_any_element()
        };
        col = col.child(bottom);
        // The menu over the screen, in her layer (the ask layer's would open under her).
        if c.menu {
            let rows = menu_rows(&c.spend, chat_view, c.voice_off, c.unread, full || dock || c.locked);
            col = col.child(div().absolute().top(T::CRV_HEAD_H + T::S_1).right(T::S_4)
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .child(w::menu_card("cru-menu", &rows, |id, _, _| match id {
                    "chat" => cru::menu_pick("chat-view"),
                    // A switch keeps the menu open.
                    "quiet" => { cru::menu_pick("voice-off"); cru::with(|c| c.menu = true); cru::render(); }
                    "compact" => cru::menu_pick("compact"),
                    _ => {}
                })));
        }
        let n_bubbles = if chat_view { c.turns.len() } else { 0 };
        let ui = serde_json::json!({
            "form": if dock { "dock" } else { "float" }, "left": f32::from(left), "top": f32::from(top), "w": f32::from(pw), "h": f32::from(ph), "viewportW": f32::from(vp.width),
            "view": if chat_view { "chat" } else { "voice" }, "full": full, "keys": if self.full_b.is_focused(window) { "full-view" } else if self.normal_b.is_focused(window) { "normal-view" } else { "" }, "folded": c.folded && chat_view, "mark": true, "name": "Cru", "word": word, "tone": tone,
            "more": true, "close": true, "admin": c.admin, "voiceOffMark": c.voice_off,
            "menuItems": if !c.menu { serde_json::json!([]) } else { serde_json::json!(menu_rows(&c.spend, chat_view, c.voice_off, c.unread, full || dock || c.locked).iter().filter(|r| r.kind == w::RowKind::Item).map(|r| r.label.to_string()).collect::<Vec<_>>()) },
            "spend": c.spend,
            "replyCards": c.turns.iter().map(|t| t.media.iter().filter(|m| m["kind"] == "card").count()).sum::<usize>(),
            "attNames": c.att.iter().map(|a| a.name.clone()).collect::<Vec<_>>(),
            "bubbles": n_bubbles, "empty": chat_view && n_bubbles == 0 && phase != "think" && c.queued.is_empty() && c.hearing.is_empty(),
            "field": field_shown, "heard": if chat_view { String::new() } else { c.words.clone() }, "note": if chat_view { String::new() } else { note.clone() },
            "hint": if hint_shown { if hold.is_empty() { format!("Say Hey Cru, or hold the mic or {} to talk", c.ptt.replace('+', " ")) } else { hold.to_string() } } else { String::new() },
            "hold": c.hold,
            "cancelX": !chat_view && c.can_cancel, "queuedLine": if chat_view { String::new() } else { queued_line(&c) },
            "queuedBubble": chat_view && !c.queued.is_empty(), "hearingBubble": chat_view && !c.hearing.is_empty(),
            "jump": if chat_view { cru::with(|c| c.jump.clone()) } else { serde_json::Value::Null },
            "typingBox": keyboard, "mic": !keyboard, "micBox": f32::from(T::CRV_MIC),
            "bar": if keyboard { serde_json::json!(["voice", "attach", "type", if phase == "think" && c.can_cancel { "stop" } else { "send" }]) } else if full || dock { serde_json::json!(["attach", "keyboard", "mic", "sleep"]) } else { serde_json::json!(["attach", "keyboard", "mic", "chat", "sleep"]) },
            "animating": cru_field::running(), "fieldFrames": self.fieldv.read(cx).frames,
        });
        // Where the mic is (its centre), what the typing box holds, and the Workings rows in the conversation.
        let more = serde_json::json!({
            "micAt": (!keyboard).then(|| serde_json::json!({ "x": f32::from(left + pw / 2.), "y": f32::from(top + ph - T::S_4 - T::CRV_MIC / 2.) })),
            "typed": self.input.as_ref().map(|i| i.read(cx).value().to_string()).unwrap_or_default(),
            "workings": if chat_view { c.turns.iter().filter(|t| t.mine && (!t.workings.is_empty() || c.running.as_ref().is_some_and(|(k, s)| *k == t.key && s.iter().any(|x| x.is_object())))).count() } else { 0 },
            "workingsKeys": if chat_view { c.turns.iter().filter(|t| t.mine && !t.workings.is_empty()).map(|t| t.key.clone()).collect::<Vec<_>>() } else { vec![] },
            "formWhy": c.why.key(), "dockTitle": crate::cru_dock::button(if dock { crundi_core::cru_forms::Form::Dock } else { crundi_core::cru_forms::Form::Float }, c.why).1,
            "headH": f32::from(if dock { T::SHL_TABS } else { T::CRV_HEAD_H }),
            "workingsOpen": c.open_w.len(), "running": c.running.as_ref().map(|(_, s)| s.iter().filter(|x| x["running"] == serde_json::json!(true)).count()).unwrap_or(0),
        });
        let mut ui = ui;
        if let (Some(o), serde_json::Value::Object(m)) = (ui.as_object_mut(), more) { o.extend(m); }
        cru::with(|c| c.ui = ui);
        let still = cx.reduce_motion();
        // Floating: her own frame under the mark. Docked: the column's (its edge and bg1 are the shell's).
        let root = if dock { div().id("cru-panel").relative().size_full() }
            else { div().id("cru-panel").occlude().absolute().top(top).left(left).w(pw).h(ph).rounded(T::R_SHEET).border_1().border_color(T::line_2()).shadow(T::shadow_cru()).bg(T::bg0()) };
        let root = root
            .track_focus(&self.focus)
            .on_key_down(cx.listener(|this, e: &KeyDownEvent, window, cx| if e.keystroke.key == "escape" {
                // Held: Esc lets the mic go, cancelled; the menu closes first; else she closes, or docked the keys go
                // back to the workbench (where they were before she took them; else they leave her).
                // (Taken here, as the web's stopPropagation: the window's Esc anywhere would close her after.)
                cx.stop_propagation();
                if this.held(cx) { this.micv.update(cx, |m, cx| m.end(true, cx)); }
                else if cru::with(|c| c.menu) { cru::with(|c| c.menu = false); cru::render(); }
                else if this.copy.dock { this.focus_workbench(window, cx); }
                else { cru::close(); }
            }))
            .on_mouse_down(MouseButton::Left, |_, _, cx| { cru::panel_pressed(); if cru::with(|c| c.menu) { cru::with(|c| c.menu = false); cru::render(); } cx.stop_propagation(); })
            .on_hover(|on, _, _| cru::panel_hover(*on))
            .text_color(T::t1()).text_size(T::TX).overflow_hidden()
            // Files dropped anywhere on Cru, and Crundi's own items (a card, a row, an idea) as references; the dashed
            // outline while over it.
            .drag_over::<ExternalPaths>(|s, _, _, _| s.border_2().border_dashed().border_color(T::accent()))
            .on_drop(|p: &ExternalPaths, _, cx| { cru::attach_paths(p.paths().to_vec()); cx.stop_propagation(); })
            .drag_over::<w::RefDrag>(|s, _, _, _| s.border_2().border_dashed().border_color(T::accent()))
            .on_drop(|d: &w::RefDrag, _, cx| { cru::add_ref(&d.text); cx.stop_propagation(); })
            .child(col);
        // Opened: the 180 ms fade and 4 px drop, once (none under reduced motion, none docked).
        if still || dock { return root.into_any_element(); }
        root.with_animation("cru-in", Animation::new(Duration::from_millis(180)), move |d, p| d.opacity(p).top(top - px(4. * (1. - p)))).into_any_element()
    }
}

/// A time under a message (mono 11, t3).
fn chat_time(t: String) -> Div { div().mt(T::S_05).font_family(T::MONO_DS).text_size(T::TX_SMALL).line_height(relative(1.4)).text_color(T::t3()).child(t) }

/// His message (.crv-m.me): at the right, bg3, its files as chips; faded while it is live (queued, being heard).
fn me_bubble(id: (&'static str, usize), text: String, when: Option<String>, live: bool) -> Stateful<Div> {
    div().id(id).max_w(relative(0.88)).px(T::S_3).py(T::S_2).rounded(T::R_CARD).bg(T::bg3()).text_color(T::t1()).text_size(T::TX).line_height(relative(1.5))
        .when(live, |d| d.opacity(0.6))
        .children(said(&text))
        .when_some(when, |d, t| d.child(chat_time(t)))
}

/// A message of mine (saidHtml): each attached file ("[The owner attached: "name" (kind)…") and dropped item ("[The
/// owner dropped in: …]") a chip (.crv-m .att), the other lines as they are.
fn said(text: &str) -> Vec<AnyElement> {
    let chip = |t: String| div().flex().w_full().child(w::att_tag(t)).into_any_element();
    let mut out = vec![];
    for l in text.split('\n') {
        if let Some(rest) = l.strip_prefix("[The owner attached: \"") {
            if let Some((name, after)) = rest.split_once("\" (") {
                let kind: String = after.chars().take_while(|c| c.is_ascii_lowercase()).collect();
                if !kind.is_empty() { out.push(chip(format!("{name} · {kind}"))); continue; }
            }
        }
        if let Some(r) = l.strip_prefix("[The owner dropped in: ").and_then(|r| r.strip_suffix(']')) { out.push(chip(r.to_string())); continue; }
        out.push(div().child(l.to_string()).into_any_element());
    }
    out
}

/// For the test driver: a paste of copied files into the typing box.
pub fn test_paste(paths: Vec<std::path::PathBuf>) -> bool {
    paste_item(&ClipboardItem { entries: vec![ClipboardEntry::ExternalPaths(ExternalPaths(paths.into()))] })
}

/// The typing box's paste: copied files and pictures attach (a picture as image.png); anything else is the ordinary
/// paste.
/// Cru's typing box (`.crv-typebox`): the text area and Send in one box,
/// the box's frame and ring; the text area has neither, and its own padding
/// is taken back so the words stand where the box's padding puts them.
pub(crate) fn type_box(i: &Entity<w::TextareaState>, send: AnyElement, window: &mut Window, cx: &mut App) -> Stateful<Div> {
    let fh = i.read(cx).focus_handle(cx);
    let focused = fh.is_focused(window);
    // (`.crv-type`: 28 high with one line, 4 over and under its words; 1.5 at 13.)
    let (mbox, wrap) = w::framed_message_box(i, 1., T::H_SM - T::S_1 * 2., T::S_1);
    let fx = gpui_component::Size::Medium.input_px();
    // (At the right also the 10 the kit's text keeps clear of its edge, so it wraps where the web's does.)
    let boxed = wrap.mr(-fx - T::TEXTAREA_WRAP_ROOM).child(w::text_box(&fh, mbox.on_paste(paste_files), window, cx));
    div().id("cru-typebox").relative().flex().flex_1().min_w_0().items_end().gap(T::S_1).min_h(T::H_FIELD).py(px(5.)).pl(T::S_3).pr(px(6.))
        .rounded(T::R_CTL).bg(T::bg2()).border_1().border_color(T::line_2())
        .child(div().flex().flex_1().min_w_0().child(boxed)).child(w::layer(send))
        .when(focused, |d| d.child(w::looks::ring_box(T::R_CTL)))
}

pub(crate) fn paste_files(item: &ClipboardItem, _: &mut Window, _: &mut App) -> bool { paste_item(item) }

fn paste_item(item: &ClipboardItem) -> bool {
    let mut took = false;
    for e in item.entries() {
        match e {
            ClipboardEntry::ExternalPaths(p) => { cru::attach_paths(p.paths().to_vec()); took = true; }
            ClipboardEntry::Image(img) => {
                let name = match img.format { ImageFormat::Png => "image.png".to_string(), f => format!("image.{}", format!("{f:?}").to_lowercase()) };
                cru::attach_bytes(name, img.bytes.clone());
                took = true;
            }
            _ => {}
        }
    }
    took
}

/// Her typing box's draft, with the chats' drafts (core drafts.rs; the web's crundi_cru_draft).
const DRAFT: &str = "cru";

/// Cru's media session (the web's CRU_MEDIA).
const CRU_MEDIA: &str = "cru-voice";

/// A reply's media (replyMediaHtml): its cards, a line for the rest, and the time when the reply had no words.
fn reply_media(n: usize, media: &[Value], time: Option<String>, host: EntityId, window: &mut Window, cx: &mut App) -> Stateful<Div> {
    // (.crv-mm: at the left, each part as wide as what it holds. The column's width is given down, so a picture's box
    // takes its height from the width it is drawn at, not from its own 640: it was laid out 360 high, the picture
    // above an empty box.)
    let mut d = div().id(("cru-mm", n)).w_full().flex().flex_col().items_start().gap(T::S_2).min_w_0();
    for c in media.iter().filter(|x| x["kind"] == "card") {
        let title = c.get("title").and_then(|t| t.as_str()).unwrap_or("").to_string();
        let blocks = c.get("blocks").and_then(|b| b.as_array()).cloned().unwrap_or_default();
        d = d.child(div().flex().flex_col().gap(px(10.)).max_w(T::CRU_CARD_MAX_W).min_w_0().p(T::S_3)
            .rounded(T::R_CARD).bg(T::bg2()).border_1().border_color(T::line()).text_size(T::TX).line_height(relative(1.5))
            .when(!title.is_empty(), |d| d.child(div().text_size(T::TX).font_weight(T::W_500).text_color(T::t2()).child(title)))
            .child(cru_blocks::blocks(&blocks, false)));
    }
    if media.iter().any(|x| x["kind"] != "card") {
        d = match crundi_chat::log::media::reply_media(CRU_MEDIA, &format!("cru-mm-{n}"), media, host, window, cx) {
            Some(el) => d.child(div().w_full().min_w_0().child(el)),
            None => d.child(div().max_w_full().min_w_0().text_size(px(12.5)).text_color(T::t3()).child("This needs a newer page to show.")),
        };
    }
    d.when_some(time, |d, t| d.child(div().font_family(T::MONO_DS).text_size(T::TX_SMALL).line_height(relative(1.4)).text_color(T::t3()).child(t)))
}

#[cfg(test)]
mod tests {
    use super::{detail_count, head_word, hold_words, menu_rows};
    use crundi_widgets as w;

    /// Cru's typing box (next-2.md, F): with one line its words stand in its
    /// middle, as the mic, the paperclip and Send do; grown to four, as much
    /// room over them as under them.
    #[gpui::test]
    fn the_typing_box_holds_its_words_in_its_middle(cx: &mut gpui::TestAppContext) {
        use gpui::{div, prelude::*, px, size, AnyElement, Bounds, Context, Entity, IntoElement, Pixels, Render, Window};
        use std::{cell::RefCell, rc::Rc};
        struct Bar { i: Entity<w::TextareaState>, at: Rc<RefCell<Vec<Bounds<Pixels>>>> }
        impl Render for Bar {
            fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
                let at = self.at.clone();
                let send: AnyElement = w::icon_button("cru-send", crundi_theme::IconName::Send, "Send").into_any_element();
                div().size_full().p(px(20.)).child(div().w(px(420.)).flex().items_center().on_children_prepainted(move |b, _, _| *at.borrow_mut() = b)
                    .child(super::type_box(&self.i, send, window, cx)))
            }
        }
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); });
        let at = Rc::new(RefCell::new(vec![]));
        let a2 = at.clone();
        let (bar, cx) = cx.add_window_view(move |window, cx| Bar { i: cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, 4).placeholder("Type to Cru")), at: a2 });
        cx.simulate_resize(size(px(600.), px(400.)));
        for (text, last) in [("Hello Cru", 0), ("one\ntwo\nthree\nfour", 14)] {
            // (The caret at the end, as after typing.)
            cx.update(|window, cx| bar.read(cx).i.clone().update(cx, |s, cx| { s.set_value(text, window, cx); let n = s.value().len(); s.set_selected_range(n..n, cx); }));
            cx.run_until_parked();
            cx.update(|window, cx| window.draw(cx).clear(cx));
            let b = at.borrow()[0];
            let (first, end) = cx.update(|_, cx| { let s = bar.read(cx).i.read(cx); (s.range_to_bounds(&(0..1)).unwrap(), s.range_to_bounds(&(last..last + 1)).unwrap()) });
            let (over, under) = (first.top() - b.top(), b.bottom() - end.bottom());
            assert!((over - under).abs() <= px(1.), "{text:?}: {over:?} over the words and {under:?} under them, in a box {b:?} (first line {first:?}, last {end:?})");
            // Four lines fit: all of them shown, the first as the last (none scrolled away).
            assert!(over >= px(0.) && under >= px(0.), "{text:?}: whole in its box {b:?} (first line {first:?}, last {end:?})");
        }
    }

    #[test]
    fn a_detail_counts_its_items_or_its_lines_as_the_web() {
        assert_eq!(detail_count("After it, tomorrow:\n\n- **06:30** Heron\n- **09:10** Heron\n- **14:20** Heron"), "3 items");
        assert_eq!(detail_count("1. one\r\n2) two"), "2 items");
        // One item is a line; nothing at all is still one line.
        assert_eq!(detail_count("- only\nand a note"), "2 lines");
        assert_eq!(detail_count(""), "1 line");
    }

    #[test]
    fn header_words_as_the_web_says_them() {
        assert_eq!(head_word("listen", false, false), "Listening");
        assert_eq!(head_word("listen", false, true), "Ready");
        assert_eq!(head_word("waking", false, true), "Ready");
        assert_eq!(head_word("waking", false, false), "Waking");
        assert_eq!(head_word("think", false, true), "Thinking");
        assert_eq!(head_word("speak", false, false), "Speaking");
        assert_eq!(head_word("ended", false, false), "Asleep");
        assert_eq!(head_word("offline", false, false), "Offline");
        assert_eq!(head_word("listen", true, false), "Unavailable");
        assert_eq!(hold_words("held"), "Listening while held: let go to send, slide away to cancel");
        assert_eq!(hold_words("cancel"), "Let go to cancel");
        assert_eq!(hold_words(""), "");
    }

    #[test]
    fn the_menu_rows_by_form() {
        let labels = |r: Vec<w::MenuRow>| r.into_iter().map(|r| r.label.to_string()).collect::<Vec<_>>();
        assert_eq!(labels(menu_rows("Claude $1.00 of $50", false, false, false, false)), ["Claude $1.00 of $50", "Chat view", "Cru's voice off", "Compact the conversation"]);
        assert_eq!(labels(menu_rows("", false, true, true, false)), ["Chat view (new)", "Cru's voice off", "Compact the conversation"]);
        assert_eq!(labels(menu_rows("", true, false, true, true)), ["Cru's voice off", "Compact the conversation"]);
        let r = menu_rows("", true, true, false, false);
        assert!(r[0].on && r[1].switch == Some(true));
    }
}
