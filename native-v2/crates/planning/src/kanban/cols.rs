//! The board's rows: one view per column side by side, every column's head,
//! cards and foot as rows of one list in a narrow host (the stacked board),
//! or the List's sections and rows (list.rs). All three are `Lane`: a
//! virtualised list whose change splices only the rows that changed.

use super::{act, board::{Card, Col}, card_el::{Cache, CardEl, Key}, list, live, menus, sizes::*, view::b4, Boxes, Here, KStore};
use crundi_core::driver::rendered;
use crundi_theme::{Ico, IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::RefCell, collections::HashMap, rc::Rc};

/// Splice a list for what changed between two item vectors (the common
/// head and tail kept, measured as they were). `focus`: what holds the keys in
/// a row, so that the list goes on drawing it out of sight (else a line being
/// typed on would lose the keys, and close, as a card above it grows).
pub(super) fn splice_diff<I: PartialEq>(list: &ListState, old: &[I], new: &[I], focus: impl Fn(&I) -> Option<FocusHandle>) -> bool {
    let pre = old.iter().zip(new.iter()).take_while(|(a, b)| a == b).count();
    if pre == old.len() && pre == new.len() { return false; }
    let max_suf = old.len().min(new.len()) - pre;
    let suf = old.iter().rev().zip(new.iter().rev()).take(max_suf).take_while(|(a, b)| a == b).count();
    list.splice_focusable(pre..old.len() - suf, new[pre..new.len() - suf].iter().map(focus));
    true
}

/// Which rows a lane draws.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Kind { Col(usize), Stack, List }

/// A card as a row: what is around it. `open`: its control whose menu or
/// popover is open ("menu", "more:<id>", "clip"); `line` / `after`: the drop
/// line before or after it; `flash`: shown from elsewhere (its count).
#[derive(Clone, PartialEq)]
pub(super) struct Spot { pub col: String, pub card: Rc<Card>, pub first: bool, pub dragged: bool, pub open: String, pub line: bool, pub after: bool, pub flash: u64 }

#[derive(Clone, PartialEq)]
pub(super) enum LRow {
    Gap(Pixels),
    /// A column's head in a stack or the List.
    Head { col: String, label: String, n: usize, other: bool, open: bool },
    Card(Spot),
    Li(Spot),
    /// A column's end: "Add task", or the blank card it opens.
    Foot { col: String, status: String, adding: bool, other: bool, first: bool, line: bool },
    /// The List's section with nothing in it.
    Nothing { col: String, line: bool },
}

impl LRow {
    fn spot(&self) -> Option<&Spot> { match self { LRow::Card(s) | LRow::Li(s) => Some(s), _ => None } }
    /// The column it is a part of (for the drop target).
    fn col(&self) -> Option<&str> {
        match self { LRow::Gap(_) => None, LRow::Card(s) | LRow::Li(s) => Some(&s.col), LRow::Head { col, .. } | LRow::Foot { col, .. } | LRow::Nothing { col, .. } => Some(col) }
    }
}

/// The rows of `kind` as the board and the drag stand.
fn rows_of(kind: Kind, k: &KStore, here: &Here, cx: &App) -> Vec<LRow> {
    let d = here.drag.read(cx);
    let mut out = vec![];
    let mut col = |i: usize, c: &Col| {
        let list = kind == Kind::List;
        let open = matches!(kind, Kind::Col(_)) || !k.folds.contains(&c.key);
        if !matches!(kind, Kind::Col(_)) {
            if i > 0 { out.push(LRow::Gap(T::S_3)); }
            out.push(LRow::Head { col: c.key.clone(), label: c.label.clone(), n: c.cards.len(), other: c.other, open });
            if !open { return; }
        }
        let target = d.drag.as_ref().and(d.target.as_ref()).filter(|t| t.key == c.key && t.index.is_some());
        let last = c.cards.iter().rposition(|x| !d.drag.as_ref().is_some_and(|g| g.id == x.id));
        // (The board's columns end in "Add task", which has the line at the
        // end; Other and the List's sections have none.)
        let ends = target.is_some_and(|t| t.before.is_empty());
        for (n, card) in c.cards.iter().enumerate() {
            let open = match (&k.menu, &k.clip) {
                (Some(m), _) if m.task == card.id && m.drag == here.drag => m.name.clone(),
                (_, Some(p)) if p.task == card.id && p.host == here.drag.entity_id() => "clip".into(),
                _ => String::new(),
            };
            let s = Spot {
                col: c.key.clone(), card: card.clone(), first: n == 0, open,
                dragged: d.drag.as_ref().is_some_and(|g| g.id == card.id),
                line: target.is_some_and(|t| t.before == card.id),
                after: ends && (list || c.other) && last == Some(n),
                flash: k.flash.as_ref().filter(|f| f.0 == card.id).map(|f| f.1).unwrap_or(0),
            };
            out.push(if list { LRow::Li(s) } else { LRow::Card(s) });
        }
        if list { if c.cards.is_empty() { out.push(LRow::Nothing { col: c.key.clone(), line: ends }); } }
        else { out.push(LRow::Foot { col: c.key.clone(), status: c.status.clone(), adding: c.adding, other: c.other, first: c.cards.is_empty(), line: ends && !c.other }); }
    };
    match kind {
        Kind::Col(i) => { if let Some(c) = k.cols.get(i) { col(i, c); } }
        _ => { for (i, c) in k.cols.iter().enumerate() { col(i, c); } }
    }
    if !matches!(kind, Kind::Col(_)) { out.push(LRow::Gap(T::S_3)); }
    out
}

/// The cards' focus, by card: a card moved to another column keeps the keys.
pub(super) type Focus = Rc<RefCell<HashMap<String, FocusHandle>>>;

/// What the rows draw from.
#[derive(Clone)]
pub(super) struct Inputs {
    pub here: Here,
    pub task: Option<Entity<w::InputState>>, pub todo: Option<Entity<w::InputState>>,
    pub cards: Cache, pub live: Cache,
    /// The live card's control under the pointer: (card, control).
    pub lit: Rc<RefCell<Option<(String, String)>>>,
    pub view: EntityId,
    /// A collaborator: a run is only read.
    pub guest: bool,
    pub focus: Focus,
}

/// A row's element: in a list side by side its sides are the ring's room
/// (`pad`), else the panel's.
fn row_el(r: &LRow, kind: Kind, card_w: Pixels, inp: &Inputs, live: bool, window: &mut Window, cx: &mut App) -> AnyElement {
    let col = matches!(kind, Kind::Col(_));
    let pad = if col { T::S_1 } else { T::S_3 };
    // The first row under a column's head has the rest of the head's gap.
    let top = |first: bool| if !first { T::S_2 } else if col { T::S_1 } else { px(0.) };
    let el = div().relative().w_full().px(pad);
    // A part of its column's box (the drop target); a column side by side
    // tells its own whole one.
    let el = match r.col() { Some(k) if !col => el.child(colbox(k, &inp.here.boxes)), _ => el };
    match r {
        LRow::Gap(h) => el.h(*h),
        LRow::Head { col, label, n, other, open } => el.child(if kind == Kind::List && !*other {
            let k = col.clone();
            w::sect(eid(col), label.clone()).n(n).folds(*open, move |_, cx| super::acts::fold(&k, cx)).into_any_element()
        } else { head(label, *n, *other, Some((*open, col.clone())), kind != Kind::List).into_any_element() }),
        LRow::Card(s) => el.pt(top(s.first)).child(card_box(s, card_w, inp, live, window, cx)),
        LRow::Li(s) => el.child(list::row(s, inp, window)),
        LRow::Nothing { line, .. } => el.child(div().relative().w_full().py(T::S_2).px(T::S_1).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3()).child("No cards")
            .when(*line, |d| d.child(w::drop_mark(w::Drop::Before, px(0.), T::R_CTL)))),
        LRow::Foot { col, status, adding, other, first, line } => el.pt(top(*first)).pb(T::S_1).when(!*other, |d| d.child(div().relative().w_full()
            .child(add_task(col, status, *adding, inp))
            .when(*line, |d| d.child(w::drop_mark(w::Drop::Before, T::S_2, T::R_CTL))))),
    }.into_any_element()
}

fn eid(k: &str) -> ElementId { crate::util::eid("kanban-head", k) }

fn colbox(key: &str, boxes: &Rc<RefCell<Boxes>>) -> impl IntoElement {
    let (key, boxes) = (key.to_string(), boxes.clone());
    canvas(move |b, _, _| boxes.borrow_mut().cols.push((key, b4(b))), |_, _, _, _| {}).absolute().top_0().left_0().size_full()
}

/// A card in its place: at rest one element, laid out once (card_el.rs);
/// under the pointer, with the keys or in use, the live controls.
fn card_box(s: &Spot, card_w: Pixels, inp: &Inputs, live: bool, window: &mut Window, cx: &mut App) -> AnyElement {
    let f = focus_of(&inp.focus, &s.card.id, cx);
    let keys = f.contains_focused(window, cx);
    let by_key = keys && window.last_input_was_keyboard();
    let el = if live || keys || !s.open.is_empty() || s.card.adding { live::card_el(&s.card, &s.col, s.dragged, &s.open, card_w, inp, by_key, window, cx) } else {
        CardEl { key: Key { card: s.card.clone(), dragged: s.dragged, width: px(0.), live: false, lit: None }, cache: inp.cards.clone(), col: s.col.clone(), here: inp.here.clone() }.into_any_element()
    };
    on_card(div().relative().w_full(), s, Some(&f), inp).track_focus(&f).role(Role::Article).aria_label(SharedString::from(s.card.title.clone()))
        .child(el)
        .when(w::looks::key_focused(&f, window), |d| d.child(w::looks::ring_box(T::R_CARD)))
        .children(flash(s.flash, T::R_CARD))
        .when(s.line, |d| d.child(w::drop_mark(w::Drop::Before, T::S_2, T::R_CARD)))
        .when(s.after, |d| d.child(w::drop_mark(w::Drop::After, T::S_2, T::R_CARD)))
        .into_any_element()
}

/// What a card and a row of the List have alike: the menu's right click and
/// key; `enter`: Enter or Space on the card itself opens it (a row's press
/// is its own).
pub(super) fn on_card(d: Div, s: &Spot, enter: Option<&FocusHandle>, inp: &Inputs) -> Stateful<Div> {
    let (h, id) = (inp.here.clone(), s.card.id.clone());
    let (h2, id2, f) = (h.clone(), id.clone(), enter.cloned());
    d.id(crate::util::eid("kanban-row", &s.card.id))
        .on_mouse_down(MouseButton::Right, move |e, _, cx| { cx.stop_propagation(); menus::right_click(&h, &id, e.position, cx) })
        .on_key_down(move |e: &KeyDownEvent, window, cx| {
            if w::is_menu_key(&e.keystroke) { cx.stop_propagation(); menus::card_key(&h2, &id2, cx); }
            // (Pressed before the attachments it opened have taken the keys.)
            else if e.keystroke.key == "escape" && h2.st.read(cx).clip.is_some() { cx.stop_propagation(); super::clip_close(&h2.st, cx); }
            else if f.as_ref().is_some_and(|f| f.is_focused(window)) && !e.is_held && matches!(e.keystroke.key.as_str(), "enter" | "space") { cx.stop_propagation(); act(&h2, "edit-task", &id2, "", window, cx); }
        })
}

pub(super) fn focus_of(map: &Focus, id: &str, cx: &App) -> FocusHandle {
    map.borrow_mut().entry(id.to_string()).or_insert_with(|| cx.focus_handle().tab_index(0).tab_stop(true)).clone()
}

/// Shown from elsewhere (Cru's show_in_crundi, `.jump-flash`): an accent
/// ring that holds, then fades (2.2 s), once.
pub(super) fn flash(n: u64, radius: Pixels) -> Option<AnyElement> {
    (n > 0).then(|| div().absolute().top(-FLASH_W).left(-FLASH_W).right(-FLASH_W).bottom(-FLASH_W).rounded(radius + FLASH_W).border(FLASH_W).border_color(T::accent())
        .with_animation(("kanban-flash", n as usize), Animation::new(std::time::Duration::from_millis(2200)).with_max_fps(T::ANIM_FPS), |d, t| d.opacity(if t < 0.6 { 1. } else { 1. - (t - 0.6) / 0.4 })).into_any_element())
}

/// The end of a column (`.kan-slot`): "Add task", or the blank card it opens.
fn add_task(col: &str, status: &str, adding: bool, inp: &Inputs) -> AnyElement {
    if let (true, Some(i)) = (adding, inp.task.as_ref()) {
        let st = inp.here.st.clone();
        return div().w_full().p(T::S_3).rounded(T::R_CARD).border_1().border_color(T::line_2()).bg(T::bg2())
            .capture_key_down(move |e, window, cx| if e.keystroke.key == "escape" { super::cancel_line(&st, false, window, cx); cx.stop_propagation(); })
            .child(live::bare(i, T::TX, T::W_500, TITLE_LH)).into_any_element();
    }
    let (h, s) = (inp.here.clone(), status.to_string());
    div().id(crate::util::eid("kanban-add", col)).w_full().h(T::H_CTL).px(T::S_3).flex().items_center().gap(GAP_6).rounded(T::R_CTL)
        .border_1().border_dashed().border_color(T::line_2()).text_size(T::TX_META).line_height(relative(T::LH)).text_color(T::t3())
        .cursor_pointer().hover(|d| d.text_color(T::t2())).tab_index(0).focus_visible(|d| d.border_2().border_color(T::accent()))
        .role(Role::Button).aria_label("Add task")
        .on_click(move |_, window, cx| act(&h, "add-task-inline", "", &s, window, cx))
        .child(w::find::mark("Add task")).child(w::icon(IconName::Plus, T::IC_ROW)).child("Add task").into_any_element()
}

/// A column's head (`.kan-col__h`): its label and its count; one that folds
/// has a chevron and is a button. `big`: 13/500 `t1`, else a section head's
/// 12 (the List's Other, which `w::sect` cannot draw in its tone).
pub(super) fn head(label: &str, n: usize, other: bool, folds: Option<(bool, String)>, big: bool) -> AnyElement {
    let (size, weight) = if big { (T::TX, T::W_500) } else { (T::TX_META, T::W_400) };
    let open = folds.as_ref().map(|f| f.0);
    div().flex().flex_none().items_center().w_full().h(T::H_CTL).when(open != Some(false) || !big, |d| d.mb(T::S_2))
        .text_size(size).font_weight(weight).line_height(relative(T::LH)).text_color(if other { T::warn() } else if big { T::t1() } else { T::t2() })
        .child(div().id(eid(label)).flex().when(big, |d| d.flex_1()).items_center().gap(GAP_6).min_w_0().h_full().px(T::S_1).rounded(T::R_CTL)
            .when_some(folds, |d, (open, key)| d.cursor_pointer().tab_index(0).focus_visible(|d| d.border_2().border_color(T::accent())).active(|d| d.bg(T::bg2()))
                .role(Role::Button).aria_expanded(open).aria_label(SharedString::from(label.to_string()))
                .on_click(move |_, _, cx| super::acts::fold(&key, cx))
                .child(div().flex_none().flex().text_color(T::t3()).child(w::ico(if open { Ico::ChevronDown } else { Ico::ChevronRight }, T::IC_CHEV))))
            .child(w::find::mark(label.to_string()))
            .child(div().min_w_0().truncate().child(label.to_string()))
            .child(div().flex_none().font_family(T::MONO_DS).font_weight(T::W_400).text_size(T::TX_META).text_color(if other { T::warn() } else { T::t3() }).child(n.to_string())))
        .into_any_element()
}

/// Scroll a list so item `ix` sits in the middle of its viewport, as the
/// web's scrollIntoView({block:'center'}) (webapp-html.js:19142-19147).
/// The item is put at the top first (so it is in sight even when this can't
/// centre it); false when its height or the viewport isn't known yet.
pub(super) fn centre_item(list: &ListState, ix: usize) -> bool {
    list.scroll_to(ListOffset { item_ix: ix, offset_in_item: px(0.) });
    let vh = list.viewport_bounds().size.height;
    let Some(b) = list.bounds_for_item(ix) else { return false };
    if vh <= px(0.) { return false; }
    let top = -list.scroll_px_offset_for_scrollbar().y;
    let goal = (top - (vh - b.size.height) / 2.).clamp(px(0.), list.max_offset_for_scrollbar().y.max(px(0.)));
    list.scroll_to(ListOffset { item_ix: 0, offset_in_item: px(0.) });
    list.scroll_by(goal);
    true
}

/// The same for a list that measures only what it is near to: a step nearer
/// each frame (never past the rows measured by the last), true once there.
fn centre_step(list: &ListState, ix: usize) -> bool {
    let vp = list.viewport_bounds();
    if vp.size.height <= px(0.) { return false; }
    let Some(b) = list.bounds_for_item(ix) else { list.scroll_to(ListOffset { item_ix: ix, offset_in_item: px(0.) }); return false };
    let by = b.top() - vp.top() - (vp.size.height - b.size.height) / 2.;
    if by.abs() < px(1.) { return true; }
    let was = list.logical_scroll_top();
    list.scroll_by(by.clamp(-OVERDRAW, OVERDRAW));
    // (At the list's end or start: as near as it goes.)
    let now = list.logical_scroll_top();
    now.item_ix == was.item_ix && now.offset_in_item == was.offset_in_item
}

/// What a list measures beyond what it shows.
const OVERDRAW: Pixels = px(192.);

/// A row to bring into sight once the list has measured it: in the middle
/// (a card shown from elsewhere), or by as little as it takes (a line being
/// typed on). At this render, or after the next frames (a few tries).
#[derive(Clone, Copy)]
struct Bring { ix: usize, middle: bool, tries: u8 }

/// The list item under the pointer, at the list's current scroll.
pub(super) fn hot_at(list: &ListState, n: usize, at: Point<Pixels>) -> Option<usize> {
    if !list.viewport_bounds().contains(&at) { return None; }
    (0..n).find(|&i| list.bounds_for_item(i).is_some_and(|b| b.contains(&at)))
}

/// One list of rows.
pub struct Lane {
    kind: Kind,
    here: Here,
    rows: Rc<Vec<LRow>>,
    /// A column side by side: its head.
    col: Option<(String, String, usize, bool)>,
    list: ListState,
    card_w: Pixels,
    /// The row under the pointer (its card has the live controls).
    hot: Option<usize>,
    /// The card with the keys, as last drawn.
    keyed: Option<usize>,
    /// The scroll as last drawn (a scroll lets go of the live card).
    last_top: Option<ListOffset>,
    all_live: bool,
    cards: Cache,
    live: Cache,
    lit: Rc<RefCell<Option<(String, String)>>>,
    focus: Focus,
    /// The height a column needs (its head and cards; the board caps it),
    /// and how far its list scrolls, as last laid out.
    pub needed: Pixels,
    max: Pixels,
    /// The board's sideways scroll (a column brought into sight).
    hscroll: ScrollHandle,
    /// The last flash this view brought into sight (F173: once per show, so
    /// nothing else, a held card at the board's edge say, is pulled back).
    revealed: u64,
    bring: Option<Bring>,
    _subs: Vec<Subscription>,
}

impl Lane {
    pub(super) fn new(kind: Kind, here: &Here, focus: Focus, card_w: Pixels, hscroll: ScrollHandle, cx: &mut Context<Self>) -> Self {
        let list = ListState::new(0, ListAlignment::Top, OVERDRAW);
        // (A column's height is its cards': all of them are measured.)
        let list = if matches!(kind, Kind::Col(_)) { list.measure_all() } else { list };
        let l = list.clone();
        let subs = vec![
            cx.observe(&here.st, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() }),
            cx.observe(&here.drag, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() }),
            super::own_edge(&here.drag, w::Scroller::List(list.clone()), move || l.viewport_bounds(), false, true, cx),
        ];
        let mut v = Lane { kind, here: here.clone(), rows: Rc::default(), col: None, list, card_w, hot: None, keyed: None, last_top: None, all_live: false, cards: Rc::default(), live: Rc::default(), lit: Rc::default(), focus,
            needed: px(4000.), max: px(0.), hscroll, revealed: 0, bring: None, _subs: subs };
        v.sync(cx);
        v
    }

    /// Take the store's board and the drag; splice what changed.
    fn sync(&mut self, cx: &App) -> bool {
        let k = self.here.st.read(cx);
        let rows = rows_of(self.kind, k, &self.here, cx);
        let col = match self.kind { Kind::Col(i) => k.cols.get(i).map(|c| (c.key.clone(), c.label.clone(), c.cards.len(), c.other)), _ => None };
        let find = |id: &str| rows.iter().position(|r| r.spot().is_some_and(|s| s.card.id == id));
        // A card shown from elsewhere (Cru's show_in_crundi): brought into
        // sight once, as the web's scrollIntoView({block:'center'}) does
        // (webapp-html.js:19142-19147): its row, and its column on the board.
        let shown = k.flash.as_ref().filter(|f| f.1 != self.revealed).and_then(|f| find(&f.0).map(|ix| (f.1, ix)));
        // A line opened to type on, or a card with one: in sight.
        let typing = |rs: &[LRow]| rs.iter().position(|r| matches!(r, LRow::Card(s) if s.card.adding) || matches!(r, LRow::Foot { adding: true, .. }));
        let opened = typing(&rows).filter(|_| typing(&self.rows).is_none());
        let keys = |r: &LRow| match r {
            LRow::Card(s) | LRow::Li(s) => Some(focus_of(&self.focus, &s.card.id, cx)),
            LRow::Foot { adding: true, .. } => k.task_input.as_ref().map(|i| i.focus_handle(cx)),
            _ => None,
        };
        let changed = splice_diff(&self.list, &self.rows, &rows, keys) | (col != self.col) | (k.all_live != self.all_live) | shown.is_some();
        if !changed { return false; }
        if let Some(ix) = opened { self.bring = Some(Bring { ix, middle: false, tries: 0 }); }
        if let Some((n, ix)) = shown { self.revealed = n; self.bring = Some(Bring { ix, middle: true, tries: 0 }); }
        if opened.is_some() || shown.is_some() { self.column_into_view(); }
        let gone = |c: &Cache| c.borrow_mut().retain(|id, _| find(id).is_some());
        gone(&self.cards);
        gone(&self.live);
        self.all_live = k.all_live;
        self.col = col;
        self.rows = Rc::new(rows);
        true
    }

    /// The board scrolled sideways so this column is in it.
    fn column_into_view(&self) {
        let Kind::Col(i) = self.kind else { return };
        let (vw, max) = (self.hscroll.bounds().size.width, self.hscroll.max_offset().x);
        if vw <= px(0.) { return; }
        let (col_w, off) = (self.card_w, -self.hscroll.offset().x);
        let x = T::S_3 + (col_w + T::S_2) * i as f32;
        if x < off || x + col_w > off + vw {
            let to = (x - (vw - col_w) / 2.).clamp(px(0.), max.max(px(0.)));
            self.hscroll.set_offset(point(-to, px(0.)));
        }
    }

    pub(super) fn set_card_w(&mut self, w: Pixels, cx: &mut Context<Self>) {
        if w != self.card_w { self.card_w = w; self.list.remeasure(); cx.notify(); }
    }
}

impl Render for Lane {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let col = matches!(self.kind, Kind::Col(_));
        rendered(match self.kind { Kind::Col(_) => "kanban-col", Kind::Stack => "kanban-stack", Kind::List => "kanban-list" });
        if col && self.col.is_none() { return div().into_any_element(); }
        // Taken by the keys: the card in sight, its column too.
        let keyed = if window.last_input_was_keyboard() {
            let f = self.focus.borrow();
            self.rows.iter().position(|r| r.spot().and_then(|s| f.get(&s.card.id)).is_some_and(|h| h.contains_focused(window, cx)))
        } else { None };
        if keyed != self.keyed { self.keyed = keyed; if let Some(ix) = keyed { self.bring = Some(Bring { ix, middle: false, tries: 0 }); self.column_into_view(); } }
        if let Some(b) = self.bring {
            let done = if b.middle { if col { centre_item(&self.list, b.ix) } else { centre_step(&self.list, b.ix) } } else { self.list.scroll_to_reveal_item(b.ix); self.list.bounds_for_item(b.ix).is_some() };
            if done || b.tries >= if b.middle { 16 } else { 4 } { self.bring = None; } else { self.bring = Some(Bring { tries: b.tries + 1, ..b }); cx.on_next_frame(window, |_, _, cx| cx.notify()); }
        }
        let k = self.here.st.read(cx);
        let inp = Inputs { here: self.here.clone(), task: k.task_input.clone(), todo: k.todo_input.clone(), cards: self.cards.clone(), live: self.live.clone(), lit: self.lit.clone(), view: cx.entity_id(),
            guest: crundi_shell::stores(cx).projects.read(cx).collaborator(), focus: self.focus.clone() };
        // Its boxes are taken again as it paints.
        {
            let mut b = self.here.boxes.borrow_mut();
            match &self.col {
                Some((key, ..)) if col => {
                    b.cols_wide = true;
                    b.cards.retain(|x| x.0 != *key);
                    b.cols.retain(|x| x.0 != *key);
                    let rows = &self.rows;
                    b.controls.retain(|x| !rows.iter().any(|r| r.spot().is_some_and(|s| s.card.id == x.0)));
                }
                _ => { b.cols_wide = false; b.cards.clear(); b.cols.clear(); b.controls.clear(); }
            }
        }
        // The card under the pointer (as this frame lays the list out) has the live controls.
        // (While it scrolls, no card is live: the pointer's next move makes
        // the one under it live; a click before that is the card at rest's.)
        let top = self.list.logical_scroll_top();
        if self.last_top != Some(top) {
            // A scroll lets go of the live card, and closes the attachments (the web's scroll capture).
            if self.last_top.is_some() { self.hot = None; if self.here.st.read(cx).clip.is_some() { let st = self.here.st.clone(); cx.defer(move |cx| super::clip_close(&st, cx)); } }
            self.last_top = Some(top);
        }
        if self.here.boxes.borrow().pressing { self.hot = None; }
        if self.hot.is_none() { *self.lit.borrow_mut() = None; }
        // (Where the whole panel scrolls, its bar stands beside the rows, inside
        // the panel's 12: the web's scrollbar gutter.)
        let gutter = if !col && self.max > px(0.5) { BAR_ROOM } else { px(0.) };
        let (hot, all, kind, card_w, rows) = (self.hot, self.all_live, self.kind, self.card_w - gutter, self.rows.clone());
        let body = list(self.list.clone(), move |ix, window, cx| rows.get(ix).map(|r| row_el(r, kind, card_w, &inp, all || hot == Some(ix), window, cx)).unwrap_or_else(|| div().into_any_element())).size_full();
        let ls = self.list.clone();
        let (vh, off) = (ls.viewport_bounds().size.height, -ls.scroll_px_offset_for_scrollbar().y);
        let me = cx.entity().downgrade();
        let bar = w::scrollbar("kanban-bar", true, vh.into(), (vh + self.max).into(), off.into(), px(0.), window, cx, {
            let (ls, me) = (ls.clone(), me.clone());
            move |to, _, cx| { ls.set_offset_from_scrollbar(point(px(0.), px(-to))); let _ = me.update(cx, |_, cx| cx.notify()); }
        });
        // After the list has laid out: how far it scrolls, and for a column
        // the height it needs (the web's column shrinks to its cards) and its
        // box (a drop target).
        let (key, boxes) = (self.col.as_ref().map(|c| c.0.clone()), self.here.boxes.clone());
        let report = canvas(move |b, _, cx| {
            if let Some(key) = key { boxes.borrow_mut().cols.push((key, b4(b))); }
            let vp = ls.viewport_bounds();
            let m = ls.max_offset_for_scrollbar().y.max(px(0.));
            let n = ls.item_count();
            let content = if m > px(0.5) { vp.size.height + m } else if n > 0 { ls.bounds_for_item(n - 1).map(|r| r.bottom() - vp.top()).unwrap_or(vp.size.height) } else { px(0.) };
            let needed = (b.size.height - vp.size.height + content).ceil();
            let Some(me) = me.upgrade() else { return };
            let v = me.read(cx);
            if (col && (v.needed - needed).abs() > px(0.5)) || (v.max - m).abs() > px(0.5) { cx.defer(move |cx| me.update(cx, |v, cx| { v.needed = needed; v.max = m; cx.notify(); })); }
        }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        // A card held near the top or bottom scrolls it (the web's wbAutoScroll).
        let body = w::edge_scroll::<w::RefDrag>(div().id("kanban-rows"), w::Scroller::List(self.list.clone()), false, true, cx.entity_id())
            .relative().w_full().flex_1().min_h_0().child(div().size_full().pr(gutter).child(w::layer(body)))
            .child(div().absolute().top_0().bottom_0().right(if col { px(0.) } else { T::S_3 }).w(BAR_ROOM).children(bar));
        div().id("kanban-lane").relative().size_full().flex().flex_col().min_h_0()
            // The pointer onto another card: that card gets the live controls.
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| {
                // (Not while a press on a card at rest is held: that card's click is its own.)
                if this.here.boxes.borrow().pressing { return; }
                let h = hot_at(&this.list, this.rows.len(), e.position); if h != this.hot { this.hot = h; *this.lit.borrow_mut() = None; cx.notify(); }
            }))
            .on_hover(cx.listener(|this, on: &bool, _, cx| if !*on && this.hot.is_some() { this.hot = None; cx.notify(); }))
            .when_some(self.col.as_ref(), |d, (_, label, n, other)| d.child(div().w_full().flex_none().px(T::S_1).h(T::H_CTL + T::S_1).child(head(label, *n, *other, None, true))))
            .child(body)
            .child(report)
            .into_any_element()
    }
}
