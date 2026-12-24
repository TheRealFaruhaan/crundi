//! What the window says over the app, whatever is open under it
//! (app/vendor/crundi-notices.js; docs/build/redesign-8.md section 10):
//!
//! - **Too old for the server** (`outdated`): a 426 `client_too_old` from
//!   any call (crundi_core::outdated) covers the whole window, signed in or
//!   not: the mark, "Update required", the server's versions, what the
//!   updater found, and its buttons (Install update, Switch to dev builds,
//!   Check for update). The layer is empty, and takes no pointer, otherwise.
//! - **A new app version** (`sync`): a notice in the shell's strip between
//!   the tab bar and the page (.shl-notices), one line where there is room,
//!   no height while empty: the updater's states in today's words, its
//!   action, and Not now (back with the next state).
//!
//! The updater lives in the desktop area: it sends its state here
//! (`set_update`) and takes its commands through lifecycle::updater.

use crate::signin::{ar_p, ar_title, wide, AR_COL};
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
            if first { let _ = weak.update(cx, |s, cx| look(s, cx)); }
        }
    }).detach();
    // One already seen before the hook was set.
    if let Some(body) = crundi_core::outdated::get() {
        let pair = crundi_core::outdated::versions(&body, &crate::lifecycle::version());
        e.update(cx, |s, cx| { s.outdated = Some(pair); look(s, cx); });
    }
    e
}

/// The cover's look for an update (its `look`): asked of the updater quietly.
fn look(s: &mut NoteState, cx: &mut Context<NoteState>) {
    s.looking = true;
    s.saw_checking = false;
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
    let note = sync_note(&s.upd).filter(|n| n.key != s.put_away).map(|n| serde_json::json!({ "text": n.text, "action": n.action, "tone": n.tone }));
    serde_json::json!({ "outdated": cover, "update": note })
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
            acts = acts.child(wide(b));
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

pub struct Strip { st: Entity<NoteState>, _sub: Subscription }

impl Render for Strip {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let s = self.st.read(cx);
        // Covered: nothing under it says anything.
        let note = if s.outdated.is_some() { None } else { sync_note(&s.upd).filter(|n| n.key != s.put_away) };
        let Some(n) = note else { return div().id("shl-notices").into_any_element() };
        crundi_core::driver::rendered("shl-notices");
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
        div().id("shl-notices").flex().flex_none().min_w_0().px(T::S_3).py(T::S_2)
            .child(div().w_full().max_w(T::SHL_NOTICE_W).child(note))
            .into_any_element()
    }
}

struct StripHandle(Entity<Strip>);
impl Global for StripHandle {}

/// The strip between the tab bar and the page (made the first time).
pub fn strip(cx: &mut App) -> AnyView {
    if let Some(h) = cx.try_global::<StripHandle>() { return h.0.clone().into(); }
    let st = state(cx);
    let e = cx.new(|cx| Strip { _sub: cx.observe(&st, |_, _, cx| cx.notify()), st });
    cx.set_global(StripHandle(e.clone()));
    e.into()
}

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
}
