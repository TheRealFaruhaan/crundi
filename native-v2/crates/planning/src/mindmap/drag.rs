//! The pointer on the map: presses, what it is on, an idea dragged to
//! another place (or carried to a chat).

use super::*;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use std::time::{Duration, Instant};
use tree::{DropAt, Target};

/// Let go of the chosen idea and of a Delete that waits.
pub(crate) fn press_outside(at: &At, cx: &mut App) { disarm(at, cx); clear_sel(at, cx); }

/// A press outside the map: elsewhere in the app it lets go of the chosen
/// idea; in the map's own bar and details, a menu or a dialog, only of a
/// Delete that waits.
pub(super) fn pressed_out(at: &At, p: Point<Pixels>, cx: &mut App) {
    let ours = at.read(cx).place.borrow().contains(&p) || w::modal_open(cx) || w::menu_opener(cx).is_some() || !w::ask_props(cx).is_null();
    if ours { disarm(at, cx) } else { press_outside(at, cx) }
}

/// A press is held on an idea (its moves and its release are taken
/// window-wide: a drag may leave the map).
pub(crate) fn pressing(at: &At, cx: &App) -> bool { at.read(cx).press.is_some() }

pub(super) fn canvas_press(at: &At, window: &mut Window, cx: &mut App) {
    if at.read(cx).draft.is_some() { end_draft(at, window, cx); }
    if at.read(cx).edit.is_some() { finish_edit(at, true, window, cx); }
    press_outside(at, cx);
}

/// A press on an idea (window coordinates): a click or the start of a drag.
/// Another one than the chosen lets go of that, as it is pressed.
pub(super) fn node_down(at: &At, id: &str, x: f32, y: f32, cx: &mut App) {
    disarm(at, cx);
    at.update(cx, |m, _| m.press = Some(Press { id: id.to_string(), x, y, moved: false }));
}

/// The press let go over an idea: the end of a drag, or a click.
pub(super) fn node_up(at: &At, id: &str, clicks: usize, window: &mut Window, cx: &mut App) {
    if !at.read(cx).drag_id.is_empty() { return drag_end(at, true, window, cx); }
    let p = at.update(cx, |m, _| m.press.take());
    if p.is_some_and(|p| p.id == id && !p.moved) { node_click(at, id, clicks, window, cx); }
}

/// One click edits an idea in place, two open its details (the edit waits
/// a moment for a second click).
pub(super) fn node_click(at: &At, id: &str, clicks: usize, window: &mut Window, cx: &mut App) {
    { let m = at.read(cx); if m.last_drag.is_some_and(|t| t.elapsed() <= Duration::from_millis(300)) || m.edit.as_deref() == Some(id) { return; } }
    disarm(at, cx);
    if at.read(cx).draft.is_some() { end_draft(at, window, cx); }
    let mine = at.update(cx, |m, _| { m.click_gen += 1; m.click_gen });
    if clicks >= 2 {
        if at.read(cx).edit.is_some() { finish_edit(at, true, window, cx); }
        return open_detail(at, id, window, cx);
    }
    let id = id.to_string();
    after(at, cx, 240, move |at, window, cx| if at.read(cx).click_gen == mine && at.read(cx).lay.get(&id).is_some() { start_edit(at, &id, window, cx); });
}

/// The press moving over the canvas (window coordinates): a drag once it
/// has gone 6 from where it started.
pub(crate) fn pointer_move(at: &At, x: f32, y: f32, window: &mut Window, cx: &mut App) {
    let Some(p) = at.read(cx).press.clone() else { return };
    let (sx, sy) = scroll_now(at, cx);
    let on_map = |x: f32, y: f32, m: &M| { let z = m.zoom.max(0.01); ((x - m.canvas_x + sx) / z, (y - m.canvas_y + sy) / z) };
    if !p.moved {
        if (x - p.x).abs() <= 6. && (y - p.y).abs() <= 6. { return; }
        let ok = at.update(cx, |m, _| {
            let Some(r) = m.rows.iter().find(|r| r.id == p.id && r.kind == "node" && !r.sending).cloned() else { return false };
            if m.edit.as_deref() == Some(p.id.as_str()) { return false; }
            let (px, py) = on_map(p.x, p.y, m);
            if let Some(pp) = m.press.as_mut() { pp.moved = true; }
            (m.grab_x, m.grab_y, m.drag_text) = (px - r.x, py - (r.y - r.h / 2.), r.text);
            true
        });
        if !ok { return; }
        drag_start(at, &p.id, window, cx);
    }
    let (ux, uy) = at.update(cx, |m, cx| { (m.drag_x, m.drag_y) = (x, y); cx.notify(); on_map(x, y, m) });
    drag_move(at, ux, uy, cx);
}

/// The press let go off an idea: the end of a drag, if one.
pub(crate) fn pointer_up(at: &At, window: &mut Window, cx: &mut App) {
    if !at.read(cx).drag_id.is_empty() { drag_end(at, true, window, cx); }
    at.update(cx, |m, _| m.press = None);
}

/// The press let go outside the map (over a chat, a terminal, another
/// pane): the drag ends and nothing moves (a chat or terminal under it
/// takes the idea's id through the shared drag layer).
pub(crate) fn release_outside(at: &At, window: &mut Window, cx: &mut App) {
    if !at.read(cx).drag_id.is_empty() { drag_end(at, false, window, cx); }
    at.update(cx, |m, _| m.press = None);
}

fn drag_start(at: &At, id: &str, window: &mut Window, cx: &mut App) {
    if at.read(cx).edit.is_some() { finish_edit(at, true, window, cx); }
    if at.read(cx).draft.is_some() { end_draft(at, window, cx); }
    clear_sel(at, cx);
    at.update(cx, |m, _| { m.target = None; m.want.clear(); m.want_gen += 1; m.drag_id = id.to_string(); m.drags += 1; });
    render(at, window, cx);
}

fn drop_key(t: &Option<(Option<String>, usize)>) -> String { t.as_ref().map(|(p, i)| format!("{}#{i}", p.clone().unwrap_or_default())).unwrap_or_default() }

fn drag_move(at: &At, x: f32, y: f32, cx: &mut App) {
    let id = at.read(cx).drag_id.clone();
    if id.is_empty() { return; }
    let (target, show) = match with(at, cx, |s| tree::drop_target(&s.d.nodes, &s.m.lay, &id, x, y)) {
        Target::Stay => return,
        Target::Back => (None, None),
        Target::Sib(p, i) => (Some(Target::Sib(p.clone(), i)), Some((p, i))),
        other => (Some(other), None),
    };
    if at.read(cx).target != target { at.update(cx, |m, _| m.target = target); marked(at, cx); }
    // The gap opens once a new place has been held for a moment.
    let k = drop_key(&show);
    if at.read(cx).want == k { return; }
    let mine = at.update(cx, |m, _| { m.want = k.clone(); m.want_gen += 1; m.want_gen });
    after(at, cx, 70, move |at, window, cx| {
        let m = at.read(cx);
        if m.want_gen != mine || m.drag_id.is_empty() || drop_key(&m.drop.as_ref().map(|d| (d.parent.clone(), d.index))) == k { return; }
        at.update(cx, |m, _| {
            let h = m.heights.get(&id).copied().unwrap_or(sizes::MIN_H).round().max(sizes::DROP_H);
            m.drop = show.map(|(p, i)| DropAt { parent: p, index: i, drag: id.clone(), h });
        });
        render(at, window, cx);
    });
}

fn drag_end(at: &At, commit: bool, window: &mut Window, cx: &mut App) {
    let (id, t) = at.update(cx, |m, _| {
        (m.last_drag, m.drop, m.press) = (Some(Instant::now()), None, None);
        m.want.clear();
        m.want_gen += 1;
        (std::mem::take(&mut m.drag_id), m.target.take())
    });
    // Put it there at once, then tell the server and take its word.
    match t.filter(|_| commit && !id.is_empty()) {
        Some(Target::Root) => { put(at, &id, None, None, cx); }
        Some(Target::Child(p)) => { put(at, &id, Some(&p), None, cx); }
        Some(Target::Sib(p, i)) => { put(at, &id, p.as_deref(), Some(i), cx); }
        _ => {}
    }
    render(at, window, cx);
    let_go(cx);
}

/// Move an idea there; what it went under shows what is under it.
pub(super) fn put(at: &At, id: &str, parent: Option<&str>, index: Option<usize>, cx: &mut App) {
    if move_to(id, parent, index, cx) { if let Some(p) = parent { at.update(cx, |m, _| m.collapsed.remove(p)); } }
}

/// The drag's clone hangs in the window, over any pane.
pub(super) fn lift() -> Vec<BoxShadow> { T::shadow_float() }
