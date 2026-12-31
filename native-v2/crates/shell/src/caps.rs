//! What the server can do (docs/build/redesign-8-2.md 3.2): one list, the
//! handshake's capabilities, read at sign-in and again on every reconnect
//! (the server may have been updated meanwhile). `has` is None while it is
//! not known, so nothing flashes "This server does not support it".
//!
//! A reconnect keeps the list it had while it asks; a handshake that fails
//! leaves what is known as it is. An area that draws by a capability
//! observes [entity]: it is notified only when the list changed.

use gpui::*;

#[derive(Default)]
pub struct Caps {
    list: Option<Vec<String>>,
    /// Each ask's number: an answer to an older ask (or one from before a
    /// sign-out) is dropped.
    turn: u64,
    /// The live link as last told (None: not since sign-in), so the first
    /// connection after a sign-in is not taken for a reconnect.
    online: Option<bool>,
    /// The last handshake failed while nothing was known: what waits on the list decides without it.
    failed: bool,
}

struct Handle(Entity<Caps>);
impl Global for Handle {}

/// The list's entity (observe it to hear a change).
pub fn entity(cx: &mut App) -> Entity<Caps> {
    if let Some(h) = cx.try_global::<Handle>() { return h.0.clone(); }
    let e = cx.new(|_| Caps::default());
    cx.set_global(Handle(e.clone()));
    e
}

/// Whether the server has this capability: None while not known.
pub fn has(cx: &App, name: &str) -> Option<bool> {
    cx.try_global::<Handle>().and_then(|h| h.0.read(cx).list.as_ref().map(|l| l.iter().any(|c| c == name)))
}

/// The handshake failed and nothing is known: whoever waits for the list goes on without it.
pub fn failed(cx: &App) -> bool { cx.try_global::<Handle>().is_some_and(|h| { let c = h.0.read(cx); c.list.is_none() && c.failed }) }

/// The whole list (None while not known).
pub fn list(cx: &App) -> Option<Vec<String>> { cx.try_global::<Handle>().and_then(|h| h.0.read(cx).list.clone()) }

/// Ask the server (GET /api/handshake); what is known stays until it answers.
pub fn load(cx: &mut App) {
    let e = entity(cx);
    let turn = e.update(cx, |c, _| { c.turn += 1; c.turn });
    crate::call(cx, |api| api.get("/api/handshake"), move |r, cx| {
        let list = r.ok().and_then(|hs| hs.pointer("/server/capabilities").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()));
        answered(cx, turn, list);
    });
}

/// The handshake's answer to ask `turn` (None: it failed; what is known stays).
pub fn answered(cx: &mut App, turn: u64, list: Option<Vec<String>>) {
    let e = entity(cx);
    e.update(cx, |c, cx| {
        if c.turn != turn { return; }
        let Some(list) = list else {
            // Failed with nothing known: told, so nothing waits for it forever (what is known stays otherwise).
            if c.list.is_none() && !c.failed { c.failed = true; cx.notify(); }
            return;
        };
        c.failed = false;
        if c.list.as_ref() != Some(&list) { c.list = Some(list); cx.notify(); }
    });
}

/// The live link went up or down: up again after being down is a
/// reconnect, and the list is asked for again.
pub fn link(cx: &mut App, on: bool) {
    let e = entity(cx);
    let again = e.update(cx, |c, _| { let again = on && c.online == Some(false); c.online = Some(on); again });
    if again { load(cx); }
}

/// Signed out (or another server): nothing is known.
pub fn clear(cx: &mut App) {
    let e = entity(cx);
    e.update(cx, |c, cx| {
        c.turn += 1;
        c.online = None;
        c.failed = false;
        if c.list.take().is_some() { cx.notify(); }
    });
}

/// The number of the ask under way (a test answers it).
pub fn turn(cx: &App) -> u64 { cx.try_global::<Handle>().map_or(0, |h| h.0.read(cx).turn) }

#[cfg(test)]
mod tests {
    use super::{answered, clear, entity, has, link, turn};
    use gpui::TestAppContext;
    use std::{cell::Cell, rc::Rc};

    /// Unknown until the handshake answers; there; gone after a reconnect
    /// to a server without it; an answer to an older ask, or a failed one,
    /// changes nothing; sign-out forgets it.
    #[gpui::test]
    fn unknown_there_and_gone_after_a_reconnect(cx: &mut TestAppContext) {
        let told = Rc::new(Cell::new(0));
        let t = told.clone();
        let e = cx.update(|cx| entity(cx));
        let _o = cx.update(|cx| cx.observe(&e, move |_, _| t.set(t.get() + 1)));
        assert_eq!(cx.update(|cx| has(cx, "chat-effort")), None, "not known before the handshake");
        // The sign-in's ask (load() bumps the turn; no server here, so as it would).
        let first = cx.update(|cx| { e.update(cx, |c, _| c.turn += 1); turn(cx) });
        cx.update(|cx| answered(cx, first, Some(vec!["chat-effort".into(), "chat-times".into()])));
        assert_eq!(cx.update(|cx| (has(cx, "chat-effort"), has(cx, "pc-pull"))), (Some(true), Some(false)));
        assert_eq!(told.get(), 1);
        // The same list again: nobody is told.
        cx.update(|cx| answered(cx, first, Some(vec!["chat-effort".into(), "chat-times".into()])));
        assert_eq!(told.get(), 1);
        // The first connection after a sign-in is no reconnect; down is not either.
        cx.update(|cx| { link(cx, true); link(cx, false); });
        assert_eq!(cx.update(|cx| turn(cx)), first);
        // Up again: a reconnect asks again (link(true) would call the server: by hand here).
        let second = cx.update(|cx| { e.update(cx, |c, _| { c.online = Some(true); c.turn += 1; }); turn(cx) });
        // Meanwhile it still says what it knew; a late answer to the first ask
        // is dropped, a failed one leaves it.
        cx.update(|cx| { answered(cx, first, Some(vec![])); answered(cx, second, None); });
        assert_eq!(cx.update(|cx| has(cx, "chat-effort")), Some(true));
        // The updated server no longer has it.
        cx.update(|cx| answered(cx, second, Some(vec!["chat-times".into()])));
        assert_eq!(cx.update(|cx| has(cx, "chat-effort")), Some(false));
        assert_eq!(told.get(), 2);
        cx.update(|cx| clear(cx));
        assert_eq!(cx.update(|cx| has(cx, "chat-times")), None);
        assert_eq!(told.get(), 3);
        // An answer from before the sign-out is dropped.
        cx.update(|cx| answered(cx, second, Some(vec!["chat-times".into()])));
        assert_eq!(cx.update(|cx| has(cx, "chat-times")), None);
        // A handshake that fails with nothing known says so (who waits for it goes on); the next answer clears it.
        let third = cx.update(|cx| { e.update(cx, |c, _| c.turn += 1); turn(cx) });
        cx.update(|cx| answered(cx, third, None));
        assert!(cx.update(|cx| super::failed(cx)));
        assert_eq!(told.get(), 4);
        cx.update(|cx| answered(cx, third, Some(vec!["worktrees".into()])));
        assert!(!cx.update(|cx| super::failed(cx)));
    }
}
