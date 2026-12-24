//! Ideas typed in place: the box of a new one, and one's words edited.

use super::*;
use crate::util::{after, in_window};
use crundi_widgets as w;
use gpui::*;
use tree::{Draft, Node};

pub(super) fn draft_text(cx: &App) -> String { cx.try_global::<Handle>().map(|h| h.0.read(cx)).and_then(|s| s.ui.as_ref()).map(|u| u.draft.read(cx).value().to_string()).unwrap_or_default() }

pub(super) fn edit_text(cx: &App) -> String { cx.try_global::<Handle>().map(|h| h.0.read(cx)).and_then(|s| s.ui.as_ref()).map(|u| u.edit.read(cx).value().to_string()).unwrap_or_default() }

pub(super) fn set_area(e: Option<Entity<w::TextareaState>>, v: &str, window: &mut Window, cx: &mut App) {
    if let Some(e) = e { let v = v.to_string(); e.update(cx, |st, cx| st.set_value(v, window, cx)); }
}

pub(super) fn set_line(e: Option<Entity<w::InputState>>, v: &str, window: &mut Window, cx: &mut App) {
    if let Some(e) = e { let v = v.to_string(); e.update(cx, |st, cx| st.set_value(v, window, cx)); }
}

pub(super) fn focus_draft(window: &mut Window, cx: &mut App) {
    if let Some(e) = with(cx, |s| s.ui.as_ref().map(|u| u.draft.clone())) { e.update(cx, |st, cx| st.focus(window, cx)); }
}

/// The edit box has the keys, the cursor after its words.
pub(super) fn focus_edit_end(window: &mut Window, cx: &mut App) {
    let Some(e) = with(cx, |s| s.ui.as_ref().map(|u| u.edit.clone())) else { return };
    e.update(cx, |st, cx| {
        let v = st.value().to_string();
        let line = v.split('\n').count().saturating_sub(1) as u32;
        let col = v.rsplit('\n').next().unwrap_or("").encode_utf16().count() as u32;
        st.set_cursor_position(gpui_component::input::Position { line, character: col }, window, cx);
    });
}

/// The text boxes and focus places, once (the view has the window).
pub(super) fn ensure(window: &mut Window, cx: &mut App) {
    if with(cx, |s| s.ui.is_some()) { return; }
    let draft = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, 7).placeholder("New idea"));
    let edit = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, 7));
    let search = cx.new(|cx| w::InputState::new(window, cx).placeholder("Filter ideas…"));
    let d_text = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(2, 6));
    let l_search = cx.new(|cx| w::InputState::new(window, cx).placeholder("Search tasks & subtasks…"));
    let subs = vec![
        cx.subscribe(&search, |st, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Change) {
            let q = st.read(cx).value().to_string();
            in_window(cx, move |window, cx| set_search(&q, window, cx));
        }),
        // Clicked elsewhere (the filter box, a dialog): the box closes; an edit saves.
        cx.subscribe(&draft, |_, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Blur) {
            let g_ = with(cx, |s| s.draft_gen);
            after(cx, 0, move |window, cx| if with(cx, |s| s.draft.is_some() && s.draft_gen == g_) && !draft_focused(window, cx) { end_draft(window, cx); });
        }),
        cx.subscribe(&edit, |_, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Blur) {
            let g_ = with(cx, |s| s.edit_gen);
            after(cx, 0, move |window, cx| if with(cx, |s| s.edit.is_some() && s.edit_gen == g_) && !edit_focused(window, cx) { finish_edit(true, window, cx); });
        }),
        cx.subscribe(&l_search, |_, e: &w::InputEvent, cx| if matches!(e, w::InputEvent::Change) { link_list(cx); redraw(cx); }),
    ];
    let ui = Ui {
        draft, edit, search, d_text, d_notes: vec![], l_search,
        canvas: cx.focus_handle(), d_focus: cx.focus_handle(), l_focus: cx.focus_handle(), h_focus: cx.focus_handle(),
        subs,
    };
    with(cx, |s| s.ui = Some(ui));
}

pub(super) fn start_draft(parent: Option<String>, after: Option<String>, window: &mut Window, cx: &mut App) {
    if with(cx, |s| s.edit.is_some()) { finish_edit(true, window, cx); }
    let e = with(cx, |s| {
        if !s.sel.is_empty() { s.anchor = std::mem::take(&mut s.sel); }
        if let Some(a) = after.clone().or(parent.clone()) { s.anchor = a; }
        s.draft = Some(Draft { parent, after });
        s.draft_gen += 1;
        s.hover = None;
        s.ui.as_ref().map(|u| u.draft.clone())
    });
    set_area(e, "", window, cx);
    render(window, cx);
    focus_draft(window, cx);
}

pub(super) fn end_draft(window: &mut Window, cx: &mut App) {
    if with(cx, |s| s.draft.take()).is_none() { return; }
    render(window, cx);
}

/// Keep what was typed: shown at once (pending), sent in the order typed
/// (the next idea may hang off one whose id is not known yet); then the box
/// moves on: the next at this level, nested under it, or one level out.
pub(super) fn draft_commit(mode: &str, window: &mut Window, cx: &mut App) {
    let Some(dr) = with(cx, |s| s.draft.clone()) else { return };
    let text = draft_text(cx).trim().to_string();
    let parent_node = with(cx, |s| dr.parent.as_ref().and_then(|p| s.nodes.iter().find(|n| &n.id == p).cloned()));
    if text.is_empty() {
        // Nothing typed: Shift+Tab still steps out; anything else closes.
        if mode == "up" { if let Some(p) = parent_node { with(cx, |s| s.draft = Some(Draft { parent: p.parent.clone(), after: Some(p.id.clone()) })); render(window, cx); return; } }
        end_draft(window, cx);
        return;
    }
    let e = with(cx, |s| {
        s.tmp_seq += 1;
        let tmp = format!("tmp{}{}", std::process::id(), s.tmp_seq);
        let local = Node { id: tmp.clone(), text: text.clone(), parent: dr.parent.clone(), pending: true, eff: parent_node.as_ref().map(|p| p.eff.clone()).unwrap_or_default(), ..Default::default() };
        let at = dr.after.as_ref().and_then(|a| s.nodes.iter().position(|n| &n.id == a));
        match at { Some(i) => s.nodes.insert(i + 1, local), None => s.nodes.push(local) }
        s.anchor = tmp.clone();
        s.draft = Some(match (mode, &parent_node) {
            ("nested", _) => Draft { parent: Some(tmp.clone()), after: None },
            ("up", Some(p)) => Draft { parent: p.parent.clone(), after: Some(p.id.clone()) },
            _ => Draft { parent: dr.parent.clone(), after: Some(tmp.clone()) },
        });
        s.saving += 1;
        s.queue.push_back(tmp);
        s.ui.as_ref().map(|u| u.draft.clone())
    });
    set_area(e, "", window, cx);
    render(window, cx);
    focus_draft(window, cx);
    pump(window, cx);
}

pub(super) fn start_edit(id: &str, window: &mut Window, cx: &mut App) {
    if with(cx, |s| s.edit.is_some()) { finish_edit(true, window, cx); }
    let Some(n) = with(cx, |s| s.nodes.iter().find(|x| x.id == id).cloned()) else { return };
    if on_its_way(&n) { return; }
    let e = with(cx, |s| {
        s.draft = None; s.sel = id.to_string(); s.anchor = id.to_string(); s.edit = Some(id.to_string()); s.edit_gen += 1; s.hover = None;
        s.ui.as_ref().map(|u| u.edit.clone())
    });
    set_area(e, &n.text, window, cx);
    render(window, cx);
    with(cx, |s| s.edit_on = true);
    focus_edit_end(window, cx);
    redraw(cx);
}

/// Save (or not) the idea being edited; Escape puts the old words back (the
/// server's, where the ones before were not saved).
pub(super) fn finish_edit(save: bool, window: &mut Window, cx: &mut App) {
    let Some(id) = with(cx, |s| s.edit.take()) else { return };
    let text = edit_text(cx).trim().to_string();
    with(cx, |s| { s.edit_on = false; s.edit_node = None; });
    focus_canvas(window, cx);
    let Some(n) = with(cx, |s| s.nodes.iter().find(|n| n.id == id).cloned()) else { render(window, cx); return };
    if !save || text.is_empty() || (n.text == text && n.unsaved.is_empty()) {
        if !save && with(cx, |s| s.kept.remove(&id)).is_some() { load(cx); }
        render(window, cx);
        return;
    }
    if !n.pending { save_text(&id, &text, window, cx); return; }
    with(cx, |s| if let Some(n) = s.nodes.iter_mut().find(|n| n.id == id) { n.text = text; });
    resend(window, cx);
}
