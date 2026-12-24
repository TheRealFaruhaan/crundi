//! What the board does: its posts, the blank card's and the new subtask's
//! lines, the actions by name.

use super::{board::{self, Box4}, dlg, load_store, media::{clip_open, media_kind, media_todo}, menus, refresh, with, Here, KStore};
use crate::util::{self, prefs, s, truthy};
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// How a post went: done, waiting on the owner's word (a collaborator's), or
/// not, and why ("" when the server did not say).
pub(crate) enum Went { Done, Asked, Not(String) }

pub(crate) fn went(r: &Result<Value, String>) -> Went {
    match r {
        Ok(v) if truthy(&v["pendingApproval"]) => Went::Asked,
        Ok(v) if truthy(&v["ok"]) => Went::Done,
        Ok(v) => Went::Not(s(v, "error")),
        Err(e) => Went::Not(e.clone()),
    }
}

/// For a form: closed (with what to say, if anything), or kept with why.
pub(crate) fn went_words(r: Went) -> Result<Option<&'static str>, String> {
    match r { Went::Done => Ok(None), Went::Asked => Ok(Some("Sent to the owner to approve")), Went::Not(e) => Err(e) }
}

/// The words of a refusal.
pub(crate) fn refused(why: &str) -> String { if why.is_empty() { "That did not go through".into() } else { format!("That did not go through: {why}") } }

/// POST /api/kanban for this board's project.
pub(crate) fn send(st: &Entity<KStore>, cx: &mut App, mut payload: Value, then: impl FnOnce(Went, &mut App) + 'static) {
    payload["project"] = json!(st.read(cx).project);
    crundi_shell::call(cx, move |api| api.post("/api/kanban", &payload), move |r, cx| then(went(&r), cx));
}

/// The same, then the board again; a refusal says so in a toast, one that
/// waits on the owner in a notice.
pub(crate) fn post(st: &Entity<KStore>, cx: &mut App, payload: Value) {
    let st2 = st.clone();
    send(st, cx, payload, move |r, cx| { say(&r, cx); load_store(&st2, cx); });
}

fn say(r: &Went, cx: &mut App) {
    match r {
        Went::Done => {}
        Went::Asked => util::toast(cx, "Sent to the owner to approve", w::Toast::Info),
        Went::Not(e) => util::toast(cx, &refused(e), w::Toast::Error),
    }
}

// ─── The blank card's and the new subtask's lines ───

pub(crate) fn input_value(e: &Option<Entity<w::InputState>>, cx: &App) -> String { e.as_ref().map(|i| i.read(cx).value().to_string()).unwrap_or_default() }

fn clear_input(e: Option<Entity<w::InputState>>, window: &mut Window, cx: &mut App) {
    if let Some(i) = e { i.update(cx, |s, cx| s.set_value("", window, cx)); }
}

/// The line (made once): Enter adds and stays open, leaving it adds and closes.
pub(crate) fn line(st: &Entity<KStore>, todo: bool, window: &mut Window, cx: &mut App) -> Entity<w::InputState> {
    if let Some(i) = with(st, cx, |k| if todo { k.todo_input.clone() } else { k.task_input.clone() }) { return i; }
    let ph = if todo { "New subtask, Enter to add" } else { "Task title, Enter to add" };
    let i = cx.new(|cx| w::InputState::new(window, cx).placeholder(ph));
    let me = st.downgrade();
    let sub = window.subscribe(&i, cx, move |e, ev: &w::InputEvent, window, cx| {
        let Some(st) = me.upgrade() else { return };
        let st = &st;
        let text = e.read(cx).value().to_string();
        match ev {
            w::InputEvent::PressEnter { .. } => { if !text.trim().is_empty() { commit(st, todo, text, true, window, cx); } }
            w::InputEvent::Blur => {
                let open = with(st, cx, |k| if todo { k.adding_todo.is_some() } else { k.adding_task.is_some() });
                if open { commit(st, todo, text, false, window, cx); }
            }
            _ => {}
        }
    });
    with(st, cx, |k| { if todo { k.todo_input = Some(i.clone()) } else { k.task_input = Some(i.clone()) }; k.subs.push(sub); });
    i
}

fn focus_line(st: &Entity<KStore>, todo: bool, window: &mut Window, cx: &mut App) {
    let i = line(st, todo, window, cx);
    i.update(cx, |s, cx| s.focus(window, cx));
}

/// The blank card's (or the subtask row's) text: add it; `keep` leaves the line open.
pub(crate) fn commit(st: &Entity<KStore>, todo: bool, text: String, keep: bool, window: &mut Window, cx: &mut App) {
    let text = text.trim().to_string();
    let (target, inp) = with(st, cx, |k| if todo { (k.adding_todo.clone(), k.todo_input.clone()) } else { (k.adding_task.clone(), k.task_input.clone()) });
    let target = target.unwrap_or_default();
    clear_input(inp, window, cx);
    if !keep { with(st, cx, |k| if todo { k.adding_todo = None } else { k.adding_task = None }); }
    refresh(st, cx);
    if text.is_empty() || target.is_empty() { return; }
    let body = if todo { json!({ "action": "addTodo", "taskId": target, "text": text }) } else { json!({ "action": "addTask", "title": text, "status": target }) };
    let (st2, win) = (st.clone(), window.window_handle());
    send(st, cx, body, move |r, cx| {
        say(&r, cx);
        if let Went::Not(_) = r { win.update(cx, |_, window, cx| back_on_line(&st2, todo, target, text, window, cx)).ok(); }
        load_store(&st2, cx);
    });
}

/// Words the server refused, back on their line (opened again when leaving it
/// had closed it), unless something else is being typed there by now.
fn back_on_line(st: &Entity<KStore>, todo: bool, target: String, text: String, window: &mut Window, cx: &mut App) {
    let i = line(st, todo, window, cx);
    if !i.read(cx).value().is_empty() { return; }
    let free = with(st, cx, |k| {
        let at = if todo { &mut k.adding_todo } else { &mut k.adding_task };
        let free = at.as_ref().is_none_or(|a| *a == target);
        if free { *at = Some(target); }
        free
    });
    if !free { return; }
    i.update(cx, |s, cx| s.set_value(text, window, cx));
    refresh(st, cx);
}

/// Escape on the line: dropped, closed.
pub(crate) fn cancel_line(st: &Entity<KStore>, todo: bool, window: &mut Window, cx: &mut App) {
    let inp = with(st, cx, |k| { if todo { k.adding_todo = None } else { k.adding_task = None }; if todo { k.todo_input.clone() } else { k.task_input.clone() } });
    clear_input(inp, window, cx);
    refresh(st, cx);
}

// ─── The actions (the web's data-kact) ───

/// The layout chosen, kept on this PC; Trash and History are left.
fn layout(h: &Here, to: &str, cx: &mut App) {
    let to = if to == "list" { "list" } else { "board" };
    prefs::set("crundi_kanban_layout", to);
    super::everywhere(cx, |k| { k.layout = to.into(); k.visit = false; });
    if h.st.read(cx).view != "board" { view(h, "board", cx); }
}

/// A section folded or opened, kept on this PC.
pub(crate) fn fold(key: &str, cx: &mut App) {
    let mut f = board::folds_of(&prefs::get("crundi_kanban_fold"));
    if !f.remove(key) { f.insert(key.to_string()); }
    prefs::set("crundi_kanban_fold", &board::folds_text(&f));
    let f = std::rc::Rc::new(f);
    super::everywhere(cx, |k| k.folds = f.clone());
}

fn view(h: &Here, to: &str, cx: &mut App) {
    let was = with(&h.st, cx, |k| { let w = std::mem::replace(&mut k.view, to.to_string()); k.clip = None; w });
    refresh(&h.st, cx);
    // (The deleted cards come with the Trash's own read.)
    if to == "trash" || was == "trash" { load_store(&h.st, cx); }
}

/// The status a card has now.
fn status_of(st: &Entity<KStore>, id: &str, cx: &App) -> Option<String> { st.read(cx).task(id).map(|t| s(&t, "status")) }

/// A card to a column (at `index` among its other cards; none: at its end).
pub(crate) fn move_to(st: &Entity<KStore>, id: &str, status: &str, index: Option<usize>, cx: &mut App) {
    if index.is_none() && status_of(st, id, cx).as_deref() == Some(status) { return; }
    let mut p = json!({ "action": "moveTask", "taskId": id, "status": status });
    if let Some(i) = index { p["index"] = json!(i); }
    post(st, cx, p);
}

pub(crate) fn act(h: &Here, a: &str, task_id: &str, extra: &str, window: &mut Window, cx: &mut App) {
    let st = &h.st;
    match a {
        "view-board" | "view-trash" | "view-history" => view(h, a.trim_start_matches("view-"), cx),
        "layout" => layout(h, extra, cx),
        "fold" => fold(extra, cx),
        "media" => media_kind(st, cx),
        "card-menu" => { let b = control_box(h, task_id, "menu"); menus::card_menu(h, task_id, b.map(menus::At::Button).unwrap_or(menus::At::Card), false, cx) }
        "add-task-inline" => {
            let stt = extra.to_string();
            let draft = with(st, cx, |k| k.task_input.clone());
            let draft = input_value(&draft, cx);
            let prev = with(st, cx, |k| { let p = k.adding_task.clone(); k.adding_task = Some(stt.clone()); p });
            let inp = with(st, cx, |k| k.task_input.clone());
            clear_input(inp, window, cx);
            // Another column's open card keeps what was typed in it.
            if let Some(prev) = prev.filter(|p| *p != stt && !draft.trim().is_empty()) { post(st, cx, json!({ "action": "addTask", "title": draft.trim(), "status": prev })); }
            focus_line(st, false, window, cx);
            refresh(st, cx);
        }
        "add-subtask" => {
            let t = task_id.to_string();
            let draft = with(st, cx, |k| k.todo_input.clone());
            let draft = input_value(&draft, cx);
            let prev = with(st, cx, |k| { let p = k.adding_todo.clone(); k.adding_todo = Some(t.clone()); p });
            let inp = with(st, cx, |k| k.todo_input.clone());
            clear_input(inp, window, cx);
            // Another card's open row keeps what was typed in it.
            if let Some(prev) = prev.filter(|p| *p != t && !draft.trim().is_empty()) { post(st, cx, json!({ "action": "addTodo", "taskId": prev, "text": draft.trim() })); }
            // In the List a card has no subtask rows: the subtask is added on
            // the board, for this visit only, and the switch is said.
            if st.read(cx).shows() == "list" { with(st, cx, |k| k.visit = true); util::toast(cx, "Showing the board to add a subtask", w::Toast::Info); }
            // (Its column open: a line in a folded one could not be seen.)
            let col = st.read(cx).col_of(&t).map(|c| c.key.clone()).filter(|c| st.read(cx).folds.contains(c));
            if let Some(c) = col { fold(&c, cx); }
            focus_line(st, true, window, cx);
            refresh(st, cx);
        }
        "add-task" => dlg::add(st, window, cx),
        "edit-task" => dlg::edit(st, task_id, window, cx),
        "move-to" => move_to(st, task_id, extra, None, cx),
        "del-task" => post(st, cx, json!({ "action": "deleteTask", "taskId": task_id })),
        "restore-task" => post(st, cx, json!({ "action": "restoreTask", "taskId": task_id })),
        "restore-todo" => post(st, cx, json!({ "action": "restoreTodo", "taskId": task_id, "todoId": extra })),
        "brainstorm" => brainstorm(st, task_id, cx),
        "goto-mindmap" => util::show_tab(cx, "mindmap"),
        "open-run" => {
            // The run this card started, in the Factories tab; the owner's only.
            if crundi_shell::stores(cx).projects.read(cx).collaborator() { return; }
            if let Some(r) = st.read(cx).task(task_id).and_then(|t| board::Run::of(&t)) { crate::factories::open_run_in_tab(&r.id, cx); }
        }
        _ => {}
    }
}

/// The card's title as an idea on the Mind map, its subtasks its children.
fn brainstorm(st: &Entity<KStore>, task_id: &str, cx: &mut App) {
    let Some(t) = st.read(cx).task(task_id) else { return };
    let (id, p) = (task_id.to_string(), st.read(cx).project.clone());
    let todos: Vec<(String, String)> = t.get("todos").and_then(|x| x.as_array()).map(|a| a.iter().filter(|td| !truthy(&td["deleted"])).map(|td| (s(td, "id"), s(td, "text"))).collect()).unwrap_or_default();
    let title = s(&t, "title");
    let st = st.clone();
    crundi_shell::call(cx, move |api| {
        let r = api.post("/api/mindmap", &json!({ "action": "addNode", "text": title, "project": p, "taskId": id }))?;
        if truthy(&r["ok"]) {
            let node = s(&r["node"], "id");
            for (tid, text) in &todos {
                api.post("/api/mindmap", &json!({ "action": "addNode", "text": text, "parentId": node, "project": p, "taskId": id, "todoId": tid }))?;
            }
        }
        Ok(json!({ "r": r, "n": todos.len() }))
    }, move |r, cx| {
        let n = r.as_ref().ok().and_then(|v| v["n"].as_u64()).unwrap_or(0);
        match went(&r.map(|v| v["r"].clone())) {
            Went::Done => {
                let with_subs = match n { 0 => String::new(), 1 => " with 1 subtask".into(), n => format!(" with {n} subtasks") };
                util::toast(cx, &format!("Added to the Mind map{with_subs}"), w::Toast::Success);
                // (The Mind map tab is the open project's.)
                if crundi_shell::project(cx) == st.read(cx).project { util::show_tab(cx, "mindmap"); }
            }
            r => say(&r, cx),
        }
    });
}

/// A control's box as last painted (a card's paperclip, a subtask's "…"):
/// where its menu or its popover opens.
pub(crate) fn control_box(h: &Here, task: &str, ctl: &str) -> Option<Box4> {
    h.boxes.borrow().controls.iter().find(|(t, c, _)| t == task && c == ctl).map(|x| x.2)
}

/// A press on a card's control, at rest (card_el.rs) or live (live.rs).
/// `keys`: pressed by a key.
pub(crate) fn click_control(h: &Here, task: &str, ctl: &str, btn: Box4, keys: bool, window: &mut Window, cx: &mut App) {
    // The click a drag ends with opens nothing.
    if h.boxes.borrow().drag_ended.is_some_and(|t| t.elapsed() < std::time::Duration::from_millis(350)) { return; }
    match ctl.split(':').collect::<Vec<_>>().as_slice() {
        ["clip"] => clip_open(h, task, btn, cx),
        ["menu"] => menus::card_menu(h, task, menus::At::Button(btn), keys, cx),
        ["mm"] => act(h, "goto-mindmap", task, "", window, cx),
        ["sub"] => act(h, "add-subtask", task, "", window, cx),
        ["run"] => act(h, "open-run", task, "", window, cx),
        ["tmedia", td] => media_todo(&h.st, task, td, cx),
        ["tick", td, done] => toggle_todo(&h.st, task, td, *done != "true", cx),
        ["more", td] => menus::todo_menu(h, task, td, menus::At::Button(btn), keys, cx),
        _ => {}
    }
}

pub(crate) fn toggle_todo(st: &Entity<KStore>, t: &str, td: &str, done: bool, cx: &mut App) {
    post(st, cx, json!({ "action": "updateTodo", "taskId": t, "todoId": td, "done": done }));
}
