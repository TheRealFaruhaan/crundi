//! An idea's details (MM11, MM12): a column beside the living map, over it
//! where the view is narrow. Its words, its link, its notes, its media, what
//! can be done with it; and its editor, open until the server has the words.

use super::{sizes::*, *};
use crate::util::truthy;
use crundi_core::{day, driver::rendered, time};
use crundi_theme::{Ico, T};
use crundi_widgets::{self as w, IconName, Kind};
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::{input::Escape, Sizable as _};
use crundi_workspace::media::{self, Strip};
use serde_json::json;
use std::rc::Rc;

/// The link line: a card, a subtask, one that is gone, a project (its own,
/// or from the idea above); `open`: the card it goes to.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct Line { pub(super) icon: Ico, pub(super) tone: Tone, pub(super) words: String, pub(super) open: Option<(String, String)> }

/// What the details say of their idea.
#[derive(Clone, Debug, Default, PartialEq)]
pub(super) struct Shown { pub(super) text: String, pub(super) line: Option<Line>, pub(super) notes: Vec<String>, pub(super) kids: usize, pub(super) folded: bool, pub(super) unlink: bool, changed: String }

pub(super) fn line_of(n: &Node, names: &Names) -> Option<Line> {
    let i = &n.info;
    if n.linked && (i.is_null() || truthy(&i["missing"])) { return Some(Line { icon: Ico::Unlink, tone: Tone::Bad, words: "Linked item no longer exists".into(), open: None }); }
    if n.linked {
        // (Deleted: no way to open it.)
        let gone = truthy(&i["deleted"]);
        let project = Some(n.card.0.clone()).filter(|p| !p.is_empty()).unwrap_or_else(|| s_of(i, "project"));
        return Some(Line { icon: if gone { Ico::Unlink } else { Ico::Link }, tone: if gone { Tone::Bad } else { Tone::Link }, words: link_words(i, names), open: (!gone && !n.card.1.is_empty()).then(|| (project, n.card.1.clone())) });
    }
    let plain = |icon, words| Some(Line { icon, tone: Tone::Plain, words, open: None });
    if !n.project.is_empty() { return plain(Ico::Folder, format!("Scoped to project \u{201c}{}\u{201d} (no task linked)", names.of(&n.project))); }
    if !n.eff.is_empty() { return plain(Ico::Indent, format!("In project \u{201c}{}\u{201d} (from the idea above)", names.of(&n.eff))); }
    None
}

/// "just now", "5 min ago", "2 h ago", "3 days ago", then the day.
pub(super) fn ago<Z: chrono::TimeZone>(tz: &Z, at: &str, now: f64) -> String where Z::Offset: std::fmt::Display {
    let Some(t) = time::parse_iso(at) else { return String::new() };
    let s = (now - t).max(0.) as u64;
    match s {
        0..60 => "just now".into(),
        60..3600 => format!("{} min ago", s / 60),
        3600..86400 => format!("{} h ago", s / 3600),
        86400..2592000 => format!("{} ago", plural((s / 86400) as usize, "day")),
        _ => day::date_text(tz, (t * 1000.) as i64, (now * 1000.) as i64, day::DateOpts { clock: false, today: true, ..Default::default() }),
    }
}

/// Its words being changed.
struct Editor { text: Entity<w::TextareaState>, notes: Vec<Entity<w::TextareaState>>, was: (String, Vec<String>), none: bool, why: String, saving: bool, _subs: Vec<Subscription> }

/// The words as they would be saved.
fn words(text: &str, notes: impl IntoIterator<Item = String>) -> (String, Vec<String>) { (text.trim().to_string(), notes.into_iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect()) }

impl Editor {
    fn read(&self, cx: &App) -> (String, Vec<String>) { words(&self.text.read(cx).value(), self.notes.iter().map(|e| e.read(cx).value().to_string())) }
}

pub struct Details {
    pub(super) id: String,
    at: WeakEntity<M>,
    pub(super) said: Shown,
    /// "2 h ago", worked out as it opens or as the idea changes: no clock.
    when: String,
    /// Over the map, not beside it.
    pub(super) sheet: bool,
    focus: FocusHandle,
    scroll: ScrollHandle,
    editor: Option<Editor>,
    pub(super) strip: Entity<Strip>,
}

fn said_of(m: &M, d: &Data, n: &Node, names: &Names, collab: bool) -> Shown {
    Shown {
        text: n.text.clone(), line: line_of(n, names), notes: n.notes.clone(), kids: d.nodes.iter().filter(|x| x.parent.as_deref() == Some(n.id.as_str())).count(), folded: m.collapsed.contains(&n.id),
        // A collaborator's idea always has their project (the server puts it
        // back): only a card is unlinked (F90).
        unlink: n.linked || (!n.project.is_empty() && !collab),
        changed: if n.updated.is_empty() { n.created.clone() } else { n.updated.clone() },
    }
}

fn say_of(at: &At, id: &str, cx: &mut App) -> Option<Shown> {
    let (names, collab, n) = (Names::now(cx), crundi_shell::stores(cx).projects.read(cx).collaborator(), node(id, cx)?);
    Some(with(at, cx, |s| said_of(s.m, s.d, &n, &names, collab)))
}

pub(super) fn detail_of(at: &At, cx: &App) -> Option<Entity<Details>> { at.read(cx).detail.clone() }

/// Open an idea's details. One not on the server yet has only its words.
pub(super) fn open_detail(at: &At, id: &str, window: &mut Window, cx: &mut App) {
    let Some(n) = node(id, cx) else { return };
    if detail_of(at, cx).is_some_and(|d| { let d = d.read(cx); d.id == id && d.editor.is_some() }) { return; }
    if n.pending { if !n.unsaved.is_empty() { start_edit(at, id, window, cx); } return; }
    let (a, id) = (at.clone(), id.to_string());
    leave_detail(at, window, cx, move |window, cx| {
        let Some(said) = say_of(&a, &id, cx) else { return };
        close_detail(&a, cx);
        let when = ago(&chrono::Local, &said.changed, time::now_secs());
        let strip = media_strip(&a, &id, cx);
        let d = cx.new(|cx| Details { id: id.clone(), at: a.downgrade(), said, when, sheet: false, focus: cx.focus_handle(), scroll: ScrollHandle::new(), editor: None, strip });
        a.update(cx, |m, _| m.detail = Some(d.clone()));
        marked(&a, cx);
        seat_detail(&a, window, cx);
    });
}

/// Beside the map, or over it, by the view's width.
pub(super) fn seat_detail(at: &At, window: &mut Window, cx: &mut App) {
    let Some(d) = detail_of(at, cx) else { return };
    let over = at.read(cx).width() < SIDE_FROM;
    if d.read(cx).sheet == over { return; }
    d.update(cx, |d, cx| { d.sheet = over; cx.notify(); });
    redraw(at, cx);
    if !over { w::close_dialog(window, cx); return; }
    let (a, me) = (at.downgrade(), d.downgrade());
    w::modal_pinned(window, cx, T::FORM_W, d.clone().into(), move |_, cx| {
        // Closed by Esc, the scrim or its button.
        if let (Some(at), Some(d)) = (a.upgrade(), me.upgrade()) { d.update(cx, |d, _| d.sheet = false); if detail_of(&at, cx).as_ref() == Some(&d) { close_detail(&at, cx); } }
    });
    let me = d.downgrade();
    // (Whatever was typed asks: the layer's own rule lets a word or two go.)
    w::modal_asks(cx, move |cx| w::Dirty { changed: if me.upgrade().is_some_and(|d| d.read(cx).edited(cx)) { 3 } else { 0 }, of: 3 });
    d.read(cx).focus.clone().focus(window, cx);
}

pub(super) fn close_detail(at: &At, cx: &mut App) {
    let Some(d) = at.update(cx, |m, _| m.detail.take()) else { return };
    if d.update(cx, |d, _| std::mem::replace(&mut d.sheet, false)) { soon(at, cx, |_, window, cx| w::close_dialog(window, cx)); }
    marked(at, cx);
}

/// Go on from the details: words typed there and not saved ask first (A8).
pub(super) fn leave_detail(at: &At, window: &mut Window, cx: &mut App, go: impl Fn(&mut Window, &mut App) + 'static) {
    let edited = detail_of(at, cx).is_some_and(|d| d.read(cx).edited(cx));
    if !edited { return go(window, cx); }
    // (Stay: the keys go back to the box they were in; the question takes them.)
    let keys = window.focused(cx);
    w::leave(window, cx, None, move |yes, window, cx| if yes { go(window, cx) } else if let Some(k) = &keys { k.focus(window, cx) });
}

/// Esc, ×: closed, the keys back on the map.
pub(super) fn shut_detail(at: &At, window: &mut Window, cx: &mut App) {
    let a = at.clone();
    leave_detail(at, window, cx, move |window, cx| { close_detail(&a, cx); focus_canvas(&a, window, cx); });
}

/// The map changed: the details say what it says now. Words being typed stay,
/// also when their idea was deleted elsewhere (saving says so).
pub(super) fn keep_detail(at: &At, _: &mut Window, cx: &mut App) {
    let Some(d) = detail_of(at, cx) else { return };
    let id = d.read(cx).id.clone();
    let Some(said) = say_of(at, &id, cx) else { if d.read(cx).editor.is_none() { close_detail(at, cx); } return };
    if d.read(cx).said == said { return; }
    d.update(cx, |d, cx| {
        if d.said.changed != said.changed { d.when = ago(&chrono::Local, &said.changed, time::now_secs()); }
        d.said = said;
        cx.notify();
    });
}

// ─── What its buttons do ───

pub(super) fn d_act(at: &At, a: &str, window: &mut Window, cx: &mut App) {
    let Some(d) = detail_of(at, cx) else { return };
    let (id, sheet) = { let d = d.read(cx); (d.id.clone(), d.sheet) };
    match a {
        "close" => shut_detail(at, window, cx),
        "edit" => d.update(cx, |d, cx| d.edit(window, cx)),
        "cancel" => d.update(cx, |d, cx| { d.editor = None; d.focus.clone().focus(window, cx); cx.notify(); }),
        "add-note" => d.update(cx, |d, cx| d.add_note(window, cx)),
        "save" => save(at, &d, window, cx),
        "child" => { if sheet { close_detail(at, cx); } start_draft(at, Some(id), None, window, cx); }
        "link" if d.read(cx).said.unlink => send(json!({ "action": "unlinkNode", "id": id }), "unlink the idea", cx, |_, cx| load(cx)),
        "link" => open_link(at, &id, window, cx),
        "move" => open_move(at, &id, window, cx),
        "fold" => fold(at, &id, window, cx),
        "delete" => ask_delete(at, &id, window, cx),
        "open" => if let Some((project, card)) = d.read(cx).said.line.as_ref().and_then(|l| l.open.clone()) { if sheet { close_detail(at, cx); } open_card(at, project, card, cx); },
        _ => {}
    }
}

/// The card on its board, its project opened first.
fn open_card(at: &At, project: String, card: String, cx: &mut App) {
    if !project.is_empty() && project != crundi_shell::project(cx) { crundi_shell::stores(cx).projects.update(cx, |p, cx| p.pick(&project, cx)); }
    crate::util::show_tab(cx, "kanban");
    show_card(at.clone(), card, 0, cx);
}
/// The board may still be on its way: asked again for some seconds.
fn show_card(at: At, card: String, tries: u32, cx: &mut App) {
    after(&at.clone(), cx, if tries == 0 { 0 } else { 200 }, move |at, window, cx| if crate::kanban::show_card(&card, true, 0, window, cx).is_none() && tries < 40 { show_card(at.clone(), card, tries + 1, cx); });
}

/// Saved in its turn (B8). It closes once the server has it; refused, all
/// that was typed is still here, and why.
fn save(at: &At, d: &Entity<Details>, window: &mut Window, cx: &mut App) {
    let go = d.update(cx, |d, cx| {
        let e = d.editor.as_mut()?;
        if e.saving { return None; }
        let (text, notes) = e.read(cx);
        e.none = text.is_empty();
        e.why.clear();
        cx.notify();
        if e.none { let t = e.text.clone(); t.update(cx, |t, cx| t.focus(window, cx)); return None; }
        e.saving = true;
        Some((d.id.clone(), text, notes, e.text.entity_id()))
    });
    let Some((id, text, notes, editor)) = go else { return };
    let (at, me) = (at.downgrade(), d.downgrade());
    save_all(&id, text, notes, cx, move |r, cx| {
        // Closed since, or its words are being typed anew: those stay.
        let here = me.upgrade().filter(|d| at.upgrade().is_some_and(|at| detail_of(&at, cx).as_ref() == Some(d)) && d.read(cx).editor.as_ref().is_some_and(|e| e.text.entity_id() == editor));
        let why = r.err().map(|w| format!("Could not save the idea: {w}"));
        match (here, why) {
            (Some(d), None) => d.update(cx, |d, cx| { d.editor = None; cx.notify(); }),
            (Some(d), Some(why)) => d.update(cx, |d, cx| { if let Some(e) = d.editor.as_mut() { e.saving = false; e.why = why; } cx.notify(); }),
            (None, Some(why)) => say(cx, &why),
            (None, None) => {}
        }
    });
}

fn note_box(text: &str, window: &mut Window, cx: &mut Context<Details>) -> Entity<w::TextareaState> {
    let text = text.to_string();
    cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(1, 8).placeholder("Note\u{2026}").default_value(text))
}

impl Details {
    pub(super) fn when(&self) -> &str { &self.when }
    pub(super) fn editing(&self) -> bool { self.editor.is_some() }
    /// Something typed here is not saved.
    pub(super) fn edited(&self, cx: &App) -> bool { self.editor.as_ref().is_some_and(|e| e.read(cx) != e.was) }
    pub(super) fn boxes(&self) -> Option<(Entity<w::TextareaState>, Vec<Entity<w::TextareaState>>)> { self.editor.as_ref().map(|e| (e.text.clone(), e.notes.clone())) }
    pub(super) fn says(&self) -> Option<(bool, String)> { self.editor.as_ref().map(|e| (e.none, e.why.clone())) }

    fn edit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let (text, notes) = (self.said.text.clone(), self.said.notes.clone());
        let e = cx.new(|cx| w::TextareaState::new(window, cx).auto_grow(2, 8).default_value(text.clone()));
        // The words under it go as soon as there are some again.
        let sub = cx.subscribe(&e, |d: &mut Self, _, ev: &w::InputEvent, cx| if matches!(ev, w::InputEvent::Change) && d.editor.as_mut().is_some_and(|e| std::mem::take(&mut e.none)) { cx.notify(); });
        let boxes = notes.iter().map(|t| note_box(t, window, cx)).collect();
        e.update(cx, |e, cx| e.focus(window, cx));
        self.editor = Some(Editor { text: e, notes: boxes, was: words(&text, notes), none: false, why: String::new(), saving: false, _subs: vec![sub] });
        // A box knows how many lines its words take once it was drawn, and
        // is as high as that from the next drawing on.
        cx.on_next_frame(window, |_, window, cx| cx.on_next_frame(window, |_, _, cx| cx.notify()));
        cx.notify();
    }
    fn add_note(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let b = note_box("", window, cx);
        let Some(e) = self.editor.as_mut() else { return };
        e.notes.push(b.clone());
        b.update(cx, |b, cx| b.focus(window, cx));
        cx.notify();
    }
    pub(super) fn drop_note(&mut self, i: usize, cx: &mut Context<Self>) { if let Some(e) = self.editor.as_mut() { if i < e.notes.len() { e.notes.remove(i); cx.notify(); } } }

    fn go(&self, a: &'static str) -> impl Fn(&ClickEvent, &mut Window, &mut App) + 'static { let at = self.at.clone(); move |_, window, cx| if let Some(at) = at.upgrade() { d_act(&at, a, window, cx) } }
}

// ─── Its media ───

/// The strip (squares, Attach), live by itself. Over the map the details give
/// way to the media dialog, and come back once that closes.
fn media_strip(at: &At, id: &str, cx: &mut App) -> Entity<Strip> {
    let link = json!({ "type": "node", "nodeId": id });
    let strip = media::strip(link.clone(), cx);
    let project = super::place::project_of(at, cx);
    let (at, id) = (at.downgrade(), id.to_string());
    strip.update(cx, |s, _| s.on_attach(move |_, cx| {
        let over = at.upgrade().filter(|at| detail_of(at, cx).is_some_and(|d| d.read(cx).sheet));
        let id = id.clone();
        let back = over.map(|at| { close_detail(&at, cx); Rc::new(move |window: &mut Window, cx: &mut App| open_detail(&at, &id, window, cx)) as crate::media::Back });
        crate::media::open(&project, "Idea media", crate::media::Scope::linked(link.clone(), None), None, back, cx);
    }));
    strip
}

// ─── How it is drawn ───

/// A row of things to do: its icon, its words (the web's `.ds-mi`).
pub(super) fn todo_row(id: &'static str, icon: Ico, words: impl Into<SharedString>, danger: bool, go: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static) -> Stateful<Div> {
    let words: SharedString = words.into();
    let fg = |c: Hsla| if danger { T::bad() } else { c };
    div().id(id).role(Role::Button).aria_label(words.clone()).tab_index(0).w_full().flex().items_start().gap(T::S_3 - T::S_05).py(T::S_2).px(T::S_2).rounded(T::R_ITEM).cursor_pointer()
        .hover(|d| d.bg(T::bg3())).focus_visible(|d| d.bg(T::bg3()).shadow(vec![BoxShadow { color: T::accent(), offset: point(px(0.), px(0.)), blur_radius: px(0.), spread_radius: T::S_05, inset: true }]))
        .child(div().flex_none().mt(T::S_05).text_color(fg(T::t3())).child(w::ico(icon, ROW_IC)))
        .child(div().relative().flex_1().min_w_0().text_size(T::TX).line_height(relative(T::LH)).font_weight(T::W_500).text_color(fg(T::t1())).child(w::find::mark(words.clone())).child(words))
        .on_click(go)
}

/// A box of words of the editor. The kit puts padding of its own inside the
/// shared text area's: at its smallest that is 4 at the sides, taken off here.
fn words_box(e: &Entity<w::TextareaState>, name: &'static str) -> impl IntoElement {
    w::textarea(e).aria_label(name).with_size(KIT).px(T::S_3 - KIT.input_px()).min_h(AREA_MIN).items_start()
}

impl Details {
    fn view(&self) -> Div {
        let s = &self.said;
        let part = |t: &'static str| div().flex().flex_col().gap(T::S_4).child(w::field_label(t));
        let quiet = |t: String| div().text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child(t);
        let mut col = div().flex().flex_col().gap(T::S_4).child(div().text_size(SIDE_TEXT).line_height(relative(T::LH)).text_color(T::t1()).child(s.text.clone()));
        if let Some(l) = &s.line {
            let (ic, fg) = match l.tone { Tone::Link => (T::ok(), T::t2()), Tone::Bad => (T::bad(), T::bad()), _ => (T::t3(), T::t2()) };
            col = col.child(div().flex().items_center().gap(T::S_2).text_size(LINK_TEXT).line_height(relative(LINK_LH)).text_color(fg)
                .child(div().flex_none().text_color(ic).child(w::ico(l.icon, T::IC))).child(div().flex_1().min_w_0().child(l.words.clone()))
                .when(l.open.is_some(), |d| d.child(w::small_button("mmd-open", "Open", Some(IconName::ExternalLink), Kind::Ghost).on_click(self.go("open")))));
        }
        let notes = if s.notes.is_empty() { quiet("No notes yet".into()) } else {
            div().flex().flex_col().gap(T::S_1).children(s.notes.iter().map(|t| div().flex().items_start().text_size(T::TX).line_height(relative(T::LH)).text_color(T::t1())
                .child(div().flex_none().w(NOTE_IN).pt(NOTE_DOT_TOP).child(div().size(NOTE_DOT).rounded_full().bg(T::t3()))).child(div().flex_1().min_w_0().child(t.clone()))))
        };
        col = col.child(part("Notes").child(notes));
        let meta: Vec<String> = [(s.kids > 0).then(|| format!("{} under it", plural(s.kids, "idea"))), (!self.when.is_empty()).then(|| format!("edited {}", self.when))].into_iter().flatten().collect();
        if !meta.is_empty() { col = col.child(quiet(meta.join(" \u{b7} "))); }
        col.child(part("Media").child(self.strip.clone())).child(self.acts())
    }

    fn acts(&self) -> Div {
        let s = &self.said;
        div().flex().flex_col().mx(-T::S_2).pt(T::S_2).border_t_1().border_color(T::line())
            .child(todo_row("mmd-edit", Ico::Pencil, "Edit", false, self.go("edit")))
            .child(todo_row("mmd-child", Ico::Plus, "Add child", false, self.go("child")))
            .child(todo_row("mmd-link", if s.unlink { Ico::Unlink } else { Ico::Link }, if s.unlink { "Unlink" } else { "Link / scope" }, false, self.go("link")))
            .child(todo_row("mmd-move", Ico::Move, "Move", false, self.go("move")))
            .when(s.kids > 0, |d| d.child(todo_row("mmd-fold", if s.folded { Ico::Eye } else { Ico::EyeOff }, if s.folded { "Show the ideas under it" } else { "Fold the ideas under it" }, false, self.go("fold"))))
            .child(todo_row("mmd-delete", Ico::Trash, "Delete", true, self.go("delete")))
    }

    fn editor(&self, e: &Editor, cx: &mut Context<Self>) -> Div {
        let mut notes = div().flex().flex_col().gap(T::S_2).child(w::field_label("Notes").mb(T::S_2));
        for (i, n) in e.notes.iter().enumerate() {
            notes = notes.child(div().flex().items_start().gap(T::S_1).child(div().flex_1().min_w_0().child(words_box(n, "Note")))
                .child(w::icon_button(("mmd-note-del", i), IconName::X, "Remove note").on_click(cx.listener(move |d, _, _, cx| d.drop_note(i, cx)))));
        }
        div().flex().flex_col().gap(T::S_4)
            .child(div().flex().flex_col().gap(T::S_2).child(words_box(&e.text, "Idea")).when(e.none, |d| d.child(w::field_msg("mmd-none", "Idea text is required"))))
            .child(notes.child(div().flex().justify_center().child(w::small_button("mmd-add-note", "Add note", Some(IconName::Plus), Kind::Ghost).on_click(self.go("add-note")))))
            .when(!e.why.is_empty(), |d| d.child(w::alert_line(e.why.clone())))
    }

    /// Cancel and Save, in the column or in the dialog's foot.
    fn answers(&self, e: &Editor) -> Vec<AnyElement> {
        vec![w::small_button("mmd-cancel", "Cancel", None, Kind::Default).on_click(self.go("cancel")).into_any_element(),
            if e.saving { w::busy("mmd-save", "Save", Kind::Primary, w::Ctl::Small).into_any_element() } else { w::small_button("mmd-save", "Save", Some(IconName::Check), Kind::Primary).on_click(self.go("save")).into_any_element() }]
    }
}

impl Render for Details {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-details");
        let title = if self.editor.is_some() { "Edit idea" } else { "Idea" };
        let e = self.editor.take();
        let body = match &e { Some(e) => self.editor(e, cx), None => self.view() };
        let answers = e.as_ref().map(|e| self.answers(e));
        self.editor = e;
        // Esc closes it (a text box's own too), asking first when something
        // typed is not saved; over the map that is the dialog layer's.
        let (a1, a2, sheet) = (self.at.clone(), self.at.clone(), self.sheet);
        let root = div().track_focus(&self.focus).min_h_0().text_color(T::t1());
        let root = if sheet {
            root.flex().flex_col().w_full().max_h_full().child(w::dialog("mmd-body", dialog_head(title, None), div().px(T::S_5).py(T::S_1).child(body),
                Some(dialog_foot().children(answers.unwrap_or_else(|| vec![w::button("mmd-close", "Close").on_click(self.go("close")).into_any_element()])).into_any_element())))
        } else {
            root.size_full().flex().flex_col().bg(T::bg1()).border_l_1().border_color(T::line())
                .capture_action(move |_: &Escape, window, cx| if let Some(at) = a1.upgrade() { cx.stop_propagation(); shut_detail(&at, window, cx) })
                .on_key_down(move |e, window, cx| if e.keystroke.key == "escape" { if let Some(at) = a2.upgrade() { cx.stop_propagation(); shut_detail(&at, window, cx) } })
                .child(div().flex().flex_none().items_center().gap(T::S_2).h(T::H_ROW).pl(T::S_4).pr(T::S_2).border_b_1().border_color(T::line())
                    .child(div().flex_1().min_w_0().text_size(T::TX).font_weight(T::W_500).child(title)).child(w::icon_button("mmd-close", IconName::X, "Close").on_click(self.go("close"))))
                .child(div().relative().flex_1().min_h_0().child(div().id("mmd-body").size_full().overflow_y_scroll().track_scroll(&self.scroll).p(T::S_4)
                    .child(body).when_some(answers, |d, a| d.child(div().flex().justify_end().gap(T::S_2).pt(T::S_4).children(a)))).child(w::bar_over("mmd-bar", &self.scroll)))
        };
        match self.at.upgrade() { Some(at) => zoom_keys(root, &at), None => root }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn when_it_was_edited() {
        let now = time::parse_iso("2026-12-24T12:00:00Z").unwrap();
        let say = |t: &str| ago(&chrono::Utc, t, now);
        assert_eq!(say("2026-12-24T11:59:30Z"), "just now");
        assert_eq!(say("2026-12-24T11:55:00Z"), "5 min ago");
        assert_eq!(say("2026-12-24T10:00:00.000Z"), "2 h ago");
        assert_eq!((say("2026-12-23T11:00:00Z"), say("2026-12-21T11:00:00Z")), ("1 day ago".into(), "3 days ago".into()));
        assert_eq!((say("2026-10-02T12:00:00Z"), say("2025-10-02T12:00:00Z")), ("2 Oct".into(), "2 Oct 2025".into()));
        assert_eq!((say(""), say("2026-12-24T12:00:09Z")), ("".into(), "just now".into()));
    }

    #[test]
    fn the_link_line() {
        let names = Names::default();
        let mut n = Node { linked: true, card: ("quay".into(), "k1".into(), "".into()), info: json!({ "kind": "task", "project": "quay", "title": "Lines", "status": "done" }), ..Default::default() };
        let l = line_of(&n, &names).unwrap();
        assert_eq!((l.words.as_str(), l.tone, l.open), ("Kanban: quay \u{b7} Lines [Done]", Tone::Link, Some(("quay".into(), "k1".into()))));
        // In the trash: said, and nothing to open.
        n.info["deleted"] = json!(true);
        let l = line_of(&n, &names).unwrap();
        assert_eq!((l.words.as_str(), l.tone, l.open), ("Kanban: quay \u{b7} Lines [Done, deleted]", Tone::Bad, None));
        n.info = json!({ "missing": true });
        assert_eq!(line_of(&n, &names).unwrap().words, "Linked item no longer exists");
        assert!(line_of(&Node::default(), &names).is_none());
    }
}
