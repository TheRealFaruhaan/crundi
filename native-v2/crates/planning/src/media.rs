//! What Planning opens of Media: the Kanban's and the Mindmap's media, a
//! card's, a subtask's and an idea's, in Workspace's one media dialog
//! (crundi_workspace::media::dialog), and one attachment in the one viewer.

use crundi_workspace::media::{self, dialog};
use gpui::*;
use serde_json::{json, Value};
use std::rc::Rc;

/// What the dialog shows (the web's state object).
#[derive(Clone, Default)]
pub struct Scope {
    /// "all", or what the things are linked to at first: "kanban", "mindmap", "unlinked".
    pub kind: String,
    /// "project" or "all".
    pub scope: String,
    /// A card, a subtask or an idea: its media alone.
    pub link: Option<Value>,
    /// Uploads are linked to this (uploadLink) and go to this project (uploadProject).
    pub upload_link: Option<Value>,
    pub upload_project: Option<String>,
}

impl Scope {
    pub fn kind(kind: &str) -> Self { Scope { kind: kind.into(), scope: "project".into(), ..Default::default() } }
    /// One target's media (a task, a subtask, an idea), uploads linked to it.
    pub fn linked(link: Value, project: Option<String>) -> Self {
        Scope { kind: "all".into(), scope: "project".into(), link: Some(link.clone()), upload_link: Some(link), upload_project: project }
    }

    fn about(self, project: String) -> dialog::About {
        dialog::About { project, all: self.scope == "all", link: self.kind, target: self.link, upload_link: self.upload_link, upload_project: self.upload_project }
    }
}

/// What to show again when it closes (the idea it was opened from).
pub type Back = Rc<dyn Fn(&mut Window, &mut App)>;

/// The dialog. `after` runs after an upload or a delete (the board's strips
/// again), `back` when it closes.
/// `project`: the one of the board or the map it is opened from.
pub fn open(project: &str, title: &str, st: Scope, after: Option<Rc<dyn Fn(&mut App)>>, back: Option<Back>, cx: &mut App) {
    dialog::open(title, st.about(project.to_string()), after, back, cx);
}

/// One attachment on its own (a card's strip), in the viewer.
pub fn lightbox(it: Value, back: Option<Back>, cx: &mut App) { media::look(&it, back, cx); }

/// The dialog is open (the driver's state).
pub fn props(cx: &App) -> Value { dialog::props(cx) }

/// A card flashed on its board, or an idea opened on its map (Media's "Go to
/// the card"). None: the screen has not loaded yet; false: it is not there.
fn show(id: &str, idea: bool, window: &mut Window, cx: &mut App) -> Option<bool> {
    if !idea { return crate::kanban::show_card(id, false, 0, window, cx); }
    let there = crate::mindmap::has_node(id, cx)?;
    if there { crate::mindmap::flash_node(id, true, window, cx); }
    Some(there)
}

/// The driver's actions on the open dialog; and "media-show", by which the one
/// Media asks for a card or an idea (Workspace is under Planning and cannot call it).
pub fn test_ui(name: &str, a: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    if name == "media-show" { return Some(json!({ "ok": show(a.get(1)?, a.first()? == "idea", window, cx) })); }
    let op = name.strip_prefix("media-modal-")?;
    let arg = a.first().cloned().unwrap_or_default();
    let Some(m) = dialog::view(cx) else { return Some(json!({ "ok": false, "error": "no media modal" })) };
    if op == "close" { crundi_widgets::close_dialog(window, cx); return Some(json!({ "ok": true })); }
    m.update(cx, |m, cx| {
        match op {
            "upload" => m.upload(cx),
            "search" => m.set_search(&arg, window, cx),
            "kind" => m.set_kind(&arg, cx),
            "scope" => m.set_scope(&arg, cx),
            "view" => m.open(&arg, cx),
            "copy" => m.copy(&arg, cx),
            "delete" => m.delete(&arg, window, cx),
            "jump" => m.jump(&arg, window, cx),
            "lb-close" => m.close_lightbox(cx),
            _ => return None,
        }
        Some(json!({ "ok": true }))
    })
}

#[cfg(test)]
mod tests {
    use super::Scope;
    use serde_json::json;

    #[test]
    fn what_the_dialog_is_about() {
        let k = Scope::kind("kanban").about("demo".into());
        assert_eq!((k.project.as_str(), k.link.as_str(), k.all, k.target.is_none()), ("demo", "kanban", false, true));
        let t = json!({ "type": "todo", "taskId": "t1", "todoId": "d2" });
        let a = Scope::linked(t.clone(), Some("demo".into())).about("demo".into());
        assert_eq!((a.target, a.upload_link, a.upload_project), (Some(t.clone()), Some(t), Some("demo".into())));
    }
}
