// Runs of every kind for the Android replay's test (factory-replay.json): the
// real engine driven at random, always the same way (a seeded generator),
// through factories with departments, and after each step what the web's canvas
// (tools/factory-flow/src/live.js, without the server's view) says of each
// department. Android has only the history lines up to that step; its own
// words must be the same (FactoryReplayTest.kt, UAT F266).
import * as E from '../../src/factory-engine.js';
import { normalizeFactory, validateFactory, layoutFactory, branchesOf } from '../../src/factory-model.js';
import { departments } from '../../tools/factory-flow/src/convert.js';
import { liveDecor } from '../../tools/factory-flow/src/live.js';
import { branched, finishOnward } from '../../scripts/factory-fixtures.mjs';

const person = (id, more = {}) => ({ id, name: id.toUpperCase(), persona: id + '.', ...more });
const lead = (id) => person(id, { role: 'manager', department: 'Dept ' + id });
const step = (id) => ({ id, type: 'employee', employeeId: id, label: id.toUpperCase() });
const yesno = (id, rosterId) => ({ id, type: 'decision', label: id, decision: { kind: 'yesno', question: id + '?', answeredBy: rosterId } });
function make(name, people, nodes, edges, branches) {
  return {
    name,
    roster: [{ id: 'manager', name: 'Director', persona: 'Runs it.' }, ...people],
    nodes: [{ id: 'start', type: 'start' }, { id: 'dir', type: 'manager', label: 'Director', ...(branches ? { branches } : {}) }, { id: 'end', type: 'end' }, ...nodes],
    edges: [{ id: 'e_s', source: 'start', target: 'dir' }, { id: 'e_f', source: 'dir', sourceHandle: 'finish', target: 'end' }, ...edges.map(([source, sourceHandle, target, more], i) => ({ id: 'e' + i, source, sourceHandle, target, ...more }))],
  };
}
const two = [{ id: 'x', name: 'X' }, { id: 'y', name: 'Y' }];

/** The factories the walks go through; each must be valid. */
function factories() {
  return [
    ['the example', branched()],
    ['finish onward', finishOnward()],
    // A department in a department, both leading on after their Finish.
    ['three levels', make('Levels', [lead('m'), lead('k'), person('a'), person('b'), person('c'), person('t'), person('u')],
      [{ id: 'm', type: 'manager', employeeId: 'm', label: 'M', branches: two }, { id: 'k', type: 'manager', employeeId: 'k', label: 'K', branches: two }, step('a'), step('b'), step('c'), step('t'), step('u'), yesno('okk', 't'), yesno('okm', 'u')],
      [['dir', 'one', 'm'], ['m', 'x', 'k'], ['k', 'x', 'a'], ['a', 'out', 'k'], ['k', 'y', 'b'], ['b', 'out', 'k'], ['k', 'finish', 't'], ['t', 'out', 'okk'], ['okk', 'yes', 'm'], ['okk', 'no', 'k', { maxRounds: 2 }],
        ['m', 'y', 'c'], ['c', 'out', 'm'], ['m', 'finish', 'u'], ['u', 'out', 'okm'], ['okm', 'yes', 'dir'], ['okm', 'no', 'm', { maxRounds: 2 }]],
      [{ id: 'one', name: 'One' }])],
    // A Director without branches: its department is reached over its plain "out", and its Finish leads on.
    ['a plain way out', make('Plain', [lead('m'), person('a'), person('b'), person('t')],
      [{ id: 'm', type: 'manager', employeeId: 'm', label: 'M', branches: two }, step('a'), step('b'), step('t'), yesno('ok', 't')],
      [['dir', 'out', 'm'], ['m', 'x', 'a'], ['a', 'out', 'm'], ['m', 'y', 'b'], ['b', 'out', 'm'], ['m', 'finish', 't'], ['t', 'out', 'ok'], ['ok', 'yes', 'dir', { maxRounds: 4 }], ['ok', 'no', 'm', { maxRounds: 3 }]])],
    // Steps, a decision, an Ask me and a Wait before the manager in its branch: the work reaches it later, or never.
    ['steps before the manager', make('Before', [lead('m'), person('p'), person('q'), person('a'), person('b')],
      [step('p'), yesno('big', 'p'), step('q'), { id: 'm', type: 'manager', employeeId: 'm', label: 'M', branches: two }, step('a'), step('b')],
      [['dir', 'one', 'p'], ['p', 'out', 'big'], ['big', 'yes', 'm'], ['big', 'no', 'dir'], ['m', 'x', 'a'], ['a', 'out', 'm'], ['m', 'y', 'b'], ['b', 'out', 'm'], ['m', 'finish', 'dir'], ['dir', 'two', 'q'], ['q', 'out', 'dir']],
      [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }])],
    ['a question and a wait before it', make('Asked', [lead('m'), person('p'), person('a'), person('t')],
      [step('p'), { id: 'ask', type: 'ask', label: 'Go on?', ask: { prompt: 'Go on?', replies: [{ id: 'go', label: 'Go' }, { id: 'back', label: 'Back' }] } }, { id: 'w', type: 'wait', label: 'Wait', wait: { kind: 'time', minutes: 5 } },
        { id: 'm', type: 'manager', employeeId: 'm', label: 'M', branches: [two[0]] }, step('a'), step('t')],
      [['dir', 'one', 'p'], ['p', 'out', 'ask'], ['ask', 'go', 'w'], ['ask', 'back', 'dir'], ['w', 'out', 'm'], ['m', 'x', 'a'], ['a', 'out', 'm'], ['m', 'finish', 't'], ['t', 'out', 'dir']],
      [{ id: 'one', name: 'One' }])],
    // Parallel steps and their Join before the manager; with none of them picked the work passes the Join at once.
    ['a join before the manager', make('Joined', [lead('m'), person('p'), person('a'), person('b'), person('c')],
      [step('p'), { id: 'which', type: 'decision', label: 'Which?', decision: { kind: 'many', question: 'Which?', options: [{ id: 'oa', label: 'A' }, { id: 'ob', label: 'B' }] } }, step('a'), step('b'),
        { id: 'j', type: 'join', label: 'Done', join: { forkId: 'which' } }, { id: 'm', type: 'manager', employeeId: 'm', label: 'M', branches: [two[0]] }, step('c')],
      [['dir', 'one', 'p'], ['p', 'out', 'which'], ['which', 'oa', 'a'], ['which', 'ob', 'b'], ['which', 'none', 'j'], ['a', 'out', 'j'], ['b', 'out', 'j'], ['j', 'out', 'm'], ['m', 'x', 'c'], ['c', 'out', 'm'], ['m', 'finish', 'dir']],
      [{ id: 'one', name: 'One' }])],
    // A manager without branches: its one loop hands the work on and gets it back.
    ['a manager without branches', make('Loop', [lead('m'), person('a'), person('t')],
      [{ id: 'm', type: 'manager', employeeId: 'm', label: 'M' }, step('a'), yesno('ok', 't'), step('t')],
      [['dir', 'one', 'm'], ['m', 'out', 'a'], ['a', 'out', 't'], ['t', 'out', 'ok'], ['ok', 'yes', 'm', { maxRounds: 3 }], ['ok', 'no', 'a', { maxRounds: 2 }], ['m', 'finish', 'dir']],
      [{ id: 'one', name: 'One' }])],
    // The way to the manager decided by somebody else, and by the Director as it sends the branch out; a Wait that can time out.
    ['decided by others', make('Decided', [lead('m'), person('p'), person('q'), person('a')],
      [yesno('first', 'manager'), step('p'), yesno('go', 'q'), { id: 'w', type: 'wait', label: 'Build', wait: { kind: 'command', command: 'true', every: 1, timeout: 5 } },
        { id: 'm', type: 'manager', employeeId: 'm', label: 'M', branches: [two[0]] }, step('a')],
      [['dir', 'one', 'first'], ['first', 'yes', 'm'], ['first', 'no', 'p'], ['p', 'out', 'go'], ['go', 'yes', 'w'], ['go', 'no', 'dir'], ['w', 'done', 'm'], ['w', 'timeout', 'dir'], ['m', 'x', 'a'], ['a', 'out', 'm'], ['m', 'finish', 'dir']],
      [{ id: 'one', name: 'One' }])],
    // One department's Finish leads into the next department.
    ['department to department', make('Chain', [lead('m'), lead('k'), person('a'), person('b')],
      [{ id: 'm', type: 'manager', employeeId: 'm', label: 'M', branches: [two[0]] }, { id: 'k', type: 'manager', employeeId: 'k', label: 'K', branches: [two[1]] }, step('a'), step('b')],
      [['dir', 'one', 'm'], ['m', 'x', 'a'], ['a', 'out', 'm'], ['m', 'finish', 'k'], ['k', 'y', 'b'], ['b', 'out', 'k'], ['k', 'finish', 'dir']],
      [{ id: 'one', name: 'One' }])],
  ];
}

/** Numbers in 0..1, the same ones each time (mulberry32). */
function random(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function walk(f, seed, steps = 45) {
  const rnd = random(seed), pick = (l) => l[Math.floor(rnd() * l.length)];
  const nodes = new Map(f.nodes.map(n => [n.id, n]));
  const deps = [...departments(f).keys()];
  let run = E.start(E.createRun({ id: 'r', project: 'p', factory: f, task: 't', v: 2 })).run;
  const points = [];
  const say = () => {
    const d = liveDecor({ f: run.snapshot, state: run, live: false, times: { handedAt: new Map(), arrived: new Map(), hot: new Set() } });
    const p = { n: run.history.length, says: deps.map(id => d.frames.get(id).sub) };
    if (points.length && points.at(-1).n === p.n) points.pop();
    points.push(p);
  };
  say();
  // Only what this person is asked: the decisions on their own way out, and on the branches they send.
  const asked = (o, ids = new Set()) => { if (o && typeof o === 'object') { if (o.decision?.id) ids.add(o.decision.id); for (const v of Object.values(o)) asked(v, ids); } return ids; };
  const answers = (t) => {
    const a = {}, mine = asked(E.requirements(run, t.id));
    for (const n of f.nodes) {
      if (!mine.has(n.id)) continue;
      const ids = (n.decision.options || []).map(o => o.id);
      a[n.id] = n.decision.kind === 'many' ? ids.filter(() => rnd() < 0.6) : ids.length ? pick(ids) : rnd() < 0.6 ? 'yes' : 'no';
    }
    return a;
  };
  const act = () => {
    const t = pick(run.tokens);
    if (t.status === 'ask') return E.askReply(run, t.id, pick(nodes.get(t.nodeId).ask.replies).id);
    if (t.status === 'wait') return E.waitDone(run, t.id, rnd() < 0.3 ? 'timeout' : 'done');
    if (!['work', 'answer', 'idle'].includes(t.status)) return null;
    if (t.nodeId !== 'dir' && rnd() < 0.04) return E.handoff(run, t.id, { escalate: 'stuck' });
    // Given up by the runner (a chat that would not start, a merge that failed).
    if (t.nodeId !== 'dir' && rnd() < 0.02) return E.escalate(run, t.id, 'gone');
    const own = branchesOf(nodes.get(t.nodeId));
    const p = { summary: 's', answers: answers(t) };
    if (nodes.get(t.nodeId).type === 'manager' && t.status !== 'answer') {
      // The Director ends the run only now and then, so the walks go on.
      if (rnd() < (t.nodeId === 'dir' ? 0.05 : 0.45)) p.finish = true;
      else if (own.length) p.send = own.filter(() => rnd() < 0.6).map(b => ({ branch: b.id, message: 'go' }));
    }
    return E.handoff(run, t.id, p);
  };
  for (let done = 0, tries = 0; done < steps && tries < 600 && ['running', 'waiting'].includes(run.status) && run.history.length < 190; tries++) {
    const res = act();
    if (!res || !res.ok) continue;
    run = res.run; done++; say();
  }
  const keep = ['seq', 'type', 'nodeId', 'branch', 'round', 'finish', 'escalated', 'answers', 'reply', 'outcome'];
  const used = new Set(f.nodes.filter(n => n.type === 'decision').map(n => n.id));
  return {
    history: run.history.map(h => Object.fromEntries(keep.filter(k => h[k] !== undefined && h[k] !== false && h[k] !== '').map(k => [k, h[k]]).filter(([k]) => k !== 'answers' || used.size))),
    points: points.map(p => [p.n, ...p.says]),
  };
}

export function replayWalks(each = 8) {
  return {
    _note: 'GENERATED by android/tools/gen-factory-data.mjs (replay-walks.mjs): runs driven through the real engine, and what the web says of each department after each step. Do not edit: run the script again.',
    cases: factories().map(([name, raw], i) => {
      const v = validateFactory(raw);
      if (!v.ok && v.errors.length) throw new Error('replay-walks: "' + name + '" is not valid: ' + v.errors.map(e => e.message).join('; '));
      const f = layoutFactory(normalizeFactory(raw));
      // The notes a line can ask for say nothing about a department.
      for (const e of f.edges) if (e.requireNote) e.requireNote = false;
      return { name, factory: f, departments: [...departments(f).keys()], runs: Array.from({ length: each }, (_, k) => walk(f, 1000 * (i + 1) + k)) };
    }),
  };
}
