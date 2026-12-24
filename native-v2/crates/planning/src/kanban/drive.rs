//! For the test driver: the actions this screen answers and its state
//! (native-gpui's names).

use super::{acts::{act, commit, control_box, input_value, line, move_to, toggle_todo}, board::{Box4, Card, OTHER}, dlg, here, load, media::clip_open, menus::{todo_menu, At}, over, show_card};
use crate::util::s;
use crundi_shell::Stores;
use crundi_widgets as w;
use gpui::*;
use serde_json::{json, Value};

/// The driver's actions this screen answers (native-gpui's names).
pub fn test_ui(_: &Stores, name: &str, args: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if name != "ask-answer" && !name.starts_with("kanban-") { return None; }
    let a = |i: usize| args.get(i).cloned().unwrap_or_default();
    let ok = json!({ "ok": true });
    let h = here(cx);
    let st = h.st.clone();
    // (A control not drawn: where the test says it is.)
    let at = |c: String, x: usize| control_box(&h, &a(0), &c).unwrap_or(Box4 { x: a(x).parse().unwrap_or(400.), y: a(x + 1).parse().unwrap_or(300.), w: 0., h: 0. });
    Some(match name {
        "ask-answer" => dlg::driver_answer(args, window, cx),
        "kanban-act" => { act(&h, &a(0), &a(1), &a(2), window, cx); ok }
        "kanban-toggle" => { toggle_todo(&st, &a(0), &a(1), a(2) == "true", cx); ok }
        "kanban-type-task" => { let i = line(&st, false, window, cx); let v = a(0); i.update(cx, |s, cx| s.set_value(v, window, cx)); ok }
        "kanban-type-todo" => { let i = line(&st, true, window, cx); let v = a(0); i.update(cx, |s, cx| s.set_value(v, window, cx)); ok }
        "kanban-commit-task" => { commit(&st, false, a(0), a(1) == "true", window, cx); ok }
        "kanban-commit-todo" => { commit(&st, true, a(0), a(1) == "true", window, cx); ok }
        "kanban-todo-menu" => { let b = at(format!("more:{}", a(1)), 2); todo_menu(&h, &a(0), &a(1), At::Button(b), false, cx); ok }
        "kanban-clip" => { let b = at("clip".into(), 1); clip_open(&h, &a(0), b, cx); ok }
        // The boxes are taken as the views paint: nothing to do but answer.
        "kanban-measure" => ok,
        "kanban-move" => { move_to(&st, &a(0), &a(1), Some(a(2).parse::<usize>().unwrap_or(0)), cx); ok }
        "kanban-reload" => { load(cx); ok }
        // A card shown from elsewhere (Cru's show_in_crundi): kanban-show <id> [open].
        "kanban-show" => json!({ "ok": show_card(&a(0), a(1) == "true", 0, window, cx) }),
        "kanban-all-live" => { let on = a(0) == "true"; st.update(cx, |k, cx| { k.all_live = on; cx.notify(); }); ok }
        _ => return None,
    })
}

/// This screen's state for the driver (native-gpui's names).
pub fn state(_: &Stores, window: &mut Window, cx: &mut App) -> Value {
    let vp = window.viewport_size();
    let st = here(cx).st;
    let k = st.read(cx);
    // A column's status by its key, as the tests name them ("other": the cards of no column).
    let status = |key: &str| if key == OTHER { "other".to_string() } else { key.trim_start_matches("col:").to_string() };
    let d = k.drag.read(cx);
    let (dt, dd) = (&k.trash.0, &k.trash.1);
    let b = k.boxes.borrow();
    json!({
        "state": k.state, "error": match &k.error { w::LoadError::Said(e) => e.to_string(), w::LoadError::Missing => "missing".into() }, "view": k.view, "shows": k.shows(), "layout": k.layout, "folds": k.folds.iter().collect::<Vec<_>>(), "project": k.project,
        "menu": k.menu.as_ref().map(|m| json!({ "task": m.task, "name": m.name })), "trash": dt.len(), "flash": k.flash.as_ref().map(|f| f.0.clone()),
        "columns": k.cols.iter().map(|c| json!({ "status": c.status, "key": c.key, "label": c.label, "other": c.other, "adding": c.adding,
            "cards": c.cards.iter().map(|cd| card_json(cd)).collect::<Vec<_>>() })).collect::<Vec<_>>(),
        "deletedTasks": dt.iter().map(|r| json!({ "text": r.text, "sub": r.sub, "task": r.task })).collect::<Vec<_>>(),
        "deletedTodos": dd.iter().map(|r| json!({ "text": r.text, "sub": r.sub, "task": r.task, "todo": r.todo })).collect::<Vec<_>>(),
        "history": k.history.iter().map(|r| json!({ "text": r.text, "ts": r.sub })).collect::<Vec<_>>(),
        "taskDraft": input_value(&k.task_input, cx), "todoDraft": input_value(&k.todo_input, cx),
        "held": d.press.is_some(), "gpuiDrag": cx.has_active_drag(),
        "drag": match &d.drag { None => Value::Null, Some(g) => { let t = d.target.clone(); json!({ "id": g.id, "key": t.as_ref().map(|x| x.key.clone()), "status": t.as_ref().map(|x| x.status.clone()).unwrap_or_default(), "index": t.as_ref().and_then(|x| x.index).map(|i| i as i64).unwrap_or(-1), "before": t.map(|x| x.before).unwrap_or_default() }) } },
        "clip": match &k.clip { None => Value::Null, Some(c) => json!({ "task": c.task,
            "pop": pop_json(over::pop_rect(&c.btn, k.media_task.get(&c.task).map(|v| v.len()).unwrap_or(0), vp)), "items": k.media_task.get(&c.task).map(|v| v.iter().map(|it| { let id = s(it, "id"); json!({ "kind": s(it, "kind"), "image": k.thumbs.get(&id).is_some_and(|x| x.is_some()), "id": id }) }).collect::<Vec<_>>()).unwrap_or_default() }) },
        "boxes": {
            "cols": merged_cols(&b.cols).iter().map(|(k, b)| json!({ "status": status(k), "x": b.x, "y": b.y, "w": b.w, "h": b.h })).collect::<Vec<_>>(),
            "cards": b.cards.iter().map(|(k, id, b)| json!({ "status": status(k), "id": id, "x": b.x, "y": b.y, "w": b.w, "h": b.h })).collect::<Vec<_>>(),
            "controls": b.controls.iter().map(|(id, c, b)| json!({ "id": id, "control": c, "x": b.x, "y": b.y, "w": b.w, "h": b.h })).collect::<Vec<_>>(),
        },
    })
}

fn pop_json(r: Bounds<Pixels>) -> Value { json!({ "x": f32::from(r.origin.x), "y": f32::from(r.origin.y), "w": f32::from(r.size.width), "h": f32::from(r.size.height) }) }

fn card_json(cd: &Card) -> Value {
    json!({ "id": cd.id, "title": cd.title, "desc": cd.desc, "mm": cd.mm, "media": cd.media, "compact": cd.compact, "adding": cd.adding, "done": cd.done, "total": cd.total, "run": cd.run.as_ref().map(|r| json!({ "id": r.id, "short": r.short, "line": r.line, "tone": r.tone })), "sub": super::board::list_sub(cd),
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
