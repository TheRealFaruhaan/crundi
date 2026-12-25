//! What the canvas draws, placed at the pan by the frame (`view.rs`): the ground's dots, the drawing itself, and over
//! it what is hovered, chosen or dragged. Each is a view of its own, so a pan moves them as they were recorded, and a
//! hover or a choice draws only its own few lines and never the drawing under it.

use super::draw::{box_live, faint, line_tone, line_width, paint_path, Drawn, Kept, LineTone, Look};
use super::edit::Pick;
use super::say::Live;
use super::scene::{grow, note_port, port_at, toggle_rect, Hit, Scene};
use super::sizes as z;
use super::Mode;
use super::rendered;
use crundi_core::flow::model::{Line, NodeKind, Rect};
use crundi_core::flow::route::{p, P};
use crundi_theme::{Ico, T};
use crundi_widgets as w;
use gpui::*;
use std::collections::HashSet;
use std::rc::Rc;

/// What the views of one canvas share: what is where, what it says, where the person looks, what they are at. It
/// tells nobody by itself; `CanvasView` tells the views whose part of it changed.
pub struct Stage {
    pub mode: Mode,
    pub scene: Option<Rc<Scene>>,
    pub live: Rc<Live>,
    /// A past moment is shown: its dots stand still.
    pub past: bool,
    pub zoom: f32,
    /// Where the factory's (0, 0) is, from the canvas's corner.
    pub pan: (f32, f32),
    /// The canvas's place in the window and its size (0 before it is first drawn).
    pub at: Point<Pixels>,
    pub size: (f32, f32),
    pub sel: Option<Pick>,
    /// The step the keyboard is on.
    pub ring: Option<String>,
    pub hot: Option<Hit>,
    /// The words of what the pointer is on, and its box.
    pub tip: Option<(Rect, String)>,
    /// The ground in hand: a pan.
    pub panning: bool,
    /// A step in hand: left out of the drawing, drawn over it instead.
    pub lifted: Option<String>,
    /// A line being drawn, from the pointer or the menu.
    pub connect: Option<Connect>,
    /// What is in hand, as it is drawn now.
    pub hand: Hand,
    pub kept: Kept,
}

/// An output being led somewhere: the steps it may lead to stand out, the others are dim.
#[derive(Clone, Debug, PartialEq)]
pub struct Connect { pub from: String, pub handle: String, pub allowed: HashSet<String>, pub over: Option<String> }

#[derive(Default)]
pub enum Hand {
    #[default]
    None,
    /// A step (its id) at a new corner, with its lines as they run now.
    Step { id: String, at: P, lines: Vec<Line> },
    /// A line's way from its port to the pointer.
    Line { points: Vec<P>, note: bool },
}

impl Stage {
    pub fn new(mode: Mode) -> Self {
        Stage { mode, scene: None, past: false, live: Rc::default(), zoom: 1.0, pan: (0.0, 0.0), at: Point::default(), size: (0.0, 0.0), sel: None, ring: None, hot: None, tip: None, panning: false, lifted: None, connect: None, hand: Hand::None, kept: Kept::default() }
    }
    pub fn look(&self) -> Look { Look::at(self.zoom, self.mode.runs() && !self.past) }
    /// The factory's point under a place on the canvas.
    pub fn world(&self, x: f32, y: f32) -> P { p(((x - self.pan.0) / self.zoom) as f64, ((y - self.pan.1) / self.zoom) as f64) }
    /// Where a point of the factory is on the canvas.
    pub fn screen(&self, q: P) -> (f32, f32) { (q.x as f32 * self.zoom + self.pan.0, q.y as f32 * self.zoom + self.pan.1) }
    /// What the drawing covers: the factory and what lies round it (issue cards, lanes, words).
    pub fn sheet(&self) -> Rect {
        let b = self.scene.as_ref().map(|s| s.bounds).unwrap_or_default();
        let g = grow(b, 256.0);
        let (x, y) = (g.x.floor(), g.y.floor());
        Rect { x, y, w: (g.r() - x).ceil(), h: (g.b() - y).ceil() }
    }
    /// The part of the factory a view with this margin shows.
    pub fn view(&self, (mx, my): (f32, f32)) -> Rect {
        let (a, b) = (self.world(-mx, -my), self.world(self.size.0 + mx, self.size.1 + my));
        Rect { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y }
    }
    /// The steps whose note ports show: the one the pointer is on, and the chosen one.
    pub fn noted(&self) -> Vec<&str> {
        let hot = match &self.hot { Some(Hit::Node(i) | Hit::Port { node: i, .. }) => Some(i.as_str()), _ => None };
        let sel = match &self.sel { Some(Pick::Node(i)) => Some(i.as_str()), _ => None };
        hot.into_iter().chain(sel).collect()
    }
    /// The pointer over what it is on: a hand on the ground (closed while it pans), a cross on a port, a finger else.
    fn cursor(&self) -> CursorStyle {
        if self.panning { return CursorStyle::ClosedHand; }
        match &self.hot { None | Some(Hit::Ground) => CursorStyle::OpenHand, Some(Hit::Port { .. }) => CursorStyle::Crosshair, _ => CursorStyle::PointingHand }
    }
}

// ─── The ground ───

/// The dots, 16 apart on the screen: laid one step past the view on every side, so a pan moves them within that step.
pub struct Ground;
impl Render for Ground {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        rendered("canvas-ground");
        canvas(|_, _, _| {}, |b, _, window, _| window.paint_layer(b, |window| {
            let (w, h) = (f32::from(b.size.width), f32::from(b.size.height));
            let mut y = 0.0;
            while y < h {
                let mut x = 0.0;
                while x < w { window.paint_quad(fill(Bounds::new(b.origin + point(px(x), px(y)), size(px(1.), px(1.))), T::line())); x += z::DOTS; }
                y += z::DOTS;
            }
        })).size_full()
    }
}

// ─── The drawing ───

/// The frames, lines, words and cards that cross the view and its margin, in one element. It renders when what it
/// draws changed, and when a pan leaves the margin it was recorded with.
pub struct Content { stage: Entity<Stage>, pub margin: Rc<std::cell::Cell<(f32, f32)>> }

/// One frame's box, and its title.
struct FrameInk { r: Rect, edge: Hsla, fill: Option<Hsla>, head: Option<Rc<Drawn>> }
#[derive(Default)]
struct Ink { frames: Vec<FrameInk>, lines: Vec<(Rc<Path<Pixels>>, Hsla)>, words: Vec<(P, Rc<Drawn>)>, cards: Vec<(P, Rc<Drawn>)>, ports: Vec<(P, Hsla, bool)>, dim: Vec<(Rect, f32)>, lit: Vec<(Rect, f32)> }

impl Content {
    pub fn new(stage: Entity<Stage>) -> Self { Content { stage, margin: Rc::default() } }

    /// The drawing: this view's render, or (while a fast pan leaves every margin) built by the frame itself.
    pub fn build(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        rendered("canvas-content");
        let m = self.margin.get();
        let (ink, zoom, sheet) = self.stage.update(cx, |s, cx| (s.ink(m, window, cx), s.zoom, s.sheet()));
        canvas(|_, _, _| {}, move |b, _, window, cx| ink.paint(b, zoom, &sheet, window, cx)).size_full().into_any_element()
    }
}
impl Render for Content {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement { self.build(window, cx) }
}

fn corner(kind_small: bool) -> f32 { if kind_small { z::SMALL_R } else { z::CARD_R } }

impl Stage {
    fn ink(&mut self, margin: (f32, f32), window: &mut Window, cx: &App) -> Ink {
        let mut out = Ink::default();
        let Some(scene) = self.scene.clone() else { return out };
        let (view, look, live) = (self.view(margin), self.look(), self.live.clone());
        let (cards, lines) = scene.seen(&view);
        let kept = &mut self.kept;
        let (wide, left) = line_width(self.zoom, window);
        let put = |id: &str, r: &Rect, rad: f32, out: &mut Ink| if let Some(c) = &self.connect {
            if c.allowed.contains(id) { out.lit.push((*r, rad)); } else if c.from != id { out.dim.push((*r, rad)); }
        };
        for f in &scene.frames {
            if !super::scene::meets(&f.at.rect, &view) { continue; }
            let q = p(f.at.rect.x, f.at.rect.y);
            if f.at.closed {
                if self.lifted.as_deref() == Some(f.at.id.as_str()) { continue; }
                out.cards.push((q, kept.dept(f, box_live(&live, &f.at.id), look, window, cx)));
                out.ports.push((p(f.at.rect.cx(), f.at.rect.y), T::line_2(), false));
                out.ports.push((p(f.at.rect.r(), f.at.rect.cy()), T::ok(), false));
                put(&f.at.id, &f.at.rect, z::FRAME_R, &mut out);
                continue;
            }
            let edge = if f.at.director { T::warn().opacity(0.45) } else if f.bad { T::bad().opacity(0.55) } else if f.warn { T::warn().opacity(0.55) } else { T::accent().opacity(0.5) };
            out.frames.push(FrameInk { r: f.at.rect, edge, fill: (!f.at.director).then(|| T::accent().opacity(0.05)), head: Some(kept.head(f, &live, look, window, cx)) });
        }
        for i in lines {
            let l = &scene.lines[i];
            if self.lifted.as_ref().is_some_and(|x| *x == l.source || *x == l.target) { continue; }
            let x = live.lines.get(&l.id);
            let tone = line_tone(l, x, scene.bad_lines.contains(&l.id));
            if let Some(path) = kept.line(l, wide) { out.lines.push((path, tone.stroke().opacity(if self.connect.is_some() { left * z::O_DIM } else { left }))); }
            if let Some(d) = kept.words(l, x, tone, look, window, cx) { out.words.push((p(l.words_at.x - d.w as f64 / 2.0, l.words_at.y - d.h as f64 / 2.0), d)); }
        }
        // A job the Director handed out: a dashed line straight to its person's step.
        if !live.jobs.is_empty() && let Some(dir) = scene.cards.iter().find(|c| c.at.kind == NodeKind::Director) {
            let from = dir.at.ports.iter().find(|t| t.handle != "finish").map_or(p(dir.at.rect.cx(), dir.at.rect.b()), |t| t.at);
            for to in live.jobs.iter().filter_map(|id| scene.card(id)).filter(|c| c.at.id != dir.at.id) {
                let (pts, mid) = way(from, to.at.input);
                if let Some(path) = kept.path(&pts, super::draw::Dash::Job, wide) { out.lines.push((path, T::accent().opacity(left))); }
                let d = kept.job(look, window, cx);
                out.words.push((p(mid.x - d.w as f64 / 2.0, mid.y - d.h as f64 / 2.0), d));
            }
        }
        for i in cards {
            let c = &scene.cards[i];
            if self.lifted.as_deref() == Some(c.at.id.as_str()) { continue; }
            out.cards.push((p(c.at.rect.x, c.at.rect.y), kept.card(c, live.cards.get(&c.at.id), look, window, cx)));
            card_ports(c, &mut out.ports);
            put(&c.at.id, &c.at.rect, corner(c.small), &mut out);
        }
        out
    }
}

/// Its way in at the top, its outputs along the bottom, its Finish at the right.
fn card_ports(c: &super::scene::Card, out: &mut Vec<(P, Hsla, bool)>) {
    if c.at.kind != NodeKind::Start { out.push((p(c.at.rect.cx(), c.at.rect.y), T::line_2(), false)); }
    for t in &c.at.ports { out.push((port_at(&t.handle, t.at), if t.handle == "finish" { T::ok() } else { T::line_2() }, false)); }
}

/// The way from an output down to a step's way in, as core draws a line between two points.
fn way(a: P, b: P) -> (Vec<P>, P) {
    use crundi_core::flow::route::{simplify, smooth_step, Handle, Side};
    let (pts, mid) = smooth_step(Handle { x: a.x, y: a.y, side: Side::Bottom }, Handle { x: b.x, y: b.y, side: Side::Top }, 16.0);
    (simplify(&pts), mid)
}

/// From the sheet's corner to a place in the window.
#[derive(Clone, Copy)]
struct Place { o: Point<Pixels>, zoom: f32, x: f64, y: f64 }
impl Place {
    fn new(b: Bounds<Pixels>, zoom: f32, sheet: &Rect) -> Self { Place { o: b.origin, zoom, x: sheet.x, y: sheet.y } }
    fn at(&self, q: P) -> Point<Pixels> { self.o + point(px(((q.x - self.x) as f32) * self.zoom), px(((q.y - self.y) as f32) * self.zoom)) }
    fn rect(&self, r: &Rect) -> Bounds<Pixels> { Bounds { origin: self.at(p(r.x, r.y)), size: size(px(r.w as f32 * self.zoom), px(r.h as f32 * self.zoom)) } }
    fn px(&self, v: f32) -> Pixels { px(v * self.zoom) }
}

fn outline(b: Bounds<Pixels>, r: Pixels, w: Pixels, c: Hsla, style: BorderStyle, window: &mut Window) { window.paint_quad(quad(b, Corners::all(r).clamp_radii_for_quad_size(b.size), Hsla { a: 0., ..c }, Edges::all(w), c, style)); }

/// A port: 8 round, hollow in its line's colour; the one the pointer is on filled with the accent.
fn port(pl: &Place, q: P, c: Hsla, on: bool, dashed: bool, window: &mut Window) {
    let s = pl.px(z::PORT);
    let b = Bounds { origin: pl.at(q) - point(s / 2., s / 2.), size: size(s, s) };
    let (f, c) = if on { (T::accent(), T::accent()) } else { (T::bg0(), c) };
    // (Its edge is see-through in the tokens: on the ground's own colour, over the card's.)
    window.paint_quad(quad(b, Corners::all(s / 2.), T::bg0(), Edges::default(), transparent_black(), BorderStyle::Solid));
    window.paint_quad(quad(b, Corners::all(s / 2.), f, Edges::all(pl.px(z::PORT_EDGE).max(px(0.75))), faint(c, f32::from(pl.px(z::PORT_EDGE)), window), if dashed { BorderStyle::Dashed } else { BorderStyle::Solid }));
}

/// The ring round a chosen step: 1 of the ground's colour, then 2 of `c`.
fn ring(pl: &Place, r: &Rect, rad: f32, c: Hsla, window: &mut Window) {
    outline(pl.rect(&grow(*r, z::RING_GAP as f64)), pl.px(rad + z::RING_GAP), pl.px(z::RING_GAP), T::bg0(), BorderStyle::Solid, window);
    outline(pl.rect(&grow(*r, (z::RING_GAP + z::RING) as f64)), pl.px(rad + z::RING_GAP + z::RING), pl.px(z::RING), c, BorderStyle::Solid, window);
}

impl Ink {
    /// Bottom up, each a layer of its own: frames, lines, the words on them, cards, their ports and marks.
    fn paint(&self, b: Bounds<Pixels>, zoom: f32, sheet: &Rect, window: &mut Window, cx: &mut App) {
        let pl = Place::new(b, zoom, sheet);
        window.paint_layer(b, |window| for f in &self.frames {
            let r = pl.rect(&f.r);
            let rad = Corners::all(pl.px(z::FRAME_R)).clamp_radii_for_quad_size(r.size);
            if let Some(c) = f.fill { window.paint_quad(quad(r, rad, c, Edges::default(), transparent_black(), BorderStyle::Solid)); }
            outline(r, pl.px(z::FRAME_R), pl.px(z::FRAME_EDGE).max(px(0.75)), faint(f.edge, f32::from(pl.px(z::FRAME_EDGE)), window), BorderStyle::Dashed, window);
            if let Some(h) = &f.head { h.paint(pl.at(p(f.r.x, f.r.y)), zoom, window, cx); }
        });
        let o = pl.at(p(0.0, 0.0));
        // (No layer: GPUI lays each path's own box over the picture, so in one layer two whose boxes cross would be laid
        // twice, and a see-through line comes out near white. Each of its own order, they are laid once, together.)
        for (path, c) in &self.lines { paint_path(path, o, zoom, *c, window); }
        if !self.words.is_empty() { window.paint_layer(b, |window| for (q, d) in &self.words { d.paint(pl.at(*q), zoom, window, cx); }); }
        window.paint_layer(b, |window| for (q, d) in &self.cards { d.paint(pl.at(*q), zoom, window, cx); });
        window.paint_layer(b, |window| {
            if zoom > 0.3 { for (q, c, on) in &self.ports { port(&pl, *q, *c, *on, false, window); } }
            for (q, d) in &self.cards { d.paint_over(pl.at(*q), zoom, window, cx); }
        });
        if !self.dim.is_empty() || !self.lit.is_empty() {
            window.paint_layer(b, |window| {
                for (r, rad) in &self.dim { let r = pl.rect(&grow(*r, 4.0)); window.paint_quad(quad(r, Corners::all(pl.px(rad + 4.0)), T::bg0().opacity(1.0 - z::O_DIM), Edges::default(), transparent_black(), BorderStyle::Solid)); }
                for (r, rad) in &self.lit { ring(&pl, r, *rad, T::ok().opacity(0.7), window); }
            });
        }
    }
}

// ─── Over the drawing ───

/// The ring round what is chosen, the line that is, the step the keyboard is on, what the pointer is on and its shape.
pub struct Over { stage: Entity<Stage> }
impl Over { pub fn new(stage: Entity<Stage>) -> Self { Over { stage } } }

impl Render for Over {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("canvas-over");
        let (cursor, tip) = { let s = self.stage.read(cx); (s.cursor(), s.tip.clone()) };
        let (rings, line, ports, toggle, zoom, sheet) = self.stage.update(cx, |s, cx| {
            let (zoom, sheet, look) = (s.zoom, s.sheet(), s.look());
            let Some(scene) = s.scene.clone() else { return (vec![], None, vec![], None, zoom, sheet) };
            let held = |id: &str| s.lifted.as_deref() == Some(id);
            let shape = |id: &str| {
                if let Some(c) = scene.card(id) { return Some((c.at.rect, corner(c.small))); }
                let f = scene.frame(id).or_else(|| scene.hidden_by.get(id).and_then(|b| scene.closed(b)))?;
                Some((f.at.rect, z::FRAME_R))
            };
            let mut rings: Vec<(Rect, f32, Hsla)> = vec![];
            if let Some(id) = s.ring.as_deref().filter(|id| !held(id)) && let Some((r, rad)) = shape(id) { rings.push((r, rad, T::accent().opacity(0.5))); }
            if let Some(Pick::Node(id)) = &s.sel && !held(id) && let Some((r, rad)) = shape(id) { rings.push((r, rad, T::accent())); }
            // The chosen line, once more in the accent, 2 wide, over what crosses it.
            let line = match &s.sel { Some(Pick::Edge(id)) => scene.line(id).filter(|l| !held(&l.source) && !held(&l.target)), _ => None }.and_then(|l| {
                let path = s.kept.path(&l.points, if super::scene::is_note(l) { super::draw::Dash::Note } else { super::draw::Dash::None }, z::LINE_W_SEL.max(line_width(s.zoom, window).0))?;
                let d = s.kept.words(l, s.live.lines.get(&l.id), LineTone::Sel, look, window, cx).map(|d| (p(l.words_at.x - d.w as f64 / 2.0, l.words_at.y - d.h as f64 / 2.0), d));
                Some((path, d))
            });
            let mut ports: Vec<(P, Hsla, bool, bool)> = vec![];
            // (The ring goes under a step's ports, so they are drawn again over it.)
            for id in [s.ring.as_deref(), match &s.sel { Some(Pick::Node(i)) => Some(i.as_str()), _ => None }].into_iter().flatten().filter(|id| !held(id)) {
                let mut own = vec![];
                if let Some(c) = scene.card(id) { card_ports(c, &mut own); } else if let Some(f) = scene.closed(id) { own.push((p(f.at.rect.cx(), f.at.rect.y), T::line_2(), false)); own.push((p(f.at.rect.r(), f.at.rect.cy()), T::ok(), false)); }
                ports.extend(own.into_iter().map(|(q, c, on)| (q, c, on, false)));
            }
            let hot_step = match &s.hot { Some(Hit::Node(i) | Hit::Port { node: i, .. }) => Some(i.as_str()), _ => None };
            if s.mode.edits() {
                let on = |id: &str, h: &str| matches!(&s.hot, Some(Hit::Port { node, handle }) if node == id && handle == h);
                let chosen = match &s.sel { Some(Pick::Node(i)) => Some(i.as_str()), _ => None };
                let mut seen: Vec<&str> = vec![];
                for id in [hot_step, chosen].into_iter().flatten() {
                    if seen.contains(&id) || held(id) { continue; }
                    seen.push(id);
                    if let Some(c) = scene.card(id) {
                        if c.agent { ports.push((note_port(&c.at.rect, true), T::warn(), false, true)); ports.push((note_port(&c.at.rect, false), T::warn(), on(id, "note"), true)); }
                        for t in &c.at.ports { if on(id, &t.handle) { ports.push((port_at(&t.handle, t.at), T::accent(), true, false)); } }
                    } else if let Some(f) = scene.closed(id) {
                        // (Its manager's: a note for the department is one for them.)
                        ports.push((note_port(&f.at.rect, true), T::warn(), false, true));
                        ports.push((note_port(&f.at.rect, false), T::warn(), on(id, "note"), true));
                        if on(id, "finish") { ports.push((p(f.at.rect.r(), f.at.rect.cy()), T::accent(), true, false)); }
                    }
                }
            }
            let toggle = match &s.hot { Some(Hit::Toggle(id)) => scene.frame(id).map(|f| (toggle_rect(&f.at.rect), f.at.closed)), _ => None };
            (rings, line, ports, toggle, zoom, sheet)
        });
        // (Its words are a box of its own over what they are about: another thing's start their wait again.)
        let tip = tip.map(|(r, words)| {
            let at = |v: f64, o: f64| px((v - o) as f32 * zoom);
            w::tip(div().id(SharedString::from(format!("canvas-tip-{}-{}", r.x, r.y))).absolute().left(at(r.x, sheet.x)).top(at(r.y, sheet.y)).w(px(r.w as f32 * zoom)).h(px(r.h as f32 * zoom)), words)
        });
        let drawn = canvas(|b, window, _| window.insert_hitbox(b, HitboxBehavior::Normal), move |b, hitbox, window, cx| {
            window.set_cursor_style(cursor, &hitbox);
            let pl = Place::new(b, zoom, &sheet);
            if let Some((path, d)) = &line {
                window.paint_layer(b, |window| paint_path(path, pl.at(p(0.0, 0.0)), zoom, T::accent(), window));
                if let Some((q, d)) = d { window.paint_layer(b, |window| d.paint(pl.at(*q), zoom, window, cx)); }
            }
            if rings.is_empty() && ports.is_empty() && toggle.is_none() { return; }
            window.paint_layer(b, |window| {
                for (r, rad, c) in &rings { ring(&pl, r, *rad, *c, window); }
                for (q, c, on, dashed) in &ports { port(&pl, *q, *c, *on, *dashed, window); }
                if let Some((r, closed)) = &toggle {
                    let t = pl.rect(r);
                    window.paint_quad(quad(t, Corners::all(pl.px(z::TOGGLE_R)), T::bg3(), Edges::default(), transparent_black(), BorderStyle::Solid));
                    let s = pl.px(z::ICON);
                    let i = if *closed { Ico::Max } else { Ico::Min };
                    let _ = window.paint_svg(Bounds { origin: t.origin + point((t.size.width - s) / 2., (t.size.height - s) / 2.), size: size(s, s) }, SharedString::from(format!("{}{}.svg", crundi_theme::ICO_DIR, i.name())), None, TransformationMatrix::unit(), T::t1(), cx);
                }
            });
        }).size_full();
        div().relative().size_full().child(drawn).children(tip)
    }
}

/// What is in hand: a step with its lines where they would be, or a line on its way to a step.
pub struct InHand { stage: Entity<Stage> }
impl InHand { pub fn new(stage: Entity<Stage>) -> Self { InHand { stage } } }

impl Render for InHand {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        rendered("canvas-hand");
        type Lines = Vec<(Rc<Path<Pixels>>, Hsla)>;
        let (lines, words, card, target, zoom, sheet) = self.stage.update(cx, |s, cx| {
            let (zoom, sheet, look, live) = (s.zoom, s.sheet(), s.look(), s.live.clone());
            let (mut lines, mut words): (Lines, Vec<(P, Rc<Drawn>)>) = (vec![], vec![]);
            let (wide, left) = line_width(zoom, window);
            let mut card = None;
            let mut target = None;
            let Some(scene) = s.scene.clone() else { return (lines, words, card, target, zoom, sheet) };
            match &s.hand {
                Hand::None => {}
                Hand::Step { id, at, lines: ls } => {
                    for l in ls {
                        // (Not kept: each stands for one moment of the drag.)
                        if let Some(path) = super::draw::line_path(&l.points, if super::scene::is_note(l) { super::draw::Dash::Note } else { super::draw::Dash::None }, wide) { lines.push((Rc::new(path), line_tone(l, live.lines.get(&l.id), scene.bad_lines.contains(&l.id)).stroke().opacity(left))); }
                        if let Some(d) = s.kept.words(l, live.lines.get(&l.id), line_tone(l, None, false), look, window, cx) { words.push((p(l.words_at.x - d.w as f64 / 2.0, l.words_at.y - d.h as f64 / 2.0), d)); }
                    }
                    if let Some(c) = scene.card(id) {
                        let r = Rect { x: at.x, y: at.y, ..c.at.rect };
                        let by = (at.x - c.at.rect.x, at.y - c.at.rect.y);
                        let mut ports = vec![];
                        card_ports(c, &mut ports);
                        for t in &mut ports { t.0 = p(t.0.x + by.0, t.0.y + by.1); }
                        card = Some((r, corner(c.small), s.kept.card(c, live.cards.get(id), look, window, cx), ports));
                    } else if let Some(f) = scene.closed(id) {
                        card = Some((Rect { x: at.x, y: at.y, ..f.at.rect }, z::FRAME_R, s.kept.dept(f, box_live(&live, id), look, window, cx), vec![]));
                    }
                }
                Hand::Line { points, note } => {
                    if let Some(path) = super::draw::line_path(points, if *note { super::draw::Dash::Note } else { super::draw::Dash::None }, wide) { lines.push((Rc::new(path), T::accent().opacity(left))); }
                    target = s.connect.as_ref().and_then(|c| c.over.as_deref()).and_then(|id| scene.card(id).map(|c| (c.at.rect, corner(c.small))).or_else(|| scene.closed(id).map(|f| (f.at.rect, z::FRAME_R))));
                }
            }
            (lines, words, card, target, zoom, sheet)
        });
        canvas(|_, _, _| {}, move |b, _, window, cx| {
            let pl = Place::new(b, zoom, &sheet);
            let o = pl.at(p(0.0, 0.0));
            for (path, c) in &lines { paint_path(path, o, zoom, *c, window); }
            if !words.is_empty() { window.paint_layer(b, |window| for (q, d) in &words { d.paint(pl.at(*q), zoom, window, cx); }); }
            if let Some((r, rad, d, ports)) = &card {
                window.paint_layer(b, |window| { d.paint(pl.at(p(r.x, r.y)), zoom, window, cx); ring(&pl, r, *rad, T::accent(), window); });
                window.paint_layer(b, |window| for (q, c, _) in ports { port(&pl, *q, *c, false, false, window); });
            }
            if let Some((r, rad)) = &target { window.paint_layer(b, |window| ring(&pl, r, *rad, T::accent(), window)); }
        }).size_full()
    }
}
