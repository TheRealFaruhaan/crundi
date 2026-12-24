//! The Mind map's views: the host that places the cached leaves (the tab, or
//! a workbench pane), the canvas and what is drawn on it: the ideas, the
//! links, the "add idea" boxes, the box an idea is typed in, the ring the
//! keyboard moves, a drag's clone. Zoom scales every size on the canvas by
//! M.zoom (GPUI has no transforms).
//!
//! How it is built (ARCHITECTURE.md rules 3, 4 and 6): a host (the tab, or a
//! workbench pane) places cached leaves side by side: `Msg` (loading, an
//! error, no ideas; its notify re-lays the host out), `Toolbar`, `Dots` (the
//! canvas's dotted ground: it does not move, so it is drawn once) and
//! `MapView`, which pans itself (its own `Pan`): its frame (the handlers, the
//! scrollbars) around `MapContent`, which draws only the ideas and links that
//! cross the view and a margin around it. The frame's clip is a wide clip
//! (GPUI patch (e), PATCH.md): a pan or a wheel that stays within the margin
//! of where the content last rendered moves the content's last frame,
//! replayed; one past it renders the content again, about the new view.

use super::*;
use crundi_core::driver::rendered;
use crundi_theme::{IconName, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use std::{collections::HashMap, rc::Rc};

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Mode { Normal, Open, Editing }

/// An idea's words wrap past two lines (it opens up under the pointer).
pub(super) fn clamped(text: &str, z: f32, window: &Window) -> bool {
    if text.is_empty() { return false; }
    let font = Font { family: T::UI_FONT.into(), weight: T::W_SEMIBOLD, ..crundi_theme::ui_font() };
    let run = TextRun { len: text.len(), font, color: T::text(), background_color: None, underline: None, strikethrough: None };
    let wrap = T::MINDMAP_NODE * z - T::SP_10 * z * 2. - T::SP_2;
    window.text_system().shape_text(SharedString::from(text.to_string()), T::TEXT_13 * z, &[run], Some(wrap), None)
        .map(|ls| ls.iter().map(|l| l.wrap_boundaries.len() + 1).sum::<usize>() > 2).unwrap_or(false)
}

pub(super) fn glow() -> Vec<BoxShadow> { vec![BoxShadow::new(px(0.), px(0.), T::accent_edge()).blur_radius(T::SP_10)] }

pub(super) fn lift() -> Vec<BoxShadow> { vec![BoxShadow::new(px(0.), T::SP_12, T::scrim()).blur_radius(T::SP_32)] }

/// The height of a box as drawn, reported for the layout (unscaled).
pub(super) fn measure(id: String, z: f32) -> impl IntoElement {
    canvas(move |b, _, cx| super::measured(&id, f32::from(b.size.height) / z, cx), |_, _, _, _| {}).absolute().top_0().left_0().size_full()
}

/// A meta chip (.mm-chip): link (green), missing (muted), scope (accent),
/// inherited (muted, dashed), note (secondary), unsaved (red). The web's emoji are flat icons.
pub(super) fn meta_chip(id: String, kind: &str, text: &str, todo: i32, tip: &str, z: f32, live: bool) -> AnyElement {
    let fg = match kind { "link" => T::green(), "scope" => T::accent_hover(), "note" => T::text_secondary(), "unsaved" => T::red(), _ => T::text_muted() };
    let bg = match kind { "link" => T::green_dim(), "unsaved" => T::red_dim(), "scope" => T::accent_dim(), _ => T::bg_tertiary() };
    let icon = match kind { "link" | "missing" => Some(IconName::Link), "scope" => Some(IconName::Folder), "note" => Some(IconName::StickyNote), "unsaved" => Some(IconName::RefreshCw), _ => None };
    let d = div().flex().flex_none().items_center().gap(T::SP_2 * z).px(T::SP_6 * z).py(px(1.) * z).rounded(T::R_FIELD * z)
        .bg(bg).text_color(fg).text_size(T::TEXT_11 * z).max_w(T::MINDMAP_NODE * z - T::SP_24 * z)
        .when(kind == "inherited", |d| d.border_1().border_dashed().border_color(T::text_muted()))
        .when_some(icon, |d, i| d.child(w::icon(i, T::ICON_SM * z)))
        .when(todo > 0, |d| d.child(w::icon(if todo == 2 { IconName::SquareCheck } else { IconName::Square }, T::ICON_SM * z)))
        .child(div().relative().min_w_0().truncate().child(text.to_string()).child(w::find::mark(text.to_string())));
    if !live { return d.into_any_element(); }
    w::tip(d.id(SharedString::from(id)), tip.to_string()).into_any_element()
}

/// An idea (.mm-node): its words (two lines; Open: all of it, about seven
/// lines, then it scrolls; Editing: a text box in place), its chips, the − / +
/// that folds what is under it.
/// `hot`: the pointer is on this idea (Normal: the map's own hit test, the
/// idea drawn hovered) and on its fold button.
pub(super) fn card(r: &Row, mode: Mode, z: f32, edit: Option<&Entity<w::TextareaState>>, hot: bool, fold_hot: bool) -> AnyElement {
    let on = mode != Mode::Normal;
    let strong = r.hit || r.target || r.flash || on;
    let tag = match mode { Mode::Normal => "n", Mode::Open => "o", Mode::Editing => "e" };
    let top = (r.y * z - r.h * z / 2.).max(f32::from(T::SP_4) * z);
    let border = if strong { T::accent() } else if r.linked { T::green() } else if r.root || r.scoped { T::accent() } else { T::border() };
    let words = div().min_w_0().text_size(T::TEXT_13 * z).font_weight(T::W_SEMIBOLD).text_color(T::text()).line_height(relative(T::LH_UI));
    let body: AnyElement = match mode {
        Mode::Normal => words.relative().line_clamp(2).text_ellipsis().child(r.text.clone()).child(w::find::mark(r.text.clone())).into_any_element(),
        Mode::Open => div().id(SharedString::from(format!("mm-open-{}", r.id))).max_h(T::TEXT_13 * z * T::LH_UI * 7.).overflow_y_scroll()
            .child(words.child(r.text.clone())).into_any_element(),
        Mode::Editing => keys_first(div()).children(edit.map(|e| w::textarea(e).appearance(false).text_size(T::TEXT_13 * z).font_weight(T::W_SEMIBOLD))).into_any_element(),
    };
    // "Not saved": a press on it tries again (at rest through the map's hit
    // test). It takes the other chips' place, which would not all fit. // 4a: the shared tag.
    let unsaved = || {
        let tag = meta_chip(format!("mm-unsaved-{tag}-{}", r.id), "unsaved", UNSAVED, 0, &format!("Not saved: {}. Press to try again.", r.unsaved), z, hot || on);
        let id = r.id.clone();
        div().when(mode == Mode::Open, |d| d.on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .on_mouse_up(MouseButton::Left, move |_, window, cx| { cx.stop_propagation(); super::act("retry", &id, window, cx); })).child(tag)
    };
    let chips = (!r.chip.is_empty() || r.notes > 0 || !r.unsaved.is_empty()).then(|| div().flex().gap(T::SP_4 * z)
        .when(!r.unsaved.is_empty(), |d| d.child(unsaved()))
        .when(!r.chip.is_empty() && r.unsaved.is_empty(), |d| d.child(meta_chip(format!("mm-chip-{tag}-{}", r.id), &r.chip, &r.chip_text, r.todo, &r.chip_tip, z, hot || on)))
        .when(r.notes > 0 && r.unsaved.is_empty(), |d| d.child(meta_chip(format!("mm-note-{tag}-{}", r.id), "note", &format!("{} {}", r.notes, if r.notes == 1 { "note" } else { "notes" }), 0, "", z, hot || on))));
    let id = r.id.clone();
    let mut d = div().id(SharedString::from(format!("mm-{tag}-{}", r.id))).absolute().left(px(r.x * z)).top(px(top)).w(T::MINDMAP_NODE * z)
        .flex().flex_col().gap(T::SP_6 * z).px(T::SP_10 * z + px(1.)).py(T::SP_8 * z).rounded(T::R_BUBBLE * z)
        .bg(if r.root && !on { T::accent_dim() } else { T::bg_card() })
        .when(strong, |d| d.border_2()).when(!strong, |d| d.border_1()).border_color(border)
        // Hovered: the map knows (an idea at rest has no handlers of its own).
        .when(!strong && !r.linked && !r.root && !r.scoped && hot, |d| d.border_color(T::accent()))
        .when(r.pending && r.unsaved.is_empty(), |d| d.border_dashed().border_color(T::text_muted()))
        .when(r.lifted || r.dim, |d| d.opacity(T::MINDMAP_O_FAINT))
        .when(r.flash || r.target, |d| d.shadow(glow())).when(on && !(r.flash || r.target), |d| d.shadow(lift()))
        // A root opened up keeps its tint over the card it covers.
        .when(r.root && on, |d| d.child(div().absolute().top_0().left_0().size_full().rounded(T::R_BUBBLE * z).bg(T::accent_dim())))
        .child(body)
        .children(chips);
    // Dropped on a chat's box or a terminal: its id goes in (the shared drag
    // layer; on the map the drag below rearranges it).
    if mode != Mode::Editing && (hot || mode == Mode::Open) && !r.pending {
        d = d.on_drag(w::RefDrag::new("mindmap", &r.id, r.text.clone()), |_, _, _, cx| cx.new(|_| crate::util::NoGhost));
    }
    if mode == Mode::Editing {
        d = d.cursor_text().on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation());
    } else if mode == Mode::Normal {
        // Pressed, released and hovered through the map (MapView::hit).
        d = d.child(measure(id.clone(), z));
    } else {
        let (i1, i2) = (id.clone(), id.clone());
        let row = r.clone();
        d = d.cursor_pointer()
            .on_mouse_down(MouseButton::Left, move |e, _, cx| { cx.stop_propagation(); super::node_down(&i1, f32::from(e.position.x), f32::from(e.position.y), cx); })
            .on_mouse_up(MouseButton::Left, move |e, window, cx| { cx.stop_propagation(); super::node_up(&i2, e.click_count, window, cx); })
            .on_hover(move |hot, window, cx| {
                if *hot { if mode == Mode::Normal { let c = clamped(&row.text, z, window); super::hover(&row, true, c, cx); } }
                // The idea opened up decides when it closes (it lies over this one).
                else if mode == Mode::Open || super::store(cx).read(cx).hover.as_ref().is_none_or(|h| h.id != row.id) { super::hover(&row, false, false, cx); }
            });
    }
    // Folds or unfolds what is under it (.mm-collapse), on its right edge.
    if r.kids && mode != Mode::Editing {
        let fid = id.clone();
        let fold = div().size(T::SP_16 * z + T::SP_2 * z).rounded_full().border_1().border_color(if fold_hot { T::accent() } else { T::border() })
            .bg(T::bg_tertiary()).flex().items_center().justify_center()
            .text_color(T::text_secondary()).child(w::icon(if r.collapsed { IconName::Plus } else { IconName::Minus }, T::ICON_SM * z));
        let fold = if mode == Mode::Normal { fold.into_any_element() } else {
            fold.id(SharedString::from(format!("mm-fold-{tag}-{id}"))).hover(|d| d.border_color(T::accent())).cursor_pointer()
                .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
                .on_click(move |_, window, cx| super::act("toggle", &fid, window, cx)).into_any_element()
        };
        d = d.child(div().absolute().top_0().bottom_0().left(T::MINDMAP_NODE * z - T::SP_10 * z).flex().items_center().child(fold));
    }
    d.into_any_element()
}

/// The dashed "add idea" box under an idea (.mm-ghost): half seen until hovered.
pub(super) fn ghost(r: &Row, z: f32, hot: bool) -> AnyElement {
    div().absolute().left(px(r.x * z)).top(px(r.y * z - r.h * z / 2.)).w(T::MINDMAP_NODE * z).min_h(T::SP_40 * z)
        .flex().items_center().justify_center().gap(T::SP_6 * z).py(T::SP_8 * z).rounded(T::R_BUBBLE * z)
        .border_1().border_dashed().border_color(T::border()).opacity(T::MINDMAP_O_DIM).text_color(T::text_muted())
        // Hovered (the map's hit test; pressed through the map too).
        .when(hot, |d| d.opacity(1.).border_color(T::accent()).text_color(T::accent_hover()))
        .child(w::icon(IconName::Plus, T::ICON_MD * z))
        .child(div().relative().text_size(T::TEXT_12 * z).font_weight(T::W_MEDIUM).child("add idea").child(w::find::mark("add idea")))
        .child(measure(r.id.clone(), z))
        .into_any_element()
}

/// Where a dragged idea would land (.mm-placeholder).
pub(super) fn drop_box(r: &Row, z: f32) -> AnyElement {
    div().absolute().left(px(r.x * z)).top(px(r.y * z - r.h * z / 2.)).w(T::MINDMAP_NODE * z).h(px(r.h * z)).rounded(T::R_BUBBLE * z)
        .bg(T::accent_dim()).border_2().border_dashed().border_color(T::accent()).into_any_element()
}

/// The idea being typed (.mm-draft), with its hint.
pub(super) fn draft(s: &M, z: f32, e: &Entity<w::TextareaState>) -> AnyElement {
    let h = s.heights.get(tree::DRAFT).copied().unwrap_or(f32::from(T::SP_48)) * z;
    let top = (s.draft_y * z - h / 2.).max(f32::from(T::SP_4) * z);
    let k = |t: &'static str| div().font_weight(T::W_SEMIBOLD).text_color(T::text_secondary()).child(t);
    let m = |t: &'static str| div().text_color(T::text_muted()).child(t);
    div().id("mm-draft").absolute().left(px(s.draft_x * z)).top(px(top)).w(T::MINDMAP_NODE * z)
        .flex().flex_col().gap(T::SP_4 * z).px(T::SP_8 * z + px(1.)).pt(T::SP_6 * z + px(1.)).pb(T::SP_4 * z + px(1.))
        .rounded(T::R_BUBBLE * z).border_2().border_color(T::accent()).bg(T::bg_card()).shadow(glow()).cursor_text()
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .child(keys_first(div()).child(w::textarea(e).appearance(false).text_size(T::TEXT_13 * z).font_weight(T::W_SEMIBOLD)))
        .child(div().flex().gap(T::SP_2 * z).text_size(T::TEXT_10 * z).overflow_hidden().whitespace_nowrap()
            .child(k("Enter")).child(m("save \u{00b7}")).child(k("Ctrl+Enter")).child(m("next \u{00b7}")).child(k("Tab")).child(m("nested")))
        .child(measure(tree::DRAFT.to_string(), z))
        .into_any_element()
}

/// The ring where the keyboard is (.mm-cursor); amber with what a second
/// Delete would remove.
pub(super) fn ring(s: &M, z: f32) -> AnyElement {
    let rh = (s.ring_h + f32::from(T::SP_8)) * z;
    let top = (s.ring_y * z - rh / 2.).max(0.);
    let (edge, halo) = if s.ring_warn { (T::yellow(), T::yellow_dim()) } else { (T::accent(), T::accent_dim()) };
    div().absolute().left(px((s.ring_x - f32::from(T::SP_4)) * z)).top(px(top)).w((T::MINDMAP_NODE + T::SP_8) * z).h(px(rh))
        .rounded((T::R_BUBBLE + T::SP_4) * z).border_2().border_color(edge)
        .child(div().absolute().top(-T::SP_4).left(-T::SP_4).right(-T::SP_4).bottom(-T::SP_4).rounded((T::R_BUBBLE + T::SP_4) * z + T::SP_4).border_4().border_color(halo))
        .when(s.ring_warn, |d| d.child(div().absolute().left_0().top(px(rh) + T::SP_8).px(T::SP_8).py(T::SP_4).rounded(T::R_CONTROL).bg(T::yellow())
            .whitespace_nowrap().text_size(T::TEXT_11).font_weight(T::W_SEMIBOLD).text_color(T::bg()).child(s.ring_msg.clone())))
        .into_any_element()
}

/// The idea in hand while dragging (.drag-clone: position fixed on the
/// body, so it follows the pointer over the whole window, a chat or a
/// terminal too, not clipped by the map).
pub(super) fn clone_box(s: &M, z: f32) -> AnyElement {
    deferred(anchored().position(point(px(s.drag_wx - s.grab_x * z), px(s.drag_wy - s.grab_y * z))).child(clone_card(s, z))).with_priority(1).into_any_element()
}

pub(super) fn clone_card(s: &M, z: f32) -> Div {
    div().w(T::MINDMAP_NODE * z)
        .px(T::SP_10 * z).py(T::SP_8 * z).rounded(T::R_BUBBLE * z).border_1().border_color(T::accent()).bg(T::bg_card())
        .opacity(T::MINDMAP_O_CLONE).shadow(lift())
        .child(div().text_size(T::TEXT_13 * z).font_weight(T::W_SEMIBOLD).text_color(T::text()).line_clamp(2).text_ellipsis().child(s.drag_text.clone()))
}

/// A link curve from (x1, y1) to (x2, y2): out of the right edge, into the left.
pub(super) fn curves(pb: &mut PathBuilder, list: &[[f32; 4]], o: Point<Pixels>, z: f32) {
    let pt = |x: f32, y: f32| point(o.x + px(x * z), o.y + px(y * z));
    for c in list {
        let m = (c[0] + c[2]) / 2.;
        pb.move_to(pt(c[0], c[1]));
        pb.cubic_bezier_to(pt(c[2], c[3]), pt(m, c[1]), pt(m, c[3]));
    }
}

/// One place the map shows (the tab, or a pane): its views. Cheap to clone.
#[derive(Clone)]
pub struct Host { pub(super) msg: Entity<Msg>, pub(super) toolbar: Entity<Toolbar>, pub(super) dots: Entity<Dots>, pub(super) map: Entity<MapView> }

impl Host {
    /// `embedded`: a workbench pane (its head has the "?"; the toolbar's
    /// Shortcuts is not shown there, the web's `.wb-cell-body .mm-help-btn`).
    pub fn new(embedded: bool, _window: &mut Window, cx: &mut App) -> Self {
        let store = super::store(cx);
        let msg = cx.new(|cx| Msg::new(store.clone(), cx));
        let toolbar = cx.new(|cx| Toolbar::new(store.clone(), embedded, cx));
        let dots = cx.new(|_| Dots);
        let map = cx.new(|cx| MapView::new(store.clone(), cx));
        Host { msg, toolbar, dots, map }
    }

    /// The host's body: layout only, placing the cached views.
    pub fn body(&self, cx: &mut App) -> AnyElement {
        // The state from the Msg view's copy (its observer notifies only when
        // it changed), never the store: a store notify costs this layout view
        // nothing (F57).
        let state = self.msg.read(cx).shape.0.clone();
        let mut root = div().relative().size_full().flex().flex_col().min_h_0().bg(T::bg());
        match state.as_str() {
            "loading" | "error" => return root.child(self.msg.clone().cached(StyleRefinement::default().size_full())).into_any_element(),
            _ => {}
        }
        let th = self.toolbar.read(cx).height;
        root = root.child(self.toolbar.clone().cached(StyleRefinement::default().w_full().h(th).flex_none()));
        if state == "empty" {
            return root.child(self.msg.clone().cached(StyleRefinement::default().w_full().flex_1().min_h_0())).into_any_element();
        }
        // (Placed at no size: its notify is the host's re-layout.)
        root.child(self.msg.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_0()))
            .child(div().relative().flex_1().min_h_0().overflow_hidden()
                .child(self.dots.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full()))
                .child(self.map.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full())))
            .into_any_element()
    }
}

/// The Mindmap tab's view: layout only.
pub struct Tab(pub Host);

impl Render for Tab {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { div().id("mindmap-tab").size_full().child(self.0.body(cx)) }
}

/// Loading, an error, no ideas yet; its notify re-lays the host out when
/// the map's state changes.
pub struct Msg { pub(super) store: Entity<M>, pub(super) shape: (String, String), pub(super) _sub: Subscription }

impl Msg {
    pub(super) fn new(store: Entity<M>, cx: &mut Context<Self>) -> Self {
        let sub = cx.observe(&store, |this: &mut Self, s, cx| { let x = { let m = s.read(cx); (m.state.clone(), m.error.clone()) }; if x != this.shape { this.shape = x; cx.notify(); } });
        let shape = { let m = store.read(cx); (m.state.clone(), m.error.clone()) };
        Msg { store, shape, _sub: sub }
    }
}

impl Render for Msg {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-msg");
        let _ = &self.store;
        match self.shape.0.as_str() {
            // Loading: nothing yet (the web's panel is empty until the map comes).
            "error" => w::empty(self.shape.1.clone()).into_any_element(),
            "empty" => w::empty("No ideas yet. Add one, or hit \u{201c}Brainstorm\u{201d} on a Kanban card to extend a task here.").into_any_element(),
            _ => div().into_any_element(),
        }
    }
}

/// The canvas's dotted ground (.mindmap-canvas's background): it stays put
/// while the map pans, so it is painted once and replayed.
pub struct Dots;

impl Render for Dots {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-dots");
        canvas(|_, _, _| {}, |b, _, window, _| window.paint_layer(b, |window| {
            let step = f32::from(T::MINDMAP_DOTS);
            let (w_, h_) = (f32::from(b.size.width), f32::from(b.size.height));
            let mut y = 0.;
            while y < h_ {
                let mut x = 0.;
                while x < w_ { window.paint_quad(fill(Bounds::new(point(b.origin.x + px(x), b.origin.y + px(y)), size(T::SP_2, T::SP_2)), T::border_subtle()).corner_radii(px(1.))); x += step; }
                y += step;
            }
        })).size_full()
    }
}

/// The map's frame: what the pointer and the keys do, the scrollbars, and
/// the content panned by its `Pan` (a cached view of its own).
pub struct MapView {
    pub(super) store: Entity<M>, pub(super) pan: Entity<Pan>, pub(super) hot: Option<Hot>, pub(super) pressed: Option<Hot>,
    pub(super) content: Entity<MapContent>,
    /// The pan and zoom as last drawn.
    pub(super) last_pan: Option<(f32, f32, f32)>,
    /// A pan close on another's heels (a wheel sweep, a drag of the
    /// scrollbar): the content is drawn without the margin until it stops
    /// (`pan_settle`), shared with the content (`margin_now`).
    pub(super) fast: Rc<std::cell::Cell<bool>>,
    pub(super) last_pan_at: Option<std::time::Instant>,
    pub(super) pan_seq: u64,
    pub(super) pan_settle: Option<Task<()>>,
    pub(super) _subs: Vec<Subscription>,
}

/// The map's content: the ideas and links that cross the view and the
/// margin around it (`margin`), laid out at the map's origin. It renders
/// when the map changes or what is hovered does, and when a pan goes past
/// the margin it last rendered with; a pan within it replays it moved.
pub struct MapContent {
    pub(super) store: Entity<M>, pub(super) pan: Entity<Pan>, pub(super) edges: Option<Edges>, pub(super) hot: Option<Hot>, pub(super) fast: Rc<std::cell::Cell<bool>>,
    /// The ideas at rest, laid out (idea_el.rs), and the ghost's drawing per zoom.
    pub(super) ideas: super::idea_el::Cache,
    pub(super) ghost: Option<(u32, super::idea_el::Laid)>,
    pub(super) _subs: Vec<Subscription>,
}

/// How far past the view the content is drawn (and recorded) on each side:
/// a quarter of the view, at most `PAN_MARGIN_MAX` (the margin's ideas cost
/// every frame that replays them, and every render draws them). None while
/// a pan follows close on another (`fast`): a sweep goes past any margin
/// within a few frames, and the content renders on those at the view's
/// size alone; once it stops, it renders once with the margin again.
pub(super) const PAN_MARGIN_MAX: f32 = 200.;

pub(super) const PAN_FAST: std::time::Duration = std::time::Duration::from_millis(20);

pub(super) const PAN_SETTLE: std::time::Duration = std::time::Duration::from_millis(150);

pub(super) fn margin(vw: f32, vh: f32) -> (f32, f32) { ((vw / 4.).clamp(0., PAN_MARGIN_MAX), (vh / 4.).clamp(0., PAN_MARGIN_MAX)) }

pub(super) fn margin_now(fast: bool, vw: f32, vh: f32) -> (f32, f32) { if fast { (0., 0.) } else { margin(vw, vh) } }

/// What the pointer is on: an idea, its fold button, an "add idea" box (its
/// row, its idea).
#[derive(Clone, PartialEq, Debug)]
pub(super) enum Hot { Node(String), Fold(String), Ghost(String, String), Retry(String) }

impl MapView {
    /// What is under a window point (the map's own hit test: the ideas at
    /// rest have no handlers). The last drawn is on top.
    pub(super) fn hit(&self, at: Point<Pixels>, cx: &App) -> Option<Hot> { hit_in(self.store.read(cx), self.pan.read(cx), at) }

    pub(super) fn hover_at(&mut self, at: Point<Pixels>, window: &mut Window, cx: &mut Context<Self>) {
        let h = self.hit(at, cx);
        self.set_hot(h, window, cx);
    }

    /// The content draws what is hovered: it is told (and renders) only
    /// when that changed.
    pub(super) fn hot_to_content(&mut self, cx: &mut Context<Self>) {
        let h = self.hot.clone();
        self.content.update(cx, |c, cx| if c.hot != h { c.hot = h; cx.notify(); });
    }

    /// The pointer onto another part: drawn hovered; an idea whose words are
    /// cut opens up over itself (as its hover did).
    pub(super) fn set_hot(&mut self, h: Option<Hot>, window: &mut Window, cx: &mut Context<Self>) {
        if h == self.hot { return; }
        let idea = |h: &Option<Hot>| match h { Some(Hot::Node(i)) | Some(Hot::Fold(i)) | Some(Hot::Retry(i)) => Some(i.clone()), _ => None };
        let (was, now) = (idea(&self.hot), idea(&h));
        self.hot = h;
        cx.notify();
        self.hot_to_content(cx);
        if was == now { return; }
        let rows: Vec<Row> = { let s = self.store.read(cx); s.rows.iter().filter(|r| r.kind == "node" && (Some(&r.id) == was.as_ref() || Some(&r.id) == now.as_ref())).cloned().collect() };
        let z = self.store.read(cx).zoom;
        if let Some(r) = was.and_then(|w| rows.iter().find(|r| r.id == w)) {
            // The idea opened up decides when it closes (it lies over this one).
            if super::store(cx).read(cx).hover.as_ref().is_none_or(|h| h.id != r.id) { super::hover(r, false, false, cx); }
        }
        if let Some(r) = now.and_then(|n| rows.iter().find(|r| r.id == n)) { let c = clamped(&r.text, z, window); super::hover(r, true, c, cx); }
    }
}

/// The tag of an idea whose words are not saved, and about how wide it is (unscaled: its hit test).
pub(super) const UNSAVED: &str = "Not saved";

pub(super) const UNSAVED_W: f32 = 76.;

/// What is under a window point, by the map's store and pan (the map's
/// own hit test: the ideas at rest have no handlers). The last drawn is on top.
pub(super) fn hit_in(s: &M, p: &Pan, at: Point<Pixels>) -> Option<Hot> {
    let z = s.zoom.max(0.01);
    let (ux, uy) = ((f32::from(at.x) - s.canvas_x + p.x) / z, (f32::from(at.y) - s.canvas_y + p.y) / z);
    if f32::from(at.x) < s.canvas_x || f32::from(at.y) < s.canvas_y || f32::from(at.x) > s.canvas_x + s.view_w || f32::from(at.y) > s.canvas_y + s.view_h { return None; }
    let nw = f32::from(T::MINDMAP_NODE);
    for r in s.rows.iter().rev() {
        match r.kind {
            "node" => {
                let top = (r.y - r.h / 2.).max(f32::from(T::SP_4));
                if r.kids {
                    let (fx, fs, cy) = (r.x + nw - f32::from(T::SP_10), f32::from(T::SP_16 + T::SP_2), top + r.h / 2.);
                    if ux >= fx && ux <= fx + fs && uy >= cy - fs / 2. && uy <= cy + fs / 2. { return Some(Hot::Fold(r.id.clone())); }
                }
                if ux >= r.x && ux <= r.x + nw && uy >= top && uy <= top + r.h {
                    // "Not saved" is the first of its chips, along the bottom.
                    let (tx, ty) = (r.x + f32::from(T::SP_10), top + r.h - f32::from(T::SP_8 + T::SP_16));
                    if !r.unsaved.is_empty() && uy >= ty && ux >= tx && ux <= tx + UNSAVED_W { return Some(Hot::Retry(r.id.clone())); }
                    return Some(Hot::Node(r.id.clone()));
                }
            }
            "ghost" if !r.hidden => {
                let (top, h) = (r.y - r.h / 2., r.h.max(f32::from(T::SP_40)));
                if ux >= r.x && ux <= r.x + nw && uy >= top && uy <= top + h { return Some(Hot::Ghost(r.id.clone(), r.parent.clone())); }
            }
            _ => {}
        }
    }
    None
}

/// The hit test at a window point, named (for the driver, F260).
pub(super) fn hit_name(x: f32, y: f32, cx: &App) -> String {
    let Some(h) = cx.try_global::<super::Handle>().map(|h| h.0.clone()) else { return String::new() };
    let s = h.read(cx);
    let p = s.pan().read(cx);
    hot_name(&hit_in(s, p, point(px(x), px(y))))
}

pub(super) fn hot_name(h: &Option<Hot>) -> String {
    match h { Some(Hot::Node(i)) => format!("node:{i}"), Some(Hot::Fold(i)) => format!("fold:{i}"), Some(Hot::Ghost(g, _)) => format!("ghost:{g}"), Some(Hot::Retry(i)) => format!("retry:{i}"), None => "none".into() }
}

/// The links as paths at the map's origin, for one zoom, by their end points.
pub(super) struct Edges { pub(super) zoom: u32, pub(super) paths: HashMap<([u32; 4], bool), Path<Pixels>> }

impl MapView {
    pub(super) fn new(store: Entity<M>, cx: &mut Context<Self>) -> Self {
        let pan = store.read(cx).pan();
        let subs = vec![cx.observe(&store, |_, _, cx| cx.notify()), cx.observe(&pan, |_, _, cx| cx.notify())];
        let fast = Rc::new(std::cell::Cell::new(false));
        let content = cx.new(|cx| MapContent::new(store.clone(), pan.clone(), fast.clone(), cx));
        MapView { store, pan, hot: None, pressed: None, content, last_pan: None, fast, last_pan_at: None, pan_seq: 0, pan_settle: None, _subs: subs }
    }
}

impl MapContent {
    pub(super) fn new(store: Entity<M>, pan: Entity<Pan>, fast: Rc<std::cell::Cell<bool>>, cx: &mut Context<Self>) -> Self {
        // (Not the pan: a pan moves this view; it renders only past the margin.)
        let subs = vec![cx.observe(&store, |_, _, cx| cx.notify())];
        MapContent { store, pan, edges: None, hot: None, fast, ideas: Rc::default(), ghost: None, _subs: subs }
    }
}

impl Render for MapContent {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { self.build(window, cx) }
}

impl MapContent {
    /// The content's elements, at the map's origin: this view's render, or
    /// (during a fast pan) built inline by the frame, as one view would.
    pub(super) fn build(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        rendered("mindmap-map");
        let store = self.store.clone();
        let s = store.read(cx);
        let p = self.pan.read(cx);
        let (z, panx, pany) = (s.zoom, p.x, p.y);
        let Some(u) = s.ui.as_ref() else { return div().into_any_element() };
        let (cw, ch) = (s.view_w.max(s.base_w * z), s.view_h.max(s.base_h * z));
        // The view and its margin (what the frame's wide clip records), in
        // the map's own (unscaled) units, with a margin for an idea's size.
        let (mx, my) = margin_now(self.fast.get(), s.view_w, s.view_h);
        let (vx0, vy0) = ((panx - mx) / z - f32::from(T::MINDMAP_NODE), (pany - my) / z - f32::from(T::SP_48) * 4.);
        let (vx1, vy1) = ((panx + s.view_w.max(1.) + mx) / z + f32::from(T::SP_24), (pany + s.view_h.max(1.) + my) / z + f32::from(T::SP_48) * 4.);
        let seen = |x: f32, y: f32, h: f32| x + f32::from(T::MINDMAP_NODE) >= vx0 && x <= vx1 && y + h / 2. >= vy0 && y - h / 2. <= vy1;
        // The links in view: each tessellated once (at the map's origin, per
        // zoom, kept by its end points: a new layout reuses the links that
        // did not move).
        let crosses = |c: &[f32; 4]| c[0].max(c[2]) >= vx0 && c[0].min(c[2]) <= vx1 && c[1].max(c[3]) >= vy0 && c[1].min(c[3]) <= vy1;
        if self.edges.as_ref().is_none_or(|e| e.zoom != z.to_bits() || e.paths.len() > 4000) { self.edges = Some(Edges { zoom: z.to_bits(), paths: HashMap::new() }); }
        let cache = &mut self.edges.as_mut().expect("edges").paths;
        let mut take = |list: &[[f32; 4]], dashed: bool| -> Vec<Path<Pixels>> {
            list.iter().filter(|c| crosses(c)).filter_map(|c| {
                let k = (c.map(f32::to_bits), dashed);
                if !cache.contains_key(&k) {
                    let mut pb = PathBuilder::stroke(T::SP_2 * z);
                    if dashed { let d = (T::SP_4 + px(1.)) * z; pb = pb.dash_array(&[d, d]); }
                    curves(&mut pb, std::slice::from_ref(c), point(px(0.), px(0.)), z);
                    cache.insert(k, pb.build().ok()?);
                }
                cache.get(&k).cloned()
            }).collect()
        };
        let solid = take(&s.lay.curves, false);
        let dashed = take(&s.lay.dash_curves, true);
        let edges = canvas(|_, _, _| {}, move |b, _, window, _| {
            let mut paint = |list: Vec<Path<Pixels>>, color: Hsla| for mut p in list {
                for v in p.vertices.iter_mut() { v.xy_position = v.xy_position + b.origin; }
                p.bounds.origin = p.bounds.origin + b.origin;
                window.paint_path(p, color);
            };
            paint(solid, T::border());
            paint(dashed, T::border().opacity(T::MINDMAP_O_DIM));
        }).absolute().top_0().left_0().w(px(s.base_w * z)).h(px(s.base_h * z));
        let mut content = div().id("mm-content").relative().w(px(cw)).h(px(ch)).child(edges);
        let s = store.read(cx);
        let mut drawn = vec![];
        // The ideas and ghosts at rest: one element paints them from their
        // drawings (idea_el.rs). The one under the pointer, and the ones that
        // must stay divs (a glow, a cut chip), are divs over it.
        let mut rest: Vec<super::idea_el::Item> = vec![];
        let mut divs: Vec<AnyElement> = vec![];
        let ghost_draw = match &self.ghost { Some((zb, d)) if *zb == z.to_bits() => d.clone(), _ => { let d = super::idea_el::lay_ghost(z, window, cx); self.ghost = Some((z.to_bits(), d.clone())); d } };
        for r in &s.rows {
            if !seen(r.x, r.y, r.h) { continue; }
            match r.kind {
                "node" => {
                    drawn.push(r.id.clone());
                    let (h, f) = match &self.hot { Some(Hot::Node(i)) | Some(Hot::Retry(i)) if *i == r.id => (true, false), Some(Hot::Fold(i)) if *i == r.id => (true, true), _ => (false, false) };
                    if !h && !s.all_div {
                        let k = super::idea_el::key(r, z);
                        let cached = self.ideas.borrow().get(&r.id).filter(|(kk, _)| *kk == k).map(|(_, d)| d.clone());
                        let d = match cached { Some(d) => d, None => { let d = super::idea_el::lay_idea(r, z, window, cx); self.ideas.borrow_mut().insert(r.id.clone(), (k, d.clone())); d } };
                        if let Some((d, marks)) = d {
                            let top = crate::paint::r(px((r.y * z - r.h * z / 2.).max(f32::from(T::SP_4) * z)));
                            rest.push(super::idea_el::Item { id: r.id.clone(), left: crate::paint::r(px(r.x * z)), top, draw: d, marks });
                            continue;
                        }
                    }
                    divs.push(card(r, Mode::Normal, z, None, h, f))
                }
                "ghost" if !r.hidden => {
                    let h = matches!(&self.hot, Some(Hot::Ghost(i, _)) if *i == r.id);
                    if !h && !s.all_div { rest.push(super::idea_el::Item { id: r.id.clone(), left: crate::paint::r(px(r.x * z)), top: crate::paint::r(px(r.y * z - r.h * z / 2.)), draw: ghost_draw.0.clone(), marks: ghost_draw.1.clone() }); }
                    else { divs.push(ghost(r, z, h)); }
                }
                "drop" => divs.push(drop_box(r, z)),
                _ => {}
            }
        }
        content = content.child(super::idea_el::MapEl { items: rest, z }).children(divs);
        *s.drawn.borrow_mut() = drawn;
        if s.ring_on { content = content.child(ring(s, z)); }
        // The idea opened up covers the ideas under it, words too (the web's
        // :hover z-index 20): a layer of its own, drawn over the map's (in
        // one layer every card is drawn under every word).
        if let Some(h) = &s.hover { if !(s.edit_on && s.edit_node.as_ref().is_some_and(|e| e.id == h.id)) { content = content.child(w::layer(card(h, Mode::Open, z, None, true, false))); } }
        if s.edit_on { if let Some(e) = &s.edit_node { content = content.child(card(e, Mode::Editing, z, Some(&u.edit), true, false)); } }
        if s.draft_on { content = content.child(draft(s, z, &u.draft)); }
        w::layer(content).into_any_element()
    }
}

impl Render for MapView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-frame");
        let store = self.store.clone();
        let (z, panx, pany) = { let p = self.pan.read(cx); (store.read(cx).zoom, p.x, p.y) };
        // What the pointer is on, as this frame places the map (a pan moves
        // the ideas under a still pointer).
        // While it pans, nothing is drawn hovered (the pointer's next move
        // hovers what is under it; a press hits through `hit` regardless).
        let pan_now = (panx, pany, z);
        if self.last_pan != Some(pan_now) {
            if self.last_pan.is_some() && self.hot.is_some() { self.hot = None; self.hot_to_content(cx); }
            // A pan close on the last one: no margin until the pans stop.
            let now = std::time::Instant::now();
            if self.last_pan.is_some() && self.last_pan_at.is_some_and(|t| now - t < PAN_FAST) {
                self.fast.set(true);
                self.pan_seq += 1;
                let seq = self.pan_seq;
                self.pan_settle = Some(cx.spawn(async move |this: WeakEntity<Self>, cx: &mut AsyncApp| {
                    cx.background_executor().timer(PAN_SETTLE).await;
                    let _ = this.update(cx, |this, cx| if this.pan_seq == seq { this.fast.set(false); this.pan_settle = None; cx.notify(); });
                }));
            }
            self.last_pan_at = Some(now);
            self.last_pan = Some(pan_now);
        }
        let (cw, ch, vw0, vh0, has_ui) = { let s = store.read(cx); (s.view_w.max(s.base_w * z), s.view_h.max(s.base_h * z), s.view_w, s.view_h, s.ui.is_some()) };
        if !has_ui { return div().into_any_element(); }
        // The content at the pan, by whole device pixels (a move by a part
        // of one would draw it again, GPUI patch (b)).
        let sf = window.scale_factor().max(1.);
        let (ox, oy) = ((panx * sf).round() / sf, (pany * sf).round() / sf);
        let (mx, my) = margin_now(self.fast.get(), vw0, vh0);
        // During a fast pan the content renders on every frame anyway: the
        // frame builds it inline (one view, as before the split); else it is
        // the cached view a pan within its margin moves.
        let content = if self.fast.get() {
            let el = self.content.update(cx, |c, cx| c.build(window, cx));
            div().absolute().left(px(-ox)).top(px(-oy)).w(px(cw)).h(px(ch)).child(el).into_any_element()
        } else {
            self.content.clone().cached(StyleRefinement::default().absolute().left(px(-ox)).top(px(-oy)).w(px(cw)).h(px(ch))).into_any_element()
        };
        let s = store.read(cx);
        let Some(u) = s.ui.as_ref() else { return div().into_any_element() };
        let clone = (!s.drag_id.is_empty()).then(|| clone_box(s, z));
        let lh = window.line_height();
        // The canvas's scrollbars (the web's .mindmap-canvas overflow: auto),
        // over the map in their own layer (a thumb lies over the ideas).
        let (vw, vh) = (s.view_w, s.view_h);
        let canvas_fh = u.canvas.clone();
        let both = cw > vw + 1. && ch > vh + 1.;
        let corner = if both { T::SP_6 } else { px(0.) };
        let vbar = w::scrollbar("mm-vbar", true, vh, ch, pany, corner, window, cx, move |y, _, cx| { let x = super::store(cx).read(cx).pan().read(cx).x; super::set_scroll(x, y, cx); });
        let hbar = w::scrollbar("mm-hbar", false, vw, cw, panx, corner, window, cx, move |x, _, cx| { let y = super::store(cx).read(cx).pan().read(cx).y; super::set_scroll(x, y, cx); });
        // The keys of the map (the web's document keydown while the map was
        // the last thing pressed): a press anywhere in it gives it the keys.
        // The clip is a wide clip (GPUI patch (e)): the content is recorded
        // `margin` past the view on each side, as far as it draws.
        div().id("mindmap").track_focus(&canvas_fh).relative().size_full().overflow_hidden().wide_clip(size(px(mx), px(my)))
            .key_context(super::MAP_CONTEXT)
            .on_action(|_: &super::MapTab, window, cx| { super::key(&Key { key: "tab", ctrl: false, shift: false, alt: false }, window, cx); })
            .on_action(|_: &super::MapBackTab, window, cx| { super::key(&Key { key: "tab", ctrl: false, shift: true, alt: false }, window, cx); })
            .on_key_down(|e: &KeyDownEvent, window, cx| if super::key(&key_of(&e.keystroke), window, cx) { cx.stop_propagation(); })
            .when(self.hot.is_some(), |d| d.cursor_pointer())
            // The ideas, their fold buttons and the "add idea" boxes are hit
            // here (they are drawn without handlers: a pan frame rebuilds
            // every idea on screen). The boxes open over the map (the idea
            // opened up, the one being edited, the draft) take their own.
            // (A held press's moves are taken window-wide: the canvas below.)
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, window, cx| this.hover_at(e.position, window, cx)))
            // A press anywhere else lets go of the ring (the web's document pointerdown).
            .on_mouse_down_out(|_, _, cx| super::press_outside(cx))
            .on_hover(cx.listener(|this, on: &bool, window, cx| if !*on { this.set_hot(None, window, cx); }))
            .on_mouse_down(MouseButton::Left, cx.listener(|this, e: &MouseDownEvent, window, cx| {
                let h = this.hit(e.position, cx);
                *this.store.read(cx).last_press.borrow_mut() = Some((f32::from(e.position.x), f32::from(e.position.y), hot_name(&h)));
                this.pressed = h.clone();
                match h {
                    Some(Hot::Node(id)) => super::node_down(&id, f32::from(e.position.x), f32::from(e.position.y), cx),
                    Some(_) => {}
                    // The bare canvas: a press lets go of the ring and closes a box.
                    None => super::canvas_press(window, cx),
                }
            }))
            .on_mouse_up(MouseButton::Left, cx.listener(|this, e: &MouseUpEvent, window, cx| {
                let h = this.hit(e.position, cx);
                let pressed = this.pressed.take();
                match h {
                    Some(Hot::Node(id)) => super::node_up(&id, e.click_count, window, cx),
                    Some(Hot::Fold(id)) if pressed == Some(Hot::Fold(id.clone())) => { super::act("toggle", &id, window, cx); super::pointer_up(window, cx) }
                    Some(Hot::Retry(id)) if pressed == Some(Hot::Retry(id.clone())) => { super::act("retry", &id, window, cx); super::pointer_up(window, cx) }
                    Some(Hot::Ghost(g, parent)) if pressed == Some(Hot::Ghost(g.clone(), parent.clone())) => { super::act("ghost", &parent, window, cx); super::pointer_up(window, cx) }
                    _ => super::pointer_up(window, cx),
                }
            }))
            // The wheel scrolls the map both ways (Shift: sideways); Ctrl and the wheel zoom about the pointer.
            .on_scroll(move |e: &ScrollEvent, window, cx| {
                let d = e.delta.pixel_delta(lh);
                let st = super::store(cx);
                let (ox, oy) = { let m = st.read(cx); (m.canvas_x, m.canvas_y) };
                if e.modifiers.control { super::wheel_zoom(f32::from(d.y), f32::from(e.position.x) - ox, f32::from(e.position.y) - oy, window, cx); }
                else {
                    let (dx, dy) = if e.modifiers.shift && d.x == px(0.) { (d.y, px(0.)) } else { (d.x, d.y) };
                    super::scroll_by(f32::from(dx), f32::from(dy), cx);
                }
                cx.stop_propagation();
            })
            // A touchpad's pinch zooms about its centre, as Ctrl and the wheel do.
            .on_pinch(|e: &PinchEvent, window, cx| {
                let st = super::store(cx);
                let (ox, oy) = { let m = st.read(cx); (m.canvas_x, m.canvas_y) };
                super::pinch_zoom(e.delta, f32::from(e.position.x) - ox, f32::from(e.position.y) - oy, window, cx);
                cx.stop_propagation();
            })
            .child(canvas(|b, _, cx| super::canvas_measured(b, cx), move |b, _, window, _| {
                // While a press on an idea is held, its moves and its release
                // are taken window-wide: a drag may leave the map, and a
                // release outside it ends the drag (nothing moves there).
                // Taken on every frame, not only on one drawn with the press
                // held, and in the capture phase: the idea under the pointer
                // carries the shared drag layer's drag (for a chat or a
                // terminal), which takes the move that starts it, so a press
                // and a flick off the map before the next frame started
                // nothing here, and its release over the idea was a click
                // (F256, F260).
                window.on_mouse_event(|e: &MouseMoveEvent, phase, window, cx| {
                    if phase == DispatchPhase::Capture && super::pressing(cx) { super::pointer_move(f32::from(e.position.x), f32::from(e.position.y), window, cx); }
                });
                // In the capture phase: a drop target (a chat's box, a
                // terminal) stops the release's bubble, and the idea in hand
                // stayed over it (the owner, 22 Nov).
                window.on_mouse_event(move |e: &MouseUpEvent, phase, window, cx| {
                    if phase == DispatchPhase::Capture && e.button == MouseButton::Left && !b.contains(&e.position) && super::pressing(cx) { super::release_outside(window, cx); }
                });
            }).absolute().top_0().left_0().size_full())
            .child(content)
            .children(clone)
            .when(vbar.is_some() || hbar.is_some(), |d| d.child(w::layer(div().absolute().top_0().left_0().size_full().children(vbar).children(hbar))))
            .into_any_element()
    }
}
