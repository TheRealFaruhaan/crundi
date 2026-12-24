//! The board's columns: one view per column side by side (`ColumnView`), or
//! every column's head, cards and foot as rows of one list in a narrow host
//! (`StackView`).

use super::{act, board::{Card, Col}, live::card_el, view::{b4, Geom}, Drag, KStore};
use crundi_core::driver::rendered;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::RefCell, rc::Rc};

/// Splice a list for what changed between two item vectors (the common
/// head and tail kept, measured as they were).
pub(super) fn splice_diff<I: PartialEq>(list: &ListState, old: &[I], new: &[I]) -> bool {
    let pre = old.iter().zip(new.iter()).take_while(|(a, b)| a == b).count();
    if pre == old.len() && pre == new.len() { return false; }
    let max_suf = old.len().min(new.len()) - pre;
    let suf = old.iter().rev().zip(new.iter().rev()).take(max_suf).take_while(|(a, b)| a == b).count();
    list.splice(pre..old.len() - suf, new.len() - pre - suf);
    true
}


// ─── A card ───

/// One row of a column's list: a card (with the drop line before it), or
/// the column's foot ("+ Add task", the blank card; the end's drop line).
#[derive(Clone, PartialEq)]
pub(crate) enum Item {
    Card { status: String, card: Rc<Card>, dragged: bool, clip: bool, line: bool, flash: u64 },
    Foot { status: String, adding: bool, line: bool, other: bool },
}

/// A column's items, from its cards and the drag.
pub(super) fn items_of(c: &Col, drag: &Drag, clip: Option<&str>, flash: Option<(&str, u64)>) -> Vec<Item> {
    let dragging = drag.drag.as_ref();
    let here = dragging.is_some() && !c.other && drag.target.as_ref().is_some_and(|t| t.0 == c.status);
    let before = if here { drag.target.as_ref().map(|t| t.2.clone()).unwrap_or_default() } else { String::new() };
    let mut v: Vec<Item> = c.cards.iter().map(|cd| Item::Card {
        status: c.status.clone(), card: Rc::new(cd.clone()),
        dragged: dragging.is_some_and(|d| d.id == cd.id), clip: clip == Some(cd.id.as_str()), line: here && before == cd.id,
        flash: flash.filter(|f| f.0 == cd.id).map(|f| f.1).unwrap_or(0),
    }).collect();
    v.push(Item::Foot { status: c.status.clone(), adding: c.adding, line: here && before.is_empty(), other: c.other });
    v
}

/// The inputs the items draw (the blank card's, the new subtask's).
#[derive(Clone)]
pub(super) struct Inputs { pub task: Option<Entity<w::InputState>>, pub todo: Option<Entity<w::InputState>>, pub boxes: Rc<RefCell<super::Boxes>>, pub cards: super::card_el::Cache }

pub(super) fn drop_line() -> Div { div().flex_none().h(T::SP_2).rounded(T::R_PILL).bg(T::accent()) }

/// An item's elements (its top gap is the column body's gap or padding).
pub(super) fn item_el(it: &Item, card_w: Pixels, inp: &Inputs, live: bool, cx: &App) -> AnyElement {
    match it {
        Item::Card { status, card, dragged, clip, line, flash } => div().w_full().flex().flex_col().gap(T::SP_8).px(T::SP_8).pt(T::SP_8)
            .when(*line, |d| d.child(drop_line()))
            // At rest: one element, laid out once (card_el.rs); the card under
            // the pointer, or in use, the live controls.
            .map(|d| if *flash > 0 {
                // Shown from elsewhere (Cru's show_in_crundi): .jump-flash, an
                // accent ring and glow that hold, then fade (2.2 s).
                let el = if live || card.menu_open || card.adding { card_el(card, status, *dragged, *clip, card_w, inp, true, cx).into_any_element() } else {
                    super::card_el::CardEl { key: super::card_el::Key { card: (**card).clone(), dragged: *dragged, clip: *clip, width: px(0.) }, cache: inp.cards.clone(), status: status.clone(), boxes: inp.boxes.clone() }.into_any_element()
                };
                d.child(div().rounded(T::R_CARD).child(el).with_animation(("kanban-flash", *flash as usize), Animation::new(std::time::Duration::from_millis(2200)).with_max_fps(T::ANIM_FPS), |d, t| {
                    let a = if t < 0.6 { 1. } else { 1. - (t - 0.6) / 0.4 };
                    d.shadow(vec![BoxShadow::new(px(0.), px(0.), T::accent().opacity(a)).spread_radius(px(3.)), BoxShadow::new(px(0.), px(0.), T::accent_dim().opacity(a)).blur_radius(px(18.)).spread_radius(px(4.))])
                }))
            } else if live || card.menu_open || card.adding { d.child(card_el(card, status, *dragged, *clip, card_w, inp, true, cx)) } else {
                d.child(super::card_el::CardEl { key: super::card_el::Key { card: (**card).clone(), dragged: *dragged, clip: *clip, width: px(0.) }, cache: inp.cards.clone(), status: status.clone(), boxes: inp.boxes.clone() })
            })
            .into_any_element(),
        Item::Foot { status, adding, line, other } => div().w_full().flex().flex_col().gap(T::SP_8).px(T::SP_8).pt(T::SP_8).pb(T::SP_8)
            .when(*line, |d| d.child(drop_line()))
            .when(!*other, |d| d.child(add_task(status, *adding, inp)))
            .when(*other && !*line, |d| d.pt_0())
            .into_any_element(),
    }
}

/// The end of a column: "+ Add task", or the blank card it opens.
pub(super) fn add_task(status: &str, adding: bool, inp: &Inputs) -> AnyElement {
    let s = status.to_string();
    if !adding {
        return w::dashed_button(SharedString::from(format!("kanban-add-{status}")), "+ Add task")
            .on_click(move |_, window, cx| act("add-task-inline", "", &s, window, cx)).into_any_element();
    }
    let Some(i) = inp.task.clone() else { return div().into_any_element() };
    div().p(T::SP_12).rounded(T::R_CARD).border_1().border_color(T::accent_edge()).bg(T::bg_card())
        .capture_key_down(|e, window, cx| if e.keystroke.key == "escape" { super::cancel_line(false, window, cx); })
        .child(w::input(&i)).into_any_element()
}

/// A column's head (.kanban-col-head): its label and count.
pub(super) fn col_head(c: &Col) -> Div {
    div().flex().flex_none().items_center().gap(T::SP_8).px(T::SP_12).pt(T::SP_10).pb(T::SP_8)
        .child(div().flex_1().text_size(T::TEXT_13).font_weight(T::W_SEMIBOLD).text_color(if c.other { T::yellow() } else { T::text() }).child(c.label.clone()))
        .child(w::count_pill(c.cards.len().to_string()))
}

/// A column's edge: the Other column's yellow (a column under a drag is not
/// marked: the web shows the drop line alone).
pub(super) fn edge(_drop_here: bool, other: bool) -> Hsla { if other { T::yellow() } else { T::border() } }

pub(super) fn inputs(store: &Entity<KStore>, cards: &super::card_el::Cache, cx: &App) -> Inputs {
    let k = store.read(cx);
    Inputs { task: k.task_input.clone(), todo: k.todo_input.clone(), boxes: k.boxes.clone(), cards: cards.clone() }
}

// ─── A column (the wide board) ───

pub struct ColumnView {
    store: Entity<KStore>,
    idx: usize,
    col: Option<Rc<Col>>,
    items: Rc<Vec<Item>>,
    list: ListState,
    geom: Geom,
    drop_here: bool,
    /// The item under the pointer (its card has the live controls).
    hot: Option<usize>,
    /// The scroll as last drawn (a scroll lets go of the live card).
    last_top: Option<ListOffset>,
    all_live: bool,
    /// Its cards at rest, laid out (card_el.rs).
    cards: super::card_el::Cache,
    /// The height it needs (head and cards; the board caps it), as last laid out.
    pub needed: Pixels,
    /// The board's sideways scroll (a card shown from elsewhere brings its column in).
    hscroll: ScrollHandle,
    /// The last flash this view brought into sight (F173: once per show, so
    /// nothing else, a held card at the board's edge say, is pulled back).
    revealed: u64,
    /// A shown card's item still to centre (its height not known yet).
    centre: Option<(usize, u8)>,
    _subs: Vec<Subscription>,
}

impl ColumnView {
    pub(super) fn new(store: Entity<KStore>, idx: usize, geom: Geom, hscroll: ScrollHandle, cx: &mut Context<Self>) -> Self {
        let drag = store.read(cx).drag.clone();
        let subs = vec![
            cx.observe(&store, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() }),
            cx.observe(&drag, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() }),
        ];
        let list = ListState::new(0, ListAlignment::Top, T::SP_48 * 4.).measure_all();
        let mut subs = subs;
        { let l = list.clone(); subs.push(super::own_edge(w::Scroller::List(l.clone()), move || l.viewport_bounds(), false, true, cx)); }
        let mut v = ColumnView { store, idx, col: None, items: Rc::new(vec![]), list, geom, drop_here: false, hot: None, last_top: None, all_live: false, cards: Rc::default(), needed: px(4000.), hscroll, revealed: 0, centre: None, _subs: subs };
        v.sync(cx);
        v
    }

    /// Take the store's column and the drag; splice what changed.
    pub(super) fn sync(&mut self, cx: &App) -> bool {
        let k = self.store.read(cx);
        let d = k.drag.read(cx);
        let col = k.cols.get(self.idx).cloned();
        let Some(c) = col.as_ref() else { let had = self.col.take().is_some(); return had };
        let items = items_of(c, d, k.clip.as_ref().map(|c| c.task.as_str()), k.flash.as_ref().map(|f| (f.0.as_str(), f.1)));
        let drop_here = d.drag.is_some() && !c.other && d.target.as_ref().is_some_and(|t| t.0 == c.status);
        let head_changed = self.col.as_ref().is_none_or(|o| o.label != c.label || o.cards.len() != c.cards.len() || o.other != c.other || o.status != c.status);
        let spliced = splice_diff(&self.list, &self.items, &items);
        let changed = spliced || head_changed || drop_here != self.drop_here || k.all_live != self.all_live;
        // A card shown from elsewhere (Cru's show_in_crundi): brought into
        // sight once, as the web's scrollIntoView({block:'center'}) does
        // (webapp-html.js:19142-19147): its row in the column, its column on the board.
        let shown = k.flash.as_ref().filter(|f| f.1 != self.revealed).and_then(|f| items.iter().position(|it| matches!(it, Item::Card { card, .. } if card.id == f.0)).map(|ix| (f.1, ix)));
        if let Some((n, ix)) = shown {
            self.revealed = n;
            self.centre = (!centre_item(&self.list, ix)).then_some((ix, 0));
            let vb = self.hscroll.bounds();
            let (vw, max) = (vb.size.width, self.hscroll.max_offset().x);
            if vw > px(0.) {
                let x = T::SP_12 + (self.geom.col_w + T::SP_12) * self.idx as f32;
                let off = -self.hscroll.offset().x;
                if x < off || x + self.geom.col_w > off + vw {
                    let to = (x - (vw - self.geom.col_w) / 2.).clamp(px(0.), max.max(px(0.)));
                    self.hscroll.set_offset(point(-to, px(0.)));
                }
            }
        }
        let changed = changed || shown.is_some();
        self.all_live = k.all_live;
        self.col = col;
        self.items = Rc::new(items);
        self.drop_here = drop_here;
        changed
    }

    pub(super) fn set_geom(&mut self, g: Geom, cx: &mut Context<Self>) {
        if g.card_w != self.geom.card_w { self.list.remeasure(); cx.notify(); }
        self.geom = g;
    }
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

/// Centre a shown card a view couldn't centre when it synced (its row not
/// measured or laid out yet): at this render, or after the next frames (a
/// few tries; the card stays at the top if it never can be).
pub(super) fn centre_later<V: 'static>(list: &ListState, pending: &mut Option<(usize, u8)>, window: &mut Window, cx: &mut Context<V>) {
    let Some((ix, tries)) = *pending else { return };
    if centre_item(list, ix) || tries >= 4 { *pending = None; }
    else { *pending = Some((ix, tries + 1)); cx.on_next_frame(window, |_, _, cx| cx.notify()); }
}

/// The list item under the pointer, at the list's current scroll.
pub(super) fn hot_at(list: &ListState, n: usize, at: Point<Pixels>) -> Option<usize> {
    if !list.viewport_bounds().contains(&at) { return None; }
    (0..n).find(|&i| list.bounds_for_item(i).is_some_and(|b| b.contains(&at)))
}

impl Render for ColumnView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-col");
        let Some(c) = self.col.clone() else { return div().into_any_element() };
        centre_later(&self.list, &mut self.centre, window, cx);
        let inp = inputs(&self.store, &self.cards, cx);
        // This column's boxes are taken again as it paints.
        { let mut b = inp.boxes.borrow_mut(); b.cards.retain(|x| x.0 != c.status || c.other); b.cols.retain(|x| x.0 != c.status || c.other); let ids: Vec<&String> = c.cards.iter().map(|x| &x.id).collect(); b.controls.retain(|x| !ids.contains(&&x.0)); }
        let (items, card_w, inp2) = (self.items.clone(), self.geom.card_w, inp.clone());
        // The card under the pointer (as this frame lays the list out) has the live controls.
        // (While it scrolls, no card is live: the pointer's next move makes
        // the one under it live; a click before that is the card at rest's.)
        let top = self.list.logical_scroll_top();
        if self.last_top != Some(top) {
            // A scroll lets go of the live card, and closes the attachments strip (the web's scroll capture).
            if self.last_top.is_some() { self.hot = None; if self.store.read(cx).clip.is_some() { cx.defer(super::clip_close); } }
            self.last_top = Some(top);
        }
        if self.store.read(cx).boxes.borrow().pressing { self.hot = None; }
        let _ = window;
        let (hot, all) = (self.hot, self.store.read(cx).all_live);
        // A card held near the column's top or bottom scrolls it (the web's wbAutoScroll).
        let body = w::edge_scroll::<w::RefDrag>(div().id("kanban-col-body"), w::Scroller::List(self.list.clone()), false, true, cx.entity_id()).w_full().flex_1().min_h_0().child(w::layer(list(self.list.clone(), move |ix, _, cx| items.get(ix).map(|it| item_el(it, card_w, &inp2, all || hot == Some(ix), cx)).unwrap_or_else(|| div().into_any_element()))
            .size_full().into_any_element()));
        let (ls, me, status, other, boxes) = (self.list.clone(), cx.entity().downgrade(), c.status.clone(), c.other, inp.boxes.clone());
        // After the list has laid out: the column's box (a drop target), and
        // the height it needs (the web's column shrinks to its cards).
        let report = canvas(move |b, _, cx| {
            if !other { boxes.borrow_mut().cols.push((status.clone(), b4(b))); }
            let vp = ls.viewport_bounds();
            let m = ls.max_offset_for_scrollbar().y;
            let n = ls.item_count();
            let content = if m > px(0.5) { vp.size.height + m } else if n > 0 { ls.bounds_for_item(n - 1).map(|r| r.bottom() - vp.top()).unwrap_or(vp.size.height) } else { px(0.) };
            let needed = (b.size.height - vp.size.height + content).ceil();
            if let Some(me) = me.upgrade() {
                if (me.read(cx).needed - needed).abs() > px(0.5) { cx.defer(move |cx| me.update(cx, |v, cx| { v.needed = needed; cx.notify(); })); }
            }
        }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        div().id(("kanban-col", self.idx)).relative().size_full().flex().flex_col().min_h_0()
            // The pointer onto another card: that card gets the live controls.
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| {
                // (Not while a press on a card at rest is held: that card's click is its own.)
                if this.store.read(cx).boxes.borrow().pressing { return; }
                let h = hot_at(&this.list, this.items.len(), e.position); if h != this.hot { this.hot = h; cx.notify(); }
            }))
            .on_hover(cx.listener(|this, on: &bool, _, cx| if !*on && this.hot.is_some() { this.hot = None; cx.notify(); }))
            .rounded(T::R_CARD).border_1().bg(T::bg_secondary()).border_color(edge(self.drop_here, c.other))
            .child(col_head(&c))
            .child(w::rule())
            .child(body)
            .child(report)
            .into_any_element()
    }
}

// ─── The stacked board (a narrow host) ───

/// A row of the stacked board: a column's head, one of its items, the gaps.
#[derive(Clone, PartialEq)]
pub(super) enum SRow { Gap(Pixels), Head { col: Rc<Col>, drop: bool }, It { item: Item, drop: bool, other: bool, last: bool } }

pub struct StackView { store: Entity<KStore>, rows: Rc<Vec<SRow>>, list: ListState, geom: Geom, hot: Option<usize>, last_top: Option<ListOffset>, all_live: bool, cards: super::card_el::Cache, revealed: u64, centre: Option<(usize, u8)>, _subs: Vec<Subscription> }

impl StackView {
    pub(super) fn new(store: Entity<KStore>, cx: &mut Context<Self>) -> Self {
        let drag = store.read(cx).drag.clone();
        let subs = vec![
            cx.observe(&store, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() }),
            cx.observe(&drag, |this: &mut Self, _, cx| if this.sync(cx) { cx.notify() }),
        ];
        let list = ListState::new(0, ListAlignment::Top, T::SP_48 * 4.);
        let mut subs = subs;
        { let l = list.clone(); subs.push(super::own_edge(w::Scroller::List(l.clone()), move || l.viewport_bounds(), false, true, cx)); }
        let mut v = StackView { store, rows: Rc::new(vec![]), list, geom: Geom::default(), hot: None, last_top: None, all_live: false, cards: Rc::default(), revealed: 0, centre: None, _subs: subs };
        v.sync(cx);
        v
    }

    pub(super) fn sync(&mut self, cx: &App) -> bool {
        let k = self.store.read(cx);
        let d = k.drag.read(cx);
        let clip = k.clip.as_ref().map(|c| c.task.as_str());
        let mut rows = vec![SRow::Gap(T::SP_12)];
        for (i, c) in k.cols.iter().enumerate() {
            if i > 0 { rows.push(SRow::Gap(T::SP_10)); }
            let drop = d.drag.is_some() && !c.other && d.target.as_ref().is_some_and(|t| t.0 == c.status);
            rows.push(SRow::Head { col: c.clone(), drop });
            let items = items_of(c, d, clip, k.flash.as_ref().map(|f| (f.0.as_str(), f.1)));
            let n = items.len();
            for (j, it) in items.into_iter().enumerate() { rows.push(SRow::It { item: it, drop, other: c.other, last: j + 1 == n }); }
        }
        rows.push(SRow::Gap(T::SP_12));
        let changed = splice_diff(&self.list, &self.rows, &rows) || k.all_live != self.all_live;
        // A card shown from elsewhere: its row brought into sight once (F173).
        let shown = k.flash.as_ref().filter(|f| f.1 != self.revealed).and_then(|f| rows.iter().position(|r| matches!(r, SRow::It { item: Item::Card { card, .. }, .. } if card.id == f.0)).map(|ix| (f.1, ix)));
        if let Some((n, ix)) = shown { self.revealed = n; self.centre = (!centre_item(&self.list, ix)).then_some((ix, 0)); }
        let changed = changed || shown.is_some();
        self.all_live = k.all_live;
        self.rows = Rc::new(rows);
        changed
    }

    pub(super) fn set_geom(&mut self, g: Geom, cx: &mut Context<Self>) {
        if g.card_w != self.geom.card_w { self.list.remeasure(); cx.notify(); }
        self.geom = g;
    }
}

pub(super) fn srow_el(r: &SRow, card_w: Pixels, inp: &Inputs, live: bool, cx: &App) -> AnyElement {
    let status_of = |it: &Item| match it { Item::Card { status, .. } | Item::Foot { status, .. } => status.clone() };
    // A row of a column paints its part of the column's box, and reports
    // it as part of the column (the drop target).
    let colbox = |status: String, other: bool, boxes: Rc<RefCell<super::Boxes>>| canvas(move |b, _, _| if !other { boxes.borrow_mut().cols.push((status, b4(b))) }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
    match r {
        SRow::Gap(h) => div().w_full().h(*h).into_any_element(),
        SRow::Head { col, drop } => (div().relative().w_full().flex().flex_col().bg(T::bg_secondary()).border_t_1().border_x_1().border_color(edge(*drop, col.other))
            .rounded_t(T::R_CARD)
            .child(colbox(col.status.clone(), col.other, inp.boxes.clone()))
            .child(col_head(col)).child(w::rule())).into_any_element(),
        SRow::It { item, drop, other, last } => (div().relative().w_full().bg(T::bg_secondary()).border_x_1().border_color(edge(*drop, *other))
            .when(*last, |d| d.border_b_1().rounded_b(T::R_CARD))
            .child(colbox(status_of(item), *other, inp.boxes.clone()))
            .child(item_el(item, card_w, inp, live, cx))).into_any_element(),
    }
}

impl Render for StackView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-stack");
        centre_later(&self.list, &mut self.centre, window, cx);
        let inp = inputs(&self.store, &self.cards, cx);
        { let mut b = inp.boxes.borrow_mut(); b.cards.clear(); b.cols.clear(); b.controls.clear(); }
        let (rows, card_w) = (self.rows.clone(), self.geom.card_w);
        let top = self.list.logical_scroll_top();
        if self.last_top != Some(top) {
            // A scroll lets go of the live card, and closes the attachments strip (the web's scroll capture).
            if self.last_top.is_some() { self.hot = None; if self.store.read(cx).clip.is_some() { cx.defer(super::clip_close); } }
            self.last_top = Some(top);
        }
        if self.store.read(cx).boxes.borrow().pressing { self.hot = None; }
        let _ = window;
        let (hot, all) = (self.hot, self.store.read(cx).all_live);
        w::edge_scroll::<w::RefDrag>(div().id("kanban-stack"), w::Scroller::List(self.list.clone()), false, true, cx.entity_id()).size_full()
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| {
                if this.store.read(cx).boxes.borrow().pressing { return; }
                let h = hot_at(&this.list, this.rows.len(), e.position); if h != this.hot { this.hot = h; cx.notify(); }
            }))
            .on_hover(cx.listener(|this, on: &bool, _, cx| if !*on && this.hot.is_some() { this.hot = None; cx.notify(); }))
            // (The stack's sides, sp-12, are the list's padding.)
            .child(w::layer(list(self.list.clone(), move |ix, _, cx| rows.get(ix).map(|r| srow_el(r, card_w, &inp, all || hot == Some(ix), cx)).unwrap_or_else(|| div().into_any_element())).size_full().px(T::SP_12).into_any_element()))
    }
}

