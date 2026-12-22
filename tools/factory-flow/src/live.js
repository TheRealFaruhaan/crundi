// The live run on the canvas (docs/build/redesign-7a.md 3.4.2, 3.4.3): what
// each node, frame and edge says about the run at the point shown. Plain JS
// (node runs it in scripts/test-factory-flow-convert.mjs).
//
// When the server sends the run's `view` (capability 'factory-run-view', D3)
// its words and states are used as they are, so the web and Android say the
// same; without it (an older server, or the replay) the same things are
// worked out here from the run, as before.
import { branchesIn, rosterOf } from '../../../src/factory-engine.js';
import { shownName, shownLabel, branchesOf, branchTree } from '../../../src/factory-model.js';
import { departments, deptName } from './convert.js';

/** The statuses in which a run is live: its timers run. */
export const LIVE = new Set(['starting', 'running', 'waiting']);

/** The one time format of every flow screen (F29): a 24-hour "14:02". */
export function hhmm(at) {
  const d = new Date(at);
  if (isNaN(d)) return '';
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "14:02" today, else "12 Dec 14:02": a moment further back, in the same format. */
export function dayTime(at, now = Date.now()) {
  const d = new Date(at);
  if (isNaN(d)) return '';
  const n = new Date(now);
  const today = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  return (today ? '' : d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ') + hhmm(d);
}

/**
 * When each node was last handed off from, and when each token came to the
 * node it is at, from the journal folded event by event (recs[i] = the run
 * after i events).
 *   handedAt  Map nodeId -> ISO time of its last handoff
 *   arrived   Map tokenId+'@'+nodeId -> ISO time it got there
 *   hot       Set of edge ids taken by the last event that took any (the hot path)
 */
export function timesOf(events, recs, n = events.length) {
  const handedAt = new Map(), arrived = new Map();
  let hot = new Set();
  for (let i = 0; i < n; i++) {
    const a = recs[i] && recs[i].state, b = recs[i + 1] && recs[i + 1].state, at = events[i] && events[i].at;
    if (!b) continue;
    const had = a ? a.history.length : 0;
    for (const h of b.history.slice(had)) if (h.type === 'handoff' && h.nodeId) handedAt.set(h.nodeId, at);
    const before = new Set(a ? a.tokens.map(t => t.id + '@' + t.nodeId) : []);
    for (const t of b.tokens) { const k = t.id + '@' + t.nodeId; if (!before.has(k) || !arrived.has(k)) arrived.set(k, at); }
    const ca = (a && a.edgeCounts) || {}, cb = b.edgeCounts || {};
    const took = Object.keys(cb).filter(id => (cb[id] || 0) > (ca[id] || 0));
    if (took.length) hot = new Set(took);
  }
  return { handedAt, arrived, hot };
}

const STATUS_WORDS = { work: 'Working', answer: 'Deciding', ask: 'Waiting for your answer', join: 'Waiting for the other branches', wait: 'Waiting', delegated: 'Waiting on a job', finished: 'Finished' };

/**
 * How a run that is over ended, in one word for the bar, the Director's frame
 * and its node (F91, F173): the outcome's ("Discarded", not "Finished"); ''
 * while it is not over or ended without an outcome.
 */
export function endWordOf(run) {
  if (!run) return '';
  const how = run.outcome && run.outcome.how;
  const w = { merged: 'Merged', auto: 'Merged', kept: 'Kept on its branch', discarded: 'Discarded', undone: 'Merge undone' }[how] || '';
  if (w && ['finished', 'stopped', 'merged', 'kept', 'discarded'].includes(run.status)) return w;
  return { merged: 'Merged', kept: 'Kept on its branch', discarded: 'Discarded' }[run.status] || '';
}

/**
 * Everything the canvas shows about the run:
 *   nodes   Map nodeId -> { dot, since, sub, subTone, tick, notStarted, tag, branches }
 *   frames  Map managerNodeId -> { sub, tone } (and 'director')
 *   edges   Map edgeId -> { hot, used, chip, liveLabel }
 *   out, returns  the "Out now" and "Returns to read" card's rows
 * state: the folded run at the point shown; run: the server's summary (live
 * only); live: the point shown is now and the run is going.
 */
export function liveDecor({ f, state, run = null, live = false, times, view = null }) {
  const nodes = new Map(), frames = new Map(), edges = new Map();
  const byId = new Map(f.nodes.map(n => [n.id, n]));
  const roster = new Map(f.roster.map(r => [r.id, r]));
  const deps = departments(f);
  const tree = branchTree(f);
  const going = live && run && LIVE.has(run.status);
  const tokens = live && run ? run.tokens || [] : state.tokens;
  // Reached: handed off from, or an edge into it or out of it taken (a decision, a join, an Ask me).
  const visited = new Set(state.history.filter(h => h.type === 'handoff').map(h => h.nodeId));
  for (const e of f.edges) if (((state.edgeCounts || {})[e.id] || 0) > 0) { visited.add(e.source); visited.add(e.target); }
  const finished = new Map();
  state.history.forEach(h => { if (h.type === 'handoff' && h.finish) finished.set(h.nodeId, times.handedAt.get(h.nodeId) || ''); });
  let seats = [];
  try { seats = branchesIn(state); } catch { seats = []; }
  const seatOf = new Map(seats.map(s => [s.nodeId, s]));
  const returns = state.returns || {};
  const nameOf = (id) => shownName(roster.get(id)) || id || '';
  const labelOf = (id) => { const n = byId.get(id); return (n && (shownLabel(n) || nameOf(rosterOf(n)))) || ''; };

  // From the server's view, when there is one: its tree rows by the node they point at.
  const rows = new Map();
  for (const r of (view && view.tree) || []) if (r && r.target && r.target.nodeId && !rows.has(r.target.nodeId)) rows.set(r.target.nodeId, r);

  for (const n of f.nodes) {
    const here = tokens.filter(t => t.nodeId === n.id && !t.job);
    const seat = seatOf.get(n.id);
    const row = rows.get(n.id);
    const x = { dot: '', since: 0, sub: null, subTone: '', tick: false, notStarted: false, tag: '' };
    if (row && row.state) {
      x.dot = row.state.dot === 'ok' ? 'done' : row.state.dot || '';
      x.since = going && row.state.since ? row.state.since : 0;
      x.tick = !!row.state.tick;
      x.sub = row.sub || null;
      x.subTone = row.subTone || '';
      x.notStarted = row.state.dot === '' && !row.state.tick && !here.length;
    } else {
      const t = here[0];
      const arrivedAt = t ? times.arrived.get(t.id + '@' + n.id) : '';
      const emp = t && live && run ? (run.employees || {})[t.employeeId || rosterOf(n)] : null;
      if (t) {
        const blocked = !!t.blocked;
        const asking = t.status === 'ask';
        const waiting = blocked || asking || !!t.waitingForPc;
        x.dot = waiting ? 'warn' : t.status === 'join' ? 'parked' : t.status === 'finished' ? 'done' : 'live';
        x.since = going && arrivedAt && t.status !== 'finished' ? Date.parse(arrivedAt) : 0;
        x.subTone = waiting ? 'warn' : '';
        x.sub = blocked ? 'Needs your permission' : t.waitingForPc ? 'Waiting for ' + t.waitingForPc : asking ? 'Waiting for your answer'
          : emp && emp.held ? 'Held by the Director' : emp && emp.activity && emp.activity.text ? emp.activity.text : STATUS_WORDS[t.status] || '';
      } else if (visited.has(n.id)) {
        x.dot = 'done';
        x.tick = true;
        const at = times.handedAt.get(n.id);
        x.sub = finished.has(n.id) ? 'Finished' + (at ? ' ' + hhmm(at) : '') : at ? 'Back ' + hhmm(at) : 'Done';
      } else {
        x.dot = 'idle';
        x.notStarted = true;
      }
      if (seat) {
        const outN = seat.list.filter(b => b.out).length;
        const words = [`${outN} of ${seat.list.length} out`, seat.unread ? `${seat.unread} unread` : ''].filter(Boolean).join(', ');
        if (t && (t.status === 'idle' || t.status === 'delegated')) { x.sub = words; x.dot = 'live'; }
        else if (t && outN) x.sub = (x.sub ? x.sub + ', ' : '') + words;
      }
    }
    if (seat) x.branches = seat.list.map(b => ({ id: b.id, name: b.name, out: b.out, round: b.round }));
    if (n.type === 'decision') {
      const loop = f.edges.find(e => e.source === n.id && e.maxRounds > 0);
      if (loop) x.tag = `${Math.min((state.edgeCounts || {})[loop.id] || 0, loop.maxRounds)} / ${loop.maxRounds}`;
    }
    nodes.set(n.id, x);
  }

  // Departments: their frame's line, and the closed department's dot and words.
  // Without the view: at work first, then finished only when its manager's last turn was its Finish (not an escalation,
  // nor a finish of an earlier round; F266); not started until its manager took a turn; else the frame keeps its own line.
  const turnOf = (id) => state.history.filter(h => h.nodeId === id && (h.type === 'handoff' || h.type === 'escalate')).at(-1);
  const deptRows = new Map(((view && view.departments) || []).map(d => [d.nodeId, d]));
  for (const d of deps.values()) {
    const v = deptRows.get(d.id);
    const seat = seatOf.get(d.id);
    let sub = '', tone = '';
    if (v) {
      const words = { 'not-started': 'Not started', out: `Out, round ${v.round || 1}`, working: 'Working', waiting: `Out, round ${v.round || 1}`, finished: 'Finished' + (v.finishedAt ? ' ' + hhmm(v.finishedAt) : ''), after: 'Finished' + (v.finishedAt ? ' ' + hhmm(v.finishedAt) : '') + (v.after && v.after.label ? ', then ' + v.after.label : ''), stopped: 'Stopped', escalated: `Escalated in round ${v.round || 1}` };
      sub = words[v.state] || '';
      tone = v.state === 'escalated' ? 'warn' : v.state === 'not-started' ? 'idle' : '';
    } else if (seat && seat.list.some(b => b.out)) {
      // Its own round: the round of its parent's branch it is out in.
      const m = tree.managers.get(d.id);
      const up = m && m.parent ? seatOf.get(m.parent) : null;
      const mine = up && up.list.find(b => b.id === m.parentBranch);
      sub = `Out, round ${(mine && mine.round) || 1}`;
    } else if (tokens.some(t => t.nodeId === d.id)) sub = 'Working';
    else if (turnOf(d.id)?.finish) {
      const at = finished.get(d.id);
      const fin = f.edges.find(e => e.source === d.id && e.sourceHandle === 'finish');
      const onward = fin && byId.get(fin.target) && byId.get(fin.target).type !== 'manager' ? labelOf(fin.target) : '';
      sub = 'Finished' + (at ? ' ' + hhmm(at) : '') + (onward ? ', then ' + onward : '');
    } else if (!turnOf(d.id)) { sub = 'Not started'; tone = 'idle'; }
    frames.set(d.id, { sub, tone });
  }
  // A run that is over: its frame and the Director's node say how it ended, as the bar does (F91).
  const ended = live && run ? endWordOf(run) : '';
  frames.set('director', { sub: ended || (view && view.line) || '', tone: ended ? '' : (view && view.lineTone) || '' });
  if (ended && tree.director && nodes.has(tree.director)) { const x = nodes.get(tree.director); x.sub = ended; x.subTone = ''; }

  // Edges: used, the hot path, branch rounds and returns not read yet.
  for (const e of f.edges) {
    if (e.kind === 'note') continue;
    const s = byId.get(e.source), t = byId.get(e.target);
    const x = { hot: times.hot.has(e.id), used: (state.edgeCounts || {})[e.id] || 0, chip: null, liveLabel: null };
    if (e.sourceHandle === 'finish' && finished.has(e.source)) x.used = Math.max(1, x.used);
    const br = branchesOf(s).find(b => b.id === e.sourceHandle);
    if (br) {
      const seat = seatOf.get(s.id);
      const b = seat && seat.list.find(z => z.id === br.id);
      if (b && b.round) x.chip = { dot: b.out ? 'live' : 'done', round: b.round };
    }
    if (t && t.type === 'manager' && returns[t.id] && e.sourceHandle !== 'finish' && !br) {
      // A return waiting to be read: "Tokens back, unread".
      const at = tree.nodeBranch.get(e.source);
      const r = at && at.home === t.id && returns[t.id].find(z => z.branch === at.id);
      if (r) { x.liveLabel = (r.name || r.branch) + ' back, unread'; x.chip = { dot: 'unread', round: 0 }; }
    }
    if (e.maxRounds > 0 && !br) x.roundsUsed = Math.min(x.used, e.maxRounds);
    edges.set(e.id, x);
  }

  // A run that is not moving (crashed, paused, stopped, finished; Android's `moving`): no green anywhere, neither a
  // step's dot, a branch's chip, nor the hot path (F238). Where someone was stays marked, hollow.
  if (live && run && ['crashed', 'paused', 'stopped', 'finished'].includes(run.status)) {
    for (const x of nodes.values()) if (x.dot === 'live') x.dot = 'parked';
    for (const x of edges.values()) { x.hot = false; if (x.chip && x.chip.dot === 'live') x.chip = { ...x.chip, dot: 'parked' }; }
  }

  // The card: Out now and Returns to read.
  let out = [], back = [];
  if (view && Array.isArray(view.out)) {
    out = view.out.map(o => ({ key: o.home + '|' + o.branch, nodeId: o.home, name: o.name, dept: o.dept, round: o.round, of: o.of, words: o.words || o.step || '', tone: o.tone || '', since: going && o.since ? o.since : 0 }));
  } else {
    for (const s of seats) {
      const M = byId.get(s.nodeId);
      const dept = M && M.employeeId ? deptName(roster.get(M.employeeId)) : '';
      for (const b of s.list.filter(z => z.out)) {
        const ts = tokens.filter(t => t.branch && t.branch.home === s.nodeId && t.branch.id === b.id);
        const where = [...new Set(ts.map(t => labelOf(t.nodeId)).filter(Boolean))].join(', ');
        const waiting = ts.some(t => t.status === 'ask' || t.blocked);
        const first = ts.map(t => times.arrived.get(t.id + '@' + t.nodeId)).filter(Boolean).sort()[0];
        out.push({ key: s.nodeId + '|' + b.id, nodeId: ts[0] ? ts[0].nodeId : s.nodeId, name: b.name, dept, round: b.round, of: 0, words: waiting ? where + ' waits for you' : where, tone: waiting ? 'warn' : '', since: going && first ? Date.parse(first) : 0 });
      }
    }
  }
  if (view && Array.isArray(view.returns)) {
    back = view.returns.map(r => ({ key: r.home + '|' + r.branch + '|' + (r.at || ''), nodeId: r.home, name: r.name, what: r.what || 'back', words: r.words || '', at: r.at || '', reading: !!r.reading }));
  } else {
    for (const [home, list] of Object.entries(returns)) {
      const M = byId.get(home);
      const who = M ? (M.employeeId ? nameOf(M.employeeId) : 'the Director') : '';
      list.forEach((r, i) => back.push({ key: home + '|' + (r.branch || i) + '|' + i, nodeId: home, name: r.name || r.branch || 'A branch', what: 'back', words: 'queued for ' + who, at: '', reading: false }));
    }
  }
  return { nodes, frames, edges, out, returns: back };
}
