//! What to keep of a file in conflict (G11, 11.4; the web's `ConflictPane`):
//! choose a side in each place, or edit the text; keep or delete a file one
//! side deleted; take one side whole. Lines go on under themselves at every
//! width, and their heights are the layout's.
//!
//! - What was chosen stays for this file while its conflict is the same (its
//!   token): over a view, Back, another file, another width.
//! - Whether it is resolved is the store's to know: resolved or put back
//!   anywhere, this follows.
//! - One read at a time counts: an answer of an earlier one is dropped.

pub mod model;

use super::{
    asks::{self, At},
    branches, button,
    graph::{empty, failed},
    sizes as S,
    store::{Answer, Fail, GitStore, Kind, News},
    Face,
};
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::input::EditorState;
use model::{inks, rows, Conflict, Ink, Part, Pick, Picks, Row, Shape, Side};
use serde_json::{json, Value};
use std::{cell::RefCell, collections::{HashMap, HashSet}, rc::Rc};

/// What one conflict was left with.
#[derive(Clone, Default)]
struct Left { token: Value, picks: Picks, base: HashSet<usize>, edit: bool, text: Option<String> }
/// That of every file of a screen, by its repository and its path.
#[derive(Clone, Default)]
pub struct Kept(Rc<RefCell<HashMap<(String, String), Left>>>);

/// What it leaves to the screen it stands in.
#[derive(Clone, Debug, PartialEq)]
pub enum Say {
    Back,
    /// It is resolved: the next one is to be shown.
    Resolved,
}

pub struct ConflictPane {
    store: Entity<GitStore>,
    at: At,
    pub repo: String,
    pub file: String,
    narrow: bool,
    /// The pane's own width (a canvas measures it; told again only when it changed): the head folds by it, as `@container gt-dh`.
    width: Pixels,
    kept: Kept,
    data: Option<Rc<Conflict>>,
    error: Option<Fail>,
    load: u64,
    resolved: bool,
    picks: Picks,
    base: HashSet<usize>,
    edit: bool,
    /// The text that was typed.
    text: Option<String>,
    editor: Option<(Entity<EditorState>, Subscription)>,
    tints: Rc<Vec<w::CodeTint>>,
    busy: bool,
    rows: Rc<Vec<Row>>,
    list: ListState,
    area: w::CodeArea,
    pub focus: FocusHandle,
    _sub: Subscription,
}
impl EventEmitter<Say> for ConflictPane {}

/// It is resolved, and not in conflict again.
fn resolved(s: &GitStore, repo: &str, file: &str) -> bool { s.conflicts(repo).is_some_and(|c| c.resolved.iter().any(|f| f == file) && !c.files.iter().any(|f| f.file == file)) }
fn colour(s: Side) -> Hsla { T::series(s as usize) }
fn ground(s: Side) -> Hsla { colour(s).opacity(S::SIDE_TINT) }
fn square(s: Side) -> Div { div().flex_none().size(T::S_2).rounded(S::SIDE_R).bg(colour(s)) }
fn first_big(t: &str) -> String { t.strip_prefix("the ").map_or(t.to_string(), |r| format!("The {r}")) }

impl ConflictPane {
    pub fn new(at: At, file: &str, narrow: bool, kept: Kept, cx: &mut Context<Self>) -> Self {
        let mut p = ConflictPane {
            store: at.store.clone(), repo: at.repo.clone(), file: file.into(), narrow, width: px(0.), kept, data: None, error: None, load: 0, resolved: false, picks: Default::default(), base: Default::default(), edit: false, text: None, editor: None, tints: Default::default(), busy: false,
            rows: Default::default(), list: ListState::new(0, ListAlignment::Top, S::LINE * 10.), area: w::CodeArea::new(cx), focus: branches::stop(cx),
            _sub: cx.subscribe(&at.store, |p: &mut ConflictPane, _, n: &News, cx| if n.repo == p.repo && n.kind == Kind::Changes { p.follow(cx) }), at,
        };
        p.read(cx);
        p
    }
    /// Resolved, or put back, here or elsewhere.
    fn follow(&mut self, cx: &mut Context<Self>) { if resolved(self.store.read(cx), &self.repo, &self.file) != self.resolved { self.read(cx); } }
    pub fn set_narrow(&mut self, on: bool, cx: &mut Context<Self>) { if self.narrow != on { self.narrow = on; self.lay(cx); } }

    pub fn read(&mut self, cx: &mut Context<Self>) {
        self.load += 1;
        let load = self.load;
        self.resolved = resolved(self.store.read(cx), &self.repo, &self.file);
        self.data = None;
        self.error = None;
        self.editor = None;
        cx.notify();
        if self.resolved { return; }
        let path = self.store.read(cx).route("conflict", &self.repo, &[("file", self.file.clone())]);
        let (s, me) = (self.store.clone(), cx.weak_entity());
        // (Not inside this one's own update: the answer may be there at once.)
        cx.defer(move |cx| GitStore::get(&s, path, cx, move |r: Answer, cx| {
            let work = cx.background_executor().spawn(async move { r.map(|v| Conflict::read(&v)) });
            cx.spawn(async move |cx: &mut AsyncApp| {
                let r = work.await;
                let _ = me.update(cx, |p, cx| if p.load == load { p.took(r, cx) });
            }).detach();
        }));
    }
    fn took(&mut self, r: Result<Conflict, Fail>, cx: &mut Context<Self>) {
        cx.notify();
        let f = match r { Ok(f) => f, Err(e) => { self.error = Some(e); return } };
        let key = self.key();
        let was = self.kept.0.borrow().get(&key).filter(|l| !l.token.is_null() && l.token == f.token).cloned();
        if was.is_none() { self.kept.0.borrow_mut().remove(&key); }
        let l = was.unwrap_or_default();
        (self.picks, self.base, self.edit, self.text) = (l.picks, l.base, l.edit, l.text);
        self.data = Some(Rc::new(f));
        self.area.clear();
        self.rows = Default::default();
        self.list.reset(0);
        self.lay(cx);
    }
    fn key(&self) -> (String, String) { (self.repo.clone(), self.file.clone()) }
    fn keep(&self) {
        let Some(d) = self.data.as_ref().filter(|d| !d.token.is_null()) else { return };
        self.kept.0.borrow_mut().insert(self.key(), Left { token: d.token.clone(), picks: self.picks.clone(), base: self.base.clone(), edit: self.edit, text: self.text.clone() });
    }
    /// The rows as they are to be drawn now; those that stay keep their place.
    fn lay(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        let Some(d) = &self.data else { return };
        let new = rows(d, &self.picks, &self.base, !self.narrow);
        let old = &self.rows;
        let a = old.iter().zip(&new).take_while(|(a, b)| a == b).count();
        let z = old[a..].iter().rev().zip(new[a..].iter().rev()).take_while(|(a, b)| a == b).count();
        self.list.splice(a..old.len() - z, new.len() - z - a);
        self.rows = Rc::new(new);
    }

    // ── What is chosen ──
    fn left(&self) -> usize { self.data.as_ref().map_or(0, |d| d.count() - self.picks.len().min(d.count())) }
    fn text_shape(&self) -> bool { !self.resolved && self.data.as_ref().is_some_and(|d| d.shape == Shape::Text) }
    /// Every conflict in it has a choice.
    fn ready(&self) -> bool { self.data.as_ref().is_some_and(|d| d.count() > 0) && self.left() == 0 }
    pub fn pick(&mut self, c: usize, k: Option<Pick>, cx: &mut Context<Self>) {
        if self.data.as_ref().is_none_or(|d| c >= d.count()) { return; }
        match k { Some(k) => { self.picks.insert(c, k); } None => { self.picks.remove(&c); } }
        self.keep();
        self.lay(cx);
        // The next one that waits comes into view.
        if k.is_some() && let Some(n) = self.rows.iter().position(|r| r.starts().is_some_and(|c| !self.picks.contains_key(&c))) {
            let end = self.rows[n..].iter().position(|r| matches!(r, Row::Foot { .. })).map_or(n, |x| n + x);
            self.list.scroll_to_reveal_item(end);
            self.list.scroll_to_reveal_item(n);
        }
    }
    fn show_base(&mut self, c: usize, cx: &mut Context<Self>) { if !self.base.remove(&c) { self.base.insert(c); } self.keep(); self.lay(cx); }
    /// Edit starts from the choices made so far; what the person typed is kept over them.
    pub fn set_edit(&mut self, on: bool, cx: &mut Context<Self>) { if self.edit != on && self.text_shape() { self.edit = on; self.editor = None; self.keep(); cx.notify(); } }
    fn typed(&mut self, t: String, cx: &mut Context<Self>) {
        if self.now().is_some_and(|n| n == t) { return; }
        self.text = Some(t);
        self.keep();
        self.tint(cx);
    }
    /// The text as it stands: what was typed, else what the choices give.
    fn now(&self) -> Option<String> { self.text.clone().or_else(|| Some(self.data.as_ref()?.text(&self.picks))) }
    fn tint(&mut self, cx: &mut Context<Self>) {
        let t: Vec<w::CodeTint> = inks(&self.now().unwrap_or_default()).into_iter().map(|(lines, k)| w::CodeTint { lines, color: match k { Ink::A => ground(Side::A), Ink::B => ground(Side::B), Ink::Was => T::t3().opacity(S::WAS_TINT), Ink::Marker => T::warn().opacity(S::MARK_TINT) } }).collect();
        if *self.tints != t { self.tints = Rc::new(t); cx.notify(); }
    }
    pub fn set_text(&mut self, t: &str, window: &mut Window, cx: &mut Context<Self>) {
        if let Some((e, _)) = &self.editor { e.update(cx, |e, cx| e.set_value(t.to_string(), window, cx)); }
        self.typed(t.into(), cx);
    }
    fn edits(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Entity<EditorState> {
        if let Some((e, _)) = &self.editor { return e.clone(); }
        let t = self.now().unwrap_or_default();
        // (Plain: git's markers are no part of any language.)
        let e = cx.new(|cx| w::code_text("", t, true, window, cx));
        let sub = cx.subscribe(&e, |p: &mut ConflictPane, e, ev: &w::InputEvent, cx| match ev {
            w::InputEvent::Change => { let t = e.read(cx).value().to_string(); p.typed(t, cx) }
            w::InputEvent::Focus | w::InputEvent::Blur => cx.notify(),
            _ => {}
        });
        self.editor = Some((e.clone(), sub));
        self.tint(cx);
        e
    }

    // ── What is done ──
    fn send(&mut self, act: &'static str, args: Value, cx: &mut Context<Self>) {
        if self.busy { return; }
        self.busy = true;
        cx.notify();
        let (me, at) = (cx.weak_entity(), self.at.clone());
        let done: asks::Then = Rc::new(move |r, cx| { let _ = me.update(cx, |p, cx| {
            p.busy = false;
            cx.notify();
            match r {
                Ok(_) => { p.kept.0.borrow_mut().remove(&p.key()); if act == "resolve" { cx.emit(Say::Resolved) } }
                // The file is not what was shown.
                Err(f) if f.code == "stale" => p.read(cx),
                Err(_) => {}
            }
        }); });
        cx.defer(move |cx| send(at, act, args, done, cx));
    }
    fn resolve(&mut self, how: &str, mut more: Value, cx: &mut Context<Self>) {
        let Some(d) = &self.data else { return };
        more["file"] = json!(self.file);
        more["conflict"] = d.token.clone();
        more["how"] = json!(how);
        self.send("resolve", more, cx);
    }
    pub fn mark(&mut self, cx: &mut Context<Self>) {
        let Some(d) = self.data.clone().filter(|_| self.text_shape()) else { return };
        if self.edit {
            let t = self.now().unwrap_or_default();
            // (The line ends the file had.)
            return self.resolve("text", json!({ "text": if d.crlf { t.replace('\n', "\r\n") } else { t } }), cx);
        }
        if self.ready() { self.resolve("parts", json!({ "choices": self.picks.values().map(|k| k.wire()).collect::<Vec<_>>() }), cx); }
    }
    pub fn whole(&mut self, s: Side, cx: &mut Context<Self>) { self.resolve(s.wire(), json!({}), cx); }
    pub fn file_stays(&mut self, on: bool, cx: &mut Context<Self>) { self.resolve(if on { "keep" } else { "delete" }, json!({}), cx); }
    pub fn put_back(&mut self, cx: &mut Context<Self>) { let f = self.file.clone(); self.send("unresolve", json!({ "file": f }), cx); }

    // ── Going about ──
    pub fn step(&mut self, on: bool, cx: &mut Context<Self>) {
        let all: Vec<usize> = self.rows.iter().enumerate().filter(|(_, r)| r.starts().is_some()).map(|(i, _)| i).collect();
        if all.is_empty() { return; }
        let top = self.list.logical_scroll_top().item_ix;
        let at = all.iter().rposition(|i| *i <= top);
        let to = if on { at.map_or(0, |a| (a + 1).min(all.len() - 1)) } else { at.unwrap_or(0).saturating_sub(1) };
        self.list.scroll_to(ListOffset { item_ix: all[to], offset_in_item: px(0.) });
        cx.notify();
    }
    fn press(&mut self, e: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        // (In the text the keys are the text's, and on a button the button's.)
        if self.edit || !(self.focus.is_focused(window) || self.area.focus_handle().is_focused(window)) { return; }
        let (m, page) = (e.keystroke.modifiers, self.list.viewport_bounds().size.height - S::LINE);
        match e.keystroke.key.as_str() {
            "down" if m.alt => self.step(true, cx),
            "up" if m.alt => self.step(false, cx),
            _ if m.modified() => return,
            "down" => self.list.scroll_by(S::LINE * 2.),
            "up" => self.list.scroll_by(-S::LINE * 2.),
            "pagedown" | "space" => self.list.scroll_by(page),
            "pageup" => self.list.scroll_by(-page),
            "home" => self.list.scroll_to(ListOffset::default()),
            "end" => self.list.scroll_to_end(),
            _ => return,
        }
        cx.stop_propagation();
        cx.notify();
    }

    // ── What is drawn ──
    /// "1 of 2 conflicts left".
    fn count(&self) -> Option<String> {
        let n = self.data.as_ref().filter(|_| self.text_shape())?.count();
        if n == 0 { return None; }
        Some(match self.left() { 0 => "Every conflict has a choice".into(), l => format!("{l} of {n} {} left", if n == 1 { "conflict" } else { "conflicts" }) })
    }
    fn how(&self, cx: &mut Context<Self>) -> Option<Div> {
        let me = cx.weak_entity();
        self.text_shape().then(|| w::segmented("conflict-how", &["Choose", "Edit"], self.edit as usize, move |i, _, cx| { let on = *i == 1; let _ = me.update(cx, |p, cx| p.set_edit(on, cx)); }))
    }
    /// The button that ends it.
    fn end(&self, big: bool, cx: &mut Context<Self>) -> Option<AnyElement> {
        let size = |b: gpui_component::button::Button| if big { b.h(T::H_CTL) } else { b };
        if self.resolved { return Some(size(w::disabled(button("conflict-back", Face { icon: Some(Ico::Undo), words: "Put the conflict back".into(), ..Default::default() }, w::Kind::Default), self.busy)).on_click(cx.listener(|p, _, _, cx| p.put_back(cx))).into_any_element()); }
        if !self.text_shape() { return None; }
        let waits = !self.edit && !self.ready();
        let b = size(w::disabled(button("conflict-done", Face { icon: Some(Ico::Check), words: "Mark resolved".into(), ..Default::default() }, w::Kind::Primary), waits || self.busy));
        Some(if waits { b.tooltip("Every conflict in it needs a choice first") } else { b }.on_click(cx.listener(|p, _, _, cx| p.mark(cx))).into_any_element())
    }
    fn head(&self, cx: &mut Context<Self>) -> Div {
        let (dir, name) = self.file.rsplit_once('/').unwrap_or(("", &self.file));
        let count = self.count();
        if self.narrow {
            let sub = count.filter(|_| !self.edit).unwrap_or_else(|| dir.to_string());
            return div().flex().flex_none().items_center().gap(T::S_2).h(S::TOP).px(T::S_2).border_b_1().border_color(T::line())
                .child(w::icon_button("conflict-out", IconName::ArrowLeft, "Back").on_click(cx.listener(|_, _, _, cx| cx.emit(Say::Back))))
                .child(div().flex_1().min_w_0().flex().flex_col()
                    .child(div().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(name.to_string()))
                    .when(!sub.is_empty(), |d| d.child(div().truncate().text_size(T::TX_META).text_color(T::t3()).child(sub))))
                .children(self.how(cx));
        }
        let n = self.data.as_ref().filter(|_| self.text_shape() && !self.edit).map_or(0, |d| d.count());
        // Narrower, Choose | Edit goes (616), then the folder (560): the web's `@container gt-dh`.
        let measured = self.width > px(0.);
        let step = |id: &'static str, icon: IconName, tip: &'static str, on: bool, cx: &mut Context<Self>| w::row_icon_button(id, icon, tip).on_click(cx.listener(move |p, _, _, cx| p.step(on, cx)));
        div().flex().flex_none().items_center().gap(T::S_2).h(S::SUB).pl(T::S_4).pr(T::S_2).border_b_1().border_color(T::line()).text_size(T::TX).overflow_hidden()
            .child(div().min_w_0().truncate().font_weight(T::W_500).text_color(T::t1()).child(name.to_string()))
            .when(!dir.is_empty() && !(measured && self.width <= S::HEAD_WORDS), |d| d.child(div().min_w_0().truncate().text_size(T::TX_META).text_color(T::t3()).child(dir.to_string())))
            .children(count.map(|c| div().flex_none().text_size(T::TX_META).text_color(T::t2()).child(c)))
            .child(div().flex_1())
            .when(n > 1, |d| d.child(div().flex().flex_none().items_center().gap(T::S_1)
                .child(step("conflict-prev", IconName::ChevronUp, "Previous conflict", false, cx))
                .child(div().text_size(T::TX_META).font_family(T::MONO_DS).text_color(T::t2()).child(format!("{}/{n}", n - self.left())))
                .child(step("conflict-next", IconName::ChevronDown, "Next conflict", true, cx))))
            .children(self.how(cx).filter(|_| !(measured && self.width <= S::HEAD_SEG)).map(|d| d.flex_none())).children(self.end(false, cx))
    }

    fn look(&self) -> w::CodeLook { w::CodeLook { digits: self.rows.iter().rev().find_map(|r| match r { Row::Line { n, .. } | Row::Done { n, .. } | Row::Two { n, .. } | Row::One { n, .. } => Some(n.to_string().len()), _ => None }).unwrap_or(1), pane: false, compact: true } }
    fn code(&self, i: usize, side: usize, n: Option<usize>, text: &str) -> AnyElement {
        let line = w::CodeLine::new(w::CodeKind::Same, vec![n.map(|n| n as u32)], text).colors(vec![(0..text.len(), T::t1())]);
        w::code_row(i, Rc::new(line), self.look(), &self.area).side(side).into_any_element()
    }
    fn card_head(&self) -> Div { div().w_full().h(if self.narrow { S::BAR } else { S::SUB }).flex().flex_none().items_center().gap(T::S_2).pl(T::S_3).pr(T::S_2).text_size(T::TX_META).text_color(T::t3()) }
    /// A side's name and what it is give way together where the head is short (the web's .gt-cf__h b and span).
    fn named(t: String) -> Div { div().flex_initial().min_w_0().truncate().text_size(T::TX).font_weight(T::W_500).text_color(T::t1()).child(t) }
    fn chooser(&self, id: &'static str, c: usize, k: Pick, d: &Conflict, kind: w::Kind, cx: &mut Context<Self>) -> AnyElement {
        let label = if k.sides().len() == 1 { format!("Use {}", d.pick_label(k)) } else { d.pick_label(k) };
        w::disabled(w::small_button((id, c), label, None, kind), self.busy).on_click(cx.listener(move |p, _, _, cx| p.pick(c, Some(k), cx))).into_any_element()
    }
    fn side_head(&self, c: usize, s: Side, d: &Conflict, cx: &mut Context<Self>) -> Div {
        let n = d.name(s);
        let (id, k) = if s == Side::A { ("conflict-a", Pick::A) } else { ("conflict-b", Pick::B) };
        self.card_head().child(square(s)).child(Self::named(n.label.clone())).child(div().flex_initial().min_w_0().truncate().child(n.sub.clone())).child(w::bar_space()).child(self.chooser(id, c, k, d, w::Kind::Default, cx))
    }
    fn item(&self, i: usize, cx: &mut Context<Self>) -> AnyElement {
        let (Some(r), Some(d)) = (self.rows.get(i).copied(), self.data.clone()) else { return div().into_any_element() };
        // The card of a conflict: each row draws its own piece of the frame.
        let out = if self.narrow { T::S_2 } else { T::S_4 };
        let (edge, soft) = (T::line_2(), T::line());
        let mid = |x: Div, line: Hsla| div().w_full().px(out).child(x.w_full().border_l_1().border_r_1().border_color(line)).into_any_element();
        let top = |x: Div, line: Hsla| div().w_full().px(out).pt(T::S_2).child(x.w_full().border_1().border_b_0().rounded_t(T::R_CTL).border_color(line)).into_any_element();
        let bottom = |x: Div, line: Hsla| div().w_full().px(out).pb(T::S_2).child(x.w_full().border_1().border_t_0().rounded_b(T::R_CTL).border_color(line)).into_any_element();
        let two = |a: AnyElement, b: AnyElement| div().flex().child(div().flex_1().min_w_0().flex().flex_col().border_r_1().border_color(edge).child(a)).child(div().flex_1().min_w_0().flex().flex_col().child(b));
        let clash = |c: usize| d.clash(c);
        let of = |c: usize, s: Side, line: usize| clash(c).and_then(|(a, b, _)| if s == Side::A { a.line(line) } else { b.line(line) }).map(str::to_string);
        match r {
            Row::Line { part, line, n } => { let Some(Part::Same(t)) = d.parts.get(part) else { return div().into_any_element() }; self.code(i, 0, Some(n), t.line(line).unwrap_or("")) }
            Row::Heads { c } => top(two(self.side_head(c, Side::A, &d, cx).into_any_element(), self.side_head(c, Side::B, &d, cx).into_any_element()), edge),
            Row::Head { c, side: Side::A } => top(self.side_head(c, Side::A, &d, cx), edge),
            Row::Head { c, side } => mid(self.side_head(c, side, &d, cx).border_t_1(), edge),
            Row::Two { c, line, n } => {
                let half = |s: Side| match of(c, s, line) { Some(t) => div().w_full().flex_1().bg(ground(s)).child(self.code(i, s as usize, Some(n), &t)).into_any_element(), None => div().into_any_element() };
                mid(two(half(Side::A), half(Side::B)), edge)
            }
            Row::One { c, side, line, n } => mid(div().bg(ground(side)).child(self.code(i, 0, Some(n), &of(c, side, line).unwrap_or_default())), edge),
            Row::Pad { two: true, .. } => mid(two(div().h(T::S_2).into_any_element(), div().into_any_element()), edge),
            Row::Pad { .. } => mid(div().h(T::S_2), edge),
            Row::BaseHead { .. } => mid(self.card_head().border_t_1().child(Self::named("As it was before".into())), edge),
            Row::Base { c, line } => mid(div().child(self.code(i, 0, None, clash(c).and_then(|x| x.2).and_then(|t| t.line(line)).unwrap_or(""))), edge),
            Row::BaseNone { .. } => mid(div().py(T::S_1).px(T::S_3).text_size(T::TX_META).text_color(T::t3()).child("Nothing: both sides added these lines"), edge),
            Row::Foot { c } => {
                let was = clash(c).is_some_and(|x| x.2.is_some());
                let shown = self.base.contains(&c);
                // (The line above the choices on a child: bottom's border_t_0 would take it away.)
                bottom(div().child(div().border_t_1().border_color(edge).p(T::S_1).flex().items_center().gap(T::S_1).when(self.narrow, |x| x.flex_wrap())
                    .child(self.chooser("conflict-ab", c, Pick::Ab, &d, w::Kind::Ghost, cx)).child(self.chooser("conflict-ba", c, Pick::Ba, &d, w::Kind::Ghost, cx))
                    .when(!self.narrow, |x| x.child(div().flex_1()))
                    .when(was, |x| x.child(button(("conflict-was", c), Face { icon: Some(Ico::Eye), words: if shown { "Hide how it was" } else { "As it was before" }.into(), ..Default::default() }, w::Kind::Ghost)
                        .tooltip("Show the lines as they were before either changed them").on_click(cx.listener(move |p, _, _, cx| p.show_base(c, cx)))))), edge)
            }
            Row::DoneHead { c } => {
                let k = self.picks.get(&c).copied().unwrap_or(Pick::A);
                top(self.card_head().child(w::ico(Ico::Check, T::IC).text_color(T::ok())).children(k.sides().iter().map(|s| square(*s))).child(Self::named(d.pick_label(k))).child(div().flex_1().child("kept"))
                    .child(w::disabled(button(("conflict-again", c), Face { icon: Some(Ico::Undo), words: "Choose again".into(), ..Default::default() }, w::Kind::Ghost), self.busy).on_click(cx.listener(move |p, _, _, cx| p.pick(c, None, cx)))), soft)
            }
            Row::Done { c, side, line, n } => mid(div().bg(ground(side)).child(self.code(i, 0, Some(n), &of(c, side, line).unwrap_or_default())), soft),
            Row::DoneFoot { .. } => bottom(div().h(T::S_2), soft),
            Row::Whole => div().w_full().pt(T::S_2).px(out).pb(T::S_4).flex().flex_wrap().items_center().gap(T::S_1).text_size(T::TX_META).text_color(T::t3()).child("Whole file")
                .children(Side::BOTH.map(|s| self.take(s, &d, w::Kind::Ghost, cx))).into_any_element(),
        }
    }
    fn take(&self, s: Side, d: &Conflict, kind: w::Kind, cx: &mut Context<Self>) -> AnyElement {
        w::disabled(w::small_button(("conflict-whole", s as usize), format!("Use {}", d.use_label(s)), None, kind), self.busy).on_click(cx.listener(move |p, _, _, cx| p.whole(s, cx))).into_any_element()
    }
    /// A question with one press as its answer: the words, then a tile for each.
    fn asks(&self, words: String, tiles: Vec<(&'static str, String, String, Rc<dyn Fn(&mut Self, &mut Context<Self>)>)>, cx: &mut Context<Self>) -> AnyElement {
        div().id("conflict-ask").flex_1().min_h_0().overflow_y_scroll().p(T::S_4).child(div().max_w(S::ASK).text_size(T::TX)
            .child(div().mb(T::S_3).font_weight(T::W_500).text_color(T::t1()).child(words))
            .child(div().flex().flex_wrap().gap(T::S_2).children(tiles.into_iter().map(|(id, title, desc, go)| {
                let go2 = go.clone();
                div().id(id).tab_index(0).focus_visible(|d| d.border_color(T::accent())).on_click(cx.listener(move |p, _, _, cx| if !p.busy { go2(p, cx) }))
                    .flex_1().min_w(S::TILE_MIN).flex().flex_col().justify_center().gap(T::S_05).min_h(S::TILE_H).py(T::S_2).px(T::S_3).rounded(T::R_CTL).border_1().border_color(T::line_2()).bg(T::bg2()).cursor_pointer().when(self.busy, |d| d.opacity(0.5)).hover(|d| d.bg(T::bg3()))
                    .child(div().truncate().text_size(T::TX).line_height(relative(1.3)).font_weight(T::W_500).text_color(T::t1()).child(title))
                    .child(div().text_size(T::TX_META).line_height(relative(1.4)).text_color(T::t2()).child(desc))
            })))).into_any_element()
    }
    fn body(&self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        if self.resolved { return empty(Ico::Check, "Resolved", "This file is marked resolved and staged. Put the conflict back to choose again.").flex_none().into_any_element(); }
        if let Some(e) = &self.error { return failed("conflict-retry", "the conflict", e, cx.listener(|p, _, _, cx| p.read(cx))); }
        let Some(d) = self.data.clone() else { return branches::reading("Reading the file").into_any_element() };
        let label = |s: Side| d.name(s).label.clone();
        let or = |t: String, e: &str| if t.is_empty() { e.to_string() } else { t };
        let keep = |on: bool| -> Rc<dyn Fn(&mut Self, &mut Context<Self>)> { Rc::new(move |p, cx| p.file_stays(on, cx)) };
        let whole = |s: Side| -> Rc<dyn Fn(&mut Self, &mut Context<Self>)> { Rc::new(move |p, cx| p.whole(s, cx)) };
        let gone = d.gone();
        let who = gone.map_or("Both sides".to_string(), label);
        let other = label(if gone == Some(Side::A) { Side::B } else { Side::A });
        match d.shape {
            Shape::TooBig => empty(Ico::File, "This file is too large to show here", "Keep one side whole, or edit it by hand in Files.").child(div().mt(T::S_2).flex().gap(T::S_2).children(Side::BOTH.map(|s| self.take(s, &d, w::Kind::Default, cx)))).into_any_element(),
            Shape::Deleted => {
                let words = if gone.is_some() { format!("{} deleted this file. {other} changed it.", first_big(&who)) } else { "Both sides deleted this file.".into() };
                let mut l = vec![("conflict-delete", "Keep it deleted".to_string(), if gone.is_some() { format!("As in {who}.") } else { "As both sides have it.".into() }, keep(false))];
                if gone.is_some() { l.push(("conflict-keep", "Keep the file".into(), format!("As in {other}."), keep(true))); }
                self.asks(words, l, cx)
            }
            // (The one that has it is the one it is named for.)
            Shape::Added => self.asks(format!("{} added this file. {} does not have it.", first_big(&or(who.clone(), "One side")), first_big(&or(other.clone(), "The other side"))),
                vec![("conflict-keep", "Keep the file".into(), format!("As added in {who}."), keep(true)), ("conflict-delete", "Leave it out".into(), format!("As in {other}."), keep(false))], cx),
            Shape::Binary => self.asks("Both sides changed this file. It is not text, so choose one whole.".into(), Side::BOTH.map(|s| (if s == Side::A { "conflict-use-a" } else { "conflict-use-b" }, format!("Use {}", d.use_label(s)), d.name(s).sub.clone(), whole(s))).into(), cx),
            Shape::Text => self.lines(window, cx),
        }
    }
    fn lines(&self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let me = cx.weak_entity();
        let rows = list(self.list.clone(), move |i, _, cx| me.update(cx, |v, cx| v.item(i, cx)).unwrap_or_else(|_| div().into_any_element())).size_full();
        let (d, r) = (self.data.clone(), self.rows.clone());
        let code = w::code_area(&self.area, self.rows.len(), move |side, i| {
            let d = d.as_ref()?;
            let of = |c: usize, s: Side, line: usize| d.clash(c).and_then(|(a, b, _)| if s == Side::A { a.line(line) } else { b.line(line) });
            let t = match r.get(i).copied()? {
                Row::Line { part, line, .. } => match d.parts.get(part)? { Part::Same(t) => t.line(line), _ => None },
                Row::Two { c, line, .. } => of(c, Side::BOTH[side.min(1)], line),
                Row::One { c, side: s, line, .. } | Row::Done { c, side: s, line, .. } => of(c, s, line),
                Row::Base { c, line } => d.clash(c)?.2?.line(line),
                _ => None,
            }?;
            Some(Rc::new(w::CodeLine::new(w::CodeKind::Same, vec![], t)))
        }).fill().scroller(w::Scroller::List(self.list.clone()));
        let view = f32::from(self.list.viewport_bounds().size.height);
        let (max, off) = (f32::from(self.list.max_offset_for_scrollbar().y), -f32::from(self.list.scroll_px_offset_for_scrollbar().y));
        let (l, me) = (self.list.clone(), cx.weak_entity());
        let bar = w::scrollbar(SharedString::from(format!("git-conflict-bar-{}", cx.entity_id())), true, view, view + max, off, px(0.), window, cx, move |to, _, cx| {
            l.set_offset_from_scrollbar(point(px(0.), px(-to)));
            let _ = me.update(cx, |_, cx| cx.notify());
        });
        div().relative().flex_1().min_h_0().w_full().flex().child(code.child(rows)).children(bar).into_any_element()
    }

    pub fn props(&self) -> Value {
        let d = self.data.as_ref();
        json!({ "file": self.file, "repo": self.repo, "narrow": self.narrow, "width": f32::from(self.width), "resolved": self.resolved, "error": self.error.as_ref().map(|e| e.error.clone()), "reading": d.is_none() && !self.resolved && self.error.is_none(), "busy": self.busy, "edit": self.edit,
            "count": d.map(|d| d.count()), "left": self.left(), "words": self.count(), "shape": d.map(|d| format!("{:?}", d.shape)), "kind": d.map(|d| d.kind.clone()), "ready": self.edit || self.ready(), "picks": self.picks.iter().map(|(c, k)| json!([c, k.wire()])).collect::<Vec<_>>(),
            "use": d.map(|d| Side::BOTH.map(|s| d.use_label(s))), "rows": self.rows.len(), "text": d.filter(|d| d.shape == Shape::Text).and_then(|_| self.now()) })
    }
}

/// Text that still has git's markers is asked about before it is marked resolved.
fn send(at: At, act: &'static str, args: Value, done: asks::Then, cx: &mut App) {
    let Some(held) = asks::Held::take(asks::key(act, &at, cx)) else { return done(&Err(Fail::new("busy", "")), cx) };
    let redo: asks::Redo = { let (at, args, done) = (at.clone(), args.clone(), done.clone()); Rc::new(move |_, cx| send(at.clone(), act, args.clone(), done.clone(), cx)) };
    let me = at.clone();
    GitStore::act(&at.store, &at.repo, act, &args.clone(), cx, move |r, cx| {
        drop(held);
        if r.as_ref().is_err_and(|f| f.code == "markers") && args["anyway"] != true {
            // (Nothing was done yet: a question that is left alone leaves it so.)
            done(&Err(Fail::new("markers", "")), cx);
            let q = asks::asked(&json!({ "act": "resolve", "title": "The text still has conflict markers", "body": "Lines starting <<<<<<<, ======= or >>>>>>> are still in it. Mark it resolved anyway?", "confirm": "Mark resolved" }));
            return asks::open(q, Rc::new(move |_, _, h, cx| { h.close(cx); let mut a = args.clone(); a["anyway"] = json!(true); send(me.clone(), act, a, done.clone(), cx) }), None, cx);
        }
        asks::settle(&me, act, r, Some(redo), Some(done), cx);
    });
}

impl Render for ConflictPane {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("git-conflict");
        let edits = (self.edit && self.text_shape()).then(|| self.edits(window, cx));
        let body = match edits {
            Some(e) => {
                let on = e.read(cx).focus_handle(cx).is_focused(window);
                div().flex_1().min_h_0().w_full().pt(T::S_2).px(if self.narrow { T::S_2 } else { T::S_4 }).pb(if self.narrow { T::S_2 } else { T::S_4 }).flex()
                    .child(div().flex_1().min_w_0().min_h_0().flex().py(T::S_1).rounded(T::R_CTL).border_1().border_color(if on { T::accent() } else { T::line_2() }).bg(T::bg0()).overflow_hidden().child(w::code_view(&e).tints(self.tints.clone()).label("The file, to edit"))).into_any_element()
            }
            None => self.body(window, cx),
        };
        let foot = self.narrow.then(|| self.end(true, cx)).flatten();
        let me = cx.weak_entity();
        let measure = canvas(move |b, _, cx| { let me = me.clone(); cx.defer(move |cx| { let _ = me.update(cx, |p, cx| if p.width != b.size.width { p.width = b.size.width; cx.notify(); }); }); }, |_, _, _, _| {}).absolute().inset_0();
        div().id("git-conflict").child(measure).track_focus(&self.focus).on_key_down(cx.listener(Self::press)).relative().size_full().min_w_0().flex().flex_col().child(self.head(cx)).children(self.at.under.clone().filter(|_| self.narrow))
            .child(div().flex_1().min_h_0().w_full().flex().flex_col().child(body))
            .children(foot.map(|b| div().flex_none().w_full().flex().py(T::S_2).px(T::S_3).border_t_1().border_color(T::line()).bg(T::bg1()).child(b)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::{diff::web::fixture, store::{tests::filled, wired, Caps}};
    use core::prelude::v1::test;

    struct Win(Entity<ConflictPane>);
    impl Render for Win { fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement { div().size_full().child(self.0.clone()) } }

    fn window<'a>(narrow: bool, kept: Kept, cx: &'a mut TestAppContext) -> (Entity<ConflictPane>, Rc<RefCell<Vec<Say>>>, &'a mut VisualTestContext) {
        wired::start();
        cx.update(|cx| { gpui_component::init(cx); crundi_theme::init(cx); w::init(cx); crundi_shell::init(cx); });
        let store = cx.update(|cx| cx.new(|_| filled(json!([]), |_| {})));
        let at = At { store, repo: String::new(), place: Default::default(), under: None, pass: Rc::new(|_, _, _| {}), failed: Some(Rc::new(|_, _| {})), shows: Rc::new(|_| true) };
        let said: Rc<RefCell<Vec<Say>>> = Rc::default();
        let (win, cx) = cx.add_window_view(|_, cx| Win(cx.new(|cx| ConflictPane::new(at, "src/a.js", narrow, kept, cx))));
        let p = win.read_with(cx, |w, _| w.0.clone());
        let s = said.clone();
        cx.update(|_, cx| { crundi_shell::stores(cx).projects.update(cx, |p, _| p.open = "demo".into()); cx.subscribe(&p, move |_, e: &Say, _| s.borrow_mut().push(e.clone())).detach() });
        cx.simulate_resize(size(px(900.), px(600.)));
        cx.run_until_parked();
        (p, said, cx)
    }
    fn answer(what: &str, r: Value, cx: &mut VisualTestContext) -> Value {
        cx.run_until_parked();
        let t = |k: &str| r[k].as_str().unwrap_or("").to_string();
        let r = if r["ok"] == true { Ok(r) } else { Err(Fail { code: t("code"), error: t("error"), ..Default::default() }) };
        let sent = cx.update(|_, cx| wired::answer(what, Caps { repos: true, graph: true, commit_act: true, stash_parts: true }, Some(r), cx));
        cx.run_until_parked();
        sent
    }
    fn props(p: &Entity<ConflictPane>, cx: &mut VisualTestContext) -> Value { cx.run_until_parked(); p.read_with(cx, |p, _| p.props()) }

    /// Mark resolved waits for a choice in each, sends them in their order, and what was chosen is kept while the
    /// conflict is the same.
    #[gpui::test]
    fn chosen_kept_and_sent(cx: &mut TestAppContext) {
        let kept = Kept::default();
        let (p, said, cx) = window(false, kept.clone(), cx);
        answer("/conflict?", fixture("conflict-text"), cx);
        let v = props(&p, cx);
        assert_eq!((v["words"].clone(), v["ready"].clone(), v["use"].clone()), (json!("1 of 1 conflict left"), json!(false), json!(["dev", "feature/clash"])));
        p.update(cx, |p, cx| p.mark(cx));
        cx.run_until_parked();
        assert!(wired::waiting().iter().all(|w| !w.contains("resolve")), "nothing is sent without a choice");
        p.update(cx, |p, cx| p.pick(0, Some(Pick::Ba), cx));
        assert_eq!(props(&p, cx)["words"], "Every conflict has a choice");
        // Another file and back, the conflict the same: the choice is there. Another conflict: it is not.
        p.update(cx, |p, cx| p.read(cx));
        cx.run_until_parked();
        answer("/conflict?", fixture("conflict-text"), cx);
        assert_eq!(props(&p, cx)["picks"], json!([[0, "ba"]]));
        p.update(cx, |p, cx| p.mark(cx));
        let sent = answer("/do", json!({ "ok": true, "said": "Resolved" }), cx);
        assert_eq!((&sent["act"], &sent["file"], &sent["conflict"], &sent["how"], &sent["choices"]), (&json!("resolve"), &json!("src/a.js"), &json!("tok-1"), &json!("parts"), &json!(["ba"])));
        cx.run_until_parked();
        assert_eq!(*said.borrow(), [Say::Resolved]);
        assert!(kept.0.borrow().is_empty(), "nothing is kept of it");
        p.update(cx, |p, cx| { p.pick(0, Some(Pick::A), cx); p.read(cx) });
        cx.run_until_parked();
        let mut other = fixture("conflict-text");
        other["token"] = json!("tok-2");
        answer("/conflict?", other, cx);
        assert_eq!(props(&p, cx)["picks"], json!([]));
    }

    /// Edit starts from the choices; what is typed goes with the file's own line ends, and markers left in it are asked about.
    #[gpui::test]
    fn edited(cx: &mut TestAppContext) {
        let (p, said, cx) = window(true, Kept::default(), cx);
        let mut f = fixture("conflict-text");
        f["eol"] = json!("crlf");
        answer("/conflict?", f, cx);
        p.update(cx, |p, cx| p.set_edit(true, cx));
        assert!(props(&p, cx)["text"].as_str().unwrap().contains("<<<<<<< dev\n"));
        assert_eq!(p.read_with(cx, |p, _| p.tints.len()), 5);
        p.update(cx, |p, cx| p.mark(cx));
        assert_eq!(answer("/do", json!({ "ok": false, "code": "markers", "error": "x" }), cx)["how"], "text");
        cx.run_until_parked();
        assert_eq!(cx.update(|_, cx| asks::props(cx))["title"], "The text still has conflict markers");
        assert!(said.borrow().is_empty() && props(&p, cx)["busy"] == false);
        p.update_in(cx, |p, window, cx| p.set_text("mine\n", window, cx));
        assert_eq!(p.read_with(cx, |p, _| p.tints.len()), 0);
        p.update(cx, |p, cx| p.mark(cx));
        assert_eq!(answer("/do", json!({ "ok": true }), cx)["text"], "mine\r\n");
    }
}
