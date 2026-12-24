//! An idea's details: its link, its notes, its media, and its editor.

use super::*;
use crate::util::{enc, in_window, truthy};
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::input::Escape;
use serde_json::{json, Value};
use std::sync::Arc;

#[derive(Clone, Default)]
pub(super) struct Thumb { pub(super) id: String, pub(super) name: String, pub(super) kind: String, pub(super) image: Option<Arc<Image>> }

/// The idea dialog's Media and paperclip (openNodeMediaModal): the idea's
/// media, uploads linked to it; the dialog shows again when it closes.
pub(super) fn node_media(id: &str, window: &mut Window, cx: &mut App) {
    close_detail(window, cx);
    let id = id.to_string();
    let back: crate::media::Back = { let id = id.clone(); std::rc::Rc::new(move |window, cx| open_detail(&id, window, cx)) };
    crate::media::open("Idea media", crate::media::Scope::linked(json!({ "type": "node", "nodeId": id }), None), None, Some(back), cx);
}

pub(super) fn open_detail(id: &str, window: &mut Window, cx: &mut App) {
    if with(cx, |s| !s.nodes.iter().any(|n| n.id == id)) { return; }
    let f = with(cx, |s| {
        s.detail = Some(id.to_string()); s.d_media.clear(); s.d_thumbs.clear(); s.d_editing = false; s.d_saving = false; s.d_gen += 1; s.d_open = true; s.hover = None;
        s.ui.as_ref().map(|u| u.d_focus.clone())
    });
    super::open_dialog(super::Dlg::Detail, window, cx);
    if let Some(f) = f { f.focus(window, cx); }
    refresh_detail(cx);
    load_detail_media(cx);
    redraw(cx);
}

/// The dialog's view of its idea, from the latest map.
pub(super) fn refresh_detail(cx: &mut App) {
    let names = project_names(cx);
    with(cx, |s| {
        let Some(id) = s.detail.clone() else { return };
        let Some(n) = s.nodes.iter().find(|n| n.id == id).cloned() else { return };
        s.d_title = if n.text.is_empty() { "Idea".into() } else { n.text.clone() };
        let i = &n.info;
        let (kind, main, text, st, todo) = if !n.linked {
            if !n.project.is_empty() { ("scope", format!("Scoped to project \u{201c}{}\u{201d}", name_of(&names, &n.project)), String::new(), "(no task linked)".to_string(), 0) }
            else { ("", String::new(), String::new(), String::new(), 0) }
        } else if !i.is_null() && !truthy(&i["missing"]) {
            if s_of(i, "kind") == "todo" { ("link", "Subtask".to_string(), s_of(i, "text"), format!("\u{00b7} in {}", s_of(i, "taskTitle")), if truthy(&i["done"]) { 2 } else { 1 }) }
            else { ("link", format!("Kanban: {} \u{00b7} {}", s_of(i, "project"), s_of(i, "title")), String::new(), format!("[{}{}]", s_of(i, "status").replacen('_', " ", 1), if truthy(&i["deleted"]) { ", deleted" } else { "" }), 0) }
        } else { ("missing", "Linked item no longer exists".to_string(), String::new(), String::new(), 0) };
        s.d_link_kind = kind.into();
        s.d_link_main = main;
        s.d_link_text = text;
        s.d_link_st = st;
        s.d_link_todo = todo;
        s.d_view_notes = n.notes.clone();
        s.d_link_label = if n.linked || !n.project.is_empty() { "Unlink".into() } else { "Link / scope".into() };
    });
}

/// The strip of media hung on the idea (loadMmDetailMedia): ten at most.
pub(super) fn load_detail_media(cx: &mut App) {
    let Some(id) = with(cx, |s| s.detail.clone()) else { return };
    let p = crundi_shell::project(cx);
    let path = format!("/api/media/list?{}linkType=node&nodeId={}", if p.is_empty() { String::new() } else { format!("project={}&includeGeneral=1&", enc(&p)) }, enc(&id));
    crundi_shell::call(cx, move |api| api.get(&path), move |r, cx| {
        if with(cx, |s| s.detail.as_deref() != Some(id.as_str())) { return; }
        let items: Vec<Value> = r.ok().filter(|v| truthy(&v["ok"])).and_then(|v| v.get("items").and_then(|x| x.as_array()).cloned()).unwrap_or_default().into_iter().take(10).collect();
        with(cx, |s| s.d_media = items);
        fill_thumbs(cx);
    });
}

pub(super) fn format_of(b: &[u8]) -> ImageFormat {
    if b.starts_with(b"\x89PNG") { ImageFormat::Png } else if b.starts_with(&[0xff, 0xd8]) { ImageFormat::Jpeg } else if b.starts_with(b"GIF") { ImageFormat::Gif } else if b.len() > 12 && &b[8..12] == b"WEBP" { ImageFormat::Webp } else { ImageFormat::Png }
}

pub(super) fn fill_thumbs(cx: &mut App) {
    let items = with(cx, |s| s.d_media.clone());
    with(cx, |s| {
        s.d_thumbs = items.iter().map(|it| {
            let id = s_of(it, "id");
            Thumb { image: s.pics.get(&id).cloned().flatten(), name: s_of(it, "originalName"), kind: s_of(it, "kind"), id }
        }).collect();
    });
    redraw(cx);
    // Pictures load once each, then the strip is drawn again.
    for it in items {
        let id = s_of(&it, "id");
        if s_of(&it, "kind") != "image" || with(cx, |s| s.pics.contains_key(&id)) { continue; }
        with(cx, |s| s.pics.insert(id.clone(), None));
        let Some(api) = crundi_shell::api(cx) else { return };
        let path = format!("/api/media/raw/{}", enc(&id));
        crundi_shell::run(cx, move || api.get_bytes(&path), move |r, cx| {
            if let Ok((200, b)) = r { if !b.is_empty() { let f = format_of(&b); with(cx, |s| s.pics.insert(id, Some(Arc::new(Image::from_bytes(f, b))))); fill_thumbs(cx); } }
        });
    }
}

/// A thumbnail in the idea dialog's strip: the lightbox (openMediaLightbox), then the dialog again.
pub(super) fn open_media(id: &str, window: &mut Window, cx: &mut App) {
    let Some((it, node)) = with(cx, |s| s.d_media.iter().find(|x| s_of(x, "id") == id).cloned().zip(s.detail.clone())) else { return };
    if s_of(&it, "kind") != "other" { close_detail(window, cx); }
    let back: crate::media::Back = std::rc::Rc::new(move |window, cx| open_detail(&node, window, cx));
    crate::media::lightbox(it, Some(back), cx);
}

/// The details' words take the keys again (after a question).
pub(super) fn refocus_detail(window: &mut Window, cx: &mut App) {
    if let Some(e) = with(cx, |s| s.ui.as_ref().filter(|_| s.d_editing).map(|u| u.d_text.clone())) { e.update(cx, |st, cx| st.focus(window, cx)); }
}

pub(super) fn close_detail(window: &mut Window, cx: &mut App) {
    let was = with(cx, |s| { let w = s.d_open; s.detail = None; s.d_open = false; s.d_editing = false; w });
    // The modal layer closes (and its on_close finds the dialog closed).
    if was && w::modal_open(cx) { w::close_dialog(window, cx); }
    focus_canvas(window, cx);
    redraw(cx);
}

/// A note's box in the dialog's editing (its words go to d_notes).
pub(super) fn note_box(text: &str, window: &mut Window, cx: &mut App) -> (Entity<w::TextareaState>, Subscription) {
    let e = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(2, 6).placeholder("Note…").default_value(text.to_string()));
    let sub = cx.subscribe(&e, |e, ev: &w::InputEvent, cx| if matches!(ev, w::InputEvent::Change) {
        let v = e.read(cx).value().to_string();
        with(cx, |s| {
            let i = s.ui.as_ref().and_then(|u| u.d_notes.iter().position(|x| x == &e));
            if let Some(n) = i.and_then(|i| s.d_notes.get_mut(i)) { *n = v; }
        });
    });
    (e, sub)
}

pub(super) fn d_note_del(i: usize, _window: &mut Window, cx: &mut App) {
    with(cx, |s| {
        if i < s.d_notes.len() { s.d_notes.remove(i); }
        if let Some(u) = s.ui.as_mut() { if i < u.d_notes.len() { u.d_notes.remove(i); } }
    });
    redraw(cx);
}

/// The editor's words as they would be saved (the web's read()).
pub(super) fn d_words(text: &str, notes: &[String]) -> (String, Vec<String>) {
    (text.trim().to_string(), notes.iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect())
}

/// Something was typed in the idea's editor that is not saved.
pub(super) fn d_edited(cx: &mut App) -> bool {
    let Some((text, notes, was)) = with(cx, |s| (s.d_open && s.d_editing).then(|| (s.ui.as_ref().map(|u| u.d_text.clone()), s.d_notes.clone(), s.d_was.clone()))) else { return false };
    let text = text.map(|e| e.read(cx).value().to_string()).unwrap_or_default();
    d_words(&text, &notes) != was
}

pub(super) fn d_act(a: &str, window: &mut Window, cx: &mut App) {
    let Some(id) = with(cx, |s| s.detail.clone()) else { return };
    match a {
        "close" => close_detail(window, cx),
        // Esc, or a press on the scrim (the dialog is closed by then): what
        // was typed in the editor is not thrown away without asking (A8).
        "esc" | "dismiss" => {
            if !d_edited(cx) { close_detail(window, cx); return; }
            if a == "dismiss" { super::open_dialog(super::Dlg::Detail, window, cx); }
            w::ask_buttons(window, cx, "Leave this page?", "What you changed here is not saved.", &["Leave", "Stay"], 0, 1, |i, _, cx| {
                // Stay: the keys go back to the words (a second Esc asks again).
                if i == 0 { cx.defer(|cx| in_window(cx, close_detail)); } else { cx.defer(|cx| in_window(cx, refocus_detail)); }
            });
        }
        // The editor's Cancel: back to the idea as it is.
        "cancel" => {
            let f = with(cx, |s| { s.d_editing = false; s.ui.as_ref().map(|u| u.d_focus.clone()) });
            if let Some(f) = f { f.focus(window, cx); }
            redraw(cx);
        }
        "edit" => {
            let n = with(cx, |s| s.nodes.iter().find(|n| n.id == id).cloned()).unwrap_or_default();
            let boxes: Vec<(Entity<w::TextareaState>, Subscription)> = n.notes.iter().map(|t| note_box(t, window, cx)).collect();
            let e = with(cx, |s| {
                s.d_notes = n.notes.clone();
                s.d_editing = true;
                let u = s.ui.as_mut()?;
                u.d_notes = boxes.iter().map(|b| b.0.clone()).collect();
                Some(u.d_text.clone())
            });
            with(cx, |s| if let Some(u) = s.ui.as_mut() { u.subs.extend(boxes.into_iter().map(|b| b.1)); });
            set_area(e.clone(), &n.text, window, cx);
            with(cx, |s| s.d_was = d_words(&n.text, &n.notes));
            if let Some(e) = e { e.update(cx, |st, cx| st.focus(window, cx)); }
            redraw(cx);
        }
        "add-note" => {
            let (e, sub) = note_box("", window, cx);
            with(cx, |s| { s.d_notes.push(String::new()); if let Some(u) = s.ui.as_mut() { u.d_notes.push(e.clone()); u.subs.push(sub); } });
            e.update(cx, |st, cx| st.focus(window, cx));
            redraw(cx);
        }
        "save" => {
            let text = with(cx, |s| s.ui.as_ref().map(|u| u.d_text.clone())).map(|e| e.read(cx).value().to_string()).unwrap_or_default().trim().to_string();
            if text.is_empty() { toast_error(window, cx, "Idea text is required"); return; }
            let notes: Vec<String> = with(cx, |s| s.d_notes.iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect());
            // It closes once the server has it; refused, everything typed is still here.
            let Some(now) = with(cx, |s| (!std::mem::replace(&mut s.d_saving, true)).then_some(s.d_gen)) else { return };
            ask(json!({ "action": "updateNode", "id": id, "text": text, "notes": notes }), cx, move |r, window, cx| {
                let here = with(cx, |s| { let here = s.d_open && s.d_gen == now; if here { s.d_saving = false; } here });
                match r {
                    Err(why) => not_saved(&why, window, cx),
                    Ok(_) => {
                        with(cx, |s| {
                            s.kept.remove(&id);
                            *s.sent.entry(id.clone()).or_default() += 1;
                            // (Words that waited to follow an older save are older than these.)
                            if let Some(w) = s.text_busy.get_mut(&id) { *w = None; }
                            if let Some(n) = s.nodes.iter_mut().find(|n| n.id == id) { n.text = text; n.notes = notes; n.unsaved.clear(); }
                        });
                        if here { close_detail(window, cx); }
                        render(window, cx);
                        load(cx);
                    }
                }
            });
        }
        "child" => { close_detail(window, cx); start_draft(Some(id), None, window, cx); }
        "link" => {
            close_detail(window, cx);
            let linked = with(cx, |s| s.nodes.iter().find(|n| n.id == id).map(|n| n.linked || !n.project.is_empty())).unwrap_or(false);
            // "Unlink" clears a task link and a project scope alike.
            if linked { post(json!({ "action": "unlinkNode", "id": id }), cx, |_, _, cx| load(cx)); } else { open_link(&id, window, cx); }
        }
        "media" => node_media(&id, window, cx),
        "delete" => {
            close_detail(window, cx);
            let under = with(cx, |s| tree::subtree(&s.nodes, &id).len().saturating_sub(1));
            w::confirm(window, cx, w::Confirm { title: "Delete idea".into(), message: delete_words(under).into(), ok: "Delete".into(), danger: true }, move |_, cx| {
                let gone = id.clone();
                post(json!({ "action": "deleteNode", "id": id }), cx, move |d, _, cx| {
                    // What was under it and not saved goes with it.
                    if truthy(&d["ok"]) { with(cx, |s| { let g = tree::subtree(&s.nodes, &gone); s.nodes.retain(|n| !g.contains(&n.id)); }); }
                    load(cx);
                });
            });
        }
        _ => {}
    }
}

pub(super) fn label(t: &'static str) -> Div { div().text_size(T::TEXT_12).text_color(T::text_secondary()).child(t) }

/// An idea's details (#mm-detail-modal).
pub(super) fn detail(s: &M) -> Option<AnyElement> {
    let u = s.ui.as_ref()?;
    let act = |a: &'static str| move |_: &ClickEvent, window: &mut Window, cx: &mut App| super::d_act(a, window, cx);
    let mut col = div().flex().flex_col().gap(T::SP_10).p(T::SP_16)
        .child(div().text_size(T::TEXT_16).font_weight(T::W_SEMIBOLD).text_color(T::text()).child(s.d_title.clone()));
    if !s.d_editing {
        // The link (.mmd-link): a task or subtask, a project scope, or gone.
        if !s.d_link_kind.is_empty() {
            let missing = s.d_link_kind == "missing";
            let fg = if missing { T::text_muted() } else { T::green() };
            col = col.child(div().flex().gap(T::SP_6).px(T::SP_10).py(T::SP_6 + px(1.)).rounded(T::R_FIELD).bg(if missing { T::bg_tertiary() } else { T::green_dim() })
                .text_color(fg).text_size(T::TEXT_13)
                .child(div().pt(T::SP_2).child(w::icon(if s.d_link_kind == "scope" { IconName::Folder } else { IconName::Link }, T::ICON_MD)))
                .child(div().min_w_0().when(s.d_link_todo == 0, |d| d.flex_1()).child(s.d_link_main.clone()))
                .when(s.d_link_todo > 0, |d| d.child(div().pt(T::SP_2).child(w::icon(if s.d_link_todo == 2 { IconName::SquareCheck } else { IconName::Square }, T::ICON_MD)))
                    .child(div().flex_1().min_w_0().child(s.d_link_text.clone())))
                .when(!s.d_link_st.is_empty(), |d| d.child(div().text_color(T::text_muted()).child(s.d_link_st.clone()))));
        }
        // The notes (.mmd-notes), each with its dot.
        for t in &s.d_view_notes {
            col = col.child(div().flex().items_start().gap(T::SP_10).px(T::SP_10).py(T::SP_8).rounded(T::R_CONTROL).border_1().border_color(T::border_subtle()).bg(T::bg_tertiary())
                .child(div().mt(T::SP_8).flex_none().size(T::SP_4 + px(1.)).rounded_full().bg(T::accent()))
                .child(div().flex_1().min_w_0().text_size(T::TEXT_14).text_color(T::text_secondary()).child(t.clone())));
        }
        // The media strip (.card-media): thumbnails, then the paperclip.
        let mut strip = div().flex().flex_wrap().gap(T::SP_4 + px(1.)).pt(T::SP_6);
        for (i, t) in s.d_thumbs.iter().enumerate() {
            let id = t.id.clone();
            let icon = match t.kind.as_str() { "video" => IconName::Film, "audio" => IconName::Music, "pdf" => IconName::FileText, "image" => IconName::Image, _ => IconName::File };
            let cell = div().id(("mmd-thumb", i)).size(T::SP_40).rounded(T::R_FIELD).border_1().border_color(T::border()).hover(|d| d.border_color(T::accent()))
                .bg(T::bg_tertiary()).overflow_hidden().flex().items_center().justify_center().cursor_pointer().text_color(T::text_muted())
                .child(match &t.image { Some(img_) => img(img_.clone()).size_full().object_fit(ObjectFit::Cover).into_any_element(), None => w::icon(icon, T::ICON_XL - T::SP_2).into_any_element() })
                .on_click(move |_, window, cx| super::open_media(&id, window, cx));
            strip = strip.child(w::tip(cell, t.name.clone()));
        }
        strip = strip.child(w::square_button("mmd-attach", IconName::Paperclip, "Media", w::SquareLook::Outline, T::SP_40, T::ICON_MD).on_click(act("media")));
        col = col.child(strip);
    } else {
        let mut ed = div().flex().flex_col().gap(T::SP_4).child(label("Idea")).child(w::textarea(&u.d_text)).child(div().h(T::SP_6)).child(label("Notes"));
        // The notes as rows (.mmd-note-row): a box each, and ✕.
        for (i, e) in u.d_notes.iter().enumerate() {
            ed = ed.child(div().flex().gap(T::SP_6).pb(T::SP_2)
                .child(div().flex_1().min_w_0().child(w::textarea(e)))
                .child(w::square_button(("mmd-note-del", i), IconName::X, "Remove", w::SquareLook::Outline, T::SP_32, T::ICON_MD)
                    .on_click(move |_, window, cx| super::d_note_del(i, window, cx))));
        }
        ed = ed.child(w::dashed_button("mmd-add-note", "+ Add note").on_click(act("add-note")));
        col = col.child(ed);
    }
    // While editing: Cancel and Save only (the web's editor foot, A8).
    col = if s.d_editing {
        col.child(div().flex().justify_end().gap(T::SP_8).pt(T::SP_4)
            .child(w::button("mmd-cancel", "Cancel").on_click(act("cancel")))
            .child(w::primary("mmd-save", "Save").on_click(act("save"))))
    } else {
        col.child(div().flex().gap(T::SP_8).pt(T::SP_4)
            .child(w::button("mmd-edit", "Edit").flex_1().on_click(act("edit")))
            .child(w::button("mmd-child", "+ Child").flex_1().on_click(act("child")))
            .child(w::button("mmd-link", s.d_link_label.clone()).flex_1().on_click(act("link")))
            .child(w::button("mmd-media", "Media").flex_1().on_click(act("media")))
            .child(w::danger("mmd-delete", "Delete").flex_1().on_click(act("delete")))
            .child(w::button("mmd-close", "Close").flex_1().on_click(act("close"))))
    };
    // Esc closes it, and asks first when something typed is not saved (a
    // text box's own Escape too).
    Some(col.track_focus(&u.d_focus)
        .capture_action(|_: &Escape, window, cx| { cx.stop_propagation(); super::d_act("esc", window, cx); })
        .on_key_down(|e, window, cx| if e.keystroke.key == "escape" { cx.stop_propagation(); super::d_act("esc", window, cx); })
        .into_any_element())
}
