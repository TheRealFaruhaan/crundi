//! What the board does: its posts, the blank card's and the new subtask's
//! lines, the actions by name.

use super::{ask, board::{self, Box4}, load, media::{clip_open, media_kind, media_todo}, menus::todo_menu, refresh, store, with};
use crate::util::{self, prefs, s, truthy};
use ask::Choice;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// POST /api/kanban with the project; a refusal says so in a toast.
pub(crate) fn post(cx: &mut App, mut payload: Value, then: impl FnOnce(Value, &mut App) + 'static) {
    payload["project"] = json!(crundi_shell::project(cx));
    crundi_shell::call(cx, move |api| api.post("/api/kanban", &payload), move |r, cx| {
        let v = match r {
            Ok(v) => { if !truthy(&v["ok"]) { let e = s(&v, "error"); util::toast(cx, if e.is_empty() { "Action failed" } else { &e }, w::Toast::Error); } v }
            Err(e) => { util::toast(cx, &format!("Action failed: {e}"), w::Toast::Error); json!({ "ok": false }) }
        };
        then(v, cx);
    });
}

pub(crate) fn reload(_: Value, cx: &mut App) { load(cx); }

fn status_choice(b: &Value, value: &str, label: &str) -> Choice {
    Choice { label: label.into(), options: board::statuses(b).into_iter().map(|s| { let l = board::label(&s); (s, l) }).collect(), value: value.into() }
}

// ─── The blank card's and the new subtask's lines ───

pub(crate) fn input_value(e: &Option<Entity<w::InputState>>, cx: &App) -> String { e.as_ref().map(|i| i.read(cx).value().to_string()).unwrap_or_default() }

fn clear_input(e: Option<Entity<w::InputState>>, window: &mut Window, cx: &mut App) {
    if let Some(i) = e { i.update(cx, |s, cx| s.set_value("", window, cx)); }
}

/// The line (made once): Enter adds and stays open, leaving it adds and closes.
pub(crate) fn line(todo: bool, window: &mut Window, cx: &mut App) -> Entity<w::InputState> {
    if let Some(i) = with(cx, |k| if todo { k.todo_input.clone() } else { k.task_input.clone() }) { return i; }
    let ph = if todo { "New subtask, Enter to add" } else { "Task title, Enter to add" };
    let i = cx.new(|cx| w::InputState::new(window, cx).placeholder(ph));
    let sub = window.subscribe(&i, cx, move |e, ev: &w::InputEvent, window, cx| {
        let text = e.read(cx).value().to_string();
        match ev {
            w::InputEvent::PressEnter { .. } => { if !text.trim().is_empty() { commit(todo, text, true, window, cx); } }
            w::InputEvent::Blur => {
                let open = with(cx, |k| if todo { k.adding_todo.is_some() } else { k.adding_task.is_some() });
                if open { commit(todo, text, false, window, cx); }
            }
            _ => {}
        }
    });
    with(cx, |k| { if todo { k.todo_input = Some(i.clone()) } else { k.task_input = Some(i.clone()) }; k.subs.push(sub); });
    i
}

fn focus_line(todo: bool, window: &mut Window, cx: &mut App) {
    let i = line(todo, window, cx);
    i.update(cx, |s, cx| s.focus(window, cx));
}

/// The blank card's (or the subtask row's) text: add it; `keep` leaves the line open.
pub(crate) fn commit(todo: bool, text: String, keep: bool, window: &mut Window, cx: &mut App) {
    let text = text.trim().to_string();
    let (target, inp) = with(cx, |k| if todo { (k.adding_todo.clone(), k.todo_input.clone()) } else { (k.adding_task.clone(), k.task_input.clone()) });
    let target = target.unwrap_or_default();
    clear_input(inp, window, cx);
    if !keep { with(cx, |k| if todo { k.adding_todo = None } else { k.adding_task = None }); }
    refresh(cx);
    if text.is_empty() || target.is_empty() { return; }
    let body = if todo { json!({ "action": "addTodo", "taskId": target, "text": text }) } else { json!({ "action": "addTask", "title": text, "status": target }) };
    post(cx, body, reload);
}

/// Escape on the line: dropped, closed.
pub(crate) fn cancel_line(todo: bool, window: &mut Window, cx: &mut App) {
    let inp = with(cx, |k| { if todo { k.adding_todo = None } else { k.adding_task = None }; if todo { k.todo_input.clone() } else { k.task_input.clone() } });
    clear_input(inp, window, cx);
    refresh(cx);
}

// ─── The actions (the web's data-kact) ───

pub(crate) fn act(a: &str, task_id: &str, extra: &str, window: &mut Window, cx: &mut App) {
    let b = with(cx, |k| k.board.clone()).unwrap_or(Value::Null);
    match a {
        "view-board" | "view-trash" | "view-history" => {
            with(cx, |k| k.view = a.trim_start_matches("view-").to_string());
            refresh(cx);
            load(cx);
        }
        "media" => media_kind(cx),
        "card-menu" => { with(cx, |k| if !k.menu_open.remove(task_id) { k.menu_open.insert(task_id.to_string()); }); refresh(cx); }
        "add-task-inline" => {
            let stt = extra.to_string();
            let draft = with(cx, |k| k.task_input.clone());
            let draft = input_value(&draft, cx);
            let prev = with(cx, |k| { let p = k.adding_task.clone(); k.adding_task = Some(stt.clone()); p });
            let inp = with(cx, |k| k.task_input.clone());
            clear_input(inp, window, cx);
            // Another column's open card keeps what was typed in it.
            if let Some(prev) = prev.filter(|p| *p != stt && !draft.trim().is_empty()) {
                post(cx, json!({ "action": "addTask", "title": draft.trim(), "status": prev }), reload);
            }
            focus_line(false, window, cx);
            refresh(cx);
        }
        "add-subtask" => {
            let t = task_id.to_string();
            let draft = with(cx, |k| k.todo_input.clone());
            let draft = input_value(&draft, cx);
            let prev = with(cx, |k| { k.menu_open.remove(&t); let p = k.adding_todo.clone(); k.adding_todo = Some(t.clone()); p });
            let inp = with(cx, |k| k.todo_input.clone());
            clear_input(inp, window, cx);
            if let Some(prev) = prev.filter(|p| *p != t && !draft.trim().is_empty()) {
                post(cx, json!({ "action": "addTodo", "taskId": prev, "text": draft.trim() }), reload);
            }
            focus_line(true, window, cx);
            refresh(cx);
        }
        "add-task" => {
            let sts = board::statuses(&b);
            let mut last = prefs::get("kanban_add_status");
            if !sts.contains(&last) { last = sts.first().cloned().unwrap_or_default(); }
            ask::ask(window, cx, "Add task", "Task title", "", false, "Add task", Some(status_choice(&b, &last, "Column")), |r, _, cx| {
                let Some((v, ch)) = r else { return };
                if v.trim().is_empty() { return; }
                prefs::set("kanban_add_status", &ch);
                post(cx, json!({ "action": "addTask", "title": v.trim(), "status": ch }), reload);
            });
        }
        "edit-task" => {
            let Some(t) = with(cx, |k| k.task(task_id)) else { return };
            let id = task_id.to_string();
            let cur = s(&t, "status");
            ask::ask(window, cx, "Edit task", "Task title", &s(&t, "title"), false, "Next", Some(status_choice(&b, &cur, "Column")), move |r, window, cx| {
                let Some((title, ch)) = r else { return };
                ask::ask(window, cx, "Edit task", "Description", &s(&t, "description"), true, "Save", None, move |d, _, cx| {
                    let Some((description, _)) = d else { return };
                    let id2 = id.clone();
                    post(cx, json!({ "action": "updateTask", "taskId": id, "title": title.trim(), "description": description }), move |_, cx| {
                        if !ch.is_empty() && ch != cur { post(cx, json!({ "action": "moveTask", "taskId": id2, "status": ch }), reload); } else { load(cx); }
                    });
                });
            });
        }
        "del-task" => post(cx, json!({ "action": "deleteTask", "taskId": task_id }), reload),
        "restore-task" => post(cx, json!({ "action": "restoreTask", "taskId": task_id }), reload),
        "restore-todo" => post(cx, json!({ "action": "restoreTodo", "taskId": task_id, "todoId": extra }), reload),
        "brainstorm" => {
            let Some(t) = with(cx, |k| k.task(task_id)) else { return };
            let id = task_id.to_string();
            let p = crundi_shell::project(cx);
            let todos: Vec<(String, String)> = t.get("todos").and_then(|x| x.as_array()).map(|a| a.iter().filter(|td| !truthy(&td["deleted"])).map(|td| (s(td, "id"), s(td, "text"))).collect()).unwrap_or_default();
            let title = s(&t, "title");
            crundi_shell::call(cx, move |api| {
                let r = api.post("/api/mindmap", &json!({ "action": "addNode", "text": title, "project": p, "taskId": id }))?;
                if truthy(&r["ok"]) {
                    let node = s(&r["node"], "id");
                    for (tid, text) in &todos {
                        api.post("/api/mindmap", &json!({ "action": "addNode", "text": text, "parentId": node, "project": p, "taskId": id, "todoId": tid }))?;
                    }
                }
                Ok(json!({ "r": r, "n": todos.len() }))
            }, |r, cx| match r {
                Ok(v) if truthy(&v["r"]["ok"]) => {
                    let n = v["n"].as_u64().unwrap_or(0);
                    util::toast(cx, &format!("Added to Mindmap{}", if n > 0 { format!(" with {n} subtask(s)") } else { String::new() }), w::Toast::Success);
                    util::show_tab(cx, "mindmap");
                }
                Ok(v) => { let e = s(&v["r"], "error"); util::toast(cx, if e.is_empty() { "Action failed" } else { &e }, w::Toast::Error); }
                Err(e) => util::toast(cx, &format!("Action failed: {e}"), w::Toast::Error),
            });
        }
        "goto-mindmap" => util::show_tab(cx, "mindmap"),
        _ => {}
    }
}

/// A control's box as last painted (a card's paperclip, a subtask's "…"):
/// where its pop opens.
pub(crate) fn control_box(task: &str, ctl: &str, cx: &App) -> Option<Box4> {
    store(cx).read(cx).boxes.borrow().controls.iter().find(|(t, c, _)| t == task && c == ctl).map(|x| x.2)
}

/// A click on a control of a card at rest (card_el.rs): what the live one does.
pub(crate) fn click_control(task: &str, ctl: &str, btn: Box4, card_w: Pixels, window: &mut Window, cx: &mut App) {
    match ctl.split(':').collect::<Vec<_>>().as_slice() {
        ["clip"] => clip_open(task, btn, f32::from(card_w), cx),
        ["menu"] => act("card-menu", task, "", window, cx),
        ["mm"] => act("goto-mindmap", task, "", window, cx),
        ["sub"] => act("add-subtask", task, "", window, cx),
        ["tmedia", td] => media_todo(task, td, cx),
        ["tick", td, done] => toggle_todo(task, td, *done != "true", cx),
        ["more", td] => todo_menu(task, td, btn, cx),
        _ => {}
    }
}

pub(crate) fn toggle_todo(t: &str, td: &str, done: bool, cx: &mut App) {
    post(cx, json!({ "action": "updateTodo", "taskId": t, "todoId": td, "done": done }), reload);
}

