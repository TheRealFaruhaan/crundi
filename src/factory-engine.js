/**
 * factory-engine.js — where control goes next. Pure: no I/O, no clocks.
 *
 * The runner owns processes, git and disk; this module owns the rules. Every
 * entry point takes a run state and returns a NEW state plus a list of effects
 * for the runner to carry out in order. A rejected handoff returns ok:false
 * and leaves the state untouched, so an employee can be told what is missing
 * and simply try again.
 *
 * ─── Tokens ───
 *
 * Control is a token sitting somewhere in the graph:
 *   work     at an agent node; that employee is working
 *   answer   at a decision answered by someone other than whoever arrived;
 *            that person is asked just the question(s)
 *   ask      at an Ask me node; waiting on the human
 *   join     parked at a Join until its sibling branches arrive
 *   idle     a manager's seat, waiting while its branches are out
 *
 * Outside any fan-out there is exactly one token. A pick-many decision
 * replaces it with one token per picked branch (each in its own workspace when
 * there is more than one), and the matching Join merges them back into one.
 *
 * ─── Handoff payload ───
 *
 *   { summary, answers: { <decisionId>: 'yes'|'no'|<optionId>|[<optionIds>] },
 *     notes: { <edgeId or note-target nodeId>: text }, finish?, escalate? }
 *
 * Decisions are answered by the agent in front of them (walking through a
 * chain of decisions), unless decision.answeredBy names someone else. After a
 * Join nobody is "in front", so every decision there is asked separately (the
 * validator insists those name an answerer).
 *
 * ─── Ending ───
 *
 * A limited edge that has used its rounds is not followed: the token escalates
 * to the Director instead. Crossing it again from a Director handoff is allowed
 * once more; after that the path is closed and the Director must Finish or talk
 * to the person. Repeating the same answers on an unchanged tree three times
 * escalates too (no progress), and maxHandoffs stops the run for the human.
 *
 * ─── Managers and branches (docs/factory-branches.md) ───
 *
 * A manager node (the Director's, or a manager's own) with branches works
 * differently from a node with the single "out":
 *   - its token is its SEAT and stays on the node. A handoff with
 *     send: [{ branch, message }] puts one new token on each named branch;
 *     they run at the same time, each its own loop, and the seat goes idle.
 *     Each round of a branch works in its own workspace, cut from its
 *     manager's, exactly as the branches of a fan-out do: work going on at
 *     the same time never shares a folder.
 *   - a branch token that comes back to the node it left is consumed: its
 *     workspace is merged into its manager's (a conflict is told to the
 *     manager with the return; the branch is kept) and it becomes a RETURN. An idle seat is woken with it at once; a seat that is
 *     busy (mid-turn, or waiting on a job) finds it in run.returns, in the
 *     order the returns came, and gets the next one after its own handoff.
 *     Returns live in the state, so they survive a restart and are delivered
 *     once.
 *   - finish is refused while a branch is out or a return is unread. The
 *     Director's Finish ends the run; a manager's Finish follows its "finish"
 *     edge to its own manager, where its seat token is that branch's return,
 *     or (phase 7a) on to a step of its parent's branch: the seat token goes
 *     on as that branch's token, the department is marked done for its round
 *     (deptDone), and a route back into the manager starts its next round
 *     (deptRounds; the loop counts of the nodes inside it start afresh).
 *   - an escalation inside a branch goes to the branch's own manager (the
 *     nearest one), as a return marked as an escalation; a manager's own
 *     escalation goes to its manager, and takes its department's work back.
 * A node without branches is untouched by all this: a factory from before
 * branches runs, and its journal replays, exactly as it did.
 *
 * Spec: specs/factory.md §2.4, §3 (runtime).
 */

import { normalizeFactory, MANAGER_ID, branchesOf, rosterOfNode, branchTree, shownFactory } from './factory-model.js';

const NO_PROGRESS_REPEATS = 3;
const MANAGER_REOPEN_LIMIT = 2;
const HISTORY_MAX = 2000;
const TEXT_MAX = 20_000;

// ─── Small helpers ───

const clone = (o) => (typeof structuredClone === 'function' ? structuredClone(o) : JSON.parse(JSON.stringify(o)));
const text = (v) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, TEXT_MAX);
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));

function index(f) {
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const roster = new Map(f.roster.map(r => [r.id, r]));
  const outEdge = new Map();
  const notesFrom = new Map();
  for (const e of f.edges) {
    if (e.kind === 'note') {
      if (!notesFrom.has(e.source)) notesFrom.set(e.source, []);
      notesFrom.get(e.source).push(e);
    } else outEdge.set(e.source + '|' + e.sourceHandle, e);
  }
  // The Director's node: the manager node that names nobody.
  const manager = f.nodes.find(n => n.type === 'manager' && !n.employeeId) || f.nodes.find(n => n.type === 'manager');
  const joinOf = new Map(f.nodes.filter(n => n.type === 'join').map(n => [n.join.forkId, n]));
  let tree = null;
  return { f, nodes, roster, outEdge, notesFrom, manager, joinOf, get tree() { return tree || (tree = branchTree(f)); } };
}

/** Roster id of the person at an agent node. */
export function rosterOf(node) {
  return rosterOfNode(node);
}

function nameOf(ix, rosterId) {
  return ix.roster.get(rosterId)?.name || (rosterId === MANAGER_ID ? 'Director' : rosterId || 'someone');
}

function nodeLabel(ix, node) {
  if (!node) return '?';
  if (node.label) return node.label;
  if (node.type === 'employee' || node.type === 'manager') return nameOf(ix, rosterOf(node));
  return node.type;
}

function handleLabel(node, h) {
  if (node.type === 'decision') {
    if (h === 'none') return 'none of these';
    if (h === 'yes' || h === 'no') return h;
    return node.decision.options.find(o => o.id === h)?.label || h;
  }
  if (node.type === 'ask') return node.ask.replies.find(r => r.id === h)?.label || h;
  return h;
}

// ─── Create ───

/**
 * A new run, with its token at Start. Call start() to get the first effects.
 * The factory is snapshotted into the run: later edits never reach it.
 */
export function createRun({ id, project, factory, task, now = '', v = 1 }) {
  // v: the journal version the run was started under (factory-journal.js).
  // From version 2 the run's own copy of the factory reads the old default
  // words as today's (the top person "Manager", its node, the old default
  // persona: shownFactory), so everyone in the run reads "Director"; the
  // stored factory is not touched. A version 1 run is made exactly as it
  // always was, and carries no v.
  const f = v >= 2 ? shownFactory(normalizeFactory(factory)) : normalizeFactory(factory);
  const start = f.nodes.find(n => n.type === 'start');
  return {
    id,
    ...(v >= 2 ? { v } : {}),
    project,
    task: text(task),
    snapshot: f,
    status: 'starting',
    createdAt: now,
    updatedAt: now,
    seq: 0,
    tokens: [{ id: 't0', nodeId: start ? start.id : '', ws: 'main', path: [], status: 'moving' }],
    groups: {},
    workspaces: { main: { id: 'main', parent: null, name: 'main' } },
    edgeCounts: {},
    exhausted: {},
    lastPicks: {},
    inbox: {},
    handoffs: 0,
    fingerprints: {},
    history: [],
    outcome: null,
    ledger: { seq: 0, items: [] },
  };
}

/** Move the token off Start: the Director gets the task. */
export function start(run) {
  const r = clone(run);
  const ix = index(r.snapshot);
  const ctx = newCtx(r, ix, { from: null, summary: '', payload: {} });
  const t = r.tokens[0];
  const e = t && ix.outEdge.get(t.nodeId + '|out');
  if (!e) return { ok: false, error: 'This factory has no way from Start to the Director.' };
  traverse(ctx, t, e, null);
  if (ctx.errors.length) return { ok: false, error: ctx.errors.join('\n') };
  r.status = 'running';
  log(r, { type: 'start' });
  return { ok: true, run: r, effects: ctx.effects };
}

// ─── Requirements: what a person must answer to hand off ───

/**
 * What the token's current person has to provide, as a tree the prompt
 * builder can print. Decisions down every branch are included, each marked
 * with the answer that leads to it, because which ones apply depends on the
 * answers given.
 */
export function requirements(run, tokenId) {
  const ix = index(run.snapshot);
  const t = run.tokens.find(x => x.id === tokenId);
  if (!t) return null;
  if (t.delegate) return { mode: 'delegate', who: t.delegate.employeeId, canFinish: false, route: null, noteTargets: [], task: t.delegate.task };
  const node = ix.nodes.get(t.nodeId);
  // A manager waiting for its branches may still send another one out:
  // what it could send is described the same way, marked as waiting.
  const waiting = t.status === 'idle' && branchesOf(node).length > 0;
  if (t.status === 'work' || waiting) {
    const who = rosterOf(node);
    const out = ix.outEdge.get(node.id + '|out');
    return {
      mode: 'work',
      ...(waiting ? { waiting: true } : {}),
      who,
      canFinish: node.type === 'manager',
      ...finishToOf(ix, node),
      ...(branchesOf(node).length ? { branches: branchList(run, ix, t, node) } : {}),
      route: out ? describeEdge(run, ix, out, who, new Set()) : null,
      noteTargets: (ix.notesFrom.get(node.id) || []).map(e => ({
        key: e.target, edgeId: e.id, label: e.noteLabel || '', to: nameOf(ix, rosterOf(ix.nodes.get(e.target))),
      })),
    };
  }
  if (t.status === 'answer') {
    return { mode: 'answer', who: t.answerer, canFinish: false, route: describeDecision(run, ix, node, t.answerer, new Set()), noteTargets: [] };
  }
  return null;
}

/** Where a manager's Finish leads when it leads on, not back to its parent (phase 7a): { finishTo } or nothing. */
function finishToOf(ix, node) {
  if (node.type !== 'manager' || !node.employeeId) return {};
  const parent = ix.tree.managers.get(node.id)?.parent;
  const fin = ix.outEdge.get(node.id + '|finish');
  if (!parent || !fin || fin.target === parent) return {};
  return { finishTo: { nodeId: fin.target, label: nodeLabel(ix, ix.nodes.get(fin.target)), then: nodeLabel(ix, ix.nodes.get(parent)) } };
}

/**
 * A manager's branches as it stands: which are out (and on which round),
 * and how many returns wait to be read. Also for the run view.
 */
function branchList(run, ix, seat, node) {
  const { out, unread } = branchState(run, node, seat.id);
  return {
    unread: unread.length,
    list: branchesOf(node).map(b => {
      const first = ix.outEdge.get(node.id + '|' + b.id);
      const live = out.filter(x => x.branch.id === b.id);
      return {
        id: b.id,
        name: b.name || b.id,
        to: first ? nodeLabel(ix, ix.nodes.get(first.target)) : '',
        out: live.length > 0,
        round: (run.branchRounds || {})[node.id + '|' + b.id] || 0,
        // Its last round was stopped (its manager escalated), not returned.
        ...(!live.length && (run.branchStopped || {})[node.id + '|' + b.id] ? { stopped: true } : {}),
        // Its last round ended with an escalation to this manager: it did not come back with its work done.
        ...(!live.length && (run.branchEscalated || {})[node.id + '|' + b.id] ? { escalated: true } : {}),
        requireNote: !!(first && first.requireNote),
        noteLabel: first ? first.noteLabel || '' : '',
        edgeId: first ? first.id : '',
        // The decisions answered by whoever sends it out, as for any route.
        route: first ? describeEdge(run, ix, first, rosterOf(node), new Set()) : null,
      };
    }),
  };
}

/** Every manager seat in the run with its branches, for the run view and the prompts. */
export function branchesIn(run) {
  const ix = index(run.snapshot);
  const out = [];
  for (const t of run.tokens) {
    const node = ix.nodes.get(t.nodeId);
    if (t.delegate || !node || node.type !== 'manager' || !branchesOf(node).length) continue;
    if (t.status !== 'work' && t.status !== 'idle' && t.status !== 'delegated' && t.status !== 'finished') continue;
    out.push({ nodeId: node.id, rosterId: rosterOf(node), tokenId: t.id, status: t.status, ...branchList(run, ix, t, node) });
  }
  return out;
}

/**
 * The departments whose Finish has led on (phase 7a): each finished one, its
 * round, and where its parent's branch stands now. For the recovery
 * overview, the Director's status and the run view. [] in a run without.
 */
export function departmentsOnward(run) {
  if (!run.deptDone && !run.deptRounds) return [];
  const ix = index(run.snapshot);
  const out = [];
  for (const id of new Set([...Object.keys(run.deptDone || {}), ...Object.keys(run.deptRounds || {})])) {
    const node = ix.nodes.get(id), m = ix.tree.managers.get(id);
    if (!node || !m) continue;
    const who = rosterOf(node);
    const name = ix.roster.get(who)?.department || nodeLabel(ix, node);
    const done = run.deptDone && run.deptDone[id];
    const on = done ? run.tokens.find(t => t.branch && t.branch.home === m.parent && t.branch.id === m.parentBranch && !t.delegate) : null;
    out.push({ nodeId: id, name, manager: nameOf(ix, who), round: (run.deptRounds && run.deptRounds[id]) || 1, finished: !!done,
      onAt: on ? nodeLabel(ix, ix.nodes.get(on.nodeId)) : '', parent: m.parent, parentBranch: m.parentBranch });
  }
  return out;
}

function branchState(r, node, seatId) {
  return {
    out: r.tokens.filter(x => x.branch && x.branch.home === node.id && x.branch.seat === seatId),
    unread: (r.returns && r.returns[node.id]) || [],
  };
}

/** What a handoff at a manager node with branches asks for: { sends } or { error }. */
function checkBranchHandoff(r, ix, t, node, p, waiting = false) {
  const all = branchesOf(node);
  const { out, unread } = branchState(r, node, t.id);
  const label = (b) => `"${b.name || b.id}"`;
  const outIds = [...new Set(out.map(x => x.branch.id))];
  const outNames = outIds.map(id => label(all.find(b => b.id === id) || { id })).join(', ');
  const raws = Array.isArray(p.send) ? p.send : p.send == null || p.send === '' ? [] : [p.send];
  if (p.finish) {
    if (raws.length) return { error: 'Finish, or send branches out: not both in one handoff.' };
    if (outIds.length) return { error: `You cannot finish while a branch is out: ${outNames}. Hand off with only a summary to wait for ${outIds.length === 1 ? 'it' : 'them'}, or message the people in ${outIds.length === 1 ? 'it' : 'them'} (factory_message).` };
    if (unread.length) return { error: `${unread.length === 1 ? 'A branch has' : unread.length + ' branches have'} come back and you have not read ${unread.length === 1 ? 'it' : 'them'} yet (${unread.map(x => label(x)).join(', ')}). Hand off without finish to read ${unread.length === 1 ? 'it' : 'them'} first.` };
    return { sends: [] };
  }
  const sends = [];
  for (const raw of raws) {
    const want = typeof raw === 'string' ? raw : raw && typeof raw === 'object' ? raw.branch : '';
    const s = String(want || '').trim().toLowerCase();
    const b = all.find(x => x.id.toLowerCase() === s) || all.find(x => (x.name || '').toLowerCase() === s);
    if (!b) return { error: `"${want}" is not one of your branches. Your branches: ${all.map(label).join(', ')}.` };
    if (unread.some(x => x.branch === b.id)) return { error: `The branch ${label(b)} has come back and you have not read its return yet. Hand off without sending it (only a summary, or other branches) to read it first.` };
    if (outIds.includes(b.id)) return { error: `The branch ${label(b)} is still out. Wait for it to come back before sending it out again (hand off with only a summary to wait).` };
    if (sends.some(x => x.branch.id === b.id)) return { error: `The branch ${label(b)} is named twice in send.` };
    if (!ix.outEdge.get(node.id + '|' + b.id)) return { error: `The branch ${label(b)} leads nowhere in this factory.` };
    sends.push({ branch: b, message: text(raw && typeof raw === 'object' ? raw.message : '').trim() });
  }
  if (!sends.length && waiting) return { error: `You are already waiting for ${outNames}; you are woken when one comes back. To start another branch meanwhile, name it in send.` };
  if (!sends.length && !outIds.length && !unread.length) {
    return { error: `None of your branches is out and nothing is waiting for you. Send one out (send: [{ branch, message }]; your branches: ${all.map(label).join(', ')}) or finish (finish: true).` };
  }
  return { sends };
}

function describeEdge(run, ix, e, who, seen) {
  const target = ix.nodes.get(e.target);
  const item = { edgeId: e.id, requireNote: e.requireNote, noteLabel: e.noteLabel || '', maxRounds: e.maxRounds, used: run.edgeCounts[e.id] || 0 };
  // "None of these" straight into its Join passes through: say where it goes on to.
  if (target && target.type === 'join' && e.sourceHandle === 'none') {
    const on = ix.outEdge.get(target.id + '|out');
    if (on) return { ...describeEdge(run, ix, on, null, seen), requireNote: e.requireNote || on.requireNote };
  }
  if (target && target.type === 'decision' && (target.decision.answeredBy || who) === who && !seen.has(target.id)) {
    item.decision = describeDecision(run, ix, target, who, seen).decision;
  } else {
    item.to = describeTarget(ix, target, who);
  }
  return item;
}

function describeDecision(run, ix, node, who, seen) {
  const s = new Set(seen); s.add(node.id);
  const d = node.decision;
  const handles = d.kind === 'yesno' ? ['yes', 'no'] : d.kind === 'many' ? [...d.options.map(o => o.id), 'none'] : d.options.map(o => o.id);
  return {
    decision: {
      id: node.id,
      kind: d.kind,
      question: d.question,
      label: node.label,
      options: d.kind === 'yesno' ? [] : d.options.map(o => ({ id: o.id, label: o.label })),
      lastPicks: d.kind === 'many' ? (run.lastPicks[node.id] || null) : null,
      review: !!d.review,
      branches: handles.map(h => {
        const e = ix.outEdge.get(node.id + '|' + h);
        return { answer: h, label: handleLabel(node, h), next: e ? describeEdge(run, ix, e, who, s) : null };
      }),
    },
  };
}

function describeTarget(ix, node, who) {
  if (!node) return { type: 'missing' };
  if (node.type === 'decision') return { type: 'decision', nodeId: node.id, label: nodeLabel(ix, node), answeredBy: nameOf(ix, node.decision.answeredBy || who) };
  if (node.type === 'employee' || node.type === 'manager') return { type: node.type, nodeId: node.id, label: nodeLabel(ix, node), name: nameOf(ix, rosterOf(node)) };
  return { type: node.type, nodeId: node.id, label: nodeLabel(ix, node) };
}

// ─── Handoff ───

/**
 * A person has finished their step.
 * @param {object} run
 * @param {string} tokenId
 * @param {object} payload   see the header
 * @param {{ treeHash?: string, caps?: { maxHandoffs?: number } }} [meta]
 */
export function handoff(run, tokenId, payload, meta = {}) {
  const r = clone(run);
  const ix = index(r.snapshot);
  const t = r.tokens.find(x => x.id === tokenId);
  // A manager waiting for its branches (idle) may still send another one
  // out: the person asked it to, or a tick made it look. Nothing else.
  const waiting = !!t && t.status === 'idle';
  if (!t || (t.status !== 'work' && t.status !== 'answer' && !waiting)) return { ok: false, error: 'There is nothing waiting on you right now.' };
  const p = payload && typeof payload === 'object' ? payload : {};
  if (t.delegate) return finishDelegate(r, ix, t, p, meta);
  const node = ix.nodes.get(t.nodeId);
  const who = t.status === 'answer' ? t.answerer : rosterOf(node);
  // The Director deciding, in either mode: it may reopen a used-up loop and
  // cannot escalate to itself. Only a working Director can finish.
  const isManager = who === MANAGER_ID;
  // At a manager node (the Director's or a manager's own), and whether it
  // has branches: then its token is a seat that sends branches out.
  const atManagerNode = (t.status === 'work' || waiting) && node.type === 'manager';
  const branched = atManagerNode && branchesOf(node).length > 0;
  const summary = text(p.summary).trim();
  if (!summary && !p.escalate) return { ok: false, error: 'Write a short summary of what you did (summary).' };
  if (p.answers != null && (typeof p.answers !== 'object' || Array.isArray(p.answers))) return { ok: false, error: 'answers must be an object keyed by decision id.' };
  if (p.notes != null && (typeof p.notes !== 'object' || Array.isArray(p.notes))) return { ok: false, error: 'notes must be an object keyed by id.' };

  const from = { nodeId: node.id, rosterId: who, name: nameOf(ix, who), label: nodeLabel(ix, node) };
  const ctx = newCtx(r, ix, { from, summary, payload: p, isManager });

  // Escalation: straight to the Director, with the reason.
  if (p.escalate) {
    if (isManager) return { ok: false, error: 'You are the Director; there is nobody to escalate to. Finish, or talk to the person in this chat.' };
    r.handoffs++;
    log(r, { type: 'escalate', nodeId: node.id, by: who, reason: text(p.escalate) });
    escalateToken(ctx, t, `${from.name} escalated: ${text(p.escalate)}`);
    return finishCtx(r, ctx);
  }

  // Unknown note keys are a mistake worth pointing out.
  const allowedNotes = new Set(r.snapshot.edges.filter(e => e.requireNote).map(e => e.id));
  if (t.status === 'work' || waiting) for (const e of ix.notesFrom.get(node.id) || []) { allowedNotes.add(e.id); allowedNotes.add(e.target); }
  for (const k of Object.keys(p.notes || {})) {
    if (!allowedNotes.has(k)) return { ok: false, error: `notes.${k} is not a note you can leave here. Use the keys listed in your instructions.` };
  }

  // Branches: what is sent out, and whether a finish is allowed yet.
  let sends = [];
  if (branched) {
    const pre = checkBranchHandoff(r, ix, t, node, p, waiting);
    if (pre.error) return { ok: false, error: pre.error };
    sends = pre.sends;
  } else if ((Array.isArray(p.send) ? p.send.length : p.send) && ix.tree.uses) {
    // (In a factory without managers or branches a stray field is ignored,
    // as it always was: an old journal must replay as it did.)
    return { ok: false, error: 'There are no branches to send out from here; leave send out.' };
  }

  // The review ledger: findings filed, fixed, verified, reopened.
  const lerr = applyLedger(r, who, p);
  if (lerr) return { ok: false, error: lerr };

  r.handoffs++;
  const capHandoffs = meta.caps?.maxHandoffs || r.snapshot.settings.caps.maxHandoffs;

  // No progress: same step, same answers, same tree, again and again.
  if (t.status === 'work' && !isManager && !atManagerNode && meta.treeHash) {
    const fp = node.id + '|' + stable(p.answers || {}) + '|' + meta.treeHash;
    r.fingerprints[fp] = (r.fingerprints[fp] || 0) + 1;
    if (r.fingerprints[fp] >= NO_PROGRESS_REPEATS) {
      log(r, { type: 'no-progress', nodeId: node.id, by: who });
      deliverNotes(ctx, t, node);
      escalateToken(ctx, t, `No progress: "${from.label}" has handed off ${r.fingerprints[fp]} times with the same answers and no change to the code.${ledgerSummary(r)}`);
      return finishCtx(r, ctx);
    }
  }

  log(r, { type: 'handoff', nodeId: node.id, by: who, mode: waiting ? 'work' : t.status, summary, answers: p.answers || {}, finish: !!p.finish, ...(sends.length ? { send: sends.map(s => s.branch.id) } : {}) });
  if (atManagerNode) { delete t.woke; delete t.told; }

  if (isManager && t.status === 'work' && p.finish) {
    t.status = 'finished';
    r.status = 'finishing';
    ctx.keepStatus = true;
    r.outcome = { summary };
    ctx.effects.push({ type: 'finish', tokenId: t.id, summary });
    return finishCtx(r, ctx);
  }

  if (atManagerNode && p.finish) {
    // A manager's Finish wakes its own manager: its seat goes back along
    // "finish" and arrives there as that branch's return.
    const fin = ix.outEdge.get(node.id + '|finish');
    if (!fin) return { ok: false, error: 'Your Finish leads nowhere in this factory.' };
    deliverNotes(ctx, t, node);
    // Onward (phase 7a): the Finish leads to a step of its parent's branch,
    // not back to the parent. The department is done for this round; its
    // seat token goes on as that branch's token. A Finish straight to the
    // parent marks nothing, so a factory from before runs as it did.
    const parent = ix.tree.managers.get(node.id)?.parent;
    if (parent && fin.target !== parent) {
      if (!r.deptDone) r.deptDone = {};
      const round = (r.deptRounds && r.deptRounds[node.id]) || 1;
      r.deptDone[node.id] = { round };
      log(r, { type: 'dept-finish', nodeId: node.id, round, to: fin.target });
    }
    traverse(ctx, t, fin, who);
  } else if (branched) {
    deliverNotes(ctx, t, node);
    // A branch may come straight back within this very handoff (nothing
    // picked, a used-up limit): the seat is at work while it sends, so that
    // return is queued and settleSeat below hands it over, never dropped.
    t.status = 'work';
    for (const s of sends) sendBranch(ctx, t, node, s, who);
    if (!ctx.errors.length) settleSeat(ctx, t, node);
  } else if (t.status === 'work') {
    deliverNotes(ctx, t, node);
    const out = ix.outEdge.get(node.id + '|out');
    if (!out) {
      return { ok: false, error: isManager ? 'There is no step after you in this factory. Finish (finish: true) when the work is done.' : 'This step has nowhere to go.' };
    }
    traverse(ctx, t, out, who);
  } else {
    evalDecision(ctx, t, node, who);
  }
  if (ctx.errors.length) return { ok: false, error: ctx.errors.join('\n') };

  if (r.handoffs >= capHandoffs) {
    r.status = 'waiting';
    ctx.keepStatus = true;
    ctx.effects.push({ type: 'cap', which: 'maxHandoffs', limit: capHandoffs });
  }
  return finishCtx(r, ctx);
}

/** The human answered an Ask me node. */
export function askReply(run, tokenId, replyId, note = '') {
  const r = clone(run);
  const ix = index(r.snapshot);
  const t = r.tokens.find(x => x.id === tokenId);
  if (!t || t.status !== 'ask') return { ok: false, error: 'That question is no longer waiting.' };
  const node = ix.nodes.get(t.nodeId);
  const e = ix.outEdge.get(node.id + '|' + replyId);
  if (!e) return { ok: false, error: 'That is not one of the replies.' };
  const ctx = newCtx(r, ix, { from: { nodeId: node.id, rosterId: '', name: 'You', label: nodeLabel(ix, node), via: nodeLabel(ix, node) }, summary: text(note), payload: {}, defaultNote: text(note) });
  log(r, { type: 'ask-reply', nodeId: node.id, reply: replyId, note: text(note) });
  traverse(ctx, t, e, null);
  if (ctx.errors.length) return { ok: false, error: ctx.errors.join('\n') };
  return finishCtx(r, ctx);
}

/**
 * A Wait node is over: 'done' (the time passed, the command succeeded, the
 * signal came) or 'timeout'. A time wait has a single route; the others go
 * down Done or Timed out. detail says what happened, for the next step.
 */
export function waitDone(run, tokenId, outcome, detail = '') {
  const r = clone(run);
  const ix = index(r.snapshot);
  const t = r.tokens.find(x => x.id === tokenId);
  if (!t || t.status !== 'wait') return { ok: false, error: 'That wait is no longer waiting.' };
  const node = ix.nodes.get(t.nodeId);
  const single = !(node.wait.kind === 'command' || node.wait.kind === 'signal');
  const handle = single ? 'out' : outcome === 'timeout' ? 'timeout' : 'done';
  const e = ix.outEdge.get(node.id + '|' + handle);
  if (!e) return { ok: false, error: 'That wait leads nowhere.' };
  const held = t.held || {};
  delete t.held;
  const label = nodeLabel(ix, node);
  const what = text(detail).trim();
  const line = `${label}: ${handle === 'timeout' ? 'gave up waiting' : 'the wait is over'}${what ? ` (${what})` : ''}.`;
  const msg = held.message ? `${line}\n\n${held.message}` : line;
  const ctx = newCtx(r, ix, { from: held.from ? { nodeId: '', rosterId: '', name: held.from.name, label: held.from.label, via: label } : { nodeId: node.id, rosterId: '', name: label, label, via: label }, summary: held.summary || '', payload: {}, defaultNote: msg });
  log(r, { type: 'wait-done', nodeId: node.id, outcome: handle === 'timeout' ? 'timeout' : 'done', detail: what });
  t.status = 'moving';
  traverse(ctx, t, e, null, msg);
  if (ctx.errors.length) return { ok: false, error: ctx.errors.join('\n') };
  return finishCtx(r, ctx);
}

/**
 * Hand a token to the Director with a reason: a stall, a merge conflict, a
 * crash the runner could not recover from. Aborts any fan-out it was in.
 */
export function escalate(run, tokenId, reason) {
  const r = clone(run);
  const ix = index(r.snapshot);
  const t = r.tokens.find(x => x.id === tokenId);
  if (!t) return { ok: false, error: 'No such token.' };
  if (t.delegate) return finishDelegate(r, ix, t, { escalate: text(reason) }, {});
  const ctx = newCtx(r, ix, { from: null, summary: '', payload: {} });
  log(r, { type: 'escalate', nodeId: t.nodeId, reason: text(reason) });
  escalateToken(ctx, t, text(reason));
  return finishCtx(r, ctx);
}

/**
 * Take a finished run back to work: the person asked for changes, or the
 * result could not be merged as it is. The Director gets the token again with
 * the reason and carries on routing from there.
 */
export function reopen(run, reason, { asMessage = true } = {}) {
  const r = clone(run);
  const ix = index(r.snapshot);
  const t = r.tokens.find(x => x.status === 'finished');
  if (!t) return { ok: false, error: 'The run has not finished, so there is nothing to reopen.' };
  const ctx = newCtx(r, ix, { from: { nodeId: '', rosterId: '', name: 'The person', label: '' }, summary: '', payload: {} });
  log(r, { type: 'reopen', reason: text(reason) });
  r.outcome = null;
  t.nodeId = ix.manager.id;
  t.status = 'work';
  activate(ctx, t, ix.manager, 'work', asMessage ? { message: text(reason) } : { escalation: text(reason) });
  return finishCtx(r, ctx);
}

/** The most rounds a running run's loop may be given (the editor allows LIMITS.rounds). */
export const RUN_ROUNDS_MAX = 1000;

/**
 * The person changed a loop's limit for this run only: the run's own copy of
 * the flow (its snapshot) gets the new maxRounds. 0 means no limit. It may not
 * go below the rounds already used. A loop that is open again (no limit, or
 * rounds left) loses its exhausted count, so the Director may route through it
 * again, and twice more when it runs out once more.
 */
export function setLoopLimit(run, edgeId, maxRounds) {
  const e = run.snapshot.edges.find(x => x.id === edgeId);
  if (!e || e.kind === 'note') return { ok: false, error: `There is no connection "${edgeId}" in this run's flow.` };
  const n = Number(maxRounds);
  if (!Number.isInteger(n) || n < 0 || n > RUN_ROUNDS_MAX) return { ok: false, error: `A loop's limit is a whole number from 0 (no limit) to ${RUN_ROUNDS_MAX}.` };
  const used = run.edgeCounts[edgeId] || 0;
  if (n > 0 && n < used) return { ok: false, error: `That loop has already gone round ${used} time${used === 1 ? '' : 's'}; its limit cannot be less than that.` };
  const r = clone(run);
  const edge = r.snapshot.edges.find(x => x.id === edgeId);
  const before = edge.maxRounds || 0;
  edge.maxRounds = n;
  if (n === 0 || n > used) delete r.exhausted[edgeId];
  return { ok: true, run: r, before, used };
}

/**
 * The run's loops: every connection with a limit, and any whose limit was
 * changed on this run (also when it was lifted), with what each has used.
 */
export function loopsOf(run, alsoIds = []) {
  const ix = index(run.snapshot);
  const also = new Set(alsoIds);
  return run.snapshot.edges.filter(e => e.kind !== 'note' && (e.maxRounds > 0 || also.has(e.id))).map(e => ({
    edgeId: e.id,
    from: nodeLabel(ix, ix.nodes.get(e.source)),
    to: nodeLabel(ix, ix.nodes.get(e.target)),
    maxRounds: e.maxRounds || 0,
    used: run.edgeCounts[e.id] || 0,
    reopened: run.exhausted[e.id] || 0,
  }));
}

/** The tokens currently waiting on a given person (work or answer). */
export function tokensFor(run, rosterId) {
  const ix = index(run.snapshot);
  return run.tokens.filter(t => (t.delegate ? t.delegate.employeeId === rosterId && t.status === 'work'
    : (t.status === 'work' && rosterOf(ix.nodes.get(t.nodeId)) === rosterId) || (t.status === 'answer' && t.answerer === rosterId)));
}

/** Who a token is waiting on (a delegated job, a decision, a step). */
export function personOf(run, t) {
  if (!t) return '';
  if (t.delegate) return t.delegate.employeeId;
  if (t.status === 'answer') return t.answerer || '';
  const node = run.snapshot.nodes.find(n => n.id === t.nodeId);
  return rosterOf(node);
}

// ─── Delegation ───

/**
 * The Director hands a one-off job to someone on the team, outside the drawn
 * flow (resolve a conflict, check something, a small fix). The Director's own
 * token waits; the job always comes back to the Director, so it cannot break
 * the guarantee that the run ends, and it counts against the handoff cap.
 */
export function delegate(run, tokenId, employeeId, task, meta = {}) {
  const r = clone(run);
  const ix = index(r.snapshot);
  const t = r.tokens.find(x => x.id === tokenId);
  if (!t || (t.status !== 'work' && t.status !== 'answer') || t.delegate) return { ok: false, error: 'You can only hand out a job while it is your turn.' };
  if (personOf(r, t) !== MANAGER_ID) return { ok: false, error: 'Only the Director hands out jobs.' };
  const emp = ix.roster.get(employeeId) || [...ix.roster.values()].find(x => x.name.toLowerCase() === String(employeeId || '').trim().toLowerCase());
  if (!emp || emp.id === MANAGER_ID) return { ok: false, error: `Nobody called "${employeeId}" is on your team. The team: ${[...ix.roster.values()].filter(x => x.id !== MANAGER_ID).map(x => x.name).join(', ')}.` };
  const job = text(task).trim();
  if (!job) return { ok: false, error: 'Say what the job is.' };
  if (r.tokens.some(x => x.delegatedBy === t.id)) return { ok: false, error: 'You are already waiting on a job you handed out.' };
  r.handoffs++;
  const ctx = newCtx(r, ix, { from: { nodeId: t.nodeId, rosterId: MANAGER_ID, name: nameOf(ix, MANAGER_ID), label: 'Director' }, summary: '', payload: {} });
  t.prevStatus = t.status;
  t.status = 'delegated';
  const d = { id: newId(r, 't'), nodeId: '', ws: t.ws, path: [], status: 'work', delegate: { employeeId: emp.id, task: job }, delegatedBy: t.id };
  r.tokens.push(d);
  log(r, { type: 'delegate', employeeId: emp.id, task: job });
  ctx.effects.push({ type: 'activate', tokenId: d.id, nodeId: '', employeeId: emp.id, mode: 'delegate', ws: d.ws, context: { from: { name: nameOf(ix, MANAGER_ID), label: 'Director' }, summary: '', message: job, notes: [], escalation: '' } });
  const capHandoffs = meta.caps?.maxHandoffs || r.snapshot.settings.caps.maxHandoffs;
  if (r.handoffs >= capHandoffs) { r.status = 'waiting'; ctx.keepStatus = true; ctx.effects.push({ type: 'cap', which: 'maxHandoffs', limit: capHandoffs }); }
  return finishCtx(r, ctx);
}

function finishDelegate(r, ix, d, p, meta) {
  const who = d.delegate.employeeId;
  const name = nameOf(ix, who);
  const summary = text(p.summary).trim();
  if (!summary && !p.escalate) return { ok: false, error: 'Write a short summary of what you did (summary).' };
  const lerr = applyLedger(r, who, p);
  if (lerr) return { ok: false, error: lerr };
  r.handoffs++;
  const m = r.tokens.find(x => x.id === d.delegatedBy);
  r.tokens = r.tokens.filter(x => x.id !== d.id);
  const ctx = newCtx(r, ix, { from: { nodeId: '', rosterId: who, name, label: 'Job from the Director' }, summary, payload: {} });
  log(r, { type: p.escalate ? 'delegate-escalated' : 'delegate-done', employeeId: who, summary: summary || text(p.escalate) });
  if (m) {
    m.status = m.prevStatus || 'work';
    delete m.prevStatus;
    const node = ix.nodes.get(m.nodeId);
    const msg = p.escalate ? `${name} could not do the job you handed out: ${text(p.escalate)}` : `${name} finished the job you handed out: ${summary}`;
    activate(ctx, m, node, m.status === 'answer' ? 'answer' : 'work', { message: msg });
  }
  const capHandoffs = meta.caps?.maxHandoffs || r.snapshot.settings.caps.maxHandoffs;
  if (r.handoffs >= capHandoffs) { r.status = 'waiting'; ctx.keepStatus = true; ctx.effects.push({ type: 'cap', which: 'maxHandoffs', limit: capHandoffs }); }
  return finishCtx(r, ctx);
}

// ─── The review ledger ───
//
// Findings live in the run, not in anyone's memory, so a fresh-eyes reviewer
// checks last round's requests before raising new ones. Each has a status:
// open → claimed (whoever fixed it says so) → closed (verified), or back to
// open (reopened); the Director may dismiss one. Blocking findings gate a
// review decision; nits never block and end up as follow-ups.

export function ledgerOf(r) {
  if (!r.ledger) r.ledger = { seq: 0, items: [] };
  return r.ledger;
}

function applyLedger(r, who, p) {
  const L = ledgerOf(r);
  const list = (x) => Array.isArray(x) ? x : x == null || x === '' ? [] : [x];
  const ids = (x) => list(x).map(v => String(v).trim().toUpperCase()).filter(Boolean);
  const byId = new Map(L.items.map(i => [i.id, i]));
  const openList = () => L.items.filter(i => i.status === 'open' || i.status === 'claimed').map(i => i.id).join(', ') || 'none';
  for (const id of [...ids(p.done), ...ids(p.verified), ...ids(p.reopen), ...ids(p.dismiss)]) {
    if (!byId.has(id)) return `There is no finding ${id}. Findings still open: ${openList()}.`;
  }
  if (ids(p.dismiss).length && who !== MANAGER_ID) return 'Only the Director can dismiss a finding.';
  const earlier = L.items.some(i => i.by === who);
  const fresh = [];
  for (const raw of list(p.findings)) {
    const f = typeof raw === 'string' ? { text: raw } : raw && typeof raw === 'object' ? raw : null;
    const body = f ? text(f.text || f.finding || f.issue).trim().slice(0, 1000) : '';
    if (!body) return 'Each finding needs a text: what is wrong and what to change.';
    const blocking = f.blocking === true || f.blocking === 'true';
    const reason = text(f.reason).trim().slice(0, 500);
    if (blocking && earlier && !reason) {
      return `After your first review, a new blocking finding needs a reason (why it must block): add "reason" to "${body.slice(0, 80)}". Otherwise make it a nit (blocking: false), which is kept as a follow-up.`;
    }
    fresh.push({ text: body, where: text(f.where).trim().slice(0, 200), blocking, reason });
  }
  for (const f of fresh) L.items.push({ id: 'F' + (++L.seq), ...f, by: who, at: r.handoffs, status: 'open' });
  for (const id of ids(p.done)) { const i = byId.get(id); if (i.status === 'open') { i.status = 'claimed'; i.claimedBy = who; } }
  for (const id of ids(p.verified)) { const i = byId.get(id); if (i.status !== 'dismissed') { i.status = 'closed'; i.closedBy = who; } }
  for (const id of ids(p.reopen)) { const i = byId.get(id); i.status = 'open'; i.reopened = (i.reopened || 0) + 1; }
  for (const id of ids(p.dismiss)) { const i = byId.get(id); i.status = 'dismissed'; i.closedBy = who; }
  return '';
}

/** One paragraph on the ledger, for escalations. */
function ledgerSummary(r) {
  const L = ledgerOf(r);
  if (!L.items.length) return '';
  const fmt = (i) => `${i.id} (${i.blocking ? 'blocking' : 'nit'}): ${i.text.slice(0, 140)}${i.reopened ? ` [reopened ${i.reopened}x]` : ''}`;
  const open = L.items.filter(i => i.status === 'open');
  const claimed = L.items.filter(i => i.status === 'claimed');
  const closed = L.items.filter(i => i.status === 'closed' || i.status === 'dismissed');
  const out = ['', 'Review findings so far:'];
  if (open.length) out.push('Still open: ' + open.map(fmt).join('; '));
  if (claimed.length) out.push('Said to be fixed, not yet verified: ' + claimed.map(fmt).join('; '));
  out.push(`Closed: ${closed.length}.`);
  return out.join('\n');
}

// ─── Routing internals ───

function newCtx(r, ix, { from, summary, payload, isManager = false, defaultNote = '' }) {
  return { r, ix, from, summary, payload, isManager, defaultNote, effects: [], errors: [] };
}

function finishCtx(r, ctx) {
  if (ctx.errors.length) return { ok: false, error: ctx.errors.join('\n') };
  if (!ctx.keepStatus) {
    r.status = r.tokens.some(t => t.status === 'work' || t.status === 'answer' || t.status === 'wait' || t.status === 'delegated') ? 'running'
      : r.tokens.some(t => t.status === 'ask') ? 'waiting' : r.status;
  }
  return { ok: true, run: r, effects: ctx.effects };
}

function log(r, entry) {
  r.history.push({ seq: ++r.seq, ...entry });
  if (r.history.length > HISTORY_MAX) r.history.splice(0, r.history.length - HISTORY_MAX);
}

function newId(r, prefix) { return prefix + (++r.seq); }

function deliverNotes(ctx, t, node) {
  const { r, ix, payload, from } = ctx;
  for (const e of ix.notesFrom.get(node.id) || []) {
    const body = text((payload.notes || {})[e.id] || (payload.notes || {})[e.target]).trim();
    if (!body) continue;
    const to = rosterOf(ix.nodes.get(e.target));
    if (!r.inbox[to]) r.inbox[to] = [];
    r.inbox[to].push({ from: from.name, label: e.noteLabel || '', text: body });
  }
}

// ─── Branches ───

/** Put a new token on one of a manager's branches: the next round of it. */
function sendBranch(ctx, seat, node, s, who) {
  const { r, ix } = ctx;
  const key = node.id + '|' + s.branch.id;
  if (!r.branchRounds) r.branchRounds = {};
  const round = (r.branchRounds[key] = (r.branchRounds[key] || 0) + 1);
  if (r.branchStopped) { delete r.branchStopped[key]; if (!Object.keys(r.branchStopped).length) delete r.branchStopped; }
  if (r.branchEscalated) { delete r.branchEscalated[key]; if (!Object.keys(r.branchEscalated).length) delete r.branchEscalated; }
  // A new round starts the branch's own loops afresh: its round limits and
  // its no-progress counts are per round.
  if (round > 1) {
    // (a manager without branches inside it has its one "out" loop: that is this branch's too)
    const inside = new Set();
    const add = (homeId, branchId) => {
      for (const id of ix.tree.managers.get(homeId)?.branches.find(b => b.id === branchId)?.nodes || []) {
        if (inside.has(id)) continue;
        inside.add(id);
        const n = ix.nodes.get(id);
        if (n && n.type === 'manager' && !branchesOf(n).length) add(id, 'out');
      }
    };
    add(node.id, s.branch.id);
    for (const e of r.snapshot.edges) if (inside.has(e.source)) { delete r.edgeCounts[e.id]; delete r.exhausted[e.id]; }
    for (const k of Object.keys(r.fingerprints)) if (inside.has(k.split('|')[0])) delete r.fingerprints[k];
  }
  // Its own workspace for this round, cut from where its manager stands now
  // (so it starts from everything that has come back so far).
  const ws = newId(r, 'w');
  const name = s.branch.name || s.branch.id;
  r.workspaces[ws] = { id: ws, parent: seat.ws, name };
  ctx.effects.push({ type: 'workspace', wsId: ws, parentWs: seat.ws, name });
  const bt = { id: newId(r, 't'), nodeId: node.id, ws, path: [], status: 'moving', branch: { home: node.id, id: s.branch.id, round, seat: seat.id } };
  r.tokens.push(bt);
  log(r, { type: 'branch-out', nodeId: node.id, branch: s.branch.id, name, round, by: who, ...(s.message ? { message: s.message.slice(0, 300) } : {}) });
  traverse(ctx, bt, ix.outEdge.get(key), who, s.message);
}

/** After a manager's own handoff: the next unread return, or wait. */
function settleSeat(ctx, seat, node) {
  const { r } = ctx;
  const q = (r.returns && r.returns[node.id]) || [];
  if (q.length) {
    const ret = q.shift();
    if (!q.length) delete r.returns[node.id];
    if (!Object.keys(r.returns).length) delete r.returns;
    wakeSeat(ctx, seat, node, ret);
  } else {
    seat.status = 'idle';
  }
}

/**
 * Wake a manager with one return. What it is woken with stays on the seat
 * (woke) until its next handoff, so a restart can tell it again.
 */
function wakeSeat(ctx, seat, node, ret) {
  const { r } = ctx;
  const who = rosterOf(node);
  seat.status = 'work';
  // The notes waiting for the manager go with the return and stay with it
  // on the seat: a restart before the wake was delivered tells them again.
  const inbox = r.inbox[who] || [];
  delete r.inbox[who];
  seat.woke = inbox.length ? { ...ret, notes: inbox } : ret;
  ctx.effects.push({ type: 'activate', tokenId: seat.id, nodeId: node.id, employeeId: who, mode: 'work', ws: seat.ws, context: wokeContext(seat.woke) });
}

/** The context a manager is woken with for a return (also rebuilt after a restart). */
export function wokeContext(ret, notes = ret.notes || []) {
  return {
    from: ret.from || null,
    summary: ret.summary || '',
    message: ret.message || '',
    notes,
    escalation: ret.escalation || '',
    returned: { branch: ret.branch, name: ret.name, round: ret.round },
  };
}

/** A branch token is back at the node it left: it becomes a return for that manager. */
function branchReturn(ctx, t, node, message, escalation = '') {
  const { r } = ctx;
  const b = branchesOf(node).find(x => x.id === t.branch.id);
  const ret = {
    branch: t.branch.id,
    name: (b && b.name) || t.branch.id,
    round: t.branch.round,
    from: ctx.from ? { name: ctx.from.name, label: ctx.from.label } : null,
    summary: ctx.summary || '',
    message: message || t.carry || '',
    escalation,
  };
  r.tokens = r.tokens.filter(x => x.id !== t.id);
  // The branch a department's Finish led on in is home: that Finish is behind
  // it. A later send of the branch is a new round of the branch, not a route
  // back into a finished department (UAT WC-18).
  if (r.deptDone) {
    for (const id of Object.keys(r.deptDone)) {
      const m = ctx.ix.tree.managers.get(id);
      if (m && m.parent === node.id && m.parentBranch === t.branch.id) delete r.deptDone[id];
    }
    if (!Object.keys(r.deptDone).length) delete r.deptDone;
  }
  log(r, { type: 'branch-back', nodeId: node.id, branch: t.branch.id, name: ret.name, round: t.branch.round, ...handedBack(ctx.from), ...(escalation ? { escalated: true, reason: String(escalation).slice(0, 300) } : {}) });
  if (escalation) {
    if (!r.branchEscalated) r.branchEscalated = {};
    r.branchEscalated[node.id + '|' + t.branch.id] = t.branch.round;
  }
  const seat = r.tokens.find(x => x.id === t.branch.seat);
  // Its work goes back into its manager's workspace before the manager is
  // told. A conflict does not stop anything: the branch is kept and the
  // manager reads about it with this return (a notice on its seat).
  const into = seat ? seat.ws : (r.workspaces[t.ws] && r.workspaces[t.ws].parent) || 'main';
  if (t.ws !== into && r.workspaces[t.ws]) {
    ctx.effects.push({ type: 'merge', groupId: 'b' + t.id, into, from: [t.ws], contTokenId: t.branch.seat, abort: true, branch: { home: node.id, id: t.branch.id, name: ret.name, round: t.branch.round } });
    delete r.workspaces[t.ws];
  }
  if (!seat) return; // its manager's own work was taken back meanwhile
  if (seat.status === 'idle') return wakeSeat(ctx, seat, node, ret);
  if (!r.returns) r.returns = {};
  if (!r.returns[node.id]) r.returns[node.id] = [];
  r.returns[node.id].push(ret);
}

/**
 * Who a branch came back from, for its history line: a person who handed it
 * back (from), or the Join, Wait or Ask me its flow ended in (after, that
 * node's label). Never a made-up name such as "The branches".
 */
function handedBack(from) {
  if (!from) return {};
  if (from.rosterId) return { from: from.name };
  const after = from.via || from.label || '';
  return after ? { after } : {};
}

/**
 * A manager is leaving its node early (it escalated, or was escalated): the
 * work its department still has out is stopped, their code kept.
 */
function dropDepartment(ctx, seat, node, reason) {
  const { r, ix } = ctx;
  const gone = [];
  const collect = (seatId) => {
    for (const x of r.tokens) {
      if (x.branch && x.branch.seat === seatId && !gone.includes(x)) { gone.push(x); collect(x.id); }
    }
  };
  collect(seat.id);
  // Those rounds were stopped, not returned: its manager is told so when it
  // is sent out again (until the branch goes out the next time).
  for (const x of gone) {
    if (!r.branchStopped) r.branchStopped = {};
    r.branchStopped[x.branch.home + '|' + x.branch.id] = x.branch.round;
  }
  const homes = new Set([node.id, ...gone.map(x => ix.nodes.get(x.nodeId)).filter(n => n && n.type === 'manager').map(n => n.id)]);
  if (r.returns) {
    for (const id of homes) delete r.returns[id];
    if (!Object.keys(r.returns).length) delete r.returns;
  }
  if (!gone.length) return;
  ctx.effects.push({ type: 'cancel', tokenIds: gone.map(x => x.id), reason });
  // Everything they had in workspaces under this manager's comes back into
  // it (kept, conflicts told to whoever hears the escalation), innermost first.
  const under = (w) => { for (let x = r.workspaces[w]; x; x = r.workspaces[x.parent]) if (x.parent === seat.ws) return true; return false; };
  const depth = (w) => { let d = 0; for (let x = r.workspaces[w]; x && x.parent; x = r.workspaces[x.parent]) d++; return d; };
  const from = Object.keys(r.workspaces).filter(under).sort((a, b) => depth(b) - depth(a));
  if (from.length) ctx.effects.push({ type: 'merge', groupId: 'd' + seat.id, into: seat.ws, from, contTokenId: (seat.branch && seat.branch.seat) || seat.id, abort: true, department: node.id });
  for (const w of from) delete r.workspaces[w];
  for (const gid of new Set(gone.flatMap(x => x.path))) delete r.groups[gid];
  r.tokens = r.tokens.filter(x => !gone.includes(x));
}

function traverse(ctx, t, e, who, carryMsg = '') {
  if (ctx.errors.length) return;
  const { r, ix } = ctx;
  if (e.maxRounds > 0) {
    const used = r.edgeCounts[e.id] || 0;
    if (used >= e.maxRounds) {
      const src = ix.nodes.get(e.source), dst = ix.nodes.get(e.target);
      const what = `"${nodeLabel(ix, src)}" → "${nodeLabel(ix, dst)}"`;
      const reopened = r.exhausted[e.id] || 0;
      if (ctx.isManager && reopened >= MANAGER_REOPEN_LIMIT) {
        ctx.errors.push(`The path ${what} has used all ${e.maxRounds} of its rounds and is now closed. Choose another answer, finish, or ask the person (they can raise its limit for this run).`);
        return;
      }
      r.exhausted[e.id] = reopened + 1;
      if (ctx.isManager) {
        // The Director itself chose to go round again once more: allowed, counted.
        r.edgeCounts[e.id] = used + 1;
      } else {
        log(r, { type: 'limit', edgeId: e.id });
        escalateToken(ctx, t, `The loop ${what} reached its limit of ${e.maxRounds} round${e.maxRounds === 1 ? '' : 's'}.${ledgerSummary(r)}`);
        return;
      }
    } else {
      r.edgeCounts[e.id] = used + 1;
    }
  } else {
    r.edgeCounts[e.id] = (r.edgeCounts[e.id] || 0) + 1;
  }
  let message = carryMsg;
  if (e.requireNote) {
    message = text((ctx.payload.notes || {})[e.id] || ctx.defaultNote).trim();
    if (!message) {
      ctx.errors.push(`This route needs a note: "${e.noteLabel || 'a note'}". Put it in notes.${e.id}.`);
      return;
    }
  }
  arrive(ctx, t, ix.nodes.get(e.target), who, message);
}

function arrive(ctx, t, node, who, message) {
  if (ctx.errors.length) return;
  const { r, ix } = ctx;
  if (!node) { ctx.errors.push('A route points at a node that does not exist.'); return; }
  t.nodeId = node.id;
  delete t.told;
  switch (node.type) {
    case 'employee':
    case 'manager': {
      // Back where it was sent from: that round of the branch is over.
      if (node.type === 'manager' && t.branch && t.branch.home === node.id) return branchReturn(ctx, t, node, message);
      // A route back into a department that finished (its Finish led on):
      // its next round, its loops afresh (phase 7a, D2).
      const deptRound = node.type === 'manager' && r.deptDone && r.deptDone[node.id] ? newDeptRound(ctx, node) : 0;
      t.status = 'work';
      t.answerer = undefined;
      activate(ctx, t, node, 'work', { message, deptRound });
      return;
    }
    case 'decision': {
      const answerer = node.decision.answeredBy || who;
      if (!answerer || answerer !== who) {
        t.status = 'answer';
        t.answerer = answerer || MANAGER_ID;
        activate(ctx, t, node, 'answer', { message });
        return;
      }
      t.status = 'moving';
      if (message) t.carry = message;
      evalDecision(ctx, t, node, who);
      return;
    }
    case 'join': return handleJoin(ctx, t, node);
    case 'ask': {
      t.status = 'ask';
      ctx.effects.push({ type: 'ask', tokenId: t.id, nodeId: node.id, prompt: node.ask.prompt, replies: node.ask.replies, context: baseContext(ctx, message) });
      return;
    }
    case 'wait': {
      // Held until the runner says the wait is over; what came in is kept
      // for whoever comes next.
      t.status = 'wait';
      t.held = baseContext(ctx, message);
      ctx.effects.push({ type: 'wait', tokenId: t.id, nodeId: node.id, wait: node.wait, ws: t.ws });
      return;
    }
    default:
      ctx.errors.push(`The route reached "${nodeLabel(ix, node)}", which cannot take control. (Only the Director's Finish reaches End.)`);
  }
}

/**
 * A finished department is entered again: its round goes up, and every loop
 * inside it (nested departments included, its manager's own Finish too)
 * starts afresh: round limits, used-up paths, no-progress counts, and its
 * branches' stopped and escalated marks. Its branch round numbers go on
 * counting (Shell "round 3", not "round 1 again"). The route back into it is
 * outside the department and keeps its count, so its own limit holds.
 */
function newDeptRound(ctx, node) {
  const { r, ix } = ctx;
  const round = ((r.deptRounds && r.deptRounds[node.id]) || 1) + 1;
  if (!r.deptRounds) r.deptRounds = {};
  r.deptRounds[node.id] = round;
  delete r.deptDone[node.id];
  if (!Object.keys(r.deptDone).length) delete r.deptDone;
  const inside = new Set([node.id]), homes = new Set();
  const walk = (id) => {
    homes.add(id);
    for (const b of ix.tree.managers.get(id)?.branches || []) for (const nid of b.nodes) {
      if (inside.has(nid)) continue;
      inside.add(nid);
      if (ix.nodes.get(nid)?.type === 'manager') walk(nid);
    }
  };
  walk(node.id);
  for (const e of r.snapshot.edges) if (inside.has(e.source)) { delete r.edgeCounts[e.id]; delete r.exhausted[e.id]; }
  for (const k of Object.keys(r.fingerprints)) if (inside.has(k.split('|')[0])) delete r.fingerprints[k];
  for (const key of ['branchStopped', 'branchEscalated']) {
    if (!r[key]) continue;
    for (const k of Object.keys(r[key])) if (homes.has(k.split('|')[0])) delete r[key][k];
    if (!Object.keys(r[key]).length) delete r[key];
  }
  log(r, { type: 'dept-round', nodeId: node.id, round });
  return round;
}

function evalDecision(ctx, t, node, who) {
  const { r, ix } = ctx;
  const d = node.decision;
  const raw = (ctx.payload.answers || {})[node.id];
  const ask = `"${d.question || nodeLabel(ix, node)}"`;
  const follow = (h) => {
    const e = ix.outEdge.get(node.id + '|' + h);
    if (!e) { ctx.errors.push(`The answer "${handleLabel(node, h)}" to ${ask} leads nowhere.`); return; }
    traverse(ctx, t, e, who);
  };
  const matchOption = (v) => {
    if (typeof v !== 'string') return null;
    const s = v.trim().toLowerCase();
    return d.options.find(o => o.id.toLowerCase() === s || o.label.toLowerCase() === s)?.id || null;
  };

  if (d.kind === 'yesno') {
    const v = raw === true ? 'yes' : raw === false ? 'no' : typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (v !== 'yes' && v !== 'no') { ctx.errors.push(`Answer ${ask} with "yes" or "no" in answers.${node.id}.`); return; }
    // A review gate: "no" must say what blocks, "yes" must leave nothing blocking open.
    if (d.review) {
      const L = ledgerOf(r);
      const openBlocking = L.items.filter(i => i.blocking && i.status === 'open');
      if (v === 'no' && !openBlocking.length) {
        ctx.errors.push(`You did not approve, but there is no open blocking finding. Add one to findings (with blocking: true) saying what must change, reopen one that was not really fixed (reopen: ["F1"]), or approve.`);
        return;
      }
      if (v === 'yes' && openBlocking.length) {
        ctx.errors.push(`You approved, but blocking findings are still open: ${openBlocking.map(i => i.id).join(', ')}. Verify them as fixed (verified: [...]), or answer no.`);
        return;
      }
      // Approving verifies whatever was claimed fixed.
      if (v === 'yes') for (const i of L.items) if (i.blocking && i.status === 'claimed') { i.status = 'closed'; i.closedBy = who; }
    }
    return follow(v);
  }
  if (d.kind === 'one') {
    const id = matchOption(raw);
    if (!id) { ctx.errors.push(`Answer ${ask} with one of: ${d.options.map(o => `"${o.id}"`).join(', ')} in answers.${node.id}.`); return; }
    return follow(id);
  }
  // many
  let picks;
  if (raw === undefined) {
    if (!r.lastPicks[node.id]) { ctx.errors.push(`Answer ${ask} with a list of options (${d.options.map(o => `"${o.id}"`).join(', ')}), or [] for none of these, in answers.${node.id}.`); return; }
    picks = r.lastPicks[node.id].slice();
  } else {
    const list = raw === 'none' ? [] : Array.isArray(raw) ? raw : [raw];
    picks = [];
    for (const v of list) {
      const id = matchOption(v);
      if (!id) { ctx.errors.push(`"${v}" is not an option of ${ask}. Options: ${d.options.map(o => `"${o.id}"`).join(', ')}.`); return; }
      if (!picks.includes(id)) picks.push(id);
    }
  }
  r.lastPicks[node.id] = picks.slice();
  if (!picks.length) return follow('none');
  fanOut(ctx, t, node, picks, who);
}

function fanOut(ctx, t, node, picks, who) {
  const { r, ix } = ctx;
  const join = ix.joinOf.get(node.id);
  if (!join) { ctx.errors.push(`"${nodeLabel(ix, node)}" has no Join.`); return; }
  const gid = newId(r, 'g');
  const group = { id: gid, forkId: node.id, joinId: join.id, parentWs: t.ws, parentPath: t.path.slice(), branches: [] };
  r.groups[gid] = group;
  r.tokens = r.tokens.filter(x => x.id !== t.id);
  const children = [];
  for (const pick of picks) {
    let ws = t.ws;
    if (picks.length > 1) {
      ws = newId(r, 'w');
      const name = handleLabel(node, pick);
      r.workspaces[ws] = { id: ws, parent: t.ws, name };
      ctx.effects.push({ type: 'workspace', wsId: ws, parentWs: t.ws, name });
    }
    const child = { id: newId(r, 't'), nodeId: node.id, ws, path: [...t.path, gid], status: 'moving' };
    if (t.branch) { child.branch = t.branch; group.branch = t.branch; }
    if (t.carry) child.carry = t.carry;
    r.tokens.push(child);
    group.branches.push({ tokenId: child.id, pick, ws, done: false, summary: '' });
    children.push([child, pick]);
  }
  for (const [child, pick] of children) {
    const e = ix.outEdge.get(node.id + '|' + pick);
    if (!e) { ctx.errors.push(`The option "${handleLabel(node, pick)}" leads nowhere.`); return; }
    traverse(ctx, child, e, who);
  }
}

function handleJoin(ctx, t, join) {
  const { r, ix } = ctx;
  const gid = t.path[t.path.length - 1];
  const g = gid && r.groups[gid];
  const out = ix.outEdge.get(join.id + '|out');
  if (!g || g.joinId !== join.id) {
    // Arrived by "none of these": nothing to wait for.
    if (!out) { ctx.errors.push(`"${nodeLabel(ix, join)}" leads nowhere.`); return; }
    t.status = 'moving';
    return traverse(ctx, t, out, null);
  }
  const b = g.branches.find(x => x.tokenId === t.id);
  if (b) { b.done = true; b.summary = ctx.summary ? `${ctx.from?.name || ''}: ${ctx.summary}` : b.summary; }
  t.status = 'join';
  if (!g.branches.every(x => x.done)) return;

  // Everyone is here: merge the branch workspaces and go on as one.
  r.tokens = r.tokens.filter(x => !g.branches.some(br => br.tokenId === x.id));
  delete r.groups[gid];
  const cont = { id: newId(r, 't'), nodeId: join.id, ws: g.parentWs, path: g.parentPath.slice(), status: 'moving' };
  if (g.branch) cont.branch = g.branch;
  r.tokens.push(cont);
  const from = [...new Set(g.branches.map(x => x.ws).filter(w => w !== g.parentWs))];
  const merge = from.length ? { type: 'merge', groupId: gid, into: g.parentWs, from, contTokenId: cont.id } : null;
  if (merge) ctx.effects.push(merge);
  for (const w of from) delete r.workspaces[w];
  const joined = g.branches.map(x => x.summary).filter(Boolean).join('\n');
  log(r, { type: 'join', nodeId: join.id, group: gid });
  if (!out) { ctx.errors.push(`"${nodeLabel(ix, join)}" leads nowhere.`); return; }
  const saved = ctx.summary;
  ctx.summary = joined || saved;
  ctx.from = { nodeId: join.id, rosterId: '', name: 'The branches', label: nodeLabel(ix, join), via: nodeLabel(ix, join) };
  traverse(ctx, cont, out, null);
  // The Join led straight back to the branch's manager in this very step, so
  // the continuation is already consumed: a conflict in this merge is told
  // to that manager with the return (a notice on its seat, the branch
  // kept), not escalated on a token that is gone.
  if (merge && cont.branch && !r.tokens.includes(cont)) { merge.contTokenId = cont.branch.seat; merge.abort = true; }
}

function escalateToken(ctx, t, reason) {
  const { r, ix } = ctx;
  // Leaving a fan-out early: stop the other branches, keep their work.
  if (t.path.length) {
    const outer = r.groups[t.path[0]];
    const inGroup = new Set(Object.values(r.groups).filter(g => g.id === outer.id || g.parentPath.includes(outer.id)).map(g => g.id));
    const others = r.tokens.filter(x => x.id !== t.id && x.path.some(p => inGroup.has(p)));
    if (others.length) ctx.effects.push({ type: 'cancel', tokenIds: others.map(x => x.id), reason });
    const from = [...new Set([t.ws, ...others.map(x => x.ws)].filter(w => w !== outer.parentWs))];
    r.tokens = r.tokens.filter(x => !others.includes(x));
    if (from.length) ctx.effects.push({ type: 'merge', groupId: outer.id, into: outer.parentWs, from, contTokenId: t.branch ? t.branch.seat : t.id, abort: true });
    for (const w of from) delete r.workspaces[w];
    for (const g of inGroup) delete r.groups[g];
    t.ws = outer.parentWs;
    t.path = outer.parentPath.slice();
  }
  // In a branch: to the nearest manager, as that branch's return. A manager
  // escalating from its own node takes its department's work back first.
  // (Also a manager reached over a plain "out", under a Director without
  // branches: its token carries no branch, but its department does.)
  const own = ix.nodes.get(t.nodeId);
  if (own && own.type === 'manager' && own.id !== ix.manager.id && branchesOf(own).length) dropDepartment(ctx, t, own, reason);
  delete t.woke;
  delete t.told;
  const home = t.branch ? ix.nodes.get(t.branch.home) : null;
  if (home) return branchReturn(ctx, t, home, '', reason);
  t.nodeId = ix.manager.id;
  t.status = 'work';
  t.answerer = undefined;
  activate(ctx, t, ix.manager, 'work', { escalation: reason });
}

function baseContext(ctx, message) {
  return {
    from: ctx.from ? { name: ctx.from.name, label: ctx.from.label } : null,
    summary: ctx.summary || '',
    message: message || '',
  };
}

function activate(ctx, t, node, mode, { message = '', escalation = '', deptRound = 0 } = {}) {
  const { r } = ctx;
  const who = mode === 'answer' ? t.answerer : rosterOf(node);
  const carried = t.carry || '';
  delete t.carry;
  const inbox = mode === 'work' ? (r.inbox[who] || []) : [];
  if (mode === 'work') delete r.inbox[who];
  const context = { ...baseContext(ctx, message || carried), notes: inbox, escalation, ...(deptRound ? { deptRound } : {}) };
  // In a branch, what a step was given stays on its token until it moves
  // on: a restart before the step was even delivered gives it again in full
  // (what its manager sent it out with is nowhere else).
  // From journal version 2 every step keeps it (a note or a message in
  // flight when the process dies is not lost); a version 1 run folds as it did.
  if (t.branch || r.v >= 2 || ctx.ix.tree.uses) t.told = context;
  ctx.effects.push({
    type: 'activate',
    tokenId: t.id,
    nodeId: node.id,
    employeeId: who,
    mode,
    ws: t.ws,
    context,
  });
}
