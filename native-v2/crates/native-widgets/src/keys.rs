//! The keys of a group (a choice's segments and pills, the stars, the
//! swatches, tabs), as CrundiDS's roving groups: Tab reaches one of it, the
//! arrows, Home and End move the focus round it and never choose; Enter or
//! Space chooses.

use gpui::*;
use std::cell::RefCell;
use std::rc::Rc;

/// A group's focus handles, kept by the view that draws it.
#[derive(Clone, Default)]
pub struct Group(Rc<RefCell<Vec<FocusHandle>>>);

impl Group {
    fn grown(&self, n: usize, cx: &mut App) { let mut v = self.0.borrow_mut(); while v.len() < n { v.push(cx.focus_handle()); } }
    /// The one Tab reaches: that which has the keys, else the chosen one.
    pub fn stop(&self, on: usize, window: &Window) -> usize { self.0.borrow().iter().position(|h| h.is_focused(window)).unwrap_or(on) }
    /// The handle of the one chosen, to give it the keys.
    pub fn at(&self, on: usize, cx: &mut App) -> FocusHandle { self.grown(on + 1, cx); self.0.borrow()[on].clone() }
    #[cfg(test)]
    pub fn focused(&self, window: &Window) -> Option<usize> { self.0.borrow().iter().position(|h| h.is_focused(window)) }

    /// One of `n`; `stop`: which of them Tab reaches (none of a group that is off).
    pub fn item(&self, d: Stateful<Div>, i: usize, n: usize, stop: Option<usize>, cx: &mut App) -> Stateful<Div> {
        self.grown(n, cx);
        let Some(stop) = stop else { return d.tab_stop(false) };
        let all = self.0.clone();
        let mine = all.borrow()[i].clone().tab_stop(i == stop.min(n - 1));
        d.track_focus(&mine).on_key_down(move |e: &KeyDownEvent, window, cx| {
            let to = match e.keystroke.key.as_str() { "left" | "up" => (i + n - 1) % n, "right" | "down" => (i + 1) % n, "home" => 0, "end" => n - 1, _ => return };
            if e.keystroke.modifiers.modified() { return; }
            cx.stop_propagation();
            let h = all.borrow()[to].clone();
            h.focus(window, cx);
        })
    }
}
