//! The limited svg (docs/design-system.md, "Native widgets: the
//! components"): only the elements and the attributes on the list, colours
//! by the tokens' names, drawn by us, its words in the client's own font.
//! Nothing in it can run or fetch.

use crate::draw::{self, arc, quad_to, Mark, Op, Pen, Words};
use crate::eval::{n, s, Eval};
use crundi_core::nw_format::to_text;
use crundi_theme::T;
use gpui::*;
use serde_json::Value;
use std::rc::Rc;

/// The most of it that is read and drawn: the server looks at the length of
/// one written in the view only, and at neither the depth nor the figures.
const MOST_BYTES: usize = 64 * 1024;
const DEEPEST: usize = 32;
const MOST_ELEMENTS: usize = 5000;
/// A dash shorter than this, as drawn, is not seen: the line is whole.
const LEAST_DASH: f32 = 0.5;
/// The most dashes of all its lines together, a pixel at least each on
/// average: more are whole lines too.
const MOST_DASHES: f32 = 20_000.;
/// The highest it is drawn.
const HIGHEST: f32 = 2000.;
/// Places and lengths further out than this are nowhere on a screen.
const FAR: f32 = 1e5;

#[derive(Clone, Debug, PartialEq)]
pub struct Svg { source: SharedString, width: Option<f32> }
/// It worked out at a width: its marks and its size.
pub type Drawn = (Rc<Vec<Mark>>, f32, f32);

impl Svg {
    pub fn read(p: &Value, ev: &Eval) -> Svg {
        let given = s(p, "svg").unwrap_or_default();
        let source = if given.trim_start().starts_with('<') { given.to_string() } else { ev.path(given).map_or(String::new(), |v| to_text(&v, "")) };
        Svg { source: source.into(), width: n(p, "width").map(|w| w.clamp(24., 960.) as f32) }
    }
    /// At the width it asks for, at most what there is, and no higher than
    /// `HIGHEST` (a narrower one then). None: not an svg.
    pub fn work_out(&self, wide: f32) -> Option<Drawn> {
        let (marks, w, h) = marks(&self.source)?;
        let k = (self.width.unwrap_or(w).min(wide) / w).min(HIGHEST / h);
        if !k.is_finite() || k <= 0. { return None; }
        Some((Rc::new(scaled(marks, k)), w * k, (h * k).min(HIGHEST)))
    }
    pub fn draw(at: &Option<Drawn>) -> AnyElement {
        match at { Some((m, w, h)) => draw::drawing(m.clone(), *w, *h).into_any_element(), None => div().into_any_element() }
    }
}

/// x' = a x + c y + e, y' = b x + d y + f.
type At = [f32; 6];
const HERE: At = [1., 0., 0., 1., 0., 0.];
fn then(m: At, t: At) -> At { [m[0] * t[0] + m[2] * t[1], m[1] * t[0] + m[3] * t[1], m[0] * t[2] + m[2] * t[3], m[1] * t[2] + m[3] * t[3], m[0] * t[4] + m[2] * t[5] + m[4], m[1] * t[4] + m[3] * t[5] + m[5]] }
fn put(m: At, x: f32, y: f32) -> (f32, f32) { (m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]) }
/// How much it makes a length longer.
fn grows(m: At) -> f32 { (m[0] * m[3] - m[1] * m[2]).abs().sqrt() }
fn moved(op: Op, m: At) -> Op {
    match op {
        Op::M(x, y) => { let p = put(m, x, y); Op::M(p.0, p.1) }
        Op::L(x, y) => { let p = put(m, x, y); Op::L(p.0, p.1) }
        Op::C(c) => { let (p, q, r) = (put(m, c[0], c[1]), put(m, c[2], c[3]), put(m, c[4], c[5])); Op::C([p.0, p.1, q.0, q.1, r.0, r.1]) }
        Op::Z => Op::Z,
    }
}
fn scaled(marks: Vec<Mark>, k: f32) -> Vec<Mark> {
    let m = [k, 0., 0., k, 0., 0.];
    let mut left = MOST_DASHES;
    marks.into_iter().map(|x| match x {
        Mark::Path { ops, fill, holes, pen } => {
            let ops: Vec<Op> = ops.into_iter().map(|o| near(moved(o, m))).collect();
            let pen = pen.map(|p| Pen { w: (p.w * k).min(FAR), dash: dashes(p.dash.iter().map(|d| d * k).collect(), &ops, &mut left), ..p });
            Mark::Path { ops, fill, holes, pen }
        }
        // Words higher than the drawing may be are not words.
        Mark::Words(w) => Mark::Words(Words { x: far(w.x * k), y: far(w.y * k), size: (w.size * k).clamp(0., HIGHEST), ..w }),
        q => q,
    }).filter(|m| !matches!(m, Mark::Words(w) if w.size < 0.1)).collect()
}
fn far(x: f32) -> f32 { if x.is_finite() { x.clamp(-FAR, FAR) } else { 0. } }
fn near(op: Op) -> Op { match op { Op::M(x, y) => Op::M(far(x), far(y)), Op::L(x, y) => Op::L(far(x), far(y)), Op::C(c) => Op::C(c.map(far)), Op::Z => Op::Z } }
/// The dashes a line is drawn in, as drawn: none (a whole line) where they
/// are too short to be seen, or too many.
fn dashes(dash: Vec<f32>, ops: &[Op], left: &mut f32) -> Vec<f32> {
    if dash.is_empty() || dash.iter().any(|d| !d.is_finite() || *d < 0.) || dash.iter().sum::<f32>() < 2. * LEAST_DASH { return vec![]; }
    // A dot (a dash of nothing with round ends) is one of the least there is.
    let dash: Vec<f32> = dash.into_iter().map(|d| d.max(LEAST_DASH)).collect();
    let round: f32 = dash.iter().sum();
    let many = length(ops) / round * dash.len() as f32;
    if many > *left { return vec![]; }
    *left -= many;
    dash
}
/// About how long a path is, never less than it is.
fn length(ops: &[Op]) -> f32 {
    let (mut at, mut start, mut sum) = ((0f32, 0f32), (0f32, 0f32), 0f32);
    let d = |a: (f32, f32), b: (f32, f32)| (a.0 - b.0).hypot(a.1 - b.1);
    for op in ops {
        match *op {
            Op::M(x, y) => { at = (x, y); start = at; }
            Op::L(x, y) => { sum += d(at, (x, y)); at = (x, y); }
            Op::C(c) => { let (p, q, r) = ((c[0], c[1]), (c[2], c[3]), (c[4], c[5])); sum += d(at, p) + d(p, q) + d(q, r); at = r; }
            Op::Z => { sum += d(at, start); at = start; }
        }
    }
    sum
}

/// What an element takes from those round it.
#[derive(Clone)]
struct Look { at: At, fill: Option<Hsla>, pen: Option<Hsla>, w: f32, dash: Vec<f32>, round: bool, fill_o: f32, pen_o: f32, o: f32, holes: bool, size: f32, weight: f32, anchor: f32, base: f32 }

/// A colour of the design system by its name; None: not one of them.
fn colour(name: &str) -> Option<Hsla> {
    Some(match name {
        "t1" | "currentColor" => T::t1(), "t2" => T::t2(), "t3" => T::t3(), "line" => T::line(), "line-2" => T::line_2(), "bg0" => T::bg0(), "bg1" => T::bg1(), "bg2" => T::bg2(), "bg3" => T::bg3(),
        "ok" => T::ok(), "warn" => T::warn(), "bad" => T::bad(), s if s.starts_with("series-") => crate::chart::spark::colour(s), _ => return None,
    })
}
/// The numbers in a list, split as svg does ("1-2", "1.5.5" are two each).
fn numbers(t: &str) -> Vec<f32> {
    let b = t.as_bytes();
    let (mut out, mut i) = (vec![], 0);
    while i < b.len() {
        let from = i;
        if matches!(b[i], b'+' | b'-') { i += 1; }
        let (mut dot, mut digits) = (false, false);
        while i < b.len() && (b[i].is_ascii_digit() || (b[i] == b'.' && !dot)) { dot |= b[i] == b'.'; digits |= b[i].is_ascii_digit(); i += 1; }
        if digits && i < b.len() && matches!(b[i], b'e' | b'E') {
            let mut j = i + 1;
            if j < b.len() && matches!(b[j], b'+' | b'-') { j += 1; }
            if j < b.len() && b[j].is_ascii_digit() { while j < b.len() && b[j].is_ascii_digit() { j += 1; } i = j; }
        }
        if digits { out.extend(t[from..i].parse::<f32>().ok().filter(|x| x.is_finite())); } else { i = from + 1; }
    }
    out
}
fn transform(t: &str) -> At {
    let mut m = HERE;
    for part in t.split(')') {
        let Some((name, args)) = part.split_once('(') else { continue };
        let a = numbers(args);
        let v = |i: usize, d: f32| a.get(i).copied().unwrap_or(d);
        let one = match name.trim_matches(|c: char| c.is_whitespace() || c == ',') {
            "translate" => [1., 0., 0., 1., v(0, 0.), v(1, 0.)],
            "scale" => [v(0, 1.), 0., 0., v(1, v(0, 1.)), 0., 0.],
            "rotate" => { let (sn, cs) = v(0, 0.).to_radians().sin_cos(); let (x, y) = (v(1, 0.), v(2, 0.)); then(then([1., 0., 0., 1., x, y], [cs, sn, -sn, cs, 0., 0.]), [1., 0., 0., 1., -x, -y]) }
            "skewX" => [1., 0., v(0, 0.).to_radians().tan(), 1., 0., 0.],
            "skewY" => [1., v(0, 0.).to_radians().tan(), 0., 1., 0., 0.],
            "matrix" if a.len() >= 6 => [a[0], a[1], a[2], a[3], a[4], a[5]],
            _ => HERE,
        };
        m = then(m, one);
    }
    m
}

/// A path's steps, all absolute, as lines and cubics.
fn path(d: &str) -> Vec<Op> {
    let mut out = vec![];
    let (mut at, mut start, mut ctrl) = ((0f32, 0f32), (0f32, 0f32), None::<((f32, f32), bool)>);
    let cmds: Vec<(usize, char)> = d.char_indices().filter(|(_, c)| c.is_ascii_alphabetic() && !matches!(c, 'e' | 'E')).collect();
    for (k, (i, c)) in cmds.iter().enumerate() {
        let args = &d[i + 1..cmds.get(k + 1).map_or(d.len(), |n| n.0)];
        let up = c.to_ascii_uppercase();
        let a = if up == 'A' { arc_numbers(args) } else { numbers(args) };
        if up == 'Z' { out.push(Op::Z); at = start; ctrl = None; continue; }
        let size = match up { 'M' | 'L' | 'T' => 2, 'H' | 'V' => 1, 'C' => 6, 'S' | 'Q' => 4, 'A' => 7, _ => continue };
        for (j, v) in a.chunks_exact(size).enumerate() {
            let o = if c.is_ascii_lowercase() { at } else { (0., 0.) };
            let p = |k: usize| (v[k] + o.0, v[k + 1] + o.1);
            // The last bend, turned round the point it ended at.
            let mirror = |cubic: bool| ctrl.filter(|c| c.1 == cubic).map_or(at, |(c, _)| (2. * at.0 - c.0, 2. * at.1 - c.1));
            let mut bend = None;
            let to = match up {
                'M' => { let q = p(0); out.push(if j == 0 { start = q; Op::M(q.0, q.1) } else { Op::L(q.0, q.1) }); q }
                'L' => { let q = p(0); out.push(Op::L(q.0, q.1)); q }
                'H' => { let q = (v[0] + o.0, at.1); out.push(Op::L(q.0, q.1)); q }
                'V' => { let q = (at.0, v[0] + o.1); out.push(Op::L(q.0, q.1)); q }
                'C' | 'S' => {
                    let (c1, c2, q) = if up == 'C' { (p(0), p(2), p(4)) } else { (mirror(true), p(0), p(2)) };
                    out.push(Op::C([c1.0, c1.1, c2.0, c2.1, q.0, q.1]));
                    bend = Some((c2, true));
                    q
                }
                'Q' | 'T' => {
                    let (c1, q) = if up == 'Q' { (p(0), p(2)) } else { (mirror(false), p(0)) };
                    out.push(quad_to(at, c1, q));
                    bend = Some((c1, false));
                    q
                }
                _ => { let q = p(5); out.extend(arc_to(at, v[0], v[1], v[2].to_radians(), v[3] != 0., v[4] != 0., q)); q }
            };
            (at, ctrl) = (to, bend);
        }
    }
    out
}
/// An arc's numbers: its two flags may be written with nothing between ("a1 1 0 01 5 5").
fn arc_numbers(t: &str) -> Vec<f32> {
    let mut out: Vec<f32> = vec![];
    let mut rest = t;
    while let Some(i) = rest.find(|c: char| c.is_ascii_digit() || matches!(c, '-' | '+' | '.')) {
        rest = &rest[i..];
        let flag = matches!(out.len() % 7, 3 | 4) && rest.starts_with(['0', '1']);
        let len = if flag { 1 } else {
            let mut seen = (false, false);
            rest.char_indices().skip(1).find(|(i, c)| match c {
                '0'..='9' => false,
                '.' => { let had = seen.0 || rest.starts_with('.') || rest[1..*i].contains('.'); seen.0 = true; had }
                'e' | 'E' => { let had = seen.1; seen.1 = true; had }
                '-' | '+' => !rest[..*i].ends_with(['e', 'E']),
                _ => true,
            }).map_or(rest.len(), |x| x.0)
        };
        let Ok(x) = rest[..len].parse::<f32>() else { break };
        out.push(x);
        rest = &rest[len..];
    }
    out
}
/// svg's arc between two points, from its ends to its middle (the standard's own working).
fn arc_to(p: (f32, f32), rx: f32, ry: f32, turn: f32, large: bool, sweep: bool, q: (f32, f32)) -> Vec<Op> {
    let (mut rx, mut ry) = (rx.abs(), ry.abs());
    if p == q { return vec![]; }
    if rx == 0. || ry == 0. { return vec![Op::L(q.0, q.1)]; }
    let (sn, cs) = turn.sin_cos();
    let (dx, dy) = ((p.0 - q.0) / 2., (p.1 - q.1) / 2.);
    let (x, y) = (cs * dx + sn * dy, -sn * dx + cs * dy);
    let over = (x / rx).powi(2) + (y / ry).powi(2);
    if over > 1. { rx *= over.sqrt(); ry *= over.sqrt(); }
    let den = (rx * y).powi(2) + (ry * x).powi(2);
    let k = ((rx * ry).powi(2) - den).max(0.) / den;
    let k = if large == sweep { -k.sqrt() } else { k.sqrt() };
    let (cx, cy) = (k * rx * y / ry, -k * ry * x / rx);
    let c = (cs * cx - sn * cy + (p.0 + q.0) / 2., sn * cx + cs * cy + (p.1 + q.1) / 2.);
    let a0 = ((y - cy) / ry).atan2((x - cx) / rx);
    let mut d = ((-y - cy) / ry).atan2((-x - cx) / rx) - a0;
    if sweep && d < 0. { d += std::f32::consts::TAU; } else if !sweep && d > 0. { d -= std::f32::consts::TAU; }
    arc(c.0, c.1, rx, ry, turn, a0, d)
}

fn rect(x: f32, y: f32, w: f32, h: f32, rx: f32, ry: f32) -> Vec<Op> {
    let (rx, ry) = (rx.clamp(0., w / 2.), ry.clamp(0., h / 2.));
    if rx == 0. || ry == 0. { return vec![Op::M(x, y), Op::L(x + w, y), Op::L(x + w, y + h), Op::L(x, y + h), Op::Z]; }
    let q = std::f32::consts::FRAC_PI_2;
    let mut out = vec![Op::M(x + rx, y), Op::L(x + w - rx, y)];
    for (i, (cx, cy, to)) in [(x + w - rx, y + ry, (x + w, y + h - ry)), (x + w - rx, y + h - ry, (x + rx, y + h)), (x + rx, y + h - ry, (x, y + ry)), (x + rx, y + ry, (x + rx, y))].into_iter().enumerate() {
        out.extend(arc(cx, cy, rx, ry, 0., q * (i as f32 - 1.), q));
        if i < 3 { out.push(Op::L(to.0, to.1)); }
    }
    out.push(Op::Z);
    out
}

/// The drawing's marks and its size; None: not an svg.
fn marks(source: &str) -> Option<(Vec<Mark>, f32, f32)> {
    if source.len() > MOST_BYTES { return None; }
    let doc = roxmltree::Document::parse(source).ok()?;
    let root = doc.root_element();
    if root.tag_name().name() != "svg" { return None; }
    let size = |k: &str| root.attribute(k).filter(|v| !v.ends_with('%')).and_then(|v| numbers(v).first().copied()).filter(|x| *x > 0.);
    let view = root.attribute("viewBox").map(numbers).filter(|v| v.len() == 4 && v[2] > 0. && v[3] > 0.);
    let (vw, vh) = view.as_ref().map_or((300., 150.), |v| (v[2], v[3]));
    let (w, h) = match (size("width"), size("height")) { (Some(w), Some(h)) => (w, h), (Some(w), None) => (w, w * vh / vw), (None, Some(h)) => (h * vw / vh, h), _ => (vw, vh) };
    // As large as fits, in the middle (the rule when none is given).
    let k = if view.is_some() { (w / vw).min(h / vh) } else { 1. };
    let (ox, oy) = view.as_ref().map_or((0., 0.), |v| (v[0], v[1]));
    let at = if view.is_some() { [k, 0., 0., k, (w - vw * k) / 2. - ox * k, (h - vh * k) / 2. - oy * k] } else { HERE };
    let first = Look { at, fill: Some(Hsla::black()), pen: None, w: 1., dash: vec![], round: false, fill_o: 1., pen_o: 1., o: 1., holes: false, size: 16., weight: 400., anchor: 0., base: 0. };
    if !(w.is_finite() && h.is_finite()) { return None; }
    let mut out = vec![];
    walk(root, &first, 0, &mut MOST_ELEMENTS.clone(), &mut out);
    Some((out, w, h))
}
/// `at`: how deep it is; `left`: how many more are drawn. What is deeper,
/// and what comes after the last, is left out.
fn walk(e: roxmltree::Node, over: &Look, at: usize, left: &mut usize, out: &mut Vec<Mark>) {
    if at > DEEPEST || *left == 0 { return; }
    *left -= 1;
    let mut l = over.clone();
    let num = |k: &str| e.attribute(k).and_then(|v| numbers(v).first().copied());
    if let Some(t) = e.attribute("transform") { l.at = then(l.at, transform(t)); }
    // A colour that is not on the list is as if it was not given.
    for (k, c) in [("fill", 0), ("stroke", 1)] {
        let v = e.attribute(k).map(str::trim);
        let got = match v { Some("none") => Some(None), Some(v) => colour(v).map(Some), None => None };
        if let Some(g) = got { if c == 0 { l.fill = g } else { l.pen = g } }
    }
    if let Some(x) = num("stroke-width") { l.w = x; }
    if let Some(d) = e.attribute("stroke-dasharray") { l.dash = numbers(d); if l.dash.iter().sum::<f32>() <= 0. { l.dash.clear(); } }
    if let Some(c) = e.attribute("stroke-linecap") { l.round = c == "round"; }
    if let Some(x) = num("fill-opacity") { l.fill_o = x.clamp(0., 1.); }
    if let Some(x) = num("stroke-opacity") { l.pen_o = x.clamp(0., 1.); }
    if let Some(x) = num("opacity") { l.o *= x.clamp(0., 1.); }
    if let Some(r) = e.attribute("fill-rule") { l.holes = r == "evenodd"; }
    if let Some(x) = num("font-size") { l.size = x; }
    if let Some(w) = e.attribute("font-weight") { l.weight = match w { "bold" => 700., "normal" => 400., w => w.parse().unwrap_or(400.) }; }
    if let Some(a) = e.attribute("text-anchor") { l.anchor = match a { "middle" => 0.5, "end" => 1., _ => 0. }; }
    if let Some(b) = e.attribute("dominant-baseline") { l.base = match b { "middle" | "central" => 0.35, "hanging" | "text-before-edge" => 0.74, _ => 0. }; }
    let v = |k: &str| num(k).unwrap_or(0.);
    let ops = match e.tag_name().name() {
        "svg" | "g" => { for k in e.children().filter(roxmltree::Node::is_element) { walk(k, &l, at + 1, left, out); } return; }
        "text" => return words(e, &l, out),
        "path" => path(e.attribute("d").unwrap_or_default()),
        "rect" => { let (w, h) = (v("width"), v("height")); if w <= 0. || h <= 0. { return; } let (rx, ry) = (num("rx"), num("ry")); rect(v("x"), v("y"), w, h, rx.or(ry).unwrap_or(0.), ry.or(rx).unwrap_or(0.)) }
        "circle" | "ellipse" => {
            let (rx, ry) = if e.has_tag_name("circle") || e.tag_name().name() == "circle" { (v("r"), v("r")) } else { (v("rx"), v("ry")) };
            if rx <= 0. || ry <= 0. { return; }
            let mut o = vec![Op::M(v("cx") + rx, v("cy"))];
            o.extend(arc(v("cx"), v("cy"), rx, ry, 0., 0., std::f32::consts::TAU));
            o.push(Op::Z);
            o
        }
        "line" => { l.fill = None; vec![Op::M(v("x1"), v("y1")), Op::L(v("x2"), v("y2"))] }
        k @ ("polyline" | "polygon") => { let p: Vec<(f32, f32)> = numbers(e.attribute("points").unwrap_or_default()).chunks_exact(2).map(|p| (p[0], p[1])).collect(); draw::polygon(&p, k == "polygon") }
        _ => return,
    };
    if ops.is_empty() { return; }
    let k = grows(l.at);
    out.push(Mark::Path {
        ops: ops.into_iter().map(|o| moved(o, l.at)).collect(), fill: l.fill.map(|c| c.opacity(l.fill_o * l.o)), holes: l.holes,
        pen: l.pen.filter(|_| l.w > 0.).map(|c| Pen { color: c.opacity(l.pen_o * l.o), w: l.w * k, dash: l.dash.iter().map(|d| d * k).collect(), round: l.round }),
    });
}

/// A text's words and its parts'. A turned one is drawn level: the client's
/// text cannot turn.
fn words(e: roxmltree::Node, l: &Look, out: &mut Vec<Mark>) {
    let num = |e: &roxmltree::Node, k: &str| e.attribute(k).and_then(|v| numbers(v).first().copied());
    let (x, y) = (num(&e, "x").unwrap_or(0.), num(&e, "y").unwrap_or(0.));
    let mut say = |t: String, x: f32, y: f32, l: &Look| {
        let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
        let Some(c) = l.fill.filter(|_| !t.is_empty()) else { return };
        let at = put(l.at, x, y + l.base * l.size);
        out.push(Mark::Words(Words { x: at.0, y: at.1, text: t.into(), size: l.size * grows(l.at), mono: false, weight: l.weight, color: c.opacity(l.fill_o * l.o), end: l.anchor }));
    };
    let placed = e.children().any(|k| k.tag_name().name() == "tspan" && (k.attribute("x").is_some() || k.attribute("y").is_some()));
    if !placed {
        let all: String = e.descendants().filter(|n| n.is_text() && n.parent().is_some_and(|p| matches!(p.tag_name().name(), "text" | "tspan"))).filter_map(|n| n.text()).collect();
        return say(all, x, y, l);
    }
    // Each part on a place of its own is a line of its own.
    let mut at = (x, y);
    for k in e.children() {
        if k.is_text() { say(k.text().unwrap_or_default().into(), at.0, at.1, l); continue; }
        if k.tag_name().name() != "tspan" { continue; }
        at = (num(&k, "x").unwrap_or(at.0), num(&k, "y").unwrap_or(at.1));
        let mut own = l.clone();
        if let Some(c) = k.attribute("fill").and_then(|v| colour(v.trim())) { own.fill = Some(c); }
        if let Some(z) = num(&k, "font-size") { own.size = z; }
        say(k.descendants().filter(|n| n.is_text()).filter_map(|n| n.text()).collect(), at.0, at.1, &own);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn numbers_as_svg_writes_them() {
        assert_eq!(numbers("1-2 .5.5,1e2"), [1., -2., 0.5, 0.5, 100.]);
        assert_eq!(arc_numbers("1 1 0 01 5-5 2,2,0,1,0,.5.5"), [1., 1., 0., 0., 1., 5., -5., 2., 2., 0., 1., 0., 0.5, 0.5]);
    }

    #[test]
    fn paths_become_lines_and_curves() {
        assert_eq!(path("M1 2h3v4l-1-1z"), [Op::M(1., 2.), Op::L(4., 2.), Op::L(4., 6.), Op::L(3., 5.), Op::Z]);
        assert_eq!(path("m1 1 2 2"), [Op::M(1., 1.), Op::L(3., 3.)]);
        let a = path("M0 0A5 5 0 0 1 10 0");
        let Op::C(c) = a[a.len() - 1] else { panic!("{a:?}") };
        assert!((c[4] - 10.).abs() < 1e-3 && c[5].abs() < 1e-3);
        // Swept clockwise on the screen, from the left over the top.
        let Op::C(c) = a[1] else { panic!() };
        assert!(c[5] < -4.9, "{a:?}");
        assert_eq!(path("M0 0C0 1 1 1 1 0S2-1 2 0").len(), 3);
    }

    #[test]
    fn only_what_is_on_the_list() {
        let (m, w, h) = marks(r##"<svg viewBox="0 0 100 50"><script>x</script><rect width="10" height="10" fill="#ff0000"/><g transform="translate(10 5) scale(2)"><circle r="1" fill="ok" stroke="line-2"/></g><text x="5" y="6" fill="t1">A <tspan>b</tspan></text></svg>"##).unwrap();
        assert_eq!((w, h, m.len()), (100., 50., 3));
        let Mark::Path { fill, .. } = &m[0] else { panic!() };
        assert_eq!(*fill, Some(Hsla::black()), "a colour of its own is as none given");
        let Mark::Path { ops, pen, .. } = &m[1] else { panic!() };
        assert_eq!(ops[0], Op::M(12., 5.));
        assert_eq!(pen.as_ref().unwrap().w, 2.);
        let Mark::Words(t) = &m[2] else { panic!() };
        assert_eq!(t.text.as_ref(), "A b");
        assert!(marks("<html/>").is_none() && marks("not one").is_none());
    }

    fn one(source: String, wide: f32) -> Option<Drawn> { Svg { source: source.into(), width: None }.work_out(wide) }
    fn pens(d: &Drawn) -> Vec<Vec<f32>> { d.0.iter().filter_map(|m| match m { Mark::Path { pen: Some(p), .. } => Some(p.dash.clone()), _ => None }).collect() }

    #[test]
    fn i8_only_so_deep() {
        let nest = |n: usize| format!(r#"<svg viewBox="0 0 10 10">{}<circle r="1"/>{}</svg>"#, "<g>".repeat(n), "</g>".repeat(n));
        // On the small stack a window's own thread may have (1 MB), and smaller.
        std::thread::Builder::new().stack_size(256 * 1024).spawn(move || {
            assert_eq!(one(nest(31), 100.).unwrap().0.len(), 1);
            assert_eq!(one(nest(32), 100.).unwrap().0.len(), 0, "the circle is one too deep");
            for n in [200, 9000] { assert!(one(nest(n), 100.).is_none_or(|d| d.0.is_empty())); }
            // As deep, in its words.
            let t = format!(r#"<svg viewBox="0 0 10 10"><text x="1" y="2">{}a{}</text></svg>"#, "<tspan>".repeat(4000), "</tspan>".repeat(4000));
            assert_eq!(one(t, 100.).unwrap().0.len(), 1);
        }).unwrap().join().unwrap();
    }

    #[test]
    fn i8_only_so_long_and_so_many() {
        let fill = |n: usize| format!(r#"<svg viewBox="0 0 10 10">{}</svg>"#, r#"<g/>"#.repeat(n));
        assert!(one(format!("{}<!--{}-->", fill(1), "x".repeat(MOST_BYTES)), 100.).is_none(), "more than 64 KB, by a path too");
        let many = format!(r#"<svg viewBox="0 0 10 10">{}</svg>"#, r#"<path d="M0 0"/>"#.repeat(4000));
        assert_eq!(one(many, 100.).unwrap().0.len(), 4000);
        let more = format!(r#"<svg viewBox="0 0 9 9">{}</svg>"#, "<g/>".repeat(4999) + r#"<path d="M0 0"/>"#);
        assert_eq!(one(more, 100.).unwrap().0.len(), 0, "the 5001st is left out");
    }

    #[test]
    fn i8_a_dash_that_can_be_seen() {
        let line = |dash: &str, view: &str| format!(r#"<svg viewBox="{view}"><line x2="100" stroke="t1" stroke-dasharray="{dash}"/></svg>"#);
        assert_eq!(pens(&one(line("4 2", "0 0 100 10"), 100.).unwrap()), [vec![4., 2.]]);
        assert_eq!(pens(&one(line("0.0001", "0 0 100 10"), 100.).unwrap()), [Vec::<f32>::new()]);
        assert_eq!(pens(&one(line("4 0.0001", "0 0 100 10"), 100.).unwrap()).len(), 1);
        // As drawn: 4 of a drawing ten thousand wide is nothing on the screen.
        assert_eq!(pens(&one(line("4 2", "0 0 10000 1000"), 100.).unwrap()), [Vec::<f32>::new()]);
        assert_eq!(pens(&one(line("3", "0 0 100 10"), 100.).unwrap()), [vec![3.]]);
        assert_eq!(pens(&one(line("0 6", "0 0 100 10"), 100.).unwrap()), [vec![0.5, 6.]], "dots");
        // Enough of long lines in fine dashes is whole lines too.
        let far = format!(r#"<svg viewBox="0 0 100 10">{}</svg>"#, r#"<line x2="90000" stroke="t1" stroke-dasharray="1"/>"#.repeat(9));
        assert!(pens(&one(far, 100.).unwrap()).iter().all(Vec::is_empty));
    }

    #[test]
    fn i8_no_higher_than_a_screen_or_two() {
        let d = one(r#"<svg viewBox="0 0 1 1000000"><rect width="1" height="1000000"/></svg>"#.into(), 300.).unwrap();
        assert_eq!(d.2, 2000.);
        let d = one(r#"<svg viewBox="0 0 100 300"><rect width="1e30" height="4"/><text x="1e30" font-size="1e30" fill="t1">a</text></svg>"#.into(), 300.).unwrap();
        assert_eq!((d.1, d.2), (100., 300.));
        for m in d.0.iter() {
            match m {
                Mark::Path { ops, .. } => for o in ops { if let Op::L(x, _) = o { assert!(*x <= FAR); } },
                Mark::Words(w) => assert!(w.size <= HIGHEST && w.x <= FAR),
                _ => {}
            }
        }
    }
}
