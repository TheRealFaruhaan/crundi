// One step of the web's Dry run (D5): the same engine calls, and the same log
// words, as the server's route (src/factory-dryrun.js, for Android), so both
// clients say the same at every step. Pure: the page keeps the run and the log.
// scripts/test-factory-flow-dryrun.mjs replays scripts/fixtures/factory-dryrun.json
// through it.
import * as E from '../../../src/factory-engine.js';
import { normalizeFactory, validateFactory, shownName, shownFactory } from '../../../src/factory-model.js';
import { dryRunWords, dryRunAction } from '../../../src/factory-guide.js';

export const LOG_MAX = 80;
let fakeTree = 0;

/** The factory as the dry run walks it, and its people's shown names. */
export function dryFactory(definition) {
  const f = shownFactory(normalizeFactory(definition));
  return { f, names: new Map(f.roster.map(r => [r.id, shownName(r)])) };
}

/**
 * action: { type: 'start' }
 *       | { type: 'handoff', tokenId, payload, noChange? }
 *       | { type: 'askReply', tokenId, replyId, note? }
 *       | { type: 'waitDone', tokenId, outcome: 'done'|'timeout', detail? }
 *       | { type: 'escalate', tokenId, reason }
 * Returns { ok, run, log, lines } or { ok: false, error }.
 */
export function dryStep(definition, run, action = {}, log = []) {
  const { f, names } = dryFactory(definition);
  const type = String(action.type || '');
  let res, line;
  try {
    if (type === 'start') {
      const v = validateFactory(f);
      if (!v.ok) return { ok: false, error: 'Fix the problems first: a factory that cannot run cannot be walked either' };
      res = E.start(E.createRun({ id: 'dry', project: 'dry', factory: f, task: 'A dry run' }));
      line = dryRunAction('start');
    } else {
      if (!run) return { ok: false, error: 'Start a dry run first' };
      const t = run.tokens.find(x => x.id === action.tokenId);
      if (!t) return { ok: false, error: 'Nobody holds that step now' };
      const who = names.get(E.personOf(run, t)) || E.personOf(run, t) || '';
      if (type === 'handoff') {
        const p = action.payload && typeof action.payload === 'object' ? action.payload : {};
        fakeTree++;
        res = E.handoff(run, t.id, p, { treeHash: action.noChange ? 'same' : 'tree' + fakeTree });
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
  const lines = [line, ...dryRunWords(res.effects, names).map(x => '  → ' + x)];
  const prior = type === 'start' ? [] : (log || []);
  return { ok: true, run: res.run, lines, log: [...prior, ...lines].slice(-LOG_MAX) };
}

/**
 * Who acts next, in the route's order and words (factory-dryrun.js needsOf):
 * [{ token, name, status }]. A manager waiting for its branches is listed
 * too: it may send another branch out meanwhile, as in a real run.
 */
export function dryActors(run, names) {
  const out = [];
  for (const t of run ? run.tokens : []) {
    if (!['work', 'answer', 'ask', 'wait', 'idle'].includes(t.status)) continue;
    const node = run.snapshot.nodes.find(n => n.id === t.nodeId);
    if (t.status === 'ask') { out.push({ token: t, name: 'You', status: t.status }); continue; }
    if (t.status === 'wait') { out.push({ token: t, name: (node && node.label) || 'Wait', status: t.status }); continue; }
    if (t.status === 'idle' && !E.requirements(run, t.id)) continue;
    const who = E.personOf(run, t) || '';
    out.push({ token: t, name: names.get(who) || who, status: t.status });
  }
  return out;
}
