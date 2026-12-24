//! A task's form (Add task, Edit task): Title, Column and Description, saved
//! in one post. A refusal keeps it open with what was typed and says why;
//! Esc, the scrim and Cancel ask first when much would be lost. The driver
//! reads it as `ask` and answers it with "ask-answer". (`w::form` has text
//! lines only, so its rows are laid out here, as it lays its own.)

use super::{acts::{refused, send, went_words}, board, load_store, sizes::{AREA_IN_X, AREA_IN_Y}, KStore};
use crate::util::{self, prefs, s};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::Cell, rc::Rc};

pub struct TaskForm {
    st: Entity<KStore>,
    /// The card edited; none: a new one.
    id: Option<String>,
    title: Entity<w::InputState>,
    desc: Entity<w::TextareaState>,
    /// The columns: (status, label).
    cols: Vec<(String, String)>,
    on: usize,
    /// The keys on the column's field, and where it is.
    col_focus: FocusHandle,
    col_at: Rc<Cell<Bounds<Pixels>>>,
    /// What it opened with: title, column, description.
    was: (String, String, String),
    busy: bool,
    alert: Option<String>,
    _subs: Vec<Subscription>,
}

/// The open form (a handle: read in handlers).
#[derive(Default)]
struct Open(Option<Entity<TaskForm>>);
impl Global for Open {}

fn current(cx: &App) -> Option<Entity<TaskForm>> { cx.try_global::<Open>().and_then(|o| o.0.clone()) }

/// The columns to choose from: the board's, and before them the card's own
/// when the board does not know it.
fn columns(b: &Value, own: &str) -> Vec<(String, String)> {
    let mut v: Vec<(String, String)> = board::statuses(b).into_iter().map(|s| { let l = board::label(&s); (s, l) }).collect();
    if !own.is_empty() && !v.iter().any(|(s, _)| s == own) { v.insert(0, (own.to_string(), format!("Other ({own})"))); }
    v
}

pub(super) fn add(st: &Entity<KStore>, window: &mut Window, cx: &mut App) {
    let b = st.read(cx).board.clone().unwrap_or(Value::Null);
    // Which column it lands in; the last one picked is remembered (its old
    // name is read once more, for who had it).
    let sts = board::statuses(&b);
    let last = [prefs::get("crundi_kanban_add_status"), prefs::get("kanban_add_status")].into_iter().find(|l| sts.contains(l)).unwrap_or_else(|| sts[0].clone());
    open(st, None, (String::new(), last, String::new()), columns(&b, ""), window, cx);
}

pub(super) fn edit(st: &Entity<KStore>, id: &str, window: &mut Window, cx: &mut App) {
    let k = st.read(cx);
    let Some(t) = k.task(id) else { return };
    let was = (s(&t, "title"), s(&t, "status"), s(&t, "description"));
    let cols = columns(k.board.as_ref().unwrap_or(&Value::Null), &was.1);
    open(st, Some(id.to_string()), was, cols, window, cx);
}

fn open(st: &Entity<KStore>, id: Option<String>, was: (String, String, String), cols: Vec<(String, String)>, window: &mut Window, cx: &mut App) {
    let view = cx.new(|cx| {
        let title = cx.new(|cx| { let mut i = w::InputState::new(window, cx); i.set_value(was.0.clone(), window, cx); i });
        let desc = cx.new(|cx| { let mut a = w::TextareaState::new(window, cx).auto_grow(5, 12); a.set_value(was.2.clone(), window, cx); a });
        title.update(cx, |i, cx| { i.focus(window, cx); i.select_all(window, cx); });
        let subs = vec![
            cx.subscribe_in(&title, window, |this: &mut TaskForm, _, ev: &w::InputEvent, window, cx| match ev {
                w::InputEvent::PressEnter { .. } => window.defer(cx, |window, cx| answer(true, window, cx)),
                w::InputEvent::Change => { this.alert = None; cx.notify(); }
                _ => {}
            }),
            cx.subscribe_in(&desc, window, |_, _, ev: &w::InputEvent, window, cx| if let w::InputEvent::PressEnter { secondary: true, .. } = ev { window.defer(cx, |window, cx| answer(true, window, cx)); }),
        ];
        TaskForm { st: st.clone(), id, on: cols.iter().position(|c| c.0 == was.1).unwrap_or(0), title, desc, cols, col_focus: cx.focus_handle().tab_index(0).tab_stop(true), col_at: Rc::default(), was, busy: false, alert: None, _subs: subs }
    });
    cx.default_global::<Open>().0 = Some(view.clone());
    let (me, asks) = (view.clone(), view.downgrade());
    w::modal(window, cx, T::FORM_W, view.into(), move |_, cx| { let g = cx.default_global::<Open>(); if g.0.as_ref() == Some(&me) { g.0 = None; } });
    w::modal_asks(cx, move |cx| asks.upgrade().map(|v| { let f = v.read(cx); let (t, c, d) = f.values(cx); w::Dirty::of([(t.as_str(), f.was.0.as_str()), (c.as_str(), f.was.1.as_str()), (d.as_str(), f.was.2.as_str())]) }).unwrap_or_default());
}

impl TaskForm {
    /// What it holds: title, column, description.
    fn values(&self, cx: &App) -> (String, String, String) {
        (self.title.read(cx).value().to_string(), self.cols.get(self.on).map(|c| c.0.clone()).unwrap_or_default(), self.desc.read(cx).value().to_string())
    }
    fn name(&self) -> &'static str { if self.id.is_some() { "Edit task" } else { "Add task" } }
    fn ok(&self) -> &'static str { if self.id.is_some() { "Save" } else { "Add task" } }
}

/// The one post that saves it: only what changed goes with an edit, so a
/// card whose column the board does not know can have its title changed.
fn payload(id: Option<&str>, was: &(String, String, String), now: &(String, String, String)) -> Option<Value> {
    let title = now.0.trim();
    let Some(id) = id else {
        let mut p = json!({ "action": "addTask", "title": title, "status": now.1 });
        if !now.2.is_empty() { p["description"] = json!(now.2); }
        return Some(p);
    };
    if (title, &now.1, &now.2) == (was.0.as_str(), &was.1, &was.2) { return None; }
    let mut p = json!({ "action": "updateTask", "taskId": id, "title": title, "description": now.2 });
    if now.1 != was.1 { p["status"] = json!(now.1); }
    Some(p)
}

/// The form's answer: its action, or Cancel. Never called while the form is
/// being updated (its fields' Enter defers it): it reads it.
pub fn answer(ok: bool, window: &mut Window, cx: &mut App) {
    let Some(v) = current(cx) else { return };
    let f = v.read(cx);
    if f.busy { return; }
    if !ok { return w::modal_leave(window, cx); }
    let (now, st) = (f.values(cx), f.st.clone());
    if now.0.trim().is_empty() { return; }
    if f.id.is_none() { prefs::set("crundi_kanban_add_status", &now.1); }
    let Some(p) = payload(f.id.as_deref(), &f.was, &now) else { return w::close_dialog(window, cx) };
    v.update(cx, |f, cx| { f.busy = true; f.alert = None; cx.notify(); });
    let st2 = st.clone();
    send(&st, cx, p, move |r, cx| {
        // (Closed while it was on its way: what it did is still said.)
        let open = current(cx).as_ref() == Some(&v);
        match went_words(r) {
            Ok(said) => {
                if let Some(said) = said { util::toast(cx, said, w::Toast::Info); }
                if open { util::in_window(cx, w::close_dialog); }
                load_store(&st2, cx);
            }
            Err(e) if open => v.update(cx, |f, cx| { f.busy = false; f.alert = Some(refused(&e)); cx.notify(); }),
            Err(e) => util::toast(cx, &refused(&e), w::Toast::Error),
        }
    });
}

pub fn is_open(cx: &App) -> bool { current(cx).is_some() }

/// Sign-out: an open form goes, asking nothing.
pub fn cancel(window: &mut Window, cx: &mut App) { if is_open(cx) { w::close_dialog(window, cx); } }

/// The driver's "ask-answer <ok> [title] [column] [description]" (empty: as they are).
pub fn driver_answer(args: &[String], window: &mut Window, cx: &mut App) -> Value {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let Some(v) = current(cx) else { return json!({ "ok": false, "error": "no task form" }) };
    let (title, desc) = { let f = v.read(cx); (f.title.clone(), f.desc.clone()) };
    if !a(1).is_empty() { title.update(cx, |i, cx| i.set_value(a(1), window, cx)); }
    if !a(3).is_empty() { desc.update(cx, |i, cx| i.set_value(a(3), window, cx)); }
    if !a(2).is_empty() { v.update(cx, |f, cx| { if let Some(i) = f.cols.iter().position(|c| c.0 == a(2)) { f.on = i; } cx.notify(); }); }
    let ok = a(0) == "true";
    if ok { answer(true, window, cx) } else { cancel(window, cx) }
    json!({ "ok": true })
}

/// What the driver sees, or Null.
pub fn props(cx: &App) -> Value {
    let Some(v) = current(cx) else { return Value::Null };
    let f = v.read(cx);
    let (title, column, desc) = f.values(cx);
    json!({ "title": f.name(), "ok": f.ok(), "value": title, "choice": column, "description": desc, "busy": f.busy, "error": f.alert,
        "choices": f.cols.iter().map(|c| c.0.clone()).collect::<Vec<_>>(), "choiceLabels": f.cols.iter().map(|c| c.1.clone()).collect::<Vec<_>>() })
}

impl TaskForm {
    /// The column's field. (`w::select` is no stop of Tab, so its box here is
    /// one: Enter, Space and the arrows open the same choices.)
    fn column(&self, busy: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        const ID: &str = "kanban-form-col";
        let me = cx.entity().downgrade();
        let pick = Rc::new(move |i: usize, cx: &mut App| { let _ = me.update(cx, |f, cx| { f.on = i; f.alert = None; cx.notify(); }); });
        let cols: Vec<SharedString> = self.cols.iter().map(|c| c.1.clone().into()).collect();
        let rows: Vec<w::MenuRow> = cols.iter().enumerate().map(|(i, l)| w::MenuRow::item(i.to_string(), l.clone()).on(i == self.on)).collect();
        let (at, at2, focus, pick2) = (self.col_at.clone(), self.col_at.clone(), self.col_focus.clone(), pick.clone());
        let el = div().id("kanban-form-col-keys").flex().flex_col().rounded(T::R_CTL);
        let el = if busy { el } else { w::looks::key_focus(el, &self.col_focus, T::R_CTL, window) };
        el.on_key_down(move |e, window, cx| {
            if !focus.is_focused(window) || e.is_held || !matches!(e.keystroke.key.as_str(), "enter" | "space" | "up" | "down") { return; }
            cx.stop_propagation();
            let pick = pick2.clone();
            w::open_menu(cx, w::Placement::Below(at.get()), rows.clone(), w::MenuOpts { select: true, keyboard: true, opener: Some(ID.into()), ..Default::default() }, move |i, _, cx| if let Ok(i) = i.parse() { pick(i, cx) });
        })
            .child(canvas(move |b, _, _| at2.set(b), |_, _, _, _| {}).absolute().size_full())
            .child(w::select(ID, cols, Some(self.on), "", busy, move |i, _, cx| pick(i, cx)))
            .into_any_element()
    }
}

impl Render for TaskForm {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let field = |label: &'static str, el: AnyElement| div().flex().flex_col().gap(T::S_2)
            .child(div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t2()).child(w::find::mark(label)).child(label)).child(el);
        let empty = self.title.read(cx).value().trim().is_empty();
        let busy = self.busy;
        div().flex().flex_col().text_color(T::t1())
            .child(div().px(T::S_3).py(T::S_1).text_size(T::TX_TITLE).line_height(relative(T::LH)).font_weight(T::W_500).child(self.name()))
            .child(div().flex().flex_col().gap(T::S_3).px(T::S_3).py(T::S_1)
                .children(self.alert.clone().map(w::alert_line))
                .child(field("Title", w::input(&self.title).disabled(busy).into_any_element()))
                .child(field("Column", self.column(busy, window, cx)))
                .child(field("Description", w::textarea(&self.desc).px(T::S_3 - AREA_IN_X).py(T::S_3 - AREA_IN_Y).disabled(busy).into_any_element())))
            .child(div().flex().justify_end().gap(T::S_2).px(T::S_3).pt(T::S_3)
                .child(w::disabled(w::button("kanban-form-cancel", "Cancel"), busy).on_click(|_, window, cx| window.defer(cx, w::modal_leave)))
                .map(|d| d.child(if busy { w::busy("kanban-form-ok", if self.id.is_some() { "Saving\u{2026}" } else { "Adding\u{2026}" }, w::Kind::Primary, w::Ctl::Normal) }
                    else { w::disabled(w::primary("kanban-form-ok", self.ok()), empty).on_click(|_, window, cx| window.defer(cx, |window, cx| answer(true, window, cx))) })))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn v(t: &str, c: &str, d: &str) -> (String, String, String) { (t.into(), c.into(), d.into()) }

    #[test]
    fn one_post_saves_it() {
        assert_eq!(payload(None, &v("", "todo", ""), &v(" New ", "todo", "")), Some(json!({ "action": "addTask", "title": "New", "status": "todo" })));
        let was = v("A", "todo", "d");
        assert_eq!(payload(Some("t1"), &was, &v("B", "done", "e")), Some(json!({ "action": "updateTask", "taskId": "t1", "title": "B", "description": "e", "status": "done" })));
        // The column as it was is not sent: one the board does not know would be refused.
        assert_eq!(payload(Some("t1"), &was, &v("B", "todo", "d")).unwrap().get("status"), None);
        assert_eq!(payload(Some("t1"), &was, &was.clone()), None);
    }

    #[test]
    fn a_column_the_board_does_not_know() {
        let b = json!({ "statuses": ["backlog", "in_progress"] });
        assert_eq!(columns(&b, "weird"), [("weird", "Other (weird)"), ("backlog", "Backlog"), ("in_progress", "In progress")].map(|(a, l)| (a.to_string(), l.to_string())));
        assert_eq!(columns(&b, "backlog").len(), 2);
    }
}
