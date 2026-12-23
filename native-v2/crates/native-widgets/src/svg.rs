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

#[derive(Clone, Debug, PartialEq)]
pub struct Svg { source: SharedString, width: Option<f32> }

impl Svg {
    pub fn read(p: &Value, ev: &Eval) -> Svg {
        let given = s(p, "svg").unwrap_or_default();
        let source = if given.trim_start().starts_with('<') { given.to_string() } else { ev.path(given).map_or(String::new(), |v| to_text(&v, "")) };
        Svg { source: source.into(), width: n(p, "width").map(|w| w.clamp(24., 960.) as f32) }
    }
    /// Drawn at the width it asks for, at most what there is.
    pub fn draw(&self, wide: f32) -> AnyElement {
        let Some((marks, w, h)) = marks(&self.source) else { return div().into_any_element() };
        let k = self.width.unwrap_or(w).min(wide) / w;
        draw::drawing(Rc::new(scaled(marks, k)), w * k, h * k).into_any_element()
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
    marks.into_iter().map(|x| match x {
        Mark::Path { ops, fill, holes, pen } => Mark::Path { ops: ops.into_iter().map(|o| moved(o, m)).collect(), fill, holes, pen: pen.map(|p| Pen { w: p.w * k, dash: p.dash.iter().map(|d| d * k).collect(), ..p }) },
        Mark::Words(w) => Mark::Words(Words { x: w.x * k, y: w.y * k, size: w.size * k, ..w }),
        q => q,
    }).collect()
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
    let mut out = vec![];
    walk(root, &first, &mut out);
    Some((out, w, h))
}

fn walk(e: roxmltree::Node, over: &Look, out: &mut Vec<Mark>) {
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
        "svg" | "g" => { for k in e.children().filter(roxmltree::Node::is_element) { walk(k, &l, out); } return; }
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
}
