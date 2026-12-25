// A factory definition <-> what React Flow draws. The factory stays the
// source of truth; nodes and edges are derived from it on every render.
import { outputsOf, branchesOf, rosterOfNode, shownName, shownLabel, branchTree, MANAGER_ID } from '../../../src/factory-model.js';
import { whyNot } from './saver.js';
import { smoothPoints, smoothLabel, loopPoints, runOk, routeOk, orthoRoute, middleOf, lastAcross, KEEP } from './route.js';

export const AGENTS = new Set(['manager', 'employee']);

/** Start, End and the Director's own node are always there; a manager's node is an ordinary one. */
export const isFixed = (n) => !!n && (n.type === 'start' || n.type === 'end' || (n.type === 'manager' && !n.employeeId));
/** A manager's own node (not the Director's). */
export const isManagerNode = (n) => !!n && n.type === 'manager' && !!n.employeeId;
/** A connection that starts one of a manager node's branches. */
export const isBranchEdge = (f, e) => e.kind !== 'note' && branchesOf(f.nodes.find(n => n.id === e.source)).some(b => b.id === e.sourceHandle);

export function handleLabel(node, h) {
  if (h === 'finish') return 'Finish';
  if (node.type === 'manager') {
    const b = branchesOf(node).find(x => x.id === h);
    if (b) return b.name || 'Branch';
  }
  if (h === 'out') return '';
  if (node.type === 'decision') {
    if (h === 'yes') return 'Yes';
    if (h === 'no') return 'No';
    if (h === 'none') return 'None';
    return node.decision.options.find(o => o.id === h)?.label || '?';
  }
  if (node.type === 'ask') return node.ask.replies.find(r => r.id === h)?.label || '?';
  if (node.type === 'wait') return h === 'done' ? 'Done' : h === 'timeout' ? 'Timed out' : '';
  return h;
}

/** Issues grouped by node and edge id. */
export function issuesBy(validation) {
  const nodes = new Map(), edges = new Map(), employees = new Map();
  const add = (map, id, it) => { if (!id) return; if (!map.has(id)) map.set(id, []); map.get(id).push(it); };
  for (const [list, level] of [[validation.errors, 'error'], [validation.warnings, 'warning']]) {
    for (const it of list) {
      const x = { ...it, level };
      add(nodes, it.nodeId, x);
      for (const id of it.nodeIds || []) add(nodes, id, x);
      add(edges, it.edgeId, x);
      add(employees, it.employeeId, x);
    }
  }
  return { nodes, edges, employees };
}

// ─── Departments ───
//
// Every manager's department is drawn as a frame: its own node and every step
// of its branches, with the frames of the managers inside it nested in it.
// Who is in which department is the server's branchTree (F171); a manager
// not wired in yet is walked on its own, so a department has its frame from
// the moment someone is made a manager, also while it is still being drawn.
// The Director has none: its department is the whole factory.

/**
 * @returns Map managerNodeId -> { id, members: Set<nodeId> (its own node, its
 *   steps, the managers inside it and theirs), inner: [managerNodeId] (the
 *   managers directly inside), parent: managerNodeId|'' , depth }
 */
export function departments(f) {
  // The server's walk is the truth for who is in which department (F171):
  // each manager's branches as branchTree finds them (a manager without
  // branches has the one branch "out", and a manager met in a branch takes
  // only its Finish onward there). Managers not wired in yet are walked as
  // roots of their own (loose), so their frame is drawn while they are built.
  const tree = branchTree(f, { loose: true });
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const deps = new Map();
  for (const M of f.nodes.filter(isManagerNode)) {
    const m = tree.managers.get(M.id);
    const own = new Set(), inner = [];
    for (const b of (m ? m.branches : [])) for (const id of b.nodes) {
      own.add(id);
      if (isManagerNode(nodes.get(id)) && tree.managers.get(id)?.parent === M.id) inner.push(id);
    }
    deps.set(M.id, { id: M.id, own, inner, parent: '', depth: 0, members: new Set([M.id, ...own]) });
  }
  for (const d of deps.values()) { const p = tree.managers.get(d.id)?.parent; if (p && deps.has(p)) d.parent = p; }
  const depthOf = (d, guard = 0) => (d.parent && guard < 20 ? 1 + depthOf(deps.get(d.parent), guard + 1) : 0);
  for (const d of deps.values()) d.depth = depthOf(d);
  // Everything in an inner department is in the outer one too (deepest first).
  for (const d of [...deps.values()].sort((a, b) => b.depth - a.depth)) {
    const p = d.parent && deps.get(d.parent);
    if (p) for (const id of d.members) p.members.add(id);
  }
  return deps;
}

/** The innermost department a node is drawn in ('' when none). */
export function homeOf(deps, id) {
  let best = null;
  for (const d of deps.values()) if (d.members.has(id) && (!best || d.depth > best.depth)) best = d;
  return best ? best.id : '';
}

// Sizes as drawn (docs/build/redesign-7a.md 3.3.3): a frame's padding and
// its two title lines, a return's lane, and a node's size until it is measured.
const FRAME_PAD = 16, FRAME_HEAD = 44, LANE = 24, NODE_W = 200, NODE_H = 56;
// A closed department: the frame alone, its title line, its branches as chips and its Finish.
export const CLOSED_W = 400, CLOSED_H = 96, CLOSED_WARN_H = 22;
/** How far outside a node's edge React Flow puts a handle's point (px): its 8 px handle and 1.5 px border, centred on the edge. */
export const HANDLE_OFF = 3;

/** A frame's title: the department's name and its manager ("Mobile · Mobile lead"), once when they are the same word. */
export function frameTitle(person) {
  if (!person) return 'Department';
  const who = shownName(person) || '';
  const dept = (person.department || '').trim() || who || 'Department';
  return !who || dept.toLowerCase() === who.toLowerCase() ? dept : dept + ' · ' + who;
}

/** The department's name alone ("Web shell"), as the frame's title line. */
export function deptName(person) {
  return (person && ((person.department || '').trim() || shownName(person))) || 'Department';
}

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

/** The frame's line under its title: "Web lead, 3 branches, 5 people". */
export function frameSub(f, dep, person, node) {
  const people = new Set();
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  for (const id of dep.members) {
    const n = nodes.get(id);
    const who = rosterOfNode(n);
    if (who) people.add(who);
    if (n && n.type === 'decision' && n.decision && n.decision.answeredBy) people.add(n.decision.answeredBy);
  }
  const b = branchesOf(node).length;
  return [person ? shownName(person) : 'Nobody assigned', b ? plural(b, 'branch', 'branches') : '', plural(people.size, 'person', 'people')].filter(Boolean).join(', ');
}

/**
 * Where a manager's Finish may go (3.3.6). The Director's: End. A manager's:
 * its parent's node, and, when the server can run it (capability
 * 'factory-finish-onward', `onward`), any step of its parent's same branch
 * that is not its own department's. A manager the walk does not place yet
 * (not wired in) keeps today's rule: any manager's node.
 */
export function finishTargets(f, nodeId, { onward = false } = {}) {
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const node = nodes.get(nodeId);
  const out = new Set();
  if (!node || node.type !== 'manager') return out;
  if (!node.employeeId) { for (const n of f.nodes) if (n.type === 'end') out.add(n.id); return out; }
  const tree = branchTree(f);
  const m = tree.managers.get(nodeId);
  if (!m || !m.parent) { for (const n of f.nodes) if (n.type === 'manager' && n.id !== nodeId) out.add(n.id); return out; }
  out.add(m.parent);
  if (!onward) return out;
  const own = departments(f).get(nodeId);
  for (const [id, at] of tree.nodeBranch) {
    if (id === nodeId || at.home !== m.parent || at.id !== m.parentBranch) continue;
    if (own && own.members.has(id)) continue;
    const n = nodes.get(id);
    if (!n || n.type === 'start' || n.type === 'end') continue;
    out.add(id);
  }
  return out;
}

/** Built-in output words are written small on the line ("no, max 2"); the person's own words keep their case. */
const LOWER = new Set(['Yes', 'No', 'None', 'Done', 'Timed out']);

/**
 * What an edge is, for its colour and the words on its line (3.3.3):
 *   note    dashed --warn, its note label
 *   finish  --ok, "Finish"
 *   branch  a manager's branch going out, its name
 *   return  back to the manager whose branch it is in, --accent, "<Branch> back"
 *   flow    --line-2, the output's words and its round limit ("no, max 2")
 */
export function edgeRole(f, tree, e, nodes = new Map(f.nodes.map(n => [n.id, n]))) {
  const s = nodes.get(e.source), t = nodes.get(e.target);
  if (e.kind === 'note') return { role: 'note', label: e.noteLabel || 'note' };
  const bits = [];
  if (e.requireNote) bits.push((e.noteLabel || 'note') + ' required');
  else if (e.noteLabel) bits.push(e.noteLabel);
  if (e.sourceHandle === 'finish') return { role: 'finish', label: ['Finish', ...bits].join(', ') };
  const br = branchesOf(s).find(b => b.id === e.sourceHandle);
  if (br) return { role: 'branch', label: [br.name || 'Branch', ...bits].join(', '), branch: { home: s.id, id: br.id, name: br.name || br.id } };
  const raw = s ? handleLabel(s, e.sourceHandle) : '';
  const hl = LOWER.has(raw) ? raw.toLowerCase() : raw;
  const at = tree.nodeBranch.get(e.source);
  if (t && t.type === 'manager' && at && at.home === t.id) {
    const b = branchesOf(t).find(x => x.id === at.id);
    const name = (b && (b.name || b.id)) || '';
    const who = t.employeeId ? (shownName(f.roster.find(r => r.id === t.employeeId)) || shownLabel(t) || 'its manager') : 'the Director';
    const words = hl ? hl + ': back to ' + who : name ? name + ' back' : '';
    return { role: 'return', label: [words, ...(e.maxRounds ? ['max ' + e.maxRounds] : []), ...bits].filter(Boolean).join(', '), branch: { home: t.id, id: at.id, name } };
  }
  return { role: 'flow', label: [hl, ...(e.maxRounds ? ['max ' + e.maxRounds] : []), ...bits].filter(Boolean).join(', ') };
}

/** How far the Director's own Finish leaves it and comes in over the Result (the others: 16). */
const FINISH_OFF = 28;
/** The last few drawings' lines (editor, live view and a panel's canvas can take turns). */
const routed = [];
/**
 * The factory as React Flow draws it.
 *   closed      Set of manager node ids whose department is drawn closed (3.3.3)
 *   draft       while a step is dragged: the last drawing's `routes`, so no line is searched for on the way
 *   finishDrag  while a Finish is dragged: { source, targets: Set } (valid targets lit, the rest dim)
 *   frames      false: no department frames at all (a factory without managers never has any)
 */
export function toFlow(f, { validation, selection, run, readOnly, sizes = {}, closed = null, finishDrag = null, onToggle = null, draft = null }) {
  const by = issuesBy(validation);
  const roster = new Map(f.roster.map(r => [r.id, r]));
  const byId = new Map(f.nodes.map(n => [n.id, n]));
  const tree = branchTree(f);
  const deps = departments(f);
  const isClosed = (id) => !!(closed && closed.has(id) && deps.has(id));
  const tokensAt = new Map();
  for (const t of run?.tokens || []) {
    if (!tokensAt.has(t.nodeId)) tokensAt.set(t.nodeId, []);
    tokensAt.get(t.nodeId).push(t);
  }

  // A node inside a closed department is drawn as that department (the
  // outermost closed one): rep(id) is the manager node standing for it.
  const rep = (id) => {
    let best = null;
    for (const d of deps.values()) if (isClosed(d.id) && d.members.has(id) && (!best || d.depth < best.depth)) best = d;
    return best ? best.id : id;
  };
  const repOf = new Map(f.nodes.map(n => [n.id, rep(n.id)]));
  const hidden = (id) => repOf.get(id) !== id;   // inside a closed department (not its own manager)
  const shownClosed = (id) => isClosed(id) && repOf.get(id) === id;

  // The edges as drawn: ends moved onto a closed department, the ones inside it gone.
  const nodeRoles = new Map();
  const visible = [];
  for (const e of f.edges) {
    const s = repOf.get(e.source), t = repOf.get(e.target);
    if (!s || !t) continue;
    const note = e.kind === 'note';
    if (s === t && (e.source !== e.target) && (hidden(e.source) || hidden(e.target) || shownClosed(s))) continue;
    // Only notes and a department's own Finish leave a closed department.
    if (s !== e.source && !note) continue;
    if (shownClosed(s) && s === e.source && !note && e.sourceHandle !== 'finish') continue;
    const r = edgeRole(f, tree, e, byId);
    nodeRoles.set(e.id, r);
    visible.push({ e, s, t });
  }

  // ─── Where everything is drawn (3.3.3, F23, F38, F217, F220) ───
  // A closed department is a step for every line and every word: its small box stands at its manager's place
  // (16 left of it and 60 over it, where its frame's corner would be), lines come in at its top and its Finish
  // leaves its right side.
  const posOf = new Map(f.nodes.map(n => [n.id, n.position]));
  const sizeOf = (id) => ({ w: sizes[id]?.width || NODE_W, h: sizes[id]?.height || NODE_H });
  const closedH = (id) => CLOSED_H + ((by.nodes.get(id) || []).length ? CLOSED_WARN_H : 0);
  const at = (id) => {
    const p = posOf.get(id);
    if (!p) return null;
    return shownClosed(id) ? { x: p.x - FRAME_PAD, y: p.y - FRAME_PAD - FRAME_HEAD } : p;
  };
  const zOf = (id) => (shownClosed(id) ? { w: CLOSED_W, h: closedH(id) } : sizeOf(id));
  const rectOf = (id) => { const p = at(id), z = zOf(id); return { id, x0: p.x, y0: p.y, x1: p.x + z.w, y1: p.y + z.h }; };
  const chain = (id) => { const out = []; for (let h = homeOf(deps, id); h && !out.includes(h); h = deps.get(h)?.parent) out.push(h); return out; };
  const commonHome = (a, b) => { const cb = new Set(chain(b)); return chain(a).find(h => cb.has(h)) || ''; };
  // The handles as the canvas draws them (nodes.jsx): the bottom outputs at (i + 1) / (n + 1) of the width, the
  // Finish at the middle of the right side, the input at the top's middle.
  const outX = (id, handle) => {
    const p = at(id), z = zOf(id), n = byId.get(id);
    const outs = (n && !shownClosed(id) ? outputsOf(n) : []).filter(h => h !== 'finish');
    const i = outs.indexOf(handle);
    return p.x + z.w * (i >= 0 ? (i + 1) / (outs.length + 1) : 0.5);
  };
  // React Flow puts a handle's point HANDLE_OFF outside the node's edge (an 8 px handle with its border, centred on it).
  const outPt = (id, handle) => { const p = at(id), z = zOf(id); return handle === 'finish' ? { x: p.x + z.w + HANDLE_OFF, y: p.y + z.h / 2, side: 'right' } : { x: outX(id, handle), y: p.y + z.h + HANDLE_OFF, side: 'bottom' }; };
  const inPt = (id) => { const p = at(id), z = zOf(id); return { x: p.x + z.w / 2, y: p.y - HANDLE_OFF, side: 'top' }; };
  const drawn = visible.filter(({ e, s, t }) => e.kind !== 'note' && at(s) && at(t));
  const ends = new Map(drawn.map(v => [v.e.id, v]));
  const holdsId = (fid, id) => { const d = deps.get(fid); return !!d && (fid === id || d.members.has(id)); };
  // Every step and every closed box as it stands.
  const stepRects = f.nodes.filter(n => !hidden(n.id) && at(n.id)).map(n => rectOf(n.id));

  // Loops (connections back up the flow) run in lanes past the right edge, so they never cut through the steps in
  // between: past the right edge of their own department when both ends are in one (a return stays inside its
  // frame), else past the right edge of the whole flow.
  const backs = drawn.filter(({ e, s, t }) => e.kind === 'flow' && e.sourceHandle !== 'finish' && at(t).y < at(s).y - 20)
    .sort((a, b) => at(a.s).y - at(b.s).y);
  const lanesIn = new Map();   // department id ('' = the whole flow) -> its back edges
  for (const x of backs) {
    const home = commonHome(x.s, x.t);
    if (!lanesIn.has(home)) lanesIn.set(home, []);
    lanesIn.get(home).push(x.e);
  }
  // A loop's line (loopPath): down LOOP_DROP under its source, along to its lane, up, and in LOOP_DROP over its target.
  const loopEnds = (e) => {
    const v = ends.get(e.id);
    if (!v) return null;
    const a = outPt(v.s, e.sourceHandle), b = inPt(v.t);
    return { sx: a.x, sy: a.y, tx: b.x, ty: b.y, down: a.y + LOOP_DROP, up: b.y - LOOP_DROP };
  };
  // Its runs to and from the lane go round what lies between (F23): the run under its source drops below every step
  // or frame between it and the lane, the run over its target rises above them; never through one on the way down
  // or up. obs: [{ x0, y0, x1, y1 }].
  const laneRuns = new Map();
  // Each run is held to the lines' rules (route.js runOk, 8 kept from steps): through nothing in obs, 8 from the
  // border and off the head of every frame in frs (the frames that hold one of its ends). The nearest height that
  // is allowed, from 16 under its source (and over its target) on, past each thing in its way.
  const runAround = (e, x, obs, frs = []) => {
    const g = loopEnds(e), v = ends.get(e.id);
    if (!g) return null;
    const L = { steps: obs.map(o => ({ id: '', ...o })), frames: frs, src: v.s, tgt: v.t };
    const okDown = (y) => runOk({ x: g.sx, y: g.sy }, { x: g.sx, y }, L, true, false, SIDE_IN, false) && runOk({ x: g.sx, y }, { x, y }, L, false, false, SIDE_IN, false);
    const okUp = (y) => runOk({ x, y }, { x: g.tx, y }, L, false, false, SIDE_IN, false) && runOk({ x: g.tx, y }, { x: g.tx, y: g.ty }, L, false, true, SIDE_IN, false);
    const below = [g.down], above = [g.up];
    for (const o of obs) { below.push(o.y1 + LOOP_DROP); above.push(o.y0 - LOOP_DROP); }
    for (const fr of frs) {
      below.push(fr.y0 + 12, fr.y1 + 12); above.push(fr.y0 - 12, fr.y1 - 12);
      for (const r of fr.heads) { below.push(r.y1 + 8); above.push(r.y0 - 8); }
    }
    const down = [...new Set(below)].filter(y => y >= g.down).sort((p, q) => p - q).find(okDown) ?? g.down;
    const up = [...new Set(above)].filter(y => y <= g.up).sort((p, q) => q - p).find(okUp) ?? g.up;
    const r = { down, up, sx: g.sx, tx: g.tx };
    laneRuns.set(e.id, r);
    return r;
  };
  // The frames that hold one end of a line but not the other, with their heads, for runOk.
  const headWords = new Map();   // a frame's title and sub line, by its manager's id
  const wordsOfHead = (id) => {
    if (!headWords.has(id)) { const person = roster.get(byId.get(id)?.employeeId); headWords.set(id, [deptName(person), frameSub(f, deps.get(id), person, byId.get(id))]); }
    return headWords.get(id);
  };
  const oneEnd = (v) => {
    const out = [];
    for (const [id, b] of boxes) {
      if (b.closed || holdsId(id, v.s) === holdsId(id, v.t)) continue;
      const [title, sub] = wordsOfHead(id);
      out.push({ id, x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h, heads: headRects(b, title, sub), holds: (n) => holdsId(id, n) });
    }
    return out;
  };
  // What a loop of a department must go round: its steps, the closed boxes and the frames inside it, but its own two
  // ends and the frames that hold them.
  const obstaclesIn = (members, v) => {
    const out = [];
    for (const id of members) {
      if (id === v.s || id === v.t || hidden(id) || !posOf.get(id)) continue;
      const b = boxes.get(id);
      if (b) { if (!holdsId(id, v.s) && !holdsId(id, v.t)) out.push({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }); continue; }
      out.push(rectOf(id));
    }
    return out;
  };
  // Frames, innermost first: each is the box round its members, the frames inside it, and its own lanes, every
  // lane (its upright, the runs to and from it) at least SIDE_IN inside, a frame's padding in practice (F23, F38).
  // A closed one is its small box.
  const boxes = new Map();
  const lane = new Map(), laneIdx = new Map();
  const frameAround = (d) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of [d.id, ...d.own]) {
      if (!posOf.get(id) || hidden(id)) continue;
      const inner = boxes.get(id);
      const r = inner && id !== d.id ? { x0: inner.x, y0: inner.y, x1: inner.x + inner.w, y1: inner.y + inner.h } : rectOf(id);
      x0 = Math.min(x0, r.x0); y0 = Math.min(y0, r.y0); x1 = Math.max(x1, r.x1); y1 = Math.max(y1, r.y1);
    }
    return x0 === Infinity ? null : { x0, y0, x1, y1 };
  };
  for (const d of [...deps.values()].sort((a, b) => b.depth - a.depth)) {
    if (hidden(d.id) || !posOf.get(d.id)) continue;
    if (shownClosed(d.id)) { const p = at(d.id); boxes.set(d.id, { x: p.x, y: p.y, w: CLOSED_W, h: closedH(d.id), closed: true }); continue; }
    const r = frameAround(d);
    if (!r) continue;
    const box = { x: r.x0 - FRAME_PAD, y: r.y0 - FRAME_PAD - FRAME_HEAD };
    // Its lanes: the first 24 past its members, one every LANE; a lane never nearer its ends than the line can turn.
    const list = lanesIn.get(d.id) || [];
    let right = r.x1 + FRAME_PAD, bottom = r.y1 + FRAME_PAD;
    list.forEach((e, i) => {
      const g = loopEnds(e);
      const x = Math.max(r.x1 + 24 + i * LANE, g ? Math.max(g.sx, g.tx) + 32 : -Infinity);
      lane.set(e.id, x); laneIdx.set(e.id, i);
      right = Math.max(right, x + LANE + FRAME_PAD);
      const run = runAround(e, x, obstaclesIn(d.members, ends.get(e.id)), oneEnd(ends.get(e.id)));
      if (run) bottom = Math.max(bottom, run.down + FRAME_PAD);
      // Its whole line inside, 8 from the border and under the head (so a frame is as tall now as it will be, and
      // the lines outside it are drawn round the frame as it stands).
      if (g && run) for (const p of loopPoints(g.sx, g.sy, g.tx, g.ty, x, run.down, run.up)) { box.y = Math.min(box.y, p.y - SIDE_IN - FRAME_HEAD); box.x = Math.min(box.x, p.x - SIDE_IN); right = Math.max(right, p.x + SIDE_IN); bottom = Math.max(bottom, p.y + SIDE_IN); }
    });
    boxes.set(d.id, { ...box, w: right - box.x, h: bottom - box.y, home: d.id });
  }
  let right = -Infinity;
  for (const r of stepRects) right = Math.max(right, r.x1);
  for (const b of boxes.values()) right = Math.max(right, b.x + b.w);
  if (right === -Infinity) right = 0;
  for (const [home, list] of lanesIn) {
    if (home && boxes.has(home) && !boxes.get(home).closed) continue;
    list.forEach((e, i) => {
      const g = loopEnds(e), x = Math.max(right + 32 + i * LANE, g ? Math.max(g.sx, g.tx) + 32 : -Infinity);
      lane.set(e.id, x); laneIdx.set(e.id, i);
      const v = ends.get(e.id), top = [];
      for (const r of stepRects) if (r.id !== v.s && r.id !== v.t && !boxes.has(r.id)) top.push(r);
      for (const [id, b] of boxes) if (!holdsId(id, v.s) && !holdsId(id, v.t)) top.push({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h });
      runAround(e, x, top, oneEnd(v));
    });
  }

  // A department's frame holds its own lines too (both ends inside it), 8 px inside and under its head: grown for
  // them, and every frame round it grown with it.
  const route = new Map(), smoothIds = new Set(), found = new Map();
  // The Director's own Finish runs over the others that come into the Director, not along them (F254).
  const offOf = (e, s) => (e.sourceHandle === 'finish' && s === tree.director ? FINISH_OFF : 16);
  const grow = () => {
    for (const d of [...deps.values()].sort((p, q) => q.depth - p.depth)) {
      const b = boxes.get(d.id);
      if (!b || b.closed) continue;
      let x0 = b.x, y0 = b.y, x1 = b.x + b.w, y1 = b.y + b.h;
      for (const { e, s, t } of drawn) {
        if (commonHome(s, t) !== d.id || !route.has(e.id)) continue;
        for (const p of route.get(e.id)) { x0 = Math.min(x0, p.x - SIDE_IN); x1 = Math.max(x1, p.x + SIDE_IN); y0 = Math.min(y0, p.y - SIDE_IN - FRAME_HEAD); y1 = Math.max(y1, p.y + SIDE_IN); }
      }
      for (const id of d.own) { const c = boxes.get(id); if (c && id !== d.id) { x0 = Math.min(x0, c.x - FRAME_PAD); y0 = Math.min(y0, c.y - FRAME_PAD - FRAME_HEAD); x1 = Math.max(x1, c.x + c.w + FRAME_PAD); y1 = Math.max(y1, c.y + c.h + FRAME_PAD); } }
      Object.assign(b, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
    }
  };
  // The loops first, in their lanes, and the frames grown round them.
  for (const { e, s, t } of drawn) {
    if (!lane.has(e.id)) continue;
    const a = outPt(s, e.sourceHandle), b = inPt(t), run = laneRuns.get(e.id);
    route.set(e.id, loopPoints(a.x, a.y, b.x, b.y, lane.get(e.id), run ? run.down : null, run ? run.up : null));
  }
  grow();
  // The heads of the frames as they stand now: a frame's title and sub line end before the line into its manager
  // comes down (headW, the most they take; F38), and its fold toggle.
  const heads = new Map();
  const headOf = (id, b, title, sub, director) => {
    const entry = byId.get(id) && at(id) ? inPt(id).x : Infinity;
    const room = entry - (b.x + 16) - 12;
    const w = headWidth(b.w, title, sub, director, entry > b.x + 16 && room >= 60 ? room : Infinity);
    heads.set(id, { w, rects: headRects(b, title, sub, director, w) });
  };
  for (const d of deps.values()) {
    const b = boxes.get(d.id);
    if (!b || b.closed) continue;
    const [title, sub] = wordsOfHead(d.id);
    headOf(d.id, b, title, sub, false);
  }
  // The Director's frame as it will stand round every step, closed box and loop (its words may widen it later).
  const dirBox = () => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of stepRects) { x0 = Math.min(x0, r.x0); y0 = Math.min(y0, r.y0); x1 = Math.max(x1, r.x1); y1 = Math.max(y1, r.y1); }
    for (const b of boxes.values()) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    if (x0 === Infinity) return null;
    for (const pts of route.values()) for (const p of pts) { x0 = Math.min(x0, p.x - SIDE_IN + FRAME_PAD); x1 = Math.max(x1, p.x + SIDE_IN - FRAME_PAD); y0 = Math.min(y0, p.y - SIDE_IN + FRAME_PAD); y1 = Math.max(y1, p.y + SIDE_IN - FRAME_PAD); }
    return { x0, y0, x1, y1 };
  };
  const dirHas = !!(tree.uses && tree.director);
  const dirTitle = /\(Director\)\s*$/.test(String(f.name || '')) ? f.name : (f.name || 'Untitled factory') + ' (Director)';
  const dirSub = "The Director's department, the whole factory";
  {
    const r = dirHas ? dirBox() : null;
    if (r) headOf(tree.director, { x: r.x0 - FRAME_PAD, y: r.y0 - FRAME_PAD - FRAME_HEAD, w: r.x1 - r.x0 + FRAME_PAD * 2 }, dirTitle, dirSub, true);
  }
  // Every other line (F220, F38): React Flow's smooth step (route.js smoothPoints) when every run of it is allowed
  // (route.js runOk: through no step but its own ends on its first and last runs, 8 from every frame's border, off
  // every frame's head, out of every frame that holds neither end, inside every frame that holds both); else the
  // shortest line with the fewest turns that is (route.js orthoRoute); else one that may leave the frame of its ends,
  // which then grows round it.
  {
    const frameList = () => {
      const out = [];
      for (const [id, b] of boxes) if (!b.closed) out.push({ id, x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h, heads: heads.get(id)?.rects || [], holds: (n) => holdsId(id, n) });
      const r = dirHas ? dirBox() : null;
      if (r) out.push({ id: tree.director, x0: r.x0 - FRAME_PAD, y0: r.y0 - FRAME_PAD - FRAME_HEAD, x1: r.x1 + FRAME_PAD, y1: r.y1 + FRAME_PAD, heads: heads.get(tree.director)?.rects || [], holds: () => true });
      return out;
    };
    const frames = frameList();
    // The last drawing's lines when nothing they depend on has moved (a selection, a run's news): found once.
    const pt = (p) => p.x + ',' + p.y, num = (r) => r.x0 + ',' + r.y0 + ',' + r.x1 + ',' + r.y1;
    const sig = draft ? '' : stepRects.map(r => r.id + ':' + num(r)).join(';') + '|' + frames.map(x => x.id + ':' + num(x) + x.heads.map(num).join('/')).join(';') + '|'
      + drawn.filter(({ e }) => !lane.has(e.id)).map(({ e, s, t }) => e.id + ':' + s + '>' + t + ':' + pt(outPt(s, e.sourceHandle)) + ':' + pt(inPt(t))).join(';');
    const last = sig && routed.find(r => r.sig === sig);
    for (const { e, s, t } of drawn) {
      if (lane.has(e.id)) continue;
      const a = outPt(s, e.sourceHandle), b = inPt(t);
      const L = { steps: stepRects, frames, src: s, tgt: t };
      const off = offOf(e, s), smooth = smoothPoints(a, a.side, b, 'top', off);
      let pts;
      if (last) pts = last.route.get(e.id) || smooth;
      else if (draft) {
        // While a step is dragged: a line whose ends have not moved stays as it was, the others are drawn plainly;
        // every line is found again when the step is let go, so a drag costs no search on any frame of it.
        const kept = draft.get(e.id), z = kept && kept[kept.length - 1];
        pts = kept && kept[0].x === a.x && kept[0].y === a.y && z.x === b.x && z.y === b.y ? kept : smooth;
      } else pts = routeOk(smooth, L, KEEP) ? smooth : orthoRoute(a, b, L) || orthoRoute(a, b, L, false) || smooth;
      if (pts === smooth) smoothIds.add(e.id); else found.set(e.id, pts);
      route.set(e.id, pts);
    }
    if (sig && !last) { routed.unshift({ sig, route: found }); routed.length = Math.min(routed.length, 4); }
  }
  grow();
  // A lane's words stay inside its own department's frame (F23): the frame it runs in.
  const laneFrame = new Map();
  for (const [home, list] of lanesIn) { const b = boxes.get(home); if (b && !b.closed) for (const e of list) laneFrame.set(e.id, b); }
  // In the editor an error's card stands right of its step (nodes.jsx IssueMark, .ff-icard: 8 from it, 148 wide, 16 a
  // line of about 17 letters), over the lines: words keep clear of it as of a step.
  const cards = run ? [] : stepRects.filter(r => !shownClosed(r.id)).flatMap(r => {
    const err = (by.nodes.get(r.id) || []).find(i => i.level === 'error');
    return err ? [{ x0: r.x1 + 8, y0: r.y0, x1: r.x1 + 156, y1: r.y0 + 14 + 16 * Math.ceil(String(err.message).length / 17) }] : [];
  });
  const labelAt = placeSideWords({ f, visible: drawn, nodeRoles, lane, laneIdx, at, zOf, boxes, laneFrame, laneRuns, stepRects: [...stepRects, ...cards] });

  // The words of every other line, on the line as it is drawn: where React Flow puts them (the middle of its route),
  // or the nearest free place along the same line, never on a step, a closed box, other words, or across a frame's
  // border (F23). A branch's words where its line comes into a department's frame: just over the frame's top edge.
  // When the line has no free place, beside it.
  const entryWords = new Map();
  const runs = [...route].flatMap(([id, p]) => p.slice(1).map((q, i) => ({ id, x0: Math.min(q.x, p[i].x), x1: Math.max(q.x, p[i].x), y0: Math.min(q.y, p[i].y), y1: Math.max(q.y, p[i].y) })));
  const clearOf = (id, o) => !runs.some(q => q.id !== id && q.x0 < o.x1 && q.x1 > o.x0 && q.y0 < o.y1 && q.y1 > o.y0);
  const plain = drawn.filter(({ e }) => !lane.has(e.id) && !labelAt.has(e.id))
    .sort((p, q) => (nodeRoles.get(q.e.id)?.role === 'branch') - (nodeRoles.get(p.e.id)?.role === 'branch') || String(p.e.id).localeCompare(String(q.e.id)));
  for (const { e, s, t } of plain) {
    const r = nodeRoles.get(e.id), pts = route.get(e.id);
    if (!r || !r.label || !pts) continue;
    const w = wordsWidth(r.label), half = WORDS_H / 2 + WORDS_GAP / 2;
    const rect = (x, y) => ({ x0: x - w / 2 - WORDS_GAP / 2, y0: y - half, x1: x + w / 2 + WORDS_GAP / 2, y1: y + half });
    const a = outPt(s, e.sourceHandle), b = boxes.get(t);
    const spots = [];
    if (r.role === 'branch' && b && !b.closed) { for (let y = b.y - WORDS_H / 2 - 4, i = 0; i < 12; i++, y -= 4) spots.push([inPt(t).x, y]); }
    const entry = [...spots];
    // A routed branch's: on its last run across, by the step it goes to, never on the way it shares with others.
    // Along the line, from React Flow's middle outwards, 4 px a step; then beside each upright and over each run.
    const mid = smoothIds.has(e.id) ? smoothLabel(a, a.side, inPt(t), 'top', offOf(e, s)) : (r.role === 'branch' && lastAcross(pts)) || middleOf(pts);
    // Words on an upright are centred on it; on a run, the run goes through them.
    const fromMid = alongLine(pts, mid);
    // A routed branch's: every place by its own stretch (40 up or down of it) before any on the shared way.
    const own = r.role === 'branch' && !smoothIds.has(e.id);
    for (const g of own ? [fromMid.filter(o => Math.abs(o[1] - mid.y) <= 40), fromMid.filter(o => Math.abs(o[1] - mid.y) > 40)] : [fromMid]) {
      for (const [x, y] of g) if (y > a.y + half && y < inPt(t).y - half) spots.push([x, y]);
      for (const [x, y, up] of g) if (up && y > a.y + half && y < inPt(t).y - half) spots.push([x + w / 2 + 6, y], [x - w / 2 - 6, y]);
      for (const [x, y, up] of g) if (!up) spots.push([x, y - half - 2], [x, y + half + 2]);
    }
    // Clear of every other line where it may stand (F261); a Finish's first on its own upright, off its corners; a
    // branch's only over the frame it goes into or on its own last run across, else as it was: it stays by its step.
    const clear = (o) => clearOf(e.id, o);
    const best = r.role === 'finish' ? [...fromMid.filter(o => o[2] && o[3] >= half), ...spots]
      : r.role === 'branch' ? [...entry, ...fromMid.filter(o => !o[2] && Math.abs(o[1] - mid.y) < 1)] : spots;
    const pick = best.find(([x, y]) => { const o = rect(x, y); return clear(o) && labelAt.free(o); }) || spots.find(([x, y]) => labelAt.free(rect(x, y)));
    const [x, y] = pick || [mid.x, mid.y];
    labelAt.taken.push(rect(x, y));
    entryWords.set(e.id, { x: Math.round(x), y: Math.round(y) });
  }

  // A note's words on its own dashed line (nodes.jsx draws it as a smooth step, left side to left side): in its
  // middle, else the nearest free place along it, else beside it; they were under whatever step the middle fell on.
  const noteWords = new Map();
  for (const { e, s, t } of visible) {
    const r = e.kind === 'note' && at(s) && at(t) ? nodeRoles.get(e.id) : null;
    if (!r || !r.label) continue;
    const side = (id, down) => { const p = at(id), z = zOf(id); return { x: p.x - HANDLE_OFF, y: p.y + z.h * (shownClosed(id) ? 0.5 : down) }; };
    const a = side(s, 0.72), b = side(t, 0.3), pts = smoothPoints(a, 'left', b, 'left'), mid = smoothLabel(a, 'left', b, 'left');
    const w = wordsWidth(r.label), half = WORDS_H / 2 + WORDS_GAP / 2;
    const rect = ([x, y]) => ({ x0: x - w / 2 - WORDS_GAP / 2, y0: y - half, x1: x + w / 2 + WORDS_GAP / 2, y1: y + half });
    const on = alongLine(pts, mid);
    const spots = [[mid.x, mid.y], ...on, ...on.filter(o => o[2]).flatMap(([x, y]) => [[x - w / 2 - 6, y], [x + w / 2 + 6, y]])];
    const pick = spots.find(o => clearOf(e.id, rect(o)) && labelAt.free(rect(o))) || spots.find(o => labelAt.free(rect(o))) || spots[0];
    labelAt.taken.push(rect(pick));
    noteWords.set(e.id, { x: Math.round(pick[0]), y: Math.round(pick[1]) });
  }

  const nodes = f.nodes.filter(n => !hidden(n.id) && !shownClosed(n.id)).map(n => ({
    id: n.id,
    type: ['start', 'manager', 'employee', 'decision', 'join', 'ask', 'wait', 'end'].includes(n.type) ? n.type : 'employee',
    position: n.position,
    selected: selection?.kind === 'node' && selection.id === n.id,
    deletable: !readOnly && !isFixed(n),
    draggable: !readOnly,
    data: {
      node: n,
      employee: AGENTS.has(n.type) ? roster.get(rosterOfNode(n)) : null,
      outputs: outputsOf(n),
      wired: new Set(f.edges.filter(e => e.source === n.id && e.kind !== 'note').map(e => e.sourceHandle)),
      limit: Math.max(0, ...f.edges.filter(e => e.source === n.id && e.kind !== 'note').map(e => e.maxRounds || 0)),
      issues: by.nodes.get(n.id) || [],
      tokens: tokensAt.get(n.id) || [],
      answeredBy: n.type === 'decision' && n.decision.answeredBy ? shownName(roster.get(n.decision.answeredBy)) || '' : '',
      join: n.type === 'join' ? f.nodes.find(x => x.id === n.join.forkId) : null,
      connect: finishDrag ? (finishDrag.targets.has(n.id) ? 'ok' : n.id === finishDrag.source ? '' : 'dim') : '',
    },
  }));

  // Open departments: a frame behind their nodes. Closed ones: a node of their own, standing for all of it.
  const frames = [];
  for (const d of [...deps.values()].sort((a, b) => a.depth - b.depth)) {
    const b = boxes.get(d.id);
    if (!b) continue;
    const M = byId.get(d.id);
    const person = roster.get(M.employeeId);
    const base = { managerNodeId: d.id, name: deptName(person), title: frameTitle(person), dept: deptName(person), sub: frameSub(f, d, person, M), depth: d.depth, bad: !person || person.role !== 'manager', onToggle };
    if (b.closed) {
      frames.push({
        id: d.id, type: 'dept', position: { x: b.x, y: b.y },
        selected: selection?.kind === 'node' && selection.id === d.id,
        draggable: false, deletable: false, connectable: !readOnly,
        zIndex: 1,
        data: { ...base, node: M, closed: true, branches: branchesOf(M).map(x => ({ id: x.id, name: x.name || x.id })), issues: by.nodes.get(d.id) || [], tokens: [...new Set([d.id, ...d.members])].flatMap(id => tokensAt.get(id) || []), employee: person || null,
          connect: finishDrag ? (finishDrag.targets.has(d.id) ? 'ok' : d.id === finishDrag.source ? '' : 'dim') : '' },
      });
      continue;
    }
    frames.push({
      id: 'frame:' + d.id,
      type: 'frame',
      position: { x: b.x, y: b.y },
      width: b.w, height: b.h,
      measured: { width: b.w, height: b.h },
      selectable: false, draggable: false, deletable: false, connectable: false, focusable: false,
      zIndex: -20 + d.depth,
      data: { ...base, frame: true, headW: heads.get(d.id)?.w },
    });
  }
  // The Director's department is the whole factory (when it has departments or branches at all).
  if (tree.uses && tree.director) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of stepRects) { x0 = Math.min(x0, r.x0); y0 = Math.min(y0, r.y0); x1 = Math.max(x1, r.x1); y1 = Math.max(y1, r.y1); }
    for (const b of boxes.values()) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
    if (x0 !== Infinity) {
      // Every line as it is drawn (a plain one, a Finish, a lane) and every line's words stay inside the
      // frame, 8 px from its border at least, and under its title (F23, F38).
      const keep = (px0, py0, px1, py1) => { x0 = Math.min(x0, px0 - SIDE_IN + FRAME_PAD); x1 = Math.max(x1, px1 + SIDE_IN - FRAME_PAD); y0 = Math.min(y0, py0 - SIDE_IN + FRAME_PAD); y1 = Math.max(y1, py1 + SIDE_IN - FRAME_PAD); };
      for (const pts of route.values()) for (const p of pts) keep(p.x, p.y, p.x, p.y);
      for (const r of labelAt.values()) keep(r.x0, r.y - WORDS_H / 2, r.x1, r.y + WORDS_H / 2);
      for (const [id, r] of entryWords) { const w = wordsWidth(nodeRoles.get(id).label); keep(r.x - w / 2, r.y - WORDS_H / 2, r.x + w / 2, r.y + WORDS_H / 2); }
      const x = x0 - FRAME_PAD, y = y0 - FRAME_PAD - FRAME_HEAD, w = (x1 - x0) + FRAME_PAD * 2, h = (y1 - y0) + FRAME_PAD * 2 + FRAME_HEAD;
      frames.unshift({
        id: 'frame:director', type: 'dirframe', position: { x, y }, width: w, height: h, measured: { width: w, height: h },
        selectable: false, draggable: false, deletable: false, connectable: false, focusable: false, zIndex: -30,
        data: { frame: true, director: true, managerNodeId: tree.director, title: f.name || 'Untitled factory', sub: dirSub, headW: heads.get(tree.director)?.w },
      });
    }
  }

  const edges = visible.map(({ e, s, t }) => {
    const note = e.kind === 'note';
    const r = nodeRoles.get(e.id);
    return {
      id: e.id,
      source: s,
      target: t,
      sourceHandle: note ? 'note' : e.sourceHandle,
      targetHandle: note ? 'notein' : 'in',
      type: 'factory',
      selected: selection?.kind === 'edge' && selection.id === e.id,
      deletable: !readOnly && !(e.sourceHandle === 'finish'),
      data: { edge: e, role: r.role, label: r.label, branch: r.branch || null, issues: by.edges.get(e.id) || [], used: run ? (run.edgeCounts?.[e.id] || 0) : null, laneX: lane.get(e.id), laneIdx: laneIdx.get(e.id) || 0, ...(laneRuns.has(e.id) ? { laneDown: laneRuns.get(e.id).down, laneUp: laneRuns.get(e.id).up } : {}),
        ...(labelAt.has(e.id) ? { labelX: labelAt.get(e.id).x, labelY: labelAt.get(e.id).y } : {}),
        ...(entryWords.has(e.id) ? { wordsX: entryWords.get(e.id).x, wordsY: entryWords.get(e.id).y } : {}),
        ...(noteWords.has(e.id) ? { wordsX: noteWords.get(e.id).x, wordsY: noteWords.get(e.id).y } : {}),
        ...(route.has(e.id) ? { route: route.get(e.id).map(p => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })) } : {}) },
    };
  });
  return { nodes: [...frames, ...nodes], edges, issues: by, routes: route };
}

/**
 * Who holds a step in a Dry run, in words (the same as Android's dry-run canvas): the first holder that is not
 * waiting for its branches, and "×N" when N hold it that way (F262: one at work and one waiting is "Working"). '' when nobody does.
 */
export const HOLD_WORDS = { work: 'Working', answer: 'Deciding', ask: 'Waiting on you', join: 'Waiting', wait: 'Waiting', delegated: 'On a job', idle: 'Waiting for its branches' };
export function holdWords(tokens) {
  const list = (tokens || []).filter(t => HOLD_WORDS[t.status]);
  if (!list.length) return '';
  const t = list.find(x => x.status !== 'idle') || list[0];
  const n = list.filter(x => HOLD_WORDS[x.status] === HOLD_WORDS[t.status]).length;
  return HOLD_WORDS[t.status] + (n > 1 ? ' ×' + n : '');
}
/**
 * Who holds a step (or a closed department) in a Dry run, as the step says it itself (F247), the way a live run's
 * step does: the dot (--ok at work, deciding or on a job; --warn waiting on you; else parked) and the words in its
 * sub line ("Working", "Waiting on you ×2"). null when nobody holds it.
 */
export function holdLive(tokens) {
  const words = holdWords(tokens);
  if (!words) return null;
  const list = (tokens || []).filter(t => HOLD_WORDS[t.status]);
  const t = list.find(x => x.status !== 'idle') || list[0];
  return { dot: t.status === 'ask' ? 'warn' : ['work', 'answer', 'delegated'].includes(t.status) ? 'live' : 'parked', sub: words, subTone: t.status === 'ask' ? 'warn' : '', since: 0, tick: false, notStarted: false, tag: '' };
}

/**
 * What a frame's head covers (nodes.jsx FrameNode): its title (13 px, a 13 px icon and 6 before it) and its sub line
 * (12 px) from 16 in and 10 down to 50 down, as wide as the longer of the two (7.6 and 6.8 px a letter at most), and
 * its open-close button at the top right. b: { x, y, w }.
 */
export function headWidth(w, title, sub, director = false, cap = Infinity) {
  return Math.min(w - 64, cap, Math.max((director ? 0 : 19) + String(title || '').length * 7.6, String(sub || '').length * 6.8));
}
export function headRects(b, title, sub, director = false, headW = null) {
  const tw = (headW != null ? headW : headWidth(b.w, title, sub, director)) + 4;
  const words = { x0: b.x + 16, y0: b.y + 10, x1: b.x + 16 + tw, y1: b.y + 50 };
  return director ? [words] : [words, { x0: b.x + b.w - 40, y0: b.y + 4, x1: b.x + b.w - 4, y1: b.y + 40 }];
}

/** How far inside its frame a side line and its words keep, at least (px; F23, F38). */
export const SIDE_IN = 8;
/** How far a loop runs under its source and over its target before it turns (loopPath). */
export const LOOP_DROP = 16;
/** Every 4 px along a line's points, the nearest to `mid` first: [x, y, on an upright, how far from that upright's end]. */
function alongLine(pts, mid) {
  const along = [];
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], q = pts[i], n = Math.max(1, Math.floor(Math.hypot(q.x - p.x, q.y - p.y) / 4));
    for (let k = 0; k <= n; k++) along.push([p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n, p.x === q.x, (Math.abs(q.y - p.y) * Math.min(k, n - k)) / n]);
  }
  return along.map((x) => ({ x, d: Math.hypot(x[0] - mid.x, x[1] - mid.y) })).sort((p, q) => p.d - q.d).map(o => o.x);
}
/** The room words on a line take: 11 px type, 6 px each side, 20 px high (.ff-elabel). */
export const wordsWidth = (s) => Math.ceil(String(s || '').length * 6.2) + 14;
const WORDS_H = 20, WORDS_GAP = 8;

/**
 * Where the words of a connection that runs on a side line go (3.3.3, F23).
 * The rules, the same on every client:
 *   1. A lane's words sit on its vertical line, at the height the line
 *      prefers: a quarter of the way up, each lane of a department a step
 *      lower than the one before.
 *   2. They never cover a step (with 4 px round it) nor other words (8 px
 *      apart): from the preferred height the nearest free height on the line
 *      is taken, centred on the line, else just right of it, else just left.
 *   3. When no height on the line is free they keep the preferred height,
 *      centred (a line shorter than its words).
 * Returns Map edgeId -> { x, y, x0, x1 } (x, y the words' centre).
 */
export function placeSideWords({ visible, nodeRoles, lane, laneIdx, at, zOf, boxes, laneFrame = new Map(), laneRuns = new Map(), stepRects = [] }) {
  const out = new Map();
  const taken = [];
  // Every step and every closed box, with 4 px round it.
  for (const r of stepRects) taken.push({ x0: r.x0 - 4, y0: r.y0 - 4, x1: r.x1 + 4, y1: r.y1 + 4 });
  // Words lie wholly inside an open frame or wholly outside it, never across its border (nor on its title line).
  const open = [...boxes.values()].filter(b => !b.closed);
  const across = (r) => open.some(b => r.x0 < b.x + b.w && r.x1 > b.x && r.y0 < b.y + b.h && r.y1 > b.y
    && !(r.x0 >= b.x + 4 && r.x1 <= b.x + b.w - 4 && r.y0 >= b.y + FRAME_HEAD && r.y1 <= b.y + b.h - 4));
  const free = (r) => !across(r) && !taken.some(o => r.x0 < o.x1 && r.x1 > o.x0 && r.y0 < o.y1 && r.y1 > o.y0);
  // The shortest lines first (they have the least room), then by where the line stands: the same input, the same places.
  const span = ({ e, s, t }) => {
    const ps = at(s), pt = at(t);
    if (!ps || !pt) return 0;
    const run = laneRuns.get(e.id), zs = zOf(s);
    return run ? run.down - run.up : ps.y + zs.h - pt.y + 2 * LOOP_DROP;
  };
  const list = visible.filter(({ e }) => lane.has(e.id) && nodeRoles.get(e.id) && nodeRoles.get(e.id).label)
    .map(v => ({ ...v, span: span(v) }))
    .sort((a, b) => (a.span - b.span) || (lane.get(a.e.id) - lane.get(b.e.id)) || String(a.e.id).localeCompare(String(b.e.id)));
  for (const { e, s, t } of list) {
    const x = lane.get(e.id), words = nodeRoles.get(e.id).label;
    const ps = at(s), pt = at(t);
    if (!ps || !pt) continue;
    const zs = zOf(s);
    // loopPath: down 16 under the source, up 16 over the target.
    const run = laneRuns.get(e.id);
    const bottom = run ? run.down : ps.y + zs.h + LOOP_DROP, top = run ? run.up : pt.y - LOOP_DROP;
    const want = top + (bottom - top) * (0.25 + 0.17 * ((laneIdx.get(e.id) || 0) % 4));
    const w = wordsWidth(words), half = WORDS_H / 2 + WORDS_GAP / 2;
    const lo = Math.min(top, bottom) + WORDS_H / 2, hi = Math.max(top, bottom) - WORDS_H / 2;
    const ys = [want];
    for (let d = 4; d <= Math.max(0, hi - lo) + 4; d += 4) { if (want - d >= lo) ys.push(want - d); if (want + d <= hi) ys.push(want + d); }
    let pick = null;
    // In a department, its lane's words keep inside its frame (F23): beside the line, or against the frame's inner edge.
    const fr = laneFrame.get(e.id) || null;
    const inL = fr ? fr.x + SIDE_IN : -Infinity, inR = fr ? fr.x + fr.w - SIDE_IN : Infinity;
    const spots = [[x - w / 2, x + w / 2], [x + 6, x + 6 + w], [x - 6 - w, x - 6], ...(fr ? [[inR - w, inR]] : [])].filter(([a, b]) => a >= inL && b <= inR);
    for (const [ax0, ax1] of spots) {
      for (const y of ys) {
        if (y < lo - 0.5 || y > hi + 0.5) continue;
        const r = { x0: ax0 - WORDS_GAP / 2, y0: y - half, x1: ax1 + WORDS_GAP / 2, y1: y + half };
        if (free(r)) { pick = { x: (ax0 + ax1) / 2, y, x0: ax0, x1: ax1 }; break; }
      }
      if (pick) break;
    }
    if (!pick) { const ax0 = Math.max(inL, Math.min(x - w / 2, inR - w)); pick = { x: ax0 + w / 2, y: want, x0: ax0, x1: ax0 + w }; }
    taken.push({ x0: pick.x0 - WORDS_GAP / 2, y0: pick.y - half, x1: pick.x1 + WORDS_GAP / 2, y1: pick.y + half });
    out.set(e.id, { x: Math.round(pick.x), y: Math.round(pick.y), x0: Math.round(pick.x0), x1: Math.round(pick.x1) });
  }
  out.taken = taken;
  out.free = free;
  return out;
}

// ─── Open and closed departments, kept per factory on this device ───

const CLOSED_KEY = 'crundi.factoryFlow.closed:';

/** The departments the person closed in this factory (on this device). */
export function loadClosed(factoryId, store = typeof localStorage !== 'undefined' ? localStorage : null) {
  try { const v = JSON.parse((store && store.getItem(CLOSED_KEY + factoryId)) || '[]'); return new Set(Array.isArray(v) ? v.filter(x => typeof x === 'string') : []); } catch { return new Set(); }
}
export function saveClosed(factoryId, set, store = typeof localStorage !== 'undefined' ? localStorage : null) {
  try { if (store) { if (set.size) store.setItem(CLOSED_KEY + factoryId, JSON.stringify([...set])); else store.removeItem(CLOSED_KEY + factoryId); } } catch { /* private mode: kept for this visit only */ }
}
/** Open all / Close all: every department of the factory. */
export function allDepartments(f) { return new Set(departments(f).keys()); }

// ─── Making and unmaking a manager (the roster's switch and the step's) ───

/** Why a person's manager role cannot be switched off right now ('' when it can). */
export function cannotUnmanage(f, employeeId) {
  const node = f.nodes.find(n => isManagerNode(n) && n.employeeId === employeeId);
  return node ? cannotUnmanageNode(f, node) : '';
}

/** The same question for one manager's node. */
function cannotUnmanageNode(f, node) {
  if (branchesOf(node).length) return 'Remove its branches first: the department still has ' + branchesOf(node).length + (branchesOf(node).length === 1 ? ' branch' : ' branches');
  // Without branches its department is its one loop: while steps still sit
  // in its frame it stays a manager too. (A wrong click is taken back with Undo.)
  const held = departments(f).get(node.id)?.own.size || 0;
  if (held) return 'Its department still holds ' + held + (held === 1 ? ' step' : ' steps') + ': take ' + (held === 1 ? 'it' : 'them') + ' out of its frame first (or use Undo if you just switched this on)';
  return '';
}

/**
 * Why a node cannot be deleted right now ('' when it can). A manager's node
 * goes only when its department holds nothing: deleting it while it has
 * branches or steps would be the switch-off by another door (the person a
 * manager without a node, its department's steps cut off).
 */
export function cannotDeleteNode(f, nodeId) {
  const n = f.nodes.find(x => x.id === nodeId);
  if (!n || !isManagerNode(n)) return '';
  const why = cannotUnmanageNode(f, n);
  if (!why) return '';
  const person = f.roster.find(r => r.id === n.employeeId);
  return `${(person && shownName(person)) || 'This manager'}'s node cannot be deleted yet. ${why}.`;
}

/** The connection an output already has to that very step (a note's: from one person to the other), or null. */
export function connected(f, c) {
  const note = c.sourceHandle === 'note';
  return f.edges.find(e => e.source === c.source && e.target === c.target && (note ? e.kind === 'note' : e.kind !== 'note' && e.sourceHandle === c.sourceHandle)) || null;
}

/**
 * A permission decision as a timeline line (null: not worth a line). It
 * names who decided: the department's manager when the event carries one
 * (`decider`), else the Director; a request passed on says by whom.
 * who(id): a roster id's shown name.
 */
export function permLine(ev, who) {
  if (!(ev.by === 'manager' || ev.by === 'deny-list' || ev.by === 'gatekeeper')) return null;
  const decider = ev.decider ? who(ev.decider) : 'the Director';
  const passed = ev.decision === 'escalated';
  const what = passed ? (ev.by === 'gatekeeper' ? 'passed on' : 'passed up') : ev.decision;
  const by = ev.by === 'deny-list' ? ' (never allowed)' : ev.by === 'gatekeeper' ? ' by the Gatekeeper' : ' by ' + decider;
  const sub = String(ev.reason || (ev.input && (ev.input.command || ev.input.url)) || '').split('\n')[0].slice(0, 200);
  const chain = [ev.employee, ev.by === 'gatekeeper' ? 'the Gatekeeper' : ev.by === 'deny-list' ? '' : decider, passed ? 'you' : ''].filter(Boolean);
  return { k: ev.decision === 'allowed' ? 'info' : 'escalate', main: `${ev.employee}: ${ev.toolName} ${what}${by}`, sub, what: ev.toolName + ' ' + what, who: chain, kind: 'permission', tone: 'warn' };
}

/**
 * What a deletion may really remove. React Flow's Delete key asks for the
 * selected nodes AND every connection on them; when a node's deletion is
 * refused (a manager whose department still holds branches or steps), its
 * connections stay too, unless the person selected a connection itself.
 * Also for a selection of several: the rest goes, the refused node and its
 * connections stay.
 * @returns {{ nodes: string[], edges: string[], why: string }}
 */
export function allowedDeletion(f, nodeIds, edgeIds, selectedEdgeIds = []) {
  const refused = nodeIds.filter(id => cannotDeleteNode(f, id));
  const kept = new Set(refused);
  const picked = new Set(selectedEdgeIds);
  const byId = new Map(f.edges.map(e => [e.id, e]));
  const edges = edgeIds.filter(id => {
    const e = byId.get(id);
    if (!e) return false;
    return picked.has(id) || !(kept.has(e.source) || kept.has(e.target));
  });
  return { nodes: nodeIds.filter(id => !kept.has(id)), edges, why: refused.length ? cannotDeleteNode(f, refused[0]) : '' };
}

/** The people the palette offers: a manager who already has its node is left out (it sits on one only). */
export function palettePeople(f) {
  return f.roster.filter(r => r.id !== MANAGER_ID && !(r.role === 'manager' && f.nodes.some(n => isManagerNode(n) && n.employeeId === r.id)));
}

// ─── The dry run's picks: which branches each listed manager is about to send ───
// Kept per token (a manager's seat), never by branch id alone: two managers
// listed at once may have branches with the same id.

export function togglePick(picks, tokenId, branchId) {
  const cur = picks[tokenId] || [];
  return { ...picks, [tokenId]: cur.includes(branchId) ? cur.filter(x => x !== branchId) : [...cur, branchId] };
}

/** One manager's own picks, without the branches that are out meanwhile. */
export function picksFor(picks, tokenId, list) {
  return (picks[tokenId] || []).filter(id => (list || []).some(b => b.id === id && !b.out));
}

/** The factory as it is saved now (the error screen's "Open it again"): { ok, initial } or { ok: false, error }. */
export async function reopenFactory(apiFetch, factoryId) {
  try {
    const j = await apiFetch('/api/factories/get?id=' + encodeURIComponent(factoryId)).then(r => r.json());
    return j && j.ok ? { ok: true, initial: j } : { ok: false, error: (j && j.error) || 'Could not open this factory' };
  } catch (err) {
    return { ok: false, error: 'Could not open this factory: ' + whyNot(err) };
  }
}

/**
 * Make someone a manager, on a draft: the role on the person, a department
 * named after them, Memory "keep", and their step becomes their manager node
 * (or one is added), so the department has its frame at once.
 */

/**
 * A place for a new node that no other node shares: the store lays a whole
 * factory out again when two nodes fall in the same 40 px cell
 * (factory-model.js needsLayout), so a new node steps down 80 px at a time
 * (then right) until its cell is free. Saved positions stay as they are.
 */
export function freeSpot(nodes, pos) {
  const cell = (p) => Math.round(p.x / 40) + ',' + Math.round(p.y / 40);
  const taken = new Set((nodes || []).filter(n => n && n.position).map(n => cell(n.position)));
  let p = { x: Math.round(pos.x), y: Math.round(pos.y) };
  for (let i = 0; i < 400 && taken.has(cell(p)); i++) p = i % 20 === 19 ? { x: p.x + 240, y: Math.round(pos.y) } : { x: p.x, y: p.y + 80 };
  return p;
}

export function makeManager(d, employeeId, genId, nodeId = '') {
  const p = d.roster.find(x => x.id === employeeId);
  if (!p || p.id === MANAGER_ID) return;
  p.role = 'manager';
  if (!p.department) p.department = p.name || 'Department';
  if (p.memory !== 'keep') p.memory = 'keep';
  if (d.nodes.some(n => isManagerNode(n) && n.employeeId === employeeId)) return;
  // The step asked for (the step's own button), else the person's first step (the Team switch): one way for both.
  const step = d.nodes.find(n => n.type === 'employee' && n.employeeId === employeeId && n.id === nodeId) || d.nodes.find(n => n.type === 'employee' && n.employeeId === employeeId);
  if (step) {
    step.type = 'manager';
    // A step that handed straight on to a manager (or the Director) now finishes to it.
    const o = d.edges.find(e => e.source === step.id && e.kind !== 'note' && e.sourceHandle === 'out');
    const t = o && d.nodes.find(n => n.id === o.target);
    if (t && t.type === 'manager' && !d.edges.some(e => e.source === step.id && e.sourceHandle === 'finish')) o.sourceHandle = 'finish';
    return;
  }
  const dir = d.nodes.find(n => n.type === 'manager' && !n.employeeId);
  const right = d.nodes.length ? Math.max(...d.nodes.map(n => n.position.x)) : 0;
  d.nodes.push({ id: genId('n_'), type: 'manager', employeeId, label: '', position: freeSpot(d.nodes, { x: Math.round((right + 320) / 16) * 16, y: Math.round(((dir ? dir.position.y : 0) + 176) / 16) * 16 }) });
}

/** Switch the role off (the caller has checked cannotUnmanage): the node is an ordinary step again. */
export function unmakeManager(d, employeeId) {
  const p = d.roster.find(x => x.id === employeeId);
  if (!p) return;
  delete p.role;
  delete p.department;
  for (const n of d.nodes) {
    if (!isManagerNode(n) || n.employeeId !== employeeId) continue;
    n.type = 'employee';
    delete n.branches;
    // Its Finish is its one way out again, when it had no other.
    const hasOut = d.edges.some(e => e.source === n.id && e.kind !== 'note' && e.sourceHandle === 'out');
    if (!hasOut) for (const e of d.edges) if (e.source === n.id && e.sourceHandle === 'finish') e.sourceHandle = 'out';
    d.edges = d.edges.filter(e => !(e.source === n.id && e.kind !== 'note' && e.sourceHandle !== 'out'));
  }
}

/** A branch as it stands, in words: out (with its round and where it is), stopped, escalated, back, or not sent. */
export function branchStateText(b) {
  if (b.out) return `out, round ${b.round}${b.at ? ' · at ' + b.at : ''}`;
  if (b.stopped) return `stopped in round ${b.round}`;
  if (b.escalated) return `escalated in round ${b.round}`;
  if (b.round) return `back (${b.round} round${b.round === 1 ? '' : 's'})`;
  return 'not sent';
}

/**
 * What one journal event did to the run's branches, as timeline lines: a
 * branch going out (who, which, round, the message), coming back or
 * escalating (and to whom), and its work merged into its manager's folder.
 * before / after: the run just before and just after the event (the journal
 * folded up to there). mergeLine: this event's merge is told here, so the
 * plain "Branches merged back together" is left out; quietEscalate: the
 * event's "Sent to the Director" is replaced by the line naming who it went to.
 */
export function branchLines(ev, before, after, f) {
  const lines = [];
  const out = { lines, mergeLine: false, quietEscalate: false };
  if (!after || !after.state) return out;
  const nodes = new Map(((f && f.nodes) || []).map(n => [n.id, n]));
  const roster = new Map(((f && f.roster) || []).map(r => [r.id, r]));
  const person = (id) => shownName(roster.get(id)) || id || 'someone';
  const managerAt = (nodeId) => person(rosterOfNode(nodes.get(nodeId)));
  const seq = (before && before.state && before.state.seq) || 0;
  for (const h of after.state.history || []) {
    if (!(h.seq > seq)) continue;
    // who/kind/tone: the Detail's handoff row (3.5: "Web lead to Director back", the kind in its tone).
    if (h.type === 'branch-out') lines.push({ k: 'handoff', main: `${h.by ? person(h.by) : managerAt(h.nodeId)} sent ${h.name || h.branch} out (round ${h.round})`, sub: h.message || '', who: [h.by ? person(h.by) : managerAt(h.nodeId), h.name || h.branch], kind: 'sent, round ' + h.round, tone: '' });
    if (h.type === 'branch-back' && h.escalated) { lines.push({ k: 'escalate', main: `${h.name || h.branch} escalated to ${managerAt(h.nodeId)} in round ${h.round}`, sub: h.reason || '', who: [h.name || h.branch, managerAt(h.nodeId)], kind: 'escalated', tone: 'warn' }); out.quietEscalate = true; }
    if (h.type === 'branch-back' && !h.escalated) lines.push({ k: 'info', main: `${h.name || h.branch} came back to ${managerAt(h.nodeId)} (round ${h.round})`, sub: h.from ? 'Handed back by ' + h.from : h.after ? 'After ' + h.after : '', who: [h.name || h.branch, managerAt(h.nodeId)], kind: 'back', tone: 'accent', back: true });
  }
  if (ev && ev.type === 'effect-done' && before && before.run) {
    const ef = (before.run.pending || []).find(e => e.id === ev.effectId);
    const conflicts = (ev.result && ev.result.conflicts) || [];
    if (ef && ef.type === 'merge' && ef.branch) {
      out.mergeLine = true;
      lines.push(conflicts.length
        ? { k: 'escalate', main: `${ef.branch.name}'s work did not merge into ${managerAt(ef.branch.home)}'s folder: told to ${managerAt(ef.branch.home)}`, sub: conflicts.map(c => (c.files || []).join(', ')).filter(Boolean).join('; ') }
        : { k: 'info', main: `${ef.branch.name}'s work merged into ${managerAt(ef.branch.home)}'s folder (round ${ef.branch.round})` });
    } else if (ef && ef.type === 'merge' && ef.department) {
      out.mergeLine = true;
      lines.push({ k: conflicts.length ? 'escalate' : 'info', main: `The work ${managerAt(ef.department)}'s branches still had out was brought back into its folder${conflicts.length ? ', with conflicts' : ''}` });
    }
  }
  return out;
}

/** Who may be put on a manager's node: everyone but the Director and those who already sit on another manager node. */
export function managerChoices(f, node) {
  const taken = new Set(f.nodes.filter(n => isManagerNode(n) && n.id !== node.id).map(n => n.employeeId));
  return f.roster.filter(r => r.id !== MANAGER_ID && !taken.has(r.id));
}

/** Model choices for a person or the Gatekeeper; a saved value that is not listed is shown and kept. */
export function modelOptions(value, { blank = true } = {}) {
  const list = [...(blank ? [{ value: '', label: 'Default' }] : []), { value: 'fable', label: 'Fable' }, { value: 'opus', label: 'Opus' }, { value: 'sonnet', label: 'Sonnet' }, { value: 'haiku', label: 'Haiku' }];
  if (value && !list.some(o => o.value === value)) list.push({ value, label: value });
  return list;
}

// ─── Phase 7a: the side panel's words, the Team tree, the definition's tree ───

/** The name a step goes by on the canvas: its label, else its person's name, else its kind. */
export function stepName(f, n) {
  if (!n) return '';
  const label = shownLabel(n);
  if (n.type === 'manager' && !n.employeeId) return label || 'Director';
  if (label && n.type !== 'employee' && n.type !== 'manager') return label;
  const who = f.roster.find(r => r.id === rosterOfNode(n));
  if (who && shownName(who)) return shownName(who);
  return label || ({ decision: 'Decision', ask: 'Ask me', wait: 'Wait', join: 'Join', start: 'Start', end: 'Result' })[n.type] || 'Step';
}

/**
 * Where a manager's Finish leads, in words (3.3.6): "Director" when it goes
 * straight back, else the next steps of its parent's branch up to the next
 * decision: "Web tester, then Approved? in the Director's branch".
 */
export function finishWords(f, managerNodeId) {
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const e = f.edges.find(x => x.kind !== 'note' && x.source === managerNodeId && x.sourceHandle === 'finish');
  if (!e || !nodes.has(e.target)) return { text: 'Nowhere yet', target: '', onward: false };
  const tree = branchTree(f);
  const m = tree.managers.get(managerNodeId);
  const t = nodes.get(e.target);
  if (!m || !m.parent || e.target === m.parent || t.type === 'end') return { text: stepName(f, t), target: e.target, onward: false };
  const names = [stepName(f, t)];
  const seen = new Set([t.id]);
  let cur = t, more = false;
  while (cur && cur.type !== 'decision' && names.length < 4) {
    const outs = f.edges.filter(x => x.kind !== 'note' && x.source === cur.id && x.sourceHandle !== 'finish');
    if (outs.length !== 1) break;
    const nx = nodes.get(outs[0].target);
    if (!nx || seen.has(nx.id) || nx.id === m.parent || nx.type === 'end') break;
    seen.add(nx.id);
    names.push(stepName(f, nx));
    cur = nx;
  }
  if (cur && cur.type !== 'decision' && names.length >= 4) more = true;
  const parent = nodes.get(m.parent);
  const whose = parent && !parent.employeeId ? "the Director's branch" : (stepName(f, parent) || 'its manager') + "'s branch";
  const list = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ', then ' + names[names.length - 1];
  return { text: list + (more ? ', …' : '') + ' in ' + whose, target: e.target, onward: true };
}

/**
 * The Team by department (3.3.2): [{ id, name, people: [{ id, name, role,
 * icon }] }], the Director's own department first, then each department in
 * the order of the flow; people in no step last, as "Not in the flow".
 */
export function teamGroups(f) {
  const deps = departments(f);
  const nodes = f.nodes;
  const roster = new Map(f.roster.map(r => [r.id, r]));
  const placed = new Map();   // rosterId -> department id ('' = the Director's)
  const tree = branchTree(f);
  const order = [];
  for (const m of tree.managers.values()) for (const b of m.branches) for (const id of b.nodes) order.push(id);
  const rank = new Map(order.map((id, i) => [id, i]));
  const sorted = [...nodes].sort((a, b) => (rank.has(a.id) ? rank.get(a.id) : 1e9) - (rank.has(b.id) ? rank.get(b.id) : 1e9));
  for (const n of sorted) {
    const who = rosterOfNode(n);
    if (!who || placed.has(who)) continue;
    placed.set(who, n.type === 'manager' && n.employeeId ? n.id : homeOf(deps, n.id));
  }
  if (roster.has(MANAGER_ID)) placed.set(MANAGER_ID, '');
  const groups = [{ id: '', name: "Director's department", people: [] }];
  const depOrder = [...deps.values()].sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
  for (const d of depOrder) { const M = nodes.find(x => x.id === d.id); groups.push({ id: d.id, name: deptName(roster.get(M && M.employeeId)), depth: d.depth, people: [] }); }
  const loose = { id: 'loose', name: 'Not in the flow', people: [] };
  const byId = new Map(groups.map(g => [g.id, g]));
  for (const r of f.roster) {
    const where = placed.has(r.id) ? placed.get(r.id) : null;
    const g = where == null ? loose : byId.get(where) || groups[0];
    const isMgr = r.id === MANAGER_ID || (where && nodes.some(x => x.id === where && x.employeeId === r.id));
    const item = { id: r.id, name: shownName(r) || 'Unnamed', role: r.id === MANAGER_ID ? 'director' : isMgr ? 'manager' : 'employee' };
    if (isMgr) g.people.unshift(item); else g.people.push(item);
  }
  // The Director heads its own department's list.
  groups[0].people.sort((a, b) => (a.role === 'director' ? -1 : 0) - (b.role === 'director' ? -1 : 0));
  return [...groups, ...(loose.people.length ? [loose] : [])];
}

const STEP_ICON = { employee: 'user', manager: 'crown', decision: 'decide', ask: 'ask', wait: 'wait', join: 'join', start: 'play', end: 'flag' };

/**
 * The definition read as a tree (1.5.3, the phone's read view; the server
 * sends its own as `tree` when it can): the Director, its branches, their
 * steps, the departments with theirs, and the steps "after the Finish" of a
 * department whose Finish leads on.
 */
export function definitionTree(f) {
  const tree = branchTree(f);
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const roster = new Map(f.roster.map(r => [r.id, r]));
  const deps = departments(f);
  const rows = [];
  if (!tree.director) return rows;
  const dir = nodes.get(tree.director);
  const boss = roster.get(MANAGER_ID);
  rows.push({ id: 'dir', parent: '', level: 0, kind: 'director', icon: 'crown', name: 'Director', k: '', sub: [boss && boss.model ? (modelOptions(boss.model).find(o => o.value === boss.model)?.label || boss.model) : '', branchesOf(dir).length ? plural(branchesOf(dir).length, 'branch', 'branches') : ''].filter(Boolean).join(', '), target: { nodeId: dir.id } });
  const walk = (M, parentRow, level, seen) => {
    const m = tree.managers.get(M);
    if (!m || seen.has(M)) return;
    seen.add(M);
    const real = branchesOf(nodes.get(M)).length > 0;
    for (const b of m.branches) {
      let bp = parentRow, lv = level;
      if (real) {
        const bid = 'b:' + M + '|' + b.id;
        rows.push({ id: bid, parent: parentRow, level: lv, kind: 'branch', icon: 'branch', name: b.name || 'Branch', k: '', sub: plural(b.nodes.filter(id => tree.nodeBranch.get(id)?.home === M).length, 'step', 'steps'), target: { nodeId: b.nodes[0] || M } });
        bp = bid; lv = level + 1;
      }
      let afterDept = '';
      for (const id of b.nodes) {
        const n = nodes.get(id);
        if (!n) continue;
        const at = tree.nodeBranch.get(id);
        if (!at || at.home !== M || at.id !== b.id) continue;
        if (n.type === 'manager' && n.employeeId) {
          const p = roster.get(n.employeeId);
          const d = deps.get(id);
          rows.push({ id: 'n:' + id, parent: bp, level: lv, kind: 'department', icon: 'crown', name: deptName(p), k: 'department', sub: d ? frameSub(f, d, p, n) : shownName(p), target: { nodeId: id } });
          walk(id, 'n:' + id, lv + 1, seen);
          afterDept = stepName(f, n);
          continue;
        }
        const who = roster.get(rosterOfNode(n));
        rows.push({ id: 'n:' + id, parent: bp, level: lv, kind: afterDept ? 'after' : 'step', icon: STEP_ICON[n.type] || 'user', name: stepName(f, n),
          k: afterDept ? 'after the Finish' : n.type === 'decision' ? 'decision' : n.type === 'ask' ? 'Ask me' : '',
          sub: who ? [who.model ? (modelOptions(who.model).find(o => o.value === who.model)?.label || who.model) : 'Default model', who.memory === 'fresh' ? 'fresh' : 'keeps memory'].join(', ') : n.type === 'decision' ? (shownLabel(n) && n.decision.question ? n.decision.question : '') : '',
          target: { nodeId: id } });
      }
    }
  };
  walk(tree.director, 'dir', 1, new Set());
  return rows;
}

// ─── Auto-compact (3.3.5, O10) ───

/** The sizes offered when the server sends none (an older server). */
export const AUTOCOMPACT_DEFAULT = [200000, 300000, 400000, 600000, 800000, 1000000];

/** A model's window from the server's modelWindows ({ opus: 1000000, ... }): by its id, else by the family its id names; 0 unknown. */
export function modelWindow(windows, model) {
  if (!windows || typeof windows !== 'object') return 0;
  if (windows[model || 'default']) return windows[model || 'default'];
  const id = String(model || '').toLowerCase();
  const fam = id && Object.keys(windows).find(k => id.includes(k.toLowerCase()));
  return fam ? windows[fam] : 0;
}

/**
 * The Auto-compact sizes for a model (O10): the server's list up to the
 * model's window (all of it when the window is unknown), and the person's
 * own size inserted in order when the file names another.
 */
export function compactSizes(sizes, windows, model, current) {
  const list = (Array.isArray(sizes) && sizes.length ? sizes : AUTOCOMPACT_DEFAULT).filter(n => Number.isInteger(n));
  const w = modelWindow(windows, model);
  const capped = w ? list.filter(n => n <= w) : list.slice();
  if (typeof current === 'number' && !capped.includes(current)) capped.push(current);
  return capped.sort((a, b) => a - b);
}
