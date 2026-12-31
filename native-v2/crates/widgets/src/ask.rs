//! Ask the person (made by Operations, AREAS.md "A new control"; the Slint
//! client's kit::confirm, kit::prompt and kit::menu): a confirm (OK /
//! Cancel), a prompt (a line of text) and a context menu at a window point.
//! One menu at a time for the whole window. A question or a form over a
//! form stacks: the form stays behind with its words, and comes back as it
//! was when the one over it is answered (the web's `Make this folder?` over
//! Add project, each a dialog of its own). Over anything else a second
//! replaces the first, which hears "cancelled". In each, Tab and Shift+Tab
//! stay inside (overlay.rs traps them) and reach every field and button.
//!
//! What is open is readable by the test driver (`ask_props`: the Slint
//! client's "dialog" names; `menu_props`: its "menu") and answerable
//! (`ask_answer`: "dialog-answer"; `menu_pick`: "menu-pick").
//!
//! Drawn by `ask_layer(cx)`, a view drawn once per window over everything
//! (through `layers`, win.rs: the Shell's and each panel window's).
//!
//! One ask layer for each window (win.rs): a call with a window goes to
//! that window's, one with only `cx` to the window being updated now (a
//! menu to the window of the press); a form's reply finds its form wherever
//! it is.

use crate::{button, input, primary, InputState};
use crate::form::FieldKind;
use crundi_theme::{IconName, T};
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::rc::Rc;

/// What a confirm or a prompt says.
#[derive(Clone, Default)]
pub struct Ask {
    pub title: SharedString,
    pub message: SharedString,
    /// The OK button's label ("" reads "OK").
    pub ok: SharedString,
    /// An icon before the OK button's label (Remove, Delete, Publish, Register: the web's DS.ask `icon`).
    pub ok_icon: Option<IconName>,
    /// The same with one of Crundi's own icons (Sign out's log-out).
    pub ok_ico: Option<crundi_theme::Ico>,
    pub danger: bool,
    /// A prompt: its text box's starting value (None: a confirm).
    pub prompt: Option<String>,
    pub placeholder: SharedString,
    /// The shell's shared dialog (the web's `shl-sheet--dialog`, as a widget's
    /// Delete and the session chooser have it): 560 wide, not a question's 440.
    pub shared: bool,
}

/// One item of a context menu.
#[derive(Clone, Default)]
pub struct MenuEntry {
    pub id: String,
    pub label: SharedString,
    pub icon: Option<IconName>,
    pub danger: bool,
    /// A line before this item.
    pub sep: bool,
    pub disabled: bool,
}

impl MenuEntry {
    pub fn new(id: &str, label: impl Into<SharedString>) -> Self { MenuEntry { id: id.into(), label: label.into(), ..Default::default() } }
    pub fn icon(mut self, i: IconName) -> Self { self.icon = Some(i); self }
    pub fn danger(mut self) -> Self { self.danger = true; self }
    pub fn sep(mut self) -> Self { self.sep = true; self }
    pub fn disabled(mut self, off: bool) -> Self { self.disabled = off; self }
}

type Then = Rc<dyn Fn(Option<String>, &mut Window, &mut App)>;

struct Pending {
    a: Ask,
    input: Option<Entity<InputState>>,
    then: Then,
    buttons: Option<Buttons>,
    /// What a form or a question with a list adds (form.rs).
    x: Extra,
    /// The foot button under the keys (0 Cancel, where a question starts; 1
    /// the action), and whether its ring shows (only after a key).
    foc: usize,
    ring: bool,
    /// Its own keys: the card (the trap), Cancel, the action.
    focus: FocusHandle,
    no: FocusHandle,
    yes: FocusHandle,
    scroll: ScrollHandle,
    /// Where the keys were when another stacked over it (they go back there).
    keys: Option<FocusHandle>,
}

impl Pending {
    /// The keys start on Cancel or on Close alone (Form::focus_cancel, Form::close).
    fn on_cancel(&self) -> bool { self.buttons.is_none() && (self.x.focus_cancel || self.x.close) }
    /// A message box whose Enter is its Cancel (a listed question that loses something, Clean up): Cancel's ring
    /// shows while its card has the keys.
    fn cancel_is_enter(&self) -> bool { self.buttons.as_ref().is_some_and(|b| b.default_id == b.cancel_id) }
    /// Its answer waits on a submit (a form, a listed question): one over it stacks.
    fn is_form(&self) -> bool { self.x.submit.is_some() }
    /// What has the keys when it is open: a prompt's box, a form's first
    /// field, a message box's card, a question's Cancel.
    fn first_keys(&self, cx: &App) -> FocusHandle {
        // Cancel first (Remove), or Close alone: Enter never does anything by accident (F102).
        if self.on_cancel() { return self.no.clone(); }
        if let Some(i) = self.input.as_ref() { return i.read(cx).focus_handle(cx); }
        if let Some(f) = self.x.fields.first() { return field_keys(f, cx); }
        if self.buttons.is_some() { self.focus.clone() } else { self.no.clone() }
    }
}

/// A form's and a listed question's parts (form.rs).
#[derive(Default)]
struct Extra {
    n: u64,
    cancel: SharedString,
    intro: SharedString,
    lose: Vec<crate::form::Lose>,
    more: usize,
    /// Each field, its box (a check's and a radio group's value is held in
    /// one too, never drawn), a refusal with the words it was refused for
    /// (it stands while the box still holds them), and the keys of a check
    /// (one) or of a radio group's tiles (one each).
    fields: Vec<Field>,
    alert: Option<SharedString>,
    busy: bool,
    submit: Option<crate::form::Submit>,
    width: Option<Pixels>,
    /// One Close button and no action (Form::close).
    close: bool,
    /// The keys start on Cancel (Form::focus_cancel).
    focus_cancel: bool,
}

/// A message box's own buttons (Electron's dialog.showMessageBox): their
/// labels in the given order, the one Enter presses, the one Esc presses.
#[derive(Clone)]
struct Buttons {
    labels: Vec<SharedString>,
    default_id: usize,
    cancel_id: usize,
    danger_id: Option<usize>,
    /// The one drawn as the action (the default's; none where Enter is Cancel, as a question that loses something).
    primary: Option<usize>,
}
pub struct AskLayer {
    pending: Option<Pending>,
    menu: Option<crate::menu::Open>,
    /// The opener of the menu closed last, and when: a press on that opener
    /// that closed its menu does not open it again.
    shut: Option<(SharedString, std::time::Instant)>,
    /// The forms under `pending`, the lowest first.
    under: Vec<Pending>,
}

impl AskLayer {
    /// The one on top goes; the one under it (if any) comes back.
    fn pop(&mut self) -> Option<Pending> {
        let top = self.pending.take();
        self.pending = self.under.pop();
        top
    }
    /// The one numbered `n`, on top or under.
    fn by_n(&mut self, n: u64) -> Option<&mut Pending> {
        self.pending.iter_mut().chain(self.under.iter_mut()).find(|p| p.x.n == n)
    }
}

/// The top went: the keys go back where they were in the one under it.
fn closed_top(l: &Entity<AskLayer>, window: &mut Window, cx: &mut App) {
    if crate::overlay::keys_held() { return; }
    let k = l.read(cx).pending.as_ref().map(|p| p.keys.clone().unwrap_or_else(|| p.first_keys(cx)));
    if let Some(k) = k { k.focus(window, cx); }
}

/// The ask layer of the window being updated now (made the first time).
fn layer(cx: &mut App) -> Entity<AskLayer> { layer_in(crate::win::slot_now(cx), cx) }

/// `window`'s ask layer (made the first time).
fn layer_w(window: &Window, cx: &mut App) -> Entity<AskLayer> { layer_in(crate::win::slot(window, cx), cx) }

/// The ask layer of the window being updated now, if made.
fn here(cx: &App) -> Option<Entity<AskLayer>> { crate::win::get(crate::win::slot_now(cx), cx) }

/// The layer that holds form `n` (on top or under), wherever it is; else
/// the one of the window being updated now.
fn form_layer(n: u64, cx: &mut App) -> Entity<AskLayer> {
    for s in crate::win::slots::<AskLayer>(cx) {
        let Some(l) = crate::win::get::<AskLayer>(s, cx) else { continue };
        if l.read(cx).pending.iter().chain(l.read(cx).under.iter()).any(|p| p.x.n == n) { return l; }
    }
    layer(cx)
}

/// `slot`'s ask layer (made the first time).
pub(crate) fn layer_in(slot: crate::win::Slot, cx: &mut App) -> Entity<AskLayer> { crate::win::get_or(slot, cx, make) }

fn make(slot: crate::win::Slot, cx: &mut App) -> Entity<AskLayer> {
    let e = cx.new(|_| AskLayer { pending: None, menu: None, shut: None, under: Vec::new() });
    // An open menu takes its keys first, wherever the focus is (menu.rs), so
    // the focus stays on what opened it; Esc closes the menu alone (one layer
    // a press: F236, DS › Keyboard).
    let weak = e.downgrade();
    cx.intercept_keystrokes(move |ev, window, cx| {
        if crate::overlay::keys_held() { return; }
        if crate::win::slot(window, cx) != slot { return; } // its own window's keys only
        let k = &ev.keystroke;
        if k.modifiers.control || k.modifiers.alt || k.modifiers.platform { return; }
        let Some(l) = weak.upgrade() else { return };
        // Tab moves the keys in a dialog (the window's root does it): the
        // ring on a foot button shows from then.
        if l.read(cx).menu.is_none() {
            // Drawn again once it has moved: the ring follows the keys. Keys
            // that were outside it (a press behind let them go) go to it first.
            if k.key == "tab" && !crate::overlay::keys_held() {
                let back = l.update(cx, |l, cx| l.pending.as_mut().map(|p| { p.ring = true; cx.notify(); (!p.focus.contains_focused(window, cx)).then(|| p.first_keys(cx)) }));
                if let Some(Some(k)) = back { k.focus(window, cx); }
            }
            return;
        }
        let ch = k.key_char.clone();
        let out = l.update(cx, |l, cx| {
            let Some(m) = l.menu.as_mut() else { return crate::menu::KeyOut::Pass };
            // A submenu open beside it has the keys.
            let m = match m.side.as_deref_mut() { Some(s) => s, None => m };
            let out = crate::menu::key(m, &k.key, ch.as_deref(), std::time::Instant::now());
            if out == crate::menu::KeyOut::Moved { if let Some(h) = m.hi { m.scroll.scroll_to_item(h); } cx.notify(); }
            out
        });
        match out {
            crate::menu::KeyOut::Pass => {}
            crate::menu::KeyOut::Moved => cx.stop_propagation(),
            crate::menu::KeyOut::Close => { cx.stop_propagation(); menu_close(window, cx); }
            crate::menu::KeyOut::Pick(id) => { cx.stop_propagation(); menu_pick(&id, window, cx); }
            crate::menu::KeyOut::Back => { cx.stop_propagation(); l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { if m.side.take().is_some() || m.back() { cx.notify(); } }); }
        }
    }).detach();
    e
}

/// `l`'s window closed (win.rs): its menu closes, its questions and forms
/// hear Cancel, in `window` (the main one).
pub(crate) fn cancel(l: &Entity<AskLayer>, window: &mut Window, cx: &mut App) {
    let (menu, all) = l.update(cx, |l, _| { let mut all: Vec<Pending> = l.under.drain(..).collect(); all.extend(l.pending.take()); (l.menu.take(), all) });
    if let Some(c) = menu.and_then(|m| m.opts.closed) { c(window, cx); }
    for p in all.into_iter().rev() { (p.then)(None, window, cx); }
}

/// The view that draws what is open (render it once, in any host view).
pub fn ask_layer(cx: &mut App) -> AnyView { layer(cx).into() }

/// A question or a form is open (it has the keys).
pub(crate) fn asking(cx: &App) -> bool { here(cx).is_some_and(|h| h.read(cx).pending.is_some()) }

/// Ask: `then(None)` on Cancel or Esc; `then(Some(""))` on OK for a confirm,
/// `then(Some(text))` for a prompt (OK or Enter).
pub fn ask(window: &mut Window, cx: &mut App, a: Ask, then: impl Fn(Option<String>, &mut Window, &mut App) + 'static) {
    open(window, cx, a, None, Rc::new(then));
}

/// A message box with its own buttons (Electron's dialog.showMessageBox
/// { buttons, defaultId, cancelId }): `then(i)` with the button pressed;
/// Enter presses `default_id`, Esc and the scrim `cancel_id`. Drawn right
/// to left, so the default (first) button is the rightmost. Added by
/// Desktop (the updater's prompts).
pub fn ask_buttons(window: &mut Window, cx: &mut App, title: &str, message: &str, labels: &[&str], default_id: usize, cancel_id: usize, then: impl Fn(usize, &mut Window, &mut App) + 'static) {
    ask_buttons_danger(window, cx, title, message, labels, default_id, cancel_id, None, then);
}

/// `ask_buttons` with one of them in red (the web's `{ danger: true }` button: Discard).
#[allow(clippy::too_many_arguments)]
pub fn ask_buttons_danger(window: &mut Window, cx: &mut App, title: &str, message: &str, labels: &[&str], default_id: usize, cancel_id: usize, danger_id: Option<usize>, then: impl Fn(usize, &mut Window, &mut App) + 'static) {
    let b = Buttons { labels: labels.iter().map(|l| SharedString::from(l.to_string())).collect(), default_id, cancel_id, danger_id, primary: Some(default_id) };
    let a = Ask { title: title.to_string().into(), message: message.to_string().into(), ..Default::default() };
    open(window, cx, a, Some(b), Rc::new(move |r: Option<String>, w: &mut Window, cx: &mut App| {
        let i = match r { None => cancel_id, Some(s) if s.is_empty() => default_id, Some(s) => s.parse().unwrap_or(cancel_id) };
        then(i, w, cx)
    }));
}

/// A question with a list under its words and its own buttons (the web's DS.ask with `alt`: Cancel, the other answer,
/// the action): `then(i)` with the button pressed. Enter and Esc are Cancel (`cancel_id`), as on the web, where such a
/// question opens on Cancel; `danger_id` is red. Clean up of several worktrees that hold commits (F85).
#[allow(clippy::too_many_arguments)]
pub fn ask_listed(window: &mut Window, cx: &mut App, title: &str, message: &str, lose: Vec<crate::form::Lose>, labels: &[&str], cancel_id: usize, danger_id: Option<usize>, then: impl Fn(usize, &mut Window, &mut App) + 'static) {
    let b = Buttons { labels: labels.iter().map(|l| SharedString::from(l.to_string())).collect(), default_id: cancel_id, cancel_id, danger_id, primary: None };
    let a = Ask { title: title.to_string().into(), message: message.to_string().into(), ..Default::default() };
    let x = Extra { lose, ..Default::default() };
    open_with(window, cx, a, Some(b), Rc::new(move |r: Option<String>, w: &mut Window, cx: &mut App| {
        let i = match r { None => cancel_id, Some(s) if s.is_empty() => cancel_id, Some(s) => s.parse().unwrap_or(cancel_id) };
        then(i, w, cx)
    }), x);
}

/// The driver's press on a message box's button, by its label (false: no
/// such box or button).
pub fn ask_pick(label: &str, window: &mut Window, cx: &mut App) -> bool {
    let l = layer_w(window, cx);
    let i = l.read(cx).pending.as_ref().and_then(|p| p.buttons.as_ref()).and_then(|b| b.labels.iter().position(|x| x.as_ref() == label));
    let Some(i) = i else { return false };
    let Some(p) = l.update(cx, |l, cx| { cx.notify(); l.pop() }) else { return false };
    closed_top(&l, window, cx);
    window.defer(cx, move |w, cx| (p.then)(Some(i.to_string()), w, cx));
    true
}

static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

fn open(window: &mut Window, cx: &mut App, a: Ask, buttons: Option<Buttons>, then: Then) { open_with(window, cx, a, buttons, then, Extra::default()); }

fn open_with(window: &mut Window, cx: &mut App, a: Ask, buttons: Option<Buttons>, then: Then, mut x: Extra) -> u64 {
    if a.shared && x.width.is_none() { x.width = Some(T::FORM_W); }
    let l = layer_w(window, cx);
    // Over a form it stacks (the keys there kept); anything else it replaces.
    let keys = window.focused(cx);
    let old = l.update(cx, |l, _| match l.pending.take() {
        Some(mut f) if f.is_form() => { f.keys = keys; l.under.push(f); None }
        o => o,
    });
    // The one it replaces hears "cancelled", once the layer is let go.
    if let Some(o) = old { window.defer(cx, move |w, cx| (o.then)(None, w, cx)); }
    x.n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let n = x.n;
    let input = a.prompt.clone().map(|v| {
        let ph = a.placeholder.clone();
        cx.new(|cx| { let mut s = InputState::new(window, cx).placeholder(ph); s.set_value(v, window, cx); s })
    });
    // While the PC lock or the kid screen is on the focus stays there (F228; the web drops every
    // key outside the lock, src/webapp-html.js:6533): the dialog takes it when the lock goes.
    // A form starts in its first field, a prompt in its box (selected), a question on Cancel.
    let mut p = Pending { a, input, then, buttons, x, foc: 0, ring: false, focus: cx.focus_handle(), no: cx.focus_handle().tab_stop(true), yes: cx.focus_handle().tab_stop(true), scroll: ScrollHandle::new(), keys: None };
    if !crate::overlay::keys_held() {
        let first = p.input.clone().or_else(|| p.x.fields.first().filter(|f| f.0.typed()).map(|f| f.1.clone())).filter(|_| !p.on_cancel());
        // On Cancel or Close: its ring shown from the start (the web's focused Cancel).
        if p.on_cancel() || p.cancel_is_enter() { p.ring = true; }
        if let Some(i) = first { i.update(cx, |s, cx| { s.focus(window, cx); s.select_all(window, cx); }); } else { p.first_keys(cx).focus(window, cx); }
    }
    l.update(cx, |l, cx| { l.pending = Some(p); cx.notify(); });
    n
}

/// Ask a question or fill a form (form.rs): `submit(values, reply)` on the
/// action, the dialog busy until `reply` says done (it closes; `gone(true)`),
/// refused (the reason, and it stays) or stale (the question again). Cancel,
/// Esc or the scrim: `gone(false)`; nothing closes it while busy.
pub fn form(window: &mut Window, cx: &mut App, f: crate::form::Form, submit: impl Fn(Vec<(String, String)>, crate::form::FormReply, &mut Window, &mut App) + 'static, gone: impl Fn(bool, &mut Window, &mut App) + 'static) {
    form_held(window, cx, f, submit, gone);
}

/// `form`, held: what it gives back says something new in it later (F76).
pub fn form_held(window: &mut Window, cx: &mut App, f: crate::form::Form, submit: impl Fn(Vec<(String, String)>, crate::form::FormReply, &mut Window, &mut App) + 'static, gone: impl Fn(bool, &mut Window, &mut App) + 'static) -> crate::form::FormRef {
    let has_fields = !f.fields.is_empty();
    let ok = if !f.ok.is_empty() { f.ok.clone() } else if has_fields { "Save".into() } else { "OK".into() };
    let a = Ask { title: f.title.clone(), ok, ok_icon: f.ok_icon, ok_ico: f.ok_ico, danger: f.danger, ..Default::default() };
    let fields = make_fields(&f.fields, window, cx);
    let width = Some(if f.wide { T::FORM_W_WIDE } else if has_fields { T::FORM_W } else { T::ASK_W });
    let x = Extra { cancel: f.cancel.clone(), intro: f.intro.clone(), lose: f.lose.clone(), more: f.more, fields, submit: Some(Rc::new(submit)), width, close: f.close, focus_cancel: f.focus_cancel, ..Default::default() };
    crate::form::FormRef(open_with(window, cx, a, None, Rc::new(move |r, w, cx| gone(r.is_some(), w, cx)), x))
}

/// Form `n` is open (on top or under one), and whether its action is under way.
pub(crate) fn form_open(n: u64, cx: &App) -> Option<bool> {
    crate::win::slots::<AskLayer>(cx).into_iter().filter_map(|s| crate::win::get::<AskLayer>(s, cx))
        .find_map(|l| l.read(cx).pending.iter().chain(l.read(cx).under.iter()).find(|p| p.x.n == n).map(|p| p.x.busy))
}

/// A form's fields, each with its box (and a text area's own), and the keys it takes.
fn make_fields(fields: &[crate::form::FormField], window: &mut Window, cx: &mut App) -> Vec<Field> {
    fields.iter().map(|ff| {
        let (v, ph) = (ff.value.clone(), ff.placeholder.clone());
        let kind = ff.kind.clone();
        let st = cx.new(|cx| {
            let s = InputState::new(window, cx).placeholder(ph);
            let mut s = match kind { FieldKind::Secret => s.masked(true), FieldKind::Pin => s.masked(true).validate(|t, _| crate::form::pin_ok(t)), _ => s };
            s.set_value(v.clone(), window, cx);
            s
        });
        // A text area holds its own words; its box is the one the keys go to.
        let area = match &ff.kind {
            FieldKind::Area(rows) => { let (v, ph, rows) = (ff.value.clone(), ff.placeholder.clone(), *rows); Some(cx.new(|cx| { let mut s = crate::TextareaState::new(window, cx).rows(rows).placeholder(ph); s.set_value(v, window, cx); s })) }
            _ => None,
        };
        let keys = match &ff.kind {
            FieldKind::Check | FieldKind::Select(_) => vec![cx.focus_handle().tab_stop(true)],
            FieldKind::Radio(o) => o.iter().map(|x| cx.focus_handle().tab_stop(x.0 == ff.value)).collect(),
            FieldKind::Area(_) => area.iter().map(|a| a.read(cx).focus_handle(cx)).collect(),
            _ => vec![],
        };
        (ff.clone(), st, None, keys, area)
    }).collect()
}

/// Leaving something changed and not saved: one question everywhere
/// (`CrundiDS.leave`, Android's LeaveAsk): Leave, or Stay. `then(true)` to leave.
pub fn leave(window: &mut Window, cx: &mut App, words: Option<&str>, then: impl Fn(bool, &mut Window, &mut App) + 'static) {
    let f = crate::form::Form { title: "Leave this page?".into(), intro: words.unwrap_or("What you changed here is not saved.").to_string().into(),
        ok: "Leave".into(), danger: true, cancel: "Stay".into(), ..Default::default() };
    form(window, cx, f, |_, reply, w, cx| reply.done(w, cx), then);
}

/// A field: what it is, the box that holds its value (drawn for words), a
/// refusal with the words it was refused for, the keys of a check, a select,
/// a text area or a radio group's tiles, and a text area's own box.
type Field = (crate::form::FormField, Entity<InputState>, Option<(SharedString, String)>, Vec<FocusHandle>, Option<Entity<crate::TextareaState>>);

/// A field's value now (a text area's from its own box).
fn val(f: &Field, cx: &App) -> SharedString {
    match &f.4 { Some(a) => a.read(cx).value(), None => f.1.read(cx).value() }
}

/// Where the keys go in a field: its box, a check, a radio group's chosen tile.
fn field_keys(f: &Field, cx: &App) -> FocusHandle {
    match &f.0.kind {
        FieldKind::Radio(o) => { let v = f.1.read(cx).value(); o.iter().position(|x| x.0 == v.as_ref()).and_then(|i| f.3.get(i)).or(f.3.first()).cloned().unwrap_or_else(|| f.1.read(cx).focus_handle(cx)) }
        FieldKind::Check | FieldKind::Select(_) | FieldKind::Area(_) => f.3.first().cloned().unwrap_or_else(|| f.1.read(cx).focus_handle(cx)),
        _ => f.1.read(cx).focus_handle(cx),
    }
}

/// A check's or a radio group's value set (the top form's field `i`).
fn set_field(i: usize, v: String, window: &mut Window, cx: &mut App) {
    let l = layer_w(window, cx);
    let Some((st, keys, opts)) = l.read(cx).pending.as_ref().and_then(|p| p.x.fields.get(i)).map(|f| (f.1.clone(), f.3.clone(), match &f.0.kind { FieldKind::Radio(o) => Some(o.clone()), _ => None })) else { return };
    st.update(cx, |s, cx| s.set_value(v.clone(), window, cx));
    // A radio group: Tab reaches the chosen tile alone.
    if let Some(o) = opts { for (k, h) in keys.iter().enumerate() { let _ = h.clone().tab_stop(o.get(k).is_some_and(|x| x.0 == v)); } }
    l.update(cx, |_, cx| cx.notify());
}

/// A field's refusal while its box still holds the words refused.
fn standing(f: &Field, cx: &App) -> Option<SharedString> {
    f.2.as_ref().filter(|(_, v)| val(f, cx).as_ref() == v.as_str()).map(|(e, _)| e.clone())
}

/// The action waits: a required field empty, or a refusal standing.
fn blocked(fields: &[Field], cx: &App) -> bool {
    fields.iter().any(|f| (f.0.required && val(f, cx).trim().is_empty()) || standing(f, cx).is_some())
}

/// The form numbered `n` closes, done (`gone(true)`); on top or under a question.
pub(crate) fn form_done(n: u64, window: &mut Window, cx: &mut App) { form_gone(n, Some(String::new()), window, cx) }

fn form_gone(n: u64, r: Option<String>, window: &mut Window, cx: &mut App) {
    let l = form_layer(n, cx);
    let (p, top) = l.update(cx, |l, cx| {
        if l.pending.as_ref().is_some_and(|p| p.x.n == n) { cx.notify(); return (l.pop(), true); }
        let i = l.under.iter().position(|p| p.x.n == n);
        (i.map(|i| { cx.notify(); l.under.remove(i) }), false)
    });
    let Some(p) = p else { return };
    if top { closed_top(&l, window, cx); }
    window.defer(cx, move |w, cx| (p.then)(r, w, cx));
}

pub(crate) fn form_refused(n: u64, reason: SharedString, field: Option<String>, cx: &mut App) {
    form_layer(n, cx).update(cx, |l, cx| {
        let Some(p) = l.by_n(n) else { return };
        p.x.busy = false;
        match field.and_then(|f| p.x.fields.iter_mut().find(|x| x.0.name == f)) {
            Some(f) => { let v = val(f, cx).to_string(); f.2 = Some((reason, v)); }
            None => p.x.alert = Some(reason),
        }
        cx.notify();
    });
}

pub(crate) fn form_stale(n: u64, title: SharedString, intro: SharedString, cx: &mut App) {
    form_layer(n, cx).update(cx, |l, cx| {
        let Some(p) = l.by_n(n) else { return };
        p.x.busy = false;
        if !title.is_empty() { p.a.title = title; }
        p.x.intro = intro;
        p.x.alert = Some(crate::form::STALE.into());
        cx.notify();
    });
}

pub(crate) fn form_now(n: u64, now: crate::form::Form, alert: Option<SharedString>, window: &mut Window, cx: &mut App) {
    // Its fields as it asks now: a tick and its words set again, one gone when it no longer applies.
    let fields = make_fields(&now.fields, window, cx);
    form_layer(n, cx).update(cx, |l, cx| {
        let Some(p) = l.by_n(n) else { return };
        p.x.busy = false;
        // A title of its own (F89: gone, Close alone, "Remove X" without the question mark); none: the same.
        if !now.title.is_empty() { p.a.title = now.title; }
        p.x.intro = now.intro;
        p.x.lose = now.lose;
        p.x.more = now.more;
        p.x.fields = fields;
        if !now.ok.is_empty() { p.a.ok = now.ok; }
        (p.a.ok_icon, p.a.ok_ico, p.a.danger) = (now.ok_icon, now.ok_ico, now.danger);
        let was = p.on_cancel();
        (p.x.close, p.x.cancel, p.x.focus_cancel) = (now.close, now.cancel, now.focus_cancel);
        p.x.alert = alert;
        // Now Close alone (gone meanwhile) or Cancel first: the keys go there, its ring shown.
        if p.on_cancel() && !was { p.ring = true; p.foc = 0; let no = p.no.clone(); window.defer(cx, move |w, cx| no.focus(w, cx)); }
        cx.notify();
    });
}

/// The lock's start: the open dialog lets go of the keys (F228).
pub fn ask_release_focus(window: &mut Window, cx: &mut App) {
    let Some(h) = crate::win::get::<AskLayer>(crate::win::slot(window, cx), cx) else { return };
    let held = {
        let l = h.read(cx);
        let Some(p) = l.pending.as_ref() else { return };
        p.focus.contains_focused(window, cx)
    };
    if held { window.blur(cx); }
}

/// The lock's end: the open dialog takes the keys again.
pub fn ask_refocus(window: &mut Window, cx: &mut App) {
    let Some(h) = crate::win::get::<AskLayer>(crate::win::slot(window, cx), cx) else { return };
    let Some(k) = h.read(cx).pending.as_ref().map(|p| p.first_keys(cx)) else { return };
    k.focus(window, cx);
}

/// A confirm: `then(true)` on OK, `then(false)` otherwise.
pub fn ask_confirm(window: &mut Window, cx: &mut App, a: Ask, then: impl Fn(bool, &mut Window, &mut App) + 'static) {
    ask(window, cx, Ask { prompt: None, ..a }, move |r, w, cx| then(r.is_some(), w, cx));
}

/// The open dialog's answer (its buttons, keys, the driver's "dialog-answer").
/// False when nothing is open. The answer runs once the layer is let go
/// (`defer`). A form's action makes it busy and asks its `submit`; while
/// busy nothing closes it.
pub fn ask_answer(ok: bool, value: Option<String>, window: &mut Window, cx: &mut App) -> bool {
    let l = layer_w(window, cx);
    let (open, busy, submit, close) = match l.read(cx).pending.as_ref() { Some(p) => (true, p.x.busy, p.x.submit.clone(), p.x.close), None => (false, false, None, false) };
    if !open { return false; }
    // Close alone: Enter closes it, as Esc does; there is nothing to send.
    let ok = ok && !close;
    if busy { return true; }
    if let (true, Some(submit)) = (ok, submit) {
        let got = l.update(cx, |l, cx| {
            let p = l.pending.as_mut()?;
            // Required fields first: the action waits for their words.
            // Nor while a refusal stands (the words it was refused for unchanged).
            if blocked(&p.x.fields, cx) { return None; }
            p.x.busy = true;
            p.x.alert = None;
            for f in p.x.fields.iter_mut() { f.2 = None; }
            cx.notify();
            Some((p.x.fields.iter().map(|f| (f.0.name.clone(), val(f, cx).to_string())).collect::<Vec<_>>(), p.x.n))
        });
        let Some((mut values, n)) = got else { return true };
        if let (Some(v), Some(first)) = (value, values.first_mut()) { first.1 = v; }
        window.defer(cx, move |w, cx| submit(values, crate::form::FormReply { n }, w, cx));
        return true;
    }
    // Much is typed in it: "Leave this page?" over it before it goes (form.rs, `Dirty`).
    let asks = !ok && l.read(cx).pending.as_ref().is_some_and(|p| crate::form::dirty(p.x.fields.iter().map(|f| (&f.0, val(f, cx)))).asks());
    if asks {
        let n = l.read(cx).pending.as_ref().map(|p| p.x.n).unwrap_or_default();
        leave(window, cx, None, move |yes, window, cx| if yes { form_gone(n, None, window, cx) });
        return true;
    }
    let Some(p) = l.update(cx, |l, cx| { cx.notify(); l.pop() }) else { return false };
    closed_top(&l, window, cx);
    let r = if !ok { None } else if let Some(i) = &p.input {
        // The driver's value as given (an empty one too, as the Slint client's
        // dialog_answer); a press on OK or Enter: what the box holds.
        Some(value.unwrap_or_else(|| i.read(cx).value().to_string()))
    } else { Some(String::new()) };
    window.defer(cx, move |w, cx| (p.then)(r, w, cx));
    true
}

/// For the driver: words typed into the open dialog's first box (a form's
/// first field, or the question's own), not sent (Ask on the side's
/// question, as it is being written). False: no dialog, or no box in it.
pub fn ask_type(text: &str, window: &mut Window, cx: &mut App) -> bool {
    let l = layer_w(window, cx);
    let (input, area) = match l.read(cx).pending.as_ref() {
        Some(p) => match p.x.fields.iter().find(|f| f.0.typed() || f.4.is_some()) {
            Some(f) => (Some(f.1.clone()), f.4.clone()),
            None => (p.input.clone(), None),
        },
        None => return false,
    };
    let t = text.to_string();
    match (area, input) {
        (Some(a), _) => a.update(cx, |s, cx| s.set_value(t, window, cx)),
        (None, Some(i)) => i.update(cx, |s, cx| s.set_value(t, window, cx)),
        _ => return false,
    }
    l.update(cx, |_, cx| cx.notify());
    true
}

/// For the driver: the open dialog (the Slint client's names), or Null.
pub fn ask_props(cx: &App) -> Value {
    let Some(h) = here(cx) else { return Value::Null };
    let Some(p) = h.read(cx).pending.as_ref() else { return Value::Null };
    let a = &p.a;
    let mut v = json!({ "title": a.title.to_string(), "message": a.message.to_string(), "ok": if a.ok.is_empty() { "OK".to_string() } else { a.ok.to_string() }, "okIcon": a.ok_icon.is_some(),
        "danger": a.danger, "prompt": a.prompt.is_some(), "value": p.input.as_ref().map(|i| i.read(cx).value().to_string()).unwrap_or_default(),
        "cancel": if p.x.cancel.is_empty() { if p.x.close { "Close".to_string() } else { "Cancel".to_string() } } else { p.x.cancel.to_string() }, "close": p.x.close,
        "focus": if p.foc == 0 { "cancel" } else { "ok" }, "ring": p.ring, "busy": p.x.busy, "alert": p.x.alert.as_ref().map(|s| s.to_string()),
        "intro": p.x.intro.to_string(), "form": p.x.submit.is_some(),
        "under": h.read(cx).under.iter().map(|u| u.a.title.to_string()).collect::<Vec<_>>(),
        "fields": p.x.fields.iter().map(|f| json!({ "name": f.0.name, "label": f.0.label.to_string(), "value": val(f, cx).to_string(), "error": standing(f, cx).map(|s| s.to_string()),
            "desc": match &f.0.live { Some(l) => (l.0)(&val(f, cx)).to_string(), None => f.0.desc.to_string() }, "descMono": f.0.mono && f.0.live.is_some(), "picks": f.0.picks.iter().map(|p| p.to_string()).collect::<Vec<_>>(),
            "kind": match &f.0.kind { FieldKind::Text => "text", FieldKind::Secret => "secret", FieldKind::Pin => "pin", FieldKind::Check => "check", FieldKind::Radio(_) => "radio", FieldKind::Select(_) => "select", FieldKind::Area(_) => "area" },
            "options": match &f.0.kind { FieldKind::Radio(o) => o.iter().map(|x| x.0.clone()).collect::<Vec<_>>(), FieldKind::Select(o) => o.iter().map(|x| x.0.clone()).collect::<Vec<_>>(), _ => vec![] } })).collect::<Vec<_>>(),
        "lose": p.x.lose.iter().map(|r| json!({ "mark": r.mark.to_string(), "name": r.name.to_string() })).collect::<Vec<_>>() });
    if let Some(b) = &p.buttons {
        v["buttons"] = json!(b.labels.iter().map(|l| l.to_string()).collect::<Vec<_>>());
        v["ok"] = json!(b.labels.get(b.default_id).map(|l| l.to_string()).unwrap_or_default());
        v["cancel"] = json!(b.labels.get(b.cancel_id).map(|l| l.to_string()).unwrap_or_default());
        v["red"] = json!(b.danger_id.and_then(|i| b.labels.get(i)).map(|l| l.to_string()));
    }
    v
}

/// The keys on a dialog: ← → move a question's keys between Cancel and the
/// action (as Tab does; the ring shows from then). Enter on a button presses
/// it (the button's own); in a field it is the action; on the card of a
/// message box its default. (Cancel and the action answer on the key's
/// press, before the button's own on its release: the dialog is gone by then.)
fn foot_key(key: &str, window: &mut Window, cx: &mut App) -> Option<bool> {
    let l = layer_w(window, cx);
    let (texty, buttons, no, yes, card, in_text) = match l.read(cx).pending.as_ref() {
        Some(p) => (p.input.is_some() || !p.x.fields.is_empty(), p.buttons.is_some(), p.no.clone(), p.yes.clone(), p.focus.is_focused(window),
            p.input.iter().chain(p.x.fields.iter().map(|f| &f.1)).any(|i| i.read(cx).focus_handle(cx).contains_focused(window, cx))
                || p.x.fields.iter().filter(|f| !matches!(f.0.kind, FieldKind::Select(_) | FieldKind::Area(_))).flat_map(|f| f.3.iter()).any(|h| h.is_focused(window))),
        None => return None,
    };
    match key {
        "enter" if in_text || yes.is_focused(window) => Some(true),
        "enter" if no.is_focused(window) => Some(false),
        "enter" if card => Some(buttons),
        // On a message box's button: the button's own press.
        "enter" => None,
        "left" | "right" if !texty && !buttons => {
            let (foc, h) = if key == "left" { (0, no) } else { (1, yes) };
            h.focus(window, cx);
            l.update(cx, |l, cx| if let Some(p) = l.pending.as_mut() { p.foc = foc; p.ring = true; cx.notify(); });
            None
        }
        _ => None,
    }
}

/// A context menu at a window point; `then(id)` when an item is picked
/// (nothing when it is dismissed). The one menu (menu.rs).
pub fn menu_at(cx: &mut App, at: Point<Pixels>, items: Vec<MenuEntry>, then: impl Fn(String, &mut Window, &mut App) + 'static) {
    let rows = items.into_iter().map(|e| {
        let mut r = crate::menu::MenuRow::item(e.id, e.label).off(e.disabled);
        r.icon = e.icon; r.danger = e.danger; r.sep = e.sep;
        r
    }).collect();
    open_menu(cx, crate::menu::Placement::At(at), rows, crate::menu::MenuOpts::default(), then);
}

/// Open the menu (menu.rs): `rows` at `place`; `then(id)` on a pick. A menu
/// already open closes first; a press on the opener whose menu just closed
/// opens nothing.
pub fn open_menu(cx: &mut App, place: crate::menu::Placement, rows: Vec<crate::menu::MenuRow>, opts: crate::menu::MenuOpts, then: impl Fn(String, &mut Window, &mut App) + 'static) {
    let l = layer(cx);
    if let (Some(o), Some((shut, at))) = (opts.opener.as_ref(), l.read(cx).shut.as_ref()) {
        if o == shut && at.elapsed() < std::time::Duration::from_millis(300) { return; }
    }
    // A menu with a model draws its rows from it.
    let rows = match opts.model.clone() { Some(f) => f(cx), None => rows };
    let old = l.update(cx, |l, cx| { cx.notify(); l.menu.replace(crate::menu::Open::new(rows, place, opts, Rc::new(then))) });
    let w = crate::win::window_of(crate::win::slot_now(cx), cx);
    if let Some(c) = old.and_then(|o| o.opts.closed) { cx.defer(move |cx| { if let Some(w) = w { let _ = w.update(cx, |_, w, cx| c(w, cx)); } }); }
}

/// The open menu's opener (it draws itself open while its menu shows).
pub fn menu_opener(cx: &App) -> Option<SharedString> {
    here(cx).and_then(|h| h.read(cx).menu.as_ref().and_then(|m| m.opts.opener.clone()))
}

/// The openers of the menus open now, in every window.
pub fn menu_openers(cx: &App) -> Vec<SharedString> {
    crate::win::slots::<AskLayer>(cx).into_iter().filter_map(|s| crate::win::get::<AskLayer>(s, cx)).filter_map(|l| l.read(cx).menu.as_ref().and_then(|m| m.opts.opener.clone())).collect()
}

/// Draw the menu `opener` opened again from its model, in whichever window it is (what it shows was read again).
pub fn menu_refresh_of(opener: &str, cx: &mut App) {
    for s in crate::win::slots::<AskLayer>(cx) {
        let Some(l) = crate::win::get::<AskLayer>(s, cx) else { continue };
        let Some(f) = l.read(cx).menu.as_ref().filter(|m| m.opts.opener.as_deref() == Some(opener)).and_then(|m| m.opts.model.clone()) else { continue };
        let rows = f(cx);
        l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { m.set_top(rows); cx.notify(); });
    }
}

/// Close the menu `opener` opened, in whichever window it is, nothing picked (what it was for went: F71). True when
/// one closed.
pub fn menu_close_of(opener: &str, cx: &mut App) -> bool {
    for s in crate::win::slots::<AskLayer>(cx) {
        let Some(l) = crate::win::get::<AskLayer>(s, cx) else { continue };
        if l.read(cx).menu.as_ref().and_then(|m| m.opts.opener.as_deref()) != Some(opener) { continue; }
        let m = l.update(cx, |l, cx| { cx.notify(); l.menu.take() });
        let w = crate::win::window_of(s, cx);
        if let (Some(c), Some(w)) = (m.and_then(|m| m.opts.closed), w) { cx.defer(move |cx| { let _ = w.update(cx, |_, w, cx| c(w, cx)); }); }
        return true;
    }
    false
}

/// Close the open menu, nothing picked.
pub fn menu_close(window: &mut Window, cx: &mut App) {
    let l = layer_w(window, cx);
    let Some(m) = l.update(cx, |l, cx| { let m = l.menu.take(); if let Some(m) = &m { cx.notify(); l.shut = m.opts.opener.clone().map(|o| (o, std::time::Instant::now())); } m }) else { return };
    if let Some(c) = m.opts.closed { window.defer(cx, move |w, cx| c(w, cx)); }
}

/// A right-click on the open menu's row `id`: the menu closes and its `secondary` is told (false: it has none).
pub fn menu_secondary(id: &str, at: Point<Pixels>, window: &mut Window, cx: &mut App) -> bool {
    let l = layer_w(window, cx);
    let Some(f) = l.read(cx).menu.as_ref().and_then(|m| m.opts.secondary.clone()) else { return false };
    menu_close(window, cx);
    f(id, at, window, cx);
    true
}

/// The pointer over item `i` (of the submenu: `side`): the keys go on from there (no ring).
pub(crate) fn menu_hover(i: usize, side: bool, cx: &mut App) {
    let l = layer(cx);
    l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() {
        let m = if side { match m.side.as_deref_mut() { Some(s) => s, None => return } } else { m };
        if m.hi != Some(i) || m.ring { m.hi = Some(i); m.ring = false; cx.notify(); }
    });
}

/// The open menu drawn again from its model (a `meta` that arrived, a choice
/// made elsewhere): rows open in place stay open, the keys stay on their row.
/// A menu with no model, or none open: nothing.
pub fn menu_refresh(cx: &mut App) {
    let l = layer(cx);
    let Some(f) = l.read(cx).menu.as_ref().and_then(|m| m.opts.model.clone()) else { return };
    let rows = f(cx);
    l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { m.set_top(rows); cx.notify(); });
}

/// The driver's pick of a menu item by id (false: no menu, or no such enabled
/// item). The answer runs once the layer is let go (cx.defer). A row with
/// rows opens them in place; the back row goes back; a row that keeps the
/// menu open (a switch) is told and the menu stays, drawn again.
pub fn menu_pick(id: &str, window: &mut Window, cx: &mut App) -> bool {
    let l = layer_w(window, cx);
    // A submenu's row first (its ids are its own), then the menu's.
    let find = |rows: &[crate::menu::MenuRow]| rows.iter().find(|r| r.id == id && r.kind == crate::menu::RowKind::Item).map(|r| (r.off, r.keep, !r.kids.is_empty(), r.beside));
    let found = l.read(cx).menu.as_ref().and_then(|m| m.side.as_ref().and_then(|s| find(&s.rows)).or_else(|| find(&m.rows)));
    let row = found.map(|r| (r.0, r.1, r.2));
    match found {
        // Its rows beside the menu: the menu stays; by a key, on their first item.
        Some((false, _, true, true)) => {
            let keyboard = window.last_input_was_keyboard();
            l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { if m.side.as_ref().is_none_or(|s| s.from.as_deref() != Some(id)) { m.open_side(id, keyboard); } cx.notify(); });
            return true;
        }
        _ => {}
    }
    match row {
        Some((false, _, true)) => { l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { m.side = None; m.open_sub(id); cx.notify(); }); return true; }
        Some((false, true, _)) if id == crate::menu::BACK => { l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { m.back(); cx.notify(); }); return true; }
        Some((false, true, false)) => {
            let then = l.update(cx, |l, cx| l.menu.as_mut().map(|m| { if let Some(s) = m.side.as_deref_mut() { s.flip(id); } m.flip(id); cx.notify(); m.then.clone() }));
            let Some(then) = then else { return false };
            let id = id.to_string();
            window.defer(cx, move |w, cx| { then(id, w, cx); menu_refresh(cx); });
            return true;
        }
        _ => {}
    }
    let ok = row.is_some_and(|r| !r.0);
    let Some(m) = l.update(cx, |l, cx| { cx.notify(); l.menu.take() }) else { return false };
    if !ok { return false; }
    let (then, closed, id) = (m.then.clone(), m.opts.closed.clone(), id.to_string());
    window.defer(cx, move |w, cx| { then(id, w, cx); if let Some(c) = closed { c(w, cx); } });
    true
}

/// For the driver: the open menu, or Null.
pub fn menu_props(cx: &App) -> Value {
    let Some(h) = here(cx) else { return Value::Null };
    let Some(m) = h.read(cx).menu.as_ref() else { return Value::Null };
    let at = m.place.origin();
    let items: Vec<Value> = m.rows.iter().filter(|r| r.kind == crate::menu::RowKind::Item)
        .map(|i| json!({ "id": i.id, "label": i.label.to_string(), "desc": i.desc.to_string(), "value": i.value.to_string(), "danger": i.danger, "enabled": !i.off, "on": i.on,
            "switch": i.switch, "keep": i.keep, "more": !i.kids.is_empty(), "beside": i.beside })).collect();
    let side = m.side.as_ref().map(|s| json!({ "items": s.rows.iter().filter(|r| r.kind == crate::menu::RowKind::Item).map(|i| json!({ "id": i.id, "label": i.label.to_string(), "enabled": !i.off, "on": i.on })).collect::<Vec<_>>(),
        "hi": s.hi.and_then(|h| s.rows.get(h)).map(|r| r.id.clone()), "ring": s.ring }));
    json!({ "x": f32::from(at.x), "y": f32::from(at.y), "w": f32::from(m.card_at.get().size.width), "items": items, "hi": m.hi.and_then(|h| m.rows.get(h)).map(|r| r.id.clone()), "ring": m.ring, "sub": m.sub, "side": side,
        "title": m.rows.iter().find(|r| r.kind == crate::menu::RowKind::Title).map(|r| r.label.to_string()),
        "line": m.rows.iter().find(|r| r.kind == crate::menu::RowKind::Desc).map(|r| r.label.to_string()) })
}

/// One open dialog's card (`top`: the one that hears the keys and the pointer).
fn draw(p: &Pending, top: bool, window: &Window, cx: &App) -> AnyElement {
    use gpui_component::FocusableExt as _;
    let x = &p.x;
    let busy = x.busy;
    let ok_label = if p.a.ok.is_empty() { SharedString::from("OK") } else { p.a.ok.clone() };
    let cancel_label = if !x.cancel.is_empty() { x.cancel.clone() } else if x.close { SharedString::from("Close") } else { SharedString::from("Cancel") };
    let kind = if p.a.danger { crate::Kind::Danger } else { crate::Kind::Primary };
    // The ring on the foot button the keys are on (only after a key: the
    // kit's own ring off, as the web's :focus-visible).
    let ring = |b: gpui_component::button::Button, on: bool| { let b = b.focus_ring(false); if on { b.shadow(crate::looks::ring(T::bg2())) } else { b } };
    // Off while a required field is empty or a refusal stands (DS › Form).
    let off = blocked(&x.fields, cx);
    let ok_btn = if busy { crate::busy("ask-ok", ok_label, kind, crate::Ctl::Normal) }
        else { crate::disabled(ring(crate::sized(crate::look(gpui_component::button::Button::new("ask-ok"), kind), Some(ok_label), p.a.ok_icon, false, crate::Ctl::Normal).when_some(p.a.ok_ico, |b, i| b.icon(gpui_component::Icon::new(i))), p.ring && p.foc == 1 && p.yes.is_focused(window)).track_focus(&p.yes).on_click(|_, w, cx| { ask_answer(true, None, w, cx); }), off) };
    let cancel = crate::disabled(ring(button("ask-cancel", cancel_label), p.ring && p.foc == 0 && p.no.is_focused(window)).track_focus(&p.no).on_click(|_, w, cx| { ask_answer(false, None, w, cx); }), busy);
    let mut body = div().flex().flex_col().gap(T::S_3).px(T::S_3).py(T::S_1)
        .when_some(x.alert.clone(), |d, a| d.child(crate::form::alert_line(a)))
        .when(!p.a.message.is_empty(), |d| d.child(crate::form::para(p.a.message.clone())))
        .when(!x.intro.is_empty(), |d| d.child(crate::form::para(x.intro.clone())))
        .when(!x.lose.is_empty(), |d| d.child(crate::form::lose_list(&x.lose, x.more)))
        .children(p.input.as_ref().map(|i| input(i)));
    for (i, fld) in x.fields.iter().enumerate() {
        let (f, st) = (&fld.0, &fld.1);
        let err = standing(fld, cx);
        // A line made from the words typed (FormField::live) stands in for the fixed one.
        let desc: SharedString = match &f.live { Some(l) => (l.0)(&val(fld, cx)), None => f.desc.clone() };
        let label = |d: Div| d.when(!f.label.is_empty(), |d| d.child(div().mb(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(f.label.clone())));
        let under = |d: Div| match err.clone() {
            Some(e) => d.child(div().mt(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::bad()).child(e)),
            // The live line of a mono field is a folder: in mono too, as the web's `.shl-wt-new__at`.
            None if !desc.is_empty() => d.child(div().mt(T::S_2).text_size(T::TX_META).line_height(relative(1.45)).text_color(T::t3()).when(f.mono && f.live.is_some(), |d| d.font_family(T::MONO_DS)).child(desc.clone())),
            None => d,
        };
        let el = match &f.kind {
            // DS › Check: the box, its words 12.5 `t2`, its line 12 `t3` under them; a press or Space flips it.
            FieldKind::Check => {
                let on = st.read(cx).value().as_ref() == "true";
                let h = fld.3.first().cloned().unwrap_or_else(|| cx.focus_handle());
                let ring = h.is_focused(window) && window.last_input_was_keyboard();
                let flip = move |window: &mut Window, cx: &mut App| set_field(i, if on { "false".into() } else { "true".into() }, window, cx);
                let flip2 = flip.clone();
                div().flex().flex_col().child(div().id(("ask-check", i)).track_focus(&h).flex().items_start().gap(T::S_2).min_w_0().cursor_pointer()
                    .on_click(move |_, w, cx| flip(w, cx))
                    .on_key_down(move |e: &KeyDownEvent, w, cx| if e.keystroke.key == "space" { cx.stop_propagation(); flip2(w, cx); })
                    .child(div().mt(px(1.)).flex_none().rounded(T::R_KEY).when(ring, |d| d.shadow(crate::looks::ring(T::bg2()))).child(crate::check_box(on)))
                    .child(div().flex().flex_col().min_w_0()
                        .child(crate::find::mark(f.label.clone()))
                        .child(div().text_size(T::TX_DESC).line_height(relative(1.5)).text_color(T::t2()).child(f.label.clone()))
                        .when(!f.desc.is_empty(), |d| d.child(div().mt(T::S_2).text_size(T::TX_META).line_height(relative(1.45)).text_color(T::t3()).child(f.desc.clone())))))
                    .when_some(err.clone(), |d, e| d.child(div().mt(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::bad()).child(e)))
            }
            // DS › Option tiles in a column, 8 apart: a press chooses; the arrows choose the next.
            FieldKind::Radio(opts) => {
                let v = st.read(cx).value().to_string();
                let n = opts.len();
                let mut col = div().flex().flex_col().gap(T::S_2);
                for (k, (val, words, line)) in opts.iter().enumerate() {
                    let Some(h) = fld.3.get(k).cloned() else { continue };
                    let vals: Vec<String> = opts.iter().map(|o| o.0.clone()).collect();
                    let keys = fld.3.clone();
                    let pick = val.clone();
                    let hk = h.clone();
                    col = col.child(crate::option_tile(("ask-opt", i * 64 + k), words.clone(), line.clone(), *val == v).track_focus(&h)
                        .on_click(move |_, w, cx| { hk.focus(w, cx); set_field(i, pick.clone(), w, cx); })
                        .on_key_down(move |e: &KeyDownEvent, w, cx| {
                            let d: isize = match e.keystroke.key.as_str() { "down" | "right" => 1, "up" | "left" => -1, _ => return };
                            cx.stop_propagation();
                            let j = ((k as isize + d).rem_euclid(n as isize)) as usize;
                            if let Some(h) = keys.get(j) { h.focus(w, cx); }
                            set_field(i, vals[j].clone(), w, cx);
                        }));
                }
                under(label(div().flex().flex_col()).child(col))
            }
            // DS › Select the whole width, its menu under it with the chosen one ticked.
            FieldKind::Select(opts) => {
                let v = st.read(cx).value().to_string();
                let on = opts.iter().position(|o| o.0 == v);
                let vals: Vec<String> = opts.iter().map(|o| o.0.clone()).collect();
                let words = on.and_then(|k| opts.get(k)).map(|o| o.1.clone()).unwrap_or_default();
                let sel = crate::dropdown::choices(("ask-select", i), words, opts.iter().map(|o| o.1.clone()).collect(), vec![], on, false, true, move |k, w, cx| { if let Some(x) = vals.get(k) { set_field(i, x.clone(), w, cx); } })
                    .invalid(err.is_some());
                under(label(div().flex().flex_col()).child(match fld.3.first() { Some(h) => sel.focus(h.clone()), None => sel }))
            }
            // DS › Text area, its rows high; Enter is a new line.
            FieldKind::Area(_) => match &fld.4 {
                Some(a) => under(label(div().flex().flex_col()).child(crate::textarea(a).when(f.mono, |i| i.font_family(T::MONO_DS)).when(err.is_some(), |i| i.border_color(T::bad())))),
                None => div(),
            },
            FieldKind::Secret | FieldKind::Pin => under(label(div().flex().flex_col())
                .child(crate::secret_field(st).when(f.mono, |i| i.font_family(T::MONO_DS)).when(err.is_some(), |i| i.border_color(T::bad())))),
            FieldKind::Text => {
                // Its picks under its line, 4 apart (the web's `.shl-wt-new__chips`): a press puts the words in it.
                let picks = (!f.picks.is_empty()).then(|| div().flex().flex_wrap().gap(T::S_1).mt(T::S_1).children(f.picks.iter().enumerate().map(|(k, b)| {
                    let (b2, st2) = (b.to_string(), st.clone());
                    crate::tip::tip(crate::form::chip(("ask-pick", i * 64 + k), b.clone(), f.mono), format!("Use {b}"))
                        .on_click(move |_, w, cx| { set_field(i, b2.clone(), w, cx); st2.update(cx, |s, cx| s.focus(w, cx)); })
                })));
                under(label(div().flex().flex_col())
                    .child(input(st).when(f.mono, |i| i.font_family(T::MONO_DS)).when(err.is_some(), |i| i.border_color(T::bad())))).children(picks)
            }
        };
        body = body.child(el);
    }
    let foot = match &p.buttons {
        // Nothing to do but read it: Close alone.
        None if x.close => div().flex().justify_end().items_center().pt(T::S_3).px(T::S_3).child(cancel).into_any_element(),
        None => div().flex().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
            .child(cancel).child(ok_btn).into_any_element(),
        Some(b) => div().flex().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
            .children(b.labels.iter().enumerate().rev().map(|(i, label)| {
                let l = label.to_string();
                let el = if b.primary == Some(i) && b.danger_id != Some(i) { primary(("ask-btn", i), label.clone()) } else if b.danger_id == Some(i) { crate::danger(("ask-btn", i), label.clone()) } else { button(("ask-btn", i), label.clone()) };
                // Enter presses Cancel here: its ring says so while the card has the keys (F102, the web's focused Cancel).
                let el = el.when(i == b.cancel_id && p.cancel_is_enter() && p.ring && p.focus.is_focused(window), |e| e.shadow(crate::looks::ring(T::bg2())));
                el.on_click(move |_, w, cx| { ask_pick(&l, w, cx); })
            }))
            .into_any_element(),
    };
    let children: Vec<AnyElement> = vec![
        div().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).font_weight(T::W_500).text_color(T::t1()).when(p.a.title.is_empty(), |d| d.hidden()).child(p.a.title.clone()).into_any_element(),
        body.into_any_element(),
        foot,
    ];
    let width = x.width.unwrap_or(if p.input.is_some() { T::FORM_W } else { T::ASK_W });
    // One under the top: its scrim and card drawn, nothing it does (the top's scrim is over it).
    let (on_close, on_key): (Rc<dyn Fn(&mut Window, &mut App)>, Rc<dyn Fn(&KeyDownEvent, &mut Window, &mut App)>) = if top {
        (Rc::new(move |w, cx| { ask_answer(false, None, w, cx); }),
         Rc::new(move |e, w, cx| if crate::overlay::keys_held() {} else { match e.keystroke.key.as_str() {
            "escape" => { ask_answer(false, None, w, cx); }
            k => if let Some(ok) = foot_key(k, w, cx) { ask_answer(ok, None, w, cx); },
        } }))
    } else { (Rc::new(|_, _| {}), Rc::new(|_, _, _| {})) };
    let m = crate::Modal { id: "ask-dialog", width, focus: p.focus.clone(), scroll: p.scroll.clone(), on_close, on_key };
    crate::overlay_modal(m, window, children).into_any_element()
}

impl Render for AskLayer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // The toast's own view (its changes redraw it alone).
        let mut root = div().child(crate::toast_layer(cx));
        if let Some(m) = &self.menu {
            root = root.child(crate::menu::draw(m, window.viewport_size(), |_, w, cx| menu_close(w, cx)));
        }
        // The forms under the top first, each with its own scrim; only the
        // top hears the keys and the pointer.
        let depth = self.under.len();
        if let Some(p) = self.pending.as_mut() {
            if p.yes.is_focused(window) { p.foc = 1; } else if p.no.is_focused(window) { p.foc = 0; }
        }
        for (i, p) in self.under.iter().chain(self.pending.iter()).enumerate() {
            root = root.child(div().id(("ask-level", i)).child(draw(p, i == depth, window, cx)));
        }
        root
    }
}

#[cfg(test)]
mod tests {
    use super::{ask, ask_answer, ask_confirm, ask_layer, ask_props, foot_key, form, layer, menu_at, menu_props, Ask, MenuEntry};
    use crate::form::FieldKind;
    use crundi_theme::IconName;
    use gpui::{div, point, px, AppContext as _, Context, IntoElement, ParentElement as _, Render, Styled as _, Window};
    use std::rc::Rc;
    use std::cell::RefCell;

    struct Host;
    impl Render for Host {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { div().size_full().child(ask_layer(cx)) }
    }

    fn setup(cx: &mut gpui::TestAppContext) -> &mut gpui::VisualTestContext {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let (_, vcx) = cx.add_window_view(|_, _| Host);
        vcx
    }

    #[gpui::test]
    fn a_form_is_busy_then_refused_then_stale_then_done(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let got: Rc<RefCell<Vec<(Vec<(String, String)>, crate::form::FormReply)>>> = Rc::default();
        let gone: Rc<RefCell<Option<bool>>> = Rc::default();
        let (g1, g2) = (got.clone(), gone.clone());
        vcx.update(|window, cx| {
            let f = crate::form::Form { title: "Rename".into(), fields: vec![crate::form::FormField::new("name", "Name", "notes.md")], ..Default::default() };
            form(window, cx, f, move |v, r, _, _| g1.borrow_mut().push((v, r)), move |ok, _, _| *g2.borrow_mut() = Some(ok));
            assert_eq!(ask_props(cx)["fields"][0]["value"], "notes.md");
            assert!(ask_answer(true, None, window, cx));
            assert_eq!(ask_props(cx)["busy"], true);
        });
        vcx.run_until_parked();
        assert_eq!(got.borrow().len(), 1, "the action ran once, in defer");
        assert_eq!(got.borrow()[0].0, vec![("name".to_string(), "notes.md".to_string())]);
        vcx.update(|window, cx| {
            // Busy: nothing closes it, nor runs the action again.
            assert!(ask_answer(false, None, window, cx));
            assert!(ask_answer(true, None, window, cx));
            assert!(!ask_props(cx).is_null());
            let r = got.borrow()[0].1;
            r.refused("A file of that name is there", None, cx);
            let p = ask_props(cx);
            assert_eq!((p["busy"].as_bool(), p["alert"].as_str()), (Some(false), Some("A file of that name is there")), "refused: the reason, still open");
            r.stale("Rename notes.md", "It was renamed since.", cx);
            let p = ask_props(cx);
            assert_eq!((p["title"].as_str(), p["alert"].as_str(), p["intro"].as_str()), (Some("Rename notes.md"), Some(crate::form::STALE), Some("It was renamed since.")));
            assert!(ask_answer(true, None, window, cx));
        });
        vcx.run_until_parked();
        assert_eq!(got.borrow().len(), 2);
        vcx.update(|window, cx| { let r = got.borrow()[1].1; r.done(window, cx); assert!(ask_props(cx).is_null()); });
        vcx.run_until_parked();
        assert_eq!(*gone.borrow(), Some(true));
        // A late answer for a closed form changes nothing.
        vcx.update(|_, cx| { let r = got.borrow()[0].1; r.refused("late", None, cx); assert!(ask_props(cx).is_null()); });
    }

    /// A right-click on a row: the menu closes and the row's own menu is told (the 56 rail's worktrees).
    #[gpui::test]
    fn a_right_click_on_a_menus_row(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let told: Rc<RefCell<Vec<String>>> = Rc::default();
        let t = told.clone();
        vcx.update(|window, cx| {
            let rows = vec![crate::menu::MenuRow::item("wt:trees@a-1", "a"), crate::menu::MenuRow::item("wt:trees@b-2", "b")];
            let opts = crate::menu::MenuOpts { secondary: Some(Rc::new(move |id, _, _, _| t.borrow_mut().push(id.to_string()))), ..Default::default() };
            crate::ask::open_menu(cx, crate::menu::Placement::At(point(px(10.), px(10.))), rows, opts, |_, _, _| {});
            assert!(!crate::ask::menu_props(cx).is_null());
            assert!(crate::ask::menu_secondary("wt:trees@b-2", point(px(20.), px(30.)), window, cx));
            assert!(crate::ask::menu_props(cx).is_null(), "the menu closed");
            // None open (or none asked for): nothing told.
            assert!(!crate::ask::menu_secondary("wt:trees@a-1", point(px(0.), px(0.)), window, cx));
        });
        vcx.run_until_parked();
        assert_eq!(*told.borrow(), ["wt:trees@b-2"]);
    }

    /// F73: a very long name makes no menu wider than 360: it is cut at its end.
    #[gpui::test]
    fn a_menu_is_never_wider_than_360(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let long = "very-long-branch-name-".repeat(12);
        vcx.update(|_, cx| {
            let rows = vec![crate::menu::MenuRow::title(long.clone()), crate::menu::MenuRow::item("open", long.clone()), crate::menu::MenuRow::item("files", "Open in Files")];
            crate::ask::open_menu(cx, crate::menu::Placement::At(point(px(10.), px(10.))), rows, crate::menu::MenuOpts::default(), |_, _, _| {});
        });
        vcx.run_until_parked();
        let w = vcx.update(|_, cx| crate::ask::menu_props(cx)["w"].as_f64().unwrap_or(0.));
        assert!(w > 200. && w <= 360., "the card is {w} wide");
    }

    /// The owner's try (31 Dec): a group opened in place near the window's foot slid the whole menu up. It keeps its corner,
    /// its rows scroll inside, and it moves up only where less than 240 of it would show.
    #[gpui::test]
    fn a_group_opened_in_place_keeps_the_menus_place(cx: &mut gpui::TestAppContext) {
        use crate::menu::{MenuOpts, MenuRow, Placement};
        let vcx = setup(cx);
        vcx.simulate_resize(gpui::size(px(800.), px(800.)));
        let card = |vcx: &mut gpui::VisualTestContext| { vcx.run_until_parked(); vcx.update(|window, cx| { window.draw(cx).clear(cx); super::here(cx).unwrap().read(cx).menu.as_ref().unwrap().scroll.bounds() }) };
        let open = |y: f32, vcx: &mut gpui::VisualTestContext| {
            vcx.update(|_, cx| {
                let kids: Vec<MenuRow> = (0..30).map(|i| MenuRow::item(format!("k{i}"), format!("Run {i}"))).collect();
                let rows = vec![MenuRow::title("Trees"), MenuRow::item("a", "login-page"), MenuRow::item("g", "Factory runs").more(kids)];
                crate::ask::open_menu(cx, Placement::At(point(px(60.), px(y))), rows, MenuOpts { keyboard: true, ..Default::default() }, |_, _, _| {});
            });
        };
        open(300., vcx);
        let was = card(vcx);
        vcx.simulate_keystrokes("down");
        vcx.simulate_keystrokes("enter");
        let now = card(vcx);
        assert!(now.size.height > was.size.height, "the group's rows show: {was:?} {now:?}");
        assert_eq!(now.origin, was.origin, "it keeps its corner");
        assert!(now.bottom() <= px(792.5), "inside the window: {now:?}");
        vcx.simulate_keystrokes("left");
        assert_eq!(card(vcx).origin, was.origin, "and back");
        vcx.simulate_keystrokes("escape");
        open(660., vcx);
        card(vcx);
        vcx.simulate_keystrokes("down");
        vcx.simulate_keystrokes("enter");
        let low = card(vcx);
        assert!(low.size.height >= px(239.) && low.size.height <= px(241.) && low.bottom() <= px(792.5), "no room under it: 240 of it shows: {low:?}");
    }

    /// F76: a held form says something new from outside its action (what it was for went), and is known closed after.
    #[gpui::test]
    fn a_held_form_is_told_from_outside(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let held = vcx.update(|window, cx| {
            let f = crate::form::Form { title: "Remove spike?".into(), intro: "The folder is deleted.".into(), ok: "Remove".into(), danger: true,
                fields: vec![crate::form::FormField::check("branch", "Also delete the branch", false)], ..Default::default() };
            crate::ask::form_held(window, cx, f, |_, _, _, _| {}, |_, _, _| {})
        });
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            assert_eq!(held.open(cx), Some(false), "open, nothing under way");
            held.now(crate::form::Form { title: "Remove spike".into(), intro: "spike is no longer there: it was removed meanwhile.".into(), close: true, ..Default::default() }, None, window, cx);
        });
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            let p = ask_props(cx);
            assert_eq!((p["title"].as_str(), p["close"].as_bool(), p["cancel"].as_str(), p["fields"].as_array().map(Vec::len)), (Some("Remove spike"), Some(true), Some("Close"), Some(0)));
            assert!(p["intro"].as_str().unwrap().contains("no longer there"));
            assert!(ask_answer(true, None, window, cx), "Enter closes it");
        });
        vcx.run_until_parked();
        vcx.update(|_, cx| assert_eq!(held.open(cx), None, "closed"));
    }

    /// F85: a listed question with three answers: its rows with what each holds, the red one, Enter and Esc are Cancel,
    /// and a press on the other answer gives its index.
    #[gpui::test]
    fn a_listed_question_with_its_own_buttons(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let got = Rc::new(std::cell::Cell::new(9usize));
        let open = |vcx: &mut gpui::VisualTestContext, got: Rc<std::cell::Cell<usize>>| vcx.update(|window, cx| {
            let rows = vec![crate::form::Lose::held("fix-x", "2 commits"), crate::form::Lose::held("spike", "1 commit")];
            crate::ask::ask_listed(window, cx, "Clean up 3 worktrees?", "Their folders are gone.", rows, &["Clean up and lose them", "Keep those", "Cancel"], 2, Some(0), move |i, _, _| got.set(i));
        });
        open(vcx, got.clone());
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            let p = ask_props(cx);
            assert_eq!(p["buttons"], serde_json::json!(["Clean up and lose them", "Keep those", "Cancel"]));
            assert_eq!((p["red"].as_str(), p["cancel"].as_str()), (Some("Clean up and lose them"), Some("Cancel")));
            assert_eq!(p["lose"], serde_json::json!([{ "mark": "2 commits", "name": "fix-x" }, { "mark": "1 commit", "name": "spike" }]));
            assert!(ask_answer(true, None, window, cx), "Enter");
        });
        vcx.run_until_parked();
        assert_eq!(got.get(), 2, "Enter is Cancel: nothing is lost by a key");
        open(vcx, got.clone());
        vcx.run_until_parked();
        vcx.update(|window, cx| assert!(crate::ask::ask_pick("Keep those", window, cx)));
        vcx.run_until_parked();
        assert_eq!(got.get(), 1);
    }

    /// F71: the menu of what went closes by its opener, told closed; another's stays.
    #[gpui::test]
    fn a_menu_closes_by_its_opener(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let shut = Rc::new(std::cell::Cell::new(0));
        let s2 = shut.clone();
        vcx.update(|_, cx| {
            let opts = crate::menu::MenuOpts { opener: Some("wt-menu:a".into()), closed: Some(Rc::new(move |_, _| s2.set(s2.get() + 1))), ..Default::default() };
            crate::ask::open_menu(cx, crate::menu::Placement::At(point(px(10.), px(10.))), vec![crate::menu::MenuRow::item("open", "Open")], opts, |_, _, _| {});
        });
        vcx.run_until_parked();
        vcx.update(|_, cx| {
            assert_eq!(crate::ask::menu_openers(cx), [gpui::SharedString::from("wt-menu:a")]);
            assert!(!crate::ask::menu_close_of("wt-menu:b", cx), "another's menu stays");
            assert!(crate::ask::menu_close_of("wt-menu:a", cx));
        });
        vcx.run_until_parked();
        vcx.update(|_, cx| assert!(crate::ask::menu_openers(cx).is_empty() && crate::ask::menu_props(cx).is_null(), "closed"));
        assert_eq!(shut.get(), 1, "told closed");
    }

    /// Stale with what it would do now (Remove's plan again): the new list and action under the same title.
    #[gpui::test]
    fn a_stale_form_shows_what_it_would_do_now(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let got: Rc<RefCell<Vec<crate::form::FormReply>>> = Rc::default();
        let g1 = got.clone();
        vcx.update(|window, cx| {
            let f = crate::form::Form { title: "Remove env-work?".into(), intro: "The folder is deleted.".into(), ok: "Remove".into(), danger: true,
                fields: vec![crate::form::FormField::check("branch", "Also delete the branch", true)], ..Default::default() };
            form(window, cx, f, move |_, r, _, _| g1.borrow_mut().push(r), |_, _, _| {});
            assert!(ask_answer(true, None, window, cx));
        });
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            let now = crate::form::Form { title: "never shown".into(), intro: "Its changes are lost.".into(), ok: "Remove and lose them".into(), danger: true,
                lose: vec![crate::form::Lose::file("U", "late.txt", 0, 0)], more: 2,
                fields: vec![crate::form::FormField::check("branch", "Also delete the branch: 1 commit not merged", false)], ..Default::default() };
            got.borrow()[0].stale_as(now, window, cx);
            let p = ask_props(cx);
            assert_eq!((p["title"].as_str(), p["intro"].as_str(), p["ok"].as_str(), p["alert"].as_str()), (Some("Remove env-work?"), Some("Its changes are lost."), Some("Remove and lose them"), Some(crate::form::STALE)));
            assert_eq!(p["lose"], serde_json::json!([{ "mark": "U", "name": "late.txt" }]));
            assert_eq!((p["busy"].as_bool(), p["fields"][0]["name"].as_str(), p["fields"][0]["value"].as_str()), (Some(false), Some("branch"), Some("false")), "the tick as it is now, the action free again");
            assert_eq!((p["fields"].as_array().map(Vec::len), p["fields"][0]["label"].as_str()), (Some(1), Some("Also delete the branch: 1 commit not merged")));
        });
    }

    /// A form that has nothing more to do (a Remove whose worktree went, a refusal): one Close, no action; Enter closes
    /// it and sends nothing.
    #[gpui::test]
    fn a_form_now_with_close_alone(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let got: Rc<RefCell<Vec<crate::form::FormReply>>> = Rc::default();
        let g1 = got.clone();
        vcx.update(|window, cx| {
            let f = crate::form::Form { title: "Remove spike?".into(), intro: "The folder is deleted.".into(), ok: "Remove".into(), danger: true,
                fields: vec![crate::form::FormField::check("branch", "Also delete the branch", true)], ..Default::default() };
            form(window, cx, f, move |_, r, _, _| g1.borrow_mut().push(r), |_, _, _| {});
            assert!(ask_answer(true, None, window, cx));
        });
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            let now = crate::form::Form { intro: "spike is no longer there: it was removed meanwhile.".into(), close: true, ..Default::default() };
            got.borrow()[0].now(now, None, window, cx);
            let p = ask_props(cx);
            assert_eq!((p["title"].as_str(), p["close"].as_bool(), p["cancel"].as_str(), p["fields"].as_array().map(Vec::len), p["alert"].as_str()), (Some("Remove spike?"), Some(true), Some("Close"), Some(0), None));
            assert!(ask_answer(true, None, window, cx));
        });
        vcx.run_until_parked();
        vcx.update(|_, cx| assert!(ask_props(cx).is_null(), "Enter closed it"));
        assert_eq!(got.borrow().len(), 1, "nothing sent the second time");
    }

    /// DS › Form: a refusal under its field holds the action (the button off,
    /// Enter does nothing) while the box holds the words refused.
    #[gpui::test]
    fn a_refused_field_holds_the_action_until_its_words_change(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let got: Rc<RefCell<Vec<crate::form::FormReply>>> = Rc::default();
        let g1 = got.clone();
        vcx.update(|window, cx| {
            let f = crate::form::Form { title: "New file".into(), fields: vec![crate::form::FormField::new("name", "Name", "hold.js").required()], ..Default::default() };
            form(window, cx, f, move |_, r, _, _| g1.borrow_mut().push(r), |_, _, _| {});
            assert!(ask_answer(true, None, window, cx));
        });
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            let r = got.borrow()[0];
            r.refused("hold.js is already here", Some("name"), cx);
            assert_eq!(ask_props(cx)["fields"][0]["error"], "hold.js is already here");
            assert!(ask_answer(true, None, window, cx));
        });
        vcx.run_until_parked();
        assert_eq!(got.borrow().len(), 1, "the words refused do not go again");
        vcx.update(|window, cx| {
            let st = layer(cx).read(cx).pending.as_ref().map(|p| p.x.fields[0].1.clone()).expect("open");
            st.update(cx, |s, cx| s.set_value("sweep.js", window, cx));
            assert!(ask_props(cx)["fields"][0]["error"].is_null(), "new words: the refusal goes");
            assert!(ask_answer(true, None, window, cx));
        });
        vcx.run_until_parked();
        assert_eq!(got.borrow().len(), 2);
    }

    #[gpui::test]
    fn a_form_with_much_typed_asks_before_it_goes(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let gone: Rc<RefCell<Vec<bool>>> = Rc::default();
        let open = |n: usize, vcx: &mut gpui::VisualTestContext| vcx.update(|window, cx| {
            let g = gone.clone();
            let f = crate::form::Form { title: "New schedule".into(), fields: (0..n).map(|i| crate::form::FormField::new(&format!("f{i}"), "Field", "")).collect(), ..Default::default() };
            form(window, cx, f, |_, _, _, _| {}, move |ok, _, _| g.borrow_mut().push(ok));
        });
        let fill = |n: usize, vcx: &mut gpui::VisualTestContext| vcx.update(|window, cx| {
            let st: Vec<_> = layer(cx).read(cx).pending.as_ref().unwrap().x.fields.iter().take(n).map(|f| f.1.clone()).collect();
            for s in st { s.update(cx, |s, cx| s.set_value("words", window, cx)); }
        });
        let title = |vcx: &mut gpui::VisualTestContext| { vcx.run_until_parked(); vcx.update(|_, cx| ask_props(cx)["title"].as_str().map(str::to_string)) };
        // Two of four: it goes at once.
        open(4, vcx);
        fill(2, vcx);
        vcx.simulate_keystrokes("escape");
        assert_eq!((title(vcx), gone.take()), (None, vec![false]));
        // Three: asked, and Esc on the question is Stay. The words and the keys are as they were.
        open(4, vcx);
        fill(3, vcx);
        vcx.simulate_keystrokes("escape");
        assert_eq!(title(vcx).as_deref(), Some("Leave this page?"));
        vcx.simulate_keystrokes("escape");
        assert_eq!((title(vcx).as_deref(), gone.borrow().len()), (Some("New schedule"), 0));
        vcx.update(|window, cx| {
            assert_eq!(ask_props(cx)["fields"][2]["value"], "words");
            let first = layer(cx).read(cx).pending.as_ref().unwrap().x.fields[0].1.clone();
            assert!(gpui::Focusable::focus_handle(first.read(cx), cx).is_focused(window));
            // Cancel again, and Leave.
            assert!(ask_answer(false, None, window, cx));
        });
        assert_eq!(title(vcx).as_deref(), Some("Leave this page?"));
        vcx.update(|window, cx| assert!(ask_answer(true, None, window, cx)));
        assert_eq!((title(vcx), gone.take()), (None, vec![false]));
        // One of five is enough.
        open(5, vcx);
        fill(1, vcx);
        vcx.simulate_keystrokes("escape");
        assert_eq!(title(vcx).as_deref(), Some("Leave this page?"));
    }

    /// F102: Remove opens with the keys on Cancel (its ring shown), never on its tick; one with Close alone on Close; a
    /// listed question whose Enter is Cancel (Clean up) shows Cancel's ring; and a picks field fills from its chips.
    #[gpui::test]
    fn remove_and_close_start_on_cancel(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let gone: Rc<RefCell<Vec<bool>>> = Rc::default();
        let g = gone.clone();
        vcx.update(|window, cx| {
            let f = crate::form::Form { title: "Remove a-b?".into(), fields: vec![crate::form::FormField::check("branch", "Also delete the branch", true)], ok: "Remove".into(), danger: true, focus_cancel: true, ..Default::default() };
            form(window, cx, f, |_, _, _, _| {}, move |done, _, _| g.borrow_mut().push(done));
        });
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            let l = layer(cx);
            let (no, tick) = { let p = l.read(cx).pending.as_ref().unwrap(); (p.no.clone(), p.x.fields[0].3[0].clone()) };
            assert!(no.is_focused(window) && !tick.is_focused(window));
            assert_eq!((ask_props(cx)["focus"].as_str(), ask_props(cx)["ring"].as_bool()), (Some("cancel"), Some(true)));
            assert_eq!(foot_key("enter", window, cx), Some(false), "Enter is Cancel");
        });
        vcx.update(|window, cx| { ask_answer(false, None, window, cx); });
        vcx.run_until_parked();
        // Close alone.
        vcx.update(|window, cx| form(window, cx, crate::form::Form { title: "Remove x".into(), intro: "It runs.".into(), close: true, ..Default::default() }, |_, _, _, _| {}, |_, _, _| {}));
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            let no = layer(cx).read(cx).pending.as_ref().unwrap().no.clone();
            assert!(no.is_focused(window));
            assert_eq!((ask_props(cx)["cancel"].as_str(), ask_props(cx)["ring"].as_bool()), (Some("Close"), Some(true)));
            ask_answer(false, None, window, cx);
        });
        vcx.run_until_parked();
        // Clean up: Enter is its Cancel, the ring on it from the start.
        vcx.update(|window, cx| crate::ask_listed(window, cx, "Clean up?", "Two go.", vec![], &["Clean up and lose them", "Only the safe ones", "Cancel"], 2, Some(0), |_, _, _| {}));
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            let l = layer(cx);
            let (on, def) = { let p = l.read(cx).pending.as_ref().unwrap(); (p.cancel_is_enter() && p.ring && p.focus.is_focused(window), p.buttons.as_ref().map(|b| b.default_id)) };
            assert!(on);
            assert_eq!(def, Some(2), "Enter on the card presses its default: Cancel");
            assert_eq!(foot_key("enter", window, cx), Some(true));
        });
        vcx.update(|window, cx| { ask_answer(false, None, window, cx); });
        vcx.run_until_parked();
        // Picks: listed, and a press on one fills the field.
        vcx.update(|window, cx| form(window, cx, crate::form::Form { title: "New worktree".into(), fields: vec![crate::form::FormField::new("branch", "Branch", "").picks(["gone-folder", "spike"]).mono()], ..Default::default() }, |_, _, _, _| {}, |_, _, _| {}));
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            assert_eq!(ask_props(cx)["fields"][0]["picks"], serde_json::json!(["gone-folder", "spike"]));
            crate::ask::set_field(0, "spike".into(), window, cx);
            assert_eq!(ask_props(cx)["fields"][0]["value"], "spike");
        });
    }

    #[gpui::test]
    fn a_question_starts_on_cancel_and_answers_in_defer(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let said: Rc<RefCell<Option<bool>>> = Rc::default();
        let s = said.clone();
        vcx.update(|window, cx| {
            ask_confirm(window, cx, Ask { title: "Delete notes.md?".into(), ok: "Delete".into(), danger: true, ..Default::default() }, move |ok, _, _| *s.borrow_mut() = Some(ok));
            assert_eq!(ask_props(cx)["focus"], "cancel");
            // Enter presses the button the keys are on: Cancel.
            assert_eq!(foot_key("enter", window, cx), Some(false));
            assert!(ask_answer(false, None, window, cx));
            assert_eq!(*said.borrow(), None, "not while the layer is held");
        });
        vcx.run_until_parked();
        assert_eq!(*said.borrow(), Some(false));
        // Moved to the action by the person: Enter answers it (CrundiDS.ask).
        let s2 = said.clone();
        vcx.update(|window, cx| {
            ask_confirm(window, cx, Ask { title: "Save over a newer file?".into(), ok: "Save".into(), danger: true, ..Default::default() }, move |ok, _, _| *s2.borrow_mut() = Some(ok));
            assert_eq!(foot_key("enter", window, cx), Some(false), "a danger question: Enter is Cancel");
            assert_eq!(foot_key("right", window, cx), None);
            assert_eq!(ask_props(cx)["focus"], "ok");
            assert_eq!(foot_key("enter", window, cx), Some(true), "moved to Save: Enter saves");
            assert_eq!(foot_key("left", window, cx), None);
            assert_eq!(foot_key("enter", window, cx), Some(false), "back on Cancel");
        });
    }

    /// An ask opened from another's answer (shell/src/local_ui.rs: LocalUi::next)
    /// neither panics nor hears its own cancel: the old one's answer ran in defer.
    #[gpui::test]
    fn an_ask_from_an_answer_opens_the_next(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let heard: Rc<std::cell::RefCell<Vec<String>>> = Rc::default();
        let h = heard.clone();
        vcx.update(|window, cx| {
            ask(window, cx, Ask { message: "First".into(), ok: "OK".into(), ..Default::default() }, move |r, window, cx| {
                h.borrow_mut().push(format!("first {r:?}"));
                let h2 = h.clone();
                ask(window, cx, Ask { message: "Second".into(), ok: "OK".into(), ..Default::default() }, move |r, _, _| h2.borrow_mut().push(format!("second {r:?}")));
            });
            assert!(ask_answer(true, None, window, cx));
        });
        vcx.run_until_parked();
        vcx.update(|_, cx| assert_eq!(ask_props(cx)["message"], "Second"));
        assert_eq!(*heard.borrow(), vec!["first Some(\"\")".to_string()]);
        // One replacing another: the old one hears its cancel, after the caller.
        let h3 = heard.clone();
        vcx.update(|window, cx| {
            ask(window, cx, Ask { message: "Third".into(), ..Default::default() }, move |r, _, _| h3.borrow_mut().push(format!("third {r:?}")));
            assert_eq!(heard.borrow().len(), 1, "not inside the caller");
        });
        vcx.run_until_parked();
        assert_eq!(heard.borrow().last().map(String::as_str), Some("second None"));
        vcx.update(|_, cx| assert_eq!(ask_props(cx)["message"], "Third"));
    }

    /// The web's `Make this folder?` over Add project: the question stacks
    /// over the form, which stays behind with its words; its answer brings
    /// the form back, the keys where they were; a reply for the form under
    /// the question closes the form alone.
    #[gpui::test]
    fn a_question_over_a_form_stacks(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let replies: Rc<RefCell<Vec<crate::form::FormReply>>> = Rc::default();
        let heard: Rc<RefCell<Vec<String>>> = Rc::default();
        let (r1, h1, h0) = (replies.clone(), heard.clone(), heard.clone());
        vcx.update(|window, cx| {
            let f = crate::form::Form { title: "Add project".into(), ok: "Add".into(),
                fields: vec![crate::form::FormField::new("alias", "Alias", "demo"), crate::form::FormField::new("path", "Folder", "/srv/demo")], ..Default::default() };
            form(window, cx, f, move |_, r, window, cx| {
                r1.borrow_mut().push(r);
                let h = h1.clone();
                ask_confirm(window, cx, Ask { title: "Make this folder?".into(), message: "/srv/demo is not there yet.".into(), ok: "Make it".into(), ..Default::default() }, move |yes, _, _| h.borrow_mut().push(format!("make {yes}")));
            }, move |ok, _, _| h0.borrow_mut().push(format!("form {ok}")));
        });
        let props = |vcx: &mut gpui::VisualTestContext| { vcx.run_until_parked(); vcx.update(|_, cx| ask_props(cx)) };
        let keys_in_path = |vcx: &mut gpui::VisualTestContext| vcx.update(|window, cx| {
            let l = layer(cx);
            let l = l.read(cx);
            let st = l.under.first().or(l.pending.as_ref()).unwrap().x.fields[1].1.clone();
            gpui::Focusable::focus_handle(st.read(cx), cx).is_focused(window)
        });
        // The keys in Folder, and the action: the question comes over the form.
        vcx.update(|window, cx| {
            let st = layer(cx).read(cx).pending.as_ref().unwrap().x.fields[1].1.clone();
            st.update(cx, |s, cx| s.focus(window, cx));
            assert!(ask_answer(true, None, window, cx));
        });
        let p = props(vcx);
        assert_eq!((p["title"].as_str(), p["under"][0].as_str(), p["focus"].as_str()), (Some("Make this folder?"), Some("Add project"), Some("cancel")));
        // Cancel: the form back with its words, the keys in Folder; the caller says why.
        vcx.update(|window, cx| assert!(ask_answer(false, None, window, cx)));
        let p = props(vcx);
        assert_eq!((p["title"].as_str(), p["under"].as_array().map(|u| u.len()), p["fields"][1]["value"].as_str()), (Some("Add project"), Some(0), Some("/srv/demo")));
        assert!(keys_in_path(vcx), "the keys are back in Folder");
        assert_eq!(*heard.borrow(), vec!["make false".to_string()]);
        vcx.update(|_, cx| { let r = replies.borrow()[0]; r.refused("This folder is not there", Some("path"), cx); });
        assert_eq!(props(vcx)["fields"][1]["error"], "This folder is not there");
        // Again with other words; Make it: the caller's reply closes the form, done.
        vcx.update(|window, cx| {
            let st = layer(cx).read(cx).pending.as_ref().unwrap().x.fields[1].1.clone();
            st.update(cx, |s, cx| s.set_value("/srv/demo2", window, cx));
            assert!(ask_answer(true, None, window, cx));
        });
        assert_eq!(props(vcx)["title"], "Make this folder?");
        vcx.update(|window, cx| assert!(ask_answer(true, None, window, cx)));
        assert_eq!(props(vcx)["title"], "Add project", "the form back, busy until its reply");
        vcx.update(|window, cx| { let r = replies.borrow()[1]; r.done(window, cx); });
        assert!(props(vcx).is_null());
        assert_eq!(heard.borrow()[1..].to_vec(), vec!["make true".to_string(), "form true".to_string()]);
    }

    /// A reply for the form under a question closes the form alone; a
    /// plain question over a plain question still replaces it.
    #[gpui::test]
    fn a_reply_under_a_question_closes_the_form_alone(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let replies: Rc<RefCell<Vec<crate::form::FormReply>>> = Rc::default();
        let gone: Rc<RefCell<Vec<bool>>> = Rc::default();
        let (r1, g1) = (replies.clone(), gone.clone());
        vcx.update(|window, cx| {
            let f = crate::form::Form { title: "Rename".into(), fields: vec![crate::form::FormField::new("name", "Name", "a.md")], ..Default::default() };
            form(window, cx, f, move |_, r, _, _| r1.borrow_mut().push(r), move |ok, _, _| g1.borrow_mut().push(ok));
            assert!(ask_answer(true, None, window, cx));
        });
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            ask_confirm(window, cx, Ask { title: "Sure?".into(), ..Default::default() }, |_, _, _| {});
            let r = replies.borrow()[0];
            r.done(window, cx);
            let p = ask_props(cx);
            assert_eq!((p["title"].as_str(), p["under"].as_array().map(|u| u.len())), (Some("Sure?"), Some(0)));
        });
        vcx.run_until_parked();
        assert_eq!(*gone.borrow(), vec![true]);
        vcx.update(|window, cx| {
            ask_confirm(window, cx, Ask { title: "Other?".into(), ..Default::default() }, |_, _, _| {});
            assert_eq!(ask_props(cx)["under"].as_array().map(|u| u.len()), Some(0), "over a question: replaced");
        });
    }

    struct RootHost { out: gpui::FocusHandle }
    impl Render for RootHost {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            use gpui::InteractiveElement as _;
            div().size_full().child(div().id("outside").size(px(20.)).track_focus(&self.out)).child(crate::modal_layer(cx)).child(ask_layer(cx))
        }
    }
    struct TwoButtons;
    impl Render for TwoButtons {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().flex().gap(px(8.)).child(crate::button("m-a", "A")).child(crate::button("m-b", "B"))
        }
    }

    /// In a question, a form and a view's modal, Tab and Shift+Tab go round
    /// inside and reach each field and button; nothing behind takes the keys.
    #[gpui::test]
    fn tab_stays_inside_each_dialog(cx: &mut gpui::TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let out = cx.update(|cx| cx.focus_handle().tab_stop(true));
        let o2 = out.clone();
        let (_, vcx) = cx.add_window_view(move |window, cx| { let h = cx.new(|_| RootHost { out: o2.clone() }); gpui_component::Root::new(h, window, cx) });
        let vcx: &mut gpui::VisualTestContext = vcx;
        vcx.update(|window, _| window.activate_window());
        vcx.run_until_parked();
        // Where the keys are: "cancel", "ok", a field's name, "card", "out", or "?".
        let at = |vcx: &mut gpui::VisualTestContext| vcx.update(|window, cx| {
            window.draw(cx).clear(cx);
            if out.is_focused(window) { return "out".to_string(); }
            let l = layer(cx).read(cx);
            let Some(p) = l.pending.as_ref() else { return "?".into() };
            if p.no.is_focused(window) { return "cancel".into(); }
            if p.yes.is_focused(window) { return "ok".into(); }
            for f in &p.x.fields { if gpui::Focusable::focus_handle(f.1.read(cx), cx).is_focused(window) { return f.0.name.clone(); } }
            if p.focus.is_focused(window) { return "card".into(); }
            "?".into()
        });
        let walk = |keys: &str, vcx: &mut gpui::VisualTestContext| -> Vec<String> {
            keys.split(' ').map(|k| { vcx.simulate_keystrokes(k); at(vcx) }).collect()
        };
        // A question: Cancel, then the action, and round.
        vcx.update(|window, cx| ask_confirm(window, cx, Ask { title: "Delete?".into(), ok: "Delete".into(), danger: true, ..Default::default() }, |_, _, _| {}));
        assert_eq!(at(vcx), "cancel");
        assert_eq!(walk("tab tab tab shift-tab shift-tab", vcx), ["ok", "cancel", "ok", "cancel", "ok"]);
        assert_eq!(vcx.update(|_, cx| ask_props(cx)["focus"].as_str().map(str::to_string)).as_deref(), Some("ok"));
        vcx.update(|window, cx| { ask_answer(false, None, window, cx); });
        vcx.run_until_parked();
        // A form: each field, Cancel, the action, and round.
        vcx.update(|window, cx| {
            let f = crate::form::Form { title: "New".into(), fields: vec![crate::form::FormField::new("a", "A", "x"), crate::form::FormField::new("b", "B", "y")], ..Default::default() };
            form(window, cx, f, |_, _, _, _| {}, |_, _, _| {});
        });
        assert_eq!(at(vcx), "a");
        assert_eq!(walk("tab tab tab tab shift-tab shift-tab", vcx), ["b", "cancel", "ok", "a", "ok", "cancel"]);
        vcx.update(|window, cx| { ask_answer(false, None, window, cx); });
        vcx.run_until_parked();
        // A view's modal: its buttons, round, never what is behind.
        vcx.update(|window, cx| { let b = cx.new(|_| TwoButtons); crate::modal(window, cx, px(300.), b.into(), |_, _| {}); });
        vcx.run_until_parked();
        let names = |vcx: &mut gpui::VisualTestContext, n: usize, key: &str| -> Vec<bool> {
            (0..n).map(|_| { vcx.simulate_keystrokes(key); vcx.update(|window, cx| { window.draw(cx).clear(cx); out.is_focused(window) || window.focused(cx).is_none() }) }).collect()
        };
        assert_eq!(names(vcx, 5, "tab"), vec![false; 5], "Tab never leaves the modal");
        assert_eq!(names(vcx, 5, "shift-tab"), vec![false; 5], "nor Shift+Tab");
    }

    #[gpui::test]
    fn a_choice_a_check_and_a_pin_take_tab_and_their_keys(cx: &mut gpui::TestAppContext) {
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); crate::init(cx); });
        let out = cx.update(|cx| cx.focus_handle().tab_stop(true));
        let o2 = out.clone();
        let (_, vcx) = cx.add_window_view(move |window, cx| { let h = cx.new(|_| RootHost { out: o2.clone() }); gpui_component::Root::new(h, window, cx) });
        let vcx: &mut gpui::VisualTestContext = vcx;
        vcx.update(|window, _| window.activate_window());
        vcx.run_until_parked();
        let got: Rc<RefCell<Vec<(String, String)>>> = Rc::default();
        let g = got.clone();
        vcx.update(|window, cx| {
            let f = crate::form::Form { title: "Clear browsing data".into(), ok: "Clear".into(), ok_icon: Some(IconName::Trash), fields: vec![
                crate::form::FormField::radio("what", "What", "site", &[("site", "Only this site", "its cookies"), ("all", "Every site", "everything")]),
                crate::form::FormField::check("history", "Clear the history too", false),
                crate::form::FormField::pin("pin", "PIN").required(),
            ], ..Default::default() };
            form(window, cx, f, move |vals, reply, w, cx| { *g.borrow_mut() = vals; reply.done(w, cx); }, |_, _, _| {});
        });
        vcx.run_until_parked();
        assert_eq!(vcx.update(|_, cx| ask_props(cx)["okIcon"].clone()), serde_json::json!(true), "the action carries its icon (DS.form `icon`)");
        // Where the keys are: "what:<tile>", "history", "pin", "cancel", "ok", "out".
        let at = |vcx: &mut gpui::VisualTestContext| vcx.update(|window, cx| {
            window.draw(cx).clear(cx);
            if out.is_focused(window) { return "out".to_string(); }
            let l = layer(cx).read(cx);
            let Some(p) = l.pending.as_ref() else { return "?".into() };
            if p.no.is_focused(window) { return "cancel".into(); }
            if p.yes.is_focused(window) { return "ok".into(); }
            for f in &p.x.fields {
                if gpui::Focusable::focus_handle(f.1.read(cx), cx).is_focused(window) { return f.0.name.clone(); }
                for (k, h) in f.3.iter().enumerate() {
                    if h.is_focused(window) { return match &f.0.kind { FieldKind::Radio(o) => format!("{}:{}", f.0.name, o[k].0), _ => f.0.name.clone() }; }
                }
            }
            "?".into()
        });
        let walk = |keys: &str, vcx: &mut gpui::VisualTestContext| -> Vec<String> { keys.split(' ').map(|k| { vcx.simulate_keystrokes(k); at(vcx) }).collect() };
        let vals = |vcx: &mut gpui::VisualTestContext| vcx.update(|_, cx| ask_props(cx)["fields"].as_array().unwrap().iter().map(|f| f["value"].as_str().unwrap_or("").to_string()).collect::<Vec<_>>());
        // It starts on the chosen tile; Tab: the check, the PIN, Cancel, round
        // (the action is off while the PIN is empty: no stop).
        assert_eq!(at(vcx), "what:site");
        assert_eq!(walk("tab tab tab tab shift-tab", vcx), ["history", "pin", "cancel", "what:site", "cancel"]);
        // The arrows choose, and Tab reaches the chosen tile alone.
        vcx.simulate_keystrokes("tab");
        assert_eq!(walk("down", vcx), ["what:all"]);
        assert_eq!(vals(vcx)[0], "all");
        assert_eq!(walk("down", vcx), ["what:site"], "round to the first");
        vcx.simulate_keystrokes("up");
        assert_eq!(walk("tab shift-tab", vcx), ["history", "what:all"]);
        // Space flips the check.
        assert_eq!(walk("tab", vcx), ["history"]);
        vcx.simulate_keystrokes("space");
        assert_eq!(vals(vcx)[1], "true");
        vcx.simulate_keystrokes("space");
        vcx.simulate_keystrokes("space");
        assert_eq!(vals(vcx)[1], "true");
        // The PIN takes digits only, hidden; the action waits for it.
        assert_eq!(vcx.update(|_, cx| ask_props(cx)["fields"][2]["kind"].as_str().map(str::to_string)).as_deref(), Some("pin"));
        assert_eq!(walk("tab", vcx), ["pin"]);
        vcx.simulate_input("12a3");
        vcx.run_until_parked();
        assert_eq!(vals(vcx)[2], "123");
        // With its digits the action is a stop again.
        assert_eq!(walk("tab tab tab", vcx), ["cancel", "ok", "what:all"]);
        vcx.simulate_keystrokes("shift-tab shift-tab shift-tab");
        assert_eq!(at(vcx), "pin");
        vcx.simulate_keystrokes("enter");
        vcx.run_until_parked();
        assert_eq!(*got.borrow(), vec![("what".to_string(), "all".to_string()), ("history".into(), "true".into()), ("pin".into(), "123".into())]);
    }

    #[gpui::test]
    fn one_esc_closes_one_layer(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let picked: Rc<RefCell<Option<String>>> = Rc::default();
        let p = picked.clone();
        vcx.update(|window, cx| {
            ask_confirm(window, cx, Ask { title: "Sure?".into(), ..Default::default() }, |_, _, _| {});
            menu_at(cx, point(px(10.), px(10.)), vec![MenuEntry::new("a", "Alpha"), MenuEntry::new("b", "Beta")], move |id, _, _| *p.borrow_mut() = Some(id));
        });
        vcx.run_until_parked();
        let focus = vcx.update(|_, cx| layer(cx).read(cx).pending.as_ref().unwrap().no.clone());
        vcx.simulate_keystrokes("down down enter");
        vcx.run_until_parked();
        assert_eq!(picked.borrow().as_deref(), Some("b"), "the menu took its keys");
        vcx.update(|_, cx| menu_at(cx, point(px(10.), px(10.)), vec![MenuEntry::new("a", "Alpha")], |_, _, _| {}));
        vcx.simulate_keystrokes("escape");
        vcx.run_until_parked();
        vcx.update(|window, cx| {
            assert!(menu_props(cx).is_null(), "Esc closed the menu");
            assert!(!ask_props(cx).is_null(), "and only the menu");
            assert!(focus.is_focused(window), "the keys are where they were");
        });
        vcx.simulate_keystrokes("escape");
        vcx.run_until_parked();
        vcx.update(|_, cx| assert!(ask_props(cx).is_null(), "the next Esc the dialog"));
    }
}
