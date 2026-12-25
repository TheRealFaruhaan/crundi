//! The map's views: the host that places the cached leaves (the tab, or a
//! panel), the canvas and what is drawn on it: the ideas, the lines, the
//! "add idea" boxes, the box an idea is typed in, the one in the hand. Zoom
//! scales every size on the canvas by M.zoom (GPUI has no transforms).
//!
//! How it is built (ARCHITECTURE.md rules 3, 4 and 6): a host places cached
//! leaves: `Shape` (loading, a failure, no ideas; its notify re-lays the host
//! out), `Toolbar` and `Corner` (bar.rs), `Details` beside the map, and
//! `MapView`, which pans itself (its own `Pan`): its frame (the handlers, the
//! scrollbars) around `MapContent`, which draws only the ideas and lines that
//! cross the view and a margin around it. The frame's clip is a wide clip
//! (GPUI patch (e), PATCH.md): a pan or a wheel that stays within the margin
//! of where the content last rendered moves the content's last frame,
//! replayed; one past it renders the content again, about the new view.

use super::{idea_el::*, sizes::*, *};
use crundi_core::driver::rendered;
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::{prelude::FluentBuilder as _, *};
use gpui_component::Sizable as _;
use std::{collections::HashMap, rc::Rc};

// ─── The host ───

/// What the host lays out by.
#[derive(Clone, PartialEq)]
struct Look { state: &'static str, failed: Option<w::LoadError>, again: Option<w::LoadError>, side: Option<Entity<Details>>, corner: bool, bar: Pixels }

/// Loading, no ideas, a map that did not come; its notify re-lays the host
/// out, when what that lays out by changed (F57).
pub(super) struct Shape { at: At, toolbar: Entity<Toolbar>, look: Look, _subs: Vec<Subscription> }

impl Shape {
    fn new(at: At, toolbar: Entity<Toolbar>, cx: &mut Context<Self>) -> Self {
        let subs = vec![cx.observe(&at, |s: &mut Self, _, cx| s.sync(cx)), cx.observe(&data(cx), |s: &mut Self, _, cx| s.sync(cx)), cx.observe(&toolbar, |s: &mut Self, _, cx| s.sync(cx))];
        let look = look(&at, &toolbar, cx);
        Shape { at, toolbar, look, _subs: subs }
    }
    fn sync(&mut self, cx: &mut Context<Self>) { let l = look(&self.at, &self.toolbar, cx); if l != self.look { self.look = l; cx.notify(); } }
}

/// "loading", "failed", "empty" or "map".
pub(super) fn state_of(at: &At, cx: &App) -> &'static str {
    let draft = at.read(cx).draft.is_some();
    of(cx, |d| if d.failed.is_some() && !d.loaded { "failed" } else if !d.nodes.is_empty() || draft { "map" } else if d.loaded { "empty" } else { "loading" })
}

fn look(at: &At, toolbar: &Entity<Toolbar>, cx: &App) -> Look {
    let m = at.read(cx);
    let (failed, again) = of(cx, |d| (d.failed.clone(), d.again.clone()));
    let state = state_of(at, cx);
    Look { state, failed: failed.filter(|_| state == "failed"), again, side: m.detail.clone().filter(|_| m.width() >= SIDE_FROM), corner: m.width() < WIDE && state == "map", bar: toolbar.read(cx).height(cx) }
}

fn reload_act() -> w::Act { Rc::new(|_: &mut Window, cx: &mut App| load(cx)) }

impl Render for Shape {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-msg");
        let middle = || div().size_full().flex().items_center().justify_center().px(T::S_4).py(T::S_6);
        match (self.look.state, &self.look.failed) {
            ("failed", Some(e)) => middle().child(w::not_loaded("mm-failed", "the mind map", e, Some(reload_act())).name("the mind map").icon(Ico::Mindmap).fit()).into_any_element(),
            ("empty", _) => {
                let at = self.at.clone();
                middle().child(w::empty_state("No ideas yet").icon(Ico::Mindmap).body("Add one, or use \u{201c}Brainstorm in the Mind map\u{201d} on a Kanban card to extend a task here.")
                    .action(w::primary_icon("mm-empty-add", w::IconName::Plus, "Add idea").on_click(move |_, window, cx| act(&at, "add-root", "", window, cx)))).into_any_element()
            }
            ("loading", _) => middle().child(w::loading("Loading the mind map")).into_any_element(),
            _ => div().into_any_element(),
        }
    }
}

/// One place's views (the tab, or a panel). Cheap to clone.
#[derive(Clone)]
pub struct Host { pub(super) at: At, shape: Entity<Shape>, toolbar: Entity<Toolbar>, corner: Entity<Corner>, map: Entity<MapView> }

impl Host {
    pub(super) fn new(at: At, cx: &mut App) -> Self {
        let toolbar = cx.new(|cx| Toolbar::new(at.clone(), cx));
        Host { shape: cx.new(|cx| Shape::new(at.clone(), toolbar.clone(), cx)), toolbar, corner: cx.new(|_| Corner(at.clone())), map: cx.new(|cx| MapView::new(at.clone(), cx)), at }
    }

    /// The host's body: layout only, placing the cached views.
    pub fn body(&self, cx: &mut App) -> AnyElement {
        let l = self.shape.read(cx).look.clone();
        let fill = || StyleRefinement::default().w_full().flex_1().min_h_0();
        let at = self.at.clone();
        // Its place on the window: what folds, and what a press outside it is.
        let measure = canvas(move |b, _, cx| placed(&at, b, cx), |_, _, _, _| {}).absolute().top_0().left_0().size_full();
        let root = div().relative().size_full().flex().flex_col().min_w_0().min_h_0().bg(T::bg0()).text_color(T::t1()).child(measure)
            .child(self.toolbar.clone().cached(StyleRefinement::default().w_full().h(l.bar).flex_none()))
            .when_some(l.again.clone(), |d, e| d.child(div().flex_none().my(T::S_2).mx(T::S_3).child(w::not_loaded("mm-again", "the mind map", &e, Some(reload_act())).again(true))));
        let main = if l.state != "map" { self.shape.clone().cached(fill()).into_any_element() } else {
            div().relative().flex_1().min_w_0().h_full().overflow_hidden()
                // (Placed at no size: its notify is the host's re-layout.)
                .child(self.shape.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_0()))
                .child(self.map.clone().cached(StyleRefinement::default().absolute().top_0().left_0().size_full()))
                .when(l.corner, |d| d.child(self.corner.clone().cached(StyleRefinement::default().absolute().right(T::S_3).bottom(T::S_3).w(CORNER_W).h(CORNER_H))))
                .into_any_element()
        };
        root.child(div().w_full().flex_1().min_h_0().flex().child(main).children(l.side.map(|s| s.cached(StyleRefinement::default().w(SIDE).h_full().flex_none())))).into_any_element()
    }
}

/// The place's bounds as laid out: its folds follow the width.
fn placed(at: &At, b: Bounds<Pixels>, cx: &mut App) {
    let was = std::mem::replace(&mut *at.read(cx).place.borrow_mut(), b);
    if (was.size.width - b.size.width).abs() > px(0.5) { soon(at, cx, |at, window, cx| { redraw(at, cx); seat_detail(at, window, cx); }); }
}

/// The Mindmap tab's view: layout only.
pub struct Tab(pub Host);

impl Render for Tab {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { div().id("mindmap-tab").size_full().child(self.0.body(cx)) }
}

// ─── What the pointer is on ───

/// An idea, its fold, an "add idea" box (its row, its idea), "Not saved".
#[derive(Clone, PartialEq, Debug)]
pub(super) enum Hot { Node(String), Fold(String), Ghost(String, String), Retry(String) }

/// The top of a box `h` high whose middle is at `y`: never over the map's edge.
pub(super) fn top_of(y: f32, h: Pixels, z: f32) -> Pixels { crate::paint::r((px(y * z) - h / 2.).max(px(TOP * z))) }

/// What is under a window point (the map's own hit test: the ideas have no
/// handlers). The one drawn open lies over the others; else the last drawn.
pub(super) fn hit_in(m: &M, p: &Pan, at: Point<Pixels>) -> Option<Hot> {
    let (vx, vy) = (f32::from(at.x) - m.canvas_x, f32::from(at.y) - m.canvas_y);
    if vx < 0. || vy < 0. || vx > m.view_w || vy > m.view_h { return None; }
    let z = m.zoom.max(0.01);
    let q = point(px(vx + p.x), px(vy + p.y));
    let on = |r: &Row, l: &Laid| {
        let (x, y) = place_now(m, r);
        let o = q - point(crate::paint::r(px(x * z)), top_of(y, l.h, z));
        if l.fold.is_some_and(|f| f.contains(&o)) { return Some(Hot::Fold(r.id.clone())); }
        if !(Bounds { origin: Point::default(), size: size(l.w, l.h) }).contains(&o) { return None; }
        // "Not saved" is the first of its tags.
        if !r.unsaved.is_empty() && l.tags.first().is_some_and(|t| t.0.contains(&o)) { return Some(Hot::Retry(r.id.clone())); }
        Some(Hot::Node(r.id.clone()))
    };
    if let Some((id, l)) = m.opened.borrow().as_ref() { if let Some(h) = m.rows.iter().find(|r| r.id == *id).and_then(|r| on(r, l)) { return Some(h); } }
    let ideas = m.ideas.borrow();
    for r in m.rows.iter().rev() {
        match r.kind {
            "node" if m.edit.as_deref() != Some(r.id.as_str()) => if let Some(h) = ideas.get(&r.id).and_then(|(_, l)| on(r, l)) { return Some(h); },
            "ghost" => {
                let b = Bounds { origin: point(px(r.x * z), px((r.y - r.h / 2.) * z)), size: size(px(r.w * z), px(r.h * z)) };
                if b.contains(&q) { return Some(Hot::Ghost(r.id.clone(), r.parent.clone())); }
            }
            _ => {}
        }
    }
    None
}

/// The hit test at a window point, named (for the driver, F260).
pub(super) fn hit_name(at: &At, x: f32, y: f32, cx: &App) -> String { let m = at.read(cx); hot_name(&hit_in(m, m.pan.read(cx), point(px(x), px(y)))) }

pub(super) fn hot_name(h: &Option<Hot>) -> String {
    match h { Some(Hot::Node(i)) => format!("node:{i}"), Some(Hot::Fold(i)) => format!("fold:{i}"), Some(Hot::Ghost(g, _)) => format!("ghost:{g}"), Some(Hot::Retry(i)) => format!("retry:{i}"), None => "none".into() }
}

// ─── What is drawn ───

/// The height of a box as drawn, reported for the layout (unscaled).
fn measure(at: &At, id: String, z: f32) -> impl IntoElement {
    let at = at.clone();
    canvas(move |b, _, cx| measured(&at, &id, f32::from(b.size.height) / z, cx), |_, _, _, _| {}).absolute().top_0().left_0().size_full()
}

/// A box that is typed in, its middle at `y`. One too high for that (near
/// the map's top) starts at the top and grows down: auto margins give way at
/// the start only.
fn typing_box(at: &At, id: &str, x: f32, y: f32, z: f32, area: &Entity<w::TextareaState>, root: bool) -> (Div, Div) {
    let s = |v: f32| px(v * z);
    let bw = idea_el::line(EDGE, z);
    let words = w::textarea(area).appearance(false).border_0().rounded(px(0.)).bg(transparent_black()).p_0().mx(-KIT.input_px()).with_size(KIT).text_size(s(TEXT)).line_height(relative(LH)).font_weight(if root { T::W_500 } else { T::W_400 }).text_color(T::t1());
    let card = div().relative().my_auto().w_full().flex_none().flex().flex_col().px(s(IN_X)).py(s(IN_Y)).rounded(s(R)).border(bw).bg(T::bg2()).cursor_text()
        .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
        .child(measure(at, id.to_string(), z))
        .child(keys_first(div().w_full(), at).child(words));
    (div().absolute().left(s(x)).top(s(TOP)).w(s(NODE)).h(s((y - TOP).max(1.) * 2.)).flex().flex_col(), card)
}

/// The idea being edited, in its place.
fn edit_box(at: &At, r: &Row, z: f32, area: &Entity<w::TextareaState>) -> AnyElement {
    let (hold, card) = typing_box(at, &r.id, r.x, r.y, z, area, r.root);
    let out = idea_el::line(RING, z) + px(RING_OUT * z).round();
    hold.child(card.border_color(T::line_2())
        .child(div().absolute().top(-out - px(1.)).left(-out - px(1.)).right(-out - px(1.)).bottom(-out - px(1.)).rounded(px(R * z) + out).border(idea_el::line(RING, z)).border_color(T::accent()))).into_any_element()
}

/// The idea being typed, with what its keys do.
fn draft_box(at: &At, r: &Row, z: f32, area: &Entity<w::TextareaState>) -> AnyElement {
    let s = |v: f32| px(v * z);
    let (hold, card) = typing_box(at, tree::DRAFT, r.x, r.y, z, area, r.root);
    let key = |t: &'static str| w::kbd(t).px(s(5.)).py(s(3.)).rounded(s(TAG_R)).text_size(s(FOOT_TEXT));
    let foot = div().flex().flex_wrap().items_center().gap(s(TAG_SP)).mt(s(TAG_SP)).text_size(s(FOOT_TEXT)).text_color(T::t3())
        .child(key("Enter")).child("save \u{b7}").child(key("Ctrl+Enter")).child("next \u{b7}").child(key("Tab")).child("nested");
    hold.child(card.id("mm-draft").border_color(T::accent()).child(foot)).into_any_element()
}

/// The gap a dragged idea would take.
fn drop_box(r: &Row, z: f32) -> AnyElement {
    let s = |v: f32| px(v * z);
    div().absolute().left(s(r.x)).top(s(r.y - r.h / 2.)).w(s(NODE)).h(s(r.h)).flex().items_center().justify_center().rounded(s(R))
        .border(idea_el::line(EDGE, z)).border_dashed().border_color(T::accent()).text_size(s(ADD_TEXT)).text_color(T::accent()).child("Drop here").into_any_element()
}

/// What a second Delete would do, over the idea it is about.
fn delete_msg(m: &M, r: &Row, z: f32) -> AnyElement {
    let s = |v: f32| px(v * z);
    let bw = idea_el::line(EDGE, z);
    let h = s(MSG_TEXT * LH + MSG_Y * 2.) + bw * 2.;
    let top = (s(r.y - r.h / 2. - MSG_UP) - h).max(px(1.));
    div().absolute().left(s(r.x)).top(top).h(h).px(s(MSG_X)).flex().items_center().rounded(s(TAG_R)).border(bw).border_color(T::bad()).bg(T::bg1())
        .whitespace_nowrap().text_size(s(MSG_TEXT)).text_color(T::bad()).child(m.del_msg.clone()).into_any_element()
}

/// Over the idea under the pointer, with nothing of its own to draw: its
/// tags' and its fold's tips, and the shared drag layer's (dropped on a
/// chat's box or a terminal its id goes in; on the map drag.rs moves it).
fn over(r: &Row, l: &Laid, at: Point<Pixels>) -> AnyElement {
    let tips = l.tags.iter().enumerate().map(|(i, (b, tip))| w::tip(spot(("mm-tag", i), b), tip.clone()).into_any_element());
    let fold = l.fold.iter().map(|b| w::tip(spot(("mm-fold", 0usize), b), if r.collapsed { format!("Show the {} under it", plural(r.kids, "idea")) } else { "Fold the ideas under it".into() }).into_any_element());
    div().id(SharedString::from(format!("mm-over-{}", r.id))).absolute().left(at.x).top(at.y).w(l.w).h(l.h)
        .when(!r.sending, |d| d.on_drag(w::RefDrag::new("mindmap", &r.id, r.text.clone()), |_, _, _, cx| cx.new(|_| crate::util::NoGhost)))
        .children(tips).children(fold).into_any_element()
}
fn spot(id: (&'static str, usize), b: &Bounds<Pixels>) -> Stateful<Div> { div().id(id).absolute().left(b.origin.x).top(b.origin.y).w(b.size.width).h(b.size.height) }

/// The idea in the hand: it follows the pointer over the whole window, a
/// chat or a terminal too, not clipped by the map.
fn in_hand(at: &At, window: &mut Window, cx: &mut App) -> Option<AnyElement> {
    let m = at.read(cx);
    let z = m.zoom;
    let r = m.rows.iter().find(|r| r.id == m.drag_id && r.kind == "node")?.clone();
    let (cache, x, y) = (m.ideas.clone(), m.drag_x - m.grab_x * z, m.drag_y - m.grab_y * z);
    let l = laid(&cache, &Row { lifted: false, sel: false, open: false, ..r.clone() }, z, idea_el::Look::Hand, false, window, cx);
    let card = div().relative().w(l.w).h(l.h).rounded(px(R * z)).shadow(lift()).child(MapEl { place: at.clone(), items: vec![Item { id: r.id, at: Point::default(), laid: l, tells: false }], z });
    Some(deferred(anchored().position(point(px(x), px(y))).child(w::layer(card))).with_priority(1).into_any_element())
}

/// A line from (x1, y1) to (x2, y2): out of the right edge, into the left.
pub(super) fn curve(pb: &mut PathBuilder, c: &[f32; 4], z: f32) {
    let pt = |x: f32, y: f32| point(px(x * z), px(y * z));
    let m = (c[0] + c[2]) / 2.;
    pb.move_to(pt(c[0], c[1]));
    pb.cubic_bezier_to(pt(c[2], c[3]), pt(m, c[1]), pt(m, c[3]));
}

/// The lines as paths at the map's origin, for one zoom, by their end points.
struct Edges { zoom: u32, paths: HashMap<([u32; 4], bool), Path<Pixels>> }

/// How far past the view the content is drawn (and recorded) on each side:
/// a quarter of the view, at most `PAN_MARGIN_MAX` (the margin's ideas cost
/// every frame that replays them, and every render draws them). None while
/// a pan follows close on another (`fast`): a sweep goes past any margin
/// within a few frames, and the content renders on those at the view's
/// size alone; once it stops, it renders once with the margin again.
const PAN_MARGIN_MAX: f32 = 200.;
const PAN_FAST: std::time::Duration = std::time::Duration::from_millis(20);
const PAN_SETTLE: std::time::Duration = std::time::Duration::from_millis(150);

pub(super) fn margin(vw: f32, vh: f32) -> (f32, f32) { ((vw / 4.).clamp(0., PAN_MARGIN_MAX), (vh / 4.).clamp(0., PAN_MARGIN_MAX)) }
fn margin_now(fast: bool, vw: f32, vh: f32) -> (f32, f32) { if fast { (0., 0.) } else { margin(vw, vh) } }

/// The map's content: the ideas and lines that cross the view and the
/// margin around it (`margin`), laid out at the map's origin. It renders
/// when the map changes or what is under the pointer does, and when a pan
/// goes past the margin it last rendered with; a pan within it replays it
/// moved. While ideas are on their way to new places it asks for each next
/// frame, and for none once they are there (MM20).
pub struct MapContent { at: At, pan: Entity<Pan>, edges: Option<Edges>, hot: Option<Hot>, fast: Rc<std::cell::Cell<bool>>, adds: Option<(u32, [Rc<Laid>; 3])>, _sub: Subscription }

impl MapContent {
    fn new(at: At, pan: Entity<Pan>, fast: Rc<std::cell::Cell<bool>>, cx: &mut Context<Self>) -> Self {
        // (Not the pan: a pan moves this view; it renders only past the margin.)
        let sub = cx.observe(&at, |_, _, cx| cx.notify());
        MapContent { at, pan, edges: None, hot: None, fast, adds: None, _sub: sub }
    }

    /// The lines in view: each tessellated once (at the map's origin, per
    /// zoom, kept by its end points: a new layout reuses the ones that did
    /// not move).
    fn lines(&mut self, list: &[[f32; 4]], dashed: bool, z: f32, view: [f32; 4]) -> Vec<Path<Pixels>> {
        let crosses = |c: &[f32; 4]| c[0].max(c[2]) >= view[0] && c[0].min(c[2]) <= view[2] && c[1].max(c[3]) >= view[1] && c[1].min(c[3]) <= view[3];
        if self.edges.as_ref().is_none_or(|e| e.zoom != z.to_bits() || e.paths.len() > 4000) { self.edges = Some(Edges { zoom: z.to_bits(), paths: HashMap::new() }); }
        let Some(cache) = self.edges.as_mut().map(|e| &mut e.paths) else { return vec![] };
        list.iter().filter(|c| crosses(c)).filter_map(|c| {
            let k = (c.map(f32::to_bits), dashed);
            if !cache.contains_key(&k) {
                let mut pb = PathBuilder::stroke(px((LINE * z).max(0.75)));
                if dashed { let d = px((DASH * z).max(1.)); pb = pb.dash_array(&[d, d]); }
                curve(&mut pb, c, z);
                cache.insert(k, pb.build().ok()?);
            }
            cache.get(&k).cloned()
        }).collect()
    }

    /// The content's elements, at the map's origin: this view's render, or
    /// (during a fast pan) built inline by the frame, as one view would.
    fn build(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        rendered("mindmap-map");
        let at = self.at.clone();
        let (panx, pany) = { let p = self.pan.read(cx); (p.x, p.y) };
        let (z, vw, vh, base, rows, lines, dashes, cache) = { let m = at.read(cx); (m.zoom, m.view_w, m.view_h, (m.base_w, m.base_h), m.rows.clone(), m.lay.curves.clone(), m.lay.dash_curves.clone(), m.ideas.clone()) };
        let (edit, moving, still_there) = { let m = at.read(cx); (m.edit.clone(), gliding(m), m.drag_id.is_empty()) };
        if moving { window.request_animation_frame(); }
        if cache.borrow().len() > rows.len() * 2 + 64 { cache.borrow_mut().clear(); }
        // The view and its margin (what the frame's wide clip records), in
        // the map's own (unscaled) units, with a margin for an idea's size.
        let (mx, my) = margin_now(self.fast.get(), vw, vh);
        let view = [(panx - mx) / z - NODE, (pany - my) / z - NODE, (panx + vw.max(1.) + mx) / z + PAD, (pany + vh.max(1.) + my) / z + NODE];
        let seen = |x: f32, y: f32, h: f32| x + NODE >= view[0] && x <= view[2] && y + h / 2. >= view[1] && y - h / 2. <= view[3];
        let (solid, dashed) = (self.lines(&lines, false, z, view), self.lines(&dashes, true, z, view));
        // Mixed with the ground: see-through lines that share a stretch
        // would come out brighter there.
        let ink = T::bg0().blend(T::line_2());
        let edges = canvas(|_, _, _| {}, move |b, _, window, _| for mut p in solid.into_iter().chain(dashed) {
            for v in p.vertices.iter_mut() { v.xy_position = v.xy_position + b.origin; }
            p.bounds.origin = p.bounds.origin + b.origin;
            window.paint_path(p, ink);
        }).absolute().top_0().left_0().w(px(base.0 * z)).h(px(base.1 * z));
        if self.adds.as_ref().is_none_or(|a| a.0 != z.to_bits()) { self.adds = Some((z.to_bits(), [Some(O_ADD), Some(O_DIM), None].map(|o| Rc::new(add_box(z, o, window, cx))))); }
        let hot = self.hot.clone().filter(|_| still_there);
        let on = match &hot { Some(Hot::Node(i)) | Some(Hot::Retry(i)) => Some((i.clone(), false)), Some(Hot::Fold(i)) => Some((i.clone(), true)), _ => None };
        // The ideas and the "add idea" boxes at rest: one element paints them
        // from their drawings (idea_el.rs), and the one under the pointer over
        // them, with all its words.
        let (mut rest, mut boxes, mut drawn): (Vec<Item>, Vec<AnyElement>, Vec<String>) = Default::default();
        let mut open: Option<(Row, Rc<Laid>, Point<Pixels>)> = None;
        for r in &rows {
            let (x, y) = place_now(at.read(cx), r);
            if !seen(x, y, r.h) { continue; }
            let left = crate::paint::r(px(x * z));
            match r.kind {
                "node" => {
                    drawn.push(r.id.clone());
                    if edit.as_deref() == Some(r.id.as_str()) { continue; }
                    let l = laid(&cache, r, z, idea_el::Look::Rest, false, window, cx);
                    let p = point(left, top_of(y, l.h, z));
                    if let Some((_, fold)) = on.as_ref().filter(|o| o.0 == r.id) {
                        let l = laid(&cache, r, z, idea_el::Look::Open, *fold, window, cx);
                        let p = point(left, top_of(y, l.h, z));
                        open = Some((r.clone(), l, p));
                    }
                    rest.push(Item { id: r.id.clone(), at: p, laid: l, tells: true });
                }
                "ghost" => {
                    let lit = matches!(&hot, Some(Hot::Ghost(i, _)) if *i == r.id);
                    let Some((_, a)) = &self.adds else { continue };
                    rest.push(Item { id: r.id.clone(), at: point(left, crate::paint::r(px((y - r.h / 2.) * z))), laid: a[if lit { 2 } else { r.dim as usize }].clone(), tells: false });
                }
                "drop" => boxes.push(drop_box(r, z)),
                _ => {}
            }
        }
        let m = at.read(cx);
        *m.drawn.borrow_mut() = drawn;
        *m.opened.borrow_mut() = open.as_ref().map(|(r, l, _)| (r.id.clone(), l.clone()));
        let deleting = rows.iter().find(|r| r.del).map(|r| delete_msg(m, r, z));
        // (The lines in a layer of their own under the ideas: in one layer a
        // path comes out over every box.)
        let mut content = div().id("mm-content").relative().w(px(vw.max(base.0 * z))).h(px(vh.max(base.1 * z)))
            .child(w::layer(edges)).child(w::layer(div().absolute().top_0().left_0().size_full().child(MapEl { place: at.clone(), items: rest, z }).children(boxes)));
        if let Some((r, l, p)) = open {
            let el = over(&r, &l, p);
            content = content.child(w::layer(div().absolute().top_0().left_0().size_full().child(MapEl { place: at.clone(), items: vec![Item { id: r.id, at: p, laid: l, tells: false }], z }).child(el)));
        }
        if let Some(r) = edit.and_then(|id| rows.iter().find(|r| r.id == id)) { content = content.child(w::layer(edit_box(&at, r, z, &m.ui.edit))); }
        if let Some(r) = rows.iter().find(|r| r.kind == "draft") { content = content.child(w::layer(draft_box(&at, r, z, &m.ui.draft))); }
        content.children(deleting.map(w::layer)).into_any_element()
    }
}

impl Render for MapContent {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { self.build(window, cx) }
}

/// The map's frame: what the pointer and the keys do, the scrollbars, and
/// the content panned by its `Pan` (a cached view of its own).
pub struct MapView {
    at: At, pan: Entity<Pan>, hot: Option<Hot>, pressed: Option<Hot>, content: Entity<MapContent>,
    /// The pan and zoom as last drawn.
    last_pan: Option<(f32, f32, f32)>,
    /// A pan close on another's heels (a wheel sweep, a drag of the
    /// scrollbar): the content is drawn without the margin until it stops
    /// (`pan_settle`), shared with the content (`margin_now`).
    fast: Rc<std::cell::Cell<bool>>,
    last_pan_at: Option<std::time::Instant>,
    pan_seq: u64,
    pan_settle: Option<Task<()>>,
    _subs: Vec<Subscription>,
}

impl MapView {
    pub(super) fn new(at: At, cx: &mut Context<Self>) -> Self {
        let pan = at.read(cx).pan();
        let subs = vec![cx.observe(&at, |_, _, cx| cx.notify()), cx.observe(&pan, |_, _, cx| cx.notify())];
        let fast = Rc::new(std::cell::Cell::new(false));
        let content = cx.new(|cx| MapContent::new(at.clone(), pan.clone(), fast.clone(), cx));
        MapView { at, pan, hot: None, pressed: None, content, last_pan: None, fast, last_pan_at: None, pan_seq: 0, pan_settle: None, _subs: subs }
    }

    fn hit(&self, p: Point<Pixels>, cx: &App) -> Option<Hot> { hit_in(self.at.read(cx), self.pan.read(cx), p) }

    /// The pointer onto another part: the content draws it (and renders)
    /// only when that changed.
    fn set_hot(&mut self, h: Option<Hot>, cx: &mut Context<Self>) {
        if h == self.hot { return; }
        self.hot = h.clone();
        cx.notify();
        self.content.update(cx, |c, cx| { c.hot = h; cx.notify(); });
    }

    fn pressed(&mut self, e: &MouseDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let h = self.hit(e.position, cx);
        *self.at.read(cx).last_press.borrow_mut() = Some((f32::from(e.position.x), f32::from(e.position.y), hot_name(&h)));
        self.pressed = h.clone();
        match h {
            Some(Hot::Node(id)) => node_down(&self.at, &id, f32::from(e.position.x), f32::from(e.position.y), cx),
            Some(_) => disarm(&self.at, cx),
            // The bare canvas: a press lets go of the idea and closes a box.
            None => canvas_press(&self.at, window, cx),
        }
    }

    fn released(&mut self, e: &MouseUpEvent, window: &mut Window, cx: &mut Context<Self>) {
        let (at, h) = (self.at.clone(), self.hit(e.position, cx));
        let same = self.pressed.take() == h;
        match h {
            Some(Hot::Node(id)) => return node_up(&at, &id, e.click_count, window, cx),
            Some(Hot::Fold(id)) if same => act(&at, "toggle", &id, window, cx),
            Some(Hot::Retry(id)) if same => act(&at, "retry", &id, window, cx),
            Some(Hot::Ghost(_, parent)) if same => act(&at, "ghost", &parent, window, cx),
            _ => {}
        }
        pointer_up(&at, window, cx);
    }

    /// The map is at another place than last drawn: nothing is hovered (the
    /// pointer's next move hovers what is under it; a press hits through `hit`
    /// regardless), and a pan close on the last one needs no margin until the
    /// pans stop.
    fn panned(&mut self, now_at: (f32, f32, f32), cx: &mut Context<Self>) {
        if self.last_pan == Some(now_at) { return; }
        if self.last_pan.is_some() && self.hot.is_some() { self.hot = None; self.content.update(cx, |c, cx| { c.hot = None; cx.notify(); }); }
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
        self.last_pan = Some(now_at);
    }
}

impl Render for MapView {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("mindmap-frame");
        let at = self.at.clone();
        let (panx, pany) = { let p = self.pan.read(cx); (p.x, p.y) };
        let (z, vw, vh, base_w, base_h, focus, held) = { let m = at.read(cx); (m.zoom, m.view_w, m.view_h, m.base_w, m.base_h, m.ui.canvas.clone(), !m.drag_id.is_empty()) };
        self.panned((panx, pany, z), cx);
        let (cw, ch) = (vw.max(base_w * z), vh.max(base_h * z));
        // The content at the pan, by whole device pixels (a move by a part
        // of one would draw it again, GPUI patch (b)).
        let sf = window.scale_factor().max(1.);
        let (ox, oy) = ((panx * sf).round() / sf, (pany * sf).round() / sf);
        let (mx, my) = margin_now(self.fast.get(), vw, vh);
        // During a fast pan the content renders on every frame anyway: the
        // frame builds it inline (one view, as before the split); else it is
        // the cached view a pan within its margin moves.
        let content = if self.fast.get() {
            let el = self.content.update(cx, |c, cx| c.build(window, cx));
            div().absolute().left(px(-ox)).top(px(-oy)).w(px(cw)).h(px(ch)).child(el).into_any_element()
        } else {
            self.content.clone().cached(StyleRefinement::default().absolute().left(px(-ox)).top(px(-oy)).w(px(cw)).h(px(ch))).into_any_element()
        };
        let clone = if held { in_hand(&at, window, cx) } else { None };
        let lh = window.line_height();
        // The canvas's scrollbars, over the map in their own layer (a thumb
        // lies over the ideas).
        let corner = if cw > vw + 1. && ch > vh + 1. { T::GAP_6 } else { px(0.) };
        let (a1, a2) = (at.clone(), at.clone());
        let vbar = w::scrollbar("mm-vbar", true, vh, ch, pany, corner, window, cx, move |y, _, cx| { let x = scroll_now(&a1, cx).0; set_scroll(&a1, x, y, cx); });
        let hbar = w::scrollbar("mm-hbar", false, vw, cw, panx, corner, window, cx, move |x, _, cx| { let y = scroll_now(&a2, cx).1; set_scroll(&a2, x, y, cx); });
        let tab = |back: bool| { let at = at.clone(); move |window: &mut Window, cx: &mut App| { if !key(&at, &super::Key { key: "tab", ctrl: false, shift: back, alt: false }, window, cx) { cx.propagate(); } } };
        let (forth, back) = (tab(false), tab(true));
        let (on_key, on_scroll, on_pinch, on_out, on_lay, on_moves) = (at.clone(), at.clone(), at.clone(), at.clone(), at.clone(), at.clone());
        // Where the canvas is in the window, for a point of an event.
        let local = |at: &At, p: Point<Pixels>, cx: &App| { let m = at.read(cx); (f32::from(p.x) - m.canvas_x, f32::from(p.y) - m.canvas_y) };
        // A press anywhere in it gives it the keys. The clip is a wide clip
        // (GPUI patch (e)): the content is recorded `margin` past the view on
        // each side, as far as it draws.
        div().id("mindmap").track_focus(&focus).relative().size_full().overflow_hidden().wide_clip(size(px(mx), px(my)))
            .key_context(MAP_CONTEXT)
            .on_action(move |_: &MapTab, window, cx| forth(window, cx))
            .on_action(move |_: &MapBackTab, window, cx| back(window, cx))
            .on_key_down(move |e: &KeyDownEvent, window, cx| if key(&on_key, &key_of(&e.keystroke), window, cx) { cx.stop_propagation(); })
            .when(self.hot.is_some(), |d| d.cursor_pointer())
            // The ideas, their folds and the "add idea" boxes are hit here
            // (they are drawn without handlers). The boxes typed in take their
            // own. (A held press's moves are taken window-wide: the canvas
            // below.)
            .on_mouse_move(cx.listener(|this, e: &MouseMoveEvent, _, cx| { let h = if this.at.read(cx).drag_id.is_empty() { this.hit(e.position, cx) } else { None }; this.set_hot(h, cx); }))
            .on_mouse_down_out(move |e: &MouseDownEvent, _, cx| pressed_out(&on_out, e.position, cx))
            .on_hover(cx.listener(|this, on: &bool, _, cx| if !*on { this.set_hot(None, cx); }))
            .on_mouse_down(MouseButton::Left, cx.listener(Self::pressed))
            .on_mouse_up(MouseButton::Left, cx.listener(Self::released))
            // The wheel scrolls the map both ways (Shift: sideways); Ctrl and the wheel zoom about the pointer.
            .on_scroll(move |e: &ScrollEvent, _, cx| {
                let d = e.delta.pixel_delta(lh);
                let (x, y) = local(&on_scroll, e.position, cx);
                if e.modifiers.control { wheel_zoom(&on_scroll, f32::from(d.y), x, y, cx); }
                else {
                    let (dx, dy) = if e.modifiers.shift && d.x == px(0.) { (d.y, px(0.)) } else { (d.x, d.y) };
                    scroll_by(&on_scroll, f32::from(dx), f32::from(dy), cx);
                }
                cx.stop_propagation();
            })
            // A touchpad's pinch zooms about its centre, as Ctrl and the wheel do.
            .on_pinch(move |e: &PinchEvent, _, cx| {
                let (x, y) = local(&on_pinch, e.position, cx);
                pinch_zoom(&on_pinch, e.delta, x, y, cx);
                cx.stop_propagation();
            })
            .child(canvas(move |b, _, cx| canvas_measured(&on_lay, b, cx), move |b, _, window, _| {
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
                let at = on_moves.clone();
                window.on_mouse_event(move |e: &MouseMoveEvent, phase, window, cx| {
                    if phase == DispatchPhase::Capture && pressing(&at, cx) { pointer_move(&at, f32::from(e.position.x), f32::from(e.position.y), window, cx); }
                });
                // In the capture phase: a drop target (a chat's box, a
                // terminal) stops the release's bubble, and the idea in hand
                // stayed over it (the owner, 22 Nov).
                let at = on_moves.clone();
                window.on_mouse_event(move |e: &MouseUpEvent, phase, window, cx| {
                    if phase == DispatchPhase::Capture && e.button == MouseButton::Left && !b.contains(&e.position) && pressing(&at, cx) { release_outside(&at, window, cx); }
                });
            }).absolute().top_0().left_0().size_full())
            .child(content)
            .children(clone)
            .when(vbar.is_some() || hbar.is_some(), |d| d.child(w::layer(div().absolute().top_0().left_0().size_full().children(vbar).children(hbar))))
    }
}
