//! An open file as it is drawn, in its tab or in its window: what is said over it, Find, and its text, its picture, its
//! page, or why it cannot be shown. One view a file, cached: it goes along when the file moves between the two, and its
//! editor with it, so the undo, the scroll and the caret stay. Drawn when its own file says so (`Said::Doc`).
//!
//! Find (F8) is the client's own: the words, "3 of 18", what takes their place, and how they are looked for. The rules are
//! core's (`find_all`, `put_for`).

use super::{sizes::*, *};
use crate::wins::{Said, Shown, WinLayer};
use crundi_core::files::{self as rules, find_all, found_words, put_for, FindBy};
use crundi_theme::Ico;
use std::ops::Range;

/// So many matches are looked for; more are said "2000+".
const MOST: usize = 2000;

struct Find { q: Entity<w::InputState>, put: Entity<w::InputState>, by: FindBy, /** None: a pattern that is not valid. */ hits: Option<Vec<Range<usize>>>, at: usize, exact: bool, /** The editor looked in, and its choice as last seen. */ of: Entity<w::EditorState>, marks: gpui_component::input::TextDecorationCollection, was: Range<usize>, _subs: Vec<Subscription> }

pub struct DocView { id: u32, layer: WeakEntity<WinLayer>, focus: FocusHandle, find: Option<Find>, _sub: Subscription, _front: Option<Subscription> }

/// Line `n` (from 1) in the middle of what is seen, the caret on it.
pub fn doc_line(t: &Entity<w::EditorState>, n: usize, window: &mut Window, cx: &mut App) {
    t.update(cx, |t, cx| {
        let text = t.value().to_string();
        let n = n.clamp(1, text.split('\n').count().max(1));
        let at: usize = text.split_inclusive('\n').take(n - 1).map(str::len).sum();
        t.set_selected_range(at..at, cx);
        cx.notify();
    });
    // Once it is laid out: where that line is.
    let t = t.clone();
    window.on_next_frame(move |window, cx| {
        let t2 = t.clone();
        window.on_next_frame(move |_, cx| centre(&t2, cx));
        t.update(cx, |_, cx| cx.notify());
    });
}

fn centre(t: &Entity<w::EditorState>, cx: &mut App) {
    t.update(cx, |t, cx| {
        let (Some(high), Some(at)) = (t.line_height(), t.display_map().buffer_line_to_display_row_range(t.cursor_position().line as usize)) else { return };
        let room = t.input_bounds().size.height;
        let y = (high * at.start as f32 - (room - high) / 2.).max(px(0.));
        let x = t.scroll_offset().x;
        t.set_scroll_offset(point(x, -y), cx);
    });
}

impl DocView {
    pub fn new(id: u32, layer: &Entity<WinLayer>, cx: &mut Context<Self>) -> Self {
        let _sub = cx.subscribe(layer, move |v: &mut Self, _, e: &Said, cx| if *e == Said::Doc(id) { v.follow(cx); cx.notify(); });
        DocView { id, layer: layer.downgrade(), focus: cx.focus_handle(), find: None, _sub, _front: None }
    }

    pub fn has_keys(&self, window: &Window, cx: &App) -> bool { self.focus.contains_focused(window, cx) }
    fn text(&self, cx: &App) -> Option<Entity<w::EditorState>> { self.layer.upgrade()?.read(cx).get(self.id)?.text.clone() }
    fn can_write(&self, cx: &App) -> bool { self.layer.upgrade().is_some_and(|l| l.read(cx).get(self.id).is_some_and(|w| w.edit && w.editable())) }

    // ─── Find ───

    pub fn finding(&self) -> bool { self.find.is_some() }
    pub fn can_find(&self, cx: &App) -> bool { self.text(cx).is_some() }

    /// Ctrl F: open, with the words chosen in the text; open already, the keys come to it.
    pub fn open_find(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(t) = self.text(cx) else { return };
        let chosen = { let t = t.read(cx); let r = t.selected_range(); if r.is_empty() { String::new() } else { t.value().get(r).filter(|s| !s.contains('\n')).unwrap_or("").to_string() } };
        if self.find.is_none() {
            let q = cx.new(|cx| w::InputState::new(window, cx).placeholder("Find"));
            let put = cx.new(|cx| w::InputState::new(window, cx).placeholder("Replace with"));
            let subs = vec![
                cx.subscribe(&q, |v: &mut Self, _, e: &w::InputEvent, cx| match e { w::InputEvent::Change => v.typed(cx), w::InputEvent::PressEnter { shift, .. } => v.find_step(if *shift { -1 } else { 1 }, cx), _ => {} }),
                cx.subscribe_in(&put, window, |v, _, e: &w::InputEvent, window, cx| if let w::InputEvent::PressEnter { .. } = e { v.replace(false, window, cx) }),
            ];
            let was = t.read(cx).selected_range();
            let marks = t.update(cx, |t, cx| t.create_decorations_collection(vec![], cx));
            self.find = Some(Find { q, put, by: FindBy::default(), hits: Some(vec![]), at: 0, exact: false, of: t.clone(), marks, was, _subs: subs });
            self.watch(&t, cx);
        }
        let Some(f) = &self.find else { return };
        let q = f.q.clone();
        if !chosen.is_empty() { q.update(cx, |q, cx| q.set_value(chosen, window, cx)); }
        // Its whole words are chosen, to be typed over.
        q.update(cx, |q, cx| { q.focus(window, cx); q.select_all(window, cx); });
        self.look(cx);
        cx.notify();
    }

    fn watch(&mut self, t: &Entity<w::EditorState>, cx: &mut Context<Self>) {
        let s = cx.subscribe(t, |v: &mut Self, _, e: &w::InputEvent, cx| if let w::InputEvent::Change = e { v.look(cx) });
        // The caret moved: which one of them it is at now.
        let m = cx.observe(t, |v: &mut Self, t, cx| { let r = t.read(cx).selected_range(); if v.find.as_ref().is_some_and(|f| f.was != r) { v.place(cx) } });
        if let Some(f) = &mut self.find { if f.of != *t { f.marks = t.update(cx, |t, cx| t.create_decorations_collection(vec![], cx)); } f.of = t.clone(); f._subs.truncate(2); f._subs.extend([s, m]); }
    }

    /// Its text was read again: the find stays, over the new one.
    fn follow(&mut self, cx: &mut Context<Self>) {
        let Some(f) = &self.find else { return };
        match self.text(cx) { None => self.find = None, Some(t) if t != f.of => { self.watch(&t, cx); self.look(cx); } _ => {} }
    }

    pub fn close_find(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(f) = self.find.take() else { return };
        f.marks.clear(cx);
        f.of.update(cx, |t, cx| t.focus(window, cx));
        cx.notify();
    }

    /// The words, or how they are looked for, changed: the first match from the caret on is shown.
    fn typed(&mut self, cx: &mut Context<Self>) {
        let from = self.find.as_ref().map(|f| f.of.read(cx).selected_range().start).unwrap_or(0);
        self.look(cx);
        if let Some(i) = self.near(from) { self.show(i, cx); }
    }

    fn look(&mut self, cx: &mut Context<Self>) {
        let Some(f) = &mut self.find else { return };
        f.hits = find_all(&f.of.read(cx).value(), &f.q.read(cx).value(), f.by, MOST);
        self.place(cx);
    }

    fn near(&self, from: usize) -> Option<usize> { let h = self.find.as_ref()?.hits.as_ref()?; h.iter().position(|r| r.start >= from).or(if h.is_empty() { None } else { Some(0) }) }

    /// Which match the choice is on, and all of them marked in the text.
    fn place(&mut self, cx: &mut Context<Self>) {
        let Some(r) = self.find.as_ref().map(|f| f.of.read(cx).selected_range()) else { return };
        let near = self.near(r.start).unwrap_or(0);
        let Some(f) = &mut self.find else { return };
        let on = f.hits.as_ref().and_then(|h| h.iter().position(|h| *h == r));
        (f.exact, f.at, f.was) = (on.is_some(), on.unwrap_or(near), r);
        let marks = f.hits.iter().flatten().enumerate().map(|(i, h)| gpui_component::input::TextDecoration::new(h.clone(), HighlightStyle { background_color: Some(T::accent().opacity(if Some(i) == on { MATCH_ON_O } else { MATCH_O })), ..Default::default() })).collect();
        f.marks.set(marks, cx);
        cx.notify();
    }

    fn show(&mut self, i: usize, cx: &mut Context<Self>) {
        let Some(f) = &self.find else { return };
        let Some(h) = f.hits.as_ref().and_then(|h| h.get(i)).cloned() else { return };
        f.of.clone().update(cx, |t, cx| t.set_selected_range(h, cx));
        self.place(cx);
    }

    /// The next one, or the one before. With the caret away from a match, its number is the next one's: down goes to it.
    pub fn find_step(&mut self, by: isize, cx: &mut Context<Self>) {
        let Some(f) = &self.find else { return };
        let n = f.hits.as_ref().map_or(0, Vec::len);
        if n == 0 { return; }
        let i = if by > 0 && !f.exact { f.at } else { (f.at as isize + by).rem_euclid(n as isize) as usize };
        self.show(i, cx);
    }

    /// The match it is at, or all of them, one undo each.
    pub fn replace(&mut self, all: bool, window: &mut Window, cx: &mut Context<Self>) {
        if !self.can_write(cx) { return; }
        let Some(f) = &self.find else { return };
        if f.hits.as_ref().is_none_or(Vec::is_empty) { return; }
        let (t, q, with, by) = (f.of.clone(), f.q.read(cx).value().to_string(), f.put.read(cx).value().to_string(), f.by);
        let text = t.read(cx).value().to_string();
        if all {
            let Some(hits) = find_all(&text, &q, by, usize::MAX) else { return };
            let (mut out, mut at) = (String::with_capacity(text.len()), 0);
            for h in &hits { out.push_str(&text[at..h.start]); out.push_str(&put_for(&text, h, &q, by, &with)); at = h.end; }
            out.push_str(&text[at..]);
            t.update(cx, |t, cx| { let y = t.scroll_offset(); t.replace_all(out, window, cx); t.set_scroll_offset(y, cx); });
            return self.look(cx);
        }
        if !f.exact { let at = f.at; self.show(at, cx); }
        let Some(h) = self.find.as_ref().and_then(|f| f.hits.as_ref()?.get(f.at).cloned()) else { return };
        let new = put_for(&text, &h, &q, by, &with);
        let next = h.start + new.len();
        t.update(cx, |t, cx| t.replace(new, window, cx));
        self.look(cx);
        if let Some(i) = self.near(next) { self.show(i, cx); }
    }

    fn set_by(&mut self, f: impl FnOnce(&mut FindBy), cx: &mut Context<Self>) { if let Some(x) = &mut self.find { f(&mut x.by); } self.typed(cx); }

    /// The driver's: the words, what takes their place, "case word regex".
    pub fn find_as(&mut self, q: &str, put: &str, by: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.open_find(window, cx);
        let Some(f) = &mut self.find else { return };
        f.by = FindBy { case: by.contains("case"), word: by.contains("word"), regex: by.contains("regex") };
        let (a, b) = (f.q.clone(), f.put.clone());
        a.update(cx, |s, cx| s.set_value(q.to_string(), window, cx));
        b.update(cx, |s, cx| s.set_value(put.to_string(), window, cx));
        self.typed(cx);
    }

    fn words(&self, cx: &App) -> String { self.find.as_ref().map(|f| found_words(&f.q.read(cx).value(), f.hits.as_ref().map(Vec::len), f.at, MOST)).unwrap_or_default() }
    pub fn find_props(&self, cx: &App) -> Option<Value> { let f = self.find.as_ref()?; Some(json!({ "q": f.q.read(cx).value().to_string(), "put": f.put.read(cx).value().to_string(), "words": self.words(cx), "case": f.by.case, "word": f.by.word, "regex": f.by.regex })) }

    /// Find over the text (`.fl-fb`).
    fn strip(&self, cx: &mut Context<Self>) -> Option<Div> {
        let f = self.find.as_ref()?;
        let (words, none, write) = (self.words(cx), f.hits.as_ref().is_none_or(Vec::is_empty), self.can_write(cx));
        let field = |s: &Entity<w::InputState>, name: &'static str| w::in_focus(Styled::h(w::Input::new(s).focus_bordered(false), T::H_SM).pl(T::S_3).pr(T::S_3).text_size(T::TX_DESC).rounded(T::R_CTL).bg(T::bg2()).aria_label(name)
            .when(name == "Find", |i| i.prefix(div().flex().flex_none().text_color(T::t3()).child(w::icon(IconName::Search, T::IC_ROW))).suffix(div().flex_none().text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t3()).child(words.clone()))), s);
        let line = || div().flex().items_center().gap(T::S_1).min_w_0();
        let check = |id: &'static str, label: &'static str, on: bool, set: fn(&mut FindBy, bool), cx: &mut Context<Self>| { let me = cx.entity(); w::check(id, label, on, move |on, _, cx| { let on = *on; me.update(cx, |v, cx| v.set_by(|b| set(b, on), cx)) }) };
        Some(div().flex().flex_col().flex_none().gap(T::S_2).w_full().px(T::S_3).py(T::S_2).bg(T::bg1()).border_b_1().border_color(T::line())
            .child(line()
                .child(div().flex_shrink(1.).flex_basis(FIND_W).min_w_0().child(field(&f.q, "Find")))
                .child(w::disabled(w::icon_button("find-up", IconName::ChevronUp, "The one before"), none).on_click(cx.listener(|v, _, _, cx| v.find_step(-1, cx))))
                .child(w::disabled(w::icon_button("find-down", IconName::ChevronDown, "The next one"), none).on_click(cx.listener(|v, _, _, cx| v.find_step(1, cx))))
                .child(w::icon_button("find-x", IconName::X, "Close Find").on_click(cx.listener(|v, _, window, cx| v.close_find(window, cx)))))
            .when(write, |d| d.child(line()
                .child(div().flex_shrink(1.).flex_basis(FIND_W).min_w_0().child(field(&f.put, "Replace with")))
                .child(w::disabled(w::small_button("find-one", "Replace", None, w::Kind::Ghost), none).on_click(cx.listener(|v, _, window, cx| v.replace(false, window, cx))))
                .child(w::disabled(w::small_button("find-all", "All", None, w::Kind::Ghost), none).tooltip("Replace all").on_click(cx.listener(|v, _, window, cx| v.replace(true, window, cx))))))
            .child(line().flex_wrap().gap_x(T::S_4)
                .child(check("find-case", "Match case", f.by.case, |b, on| b.case = on, cx))
                .child(check("find-word", "Whole word", f.by.word, |b, on| b.word = on, cx))
                .child(check("find-regex", "Regular expression", f.by.regex, |b, on| b.regex = on, cx))))
    }
}

impl Render for DocView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("files-doc");
        let (id, focus) = (self.id, self.focus.clone());
        if self._front.is_none() { self._front = Some(cx.on_focus_in(&focus, window, move |v: &mut Self, _, cx| { let l = v.layer.clone(); cx.defer(move |cx| { let _ = l.update(cx, |l, cx| l.front(id, cx)); }); })); }
        let root = div().track_focus(&focus).flex().flex_col().relative().size_full().min_w_0().min_h_0().bg(T::bg0()).text_color(T::t1()).text_size(T::TX).line_height(relative(T::LH));
        let Some(layer) = self.layer.upgrade() else { return root };
        let l = layer.read(cx);
        let Some(wn) = l.get(id) else { return root };
        let bands = l.bands(wn, &layer);
        let name = base_name(&wn.file);
        let retry = || Some(w::act(move |_, cx| wins::read(id, cx)));
        let body: AnyElement = match &wn.shown {
            Shown::Loading | Shown::View => loading().into_any_element(),
            Shown::Text => match &wn.text {
                Some(t) => div().flex().flex_col().flex_1().min_h_0().pt(TEXT_TOP).child(w::code_view(t).readonly(!(wn.edit && wn.editable())).label(name)).into_any_element(),
                None => div().flex_1().into_any_element(),
            },
            Shown::Picture => match &wn.zoom { Some(z) => div().flex_1().min_h_0().min_w_0().child(AnyView::from(z.clone()).cached(StyleRefinement::default().size_full())).into_any_element(), None => loading().into_any_element() },
            Shown::Page => { let u = wn.page.clone().unwrap_or_default(); div().relative().flex_1().min_h_0().bg(T::bg1()).child(crate::frames::page(&format!("win-{id}"), &u, window, cx)).into_any_element() }
            Shown::Cannot(why) => {
                let (p, f, n) = (wn.project.clone(), wn.file.clone(), wn.size);
                w::empty_state("This file cannot be shown here").icon(Ico::from_name(rules::icon(&wn.file, false)).unwrap_or(Ico::File)).body(why.clone())
                    .action(w::small_button("doc-download", "Download", Some(IconName::Download), w::Kind::Default).on_click(move |_, _, cx| download(&p, &f, n, cx))).into_any_element()
            }
            Shown::Gone(why) => w::empty_state("This file is not there").icon(Ico::AlertCircle).body(why.clone())
                .action(w::small_button("doc-retry", "Retry", Some(IconName::RefreshCw), w::Kind::Default).on_click(move |_, _, cx| wins::read(id, cx))).into_any_element(),
            Shown::Failed(why) => div().p(T::S_3).child(w::not_loaded("doc-failed", name, &w::LoadError::Said(why.clone().into()), retry())).into_any_element(),
        };
        let strip = self.strip(cx);
        root.children(bands).children(strip).child(body)
    }
}

/// "Loading…" in the middle.
pub(super) fn loading() -> Div { div().flex().flex_1().items_center().justify_center().p(T::S_6).text_size(T::TX_DESC).text_color(T::t3()).child("Loading\u{2026}") }

