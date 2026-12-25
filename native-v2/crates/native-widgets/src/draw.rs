//! What a chart, a diagram and an svg are made of: lines, shapes and words
//! at places worked out once, painted as they are. No element is built for
//! any of them.

use crundi_theme::T;
use gpui::*;
use lyon::tessellation::{LineCap, LineJoin};
use std::rc::Rc;

/// A step of a path. Arcs are turned into curves before (`arc`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Op { M(f32, f32), L(f32, f32), C([f32; 6]), Z }

#[derive(Clone, Debug, PartialEq)]
pub struct Pen { pub color: Hsla, pub w: f32, pub dash: Vec<f32>, pub round: bool }
impl Pen {
    pub fn new(color: Hsla, w: f32) -> Pen { Pen { color, w, dash: vec![], round: false } }
}

/// Words: `x`, `y` the place of the baseline, `end` how much of them is left
/// of `x` (0 starts there, 0.5 is in the middle of them, 1 ends there).
#[derive(Clone, Debug, PartialEq)]
pub struct Words { pub x: f32, pub y: f32, pub text: SharedString, pub size: f32, pub mono: bool, pub weight: f32, pub color: Hsla, pub end: f32 }

#[derive(Clone, Debug, PartialEq)]
pub enum Mark {
    Path { ops: Vec<Op>, fill: Option<Hsla>, holes: bool, pen: Option<Pen> },
    /// A box with round corners: x, y, width, height, radius.
    Quad { at: [f32; 5], fill: Hsla, edge: Option<Hsla> },
    Words(Words),
}

impl Mark {
    pub fn line(x1: f32, y1: f32, x2: f32, y2: f32, pen: Pen) -> Mark { Mark::Path { ops: vec![Op::M(x1, y1), Op::L(x2, y2)], fill: None, holes: false, pen: Some(pen) } }
    pub fn shape(ops: Vec<Op>, fill: Hsla) -> Mark { Mark::Path { ops, fill: Some(fill), holes: false, pen: None } }
    pub fn quad(x: f32, y: f32, w: f32, h: f32, r: f32, fill: Hsla) -> Mark { Mark::Quad { at: [x, y, w, h, r], fill, edge: None } }
    pub fn disc(x: f32, y: f32, r: f32, fill: Hsla) -> Mark { Mark::quad(x - r, y - r, 2. * r, 2. * r, r, fill) }
    /// A level or upright hairline, on whole pixels.
    pub fn hair(x: f32, y: f32, w: f32, h: f32, color: Hsla) -> Mark { Mark::quad(x, y, w, h, 0., color) }
}

/// The small words of an axis (11 mono).
pub fn axis(x: f32, y: f32, text: impl Into<SharedString>, end: f32, color: Hsla) -> Mark { Mark::Words(Words { x, y, text: text.into(), size: 11., mono: true, weight: 400., color, end }) }

pub fn polygon(p: &[(f32, f32)], close: bool) -> Vec<Op> {
    let mut out: Vec<Op> = p.iter().enumerate().map(|(i, p)| if i == 0 { Op::M(p.0, p.1) } else { Op::L(p.0, p.1) }).collect();
    if close { out.push(Op::Z); }
    out
}
/// A curve bent by one point, as a cubic from `from`.
pub fn quad_to(from: (f32, f32), c: (f32, f32), to: (f32, f32)) -> Op {
    let k = |a: f32, b: f32| a + (b - a) * 2. / 3.;
    Op::C([k(from.0, c.0), k(from.1, c.1), k(to.0, c.0), k(to.1, c.1), to.0, to.1])
}
/// Part of an ellipse from the angle `a0`, `sweep` round (radians), as cubics; `turn`: the ellipse's own angle.
pub fn arc(cx: f32, cy: f32, rx: f32, ry: f32, turn: f32, a0: f32, sweep: f32) -> Vec<Op> {
    // A hair over a quarter is a quarter: the last digit differs by system.
    let n = (sweep.abs() / std::f32::consts::FRAC_PI_2 - 1e-4).ceil().max(1.) as usize;
    let d = sweep / n as f32;
    let k = 4. / 3. * (d / 4.).tan();
    let (st, ct) = turn.sin_cos();
    let at = |x: f32, y: f32| (cx + ct * rx * x - st * ry * y, cy + st * rx * x + ct * ry * y);
    (0..n).map(|i| {
        let (a, b) = (a0 + d * i as f32, a0 + d * (i + 1) as f32);
        let ((sa, ca), (sb, cb)) = (a.sin_cos(), b.sin_cos());
        let (p, q, r) = (at(ca - k * sa, sa + k * ca), at(cb + k * sb, sb - k * cb), at(cb, sb));
        Op::C([p.0, p.1, q.0, q.1, r.0, r.1])
    }).collect()
}

fn build(mut pb: PathBuilder, ops: &[Op], o: Point<Pixels>) -> Option<Path<Pixels>> {
    let at = |x: f32, y: f32| point(o.x + px(x), o.y + px(y));
    let mut open = false;
    for op in ops {
        match *op {
            Op::M(x, y) => { pb.move_to(at(x, y)); open = true; }
            Op::L(x, y) if open => pb.line_to(at(x, y)),
            Op::C(c) if open => pb.cubic_bezier_to(at(c[4], c[5]), at(c[0], c[1]), at(c[2], c[3])),
            Op::Z if open => pb.close(),
            _ => {}
        }
    }
    pb.build().ok()
}

fn font_of(w: &Words) -> Font { Font { family: if w.mono { T::MONO_DS } else { T::SANS }.into(), weight: FontWeight(w.weight), ..crundi_theme::ui_font() } }
fn shape(w: &Words, window: &mut Window) -> ShapedLine {
    let run = TextRun { len: w.text.len(), font: font_of(w), color: w.color, background_color: None, underline: None, strikethrough: None };
    window.text_system().shape_line(w.text.clone(), px(w.size), &[run], None)
}
/// How wide words come out.
pub fn width_of(w: &Words, window: &mut Window) -> f32 { f32::from(shape(w, window).width) }

pub fn paint(marks: &[Mark], o: Point<Pixels>, window: &mut Window, cx: &mut App) {
    for m in marks {
        match m {
            Mark::Quad { at: [x, y, w, h, r], fill: f, edge } => {
                let mut q = fill(Bounds::new(point(o.x + px(*x), o.y + px(*y)), size(px(*w), px(*h))), *f).corner_radii(px(*r));
                if let Some(e) = edge { q = q.border_widths(px(1.)).border_color(*e); }
                window.paint_quad(q);
            }
            Mark::Path { ops, fill, holes, pen } => {
                if let Some(c) = fill {
                    let how = if *holes { FillOptions::even_odd() } else { FillOptions::non_zero() };
                    if let Some(p) = build(PathBuilder::fill().with_style(PathStyle::Fill(how)), ops, o) { window.paint_path(p, *c); }
                }
                if let Some(pen) = pen {
                    let mut opt = StrokeOptions::default().with_line_width(pen.w);
                    if pen.round { opt = opt.with_line_join(LineJoin::Round).with_line_cap(LineCap::Round); }
                    let pb = PathBuilder::stroke(px(pen.w)).with_style(PathStyle::Stroke(opt));
                    let pb = if pen.dash.is_empty() { pb } else { pb.dash_array(&pen.dash.iter().map(|d| px(*d)).collect::<Vec<_>>()) };
                    if let Some(p) = build(pb, ops, o) { window.paint_path(p, pen.color); }
                }
            }
            Mark::Words(w) => {
                if w.text.is_empty() { continue; }
                let l = shape(w, window);
                let lh = l.ascent + l.descent;
                l.paint(point(o.x + px(w.x) - l.width * w.end, o.y + px(w.y) - l.ascent), lh, TextAlign::Left, None, window, cx).ok();
            }
        }
    }
}

/// Marks as an element of a size.
pub fn drawing(marks: Rc<Vec<Mark>>, w: f32, h: f32) -> Canvas<()> {
    canvas(|_, _, _| {}, move |b, _, window, cx| paint(&marks, b.origin, window, cx)).flex_none().w(px(w)).h(px(h))
}

/// Marks as an svg file of its own, on `ground` (see-through: on none).
pub fn to_svg(marks: &[Mark], w: f32, h: f32, ground: Hsla) -> String {
    use std::fmt::Write as _;
    // The colour and how much of it.
    let ink = |c: Hsla| { let c = Rgba::from(c); let b = |x: f32| (x * 255.).round() as u8; (format!("#{:02x}{:02x}{:02x}", b(c.r), b(c.g), b(c.b)), (c.a * 1000.).round() / 1000.) };
    let esc = |t: &str| t.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    let mut out = format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"0 0 {w} {h}\">");
    if ground.a > 0. { let _ = write!(out, "<rect width=\"{w}\" height=\"{h}\" fill=\"{}\"/>", ink(ground).0); }
    for m in marks {
        let _ = match m {
            Mark::Quad { at: [x, y, w, h, r], fill, edge } => {
                let (c, o) = ink(*fill);
                let edge = edge.map(|e| { let (c, o) = ink(e); format!(" stroke=\"{c}\" stroke-opacity=\"{o}\"") }).unwrap_or_default();
                write!(out, "<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" rx=\"{r}\" fill=\"{c}\" fill-opacity=\"{o}\"{edge}/>")
            }
            Mark::Path { ops, fill, holes, pen } => {
                let d: Vec<String> = ops.iter().map(|o| match o { Op::M(x, y) => format!("M{x} {y}"), Op::L(x, y) => format!("L{x} {y}"), Op::C(c) => format!("C{} {} {} {} {} {}", c[0], c[1], c[2], c[3], c[4], c[5]), Op::Z => "Z".into() }).collect();
                let fill = fill.map_or(" fill=\"none\"".into(), |c| { let (c, o) = ink(c); format!(" fill=\"{c}\" fill-opacity=\"{o}\"{}", if *holes { " fill-rule=\"evenodd\"" } else { "" }) });
                let pen = pen.as_ref().map(|p| {
                    let (c, o) = ink(p.color);
                    let dash = if p.dash.is_empty() { String::new() } else { format!(" stroke-dasharray=\"{}\"", p.dash.iter().map(f32::to_string).collect::<Vec<_>>().join(" ")) };
                    format!(" stroke=\"{c}\" stroke-opacity=\"{o}\" stroke-width=\"{}\"{dash}{}", p.w, if p.round { " stroke-linecap=\"round\" stroke-linejoin=\"round\"" } else { "" })
                }).unwrap_or_default();
                write!(out, "<path d=\"{}\"{fill}{pen}/>", d.join(""))
            }
            Mark::Words(t) => {
                let (c, o) = ink(t.color);
                let (family, end) = (if t.mono { "Geist Mono, ui-monospace, monospace" } else { "Geist, system-ui, sans-serif" }, if t.end == 1. { "end" } else if t.end == 0.5 { "middle" } else { "start" });
                write!(out, "<text x=\"{}\" y=\"{}\" font-family=\"{family}\" font-size=\"{}\" font-weight=\"{}\" text-anchor=\"{end}\" fill=\"{c}\" fill-opacity=\"{o}\">{}</text>", t.x, t.y, t.size, t.weight, esc(&t.text))
            }
        };
    }
    out + "</svg>"
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    #[test]
    fn an_arc_ends_where_it_should() {
        let a = arc(10., 10., 5., 5., 0., 0., std::f32::consts::PI);
        assert_eq!(a.len(), 2);
        let Op::C(c) = a[1] else { panic!() };
        assert!((c[4] - 5.).abs() < 1e-3 && (c[5] - 10.).abs() < 1e-3, "{c:?}");
    }
}
