//! What the window says over the app, whatever is open under it
//! (app/vendor/crundi-notices.js; docs/build/redesign-8.md section 10):
//!
//! - **Too old for the server** (`outdated`): a 426 `client_too_old` from
//!   any call (crundi_core::outdated) covers the whole window, signed in or
//!   not: the mark, "Update required", the server's versions, what the
//!   updater found, and its buttons (Install update, Switch to dev builds,
//!   Check for update). The layer is empty, and takes no pointer, otherwise.
//! - **The notices' place** (`strip`): between the tab bar and the page
//!   (.shl-notices in src/design-system/shell.css), never over a control and
//!   of no height while empty. Any area puts a notice there with `provide`.
//! - **A new app version** (`sync_note`): the first of them, one line where
//!   there is room: the updater's states in today's words, its action, and
//!   Not now (back with the next state).
//!
//! The updater lives in the desktop area: it sends its state here
//! (`set_update`) and takes its commands through lifecycle::updater.

use crate::signin::{ar_p, ar_title, AR_COL};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::*;
use serde_json::Value;

/// What the notices know: the refusal's versions, the updater's last state,
/// the state the person put away, and whether a look the cover asked for runs.
#[derive(Default)]
pub struct NoteState {
    outdated: Option<(String, String)>,
    upd: Value,
    put_away: String,
    looking: bool,
    saw_checking: bool,
}

struct StateHandle(Entity<NoteState>);
impl Global for StateHandle {}

fn state(cx: &mut App) -> Entity<NoteState> {
    if let Some(h) = cx.try_global::<StateHandle>() { return h.0.clone(); }
    let e = cx.new(|_| NoteState::default());
    cx.set_global(StateHandle(e.clone()));
    e
}

/// A refusal is heard from now on (once, as the window's cover is made: the
/// hook is the process's, and each test has an app of its own).
fn listen(e: &Entity<NoteState>, cx: &mut App) {
    // The first refusal, from whatever thread saw it: to the window once.
    let (tx, mut rx) = futures::channel::mpsc::unbounded::<()>();
    crundi_core::outdated::on_seen(move || { let _ = tx.unbounded_send(()); });
    let weak = e.downgrade();
    cx.spawn(async move |cx: &mut AsyncApp| {
        use futures::StreamExt as _;
        while rx.next().await.is_some() {
            let Some(body) = crundi_core::outdated::get() else { continue };
            let pair = crundi_core::outdated::versions(&body, &crate::lifecycle::version());
            let first = weak.update(cx, |s, cx| { let first = s.outdated.is_none(); s.outdated = Some(pair); cx.notify(); first }).unwrap_or(false);
            if first { let _ = weak.update(cx, |s, cx| look(s, cx)); let _ = cx.update(crate::gate::moved); }
        }
    }).detach();
    // One already seen before the hook was set.
    if let Some(body) = crundi_core::outdated::get() {
        let pair = crundi_core::outdated::versions(&body, &crate::lifecycle::version());
        e.update(cx, |s, cx| { s.outdated = Some(pair); look(s, cx); });
    }
}

/// The cover's look for an update (its `look`): asked of the updater quietly.
fn look(s: &mut NoteState, cx: &mut Context<NoteState>) {
    s.looking = true;
    // A check already running (the automatic one) is the one waited for: its end ends the look.
    s.saw_checking = s.upd.get("checking").and_then(|x| x.as_bool()).unwrap_or(false);
    crate::lifecycle::updater("check-quiet");
    cx.notify();
}

/// The updater's state (its update:status): the strip and the cover follow it.
pub fn set_update(cx: &mut App, v: &Value) {
    let e = state(cx);
    e.update(cx, |s, cx| {
        let checking = v.get("checking").and_then(|x| x.as_bool()).unwrap_or(false);
        if checking { s.saw_checking = true; } else if s.saw_checking { s.looking = false; }
        if s.upd != *v { s.upd = v.clone(); cx.notify(); }
    });
}

/// The driver's view of them.
pub fn props(cx: &mut App) -> Value {
    let e = state(cx);
    let s = e.read(cx);
    let cover = s.outdated.as_ref().map(|(have, needs)| { let c = cover_words(have, needs, &s.upd, s.looking); serde_json::json!({ "title": "Update required", "say": c.0, "status": c.1, "buttons": c.2 }) });
    let note = update_note(s).map(|n| serde_json::json!({ "text": n.text, "action": n.action, "tone": n.tone }));
    serde_json::json!({ "outdated": cover, "update": note, "shown": shown(cx), "wide": wide(cx), "page": page(cx) })
}

// ─── Too old for the server ───

/// The cover's words: what the server needs, the status line, the buttons
/// shown ("install", "dev", "check"), as crundi-notices.js outdated() for
/// the PC client with its updater.
pub fn cover_words(have: &str, needs: &str, u: &Value, looking: bool) -> (String, String, Vec<&'static str>) {
    let say = format!("This Crundi client is version {have}. This server needs version {needs} or newer.");
    let b = |k: &str| u.get(k).and_then(|x| x.as_bool()).unwrap_or(false);
    let st = |k: &str| u.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    // No updater in this build (a development build): the client's own way.
    if !b("packaged") { return (say, "Open the client\u{2019}s own update option, or install the newest client.".into(), vec![]); }
    if looking || b("checking") { return (say, "Checking for an update\u{2026}".into(), vec!["check"]); }
    if b("checkFailed") { return (say, "Could not check for an update.".into(), vec!["check"]); }
    let found = b("available") || b("downloaded") || b("downloading");
    // The version the server needs may be a dev build, which a client following production releases is never offered.
    let offer_dev = !found && needs.contains('-') && st("channel") != "dev";
    let v = st("version");
    let status = if b("downloaded") { format!("Version {v} is ready to install.") }
        else if b("downloading") { format!("Downloading the update: {}%", u.get("percent").and_then(|x| x.as_u64()).unwrap_or(0)) }
        else if b("available") { format!("Version {v} is available.") }
        else if offer_dev { "The version this server needs is a dev build, and this client follows production releases only. Switch it to dev builds to get the update.".into() }
        else { "No newer client was found yet. If the server was only just updated, the client build may still be on its way: check again in a few minutes.".into() };
    let mut btns = vec![];
    if b("available") || b("downloaded") { btns.push("install"); }
    if offer_dev { btns.push("dev"); }
    btns.push("check");
    (say, status, btns)
}

pub struct Notices { st: Entity<NoteState>, _sub: Subscription }

impl Render for Notices {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let s = self.st.read(cx);
        let Some((have, needs)) = s.outdated.clone() else { return div().into_any_element() };
        crundi_core::driver::rendered("update-required");
        let (say, status, btns) = cover_words(&have, &needs, &s.upd, s.looking);
        let st = self.st.clone();
        let mut acts = div().flex().flex_col().gap(T::S_3);
        for k in &btns {
            let b = match *k {
                "install" => w::primary("update-install", "Install update").on_click(|_, _, _| { crate::lifecycle::updater("install"); }),
                "dev" => w::primary("update-dev", "Switch to dev builds").on_click(|_, _, _| { crate::lifecycle::set_channel(true); crate::lifecycle::updater("channel"); }),
                _ => {
                    let st = st.clone();
                    w::button("update-check", "Check for update").on_click(move |_, _, cx| st.update(cx, |s, cx| look(s, cx)))
                }
            };
            acts = acts.child(crate::signin::wide(b));
        }
        // The page before the app, over everything (.ar-in--over): it takes every press.
        div().id("update-required").occlude().absolute().top_0().left_0().size_full().bg(T::bg0())
            .flex().flex_col().items_center().justify_center().gap(T::S_8).overflow_y_scroll().py(T::S_6).px(T::S_4)
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .child(w::sign_in_mark())
            .child(div().flex().flex_col().gap(T::S_3).w(AR_COL).max_w_full().min_w_0()
                .child(ar_title("Update required"))
                .child(ar_p(&say))
                .child(ar_p(&status))
                .child(acts))
            .into_any_element()
    }
}

struct NoticesHandle(Entity<Notices>);
impl Global for NoticesHandle {}

/// The cover's layer (made the first time), over the signed-in tree and the sign-in alike.
pub fn layer(cx: &mut App) -> AnyView {
    if let Some(h) = cx.try_global::<NoticesHandle>() { return h.0.clone().into(); }
    let st = state(cx);
    listen(&st, cx);
    let e = cx.new(|cx| Notices { _sub: cx.observe(&st, |_, _, cx| cx.notify()), st });
    cx.set_global(NoticesHandle(e.clone()));
    e.into()
}

// ─── A new app version ───

/// The strip's notice: its words, tone, action, and the state it is for.
#[derive(Clone, Debug, PartialEq)]
pub struct SyncNote { pub key: String, pub text: String, pub tone: &'static str, pub action: &'static str }

/// The updater's state as the strip says it (today's words), or None.
pub fn sync_note(u: &Value) -> Option<SyncNote> {
    let b = |k: &str| u.get(k).and_then(|x| x.as_bool()).unwrap_or(false);
    let st = |k: &str| u.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let v = st("version");
    let n = |key: String, text: String, tone, action| Some(SyncNote { key, text, tone, action });
    if b("downloaded") { return n(format!("ready {v}"), format!("Crundi {v} is ready to install."), "info", "Restart & Install"); }
    if b("downloading") { return n(format!("down {v}"), format!("Downloading the update: {}%", u.get("percent").and_then(|x| x.as_u64()).unwrap_or(0)), "info", ""); }
    let failed = st("failed");
    if !failed.is_empty() && b("available") { return n(format!("failed {v}"), format!("The update could not be downloaded: {failed}"), "bad", "Try again"); }
    if b("available") {
        // The words of its prompt (updater.rs prompt_download).
        let text = if st("channel") == "dev" { if v.contains('-') { format!("Dev build Crundi {v} is available.") } else { format!("A production release, Crundi {v}, is available.") } } else { format!("Crundi {v} is available.") };
        return n(format!("avail {v}"), text, "info", "Download & Install");
    }
    None
}

/// The new version's notice (`provide`d by the strip itself).
struct Update { st: Entity<NoteState>, _sub: Subscription }

/// The updater's state to say now: not one that was put away.
fn update_note(s: &NoteState) -> Option<SyncNote> { sync_note(&s.upd).filter(|n| n.key != s.put_away) }

impl Render for Update {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let Some(n) = update_note(self.st.read(cx)) else { return div().into_any_element() };
        crundi_core::driver::rendered("update-note");
        let (tone, icon) = match (n.tone, n.action) {
            ("bad", _) => (w::Tone::Bad, Ico::AlertCircle),
            (_, "") => (w::Tone::Info, Ico::Download),
            _ => (w::Tone::Info, Ico::Refresh),
        };
        let st = self.st.clone();
        let key = n.key.clone();
        let mut note = w::notice("update-note", tone, n.text.clone()).icon(icon)
            .close(move |_, cx| { let k = key.clone(); st.update(cx, |s, cx| { s.put_away = k; cx.notify(); }); });
        if !n.action.is_empty() { note = note.action(n.action, None, |_, _| { crate::lifecycle::updater("install"); }); }
        div().w_full().max_w(T::SHL_NOTICE_W).mx_auto().child(note).into_any_element()
    }
}

// ─── The notices' place ───

/// A card in the place is at most this wide where it is not one line
/// (kid.css `.kid-card`, settings.css `.st-due`).
const NARROW_W: Pixels = px(460.);

/// Where a notice stands and what is under it, read by the notices as they
/// draw and in `shows`.
struct Room { wide: bool, page: &'static str }
struct RoomHandle(Entity<Room>);
impl Global for RoomHandle {}
fn room(cx: &mut App) -> Entity<Room> {
    if let Some(h) = cx.try_global::<RoomHandle>() { return h.0.clone(); }
    let e = cx.new(|_| Room { wide: true, page: "" });
    cx.set_global(RoomHandle(e.clone()));
    e
}

/// There is room for one line (`@container shl-notices (min-width: 720px)`).
/// Every notice is drawn again when this changes.
pub fn wide(cx: &App) -> bool { cx.try_global::<RoomHandle>().is_none_or(|h| h.0.read(cx).wide) }

/// How wide a card in the place is at most.
pub fn max_w(cx: &App) -> Pixels { if wide(cx) { T::SHL_NOTICE_W } else { NARROW_W } }

/// The page of Settings that is open under the place ("" for none): one that
/// says the same as a notice stands in for it (the web's `data-page`).
pub fn page(cx: &App) -> &'static str { cx.try_global::<RoomHandle>().map_or("", |h| h.0.read(cx).page) }

/// Settings says which of its pages is open under the place ("" for none).
pub fn set_page(cx: &mut App, page: &'static str) {
    room(cx).update(cx, |r, cx| if r.page != page { r.page = page; cx.notify(); });
}

/// Put a notice in the place, once, at the area's start. `order`: the lower
/// one stands above (the new version's is 0). `view` draws it, as high as it
/// is and at most `max_w` wide, and tells its own changes with `cx.notify`;
/// then `shows` is asked again whether it is there at all. Only a notice that
/// changed is drawn again, not the others beside it.
pub fn provide<V: Render>(cx: &mut App, key: &'static str, order: i32, view: &Entity<V>, shows: impl Fn(&App) -> bool + 'static) {
    let (view, strip) = (view.clone(), strip_of(cx));
    strip.update(cx, |s, cx| {
        let me = cx.weak_entity();
        let slot = cx.new(|_| Slot { key, view: view.clone().into(), strip: me });
        let sub = cx.observe(&view, |s: &mut Strip, _, cx| s.look(cx));
        s.list.retain(|p| p.key != key);
        s.list.push(Placed { key, order, slot, shows: std::rc::Rc::new(shows), on: false, height: None, _sub: sub });
        s.list.sort_by_key(|p| p.order);
        s.look(cx);
    });
}

/// The notices there now, from the top (the driver, the tests).
pub fn shown(cx: &App) -> Vec<&'static str> {
    let Some(s) = cx.try_global::<StripHandle>() else { return vec![] };
    let s = s.0.read(cx);
    if s.st.read(cx).outdated.is_some() { return vec![]; }
    s.list.iter().filter(|p| p.on).map(|p| p.key).collect()
}

struct Placed {
    key: &'static str,
    order: i32,
    slot: Entity<Slot>,
    shows: std::rc::Rc<dyn Fn(&App) -> bool>,
    on: bool,
    /// As high as it was drawn last: a cached view takes its size from its
    /// style, and cached it is not drawn again with the one beside it.
    height: Option<Pixels>,
    _sub: Subscription,
}

pub struct Strip { st: Entity<NoteState>, list: Vec<Placed>, _subs: [Subscription; 2] }

impl Strip {
    /// Which ones are there now; drawn when that is another answer.
    fn look(&mut self, cx: &mut Context<Self>) {
        let mut news = false;
        for p in &mut self.list {
            let on = (p.shows)(cx);
            news |= std::mem::replace(&mut p.on, on) != on;
        }
        if news { cx.notify(); }
    }
    /// The height one took: not the one it was placed at, so it is placed again.
    fn measured(&mut self, key: &'static str, h: Pixels, cx: &mut Context<Self>) {
        if let Some(p) = self.list.iter_mut().find(|p| p.key == key && p.height != Some(h)) { p.height = Some(h); cx.notify(); }
    }
}

impl Render for Strip {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let is_wide = wide(cx);
        // (Its width is known before the first notice comes.)
        let strip = div().id("shl-notices").relative().flex_none().w_full().min_w_0().child(canvas(move |b, _, cx| {
            let now = b.size.width - T::S_3 * 2. >= T::SHL_NOTICE_W;
            if now != is_wide { cx.defer(move |cx| room(cx).update(cx, |r, cx| if r.wide != now { r.wide = now; cx.notify(); })); }
        }, |_, _, _, _| {}).absolute().top_0().left_0().w_full().h_0());
        // Covered: nothing under it says anything.
        if self.st.read(cx).outdated.is_some() || !self.list.iter().any(|p| p.on) { return strip; }
        crundi_core::driver::rendered("shl-notices");
        strip.flex().flex_col().gap(T::S_2).px(T::S_3).py(T::S_2).children(self.list.iter().filter(|p| p.on).map(|p| match p.height {
            Some(h) => p.slot.clone().cached(StyleRefinement::default().w_full().h(h).flex_none()).into_any_element(),
            None => p.slot.clone().into_any_element(),
        }))
    }
}

/// A notice in its place, which tells how high it is.
struct Slot { key: &'static str, view: AnyView, strip: WeakEntity<Strip> }

impl Render for Slot {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let (key, strip) = (self.key, self.strip.clone());
        div().relative().w_full().min_w_0().flex_none().child(self.view.clone()).child(canvas(move |b, _, cx| {
            let h = b.size.height;
            // (After the drawing: a notify while the window draws is not heard.)
            if strip.upgrade().is_some_and(|s| s.read(cx).list.iter().any(|p| p.key == key && p.height != Some(h))) {
                cx.defer(move |cx| { let _ = strip.update(cx, |s, cx| s.measured(key, h, cx)); });
            }
        }, |_, _, _, _| {}).absolute().inset_0())
    }
}

struct StripHandle(Entity<Strip>);
impl Global for StripHandle {}

fn strip_of(cx: &mut App) -> Entity<Strip> {
    if let Some(h) = cx.try_global::<StripHandle>() { return h.0.clone(); }
    let (st, room) = (state(cx), room(cx));
    let e = cx.new(|cx| Strip {
        list: vec![],
        _subs: [cx.observe(&st, |_, _, cx| cx.notify()), cx.observe(&room, |s: &mut Strip, _, cx| {
            for p in &s.list { let v = p.slot.read(cx).view.entity_id(); App::notify(cx, v); }
            s.look(cx);
        })],
        st: st.clone(),
    });
    cx.set_global(StripHandle(e.clone()));
    let update = cx.new(|cx| Update { _sub: cx.observe(&st, |_, _, cx| cx.notify()), st: st.clone() });
    provide(cx, "update", 0, &update, move |cx| update_note(st.read(cx)).is_some());
    e
}

/// The strip between the tab bar and the page (made the first time).
pub fn strip(cx: &mut App) -> AnyView { strip_of(cx).into() }

#[cfg(test)]
mod tests {
    use super::{cover_words, sync_note};
    use serde_json::json;

    #[test]
    fn the_cover_says_what_the_updater_found() {
        let (say, st, b) = cover_words("1.21.10", "1.23.0", &json!({ "packaged": true, "available": true, "version": "1.23.1" }), false);
        assert_eq!(say, "This Crundi client is version 1.21.10. This server needs version 1.23.0 or newer.");
        assert_eq!(st, "Version 1.23.1 is available.");
        assert_eq!(b, ["install", "check"]);
        assert_eq!(cover_words("1", "2", &json!({ "packaged": true }), true).1, "Checking for an update\u{2026}");
        assert_eq!(cover_words("1", "2", &json!({ "packaged": true, "downloading": true, "percent": 42 }), false).1, "Downloading the update: 42%");
        // A dev build the server needs, a production client: switch.
        let (_, st, b) = cover_words("1.22.0", "1.23.0-dev.4", &json!({ "packaged": true, "channel": "production" }), false);
        assert!(st.starts_with("The version this server needs is a dev build"));
        assert_eq!(b, ["dev", "check"]);
        assert!(cover_words("1", "2", &json!({ "packaged": true }), false).1.starts_with("No newer client was found yet."));
        // A development build has no updater: the client's own way, no buttons.
        let (_, st, b) = cover_words("0.1.0", "1.23.0", &json!({}), false);
        assert_eq!(st, "Open the client\u{2019}s own update option, or install the newest client.");
        assert!(b.is_empty());
    }

    #[test]
    fn the_strip_says_the_updater_state_in_todays_words() {
        assert_eq!(sync_note(&json!({})), None);
        let a = sync_note(&json!({ "available": true, "version": "9.0.0", "channel": "production" })).unwrap();
        assert_eq!((a.text.as_str(), a.action), ("Crundi 9.0.0 is available.", "Download & Install"));
        assert_eq!(sync_note(&json!({ "available": true, "version": "9.1.0-dev.2", "channel": "dev" })).unwrap().text, "Dev build Crundi 9.1.0-dev.2 is available.");
        let d = sync_note(&json!({ "available": true, "downloading": true, "percent": 30, "version": "9.0.0" })).unwrap();
        assert_eq!((d.text.as_str(), d.action), ("Downloading the update: 30%", ""));
        let r = sync_note(&json!({ "available": true, "downloaded": true, "version": "9.0.0" })).unwrap();
        assert_eq!((r.text.as_str(), r.action), ("Crundi 9.0.0 is ready to install.", "Restart & Install"));
        let f = sync_note(&json!({ "available": true, "failed": "sha512 checksum mismatch", "version": "9.0.0" })).unwrap();
        assert_eq!((f.text.as_str(), f.tone, f.action), ("The update could not be downloaded: sha512 checksum mismatch", "bad", "Try again"));
        // Another state is another notice: one put away comes back with the next.
        assert_ne!(a.key, r.key);
    }

    // The place, in a window of its own.
    use super::*;
    use core::prelude::v1::test;
    use gpui::{TestAppContext, VisualTestContext};

    struct Note { name: &'static str, lines: usize, on: bool }
    impl Render for Note {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            crundi_core::driver::rendered(self.name);
            div().w_full().max_w(max_w(cx)).mx_auto().h(px(20. * self.lines as f32))
        }
    }
    // Where the page starts, as it was last laid out (gpui's `debug_bounds`
    // are not kept in a release build, which is what CI tests).
    thread_local! { static PAGE_TOP: std::cell::Cell<Option<Pixels>> = const { std::cell::Cell::new(None) }; }
    /// What the shell puts under the tab bar.
    struct Page(AnyView);
    impl Render for Page {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            div().size_full().flex().flex_col().child(self.0.clone()).child(div().flex_1().w_full()
                .child(gpui::canvas(|b, _, _| PAGE_TOP.set(Some(b.top())), |_, _, _, _| {}).size_full()))
        }
    }
    fn note(cx: &mut TestAppContext, name: &'static str, order: i32) -> Entity<Note> {
        cx.update(|cx| {
            let e = cx.new(|_| Note { name, lines: 1, on: false });
            let v = e.clone();
            provide(cx, name, order, &e, move |cx| v.read(cx).on);
            e
        })
    }
    fn top(cx: &mut VisualTestContext) -> Pixels { cx.run_until_parked(); PAGE_TOP.get().unwrap() }
    fn drawn(name: &str) -> u64 { crundi_core::driver::renders()[name].as_u64().unwrap_or(0) }

    #[gpui::test]
    fn the_place_has_no_height_when_empty_and_draws_one_notice_alone(cx: &mut TestAppContext) {
        let (low, high) = (note(cx, "t-low", 20), note(cx, "t-high", 10));
        let (_, cx) = cx.add_window_view(|_, cx| Page(strip(cx)));
        cx.simulate_resize(size(px(1000.), px(600.)));
        assert_eq!((top(cx), cx.update(|_, cx| shown(cx).len())), (px(0.), 0), "no height when empty");
        assert_eq!(drawn("t-low"), 0);
        // One comes: a line of 20 between two of 8. The other above it.
        low.update(cx, |n, cx| { n.on = true; cx.notify(); });
        assert_eq!(top(cx), px(36.));
        high.update(cx, |n, cx| { n.on = true; cx.notify(); });
        assert_eq!(top(cx), px(64.));
        assert_eq!(cx.update(|_, cx| shown(cx)), ["t-high", "t-low"], "the lower order stands above, however late it came");
        // One that changes is drawn alone, and gets the room it now needs.
        let (a, b) = (drawn("t-high"), drawn("t-low"));
        high.update(cx, |n, cx| { n.lines = 3; cx.notify(); });
        assert_eq!(top(cx), px(104.));
        high.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert!(drawn("t-high") > a);
        assert!(drawn("t-low") <= b + 1, "the other is not drawn with it");
        let b = drawn("t-low");
        for _ in 0..5 { high.update(cx, |_, cx| cx.notify()); cx.run_until_parked(); }
        assert_eq!(drawn("t-low"), b, "nor ever again");
        // Gone: no height, and no room kept for it.
        low.update(cx, |n, cx| { n.on = false; cx.notify(); });
        high.update(cx, |n, cx| { n.on = false; cx.notify(); });
        assert_eq!(top(cx), px(0.));
    }

    #[gpui::test]
    fn one_line_each_from_720_wide(cx: &mut TestAppContext) {
        let a = note(cx, "t-width", 10);
        let (_, cx) = cx.add_window_view(|_, cx| Page(strip(cx)));
        cx.simulate_resize(size(px(744.), px(600.)));
        cx.run_until_parked();
        assert_eq!(cx.update(|_, cx| (wide(cx), max_w(cx))), (true, px(720.)));
        a.update(cx, |n, cx| { n.on = true; cx.notify(); });
        cx.run_until_parked();
        let n = drawn("t-width");
        cx.simulate_resize(size(px(743.), px(600.)));
        cx.run_until_parked();
        assert_eq!(cx.update(|_, cx| (wide(cx), max_w(cx))), (false, px(460.)));
        assert!(drawn("t-width") > n, "it is drawn for the room it has now");
    }

    #[gpui::test]
    fn the_new_version_stays_the_first_and_can_be_put_away(cx: &mut TestAppContext) {
        let a = note(cx, "t-first", 1);
        a.update(cx, |n, cx| { n.on = true; cx.notify(); });
        cx.update(|cx| {
            set_update(cx, &json!({ "available": true, "version": "9.0.0", "channel": "production" }));
        });
        cx.run_until_parked();
        cx.update(|cx| {
            assert_eq!(shown(cx), ["update", "t-first"]);
            let st = state(cx);
            let key = update_note(st.read(cx)).unwrap().key;
            st.update(cx, |s, cx| { s.put_away = key; cx.notify(); });
        });
        cx.run_until_parked();
        cx.update(|cx| {
            assert_eq!(shown(cx), ["t-first"]);
            // Its next state is another notice.
            set_update(cx, &json!({ "available": true, "version": "9.0.0", "downloaded": true }));
        });
        cx.run_until_parked();
        // A page that says the same as a notice: asked again when it opens.
        cx.update(|cx| { assert_eq!(shown(cx), ["update", "t-first"]); assert_eq!(page(cx), ""); set_page(cx, "kid"); assert_eq!(page(cx), "kid"); });
    }
}
