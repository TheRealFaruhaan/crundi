//! Kanban's menus: a subtask's "…".

use super::{acts::{post, reload}, ask, board::Box4, media::media_todo, with};
use crate::util::s;
use crundi_widgets as w;
use gpui::*;
use serde_json::json;

/// The subtask's "…": the shared menu under the button, its right edge on
/// the button's (the web's .kt-pop, placePop).
pub(crate) fn todo_menu(t: &str, td: &str, btn: Box4, cx: &mut App) {
    let (x, y) = (btn.x + btn.w, btn.y + btn.h + 4.);
    let n = with(cx, |k| k.media_todo.get(td).map(|v| v.len()).unwrap_or(0));
    let (t, td) = (t.to_string(), td.to_string());
    let attach = if n > 0 { format!("Attach media  {n}") } else { "Attach media".to_string() };
    let items = vec![
        w::MenuEntry::new("media", attach).icon(w::IconName::Paperclip),
        w::MenuEntry::new("rename", "Rename").icon(w::IconName::Pencil),
        w::MenuEntry::new("delete", "Delete").icon(w::IconName::Trash).danger().sep(),
    ];
    let mx = (x - f32::from(crundi_theme::T::MENU_MIN_W)).max(0.);
    w::menu_at(cx, point(px(mx), px(y)), items, move |id, window, cx| match id.as_str() {
        "media" => media_todo(&t, &td, cx),
        "rename" => {
            let cur = with(cx, |k| k.task(&t)).and_then(|x| x.get("todos").and_then(|a| a.as_array()).and_then(|a| a.iter().find(|y| s(y, "id") == td)).map(|y| s(y, "text"))).unwrap_or_default();
            let (t, td) = (t.clone(), td.clone());
            // The web's askText: the same dialog as Add task and Edit task.
            ask::ask(window, cx, "Edit subtask", "Subtask", &cur, false, "OK", None, move |r, _, cx| {
                if let Some((v, _)) = r.filter(|(v, _)| !v.trim().is_empty()) { post(cx, json!({ "action": "updateTodo", "taskId": t, "todoId": td, "text": v.trim() }), reload); }
            });
        }
        "delete" => post(cx, json!({ "action": "deleteTodo", "taskId": t, "todoId": td }), reload),
        _ => {}
    });
}

