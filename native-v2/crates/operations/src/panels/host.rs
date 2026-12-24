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

mod copy;
mod files;
mod sound;
mod widget;

use crundi_core::live::Event;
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
struct Hosts { all: HashMap<Key, WeakEntity<Widget>>, scrolls: HashMap<(Key, String), ScrollHandle>, watch: Option<Task<()>> }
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
