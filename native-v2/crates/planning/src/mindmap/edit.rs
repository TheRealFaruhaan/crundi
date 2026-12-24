//! Ideas typed in place: the box of a new one, and one's words edited.

use super::*;
use crundi_widgets as w;
use gpui::*;
use tree::{Draft, Node};

pub(super) fn draft_text(at: &At, cx: &App) -> String { at.read(cx).ui.draft.read(cx).value().to_string() }
pub(super) fn edit_text(at: &At, cx: &App) -> String { at.read(cx).ui.edit.read(cx).value().to_string() }

pub(super) fn set_area(e: &Entity<w::TextareaState>, v: &str, window: &mut Window, cx: &mut App) {
    let v = v.to_string();
    e.update(cx, |st, cx| st.set_value(v, window, cx));
}

pub(super) fn focus_draft(at: &At, window: &mut Window, cx: &mut App) {
    let e = at.read(cx).ui.draft.clone();
    e.update(cx, |st, cx| st.focus(window, cx));
}

/// A box has the keys, the cursor after its words.
pub(super) fn focus_end(e: &Entity<w::TextareaState>, window: &mut Window, cx: &mut App) {
    e.update(cx, |st, cx| {
        let v = st.value().to_string();
        let line = v.split('\n').count().saturating_sub(1) as u32;
        let col = v.rsplit('\n').next().unwrap_or("").encode_utf16().count() as u32;
        st.set_cursor_position(gpui_component::input::Position { line, character: col }, window, cx);
    });
}

/// The keys left the box of the new idea: it closes, if they are elsewhere
/// in this window still once the event is done.
pub(super) fn draft_left(at: &At, cx: &mut App) {
    let mine = at.read(cx).draft_gen;
    after(at, cx, 0, move |at, window, cx| {
        let open = { let m = at.read(cx); m.draft.is_some() && m.draft_gen == mine };
        if open && !draft_focused(at, window, cx) { end_draft(at, window, cx); }
    });
}

/// The same for an idea being edited: what is typed is saved.
pub(super) fn edit_left(at: &At, cx: &mut App) {
    let mine = at.read(cx).edit_gen;
    after(at, cx, 0, move |at, window, cx| {
        let open = { let m = at.read(cx); m.edit.is_some() && m.edit_gen == mine };
        if open && !edit_focused(at, window, cx) { finish_edit(at, true, window, cx); }
    });
}

/// A box open at a place: under `parent` (None: the top level), after `after`
/// among its ideas (None: last).
pub(super) fn start_draft(at: &At, parent: Option<String>, after: Option<String>, window: &mut Window, cx: &mut App) {
    if at.read(cx).edit.is_some() { finish_edit(at, true, window, cx); }
    let e = with(at, cx, |s| {
        if !s.sel.is_empty() { s.m.anchor = std::mem::take(&mut s.m.sel); }
        if let Some(a) = after.clone().or(parent.clone()) { s.anchor = a; }
        s.draft = Some(Draft { parent, after });
        s.draft_gen += 1;
        s.ui.draft.clone()
    });
    set_area(&e, "", window, cx);
    render(at, window, cx);
    focus_draft(at, window, cx);
    show_box(at, tree::DRAFT, cx);
}

/// A box that opened out of view is brought into it.
fn show_box(at: &At, id: &str, cx: &mut App) {
    let (sx, sy) = scroll_now(at, cx);
    let Some((x, y)) = ({ let m = at.read(cx); m.lay.get(id).filter(|_| m.view_w > 0.).map(|p| {
        let z = m.zoom;
        let near = |s: f32, view: f32, a: f32, b: f32| if a < s { a } else if b > s + view { b - view } else { s };
        (near(sx, m.view_w, p.x * z, (p.x + p.w) * z), near(sy, m.view_h, (p.y - p.h / 2.) * z, (p.y + p.h / 2.) * z))
    }) }) else { return };
    set_scroll(at, x, y, cx);
}

/// The box closes. The keys go to the map only when the box had them: a
/// press in the filter leaves them there.
pub(super) fn end_draft(at: &At, window: &mut Window, cx: &mut App) {
    let had = draft_focused(at, window, cx);
    if with(at, cx, |s| s.draft.take()).is_none() { return; }
    render(at, window, cx);
    if had { focus_canvas(at, window, cx); }
}

/// Keep what was typed: shown at once, sent in the order typed (the next
/// idea may hang off one whose id is not known yet); then the box moves on:
/// the next at this level, nested under it, or one level out.
pub(super) fn draft_commit(at: &At, mode: &str, window: &mut Window, cx: &mut App) {
    let Some(dr) = at.read(cx).draft.clone() else { return };
    let text = draft_text(at, cx).trim().to_string();
    let parent = dr.parent.as_ref().and_then(|p| node(p, cx));
    let out = |p: &Node| Draft { parent: p.parent.clone(), after: Some(p.id.clone()) };
    if text.is_empty() {
        // Nothing typed: Shift+Tab still steps out; anything else closes.
        match parent.filter(|_| mode == "up") {
            Some(p) => { with(at, cx, |s| s.draft = Some(out(&p))); render(at, window, cx); focus_draft(at, window, cx); }
            None => end_draft(at, window, cx),
        }
        return;
    }
    let tmp = quiet(cx, |d| { d.tmp_seq += 1; format!("tmp{}{}", std::process::id(), d.tmp_seq) });
    let e = with(at, cx, |s| {
        s.anchor = tmp.clone();
        s.draft = Some(match (mode, &parent) {
            ("nested", _) => Draft { parent: Some(tmp.clone()), after: None },
            ("up", Some(p)) => out(p),
            _ => Draft { parent: dr.parent.clone(), after: Some(tmp.clone()) },
        });
        s.ui.draft.clone()
    });
    set_area(&e, "", window, cx);
    add(Node { id: tmp, text, parent: dr.parent.clone(), pending: true, eff: parent.map(|p| p.eff).unwrap_or_default(), ..Default::default() }, dr.after.as_deref(), cx);
    render(at, window, cx);
    focus_draft(at, window, cx);
    show_box(at, tree::DRAFT, cx);
}

pub(super) fn start_edit(at: &At, id: &str, window: &mut Window, cx: &mut App) {
    if at.read(cx).edit.is_some() { finish_edit(at, true, window, cx); }
    let Some(n) = node(id, cx).filter(|n| !on_its_way(n)) else { return };
    let e = with(at, cx, |s| {
        (s.draft, s.sel, s.anchor, s.edit) = (None, id.to_string(), id.to_string(), Some(id.to_string()));
        s.edit_was = n.text.clone();
        s.edit_gen += 1;
        s.ui.edit.clone()
    });
    set_area(&e, &n.text, window, cx);
    render(at, window, cx);
    focus_end(&e, window, cx);
}

/// Save (or not) the idea being edited; Escape puts the old words back (the
/// server's, where the ones before were not saved).
pub(super) fn finish_edit(at: &At, save: bool, window: &mut Window, cx: &mut App) {
    let had = edit_focused(at, window, cx);
    let Some(id) = with(at, cx, |s| s.edit.take()) else { return };
    let text = edit_text(at, cx).trim().to_string();
    if had { focus_canvas(at, window, cx); }
    if let Some(n) = node(&id, cx) {
        if !save { forget(&id, cx); }
        else if !text.is_empty() && (n.text != text || !n.unsaved.is_empty()) {
            if n.pending { change(cx, |d| if let Some(n) = d.nodes.iter_mut().find(|n| n.id == id) { n.text = text; }); resend(cx); } else { save_text(&id, &text, cx); }
        }
    }
    render(at, window, cx);
}

/// The idea being edited was deleted elsewhere: the new words stay, in a
/// new idea's box at the top (H10); an edit with nothing changed just goes.
pub(super) fn lost_edit(at: &At, window: &mut Window, cx: &mut App) {
    let Some(id) = at.read(cx).edit.clone() else { return };
    if !of(cx, |d| d.loaded) || node(&id, cx).is_some() { return; }
    let typed = edit_text(at, cx);
    let e = with(at, cx, |s| {
        s.edit = None;
        if typed.trim().is_empty() || typed.trim() == s.edit_was.trim() { return None; }
        s.draft = Some(Draft { parent: None, after: None });
        s.draft_gen += 1;
        Some(s.ui.draft.clone())
    });
    if let Some(e) = e { set_area(&e, &typed, window, cx); }
}
