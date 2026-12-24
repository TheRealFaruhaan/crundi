//! Starting a factory (10.1): the form in the screen's first column, and the
//! same form as a dialog from elsewhere (the panel, a card, the jump list).
//! And the holder of the forms that are open: each is an entity of its own,
//! over the window on its one modal layer (`frame`).
//!
//! `form.rs` is what the form knows and does, `look.rs` how it is drawn,
//! `boxes.rs` its text boxes.

mod boxes;
mod form;
mod frame;
mod look;
#[cfg(test)]
mod tests;

pub(super) use boxes::{area, area_box, line, Boxes, Typed};
pub(super) use form::{Form, MERGE};
pub(super) use look::MERGE_WORDS;
pub(super) use frame::{field, frame, hint, pair, put_up, words, Sheet};
use super::{cleanup, answers::s, secrets, store, triggers, with as fwith};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// What comes after the start.
#[derive(Default, Clone, Copy, PartialEq, Debug)]
pub enum Then { #[default] None, Viewer, Panel }

/// The forms: the column's, and the ones that are open over the window.
#[derive(Default)]
pub struct Forms {
    column: Option<Entity<Form>>,
    pub(super) dialog: Option<Entity<Form>>,
    pub(super) trigger: Option<Entity<triggers::Form>>,
    pub(super) cleanup: Option<Entity<cleanup::Form>>,
    pub(super) unlock: Option<Entity<secrets::Unlock>>,
    pub(super) lock: Option<Entity<secrets::NewLock>>,
    /// What had the keys when a question was put over it all (`list::ask`).
    pub(super) asked_from: Option<FocusHandle>,
}

pub(super) fn forms<R>(cx: &mut App, f: impl FnOnce(&mut Forms) -> R) -> R { store::handles(cx).forms.update(cx, |d, _| f(d)) }

/// One of these is open (the pointer goes to it only).
pub fn modal_open(cx: &mut App) -> bool { forms(cx, |d| d.dialog.is_some() || d.trigger.is_some() || d.cleanup.is_some() || d.unlock.is_some() || d.lock.is_some()) || fwith(cx, |f| f.chat_open) }

/// Signed out: a form for that server is no more, and nothing typed in one stays.
pub fn close_all(cx: &mut App) {
    let old = forms(cx, |d| Forms { asked_from: None, column: d.column.clone(), dialog: d.dialog.take(), trigger: d.trigger.take(), cleanup: d.cleanup.take(), unlock: d.unlock.take(), lock: d.lock.take() });
    if old.dialog.is_some() || old.trigger.is_some() || old.cleanup.is_some() || old.unlock.is_some() || old.lock.is_some() { close_layer(cx); }
    if let Some(f) = &old.column { f.update(cx, |f, cx| f.reset(cx)); }
    fwith(cx, |f| { f.chat_open = false; f.chat = None; });
}

/// What is on the modal layer goes (it hears that it is gone).
pub(super) fn close_layer(cx: &mut App) { store::window(cx, |window, cx| if w::modal_open(cx) { w::close_dialog(window, cx) }); }

// ─── Where it is opened ───

/// The start form over the Factories tab, for a project ("": the open one) and
/// a factory ("": the first that can run); the run's screen after.
pub(super) fn form(project: &str, factory: &str, cx: &mut App) { open(project, factory, Then::Viewer, cx); }

/// The start form over what is on show; `then`: what comes after the start.
pub(super) fn open(project: &str, factory: &str, then: Then, cx: &mut App) {
    let f = cx.new(|cx| Form::new(Some(then), project, factory, cx));
    forms(cx, |d| d.dialog = Some(f.clone()));
    super::list::load(cx);
    f.update(cx, |f, cx| { f.take_lists(cx); f.first_box(cx); });
    store::window(cx, move |window, cx| { let back = window.focused(cx); put_up(&f, T::FORM_W_WIDE, back, window, cx); });
}

/// The form in the screen's first column: one, for as long as the app runs.
pub(super) fn column(cx: &mut App) -> Entity<Form> {
    if let Some(f) = forms(cx, |d| d.column.clone()) { return f; }
    let f = cx.new(|cx| Form::new(None, "", "", cx));
    forms(cx, |d| d.column = Some(f.clone()));
    f.update(cx, |f, cx| f.take_lists(cx));
    f
}

/// The lists were read: the forms on show follow (their factories, and whether the project has a run going).
pub(super) fn lists_came(cx: &mut App) { for f in on_show(cx) { f.update(cx, |f, cx| f.take_lists(cx)); } triggers::lists_came(cx); }

fn on_show(cx: &mut App) -> Vec<Entity<Form>> { forms(cx, |d| d.column.iter().chain(&d.dialog).cloned().collect()) }
/// The form a word of the driver, or a button's, is for: the dialog's while it is open.
fn current(cx: &mut App) -> Entity<Form> { match forms(cx, |d| d.dialog.clone()) { Some(f) => f, None => column(cx) } }

// ─── The buttons and fields ───

pub(super) fn on_act(a: &str, x: &str, _: &str, cx: &mut App) -> bool {
    match a {
        // Start one (the head) or a card's Start: the run's graph after.
        "start-one" => form("", x, cx),
        // Start on a saved factory: chosen in the first column, and its title has the keys.
        "list-start" => column(cx).update(cx, |f, cx| { f.pick_factory(x, cx); f.first_box(cx); }),
        "st-close" => if forms(cx, |d| d.dialog.is_some()) { close_layer(cx) },
        "st-go" => current(cx).update(cx, |f, cx| f.start(x == "anyway", cx)),
        "st-attach" => current(cx).update(cx, |f, cx| f.attach(cx)),
        "st-unattach" => { let i = x.parse().unwrap_or(usize::MAX); current(cx).update(cx, |f, cx| f.unattach(i, cx)) }
        "st-clear" => current(cx).update(cx, |f, cx| f.clear(cx)),
        "st-open-active" => { if forms(cx, |d| d.dialog.is_some()) { close_layer(cx) } super::open_run_in_tab(x, cx); }
        _ if a.starts_with("pin-") => secrets::act(a, cx),
        _ => return a.starts_with("st-"),
    }
    true
}

pub(super) fn on_edit(form: &str, k: &str, v: &str, cx: &mut App) -> bool {
    match form {
        "start" => current(cx).update(cx, |f, cx| f.put(k, v, cx)),
        "pin" => secrets::edit(k, v, cx),
        _ => return false,
    }
    true
}

/// The driver's "factories-<name>" actions of the form.
pub(super) fn test_ui(name: &str, args: &[String], _: &mut Window, cx: &mut App) -> Option<Value> {
    match name {
        // A picture on the clipboard (a 1x1 PNG), for a paste into the change
        // request; the field named (start|title, say) gets the keys.
        "clip-image" => {
            if let Some(k) = args.first().and_then(|k| k.strip_prefix("start|")) { let k = k.to_string(); current(cx).update(cx, |f, cx| { f.boxes().focus(&k); cx.notify(); }); }
            const PNG: &[u8] = &[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 0x1f, 0x15, 0xc4, 0x89, 0, 0, 0, 0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0xf8, 0xcf, 0xc0, 0xf0, 0x1f, 0, 0x05, 0, 0x01, 0xff, 0x89, 0x99, 0x3d, 0x1d, 0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
            cx.write_to_clipboard(ClipboardItem::new_image(&Image::from_bytes(ImageFormat::Png, PNG.to_vec())));
            Some(json!({ "ok": true }))
        }
        _ => None,
    }
}

/// The forms, for the driver: the dialog's (or, while none is open, the
/// column's under `column`), the PIN's, the new lock's. The trigger puts in its own.
pub(super) fn state(out: &mut Value, cx: &mut App) {
    let (d, c) = forms(cx, |d| (d.dialog.clone(), d.column.clone()));
    let shut = json!({ "open": false, "loading": false, "info": [], "files": [], "sections": [] });
    out["dialogs"] = json!({ "start": d.map(|f| f.read(cx).props(cx)).unwrap_or(shut), "column": c.map(|f| f.read(cx).props(cx)) });
    secrets::state(&mut out["dialogs"], cx);
}

// ─── What the area's `Screen` places ───

/// The forms are over the window by themselves: nothing for the screen to place.
pub(super) fn publish_dialogs(_: &mut App) -> bool { false }
pub(super) fn dialogs(cx: &mut App) -> AnyView { struct Nothing; impl Render for Nothing { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div() } } cx.new(|_| Nothing).into() }

/// A name and its words, for a list of choices: with none to choose from, `none`.
pub(super) fn draft_words(f: &Value) -> String { let n = f.get("errorCount").and_then(|x| x.as_f64()).unwrap_or(0.) as i64; format!("{}{}", s(f, "name"), if super::answers::b(f, "runnable") { String::new() } else { format!(" (draft: {n} to fix)") }) }
