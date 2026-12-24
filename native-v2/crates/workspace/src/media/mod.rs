//! Media (phase 3.5; the web's renderMediaBrowser and the media* actions,
//! the Slint client's src/workspace/media.rs): Upload, the search, All /
//! Kanban / Mindmap / Unlinked, This project / All projects; the cards
//! (the kind's badge, the thumbnail or kind and extension, the name, the
//! project and the link to the source, View or Get, Copy path, Jump to
//! source, Delete); a card drags onto a chat or terminal (its path). The
//! lightbox is a dark layer over the whole window (the web's
//! #media-lightbox): the name, Download and Close, the picture, or the PDF,
//! video or audio playing (frames.rs: the Desktop area's browser).
//!
//! The cards on show are filtered once per change (a load, a key in the
//! search), never while drawing; the grid draws only the rows of cards on
//! screen (`uniform_list` of rows, as many cards a row as its width holds).

mod bar;
mod grid;
mod lightbox;
mod store;
mod upload;

pub use grid::{card_width, cols_for};
pub use lightbox::{init, Lightbox};
pub use store::{link_word, list_url, matches};

use crate::toast;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{collections::HashMap, sync::Arc};

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn truthy(v: &Value) -> bool { v.as_bool().unwrap_or(!v.is_null()) }

pub struct MediaView {
    pub kind: String,
    pub scope: String,
    pub items: Vec<Value>,
    pub state: String,
    err: String,
    thumbs: HashMap<String, Option<Arc<Image>>>,
    pub lb: Option<Value>,
    lightbox: Entity<Lightbox>,
    search: Entity<w::InputState>,
    q: String,
    /// The cards on show (the search applied), and how many fit a row.
    shown: Vec<Value>,
    cols: usize,
    /// The grid's width (cards share it: minmax(150px, 1fr)).
    width: f32,
    project: String,
    grid: UniformListScrollHandle,
    /// Each card's place on screen as last painted (by id), for the test driver.
    card_at: std::rc::Rc<std::cell::RefCell<HashMap<String, Bounds<Pixels>>>>,
    _sub: Subscription,
}

pub struct MediaHandle(pub Entity<MediaView>);
impl Global for MediaHandle {}
pub fn view(cx: &App) -> Option<Entity<MediaView>> { cx.try_global::<MediaHandle>().map(|h| h.0.clone()) }

impl MediaView {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| w::InputState::new(window, cx).placeholder("Search media…"));
        let _sub = cx.subscribe_in(&search, window, |m, st, ev: &w::InputEvent, _, cx| if let w::InputEvent::Change = ev { let q = st.read(cx).value().to_string(); if q != m.q { m.q = q; m.derive(cx); } });
        let lightbox = lightbox::lightbox(cx).expect("media::init first");
        MediaView { kind: "all".into(), scope: "project".into(), items: vec![], state: "loading".into(), err: String::new(), thumbs: HashMap::new(), lb: None, lightbox, search, q: String::new(), shown: vec![], cols: 1, width: 0., project: crundi_shell::project(cx), grid: UniformListScrollHandle::new(), card_at: Default::default(), _sub }
    }

    /// The cards on show again (once per change).
    fn derive(&mut self, cx: &mut Context<Self>) {
        self.shown = self.shown();
        self.project = crundi_shell::project(cx);
        cx.notify();
    }

    pub fn set_search(&mut self, q: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.q = q.to_string();
        self.search.update(cx, |st, cx| st.set_value(q.to_string(), window, cx));
        self.derive(cx);
    }

    pub fn set_kind(&mut self, k: &str, cx: &mut Context<Self>) { self.kind = k.into(); self.load(cx); }
    pub fn set_scope(&mut self, k: &str, cx: &mut Context<Self>) { self.scope = k.into(); self.load(cx); }

    fn item(&self, id: &str) -> Option<Value> { self.items.iter().find(|i| s(i, "id") == id).cloned() }

    /// View: a picture, PDF, video or audio in the lightbox (openMediaLightbox); anything else downloads.
    pub fn open(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(it) = self.item(id) else { return };
        if s(&it, "kind") == "other" { return self.get(id, cx); }
        if s(&it, "kind") == "image" && !self.thumbs.contains_key(id) { self.thumbs_wanted(cx); }
        let img = self.thumbs.get(id).cloned().flatten();
        let url = crundi_shell::api(cx).map(|a| format!("{}/api/media/raw/{}?token={}", a.base().trim_end_matches('/'), crate::enc(id), crate::enc(&a.access()))).unwrap_or_default();
        self.lb = Some(it.clone());
        let me = cx.entity().downgrade();
        self.lightbox.update(cx, |l, cx| { l.show(it, img, url, me); cx.notify(); });
        cx.notify();
    }

    /// The lightbox closed (Close, or a press on the dark around it).
    pub fn close_lightbox(&mut self, cx: &mut Context<Self>) {
        self.lb = None;
        self.lightbox.update(cx, |l, cx| { l.hide(); cx.notify(); });
        cx.notify();
    }

    /// Get / Download: where to save, then the file.
    pub fn get(&mut self, id: &str, cx: &mut Context<Self>) {
        let name = self.item(id).map(|i| s(&i, "originalName")).filter(|n| !n.is_empty()).unwrap_or_else(|| "download".into());
        crate::save_url(format!("/api/media/raw/{}?download=1", crate::enc(id)), name, cx);
    }

    pub fn copy(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(p) = self.item(id).map(|i| s(&i, "path")).filter(|p| !p.is_empty()) else { return };
        cx.write_to_clipboard(ClipboardItem::new_string(p.clone()));
        crate::note_copy(cx, p);
        toast(cx, "Path copied".into(), w::Toast::Info);
    }

    /// Jump to source: its project, then the Kanban or the Mind map.
    pub fn jump(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(it) = self.item(id) else { return };
        if it.get("link").is_none_or(|l| l.is_null()) { return; }
        if s(&it, "linkStatus") == "deleted" { return toast(cx, "The original was deleted".into(), w::Toast::Error); }
        let _ = window;
        if self.lb.is_some() { self.close_lightbox(cx); }
        let p = s(&it, "project");
        let stores = crundi_shell::stores(cx);
        if !p.is_empty() && p != crundi_shell::project(cx) {
            if !stores.projects.read(cx).paths().iter().any(|(a, _)| *a == p) { return toast(cx, "Source project not available".into(), w::Toast::Error); }
            stores.projects.update(cx, |x, cx| x.pick(&p, cx));
        }
        let node = it.get("link").map(|l| s(l, "type") == "node").unwrap_or(false);
        stores.nav.update(cx, |n, cx| n.show_tab(if node { "mindmap" } else { "kanban" }, cx));
    }

    /// Delete asks first.
    pub fn delete(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let id = id.to_string();
        let me = cx.entity().downgrade();
        let c = w::Confirm { title: "Delete media".into(), message: "Delete this media file? This permanently removes it and cannot be undone.".into(), ok: "Delete".into(), danger: true };
        w::confirm(window, cx, c, move |_, cx| {
            let body = json!({ "id": id });
            let me = me.clone();
            crundi_shell::call(cx, move |api| api.post("/api/media/delete", &body), move |r, cx| {
                match r {
                    Ok(v) if v.get("ok").is_some_and(truthy) => toast(cx, "Deleted".into(), w::Toast::Success),
                    Ok(v) => { let e = s(&v, "error"); toast(cx, if e.is_empty() { "Delete failed".into() } else { e }, w::Toast::Error) }
                    Err(e) => toast(cx, format!("Error: {e}"), w::Toast::Error),
                }
                let _ = me.update(cx, |m, cx| m.load(cx));
            });
        });
    }

    pub fn props(&self) -> Value {
        json!({
            "state": self.state, "error": self.err, "kind": self.kind, "scope": self.scope, "q": self.q,
            "cards": self.shown.iter().map(|c| { let id = s(c, "id"); let bx = self.card_at.borrow().get(&id).map(|b| [f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height)]);
                json!({ "id": id, "name": s(c, "originalName"), "kind": s(c, "kind"), "box": bx,
                "thumb": self.thumbs.get(&id).is_some_and(|t| t.is_some()), "link": if c.get("link").is_none_or(|l| l.is_null()) { "none" } else if s(c, "linkStatus") == "deleted" { "deleted" } else { "ok" } }) }).collect::<Vec<_>>(),
            "lightbox": self.lb.as_ref().map(|i| s(i, "originalName")),
        })
    }
}

impl Render for MediaView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("media");
        div().flex().flex_col().size_full().bg(T::bg()).child(self.bar(cx)).child(self.body(cx))
    }
}

pub fn ensure(window: &mut Window, cx: &mut App) -> Entity<MediaView> {
    if let Some(v) = view(cx) { return v; }
    let v = cx.new(|cx| MediaView::new(window, cx));
    cx.set_global(MediaHandle(v.clone()));
    v.update(cx, |m, cx| m.load(cx));
    v
}

#[cfg(test)]
mod tests {
    use super::{cols_for, link_word, list_url, matches};
    use serde_json::json;

    #[test]
    fn urls_and_filters() {
        assert_eq!(list_url("project", "all", "demo"), "/api/media/list?project=demo&includeGeneral=1");
        assert_eq!(list_url("all", "kanban", "demo"), "/api/media/list?kind=kanban");
        let it = json!({ "originalName": "logo.png", "ext": ".png", "kind": "image", "link": { "type": "node" } });
        assert!(matches(&it, "LOGO") && !matches(&it, "zip"));
        assert_eq!(link_word(&it), "Idea");
        assert_eq!(cols_for(100.), 1);
        assert_eq!(cols_for(12. + 150. + 12. + 150. + 12.), 2);
    }
}

#[cfg(test)]
#[path = "tests.rs"]
mod server_tests;
