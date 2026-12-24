//! What is where on the canvas, worked out once per change of the factory, its folds, its cards' sizes or a Dry
//! run's holders, never while it is drawn. The boxes, the frames, the lines and their words are core's
//! (`crundi_core::flow::model::canvas`); this adds each card's words, a grid that answers what crosses a view, and the
//! hit test. No element and no handler per card: a press asks `Scene::hit`.

use super::edit::Pick;
use super::say::{self, CardLive, Live, Say};
use super::sizes as z;
use crundi_core::flow::live::Dot;
use crundi_core::flow::model::{canvas, node_issues, Canvas, CanvasIn, FrameBox, Line, LineKind, NodeBox, NodeKind, Rect, HANDLE_OFF};
use crundi_core::flow::route::{p, P};
use crundi_core::flow::tree::{self, branches_of, node_id};
use crundi_core::flow::words::WORDS_H;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;
use std::sync::Arc;

/// How wide words are (at zoom 1): a card is as wide as what it says.
pub trait Measure {
    fn width(&mut self, text: &str, size: f32, medium: bool, mono: bool) -> f64;
}

/// A step as drawn.
pub struct Card {
    pub at: NodeBox,
    pub say: Rc<Say>,
    pub small: bool,
    /// People: they can leave a note.
    pub agent: bool,
}

/// A department's frame, open or closed, or the Director's.
pub struct Frame {
    pub at: FrameBox,
    /// The department's name, for its toggle ("Close Web shell").
    pub name: String,
    pub branches: Vec<(String, String)>,
    pub warn: bool,
    pub bad: bool,
}

/// What the cells of the grid hold: the places in `cards` and in `lines`.
#[derive(Default)]
struct Cell { cards: Vec<u32>, lines: Vec<u32> }

const CELL: f64 = 512.0;

pub struct Scene {
    pub factory: Arc<Value>,
    pub cards: Vec<Card>,
    /// Shallowest first, the Director's before them all.
    pub frames: Vec<Frame>,
    pub lines: Vec<Line>,
    /// Connections with an error.
    pub bad_lines: HashSet<String>,
    pub routes: HashMap<String, Vec<P>>,
    pub hidden_by: HashMap<String, String>,
    /// The cards and frames: what a fit shows.
    pub bounds: Rect,
    grid: HashMap<(i32, i32), Cell>,
}

/// What a scene is made for.
#[derive(Clone, Default, PartialEq)]
pub struct SceneIn {
    pub closed: HashSet<String>,
    pub validation: Value,
    pub tokens: Vec<(String, String)>,
    pub sizes: HashMap<String, (f64, f64)>,
}

impl SceneIn {
    /// What core works the canvas out from. (Apart from `Scene::of`, so it can run off the UI thread.)
    pub fn canvas_in(&self) -> CanvasIn {
        CanvasIn { closed: self.closed.clone(), issues: node_issues(&self.validation), tokens: self.tokens.clone(), sizes: self.sizes.clone(), ..Default::default() }
    }
}

/// What a person has that no card, frame or line shows.
const UNSEEN: [&str; 9] = ["persona", "model", "effort", "memory", "tools", "skills", "presets", "runsOn", "autocompact"];

/// Two factories that are drawn the same, as long as their cards say the same (`says`, compared by whoever asks): the
/// steps and the connections are the same, and so is what a frame shows of the people. A text that nobody sees on the
/// canvas (a persona, a rule) costs no drawing.
pub fn drawn_alike(a: &Value, b: &Value) -> bool {
    let people = |f: &Value| tree::roster(f).len();
    let same = |x: &Value, y: &Value| {
        let (Some(x), Some(y)) = (x.as_object(), y.as_object()) else { return x == y };
        let shown = |k: &&String| !UNSEEN.contains(&k.as_str());
        x.keys().filter(shown).chain(y.keys().filter(shown)).all(|k| x.get(k) == y.get(k))
    };
    a.get("name") == b.get("name") && a.get("nodes") == b.get("nodes") && a.get("edges") == b.get("edges") && people(a) == people(b) && tree::roster(a).iter().zip(tree::roster(b)).all(|(x, y)| same(x, y))
}

/// Each step's words, before anything is placed: what its size is measured from.
pub fn says(f: &Value, validation: &Value) -> HashMap<String, Rc<Say>> {
    let mut wired: HashMap<&str, HashSet<&str>> = HashMap::new();
    for e in tree::edges(f) { if tree::edge_kind(e) == "flow" { wired.entry(tree::source(e)).or_default().insert(tree::source_handle(e)); } }
    let none = HashSet::new();
    let mut out: HashMap<String, Say> = tree::nodes(f).into_iter().map(|n| (node_id(n).to_string(), say::say(f, n, &NodeKind::of(n), wired.get(node_id(n)).unwrap_or(&none)))).collect();
    // (Its issues in words: its errors, else its warnings, each with how it is fixed.)
    let text = |i: &Value, k: &str| i.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    for (list, error) in [("errors", true), ("warnings", false)] {
        for i in tree::items(validation, list) {
            let one = i.get("nodeId").and_then(Value::as_str);
            let many = i.get("nodeIds").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_str);
            for id in one.into_iter().chain(many) {
                let Some(s) = out.get_mut(id) else { continue };
                if !error { s.warn = true; } else if s.error.is_empty() { s.error = text(i, "message"); }
                if !error && !s.error.is_empty() { continue; }
                if !s.issues.is_empty() { s.issues.push('\n'); }
                s.issues.push_str(&text(i, "message"));
                let fix = text(i, "fix");
                if !fix.is_empty() { s.issues.push_str("\n  "); s.issues.push_str(&fix); }
            }
        }
    }
    out.into_iter().map(|(k, v)| (k, Rc::new(v))).collect()
}

/// A decision, a join and the start are small: an icon and a name.
pub fn small(k: &NodeKind) -> bool { matches!(k, NodeKind::Decision | NodeKind::Join | NodeKind::Start) }

/// A card as wide and as high as the web's (.ff-node: max-content between its limits). While someone is there its
/// words change with every step they take: it is as wide as it may be, so their words never move the drawing. Where
/// nobody is, it is as wide as the line the run gives it ("Then Approved?, a no sends a new round").
pub fn card_size(say: &Say, kind: &NodeKind, live: Option<&CardLive>, m: &mut dyn Measure) -> (f64, f64) {
    let (max, min_h) = match kind { NodeKind::Director => (z::DIR_MAX_W, z::DIR_MIN_H), NodeKind::Manager => (z::MGR_MAX_W, z::MGR_MIN_H), k if small(k) => (z::CARD_MAX_W, z::SMALL_MIN_H), _ => (z::CARD_MAX_W, z::CARD_MIN_H) };
    let small = small(kind);
    let sub = live.map(|l| &l.sub).filter(|s| !s.is_empty()).unwrap_or(&say.sub);
    let mut h = z::TITLE.1 + 2.0 * if small { z::PAD_Y_SMALL } else { z::PAD_Y } + 2.0;
    if !say.kind.is_empty() { h += z::KIND.1; }
    if !small && !sub.is_empty() { h += z::SUB.1; }
    let h = h.max(min_h) as f64;
    if live.is_some_and(|l| l.since.is_some() || matches!(l.dot, Dot::Ok | Dot::Warn)) && !small { return (max as f64, h); }
    let mut w = m.width(&say.title, z::TITLE.0, true, false);
    if live.is_some_and(|l| l.tick) { w += (z::TICK + z::TICK_GAP) as f64; }
    if !say.kind.is_empty() { w = w.max(m.width(say.kind, z::KIND.0, true, false)); }
    if !small { w = w.max(m.width(sub, z::SUB.0, false, false)); }
    let tag = live.filter(|l| !l.tag.is_empty()).map_or(&say.tag, |l| &l.tag);
    if !tag.is_empty() { w += z::GAP as f64 + m.width(tag, z::WORDS, true, true) + 2.0 * z::TAG_PAD.0 as f64 + 2.0; }
    let right = match live { None => z::PAD_X, Some(l) if l.since.is_some() => z::PAD_CLOCK, Some(_) => z::PAD_DOT };
    w += (2.0 + z::PAD_X + right + z::GAP + if small { z::ICON_SMALL } else { z::ICON }) as f64;
    // (An even width: its middle, where its lines arrive, is a whole unit.)
    ((w / 2.0).ceil() * 2.0).clamp(if small { 0.0 } else { z::CARD_MIN_W as f64 }, max as f64).pipe(|w| (w, h))
}

trait Pipe: Sized { fn pipe<R>(self, f: impl FnOnce(Self) -> R) -> R { f(self) } }
impl Pipe for f64 {}

/// Every card's size, for `SceneIn::sizes`.
pub fn sizes(f: &Value, says: &HashMap<String, Rc<Say>>, live: &Live, m: &mut dyn Measure) -> HashMap<String, (f64, f64)> {
    tree::nodes(f).into_iter().filter_map(|n| Some((node_id(n).to_string(), card_size(says.get(node_id(n))?, &NodeKind::of(n), live.cards.get(node_id(n)), m)))).collect()
}

/// What a press lands on.
#[derive(Clone, Debug, PartialEq)]
pub enum Hit {
    /// A card's output ("finish", "note" too).
    Port { node: String, handle: String },
    /// A line, by its words or within 6 of it.
    Line(String),
    /// A card, or a closed department's box.
    Node(String),
    /// A frame's Open or Close.
    Toggle(String),
    /// An open frame's title: it stands for its manager.
    Head(String),
    /// Nothing, or a frame's inside.
    Ground,
}

impl Hit {
    /// What a click on it selects.
    pub fn pick(&self) -> Option<Pick> {
        match self {
            Hit::Node(i) | Hit::Head(i) | Hit::Port { node: i, .. } => Some(Pick::Node(i.clone())),
            Hit::Line(i) => Some(Pick::Edge(i.clone())),
            _ => None,
        }
    }
}

impl Scene {
    /// The scene of core's canvas `c`.
    pub fn of(factory: Arc<Value>, c: Canvas, says: &HashMap<String, Rc<Say>>, validation: &Value) -> Scene {
        let f = &*factory;
        let blank = || Rc::new(Say { icon: crundi_theme::Ico::User, kind: "", title: String::new(), sub: String::new(), tag: String::new(), loose: vec![], loose_finish: false, warn: false, error: String::new(), tip: String::new(), issues: String::new() });
        let cards: Vec<Card> = c.nodes.into_iter().map(|at| Card { say: says.get(&at.id).cloned().unwrap_or_else(blank), small: small(&at.kind), agent: matches!(at.kind, NodeKind::Director | NodeKind::Manager | NodeKind::Employee), at }).collect();
        let frames: Vec<Frame> = c.director.into_iter().chain(c.frames).map(|at| {
            let s = says.get(&at.id).filter(|_| !at.director);
            let bad = if at.closed { !at.warning.is_empty() && at.warning_error } else { s.is_some_and(|s| !s.error.is_empty()) };
            Frame { name: if at.director { String::new() } else { say::dept_name(f, &at.id) }, branches: branches_of(tree::node(f, &at.id)).into_iter().map(|b| (b.id, if b.name.is_empty() { "Branch".into() } else { b.name })).collect(),
                warn: if at.closed { !at.warning.is_empty() && !at.warning_error } else { s.is_some_and(|s| s.warn) && !bad }, bad, at }
        }).collect();
        let bad_lines = tree::items(validation, "errors").into_iter().flat_map(|i| {
            let one = i.get("edgeId").and_then(Value::as_str).map(String::from);
            let many = i.get("edgeIds").and_then(Value::as_array).into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect::<Vec<_>>();
            one.into_iter().chain(many)
        }).collect();
        let bounds = cards.iter().map(|k| k.at.rect).chain(frames.iter().map(|k| k.at.rect)).reduce(join).unwrap_or_default();
        let mut s = Scene { cards, frames, lines: c.lines, bad_lines, routes: c.routes, hidden_by: c.hidden_by, bounds, grid: HashMap::new(), factory: factory.clone() };
        s.fill_grid();
        s
    }

    /// All of it at once, on this thread (tests, small factories).
    pub fn make(factory: Arc<Value>, i: &SceneIn, says: &HashMap<String, Rc<Say>>) -> Scene {
        let c = canvas(&factory, &i.canvas_in());
        Scene::of(factory, c, says, &i.validation)
    }

    fn fill_grid(&mut self) {
        for i in 0..self.cards.len() { let r = card_reach(&self.cards[i]); for k in cells(&r) { self.grid.entry(k).or_default().cards.push(i as u32); } }
        for i in 0..self.lines.len() {
            let l = &self.lines[i];
            // Its runs, not the box round them all: a lane at the side is not in every cell between.
            let mut ks: HashSet<(i32, i32)> = l.points.windows(2).flat_map(|w| cells(&grow(span(w[0], w[1]), 8.0))).collect();
            if !l.words.is_empty() { ks.extend(cells(&words_rect(l))); }
            for k in ks { self.grid.entry(k).or_default().lines.push(i as u32); }
        }
    }

    pub fn card(&self, id: &str) -> Option<&Card> { self.cards.iter().find(|c| c.at.id == id) }
    pub fn line(&self, id: &str) -> Option<&Line> { self.lines.iter().find(|l| l.id == id) }
    pub fn frame(&self, id: &str) -> Option<&Frame> { self.frames.iter().find(|f| f.at.id == id && !f.at.director) }
    pub fn closed(&self, id: &str) -> Option<&Frame> { self.frame(id).filter(|f| f.at.closed) }

    /// A step's box as drawn: its card, or the closed department standing for it.
    pub fn rect(&self, id: &str) -> Option<Rect> {
        if let Some(c) = self.card(id) { return Some(c.at.rect); }
        let by = self.hidden_by.get(id).map_or(id, |b| b);
        self.closed(by).map(|f| f.at.rect)
    }

    /// The cards and the lines whose cells the view crosses, each once, in the order they are drawn.
    pub fn seen(&self, view: &Rect) -> (Vec<usize>, Vec<usize>) {
        let (mut cards, mut lines) = (vec![], vec![]);
        for k in cells(view) { if let Some(c) = self.grid.get(&k) { cards.extend(c.cards.iter().map(|i| *i as usize)); lines.extend(c.lines.iter().map(|i| *i as usize)); } }
        for v in [&mut cards, &mut lines] { v.sort_unstable(); v.dedup(); }
        cards.retain(|i| meets(&card_reach(&self.cards[*i]), view));
        (cards, lines)
    }

    /// What is at `q`: a port, a line's words, a card, a frame's toggle, a line, a frame's title, nothing. `zoom`: how
    /// near is near on the screen (a port's reach grows by half at most, or far out it would cover its card). `ports`: they can be drawn from; `notes`: the steps whose note ports show.
    pub fn hit(&self, q: P, zoom: f32, ports: bool, notes: &[&str]) -> Hit {
        let near = |px: f32| (px / zoom.max(0.01)) as f64;
        let around = grow(Rect { x: q.x, y: q.y, w: 0.0, h: 0.0 }, near(z::PORT_NEAR.max(z::LINE_NEAR)).max(16.0));
        let (cards, lines) = self.seen(&around);
        let boxes = || self.frames.iter().filter(|f| f.at.closed);
        if ports {
            let mut best: Option<(f64, Hit)> = None;
            let mut port = |at: P, node: &str, handle: &str| {
                let d = (at.x - q.x).hypot(at.y - q.y);
                if d <= near(z::PORT_NEAR).min(z::PORT_NEAR as f64 * 1.5) && best.as_ref().is_none_or(|b| d < b.0) { best = Some((d, Hit::Port { node: node.into(), handle: handle.into() })); }
            };
            for &i in cards.iter() {
                let c = &self.cards[i];
                for t in &c.at.ports { port(port_at(&t.handle, t.at), &c.at.id, &t.handle); }
                if c.agent && notes.contains(&c.at.id.as_str()) { port(note_port(&c.at.rect, false), &c.at.id, "note"); }
            }
            for b in boxes() {
                port(p(b.at.rect.r(), b.at.rect.cy()), &b.at.id, "finish");
                if notes.contains(&b.at.id.as_str()) { port(note_port(&b.at.rect, false), &b.at.id, "note"); }
            }
            if let Some((_, h)) = best { return h; }
            // (Where notes arrive is part of its step, also where it stands out of it.)
            if let Some((id, _)) = self.note_in(q, notes) { return Hit::Node(id.to_string()); }
        }
        for &i in lines.iter().rev() { let l = &self.lines[i]; if !l.words.is_empty() && words_rect(l).has(q) { return Hit::Line(l.id.clone()); } }
        for f in self.frames.iter().rev() { if !f.at.director && grow(toggle_rect(&f.at.rect), near(2.0)).has(q) { return Hit::Toggle(f.at.id.clone()); } }
        for &i in cards.iter().rev() { if self.cards[i].at.rect.has(q) { return Hit::Node(self.cards[i].at.id.clone()); } }
        for b in boxes() { if b.at.rect.has(q) { return Hit::Node(b.at.id.clone()); } }
        let mut best: Option<(f64, usize)> = None;
        for &i in &lines {
            let d = self.lines[i].points.windows(2).map(|w| from_run(q, w[0], w[1])).fold(f64::INFINITY, f64::min);
            if d <= near(z::LINE_NEAR) && best.is_none_or(|b| d < b.0) { best = Some((d, i)); }
        }
        if let Some((_, i)) = best { return Hit::Line(self.lines[i].id.clone()); }
        for f in self.frames.iter().rev() { if !f.at.director && !f.at.closed && head_rect(&f.at).has(q) { return Hit::Head(f.at.id.clone()); } }
        Hit::Ground
    }

    /// The step at whose way in for notes `q` is, of those that show one, and that port's box.
    fn note_in<'a>(&'a self, q: P, notes: &[&str]) -> Option<(&'a str, Rect)> {
        let people = self.cards.iter().filter(|c| c.agent).map(|c| (c.at.id.as_str(), c.at.rect));
        people.chain(self.frames.iter().filter(|f| f.at.closed).map(|f| (f.at.id.as_str(), f.at.rect)))
            .filter(|(id, _)| notes.contains(id)).map(|(id, r)| (id, port_box(note_port(&r, true)))).find(|(_, r)| r.has(q))
    }

    /// The words the thing at `q` has as its tooltip, and its box (the web's titles, nodes.jsx): a port's, a toggle's, a
    /// step's warnings or errors with how each is fixed, a decision's question, a frame's line. `hit`: what `q` is on.
    pub fn tip(&self, q: P, zoom: f32, hit: &Hit, live: &Live, edits: bool, notes: &[&str]) -> Option<(Rect, String)> {
        if let Hit::Port { node, handle } = hit && handle == "note" { return Some((port_box(note_port(&self.rect(node)?, false)), "Drag to leave a note for someone".into())); }
        if let Some((_, r)) = self.note_in(q, notes) { return Some((r, "Notes arrive here".into())); }
        if let Hit::Toggle(id) = hit { let f = self.frame(id)?; return Some((toggle_rect(&f.at.rect), format!("{} {}", if f.at.closed { "Open" } else { "Close" }, f.name))); }
        let near = |r: Rect| { let r = grow(r, (2.0 / zoom.max(0.01)) as f64); r.has(q).then_some(r) };
        let (cards, _) = self.seen(&Rect { x: q.x, y: q.y, w: 0.0, h: 0.0 });
        for c in cards.iter().rev().map(|i| &self.cards[*i]) {
            if let Some(r) = c.at.ports.iter().find(|t| t.handle == "finish").and_then(|t| near(port_box(port_at("finish", t.at)))) { return Some((r, "Finish".into())); }
            if c.say.issues.is_empty() || (!c.say.error.is_empty() && live.cards.contains_key(&c.at.id)) { continue; }
            if let Some(r) = near(if c.say.error.is_empty() { warn_rect(&c.at.rect) } else { issue_rect(c) }) && (c.say.error.is_empty() || !matches!(hit, Hit::Node(_))) { return Some((r, c.say.issues.clone())); }
        }
        match hit {
            Hit::Node(id) => self.card(id).filter(|c| !c.say.tip.is_empty()).map(|c| (c.at.rect, c.say.tip.clone())),
            Hit::Head(_) | Hit::Ground => {
                let f = self.frames.iter().rev().find(|f| !f.at.closed && head_rect(&f.at).has(q))?;
                let sub = live.frames.get(if f.at.director { say::DIRECTOR } else { &f.at.id }).map_or(&f.at.sub, |l| &l.0);
                let words = if f.at.director { sub.clone() } else { format!("{} \u{2014} {sub}. A department: its manager and the steps of its branches.{}", f.name, if edits { " Tap to edit its manager." } else { "" }) };
                (!words.is_empty()).then(|| (head_rect(&f.at), words))
            }
            _ => None,
        }
    }

    /// The step a line let go at `q` lands on: the one under it, else the nearest of `allowed` whose way in is within 30
    /// (React Flow's connectionRadius, in the factory's units).
    pub fn drop_on(&self, q: P, allowed: &HashSet<String>) -> Option<String> {
        let near = z::DROP_NEAR as f64;
        let boxes = self.cards.iter().map(|c| (&c.at.id, c.at.rect)).chain(self.frames.iter().filter(|f| f.at.closed).map(|f| (&f.at.id, f.at.rect)));
        let mut best: Option<(f64, &String)> = None;
        for (id, r) in boxes.filter(|(id, _)| allowed.contains(*id)) {
            let d = if r.has(q) { 0.0 } else { (r.cx() - q.x).hypot(r.y - q.y) };
            if d <= near && best.is_none_or(|b| d < b.0) { best = Some((d, id)); }
        }
        best.map(|b| b.1.clone())
    }

    /// The steps in the order Tab walks them: as they are read, top to bottom, then left to right.
    pub fn walk(&self) -> Vec<String> {
        let mut all: Vec<(i64, i64, &String)> = self.cards.iter().map(|c| (c.at.rect.y as i64, c.at.rect.x as i64, &c.at.id)).chain(self.frames.iter().filter(|f| f.at.closed).map(|f| (f.at.rect.y as i64, f.at.rect.x as i64, &f.at.id))).collect();
        all.sort();
        all.into_iter().map(|a| a.2.clone()).collect()
    }
}

// ─── Rects ───

pub fn join(a: Rect, b: Rect) -> Rect { let (x, y) = (a.x.min(b.x), a.y.min(b.y)); Rect { x, y, w: a.r().max(b.r()) - x, h: a.b().max(b.b()) - y } }
pub fn grow(r: Rect, by: f64) -> Rect { Rect { x: r.x - by, y: r.y - by, w: r.w + 2.0 * by, h: r.h + 2.0 * by } }
pub fn meets(a: &Rect, b: &Rect) -> bool { a.x <= b.r() && a.r() >= b.x && a.y <= b.b() && a.b() >= b.y }
pub fn span(a: P, b: P) -> Rect { Rect { x: a.x.min(b.x), y: a.y.min(b.y), w: (a.x - b.x).abs(), h: (a.y - b.y).abs() } }

fn cells(r: &Rect) -> impl Iterator<Item = (i32, i32)> + use<> {
    let at = |v: f64| (v / CELL).floor() as i32;
    let (x0, x1, y0, y1) = (at(r.x), at(r.r()), at(r.y), at(r.b()));
    (y0..=y1).flat_map(move |y| (x0..=x1).map(move |x| (x, y)))
}

/// All a card draws: its marks, its ring, its loose outputs' words, its issue's card.
fn card_reach(c: &Card) -> Rect {
    let r = grow(c.at.rect, 8.0);
    let right = if !c.say.error.is_empty() { (z::ISSUE_GAP + z::ISSUE_W) as f64 } else if c.say.loose_finish { 56.0 } else { 0.0 };
    let down = if !c.say.error.is_empty() { issue_rect(c).h } else if !c.say.loose.is_empty() { 24.0 } else { 0.0 };
    Rect { w: r.w + right, h: r.h + down, ..r }
}

/// A warning's mark at a card's top right corner.
fn warn_rect(r: &Rect) -> Rect { let (c, out) = ((z::WARN_ICON + 2.0) as f64, z::WARN_OUT as f64); Rect { x: r.r() + out - c, y: r.y - out, w: c, h: c } }
/// An error's card beside its step. (Its words wrap at 111: about 18 letters a line.)
fn issue_rect(c: &Card) -> Rect {
    let h = (c.say.error.chars().count() as f64 / 16.0 + 2.0) * z::ISSUE_TEXT.1 as f64;
    Rect { x: c.at.rect.r() + z::ISSUE_GAP as f64, y: c.at.rect.y, w: z::ISSUE_W as f64, h }
}

/// A line's words as core placed them (its pill is drawn round this middle).
pub fn words_rect(l: &Line) -> Rect {
    let w = crundi_core::flow::words::words_width(&l.words);
    Rect { x: l.words_at.x - w / 2.0, y: l.words_at.y - WORDS_H / 2.0, w, h: WORDS_H }
}

pub fn toggle_rect(r: &Rect) -> Rect { let t = z::TOGGLE as f64; Rect { x: r.r() - z::TOGGLE_AT as f64 - t, y: r.y + z::TOGGLE_AT as f64, w: t, h: t } }

fn head_rect(f: &FrameBox) -> Rect {
    let w = f.head_w.unwrap_or(f.rect.w - (z::HEAD_AT.0 + z::HEAD_RIGHT) as f64);
    Rect { x: f.rect.x + z::HEAD_AT.0 as f64, y: f.rect.y + z::HEAD_AT.1 as f64, w, h: (z::HEAD_TITLE.1 + 2.0 + z::HEAD_SUB.1) as f64 }
}

fn port_box(q: P) -> Rect { let s = z::PORT as f64; Rect { x: q.x - s / 2.0, y: q.y - s / 2.0, w: s, h: s } }

/// A port's middle, on its card's edge (core's point is where a line leaves it, 3 outside).
pub fn port_at(handle: &str, at: P) -> P { if handle == "finish" { p(at.x - HANDLE_OFF, at.y) } else { p(at.x, at.y - HANDLE_OFF) } }
pub fn note_port(r: &Rect, arrives: bool) -> P { p(r.x, r.y + r.h * if arrives { z::NOTE_IN } else { z::NOTE_OUT } as f64) }

fn from_run(q: P, a: P, b: P) -> f64 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let l = dx * dx + dy * dy;
    let t = if l == 0.0 { 0.0 } else { (((q.x - a.x) * dx + (q.y - a.y) * dy) / l).clamp(0.0, 1.0) };
    (a.x + t * dx - q.x).hypot(a.y + t * dy - q.y)
}

/// Whether a line is a note (drawn dashed, from a person's side).
pub fn is_note(l: &Line) -> bool { l.kind == LineKind::Note }
