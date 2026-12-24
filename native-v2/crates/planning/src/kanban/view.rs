//! Kanban's screen (the web's #kanban-panel): the toolbar, the board or the
//! List, the Trash and the History, and the layers over it (the dragged
//! card's clone, a card's attachments).
//!
//! How it is built (ARCHITECTURE.md rules 3 and 4): a host (the tab, or a
//! workbench pane) has its own views, side by side, each a cached leaf:
//! - `Msg`: the words alone (no project, loading, a failure with Retry);
//!   always placed (a zero box while the board shows), so its notify re-lays
//!   the host out when the board's shape changes (its state, view, columns,
//!   width);
//! - `Toolbar`;
//! - `Lane` (cols.rs): one per column, its head and a virtualised list of its
//!   cards, cached at the height it needs (the web's column shrinks to its
//!   cards, up to the board's height); or one for the stacked board, or one
//!   for the List;
//! - `TrashView`, `HistView`: their lists;
//! - `Overlay`: the dragged card's clone and the attachments, redrawn on a
//!   pointer move without touching the columns.

use super::{bar::Toolbar, board::Box4, cols::{Focus, Kind, Lane}, over::Overlay, pages::{HistView, TrashView}, sizes::*, Drag, Here, KStore};
use crundi_core::driver::rendered;
use crundi_shell::{keep::Kept, Stores};
use crundi_theme::T;
use crundi_widgets as w;
use gpui::*;
use std::{cell::{Cell, RefCell}, rc::Rc};

pub(super) fn b4(b: Bounds<Pixels>) -> Box4 {
    Box4 { x: f32::from(b.origin.x), y: f32::from(b.origin.y), w: f32::from(b.size.width), h: f32::from(b.size.height) }
}

/// The board's geometry at a width: the columns stacked or not, and how wide
/// one is; how wide a card is.
#[derive(Clone, Copy, PartialEq, Default)]
pub(crate) struct Geom { pub stacked: bool, pub col_w: Pixels, pub width: Pixels }

fn geom(width: Pixels, ncols: usize) -> Geom {
    let n = ncols.max(1) as f32;
    let room = width - T::S_3 * 2.;
    let col_w = ((room - T::S_2 * (n - 1.)) / n).clamp(COL_MIN, COL_MAX).round();
    Geom { stacked: width < STACK, col_w, width }
}

// ─── The host ───

/// One place the board shows (the tab, or a pane): its views. Cheap to clone.
#[derive(Clone)]
pub struct Host {
    here: Here,
    msg: Entity<Msg>,
    toolbar: Entity<Toolbar>,
    cols: Rc<RefCell<Vec<Entity<Lane>>>>,
    stack: Entity<Lane>,
    list: Entity<Lane>,
    trash: Entity<TrashView>,
    history: Entity<HistView>,
    overlay: Entity<Overlay>,
    focus: Focus,
    width: Rc<Cell<f32>>,
    hscroll: ScrollHandle,
    hbar: Entity<BoardBar>,
}

impl Host {
    /// A host of this board (its project's, for as long as it is there).
    pub(crate) fn new(_stores: &Stores, st: Entity<KStore>, cx: &mut App) -> Self {
        let here = Here { st, drag: cx.new(|_| Drag::default()), boxes: Rc::default() };
        let hscroll = ScrollHandle::new();
        let focus = Focus::default();
        // (The board's sideways edge scroll for its own drag, F225: kept by
        // the Msg view, which redraws the board's offset. The margins beside
        // the board count as its edges.)
        let msg = cx.new(|cx| { let mut m = Msg::new(here.st.clone(), cx); let hs = hscroll.clone(); m._edge = Some(super::own_edge(&here.drag, w::Scroller::Handle(hs.clone()), move || hs.bounds().dilate(T::S_2), true, false, cx)); m });
        let lane = |kind, cx: &mut App| cx.new(|cx| Lane::new(kind, &here, focus.clone(), px(0.), hscroll.clone(), cx));
        Host {
            msg,
            toolbar: cx.new(|cx| Toolbar::new(here.clone(), cx)),
            cols: Rc::default(),
            stack: lane(Kind::Stack, cx),
            list: lane(Kind::List, cx),
            trash: cx.new(|cx| TrashView::new(here.clone(), cx)),
            history: cx.new(|cx| HistView::new(here.clone(), cx)),
            overlay: cx.new(|cx| Overlay::new(here.clone(), cx)),
            hbar: cx.new(|_| BoardBar { scroll: hscroll.clone() }),
            focus, width: Rc::new(Cell::new(0.)), hscroll, here,
        }
    }

    /// Each view takes its geometry, and notifies only if its own changed.
    fn set_geom(&self, g: Geom, cx: &mut App) {
        for c in self.cols.borrow().iter() { c.update(cx, |v, cx| v.set_card_w(g.col_w, cx)); }
        self.stack.update(cx, |v, cx| v.set_card_w(g.width - T::S_3 * 2., cx));
    }

    /// The host's width changed (measured as it was laid out).
    fn width_changed(&self, cx: &mut App) {
        let g = geom(px(self.width.get()), self.msg.read(cx).shape.ncols);
        self.msg.update(cx, |v, cx| v.set_width(g.width, cx));
        self.toolbar.update(cx, |v, cx| v.set_width(g.width - T::S_3 * 2., cx));
        self.set_geom(g, cx);
    }

    /// The host's body: layout only, placing the cached views (built in the
    /// tab's render, or in the Workbench's as the pane's body).
    pub fn body(&self, cx: &mut App) -> AnyElement {
        // What it lays out, from the Msg view's copy (set by its observer,
        // notified only when the shape changed): never the store itself, so a
        // store notify that changes no shape costs this layout view nothing (F57).
        let (state, view, n) = { let m = &self.msg.read(cx).shape; (m.state.clone(), m.view.clone(), m.ncols) };
        // The board's last place on the screen is this one (the driver, Cru's spot).
        if self.here.st.read(cx).drag != self.here.drag { let h = self.here.clone(); cx.defer(move |cx| h.st.update(cx, |k, _| { k.drag = h.drag.clone(); k.boxes = h.boxes.clone(); })); }
        let g = geom(px(self.width.get()), n);
        // One view per column (made the first time the board has it).
        while self.cols.borrow().len() < n {
            let i = self.cols.borrow().len();
            let v = cx.new(|cx| Lane::new(Kind::Col(i), &self.here, self.focus.clone(), g.col_w, self.hscroll.clone(), cx));
            self.cols.borrow_mut().push(v);
        }
        // (A column's width follows the column count too.)
        self.set_geom(g, cx);
        let me = self.clone();
        let measure = canvas(move |b, _, cx| {
            let w = f32::from(b.size.width);
            if (me.width.get() - w).abs() > 0.5 { me.width.set(w); let me = me.clone(); cx.defer(move |cx| me.width_changed(cx)); }
        }, |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        let root = div().relative().size_full().flex().flex_col().min_h_0().text_color(T::t1()).child(measure);
        if state != "ok" || self.width.get() <= 0. {
            return root.child(self.msg.clone().cached(StyleRefinement::default().size_full())).into_any_element();
        }
        // (Placed at no size: its notify is the host's re-layout.)
        let root = root.child(self.msg.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_0()))
            .child(self.toolbar.clone().cached(StyleRefinement::default().w_full().h(BAR_H + T::S_3 * 2.).flex_none()));
        let fill = StyleRefinement::default().w_full().flex_1().min_h_0();
        let root = root.child(match view.as_str() {
            "trash" => self.trash.clone().cached(fill).into_any_element(),
            "history" => self.history.clone().cached(fill).into_any_element(),
            "list" => self.list.clone().cached(fill).into_any_element(),
            _ if g.stacked => self.stack.clone().cached(fill).into_any_element(),
            _ => {
                let cols = self.cols.borrow();
                let over = (g.col_w + T::S_2) * n as f32 - T::S_2 > g.width - T::S_3 * 2. + px(0.5);
                // A card held near the board's left or right edge scrolls
                // it sideways (the web's wbScrollTick). The board has no
                // view of its own: the Msg view's notify is the host's
                // re-layout, which draws the new offset (F135).
                let edge = w::edge_scroll::<w::RefDrag>(div().id("kanban-edge"), w::Scroller::Handle(self.hscroll.clone()), true, false, self.msg.entity_id());
                // (Each column has the focus ring's room, 4, on both sides:
                // with it the columns stand 8 apart, and 12 from the edges,
                // which is where the board ends too.)
                let board = div().id("kanban-board").size_full().overflow_x_scroll().track_scroll(&self.hscroll).pb(if over { BAR_ROOM } else { px(0.) }).flex().items_start()
                    .children(cols.iter().take(n).map(|c| {
                        let h = c.read(cx).needed;
                        c.clone().cached(StyleRefinement::default().w(g.col_w + T::S_2).h(h).max_h_full().min_h_0().flex_none())
                    }));
                // (The margins beside it are its edges too.)
                edge.w_full().flex_1().min_h_0().px(T::S_3 - T::S_1).pb(T::S_3 - T::S_1)
                    .child(div().relative().size_full().child(board).child(self.hbar.clone())).into_any_element()
            }
        });
        root.child(self.overlay.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full())).into_any_element()
    }
}

/// The board's own scrollbar, along its foot (never cached: it is drawn with
/// the board, from the board's scroll).
struct BoardBar { scroll: ScrollHandle }
impl Render for BoardBar {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let (h, view) = (self.scroll.clone(), cx.entity_id());
        let (w_, max, at) = (h.bounds().size.width, h.max_offset().x, -h.offset().x);
        div().absolute().left(T::S_1).right(T::S_1).bottom_0().h(BAR_ROOM).children(w::scrollbar("kanban-hbar", false, (w_ - T::S_1 * 2.).into(), (w_ - T::S_1 * 2. + max).into(), at.into(), px(0.), window, cx, move |to, _, cx| {
            h.set_offset(point(-px(to).clamp(px(0.), h.max_offset().x), px(0.)));
            cx.notify(view);
        }))
    }
}

/// The Kanban tab's view: layout only (its body's views are the leaves). One
/// host a project, so a switch back is where it was left.
pub struct Tab { stores: Stores, hosts: Kept<Host>, host: Host }
impl Tab {
    pub(super) fn new(stores: Stores, hosts: Kept<Host>, st: Entity<KStore>, cx: &mut Context<Self>) -> Self {
        let host = Host::new(&stores, st.clone(), cx);
        hosts.put(&st.read(cx).project, host.clone());
        Tab { stores, hosts, host }
    }
    /// Another project's board.
    pub(super) fn show(&mut self, st: Entity<KStore>, cx: &mut Context<Self>) {
        if self.host.here.st == st { return; }
        let p = st.read(cx).project.clone();
        let host = match self.hosts.get(&p).filter(|h| h.here.st == st) { Some(h) => h, None => { let h = Host::new(&self.stores, st, cx); self.hosts.put(&p, h.clone()); h } };
        self.host = host;
        cx.notify();
    }
}
impl Render for Tab {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        div().id("kanban-tab").size_full().child(self.host.body(cx))
    }
}

// ─── The words alone, and the host's re-layout ───

/// What the host's layout depends on.
#[derive(Clone, PartialEq)]
struct Shape { state: String, error: w::LoadError, view: String, ncols: usize, geom: Geom }

pub struct Msg { store: Entity<KStore>, width: Pixels, shape: Shape, _sub: Subscription, _edge: Option<Subscription> }

impl Msg {
    fn new(store: Entity<KStore>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |this: &mut Self, _, cx| this.sync(cx));
        let shape = Self::read(&store, px(0.), cx);
        Msg { store, width: px(0.), shape, _sub: sub, _edge: None }
    }
    fn read(store: &Entity<KStore>, width: Pixels, cx: &App) -> Shape {
        let k = store.read(cx);
        Shape { state: k.state.clone(), error: k.error.clone(), view: k.shows().to_string(), ncols: k.cols.len(), geom: geom(width, k.cols.len()) }
    }
    fn sync(&mut self, cx: &mut Context<Self>) { let s = Self::read(&self.store, self.width, cx); if s != self.shape { self.shape = s; cx.notify(); } }
    fn set_width(&mut self, w: Pixels, cx: &mut Context<Self>) { self.width = w; self.sync(cx); }
}

impl Render for Msg {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("kanban-msg");
        let words = |t: &'static str| div().size_full().flex().items_center().justify_center().py(T::S_6).px(T::S_4).text_size(T::TX).line_height(relative(T::LH)).text_color(T::t2()).child(w::find::mark(t)).child(t).into_any_element();
        match self.shape.state.as_str() {
            "none" => words("Select a project to use its Kanban board"),
            "loading" => words("Loading the board"),
            "error" => {
                let st = self.store.clone();
                div().w_full().p(T::S_3 * 2.).child(w::not_loaded("kanban-error", "the board", &self.shape.error, Some(w::act(move |_, cx| super::load_store(&st, cx))))).into_any_element()
            }
            _ => div().into_any_element(),
        }
    }
}
