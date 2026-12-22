/**
 * factory-dryrun.js — one pure step of the engine for the Dry run (D5,
 * capability 'factory-dry-run'): POST /api/factories/dry-run
 * { definition, state?, log?, action } → { ok, state, log, needs }.
 *
 * No run, no disk, no chat: the client keeps the state and the log and sends
 * both back with the next action, as the web's Dry run keeps them in the page.
 * `log` is part of the contract (1.5.4): the answer's log is the log sent in
 * (a start begins a new one) with this step's lines added, the last 80 lines.
 * A client that sends no log gets only this step's lines. The log's words are
 * factory-guide.js dryRunWords and dryRunAction, the same on every client.
 *
 * action: { type: 'start' }
 *       | { type: 'handoff', tokenId, payload, noChange? }   (payload as factory_handoff's)
 *       | { type: 'askReply', tokenId, replyId, note? }
 *       | { type: 'waitDone', tokenId, outcome: 'done'|'timeout', detail? }
 *       | { type: 'escalate', tokenId, reason }
 * needs: what each actor must answer next: [{ tokenId, nodeId, status, who, name, ask?, requirements?,
 *        ...requirements (its fields spread flat as well: mode, canFinish, branches, route, noteTargets, waiting, finishTo) }]
 */

import { randomBytes } from 'node:crypto';
import * as E from './factory-engine.js';
import { normalizeFactory, validateFactory, shownName, shownFactory } from './factory-model.js';
import { dryRunWords, dryRunAction } from './factory-guide.js';

const LOG_MAX = 80;

export function dryRunStep({ definition, state = null, log = [], action = {} } = {}) {
  if (!definition || typeof definition !== 'object') return { ok: false, error: 'Give the factory\'s definition' };
  const f = shownFactory(normalizeFactory(definition));
  const names = new Map(f.roster.map(r => [r.id, shownName(r)]));
  const type = String(action.type || '');
  let res, line;
  try {
    if (type === 'start' || !state) {
      if (type !== 'start') return { ok: false, error: 'Start a dry run first (action start)' };
      const v = validateFactory(f);
      if (!v.ok) return { ok: false, error: 'Fix the problems first: a factory that cannot run cannot be walked either', problems: v.errors };
      res = E.start(E.createRun({ id: 'dry', project: 'dry', factory: f, task: 'A dry run' }));
      line = dryRunAction('start');
    } else {
      const run = state;
      if (!run || !Array.isArray(run.tokens) || !run.snapshot) return { ok: false, error: 'That is not a dry run\'s state' };
      const t = run.tokens.find(x => x.id === action.tokenId);
      if (!t) return { ok: false, error: 'Nobody holds that step now' };
      const who = names.get(E.personOf(run, t)) || E.personOf(run, t) || '';
      if (type === 'handoff') {
        const p = action.payload && typeof action.payload === 'object' ? action.payload : {};
        // A fake tree: "nothing changed" when the client says so, else a new one each time.
        res = E.handoff(run, t.id, p, { treeHash: action.noChange ? 'same' : 'tree' + randomBytes(4).toString('hex') });
        line = dryRunAction('handoff', who, p.finish ? 'finish' : p.escalate ? 'escalate' : '');
      } else if (type === 'askReply') {
        const node = run.snapshot.nodes.find(n => n.id === t.nodeId);
        const reply = node && node.ask ? node.ask.replies.find(r => r.id === action.replyId) : null;
        res = E.askReply(run, t.id, String(action.replyId || ''), String(action.note || ''));
        line = dryRunAction('askReply', who, reply ? reply.label : String(action.replyId || ''));
      } else if (type === 'waitDone') {
        const outcome = action.outcome === 'timeout' ? 'timeout' : 'done';
        res = E.waitDone(run, t.id, outcome, String(action.detail || ''));
        line = dryRunAction('waitDone', who, outcome);
      } else if (type === 'escalate') {
        res = E.escalate(run, t.id, String(action.reason || 'Escalated in a dry run'));
        line = dryRunAction('escalate', who);
      } else return { ok: false, error: `Unknown dry run action "${type}"` };
    }
  } catch (err) {
    return { ok: false, error: 'That step could not be taken: ' + err.message };
  }
  if (!res.ok) return { ok: false, error: res.error };
  const prior = Array.isArray(log) && type !== 'start' ? log.map(String) : [];
  const out = [...prior, line, ...dryRunWords(res.effects, names).map(x => '  → ' + x)].slice(-LOG_MAX);
  return { ok: true, state: res.run, log: out, needs: needsOf(res.run, names) };
}

/** Who acts next, and what each must answer (the engine's requirements). */
export function needsOf(run, names) {
  const out = [];
  for (const t of run.tokens) {
    if (!['work', 'answer', 'ask', 'wait', 'idle'].includes(t.status)) continue;
    const node = run.snapshot.nodes.find(n => n.id === t.nodeId);
    const who = E.personOf(run, t) || '';
    if (t.status === 'ask') { out.push({ tokenId: t.id, nodeId: t.nodeId, status: t.status, who: '', name: 'You', ask: { prompt: node?.ask?.prompt || '', replies: (node?.ask?.replies || []).map(r => ({ id: r.id, label: r.label })) } }); continue; }
    if (t.status === 'wait') { out.push({ tokenId: t.id, nodeId: t.nodeId, status: t.status, who: '', name: node?.label || 'Wait' }); continue; }
    const req = E.requirements(run, t.id);
    // A manager waiting for its branches is listed too: it may send another branch out meanwhile.
    if (t.status === 'idle' && !req) continue;
    // The requirements twice: spread flat (mode, canFinish, branches, route, noteTargets,
    // waiting, finishTo: Android reads them so) and whole under `requirements` (the web).
    out.push({ ...(req || {}), tokenId: t.id, nodeId: t.nodeId, status: t.status, who, name: names.get(who) || who, requirements: req });
  }
  return out;
}
