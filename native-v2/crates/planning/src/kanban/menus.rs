//! Kanban's menus: a card's and a subtask's, by its "…", a right click or
//! the Menu key. A menu stays open while the board changes under it: its
//! rows follow what they show, it goes with its button, and it closes only
//! when its card is gone.

use super::{acts::{act, control_box, post, refused, send, toggle_todo, went_words}, board::{self, Box4}, load_store, media::{media_task, media_todo}, Here, KStore, MenuNow};
use crate::util::{s, truthy};
use crundi_widgets::{self as w, IconName, MenuRow};
use gpui::*;
use serde_json::{json, Value};
use std::rc::Rc;

/// Where a menu opens: at its button, at a right click, or (a card whose "…"
/// is not drawn) at the card.
#[derive(Clone, Copy)]
pub(crate) enum At { Button(Box4), Point(Point<Pixels>), Card }

fn bounds(b: Box4) -> Bounds<Pixels> { Bounds { origin: point(px(b.x), px(b.y)), size: size(px(b.w), px(b.h)) } }

/// A card's rows. The Mind map's own icon has no `IconName` (the menu takes
/// no other): the graph stands in.
fn card_rows(st: &WeakEntity<KStore>, id: &str, cx: &App) -> Vec<MenuRow> {
    let Some(st) = st.upgrade() else { return vec![] };
    let k = st.read(cx);
    let Some(t) = k.task(id) else { return vec![] };
    let now = s(&t, "status");
    let to = board::statuses(k.board.as_ref().unwrap_or(&Value::Null)).into_iter().map(|c| MenuRow::item(format!("to:{c}"), board::label(&c)).on(c == now));
    vec![
        MenuRow::title(s(&t, "title")),
        MenuRow::item("add-subtask", "Add subtask").icon(IconName::Plus),
        MenuRow::item("attach", "Attach media").icon(IconName::Paperclip),
        MenuRow::item("brainstorm", "Brainstorm in the Mind map").icon(IconName::Network),
        MenuRow::item("edit", "Edit").icon(IconName::Pencil),
        MenuRow::item("move", "Move to").icon(IconName::MoveHorizontal).more(std::iter::once(MenuRow::title("Move to")).chain(to).collect()),
        MenuRow::item("delete", "Delete").icon(IconName::Trash).danger().sep(),
    ]
}

fn todo(k: &KStore, t: &str, td: &str) -> Option<Value> {
    k.task(t)?.get("todos")?.as_array()?.iter().find(|x| s(x, "id") == td && !truthy(&x["deleted"])).cloned()
}

fn todo_rows(st: &WeakEntity<KStore>, t: &str, td: &str, cx: &App) -> Vec<MenuRow> {
    let Some(x) = st.upgrade().and_then(|st| todo(st.read(cx), t, td)) else { return vec![] };
    vec![
        MenuRow::title(s(&x, "text")),
        MenuRow::item("done", if truthy(&x["done"]) { "Mark not done" } else { "Mark done" }).icon(IconName::Check),
        MenuRow::item("media", "Attach media").icon(IconName::Paperclip),
        MenuRow::item("rename", "Rename").icon(IconName::Pencil),
        MenuRow::item("delete", "Delete").icon(IconName::Trash).danger().sep(),
    ]
}

/// The menu opened, and remembered with its button.
fn open(h: &Here, task: &str, name: String, at: At, keys: bool, rows: w::menu::Model, then: impl Fn(String, &mut Window, &mut App) + 'static, cx: &mut App) {
    let place = match at {
        At::Button(b) => w::Placement::BelowEnd(bounds(b)),
        At::Point(p) => w::Placement::At(p),
        At::Card => match h.boxes.borrow().cards.iter().find(|c| c.1 == task) { Some(c) => w::Placement::At(point(px(c.2.x + 12.), px(c.2.y + 12.))), None => return },
    };
    let opener = SharedString::from(format!("kanban-menu-{task}-{name}"));
    let (st, name2, op2) = (h.st.clone(), (task.to_string(), name.clone()), opener.clone());
    let closed = Rc::new(move |_: &mut Window, cx: &mut App| {
        // (Opened again at its button's new place, it is not closed.)
        if w::menu_opener(cx).as_ref() == Some(&op2) { return; }
        st.update(cx, |k, cx| if k.menu.as_ref().is_some_and(|m| (m.task.clone(), m.name.clone()) == name2) { k.menu = None; cx.notify(); });
    });
    w::open_menu(cx, place, vec![], w::MenuOpts { keyboard: keys, opener: Some(opener.clone()), closed: Some(closed), model: Some(rows), ..Default::default() }, then);
    if w::menu_opener(cx).as_ref() != Some(&opener) { return; }
    let now = MenuNow { task: task.into(), name, at: match at { At::Button(b) => Some(b), _ => None }, keys, drag: h.drag.clone(), boxes: h.boxes.clone() };
    h.st.update(cx, |k, cx| { k.menu = Some(now); cx.notify(); });
}

pub(crate) fn card_menu(h: &Here, task: &str, at: At, keys: bool, cx: &mut App) {
    if h.st.read(cx).task(task).is_none() { return; }
    let (st, id) = (h.st.downgrade(), task.to_string());
    let (h2, id2) = (h.clone(), task.to_string());
    open(h, task, "menu".into(), at, keys, Rc::new(move |cx| card_rows(&st, &id, cx)), move |pick, window, cx| match pick.as_str() {
        "attach" => media_task(&h2.st, &id2, cx),
        "edit" => act(&h2, "edit-task", &id2, "", window, cx),
        "delete" => act(&h2, "del-task", &id2, "", window, cx),
        p => match p.strip_prefix("to:") { Some(c) => act(&h2, "move-to", &id2, c, window, cx), None => act(&h2, p, &id2, "", window, cx) },
    }, cx);
}

pub(crate) fn todo_menu(h: &Here, t: &str, td: &str, at: At, keys: bool, cx: &mut App) {
    if todo(h.st.read(cx), t, td).is_none() { return; }
    let (st, ids) = (h.st.downgrade(), (t.to_string(), td.to_string()));
    let (st2, (t2, d2)) = (h.st.clone(), ids.clone());
    open(h, t, format!("more:{td}"), at, keys, Rc::new(move |cx| todo_rows(&st, &ids.0, &ids.1, cx)), move |pick, window, cx| match pick.as_str() {
        "done" => { let done = todo(st2.read(cx), &t2, &d2).is_some_and(|x| truthy(&x["done"])); toggle_todo(&st2, &t2, &d2, !done, cx); }
        "media" => media_todo(&st2, &t2, &d2, cx),
        "rename" => rename(&st2, &t2, &d2, window, cx),
        "delete" => post(&st2, cx, json!({ "action": "deleteTodo", "taskId": t2, "todoId": d2 })),
        _ => {}
    }, cx);
}

/// A subtask's words, in the shared form; a refusal keeps it open.
fn rename(st: &Entity<KStore>, t: &str, td: &str, window: &mut Window, cx: &mut App) {
    let Some(x) = todo(st.read(cx), t, td) else { return };
    let (st, t, td) = (st.clone(), t.to_string(), td.to_string());
    let form = w::Form { title: "Rename subtask".into(), ok: "Save".into(), fields: vec![w::FormField::new("text", "Subtask", s(&x, "text")).required()], ..Default::default() };
    w::form(window, cx, form, move |values, reply, _, cx| {
        let text = values.into_iter().next().map(|v| v.1).unwrap_or_default();
        let st2 = st.clone();
        send(&st, cx, json!({ "action": "updateTodo", "taskId": t, "todoId": td, "text": text.trim() }), move |r, cx| {
            match went_words(r) {
                Ok(said) => { if let Some(said) = said { crate::util::toast(cx, said, w::Toast::Info); } crate::util::in_window(cx, move |window, cx| reply.done(window, cx)); load_store(&st2, cx); }
                Err(e) => reply.refused(refused(&e), Some("text"), cx),
            }
        });
    }, |_, _, _| {});
}

/// The Menu key (or Shift F10) on a subtask: its menu.
pub(super) fn todo_keys(h: &Here, t: &str, td: &str) -> impl Fn(&KeyDownEvent, &mut Window, &mut App) + 'static {
    let (h, t, td) = (h.clone(), t.to_string(), td.to_string());
    move |e, _, cx| {
        if !w::is_menu_key(&e.keystroke) { return; }
        cx.stop_propagation();
        if let Some(b) = control_box(&h, &t, &format!("more:{td}")) { todo_menu(&h, &t, &td, At::Button(b), true, cx); }
    }
}

/// The Menu key on a card: its menu, at its "…".
pub(super) fn card_key(h: &Here, id: &str, cx: &mut App) {
    let at = control_box(h, id, "menu").map(At::Button).unwrap_or(At::Card);
    card_menu(h, id, at, true, cx);
}

/// A right click on a card: the subtask's menu on a subtask, else the card's.
pub(super) fn right_click(h: &Here, id: &str, p: Point<Pixels>, cx: &mut App) {
    let td = h.boxes.borrow().controls.iter().find(|(t, n, b)| t == id && n.starts_with("row:") && b.has(f32::from(p.x), f32::from(p.y))).map(|(_, n, _)| n["row:".len()..].to_string());
    match td { Some(td) => todo_menu(h, id, &td, At::Point(p), false, cx), None => card_menu(h, id, At::Point(p), false, cx) }
}

/// The board changed under an open menu or open attachments: they follow
/// their card once it is drawn, and close when it is gone.
pub(super) fn follow(st: &Entity<KStore>, cx: &mut App) {
    let k = st.read(cx);
    let (menu, clip) = (k.menu.clone(), k.clip.clone());
    if menu.is_none() && clip.is_none() { return; }
    let here = |m: &MenuNow| Here { st: st.clone(), drag: m.drag.clone(), boxes: m.boxes.clone() };
    if let Some(m) = &menu {
        let there = match m.name.strip_prefix("more:") { Some(td) => todo(k, &m.task, td).is_some(), None => k.task(&m.task).is_some_and(|t| !truthy(&t["deleted"])) };
        if !there { here(m).in_window(cx, w::menu_close); return; }
        w::menu_refresh(cx);
    }
    if let Some(c) = &clip {
        if k_gone(st, &c.task, cx) { st.update(cx, |k, cx| { k.clip = None; cx.notify(); }); }
    }
    let h = match &menu { Some(m) => here(m), None => { let k = st.read(cx); Here { st: st.clone(), drag: k.drag.clone(), boxes: k.boxes.clone() } } };
    let h2 = h.clone();
    // Its button's new place is known once the board is drawn again.
    h.in_window(cx, move |window, _| window.on_next_frame(move |window, _| window.on_next_frame(move |_, cx| {
        let k = h2.st.read(cx);
        let moved = |a: &Box4, b: &Box4| (a.x - b.x).abs() > 0.5 || (a.y - b.y).abs() > 0.5 || (a.w - b.w).abs() > 0.5;
        let clip = k.clip.as_ref().and_then(|c| control_box(&h2, &c.task, "clip").filter(|b| c.host == h2.drag.entity_id() && moved(b, &c.btn)));
        let menu = k.menu.as_ref().and_then(|m| { let at = m.at?; let b = control_box(&h2, &m.task, &m.name).filter(|b| moved(b, &at))?; Some((m.clone(), b)) });
        if let Some(b) = clip { h2.st.update(cx, |k, cx| { if let Some(c) = k.clip.as_mut() { c.btn = b; } cx.notify(); }); }
        if let Some((m, b)) = menu {
            match m.name.strip_prefix("more:") { Some(td) => todo_menu(&h2, &m.task, td, At::Button(b), m.keys, cx), None => card_menu(&h2, &m.task, At::Button(b), m.keys, cx) }
        }
    })));
}

/// A card gone, or with no attachment left: its popover has no button.
fn k_gone(st: &Entity<KStore>, id: &str, cx: &App) -> bool {
    let k = st.read(cx);
    k.task(id).is_none() || k.media_task.get(id).is_none_or(|v| v.is_empty())
}
