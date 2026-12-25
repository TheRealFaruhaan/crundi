//! Media (docs/build/redesign-8-4b.md 10; the web's `CrundiMedia`,
//! app/vendor/crundi-media.js): what was uploaded, or put on a card or an
//! idea, as tiles. The tab and its panel are one view; one card's or idea's
//! media, or a board's, is the same view in a dialog (dialog.rs); an idea's
//! details have a strip of small squares (strip.rs). A press opens the one
//! viewer (`crundi_shell::viewer`).
//!
//! - store.rs: a list as the server gave it, one for each address. Tab,
//!   dialog and strip share it; it tells them only of what is different.
//! - words.rs: an item in words, and which items the kinds, the links and
//!   the search leave (all here: the server is asked for the list alone).
//! - pics.rs: the small pictures, asked for as they come into view.
//! - upload.rs: the queue of files, each with its place.
//! - go.rs: to the card or the idea a thing is on.
//! - player.rs: the client's one player (the widgets' sounds play through it too).
//! - card.rs: a sound in the viewer, as the web's sound card.
//!
//! The server's "media" event reads the lists on the screen again; one that
//! is out of sight is read when it is seen.

mod bar;
pub mod card;
pub mod dialog;
mod go;
mod grid;
mod pics;
pub mod player;
mod store;
mod strip;
mod upload;
mod words;

pub use strip::{strip, Strip};
pub use words::{link_of, list_url, matches, name_of, raw_path, LinkOf};

use crate::toast;
use crundi_core::live::Event;
use crundi_shell::viewer;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use grid::{Tiles, Whose, SQUARE};
use serde_json::{json, Value};
use std::{cell::RefCell, rc::Rc, sync::Arc};
use store::{Seen, Store};
use upload::{Fails, Uploads};
use words::*;

fn s(v: &Value, k: &str) -> String { v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string() }
fn truthy(v: &Value) -> bool { v.as_bool().unwrap_or(!v.is_null()) }

pub struct MediaView {
    /// The tab goes with the open project; a dialog stays with the one it was given.
    follows: bool,
    /// Whose media ("" for none).
    project: String,
    /// One card's, subtask's or idea's alone: no kinds, no scope, no "…".
    target: Option<Value>,
    upload_link: Option<Value>,
    upload_project: Option<String>,
    /// The kind of the bar, and what it is linked to: both on what is loaded.
    pub kind: String,
    pub link: String,
    /// "project" or "all": kept while there is no project (then it is all).
    pub scope: String,
    q: String,
    search: Entity<w::BarSearch>,
    store: Entity<Store>,
    _store: Vec<Subscription>,
    /// "loading", "ok" or "error", and the words of a load that failed: the driver's.
    said: (&'static str, String),
    /// What the kind, the link and the search leave of it.
    shown: Rc<Vec<Value>>,
    tiles: Tiles,
    grid: UniformListScrollHandle,
    up: Entity<Uploads>,
    seen: Seen,
    /// What its viewer was opened on; None: it is not open.
    pub lb: Option<Value>,
    /// No title (a dialog has one).
    bare: bool,
    /// After a delete: what the opener shows (the board).
    changed: Option<Rc<dyn Fn(&mut App)>>,
    /// Before it goes to a card or an idea (a dialog closes).
    leave: Option<w::Act>,
    _subs: Vec<Subscription>,
}

pub struct MediaHandle(pub Entity<MediaView>);
impl Global for MediaHandle {}
pub fn view(cx: &App) -> Option<Entity<MediaView>> { cx.try_global::<MediaHandle>().map(|h| h.0.clone()) }

/// The panels' views, each of its own project (one Media panel a project).
#[derive(Default)]
struct Panels(Vec<WeakEntity<MediaView>>);
impl Global for Panels {}
/// A panel of Media of `project`: a view of its own (the lists are by
/// address, so it shares the tab's when they show the same), read now.
pub fn panel(project: &str, window: &mut Window, cx: &mut App) -> Entity<MediaView> {
    let a = dialog::About { project: project.to_string(), ..Default::default() };
    let v = cx.new(|cx| { let mut m = MediaView::with(a, None, window, cx); m.follows = false; m });
    let p = cx.default_global::<Panels>();
    p.0.retain(|w| w.upgrade().is_some());
    p.0.push(v.downgrade());
    v.update(cx, |m, cx| m.load(cx));
    v
}
/// The panel of `project` that is there.
pub fn panel_of(project: &str, cx: &App) -> Option<Entity<MediaView>> {
    cx.try_global::<Panels>()?.0.iter().filter_map(|w| w.upgrade()).find(|v| v.read(cx).project == project)
}
/// The view on show in the main window: the open project's panel on the
/// Workbench, else the tab's (the driver's).
pub fn on_screen(cx: &App) -> Option<Entity<MediaView>> {
    let st = crundi_shell::stores(cx);
    if st.nav.read(cx).tab == "workbench" && let Some(v) = panel_of(&st.projects.read(cx).open, cx) { return Some(v); }
    view(cx)
}

/// The tab's view (it follows the open project).
pub fn ensure(window: &mut Window, cx: &mut App) -> Entity<MediaView> {
    if let Some(v) = view(cx) { return v; }
    let v = cx.new(|cx| MediaView::new(window, cx));
    cx.set_global(MediaHandle(v.clone()));
    v.update(cx, |m, cx| m.load(cx));
    v
}

/// The viewer's layer and its pages, and the "media" event.
pub fn init(cx: &mut App) {
    viewer::init(cx);
    viewer::set_page_host(cx, crate::frames::page);
    viewer::set_sound_host(cx, sound_card, |cx| { if let Some(c) = cx.try_global::<Playing>().and_then(|p| p.0.clone()) { cx.set_global(Playing(None)); c.1.update(cx, |c, _| c.stop()); } });
    crundi_shell::register(cx, crundi_shell::Area::new("media")
        .on_batch(|_, batch, cx| {
            let back = batch.iter().any(|e| matches!(e, Event::Connected(true)));
            if back { pics::again(cx); }
            if back || batch.iter().any(|e| matches!(e, Event::Server(n, _) if n == "media")) { store::moved(cx); }
        })
        .on_signed_out(|_, cx| { viewer::drop_it(cx); pics::clear(cx); })
        .test_ui(|_, name, a, window, cx| test_ui(name, a, window, cx))
        .state(|_, _, cx| state(cx)));
}

/// The card of the sound the viewer shows, by its item's key.
struct Playing(Option<(SharedString, Entity<card::SoundCard>)>);
impl Global for Playing {}

/// What this PC's player can read (player.rs `decode`); anything else, or
/// what turns out not to be (an Ogg of Opus), is shown as its page.
const PLAYS: [&str; 9] = ["mp3", "ogg", "oga", "m4a", "mp4", "aac", "flac", "wav", "wave"];

/// A sound in the viewer: its card, or its page when this PC cannot play
/// it, or neither without the browser host (then Download).
fn sound_card(it: &viewer::Item, _: &mut Window, cx: &mut App) -> viewer::Sounded {
    let page = |cx: &App| if crate::frames::live(cx) { viewer::Sounded::Page } else { viewer::Sounded::Cannot };
    let Some(id) = it.key.strip_prefix("media-").filter(|_| PLAYS.contains(&it.ext.to_lowercase().as_str())) else { return page(cx) };
    let had = cx.try_global::<Playing>().and_then(|p| p.0.clone()).filter(|(k, _)| *k == it.key).map(|p| p.1);
    let c = match had {
        Some(c) => c,
        None => {
            let (key, name, path) = (it.key.clone(), it.name.clone(), raw_path(id));
            let again: Rc<dyn Fn(&mut App)> = Rc::new(|cx| if let Some(v) = viewer::viewer(cx) { v.update(cx, |_, cx| cx.notify()); });
            let c = cx.new(|cx| card::SoundCard::new(key.clone(), name, path, again, cx));
            if let Some(old) = cx.try_global::<Playing>().and_then(|p| p.0.clone()) { old.1.update(cx, |o, _| o.stop()); }
            cx.set_global(Playing(Some((key, c.clone()))));
            c
        }
    };
    if c.read(cx).cannot { return page(cx); }
    viewer::Sounded::Card(c.into_any_element())
}

/// The driver's own actions ("media:<name>"): the viewer's buttons, files dropped, "…".
fn test_ui(name: &str, a: &[String], window: &mut Window, cx: &mut App) -> Option<Value> {
    let ok = |on: bool| Some(json!({ "ok": on }));
    if let Some(op) = name.strip_prefix("viewer-") { return ok(viewer::act(op, window, cx)); }
    // The sound card's: "sound-play", "-pause", "-mute", "-seek <seconds>".
    if let Some(op) = name.strip_prefix("sound-") {
        let Some(c) = cx.try_global::<Playing>().and_then(|p| p.0.clone()) else { return ok(false) };
        let sec = a.first().and_then(|v| v.parse::<f64>().ok());
        return ok(c.1.update(cx, |c, cx| c.act(op, sec, cx)));
    }
    // The dialog's when one is open, else the one on show.
    let at = || dialog::view(cx).or_else(|| on_screen(cx));
    match name {
        "drop" => { let m = at()?; let files = a.iter().map(Into::into).collect(); m.update(cx, |m, cx| m.dropped(files, cx)); ok(true) }
        // Files held over the window at x, y, then let go there, or taken away: as the system tells it.
        "hold" | "let-go" | "take-away" => {
            let n = |i: usize| px(a.get(i).and_then(|v| v.parse().ok()).unwrap_or(0.));
            let position = point(n(0), n(1));
            let e = match name { "hold" => FileDropEvent::Entered { position, paths: ExternalPaths(a.iter().skip(2).map(Into::into).collect()) }, "let-go" => FileDropEvent::Submit { position }, _ => FileDropEvent::Exited };
            window.defer(cx, move |window, cx| { window.dispatch_event(PlatformInput::FileDrop(e), cx); });
            ok(true)
        }
        "show" => { let m = at()?; m.update(cx, |m, cx| m.more_pick(&a.first().cloned().unwrap_or_default(), cx)); ok(true) }
        "retry" | "dismiss" => {
            let m = at()?;
            let Some(to) = m.read(cx).up.read(cx).q.fails.first().map(|f| f.to.clone()) else { return ok(false) };
            m.read(cx).up.clone().update(cx, |u, cx| if name == "retry" { u.retry(&to, cx) } else { u.dismiss(&to, cx) });
            ok(true)
        }
        _ => None,
    }
}

fn state(cx: &App) -> Value {
    let of = |m: Entity<MediaView>| {
        let m = m.read(cx);
        let up = m.up.read(cx);
        json!({ "uploading": up.q.words(|p| m.where_words(p, cx)), "failed": m.fails(up).map(Fails::words).collect::<Vec<_>>(), "drop": m.drop_words(cx), "seen": m.seen.now(), "project": m.project, "all": m.all(),
            "more": m.more_rows(true).iter().map(|r| r.label.to_string()).collect::<Vec<_>>() })
    };
    let sound = cx.try_global::<Playing>().and_then(|p| p.0.as_ref().map(|c| c.1.read(cx).props()));
    json!({ "mediaArea": { "viewer": viewer::props(cx), "sound": sound, "tab": on_screen(cx).map(of), "dialog": dialog::view(cx).map(of) } })
}

/// An item as the viewer takes it. `leave` runs before it goes to its card or idea.
fn look_at(it: &Value, leave: Option<w::Act>) -> viewer::Item {
    let (id, name) = (s(it, "id"), name_of(it));
    let linked = link_of(it).map(|l| viewer::Linked { icon: l.icon(), text: l.text.clone().into(), go: (!l.gone).then(|| {
        let it = it.clone();
        (l.go().into(), w::act(move |window, cx| { if let Some(f) = &leave { f(window, cx); } go::go(&it, cx); }))
    }) });
    let (i2, i3, n2, i4, n3, z) = (id.clone(), id.clone(), name.clone(), id.clone(), name.clone(), size_of(it).unwrap_or(0).max(0) as u64);
    viewer::Item {
        key: format!("media-{id}").into(), kind: viewer::Kind::of(&s(it, "kind")), name: name.into(), ext: ext_of(it).into(), size: size_of(it), linked,
        load: Some(viewer::from_server(raw_path(&id), ext_of(it))),
        url: Some(Rc::new(move |cx| crundi_shell::api(cx).map(|a| format!("{}{}?token={}", a.base().trim_end_matches('/'), raw_path(&i2), crate::enc(&a.access()))).unwrap_or_default())),
        save: Some(w::act(move |_, cx| save(&i3, &n2, z, cx))),
        open: Some(w::act(move |_, cx| crundi_shell::downloads::open(&raw_path(&i4), &n3, z, cx))),
    }
}

/// One item in the viewer (a card's attachment); `back` runs when it closes.
pub fn look(it: &Value, back: Option<w::Act>, cx: &mut App) { viewer::open(vec![look_at(it, None)], 0, back, cx); }

/// Download: where to save, then the file.
fn save(id: &str, name: &str, size: u64, cx: &mut App) { crundi_shell::downloads::save(&format!("{}?download=1", raw_path(id)), name, size, cx); }

impl MediaView {
    /// The tab's.
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> Self { let project = crundi_shell::project(cx); Self::with(dialog::About { project, ..Default::default() }, None, window, cx) }

    fn with(a: dialog::About, changed: Option<Rc<dyn Fn(&mut App)>>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let search = cx.new(|cx| w::BarSearch::new("Search media", window, cx));
        let subs = vec![
            cx.subscribe(&search, |m, _, said: &w::SearchSaid, cx| { m.q = said.0.to_string(); m.derive(cx); }),
            // Seen again: what moved meanwhile is read now.
            cx.observe_window_visibility(window, |m, v, _, cx| { m.seen.window(v.is_visible()); m.fresh(cx); }),
        ];
        let me = cx.entity().downgrade();
        let c2 = changed.clone();
        let up = cx.new(|_| Uploads::new(me, c2));
        let mut subs = subs;
        subs.push(cx.observe(&up, |_, _, cx| cx.notify()));
        let scope = if a.all { "all" } else { "project" };
        let url = list_url(if a.all && a.target.is_none() { "" } else { &a.project }, a.target.as_ref());
        let store = store::store(url, cx);
        let mut m = MediaView {
            follows: true, project: a.project, target: a.target, upload_link: a.upload_link, upload_project: a.upload_project, kind: "all".into(), link: if a.link.is_empty() { "all".into() } else { a.link }, scope: scope.into(),
            q: String::new(), search, _store: vec![], store, said: ("loading", String::new()), shown: Rc::default(), tiles: Tiles::default(), grid: UniformListScrollHandle::new(), up, seen: Seen::default(), lb: None, bare: false, changed, leave: None, _subs: subs,
        };
        m.watch(cx);
        m.derive(cx);
        m
    }

    /// All projects' media is what it shows.
    fn all(&self) -> bool { self.target.is_none() && (self.scope == "all" || self.project.is_empty()) }

    fn url(&self) -> String { list_url(if self.all() { "" } else { &self.project }, self.target.as_ref()) }

    fn watch(&mut self, cx: &mut Context<Self>) {
        self._store = vec![cx.observe(&self.store, |m, _, cx| m.derive(cx)), cx.subscribe(&self.store, |m, _, _: &store::Moved, cx| if m.seen.now() { m.fresh(cx); })];
    }

    /// Read again, if something moved since it was read.
    fn fresh(&mut self, cx: &mut Context<Self>) { if self.seen.now() && self.store.read(cx).stale { self.store.update(cx, |s, cx| s.load(cx)); } }

    /// The list for what it shows now: another store when that changed.
    fn aim(&mut self, cx: &mut Context<Self>) -> bool {
        let url = self.url();
        if self.store.read(cx).url == url { return false; }
        self.store = store::store(url, cx);
        self.watch(cx);
        true
    }

    /// What is on show, again: once for a change, never while drawing.
    fn derive(&mut self, cx: &mut Context<Self>) {
        let st = self.store.read(cx);
        let why = match &st.err { None => String::new(), Some(w::LoadError::Missing) => "This server does not support media".into(), Some(w::LoadError::Said(e)) => e.to_string() };
        self.said = (if st.items.is_some() { "ok" } else if st.err.is_some() { "error" } else { "loading" }, why);
        let items = st.items.clone().unwrap_or_default();
        self.shown = Rc::new(shown(&items, &self.kind, if self.target.is_some() { "all" } else { &self.link }, &self.q));
        self.tiles.put(&self.shown, self.all(), cx);
        cx.notify();
    }

    /// Read the list again (the tab shown, a pane's Refresh, Retry).
    pub fn load(&mut self, cx: &mut Context<Self>) {
        if self.follows { self.project = crundi_shell::project(cx); }
        if self.aim(cx) { self.derive(cx); }
        self.store.update(cx, |s, cx| s.load(cx));
    }

    /// The open project changed (redesign-8-2.md 7.4): the list of the one left
    /// is put away, the new one's is taken back and drawn at once, then it is
    /// read again. An answer still on its way for the one left is that list's own.
    pub fn switched(&mut self, kept: &crundi_shell::keep::Kept<(String, Vec<Value>)>, cx: &mut Context<Self>) {
        let (left, mine) = (self.project.clone(), !self.all());
        if let (true, Some(i)) = (mine, self.store.read(cx).items.clone()) { kept.put(&left, (String::new(), (*i).clone())); }
        self.project = crundi_shell::project(cx);
        if self.aim(cx) {
            if let (false, Some((_, items))) = (self.all(), kept.take(&self.project)) { self.store.update(cx, |s, cx| s.seed(items, cx)); }
            self.grid.scroll_to_item(0, ScrollStrategy::Top);
        }
        self.derive(cx);
        self.store.update(cx, |s, cx| s.load(cx));
    }

    pub fn set_search(&mut self, q: &str, window: &mut Window, cx: &mut Context<Self>) { let q = q.to_string(); self.search.update(cx, |st, cx| st.set_value(&q, window, cx)); }

    fn set_type(&mut self, k: &str, cx: &mut Context<Self>) { self.kind = k.into(); self.derive(cx); }
    fn set_link(&mut self, k: &str, cx: &mut Context<Self>) { self.link = k.into(); self.derive(cx); }

    /// The driver's: a kind, or what it is linked to ("all" is both).
    pub fn set_kind(&mut self, k: &str, cx: &mut Context<Self>) {
        if k == "all" { self.link = "all".into(); }
        if TYPES.iter().any(|t| t.0 == k) { self.set_type(k, cx) } else { self.set_link(k, cx) }
    }

    pub fn set_scope(&mut self, k: &str, cx: &mut Context<Self>) {
        self.scope = k.into();
        self.aim(cx);
        self.derive(cx);
        self.store.update(cx, |s, cx| s.load(cx));
    }

    fn item(&self, id: &str, cx: &App) -> Option<Value> { self.store.read(cx).items.as_ref()?.iter().find(|i| s(i, "id") == id).cloned() }

    /// The viewer on this one, among those on show.
    pub fn open(&mut self, id: &str, cx: &mut Context<Self>) {
        let (list, at) = match self.shown.iter().position(|i| s(i, "id") == id) { Some(i) => (self.shown.clone(), i), None => match self.item(id, cx) { Some(i) => (Rc::new(vec![i]), 0), None => return } };
        self.lb = Some(list[at].clone());
        let me = cx.entity().downgrade();
        viewer::open(list.iter().map(|i| look_at(i, self.leave.clone())).collect(), at, Some(w::act(move |_, cx| { let _ = me.update(cx, |m, _| m.lb = None); })), cx);
    }

    /// The viewer closed, as Esc does.
    pub fn close_lightbox(&mut self, cx: &mut Context<Self>) {
        self.lb = None;
        crate::with_window(cx, viewer::close);
    }

    pub fn get(&mut self, id: &str, cx: &mut Context<Self>) { if let Some(it) = self.item(id, cx) { save(id, &name_of(&it), size_of(&it).unwrap_or(0).max(0) as u64, cx); } }

    pub fn copy(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(p) = self.item(id, cx).map(|i| s(&i, "path")).filter(|p| !p.is_empty()) else { return };
        crate::note_copy(cx, p.clone());
        w::copy_text(p, "Path copied", cx);
    }

    /// To the card or the idea it is on.
    pub fn jump(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(it) = self.item(id, cx).filter(|i| link_of(i).is_some()) else { return };
        let leave = self.leave.clone().filter(|_| link_of(&it).is_some_and(|l| !l.gone));
        // Later: what closes tells this view.
        window.defer(cx, move |window, cx| { viewer::close(window, cx); if let Some(f) = leave { f(window, cx); } go::go(&it, cx); });
    }

    /// Delete asks first, with its name and what goes; a refusal is said in the question.
    pub fn delete(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(it) = self.item(id, cx) else { return };
        let (id, changed) = (id.to_string(), self.changed.clone());
        let f = w::Form { title: format!("Delete \u{201c}{}\u{201d}?", name_of(&it)).into(), intro: delete_words(&it).into(), ok: "Delete".into(), danger: true, ..Default::default() };
        w::form(window, cx, f, move |_, reply, _, cx| {
            let (body, changed) = (json!({ "id": id }), changed.clone());
            let Some(api) = crundi_shell::api(cx) else { return };
            crundi_shell::run(cx, move || api.post("/api/media/delete", &body), move |r, cx| {
                use crundi_core::api::ApiError;
                let why = match r {
                    Ok(v) if v.get("ok").is_some_and(truthy) => {
                        crate::with_window(cx, move |window, cx| reply.done(window, cx));
                        toast(cx, "Deleted".into(), w::Toast::Success);
                        if let Some(f) = changed { cx.defer(move |cx| f(cx)); }
                        return store::moved(cx);
                    }
                    Err(ApiError::SignedOut) => return crate::signed_out(cx),
                    Ok(v) => s(&v, "error"),
                    Err(ApiError::Status(_, e)) => e,
                    Err(_) => "The server did not answer".into(),
                };
                reply.refused(if why.is_empty() { "Could not delete it".to_string() } else { why }, None, cx);
            });
        }, |_, _, _| {});
    }

    /// The driver's ("kind" is the one that narrows: of the files, else what they are linked to).
    pub fn props(&self) -> Value {
        let d = self.tiles.drawn.borrow();
        json!({
            "state": self.said.0, "error": self.said.1, "kind": if self.kind == "all" { &self.link } else { &self.kind }, "link": self.link, "scope": if self.all() { "all" } else { "project" }, "q": self.q,
            "cards": self.shown.iter().map(|c| { let id = s(c, "id"); let bx = d.at.get(&id).map(|b| [f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.size.width), f32::from(b.size.height)]);
                json!({ "id": id, "name": name_of(c), "kind": s(c, "kind"), "box": bx, "thumb": d.pics.contains(&id), "link": match link_of(c) { None => "none", Some(l) if l.gone => "deleted", _ => "ok" } }) }).collect::<Vec<_>>(),
            "lightbox": self.lb.as_ref().map(name_of),
        })
    }
}

fn delete_words(it: &Value) -> String {
    format!("The file goes from Media{}. This cannot be undone.", link_of(it).filter(|l| !l.gone).map(|l| format!(" and from its {}", l.what)).unwrap_or_default())
}

impl Render for MediaView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("media");
        self.seen.here(window, cx);
        // Shown after something moved while it was out of sight.
        if self.store.read(cx).stale { let me = cx.entity().downgrade(); cx.defer(move |cx| { let _ = me.update(cx, |m, cx| m.fresh(cx)); }); }
        let me = cx.entity();
        let (group, drop) = (SharedString::from(format!("media-{}", cx.entity_id())), cx.entity().downgrade());
        div().id("media-view").group(group.clone()).relative().size_full().min_w_0().min_h_0().overflow_hidden().text_color(T::t1()).when(!self.bare, |d| d.bg(T::bg0()))
            .on_drop(move |p: &ExternalPaths, _, cx| { cx.stop_propagation(); let (d, p) = (drop.clone(), p.paths().to_vec()); cx.defer(move |cx| { let _ = d.update(cx, |m, cx| m.dropped(p, cx)); }); })
            .child(container_query(move |size, window, cx| me.update(cx, |m, cx| div().size_full().min_w_0().min_h_0().flex().flex_col().child(m.bar(size.width, window, cx)).child(m.body(cx)))))
            .child(self.drop_box(&group, cx))
    }
}

#[cfg(test)]
#[path = "tests.rs"]
mod server_tests;
