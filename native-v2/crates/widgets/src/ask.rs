//! Ask the person (made by Operations, AREAS.md "A new control"; the Slint
//! client's kit::confirm, kit::prompt and kit::menu): a confirm (OK /
//! Cancel), a prompt (a line of text) and a context menu at a window point.
//! One of each at a time for the whole window (a second replaces the first,
//! which hears "cancelled").
//!
//! What is open is readable by the test driver (`ask_props`: the Slint
//! client's "dialog" names; `menu_props`: its "menu") and answerable
//! (`ask_answer`: "dialog-answer"; `menu_pick`: "menu-pick").
//!
//! Drawn by `ask_layer(cx)`, a view a host renders once (anywhere: it draws
//! over the whole window). The operations tab renders it until the shell does.

use crate::{button, danger, input, primary, InputState};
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
    pub danger: bool,
    /// A prompt: its text box's starting value (None: a confirm).
    pub prompt: Option<String>,
    pub placeholder: SharedString,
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
}

/// A form's and a listed question's parts (form.rs).
#[derive(Default)]
struct Extra {
    n: u64,
    cancel: SharedString,
    intro: SharedString,
    lose: Vec<crate::form::Lose>,
    more: usize,
    /// Each field, its box, and a refusal with the words it was refused for
    /// (it stands while the box still holds them).
    fields: Vec<(crate::form::FormField, Entity<InputState>, Option<(SharedString, String)>)>,
    alert: Option<SharedString>,
    busy: bool,
    submit: Option<crate::form::Submit>,
    width: Option<Pixels>,
}

/// A message box's own buttons (Electron's dialog.showMessageBox): their
/// labels in the given order, the one Enter presses, the one Esc presses.
#[derive(Clone)]
struct Buttons { labels: Vec<SharedString>, default_id: usize, cancel_id: usize }
pub struct AskLayer {
    pending: Option<Pending>,
    menu: Option<crate::menu::Open>,
    /// The opener of the menu closed last, and when: a press on that opener
    /// that closed its menu does not open it again.
    shut: Option<(SharedString, std::time::Instant)>,
    focus: FocusHandle,
    scroll: ScrollHandle,
}

struct Handle(Entity<AskLayer>);
impl Global for Handle {}

fn layer(cx: &mut App) -> Entity<AskLayer> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|cx| AskLayer { pending: None, menu: None, shut: None, focus: cx.focus_handle(), scroll: ScrollHandle::new() });
    cx.set_global(Handle(e.clone()));
    // An open menu takes its keys first, wherever the focus is (menu.rs), so
    // the focus stays on what opened it; Esc closes the menu alone (one layer
    // a press: F236, DS › Keyboard).
    let weak = e.downgrade();
    cx.intercept_keystrokes(move |ev, window, cx| {
        let k = &ev.keystroke;
        if k.modifiers.control || k.modifiers.alt || k.modifiers.platform { return; }
        let Some(l) = weak.upgrade() else { return };
        if l.read(cx).menu.is_none() { return; }
        let ch = k.key_char.clone();
        let out = l.update(cx, |l, cx| {
            let Some(m) = l.menu.as_mut() else { return crate::menu::KeyOut::Pass };
            let out = crate::menu::key(m, &k.key, ch.as_deref(), std::time::Instant::now());
            if out == crate::menu::KeyOut::Moved { if let Some(h) = m.hi { m.scroll.scroll_to_item(h); } cx.notify(); }
            out
        });
        match out {
            crate::menu::KeyOut::Pass => {}
            crate::menu::KeyOut::Moved => cx.stop_propagation(),
            crate::menu::KeyOut::Close => { cx.stop_propagation(); menu_close(window, cx); }
            crate::menu::KeyOut::Pick(id) => { cx.stop_propagation(); menu_pick(&id, window, cx); }
            crate::menu::KeyOut::Back => { cx.stop_propagation(); l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { if m.back() { cx.notify(); } }); }
        }
    }).detach();
    e
}

/// The view that draws what is open (render it once, in any host view).
pub fn ask_layer(cx: &mut App) -> AnyView { layer(cx).into() }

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
    let b = Buttons { labels: labels.iter().map(|l| SharedString::from(l.to_string())).collect(), default_id, cancel_id };
    let a = Ask { title: title.to_string().into(), message: message.to_string().into(), ..Default::default() };
    open(window, cx, a, Some(b), Rc::new(move |r: Option<String>, w: &mut Window, cx: &mut App| {
        let i = match r { None => cancel_id, Some(s) if s.is_empty() => default_id, Some(s) => s.parse().unwrap_or(cancel_id) };
        then(i, w, cx)
    }));
}

/// The driver's press on a message box's button, by its label (false: no
/// such box or button).
pub fn ask_pick(label: &str, window: &mut Window, cx: &mut App) -> bool {
    let l = layer(cx);
    let i = l.read(cx).pending.as_ref().and_then(|p| p.buttons.as_ref()).and_then(|b| b.labels.iter().position(|x| x.as_ref() == label));
    let Some(i) = i else { return false };
    let Some(p) = l.update(cx, |l, cx| { cx.notify(); l.pending.take() }) else { return false };
    window.defer(cx, move |w, cx| (p.then)(Some(i.to_string()), w, cx));
    true
}

static N: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);

fn open(window: &mut Window, cx: &mut App, a: Ask, buttons: Option<Buttons>, then: Then) { open_with(window, cx, a, buttons, then, Extra::default()); }

fn open_with(window: &mut Window, cx: &mut App, a: Ask, buttons: Option<Buttons>, then: Then, mut x: Extra) {
    let l = layer(cx);
    let old = l.update(cx, |l, _| l.pending.take());
    // The one it replaces hears "cancelled", once the layer is let go.
    if let Some(o) = old { window.defer(cx, move |w, cx| (o.then)(None, w, cx)); }
    x.n = N.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let input = a.prompt.clone().map(|v| {
        let ph = a.placeholder.clone();
        cx.new(|cx| { let mut s = InputState::new(window, cx).placeholder(ph); s.set_value(v, window, cx); s })
    });
    let fh = l.read(cx).focus.clone();
    // While the PC lock or the kid screen is on the focus stays there (F228; the web drops every
    // key outside the lock, src/webapp-html.js:6533): the dialog takes it when the lock goes.
    // A form starts in its first field, a prompt in its box (selected), a question on Cancel.
    if !crate::overlay::keys_held() {
        let first = input.clone().or_else(|| x.fields.first().map(|f| f.1.clone()));
        if let Some(i) = first { i.update(cx, |s, cx| { s.focus(window, cx); s.select_all(window, cx); }); } else { window.focus(&fh, cx); }
    }
    l.update(cx, |l, cx| { l.pending = Some(Pending { a, input, then, buttons, x, foc: 0, ring: false }); cx.notify(); });
}

/// Ask a question or fill a form (form.rs): `submit(values, reply)` on the
/// action, the dialog busy until `reply` says done (it closes; `gone(true)`),
/// refused (the reason, and it stays) or stale (the question again). Cancel,
/// Esc or the scrim: `gone(false)`; nothing closes it while busy.
pub fn form(window: &mut Window, cx: &mut App, f: crate::form::Form, submit: impl Fn(Vec<(String, String)>, crate::form::FormReply, &mut Window, &mut App) + 'static, gone: impl Fn(bool, &mut Window, &mut App) + 'static) {
    let has_fields = !f.fields.is_empty();
    let ok = if !f.ok.is_empty() { f.ok.clone() } else if has_fields { "Save".into() } else { "OK".into() };
    let a = Ask { title: f.title.clone(), ok, danger: f.danger, ..Default::default() };
    let fields = f.fields.iter().map(|ff| {
        let (v, ph) = (ff.value.clone(), ff.placeholder.clone());
        let st = cx.new(|cx| { let mut s = InputState::new(window, cx).placeholder(ph); s.set_value(v, window, cx); s });
        (ff.clone(), st, None)
    }).collect();
    let width = Some(if f.wide { T::FORM_W_WIDE } else if has_fields { T::FORM_W } else { T::ASK_W });
    let x = Extra { cancel: f.cancel.clone(), intro: f.intro.clone(), lose: f.lose.clone(), more: f.more, fields, submit: Some(Rc::new(submit)), width, ..Default::default() };
    open_with(window, cx, a, None, Rc::new(move |r, w, cx| gone(r.is_some(), w, cx)), x);
}

/// Leaving something changed and not saved: one question everywhere
/// (`CrundiDS.leave`, Android's LeaveAsk): Leave, or Stay. `then(true)` to leave.
pub fn leave(window: &mut Window, cx: &mut App, words: Option<&str>, then: impl Fn(bool, &mut Window, &mut App) + 'static) {
    let f = crate::form::Form { title: "Leave this page?".into(), intro: words.unwrap_or("What you changed here is not saved.").to_string().into(),
        ok: "Leave".into(), danger: true, cancel: "Stay".into(), ..Default::default() };
    form(window, cx, f, |_, reply, w, cx| reply.done(w, cx), then);
}

type Field = (crate::form::FormField, Entity<InputState>, Option<(SharedString, String)>);

/// A field's refusal while its box still holds the words refused.
fn standing(f: &Field, cx: &App) -> Option<SharedString> {
    f.2.as_ref().filter(|(_, v)| f.1.read(cx).value().as_ref() == v.as_str()).map(|(e, _)| e.clone())
}

/// The action waits: a required field empty, or a refusal standing.
fn blocked(fields: &[Field], cx: &App) -> bool {
    fields.iter().any(|f| (f.0.required && f.1.read(cx).value().trim().is_empty()) || standing(f, cx).is_some())
}

fn mine(l: &AskLayer, n: u64) -> bool { l.pending.as_ref().is_some_and(|p| p.x.n == n) }

pub(crate) fn form_done(n: u64, window: &mut Window, cx: &mut App) {
    let l = layer(cx);
    let Some(p) = l.update(cx, |l, cx| if mine(l, n) { cx.notify(); l.pending.take() } else { None }) else { return };
    window.defer(cx, move |w, cx| (p.then)(Some(String::new()), w, cx));
}

pub(crate) fn form_refused(n: u64, reason: SharedString, field: Option<String>, cx: &mut App) {
    layer(cx).update(cx, |l, cx| {
        if !mine(l, n) { return; }
        let Some(p) = l.pending.as_mut() else { return };
        p.x.busy = false;
        match field.and_then(|f| p.x.fields.iter_mut().find(|x| x.0.name == f)) {
            Some(f) => { let v = f.1.read(cx).value().to_string(); f.2 = Some((reason, v)); }
            None => p.x.alert = Some(reason),
        }
        cx.notify();
    });
}

pub(crate) fn form_stale(n: u64, title: SharedString, intro: SharedString, cx: &mut App) {
    layer(cx).update(cx, |l, cx| {
        if !mine(l, n) { return; }
        let Some(p) = l.pending.as_mut() else { return };
        p.x.busy = false;
        if !title.is_empty() { p.a.title = title; }
        p.x.intro = intro;
        p.x.alert = Some(crate::form::STALE.into());
        cx.notify();
    });
}

/// The lock's start: the open dialog lets go of the keys (F228).
pub fn ask_release_focus(window: &mut Window, cx: &mut App) {
    let Some(h) = cx.try_global::<Handle>().map(|h| h.0.clone()) else { return };
    let held = {
        let l = h.read(cx);
        let Some(p) = l.pending.as_ref() else { return };
        l.focus.is_focused(window) || p.input.as_ref().is_some_and(|i| i.read(cx).focus_handle(cx).is_focused(window))
    };
    if held { window.blur(cx); }
}

/// The lock's end: the open dialog takes the keys again.
pub fn ask_refocus(window: &mut Window, cx: &mut App) {
    let Some(h) = cx.try_global::<Handle>().map(|h| h.0.clone()) else { return };
    let (fh, input) = { let l = h.read(cx); let Some(p) = l.pending.as_ref() else { return }; (l.focus.clone(), p.input.clone()) };
    if let Some(i) = input { i.update(cx, |s, cx| s.focus(window, cx)); } else { window.focus(&fh, cx); }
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
    let l = layer(cx);
    let (open, busy, submit) = match l.read(cx).pending.as_ref() { Some(p) => (true, p.x.busy, p.x.submit.clone()), None => (false, false, None) };
    if !open { return false; }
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
            Some((p.x.fields.iter().map(|f| (f.0.name.clone(), f.1.read(cx).value().to_string())).collect::<Vec<_>>(), p.x.n))
        });
        let Some((mut values, n)) = got else { return true };
        if let (Some(v), Some(first)) = (value, values.first_mut()) { first.1 = v; }
        window.defer(cx, move |w, cx| submit(values, crate::form::FormReply { n }, w, cx));
        return true;
    }
    let Some(p) = l.update(cx, |l, cx| { cx.notify(); l.pending.take() }) else { return false };
    // Much is typed in it: "Leave this page?" before it goes (form.rs, `Dirty`).
    if !ok && crate::form::dirty(p.x.fields.iter().map(|f| (&f.0, &f.1)), cx).asks() { leave_form(p, window, cx); return true; }
    let r = if !ok { None } else if let Some(i) = &p.input {
        // The driver's value as given (an empty one too, as the Slint client's
        // dialog_answer); a press on OK or Enter: what the box holds.
        Some(value.unwrap_or_else(|| i.read(cx).value().to_string()))
    } else { Some(String::new()) };
    window.defer(cx, move |w, cx| (p.then)(r, w, cx));
    true
}

/// The question in the form's place; Stay puts the form back as it was, with
/// the keys where they were. Another dialog that opened meanwhile has the
/// place: the form then hears "cancelled", as any that is replaced.
fn leave_form(p: Pending, window: &mut Window, cx: &mut App) {
    let (kept, keys) = (Rc::new(std::cell::RefCell::new(Some(p))), window.focused(cx));
    leave(window, cx, None, move |yes, window, cx| {
        let Some(p) = kept.borrow_mut().take() else { return };
        let l = layer(cx);
        if yes || l.read(cx).pending.is_some() { return (p.then)(None, window, cx); }
        l.update(cx, |l, cx| { l.pending = Some(p); cx.notify(); });
        if let (Some(k), false) = (&keys, crate::overlay::keys_held()) { k.focus(window, cx); }
    });
}

/// For the driver: the open dialog (the Slint client's names), or Null.
pub fn ask_props(cx: &App) -> Value {
    let Some(h) = cx.try_global::<Handle>() else { return Value::Null };
    let Some(p) = h.0.read(cx).pending.as_ref() else { return Value::Null };
    let a = &p.a;
    let mut v = json!({ "title": a.title.to_string(), "message": a.message.to_string(), "ok": if a.ok.is_empty() { "OK".to_string() } else { a.ok.to_string() },
        "danger": a.danger, "prompt": a.prompt.is_some(), "value": p.input.as_ref().map(|i| i.read(cx).value().to_string()).unwrap_or_default(),
        "cancel": if p.x.cancel.is_empty() { "Cancel".to_string() } else { p.x.cancel.to_string() },
        "focus": if p.foc == 0 { "cancel" } else { "ok" }, "busy": p.x.busy, "alert": p.x.alert.as_ref().map(|s| s.to_string()),
        "intro": p.x.intro.to_string(), "form": p.x.submit.is_some(),
        "fields": p.x.fields.iter().map(|f| json!({ "name": f.0.name, "value": f.1.read(cx).value().to_string(), "error": standing(f, cx).map(|s| s.to_string()) })).collect::<Vec<_>>(),
        "lose": p.x.lose.iter().map(|r| json!({ "mark": r.mark.to_string(), "name": r.name.to_string() })).collect::<Vec<_>>() });
    if let Some(b) = &p.buttons {
        v["buttons"] = json!(b.labels.iter().map(|l| l.to_string()).collect::<Vec<_>>());
        v["ok"] = json!(b.labels.get(b.default_id).map(|l| l.to_string()).unwrap_or_default());
        v["cancel"] = json!(b.labels.get(b.cancel_id).map(|l| l.to_string()).unwrap_or_default());
    }
    v
}

/// The keys on a question's foot: ← → and Tab move between Cancel and the
/// action (the ring shows from then); Enter presses the one they are on.
fn foot_key(key: &str, shift: bool, cx: &mut App) -> Option<bool> {
    let l = layer(cx);
    let (texty, buttons) = match l.read(cx).pending.as_ref() { Some(p) => (p.input.is_some() || !p.x.fields.is_empty(), p.buttons.is_some()), None => return None };
    match key {
        "enter" if texty || buttons => Some(true),
        "enter" => l.read(cx).pending.as_ref().map(|p| p.foc == 1),
        "left" | "right" | "tab" if !texty && !buttons => {
            l.update(cx, |l, cx| if let Some(p) = l.pending.as_mut() {
                p.foc = match key { "left" => 0, "right" => 1, _ if shift => p.foc.saturating_sub(1), _ => (p.foc + 1) % 2 };
                p.ring = true;
                cx.notify();
            });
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
    if let Some(c) = old.and_then(|o| o.opts.closed) { cx.defer(move |cx| { if let Some(w) = cx.active_window() { let _ = w.update(cx, |_, w, cx| c(w, cx)); } }); }
}

/// The open menu's opener (it draws itself open while its menu shows).
pub fn menu_opener(cx: &App) -> Option<SharedString> {
    cx.try_global::<Handle>().and_then(|h| h.0.read(cx).menu.as_ref().and_then(|m| m.opts.opener.clone()))
}

/// Close the open menu, nothing picked.
pub fn menu_close(window: &mut Window, cx: &mut App) {
    let l = layer(cx);
    let Some(m) = l.update(cx, |l, cx| { let m = l.menu.take(); if let Some(m) = &m { cx.notify(); l.shut = m.opts.opener.clone().map(|o| (o, std::time::Instant::now())); } m }) else { return };
    if let Some(c) = m.opts.closed { window.defer(cx, move |w, cx| c(w, cx)); }
}

/// The pointer over item `i`: the keys go on from there (no ring).
pub(crate) fn menu_hover(i: usize, cx: &mut App) {
    let l = layer(cx);
    l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { if m.hi != Some(i) || m.ring { m.hi = Some(i); m.ring = false; cx.notify(); } });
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
    let l = layer(cx);
    let row = l.read(cx).menu.as_ref().and_then(|m| m.rows.iter().find(|r| r.id == id && r.kind == crate::menu::RowKind::Item).map(|r| (r.off, r.keep, !r.kids.is_empty())));
    match row {
        Some((false, _, true)) => { l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { m.open_sub(id); cx.notify(); }); return true; }
        Some((false, true, _)) if id == crate::menu::BACK => { l.update(cx, |l, cx| if let Some(m) = l.menu.as_mut() { m.back(); cx.notify(); }); return true; }
        Some((false, true, false)) => {
            let then = l.update(cx, |l, cx| l.menu.as_mut().map(|m| { m.flip(id); cx.notify(); m.then.clone() }));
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
    let Some(h) = cx.try_global::<Handle>() else { return Value::Null };
    let Some(m) = h.0.read(cx).menu.as_ref() else { return Value::Null };
    let at = m.place.origin();
    let items: Vec<Value> = m.rows.iter().filter(|r| r.kind == crate::menu::RowKind::Item)
        .map(|i| json!({ "id": i.id, "label": i.label.to_string(), "desc": i.desc.to_string(), "value": i.value.to_string(), "danger": i.danger, "enabled": !i.off, "on": i.on,
            "switch": i.switch, "keep": i.keep, "more": !i.kids.is_empty() })).collect();
    json!({ "x": f32::from(at.x), "y": f32::from(at.y), "items": items, "hi": m.hi.and_then(|h| m.rows.get(h)).map(|r| r.id.clone()), "ring": m.ring, "sub": m.sub,
        "title": m.rows.iter().find(|r| r.kind == crate::menu::RowKind::Title).map(|r| r.label.to_string()) })
}

impl Render for AskLayer {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        // The toast's own view (its changes redraw it alone).
        let mut root = div().child(crate::toast_layer(cx));
        if let Some(m) = &self.menu {
            root = root.child(crate::menu::draw(m, window.viewport_size(), |_, w, cx| menu_close(w, cx)));
        }
        if let Some(p) = &self.pending {
            let x = &p.x;
            let busy = x.busy;
            let ok_label = if p.a.ok.is_empty() { SharedString::from("OK") } else { p.a.ok.clone() };
            let cancel_label = if x.cancel.is_empty() { SharedString::from("Cancel") } else { x.cancel.clone() };
            let kind = if p.a.danger { crate::Kind::Danger } else { crate::Kind::Primary };
            // The ring on the foot button the keys are on (only after a key).
            let ring = |b: gpui_component::button::Button, on: bool| if on { b.shadow(crate::looks::ring(T::bg2())) } else { b };
            // Off while a required field is empty or a refusal stands (DS › Form).
            let off = blocked(&x.fields, cx);
            let ok_btn = if busy { crate::busy("ask-ok", ok_label, kind, crate::Ctl::Normal) }
                else { crate::disabled(ring(if p.a.danger { danger("ask-ok", ok_label) } else { primary("ask-ok", ok_label) }, p.ring && p.foc == 1).on_click(|_, w, cx| { ask_answer(true, None, w, cx); }), off) };
            let cancel = crate::disabled(ring(button("ask-cancel", cancel_label), p.ring && p.foc == 0).on_click(|_, w, cx| { ask_answer(false, None, w, cx); }), busy);
            let mut body = div().flex().flex_col().gap(T::S_3).px(T::S_3).py(T::S_1)
                .when_some(x.alert.clone(), |d, a| d.child(crate::form::alert_line(a)))
                .when(!p.a.message.is_empty(), |d| d.child(crate::form::para(p.a.message.clone())))
                .when(!x.intro.is_empty(), |d| d.child(crate::form::para(x.intro.clone())))
                .when(!x.lose.is_empty(), |d| d.child(crate::form::lose_list(&x.lose, x.more)))
                .children(p.input.as_ref().map(|i| input(i)));
            for fld in &x.fields {
                let (f, st) = (&fld.0, &fld.1);
                let err = standing(fld, cx);
                body = body.child(div().flex().flex_col()
                    .when(!f.label.is_empty(), |d| d.child(div().mb(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::t2()).child(f.label.clone())))
                    .child(input(st).when(f.mono, |i| i.font_family(T::MONO_DS)).when(err.is_some(), |i| i.border_color(T::bad())))
                    .map(|d| match err {
                        Some(e) => d.child(div().mt(T::S_2).text_size(T::TX_META).line_height(relative(1.5)).text_color(T::bad()).child(e.clone())),
                        None if !f.desc.is_empty() => d.child(div().mt(T::S_2).text_size(T::TX_META).line_height(relative(1.45)).text_color(T::t3()).child(f.desc.clone())),
                        None => d,
                    }));
            }
            let foot = match &p.buttons {
                None => div().flex().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
                    .child(cancel).child(ok_btn).into_any_element(),
                Some(b) => div().flex().flex_wrap().justify_end().items_center().gap(T::S_2).pt(T::S_3).px(T::S_3)
                    .children(b.labels.iter().enumerate().rev().map(|(i, label)| {
                        let l = label.to_string();
                        let el = if i == b.default_id { primary(("ask-btn", i), label.clone()) } else { button(("ask-btn", i), label.clone()) };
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
            let m = crate::Modal {
                id: "ask-dialog", width, focus: self.focus.clone(), scroll: self.scroll.clone(),
                on_close: Rc::new(move |w, cx| { ask_answer(false, None, w, cx); }),
                on_key: Rc::new(move |e, w, cx| if crate::overlay::keys_held() {} else { match e.keystroke.key.as_str() {
                    "escape" => { ask_answer(false, None, w, cx); }
                    k => if let Some(ok) = foot_key(k, e.keystroke.modifiers.shift, cx) { ask_answer(ok, None, w, cx); },
                } }),
            };
            root = root.child(crate::overlay_modal(m, window, children));
        }
        root
    }
}

#[cfg(test)]
mod tests {
    use super::{ask, ask_answer, ask_confirm, ask_layer, ask_props, foot_key, form, layer, menu_at, menu_props, Ask, MenuEntry};
    use gpui::{div, point, px, Context, IntoElement, ParentElement as _, Render, Styled as _, Window};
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

    #[gpui::test]
    fn a_question_starts_on_cancel_and_answers_in_defer(cx: &mut gpui::TestAppContext) {
        let vcx = setup(cx);
        let said: Rc<RefCell<Option<bool>>> = Rc::default();
        let s = said.clone();
        vcx.update(|window, cx| {
            ask_confirm(window, cx, Ask { title: "Delete notes.md?".into(), ok: "Delete".into(), danger: true, ..Default::default() }, move |ok, _, _| *s.borrow_mut() = Some(ok));
            assert_eq!(ask_props(cx)["focus"], "cancel");
            // Enter presses the button the keys are on: Cancel.
            assert_eq!(foot_key("enter", false, cx), Some(false));
            assert!(ask_answer(false, None, window, cx));
            assert_eq!(*said.borrow(), None, "not while the layer is held");
        });
        vcx.run_until_parked();
        assert_eq!(*said.borrow(), Some(false));
        // Moved to the action by the person: Enter answers it (CrundiDS.ask).
        let s2 = said.clone();
        vcx.update(|window, cx| {
            ask_confirm(window, cx, Ask { title: "Save over a newer file?".into(), ok: "Save".into(), danger: true, ..Default::default() }, move |ok, _, _| *s2.borrow_mut() = Some(ok));
            assert_eq!(foot_key("enter", false, cx), Some(false), "a danger question: Enter is Cancel");
            assert_eq!(foot_key("right", false, cx), None);
            assert_eq!(ask_props(cx)["focus"], "ok");
            assert_eq!(foot_key("enter", false, cx), Some(true), "moved to Save: Enter saves");
            assert_eq!(foot_key("left", false, cx), None);
            assert_eq!(foot_key("enter", false, cx), Some(false), "back on Cancel");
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
        let focus = vcx.update(|_, cx| layer(cx).read(cx).focus.clone());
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
