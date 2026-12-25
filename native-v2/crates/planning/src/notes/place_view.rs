//! One place of the notes as it is drawn (the tab's page, or a pane): the pages
//! to choose from, the page being written, or what stands there without one.
//!
//! One text box per place serves whichever block (or table cell) has the
//! caret. It holds the block's words, formatted as they are at rest (text
//! decorations from the runs; a code block's colours from its language), and
//! each change of the words is diffed into the runs (doc::edit_runs): the
//! model keeps the source (doc.rs), the box never shows it. Offsets cross
//! between the two with doc::box_to_src / src_to_box.
//!
//! The page and the pages to choose from are virtual lists: only the rows on
//! screen are built, and a change splices only the rows whose content changed (a
//! signature per row). block_view.rs draws a block, float_view.rs what floats.

use super::{block_view::{bare_box, grip}, doc, list_view::{bare, first_page_button, list_bar, list_failed, loading, new_page_button, page_row, sig, splice_diff, Rows, FIRST_PAGE}, rich::{code_lang, decorations, Rich}, sizes, store::{Say, S}, PlaceRow};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets::{self as w, InputEvent, InputState, TextareaState};
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::Cell, collections::HashMap, rc::Rc};

pub(super) fn sid(s: impl Into<String>) -> ElementId { ElementId::Name(SharedString::from(s.into())) }

/// The view of a place (the tab's page: key ""; a pane: its key, of its
/// project), made once.
pub(crate) fn place_view(key: &str, project: &str, window: &mut Window, cx: &mut App) -> Entity<PlaceView> {
    let st = super::store(cx);
    if let Some(v) = st.read(cx).views.get(key).cloned() { return v; }
    let k = key.to_string();
    let v = cx.new(|cx| PlaceView::new(k, st.clone(), window, cx));
    st.update(cx, |s, _| { s.views.insert(key.to_string(), v.clone()); });
    let (k, p) = (key.to_string(), project.to_string());
    cx.defer(move |cx| super::store::attach_in(&k, &p, cx));
    v
}

/// One place: the pages to choose from, the page, or what stands there without one.
pub(crate) struct PlaceView {
    pub(super) key: String,
    pub(super) store: Entity<S>,
    /// The store's drag-select, as this frame draws it.
    pub(super) tsel: Option<super::TSel>,
    pub(super) dspot: Option<super::DropSpot>,
    pub(super) title_in: Entity<TextareaState>,
    pub(super) edit_in: Entity<TextareaState>,
    search: Entity<w::BarSearch>,
    pub(super) query_in: Entity<InputState>,
    pub(super) link_in: Entity<InputState>,
    sel_focus: FocusHandle,
    pub(super) div_focus: FocusHandle,
    applied_focus: i32,
    applied_title: i32,
    menu_gen: u64,
    fmt_gen: u64,
    /// The open menu's scroll, and the item last scrolled into view (its
    /// generation, the active item): a menu opens at its current item.
    pub(super) menu_scroll: ScrollHandle,
    pub(super) menu_shown: Cell<(u64, i32)>,
    /// Where the "/" menu of a "/" typed here stands: at the caret, known once
    /// a frame has laid the "/" out.
    pub(super) slash_at: Cell<Option<(f32, f32)>>,
    /// The format bar's size as last laid out (it centres on the selection).
    pub(super) fmt_size: Rc<Cell<(f32, f32)>>,
    /// The block (row, column for a cell; -2 a divider) the text box serves.
    pub(super) edit: Option<(String, i32, i32)>,
    /// The source the box holds the words of; a code block's language (the
    /// box holds its code as it is); a ticked to-do (struck through).
    edit_src: String,
    edit_lang: Option<String>,
    edit_done: bool,
    /// T13: the box's soft wrap (off while a code block that scrolls sideways has the caret).
    edit_wrap: bool,
    /// T13: each code block's sideways scroll (the driver reads it).
    pub(super) code_scroll: HashMap<String, ScrollHandle>,
    pub(super) editing: bool,
    last_sel: (usize, usize),
    /// The page (title, blocks, the tail) and the pages to choose from:
    /// virtual, with each row's signature as last drawn.
    page: ListState,
    page_sigs: Vec<u64>,
    pick: Rows,
    mode: String,
    /// The page on show (a new one lets the old one's caret go).
    shown_page: String,
    /// Formatted text by block / cell ("id-r-c"): its source, done, the parse.
    pub(super) rich: HashMap<String, (String, bool, Rc<Rich>)>,
    _subs: Vec<Subscription>,
}

impl PlaceView {
    fn new(key: String, store: Entity<S>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        let title_in = cx.new(|cx| TextareaState::new(window, cx).auto_grow(1, 6));
        let edit_in = cx.new(|cx| TextareaState::new(window, cx).auto_grow(1, 400));
        let search = cx.new(|cx| w::BarSearch::new("Search pages", window, cx));
        let query_in = cx.new(|cx| InputState::new(window, cx).placeholder("Search languages"));
        let link_in = cx.new(|cx| InputState::new(window, cx).placeholder("Paste or type a link, Enter to apply"));
        let subs = vec![
            cx.subscribe(&title_in, |this, st, ev: &InputEvent, cx| {
                let k = this.key.clone();
                match ev {
                    InputEvent::Change => {
                        let t = st.read(cx).value().to_string();
                        let cur = super::place_row(this.store.read(cx), &k).map(|p| p.title).unwrap_or_default();
                        if t != cur { super::title_edited(&k, &t, cx); }
                    }
                    InputEvent::Focus => super::focused(&k, "title", -1, -1, cx),
                    _ => {}
                }
            }),
            cx.subscribe(&edit_in, |this, st, ev: &InputEvent, cx| {
                let k = this.key.clone();
                let Some((id, r, c)) = this.edit.clone() else { return };
                match ev {
                    InputEvent::Change => {
                        // The words changed: into the runs (typed text takes
                        // its neighbour's style), the box's formatting again.
                        let (t, caret) = { let s = st.read(cx); (s.value().to_string(), s.cursor()) };
                        let code = this.edit_lang.is_some();
                        let src = if code { t } else { doc::runs_to_src(&doc::edit_runs(&doc::src_to_runs(&this.edit_src), &t)) };
                        if src == this.edit_src { return; }
                        this.edit_src = src.clone();
                        let decos = decorations(&src, this.edit_lang.as_deref(), this.edit_done);
                        st.update(cx, |s, cx| s.set_decorations(decos, cx));
                        let at = if code { caret } else { doc::box_to_src(&src, caret) };
                        if r >= 0 { super::cell_edited(&k, &id, r, c, &src, cx); } else { super::edited(&k, &id, &src, at as i32, cx); }
                    }
                    InputEvent::Focus => { this.editing = true; super::focused(&k, &id, r, c, cx); }
                    InputEvent::Blur => { this.editing = false; super::blur(&k, &id, cx); cx.notify(); }
                    _ => {}
                }
            }),
            cx.observe(&edit_in, |this, _, cx| {
                // The selection moved: the format bar follows it (sel_moved).
                if !this.editing { return; }
                this.report_sel(false, cx);
            }),
            cx.subscribe(&search, |this, _, q: &w::SearchSaid, cx| { let (k, q) = (this.key.clone(), q.0.to_string()); cx.defer(move |cx| super::search(&k, &q, cx)); }),
            cx.subscribe(&query_in, |this, st, ev: &InputEvent, cx| if let InputEvent::Change = ev {
                let q = st.read(cx).value().to_string();
                if this.store.read(cx).menu.query != q { super::menu_query(&q, cx); }
            }),
            cx.subscribe(&link_in, |_, st, ev: &InputEvent, cx| if let InputEvent::PressEnter { .. } = ev { let u = st.read(cx).value().to_string(); super::link_apply(&u, cx); }),
        ];
        PlaceView {
            key, store, title_in, edit_in, search, query_in, link_in, sel_focus: cx.focus_handle(), div_focus: cx.focus_handle().tab_index(0).tab_stop(true),
            applied_focus: 0, applied_title: -1, menu_gen: 0, fmt_gen: 0, menu_scroll: ScrollHandle::new(), menu_shown: Cell::new((u64::MAX, -1)), slash_at: Cell::new(None), fmt_size: Rc::new(Cell::new((0., 0.))),
            edit: None, edit_src: String::new(), edit_lang: None, edit_done: false, edit_wrap: true, code_scroll: HashMap::new(), editing: false, last_sel: (0, 0),
            page: ListState::new(0, ListAlignment::Top, T::H_ROW * 8.), page_sigs: vec![], pick: Rows::new(),
            mode: String::new(), shown_page: String::new(), rich: HashMap::new(), tsel: None, dspot: None, _subs: subs,
        }
    }

    /// The model's requests: the caret into a block, a cell, the title or the
    /// selection; the title shown again.
    fn apply(&mut self, p: &PlaceRow, window: &mut Window, cx: &mut Context<Self>) {
        // The block the text box served is gone (another page, the picker):
        // its caret goes with it, as the web's element leaves the page.
        let gone = p.mode != "editor" || self.edit.as_ref().is_some_and(|e| !p.blocks.iter().any(|b| b.b.id == e.0));
        if gone && self.edit.is_some() {
            self.edit = None;
            self.editing = false;
            if self.edit_in.focus_handle(cx).is_focused(window) || self.div_focus.is_focused(window) { window.blur(cx); }
        }
        if p.page_id != self.shown_page {
            self.shown_page = p.page_id.clone();
            if self.title_in.focus_handle(cx).is_focused(window) || self.sel_focus.is_focused(window) { window.blur(cx); }
        }
        if p.title_gen != self.applied_title {
            self.applied_title = p.title_gen;
            let t = p.title.clone();
            if self.title_in.read(cx).value().as_ref() != t.as_str() { self.title_in.update(cx, |st, cx| st.set_value(t, window, cx)); }
        }
        if p.focus_gen != self.applied_focus {
            self.applied_focus = p.focus_gen;
            let (id, r, c, a, b) = p.focus.clone();
            let (a, b) = (a.max(0) as usize, b.max(0) as usize);
            if id == "title" {
                let n = self.title_in.read(cx).value().len();
                self.title_in.update(cx, |st, cx| { st.set_selected_range(a.min(n)..b.min(n), cx); st.focus(window, cx); });
                self.page.scroll_to_reveal_item(0);
            } else if id == "__sel" {
                self.edit = None;
                self.editing = false;
                window.focus(&self.sel_focus, cx);
            } else if let Some((ix, row)) = p.blocks.iter().enumerate().find(|(_, x)| x.b.id == id) {
                self.page.scroll_to_reveal_item(ix + 1);
                if row.b.kind == "divider" {
                    self.edit = Some((id.clone(), -2, -2));
                    self.editing = false;
                    window.focus(&self.div_focus, cx);
                    let k = self.key.clone();
                    cx.defer(move |cx| super::focused(&k, &id, -1, -1, cx));
                } else {
                    let src = if r >= 0 { row.b.rows.get(r as usize).and_then(|x| x.get(c as usize)).cloned().unwrap_or_default() } else { row.b.text.clone() };
                    self.edit = Some((id.clone(), r, c));
                    let on = self.editing;
                    self.edit_lang = (r < 0 && row.b.kind == "code").then(|| code_lang(&row.b));
                    self.edit_done = r < 0 && row.b.kind == "todo" && row.b.checked;
                    self.edit_src = src;
                    let (a, b) = (self.to_box(a), self.to_box(b));
                    self.last_sel = (a, b);
                    self.load_box(Some(a..b), window, cx);
                    self.edit_in.update(cx, |st, cx| st.focus(window, cx));
                    if a != b && p.focus_fmt {
                        // A held drag-selection handed to the box (F187): the
                        // web's mouseup runs maybeFormatBar. The box starts with
                        // the range, so its observer sees no move; once it has
                        // drawn the words (range_to_bounds), the bar opens over them.
                        let me = cx.entity().downgrade();
                        window.on_next_frame(move |_, cx| { let _ = me.update(cx, |this, cx| if this.editing && this.last_sel == (a, b) { this.report_sel(true, cx) }); });
                    }
                    if on {
                        // The box had the keys already, for this block or
                        // another, and says nothing: the model is told here.
                        let k = self.key.clone();
                        cx.defer(move |cx| super::focused(&k, &id, r, c, cx));
                    }
                    self.editing = true;
                }
            }
        }
        // The block with the caret changed under it (another client's edit,
        // the checkbox): the box takes its words and formatting again.
        if let Some((id, r, c)) = self.edit.clone().filter(|e| e.1 > -2 && self.editing) {
            if let Some(row) = p.blocks.iter().find(|x| x.b.id == id) {
                let src = if r >= 0 { row.b.rows.get(r as usize).and_then(|x| x.get(c as usize)).cloned().unwrap_or_default() } else { row.b.text.clone() };
                let done = r < 0 && row.b.kind == "todo" && row.b.checked;
                if src != self.edit_src || done != self.edit_done {
                    self.edit_src = src;
                    self.edit_done = done;
                    self.load_box(None, window, cx);
                }
            }
        }
        // T13: a code block set to scroll (not wrap) keeps its long lines
        // while edited: the box doesn't wrap them, it scrolls sideways to
        // the caret (the web's pre in .nt-code-wrap).
        let want = self.edit.as_ref().filter(|e| self.editing && e.1 == -1)
            .and_then(|(id, _, _)| p.blocks.iter().find(|x| &x.b.id == id))
            .is_none_or(|row| row.b.kind != "code" || row.b.wrap);
        if want != self.edit_wrap {
            self.edit_wrap = want;
            self.edit_in.update(cx, |st, cx| st.set_soft_wrap(want, window, cx));
        }
        // The menu's search, and the link box, take the caret as they open.
        let (mg, query_on, q, fg, link, lv, mine) = {
            let s = self.store.read(cx);
            (s.menu.gen_n, s.menu.query_on && s.menu.open, s.menu.query.clone(), s.fmt.gen_n, s.fmt.link && s.fmt.open, s.fmt.link_value.clone(), s.float.as_ref().is_some_and(|f| f.key() == self.key))
        };
        if mine && query_on && mg != self.menu_gen {
            self.menu_gen = mg;
            self.query_in.update(cx, |st, cx| { st.set_value(q, window, cx); st.focus(window, cx); });
        }
        if mine && link && fg != self.fmt_gen {
            self.fmt_gen = fg;
            self.link_in.update(cx, |st, cx| { st.set_value(lv, window, cx); st.select_all(window, cx); st.focus(window, cx); });
        } else if mine && !link { self.fmt_gen = fg; }
    }

    /// For the driver: the block the box serves, its words, how many
    /// formatted stretches it draws them with, the caret (box offsets).
    pub(crate) fn edit_state(&self, cx: &App) -> serde_json::Value {
        let st = self.edit_in.read(cx);
        let r = st.selected_range();
        serde_json::json!({ "id": self.edit.as_ref().map(|e| e.0.clone()).unwrap_or_default(), "on": self.editing, "text": st.value().to_string(),
            "decos": st.decorations().len(), "bold": st.decorations().iter().filter(|d| d.style.font_weight.is_some()).count(), "colours": st.decorations().iter().filter(|d| d.style.color.is_some()).count(),
            "a": r.start, "b": r.end, "softWrap": self.edit_wrap,
            "caretX": st.cursor_layout().map(|(b, _)| f32::from(b.origin.x)),
            "code": self.code_scroll.iter().map(|(id, h)| (id.clone(), serde_json::json!({ "x": -f32::from(h.offset().x), "max": f32::from(h.max_offset().x),
                "left": f32::from(h.bounds().origin.x), "w": f32::from(h.bounds().size.width) }))).collect::<serde_json::Map<_, _>>() })
    }

    /// The box's selection to the model (sel_moved: the format bar follows
    /// it). `force`: even when the range is the one last seen (a held
    /// drag-selection handed to the box starts with its range, F187).
    fn report_sel(&mut self, force: bool, cx: &mut Context<Self>) {
        let Some((id, _, _)) = self.edit.clone() else { return };
        let (range, rev, caret, span) = { let s = self.edit_in.read(cx); let r = s.selected_range(); let span = (r.start != r.end).then(|| s.range_to_bounds(&r)).flatten(); (r, s.is_selection_reversed(), s.cursor_layout(), span) };
        let sel = (range.start, range.end);
        if sel == self.last_sel && !force { return; }
        self.last_sel = sel;
        let (a, c) = if rev { (range.end, range.start) } else { (range.start, range.end) };
        let (a, c) = (self.to_src(a), self.to_src(c));
        let (x, y) = caret.map(|(b, _)| (f32::from(b.origin.x), f32::from(b.origin.y))).unwrap_or_else(|| self.store.read(cx).caret_xy);
        let k = self.key.clone();
        // The selection's own ends (a double-click selects a word in
        // one go: no caret was seen before it to anchor the bar).
        let span = span.map(|b| (f32::from(b.origin.x), f32::from(b.origin.y), f32::from(b.origin.x + b.size.width)));
        cx.defer(move |cx| super::sel_moved(&k, &id, a as i32, c as i32, x, y, span, cx));
    }

    /// A byte offset of the box's words as an offset of the block's source.
    fn to_src(&self, at: usize) -> usize { if self.edit_lang.is_some() { at.min(self.edit_src.len()) } else { doc::box_to_src(&self.edit_src, at) } }
    /// A source offset as an offset of the box's words.
    fn to_box(&self, at: usize) -> usize { if self.edit_lang.is_some() { at.min(self.edit_src.len()) } else { doc::src_to_box(&self.edit_src, at) } }

    /// The box takes edit_src's words and formatting; the selection given
    /// (box offsets), or the one it had, kept inside the words.
    fn load_box(&mut self, sel: Option<std::ops::Range<usize>>, window: &mut Window, cx: &mut Context<Self>) {
        let text = if self.edit_lang.is_some() { self.edit_src.clone() } else { doc::src_plain(&self.edit_src) };
        let decos = decorations(&self.edit_src, self.edit_lang.as_deref(), self.edit_done);
        self.edit_in.update(cx, |st, cx| {
            let sel = sel.unwrap_or_else(|| st.selected_range());
            let n = text.len();
            if st.value().as_ref() != text.as_str() { st.set_value(text, window, cx); }
            st.set_decorations(decos, cx);
            st.set_selected_range(sel.start.min(n)..sel.end.min(n), cx);
        });
    }

    /// A key while one of this place's boxes has the caret: Some(handled).
    fn on_key(&mut self, name: &str, window: &mut Window, cx: &mut Context<Self>) -> Option<bool> {
        let k = self.key.clone();
        if self.query_in.focus_handle(cx).is_focused(window) {
            return Some(matches!(name, "up" | "down" | "enter" | "tab" | "escape") && super::menu_key(name, cx));
        }
        if self.link_in.focus_handle(cx).is_focused(window) {
            if name == "escape" { super::link_cancel(cx); return Some(true); }
            return Some(false);
        }
        if self.title_in.focus_handle(cx).is_focused(window) { return Some(super::title_key(&k, name, cx)); }
        if self.sel_focus.is_focused(window) { return Some(super::sel_key(&k, name, cx)); }
        if self.div_focus.is_focused(window) {
            let Some((id, _, _)) = self.edit.clone() else { return Some(false) };
            return Some(super::divider_key(&k, &id, name, cx));
        }
        if self.edit_in.focus_handle(cx).is_focused(window) {
            let Some((id, r, c)) = self.edit.clone() else { return Some(false) };
            let (range, rev, text, caret_layout, ib) = { let s = self.edit_in.read(cx); (s.selected_range(), s.is_selection_reversed(), s.value().to_string(), s.cursor_layout(), s.input_bounds()) };
            let (a, cc) = if rev { (range.end, range.start) } else { (range.start, range.end) };
            let (text, cc_box) = (text, cc);
            if self.edit_lang.is_some() && let Some(e) = code_edit(name, &text, range.start, range.end) {
                self.edit_in.update(cx, |st, cx| {
                    st.set_selected_range(e.range.clone(), cx);
                    if !(e.range.is_empty() && e.text.is_empty()) { st.replace(e.text, window, cx); }
                    st.set_selected_range(e.sel.0..e.sel.1, cx);
                });
                return Some(true);
            }
            let (a, cc) = (self.to_src(a), self.to_src(cc));
            if r >= 0 { return Some(super::cell_key(&k, &id, r, c, name, a as i32, cc as i32, cx)); }
            // On the first or last line (visually, from the caret's box; by
            // line breaks before the first layout).
            let (first, last) = match caret_layout {
                Some((b, lh)) if ib.size.height > px(0.) => (b.top() < ib.top() + lh, b.bottom() > ib.bottom() - lh),
                _ => (!text[..cc_box.min(text.len())].contains('\n'), !text[cc_box.min(text.len())..].contains('\n')),
            };
            return Some(super::text_key(&k, &id, name, a as i32, cc as i32, first, last, cx));
        }
        None
    }
}

/// The editor's keys, before the text box's own: true when one of the
/// screen's handlers took it.
pub(crate) fn key(name: &str, window: &mut Window, cx: &mut App) -> bool {
    let views: Vec<Entity<PlaceView>> = super::store(cx).read(cx).views.values().cloned().collect();
    for v in views {
        if let Some(h) = v.update(cx, |v, cx| v.on_key(name, window, cx)) { return h; }
    }
    false
}

const CLOSED: [&str; 9] = ["(", "[", "{", "'", "\"", "`", ")", "]", "}"];

/// A keystroke by native-gpui's names ("enter", "shift-up", "ctrl-b",
/// "ctrl-shift-a"…); "" for one the screen never takes.
pub(crate) fn key_name(k: &Keystroke) -> String {
    let m = &k.modifiers;
    // What a code block closes, by the sign typed (AltGr writes some of them).
    if let Some(c) = k.key_char.as_deref().filter(|c| m.control == m.alt && !m.platform && CLOSED.contains(c)) { return format!("typed:{c}"); }
    // Alt only moves blocks (Alt+Up / Alt+Down).
    if m.alt { return if !m.control && !m.platform && !m.shift && matches!(k.key.as_str(), "up" | "down") { format!("alt-{}", k.key) } else { String::new() }; }
    let ctrl = m.control || m.platform;
    let base = match k.key.as_str() {
        "enter" | "backspace" | "delete" | "up" | "down" | "tab" | "escape" => k.key.clone(),
        x if ctrl && x.chars().count() == 1 => x.to_lowercase(),
        _ => return String::new(),
    };
    format!("{}{}{}", if ctrl { "ctrl-" } else { "" }, if m.shift { "shift-" } else { "" }, base)
}

/// The keys that change a code block's text as they do in Files' editor.
fn code_edit(name: &str, code: &str, lo: usize, hi: usize) -> Option<doc::CodeEdit> {
    match name {
        "tab" | "shift-tab" => doc::code_shift(code, lo, hi, name == "shift-tab"),
        "backspace" if lo == hi => doc::code_unpair(code, lo),
        _ => doc::code_typed(code, lo, hi, name.strip_prefix("typed:")?.chars().next()?),
    }
}

impl Render for PlaceView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("notes");
        let (p, dragging) = {
            let s = self.store.read(cx);
            (super::place_row(s, &self.key), s.drag.as_ref().is_some_and(|d| d.key == self.key))
        };
        let Some(p) = p else { return div().into_any_element() };
        self.apply(&p, window, cx);
        // A drag let go outside the page.
        if dragging && !cx.has_active_drag() { cx.defer(|cx| super::drag_end(false, cx)); }
        if p.mode != self.mode {
            // Another screen in this place: its lists start again.
            self.mode = p.mode.clone();
            self.page.reset(0); self.page_sigs.clear();
            self.pick.reset();
        }
        let p = Rc::new(p);
        let body = match p.mode.as_str() {
            "picker" => self.chooser(&p, cx),
            "editor" => self.page(p.clone(), window, cx),
            _ => instead(&p),
        };
        div().relative().size_full().flex().flex_col().bg(T::bg0()).font_family(T::SANS).text_color(T::t1())
            .child(body)
            .children(self.floats(window, cx))
            .into_any_element()
    }
}

/// What stands where the page would be.
fn instead(p: &PlaceRow) -> AnyElement {
    let new = || first_page_button(sid(format!("nt-new-here-{}", p.key)), &p.key, p.new_busy).into_any_element();
    match &p.say {
        Say::Nothing => div().flex_1().into_any_element(),
        Say::Loading => loading(),
        Say::NotLoaded(why) => {
            let k = p.key.clone();
            w::not_loaded(sid(format!("nt-page-nl-{}", p.key)), "the page", &super::load_err(why), Some(w::act(move |_, cx| super::load_page(&k, cx)))).name("notes").icon(Ico::FileText).into_any_element()
        }
        Say::Gone(why) => w::empty_state(why.clone()).icon(Ico::AlertTriangle).into_any_element(),
        Say::Trashed => w::empty_state(p.say.words()).icon(Ico::Trash).body("Restore it from the Notes tab to edit it.").into_any_element(),
        Say::NoPages => w::empty_state(p.say.words()).icon(Ico::FileText).body(FIRST_PAGE).action(new()).into_any_element(),
        Say::AllBusy => w::empty_state(p.say.words()).icon(Ico::FileText).body("Start a new one, or close a pane to open its page here.").into_any_element(),
    }
}

/// What a page row draws from besides its block: the place's text size and
/// margins, whether its text box or the divider's focus is there, the table's
/// buttons.
#[derive(Hash)]
struct RowLook { scale: u32, narrow: bool, here: Option<(i32, i32)>, cur: bool, div_on: bool }

/// The margins of a page's column, by the window it stands in (the web asks the
/// same of its own).
#[derive(Clone, Copy)]
pub(super) struct Margins { pub(super) narrow: bool, pub(super) left: Pixels, pub(super) right: Pixels, top: Pixels, foot: Pixels }

fn margins(window: &Window) -> Margins {
    let narrow = f32::from(window.viewport_size().width) <= sizes::NARROW;
    if narrow { Margins { narrow, left: sizes::PAGE_PL_NARROW, right: T::S_4, top: T::S_4, foot: sizes::PAGE_PB_NARROW } } else { Margins { narrow, left: sizes::PAGE_PL, right: T::S_6, top: T::S_6, foot: sizes::PAGE_PB } }
}

impl Margins {
    /// The column, its words' margin at the left included.
    fn col(&self) -> Pixels { sizes::WORDS_W + sizes::PAGE_PL + T::S_6 }
}

impl PlaceView {
    /// A pane with no page yet: start one, or open one of the project's.
    fn chooser(&mut self, p: &Rc<PlaceRow>, cx: &mut Context<Self>) -> AnyElement {
        self.pick.set(p.items.clone(), &(), cx);
        let key = p.key.clone();
        let col = || div().w_full().max_w(sizes::PICK_MAX + T::S_4 * 2.).mx_auto().px(T::S_4);
        let search = div().flex_1().min_w_0().grid().grid_cols(1).child(w::bar_search(&self.search, false));
        let head = col().flex_none().pt(T::S_4).pb(T::S_3).flex().items_center().gap(T::S_2).child(search).child(new_page_button(sid(format!("nt-new-{key}")), &key, p.new_busy));
        let failed = (!p.list_err.is_empty()).then(|| col().when(!p.list_again, |d| d.flex_1().min_h_0().flex().flex_col()).when(p.list_again, |d| d.flex_none().pb(T::S_2)).child(list_failed(&key, &p.list_err, p.list_again)));
        let n = p.items.len();
        let body = match &p.bare {
            Some(b) => col().flex_1().min_h_0().flex().flex_col().child(bare(b, None)).into_any_element(),
            None => {
                let rows = list(self.pick.list.clone(), cx.processor(move |this: &mut PlaceView, i: usize, _, cx| {
                    let Some(it) = this.pick.items.get(i).cloned() else { return div().into_any_element() };
                    let (k, id, keys) = (key.clone(), it.id.clone(), this.pick.keys_of(&it.id, cx));
                    let row = page_row(sid(format!("nt-pi-{key}-{id}")), &it, false).off(it.busy).keys(&keys);
                    let row = if it.busy { row } else { row.on(move |_, cx| super::pick(&k, &id, cx)) };
                    div().w_full().flex().justify_center().child(div().w_full().max_w(sizes::PICK_MAX + T::S_4 * 2.).px(T::S_4).when(i + 1 == n, |d| d.pb(T::S_4)).child(row)).into_any_element()
                })).size_full();
                div().relative().flex_1().min_h_0().child(rows).child(list_bar("nt-pick-y", &self.pick.list)).into_any_element()
            }
        };
        div().id(sid(format!("nt-pick-{}", p.key))).size_full().min_h_0().flex().flex_col().child(head).children(failed).child(body).into_any_element()
    }

    /// The page: its title, its blocks and the empty end, in their column.
    fn page(&mut self, p: Rc<PlaceRow>, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let k = super::scale_of(self.store.read(cx));
        let m = margins(window);
        let key = p.key.clone();
        // Each row's signature: what it draws; a changed one is measured again.
        let title_v = self.title_in.read(cx).value().to_string();
        let mut sigs = Vec::with_capacity(p.blocks.len() + 2);
        sigs.push(sig(&(&title_v, k.to_bits(), m.narrow)));
        for r in &p.blocks {
            let here = self.edit.as_ref().filter(|e| e.0 == r.b.id && self.editing).map(|e| (e.1, e.2));
            let div_on = self.edit.as_ref().is_some_and(|e| e.0 == r.b.id && e.1 == -2) && self.div_focus.is_focused(window);
            sigs.push(sig(&(r, RowLook { scale: k.to_bits(), narrow: m.narrow, here, cur: p.cur_id == r.b.id, div_on })));
        }
        sigs.push(sig(&m.narrow));
        splice_diff(&self.page, &self.page_sigs, &sigs);
        self.page_sigs = sigs;
        let nb = p.blocks.len();
        let p2 = p.clone();
        let page_list = list(self.page.clone(), cx.processor(move |this: &mut PlaceView, i: usize, window, cx| {
            let p = &p2;
            let col = div().w_full().max_w(m.col());
            // (A row of a list takes no margins of its own.)
            let mid = |c: Div| div().w_full().flex().justify_center().child(c).into_any_element();
            let words = || div().relative().ml(m.left).mr(m.right);
            if i == 0 {
                let fs = sizes::TITLE * k;
                let empty = this.title_in.read(cx).value().is_empty();
                return mid(col.pt(m.top).pb(T::S_4).child(words().line_height(relative(sizes::LH_TITLE)).text_size(fs).font_weight(T::W_600).min_h(fs * sizes::LH_TITLE)
                        .when(empty, |d| d.child(div().absolute().left_0().top_0().text_color(T::t3()).child("Untitled")))
                        .child(div().mx(-T::S_1).child(bare_box(&this.title_in).text_size(fs).line_height(relative(sizes::LH_TITLE)).font_weight(T::W_600).text_color(T::t1())))));
            }
            if i == nb + 1 {
                let kt = p.key.clone();
                return mid(col.pb(m.foot).child(words().id(sid(format!("nt-tail-{}", p.key))).h(sizes::TAIL).cursor_text().on_click(move |_, _, cx| super::tail(&kt, cx))));
            }
            let Some(b) = p.blocks.get(i - 1) else { return div().into_any_element() };
            mid(col.child(this.block(p, i - 1, b, &m, k, window, cx)))
        })).size_full();
        let (kb, km, ku) = (key.clone(), key.clone(), key.clone());
        // Anything held near the page's top or bottom scrolls it (the web's wbAutoScroll).
        let scroll = w::edge_scroll::<w::RefDrag>(div().id(sid(format!("nt-page-{key}"))), w::Scroller::List(self.page.clone()), false, true, cx.entity_id()).size_full()
            .on_mouse_move(move |e: &MouseMoveEvent, _, cx| if e.pressed_button == Some(MouseButton::Left) && !cx.has_active_drag() && super::store(cx).read(cx).press.is_some() { super::blk_over(&km, f32::from(e.position.y), cx); })
            .on_mouse_up(MouseButton::Left, move |_, _, cx| { super::store(cx).update(cx, |s, _| s.press = None); let _ = super::tsel_end(&ku, cx); })
            // Blocks of this page in hand: where they would land; let go: they move.
            .on_drag_move::<w::RefDrag>(move |e, _, cx| { if e.drag(cx).kind == "note" && super::drag_key(cx).as_deref() == Some(kb.as_str()) { super::drag_move(f32::from(e.event.position.x), f32::from(e.event.position.y), cx); } })
            // Anything else (another panel's reference, another page's
            // blocks) goes in as text under the pointer (the web's dropText).
            .on_drop::<w::RefDrag>({ let kd = key.clone(); move |d, _, cx| {
                if d.kind == "note" && super::drag_key(cx).as_deref() == Some(kd.as_str()) { super::drag_end(true, cx); }
                else { super::drop_text(&kd, &d.plain(), cx); }
                cx.stop_propagation();
            } })
            .child(canvas({ let (key, me) = (key.clone(), cx.entity().downgrade()); move |b, _, cx| {
                let w = f32::from(b.size.width);
                let was = super::store(cx).update(cx, |s, _| super::idx(s, &key).map(|i| std::mem::replace(&mut s.places[i].page_box, (f32::from(b.origin.x), f32::from(b.origin.y), w, f32::from(b.size.height))).2));
                // (The selection's bar folds to its icons under 520: drawn again when the page crosses it.)
                if was.is_some_and(|was| sel_narrow(was) != sel_narrow(w)) { cx.defer(move |cx| { let _ = me.update(cx, |_, cx| cx.notify()); }); }
            } }, |_, _, _, _| {}).absolute().size_full())
            .child(page_list);
        let mut over = div().relative().flex_1().min_h_0().w_full().overflow_hidden().child(scroll).child(list_bar("nt-page-y", &self.page));
        // In a pane nothing else says whether it is saved.
        if !key.is_empty() {
            over = over.child(div().id(sid(format!("nt-save-{key}"))).role(Role::Status).absolute().top(T::S_2).right(T::S_3)
                .text_size(T::TX_META).line_height(relative(T::LH)).text_color(if p.save_state == "err" { T::bad() } else { T::t3() }).child(p.save_text.clone()));
        }
        // The line where a dragged block would land.
        if let Some(y) = p.drop_y {
            let (_, by, bw, _) = { let s = self.store.read(cx); super::idx(s, &key).map(|i| s.places[i].page_box).unwrap_or_default() };
            let wide = f32::from(m.col()).min(bw);
            let from = f32::from(m.left - sizes::DROP_X);
            over = over.child(div().absolute().left(px((bw - wide) / 2. + from)).w(px(wide - from)).top(px(y - by) - sizes::DROP_H / 2.).h(sizes::DROP_H).rounded(sizes::DROP_H / 2.).bg(T::accent()));
        }
        // The blocks chosen: a bar over the page, not in it.
        if p.sel_count > 0 {
            let n = p.sel_count;
            let narrow = sel_narrow({ let s = self.store.read(cx); super::idx(s, &key).map(|i| s.places[i].page_box.2).unwrap_or_default() });
            let act = |a: &'static str| { let k = key.clone(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| super::sel_act(&k, a, cx) };
            // Under 520 its buttons are their icons and the count is cut, so they fit beside it (the web's .nt-selbar).
            let (copy, all, del) = (sid(format!("nt-sel-copy-{key}")), sid(format!("nt-sel-all-{key}")), sid(format!("nt-sel-del-{key}")));
            let (copy, all, del) = if narrow {
                (w::icon_button(copy, IconName::Copy, "Copy as Markdown (Ctrl+C)"), w::ico_button(all, Ico::CheckSquare, "Select every block (Ctrl+Shift+A)"), w::icon_button(del, IconName::Trash, "Delete the selected blocks"))
            } else {
                (w::small_button(copy, "Copy", Some(IconName::Copy), w::Kind::Ghost).tooltip("Copy as Markdown (Ctrl+C)"), w::small_button(all, "Select all", None, w::Kind::Ghost).tooltip("Select every block (Ctrl+Shift+A)"),
                 w::small_button(del, "Delete", Some(IconName::Trash), w::Kind::Ghost).tooltip("Delete the selected blocks"))
            };
            let send_at = w::Anchor::of(sid(format!("nt-sel-send-at-{key}")), window, cx);
            let send = { let (k, at) = (key.clone(), send_at.clone()); w::icon_button(sid(format!("nt-sel-send-{key}")), IconName::Send, "Send to a chat")
                .on_click(move |e, _, cx| super::menus::send_sel(&k, w::Placement::Below(at.bounds()), e.is_keyboard(), cx)) };
            over = over.child(div().id(sid(format!("nt-selbar-{key}"))).occlude().absolute().top_0().left_0().right_0().h(T::H_ROW).flex().items_center().gap(T::S_1).px(T::S_3)
                .bg(T::bg1()).border_b_1().border_color(T::line())
                .child(grip(&key, "", "Drag the selection onto a chat or terminal", false, cx))
                .child(div().map(|d| if narrow { d.flex_initial().min_w_0().overflow_hidden().text_ellipsis() } else { d.flex_none() }).ml(T::S_1).mr(sizes::BLOCK_GAP).text_size(T::TX_DESC).text_color(T::t2()).whitespace_nowrap().child(if n == 1 { "1 block selected".to_string() } else { format!("{n} blocks selected") }))
                .child(w::bar_space())
                .child(copy.on_click(act("copy")))
                .child(div().relative().flex_none().child(send).child(send_at.measure()))
                .child(all.on_click(act("all")))
                .child(del.text_color(T::bad()).on_click(act("delete")))
                .child(w::icon_button(sid(format!("nt-sel-x-{key}")), IconName::X, "Clear the selection (Esc)").on_click(act("clear"))));
        }
        let again = key.clone();
        div().size_full().min_h_0().flex().flex_col().track_focus(&self.sel_focus)
            .when_some(p.refused.as_ref(), |d, why| d.child(div().flex_none().pt(T::S_2).px(T::S_3)
                .child(w::failed(sid(format!("nt-warn-{key}")), format!("Could not save this page: {why}"), Some(w::act(move |_, cx| super::save_again(&again, cx)))))))
            .child(over)
            .into_any_element()
    }
}

/// The selection's bar folds to its icons at a page of 520 or less (the web's container query on .nt-selbar).
fn sel_narrow(w: f32) -> bool { w > 0. && w <= sizes::BAR_SMALL }
