//! A card's and a subtask's attachments: the media modal, the strip, its
//! pictures.

use super::{board::Box4, load_store, refresh, with, Clip, Here, KStore};
use crate::util::{self, enc, s};
use gpui::*;
use serde_json::{json, Value};
use std::sync::Arc;

fn media_open(st_: &Entity<KStore>, title: &str, st: crate::media::Scope, cx: &mut App) {
    if with(st_, cx, |k| k.clip.take().is_some()) { refresh(st_, cx); }
    let board = st_.clone();
    // An upload or a delete there shows on the board's strips (loadKanban).
    let p = st_.read(cx).project.clone();
    crate::media::open(&p, title, st, Some(std::rc::Rc::new(move |cx: &mut App| load_store(&board, cx))), None, cx);
}

/// The toolbar's Media: the project's Kanban media.
pub(crate) fn media_kind(st: &Entity<KStore>, cx: &mut App) { media_open(st, "Media \u{00b7} Kanban", crate::media::Scope::kind("kanban"), cx); }

/// A task's media (the attachments' "+", Attach a file): uploads linked to it.
pub(crate) fn media_task(st: &Entity<KStore>, t: &str, cx: &mut App) {
    let p = st.read(cx).project.clone();
    media_open(st, "Task media", crate::media::Scope::linked(json!({ "type": "task", "taskId": t }), Some(p)), cx);
}

/// A subtask's media (its paperclip, its menu's Attach media).
pub(crate) fn media_todo(st: &Entity<KStore>, t: &str, td: &str, cx: &mut App) {
    let p = st.read(cx).project.clone();
    media_open(st, "Subtask media", crate::media::Scope::linked(json!({ "type": "todo", "taskId": t, "todoId": td }), Some(p)), cx);
}

/// The paperclip: its attachments open (or, open, close).
pub(crate) fn clip_open(h: &Here, t: &str, btn: Box4, cx: &mut App) {
    let host = h.drag.entity_id();
    with(&h.st, cx, |k| { let same = k.clip.as_ref().is_some_and(|c| c.task == t && c.host == host); k.clip = if same { None } else { Some(Clip { task: t.to_string(), btn, host }) }; });
    refresh(&h.st, cx);
}

pub(crate) fn clip_close(st: &Entity<KStore>, cx: &mut App) { if with(st, cx, |k| k.clip.take().is_some()) { refresh(st, cx); } }

/// A drawing (`util::image_format` knows the painted kinds by their first bytes).
fn is_svg(b: &[u8]) -> bool {
    let head = String::from_utf8_lossy(&b[..b.len().min(1024)]);
    let t = head.trim_start_matches('\u{feff}').trim_start();
    t.starts_with("<svg") || ((t.starts_with("<?xml") || t.starts_with("<!--") || t.starts_with("<!DOCTYPE svg")) && t.contains("<svg"))
}

/// The task attachments' pictures, each loaded once.
pub(crate) fn load_thumbs(st: &Entity<KStore>, cx: &mut App) {
    let items: Vec<Value> = with(st, cx, |k| k.media_task.values().flatten().filter(|it| s(it, "kind") == "image").cloned().collect());
    for it in items {
        let id = s(&it, "id");
        if with(st, cx, |k| k.thumbs.contains_key(&id)) { continue; }
        let Some(api) = crundi_shell::api(cx) else { return };
        with(st, cx, |k| k.thumbs.insert(id.clone(), None));
        let path = format!("/api/media/raw/{}", enc(&id));
        let st = st.clone();
        crundi_shell::run(cx, move || api.get_bytes(&path).ok(), move |r, cx| {
            if let Some((200, bytes)) = r {
                if let Some(f) = util::image_format(&bytes).or_else(|| is_svg(&bytes).then_some(ImageFormat::Svg)) {
                    // (Only the attachments' popover draws them: nothing else is told.)
                    st.update(cx, |k, cx| { k.thumbs.insert(id, Some(Arc::new(Image::from_bytes(f, bytes)))); if k.clip.is_some() { cx.notify(); } });
                }
            }
        });
    }
}

/// An attachment pressed: the viewer (openMediaLightbox).
pub(crate) fn open_media(st: &Entity<KStore>, id: &str, cx: &mut App) {
    let it = with(st, cx, |k| { let c = k.clip.take(); c.and_then(|c| k.media_task.get(&c.task).and_then(|v| v.iter().find(|x| s(x, "id") == id).cloned())) });
    refresh(st, cx);
    if let Some(it) = it { crate::media::lightbox(it, None, cx); }
}
