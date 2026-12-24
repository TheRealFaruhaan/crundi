//! The panel with no run going: Start, the earlier runs, the triggers.

use super::super::{act, list::{did_not_load, run_row_view}, parts::{self, btn, note, RunRow}, store::{self, Leaf, Shared}};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::*;

/// The panel with no run going.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Idle { pub(super) failed: String, pub(super) trig_failed: String, pub(super) earlier: Shared<Vec<RunRow>>, pub(super) earlier_open: bool, pub(super) triggers: Shared<Vec<RunRow>>, pub(super) triggers_open: bool, pub(super) triggers_loaded: bool }

/// The panel with no run going, placed by the area's `Screen` (layout: its one leaf).
pub struct PanelLeaf(Entity<Leaf<Idle>>);
impl PanelLeaf {
    pub fn new(cx: &mut App) -> Entity<PanelLeaf> {
        let h = store::handles(cx);
        let idle = Leaf::new("factory-panel", &h.shown.idle, &h.fields, panel_idle, cx);
        cx.new(|_| PanelLeaf(idle))
    }
}
impl Render for PanelLeaf {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().child(Leaf::full(&self.0)) }
}

fn panel_idle(u: &Idle, _: &mut parts::P, _: &mut Window, _: &mut Context<parts::P>) -> AnyElement {
    let (earlier, eopen, triggers, topen, tloaded) = (&u.earlier, u.earlier_open, &u.triggers, u.triggers_open, u.triggers_loaded);
    if !u.failed.is_empty() { return div().size_full().p(T::SP_12).child(did_not_load("fx-panel-failed", "runs", &u.failed, "panel-retry")).into_any_element(); }
    let mut d = div().id("fx-panel").flex().flex_col().size_full().min_h_0().overflow_y_scroll().p(T::SP_12).gap(T::SP_10)
        .child(note("note", "A factory is a team of Claude employees, run by a Manager, that takes a large piece of work from start to finish in its own worktree. One runs at a time per project."))
        .child(div().child(btn("fx-panel-start", "Start a factory", Some(IconName::Play), "primary", true, false).on_click(|_, _, cx| act("panel-start", "", "", cx))));
    if !earlier.is_empty() {
        d = d.child(w::disclosure("fx-earlier", format!("Earlier runs ({})", earlier.len()), eopen).on_click(|_, _, cx| act("earlier-open", "", "", cx)));
        if eopen {
            let mut l = div().flex().flex_col().gap(T::SP_8);
            for (i, r) in earlier.iter().enumerate() { let id = r.id.clone(); l = l.child(run_row_view(("fx-earlier-run", i), r, false, move |cx| act("open-run", &id, "", cx))); }
            d = d.child(l);
        }
    }
    if tloaded || !u.trig_failed.is_empty() {
        let t = format!("Triggers{}: start a run by itself", if triggers.is_empty() || !tloaded { String::new() } else { format!(" ({})", triggers.len()) });
        d = d.child(div().pt(T::SP_2).child(w::disclosure("fx-triggers", t, topen).on_click(|_, _, cx| act("triggers-open", "", "", cx))));
        if topen {
            let mut l = div().flex().flex_col().gap(T::SP_8);
            if !u.trig_failed.is_empty() { l = l.child(did_not_load("fx-triggers-failed", "triggers", &u.trig_failed, "panel-retry")); }
            else if triggers.is_empty() { l = l.child(note("note", "Start a factory at a time of day, when a kanban card enters a column, or when a webhook is called (CI, an issue tracker). The change request is filled in from the card or the call.")); }
            for (i, r) in triggers.iter().enumerate() { let id = r.id.clone(); l = l.child(run_row_view(("fx-trigger", i), r, false, move |cx| act("trigger", &id, "", cx))); }
            l = l.child(div().child(btn("fx-add-trigger", "Add a trigger", Some(IconName::Plus), "", true, false).on_click(|_, _, cx| act("trigger", "", "", cx))));
            d = d.child(l);
        }
    }
    d.into_any_element()
}
