//! A file's diff on the screen (G5, redesign-8-4a.md 11.5; the web's
//! `CrundiDiff.render`): its notes, its rows, the bar of the lines chosen. It
//! asks no server: whoever has it gives it the file (`set`, `fresh`) and hears
//! what is wanted (`Says`). Git's own diffs are `pane.rs`; a run's changes can
//! stand in it as well.
//!
//! - From 641 wide the numbers have two columns, or the sides stand beside each
//!   other; under that, and always `compact`, it is one column of numbers and
//!   long lines go on under themselves.
//! - The rows of a layout are made off the UI thread, then the colours; until
//!   those are in, the text stands plain. Only the rows in view are drawn.
//! - Pressing or dragging over the numbers of changed lines chooses them.

use super::{
    model::{DiffFile, Kind, LineRef, Note},
    rows::{number, Layout, Row, Rows, Side, WIDE},
    select::{Act, Fresh, How, Pick, Selection},
    Colours,
};
use crate::git::{keep, sizes as S};
use crundi_core::syntax::Syn;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap, ops::Range, rc::Rc, sync::Arc};

/// What is wanted of whoever has it.
#[derive(Clone, Debug, PartialEq)]
pub enum Says {
    /// Stage, unstage or discard these of the file (`select::request`). `lines`: they were chosen one by one.
    Do { act: Act, picks: Vec<Pick>, lines: bool },
    /// The file changed under the lines chosen: read it again.
    Reload,
    /// The whole of a diff that was cut.
    All,
    /// Another change is the one shown, or other lines are chosen: a head over it draws again.
    Moved,
}

pub struct DiffView {
    file: Arc<DiffFile>,
    rows: Arc<Rows>,
    colours: Arc<Colours>,
    /// The file the colours are of.
    coloured: Option<Arc<DiffFile>>,
    /// The rows are those of `file` as it is to be drawn now.
    ready: bool,
    acts: &'static [Act],
    whole: bool,
    compact: bool,
    width: Pixels,
    sel: Selection,
    /// The change shown (None: none was gone to yet).
    at: Option<usize>,
    stale: bool,
    busy: bool,
    area: w::CodeArea,
    list: ListState,
    focus: FocusHandle,
    lines: RefCell<HashMap<(LineRef, bool), Rc<w::CodeLine>>>,
    task: Option<Task<()>>,
    _keep: Subscription,
}
impl EventEmitter<Says> for DiffView {}
impl Focusable for DiffView { fn focus_handle(&self, _: &App) -> FocusHandle { self.focus.clone() } }

/// The web's code colours (`codeLook` in app/vendor/crundi-ds.js).
fn ink(s: Syn) -> Hsla {
    match s {
        Syn::Comment => T::t3(), Syn::String => T::series(6), Syn::Number => T::series(1), Syn::Keyword => T::series(4),
        Syn::Type => T::series(2), Syn::Function => T::series(0), Syn::Tag => T::series(7), Syn::Attribute => T::series(5),
    }
}

/// The line drawn on a side of row `i`, without its colours. None: a head, or nothing stands there.
fn line_at(file: &DiffFile, rows: &Rows, side: Side, i: usize) -> Option<w::CodeLine> {
    let l = file.line(rows.get(i)?.on(side)?)?;
    Some(w::CodeLine::new(w::CodeKind::Same, vec![], l.text.to_string()))
}

impl DiffView {
    /// `compact`: a panel's or a narrow screen's. `whole`: `file` has all of its lines.
    pub fn new(file: DiffFile, acts: &'static [Act], whole: bool, compact: bool, cx: &mut Context<Self>) -> Self {
        let kept = keep::entity(cx);
        let list = ListState::new(0, ListAlignment::Top, S::LINE * 10.);
        let me = cx.weak_entity();
        list.set_scroll_handler(move |_, _, cx| { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |v, cx| v.scrolled(cx)); }); });
        let mut v = DiffView {
            file: Arc::new(file), rows: Arc::new(Rows::new(&DiffFile::empty("", ""), Layout::Unified, whole)), colours: Default::default(), coloured: None, ready: false, acts, whole, compact, width: px(0.), sel: Default::default(), at: None, stale: false, busy: false,
            area: w::CodeArea::new(cx), list, focus: cx.focus_handle().tab_index(0).tab_stop(true), lines: Default::default(), task: None,
            _keep: cx.observe(&kept, |v: &mut DiffView, _, cx| if v.layout(cx) != v.rows.layout { v.build(true, cx) }),
        };
        v.build(false, cx);
        v
    }

    pub fn file(&self) -> &DiffFile { &self.file }
    /// The numbers have both columns, and there is room for two sides.
    pub fn wide(&self) -> bool { !self.compact && self.width >= px(WIDE) }
    pub fn layout(&self, cx: &mut App) -> Layout { let chosen = keep::entity(cx).read(cx).layout; Layout::at(self.width.into(), chosen, self.compact) }
    /// "2/5" of the changes: the first one is the one shown until another is.
    pub fn place(&self) -> Option<(usize, usize)> { let n = self.rows.changes.len(); (n > 0 && self.ready).then(|| (self.at.map_or(1, |a| a + 1), n)) }
    pub fn chosen(&self) -> usize { self.sel.count() }
    pub fn set_busy(&mut self, on: bool, cx: &mut Context<Self>) { if self.busy != on { self.busy = on; cx.notify(); } }
    pub fn set_compact(&mut self, on: bool, cx: &mut Context<Self>) { if self.compact != on { self.compact = on; self.build(true, cx); cx.notify(); } }
    pub fn choose_none(&mut self, cx: &mut Context<Self>) { if !self.sel.is_empty() { self.sel.clear(); cx.emit(Says::Moved); cx.notify(); } }
    pub fn is_stale(&self) -> bool { self.stale }

    /// The file read again quietly. The same lines: nothing is drawn. Others: they are shown where the old ones stood;
    /// but not while lines are chosen, then it says so and what is chosen stays what is sent.
    pub fn fresh(&mut self, new: DiffFile, cx: &mut Context<Self>) {
        let mut mine = (*self.file).clone();
        match self.sel.fresh(&mut mine, new) {
            Fresh::Token => { let same = self.coloured.as_ref().is_some_and(|c| Arc::ptr_eq(c, &self.file)); self.file = Arc::new(mine); if same { self.coloured = Some(self.file.clone()); } }
            Fresh::Took => { self.file = Arc::new(mine); self.stale = false; self.build(true, cx); }
            Fresh::Stale => if !self.stale { self.stale = true; cx.notify(); },
        }
    }

    /// Make the rows as they are to be drawn now, then the colours. `keep`: the place stays, and the old rows until the
    /// new ones are there.
    fn build(&mut self, keep: bool, cx: &mut Context<Self>) {
        // (Before it was drawn once its width is not known, so neither is its layout.)
        if self.width <= px(0.) { return; }
        let layout = self.layout(cx);
        let (file, whole) = (self.file.clone(), self.whole);
        self.task = Some(cx.spawn(async move |this: WeakEntity<DiffView>, cx: &mut AsyncApp| {
            let f = file.clone();
            let rows = cx.background_executor().spawn(async move { Rows::new(&f, layout, whole) }).await;
            let Ok(true) = this.update(cx, |v, cx| { v.built(rows, keep, cx); !v.coloured.as_ref().is_some_and(|c| Arc::ptr_eq(c, &file)) }) else { return };
            let f = file.clone();
            let colours = cx.background_executor().spawn(async move { Colours::of(&f) }).await;
            let _ = this.update(cx, |v, cx| if Arc::ptr_eq(&v.file, &file) {
                v.colours = Arc::new(colours);
                v.coloured = Some(file.clone());
                v.lines.borrow_mut().clear();
                cx.notify();
            });
        }));
    }
    fn built(&mut self, rows: Rows, keep: bool, cx: &mut Context<Self>) {
        let top = self.list.logical_scroll_top();
        // The line at the top stays there, though it may stand in another row now.
        let line = self.rows.get(top.item_ix).and_then(|r| r.on(Side::New).or(r.on(Side::Old)));
        let to = if keep { line.and_then(|l| rows.row_of(l)).unwrap_or(top.item_ix).min(rows.len().saturating_sub(1)) } else { 0 };
        self.list.reset_with_uniform_height(rows.len(), S::LINE);
        if keep { self.list.scroll_to(ListOffset { item_ix: to, offset_in_item: top.offset_in_item }); }
        self.at = if keep { self.at.filter(|a| *a < rows.changes.len()) } else { None };
        self.rows = Arc::new(rows);
        self.ready = true;
        if !self.coloured.as_ref().is_some_and(|c| Arc::ptr_eq(c, &self.file)) { self.colours = Default::default(); }
        self.lines.borrow_mut().clear();
        self.area.clear();
        cx.emit(Says::Moved);
        cx.notify();
    }
    fn resized(&mut self, width: Pixels, cx: &mut Context<Self>) {
        if self.width == width { return; }
        let (first, was) = (self.width <= px(0.), self.wide());
        self.width = width;
        if first { self.build(false, cx); } else if self.layout(cx) != self.rows.layout { self.build(true, cx); }
        // (The rows' heights are others where lines break.)
        if self.wide() != was { self.list.remeasure(); cx.emit(Says::Moved); cx.notify(); } else if !self.wide() { self.list.remeasure(); }
    }

    // ── the changes ──

    fn scrolled(&mut self, cx: &mut Context<Self>) {
        let top = self.list.logical_scroll_top();
        let n = self.rows.change_at(top.item_ix + 2);
        let at = if top.item_ix == 0 && top.offset_in_item <= px(0.) && n.is_none_or(|n| n == 0) { self.at.filter(|a| *a == 0) } else { n };
        if at != self.at { self.at = at; cx.emit(Says::Moved); }
    }
    /// To the change after this one, or before it.
    pub fn step(&mut self, on: bool, cx: &mut Context<Self>) {
        // (The first one is on show before any was gone to.)
        let at = self.at.or((!self.rows.changes.is_empty()).then_some(0));
        let Some(to) = (if on { self.rows.next(at) } else { self.rows.prev(at) }) else { return };
        self.at = Some(to);
        self.list.scroll_to(ListOffset { item_ix: (self.rows.changes[to].row as usize).saturating_sub(1), offset_in_item: px(0.) });
        cx.emit(Says::Moved);
        cx.notify();
    }

    // ── what is chosen, and what is done ──

    fn number(&mut self, p: w::NumberPress, at: Option<LineRef>, cx: &mut Context<Self>) {
        let (file, rows) = (self.file.clone(), self.rows.clone());
        let moved = match (p, at) {
            (w::NumberPress::Down { modifiers: m, .. }, Some(at)) => self.sel.press(&file, &rows, at, if m.shift { How::Range } else if m.control || m.platform { How::More } else { How::One }),
            (w::NumberPress::Over, Some(at)) => self.sel.drag(&file, &rows, at),
            (w::NumberPress::Up, _) => { self.sel.release(); false }
            _ => false,
        };
        if moved {
            // (Let go of all: what waited for that is asked for now.)
            if self.sel.is_empty() && self.stale { cx.emit(Says::Reload); }
            cx.emit(Says::Moved);
            cx.notify();
        }
    }
    /// Stage, unstage or discard what is chosen.
    pub fn act_chosen(&mut self, act: Act, cx: &mut Context<Self>) {
        let picks = self.sel.picks(&self.file);
        if !self.busy && !picks.is_empty() && self.acts.contains(&act) { cx.emit(Says::Do { act, picks, lines: true }); }
    }
    /// The same with the change `n` (from 0): its lines, or its hunk where it is the only one there.
    pub fn act_change(&mut self, act: Act, n: usize, cx: &mut Context<Self>) {
        let p = self.rows.changes.get(n).and_then(|c| Pick::change(&self.file, c));
        self.send(act, p, cx)
    }
    pub fn act_hunk(&mut self, act: Act, hunk: u32, cx: &mut Context<Self>) { let p = Pick::hunk(&self.file, hunk); self.send(act, p, cx) }
    fn send(&mut self, act: Act, p: Option<Pick>, cx: &mut Context<Self>) { if let Some(p) = p.filter(|_| !self.busy && self.acts.contains(&act)) { cx.emit(Says::Do { act, picks: vec![p], lines: false }) } }

    fn press(&mut self, e: &KeyDownEvent, _: &mut Window, cx: &mut Context<Self>) {
        let (m, page) = (e.keystroke.modifiers, self.list.viewport_bounds().size.height - S::LINE);
        match e.keystroke.key.as_str() {
            "down" if m.alt => self.step(true, cx),
            "up" if m.alt => self.step(false, cx),
            "escape" if !self.sel.is_empty() => { self.choose_none(cx); if self.stale { cx.emit(Says::Reload); } }
            _ if m.modified() => return,
            "down" => self.go(S::LINE * 2., cx),
            "up" => self.go(-S::LINE * 2., cx),
            "pagedown" | "space" => self.go(page, cx),
            "pageup" => self.go(-page, cx),
            "home" => { self.list.scroll_to(ListOffset::default()); self.scrolled(cx); cx.notify(); }
            "end" => { self.list.scroll_to_end(); self.scrolled(cx); cx.notify(); }
            _ => return,
        }
        cx.stop_propagation();
    }
    fn go(&mut self, by: Pixels, cx: &mut Context<Self>) { self.list.scroll_by(by); self.scrolled(cx); cx.notify(); }

    // ── the rows ──

    /// The line as it is drawn, kept until the file or its colours are others.
    fn code(&self, at: LineRef, side: Side) -> Option<Rc<w::CodeLine>> {
        let key = (at, side == Side::New);
        if let Some(l) = self.lines.borrow().get(&key) { return Some(l.clone()); }
        let l = self.file.line(at)?;
        let kind = match l.kind { Kind::Removed => w::CodeKind::Del, Kind::Added => w::CodeKind::Add, Kind::NoNewline => w::CodeKind::Note, Kind::Same => w::CodeKind::Same };
        let numbers = if self.rows.layout == Layout::Split { vec![number(l, side)] } else if self.wide() { vec![l.old, l.new] } else { vec![l.new] };
        let text = if l.kind == Kind::NoNewline && l.text.is_empty() { "No newline at end of file".to_string() } else { l.text.to_string() };
        let line = Rc::new(w::CodeLine::new(kind, numbers, text).colors(self.colours.line(at).iter().flat_map(|(r, s)| if *s == Syn::Comment { outside(r, &l.words) } else { vec![r.clone()] }.into_iter().map(|r| (r, ink(*s)))).collect()).words(l.words.clone()));
        let mut m = self.lines.borrow_mut();
        if m.len() > 2000 { m.clear(); }
        m.insert(key, line.clone());
        Some(line)
    }
    fn look(&self) -> w::CodeLook { w::CodeLook { digits: self.rows.digits, pane: self.rows.layout == Layout::Split, compact: !self.wide() } }
    fn half(&self, i: usize, at: Option<LineRef>, side: Side, cx: &mut Context<Self>) -> AnyElement {
        let look = self.look();
        let n = if look.pane || look.compact { 1 } else { 2 };
        let line = at.and_then(|a| self.code(a, side)).unwrap_or_else(|| Rc::new(w::CodeLine::new(w::CodeKind::Gap, vec![None; n], "")));
        let changed = matches!(line.kind, w::CodeKind::Add | w::CodeKind::Del);
        let row = w::code_row(i, line, look, &self.area).side((look.pane && side == Side::New) as usize);
        if !changed || self.acts.is_empty() { return row.into_any_element(); }
        let me = cx.weak_entity();
        row.picked(at.is_some_and(|a| self.sel.has(a))).on_number(move |p, _, cx| { let _ = me.update(cx, |v, cx| v.number(p, at, cx)); }).into_any_element()
    }
    fn acts_of(&self, i: usize, go: impl Fn(&mut Self, Act, &mut Context<Self>) + Copy + 'static, cx: &mut Context<Self>) -> Div {
        div().flex().flex_none().items_center().gap(T::S_1).children(self.acts.iter().map(|a| {
            let a = *a;
            let on = cx.listener(move |v: &mut Self, _: &ClickEvent, _, cx| go(v, a, cx));
            match a {
                Act::Stage => w::disabled(w::small_button(("diff-stage", i), "Stage", Some(IconName::Plus), w::Kind::Ghost), self.busy).on_click(on).into_any_element(),
                Act::Unstage => w::disabled(w::small_button(("diff-unstage", i), "Unstage", Some(IconName::Minus), w::Kind::Ghost), self.busy).on_click(on).into_any_element(),
                Act::Discard => w::disabled(crate::git::branches::row_ib(("diff-discard", i), IconName::RotateCcw, "Discard…"), self.busy).on_click(on).into_any_element(),
            }
        }))
    }
    fn head(&self, i: usize, words: String, mono: bool, acts: Div) -> AnyElement {
        // Side by side: on each side, and the acts on the new one.
        if self.rows.layout == Layout::Split { return self.pair(self.head_of(i, words.clone(), mono, None), self.head_of(i, words, mono, Some(acts))); }
        self.head_of(i, words, mono, Some(acts))
    }
    fn head_of(&self, i: usize, words: String, mono: bool, acts: Option<Div>) -> AnyElement {
        div().w_full().h(S::HUNK).flex().flex_none().items_center().gap(T::S_2).pr(T::S_3).pl(if self.wide() { T::S_4 } else { T::S_3 }).bg(T::bg0()).when(i > 0, |d| d.border_t_1()).border_b_1().border_color(T::line())
            .child(div().flex_1().min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).when(mono, |d| d.font_family(T::MONO_DS)).child(words)).children(acts).into_any_element()
    }
    fn item(&self, i: usize, cx: &mut Context<Self>) -> AnyElement {
        let Some(r) = self.rows.get(i) else { return div().into_any_element() };
        match r {
            Row::Hunk { hunk } => { let words = self.file.hunks[hunk as usize].words(!self.wide()); let acts = self.acts_of(i, move |v, a, cx| v.act_hunk(a, hunk, cx), cx); self.head(i, words, true, acts) }
            Row::Change { change, .. } => { let n = change as usize; let acts = self.acts_of(i, move |v, a, cx| v.act_change(a, n, cx), cx); self.head(i, self.rows.changes[n].words(n), false, acts) }
            Row::Gap { .. } => div().w_full().h(S::LINE).flex_none().bg(T::bg1()).into_any_element(),
            Row::Line { .. } => self.half(i, r.on(Side::New), Side::New, cx),
            Row::Pair { .. } => self.pair(self.half(i, r.on(Side::Old), Side::Old, cx), self.half(i, r.on(Side::New), Side::New, cx)),
            Row::NoNewline { hunk, line, side } => {
                let at = Some(LineRef { hunk, line });
                if self.rows.layout == Layout::Unified { return self.half(i, at, side, cx); }
                let none = || div().w_full().h(S::LINE).into_any_element();
                match side { Side::Old => self.pair(self.half(i, at, side, cx), none()), Side::New => self.pair(none(), self.half(i, at, side, cx)) }
            }
        }
    }
    fn pair(&self, old: AnyElement, new: AnyElement) -> AnyElement {
        div().w_full().flex().child(div().flex_1().min_w_0().border_r_1().border_color(T::line()).child(old)).child(div().flex_1().min_w_0().child(new)).into_any_element()
    }

    fn notes(&self, cx: &mut Context<Self>) -> Option<Div> {
        let l = self.file.notes(self.stale);
        (!l.is_empty()).then(|| div().flex().flex_col().flex_none().gap(T::S_1).pt(T::S_2).px(T::S_3).when(self.file.state() == super::model::State::Lines, |d| d.pb(T::S_2)).children(l.into_iter().enumerate().map(|(i, n)| {
            let warn = n == Note::Changed;
            div().flex().items_center().gap(T::S_2).min_h(T::H_CTL).py(T::S_1).px(T::S_2).rounded(T::R_CTL).bg(if warn { T::warn_dim() } else { T::bg2() }).text_size(T::TX_DESC).line_height(relative(1.45)).text_color(if warn { T::t1() } else { T::t2() })
                .child(div().flex_1().min_w_0().child(n.words().to_string()))
                .children(n.button().map(|b| w::small_button(("diff-note", i), b, None, w::Kind::Default).on_click(cx.listener(move |_, _, _, cx| cx.emit(if warn { Says::Reload } else { Says::All })))))
        })))
    }
    fn bar(&self, cx: &mut Context<Self>) -> Option<Div> {
        if self.sel.is_empty() { return None; }
        let n = self.sel.words();
        let me = cx.weak_entity();
        let on = |a: Act| { let me = me.clone(); move |_: &ClickEvent, _: &mut Window, cx: &mut App| { let _ = me.update(cx, |v, cx| v.act_chosen(a, cx)); } };
        let has = |a: Act| self.acts.contains(&a);
        Some(div().flex().flex_none().items_center().gap(T::S_2).h(S::SELBAR).px(T::S_3).border_t_1().border_color(T::line_2()).bg(T::bg2()).text_size(T::TX).text_color(T::t1())
            .child(div().flex_1().min_w_0().truncate().child(format!("{n} chosen")))
            .child(w::small_button("diff-none", "Choose none", None, w::Kind::Ghost).on_click(cx.listener(|v, _, _, cx| { v.choose_none(cx); if v.stale { cx.emit(Says::Reload); } })))
            .when(has(Act::Discard), |d| d.child(w::disabled(danger_ghost("diff-lines-discard", "Discard…", None), self.busy).on_click(on(Act::Discard))))
            .when(has(Act::Unstage), |d| d.child(w::disabled(w::small_button("diff-lines-unstage", format!("Unstage {n}"), Some(IconName::Minus), w::Kind::Default), self.busy).on_click(on(Act::Unstage))))
            .when(has(Act::Stage), |d| d.child(w::disabled(w::small_button("diff-lines-stage", format!("Stage {n}"), Some(IconName::Plus), w::Kind::Default), self.busy).on_click(on(Act::Stage)))))
    }

    pub fn props(&self) -> Value {
        json!({ "file": self.file.file, "status": self.file.status, "add": self.file.add, "del": self.file.del, "layout": if self.rows.layout == Layout::Split { "split" } else { "unified" }, "whole": self.whole, "wide": self.wide(),
            "rows": self.rows.len(), "place": self.place().map(|(a, n)| format!("{a}/{n}")), "chosen": self.sel.count(), "stale": self.stale, "ready": self.ready, "token": self.file.token,
            "notes": self.file.notes(self.stale).iter().map(|n| n.words().to_string()).collect::<Vec<_>>(), "state": format!("{:?}", self.file.state()),
            "text": (0..self.rows.len().min(60)).filter_map(|i| { let l = self.file.line(self.rows.get(i)?.on(Side::New).or(self.rows.get(i)?.on(Side::Old))?)?; Some(format!("{}{}", match l.kind { Kind::Added => "+", Kind::Removed => "-", _ => " " }, l.text)) }).collect::<Vec<_>>() })
    }
    /// For the driver: choose the changed lines from the `a`th to the `b`th (from 0), as a drag over their numbers would.
    pub fn choose(&mut self, a: usize, b: usize, cx: &mut Context<Self>) {
        let all: Vec<LineRef> = self.rows.changes.iter().flat_map(|c| c.lines.iter().map(|l| LineRef { hunk: c.hunk, line: *l })).collect();
        let (file, rows) = (self.file.clone(), self.rows.clone());
        let (Some(a), Some(b)) = (all.get(a), all.get(b)) else { return };
        self.sel.clear();
        self.sel.press(&file, &rows, *a, How::One);
        if a != b { self.sel.drag(&file, &rows, *b); }
        self.sel.release();
        cx.emit(Says::Moved);
        cx.notify();
    }
}

/// What of `r` is in no changed word: a comment's grey is not to be read on their ground.
fn outside(r: &Range<usize>, words: &[Range<usize>]) -> Vec<Range<usize>> {
    let (mut out, mut at) = (vec![], r.start);
    for w in words {
        if w.end <= at { continue; }
        if w.start >= r.end { break; }
        if w.start > at { out.push(at..w.start); }
        at = w.end;
    }
    if at < r.end { out.push(at..r.end); }
    out
}

/// `.ds-btn--sm.ds-btn--ghost.ds-btn--danger`: a quiet button in the colour of what cannot be undone.
pub fn danger_ghost(id: impl Into<ElementId>, label: impl Into<SharedString>, icon: Option<IconName>) -> gpui_component::button::Button { w::small_button(id, label, icon, w::Kind::Ghost).text_color(T::bad()) }

/// The middle of a body that has no lines.
fn middle(title: &str, words: &str) -> Div {
    div().flex_1().flex().flex_col().items_center().justify_center().gap(T::S_1).py(T::S_8).px(T::S_4).text_center()
        .child(div().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(title.to_string()))
        .when(!words.is_empty(), |d| d.child(div().text_size(T::TX_DESC).text_color(T::t2()).child(words.to_string())))
}

impl Render for DiffView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-diff");
        let me = cx.weak_entity();
        let measure = canvas(move |b, _, cx| { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |v, cx| v.resized(b.size.width, cx)); }); }, |_, _, _, _| {}).absolute().inset_0();
        let state = self.file.state();
        let root = div().id("git-diff").track_focus(&self.focus).on_key_down(cx.listener(Self::press)).relative().size_full().min_w_0().flex().flex_col().bg(T::bg0()).text_color(T::t2()).child(measure).children(self.notes(cx));
        if state != super::model::State::Lines { return root.children(state.words().map(|(t, d)| middle(t, d))); }
        if !self.ready { return root; }
        let me = cx.weak_entity();
        let rows = list(self.list.clone(), move |i, _, cx| me.update(cx, |v, cx| v.item(i, cx)).unwrap_or_else(|_| div().into_any_element())).size_full();
        let (file, r) = (self.file.clone(), self.rows.clone());
        let split = self.rows.layout == Layout::Split;
        let code = w::code_area(&self.area, self.rows.len(), move |side, i| line_at(&file, &r, if split && side == 0 { Side::Old } else { Side::New }, i).map(Rc::new)).fill().scroller(w::Scroller::List(self.list.clone()));
        let code = if self.wide() { code.longest(self.look(), self.rows.longest) } else { code };
        let view = f32::from(self.list.viewport_bounds().size.height);
        let (max, off) = (f32::from(self.list.max_offset_for_scrollbar().y), -f32::from(self.list.scroll_px_offset_for_scrollbar().y));
        let (l, me) = (self.list.clone(), cx.weak_entity());
        let bar = w::scrollbar(SharedString::from(format!("git-diff-bar-{}", cx.entity_id())), true, view, view + max, off, px(0.), window, cx, move |to, _, cx| {
            l.set_offset_from_scrollbar(point(px(0.), px(-to)));
            let _ = me.update(cx, |v, cx| { v.scrolled(cx); cx.notify(); });
        });
        root.child(div().relative().flex_1().min_h_0().w_full().flex().child(code.child(rows)).children(bar)).children(self.bar(cx))
    }
}
