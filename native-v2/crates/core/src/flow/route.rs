//! The lines of the factory canvas as drawn, as plain points: tools/factory-flow/src/route.js (smoothPoints and
//! smoothLabel, React Flow's smooth step; loopPoints; runOk, routeOk, orthoRoute, straight, lastAcross, middleOf)
//! as Android's FactoryGraphModel has them, step for step, so the PC draws a line where the web and the phone do.
//! Held, with model.rs, by android/app/src/test/resources/api/factory-canvas.json (every route's points).
//!
//! A line's run may touch its own source only as its first run and its own target only as its last; it keeps KEEP
//! from every frame's border, off every frame's title, sub line and fold toggle, out of every frame that holds
//! neither of its ends and inside every frame that holds both. The router is the web's A*, with the same grid, the
//! same order of runs (down, right, left, up), the same costs and the same ties.

use std::cmp::Ordering;
use std::collections::{BinaryHeap, HashSet};

/// A line keeps this far from a frame's border.
pub const KEEP: f64 = 8.0;
/// And this far round a frame's title, sub line and toggle.
pub const HEAD_PAD: f64 = 4.0;
/// A frame's head: no run along it.
pub const FRAME_TOP: f64 = 44.0;
/// The router keeps this far from steps.
pub const ROUTE_PAD: f64 = 8.0;
/// A turn's cost.
pub const BEND: f64 = 32.0;
/// A line's first run, and its last, go at least this far before they turn.
pub const TURN: f64 = 12.0;
/// A line from above better comes this far straight down (LATE less dear).
pub const LAST: f64 = 16.0;
pub const LATE: f64 = 8.0;
/// A run across inside a frame that holds one of the line's ends costs this more (F260).
pub const INNER: f64 = 1.0;

/// A point, in the factory's units.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct P {
    pub x: f64,
    pub y: f64,
}

/// `P { x, y }`.
pub fn p(x: f64, y: f64) -> P {
    P { x, y }
}

/// What a line goes round: a step's or a closed box's rect (its id, "" for a frame's), left, top, right, bottom.
#[derive(Clone, Debug, PartialEq)]
pub struct Bounds {
    pub id: String,
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
}

impl Bounds {
    /// A rect without an id.
    pub fn new(x0: f64, y0: f64, x1: f64, y1: f64) -> Self {
        Bounds { id: String::new(), x0, y0, x1, y1 }
    }
    /// Whether the two overlap (edges touching do not).
    pub fn meets(&self, o: &Bounds) -> bool {
        self.x0 < o.x1 && self.x1 > o.x0 && self.y0 < o.y1 && self.y1 > o.y0
    }
}

/// A handle's side.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Side {
    Left,
    Right,
    Top,
    Bottom,
}

impl Side {
    fn d(self) -> (f64, f64) {
        match self {
            Side::Left => (-1.0, 0.0),
            Side::Right => (1.0, 0.0),
            Side::Top => (0.0, -1.0),
            Side::Bottom => (0.0, 1.0),
        }
    }
}

/// A handle's point and the side it leaves by.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Handle {
    pub x: f64,
    pub y: f64,
    pub side: Side,
}

/// A frame for the lines' rules: its box, its head's rects, and the steps it holds (`None`: every one, the Director's).
#[derive(Clone, Debug)]
pub struct RuleFrame<'a> {
    pub id: String,
    pub x0: f64,
    pub y0: f64,
    pub x1: f64,
    pub y1: f64,
    pub heads: Vec<Bounds>,
    pub members: Option<&'a HashSet<String>>,
}

impl RuleFrame<'_> {
    fn holds(&self, id: &str) -> bool {
        self.members.is_none_or(|m| m.contains(id))
    }
}

/// One line for the rules: what it goes round, the frames, its two ends, and how many of them each frame holds.
pub struct Rules<'a, 'b> {
    pub steps: Vec<&'b Bounds>,
    pub frames: &'b [RuleFrame<'a>],
    pub src: &'b str,
    pub tgt: &'b str,
    ends: Vec<u8>,
}

impl<'a, 'b> Rules<'a, 'b> {
    /// The rules for a line from `src` to `tgt` (route.js frameEnds worked out once).
    pub fn new(steps: Vec<&'b Bounds>, frames: &'b [RuleFrame<'a>], src: &'b str, tgt: &'b str) -> Self {
        let ends = frames.iter().map(|f| f.holds(src) as u8 + f.holds(tgt) as u8).collect();
        Rules { steps, frames, src, tgt, ends }
    }
}

/// React Flow's smooth step from `s` to `t` with `offset` out of each before it turns: its points (repeats and points
/// in the middle of a straight run left out) and where React Flow puts its words.
pub fn smooth_step(s: Handle, t: Handle, offset: f64) -> (Vec<P>, P) {
    let (sp, tp) = (s.side, t.side);
    let ((sdx, sdy), (tdx, tdy)) = (sp.d(), tp.d());
    let (sgx, sgy) = (s.x + sdx * offset, s.y + sdy * offset);
    let (tgx, tgy) = (t.x + tdx * offset, t.y + tdy * offset);
    let on_x = matches!(sp, Side::Left | Side::Right);
    let cur = if on_x { if sgx < tgx { 1.0 } else { -1.0 } } else if sgy < tgy { 1.0 } else { -1.0 };
    let sd = |x: bool| if x { sdx } else { sdy };
    let td = |x: bool| if x { tdx } else { tdy };
    let (mut so, mut to) = ((0.0, 0.0), (0.0, 0.0));
    let (points, cx, cy);
    if sd(on_x) * td(on_x) == -1.0 {
        cx = (sgx + tgx) / 2.0;
        cy = (sgy + tgy) / 2.0;
        let vsplit = vec![p(cx, sgy), p(cx, tgy)];
        let hsplit = vec![p(sgx, cy), p(tgx, cy)];
        points = if sd(on_x) == cur { if on_x { vsplit } else { hsplit } } else if on_x { hsplit } else { vsplit };
    } else {
        let st = vec![p(sgx, tgy)];
        let ts = vec![p(tgx, sgy)];
        let mut pts = if on_x { if sdx == cur { ts.clone() } else { st.clone() } } else if sdy == cur { st.clone() } else { ts.clone() };
        if sp == tp {
            let diff = if on_x { (s.x - t.x).abs() } else { (s.y - t.y).abs() };
            if diff <= offset {
                let gap = (offset - 1.0).min(offset - diff);
                if sd(on_x) == cur {
                    let v = if (if on_x { sgx } else { sgy }) > (if on_x { s.x } else { s.y }) { -1.0 } else { 1.0 } * gap;
                    if on_x { so.0 = v } else { so.1 = v }
                } else {
                    let v = if (if on_x { tgx } else { tgy }) > (if on_x { t.x } else { t.y }) { -1.0 } else { 1.0 } * gap;
                    if on_x { to.0 = v } else { to.1 = v }
                }
            }
        } else {
            let same = sd(on_x) == td(!on_x);
            let (s_o, t_o) = if on_x { (sgy, tgy) } else { (sgx, tgx) };
            let (gt, lt) = (s_o > t_o, s_o < t_o);
            let flip = (sd(on_x) == 1.0 && ((!same && gt) || (same && lt))) || (sd(on_x) != 1.0 && ((!same && lt) || (same && gt)));
            if flip {
                pts = if on_x { st } else { ts };
            }
        }
        let (spx, spy, tpx, tpy) = (sgx + so.0, sgy + so.1, tgx + to.0, tgy + to.1);
        let p0 = pts[0];
        let mx = (spx - p0.x).abs().max((tpx - p0.x).abs());
        let my = (spy - p0.y).abs().max((tpy - p0.y).abs());
        if mx >= my {
            cx = (spx + tpx) / 2.0;
            cy = p0.y;
        } else {
            cx = p0.x;
            cy = (spy + tpy) / 2.0;
        }
        points = pts;
    }
    let gs = p(sgx + so.0, sgy + so.1);
    let gt = p(tgx + to.0, tgy + to.1);
    let mut out = vec![p(s.x, s.y)];
    if gs != points[0] {
        out.push(gs);
    }
    out.extend(points.iter().copied());
    if gt != points[points.len() - 1] {
        out.push(gt);
    }
    out.push(p(t.x, t.y));
    (straight(&out), p(cx, cy))
}

/// loopPath's points: down under the source, along to the lane, up, along over the target, and in.
pub fn loop_points(sx: f64, sy: f64, tx: f64, ty: f64, lane_x: f64, down_at: Option<f64>, up_at: Option<f64>) -> Vec<P> {
    let side = lane_x.max(sx + 32.0).max(tx + 32.0);
    let down = down_at.map_or(sy + 16.0, |d| d.max(sy + 16.0));
    let up = up_at.map_or(ty - 16.0, |u| u.min(ty - 16.0));
    vec![p(sx, sy), p(sx, down), p(side, down), p(side, up), p(tx, up), p(tx, ty)]
}

/// Is the run p→q allowed on line `l`? `first`, `last`: the line's first or last run; `pad`: kept from every step;
/// `steps`: the steps to look at (all of the line's when `None`).
#[allow(clippy::too_many_arguments)]
pub fn run_ok(a: P, b: P, l: &Rules, first: bool, last: bool, pad: f64, contain: bool, steps: Option<&[&Bounds]>) -> bool {
    let (x0, x1, y0, y1) = (a.x.min(b.x), a.x.max(b.x), a.y.min(b.y), a.y.max(b.y));
    for s in steps.unwrap_or(&l.steps) {
        if (first && s.id == l.src) || (last && s.id == l.tgt) {
            continue;
        }
        if x1 > s.x0 - pad + 1.0 && x0 < s.x1 + pad - 1.0 && y1 > s.y0 - pad + 1.0 && y0 < s.y1 + pad - 1.0 {
            return false;
        }
    }
    for (f, &k) in l.frames.iter().zip(&l.ends) {
        if k == 0 {
            if x1 > f.x0 - KEEP && x0 < f.x1 + KEEP && y1 > f.y0 - KEEP && y0 < f.y1 + KEEP {
                return false;
            }
            continue;
        }
        if k == 2 && contain && (x0 < f.x0 + KEEP || x1 > f.x1 - KEEP || y0 < f.y0 + FRAME_TOP + KEEP || y1 > f.y1 - KEEP) {
            return false;
        }
        if y0 == y1 && x1 > f.x0 - KEEP && x0 < f.x1 + KEEP && ((y0 - f.y1).abs() < KEEP || (y0 > f.y0 - KEEP && y0 < f.y0 + FRAME_TOP + KEEP)) {
            return false;
        }
        if x0 == x1 && y1 > f.y0 - KEEP && y0 < f.y1 + KEEP && ((x0 - f.x0).abs() < KEEP || (x0 - f.x1).abs() < KEEP) {
            return false;
        }
        if f.heads.iter().any(|r| x1 > r.x0 - HEAD_PAD && x0 < r.x1 + HEAD_PAD && y1 > r.y0 - HEAD_PAD && y0 < r.y1 + HEAD_PAD) {
            return false;
        }
    }
    true
}

/// Are all the runs of `pts` allowed on line `l`?
pub fn route_ok(pts: &[P], l: &Rules, pad: f64, contain: bool) -> bool {
    (1..pts.len()).all(|i| run_ok(pts[i - 1], pts[i], l, i == 1, i == pts.len() - 1, pad, contain, None))
}

/// Sorted values with those nearer than 1 to the one before left out; the values of `must` kept as they are.
fn axis(values: &[f64], must: [f64; 2]) -> Vec<f64> {
    let mut v: Vec<f64> = values.iter().copied().filter(|x| x.is_finite() && !must.iter().any(|m| (m - x).abs() < 1.0)).chain(must).collect();
    v.sort_by(|a, b| a.partial_cmp(b).unwrap_or(Ordering::Equal));
    let mut out: Vec<f64> = Vec::new();
    for x in v {
        if out.last().is_none_or(|l| x - l >= 1.0) || must.contains(&x) {
            out.push(x);
        }
    }
    out
}

/// The router's queue entry: cost and estimate, the order it came in (ties go to the first), its state and place.
struct Item {
    c: f64,
    o: usize,
    k: usize,
    i: usize,
    j: usize,
    d: usize,
    f: usize,
}

impl PartialEq for Item {
    fn eq(&self, o: &Self) -> bool {
        self.cmp(o) == Ordering::Equal
    }
}
impl Eq for Item {}
impl PartialOrd for Item {
    fn partial_cmp(&self, o: &Self) -> Option<Ordering> {
        Some(self.cmp(o))
    }
}
impl Ord for Item {
    // A max-heap: the least cost, then the first in, is the greatest.
    fn cmp(&self, o: &Self) -> Ordering {
        o.c.total_cmp(&self.c).then(o.o.cmp(&self.o))
    }
}

/// The shortest line with the fewest turns from `a` (leaving down, or right from a Finish on the side) to `b` (coming
/// in from above), each run allowed by `l`'s rules; `None` when there is none.
pub fn ortho_route(a: Handle, b: Handle, l: &Rules, contain: bool) -> Option<Vec<P>> {
    let right = a.side == Side::Right;
    let last_run = if a.y < b.y - 48.0 { LAST } else { TURN };
    let mut xs0 = vec![a.x, b.x];
    let mut ys0 = vec![a.y, b.y, b.y - 16.0, b.y - last_run, a.y + 16.0];
    let (mut mx0, mut my0, mut mx1, mut my1) = (a.x.min(b.x), a.y.min(b.y), a.x.max(b.x), a.y.max(b.y));
    let mut take = |x0: f64, y0: f64, x1: f64, y1: f64, m: f64, xs0: &mut Vec<f64>, ys0: &mut Vec<f64>| {
        xs0.extend([x0 - m, x1 + m]);
        ys0.extend([y0 - m, y1 + m]);
        mx0 = mx0.min(x0);
        my0 = my0.min(y0);
        mx1 = mx1.max(x1);
        my1 = my1.max(y1);
    };
    for s in &l.steps {
        take(s.x0, s.y0, s.x1, s.y1, ROUTE_PAD + 4.0, &mut xs0, &mut ys0);
    }
    for f in l.frames {
        take(f.x0, f.y0, f.x1, f.y1, KEEP + 4.0, &mut xs0, &mut ys0);
        xs0.extend([f.x0 + KEEP + 4.0, f.x1 - KEEP - 4.0]);
        ys0.extend([f.y0 + FRAME_TOP + KEEP + 4.0, f.y1 - KEEP - 4.0]);
        for r in &f.heads {
            xs0.extend([r.x0 - HEAD_PAD - 4.0, r.x1 + HEAD_PAD + 4.0]);
            ys0.push(r.y1 + HEAD_PAD + 4.0);
        }
    }
    xs0.extend([mx0 - 48.0, mx1 + 48.0]);
    ys0.extend([my0 - 48.0, my1 + 48.0]);
    let xs = axis(&xs0, [a.x, b.x]);
    let ys = axis(&ys0, [a.y, b.y]);
    let (nx, ny) = (xs.len(), ys.len());
    let find = |v: &[f64], x: f64| v.iter().position(|y| *y == x);
    let (ax, ay, bx, by) = (find(&xs, a.x)?, find(&ys, a.y)?, find(&xs, b.x)?, find(&ys, b.y)?);
    // Directions: 0 down, 1 right, 2 left, 3 up.
    const DX: [isize; 4] = [0, 1, -1, 0];
    const DY: [isize; 4] = [1, 0, 0, -1];
    let start = if right { 1 } else { 0 };
    let key = |i: usize, j: usize, d: usize, f: usize| ((i * ny + j) * 4 + d) * 2 + f;
    let size = nx * ny * 8;
    let mut g = vec![f64::INFINITY; size];
    let mut from = vec![usize::MAX; size];
    let mut ok_run = vec![0u8; nx * ny * 16];
    let mut heap = BinaryHeap::new();
    let mut order = 0usize;
    // What is left at least: the distance, and the turns it must still make to come down into b.
    let est = |i: usize, j: usize, d: usize| {
        let (x, y) = (xs[i], ys[j]);
        let turns = match d {
            0 => if x == b.x && y <= b.y { 0.0 } else { 2.0 },
            3 => 2.0,
            _ => if y > b.y { 3.0 } else { 1.0 },
        };
        (x - b.x).abs() + (y - b.y).abs() + turns * BEND
    };
    let inner: Vec<&RuleFrame> = l.frames.iter().zip(&l.ends).filter(|(_, k)| **k == 1).map(|(f, _)| f).collect();
    let within = |y: f64, x0: f64, x1: f64| inner.iter().any(|f| y > f.y0 && y < f.y1 && x0.max(x1) > f.x0 && x0.min(x1) < f.x1);
    let pp = ROUTE_PAD - 1.0;
    let row_steps: Vec<Vec<&Bounds>> = ys.iter().map(|&y| l.steps.iter().copied().filter(|s| y > s.y0 - pp && y < s.y1 + pp).collect()).collect();
    let col_steps: Vec<Vec<&Bounds>> = xs.iter().map(|&x| l.steps.iter().copied().filter(|s| x > s.x0 - pp && x < s.x1 + pp).collect()).collect();
    let k0 = key(ax, ay, start, 1);
    g[k0] = 0.0;
    heap.push(Item { c: est(ax, ay, start), o: order, k: k0, i: ax, j: ay, d: start, f: 1 });
    order += 1;
    let mut goal = None;
    let mut n = 0;
    while let Some(it) = heap.pop() {
        n += 1;
        if n > 200_000 {
            break;
        }
        let Item { k, i, j, d, f, .. } = it;
        let gk = g[k];
        if i == bx && j == by && d == 0 {
            goal = Some(k);
            break;
        }
        for nd in 0..4 {
            if nd == 3 - d {
                continue;
            }
            let turn = nd != d;
            if turn && f == 1 && (if right { xs[i] - a.x } else { ys[j] - a.y }) < TURN {
                continue;
            }
            let (ni, nj) = (i as isize + DX[nd], j as isize + DY[nd]);
            if ni < 0 || nj < 0 || ni >= nx as isize || nj >= ny as isize {
                continue;
            }
            let (ni, nj) = (ni as usize, nj as usize);
            if turn && nd == 0 && i == bx && ys[j] > b.y - TURN {
                continue;
            }
            let nf = if f == 1 && !turn { 1 } else { 0 };
            let (pa, pb) = (p(xs[i], ys[j]), p(xs[ni], ys[nj]));
            let end = nd == 0 && ni == bx && pb.y <= b.y;
            let rk = ((i * ny + j) * 4 + nd) * 4 + if nf == 1 { 2 } else { 0 } + if end { 1 } else { 0 };
            if ok_run[rk] == 0 {
                let steps = if nd == 0 || nd == 3 { &col_steps[i] } else { &row_steps[j] };
                ok_run[rk] = if run_ok(pa, pb, l, nf == 1, end, ROUTE_PAD, contain, Some(steps)) { 1 } else { 2 };
            }
            if ok_run[rk] == 2 {
                continue;
            }
            let nk = key(ni, nj, nd, nf);
            let late = if nd == 0 && i == bx && ys[j] > b.y - last_run { LATE } else { 0.0 };
            let ng = gk + (pb.x - pa.x).abs() + (pb.y - pa.y).abs() + if turn { BEND + late } else { 0.0 }
                + if (nd == 1 || nd == 2) && within(pa.y, pa.x, pb.x) { INNER } else { 0.0 };
            if g[nk] <= ng {
                continue;
            }
            g[nk] = ng;
            from[nk] = k;
            heap.push(Item { c: ng + est(ni, nj, nd), o: order, k: nk, i: ni, j: nj, d: nd, f: nf });
            order += 1;
        }
    }
    let mut k = goal?;
    let mut pts = Vec::new();
    loop {
        let st = k / 8;
        pts.push(p(xs[st / ny], ys[st % ny]));
        if from[k] == usize::MAX {
            break;
        }
        k = from[k];
    }
    pts.reverse();
    Some(straight(&pts))
}

/// The points with repeats and the points in the middle of a straight run left out.
pub fn straight(points: &[P]) -> Vec<P> {
    let mut pts: Vec<P> = Vec::new();
    for &q in points {
        let n = pts.len();
        if n > 0 && pts[n - 1] == q {
            continue;
        }
        if n >= 2 {
            let (r, l) = (pts[n - 2], pts[n - 1]);
            if (r.x == l.x && l.x == q.x) || (r.y == l.y && l.y == q.y) {
                pts[n - 1] = q;
                continue;
            }
        }
        pts.push(q);
    }
    pts
}

/// The middle of a line's last run across; `None` without one.
pub fn last_across(pts: &[P]) -> Option<P> {
    (1..pts.len()).rev().find(|&i| pts[i].y == pts[i - 1].y).map(|i| p((pts[i].x + pts[i - 1].x) / 2.0, pts[i].y))
}

/// The point halfway along a line.
pub fn middle_of(pts: &[P]) -> P {
    let len = |a: P, b: P| (b.x - a.x).abs() + (b.y - a.y).abs();
    let total: f64 = (1..pts.len()).map(|i| len(pts[i - 1], pts[i])).sum();
    let mut left = total / 2.0;
    for i in 1..pts.len() {
        let (a, b) = (pts[i - 1], pts[i]);
        let l = len(a, b);
        if l >= left && l > 0.0 {
            return p(a.x + ((b.x - a.x) * left) / l, a.y + ((b.y - a.y) * left) / l);
        }
        left -= l;
    }
    pts[0]
}

/// As JavaScript's Math.round: halves go up.
pub fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// As JavaScript's Math.hypot (V8: scaled by the larger, Kahan summed), so distances order as the web's do.
pub fn js_hypot(a: f64, b: f64) -> f64 {
    let (x, y) = (a.abs(), b.abs());
    let m = x.max(y);
    if m == 0.0 {
        return 0.0;
    }
    let (mut sum, mut comp) = (0.0f64, 0.0f64);
    for v in [x, y] {
        let n = v / m;
        let s = n * n - comp;
        let pre = sum + s;
        comp = (pre - sum) - s;
        sum = pre;
    }
    sum.sqrt() * m
}

/// A line as it is stroked: corners that do not turn and points on top of each other left out.
pub fn simplify(pts: &[P]) -> Vec<P> {
    let mut a: Vec<P> = Vec::new();
    for &q in pts {
        if a.last().is_none_or(|l| js_hypot(l.x - q.x, l.y - q.y) > 0.5) {
            a.push(q);
        }
    }
    let mut i = 1;
    while i + 1 < a.len() {
        let (u, v, w) = (a[i - 1], a[i], a[i + 1]);
        if ((u.x - v.x).abs() < 0.5 && (v.x - w.x).abs() < 0.5) || ((u.y - v.y).abs() < 0.5 && (v.y - w.y).abs() < 0.5) {
            a.remove(i);
        } else {
            i += 1;
        }
    }
    a
}

#[cfg(test)]
mod tests {
    use super::*;

    // FactoryBranchesTest "routes are drawn with round corners": repeats and straight corners go.
    #[test]
    fn simplify_and_straight() {
        let pts = [p(0.0, 0.0), p(0.0, 0.0), p(0.0, 10.0), p(0.0, 20.0), p(100.0, 20.0), p(100.0, 120.0)];
        assert_eq!(simplify(&pts).len(), 4);
        assert_eq!(straight(&pts), vec![p(0.0, 0.0), p(0.0, 20.0), p(100.0, 20.0), p(100.0, 120.0)]);
        assert_eq!(middle_of(&straight(&pts)), p(90.0, 20.0));
        assert_eq!(last_across(&pts), Some(p(50.0, 20.0)));
        // A smooth step straight down, and one that steps aside.
        let down = |x: f64, y: f64| Handle { x, y, side: Side::Bottom };
        let top = |x: f64, y: f64| Handle { x, y, side: Side::Top };
        assert_eq!(smooth_step(down(0.0, 0.0), top(0.0, 100.0), 16.0), (vec![p(0.0, 0.0), p(0.0, 100.0)], p(0.0, 50.0)));
        assert_eq!(smooth_step(down(0.0, 0.0), top(40.0, 100.0), 16.0).0, vec![p(0.0, 0.0), p(0.0, 50.0), p(40.0, 50.0), p(40.0, 100.0)]);
        assert_eq!(js_hypot(3.0, 4.0), 5.0);
        assert_eq!((js_round(2.5), js_round(-2.5)), (3.0, -2.0));
    }
}
