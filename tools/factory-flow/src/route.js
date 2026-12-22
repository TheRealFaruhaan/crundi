// The lines of the factory canvas as they are drawn, as plain points: the same
// shapes nodes.jsx draws (React Flow's smooth step, loopPath), so
// toFlow can route round what is in the way and the tests can hold every line
// clear of every step. Android's canvas copies these rules (FactoryGraphModel).

/** A handle's side. */
export const SIDE = { top: 'top', bottom: 'bottom', left: 'left', right: 'right' };
const DIR = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };

/**
 * React Flow's smooth step (getSmoothStepPath's getPoints, @xyflow/system 0.0.x), corners left out: the points a
 * line goes through from a source handle to a target handle, `offset` out of each before it turns.
 * s, t: { x, y }; sp, tp: the handles' sides.
 */
export function smoothPoints(s, sp, t, tp, offset = 16) { return smoothStep(s, sp, t, tp, offset).pts; }

/** Where React Flow puts the words of a smooth step (its labelX, labelY). */
export function smoothLabel(s, sp, t, tp, offset = 16) { const r = smoothStep(s, sp, t, tp, offset); return { x: r.cx, y: r.cy }; }

function smoothStep(s, sp, t, tp, offset) {
  const [sdx, sdy] = DIR[sp], [tdx, tdy] = DIR[tp];
  const sg = { x: s.x + sdx * offset, y: s.y + sdy * offset }, tg = { x: t.x + tdx * offset, y: t.y + tdy * offset };
  const horiz = sp === 'left' || sp === 'right';
  const dir = horiz ? { x: sg.x < tg.x ? 1 : -1, y: 0 } : { x: 0, y: sg.y < tg.y ? 1 : -1 };
  const acc = dir.x !== 0 ? 'x' : 'y';
  const sd = { x: sdx, y: sdy }, td = { x: tdx, y: tdy };
  const cur = dir[acc];
  let points, ccx, ccy;
  const sgo = { x: 0, y: 0 }, tgo = { x: 0, y: 0 };
  if (sd[acc] * td[acc] === -1) {
    const cx = (sg.x + tg.x) / 2, cy = (sg.y + tg.y) / 2;
    ccx = cx; ccy = cy;
    const vsplit = [{ x: cx, y: sg.y }, { x: cx, y: tg.y }], hsplit = [{ x: sg.x, y: cy }, { x: tg.x, y: cy }];
    points = sd[acc] === cur ? (acc === 'x' ? vsplit : hsplit) : (acc === 'x' ? hsplit : vsplit);
  } else {
    const st = [{ x: sg.x, y: tg.y }], ts = [{ x: tg.x, y: sg.y }];
    if (acc === 'x') points = sd.x === cur ? ts : st; else points = sd.y === cur ? st : ts;
    if (sp === tp) {
      const diff = Math.abs(s[acc] - t[acc]);
      if (diff <= offset) {
        const gap = Math.min(offset - 1, offset - diff);
        if (sd[acc] === cur) sgo[acc] = (sg[acc] > s[acc] ? -1 : 1) * gap; else tgo[acc] = (tg[acc] > t[acc] ? -1 : 1) * gap;
      }
    }
    if (sp !== tp) {
      const opp = acc === 'x' ? 'y' : 'x';
      const same = sd[acc] === td[opp];
      const gt = sg[opp] > tg[opp], lt = sg[opp] < tg[opp];
      const flip = (sd[acc] === 1 && ((!same && gt) || (same && lt))) || (sd[acc] !== 1 && ((!same && lt) || (same && gt)));
      if (flip) points = acc === 'x' ? st : ts;
    }
    const gsp = { x: sg.x + sgo.x, y: sg.y + sgo.y }, gtp = { x: tg.x + tgo.x, y: tg.y + tgo.y };
    const mx = Math.max(Math.abs(gsp.x - points[0].x), Math.abs(gtp.x - points[0].x)), my = Math.max(Math.abs(gsp.y - points[0].y), Math.abs(gtp.y - points[0].y));
    if (mx >= my) { ccx = (gsp.x + gtp.x) / 2; ccy = points[0].y; } else { ccx = points[0].x; ccy = (gsp.y + gtp.y) / 2; }
  }
  const gs = { x: sg.x + sgo.x, y: sg.y + sgo.y }, gt = { x: tg.x + tgo.x, y: tg.y + tgo.y };
  const out = [s];
  if (gs.x !== points[0].x || gs.y !== points[0].y) out.push(gs);
  out.push(...points);
  const last = points[points.length - 1];
  if (gt.x !== last.x || gt.y !== last.y) out.push(gt);
  out.push(t);
  // Drop repeats and points in the middle of a straight run.
  const pts = [];
  for (const p of out) {
    const q = pts[pts.length - 1];
    if (q && q.x === p.x && q.y === p.y) continue;
    const r = pts[pts.length - 2];
    if (q && r && ((r.x === q.x && q.x === p.x) || (r.y === q.y && q.y === p.y))) pts[pts.length - 1] = p; else pts.push(p);
  }
  return { pts, cx: ccx, cy: ccy };
}

/** loopPath's points (nodes.jsx): down under the source, along to the lane, up, along over the target, and in. */
export function loopPoints(sx, sy, tx, ty, laneX, downAt = null, upAt = null) {
  const side = Math.max(laneX || 0, sx + 32, tx + 32);
  const down = downAt != null ? Math.max(downAt, sy + 16) : sy + 16, up = upAt != null ? Math.min(upAt, ty - 16) : ty - 16;
  return [{ x: sx, y: sy }, { x: sx, y: down }, { x: side, y: down }, { x: side, y: up }, { x: tx, y: up }, { x: tx, y: ty }];
}

// ─── The lines' rules and the router (F220, F38) ───
// A line's run may touch its own source only as its first run and its own target only as its last; it keeps KEEP
// from every frame's border (inside or out; crossing one is fine), off every frame's title, sub line and fold toggle
// (HEAD_PAD round them), out of every frame that holds neither of its ends (KEEP round it), and inside, KEEP from its
// border and under its head, every frame that holds both.
export const KEEP = 8, HEAD_PAD = 4, FRAME_TOP = 44, ROUTE_PAD = 8, BEND = 32, TURN = 12, LAST = 16, LATE = 8, INNER = 1;

/**
 * Is the run p→q (across or up and down) allowed on line L?
 *   L: { steps: [{ id, x0, y0, x1, y1 }], frames: [{ x0, y0, x1, y1, heads: [rect], holds(id) }], src, tgt }
 *   first, last: the run is the line's first (its own source may be touched) or last (its own target may be).
 *   pad: kept from every step (0: not through one; the router keeps ROUTE_PAD).
 */
export function runOk(p, q, L, first, last, pad, contain = true, steps = L.steps) {
  const x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y);
  for (const s of steps) {
    if ((first && s.id === L.src) || (last && s.id === L.tgt)) continue;
    if (x1 > s.x0 - pad + 1 && x0 < s.x1 + pad - 1 && y1 > s.y0 - pad + 1 && y0 < s.y1 + pad - 1) return false;
  }
  const ends = L.ends || frameEnds(L);
  for (let i = 0; i < L.frames.length; i++) {
    const f = L.frames[i], k = ends[i];
    if (k === 0) {
      if (x1 > f.x0 - KEEP && x0 < f.x1 + KEEP && y1 > f.y0 - KEEP && y0 < f.y1 + KEEP) return false;
      continue;
    }
    if (k === 2 && contain && (x0 < f.x0 + KEEP || x1 > f.x1 - KEEP || y0 < f.y0 + FRAME_TOP + KEEP || y1 > f.y1 - KEEP)) return false;
    if (y0 === y1 && x1 > f.x0 - KEEP && x0 < f.x1 + KEEP && (Math.abs(y0 - f.y1) < KEEP || (y0 > f.y0 - KEEP && y0 < f.y0 + FRAME_TOP + KEEP))) return false;
    if (x0 === x1 && y1 > f.y0 - KEEP && y0 < f.y1 + KEEP && (Math.abs(x0 - f.x0) < KEEP || Math.abs(x0 - f.x1) < KEEP)) return false;
    for (const r of f.heads) if (x1 > r.x0 - HEAD_PAD && x0 < r.x1 + HEAD_PAD && y1 > r.y0 - HEAD_PAD && y0 < r.y1 + HEAD_PAD) return false;
  }
  return true;
}

/** For each frame of L, how many of the line's two ends it holds (0, 1 or 2). */
export function frameEnds(L) {
  return L.frames.map(f => (f.holds(L.src) ? 1 : 0) + (f.holds(L.tgt) ? 1 : 0));
}

/** Are all the runs of pts allowed on line L (runOk, with its first and last runs as such)? */
export function routeOk(pts, L0, pad = 0, contain = true) {
  const L = L0.ends ? L0 : { ...L0, ends: frameEnds(L0) };
  for (let i = 1; i < pts.length; i++) if (!runOk(pts[i - 1], pts[i], L, i === 1, i === pts.length - 1, pad, contain)) return false;
  return true;
}

/** Sorted values with those nearer than 1 px to the one before left out; the values of must are kept as they are. */
function axis(values, must) {
  const v = values.filter(x => Number.isFinite(x) && !must.some(m => Math.abs(m - x) < 1)).concat(must).sort((a, b) => a - b), out = [];
  for (const x of v) if (!out.length || x - out[out.length - 1] >= 1 || must.includes(x)) out.push(x);
  return out;
}

/**
 * The shortest line with the fewest turns from a (leaving down, or right from a Finish on the side) to b (coming in
 * from above), on the lines a step, a frame or a frame's head leaves free (ROUTE_PAD from steps), each run allowed by
 * runOk; its first run TURN long at least, and its last (better LAST when it comes from above). Turns cost BEND, and a run
 * across inside a frame that holds one of its ends INNER: of two ways as long, the line turns outside the frame and comes
 * straight down, clear of the returns and the Finish that run under its head (F260). null when there is none.
 * Ties go to the one found first: the runs are tried down, right, left, up, and the queue keeps its order.
 */
export function orthoRoute(a, b, L0, contain = true) {
  const L = L0.ends ? L0 : { ...L0, ends: frameEnds(L0) };
  const right = a.side === 'right';
  const xs0 = [a.x, b.x], last = a.y < b.y - 48 ? LAST : TURN, ys0 = [a.y, b.y, b.y - 16, b.y - last, a.y + 16];
  let mx0 = Math.min(a.x, b.x), my0 = Math.min(a.y, b.y), mx1 = Math.max(a.x, b.x), my1 = Math.max(a.y, b.y);
  const take = (r, m) => { xs0.push(r.x0 - m, r.x1 + m); ys0.push(r.y0 - m, r.y1 + m); mx0 = Math.min(mx0, r.x0); my0 = Math.min(my0, r.y0); mx1 = Math.max(mx1, r.x1); my1 = Math.max(my1, r.y1); };
  for (const s of L.steps) take(s, ROUTE_PAD + 4);
  for (const f of L.frames) {
    take(f, KEEP + 4);
    xs0.push(f.x0 + KEEP + 4, f.x1 - KEEP - 4); ys0.push(f.y0 + FRAME_TOP + KEEP + 4, f.y1 - KEEP - 4);
    for (const r of f.heads) { xs0.push(r.x0 - HEAD_PAD - 4, r.x1 + HEAD_PAD + 4); ys0.push(r.y1 + HEAD_PAD + 4); }
  }
  xs0.push(mx0 - 48, mx1 + 48); ys0.push(my0 - 48, my1 + 48);
  const xs = axis(xs0, [a.x, b.x]), ys = axis(ys0, [a.y, b.y]), nx = xs.length, ny = ys.length;
  const ax = xs.indexOf(a.x), ay = ys.indexOf(a.y), bx = xs.indexOf(b.x), by = ys.indexOf(b.y);
  if (ax < 0 || ay < 0 || bx < 0 || by < 0) return null;
  // Directions: 0 down, 1 right, 2 left, 3 up.
  const DX = [0, 1, -1, 0], DY = [1, 0, 0, -1];
  const start = right ? 1 : 0;
  // A state: a point, the direction it was reached in, and whether it is still on the first run.
  const key = (i, j, d, f) => ((i * ny + j) * 4 + d) * 2 + f;
  const size = nx * ny * 8;
  const g = new Float64Array(size).fill(Infinity), from = new Int32Array(size).fill(-1);
  const okRun = new Int8Array(nx * ny * 16);   // 0 not tried, 1 allowed, 2 not
  const heap = [];   // [cost + estimate, order, key, i, j, d, f]
  let order = 0;
  const push = (item) => { heap.push(item); let k = heap.length - 1; while (k > 0) { const p = (k - 1) >> 1; if (less(heap[k], heap[p])) { [heap[k], heap[p]] = [heap[p], heap[k]]; k = p; } else break; } };
  const less = (u, v) => u[0] < v[0] || (u[0] === v[0] && u[1] < v[1]);
  const pop = () => { const top = heap[0], end = heap.pop(); if (heap.length) { heap[0] = end; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && less(heap[l], heap[m])) m = l; if (r < heap.length && less(heap[r], heap[m])) m = r; if (m === k) break; [heap[k], heap[m]] = [heap[m], heap[k]]; k = m; } } return top; };
  // What is left at least: the distance, and the turns it must still make to come down into b (none when it is
  // coming down over b already; one from a run across, three when b is above; two from a run up or down elsewhere).
  const est = (i, j, d) => {
    const x = xs[i], y = ys[j];
    const turns = d === 0 ? (x === b.x && y <= b.y ? 0 : 2) : d === 3 ? 2 : y > b.y ? 3 : 1;
    return Math.abs(x - b.x) + Math.abs(y - b.y) + turns * BEND;
  };
  const inner = L.frames.filter((_, i) => L.ends[i] === 1);
  const within = (y, x0, x1) => inner.some(f => y > f.y0 && y < f.y1 && Math.max(x0, x1) > f.x0 && Math.min(x0, x1) < f.x1);
  // The steps near each row and each column (a run across row j meets only those of row j; a run up or down
  // column i, only those of column i).
  const P = ROUTE_PAD - 1;
  const rowSteps = ys.map(y => L.steps.filter(s => y > s.y0 - P && y < s.y1 + P));
  const colSteps = xs.map(x => L.steps.filter(s => x > s.x0 - P && x < s.x1 + P));
  const k0 = key(ax, ay, start, 1);
  g[k0] = 0; push([est(ax, ay, start), order++, k0, ax, ay, start, 1]);
  let goal = -1, n = 0;
  while (heap.length && n++ < 200000) {
    const [, , k, i, j, d, f] = pop();
    const gk = g[k];
    if (i === bx && j === by && d === 0) { goal = k; break; }
    for (const nd of [0, 1, 2, 3]) {
      if (nd === 3 - d) continue;                       // never straight back
      const turn = nd !== d;
      // The first run goes TURN at least before it turns; the last comes TURN at least straight down into b, and
      // from above better LAST (LATE less dear: room for the line's words on the run before it, over the step it goes to).
      if (turn && f && (right ? xs[i] - a.x : ys[j] - a.y) < TURN) continue;
      const ni = i + DX[nd], nj = j + DY[nd];
      if (ni < 0 || nj < 0 || ni >= nx || nj >= ny) continue;
      if (turn && nd === 0 && i === bx && ys[j] > b.y - TURN) continue;
      const nf = f && !turn ? 1 : 0;
      const p = { x: xs[i], y: ys[j] }, q = { x: xs[ni], y: ys[nj] };
      // Its last run: straight down at b's x, to b.
      const end = nd === 0 && ni === bx && q.y <= b.y;
      const rk = ((i * ny + j) * 4 + nd) * 4 + (nf ? 2 : 0) + (end ? 1 : 0);
      if (okRun[rk] === 0) okRun[rk] = runOk(p, q, L, !!nf, end, ROUTE_PAD, contain, nd === 0 || nd === 3 ? colSteps[i] : rowSteps[j]) ? 1 : 2;
      if (okRun[rk] === 2) continue;
      const nk = key(ni, nj, nd, nf);
      const ng = gk + Math.abs(q.x - p.x) + Math.abs(q.y - p.y) + (turn ? BEND + (nd === 0 && i === bx && ys[j] > b.y - last ? LATE : 0) : 0)
        + ((nd === 1 || nd === 2) && within(p.y, p.x, q.x) ? INNER : 0);
      if (g[nk] <= ng) continue;
      g[nk] = ng; from[nk] = k;
      push([ng + est(ni, nj, nd), order++, nk, ni, nj, nd, nf]);
    }
  }
  if (goal < 0) return null;
  const pts = [];
  for (let k = goal; k >= 0; k = from[k]) { const s = Math.floor(k / 8), j = s % ny, i = Math.floor(s / ny); pts.push({ x: xs[i], y: ys[j] }); }
  pts.reverse();
  return straight(pts);
}

/** The points with repeats and the points in the middle of a straight run left out. */
export function straight(points) {
  const pts = [];
  for (const p of points) {
    const q = pts[pts.length - 1];
    if (q && q.x === p.x && q.y === p.y) continue;
    const r = pts[pts.length - 2];
    if (q && r && ((r.x === q.x && q.x === p.x) || (r.y === q.y && q.y === p.y))) pts[pts.length - 1] = p; else pts.push(p);
  }
  return pts;
}

/** An orthogonal line through pts with its corners rounded to r (6, as React Flow's smooth step), as an SVG path. */
export function routeD(pts, r = 6) {
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], c = pts[i], n = pts[i + 1];
    const a = Math.min(r, Math.hypot(c.x - p.x, c.y - p.y) / 2), b = Math.min(r, Math.hypot(n.x - c.x, n.y - c.y) / 2);
    const ux = Math.sign(c.x - p.x), uy = Math.sign(c.y - p.y), vx = Math.sign(n.x - c.x), vy = Math.sign(n.y - c.y);
    d += ` L ${c.x - ux * a} ${c.y - uy * a} Q ${c.x} ${c.y} ${c.x + vx * b} ${c.y + vy * b}`;
  }
  const z = pts[pts.length - 1];
  return d + ` L ${z.x} ${z.y}`;
}

/**
 * A line's points (toFlow's route) moved onto its ends as the canvas has them (React Flow's measured handles): the
 * first and last points, and the corners next to them along their runs. null when that would not stay square.
 */
export function snapRoute(route, sx, sy, tx, ty) {
  if (!route || route.length < 2) return null;
  const p = route.map(q => ({ x: q.x, y: q.y })), n = p.length;
  if (n === 2) return Math.abs(sx - tx) < 0.5 || Math.abs(sy - ty) < 0.5 ? [{ x: sx, y: sy }, { x: tx, y: ty }] : null;
  if (p[0].x === p[1].x) p[1].x = sx; else p[1].y = sy;
  if (p[n - 1].x === p[n - 2].x) p[n - 2].x = tx; else p[n - 2].y = ty;
  p[0] = { x: sx, y: sy }; p[n - 1] = { x: tx, y: ty };
  for (let i = 1; i < n; i++) if (Math.abs(p[i].x - p[i - 1].x) > 0.01 && Math.abs(p[i].y - p[i - 1].y) > 0.01) return null;
  return p;
}

/** The middle of a line's last run across, the stretch that is its own where lines share the way there; null without one. */
export function lastAcross(pts) {
  for (let i = pts.length - 1; i > 0; i--) if (pts[i].y === pts[i - 1].y) return { x: (pts[i].x + pts[i - 1].x) / 2, y: pts[i].y };
  return null;
}

/** The point halfway along a line's points. */
export function middleOf(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
  let left = total / 2;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i], l = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
    if (l >= left && l > 0) return { x: p.x + ((q.x - p.x) * left) / l, y: p.y + ((q.y - p.y) * left) / l };
    left -= l;
  }
  return { ...pts[0] };
}

