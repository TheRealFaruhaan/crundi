//! A card's and a subtask's attachments: the media modal, the strip, its
//! pictures.

use super::{board::Box4, load, refresh, with, Clip};
use crate::util::{self, enc, s};
use gpui::*;
use serde_json::{json, Value};
use std::sync::Arc;

fn media_open(title: &str, st: crate::media::Scope, cx: &mut App) {
    if with(cx, |k| k.clip.take().is_some()) { refresh(cx); }
    // An upload or a delete there shows on the board's strips (loadKanban).
    crate::media::open(title, st, Some(std::rc::Rc::new(|cx: &mut App| load(cx))), None, cx);
}

/// The toolbar's Media: the project's Kanban media.
pub(crate) fn media_kind(cx: &mut App) { media_open("Media \u{00b7} Kanban", crate::media::Scope::kind("kanban"), cx); }

/// A task's media (the attachments' "+", Attach a file): uploads linked to it.
pub(crate) fn media_task(t: &str, cx: &mut App) {
    let p = crundi_shell::project(cx);
    media_open("Task media", crate::media::Scope::linked(json!({ "type": "task", "taskId": t }), Some(p)), cx);
}

/// A subtask's media (its paperclip, its menu's Attach media).
pub(crate) fn media_todo(t: &str, td: &str, cx: &mut App) {
    let p = crundi_shell::project(cx);
    media_open("Subtask media", crate::media::Scope::linked(json!({ "type": "todo", "taskId": t, "todoId": td }), Some(p)), cx);
}

/// The paperclip: its strip opens (or, open, closes).
pub(crate) fn clip_open(t: &str, btn: Box4, wd: f32, cx: &mut App) {
    with(cx, |k| { let same = k.clip.as_ref().is_some_and(|c| c.task == t); k.clip = if same { None } else { Some(Clip { task: t.to_string(), btn, w: wd }) }; });
    refresh(cx);
}

pub(crate) fn clip_close(cx: &mut App) { with(cx, |k| k.clip = None); refresh(cx); }

/// The task attachments' pictures, each loaded once.
pub(crate) fn load_thumbs(cx: &mut App) {
    let items: Vec<Value> = with(cx, |k| k.media_task.values().flatten().filter(|it| s(it, "kind") == "image").cloned().collect());
    for it in items {
        let id = s(&it, "id");
        if with(cx, |k| k.thumbs.contains_key(&id)) { continue; }
        with(cx, |k| k.thumbs.insert(id.clone(), None));
        let path = format!("/api/media/raw/{}", enc(&id));
        let Some(api) = crundi_shell::api(cx) else { return };
        crundi_shell::run(cx, move || api.get_bytes(&path).ok(), move |r, cx| {
            if let Some((200, bytes)) = r {
                if let Some(f) = util::image_format(&bytes) { with(cx, |k| k.thumbs.insert(id, Some(Arc::new(Image::from_bytes(f, bytes))))); refresh(cx); }
            }
        });
    }
}

/// A thumbnail in the attachments strip opened: the lightbox (openMediaLightbox).
pub(crate) fn open_media(id: &str, cx: &mut App) {
    let it = with(cx, |k| { let c = k.clip.take(); c.and_then(|c| k.media_task.get(&c.task).and_then(|v| v.iter().find(|x| s(x, "id") == id).cloned())) });
    refresh(cx);
    if let Some(it) = it { crate::media::lightbox(it, None, cx); }
}

