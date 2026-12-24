//! The pointer on the map: presses, what it is on, an idea dragged to
//! another place (or carried to a chat).

use super::*;
use crate::util::{after, in_window};
use crundi_theme::T;
use gpui::*;
use serde_json::json;
use std::time::{Duration, Instant};
use tree::{DropAt, Target};

/// A press outside the map (the toolbar, anywhere else in the app) lets go
/// of the ring and of a Delete warning (the web's document pointerdown).
pub(crate) fn press_outside(cx: &mut App) {
    let had = with(cx, |s| !s.sel.is_empty() || !s.del_armed.is_empty());
    if !had { return; }
    disarm_now(cx);
    clear_sel(cx);
    redraw(cx);
}

/// A press is held on an idea (its moves and its release are taken
/// window-wide: a drag may leave the map).
pub(crate) fn pressing(cx: &App) -> bool { cx.try_global::<Handle>().is_some_and(|h| h.0.read(cx).press.is_some()) }

pub(super) fn canvas_press(window: &mut Window, cx: &mut App) {
    disarm_now(cx);
    if with(cx, |s| s.draft.is_some()) { end_draft(window, cx); }
    if with(cx, |s| s.edit.is_some()) { finish_edit(true, window, cx); }
    clear_sel(cx);
    redraw(cx);
}

/// A press on an idea (window coordinates): a click or the start of a drag.
pub(super) fn node_down(id: &str, x: f32, y: f32, cx: &mut App) {
    with(cx, |s| s.press = Some(Press { id: id.to_string(), x, y, moved: false }));
}

/// The press let go over an idea: the end of a drag, or a click.
pub(super) fn node_up(id: &str, clicks: usize, window: &mut Window, cx: &mut App) {
    if with(cx, |s| !s.drag_id.is_empty()) { drag_end(true, window, cx); return; }
    let p = with(cx, |s| s.press.take());
    if p.is_some_and(|p| p.id == id && !p.moved) { node_click(id, clicks, window, cx); }
}

/// One click edits an idea in place, two open its details (the edit waits
/// a moment for a second click).
pub(super) fn node_click(id: &str, clicks: usize, window: &mut Window, cx: &mut App) {
    if with(cx, |s| s.last_drag.is_some_and(|t| t.elapsed() <= Duration::from_millis(300))) { return; }
    if with(cx, |s| s.edit.as_deref() == Some(id)) { return; }
    disarm_now(cx);
    if with(cx, |s| s.draft.is_some()) { end_draft(window, cx); }
    let g_ = with(cx, |s| { s.click_gen += 1; s.click_gen });
    if clicks >= 2 {
        if with(cx, |s| s.edit.is_some()) { finish_edit(true, window, cx); }
        // (One not saved yet has no details: its words are all there is.)
        if with(cx, |s| s.nodes.iter().any(|n| n.id == id && n.pending)) { start_edit(id, window, cx); return; }
        if with(cx, |s| !s.d_open) { open_detail(id, window, cx); }
        return;
    }
    let id = id.to_string();
    after(cx, 240, move |window, cx| {
        if with(cx, |s| s.click_gen != g_) { return; }
        if with(cx, |s| s.lay.get(&id).is_some()) { start_edit(&id, window, cx); }
    });
}

/// The pointer over an idea: a long one opens up to show all of it.
pub(super) fn hover(r: &Row, on: bool, clamped: bool, cx: &mut App) {
    let changed = with(cx, |s| {
        if !s.drag_id.is_empty() { return false; }
        let before = s.hover.as_ref().map(|h| h.id.clone());
        if on { if clamped && s.edit.as_deref() != Some(r.id.as_str()) { s.hover = Some(r.clone()); } }
        else if s.hover.as_ref().is_some_and(|h| h.id == r.id) { s.hover = None; }
        s.hover.as_ref().map(|h| h.id.clone()) != before
    });
    // Only the map is drawn again, and only when what is hovered changed:
    // the pointer crosses ideas all the time while the map scrolls, and a
    // refresh of the window drew every pane again each time (the owner, 19 Nov).
    if changed { redraw(cx); }
}

/// The press moving over the canvas (window coordinates): a drag once it
/// has gone sp-6 from where it started.
pub(crate) fn pointer_move(x: f32, y: f32, window: &mut Window, cx: &mut App) {
    let Some(p) = with(cx, |s| s.press.clone()) else { return };
    let (sx, sy) = scroll_now(cx);
    let (z, ox, oy) = with(cx, |s| (s.zoom.max(0.01), s.canvas_x, s.canvas_y));
    let (ux, uy) = ((x - ox - sx) / z, (y - oy - sy) / z);
    if !p.moved {
        let far = f32::from(T::SP_6);
        if (x - p.x).abs() <= far && (y - p.y).abs() <= far { return; }
        let Some(r) = with(cx, |s| s.rows.iter().find(|r| r.id == p.id && r.kind == "node").cloned()) else { return };
        if r.pending || with(cx, |s| s.edit.as_deref() == Some(p.id.as_str())) { return; }
        let (px0, py0) = ((p.x - ox - sx) / z, (p.y - oy - sy) / z);
        with(cx, |s| {
            if let Some(pp) = s.press.as_mut() { pp.moved = true; }
            s.grab_x = px0 - r.x;
            s.grab_y = py0 - (r.y - r.h / 2.0).max(f32::from(T::SP_4));
            s.drag_text = r.text.clone();
        });
        drag_start(&p.id, window, cx);
    }
    with(cx, |s| { s.drag_wx = x; s.drag_wy = y; });
    drag_move(ux, uy, cx);
    redraw(cx);
}

/// The press let go off an idea: the end of a drag, if one.
pub(crate) fn pointer_up(window: &mut Window, cx: &mut App) {
    if with(cx, |s| !s.drag_id.is_empty()) { drag_end(true, window, cx); }
    with(cx, |s| s.press = None);
}

/// The press let go outside the map (over a chat, a terminal, another
/// pane): the drag ends and nothing moves (a chat or terminal under it
/// takes the idea's id through the shared drag layer).
pub(crate) fn release_outside(window: &mut Window, cx: &mut App) {
    if with(cx, |s| !s.drag_id.is_empty()) { with(cx, |s| { s.target = None; s.want.clear(); s.want_gen += 1; }); drag_end(false, window, cx); }
    with(cx, |s| s.press = None);
}

pub(super) fn drag_start(id: &str, window: &mut Window, cx: &mut App) {
    if with(cx, |s| s.edit.is_some()) { finish_edit(true, window, cx); }
    if with(cx, |s| s.draft.is_some()) { end_draft(window, cx); }
    clear_sel(cx);
    with(cx, |s| { s.target = None; s.want.clear(); s.want_gen += 1; s.drag_id = id.to_string(); s.hover = None; s.drags += 1; });
    render(window, cx);
}

pub(super) fn drop_key(t: &Option<(Option<String>, usize)>) -> String { t.as_ref().map(|(p, i)| format!("{}#{i}", p.clone().unwrap_or_default())).unwrap_or_default() }

pub(super) fn drag_move(x: f32, y: f32, cx: &mut App) {
    let id = with(cx, |s| { s.drag_x = x; s.drag_y = y; s.drag_id.clone() });
    if id.is_empty() { return; }
    let nw = dims().node;
    let t = with(cx, |s| tree::drop_target(&s.nodes, &s.lay, nw, &id, x, y));
    // Under an idea that is not saved there is nowhere for the server to put it.
    let t = match &t {
        Target::Child(p) | Target::Sib(Some(p), _) if with(cx, |s| s.nodes.iter().any(|n| n.id == *p && n.pending)) => Target::Back,
        _ => t,
    };
    let (target, show) = match t {
        Target::Stay => return,
        Target::Back => (None, None),
        Target::Sib(p, i) => (Some(Target::Sib(p.clone(), i)), Some((p, i))),
        other => (Some(other), None),
    };
    let outline_changed = with(cx, |s| {
        let was = matches!(&s.target, Some(Target::Child(_))).then(|| s.target.clone());
        s.target = target.clone();
        was != matches!(&target, Some(Target::Child(_))).then(|| target.clone())
    });
    if outline_changed { in_window_later(cx); }
    // The gap opens once a new place has been held for a moment.
    let k = drop_key(&show);
    if with(cx, |s| s.want == k) { return; }
    let g_ = with(cx, |s| { s.want = k.clone(); s.want_gen += 1; s.want_gen });
    after(cx, 70, move |window, cx| {
        if with(cx, |s| s.want_gen != g_ || s.drag_id.is_empty()) { return; }
        let now = with(cx, |s| drop_key(&s.drop.as_ref().map(|d| (d.parent.clone(), d.index))));
        if now == k { return; }
        with(cx, |s| {
            let h = s.heights.get(&id).copied().unwrap_or(40.0);
            s.drop = show.map(|(p, i)| DropAt { parent: p, index: i, drag: id.clone(), h });
        });
        render(window, cx);
    });
}

/// Lay out again once this event is done (from where the window is busy).
pub(super) fn in_window_later(cx: &mut App) { cx.defer(|cx| in_window(cx, render)); }

pub(super) fn drag_end(commit: bool, window: &mut Window, cx: &mut App) {
    let id = with(cx, |s| std::mem::take(&mut s.drag_id));
    let t = with(cx, |s| { s.last_drag = Some(Instant::now()); s.want.clear(); s.want_gen += 1; s.drop = None; s.press = None; s.target.take() });
    let Some(t) = t.filter(|_| commit && !id.is_empty()) else { render(window, cx); return };
    // Put it there at once, then tell the server and take its word.
    let (parent, index) = match &t { Target::Root => (None, None), Target::Child(p) => (Some(p.clone()), None), Target::Sib(p, i) => (p.clone(), Some(*i)), _ => { render(window, cx); return; } };
    let place = with(cx, |s| index.map(|i| save::place(&s.nodes, &id, parent.as_deref(), i).0));
    with(cx, |s| {
        if tree::apply_move(&mut s.nodes, &id, parent.as_deref(), index) { if let Some(p) = &parent { s.collapsed.remove(p); } }
    });
    render(window, cx);
    let mut body = json!({ "action": "moveNode", "id": id, "parentId": parent });
    if let Some(i) = place { body["index"] = json!(i); }
    post(body, cx, |_, _, cx| load(cx));
}
