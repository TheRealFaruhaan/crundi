//! For the test driver: the actions this screen answers and its state
//! (native-gpui's names).

use super::{acts::{act, commit, control_box, input_value, line, post, reload, toggle_todo}, ask, board::{Box4, Card}, load, media::clip_open, menus::todo_menu, over, show_card, store};
use crate::util::s;
use crundi_shell::Stores;
use gpui::*;
use serde_json::{json, Value};

/// The driver's actions this screen answers (native-gpui's names).
pub fn test_ui(_: &Stores, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let ok = json!({ "ok": true });
    Some(match name {
        "ask-answer" => ask::driver_answer(args, window, cx),
        "kanban-act" => { act(&a(0), &a(1), &a(2), window, cx); ok }
        "kanban-toggle" => { toggle_todo(&a(0), &a(1), a(2) == "true", cx); ok }
        "kanban-type-task" => { let i = line(false, window, cx); let v = a(0); i.update(cx, |s, cx| s.set_value(v, window, cx)); ok }
        "kanban-type-todo" => { let i = line(true, window, cx); let v = a(0); i.update(cx, |s, cx| s.set_value(v, window, cx)); ok }
        "kanban-commit-task" => { commit(false, a(0), a(1) == "true", window, cx); ok }
        "kanban-commit-todo" => { commit(true, a(0), a(1) == "true", window, cx); ok }
        "kanban-todo-menu" => { let b = control_box(&a(0), &format!("more:{}", a(1)), cx).unwrap_or(Box4 { x: a(2).parse().unwrap_or(400.0), y: a(3).parse().unwrap_or(300.0), w: 0., h: 0. }); todo_menu(&a(0), &a(1), b, cx); ok }
        "kanban-clip" => { let b = control_box(&a(0), "clip", cx).unwrap_or(Box4 { x: a(1).parse().unwrap_or(600.0), y: a(2).parse().unwrap_or(300.0), w: 0., h: 0. }); clip_open(&a(0), b, 300.0, cx); ok }
        // The boxes are taken as the views paint: nothing to do but answer.
        "kanban-measure" => ok,
        "kanban-move" => { let i = a(2).parse::<usize>().unwrap_or(0); post(cx, json!({ "action": "moveTask", "taskId": a(0), "status": a(1), "index": i }), reload); ok }
        "kanban-reload" => { load(cx); ok }
        // A card shown from elsewhere (Cru's show_in_crundi): kanban-show <id> [open].
        "kanban-show" => json!({ "ok": show_card(&a(0), a(1) == "true", 0, window, cx) }),
        "kanban-all-live" => { let on = a(0) == "true"; store(cx).update(cx, |k, cx| { k.all_live = on; cx.notify(); }); ok }
        _ => return None,
    })
}

/// This screen's state for the driver (native-gpui's names).
pub fn state(_: &Stores, window: &mut Window, cx: &mut App) -> Value {
    let vp = window.viewport_size();
    let st = store(cx);
    let k = st.read(cx);
    let d = k.drag.read(cx);
    let (dt, dd) = (&k.trash.0, &k.trash.1);
    let b = k.boxes.borrow();
    json!({
        "state": k.state, "error": k.error, "view": k.view, "trash": dt.len(), "flash": k.flash.as_ref().map(|f| f.0.clone()),
        "columns": k.cols.iter().map(|c| json!({ "status": c.status, "label": c.label, "other": c.other, "adding": c.adding,
            "cards": c.cards.iter().map(|cd| card_json(cd)).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        "deletedTasks": dt.iter().map(|r| json!({ "text": r.text, "task": r.task })).collect::<Vec<_>>(),
        "deletedTodos": dd.iter().map(|r| json!({ "text": r.text, "sub": r.sub, "task": r.task, "todo": r.todo })).collect::<Vec<_>>(),
        "history": k.history.iter().map(|r| json!({ "text": r.text, "ts": r.sub })).collect::<Vec<_>>(),
        "taskDraft": input_value(&k.task_input, cx), "todoDraft": input_value(&k.todo_input, cx),
        "held": d.press.is_some(), "gpuiDrag": cx.has_active_drag(),
        "drag": match &d.drag { None => Value::Null, Some(g) => { let t = d.target.clone(); json!({ "id": g.id, "status": t.as_ref().map(|x| x.0.clone()).unwrap_or_default(), "index": t.as_ref().map(|x| x.1 as i64).unwrap_or(-1), "before": t.map(|x| x.2).unwrap_or_default() }) } },
        "clip": match &k.clip { None => Value::Null, Some(c) => json!({ "task": c.task,
            "pop": (pop_json(over::pop_rect(c, vp))), "items": k.media_task.get(&c.task).map(|v| v.iter().map(|it| { let id = s(it, "id"); json!({ "kind": s(it, "kind"), "image": k.thumbs.get(&id).is_some_and(|x| x.is_some()), "id": id }) }).collect::<Vec<_>>()).unwrap_or_default() }) },
        "boxes": {
            "cols": merged_cols(&b.cols).iter().map(|(st, b)| json!({ "status": st, "x": b.x, "y": b.y, "w": b.w, "h": b.h })).collect::<Vec<_>>(),
            "cards": b.cards.iter().map(|(st, id, b)| json!({ "status": st, "id": id, "x": b.x, "y": b.y, "w": b.w, "h": b.h })).collect::<Vec<_>>(),
            "controls": b.controls.iter().map(|(id, c, b)| json!({ "id": id, "control": c, "x": b.x, "y": b.y, "w": b.w, "h": b.h })).collect::<Vec<_>>(),
        },
    })
}

fn pop_json(r: Bounds<Pixels>) -> Value { json!({ "x": f32::from(r.origin.x), "y": f32::from(r.origin.y), "w": f32::from(r.size.width), "h": f32::from(r.size.height) }) }

fn card_json(cd: &Card) -> Value {
    json!({ "id": cd.id, "title": cd.title, "desc": cd.desc, "mm": cd.mm, "media": cd.media, "compact": cd.compact, "menuOpen": cd.menu_open, "adding": cd.adding, "done": cd.done, "total": cd.total,
        "todos": cd.todos.iter().map(|t| json!({ "id": t.id, "text": t.text, "done": t.done, "media": t.media })).collect::<Vec<_>>() })
}

/// One box per column (the stacked board paints a column as several rows).
fn merged_cols(cols: &[(String, Box4)]) -> Vec<(String, Box4)> {
    let mut out: Vec<(String, Box4)> = vec![];
    for (s, b) in cols {
        match out.iter_mut().find(|(x, _)| x == s) {
            Some((_, a)) => { let (x2, y2) = ((a.x + a.w).max(b.x + b.w), (a.y + a.h).max(b.y + b.h)); a.x = a.x.min(b.x); a.y = a.y.min(b.y); a.w = x2 - a.x; a.h = y2 - a.y; }
            None => out.push((s.clone(), *b)),
        }
    }
    out
}
