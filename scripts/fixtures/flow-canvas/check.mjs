// The canvas as toFlow draws it, held to the layout rules (F23, F38, F217, F220):
//   - no line through a step or a closed box; a line touches its own two ends only on its first and last run (F220);
//   - every run of a line 8 px from every frame's border at least (the frame it goes into too), never along a frame's
//     head (its title and sub line) and never over its title, sub line or fold toggle (F38);
//   - no run nearer than 8 px to a closed department (F38), but at its own ends;
//   - a branch's name touches its own line (F260), and no other name but a lane's stands on another line
//     while its own has a clear place for it (F261);
//   - no words on a step, a closed box or other words, nor across a frame's border;
//   - every line and its words inside the frame of its two ends, 8 px from its border at least (and under its title),
//     and inside the Director's frame;
//   - no step or closed box inside a department's frame that does not hold it, none on another.
// For scripts/test-factory-flow-convert.mjs and android/tools/gen-factory-data.mjs.
import * as C from '../../../tools/factory-flow/src/convert.js';

const meet = (a, b) => a.x0 < b.x1 - 0.5 && a.x1 > b.x0 + 0.5 && a.y0 < b.y1 - 0.5 && a.y1 > b.y0 + 0.5;

/** The boxes of what is drawn: steps (as sized), closed departments, open frames, the Director's frame. */
export function boxesOf(flow, sizes = {}) {
  const steps = [], frames = [];
  let director = null;
  for (const n of flow.nodes) {
    if (n.type === 'dirframe') { director = { x0: n.position.x, y0: n.position.y, x1: n.position.x + n.width, y1: n.position.y + n.height }; continue; }
    if (n.type === 'frame') { frames.push({ id: n.data.managerNodeId, x0: n.position.x, y0: n.position.y, x1: n.position.x + n.width, y1: n.position.y + n.height }); continue; }
    if (n.type === 'dept') { const h = C.CLOSED_H + ((n.data.issues || []).length ? C.CLOSED_WARN_H : 0); steps.push({ id: n.id, closed: true, x0: n.position.x, y0: n.position.y, x1: n.position.x + C.CLOSED_W, y1: n.position.y + h }); continue; }
    const z = sizes[n.id] || {};
    steps.push({ id: n.id, x0: n.position.x, y0: n.position.y, x1: n.position.x + (z.width || 200), y1: n.position.y + (z.height || 56) });
  }
  return { steps, frames, director };
}

/** The words of an edge where they are drawn (nodes.jsx FactoryEdge), as a box; null without words. */
export function wordsOf(e) {
  const d = e.data;
  if (!d.label || d.role === 'note') return null;
  const w = C.wordsWidth(d.label);
  let x, y;
  if (d.labelX != null) {
    // On a lane the words move with the lane as drawn (loopPath's side).
    const drawnSide = d.laneX != null && d.route ? d.route[2].x : null;
    x = d.labelX + (drawnSide != null ? drawnSide - d.laneX : 0); y = d.labelY;
  } else if (d.wordsX != null) { x = d.wordsX; y = d.wordsY; } else return { id: e.id, missing: true, x0: 0, y0: 0, x1: 0, y1: 0 };
  return { id: e.id, x0: x - w / 2, x1: x + w / 2, y0: y - 10, y1: y + 10 };
}

/** Every problem with a drawing, as short strings. f: the factory drawn (positions as drawn), flow: toFlow's. */
export function drawingProblems(f, flow, sizes = {}) {
  const out = [];
  const { steps, frames, director } = boxesOf(flow, sizes);
  const deps = C.departments(f);
  const holds = (fid, id) => { const d = deps.get(fid); return !!d && (fid === id || d.members.has(id)); };
  const stepIds = new Set(steps.map(s => s.id));
  // Lines through steps: a line's own source only on its first run, its own target only on its last (F220).
  for (const e of flow.edges) {
    const pts = e.data.route;
    if (e.data.role === 'note') continue;
    if (!pts) { out.push('no route: ' + e.id); continue; }
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const seg = { x0: Math.min(a.x, b.x) - 0.01, x1: Math.max(a.x, b.x) + 0.01, y0: Math.min(a.y, b.y) - 0.01, y1: Math.max(a.y, b.y) + 0.01 };
      const mine = (s) => (s.id === e.source && i === 1) || (s.id === e.target && i === pts.length - 1);
      const hit = steps.find(s => !mine(s) && seg.x1 > s.x0 + 1 && seg.x0 < s.x1 - 1 && seg.y1 > s.y0 + 1 && seg.y0 < s.y1 - 1);
      if (hit) { out.push('line through a ' + (hit.closed ? 'closed box' : 'step') + ': ' + e.id + ' through ' + (hit.id === e.source ? 'its own source ' : hit.id === e.target ? 'its own target ' : '') + hit.id); break; }
    }
  }
  // No run along a closed department nearer than 8 px (F38; the router keeps 7 at least), its own ends' first and last run aside.
  for (const e of flow.edges) {
    const pts = e.data.route;
    if (e.data.role === 'note' || !pts) continue;
    for (const s of steps.filter(x => x.closed)) {
      const hit = pts.findIndex((q, i) => i && !((s.id === e.source && i === 1) || (s.id === e.target && i === pts.length - 1))
        && Math.max(q.x, pts[i - 1].x) > s.x0 - 6.5 && Math.min(q.x, pts[i - 1].x) < s.x1 + 6.5 && Math.max(q.y, pts[i - 1].y) > s.y0 - 6.5 && Math.min(q.y, pts[i - 1].y) < s.y1 + 6.5);
      if (hit > 0) out.push('a line along a closed box: ' + e.id + ' by ' + s.id);
    }
  }
  // The Director's own Finish along no line that goes elsewhere (F254).
  const dirId = director && (flow.nodes.find(n => n.type === 'dirframe')?.data.managerNodeId);
  const own = dirId && flow.edges.find(e => e.source === dirId && e.data.role === 'finish' && e.data.route);
  if (own) for (const e of flow.edges) {
    if (e === own || e.target === own.target || e.data.role === 'note' || !e.data.route) continue;
    const runs = (r) => r.slice(1).map((q, i) => ({ y: r[i].y, x0: Math.min(r[i].x, q.x), x1: Math.max(r[i].x, q.x), flat: r[i].y === q.y })).filter(x => x.flat);
    if (runs(own.data.route).some(p => runs(e.data.route).some(q => Math.abs(p.y - q.y) < 4 && Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > 8))) out.push("the Director's Finish along another line: " + e.id);
  }
  // Every run 8 px from every frame's border (the Director's too), off its head (F38).
  out.push(...frameProblems(flow));
  // Words.
  const words = flow.edges.map(wordsOf).filter(Boolean);
  for (const w of words) {
    if (w.missing) { out.push('words not placed: ' + w.id); continue; }
    const s = steps.find(x => meet(w, x));
    if (s) out.push('words on a ' + (s.closed ? 'closed box' : 'step') + ': ' + w.id + ' on ' + s.id);
    const fr = frames.find(b => meet(w, b) && !(w.x0 >= b.x0 && w.x1 <= b.x1 && w.y0 >= b.y0 + 44 && w.y1 <= b.y1));
    if (fr) out.push('words across a frame\'s border: ' + w.id + ' on ' + fr.id);
  }
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) if (!words[i].missing && !words[j].missing && meet(words[i], words[j])) out.push('words on words: ' + words[i].id + '/' + words[j].id);
  // A branch's words are on (or beside) a stretch of its line that no other branch of the same step shares, where one has
  // room for them: on a shared way they would read as another's.
  for (const e of flow.edges) {
    const w = e.data.role === 'branch' && e.data.route && wordsOf(e);
    if (!w || w.missing) continue;
    const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2, pts = e.data.route, z = pts[pts.length - 1];
    const near = (r, d) => r.some((q, i) => i && cx > Math.min(r[i - 1].x, q.x) - d && cx < Math.max(r[i - 1].x, q.x) + d && cy > Math.min(r[i - 1].y, q.y) - d && cy < Math.max(r[i - 1].y, q.y) + d);
    const last = [...pts.keys()].reverse().find(i => i > 0 && pts[i].y === pts[i - 1].y);
    if (!last || Math.abs(pts[last].x - pts[last - 1].x) < w.x1 - w.x0 + 8) continue;
    const other = flow.edges.find(o => o !== e && o.source === e.source && o.data.role === 'branch' && o.data.route && near(o.data.route, 1));
    if (other && z.y - cy > 60) out.push('a branch\'s words on the way it shares with ' + other.id + ': ' + e.id);
  }
  // A branch's name touches its own line (F260), and no other name but a lane's stands on another line
  // while its own has a clear place for it (F261).
  const crosses = (r, w, pad = 0) => r.some((q, i) => i && Math.min(q.x, r[i - 1].x) < w.x1 + pad && Math.max(q.x, r[i - 1].x) > w.x0 - pad && Math.min(q.y, r[i - 1].y) < w.y1 + pad && Math.max(q.y, r[i - 1].y) > w.y0 - pad);
  for (const e of flow.edges) {
    const w = e.data.route && e.data.laneX == null && wordsOf(e);
    if (!w || w.missing) continue;
    if (e.data.role === 'branch') { if (!crosses(e.data.route, w, 8)) out.push('a branch\'s name away from its line: ' + e.id); continue; }
    const on = flow.edges.find(o => o !== e && o.data.role !== 'note' && o.data.route && crosses(o.data.route, w));
    if (!on) continue;
    const hw = (w.x1 - w.x0) / 2 + 4, z = e.data.route;
    const fits = (x, y) => {
      const b = { x0: x - hw, x1: x + hw, y0: y - 14, y1: y + 14 };
      const away = (r) => b.x0 > r.x1 + 4 || b.x1 < r.x0 - 4 || b.y0 > r.y1 + 4 || b.y1 < r.y0 - 4;
      return steps.every(away) && frames.every(f => away(f) || (b.x0 >= f.x0 + 4 && b.x1 <= f.x1 - 4 && b.y0 >= f.y0 + 44 && b.y1 <= f.y1 - 4))
        && words.every(o => o.id === w.id || o.missing || away({ x0: o.x0 - 4, x1: o.x1 + 4, y0: o.y0 - 4, y1: o.y1 + 4 })) && !flow.edges.some(o => o !== e && o.data.role !== 'note' && o.data.route && crosses(o.data.route, b));
    };
    const room = z.some((q, i) => { if (!i) return false; const p = z[i - 1], n = Math.ceil((Math.abs(q.x - p.x) + Math.abs(q.y - p.y)) / 4); for (let k = 0; k <= n; k++) if (fits(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n)) return true; return false; });
    if (room) out.push('a name on another line: ' + e.id + ' on ' + on.id);
  }
  // Inside the frame of both ends (8 px), and inside the Director's.
  const SIDE = C.SIDE_IN;
  const inside = (b, x0, y0, x1, y1) => x0 >= b.x0 + SIDE - 0.5 && x1 <= b.x1 - SIDE + 0.5 && y0 >= b.y0 + 44 + SIDE - 0.5 && y1 <= b.y1 - SIDE + 0.5;
  for (const e of flow.edges) {
    if (e.data.role === 'note' || !e.data.route) continue;
    const home = frames.filter(b => holds(b.id, e.source) && holds(b.id, e.target)).sort((a, b) => (a.x1 - a.x0) * (a.y1 - a.y0) - (b.x1 - b.x0) * (b.y1 - b.y0))[0];
    const w = wordsOf(e);
    for (const b of [home, director].filter(Boolean)) {
      const pts = e.data.route;
      // Its own ends stand inside; the runs between them are held 8 px in.
      const bad = pts.slice(1, -1).find(p => !inside(b, p.x, p.y, p.x, p.y));
      if (bad) { out.push('line on or past a frame\'s border: ' + e.id + ' at ' + Math.round(bad.x) + ',' + Math.round(bad.y) + ' in ' + (b === director ? 'the Director\'s frame' : b.id)); break; }
      if (w && !w.missing && b === director && !inside(b, w.x0, w.y0, w.x1, w.y1)) out.push('words past the Director\'s frame: ' + e.id);
    }
  }
  // Steps and closed boxes: on each other, or inside a frame not theirs.
  for (let i = 0; i < steps.length; i++) for (let j = i + 1; j < steps.length; j++) if (meet(steps[i], steps[j])) out.push('steps on each other: ' + steps[i].id + '/' + steps[j].id);
  for (const s of steps) for (const b of frames) if (meet(s, b) && !holds(b.id, s.id) && !(s.closed && holds(s.id, b.id))) out.push('a step inside a frame not its own: ' + s.id + ' in ' + b.id);
  for (let i = 0; i < frames.length; i++) for (let j = i + 1; j < frames.length; j++) {
    const a = frames[i], b = frames[j];
    if (meet(a, b) && !holds(a.id, b.id) && !holds(b.id, a.id)) out.push('frames on each other: ' + a.id + '/' + b.id);
  }
  if (director) for (const s of steps) if (!inside({ ...director, y0: director.y0 - 44 }, s.x0, s.y0, s.x1, s.y1) && stepIds.has(s.id)) {
    const n = f.nodes.find(x => x.id === s.id);
    if (n && n.type !== 'start') out.push('a step outside the Director\'s frame: ' + s.id);
  }
  return out;
}

/** The heads of the open frames and the Director's: [{ id, box, rects: headRects }]. */
export function headsOf(flow) {
  return flow.nodes.filter(n => n.type === 'frame' || n.type === 'dirframe').map(n => {
    const box = { x0: n.position.x, y0: n.position.y, x1: n.position.x + n.width, y1: n.position.y + n.height };
    return { id: n.type === 'dirframe' ? 'the Director\'s frame' : n.data.managerNodeId, box, rects: C.headRects({ x: box.x0, y: box.y0, w: n.width }, n.type === 'dirframe' ? n.data.title + ' (Director)' : n.data.dept, n.data.sub, n.type === 'dirframe', n.data.headW) };
  });
}

/**
 * Runs too near a frame (F38): a run along a frame's border nearer than 8 px (inside or out; crossing it is fine),
 * a run along a frame's head (between its top and 8 under its head), or a run over its title, sub line or fold
 * toggle (4 px round them).
 */
export function frameProblems(flow) {
  const out = [], M = C.SIDE_IN - 0.5;
  const heads = headsOf(flow);
  for (const e of flow.edges) {
    const pts = e.data.route;
    if (e.data.role === 'note' || !pts) continue;
    let bad = '';
    for (let i = 1; i < pts.length && !bad; i++) {
      const a = pts[i - 1], b = pts[i];
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      for (const { id, box: f, rects } of heads) {
        if (a.y === b.y) {
          if (x1 > f.x0 - M && x0 < f.x1 + M && (Math.abs(a.y - f.y0) < M || Math.abs(a.y - f.y1) < M)) { bad = 'along the border of ' + id; break; }
          if (x1 > f.x0 && x0 < f.x1 && a.y > f.y0 && a.y < f.y0 + 44 + M) { bad = 'along the head of ' + id; break; }
        } else if (a.x === b.x) {
          if (y1 > f.y0 - M && y0 < f.y1 + M && (Math.abs(a.x - f.x0) < M || Math.abs(a.x - f.x1) < M)) { bad = 'along the border of ' + id; break; }
        }
        if (rects.some(r => x1 > r.x0 - 4 && x0 < r.x1 + 4 && y1 > r.y0 - 4 && y0 < r.y1 + 4)) { bad = 'over the title or toggle of ' + id; break; }
      }
      if (bad) bad += ' at ' + Math.round(a.x) + ',' + Math.round(a.y) + '-' + Math.round(b.x) + ',' + Math.round(b.y);
    }
    if (bad) out.push('a line ' + bad + ': ' + e.id);
  }
  return out;
}

/** The node sizes the Android canvas draws (FactoryGraphModel GraphSize.of), and the web's look-alikes. */
export const ANDROID_BOX = (n) => (n.type === 'manager' && !n.employeeId ? [200, 56] : n.type === 'manager' ? [200, 52] : n.type === 'employee' || n.type === 'ask' || n.type === 'end' ? [184, 44] : [160, 32]);
export const sizesFor = (f, box = ANDROID_BOX) => Object.fromEntries(f.nodes.map(n => [n.id, { width: box(n)[0], height: box(n)[1] }]));
