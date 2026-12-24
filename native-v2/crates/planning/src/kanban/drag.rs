//! Drag to move: a press on a card, the pointer past a few px, where it
//! would land, the release; the scroll at the edges while a card is held.

use super::{acts::move_to, board, refresh, sizes::DRAG_AFTER, with, Drag, DragNow, Here, Press};
use crundi_widgets as w;
use gpui::*;
use std::rc::Rc;

fn drag_with<R>(h: &Here, cx: &mut App, f: impl FnOnce(&mut Drag) -> R) -> R { h.drag.update(cx, |d, cx| { let r = f(d); cx.notify(); r }) }

/// A press on a card arms a drag; one on a control of it, or on a subtask
/// (its own drag), does not.
pub(crate) fn press(h: &Here, id: &str, title: &str, at: Point<Pixels>, cx: &mut App) {
    let (x, y) = (f32::from(at.x), f32::from(at.y));
    let card = {
        let mut b = h.boxes.borrow_mut();
        b.rest_press = None;
        // (The click of this press is its own, however soon after a drag.)
        b.drag_ended = None;
        if b.controls.iter().any(|(t, _, c)| t == id && c.has(x, y)) { return; }
        b.cards.iter().find(|(_, c, _)| c == id).map(|x| x.2).unwrap_or_default()
    };
    drag_with(h, cx, |d| d.press = Some(Press { id: id.into(), title: title.into(), at, card }));
}

/// The pointer moved while a card is held: past a few px it is a drag.
pub(crate) fn pointer_move(h: &Here, p: Point<Pixels>, cx: &mut App) {
    let (x, y) = (f32::from(p.x), f32::from(p.y));
    let started = {
        let d = h.drag.read(cx);
        if d.drag.is_none() {
            let Some(pr) = d.press.as_ref() else { return };
            if (p.x - pr.at.x).abs() <= DRAG_AFTER && (p.y - pr.at.y).abs() <= DRAG_AFTER { return; }
            Some(DragNow { id: pr.id.clone(), title: pr.title.clone(), grab: (f32::from(pr.at.x) - pr.card.x, f32::from(pr.at.y) - pr.card.y), w: pr.card.w, h: pr.card.h, x, y })
        } else { None }
    };
    if started.is_some() && with(&h.st, cx, |k| k.clip.take().is_some()) { refresh(&h.st, cx); }
    let (cols, folds, all_open) = { let k = h.st.read(cx); (k.cols.clone(), k.folds.clone(), h.boxes.borrow().cols_wide) };
    let boxes = h.boxes.clone();
    h.drag.update(cx, |d, cx| {
        if let Some(n) = started { d.drag = Some(n); d.target = None; }
        let Some(dg) = d.drag.as_mut() else { return };
        dg.x = x; dg.y = y;
        let id = dg.id.clone();
        let b = boxes.borrow();
        d.target = board::drop_target_in(&cols, &b.cols, &b.cards, |k| !all_open && folds.contains(k), &id, x, y);
        cx.notify();
    });
}

/// A card held near the edge of what scrolls it (the board sideways, a
/// column's or the stacked board's list) scrolls it: the web's wbScrollTick,
/// for the board's own drag (F225). A press on a card at rest (card_el.rs)
/// starts only this drag, never a GPUI one, so `w::edge_scroll` (which
/// follows GPUI drags: a live card's, a file's) doesn't see it. This follows
/// the Drag entity and runs the same ramp (`w::edge_step` every
/// `w::EDGE_TICK`) while the held card's pointer is in the 60 px band; while
/// a GPUI drag is on, `w::edge_scroll` does it instead (never both). The
/// view it's made in is notified when the scroller moved.
pub(crate) fn own_edge<V: 'static>(drag: &Entity<Drag>, s: w::Scroller, bounds: impl Fn() -> Bounds<Pixels> + 'static, x: bool, y: bool, cx: &mut Context<V>) -> Subscription {
    const BAND: f32 = 60.;
    let running = Rc::new(std::cell::Cell::new(false));
    let bounds: Rc<dyn Fn() -> Bounds<Pixels>> = Rc::new(bounds);
    let at = |d: &Entity<Drag>, cx: &App| d.read(cx).drag.as_ref().map(|g| point(px(g.x), px(g.y)));
    cx.observe(drag, move |_, d, cx| {
        if running.get() || cx.has_active_drag() { return; }
        let Some(p) = at(&d, cx) else { return };
        let b = bounds();
        let (l, r, t, bt) = (f32::from(b.left()), f32::from(b.right()), f32::from(b.top()), f32::from(b.bottom()));
        let (px_, py_) = (f32::from(p.x), f32::from(p.y));
        let band = b.contains(&p) && ((x && (px_ > r - BAND || px_ < l + BAND)) || (y && (py_ > bt - BAND || py_ < t + BAND)));
        if !band { return; }
        running.set(true);
        let (running, bounds, s, view) = (running.clone(), bounds.clone(), s.clone(), cx.entity_id());
        cx.spawn(async move |_, cx| {
            loop {
                cx.background_executor().timer(w::EDGE_TICK).await;
                let go = cx.update(|cx| {
                    if cx.has_active_drag() { return false; }
                    let Some(p) = at(&d, cx) else { return false };
                    let (band, moved) = w::edge_step(&s, bounds(), p, x, y);
                    if moved { cx.notify(view); }
                    band
                });
                if !go { break; }
            }
            running.set(false);
        }).detach();
    })
}

/// A release anywhere lets go of card `id` if it is the one held: a press,
/// moves and the release in one frame (a quick flick onto a terminal) end
/// before the overlay listens for the release, and the press would stay
/// armed (the next move would drag the card).
pub(crate) fn release(h: &Here, id: &str, cx: &mut App) {
    let mine = { let d = h.drag.read(cx); d.press.as_ref().is_some_and(|p| p.id == id) || d.drag.as_ref().is_some_and(|g| g.id == id) };
    if mine { pointer_up(h, cx); }
}

pub(crate) fn pointer_up(h: &Here, cx: &mut App) {
    h.boxes.borrow_mut().pressing = false;
    if { let d = h.drag.read(cx); d.press.is_none() && d.drag.is_none() } { return; }
    let (d, t) = drag_with(h, cx, |k| { k.press = None; (k.drag.take(), k.target.take()) });
    if d.is_some() { h.boxes.borrow_mut().drag_ended = Some(std::time::Instant::now()); }
    if let (Some(d), Some(t)) = (d, t) { move_to(&h.st, &d.id, &t.status, t.index, cx); }
}
