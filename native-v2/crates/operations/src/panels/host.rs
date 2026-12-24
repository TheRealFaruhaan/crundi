//! The host of the native widgets (docs/build/redesign-8-3.md 3.4, 9.7, 9.13
//! and 9.14; the web's `createView` in app/vendor/crundi-widgets.js): what
//! stands between a widget's view, which crundi-native-widgets draws, and
//! the server's `/api/widgets/…`.
//!
//! The door is `body(project, id, place, window, cx)`: the widget drawn at a
//! place, with its first loading and "could not be loaded". It is as wide as
//! its parent and as high as its content; the frame round it (title, "…",
//! approval, scrolling) is not here.
//!
//! - `Widget` (`host/widget.rs`): one per widget, not per copy. Its document,
//!   its values with their revisions, its store; the copies are told after
//!   the values are taken in.
//! - `files` (`host/files.rs`): its pictures, downloads and uploads.
//! - `sound` (`host/sound.rs`): its player, its built-in sounds, its speech,
//!   and its mute.
//! - `Copy` (`host/copy.rs`): one place it is drawn at. It knows whether it is
//!   on the screen (`Native::set_seen`), and is kept for a while when it is
//!   not, with what was typed and folded in it.

mod camera;
mod copy;
mod files;
mod sound;
mod widget;

use crundi_core::live::Event;
use crundi_native_widgets::Host as _;
pub use crundi_native_widgets::Place;
use gpui::*;
use serde_json::{json, Value};
use std::{collections::HashMap, time::Duration};
use widget::Widget;

/// A native widget at a place. `project`: its project's alias, "_global" for
/// a global one (as `place_key` has it).
///
/// Call it while drawing, each time the frame is drawn: the copy is the same
/// one as long as it stands at the same place of the same view. It draws
/// itself again when the widget changes; the frame need not.
pub fn body(project: &str, id: &str, place: Place, _window: &mut Window, _cx: &mut App) -> AnyElement {
    copy::Body { project: project.into(), id: id.into(), place }.into_any_element()
}

/// Read a widget again, as its Refresh and Retry do.
pub fn reload(project: &str, id: &str, cx: &mut App) {
    if let Some(w) = find(project, id, cx) { w.update(cx, |w, cx| w.load(cx)); }
}

/// Its "Mute sounds": sounds and speech of this widget, off on this PC.
pub fn muted(project: &str, id: &str, cx: &App) -> bool {
    match find(project, id, cx) { Some(w) => w.read(cx).live.muted(), None => sound::is_muted(&widget::mute_key(project, id)) }
}
pub fn set_muted(project: &str, id: &str, on: bool, cx: &mut App) {
    if !sound::keep_muted(&widget::mute_key(project, id), on) { super::toast_error(cx, "The setting could not be saved"); }
    if let Some(w) = find(project, id, cx) { let live = w.read(cx).live.clone(); live.mute(on, cx); }
}

/// A native widget's own face in its chip (`doc.chip_view`,
/// `crundi_native_widgets::chip_face` over its one host). None until it is
/// read, when it is not one the client draws, or has no face; the chip is
/// drawn again (`chip::redraw`) when that changes. Asked for while the chip
/// is drawn: the face holds its widget, which runs on the server while it is
/// in the bar. `faces_kept` lets go of those no chip shows any more.
pub fn chip_face(project: &str, id: &str, cx: &mut App) -> Option<Entity<crundi_native_widgets::ChipFace>> {
    wire(cx);
    let k = key(project, id);
    if !cx.global::<Hosts>().faces.contains_key(&k) {
        let widget = host(project, id, cx);
        let (pr, i) = (project.to_string(), id.to_string());
        // Read again, or ended: the face is worked out anew at the next drawing.
        let sub = cx.observe(&widget, move |w, cx| {
            let now = ready(&w, cx);
            let Some(f) = cx.global_mut::<Hosts>().faces.get_mut(&key(&pr, &i)) else { return };
            if f.made == now { return; }
            (f.made, f.face) = (None, None);
            super::chip::redraw(&i, cx);
        });
        widget.update(cx, |w, cx| w.seen(true, cx));
        cx.global_mut::<Hosts>().faces.insert(k.clone(), Face { widget, made: None, face: None, _sub: sub });
    }
    let f = &cx.global::<Hosts>().faces[&k];
    let widget = f.widget.clone();
    let now = ready(&widget, cx)?;
    if f.made == Some(now) { return f.face.clone(); }
    let live = widget.read(cx).live.clone();
    let face = live.doc().chip_view.as_array().is_some_and(|a| !a.is_empty()).then(|| {
        let face = crundi_native_widgets::chip_face(live.clone(), cx);
        live.face(&face);
        face
    });
    let f = cx.global_mut::<Hosts>().faces.get_mut(&k)?;
    (f.made, f.face) = (Some(now), face.clone());
    face
}
/// Which reading of it is drawn, once it is read and is one the client draws.
fn ready(w: &Entity<Widget>, cx: &App) -> Option<u64> { let w = w.read(cx); (w.state == widget::State::Ready).then_some(w.made) }
/// The chips that show a face now (project and id): the others' faces go.
pub fn faces_kept(shown: &[(String, String)], cx: &mut App) {
    let Some(h) = cx.try_global::<Hosts>() else { return };
    let keep: Vec<Key> = shown.iter().map(|(p, i)| key(p, i)).collect();
    let gone: Vec<Key> = h.faces.keys().filter(|k| !keep.contains(k)).cloned().collect();
    if gone.is_empty() { return; }
    let gone: Vec<Face> = gone.iter().filter_map(|k| cx.global_mut::<Hosts>().faces.remove(k)).collect();
    // Not while the bar is drawn: the widget may end with its last holder.
    cx.defer(move |cx| for f in gone { f.widget.update(cx, |w, cx| w.seen(false, cx)); });
}

/// What scrolls the widget at this place, for the frame to say once: a form
/// sent with a field that is not right yet brings that field into view.
pub fn scrolls(project: &str, id: &str, place: Place, by: &ScrollHandle, cx: &mut App) {
    wire(cx);
    cx.global_mut::<Hosts>().scrolls.insert((key(project, id), format!("{place:?}")), by.clone());
}
fn scroll_of(project: &str, id: &str, place: Place, cx: &App) -> Option<ScrollHandle> { cx.global::<Hosts>().scrolls.get(&(key(project, id), format!("{place:?}"))).cloned() }

// ─── The widgets that are drawn somewhere ───

type Key = (String, String);

/// The widgets there are, by project and id; the copies hold them. Hooks and
/// handles only: what changes is in the entities (ARCHITECTURE.md rule 1).
#[derive(Default)]
struct Hosts { all: HashMap<Key, WeakEntity<Widget>>, scrolls: HashMap<(Key, String), ScrollHandle>, faces: HashMap<Key, Face>, watch: Option<Task<()>> }
/// A chip's face and the widget it is of. `made`: the reading it is drawn
/// from (`face` none: that reading has no face).
struct Face { widget: Entity<Widget>, made: Option<u64>, face: Option<Entity<crundi_native_widgets::ChipFace>>, _sub: Subscription }
impl Global for Hosts {}

fn key(project: &str, id: &str) -> Key { (super::pkey(project), id.to_string()) }

fn find(project: &str, id: &str, cx: &App) -> Option<Entity<Widget>> { cx.try_global::<Hosts>()?.all.get(&key(project, id))?.upgrade() }

/// The widget's one host, made (and read from the server) when it is first wanted.
fn host(project: &str, id: &str, cx: &mut App) -> Entity<Widget> {
    wire(cx);
    if let Some(w) = find(project, id, cx) { return w; }
    let w = cx.new(|cx| Widget::new(project, id, cx));
    let all = &mut cx.global_mut::<Hosts>().all;
    all.retain(|_, w| w.upgrade().is_some());
    all.insert(key(project, id), w.downgrade());
    w
}

fn every(cx: &App) -> Vec<Entity<Widget>> { cx.try_global::<Hosts>().map(|h| h.all.values().filter_map(WeakEntity::upgrade).collect()).unwrap_or_default() }

/// The server's events and the sign-out, heard from the first widget on.
fn wire(cx: &mut App) {
    if cx.has_global::<Hosts>() { return; }
    cx.set_global(Hosts::default());
    crundi_shell::register(cx, crundi_shell::Area::new("native-widgets")
        .on_batch(|_, batch, cx| for e in batch {
            match e {
                Event::Server(n, d) if n == "widget" => on_event(d, cx),
                Event::Connected(true) => for w in every(cx) { w.update(cx, |w, cx| w.connected(cx)); },
                _ => {}
            }
        })
        .on_signed_out(|_, cx| signed_out(cx))
        .state(|_, _, cx| json!({ "areas": { "nativeWidgets": props(cx) } })));
}

/// A global widget shows in every project, so its events are everyone's.
fn on_event(d: &Value, cx: &mut App) {
    let (project, id, kind) = (super::s(d, "project"), super::s(d, "id"), super::s(d, "kind"));
    let hit: Vec<Entity<Widget>> = every(cx).into_iter().filter(|w| { let w = w.read(cx); w.id == id && (project == super::GLOBAL || super::pkey(&w.project) == project) }).collect();
    for w in hit {
        w.update(cx, |w, cx| match kind.as_str() {
            "data" => w.data_changed(super::s(d, "source"), cx),
            "store" => w.store_changed(cx),
            "doc" => w.load(cx),
            "render" => {}
            _ => w.listed(cx),
        });
    }
}

fn signed_out(cx: &mut App) {
    for w in every(cx) { w.update(cx, |w, cx| w.end(cx)); }
    copy::forget_all(cx);
    let h = cx.global_mut::<Hosts>();
    h.all.clear();
    h.scrolls.clear();
    h.faces.clear();
    h.watch = None;
}

// ─── The server hears which are on the screen ───

/// How often, as the web tells it.
const TOLD: Duration = Duration::from_secs(25);

/// One has come on the screen: its data runs on the server while it is there.
fn watched(cx: &mut App) {
    if cx.global::<Hosts>().watch.is_some() { return; }
    let t = cx.spawn(async move |cx: &mut AsyncApp| loop {
        cx.background_executor().timer(TOLD).await;
        let more = cx.update(|cx| {
            let mut by: HashMap<String, Vec<String>> = HashMap::new();
            for w in every(cx) { let w = w.read(cx); if w.wanted() { by.entry(w.project.clone()).or_default().push(w.id.clone()); } }
            if by.is_empty() { cx.global_mut::<Hosts>().watch = None; return false; }
            for (project, ids) in by {
                let body = json!({ "project": project, "ids": ids });
                crundi_shell::call(cx, move |api| api.post("/api/widgets/watch", &body), |_, _| {});
            }
            true
        });
        if !more { break; }
    });
    cx.global_mut::<Hosts>().watch = Some(t);
}

/// What the driver sees: each widget and its copies.
fn props(cx: &App) -> Value { Value::Array(every(cx).iter().map(|w| w.read(cx).props(cx)).collect()) }

#[cfg(test)]
mod tests;
