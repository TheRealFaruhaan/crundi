//! What a panel window may show (docs/build/redesign-8-windows.md 3.8): one
//! gate for the whole client. A panel window asks it before it draws a panel
//! (W-B), and Shut draws an empty `--bg0` with nothing else, so a mistake in
//! the order of things still shows nothing.
//!
//! Two parts. The shell's own is read from its state when asked, so it is
//! never behind it: signed out, the server screen, or this client too old
//! for the server (S5, S6) shut it. The lock's is set by the PC lock and kid
//! mode (S1 to S4, W-B) through `set_lock`, before they tell anyone else.
//! A lost connection (S7) shuts nothing: the last content stays.

use gpui::*;

/// Open: as always. ReadOnly: in sight, but no press, wheel or key reaches
/// it (the PC locked with its screen visible, S2). Shut: nothing of a panel
/// is drawn, and panel windows are closed (S1, S3 to S6).
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug, Default)]
pub enum Gate { #[default] Open, ReadOnly, Shut }

struct Lock(Gate);
impl Global for Lock {}

/// Who hears the gate move (the panel windows: window.rs `sync_gate`).
#[derive(Default)]
struct Hooks(Vec<std::rc::Rc<dyn Fn(&mut App)>>);
impl Global for Hooks {}

/// `f` runs each time the gate moves by the lock's part (the shell's own
/// part moves with the session, which its hearers observe).
pub fn on_change(cx: &mut App, f: impl Fn(&mut App) + 'static) { cx.default_global::<Hooks>().0.push(std::rc::Rc::new(f)); }

/// The lock's and kid mode's part (desktop's pclock and kidlock), set before
/// they tell anyone else of their change: the hearers run at once.
pub fn set_lock(g: Gate, cx: &mut App) {
    if cx.try_global::<Lock>().is_some_and(|l| l.0 == g) { return; }
    let was = gate(cx);
    cx.set_global(Lock(g));
    if gate(cx) != was { hear(cx); }
}

/// The shell's own part moved without a session change (too old, S6): the
/// hearers run.
pub fn moved(cx: &mut App) { hear(cx); }

fn hear(cx: &mut App) {
    let hooks = cx.try_global::<Hooks>().map(|h| h.0.clone()).unwrap_or_default();
    for h in hooks { h(cx); }
}

/// Whether the lock's part is known yet (the lock's state asked of the
/// server after sign-in): until then a client that may start locked opens
/// no panel window (S4).
struct Known(bool);
impl Global for Known {}

/// The lock's state is known now (once per sign-in; the hearers run).
pub fn set_known(cx: &mut App) {
    if cx.try_global::<Known>().is_some_and(|k| k.0) { return; }
    cx.set_global(Known(true));
    hear(cx);
}

/// Signed out: the next sign-in's lock is not known yet.
pub fn forget_known(cx: &mut App) { if cx.try_global::<Known>().is_some_and(|k| k.0) { cx.set_global(Known(false)); } }

pub fn lock_known(cx: &App) -> bool { cx.try_global::<Known>().is_some_and(|k| k.0) }

/// The gate now: the stricter of the lock's part and the shell's own.
pub fn gate(cx: &App) -> Gate {
    let lock = cx.try_global::<Lock>().map_or(Gate::Open, |l| l.0);
    let own = match crate::try_stores(cx) {
        None => Gate::Shut,
        Some(s) => { let se = s.session.read(cx); of_session(se.signed_in(), se.server_over, crundi_core::outdated::get().is_some()) }
    };
    lock.max(own)
}

/// The shell's own part: signed in, not on the server screen, not too old.
fn of_session(signed_in: bool, server_screen: bool, too_old: bool) -> Gate {
    if !signed_in || server_screen || too_old { Gate::Shut } else { Gate::Open }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn the_stricter_part_wins() {
        assert_eq!(of_session(true, false, false), Gate::Open);
        assert_eq!(of_session(false, false, false), Gate::Shut, "signed out (S5)");
        assert_eq!(of_session(true, true, false), Gate::Shut, "the server screen (S6)");
        assert_eq!(of_session(true, false, true), Gate::Shut, "too old (S6)");
        assert_eq!(Gate::ReadOnly.max(Gate::Open), Gate::ReadOnly, "locked, screen visible (S2)");
        assert_eq!(Gate::ReadOnly.max(Gate::Shut), Gate::Shut);
    }

    #[gpui::test]
    fn the_lock_sets_its_part(cx: &mut gpui::TestAppContext) {
        cx.update(|cx| {
            // No stores yet (before the app made them): shut.
            assert_eq!(gate(cx), Gate::Shut);
            set_lock(Gate::ReadOnly, cx);
            assert_eq!(cx.global::<Lock>().0, Gate::ReadOnly);
        });
    }
}
