//! The map's keys (DS › Mindmap, the table): with no box open (`map_key`),
//! while an idea is typed (`draft_key`), while one is edited (`edit_key`);
//! the idea they choose, and the two presses of Delete.

use super::*;
use gpui::*;
use gpui_component::input::{Enter, Escape, IndentInline, OutdentInline, SelectToNextWordEnd, SelectToPreviousWordStart};
use tree::Node;

/// The keys go to the canvas (a closed text box takes them with it).
pub(super) fn focus_canvas(at: &At, window: &mut Window, cx: &mut App) {
    let f = at.read(cx).ui.canvas.clone();
    f.focus(window, cx);
}

pub(super) fn draft_focused(at: &At, window: &Window, cx: &App) -> bool { at.read(cx).ui.draft.focus_handle(cx).is_focused(window) }
pub(super) fn edit_focused(at: &At, window: &Window, cx: &App) -> bool { at.read(cx).ui.edit.focus_handle(cx).is_focused(window) }
fn canvas_focused(at: &At, window: &Window, cx: &App) -> bool { at.read(cx).ui.canvas.is_focused(window) }

// Tab and Shift+Tab on the map (an idea chosen: a new idea under it, or
// beside it). The window's root binds Tab to "focus next", and bindings win
// over key-down handlers, so the map binds them in its own, deeper context.
actions!(mindmap, [MapTab, MapBackTab]);

pub(crate) const MAP_CONTEXT: &str = "Mindmap";

/// Choose an idea ("" for none); `follow`: bring it into view.
pub(super) fn select(at: &At, id: &str, follow: bool, window: &mut Window, cx: &mut App) {
    let canvas = with(at, cx, |s| {
        if s.del_armed != id { s.del_armed.clear(); s.del_gen += 1; }
        s.sel = id.to_string();
        if !id.is_empty() { s.anchor = id.to_string(); }
        s.draft.is_none() && s.edit.is_none()
    });
    if canvas { focus_canvas(at, window, cx); }
    if follow { scroll_to(at, id, cx); }
    marked(at, cx);
}

pub(super) fn clear_sel(at: &At, cx: &mut App) {
    if at.read(cx).sel.is_empty() { return; }
    with(at, cx, |s| s.m.anchor = std::mem::take(&mut s.m.sel));
    marked(at, cx);
}

pub(super) fn disarm(at: &At, cx: &mut App) {
    if at.read(cx).del_armed.is_empty() { return; }
    with(at, cx, |s| { s.del_armed.clear(); s.del_gen += 1; });
    marked(at, cx);
}

/// Delete with an idea chosen: the first press says what would go, a second
/// within 3 s deletes it and everything under it.
pub(super) fn delete_key(at: &At, window: &mut Window, cx: &mut App) {
    let id = at.read(cx).sel.clone();
    let Some(n) = node(&id, cx) else { return };
    if on_its_way(&n) || at.read(cx).lay.get(&id).is_none() { return; }
    let gone = of(cx, |d| tree::subtree(&d.nodes, &id));
    if at.read(cx).del_armed != id {
        let under = gone.len() - 1;
        let mine = with(at, cx, |s| {
            s.del_msg = format!("Press Delete again to delete it{}", if under > 0 { format!(" and the {} under it", plural(under, "idea")) } else { String::new() });
            s.del_armed = id;
            s.del_gen += 1;
            s.del_gen
        });
        marked(at, cx);
        after(at, cx, 3000, move |at, _, cx| if at.read(cx).del_gen == mine { disarm(at, cx); });
        return;
    }
    // What is chosen next: below on this level, else above, else the parent.
    let next = with(at, cx, |s| {
        s.del_armed.clear();
        s.del_gen += 1;
        let step = |d: &str| tree::step(&s.d.nodes, &s.m.hide, &s.m.collapsed, &s.m.lay, &id, d).0;
        let n2 = [step("down"), step("up"), n.parent.clone().unwrap_or_default()].into_iter().find(|x| !x.is_empty()).unwrap_or_default();
        if gone.contains(&n2) { String::new() } else { n2 }
    });
    delete(&id, cx);
    with(at, cx, |s| s.sel = next.clone());
    render(at, window, cx);
    select(at, &next, true, window, cx);
}

/// A key as the map reads it: GPUI's name (and the driver's raw characters).
pub(crate) struct Key<'a> { pub key: &'a str, pub ctrl: bool, pub shift: bool, pub alt: bool }

impl Key<'_> {
    fn dir(&self) -> Option<&'static str> { match self.key { "up" => Some("up"), "down" => Some("down"), "left" => Some("left"), "right" => Some("right"), _ => None } }
    fn ret(&self) -> bool { self.key == "enter" }
    fn tab(&self) -> bool { self.key == "tab" && !self.shift }
    fn backtab(&self) -> bool { self.key == "tab" && self.shift }
    fn esc(&self) -> bool { self.key == "escape" }
    fn del(&self) -> bool { self.key == "delete" || self.key == "\u{7f}" }
    // (The number pad's: GPUI on Linux calls them "add" and "subtract".)
    fn plus(&self) -> bool { matches!(self.key, "+" | "=" | "add") }
    fn minus(&self) -> bool { matches!(self.key, "-" | "_" | "\u{2212}" | "subtract") }
    /// Ctrl and + or −: Some(in).
    fn zoom(&self) -> Option<bool> { (self.ctrl && !self.alt && (self.plus() || self.minus())).then(|| self.plus()) }
}

/// Ctrl+Shift and an arrow: walk the tree. An idea being edited is saved
/// and the editing moves along; a new idea being typed is kept if it has
/// words, then the walk goes on from it.
pub(super) fn mm_step(at: &At, dir: &str, window: &mut Window, cx: &mut App) {
    let mut from = { let m = at.read(cx); if !m.sel.is_empty() { m.sel.clone() } else if m.lay.get(&m.anchor).is_some() { m.anchor.clone() } else { String::new() } };
    let mut typing = false;
    if let Some(e) = at.read(cx).edit.clone() { from = e; typing = true; finish_edit(at, true, window, cx); }
    else if let Some(dr) = at.read(cx).draft.clone() {
        let origin = dr.after.clone().or(dr.parent.clone()).unwrap_or_default();
        from = origin.clone();
        if !draft_text(at, cx).trim().is_empty() { draft_commit(at, "next", window, cx); from = at.read(cx).draft.as_ref().and_then(|d| d.after.clone()).unwrap_or(origin); }
        end_draft(at, window, cx);
        typing = true;
    }
    let (to, unfold) = with(at, cx, |s| tree::step(&s.d.nodes, &s.m.hide, &s.m.collapsed, &s.m.lay, &from, dir));
    if unfold { with(at, cx, |s| s.collapsed.remove(&from)); render(at, window, cx); }
    let to = if to.is_empty() { from } else { to };
    select(at, &to, true, window, cx);
    if typing && !to.is_empty() { start_edit(at, &to, window, cx); }
}

/// The map's keys with no text box open.
pub(super) fn map_key(at: &At, k: &Key, window: &mut Window, cx: &mut App) -> bool {
    if k.ctrl && k.shift && !k.alt { if let Some(d) = k.dir() { mm_step(at, d, window, cx); return true; } }
    let (typing, sel) = { let m = at.read(cx); (m.edit.is_some() || m.draft.is_some(), m.sel.clone()) };
    if k.del() && !k.alt && !k.ctrl && !typing && !sel.is_empty() { delete_key(at, window, cx); return true; }
    disarm(at, cx);
    if k.esc() && !typing && !sel.is_empty() { clear_sel(at, cx); return true; }
    // One Esc, one layer: nothing chosen, the details beside the map go.
    if k.esc() && !typing && detail_of(at, cx).is_some() { shut_detail(at, window, cx); return true; }
    if let Some(plus) = k.zoom() { zoom_step(at, plus, cx); return true; }
    if typing || sel.is_empty() || k.alt { return false; }
    let Some(n) = node(&sel, cx) else { return false };
    if on_its_way(&n) || at.read(cx).lay.get(&sel).is_none() { return false; }
    // Not saved yet: only its words can be changed, or it deleted.
    if n.pending && !k.ret() { return false; }
    if k.ret() && k.ctrl { start_draft(at, n.parent.clone(), Some(n.id.clone()), window, cx); return true; }
    if k.ctrl { return false; }
    if k.ret() && !k.shift { start_edit(at, &n.id, window, cx); return true; }
    if k.tab() || k.backtab() { tab_from(at, &n, k.backtab(), window, cx); return true; }
    // + unfolds, − folds: each only its own half, so one pressed twice
    // changes nothing the second time.
    if k.plus() || k.minus() {
        let kids = of(cx, |d| d.nodes.iter().any(|x| x.parent.as_deref() == Some(n.id.as_str())));
        if !kids || at.read(cx).collapsed.contains(&n.id) == k.minus() { return false; }
        fold(at, &n.id, window, cx);
        return true;
    }
    false
}

/// Folds what is under an idea, or shows it again.
pub(super) fn fold(at: &At, id: &str, window: &mut Window, cx: &mut App) {
    with(at, cx, |s| if !s.collapsed.remove(id) { s.collapsed.insert(id.to_string()); });
    render(at, window, cx);
}

/// A key for the map: the box with the keys decides which handler reads it.
pub(crate) fn key(at: &At, k: &Key, window: &mut Window, cx: &mut App) -> bool {
    let (draft, edit) = { let m = at.read(cx); (m.draft.is_some() && draft_focused(at, window, cx), m.edit.is_some() && edit_focused(at, window, cx)) };
    // Ctrl and + or −: zoom about the middle, while typing too.
    if let (Some(plus), true) = (k.zoom(), draft || edit) { zoom_step(at, plus, cx); return true; }
    if draft { return draft_key(at, k, window, cx); }
    if edit { return edit_key(at, k, window, cx); }
    if canvas_focused(at, window, cx) { return map_key(at, k, window, cx); }
    false
}

/// In the map's other boxes (the filter, the details'): only the zoom. (Ctrl
/// and Shift with an arrow choose by word there, as everywhere.)
pub(super) fn zoom_keys<E: InteractiveElement>(el: E, at: &At) -> E {
    let at = at.clone();
    el.on_key_down(move |e: &KeyDownEvent, _, cx| if let Some(plus) = key_of(&e.keystroke).zoom() { zoom_step(&at, plus, cx); cx.stop_propagation(); })
}

/// Tab: a new idea nested under this one; Shift+Tab: one at its parent's
/// level, after the parent (from the top: a new top-level idea).
fn tab_from(at: &At, n: &Node, back: bool, window: &mut Window, cx: &mut App) {
    if !back { return start_draft(at, Some(n.id.clone()), None, window, cx); }
    match n.parent.as_ref().and_then(|p| node(p, cx)) {
        Some(p) => start_draft(at, p.parent.clone(), Some(p.id.clone()), window, cx),
        None => start_draft(at, None, Some(n.id.clone()), window, cx),
    }
}

pub(super) fn draft_key(at: &At, k: &Key, window: &mut Window, cx: &mut App) -> bool {
    if k.ctrl && k.shift && !k.alt { if let Some(d) = k.dir() { mm_step(at, d, window, cx); return true; } }
    if k.ret() && k.ctrl { draft_commit(at, "next", window, cx); return true; }
    if k.ret() && !k.shift {
        // Save this one and stop adding, the idea left chosen.
        let had = !draft_text(at, cx).trim().is_empty();
        if had { draft_commit(at, "next", window, cx); }
        let saved = if had { at.read(cx).draft.as_ref().and_then(|d| d.after.clone()) } else { None };
        end_draft(at, window, cx);
        if let Some(sv) = saved { select(at, &sv, false, window, cx); }
        return true;
    }
    if k.tab() { draft_commit(at, "nested", window, cx); return true; }
    if k.backtab() { draft_commit(at, "up", window, cx); return true; }
    if k.esc() { end_draft(at, window, cx); return true; }
    false
}

pub(super) fn edit_key(at: &At, k: &Key, window: &mut Window, cx: &mut App) -> bool {
    if k.ctrl && k.shift && !k.alt { if let Some(d) = k.dir() { mm_step(at, d, window, cx); return true; } }
    let Some(n) = at.read(cx).edit.clone().and_then(|id| node(&id, cx)) else { return false };
    if k.ret() && k.ctrl { finish_edit(at, true, window, cx); start_draft(at, n.parent.clone(), Some(n.id.clone()), window, cx); return true; }
    if k.ret() && !k.shift { finish_edit(at, true, window, cx); select(at, &n.id, false, window, cx); return true; }
    if k.esc() { finish_edit(at, false, window, cx); return true; }
    if k.tab() || k.backtab() { finish_edit(at, true, window, cx); tab_from(at, &n, k.backtab(), window, cx); return true; }
    false
}

pub(super) fn key_of(k: &Keystroke) -> Key<'_> {
    Key { key: k.key.as_str(), ctrl: k.modifiers.control, shift: k.modifiers.shift, alt: k.modifiers.alt || k.modifiers.platform }
}

/// The keys a text box would take as its own actions (Enter, Tab, Escape,
/// Ctrl+Shift+Left/Right): the map reads them first.
pub(super) fn keys_first(d: Div, at: &At) -> Div {
    let go = { let at = at.clone(); std::rc::Rc::new(move |k: Key, window: &mut Window, cx: &mut App| if key(&at, &k, window, cx) { cx.stop_propagation(); }) };
    let plain = |key: &'static str, ctrl: bool, shift: bool| { let go = go.clone(); move |window: &mut Window, cx: &mut App| go(Key { key, ctrl, shift, alt: false }, window, cx) };
    let (tab, back, esc, left, right) = (plain("tab", false, false), plain("tab", false, true), plain("escape", false, false), plain("left", true, true), plain("right", true, true));
    d.capture_action(move |a: &Enter, window, cx| go(Key { key: "enter", ctrl: a.secondary, shift: a.shift, alt: false }, window, cx))
        .capture_action(move |_: &IndentInline, window, cx| tab(window, cx))
        .capture_action(move |_: &OutdentInline, window, cx| back(window, cx))
        .capture_action(move |_: &Escape, window, cx| esc(window, cx))
        .capture_action(move |_: &SelectToPreviousWordStart, window, cx| left(window, cx))
        .capture_action(move |_: &SelectToNextWordEnd, window, cx| right(window, cx))
}
