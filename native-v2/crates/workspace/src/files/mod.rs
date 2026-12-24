//! Files (phase 3.4; the web's loadFiles, renderFilesPanel, openFileMenu
//! and the files* actions; the Slint client's src/workspace/files.rs):
//! browse by absolute paths (the server resolves them; the path bar can go
//! above the project), search the project ("N matches · gitignored files
//! excluded"), open a file in the editor or a picture in the viewer
//! (wins.rs), and the row menu: Open, Open externally / Reveal (when the
//! server runs here), New file, Cut, Copy, Paste, Copy path, Download,
//! Delete (asks first); Upload into the folder on show. New file is also on
//! the list's empty space and the bar's "+".
//!
//! The server's answer (a folder, a search) becomes rows once, when it
//! arrives (`derive`), never while drawing; the list draws only the rows on
//! screen (`uniform_list`: every row is a control's height).

pub mod doc;
pub mod kept;
mod list;
mod menus;
mod search;
mod transfers;

pub use list::{file_mark, fmt_size};
pub use menus::{create_answer, new_file_dir, new_file_name_error, row_menu_items, space_menu_items};
pub use search::search_note;
pub use transfers::download;
use list::empty_line;

use crate::{toast, wins};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::time::Duration;

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn truthy(v: &Value) -> bool { v.as_bool().unwrap_or(!v.is_null()) }
fn err_of(v: &Value, fail: &str) -> String { let e = s(v, "error"); if e.is_empty() { fail.into() } else { e } }

/// A path's last part, whichever way its slashes lean.
pub fn base_name(p: &str) -> String { crundi_core::files::base_name(p).to_string() }

#[derive(Clone)]
struct Clip { op: String, project: String, paths: Vec<String> }

/// One row as drawn and listed.
#[derive(Clone)]
pub struct Row { pub path: String, pub name: String, pub dir: String, pub is_dir: bool, pub up: bool, pub size: String, pub mark: String, pub icon: Option<IconName>, pub tone: Option<&'static str>, pub cut: bool, pub selected: bool }

/// What Files showed of a project left: its folder and what is in it.
pub struct Place { path: String, parent: Option<String>, inside: bool, entries: Vec<Value>, crumbs: Vec<Value>, shell: Option<Value> }

pub struct FilesView {
    pub path: String,
    parent: Option<String>,
    inside: bool,
    entries: Vec<Value>,
    crumbs: Vec<Value>,
    shell: Option<Value>,
    pub state: String,
    error: String,
    q: String,
    results: Option<Value>,
    search_gen: u64,
    selected: String,
    clip: Option<Clip>,
    pub copied: String,
    /// The rows on show, the search's note and the empty line (`derive`).
    rows: Vec<Row>,
    note: String,
    empty: String,
    /// The project's folder (a row's absolute path, dragged into a chat).
    root: String,
    project: String,
    search: Entity<w::InputState>,
    /// The window the search box is in (a load's answer empties it).
    win: AnyWindowHandle,
    list: UniformListScrollHandle,
    /// Where each drawn row's "…" is in the window, recorded as it is laid
    /// out: its menu opens below it (the web's openFileMenu at the button's
    /// right − 4, bottom + 2), and the driver's state shows it so a test
    /// clicks it as a person would.
    more_at: std::rc::Rc<std::cell::RefCell<std::collections::HashMap<String, Bounds<Pixels>>>>,
    /// The list's width (a dragged row's ghost is the row at this width).
    width: Pixels,
    _sub: Subscription,
}

pub struct FilesHandle(pub Entity<FilesView>);
impl Global for FilesHandle {}
pub fn view(cx: &App) -> Option<Entity<FilesView>> { cx.try_global::<FilesHandle>().map(|h| h.0.clone()) }

impl FilesView {
    fn new(window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| w::InputState::new(window, cx).placeholder("Search files & folders…"));
        let _sub = cx.subscribe_in(&search, window, |f, st, ev: &w::InputEvent, _, cx| if let w::InputEvent::Change = ev { let q = st.read(cx).value().to_string(); f.search(&q, cx); });
        FilesView { path: String::new(), parent: None, inside: false, entries: vec![], crumbs: vec![], shell: None, state: "loading".into(), error: String::new(), q: String::new(), results: None, search_gen: 0, selected: String::new(), clip: None, copied: String::new(),
            rows: vec![], note: String::new(), empty: String::new(), root: String::new(), project: crundi_shell::project(cx), search, win: window.window_handle(), list: UniformListScrollHandle::new(), more_at: Default::default(), width: px(320.), _sub }
    }

    fn clip_here(&self, cx: &App) -> bool { self.clip.as_ref().is_some_and(|c| c.project == crundi_shell::project(cx) && !c.paths.is_empty()) }

    /// The rows on show again, after what they come from changed (once per
    /// change; render only lays them out).
    fn derive(&mut self, cx: &mut Context<Self>) {
        (self.rows, self.note, self.empty) = self.rows();
        self.project = crundi_shell::project(cx);
        self.root = crundi_shell::stores(cx).projects.read(cx).path_of(&self.project).trim_end_matches('/').to_string();
        cx.notify();
    }

    /// The project changed (redesign-8-2.md 7.4): the folder of the one left
    /// put away with what was in it, the new one's taken back and drawn at
    /// once; then it is read again (drawn again only as it differs).
    pub fn switched(&mut self, kept: &crundi_shell::keep::Kept<Place>, cx: &mut Context<Self>) {
        let left = std::mem::take(&mut self.project);
        if self.state == "ok" && !left.is_empty() {
            kept.put(&left, Place { path: self.path.clone(), parent: self.parent.take(), inside: self.inside, entries: std::mem::take(&mut self.entries), crumbs: std::mem::take(&mut self.crumbs), shell: self.shell.take() });
        }
        self.clear(cx);
        if let Some(p) = kept.take(&crundi_shell::project(cx)) {
            (self.path, self.parent, self.inside, self.entries, self.crumbs, self.shell) = (p.path, p.parent, p.inside, p.entries, p.crumbs, p.shell);
            self.state = "ok".into();
            self.derive(cx);
        }
        self.load(None, cx);
    }

    pub fn clear(&mut self, cx: &mut Context<Self>) {
        self.path.clear(); self.parent = None; self.inside = false; self.entries.clear(); self.crumbs.clear(); self.state = "loading".into(); self.q.clear(); self.results = None; self.selected.clear();
        self.derive(cx);
    }

    /// GET /api/files/list (dir: an absolute path; none: the one on show, or
    /// the project). A folder that went falls back, with a toast.
    pub fn load(&mut self, dir: Option<String>, cx: &mut Context<Self>) {
        let project = crundi_shell::project(cx);
        if project.is_empty() { return self.derive(cx); }
        let target = dir.unwrap_or_else(|| self.path.clone());
        let path = format!("/api/files/list?project={}&dir={}", crate::enc(&project), crate::enc(&target));
        let me = cx.entity().downgrade();
        crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
            if crundi_shell::project(cx) != project { return; }
            let mut fell = None;
            let mut cleared = false;
            let _ = me.update(cx, |f, cx| {
                match r {
                    Ok(v) if v.get("ok").is_some_and(truthy) => {
                        if v.get("fellBack").is_some_and(truthy) { fell = Some(s(&v, "path")); }
                        f.path = s(&v, "path");
                        f.parent = v.get("parent").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from);
                        f.inside = v.get("inside").is_some_and(truthy);
                        f.entries = v.get("entries").and_then(|e| e.as_array()).cloned().unwrap_or_default();
                        f.crumbs = v.get("crumbs").and_then(|e| e.as_array()).cloned().unwrap_or_default();
                        f.shell = v.get("localShell").filter(|x| x.is_object()).cloned();
                        f.state = "ok".into();
                        f.q.clear();
                        f.results = None;
                        cleared = true;
                    }
                    Ok(v) => { f.state = "error".into(); f.error = err_of(&v, "Failed"); }
                    Err(e) => { f.state = "error".into(); f.error = format!("Error: {e}"); }
                }
                f.derive(cx);
            });
            // A load empties the search box too (the web's filesSearchQuery = '').
            if cleared { if let Some(f) = me.upgrade() {
                let (st, win) = { let f = f.read(cx); (f.search.clone(), f.win) };
                if !st.read(cx).value().is_empty() { let _ = win.update(cx, |_, window, cx| st.update(cx, |st, cx| st.set_value("", window, cx))); }
            } }
            if let Some(p) = fell { let b = base_name(&p); toast(cx, format!("That folder no longer exists. Showing {} instead.", if b.is_empty() { p } else { b }), w::Toast::Info); }
        });
    }

    pub fn up(&mut self, cx: &mut Context<Self>) { if let Some(p) = self.parent.clone() { self.load(Some(p), cx); } }

    fn is_dir(&self, path: &str) -> bool {
        if self.parent.as_deref() == Some(path) { return true; }
        let list = self.results.as_ref().and_then(|r| r.get("entries")).and_then(|e| e.as_array()).cloned().unwrap_or_default();
        self.entries.iter().chain(list.iter()).any(|e| s(e, "path") == path && s(e, "type") == "dir")
    }

    /// Double click: a folder opens here, a file in a window.
    pub fn open(&mut self, path: &str, cx: &mut Context<Self>) {
        if self.is_dir(path) { return self.load(Some(path.to_string()), cx); }
        wins::open_file(&crundi_shell::project(cx), path, cx);
    }

    pub fn props(&self, cx: &App) -> Value {
        let (rows, note, empty) = (&self.rows, &self.note, &self.empty);
        json!({
            "state": if crundi_shell::project(cx).is_empty() { "none".to_string() } else { self.state.clone() },
            "path": self.path, "inside": self.inside, "parent": self.parent, "searching": self.results.is_some(), "query": self.search.read(cx).value().to_string(), "selected": self.selected,
            "note": note, "empty": empty,
            "clip": self.clip.as_ref().map(|c| json!({ "op": c.op, "paths": c.paths })),
            "rows": rows.iter().map(|r| json!({ "name": r.name, "dir": r.dir, "path": r.path, "isDir": r.is_dir, "size": r.size, "mark": r.mark, "cut": r.cut, "selected": r.selected,
                "more": self.more_at.borrow().get(&r.path).map(|b| [f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height)]) })).collect::<Vec<_>>(),
            "crumbs": self.crumbs.iter().map(|c| s(c, "name")).collect::<Vec<_>>(),
        })
    }

}

/// A path in a chat's reply (openPathFromChat): inside a project, its
/// editor; anything else is resolved by the server first. A trailing
/// :line or :line:col is dropped.
pub fn open_path(project: &str, raw: &str, cx: &mut App) {
    let mut p = raw.trim().trim_start_matches("./").to_string();
    for _ in 0..2 { if let Some(i) = p.rfind(':') { if i > 0 && i + 1 < p.len() && p[i + 1..].chars().all(|c| c.is_ascii_digit()) { p.truncate(i); } } }
    if p.is_empty() { return; }
    if p.starts_with('/') {
        let owner = crundi_shell::stores(cx).projects.read(cx).paths().into_iter()
            .filter(|(_, r)| { let r = r.trim_end_matches('/'); !r.is_empty() && (p == r || p.starts_with(&format!("{r}/"))) })
            .max_by_key(|(_, r)| r.len());
        // As the web's openPathFromChat: the file by its path in the project.
        if let Some((alias, r)) = owner { let r = r.trim_end_matches('/'); let rel = p.get(r.len() + 1..).unwrap_or_default().to_string(); return wins::open_file(&alias, &rel, cx); }
    }
    let proj = if project.is_empty() { crundi_shell::project(cx) } else { project.to_string() };
    let path = format!("/api/files/resolve?project={}&path={}", crate::enc(&proj), crate::enc(&p));
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| match r {
        Ok(d) if d.get("ok").is_some_and(truthy) => {
            if d.get("dir").is_some_and(truthy) { return toast(cx, format!("That is a folder: {p}"), w::Toast::Info); }
            wins::open_file(&proj, &s(&d, "file"), cx);
        }
        Ok(_) => toast(cx, format!("File not found: {p}"), w::Toast::Error),
        Err(_) => wins::open_file(&proj, &p, cx),
    });
}

impl Render for FilesView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("files");
        let root = div().id("files-view").flex().flex_col().size_full().bg(T::bg());
        // Before the first answer (and with no project): nothing yet, as the web's.
        if self.project.is_empty() || self.state == "loading" { return root; }
        if self.state == "error" { return root.child(empty_line(self.error.clone())); }
        let (note, empty) = (self.note.clone(), self.empty.clone());
        // The path bar (.files-crumbs): each folder a link; a Files row dropped on one moves or copies there.
        let mut crumbs = div().flex().flex_1().min_w_0().items_center().gap(T::SP_4).overflow_hidden().text_size(T::TEXT_12);
        if self.crumbs.is_empty() { crumbs = crumbs.child(div().text_color(T::text_muted()).child("—")); }
        for (i, c) in self.crumbs.clone().iter().enumerate() {
            if i > 0 { crumbs = crumbs.child(div().text_color(T::text_muted()).opacity(T::WS_CRUMB_SEP_O).child("/")); }
            let (p, p2, name) = (s(c, "path"), s(c, "path"), s(c, "name"));
            let n2 = name.clone();
            crumbs = crumbs.child(w::link(("crumb", i), name)
                .drag_over::<w::RefDrag>(|s, _, _, _| s.border_2().border_dashed().border_color(T::accent()).bg(T::accent_dim()))
                .on_drop(cx.listener(move |f, d: &w::RefDrag, window, cx| { cx.stop_propagation(); let at = window.mouse_position(); f.drop_on_folder(&d.value, &p2, &n2, at, cx); }))
                .on_click(cx.listener(move |f, _, _, cx| f.load(Some(p.clone()), cx))));
        }
        let clip = self.clip.clone().filter(|c| self.inside && c.project == self.project && !c.paths.is_empty());
        let paste_tip = clip.as_ref().map(|c| format!("Paste {} into this folder ({})", if c.paths.len() == 1 { base_name(&c.paths[0]) } else { format!("{} items", c.paths.len()) }, if c.op == "cut" { "move" } else { "copy" })).unwrap_or_default();
        let bar = div().flex().flex_none().items_center().gap(T::SP_8).pl(T::SP_12).pr(T::SP_8).py(T::SP_6).child(crumbs)
            .child(div().flex().flex_none().gap(T::SP_4)
                .when(clip.is_some(), |d| d.child(w::icon_button("files-paste", IconName::Clipboard, paste_tip).on_click(cx.listener(|f, _, _, cx| f.paste_here(cx)))))
                .when(self.parent.is_some(), |d| d.child(w::icon_button("files-up", IconName::ArrowUp, "Up to parent folder").on_click(cx.listener(|f, _, _, cx| f.up(cx)))))
                .when(self.inside, |d| d.child(w::icon_button("files-new", IconName::Plus, "New file").on_click(cx.listener(|f, _, window, cx| { let d = f.path.clone(); f.new_file(d, window, cx) }))))
                .when(self.inside, |d| d.child(w::icon_button("files-upload", IconName::Upload, "Upload to this folder").on_click(cx.listener(|f, _, _, cx| f.upload(cx))))));
        // The search (#files-search), inside the project only; Esc empties it.
        let search = self.inside.then(|| div().id("files-search").flex_none().border_b_1().border_color(T::border_subtle())
            .on_key_down(cx.listener(|f, e: &KeyDownEvent, window, cx| if e.keystroke.key == "escape" { f.search_escape(window, cx); cx.stop_propagation(); }))
            .child(w::input(&self.search).appearance(false).font_family(T::MONO)));
        let mut list = div().flex().flex_col().flex_1().min_h_0()
            .on_mouse_down(MouseButton::Right, cx.listener(|f, e: &MouseDownEvent, _, cx| f.space_menu(e.position, cx)));
        if !note.is_empty() { list = list.child(div().flex_none().px(T::SP_12).py(T::SP_6).border_b_1().border_color(T::border_subtle()).text_size(T::TEXT_11).text_color(T::text_muted()).child(note)); }
        if self.rows.is_empty() { if !empty.is_empty() { list = list.child(empty_line(empty)); } }
        else {
            let me = cx.entity();
            let measure = canvas(move |b, _, cx| {
                let wd = b.size.width;
                if (me.read(cx).width - wd).abs() > px(0.5) { let me = me.clone(); cx.defer(move |cx| me.update(cx, |f, _| f.width = wd)); }
            }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
            let ul = uniform_list("files-list", self.rows.len(), cx.processor(|f, range: std::ops::Range<usize>, _, cx| {
                range.filter_map(|i| f.rows.get(i).cloned().map(|r| (i, r))).map(|(i, r)| f.line(&r, i, cx)).collect::<Vec<_>>()
            })).track_scroll(&self.list).size_full();
            // While a row is dragged near its edges, the list scrolls.
            list = list.child(w::edge_scroll::<w::RefDrag>(div().id("files-results"), w::Scroller::Uniform(self.list.clone()), false, true, cx.entity_id())
                .relative().w_full().flex_1().min_h_0().child(measure).child(ul));
        }
        root.child(div().flex_none().border_b_1().border_color(T::border_subtle()).when_some(search, |d, x| d.child(x)).child(bar))
            .child(list)
    }
}

pub fn ensure(window: &mut Window, cx: &mut App) -> Entity<FilesView> {
    if let Some(v) = view(cx) { return v; }
    let v = cx.new(|cx| FilesView::new(window, cx));
    cx.set_global(FilesHandle(v.clone()));
    v.update(cx, |f, cx| f.load(None, cx));
    v
}

/// The driver's actions ("workspace:files-<op>").
pub fn act(op: &str, a: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let s = |i: usize| a.get(i).cloned().unwrap_or_default();
    let f = ensure(window, cx);
    f.update(cx, |f, cx| match op {
        "nav" => f.load(Some(s(0)), cx),
        "up" => f.up(cx),
        "refresh" => f.load(None, cx),
        "search" => f.type_search(&s(0), window, cx),
        "open" => f.open(&s(0), cx),
        "menu" => f.menu(&s(0), point(px(0.), px(0.)), cx),
        "paste" => f.paste_here(cx),
        "upload" => f.upload(cx),
        "download" => download(&s(0), cx),
        "source" => wins::open_source(&crundi_shell::project(cx), &s(0), cx),
        // A row dropped on a folder (from, to, the folder's name): the Move / Copy menu.
        "drop-on" => f.drop_on_folder(&s(0), &s(1), &s(2), point(px(200.), px(200.)), cx),
        "escape" => { f.search_escape(window, cx); }
        _ => {}
    });
    Some(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::{base_name, create_answer, file_mark, fmt_size, new_file_dir, new_file_name_error, row_menu_items, search_note, space_menu_items};
    use crundi_core::api::ApiError;
    use serde_json::json;

    #[test]
    fn new_file_names() {
        assert_eq!(new_file_name_error("notes.md"), None);
        assert_eq!(new_file_name_error(".env"), None);
        assert_eq!(new_file_name_error(""), Some("Enter a name"));
        assert!(new_file_name_error("a/b").is_some());
        assert!(new_file_name_error("a\\b").is_some());
        assert!(new_file_name_error("..").is_some());
        assert!(new_file_name_error(".").is_some());
    }

    #[test]
    fn new_file_on_every_menu() {
        let has = |v: &Vec<crundi_widgets::MenuEntry>| v.iter().position(|e| e.id == "new-file" && e.label.as_ref() == "New file");
        // A file, a folder (with and without a clip and the shell), and empty space.
        for (dir, fm, clip) in [(false, None, None), (true, None, None), (false, Some("Files"), Some(2)), (true, Some("Files"), Some(1))] {
            let items = row_menu_items(dir, "x", fm, clip, true);
            let i = has(&items).expect("New file on a row");
            assert!(i <= 2 && items[i].sep, "near the top, after a separator");
        }
        assert_eq!(has(&space_menu_items(None)), Some(0));
        assert_eq!(has(&space_menu_items(Some(3))), Some(0));
    }

    #[test]
    fn new_file_folder_and_answer() {
        assert_eq!(new_file_dir("/p/sub", true, "/p", false), "/p/sub");
        assert_eq!(new_file_dir("/p/a.txt", false, "/p", false), "/p");
        assert_eq!(new_file_dir("/p/deep/a.txt", false, "/p", true), "/p/deep");
        assert_eq!(create_answer(Ok(json!({"ok": true, "path": "/p/n.md"}))), Ok("/p/n.md".into()));
        assert_eq!(create_answer(Err(ApiError::Status(409, "\u{201c}n.md\u{201d} already exists".into()))), Err("New file failed: \u{201c}n.md\u{201d} already exists".into()));
        assert_eq!(create_answer(Err(ApiError::Status(404, "Not found".into()))), Err("New file is not supported by this server".into()));
        assert_eq!(create_answer(Err(ApiError::Status(404, "Folder not found".into()))), Err("New file failed: Folder not found".into()));
    }

    #[test]
    fn marks_and_sizes() {
        assert_eq!(file_mark("app.js").0, "JS");
        assert_eq!(file_mark("README.md").0, "M↓");
        assert!(file_mark("x.unknown").1.is_some());
        assert_eq!(fmt_size(0.0), "");
        assert_eq!(fmt_size(1.0), "1 B");
        assert_eq!(fmt_size(2048.0), "2.0 KB");
        assert_eq!(base_name("/a/b/c.txt"), "c.txt");
        assert_eq!(base_name("C:\\x\\y.md"), "y.md");
    }

    #[test]
    fn notes() {
        assert_eq!(search_note(3, false, true), ("3 matches · gitignored files excluded".into(), String::new()));
        assert_eq!(search_note(1, true, false), ("1+ match".into(), String::new()));
        assert_eq!(search_note(0, false, true), (String::new(), "No matches (gitignored files are excluded)".into()));
    }
}
