//! Files (docs/build/redesign-8-4a.md section 12; the web's Files tab, app/vendor/crundi-files.js): the project's folder as
//! a tree or a list, its files open beside it in tabs. From 900 of its own width the two stand side by side; under it, and
//! in a workbench panel, one at a time.
//!
//! What it knows is in `FilesStore` (store.rs; what goes up and comes down transfers.rs), and every open file in the
//! windows' layer (wins.rs), wherever it is shown. What is drawn is cut so that each act draws its own part: the bar
//! (bar.rs), the rows (list.rs), the bands under them (foot.rs), the tabs (tabs.rs), an open file (doc_view.rs), its tools
//! (tools.rs). The menus and what they ask are menus.rs, the way to Git git_link.rs.
//!
//! Nothing here is on a clock: a folder is read when it is shown, by Refresh, and after an act that changed it.

mod bar;
pub mod doc;
pub(crate) mod doc_view;
mod foot;
pub(crate) mod git_link;
pub mod kept;
mod list;
mod menus;
mod prefs;
pub(crate) mod sizes;
pub(crate) mod store;
mod tabs;
pub(crate) mod tools;
mod transfers;

pub use store::Place;
pub use transfers::download;

use crate::{toast, wins};
use crundi_core::files as rules;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::time::Duration;
use store::{FilesStore, Part, Row};

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn truthy(v: &Value) -> bool { v.as_bool().unwrap_or(!v.is_null()) }
fn err_of(v: &Value, fail: &str) -> String { let e = s(v, "error"); if e.is_empty() { fail.into() } else { e } }

/// A path's last part, whichever way its slashes lean.
pub fn base_name(p: &str) -> String { rules::base_name(p).to_string() }

/// The folder of a file as it is said beside its name: from the project's, whose own name stands for itself.
pub(crate) fn folder_of(project: &str, file: &str, cx: &App) -> String { rules::said_folder(&wins::root_of(project, cx), rules::parent_of(file)) }

pub struct FilesView {
    pub store: Entity<FilesStore>,
    bar: Entity<bar::Bar>,
    list: Entity<list::ListView>,
    foot: Entity<foot::Foot>,
    tabs: Entity<tabs::Tabs>,
    /// What its own drawing depends on: a project is open, wide, the file's side, the tab on show.
    was: (bool, bool, bool, Option<u32>),
    _subs: Vec<Subscription>,
}

pub struct FilesHandle(pub Entity<FilesView>);
impl Global for FilesHandle {}
pub fn view(cx: &App) -> Option<Entity<FilesView>> { cx.try_global::<FilesHandle>().map(|h| h.0.clone()) }

/// The panels' views, each of its own project (one Files panel a project).
#[derive(Default)]
struct Panels(Vec<WeakEntity<FilesView>>);
impl Global for Panels {}
/// A panel of Files of `project`: a view and a store of its own, read now; it goes with its pane.
pub fn panel(project: &str, window: &mut Window, cx: &mut App) -> Entity<FilesView> {
    let v = cx.new(|cx| FilesView::new(Some(project.to_string()), window, cx));
    let p = cx.default_global::<Panels>();
    p.0.retain(|w| w.upgrade().is_some());
    p.0.push(v.downgrade());
    v.update(cx, |f, cx| f.load(None, cx));
    v
}
/// The panel of `project` that is there.
pub fn panel_of(project: &str, cx: &App) -> Option<Entity<FilesView>> {
    cx.try_global::<Panels>()?.0.iter().filter_map(|w| w.upgrade()).find(|v| v.read(cx).store.read(cx).project == project)
}
/// The view on show in the main window: the open project's panel on the
/// Workbench, else the tab's (the driver, Esc, a file saved).
pub fn on_screen(cx: &App) -> Option<Entity<FilesView>> {
    let st = crundi_shell::stores(cx);
    if st.nav.read(cx).tab == "workbench" && let Some(v) = panel_of(&st.projects.read(cx).open, cx) { return Some(v); }
    view(cx)
}
/// Every view there is: the tab's and the panels'.
pub fn all(cx: &App) -> Vec<Entity<FilesView>> {
    view(cx).into_iter().chain(cx.try_global::<Panels>().into_iter().flat_map(|p| p.0.iter().filter_map(|w| w.upgrade()))).collect()
}

impl FilesView {
    /// The tab's (None: it follows the open project), or a panel's of `project`.
    fn new(project: Option<String>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let follows = project.is_none();
        let store = cx.new(|cx| { let mut s = FilesStore::new(project.unwrap_or_else(|| crundi_shell::project(cx))); s.follows = follows; s });
        let layer = wins::layer(cx);
        let list = cx.new(|cx| list::ListView::new(&store, cx));
        let bar = cx.new(|cx| bar::Bar::new(&store, &list, window, cx));
        let foot = cx.new(|cx| foot::Foot::new(&store, cx));
        let tabs = cx.new(|cx| tabs::Tabs::new(&store, layer.clone(), cx));
        let mut _subs = vec![cx.subscribe(&store, |f: &mut Self, _, e: &Part, cx| if *e == Part::Folder { f.look(cx) })];
        if let Some(l) = &layer {
            _subs.push(cx.subscribe(l, |f: &mut Self, l, e: &wins::Said, cx| {
                let wins::Said::Tabs { show } = *e else { return };
                let at = l.read(cx).at(&f.store.read(cx).project).is_some();
                // One asked for is shown; with none left, the list is.
                if show && at { f.store.update(cx, |s, cx| s.set_file_side(true, cx)); }
                if !at { f.store.update(cx, |s, cx| s.set_file_side(false, cx)); }
                f.look(cx);
            }));
            let on = l.read(cx).at(&store.read(cx).project).is_some();
            if on { store.update(cx, |s, _| s.file_side = true); }
        }
        FilesView { store, bar, list, foot, tabs, was: Default::default(), _subs }
    }

    fn now(&self, cx: &App) -> (bool, bool, bool, Option<u32>) {
        let s = self.store.read(cx);
        (s.project.is_empty(), s.wide, s.file_side, wins::layer(cx).and_then(|l| l.read(cx).at(&s.project)))
    }
    /// Drawn again only where it is something else.
    fn look(&mut self, cx: &mut Context<Self>) { let n = self.now(cx); if n != self.was { self.was = n; cx.notify(); } }

    /// Shown, or its panel's Refresh (none: the folder on show), or a folder to go to.
    pub fn load(&mut self, dir: Option<String>, cx: &mut Context<Self>) {
        let p = self.store.update(cx, |s, cx| { match dir { Some(d) => s.go(d, cx), None => s.refresh(cx) } s.project.clone() });
        if p.is_empty() { return; }
        git_link::load(&p, false, cx);
        look_again(&p, cx);
    }

    /// The project changed: the one left is put away, the new one's as it was, then read again.
    pub fn switched(&mut self, kept: &crundi_shell::keep::Kept<Place>, cx: &mut Context<Self>) {
        self.store.update(cx, |s, cx| s.switched(kept, cx));
        if self.now(cx).3.is_none() { self.store.update(cx, |s, cx| s.set_file_side(false, cx)); }
        self.look(cx);
        self.load(None, cx);
    }

    /// As the driver sees it.
    pub fn props(&self, cx: &App) -> Value {
        let st = self.store.read(cx);
        let l = self.list.read(cx);
        let places = l.at.borrow();
        let state = if st.project.is_empty() { "none" } else if st.lost.is_some() { "error" } else if st.dir.is_some() { "ok" } else { "loading" };
        let why = |e: &w::LoadError| match e { w::LoadError::Missing => menus::NOT_HERE.to_string(), w::LoadError::Said(t) => t.to_string() };
        let empty = match (&st.lost, &st.found, &st.dir) {
            (Some((_, e)), _, _) => why(e),
            (_, Some(f), _) if f.err.is_some() => f.err.as_ref().map(why).unwrap_or_default(),
            (_, Some(f), _) if f.entries.is_empty() => format!("Nothing here is called \u{201c}{}\u{201d}", f.q),
            (_, None, Some(d)) if d.entries.is_empty() => "This folder is empty".into(),
            _ => String::new(),
        };
        let rows = st.rows.iter().map(|r| match r {
            Row::Note { text, level } => json!({ "note": text, "level": level }),
            _ => {
                let (e, p) = (r.entry(), r.path().unwrap_or_default());
                let b = places.get(p).map(|b| [f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height)]);
                let (level, open) = match r { Row::Entry { level, open, .. } => (*level, *open), _ => (0, false) };
                json!({
                    "name": e.map_or("..", |e| &e.name), "dir": e.map_or("", |e| &e.dir), "path": p, "isDir": e.is_none_or(|e| e.is_dir), "size": e.filter(|e| !e.is_dir && e.size >= 0).map(|e| rules::size(e.size)).unwrap_or_default(),
                    "icon": e.map_or("arrow-up", |e| rules::icon(&e.name, e.is_dir)), "cut": st.is_cut(p), "selected": st.is_on(p), "level": level, "open": open, "at": b,
                    // The "…" at its right end.
                    "more": e.and(b).map(|b| [b[0] + b[2] - 26., b[1] + 2., 24., 24.]),
                })
            }
        }).collect::<Vec<_>>();
        let going = |name: &str, st: &transfers::State, share: f32| json!({ "name": name, "state": match st { transfers::State::Wait => "wait", transfers::State::Run => "run", transfers::State::Met => "met", transfers::State::Failed(_) => "failed" }, "why": if let transfers::State::Failed(w) = st { w.as_str() } else { "" }, "share": share });
        let confined = crundi_shell::stores(cx).projects.read(cx).collaborator();
        let (above, steps) = st.dir.as_ref().map(|d| rules::crumbs(&d.crumbs, st.root(), &d.path, st.lost.as_ref().map(|l| l.0.as_str()), st.wide, confined)).unwrap_or_default();
        let layer = wins::layer(cx);
        json!({
            "state": state, "path": st.dir.as_ref().map(|d| d.path.clone()), "inside": st.inside(), "parent": st.dir.as_ref().and_then(|d| d.parent.clone()), "searching": st.found.is_some(),
            "query": self.bar.read(cx).search.read(cx).value().to_string(), "selected": st.sel.first().cloned().unwrap_or_default(), "chosen": st.sel, "pick": st.pick, "at": st.cur, "note": l.note(cx), "empty": empty, "stale": st.stale,
            "wide": st.wide, "tree": st.tree(), "fileSide": st.file_side, "target": st.said(&st.target()),
            "clip": st.clip_here().map(|c| json!({ "op": if c.cut { "cut" } else { "copy" }, "paths": c.paths })), "rows": rows,
            "above": above.iter().map(|c| c.name.clone()).collect::<Vec<_>>(), "crumbs": steps.iter().map(|c| c.name.clone()).collect::<Vec<_>>(),
            "ups": st.ups.iter().map(|u| going(&u.name, &u.state, u.way.share())).collect::<Vec<_>>(), "downs": st.downs.iter().map(|d| going(&d.name, &d.state, d.way.share())).collect::<Vec<_>>(),
            "tabs": layer.map(|l| { let l = l.read(cx); let at = l.at(&st.project); l.tabs(&st.project).into_iter().filter_map(|id| l.get(id)).map(|w| { let mut v = wins::doc_props(w, cx); v["on"] = json!(Some(w.id) == at); v }).collect::<Vec<_>>() }).unwrap_or_default(),
        })
    }
}

/// The file on show is looked at again: is it still the one on disk?
fn look_again(project: &str, cx: &mut App) {
    if let Some(l) = wins::layer(cx) { l.update(cx, |l, cx| if let Some(id) = l.at(project) { l.recheck(id, cx) }); }
}

/// Files in sight, in its tab or in a workbench panel: the project it shows, when a file of it can be seen there.
pub(crate) fn on_show(cx: &mut App) -> Option<String> {
    let f = on_screen(cx)?;
    let seen = match crundi_shell::stores(cx).nav.read(cx).tab.as_str() {
        "files" => true,
        "workbench" => crate::wb::workbench(cx).is_some_and(|w| w.update(cx, |w, _| w.keys()).iter().any(|k| k == "panel:files")),
        _ => false,
    };
    let s = f.read(cx).store.read(cx);
    (seen && !s.project.is_empty()).then(|| s.project.clone())
}

/// Esc is for Files: words in its search, or rows chosen or cut, with the keys there.
pub(crate) fn keeps_esc(window: &Window, cx: &App) -> bool {
    let Some(f) = on_screen(cx) else { return false };
    let f = f.read(cx);
    let s = f.store.read(cx);
    (f.bar.read(cx).typing(window, cx) && !f.bar.read(cx).search.read(cx).input().read(cx).value().is_empty())
        || (f.list.read(cx).focus.is_focused(window) && (s.pick || !s.sel.is_empty() || s.clip_here().is_some()))
}

/// A path in a chat's reply (openPathFromChat): inside a project, its file; anything else is resolved by the server
/// first. A trailing :line (or :line:col) is the line it opens at.
pub fn open_path(project: &str, raw: &str, cx: &mut App) {
    let (p, line) = path_and_line(raw);
    if p.is_empty() { return; }
    if rules::is_absolute(&p) {
        let owner = crundi_shell::stores(cx).projects.read(cx).paths().into_iter().filter(|(_, r)| !r.is_empty() && rules::under(r, &p)).max_by_key(|(_, r)| r.len());
        if let Some((alias, _)) = owner { return wins::open_line(&alias, &p, line, cx); }
    }
    let proj = if project.is_empty() { crundi_shell::project(cx) } else { project.to_string() };
    let path = format!("/api/files/resolve?project={}&path={}", crate::enc(&proj), crate::enc(&p));
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| match r {
        Ok(d) if d.get("ok").is_some_and(truthy) => {
            if d.get("dir").is_some_and(truthy) { return toast(cx, format!("That is a folder: {p}"), w::Toast::Info); }
            wins::open_line(&proj, &s(&d, "file"), line, cx);
        }
        Ok(_) => toast(cx, format!("File not found: {p}"), w::Toast::Error),
        Err(_) => wins::open_line(&proj, &p, line, cx),
    });
}

/// "src/a.js:12:3" is src/a.js at line 12.
fn path_and_line(raw: &str) -> (String, Option<usize>) {
    let mut p = raw.trim().trim_start_matches("./").to_string();
    let mut line = None;
    for _ in 0..2 {
        let Some(i) = p.rfind(':').filter(|i| *i > 0 && i + 1 < p.len() && p[i + 1..].chars().all(|c| c.is_ascii_digit())) else { break };
        line = p[i + 1..].parse().ok().filter(|n| *n > 0);
        p.truncate(i);
    }
    (p, line)
}

impl Render for FilesView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("files");
        self.was = self.now(cx);
        let (none, wide, side, at) = self.was;
        let file = !wide && side && at.is_some();
        let full = || StyleRefinement::default().size_full();
        // Its own width says whether the two stand side by side.
        let st = self.store.downgrade();
        let measure = canvas(move |b, _, cx| {
            let (on, st) = (b.size.width >= sizes::WIDE_AT, st.clone());
            if b.size.width > px(0.) && st.upgrade().is_some_and(|s| s.read(cx).wide != on) { cx.defer(move |cx| { let _ = st.update(cx, |s, cx| s.set_wide(on, cx)); }); }
        }, |_, _, _, _| {}).absolute().inset_0();
        let body = at.and_then(|id| wins::layer(cx)?.read(cx).get(id)?.body.clone());
        let head = |h: Pixels| div().flex_none().w_full().h(h).child(AnyView::from(self.tabs.clone()).cached(full()));
        let right = || div().flex().flex_col().flex_1().min_w_0().min_h_0().bg(T::bg0())
            .when(at.is_some(), |d| d.child(head(if wide { sizes::TABS_H } else { T::H_ROW })))
            .child(match body.clone() {
                Some(b) => div().flex_1().min_h_0().w_full().child(AnyView::from(b).cached(full())),
                None => div().flex().flex_col().flex_1().min_h_0().child(w::empty_state("No file open").icon(crundi_theme::Ico::File).body("Double-click one to read or edit it here.")),
            });
        let root = div().id("files-view").relative().flex().flex_col().size_full().min_w_0().min_h_0().text_color(T::t1()).text_size(T::TX).line_height(relative(T::LH)).child(measure);
        if file { return root.child(right()); }
        // (The bar is as high as it is: a row more for the search in a narrow one.)
        root.when(!none, |d| d.child(self.bar.clone()))
            .child(div().flex().flex_1().min_w_0().min_h_0()
                .child(div().flex().flex_col().min_w_0().min_h_0().map(|d| if wide { d.flex_none().w(sizes::LEFT_W).border_r_1().border_color(T::line()) } else { d.flex_1() })
                    .child(div().flex_1().min_h_0().w_full().child(AnyView::from(self.list.clone()).cached(full())))
                    .child(self.foot.clone()))
                .when(wide, |d| d.child(right())))
    }
}

pub fn ensure(window: &mut Window, cx: &mut App) -> Entity<FilesView> {
    if let Some(v) = view(cx) { return v; }
    let v = cx.new(|cx| FilesView::new(None, window, cx));
    cx.set_global(FilesHandle(v.clone()));
    v.update(cx, |f, cx| f.load(None, cx));
    v
}

/// The driver's actions ("workspace:files-<op>").
pub fn act(op: &str, a: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let s = |i: usize| a.get(i).cloned().unwrap_or_default();
    let f = match on_screen(cx) { Some(f) => f, None => ensure(window, cx) };
    let st = f.read(cx).store.clone();
    let target = |cx: &App| st.read(cx).target();
    match op {
        "nav" => f.update(cx, |f, cx| f.load(Some(s(0)), cx)),
        "up" => st.update(cx, |st, cx| st.up(cx)),
        "refresh" => bar::refresh_all(&st, cx),
        "search" => { let b = f.read(cx).bar.clone(); b.update(cx, |b, cx| b.type_words(&s(0), window, cx)); }
        "view" => st.update(cx, |st, cx| st.set_tree(s(0) != "list", cx)),
        "fold" => st.update(cx, |st, cx| st.fold(&s(0), None, cx)),
        "open" => { let e = st.read(cx).entry(&s(0)); match e { Some(e) => menus::open_entry(&st, &e, true, false, cx), None => { let p = st.read(cx).project.clone(); wins::open_tab(&p, &s(0), false, -1, cx) } } }
        // The rows chosen, given as paths.
        "choose" => { let l = a.to_vec(); let many = l.len() > 1; st.update(cx, |st, cx| st.choose(l, many, cx)); }
        // A row's menu, by the row's path; and an item of it, by its id.
        "menu" => { let rows = st.update(cx, |st, cx| st.menu_rows(&s(0), cx)); let (st, p) = (st.clone(), s(0)); w::open_menu(cx, w::Placement::At(point(px(200.), px(200.))), rows, w::MenuOpts::default(), move |id, window, cx| menus::run(&st, &id, &p, window, cx)); }
        "do" => menus::run(&st, &s(0), &s(1), window, cx),
        "new" => { let d = target(cx); menus::create(&st, s(0) == "folder", d, window, cx) }
        "paste" => { let d = target(cx); st.update(cx, |st, cx| st.paste(d, cx)) }
        "upload" => { let d = target(cx); st.update(cx, |st, cx| st.pick_upload(d, cx)) }
        // Files of this PC, given as paths, for the folder New and Upload are for.
        "put" => { let d = target(cx); let l = a.iter().map(std::path::PathBuf::from).collect(); st.update(cx, |st, cx| st.add_files(l, d, cx)) }
        // What failed, and what waits to be put somewhere, let go.
        "forget" => st.update(cx, |st, cx| { st.forget_clip(cx); st.ups.retain(|u| !matches!(u.state, transfers::State::Failed(_))); st.downs.retain(|d| !matches!(d.state, transfers::State::Failed(_))); cx.emit(Part::Transfers); }),
        "uploads-off" => st.update(cx, |st, cx| st.ups_off(cx)),
        "download" => { let p = st.read(cx).project.clone(); let size = st.read(cx).entry(&s(0)).map_or(-1, |e| e.size); download(&p, &s(0), size, cx) }
        "source" => { let p = crundi_shell::project(cx); wins::open_source(&p, &s(0), cx) }
        // Rows dropped on a folder (from, to, the folder's name): the Move / Copy menu.
        "drop-on" => { let l = s(0).split('\n').map(String::from).collect(); st.update(cx, |st, cx| st.drop_on(l, s(1), &s(2), point(px(200.), px(200.)), cx)) }
        "list" => st.update(cx, |st, cx| st.set_file_side(false, cx)),
        "escape" => { let b = f.read(cx).bar.clone(); b.update(cx, |b, cx| b.type_words("", window, cx)); }
        _ => {}
    }
    Some(json!({ "ok": true }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn a_link_with_its_line() {
        assert_eq!(path_and_line("./src/a.js:12:3"), ("src/a.js".into(), Some(12)));
        assert_eq!(path_and_line("src/a.js:7"), ("src/a.js".into(), Some(7)));
        assert_eq!(path_and_line("C:\\x\\a.js"), ("C:\\x\\a.js".into(), None));
        assert_eq!(path_and_line("a.js:0"), ("a.js".into(), None));
        assert_eq!((base_name("/a/b/c.txt"), base_name("C:\\x\\y.md")), ("c.txt".to_string(), "y.md".to_string()));
    }
}
