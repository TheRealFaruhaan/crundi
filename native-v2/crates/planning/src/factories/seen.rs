//! What is on show, and what is read again when: the window in front, the tab
//! and the panel in view, and the events of the last moments gathered into one
//! read (redesign-8-4a.md 5).

use super::{list::show_tab_view, model::s, panel::panel_load, parts, run, store::with};
use gpui::*;
use serde_json::Value;

// ─── The window in front ───

/// Crundi's window as the last screen placed in it saw it: hidden, minimised
/// or behind another, nothing here ticks or reads (as Git's: workspace's
/// git/poll.rs); come back to, it reads once.
struct Front { window: Option<AnyWindowHandle>, active: bool, visible: bool }
impl Default for Front { fn default() -> Self { Front { window: None, active: true, visible: true } } }
impl Global for Front {}

/// The window can be seen (as far as the system says), and is the active one.
/// (With none placed yet: it is about to be. Closed to the tray: neither.)
pub(super) fn front(cx: &mut App) -> (bool, bool) {
    let f = cx.default_global::<Front>();
    let (w, on) = (f.window, (f.visible, f.visible && f.active));
    if w.is_some_and(|w| !cx.windows().contains(&w)) { (false, false) } else { on }
}
pub(crate) fn in_front(cx: &mut App) -> bool { front(cx).1 }

/// The window as it is now.
pub(super) fn look(window: &Window, cx: &mut App) {
    let was = in_front(cx);
    let (window, active, visible) = (window.window_handle(), window.is_window_active(), window.is_visible());
    *cx.default_global::<Front>() = Front { window: Some(window), active, visible };
    if was == in_front(cx) { return; }
    // (The workbench may be the one that places the panel now.)
    cx.defer(|cx| {
        run::sync_ticks(cx);
        // What came meanwhile is in the next answer.
        if in_front(cx) { with(cx, |s| s.due.run = true); read_due(cx); }
    });
}

// ─── The tab, the panel ───

pub(crate) fn tab_visible(cx: &mut App) -> bool { with(cx, |s| s.cur_tab == "factories") }

/// The panel is in the workbench on show. Never call it while the workbench draws.
pub(crate) fn panel_visible(cx: &mut App) -> bool {
    if with(cx, |s| s.cur_tab != "workbench") { return false; }
    #[cfg(test)]
    if super::save_tests::PLACED.get() { return true; }
    crundi_workbench::workbench(cx).map(|wb| wb.update(cx, |w, _| w.mosaic().keys().iter().any(|k| k == "panel:factory"))).unwrap_or(false)
}

// ─── What the events ask for ───

/// What to read again: the tab's page, the run on show, the panel's lists.
#[derive(Clone, Copy, Default, PartialEq, Debug)]
pub struct Due { pub(super) page: bool, pub(super) run: bool, pub(super) panel: bool }

/// A burst of events is one read, this long after the first.
const GATHER_MS: u64 = 250;

/// The web's runEvent(): what listens and is on show reads again, once for a
/// burst. The library's own changes (the editor's autosave, about every 1.2 s)
/// change no run: with one on show they are nothing to it.
pub(super) fn run_event(d: &Value, cx: &mut App) {
    let (id, p) = (s(d, "id"), s(d, "project").to_lowercase());
    let lib = s(d, "kind") == "factories";
    let loose = lib && p.is_empty();
    let (sub, view, mine, live) = with(cx, |s| (s.tab.sub.clone(), s.tab.view.clone(), s.panel.project.clone(), s.panel.active.clone()));
    let shown = run::run_id(cx);
    // A run of a kept project, its view put away: it follows in the background (no drawing).
    if !lib && !p.is_empty() && p != mine {
        if let Some(r) = super::panel::away_run(&p, cx).filter(|r| id.is_empty() || r.read(cx).v.id() == id) { super::view::follow_away(&r, cx); }
    }
    let due = Due {
        page: tab_visible(cx) && sub.is_empty() && ((view == "runs" && !loose) || (view == "library" && lib)),
        run: !lib && run::placed(cx) && (id.is_empty() || id == shown),
        panel: panel_visible(cx) && !(loose && live.is_some()) && (p.is_empty() || p == mine || (!id.is_empty() && live.as_deref() == Some(&id))),
    };
    if due == Due::default() { return; }
    let first = with(cx, |s| { let d = &mut s.due; (d.page, d.run, d.panel) = (d.page || due.page, d.run || due.run, d.panel || due.panel); !std::mem::replace(&mut s.due_on, true) });
    if first { parts::after(cx, GATHER_MS, |cx| { with(cx, |s| s.due_on = false); read_due(cx); }); }
}

/// Read again what is due and on show; with the window out of sight it waits
/// until it is back.
fn read_due(cx: &mut App) {
    if !front(cx).0 { return; }
    let due = with(cx, |s| std::mem::take(&mut s.due));
    if due.page && tab_visible(cx) && with(cx, |s| s.tab.sub.is_empty()) { show_tab_view(cx); }
    if due.run && run::placed(cx) { run::fetch(cx); }
    if due.panel && panel_visible(cx) { panel_load(cx); }
}
