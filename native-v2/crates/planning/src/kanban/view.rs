//! Kanban's screen (the web's #kanban-panel; native-gpui's kanban_view.rs):
//! the toolbar (+ Add task; Board, Trash (n), History, Media), the board's
//! columns and their cards, the Trash and History views, and the layers over
//! it (the dragged card's clone, a card's attachments strip).
//!
//! How it is built (ARCHITECTURE.md rules 3 and 4): a host (the tab, or a
//! workbench pane) has its own views, side by side, each a cached leaf:
//! - `Msg`: the muted line (no project, loading, error); always placed (a
//!   zero box while the board shows), so its notify re-lays the host out
//!   when the board's shape changes (its state, view, columns, width);
//! - `Toolbar`;
//! - one `ColumnView` per column: its head and a virtualised list of its
//!   cards, cached at the height it needs (the web's column shrinks to its
//!   cards, up to the board's height); a change splices only the cards
//!   that changed, a scroll draws only the cards on screen;
//! - `StackView`: the narrow board (the web's @container 700px): every
//!   column's head, cards and foot as rows of one virtualised list;
//! - `TrashView`, `HistView`: their lists;
//! - `Overlay`: the dragged card's clone and the attachments strip, redrawn
//!   on a pointer move without touching the columns.

use super::{bar::Toolbar, board::Box4, cols::{ColumnView, StackView}, over::Overlay, pages::{HistView, TrashView}, KStore};
use crundi_core::driver::rendered;
use crundi_shell::Stores;
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use std::{cell::{Cell, RefCell}, rc::Rc};

pub(super) fn b4(b: Bounds<Pixels>) -> Box4 {
    Box4 { x: f32::from(b.origin.x), y: f32::from(b.origin.y), w: f32::from(b.size.width), h: f32::from(b.size.height) }
}

/// The board's geometry at a width: toolbar folded, columns stacked, a
/// column's and a card's width.
#[derive(Clone, Copy, PartialEq, Default)]
pub(crate) struct Geom { pub fold: bool, pub stacked: bool, pub col_w: Pixels, pub card_w: Pixels, pub width: Pixels }

fn geom(width: Pixels, ncols: usize) -> Geom {
    let n = ncols.max(1) as f32;
    let pad = f32::from(T::SP_12);
    let stacked = width < T::KANBAN_STACK;
    let col_w = px(((f32::from(width) - 2. * pad - (n - 1.) * pad) / n).clamp(f32::from(T::KANBAN_COL_MIN), f32::from(T::KANBAN_COL_MAX))).round();
    let card_w = if stacked { width - T::SP_12 * 2. - T::SP_8 * 2. } else { col_w - T::SP_8 * 2. };
    Geom { fold: width < T::KANBAN_FOLD, stacked, col_w, card_w, width }
}

// ─── The host ───

/// One place the board shows (the tab, or a pane): its views. Cheap to clone.
#[derive(Clone)]
pub struct Host {
    store: Entity<KStore>,
    msg: Entity<Msg>,
    toolbar: Entity<Toolbar>,
    cols: Rc<RefCell<Vec<Entity<ColumnView>>>>,
    stack: Entity<StackView>,
    trash: Entity<TrashView>,
    history: Entity<HistView>,
    overlay: Entity<Overlay>,
    width: Rc<Cell<f32>>,
    hscroll: ScrollHandle,
}

impl Host {
    pub fn new(_stores: &Stores, embedded: bool, _window: &mut Window, cx: &mut App) -> Self {
        let store = super::store(cx);
        let hscroll = ScrollHandle::new();
        // (The board's sideways edge scroll for its own drag, F225: kept by
        // the Msg view, which redraws the board's offset.)
        let msg = cx.new(|cx| { let mut m = Msg::new(store.clone(), cx); let hs = hscroll.clone(); m._edge = Some(super::own_edge(w::Scroller::Handle(hs.clone()), move || hs.bounds(), true, false, cx)); m });
        let toolbar = cx.new(|cx| Toolbar::new(store.clone(), cx));
        let stack = cx.new(|cx| StackView::new(store.clone(), cx));
        let trash = cx.new(|cx| TrashView::new(store.clone(), cx));
        let history = cx.new(|cx| HistView::new(store.clone(), cx));
        let overlay = cx.new(|cx| Overlay::new(store.clone(), embedded, cx));
        Host { store, msg, toolbar, cols: Rc::default(), stack, trash, history, overlay, width: Rc::new(Cell::new(0.)), hscroll }
    }

    /// The host's width changed (measured as it was laid out): each view
    /// takes its geometry, and notifies only if its own changed.
    fn width_changed(&self, cx: &mut App) {
        let n = self.msg.read(cx).shape.ncols;
        let g = geom(px(self.width.get()), n);
        self.msg.update(cx, |v, cx| v.set_geom(g, cx));
        self.toolbar.update(cx, |v, cx| v.set_fold(g.fold, cx));
        for c in self.cols.borrow().iter() { c.update(cx, |v, cx| v.set_geom(g, cx)); }
        self.stack.update(cx, |v, cx| v.set_geom(g, cx));
    }

    /// The host's body: layout only, placing the cached views (built in the
    /// tab's render, or in the Workbench's as the pane's body).
    pub fn body(&self, cx: &mut App) -> AnyElement {
        // What it lays out, from the Msg view's copy (set by its observer,
        // notified only when the shape changed): never the store itself, so a
        // store notify that changes no shape costs this layout view nothing (F57).
        let (state, view, n) = { let m = &self.msg.read(cx).shape; (m.state.clone(), m.view.clone(), m.ncols) };
        // One view per column (made the first time the board has it).
        let made = self.cols.borrow().len();
        if made < n {
            let g = geom(px(self.width.get()), n);
            for i in made..n {
                let st = self.store.clone();
                let hs = self.hscroll.clone();
                let v = cx.new(|cx| ColumnView::new(st, i, g, hs, cx));
                self.cols.borrow_mut().push(v);
            }
        }
        // The columns' and the stack's widths follow the column count too
        // (each notifies only if its own changed).
        let g = geom(px(self.width.get()), n);
        for c in self.cols.borrow().iter() { c.update(cx, |v, cx| v.set_geom(g, cx)); }
        self.stack.update(cx, |v, cx| v.set_geom(g, cx));
        let me = self.clone();
        let measure = canvas(move |b, _, cx| {
            let w = f32::from(b.size.width);
            if (me.width.get() - w).abs() > 0.5 { me.width.set(w); let me = me.clone(); cx.defer(move |cx| me.width_changed(cx)); }
        }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        let mut root = div().relative().size_full().flex().flex_col().min_h_0().bg(T::bg()).child(measure);
        if state != "ok" || self.width.get() <= 0. {
            root = root.child(self.msg.clone().cached(StyleRefinement::default().size_full()));
        } else {
            // (Placed at no size: its notify is the host's re-layout.)
            root = root.child(self.msg.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_0()));
            let th = self.toolbar.read(cx).height;
            root = root.child(self.toolbar.clone().cached(StyleRefinement::default().w_full().h(th).flex_none()));
            let fill = StyleRefinement::default().w_full().flex_1().min_h_0();
            root = root.child(match view.as_str() {
                "trash" => self.trash.clone().cached(fill).into_any_element(),
                "history" => self.history.clone().cached(fill).into_any_element(),
                _ if g.stacked => self.stack.clone().cached(fill).into_any_element(),
                _ => {
                    let cols = self.cols.borrow();
                    // A card held near the board's left or right edge scrolls
                    // it sideways (the web's wbScrollTick). The board has no
                    // view of its own: the Msg view's notify is the host's
                    // re-layout, which draws the new offset (F135).
                    let edge = w::edge_scroll::<w::RefDrag>(div().id("kanban-board"), w::Scroller::Handle(self.hscroll.clone()), true, false, self.msg.entity_id());
                    edge.w_full().flex_1().min_h_0().overflow_x_scroll().track_scroll(&self.hscroll)
                        .p(T::SP_12).flex().items_start().gap(T::SP_12)
                        .children(cols.iter().take(n).map(|c| {
                            let h = c.read(cx).needed;
                            c.clone().cached(StyleRefinement::default().w(g.col_w).h(h).max_h_full().min_h_0().flex_none())
                        }))
                        .into_any_element()
                }
            });
        }
        root.child(self.overlay.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full())).into_any_element()
    }
}

/// The Kanban tab's view: layout only (its body's views are the leaves).
pub struct Tab { host: Host }
impl Tab { pub fn new(host: Host, _: &mut Context<Self>) -> Self { Tab { host } } }
impl Render for Tab {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div().id("kanban-tab").size_full().child(self.host.body(cx))
    }
}

// ─── The muted line, and the host's re-layout ───

/// What the host's layout depends on.
#[derive(Clone, PartialEq, Default)]
struct Shape { state: String, error: String, view: String, ncols: usize, geom: Geom }

pub struct Msg { store: Entity<KStore>, width: Pixels, shape: Shape, _sub: Subscription, _edge: Option<Subscription> }

impl Msg {
    fn new(store: Entity<KStore>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |this: &mut Self, _, cx| this.sync(cx));
        let mut m = Msg { store, width: px(0.), shape: Shape::default(), _sub: sub, _edge: None };
        m.shape = m.read(cx);
        m
    }
    fn read(&self, cx: &App) -> Shape {
        let k = self.store.read(cx);
        Shape { state: k.state.clone(), error: k.error.clone(), view: k.view.clone(), ncols: k.cols.len(), geom: geom(self.width, k.cols.len()) }
    }
    fn sync(&mut self, cx: &mut Context<Self>) { let s = self.read(cx); if s != self.shape { self.shape = s; cx.notify(); } }
    fn set_geom(&mut self, g: Geom, cx: &mut Context<Self>) { self.width = g.width; self.sync(cx); }
}

/// The muted centred line (.kanban-empty).
pub(super) fn muted(text: impl Into<SharedString>) -> Div {
    div().w_full().p(T::SP_24).flex().justify_center().text_size(T::TEXT_13).text_color(T::text_muted()).child(text.into())
}

impl Render for Msg {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-msg");
        match self.shape.state.as_str() {
            "none" => muted("Select a project to use its Kanban board.").into_any_element(),
            "error" => muted(self.shape.error.clone()).into_any_element(),
            // Loading: nothing yet (the web's renderKanban waits for the board).
            _ => div().into_any_element(),
        }
    }
}

