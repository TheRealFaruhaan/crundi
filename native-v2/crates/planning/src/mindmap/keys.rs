//! The map's keys: with no box open, while an idea is typed, while one is
//! edited; the ring they move and the two presses of Delete.

use super::*;
use crate::util::{after, truthy};
use gpui::*;
use gpui_component::input::{Enter, Escape, IndentInline, OutdentInline, SelectToNextWordEnd, SelectToPreviousWordStart};
use serde_json::json;
use tree::Node;

/// The keys go to the canvas (a closed text box takes them with it).
pub(super) fn focus_canvas(window: &mut Window, cx: &mut App) {
    if let Some(f) = with(cx, |s| s.ui.as_ref().map(|u| u.canvas.clone())) { f.focus(window, cx); }
}

pub(super) fn draft_focused(window: &Window, cx: &App) -> bool { cx.try_global::<Handle>().map(|h| h.0.read(cx)).and_then(|s| s.ui.as_ref()).is_some_and(|u| u.draft.focus_handle(cx).is_focused(window)) }

pub(super) fn edit_focused(window: &Window, cx: &App) -> bool { cx.try_global::<Handle>().map(|h| h.0.read(cx)).and_then(|s| s.ui.as_ref()).is_some_and(|u| u.edit.focus_handle(cx).is_focused(window)) }

pub(super) fn canvas_focused(window: &Window, cx: &App) -> bool { cx.try_global::<Handle>().map(|h| h.0.read(cx)).and_then(|s| s.ui.as_ref()).is_some_and(|u| u.canvas.is_focused(window)) }

// Tab and Shift+Tab on the map (the ring on an idea: a new idea under it, or
// beside it). The window's root binds Tab to "focus next", and bindings win
// over key-down handlers, so the map binds them in its own, deeper context.
actions!(mindmap, [MapTab, MapBackTab]);

pub(crate) const MAP_CONTEXT: &str = "Mindmap";

pub(super) fn select(id: &str, follow: bool, window: &mut Window, cx: &mut App) {
    let canvas = with(cx, |s| {
        if !s.del_armed.is_empty() && s.del_armed != id { disarm(s); }
        s.sel = id.to_string();
        if !id.is_empty() { s.anchor = id.to_string(); }
        if s.del_armed.is_empty() { s.ring_warn = false; }
        place_ring(s);
        s.draft.is_none() && s.edit.is_none()
    });
    if canvas { focus_canvas(window, cx); }
    if follow { scroll_to(id, cx); }
    redraw(cx);
}

pub(super) fn clear_sel(cx: &mut App) {
    with(cx, |s| { if !s.sel.is_empty() { s.anchor = std::mem::take(&mut s.sel); } place_ring(s); });
}

pub(super) fn disarm(s: &mut M) { s.del_armed.clear(); s.del_gen += 1; }

pub(super) fn disarm_now(cx: &mut App) { with(cx, |s| { disarm(s); s.ring_warn = false; s.ring_msg.clear(); }); }

/// Delete with the ring on an idea: the first press warns, a second while
/// it is amber deletes it and everything under it.
pub(super) fn delete_key(window: &mut Window, cx: &mut App) {
    let id = with(cx, |s| s.sel.clone());
    let Some(n) = with(cx, |s| s.nodes.iter().find(|x| x.id == id).cloned()) else { return };
    if on_its_way(&n) || with(cx, |s| s.lay.get(&id).is_none()) { return; }
    let gone = with(cx, |s| tree::subtree(&s.nodes, &id));
    if with(cx, |s| s.del_armed != id) {
        disarm_now(cx);
        let under = gone.len() - 1;
        let msg = format!("Press Delete again to delete {}", if under > 0 { format!("it and the {under}{} under it", if under == 1 { " idea" } else { " ideas" }) } else { "it".to_string() });
        let g_ = with(cx, |s| { s.del_armed = id.clone(); s.del_gen += 1; s.ring_msg = msg; s.ring_warn = true; s.del_gen });
        after(cx, 3000, move |_, cx| { if with(cx, |s| s.del_gen == g_) { disarm_now(cx); redraw(cx); } });
        redraw(cx);
        return;
    }
    disarm_now(cx);
    // Where the ring goes next: below on this level, else above, else the parent.
    let next = with(cx, |s| {
        let st = |d: &str| tree::step(&s.nodes, &s.hidden, &s.collapsed, &s.lay, &id, d).0;
        let n2 = st("down");
        if !n2.is_empty() { n2 } else { let u = st("up"); if !u.is_empty() { u } else { n.parent.clone().unwrap_or_default() } }
    });
    // What goes is kept until the answer: refused, the ideas under it that
    // are on no server come back where they were (A9).
    let removed: Vec<(usize, Node)> = with(cx, |s| {
        let r = s.nodes.iter().enumerate().filter(|(_, x)| gone.contains(&x.id)).map(|(i, x)| (i, x.clone())).collect();
        s.nodes.retain(|x| !gone.contains(&x.id));
        s.sel = if gone.contains(&next) { String::new() } else { next.clone() };
        r
    });
    render(window, cx);
    let sel = with(cx, |s| s.sel.clone());
    select(&sel, true, window, cx);
    // (One that was not saved is on no server.)
    if n.pending { return; }
    post(json!({ "action": "deleteNode", "id": id }), cx, move |d, window, cx| {
        if !truthy(&d["ok"]) { put_back(removed, window, cx); }
        load(cx);
    });
}

/// The delete question's words (the web's askDelete).
pub(super) fn delete_words(under: usize) -> String {
    if under == 0 { "Delete this idea?".into() } else { format!("Delete this idea and the {under} {} under it?", if under == 1 { "idea" } else { "ideas" }) }
}

/// A key as the map reads it: GPUI's name (and the driver's raw characters).
pub(crate) struct Key<'a> { pub key: &'a str, pub ctrl: bool, pub shift: bool, pub alt: bool }

impl Key<'_> {
    pub(super) fn dir(&self) -> Option<&'static str> { match self.key { "up" => Some("up"), "down" => Some("down"), "left" => Some("left"), "right" => Some("right"), _ => None } }
    pub(super) fn ret(&self) -> bool { self.key == "enter" }
    pub(super) fn tab(&self) -> bool { self.key == "tab" && !self.shift }
    pub(super) fn backtab(&self) -> bool { self.key == "tab" && self.shift }
    pub(super) fn esc(&self) -> bool { self.key == "escape" }
    pub(super) fn del(&self) -> bool { self.key == "delete" || self.key == "\u{7f}" }
    pub(super) fn plus(&self) -> bool { self.key == "+" || self.key == "=" }
    pub(super) fn minus(&self) -> bool { self.key == "-" || self.key == "_" || self.key == "\u{2212}" }
}

/// Ctrl+Shift and an arrow: walk the tree. An idea being edited is saved
/// and the editing moves along; a new idea being typed is kept if it has
/// words, then the walk goes on from it.
pub(super) fn mm_step(dir: &str, window: &mut Window, cx: &mut App) {
    let mut from = with(cx, |s| if !s.sel.is_empty() { s.sel.clone() } else if s.lay.get(&s.anchor).is_some() { s.anchor.clone() } else { String::new() });
    let mut was_editing = false;
    if let Some(e) = with(cx, |s| s.edit.clone()) { from = e; was_editing = true; finish_edit(true, window, cx); }
    else if let Some(dr) = with(cx, |s| s.draft.clone()) {
        let text = draft_text(cx);
        let origin = dr.after.clone().or(dr.parent.clone()).unwrap_or_default();
        if !text.trim().is_empty() { draft_commit("next", window, cx); from = with(cx, |s| s.draft.as_ref().and_then(|d| d.after.clone())).unwrap_or(origin); } else { from = origin; }
        end_draft(window, cx);
        was_editing = true;
    }
    let (to, unfold) = with(cx, |s| tree::step(&s.nodes, &s.hidden, &s.collapsed, &s.lay, &from, dir));
    if unfold { with(cx, |s| s.collapsed.remove(&from)); render(window, cx); }
    let at = if to.is_empty() { from } else { to };
    select(&at, true, window, cx);
    if was_editing && !at.is_empty() { start_edit(&at, window, cx); }
}

/// The map's keys with no text box open.
pub(super) fn map_key(k: &Key, window: &mut Window, cx: &mut App) -> bool {
    if k.ctrl && k.shift && !k.alt { if let Some(d) = k.dir() { mm_step(d, window, cx); return true; } }
    let (edit, draft, sel) = with(cx, |s| (s.edit.is_some(), s.draft.is_some(), s.sel.clone()));
    if k.del() && !k.alt && !k.ctrl && !edit && !draft && !sel.is_empty() { delete_key(window, cx); return true; }
    if with(cx, |s| !s.del_armed.is_empty()) { disarm_now(cx); redraw(cx); }
    if k.esc() && !edit && !draft && !sel.is_empty() { clear_sel(cx); redraw(cx); return true; }
    if k.ctrl && !k.alt && (k.plus() || k.minus()) { zoom_step(k.plus(), window, cx); return true; }
    if edit || draft || sel.is_empty() || k.alt { return false; }
    let Some(n) = with(cx, |s| s.nodes.iter().find(|x| x.id == sel).cloned()) else { return false };
    if on_its_way(&n) || with(cx, |s| s.lay.get(&sel).is_none()) { return false; }
    if n.pending && !(k.ret() && !k.shift && !k.ctrl) { return false; }
    if k.ret() && k.ctrl { start_draft(n.parent.clone(), Some(n.id.clone()), window, cx); return true; }
    if k.ctrl { return false; }
    if k.ret() && !k.shift { start_edit(&n.id, window, cx); return true; }
    if k.tab() || k.backtab() { tab_from(&n, k.backtab(), window, cx); return true; }
    if k.plus() || k.minus() {
        let has_kids = with(cx, |s| s.nodes.iter().any(|x| x.parent.as_deref() == Some(n.id.as_str())));
        let minus = k.minus();
        if !has_kids || with(cx, |s| s.collapsed.contains(&n.id)) == minus { return false; }
        with(cx, |s| if minus { s.collapsed.insert(n.id.clone()); } else { s.collapsed.remove(&n.id); });
        render(window, cx);
        return true;
    }
    false
}

/// A key for the map: the box with the keys decides which handler reads it.
pub(crate) fn key(k: &Key, window: &mut Window, cx: &mut App) -> bool {
    // Ctrl and + or −: zoom about the middle, while typing too (the web's).
    if k.ctrl && !k.alt && (k.plus() || k.minus()) && (draft_focused(window, cx) || edit_focused(window, cx) || canvas_focused(window, cx) || search_focused(window, cx)) {
        zoom_step(k.plus(), window, cx);
        return true;
    }
    if draft_focused(window, cx) && with(cx, |s| s.draft.is_some()) { return draft_key(k, window, cx); }
    if edit_focused(window, cx) && with(cx, |s| s.edit.is_some()) { return edit_key(k, window, cx); }
    if canvas_focused(window, cx) { return map_key(k, window, cx); }
    false
}

/// Tab: a new idea nested under this one; Shift+Tab: one at its parent's
/// level, after the parent (from the top: a new top-level idea).
pub(super) fn tab_from(n: &Node, back: bool, window: &mut Window, cx: &mut App) {
    let par = with(cx, |s| n.parent.as_ref().and_then(|p| s.nodes.iter().find(|x| &x.id == p).cloned()));
    if !back { start_draft(Some(n.id.clone()), None, window, cx); }
    else if let Some(p) = par { start_draft(p.parent.clone(), Some(p.id.clone()), window, cx); }
    else { start_draft(None, Some(n.id.clone()), window, cx); }
}

pub(super) fn draft_key(k: &Key, window: &mut Window, cx: &mut App) -> bool {
    if k.ctrl && k.shift && !k.alt { if let Some(d) = k.dir() { mm_step(d, window, cx); return true; } }
    if k.ret() && k.ctrl { draft_commit("next", window, cx); return true; }
    if k.ret() && !k.shift {
        // Save this one and stop adding, the ring left on it.
        let had = !draft_text(cx).trim().is_empty();
        if had { draft_commit("next", window, cx); }
        let saved = if had { with(cx, |s| s.draft.as_ref().and_then(|d| d.after.clone())) } else { None };
        end_draft(window, cx);
        if let Some(sv) = saved { select(&sv, false, window, cx); }
        return true;
    }
    if k.tab() { draft_commit("nested", window, cx); return true; }
    if k.backtab() { draft_commit("up", window, cx); return true; }
    if k.esc() { end_draft(window, cx); return true; }
    false
}

pub(super) fn edit_key(k: &Key, window: &mut Window, cx: &mut App) -> bool {
    if k.ctrl && k.shift && !k.alt { if let Some(d) = k.dir() { mm_step(d, window, cx); return true; } }
    let Some(id) = with(cx, |s| s.edit.clone()) else { return false };
    let Some(n) = with(cx, |s| s.nodes.iter().find(|x| x.id == id).cloned()) else { return false };
    if k.ret() && k.ctrl { finish_edit(true, window, cx); start_draft(n.parent.clone(), Some(n.id.clone()), window, cx); return true; }
    if k.ret() && !k.shift { finish_edit(true, window, cx); select(&id, false, window, cx); return true; }
    if k.esc() { finish_edit(false, window, cx); return true; }
    if k.tab() || k.backtab() { finish_edit(true, window, cx); tab_from(&n, k.backtab(), window, cx); return true; }
    false
}

/// The filter box has the keys.
pub(super) fn search_focused(window: &Window, cx: &App) -> bool {
    cx.try_global::<Handle>().and_then(|h| h.0.read(cx).ui.as_ref().map(|u| u.search.focus_handle(cx).is_focused(window))).unwrap_or(false)
}

pub(super) fn key_of(k: &Keystroke) -> Key<'_> {
    Key { key: k.key.as_str(), ctrl: k.modifiers.control, shift: k.modifiers.shift, alt: k.modifiers.alt || k.modifiers.platform }
}

/// The keys a text box would take as its own actions (Enter, Tab, Escape,
/// Ctrl+Shift+Left/Right): the map reads them first, as the Slint client's
/// draft-key / edit-key did.
pub(super) fn keys_first(d: Div) -> Div {
    let go = |k: Key, window: &mut Window, cx: &mut App| if super::key(&k, window, cx) { cx.stop_propagation(); };
    d.capture_action(move |a: &Enter, window, cx| go(Key { key: "enter", ctrl: a.secondary, shift: a.shift, alt: false }, window, cx))
        .capture_action(move |_: &IndentInline, window, cx| go(Key { key: "tab", ctrl: false, shift: false, alt: false }, window, cx))
        .capture_action(move |_: &OutdentInline, window, cx| go(Key { key: "tab", ctrl: false, shift: true, alt: false }, window, cx))
        .capture_action(move |_: &Escape, window, cx| go(Key { key: "escape", ctrl: false, shift: false, alt: false }, window, cx))
        .capture_action(move |_: &SelectToPreviousWordStart, window, cx| go(Key { key: "left", ctrl: true, shift: true, alt: false }, window, cx))
        .capture_action(move |_: &SelectToNextWordEnd, window, cx| go(Key { key: "right", ctrl: true, shift: true, alt: false }, window, cx))
}
