//! The workbench (ARCHITECTURE.md, "The view tree"): the pane host. The
//! Workbench view is layout only: the mosaic's rectangles (core::mosaic, the
//! web's), the gutters, empty panes, and each panel: its frame (PanelFrame,
//! a small cached view) holding its header (PaneHead, cached) and its body
//! (the kind's elements around its own cached views). A pane's change
//! redraws that pane's views; the Workbench, an ancestor of every pane,
//! re-renders with it (GPUI marks every ancestor of a notified view dirty),
//! so its render stays small: the mosaic's rectangles and one div per leaf,
//! nothing per row or per message.
//!
//! A panel is made by `make_panel` from its key and told where it is hosted
//! (`Host`); its header asks its host for everything it does (`HeadAct`,
//! `Workbench::head_act`), so a panel can live in a window of its own
//! (window.rs, `redesign-8-windows.md` 3.3). The layout leaves out the
//! panels held there (`out`, by project: `Mosaic::layout_without`): their
//! leaves stay in the saved layout, so back they take the same place.
//!
//! A pane kind registers once (`register_kind`): its key prefix ("live:"
//! for a chat), how its body and head are made, what A- / A+ and × do.
//! What a kind adds to its heads (icon, buttons, tags, the secrets lock) is
//! registered beside it (`register_head`, extra.rs).
//! The layout per project is saved (session.json's `layouts`, as native-gpui).
//!
//! Moving a pane (the web's makeDraggable + termDragHandlers): a press on a
//! head that moves 6px picks the pane up; a card with its title follows the
//! pointer (its own small view: a move redraws the card and the layout
//! views, never a pane), every leaf is outlined and the one under the
//! pointer lit; let go on a pane swaps the two, on an empty leaf moves it
//! there. A pinned pane does not move ("This pane is pinned. Unpin it to
//! move it.").
//!
//! Full screen (the web's setPaneFull): the pane over the whole window, not
//! only the workbench: drawn deferred from the window's corner, over the
//! bars (dialogs, menus and toasts stay above it).

mod add_menu;
mod extra;
mod head;
pub mod launcher;
// Parked panes (10; P2e) and Bring changes back (9.7; P1d).
pub mod parked;
pub mod pull;
pub mod window;

pub use add_menu::{set_open as set_add_menu, toggle as toggle_add_menu};
pub use extra::{head_end, name_it, name_offered, on_icon_picker, open_icon_picker, register_head, take_head_anchor, ExtraFn, HeadAction, PanelAction, HeadButton, HeadCount, HeadExtra, HeadPc, HeadTag, KindHead, MoreFn, SizeFn, TextSize, WatchFn};
pub use head::{folds, secrets_open, secrets_spot, state_word, Folds, Frame, HeadAct, HeadInfo, Host, PaneHead};

use crundi_core::{mosaic::{Dir, Dropped, LeafRect, Moved, Mosaic}, store};
use crundi_shell::Stores;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::{cell::Cell, collections::{HashMap, HashSet}, rc::Rc, time::{Duration, Instant}};

/// What a pane kind makes for one pane.
pub struct PaneParts {
    /// The pane's body as elements, built on every Workbench render: layout
    /// only, placing the kind's views cached (a body is not a view of its
    /// own: a view between the Workbench and the leaves would re-render with
    /// every leaf's notify, and a cached one would re-render its cached
    /// leaves with it; ARCHITECTURE.md, rule 3).
    pub body: Body,
    /// The head's title and state, read by the head when it renders.
    pub info: Rc<dyn Fn(&App) -> HeadInfo>,
    /// The head observes what its info (and its `register_head` extra) reads.
    pub watch: Box<dyn FnOnce(&mut Context<PaneHead>) -> Vec<Subscription>>,
}

pub type Body = Rc<dyn Fn(&mut App) -> AnyElement>;
/// Make a pane: given its project and key (`PanelId`; redesign-8-windows 6.1),
/// it reads that project, never only the one open in the main window.
pub type MakePane = Rc<dyn Fn(&PanelId, &Stores, &mut Window, &mut App) -> PaneParts>;
/// × on a pane: done(true) when it may go (the server closed the chat), else
/// done(false) and the pane stays (the kind said why).
pub type ClosePane = Rc<dyn Fn(&str, &mut App, Box<dyn FnOnce(bool, &mut App)>)>;
pub type ZoomPane = Rc<dyn Fn(&str, i32, &mut App)>;

#[derive(Clone)]
pub struct PaneKind {
    pub prefix: &'static str,
    /// A chat's head (dot, badge, A- ↺ A+, full screen, the two-click ×,
    /// the tools folded into "…" when narrow).
    pub chat: bool,
    pub make: MakePane,
    pub close: Option<ClosePane>,
    pub zoom: Option<ZoomPane>,
}

#[derive(Default)]
struct Kinds(Vec<PaneKind>);
impl Global for Kinds {}

/// Register a pane kind (at start; read in handlers only).
pub fn register_kind(cx: &mut App, k: PaneKind) { cx.default_global::<Kinds>().0.push(k); }

fn kind_of(cx: &App, key: &str) -> Option<PaneKind> {
    cx.try_global::<Kinds>().and_then(|k| k.0.iter().find(|k| key.starts_with(k.prefix)).cloned())
}

/// A panel in the map of frames: its project and its key.
#[derive(Clone, PartialEq, Eq, Hash, Debug)]
pub struct PanelId { pub project: String, pub key: String }

/// Where a panel shows: nowhere, in the workbench, or in a window of its own.
#[derive(Clone, Copy, Debug)]
pub enum Place { None, Workbench, Window(AnyWindowHandle) }

/// Where the panel `key` of `project` shows (3.10: "is it open", "put it in
/// front" and "is it seen" all ask this).
pub fn place_of(cx: &App, project: &str, key: &str) -> Place {
    if let Some(h) = window::window_of(cx, project, key) { return Place::Window(h); }
    let here = match workbench(cx) {
        Some(w) => { let w = w.read(cx); w.layouts.get(project).map(|m| m.leaf_of(key).is_some() && !w.is_out(project, key)) }
        None => None,
    };
    let here = here.unwrap_or_else(|| store::load().layouts.get(project).and_then(|v| serde_json::from_value::<Mosaic>(v.clone()).ok()).is_some_and(|m| m.leaf_of(key).is_some()));
    if here { Place::Workbench } else { Place::None }
}

/// A panel: its frame (DS › Panel frame), its header and its body, one
/// view its host holds. Its frame (width, full screen, pinned, focused) is
/// set by the host (`set_frame`); it redraws only when that changes.
pub struct PanelFrame {
    key: String,
    head: Entity<PaneHead>,
    body: Entity<PaneBody>,
    f: Frame,
}

impl PanelFrame {
    pub fn key(&self) -> &str { &self.key }
    pub fn head(&self) -> &Entity<PaneHead> { &self.head }
    /// The host's frame, passed on to the header (each redraws on a change).
    pub fn set_frame(&mut self, f: Frame, cx: &mut Context<Self>) {
        if self.f != f { self.f = f; cx.notify(); }
        self.head.update(cx, |h, cx| h.set_frame(f, cx));
    }
}

impl Render for PanelFrame {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("panel-frame");
        let f = self.f;
        // A wheel inside a pane stays in it (the workbench's sideways scroll
        // would otherwise move with a log: native-gpui's 19 Nov fix), unless
        // it is sideways and nothing in the pane can use it (T7: no area
        // there scrolls sideways, no canvas nor page took it): then the
        // workbench strip scrolls.
        let body = div().relative().flex_1().min_h_0().w_full()
            .on_scroll(|e: &ScrollEvent, window, cx| {
                if !sideways(e, window) || window.claimed_x() { cx.stop_propagation(); }
            })
            // The kind's body (elements around its cached views), hosted cached.
            .child(self.body.clone().cached(StyleRefinement::default().size_full()));
        // Full screen: a chat's column at most 820, centred (Panels).
        let body = if f.full && self.key.starts_with("live:") {
            div().flex().flex_1().min_h_0().w_full().justify_center().child(body.max_w(T::FULL_CHAT_W))
        } else { body };
        // The frame without its clip: the head and the body clip themselves
        // (see PaneBody), so the box moving with the grid's scroll leaves
        // their cached views' clip as it was (F213).
        // In a window of its own the window's edge is its edge (Root draws it).
        let frame = if f.window { div().flex().flex_col().min_w_0().min_h_0().overflow_hidden().bg(T::bg1()) } else { w::panel_frame(f.focused && !f.full, f.full) };
        frame.size_full().map(|mut d| { d.style().overflow.x = Some(Overflow::Visible); d.style().overflow.y = Some(Overflow::Visible); d })
            .child(self.head.clone().cached(StyleRefinement::default().w_full().h(T::PH_H).flex_none()))
            .child(body)
    }
}

/// Make the panel `id`: its kind's parts, its header told its host.
pub fn make_panel(id: &PanelId, stores: &Stores, host: Host, window: &mut Window, cx: &mut App) -> Option<Entity<PanelFrame>> {
    let key = id.key.as_str();
    let kind = kind_of(cx, key)?;
    let parts = (kind.make)(id, stores, window, cx);
    let projects = stores.projects.clone();
    let k = key.to_string();
    // (Its head's actions are told this panel's id: `extra::head_of` reads it while the head is made.)
    let head = extra::making(id, cx, |cx| cx.new(|cx| PaneHead::new(k, kind.chat, kind.zoom.is_some(), parts.info, projects, host, parts.watch, cx)));
    let body = parts.body;
    let body = cx.new(|_| PaneBody { body });
    Some(cx.new(|_| PanelFrame { key: key.to_string(), head, body, f: Frame::default() }))
}

/// A pane's body, hosted in a cached view of its own (F146). The Workbench
/// renders with every change in any pane (it is their ancestor); with the
/// bodies cached (and GPUI patch (a)), it replays the clean panes' bodies
/// instead of building them again, and a pane whose leaf changed renders
/// its body around its other leaves, replayed. The kind's body reads only
/// its own views (a change in them notifies this host, their ancestor).
pub struct PaneBody { body: Body }
impl Render for PaneBody {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("pane-body");
        let b = self.body.clone();
        // The body clips itself (not the pane's box around it): a clip that
        // moves with the pane (the grid scrolled sideways) would change the
        // cached views' clip, and they would draw again instead of being
        // replayed where they now are (GPUI patch (b), F213).
        div().size_full().overflow_hidden().child(b(cx))
    }
}

struct Handle(WeakEntity<Workbench>);
impl Global for Handle {}

/// The workbench view (for handlers: the chat area places its panes).
pub fn workbench(cx: &App) -> Option<Entity<Workbench>> { cx.try_global::<Handle>().and_then(|h| h.0.upgrade()) }

/// A gutter being dragged: its split and the two children it is between,
/// the pair's shares and px at the press, along a row or not, and where the
/// press was.
struct GutterDrag { split: u32, a: u32, b: u32, a0: f32, b0: f32, total: f32, row: bool, from: f32 }

/// A press on a head (window px): a drag once it moves 6px.
#[derive(Clone, Copy)]
struct Press { leaf: u32, x: f32, y: f32 }
/// A pane being moved: its leaf, the leaf it would land on (0: none, or a
/// pinned one), the pointer, and where in the pane it was taken.
#[derive(Clone, Copy)]
struct Drag { src: u32, target: u32, x: f32, y: f32, dx: f32, dy: f32 }

/// The card that follows the pointer while a pane moves: the pane's title
/// on a header's strip as wide as the pane (a view of its own, cached). It
/// places itself (a deferred draw at the pointer), so a move that lights no
/// other leaf redraws the card alone (F105).
/// With the pointer outside the window (`out`) it is the label alone, "Let
/// go to open in its own window", as wide as its words on a solid ground,
/// held inside the edge (3.4).
struct Ghost { title: SharedString, at: (f32, f32), w: f32, out: bool }
const LET_GO: &str = "Let go to open in its own window";
impl Render for Ghost {
    fn render(&mut self, window: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("drag-card");
        let vp = window.viewport_size();
        let font = gpui::Font { weight: T::W_600, ..crundi_theme::ui_font() };
        let cw = if self.out {
            // (As wide as its words: measured, so it can be held inside the edge.)
            let run = TextRun { len: LET_GO.len(), font: font.clone(), color: T::t1(), background_color: None, underline: None, strikethrough: None };
            let words = f32::from(window.text_system().shape_line(LET_GO.into(), T::TX_META, &[run], None).width);
            (words.ceil() + 2. * f32::from(T::S_3) + 2.).min(f32::from(vp.width))
        } else { self.w };
        let text = if self.out { SharedString::from(LET_GO) } else { self.title.clone() };
        let card = div().w(px(cw)).h(T::PH_H).flex().items_center().px(T::S_3).rounded(T::R_CARD).border_1().border_color(T::accent()).bg(T::bg2())
            .when(!self.out, |d| d.opacity(0.92))
            .shadow_lg().text_size(T::TX_META).font_weight(T::W_600).text_color(T::t1())
            .child(div().truncate().child(text));
        // A window-sized frame at the window's corner, the card placed in it:
        // near an edge the card keeps the pane's offset and runs off the
        // window, as the web's copy of the pane does (no flip, F213); with
        // the pointer outside, the card is held inside the edge.
        let (mut x, mut y) = self.at;
        if self.out { x = x.clamp(0., (f32::from(vp.width) - cw).max(0.)); y = y.clamp(0., (f32::from(vp.height) - f32::from(T::PH_H)).max(0.)); }
        let frame = div().relative().w(vp.width).h(vp.height).child(card.absolute().left(px(x)).top(px(y)));
        div().size_0().child(deferred(anchored().position_mode(AnchoredPositionMode::Window).position(point(px(0.), px(0.))).child(frame)).with_priority(2))
    }
}

pub struct Workbench {
    stores: Stores,
    project: String,
    layouts: HashMap<String, Mosaic>,
    panes: HashMap<PanelId, Entity<PanelFrame>>,
    /// The panels held elsewhere (a window of their own), by project: left
    /// out of the layout, their leaves kept.
    out: HashMap<String, HashSet<String>>,
    /// The full-screen cover's focus (Esc leaves it).
    full_focus: FocusHandle,
    /// The workbench's size (measured each frame; a change re-lays it out).
    area: (f32, f32),
    pub focused: u32,
    full: Option<String>,
    gutter: Option<GutterDrag>,
    scroll: ScrollHandle,
    /// The launcher put in because there were no panes (the next pane
    /// placed takes its place), and the launchers' numbers.
    seeded: Option<String>,
    pend: u32,
    /// Panes just started here, kept for a while even if the server's list
    /// does not have them yet.
    protect: HashMap<String, Instant>,
    /// The empty leaf whose chip is being clicked: the chip's action places
    /// its pane there (the web fills the clicked leaf), set only while the
    /// action runs.
    chip_leaf: Option<u32>,
    /// The workbench's top-left in the window (set as it is laid out).
    origin: Rc<Cell<(f32, f32)>>,
    press: Option<Press>,
    drag: Option<Drag>,
    /// The last press moved a pane (its title's click is then no rename).
    moved: bool,
    ghost: Option<Entity<Ghost>>,
    /// The edge ramp while a pane is moved near the grid's left or right
    /// edge (F181; the web's wbAutoScroll in makeDraggable's move).
    edge: Option<Task<()>>,
    /// The mosaic laid out (F99): once per change of the mosaic, the
    /// project or the area, not on every frame the Workbench renders.
    laid: Option<Rc<Laid>>,
    /// The window's scale (as last drawn): the edge ramp moves the grid by
    /// whole device pixels.
    sf: f32,
    /// T7: the pane last scrolled into view. A narrower area alone (the
    /// drawer opened) scrolls nothing, as the web keeps its scroll there.
    revealed: Option<u32>,
    /// The window it is drawn in (what it says goes there).
    window: Option<AnyWindowHandle>,
    /// Where a drag's card was let go (window px), while it is dropped.
    out_at: Option<Point<Pixels>>,
    /// Each project's place (session.json's `wb_place`, read once): written when it changes.
    places: HashMap<String, store::WbPlace>,
}

/// The mosaic's rectangles for a project and an area (the grid's width,
/// the leaves, the gutters).
struct Laid { project: String, area: (f32, f32), gw: f32, leaves: Vec<LeafRect>, gutters: Vec<crundi_core::mosaic::GutterRect> }

impl Workbench {
    pub fn new(stores: Stores, cx: &mut Context<Self>) -> Self {
        cx.set_global(Handle(cx.entity().downgrade()));
        let project = stores.projects.read(cx).open.clone();
        Workbench { stores, project, layouts: HashMap::new(), panes: HashMap::new(), out: HashMap::new(), full_focus: cx.focus_handle(), area: (0., 0.), focused: 0, full: None, gutter: None, scroll: ScrollHandle::new(), seeded: None, pend: 0, protect: HashMap::new(), chip_leaf: None,
            origin: Rc::new(Cell::new((0., 0.))), press: None, drag: None, moved: false, ghost: None, edge: None, laid: None, sf: 1., revealed: None, window: None, out_at: None, places: store::load().wb_place }
    }

    /// The open project's mosaic (loaded from the saved layouts the first
    /// time), to change: its layout is made again on the next render.
    pub fn mosaic(&mut self) -> &mut Mosaic {
        self.laid = None;
        self.mosaic_ro_mut()
    }

    fn mosaic_ro_mut(&mut self) -> &mut Mosaic {
        let p = self.project.clone();
        self.layouts.entry(p.clone()).or_insert_with(|| store::load().layouts.get(&p).and_then(|v| serde_json::from_value::<Mosaic>(v.clone()).ok()).unwrap_or_default())
    }

    /// The open project's mosaic, to read (its layout stays).
    fn mosaic_ro(&mut self) -> &Mosaic { self.mosaic_ro_mut() }

    /// The mosaic laid out for the workbench's area (kept until it changes).
    fn laid(&mut self) -> Rc<Laid> {
        if let Some(l) = self.laid.as_ref().filter(|l| l.project == self.project && l.area == self.area) { return l.clone(); }
        let (aw, ah) = self.area;
        let out = self.out_here();
        let m = self.mosaic_ro();
        let gw = m.content_width_without(aw, &out);
        let (leaves, gutters) = m.layout_without(gw, ah, &out);
        let l = Rc::new(Laid { project: self.project.clone(), area: self.area, gw, leaves, gutters });
        self.laid = Some(l.clone());
        l
    }

    fn save(&mut self) {
        let p = self.project.clone();
        if let Some(v) = self.layouts.get(&p).and_then(|m| serde_json::to_value(m).ok()) { store::update(|s| { s.layouts.insert(p, v); }); }
    }

    fn changed(&mut self, cx: &mut Context<Self>) { self.save(); cx.notify(); }

    /// Another project: its own layout, its panels as they stood (kept by
    /// project: `render` keeps every kept project's), and its place: the
    /// panel in focus, the grid's scroll and a full panel (redesign-8-2.md 7.3).
    /// It never moves the keyboard's focus itself: what had it in a project
    /// left is not drawn (keys reach only what is), and has it again there.
    pub fn set_project(&mut self, alias: &str, cx: &mut Context<Self>) {
        if self.project == alias { return; }
        let o = self.scroll.offset();
        self.place_set(|p| { p.left = (-f32::from(o.x)).max(0.).round(); p.top = (-f32::from(o.y)).max(0.).round(); });
        self.project = alias.to_string();
        self.seeded = None;
        self.press = None;
        self.drag = None;
        self.ghost = None;
        self.laid = None;
        let at = self.places.get(alias).cloned().unwrap_or_default();
        let m = self.mosaic_ro_mut();
        let focused = (!at.focus.is_empty()).then(|| m.leaf_of(&at.focus)).flatten();
        let full = (!at.full.is_empty() && m.leaf_of(&at.full).is_some()).then(|| at.full.clone());
        if let Some(l) = focused { self.focused = l; }
        self.full = full;
        self.scroll.set_offset(point(px(-at.left), px(-at.top)));
        self.revealed = Some(self.focused);
        cx.notify();
    }

    /// The open project's place changed (`f` changes it): written to
    /// session.json only when it differs.
    fn place_set(&mut self, f: impl FnOnce(&mut store::WbPlace)) {
        if self.project.is_empty() { return; }
        let p = self.project.clone();
        let at = self.places.entry(p.clone()).or_default();
        let before = at.clone();
        f(at);
        if *at == before { return; }
        let v = at.clone();
        store::update(|s| { s.wb_place.insert(p, v); });
    }

    /// The panel in focus, as the place keeps it.
    fn note_focus(&mut self) {
        let k = self.focused_key().unwrap_or_default();
        self.place_set(|p| p.focus = k);
    }

    fn note_full(&mut self) {
        let k = self.full.clone().unwrap_or_default();
        self.place_set(|p| p.full = k);
    }

    /// Put a pane in the layout (the launcher put in for an empty
    /// workbench, else an empty leaf, else a new one to the right).
    pub fn place(&mut self, key: &str, cx: &mut Context<Self>) {
        if self.mosaic().leaf_of(key).is_some() { return; }
        // An empty leaf's chip: that leaf.
        if let Some(l) = self.chip_leaf.take().filter(|l| self.leaf_empty(*l)) {
            self.mosaic().assign(l, Some(key.to_string()));
            self.focused = l;
            return self.changed(cx);
        }
        if let Some(seed) = self.seeded.take().filter(|_| !key.starts_with("pend:")) {
            if let Some(l) = self.mosaic().leaf_of(&seed) { self.mosaic().assign(l, Some(key.to_string())); self.focused = l; return self.changed(cx); }
        }
        let leaf = self.mosaic().place(key);
        self.focused = leaf;
        self.changed(cx);
    }

    /// A launcher's pane becomes what it launched.
    pub fn replace(&mut self, old: &str, new: &str, cx: &mut Context<Self>) {
        self.protect.insert(new.to_string(), Instant::now());
        if self.seeded.as_deref() == Some(old) { self.seeded = None; }
        let Some(l) = self.mosaic().leaf_of(old) else { return self.place(new, cx) };
        if let Some(other) = self.mosaic().leaf_of(new) { if other != l { self.mosaic().close(other); } }
        let l = self.mosaic().leaf_of(old).unwrap_or(l);
        self.mosaic().assign(l, Some(new.to_string()));
        self.focused = l;
        self.changed(cx);
    }

    /// Keep only the panes `keep` says (and the ones just launched here).
    pub fn retain(&mut self, keep: impl Fn(&str) -> bool, cx: &mut Context<Self>) {
        self.protect.retain(|_, at| at.elapsed() < Duration::from_secs(15));
        let protect: Vec<String> = self.protect.keys().cloned().collect();
        let before = self.mosaic().keys();
        self.mosaic().retain(|k| keep(k) || k.starts_with("pend:") || protect.iter().any(|p| p == k));
        if self.mosaic().keys() != before {
            // A panel in a window of its own that went (its chat ended): its window closes.
            let gone: Vec<String> = self.out_here().into_iter().filter(|k| self.mosaic_ro().leaf_of(k).is_none()).collect();
            for k in gone { let id = self.id_of(&k); drop(window::give_back(&id, cx)); if let Some(s) = self.out.get_mut(&id.project) { s.remove(&k); } }
            self.changed(cx);
        }
    }

    /// A workbench with no panes gets a launcher (the web's placeholder
    /// cell). Laid out in the same frame; saved with the next change.
    fn ensure_launcher(&mut self) {
        let keys = self.mosaic_ro().keys();
        if !keys.is_empty() { if self.seeded.as_ref().is_some_and(|s| !keys.contains(s)) { self.seeded = None; } return; }
        let n = keys.iter().filter_map(|k| k.strip_prefix("pend:")?.parse::<u32>().ok()).max().unwrap_or(0).max(self.pend) + 1;
        self.pend = n;
        let k = format!("pend:{n}");
        let leaf = self.mosaic().place(&k);
        self.focused = leaf;
        self.seeded = Some(k);
    }

    /// Every panel of the layout (those held elsewhere too).
    pub fn keys(&mut self) -> Vec<String> { self.mosaic_ro().keys() }

    /// The panels of another project's layout as it stands (a kept project's,
    /// P2d); none for one not laid out here.
    pub fn keys_in(&self, project: &str) -> Vec<String> { self.layouts.get(project).map(|m| m.keys()).unwrap_or_default() }

    /// The panels laid out here.
    pub fn keys_here(&mut self) -> Vec<String> { let out = self.out_here(); self.mosaic_ro().keys_here(&out) }

    /// The open project's panels in a window of their own.
    fn out_here(&self) -> HashSet<String> { self.out.get(&self.project).cloned().unwrap_or_default() }

    /// Panel `key` of `project` is in a window of its own.
    pub fn is_out(&self, project: &str, key: &str) -> bool { self.out.get(project).is_some_and(|s| s.contains(key)) }

    /// The jump list's Panels (the web's shlJumpItems): each panel laid out
    /// here, its title as its header draws it, its kind as the header says
    /// it ("Chat", "Terminal"; nothing for a new one; else the kind's word
    /// or "Panel").
    fn jump_items(&self, cx: &App) -> Vec<crundi_core::jump::Item> {
        let Some(m) = self.layouts.get(&self.project) else { return vec![] };
        let out = self.out_here();
        // (Those in a window of their own too: their meta says so, choosing raises it.)
        m.keys().into_iter().map(|k| {
            let head = self.head_of(&k, cx);
            let title = head.as_ref().and_then(|h| h.read(cx).drawn_title()).filter(|t| !t.is_empty()).unwrap_or_else(|| {
                if k.starts_with("live:") { "Chat".into() } else if k.starts_with("term:") { "Terminal".into() } else if k.starts_with("pend:") { "New panel".into() }
                else { add_menu::ITEMS.iter().find(|i| k.strip_prefix("panel:").is_some_and(|r| r.split(':').next() == Some(i.0))).map(|i| i.1.to_string()).unwrap_or_else(|| "Panel".into()) }
            });
            let kind = if out.contains(&k) { "In its own window".to_string() }
                else if k.starts_with("live:") { "Chat".to_string() } else if k.starts_with("term:") { "Terminal".into() } else if k.starts_with("pend:") { String::new() }
                else { head.and_then(|h| h.read(cx).kind_shown(cx)).unwrap_or_else(|| "Panel".into()) };
            crundi_core::jump::panel(&k, &title, &kind)
        }).collect()
    }

    /// The window the workbench is drawn in.
    pub fn window_of(&self) -> Option<AnyWindowHandle> { self.window }

    /// The panel over the whole window, if one is.
    pub fn full(&self) -> Option<&str> { self.full.as_deref() }

    /// The laid-out leaves (the grid's own coordinates).
    fn leaves(&mut self) -> Vec<LeafRect> {
        let (w, h) = self.area;
        let out = self.out_here();
        let m = self.mosaic_ro();
        let gw = m.content_width_without(w.max(1.), &out);
        m.layout_without(gw, h.max(1.), &out).0
    }

    /// The focused pane's key (else the first pane's).
    pub fn focused_key(&mut self) -> Option<String> {
        let leaves = self.leaves();
        leaves.iter().find(|l| l.id == self.focused).and_then(|l| l.key.clone()).or_else(|| leaves.iter().find_map(|l| l.key.clone()))
    }

    pub fn focus_key(&mut self, key: &str, cx: &mut Context<Self>) {
        if let Some(l) = self.mosaic().leaf_of(key) { if self.focused != l { self.focused = l; self.note_focus(); cx.notify(); } }
    }

    fn key_of(&mut self, leaf: u32) -> Option<String> {
        self.leaves().into_iter().find(|l| l.id == leaf).and_then(|l| l.key)
    }

    /// A leaf that is laid out and holds no pane.
    fn leaf_empty(&mut self, leaf: u32) -> bool {
        self.leaves().iter().any(|l| l.id == leaf && l.key.is_none())
    }

    /// An empty leaf's chip, clicked: its action runs with that leaf as the
    /// place for what it opens (the driver's "leaf-chip" too).
    pub fn chip(this: &Entity<Self>, leaf: u32, kind: &str, window: &mut Window, cx: &mut App) {
        let stores = this.update(cx, |w, _| { w.chip_leaf = Some(leaf); w.stores.clone() });
        crundi_shell::run_action(&stores, &format!("wb-chip:{kind}"), window, cx);
        this.update(cx, |w, _| w.chip_leaf = None);
    }

    fn focus_pane(&mut self, leaf: u32, cx: &mut Context<Self>) {
        // (A press focuses what it is on where it is: the strip doesn't jump under the pointer.)
        if self.focused != leaf { self.focused = leaf; self.revealed = Some(leaf); self.note_focus(); cx.notify(); }
    }

    pub fn split(&mut self, leaf: u32, down: bool, cx: &mut Context<Self>) {
        let l = self.mosaic().split(leaf, if down { Dir::Col } else { Dir::Row });
        self.focused = l;
        self.changed(cx);
    }

    fn close_pane(&mut self, leaf: u32, cx: &mut Context<Self>) {
        let key = self.key_of(leaf).unwrap_or_default();
        let close = kind_of(cx, &key).and_then(|k| k.close);
        let Some(close) = close else { self.mosaic().close(leaf); return self.changed(cx); };
        let me = cx.entity().downgrade();
        let k2 = key.clone();
        // (Deferred: a kind that closes at once answers inside this update.)
        close(&k2, cx, Box::new(move |ok, cx| if ok {
            cx.defer(move |cx| { let _ = me.update(cx, |w, cx| {
                if let Some(l) = w.mosaic().leaf_of(&key) { w.mosaic().close(l); }
                if w.full.as_deref() == Some(key.as_str()) { w.full = None; w.note_full(); }
                w.changed(cx);
            }); });
        }));
    }

    fn pane_full(&mut self, leaf: u32, window: &mut Window, cx: &mut Context<Self>) {
        let Some(key) = self.key_of(leaf) else { return };
        self.full = if self.full.as_deref() == Some(key.as_str()) { None } else { Some(key) };
        self.note_full();
        self.press = None;
        // Esc leaves it (`full_esc`): the cover takes the focus, unless what
        // has it is in the panel (a chat's box), once it is drawn there.
        if self.full.is_some() {
            let f = self.full_focus.clone();
            window.on_next_frame(move |window, cx| if !f.contains_focused(window, cx) { window.focus(&f, cx); });
        }
        cx.notify();
    }

    /// Esc in full screen, when nothing else used the key (F307): menus and
    /// dialogs take it first (the ask layer's interceptor), then a rename's
    /// box, a terminal and the slash list (their own listeners and actions,
    /// nearer the focus): only what is left reaches the cover.
    fn full_esc(&mut self, cx: &mut Context<Self>) -> bool {
        if self.full.take().is_none() { return false; }
        self.note_full();
        cx.notify();
        true
    }

    /// What a header asks (`HeadAct`), for the panel `key`.
    pub fn head_act(&mut self, key: &str, act: HeadAct, window: &mut Window, cx: &mut Context<Self>) {
        let Some(leaf) = self.mosaic_ro().leaf_of(key) else { return };
        match act {
            HeadAct::Focus => self.focus_pane(leaf, cx),
            HeadAct::Press(p) => { self.focus_pane(leaf, cx); if self.full.is_none() { self.head_press(leaf, f32::from(p.x), f32::from(p.y), cx); } }
            HeadAct::Close => self.close_pane(leaf, cx),
            HeadAct::Pin => self.pane_pin(leaf, cx),
            HeadAct::Full => self.pane_full(leaf, window, cx),
            HeadAct::SplitRight => self.split(leaf, false, cx),
            HeadAct::SplitDown => self.split(leaf, true, cx),
            HeadAct::MoveLeft | HeadAct::MoveRight => {
                let out = self.out_here();
                match self.mosaic().move_by(key, if act == HeadAct::MoveLeft { -1 } else { 1 }, &out) {
                    Moved::Yes => { if let Some(l) = self.mosaic_ro().leaf_of(key) { self.focused = l; } self.changed(cx); }
                    Moved::Pinned => w::toast(window, cx, "A pinned pane stays where it is. Unpin it to move it.", w::Toast::Info),
                    Moved::Edge => {}
                }
            }
            HeadAct::Maximize => self.pane_maximize(leaf, cx),
            HeadAct::TextSize(d) => self.pane_zoom(leaf, d as i32, cx),
            // The row "Open in its own window": the panel's size, by the workbench.
            HeadAct::OwnWindow => {
                let l = self.leaves().into_iter().find(|l| l.id == leaf);
                let (w, h) = l.as_ref().map_or((600., 400.), |l| (l.w, l.h));
                let at = l.map(|l| { let (x, y, _, _) = self.window_rect(&l); point(px(x), px(y)) });
                self.go_out(key, (w, h), at, window, cx);
            }
            // (A panel window's: not the workbench's.)
            HeadAct::Back => {}
        }
    }

    fn pane_maximize(&mut self, leaf: u32, cx: &mut Context<Self>) {
        self.mosaic().maximize(leaf);
        self.changed(cx);
    }

    fn pane_pin(&mut self, leaf: u32, cx: &mut Context<Self>) {
        let r = self.leaves().into_iter().find(|l| l.id == leaf);
        if let Some(r) = r { self.mosaic().toggle_pin(leaf, r.w, r.h); self.changed(cx); }
    }

    fn pane_zoom(&mut self, leaf: u32, d: i32, cx: &mut Context<Self>) {
        let Some(key) = self.key_of(leaf) else { return };
        if let Some(z) = kind_of(cx, &key).and_then(|k| k.zoom) { z(&key, d, cx); }
    }

    /// The "+" menu's "Share the width out again" (the web's
    /// mosaicFitToScreen): every split even among what is laid out, the row
    /// back at its start; if it still scrolls sideways, an error says why
    /// (in the window it was asked in).
    pub fn fit(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let out = self.out_here();
        self.mosaic().fit_without(&out);
        self.scroll.set_offset(point(px(0.), px(0.)));
        self.changed(cx);
        let h = window.window_handle();
        cx.spawn(async move |this: WeakEntity<Workbench>, cx: &mut AsyncApp| {
            cx.background_executor().timer(Duration::from_millis(60)).await;
            let msg = this.update(cx, |w, _| {
                let aw = w.area.0;
                let over = w.mosaic().content_width(aw) > aw + 2.0;
                over.then(|| if w.mosaic().has_pin() { "Does not fit: the pinned panes plus the others at their minimum width are wider than the window" }
                    else { "Does not fit: too many panes side by side for this window, even at their minimum width" })
            }).ok().flatten();
            if let Some(m) = msg { let _ = cx.update(|cx| { let _ = h.update(cx, |_, window, cx| w::toast(window, cx, m, w::Toast::Error)); }); }
        }).detach();
    }

    /// A Layout preset (the web's mosaicApplyPreset): the panes in display
    /// order (the project's chats in the server's order first), pins kept;
    /// the focused pane stays focused.
    pub fn preset(&mut self, name: &str, cx: &mut Context<Self>) {
        let project = self.project.clone();
        let home = self.stores.projects.read(cx).open_parent().to_string();
        let order: Vec<String> = self.stores.projects.read(cx).terminals.iter()
            .filter(|t| t.get("kind").and_then(|k| k.as_str()) == Some("ui") && crundi_core::worktrees::listed_in(t, &project, &home, true))
            .filter_map(|t| t.get("id").and_then(|i| i.as_str()).map(|i| format!("live:{i}"))).collect();
        let key = self.key_of(self.focused);
        let m = self.mosaic().preset_from(name, &order);
        *self.mosaic() = m;
        if let Some(l) = key.and_then(|k| self.mosaic().leaf_of(&k)) { self.focused = l; }
        self.changed(cx);
    }

    /// A new launcher pane ("+" Terminal, when no area places one).
    pub fn add_launcher(&mut self, cx: &mut Context<Self>) {
        let n = self.keys().iter().filter_map(|k| k.strip_prefix("pend:")?.parse::<u32>().ok()).max().unwrap_or(0).max(self.pend) + 1;
        self.pend = n;
        self.place(&format!("pend:{n}"), cx);
    }

    // ─── Moving panes ───

    /// The last press on a head became a drag.
    pub(crate) fn dragged(&self) -> bool { self.moved || self.drag.is_some() }

    pub(crate) fn head_press(&mut self, leaf: u32, x: f32, y: f32, _cx: &mut Context<Self>) {
        if self.full.is_some() { return; }
        self.press = Some(Press { leaf, x, y });
        self.moved = false;
    }

    /// A leaf's rect in the window.
    fn window_rect(&self, l: &LeafRect) -> (f32, f32, f32, f32) {
        let (ox, oy) = self.origin.get();
        let off = self.scroll.offset();
        (ox + f32::from(off.x) + l.x, oy + f32::from(off.y) + l.y, l.w, l.h)
    }

    /// The leaf at a window point (none on a gutter or outside).
    fn leaf_at(&mut self, x: f32, y: f32) -> Option<LeafRect> {
        let leaves = self.leaves();
        leaves.into_iter().find(|l| { let (lx, ly, lw, lh) = self.window_rect(l); x >= lx && x < lx + lw && y >= ly && y < ly + lh })
    }

    fn drag_move(&mut self, x: f32, y: f32, vp: Size<Pixels>, cx: &mut Context<Self>) {
        if self.drag.is_none() {
            let Some(p) = self.press else { return };
            if (x - p.x).abs() <= 6. && (y - p.y).abs() <= 6. { return; }
            let Some(l) = self.leaves().into_iter().find(|l| l.id == p.leaf) else { self.press = None; return };
            let (lx, ly, _, _) = self.window_rect(&l);
            let title = l.key.as_ref().and_then(|k| self.head_of(k, cx)).and_then(|h| h.read(cx).drawn_title()).unwrap_or_default();
            let (dx, dy) = (p.x - lx, p.y - ly);
            self.ghost = Some(cx.new(|_| Ghost { title: title.into(), at: (x - dx, y - dy), w: l.w, out: false }));
            self.drag = Some(Drag { src: p.leaf, target: 0, x, y, dx, dy });
            self.moved = true;
            cx.notify();
        }
        if let Some(d) = self.drag.as_mut() { d.x = x; d.y = y; }
        if let (Some(d), Some(g)) = (self.drag, self.ghost.clone()) {
            // Outside the window: a window of its own on letting go (not a launcher's).
            let out = (x < 0. || y < 0. || x >= f32::from(vp.width) || y >= f32::from(vp.height)) && self.key_of(d.src).is_some_and(|k| !k.starts_with("pend:"));
            g.update(cx, |g, cx| { let at = (d.x - d.dx, d.y - d.dy); if g.at != at || g.out != out { g.at = at; g.out = out; cx.notify(); } });
        }
        self.retarget(cx);
        self.edge_ramp(cx);
    }

    /// The leaf under the pointer lit, unless it is pinned (the web lights
    /// none then): the Workbench redraws only when that changes.
    fn retarget(&mut self, cx: &mut Context<Self>) {
        let Some(d) = self.drag else { return };
        let t = self.leaf_at(d.x, d.y).filter(|l| !l.pinned).map(|l| l.id).unwrap_or(0);
        if t != d.target { if let Some(d) = self.drag.as_mut() { d.target = t; } cx.notify(); }
    }

    /// The grid's box in the window (the wb-grid element: the Workbench's).
    fn grid_bounds(&self) -> Bounds<Pixels> {
        let (ox, oy) = self.origin.get();
        Bounds::new(point(px(ox), px(oy)), size(px(self.area.0), px(self.area.1)))
    }

    /// While a pane is moved with the pointer in the grid's 60 px edge band,
    /// the grid scrolls sideways every 16 ms, ramped (w::edge_step), and the
    /// lit leaf follows what is now under the pointer.
    fn edge_ramp(&mut self, cx: &mut Context<Self>) {
        let Some(d) = self.drag else { self.edge = None; return };
        if self.edge.is_some() { return; }
        // Only with the pointer in the band (left or right, inside the grid).
        let b = self.grid_bounds();
        let (l, r) = (f32::from(b.left()), f32::from(b.right()));
        let inside = b.contains(&point(px(d.x), px(d.y)));
        if !inside || (d.x > l + 60. && d.x < r - 60.) { return; }
        self.edge = Some(cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(w::EDGE_TICK).await;
                let go = this.update(cx, |this, cx| {
                    let Some(d) = this.drag else { return false };
                    let sc = w::Scroller::Handle(this.scroll.clone());
                    let (band, moved) = w::edge_step(&sc, this.grid_bounds(), point(px(d.x), px(d.y)), true, false);
                    if !band { return false; }
                    if moved {
                        // By whole device pixels (the ramp's step is not):
                        // the panes' bodies are then replayed moved, not
                        // drawn again on every tick (GPUI patch (b), F213).
                        let (o, m, sf) = (this.scroll.offset(), this.scroll.max_offset(), this.sf.max(1.));
                        let x = ((f32::from(o.x) * sf).round() / sf).clamp(-f32::from(m.x), 0.);
                        if px(x) != o.x { this.scroll.set_offset(point(px(x), o.y)); }
                        // The grid moved under a still pointer: the lit leaf
                        // is the one now there; the grid redraws scrolled.
                        this.retarget(cx);
                        cx.notify();
                    }
                    true
                }).unwrap_or(false);
                if !go { break; }
            }
            let _ = this.update(cx, |this, _| this.edge = None);
        }));
    }

    fn drag_end(&mut self, x: f32, y: f32, window: &mut Window, cx: &mut Context<Self>) {
        self.press = None;
        self.edge = None;
        let Some(d) = self.drag.take() else { return };
        self.ghost = None;
        // (Where the card was: a window of its own opens there, where the system lets it.)
        self.out_at = Some(point(px(x - d.dx), px(y - d.dy)));
        if let Some(key) = self.key_of(d.src) { self.drop_at(&key, point(px(x), px(y)), window, cx); } else { cx.notify(); }
        self.out_at = None;
    }

    /// A panel let go at a window point: on a leaf it swaps or moves there;
    /// elsewhere in the window nothing; outside the window
    /// `Dropped::Outside` with its size, and it opens in a window of its own
    /// (not a launcher). The pointer is never held to the window.
    pub fn drop_at(&mut self, key: &str, at: Point<Pixels>, window: &mut Window, cx: &mut Context<Self>) -> Dropped {
        let Some(src) = self.mosaic_ro().leaf_of(key) else { return Dropped::Nothing };
        let vp = window.viewport_size();
        let inside = at.x >= px(0.) && at.y >= px(0.) && at.x < vp.width && at.y < vp.height;
        let (x, y) = (f32::from(at.x), f32::from(at.y));
        let target = if inside { self.leaf_at(x, y).map(|l| l.id) } else { None };
        let r = if !inside {
            let l = self.leaves().into_iter().find(|l| l.id == src);
            Dropped::Outside(l.as_ref().map_or(0, |l| l.w.round() as i32), l.as_ref().map_or(0, |l| l.h.round() as i32))
        } else {
            target.map(|t| self.mosaic().drop_on(src, t)).unwrap_or(Dropped::Nothing)
        };
        match &r {
            Dropped::Pinned => { w::toast(window, cx, "This pane is pinned. Unpin it to move it.", w::Toast::Info); cx.notify(); }
            Dropped::Outside(w, h) => {
                let (w, h) = (*w as f32, *h as f32);
                let at = self.out_at.unwrap_or(at);
                self.go_out(key, (w, h), Some(at), window, cx);
            }
            Dropped::Nothing => cx.notify(),
            _ => { if let Some(t) = target { self.focused = t; } self.changed(cx); }
        }
        r
    }

    fn id_of(&self, key: &str) -> PanelId { PanelId { project: self.project.clone(), key: key.to_string() } }

    // ─── Panels in a window of their own (window.rs) ───

    /// A project's mosaic (the open one's or another's, loaded the first time).
    fn mosaic_for(&mut self, project: &str) -> &mut Mosaic {
        if project == self.project { self.laid = None; }
        self.layouts.entry(project.to_string()).or_insert_with(|| store::load().layouts.get(project).and_then(|v| serde_json::from_value::<Mosaic>(v.clone()).ok()).unwrap_or_default())
    }

    fn save_project(&mut self, project: &str) {
        if let Some(v) = self.layouts.get(project).and_then(|m| serde_json::to_value(m).ok()) { let p = project.to_string(); store::update(|s| { s.layouts.insert(p, v); }); }
    }

    /// Panel `key` of the open project out to a window of its own: `size`
    /// the panel's, `at` its corner in this window (the dashed outline's,
    /// or the leaf's). Its leaf stays in the layout, laid out without it.
    /// One that is out already is raised.
    pub(crate) fn go_out(&mut self, key: &str, size_px: (f32, f32), at: Option<Point<Pixels>>, window: &mut Window, cx: &mut Context<Self>) {
        if key.starts_with("pend:") || self.project.is_empty() { return; }
        let id = self.id_of(key);
        if window::raise(cx, &id.project, key) { return; }
        let frame = match self.panes.remove(&id) {
            Some(f) => f,
            None => { let host = Host::Workbench(cx.entity().downgrade()); let Some(f) = make_panel(&id, &self.stores, host, window, cx) else { return }; f }
        };
        self.out.entry(id.project.clone()).or_default().insert(key.to_string());
        if self.full.as_deref() == Some(key) { self.full = None; self.note_full(); }
        self.press = None;
        self.laid = None;
        // The focus goes to a panel still laid out.
        if let Some(l) = self.leaves().into_iter().find(|l| l.key.is_some()) { self.focused = l.id; self.note_focus(); }
        cx.notify();
        // Where the system lets it be placed: the outline's corner on the screen.
        let origin = window.bounds().origin;
        let at = at.map(|p| origin + p - point(px(window::INSET), px(window::INSET)));
        let sz = size(px(size_px.0 + 2. * window::INSET), px(size_px.1 + 2. * window::INSET));
        cx.defer(move |cx| window::open(id, frame, sz, at, true, false, cx));
    }

    /// A panel back from its window (which let go of it first): its own
    /// place, or where a new panel goes if that is gone; let go over this
    /// workbench at `at` (this window's px), the leaf there, by the rules of
    /// a move here (a pinned leaf says so; the panel takes its own place).
    pub(crate) fn take_back(&mut self, id: PanelId, frame: Entity<PanelFrame>, at: Option<Point<Pixels>>, cx: &mut Context<Self>) {
        // (The leaf hit, in the layout as it was seen: without the panel.)
        let target = if id.project == self.project { at.and_then(|p| self.leaf_at(f32::from(p.x), f32::from(p.y))) } else { None };
        if let Some(s) = self.out.get_mut(&id.project) { s.remove(&id.key); }
        self.laid = None;
        let host = Host::Workbench(cx.entity().downgrade());
        frame.update(cx, |f, cx| f.head().update(cx, |h, cx| h.set_host(host, cx)));
        self.panes.insert(id.clone(), frame);
        if self.mosaic_for(&id.project).leaf_of(&id.key).is_none() {
            if id.project == self.project { self.place(&id.key, cx); } else { self.mosaic_for(&id.project).place(&id.key); }
        }
        if let (Some(t), Some(src)) = (target, self.mosaic_for(&id.project).leaf_of(&id.key)) {
            // (A pinned leaf takes nothing: it says so, and the panel stays in its own place.)
            if t.id != src && t.pinned {
                crundi_shell::toast(cx, "A pinned pane stays where it is. Unpin it to move it.", w::Toast::Info);
            } else if t.id != src {
                match self.mosaic().drop_on(src, t.id) {
                    Dropped::Pinned => crundi_shell::toast(cx, "This pane is pinned. Unpin it to move it.", w::Toast::Info),
                    Dropped::Nothing | Dropped::Outside(..) => {}
                    _ => self.focused = t.id,
                }
            }
        }
        if id.project == self.project { if let Some(l) = self.mosaic_ro().leaf_of(&id.key) { self.focused = l; self.revealed = None; self.note_focus(); } }
        self.save_project(&id.project.clone());
        cx.notify();
    }

    /// Wayland's dock: the main window's first pointer after a panel was
    /// let go outside its own window (`window::take_dock`), at `at`.
    fn dock(&mut self, id: PanelId, at: Point<Pixels>, cx: &mut Context<Self>) {
        let b = self.grid_bounds();
        let Some(frame) = window::give_back(&id, cx) else { return };
        // Over the grid: there; elsewhere in the main window: its own place.
        let at = b.contains(&at).then_some(at);
        self.take_back(id, frame, at, cx);
    }

    /// "Close panel" in a panel window: the kind closes it as × does here
    /// (a chat's server first); then its window goes and its leaf with it.
    pub(crate) fn close_out(&mut self, id: PanelId, cx: &mut Context<Self>) {
        let close = kind_of(cx, &id.key).and_then(|k| k.close);
        let me = cx.entity().downgrade();
        let key = id.key.clone();
        let done = move |cx: &mut App| { let _ = me.update(cx, |w, cx| w.drop_out(&id, cx)); };
        match close {
            None => cx.defer(done),
            Some(close) => close(&key, cx, Box::new(move |ok, cx| if ok { cx.defer(done); })),
        }
    }

    /// Panel `id` is gone (closed, or its chat ended): its window closes, its leaf goes.
    fn drop_out(&mut self, id: &PanelId, cx: &mut Context<Self>) {
        drop(window::give_back(id, cx));
        if let Some(s) = self.out.get_mut(&id.project) { s.remove(&id.key); }
        let m = self.mosaic_for(&id.project);
        if let Some(l) = m.leaf_of(&id.key) { m.close(l); }
        self.save_project(&id.project.clone());
        window::changed(cx);
        cx.notify();
    }

    /// A remembered panel window opened again (window::restore): its frame
    /// out of the map (or made), its leaf left out of the layout.
    fn restore_out(&mut self, id: &PanelId, window: &mut Window, cx: &mut Context<Self>) -> Option<Entity<PanelFrame>> {
        let frame = match self.panes.remove(id) {
            Some(f) => f,
            None => { let host = Host::Workbench(cx.entity().downgrade()); make_panel(id, &self.stores, host, window, cx)? }
        };
        // (Its leaf gone meanwhile: it gets one where a new panel goes, for its way back.)
        if self.mosaic_for(&id.project).leaf_of(&id.key).is_none() { self.mosaic_for(&id.project).place(&id.key); self.save_project(&id.project.clone()); }
        self.out.entry(id.project.clone()).or_default().insert(id.key.clone());
        if self.full.as_deref() == Some(id.key.as_str()) && id.project == self.project { self.full = None; }
        self.laid = None;
        cx.notify();
        Some(frame)
    }

    /// Signed out with panel `id` in a window (S5): its leaf stays, its view goes.
    pub(crate) fn forget_out(&mut self, id: &PanelId, cx: &mut Context<Self>) {
        if let Some(s) = self.out.get_mut(&id.project) { s.remove(&id.key); }
        self.laid = None;
        cx.notify();
    }

    /// A launcher's pane becomes what it launched, in the launcher's own
    /// project (the open one's workbench, or another kept project's layout).
    pub fn replace_in(&mut self, project: &str, old: &str, new: &str, cx: &mut Context<Self>) {
        if project.is_empty() || project == self.project { return self.replace(old, new, cx); }
        self.protect.insert(new.to_string(), Instant::now());
        let m = self.mosaic_for(project);
        match m.leaf_of(old) {
            Some(l) => { if let Some(o) = m.leaf_of(new) { if o != l { m.close(o); } } let l = m.leaf_of(old).unwrap_or(l); m.assign(l, Some(new.to_string())); }
            None => { m.place(new); }
        }
        self.save_project(project);
        cx.notify();
    }

    /// A panel, made the first time it is laid out (in a handler: the layout
    /// pass that found it, before its frame is drawn).
    fn pane(&mut self, key: &str, window: &mut Window, cx: &mut Context<Self>) -> Option<Entity<PanelFrame>> {
        let id = self.id_of(key);
        if !self.panes.contains_key(&id) {
            let host = Host::Workbench(cx.entity().downgrade());
            let p = make_panel(&id, &self.stores, host, window, cx)?;
            self.panes.insert(id.clone(), p);
        }
        self.panes.get(&id).cloned()
    }

    fn head_of(&self, key: &str, cx: &App) -> Option<Entity<PaneHead>> {
        self.panes.get(&self.id_of(key)).map(|p| p.read(cx).head.clone())
            .or_else(|| self.is_out(&self.project, key).then(|| window::frame_of(cx, key)).flatten().map(|f| f.read(cx).head.clone()))
    }

    /// What the host decides about a panel's header.
    fn frame_for(&mut self, leaf: u32, key: &str, pinned: bool, w: f32, full: bool) -> Frame {
        let out = self.out_here();
        let m = self.mosaic_ro();
        let (can_left, can_right) = (m.can_move(key, -1, &out), m.can_move(key, 1, &out));
        Frame { w, full, pinned, focused: self.focused == leaf, can_left, can_right, window: false }
    }

    fn pointer_move(&mut self, x: f32, y: f32, cx: &mut Context<Self>) {
        let Some(g) = &self.gutter else { return };
        let (split, a, b, a0, b0, total, d) = (g.split, g.a, g.b, g.a0, g.b0, g.total, if g.row { x } else { y } - g.from);
        self.mosaic().drag_pair(split, a, b, a0, b0, total, d);
        cx.notify();
    }

    fn pointer_up(&mut self, cx: &mut Context<Self>) {
        if self.gutter.take().is_some() { self.changed(cx); }
    }

    /// An empty leaf (the web's .mosaic-empty, emptyLeafHtml): 3 in, a 1 px
    /// dashed `line_2` edge, radius 12, `t3` 13; the message, the chips
    /// (small buttons), then Split right, Split down and Remove pane (small
    /// ghost buttons), 10 apart, centred. The split buttons over its top
    /// show while the pointer is on it (the web's .leaf-ctrls).
    fn empty_leaf(&self, id: u32, w: f32, open: &[String], cx: &mut Context<Self>) -> Div {
        // The chips wrap in a row at most 300 wide, centred (.me-chips).
        let mut chips = div().flex().flex_wrap().justify_center().gap(T::S_15).max_w(T::LEAF_CHIPS_W).mb(T::S_05);
        for (k, label) in empty_chips(open, crundi_shell::collaborator(cx)) {
            let icon = if k == "widget" { IconName::LayoutGrid } else { add_menu::icon_of(k) };
            let me = cx.entity();
            let tip = if k == "widget" { "Add a widget".to_string() } else { format!("Add {label}") };
            chips = chips.child(w::small_button(SharedString::from(format!("chip-{k}-{id}")), label, Some(icon), w::Kind::Default).tooltip(tip)
                .on_click(move |_, window, cx| Workbench::chip(&me, id, k, window, cx)));
        }
        let ghost = |key: &str, icon: IconName, label: &'static str| w::small_button(SharedString::from(format!("{key}-{id}")), label, Some(icon), w::Kind::Ghost).tooltip(label);
        let group: SharedString = format!("leaf-{id}").into();
        let ctrls = div().absolute().top(px(3.)).left(px((w / 2.0 - 23.5).max(0.0))).flex().gap(px(3.)).opacity(0.)
            .group_hover(group.clone(), |s| s.opacity(1.))
            .child(w::leaf_split(("lc-right", id), IconName::Columns2, "Split right").on_click(cx.listener(move |this, _, _, cx| { cx.stop_propagation(); this.split(id, false, cx); })))
            .child(w::leaf_split(("lc-down", id), IconName::Rows2, "Split down").on_click(cx.listener(move |this, _, _, cx| { cx.stop_propagation(); this.split(id, true, cx); })));
        // A double-click on it fills its split (the web's dblclick:
        // mosaicMaximizeLeaf).
        div().size_full().p(px(3.)).group(group)
            .on_mouse_down(MouseButton::Left, cx.listener(move |this, e: &MouseDownEvent, _, cx| if e.click_count == 2 { this.pane_maximize(id, cx); }))
            .child(
            div().size_full().rounded(T::R_PANEL).border_1().border_dashed().border_color(T::line_2()).overflow_hidden()
                .flex().flex_col().gap(T::S_25).items_center().justify_center().text_size(T::TX).text_color(T::t3())
                .child("Drop a panel here or launch a new one")
                .child(chips)
                .child(div().flex().items_center().gap(T::S_15)
                    .child(ghost("e-right", IconName::Columns2, "Split right").on_click(cx.listener(move |this, _, _, cx| this.split(id, false, cx))))
                    .child(ghost("e-down", IconName::Rows2, "Split down").on_click(cx.listener(move |this, _, _, cx| this.split(id, true, cx))))
                    .child(ghost("e-x", IconName::X, "Remove pane").on_click(cx.listener(move |this, _, _, cx| { this.mosaic().close(id); this.changed(cx); })))))
            .child(ctrls)
    }

    /// A panel in its leaf: its frame view, cached, told its frame (the
    /// frame and its header redraw only when theirs changed, F11: a focus
    /// change redraws two panels, not all). A notify while the window draws
    /// marks them dirty for this draw, before their cached elements are laid
    /// out, without asking for another frame.
    fn frame(&mut self, key: &str, f: Frame, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let Some(p) = self.pane(key, window, cx) else {
            return div().size_full().child(w::empty("Not built yet in the v2 client."));
        };
        p.update(cx, |p, cx| p.set_frame(f, cx));
        div().child(p.cached(StyleRefinement::default().size_full()))
    }

    /// While a pane moves, every leaf is outlined (1px dashed) and the one
    /// it would land on lit (2px accent), 2px inside its edge (the web's
    /// body.mosaic-cell-drag .mosaic-leaf outlines).
    fn drag_outline(&self, leaf: u32) -> Option<Div> {
        let d = self.drag?;
        let on = d.target == leaf && d.src != leaf;
        Some(div().absolute().inset(T::S_05).rounded(T::R_CARD).border_color(if on { T::accent() } else { T::line_2() })
            .when(on, |d| d.border_2()).when(!on, |d| d.border_1().border_dashed()))
    }
}

/// An empty pane's chips (the web's emptyLeafHtml): Terminal, the panels not
/// in the workbench yet (Notes always), Widget (the web's widgetsOn); a
/// collaborator is not offered the panels of the tabs he has no route to.
fn empty_chips(open: &[String], collab: bool) -> Vec<(&'static str, &'static str)> {
    let mut items: Vec<(&'static str, &'static str)> = vec![("terminal", "Terminal")];
    for (k, l) in [("files", "Files"), ("git", "Git"), ("kanban", "Kanban"), ("notes", "Notes"), ("mindmap", "Mindmap"), ("media", "Media"), ("factory", "Factory")] {
        if add_menu::hidden(k, collab) { continue; }
        if k == "notes" || !open.iter().any(|o| o == k) { items.push((k, l)); }
    }
    items.push(("widget", "Widget"));
    items
}

/// A "+" menu item (and the driver's "add-pane"): Terminal, a panel
/// ("files", "git", "kanban", "notes", "mindmap", "media", "factory"),
/// A new chat (or an empty shell) in a new panel of the open folder's workbench: once the workbench shows that folder
/// (a worktree just opened switches it on a later frame), a panel is placed and its launcher pressed, so the chat or
/// the terminal starts there as from the launcher's own button. Tried for a few frames, then left as a launcher.
/// Put the pane `key` in the open project's workbench and focus it, once the workbench shows that project (a project
/// just picked is laid out a frame later: done at once, it would land in the one left).
pub fn show_when_open(key: String, tries: u8, window: &mut Window, cx: &mut App) {
    const TRIES: u8 = 30;
    let open = crundi_shell::stores(cx).projects.read(cx).open.clone();
    let Some(wb) = workbench(cx) else { return };
    if wb.read(cx).project != open {
        if tries < TRIES { window.on_next_frame(move |window, cx| show_when_open(key, tries + 1, window, cx)); }
        return;
    }
    wb.update(cx, |w, cx| { w.place(&key, cx); w.focus_key(&key, cx); });
}

fn new_in_panel(chat: bool, tries: u8, window: &mut Window, cx: &mut App) {
    const TRIES: u8 = 30;
    let open = crundi_shell::stores(cx).projects.read(cx).open.clone();
    let Some(wb) = workbench(cx) else { return };
    if wb.read(cx).project != open {
        if tries < TRIES { window.on_next_frame(move |window, cx| new_in_panel(chat, tries + 1, window, cx)); }
        return;
    }
    let key = wb.update(cx, |w, cx| {
        let n = w.keys().iter().filter_map(|k| k.strip_prefix("pend:")?.parse::<u32>().ok()).max().unwrap_or(0) + 1;
        let key = format!("pend:{n}");
        w.place(&key, cx);
        w.focus_key(&key, cx);
        key
    });
    press_launcher(open, key, chat, 0, window, cx);
}

/// Press the launcher of panel `key` in `project` once it is made. (Launchers are found by key alone, and another
/// project's panel may have the same key: only this folder's is pressed.)
fn press_launcher(project: String, key: String, chat: bool, tries: u8, window: &mut Window, cx: &mut App) {
    match launcher::find(&key, cx).filter(|l| l.read(cx).project() == project) {
        // A chat makes a chat and a terminal a terminal: no panel that asks which, nor which conversation.
        Some(l) => l.update(cx, |l, cx| if chat { l.chat_new(cx) } else { l.terminal(launcher::LaunchKind::Shell, window, cx) }),
        None if tries < 30 => window.on_next_frame(move |window, cx| press_launcher(project, key, chat, tries + 1, window, cx)),
        None => {}
    }
}

/// Panel ("widget" or "panel"), "fit", or "layout:<preset>". The workbench
/// tab comes forward, as the web's; a panel already in it is refused with
/// the web's words (Notes and Panel open many).
pub fn add_pane(kind: &str, window: &mut Window, cx: &mut App) {
    let stores = crundi_shell::stores(cx);
    if stores.projects.read(cx).open.is_empty() { return w::toast(window, cx, "Select a project first", w::Toast::Error); }
    stores.nav.update(cx, |n, cx| n.show_tab("workbench", cx));
    let wb = workbench(cx);
    if kind == "fit" { if let Some(wb) = wb { wb.update(cx, |w, cx| w.fit(window, cx)); } return; }
    if let Some(p) = kind.strip_prefix("layout:") { if let Some(wb) = wb { let p = p.to_string(); wb.update(cx, |w, cx| w.preset(&p, cx)); } return; }
    let kind = if kind == "panel" { "widget" } else { kind };
    if add_menu::hidden(kind, stores.projects.read(cx).collaborator()) { return; }
    if kind == "terminal" {
        if !crundi_shell::run_action(&stores, "wb-chip:terminal", window, cx) { if let Some(wb) = wb { wb.update(cx, |w, cx| w.add_launcher(cx)); } }
        return;
    }
    if kind != "notes" && kind != "widget" {
        let key = format!("panel:{kind}");
        // In a window of its own: raised, never opened twice (3.4).
        if window::raise(cx, &stores.projects.read(cx).open.clone(), &key) { return; }
        if wb.is_some_and(|wb| wb.update(cx, |w, _| w.keys().contains(&key))) {
            let label = add_menu::ITEMS.iter().find(|i| i.0 == kind).map(|i| i.1).unwrap_or(kind);
            return w::toast(window, cx, format!("{label} is already in the workbench"), w::Toast::Info);
        }
    }
    crundi_shell::run_action(&stores, &format!("wb-chip:{kind}"), window, cx);
}

impl Render for Workbench {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crundi_core::driver::rendered("workbench");
        self.sf = window.scale_factor();
        self.window = Some(window.window_handle());
        if !self.project.is_empty() { self.ensure_launcher(); }
        let laid = self.laid();
        let (gw, ah) = (laid.gw, self.area.1);
        let (leaves, gutters) = (&laid.leaves, &laid.gutters);
        let open: Vec<String> = leaves.iter().filter_map(|l| l.key.as_deref()).filter_map(|k| k.strip_prefix("panel:").map(|r| r.split(':').next().unwrap_or("").to_string())).collect();
        // Panes no longer laid out drop their views.
        let keys: Vec<String> = leaves.iter().filter_map(|l| l.key.clone()).collect();
        // (A kept project's panels stay as they stand, its layout's: redesign-8-2.md 7.2.
        // A project let go drops them at once: `init`'s on_release.)
        let project = self.project.clone();
        let kept = crundi_shell::keep::kept(cx);
        let layouts = &self.layouts;
        self.panes.retain(|k, _| if k.project == project { keys.contains(&k.key) } else { kept.contains(&k.project) && layouts.get(&k.project).is_some_and(|m| m.leaf_of(&k.key).is_some()) });
        let me = cx.entity();
        let (me2, origin) = (me.downgrade(), self.origin.clone());
        let measure = canvas(
            move |b, _, cx| {
                let a = (f32::from(b.size.width), f32::from(b.size.height));
                origin.set((f32::from(b.origin.x), f32::from(b.origin.y)));
                // (After the frame: a notify while drawing would not draw again.)
                if me.read(cx).area != a { let me = me.clone(); cx.defer(move |cx| me.update(cx, |this, cx| { this.area = a; cx.notify(); })); }
            },
            // A pane being moved: the pointer anywhere in the window (a
            // check of two fields while nothing is pressed).
            move |_, _, window, _| {
                let m = me2.clone();
                window.on_mouse_event(move |e: &MouseMoveEvent, phase, window, cx| if phase == DispatchPhase::Bubble {
                    let Some(m) = m.upgrade() else { return };
                    // A panel let go outside its own window on Wayland: the
                    // first pointer here is where it was let go (3.4, W1).
                    if window::dock_waiting(cx) { if let Some(id) = window::take_dock(cx) { let at = e.position; m.update(cx, |this, cx| this.dock(id, at, cx)); } }
                    if m.read(cx).press.is_none() { return; }
                    if e.pressed_button != Some(MouseButton::Left) { m.update(cx, |this, cx| { this.press = None; if this.drag.take().is_some() { this.ghost = None; cx.notify(); } }); return; }
                    let vp = window.viewport_size();
                    m.update(cx, |this, cx| this.drag_move(f32::from(e.position.x), f32::from(e.position.y), vp, cx));
                });
                let m = me2.clone();
                window.on_mouse_event(move |e: &MouseUpEvent, phase, window, cx| if phase == DispatchPhase::Bubble && e.button == MouseButton::Left {
                    let Some(m) = m.upgrade() else { return };
                    if m.read(cx).press.is_none() { return; }
                    m.update(cx, |this, cx| this.drag_end(f32::from(e.position.x), f32::from(e.position.y), window, cx));
                });
                // Esc ends a drag (3.4): the pane stays where it was.
                let m = me2.clone();
                window.on_key_event(move |e: &KeyDownEvent, phase, _, cx| if phase == DispatchPhase::Capture && e.keystroke.key == "escape" {
                    let Some(m) = m.upgrade() else { return };
                    if m.read(cx).drag.is_none() { return; }
                    cx.stop_propagation();
                    m.update(cx, |this, cx| { this.press = None; this.edge = None; this.drag = None; this.ghost = None; cx.notify(); });
                });
            },
        ).absolute().size_full();
        // No project: the web's empty workbench (3.12, .shl-empty); the shell
        // shows Info with only the server's tabs, but a workbench asked for
        // all the same says this.
        if self.project.is_empty() {
            let s = self.stores.clone();
            return div().id("workbench").relative().size_full().child(measure).child(
                div().size_full().flex().flex_col().items_center().justify_center().gap(T::S_2).p(T::S_6)
                    .child(div().flex().text_color(T::t3()).child(w::icon(IconName::Terminal, T::IC_EMPTY)))
                    .child(div().text_size(T::TX).text_color(T::t2()).child("Select a project to open the workbench"))
                    .child(div().mt(T::S_2).text_size(T::TX_META).text_color(T::t3()).child("Or add a new project"))
                    .child(w::icon_label_button("wb-add-project", IconName::Plus, "Add project")
                        .on_click(move |_, window, cx| { crundi_shell::run_action(&s, "add-project", window, cx); })))
                .into_any_element();
        }
        // Full screen: that pane alone, over the whole window (the web's
        // .pane-full: fixed, inset 0), the grid not drawn under it.
        if let Some(full) = self.full.clone() {
            let leaf = leaves.iter().find(|l| l.key.as_deref() == Some(full.as_str())).map(|l| (l.id, l.pinned));
            if let Some((id, pinned)) = leaf {
                let vp = window.viewport_size();
                let f = self.frame_for(id, &full, pinned, f32::from(vp.width), true);
                let pane = self.frame(&full, f, window, cx).size_full();
                // On bg0 (Panels); Esc leaves when nothing else used it.
                let cover = deferred(anchored().position(point(px(0.), px(0.))).child(
                    div().id("pane-full").occlude().w(vp.width).h(vp.height).bg(T::bg0()).track_focus(&self.full_focus)
                        .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| if e.keystroke.key == "escape" && this.full_esc(cx) { cx.stop_propagation(); }))
                        .child(pane)));
                return div().id("workbench").relative().size_full().child(measure).child(cover).into_any_element();
            }
            self.full = None;
        }
        // T7: a new or focused pane comes wholly into view in the strip. A
        // narrower area (the drawer opened) keeps the scroll as it stands,
        // the panes at their floor running on past the right edge (the web's
        // #term-grid), so none slides off to the left.
        let aw = self.area.0;
        if aw > 0. && self.drag.is_none() && self.revealed != Some(self.focused) {
            if let Some(l) = leaves.iter().find(|l| l.id == self.focused) {
                self.revealed = Some(self.focused);
                let off = -f32::from(self.scroll.offset().x);
                let to = if l.x < off { l.x } else if l.x + l.w > off + aw { (l.x + l.w - aw).min(l.x) } else { off };
                let to = to.clamp(0., (gw - aw).max(0.));
                if (to - off).abs() > 0.5 { self.scroll.set_offset(point(px(-to), self.scroll.offset().y)); }
            }
        }
        // T7: the strip's own scrollbar (the web's #term-grid overflow-x).
        let hbar = {
            let (sc, me) = (self.scroll.clone(), cx.entity().downgrade());
            w::scrollbar("wb-hbar", false, aw, gw, -f32::from(self.scroll.offset().x), px(0.), window, cx, move |x, _, cx| {
                let max = f32::from(sc.max_offset().x);
                sc.set_offset(point(px(-x.clamp(0., max)), sc.offset().y));
                if let Some(m) = me.upgrade() { m.update(cx, |_, cx| cx.notify()); }
            })
        };
        let mut grid = div().relative().w(px(gw)).h(px(ah));
        for l in leaves {
            let id = l.id;
            // The leaf is the pane's panel itself (one element less per pane).
            let leaf = match &l.key {
                Some(k) => {
                    let f = self.frame_for(id, k, l.pinned, l.w, false);
                    self.frame(k, f, window, cx)
                }
                None => self.empty_leaf(id, l.w, &open, cx),
            };
            grid = grid.child(leaf.id(("leaf", id)).absolute().left(px(l.x)).top(px(l.y)).w(px(l.w)).h(px(l.h))
                .children(self.drag_outline(id))
                .on_mouse_down(MouseButton::Left, cx.listener(move |this, _, _, cx| this.focus_pane(id, cx))));
        }
        // A gutter (the web's .mosaic-gutter): a 1px line_2 line at its
        // centre, t3 under the pointer and on every gutter while one is
        // dragged; a locked one (a pinned pane beside it) at 0.4, not-allowed.
        let resizing = self.gutter.is_some();
        for (n, g) in gutters.iter().enumerate() {
            let (split, a, b, row, span, locked) = (g.split, g.a, g.b, g.dir == Dir::Row, g.span, g.locked);
            let group: SharedString = format!("gutter-{n}").into();
            let mid = crundi_core::mosaic::GUTTER / 2. - 0.5;
            let line = div().absolute().bg(if resizing { T::t3() } else { T::line_2() })
                .when(row, |d| d.top_0().bottom_0().left(px(mid)).w(px(1.)))
                .when(!row, |d| d.left_0().right_0().top(px(mid)).h(px(1.)))
                .when(locked, |d| d.opacity(0.4))
                .when(!locked, |d| d.group_hover(group.clone(), |s| s.bg(T::t3())));
            grid = grid.child(div().id(("gutter", n)).group(group).absolute().left(px(g.x)).top(px(g.y)).w(px(g.w)).h(px(g.h)).child(line)
                .when(locked, |d| d.cursor_not_allowed())
                .when(!locked, |d| d.when(row, |d| d.cursor_col_resize()).when(!row, |d| d.cursor_row_resize()))
                .on_mouse_down(MouseButton::Left, cx.listener(move |this, e: &MouseDownEvent, _, cx| {
                    cx.stop_propagation();
                    if locked { return; }
                    if e.click_count == 2 { this.mosaic().even_pair(split, a, b); return this.changed(cx); }
                    let (a0, b0) = this.mosaic().pair_shares(split, a, b).unwrap_or((50., 50.));
                    let from = f32::from(if row { e.position.x } else { e.position.y });
                    this.gutter = Some(GutterDrag { split, a, b, a0, b0, total: span - crundi_core::mosaic::GUTTER, row, from });
                })));
        }
        // The card that follows the pointer while a pane moves (it places
        // itself: a move redraws it alone).
        let card = self.drag.and(self.ghost.clone()).map(|g| g.cached(StyleRefinement::default().absolute().top_0().left_0().size_0()));
        div().id("workbench").relative().size_full()
            .child(measure)
            .when(self.drag.is_some(), |d| d.cursor_grabbing())
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| if this.gutter.is_some() { this.pointer_move(f32::from(e.position.x), f32::from(e.position.y), cx) }))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, _, _, cx| this.pointer_up(cx)))
            // A card, an idea, a file dragged near the grid's left or right
            // edge scrolls it (the web's wbAutoScroll on #term-grid), so an
            // off-screen pane can be reached.
            // While a pane is moved (the edge scroll's ticks), the grid's clip
            // is a wide clip (GPUI patch (e), PATCH.md): a pane body coming
            // into view across its edge was recorded whole (a grid's width
            // past each side), so it is replayed moved, not drawn again on
            // every tick (F213). Not otherwise: a pane partly in view would
            // replay all of its body on every frame.
            .child(w::edge_scroll::<w::RefDrag>(div().id("wb-grid"), w::Scroller::Handle(self.scroll.clone()), true, false, cx.entity_id()).size_full().overflow_x_scroll()
                .when(self.drag.is_some(), |d| d.wide_clip(size(px(self.area.0.max(0.)), px(0.)))).track_scroll(&self.scroll).child(grid))
            .children(hbar)
            .children(card)
            .into_any_element()
    }
}

/// The person's panel windows opened again, once the projects are known
/// (window::restore does it once per sign-in): each still there, its kind
/// registered, its chat or terminal still running.
fn restore_windows(cx: &mut App) {
    let Some(st) = crundi_shell::try_stores(cx) else { return };
    // (After the lock's state is known: a client started locked opens none, S4.)
    if !st.session.read(cx).signed_in() || st.projects.read(cx).list.is_empty() || !crundi_shell::gate::lock_known(cx) { return; }
    let (Some(wb), Some(main)) = (workbench(cx), crundi_shell::main_window(cx)) else { return };
    let p = st.projects.read(cx);
    let projects: Vec<String> = p.list.iter().map(|x| x.alias.clone()).collect();
    let running: HashSet<String> = p.terminals.iter().filter_map(|t| t.get("id").and_then(|i| i.as_str()).map(String::from)).collect();
    let kinds: Vec<&'static str> = cx.try_global::<Kinds>().map(|k| k.0.iter().map(|k| k.prefix).collect()).unwrap_or_default();
    let exists = move |e: &crundi_core::panel_windows::Entry| {
        if !projects.contains(&e.project) || e.key.starts_with("pend:") || !kinds.iter().any(|p| e.key.starts_with(p)) { return false; }
        match e.key.strip_prefix("live:").or_else(|| e.key.strip_prefix("term:")) { Some(id) => running.contains(id), None => true }
    };
    window::restore(exists, move |id, cx| main.update(cx, |_, window, cx| wb.update(cx, |w, cx| w.restore_out(id, window, cx))).ok().flatten(), cx);
}

/// A project removed, or access to it taken away (3.6, S8): its panel
/// windows close, and the main window says why.
fn projects_gone(cx: &mut App) {
    let Some(st) = crundi_shell::try_stores(cx) else { return };
    let p = st.projects.read(cx);
    if p.list.is_empty() { return; }
    let collab = p.collaborator();
    let gone: Vec<(PanelId, String)> = window::all(cx).into_iter().filter(|(id, _)| !p.list.iter().any(|x| x.alias == id.project)).map(|(id, _)| (id, String::new())).collect();
    for (id, _) in gone {
        let title = window::frame_of(cx, &id.key).map(|f| f.read(cx).head.read(cx).title_now(cx)).unwrap_or_else(|| "A panel".into());
        drop(window::give_back(&id, cx));
        if let Some(w) = workbench(cx) { w.update(cx, |w, cx| w.forget_out(&id, cx)); }
        let why = if collab { format!("{title} closed: you no longer have access to {}.", id.project) } else { format!("{title} closed: {} is no longer there.", id.project) };
        crundi_shell::toast(cx, why, w::Toast::Info);
    }
}

/// T7: a scroll that goes sideways (more across than down; Shift and the
/// wheel, as a browser).
pub fn sideways(e: &ScrollEvent, window: &Window) -> bool {
    let d = e.delta.pixel_delta(window.line_height());
    if e.modifiers.shift && d.x == px(0.) { return d.y != px(0.); }
    d.x.abs() > d.y.abs()
}

/// The workbench tab and its "+" (the area's registration).
pub fn init(cx: &mut App) {
    // A project let go: its panels' views go (its layout and place stay, in session.json).
    crundi_shell::keep::on_release(cx, |p, cx| if let Some(w) = workbench(cx) { w.update(cx, |w, _| w.panes.retain(|k, _| k.project != p)); });
    // Panel windows (window.rs): the gate closes and opens them (3.8); the
    // session's change moves the shell's part of it; sign-in opens the
    // person's again (3.5); a project gone closes its own (3.6).
    // (The restore deferred: the gate moves in the desktop's pump, inside
    // the main window's update, and the restore makes frames in it.)
    crundi_shell::gate::on_change(cx, |cx| { window::sync_gate(cx); cx.defer(restore_windows); });
    // At quitting the list is written as it stands (3.5).
    cx.on_app_quit(|cx| { window::save_now(cx); async {} }).detach();
    if let Some(st) = crundi_shell::try_stores(cx) {
        cx.observe(&st.session, |se, cx| {
            if !se.read(cx).signed_in() { window::signed_out(cx); crundi_shell::gate::forget_known(cx); }
            window::sync_gate(cx);
            restore_windows(cx);
        }).detach();
        cx.observe(&st.projects, |_, cx| { projects_gone(cx); restore_windows(cx); }).detach();
    }
    // A new pane's launcher (F18): the workbench's own kind.
    register_kind(cx, PaneKind {
        prefix: "pend:",
        chat: false,
        make: Rc::new(|id, _, window, cx| {
            let id = id.clone();
            PaneParts {
                body: { let v = cx.new(|cx| launcher::Launcher::new(&id, window, cx)); Rc::new(move |_| v.clone().cached(StyleRefinement::default().size_full()).into_any_element()) },
                info: Rc::new(|_| HeadInfo { title: "New panel".into(), long: String::new(), state: String::new() }),
                watch: Box::new(|_| vec![]),
            }
        }),
        close: None,
        zoom: None,
    });
    // The "+" menu: a layer over the window (it shows over any tab).
    add_menu::init(cx);
    crundi_shell::register(cx, crundi_shell::Area::new("workbench")
        .tab("workbench", |stores, window, cx| {
            let w = cx.new(|cx| Workbench::new(stores.clone(), cx));
            // The kinds' areas place their panes now that there is a workbench
            // (the chats the state listed before it was made), and the
            // remembered panel windows open (3.5: the sign-in, the projects
            // and the lock's state may all have come before it).
            let (s, h) = (stores.clone(), window.window_handle());
            cx.defer(move |cx| { let _ = h.update(cx, |_, window, cx| { crundi_shell::run_action(&s, "workbench-ready", window, cx); parked::sync(&s, cx); }); restore_windows(cx); });
            w.into()
        })
        // The project bar's "+" (F77).
        .action("add-menu", |_, window, cx| add_menu::toggle(window, cx))
        // A worktree's menu (next-4.md E): New chat, New terminal, in a new panel of the folder just opened.
        .action("wb-new-chat", |_, window, cx| new_in_panel(true, 0, window, cx))
        .action("wb-new-shell", |_, window, cx| new_in_panel(false, 0, window, cx))
        .on_project(|_, alias, cx| if let Some(w) = workbench(cx) { w.update(cx, |w, cx| w.set_project(alias, cx)); })
        // Ctrl K's Panels: a panel picked comes forward, focused and in view.
        .jump(|_, cx| workbench(cx).map(|w| w.read(cx).jump_items(cx)).unwrap_or_default(), |stores, go, _, cx| {
            let crundi_core::jump::Go::Panel(key) = go else { return false };
            let Some(w) = workbench(cx) else { return false };
            stores.nav.update(cx, |n, cx| n.show_tab("workbench", cx));
            let k = key.clone();
            // In a window of its own: that window comes forward (3.4).
            let project = w.read(cx).project.clone();
            if window::raise(cx, &project, &k) { return true; }
            w.update(cx, |w, cx| { if w.full.as_deref().is_some_and(|f| f != k) { w.full = None; } if let Some(l) = w.mosaic_ro().leaf_of(&k) { w.focus_pane(l, cx); } });
            true
        })
        // The driver's head and leaf actions, as a person's clicks: ×
        // (twice: the first arms "Sure?"), split, A- / A+, an empty leaf's
        // chip, full screen, pin, the double-click's maximise, a rename, the
        // narrow head's "…", the "+" menu and its items (add-pane).
        .test_ui(|_, name, a, window, cx| {
            let s = |i: usize| a.get(i).cloned().unwrap_or_default();
            match name {
                "add-menu" => { add_menu::set_open(s(0) != "false", window, cx); return Some(serde_json::json!({ "ok": true })); }
                "add-pane" => { add_pane(&s(0), window, cx); return Some(serde_json::json!({ "ok": true })); }
                // A launcher's buttons as pressed (its pane key: chat, shell,
                // terminal) and its Runs on ("" this server, or a PC's where).
                "launcher-press" | "launcher-place" => {
                    let l = launcher::find(&s(0), cx)?;
                    let what = s(1);
                    l.update(cx, |l, cx| match (name, what.as_str()) {
                        ("launcher-place", at) => l.pick_place(at, cx),
                        (_, "chat") => l.chat(cx),
                        (_, "shell") => l.terminal(launcher::LaunchKind::Shell, window, cx),
                        _ => l.terminal(launcher::LaunchKind::Terminal, window, cx),
                    });
                    return Some(serde_json::json!({ "ok": true }));
                }
                // Bring changes back for chat (or terminal) s(0) on PC s(1).
                "pull-open" => { pull::open(&s(0), &s(1), window, cx); return Some(serde_json::json!({ "ok": true })); }
                // Its buttons: tick <i>:<true|false>, bring [all], cancel, again, close.
                "pull-act" => { let ok = pull::act(&s(0), &s(1), window, cx); return Some(serde_json::json!({ "ok": ok })); }
                _ => {}
            }
            let w = workbench(cx)?;
            let leaf_of = |w: &Entity<Workbench>, key: &str, cx: &mut App| -> Option<u32> { if let Ok(n) = key.parse::<u32>() { return Some(n); } w.update(cx, |w, _| w.mosaic().leaf_of(key)) };
            let head_at = |w: &Entity<Workbench>, key: &str, cx: &mut App| -> Option<Entity<PaneHead>> {
                // (By its key: a panel in a window of its own is laid out nowhere here.)
                if key.parse::<u32>().is_err() { return w.read(cx).head_of(key, cx); }
                let l = leaf_of(w, key, cx)?;
                w.update(cx, |w, cx| w.key_of(l).and_then(|k| w.head_of(&k, cx)))
            };
            match name {
                // × as pressed (a chat's or a terminal's arms "Sure?" first).
                "pane-close" => { let h = head_at(&w, &s(0), cx)?; h.update(cx, |h, cx| h.press_close(window, cx)); }
                "pane-split" => { let l = leaf_of(&w, &s(0), cx)?; let down = s(1) == "true" || s(1) == "down"; w.update(cx, |w, cx| w.split(l, down, cx)); }
                "pane-zoom" => { let l = leaf_of(&w, &s(0), cx)?; let d: i32 = s(1).parse().unwrap_or(0); w.update(cx, |w, cx| w.pane_zoom(l, d, cx)); }
                "pane-full" => { let l = leaf_of(&w, &s(0), cx)?; w.update(cx, |w, cx| w.pane_full(l, window, cx)); }
                "pane-move" => { let h = head_at(&w, &s(0), cx)?; let act = if s(1) == "left" || s(1) == "-1" { HeadAct::MoveLeft } else { HeadAct::MoveRight }; h.update(cx, |h, cx| h.host_act(act, window, cx)); }
                "pane-esc" => { w.update(cx, |w, cx| w.full_esc(cx)); }
                // A press on a pane: it is the focused one.
                "pane-focus" => { let l = leaf_of(&w, &s(0), cx)?; w.update(cx, |w, cx| w.focus_pane(l, cx)); }
                "pane-size" => { let h = head_at(&w, &s(0), cx)?; h.update(cx, |h, cx| h.open_size(window, cx)); }
                "pane-pin" => { let l = leaf_of(&w, &s(0), cx)?; w.update(cx, |w, cx| w.pane_pin(l, cx)); }
                "pane-maximize" => { let l = leaf_of(&w, &s(0), cx)?; w.update(cx, |w, cx| w.pane_maximize(l, cx)); }
                "pane-rename" => { let h = head_at(&w, &s(0), cx)?; let t = s(1); h.update(cx, |h, cx| h.rename_to(&t, cx)); }
                "pane-menu" => { let h = head_at(&w, &s(0), cx)?; if s(1) != "false" { h.update(cx, |h, cx| h.open_more(window, cx)); } else { w::menu_close(window, cx); } }
                "leaf-chip" => { let l: u32 = s(0).parse().ok()?; let k = s(1); Workbench::chip(&w, l, &k, window, cx); }
                // Panel windows (window.rs): out by the row, out by a drag let
                // go outside the window, back as let go over the workbench at
                // (x, y) of the main window (the icon's drag, W1).
                "pane-out" => { let h = head_at(&w, &s(0), cx)?; h.update(cx, |h, cx| h.host_act(HeadAct::OwnWindow, window, cx)); }
                "pane-drop-out" => { let k = s(0); w.update(cx, |w, cx| w.drop_at(&k, point(px(-40.), px(-40.)), window, cx)); }
                "win-dock" => {
                    let (k, x, y) = (s(0), s(1).parse::<f32>().ok()?, s(2).parse::<f32>().ok()?);
                    let id = w.read(cx).id_of(&k);
                    w.update(cx, |w, cx| { if let Some(f) = window::give_back(&id, cx) { w.take_back(id, f, Some(point(px(x), px(y))), cx); } });
                }
                // The window's own buttons, as pressed.
                "win-max" | "win-min" => {
                    let h = window::window_of(cx, &w.read(cx).project.clone(), &s(0))?;
                    let max = name == "win-max";
                    let _ = h.update(cx, |_, win, _| if max { crundi_shell::winctl::toggle_maximize(win) } else { win.minimize_window() });
                }
                // The open project's layout as given (a saved Mosaic's JSON):
                // the picture pairs lay the workbench out as the web's.
                "wb-layout" => { let m: Mosaic = serde_json::from_str(&s(0)).ok()?; w.update(cx, |w, cx| { w.full = None; *w.mosaic() = m; w.changed(cx); }); }
                _ => return None,
            }
            Some(serde_json::json!({ "ok": true }))
        })
        .state(|stores, _, cx| {
            let add = add_menu::props(cx);
            let last = launcher::last_mode(&stores.projects.read(cx).open);
            let (launchers, pull) = (launcher::props(cx), pull::props(cx));
            let Some(w) = workbench(cx) else { return serde_json::json!({ "addMenu": add, "launchLast": last, "launchers": launchers, "pull": pull }) };
            let (keys, focused, heads, head_props, leaves, full, drag, grid) = w.update(cx, |w, cx| {
                let mut heads: serde_json::Map<String, serde_json::Value> = w.panes.iter().filter_map(|(k, p)| p.read(cx).head.read(cx).drawn_title().map(|t| (k.key.clone(), t.into()))).collect();
                let mut props: serde_json::Map<String, serde_json::Value> = w.panes.iter().map(|(k, p)| (k.key.clone(), p.read(cx).head.read(cx).props(cx))).collect();
                // (The open project's panels in a window of their own: their heads there.)
                for k in w.out_here() {
                    let Some(h) = w.head_of(&k, cx) else { continue };
                    if let Some(t) = h.read(cx).drawn_title() { heads.insert(k.clone(), t.into()); }
                    props.insert(k, h.read(cx).props(cx));
                }
                let rects = w.leaves();
                let leaves: Vec<serde_json::Value> = rects.iter().map(|l| {
                    let (x, y, lw, lh) = w.window_rect(l);
                    let armed = l.key.as_ref().and_then(|k| w.head_of(k, cx)).is_some_and(|h| h.read(cx).armed());
                    let narrow = l.w < 360.;
                    serde_json::json!({ "id": l.id, "key": l.key, "armed": armed, "pinned": l.pinned, "narrow": narrow, "x": x, "y": y, "w": lw, "h": lh })
                }).collect();
                let drag = w.drag.map(|d| serde_json::json!({ "src": d.src, "target": d.target }));
                let b = w.grid_bounds();
                let grid = serde_json::json!({ "x": f32::from(b.origin.x), "y": f32::from(b.origin.y), "w": f32::from(b.size.width), "h": f32::from(b.size.height),
                    "scroll": -f32::from(w.scroll.offset().x), "max": f32::from(w.scroll.max_offset().x), "edge": w.edge.is_some() });
                // Each panel's frame by its key (the same ids after a switch
                // and back: the project's panels kept as they stood, P2d).
                let ids: serde_json::Map<String, serde_json::Value> = w.panes.iter().filter(|(k, _)| k.project == w.project).map(|(k, p)| (k.key.clone(), p.entity_id().as_u64().into())).collect();
                let out: Vec<String> = { let mut v: Vec<String> = w.out_here().into_iter().collect(); v.sort(); v };
                (w.keys_here(), w.focused_key(), heads, props, leaves, w.full.clone(), drag, (grid, ids, out))
            });
            let (grid, pane_ids, out) = grid;
            let ghost = w.read(cx).ghost.as_ref().map(|g| { let g = g.read(cx); serde_json::json!({ "out": g.out, "title": g.title.to_string() }) });
            // "heads": each pane head's title as it last drew it (F29);
            // "headProps": its tags, buttons, lock, "…" menu and rename box;
            // "leaves": every leaf (empty ones too), its pane, its ×'s
            // "Sure?", pinned, narrow, its rect in the window; "full": the
            // pane over the window; "drag": a pane being moved; "addMenu":
            // the "+" menu; "launchLast": the launcher's last-used mode;
            // "grid": the grid's box in the window, its sideways scroll and
            // its most, and the edge ramp running (F181); "launchers": each
            // launcher's Runs on, busy button and words; "pull": Bring changes
            // back's dialog.
            // "out": the open project's panels in a window of their own;
            // "panelWindows": every panel window (window::props); "ghost":
            // the drag's card, and whether it reads "Let go to open in its own window".
            serde_json::json!({ "panes": keys, "focusedPane": focused, "heads": heads, "headProps": head_props, "leaves": leaves, "full": full, "drag": drag, "grid": grid, "addMenu": add, "launchLast": last, "launchers": launchers, "pull": pull, "paneIds": pane_ids,
                "out": out, "panelWindows": window::props(cx), "ghost": ghost })
        }));
    // Parked terminals (P2e): after this area, before the terminals' own.
    parked::init(cx);
}

#[cfg(test)]
mod tests {
    use super::empty_chips;
    #[test]
    fn chips_leave_out_what_is_open() {
        let chips = empty_chips(&["git".into(), "notes".into()], false);
        assert!(!chips.iter().any(|(k, _)| *k == "git"));
        assert!(chips.iter().any(|(k, _)| *k == "notes"));
        assert_eq!(chips.first().unwrap().1, "Terminal");
        assert_eq!(chips.last().unwrap().1, "Widget");
    }

    #[test]
    fn a_collaborator_is_offered_by_shells_list() {
        // Shell's list decides (cloud job R puts Notes in it, as the web's):
        // a panel shows when its tab does; Factory is the Factories tab's.
        let chips = empty_chips(&[], true);
        let menu: Vec<&str> = crate::add_menu::items(true).iter().map(|i| i.0).collect();
        for (kind, tab) in [("notes", "notes"), ("factory", "factories"), ("kanban", "kanban"), ("files", "files")] {
            assert_eq!(chips.iter().any(|(k, _)| *k == kind), !crundi_shell::collab_hidden(tab), "{kind}'s chip");
            assert_eq!(menu.contains(&kind), !crundi_shell::collab_hidden(tab), "{kind} in the menu");
        }
        assert!(!menu.contains(&"factory") && menu.contains(&"terminal") && menu.contains(&"widget"));
        assert!(chips.iter().any(|(k, _)| *k == "terminal") && chips.iter().any(|(k, _)| *k == "widget"));
        assert_eq!(crate::add_menu::items(false).len(), crate::add_menu::ITEMS.len());
    }
}
