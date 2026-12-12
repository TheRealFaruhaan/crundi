// A factory definition <-> what React Flow draws. The factory stays the
// source of truth; nodes and edges are derived from it on every render.
import { outputsOf, branchesOf, rosterOfNode, shownName, MANAGER_ID } from '../../../src/factory-model.js';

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
// Worked out from the wiring alone (not from what Start can reach), so a
// department has its frame from the moment someone is made a manager, also
// while it is still being drawn. The Director has none: its department is
// the whole factory.

/**
 * @returns Map managerNodeId -> { id, members: Set<nodeId> (its own node, its
 *   steps, the managers inside it and theirs), inner: [managerNodeId] (the
 *   managers directly inside), parent: managerNodeId|'' , depth }
 */
export function departments(f) {
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const out = new Map();
  for (const e of f.edges) {
    if (e.kind === 'note' || !nodes.has(e.source) || !nodes.has(e.target)) continue;
    if (!out.has(e.source)) out.set(e.source, []);
    out.get(e.source).push(e);
  }
  const reaches = (from, to) => {
    const seen = new Set(), stack = [from];
    while (stack.length) {
      const id = stack.pop();
      if (id === to) return true;
      if (seen.has(id)) continue;
      seen.add(id);
      const n = nodes.get(id);
      if (!n || n.type === 'start' || n.type === 'end' || (n.type === 'manager' && !n.employeeId)) continue;
      // Through another manager only by its Finish: what it sends out is its
      // own department's, and a way back that leads through the manager
      // above (its branch going round again) is not this one's own loop.
      for (const e of out.get(id) || []) if (n.type !== 'manager' || e.sourceHandle === 'finish') stack.push(e.target);
    }
    return false;
  };
  const deps = new Map();
  for (const M of f.nodes.filter(isManagerNode)) {
    const own = new Set(), inner = [];
    const hasBranches = branchesOf(M).length > 0;
    const stack = (out.get(M.id) || []).filter(e => e.sourceHandle !== 'finish').map(e => e.target);
    const seen = new Set();
    while (stack.length) {
      const id = stack.pop();
      if (id === M.id || seen.has(id)) continue;
      seen.add(id);
      const n = nodes.get(id);
      if (!n || n.type === 'start' || n.type === 'end' || (n.type === 'manager' && !n.employeeId)) continue;
      // Without branches its department is its one loop: the steps that come back to it.
      if (!hasBranches && !reaches(id, M.id)) continue;
      own.add(id);
      if (isManagerNode(n)) { inner.push(id); for (const e of out.get(id) || []) if (e.sourceHandle === 'finish') stack.push(e.target); continue; }
      for (const e of out.get(id) || []) stack.push(e.target);
    }
    deps.set(M.id, { id: M.id, own, inner, parent: '', depth: 0, members: new Set([M.id, ...own]) });
  }
  // A manager found inside two departments belongs to the first; the validator
  // says the rest. Two departments are never each other's parent, whatever
  // the wiring: one that is already above another cannot go inside it.
  const above = (a, d) => { const seen = new Set(); for (let x = deps.get(d); x && !seen.has(x.id); x = deps.get(x.parent)) { if (x.id === a) return true; seen.add(x.id); } return false; };
  for (const d of deps.values()) {
    for (const id of d.inner) { const c = deps.get(id); if (c && !c.parent && id !== d.id && !above(id, d.id)) c.parent = d.id; }
    d.inner = d.inner.filter(id => deps.get(id)?.parent === d.id);
  }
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

const FRAME_PAD = 26, FRAME_HEAD = 30, LANE = 24, NODE_W = 230, NODE_H = 110;

/** A frame's title: the department's name and its manager ("Mobile · Mobile lead"), once when they are the same word. */
export function frameTitle(person) {
  if (!person) return 'Department';
  const who = shownName(person) || '';
  const dept = (person.department || '').trim() || who || 'Department';
  return !who || dept.toLowerCase() === who.toLowerCase() ? dept : dept + ' · ' + who;
}

export function toFlow(f, { validation, selection, run, readOnly, sizes = {} }) {
  const by = issuesBy(validation);
  const roster = new Map(f.roster.map(r => [r.id, r]));
  const tokensAt = new Map();
  for (const t of run?.tokens || []) {
    if (!tokensAt.has(t.nodeId)) tokensAt.set(t.nodeId, []);
    tokensAt.get(t.nodeId).push(t);
  }
  const nodes = f.nodes.map(n => ({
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
      issues: by.nodes.get(n.id) || [],
      tokens: tokensAt.get(n.id) || [],
      answeredBy: n.type === 'decision' && n.decision.answeredBy ? shownName(roster.get(n.decision.answeredBy)) || '' : '',
      join: n.type === 'join' ? f.nodes.find(x => x.id === n.join.forkId) : null,
    },
  }));

  // Loops (connections back up the flow) run in lanes past the right edge, so
  // they never cut through the steps in between: past the right edge of their
  // own department when both ends are in one (a return stays inside its
  // frame), else past the right edge of the whole flow.
  const deps = departments(f);
  const posOf = new Map(f.nodes.map(n => [n.id, n.position]));
  const sizeOf = (id) => ({ w: sizes[id]?.width || NODE_W, h: sizes[id]?.height || NODE_H });
  const chain = (id) => { const out = []; for (let h = homeOf(deps, id); h && !out.includes(h); h = deps.get(h)?.parent) out.push(h); return out; };
  const commonHome = (a, b) => { const cb = new Set(chain(b)); return chain(a).find(h => cb.has(h)) || ''; };
  const backs = f.edges.filter(e => e.kind === 'flow' && (posOf.get(e.target)?.y ?? 0) < (posOf.get(e.source)?.y ?? 0) - 20)
    .sort((a, b) => (posOf.get(a.source)?.y ?? 0) - (posOf.get(b.source)?.y ?? 0));
  const lanesIn = new Map();   // department id ('' = the whole flow) -> its back edges
  for (const e of backs) {
    const home = commonHome(e.source, e.target);
    if (!lanesIn.has(home)) lanesIn.set(home, []);
    lanesIn.get(home).push(e);
  }
  // Frames, innermost first: each is the box round its members, the frames inside it, and its own lanes.
  const boxes = new Map();
  for (const d of [...deps.values()].sort((a, b) => b.depth - a.depth)) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const take = (ax, ay, bx, by2) => { x0 = Math.min(x0, ax); y0 = Math.min(y0, ay); x1 = Math.max(x1, bx); y1 = Math.max(y1, by2); };
    for (const id of [d.id, ...d.own]) {
      const p = posOf.get(id); if (!p) continue;
      const inner = boxes.get(id);
      if (inner && id !== d.id) { take(inner.x, inner.y, inner.x + inner.w, inner.y + inner.h); continue; }
      const s = sizeOf(id);
      take(p.x, p.y, p.x + s.w, p.y + s.h);
    }
    if (x0 === Infinity) continue;
    const lanes = (lanesIn.get(d.id) || []).length;
    const laneX0 = x1 + 30;
    boxes.set(d.id, { x: x0 - FRAME_PAD, y: y0 - FRAME_PAD - FRAME_HEAD, w: (x1 - x0) + FRAME_PAD * 2 + (lanes ? 30 + lanes * LANE : 0), h: (y1 - y0) + FRAME_PAD * 2 + FRAME_HEAD + 18, laneX0 });
  }
  const lane = new Map();
  for (const [home, list] of lanesIn) {
    if (home && boxes.has(home)) { list.forEach((e, i) => lane.set(e.id, boxes.get(home).laneX0 + i * LANE)); continue; }
    let right = f.nodes.length ? Math.max(...f.nodes.map(n => n.position.x + NODE_W)) : 0;
    for (const b of boxes.values()) right = Math.max(right, b.x + b.w);
    list.forEach((e, i) => lane.set(e.id, right + 40 + i * LANE));
  }
  const frames = [...deps.values()].filter(d => boxes.has(d.id)).sort((a, b) => a.depth - b.depth).map(d => {
    const b = boxes.get(d.id);
    const M = f.nodes.find(n => n.id === d.id);
    const person = roster.get(M.employeeId);
    return {
      id: 'frame:' + d.id,
      type: 'frame',
      position: { x: b.x, y: b.y },
      width: b.w, height: b.h,
      measured: { width: b.w, height: b.h },
      selectable: false, draggable: false, deletable: false, connectable: false, focusable: false,
      zIndex: -20 + d.depth,
      data: { frame: true, managerNodeId: d.id, name: (person && (person.department || person.name)) || 'Department', title: frameTitle(person), depth: d.depth, bad: !person || person.role !== 'manager' },
    };
  });

  const edges = f.edges.map(e => {
    const note = e.kind === 'note';
    return {
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: note ? 'note' : e.sourceHandle,
      targetHandle: note ? 'notein' : 'in',
      type: 'factory',
      selected: selection?.kind === 'edge' && selection.id === e.id,
      deletable: !readOnly && !(e.sourceHandle === 'finish'),
      data: { edge: e, issues: by.edges.get(e.id) || [], used: run ? (run.edgeCounts?.[e.id] || 0) : null, laneX: lane.get(e.id) },
    };
  });
  return { nodes: [...frames, ...nodes], edges, issues: by };
}

// ─── Making and unmaking a manager (the roster's switch and the step's) ───

/** Why a person's manager role cannot be switched off right now ('' when it can). */
export function cannotUnmanage(f, employeeId) {
  const node = f.nodes.find(n => isManagerNode(n) && n.employeeId === employeeId);
  return node ? cannotUnmanageNode(f, node) : '';
}

/** The same question for one manager's node. */
function cannotUnmanageNode(f, node) {
  if (branchesOf(node).length) return 'Remove its branches first: the department still has ' + branchesOf(node).length + (branchesOf(node).length === 1 ? ' branch.' : ' branches.');
  // Without branches its department is its one loop: while steps still sit
  // in its frame it stays a manager too. (A wrong click is taken back with Undo.)
  const held = departments(f).get(node.id)?.own.size || 0;
  if (held) return 'Its department still holds ' + held + (held === 1 ? ' step' : ' steps') + ': take ' + (held === 1 ? 'it' : 'them') + ' out of its frame first (or use Undo if you just switched this on).';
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
  return `${(person && shownName(person)) || 'This manager'}'s node cannot be deleted yet. ${why}`;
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
  return { k: ev.decision === 'allowed' ? 'info' : 'escalate', main: `${ev.employee}: ${ev.toolName} ${what}${by}`, sub };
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
    return j && j.ok ? { ok: true, initial: j } : { ok: false, error: (j && j.error) || 'Could not open this factory.' };
  } catch (err) {
    return { ok: false, error: 'Could not open this factory: ' + String((err && err.message) || err) };
  }
}

/**
 * Make someone a manager, on a draft: the role on the person, a department
 * named after them, Memory "keep", and their step becomes their manager node
 * (or one is added), so the department has its frame at once.
 */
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
  d.nodes.push({ id: genId('n_'), type: 'manager', employeeId, label: '', position: { x: Math.round((right + 320) / 16) * 16, y: Math.round(((dir ? dir.position.y : 0) + 176) / 16) * 16 } });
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
    if (h.type === 'branch-out') lines.push({ k: 'handoff', main: `${h.by ? person(h.by) : managerAt(h.nodeId)} sent ${h.name || h.branch} out (round ${h.round})`, sub: h.message || '' });
    if (h.type === 'branch-back' && h.escalated) { lines.push({ k: 'escalate', main: `${h.name || h.branch} escalated to ${managerAt(h.nodeId)} in round ${h.round}`, sub: h.reason || '' }); out.quietEscalate = true; }
    if (h.type === 'branch-back' && !h.escalated) lines.push({ k: 'info', main: `${h.name || h.branch} came back to ${managerAt(h.nodeId)} (round ${h.round})`, sub: h.from ? 'Handed back by ' + h.from : h.after ? 'After ' + h.after : '' });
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
