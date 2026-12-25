#!/usr/bin/env node
/**
 * test-factory-over.mjs — a factory run that is over, or crashed (UAT round 2 of phase 7a).
 *
 * Covers, through the runner with scripted people:
 *   - F206: stopped with an Ask me out, a request waiting or a Wait running, the
 *     run takes no answer to any of them and nothing starts again; its view asks
 *     nothing of the person and nothing of it reads as out (F62); the same once
 *     it is finished;
 *   - F207: a crashed run refuses Resume and answers, saying to use Recover;
 *     recovered (still paused) and resumed it carries on, and a Wait that came
 *     due meanwhile ends at once;
 *   - F208: a merge, Keep and Discard end the team's sessions; a Director in the
 *     middle of its turn ends when the turn does; Undo after a merge still works;
 *   - F209/F210: view.working is true only while somebody is at work, on the
 *     run's view and on the list's; F199: canDiff goes with the worktree;
 *     F195: a factory's stepCount leaves Start and End out.
 *
 * Run: node scripts/test-factory-over.mjs
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const base = mkdtempSync(join(tmpdir(), 'factory-over-'));
process.env.DATA_DIR = join(base, 'data');
process.env.FACTORY_WORKTREES_DIR = join(base, 'worktrees');
const { createFactoryRunner } = await import('../src/factory-runner.js');
const Store = await import('../src/factory-store.js');
const { fakeTeam } = await import('./factory-fixtures.mjs');

let failed = 0;
const ok = (c, l, extra) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (!c && extra !== undefined ? `\n      ${typeof extra === 'string' ? extra : JSON.stringify(extra)}` : '')); if (!c) failed++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 60000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(15); } return null; }
const sh = (a, cwd) => execFileSync('git', a, { cwd, encoding: 'utf-8' }).trim();
function repo(name) {
  const dir = join(base, 'projects', name); mkdirSync(dir, { recursive: true });
  sh(['init', '-q', '-b', 'dev'], dir); sh(['config', 'user.name', 'Person'], dir); sh(['config', 'user.email', 'p@p'], dir);
  writeFileSync(join(dir, 'a.txt'), 'a\n'); sh(['add', '.'], dir); sh(['commit', '-q', '-m', 'init'], dir);
  return dir;
}
const workIn = (msg) => (msg.match(/^Work in: (.+)$/m) || [])[1];

/** The Director, a Developer, then `step` (an Ask me or a Wait, or none) before it is back with the Director. */
function factory(step = null, settings = {}) {
  const out = !step ? [] : step.type === 'ask' ? step.ask.replies.map(x => x.id) : step.wait.kind === 'time' ? ['out'] : ['done', 'timeout'];
  return {
    name: 'Over', settings: { presets: [], ...settings },
    roster: [{ id: 'manager', name: 'Director', persona: 'x' }, { id: 'dev', name: 'Developer', persona: 'x' }],
    nodes: [{ id: 'start', type: 'start' }, { id: 'mgr', type: 'manager', label: 'Director' }, { id: 'end', type: 'end' },
      { id: 'dev', type: 'employee', employeeId: 'dev', label: 'Developer' }, ...(step ? [{ id: 'x', label: 'The step', ...step }] : [])],
    edges: [{ id: 'e1', source: 'start', target: 'mgr' }, { id: 'e2', source: 'mgr', sourceHandle: 'finish', target: 'end' }, { id: 'e3', source: 'mgr', target: 'dev' },
      { id: 'e4', source: 'dev', target: step ? 'x' : 'mgr', maxRounds: 3 }, ...out.map((h, i) => ({ id: 'o' + i, source: 'x', sourceHandle: h, target: 'mgr', maxRounds: 3 }))],
  };
}
const ASK = { type: 'ask', ask: { prompt: 'Ship it?', replies: [{ id: 'ship', label: 'Ship it' }, { id: 'later', label: 'Later' }] } };
const SIGNAL = { type: 'wait', wait: { kind: 'signal', timeout: 60 } };
const TIME = { type: 'wait', wait: { kind: 'time', minutes: 120 } };

let n = 0;
/** A run of `f` in a project of its own. The Developer works until `devGo()`. */
async function start(f, opts = {}) {
  const name = 'over' + (++n), dir = repo(name);
  const W = { name, dir, told: [], ended: [] };
  let go; const gate = new Promise(r => { go = r; });
  W.devGo = go;
  let rounds = 0;
  W.team = fakeTeam({
    manager: async (msg) => {
      if (!msg.includes('call factory_handoff')) return null;
      W.told.push(msg);
      return ++rounds === 1 ? { payload: { summary: 'go' } } : opts.holdDirector ? null : { payload: { summary: 'Add hello. It says hello.', finish: true } };
    },
    dev: async (msg, s) => { if (!msg.includes('call factory_handoff')) return null; await gate; if (!s.alive) return null; writeFileSync(join(workIn(msg), 'hello.txt'), 'hello\n'); return { payload: { summary: 'pushed' } }; },
  });
  W.team.agents.end = (id) => { W.ended.push(id); const s = W.team.sessions.get(id); if (s) s.alive = false; };
  W.opts = { dataDir: join(base, 'data-' + name), agents: W.team.agents, getProject: () => ({ path: dir }), getFactory: () => ({ factory: f }), settleMs: 200, permissionBatchMs: 20 };
  W.boot = () => { W.r = createFactoryRunner(W.opts); W.team.setRunner(W.r); return W.r; };
  W.boot();
  const st = await W.r.startRun({ project: name, factoryId: 'x', task: 'Say hello' });
  if (!st.ok) throw new Error(JSON.stringify(st));
  W.id = st.run.id; W.first = st.run;
  W.run = () => W.r.getRun(W.id);
  W.row = () => W.r.listRuns().find(x => x.id === W.id);
  W.journal = () => readFileSync(join(W.opts.dataDir, 'factory-runs', W.id, 'events.jsonl'), 'utf-8').trim().split(/\r?\n/).length;
  W.chat = (who) => W.team.of(who)[0];
  return W;
}

// ─── F206: a run that is over takes no answers ───
{
  const W = await start(factory(ASK));
  await until(() => W.chat('dev')?.msgs.length);
  ok(W.run().view.working === true && W.row().view.working === true, 'working: true while the Developer works, on the run and in the list');
  W.devGo();
  const ask = await until(() => W.run().asks[0]);
  const v = W.run().view;
  ok(ask && v.waiting.some(x => x.kind === 'ask') && v.working === false && W.row().view.working === false, 'working: false while only an Ask me is out');
  ok(W.run().canDiff === true, 'canDiff: true while the worktree is there');
  ok(Object.values(W.run().edgeCounts).length > 0 && Object.values(W.run().edgeCounts).every(x => x > 0) && !('edgeCounts' in W.row()), 'edgeCounts: how often each connection was taken, on the run alone');

  await W.r.stopRun(W.id);
  const r = W.run();
  ok(r.status === 'stopped' && r.asks.length === 0 && r.view.waiting.length === 0 && r.waitingOn === '' && r.view.out.length === 0, 'F206: stopped with an Ask me out: nothing waits on the person', { asks: r.asks, waiting: r.view.waiting, on: r.waitingOn });
  const before = W.journal(), chats = W.team.sessions.size, told = W.told.length;
  const a = await W.r.askReply(W.id, ask.tokenId, 'ship', '');
  ok(!a.ok && a.error === 'The run is stopped; it takes no more answers', 'F206: its answer is refused, saying why', a);
  const res = await W.r.resume(W.id);
  ok(!res.ok && /nothing to resume/.test(res.error), 'F206: and there is nothing to resume', res);
  await sleep(150);
  ok(W.journal() === before && W.run().status === 'stopped' && W.team.sessions.size === chats && W.told.length === told && !W.chat('manager').alive, 'F206: nothing changed: no line in its journal, no Director started, still stopped');
  // The same after a restart of Crundi.
  W.r.dispose(); W.boot(); W.r.load();
  ok(!(await W.r.askReply(W.id, ask.tokenId, 'ship', '')).ok && W.run().status === 'stopped' && W.run().view.waiting.length === 0, 'F206: refused after a restart of Crundi too');
  W.r.dispose();
}
{
  const W = await start(factory());
  const dev = await until(() => W.chat('dev')?.msgs.length && W.chat('dev'));
  W.team.ask(dev.id, { toolName: 'Bash', input: { command: 'npm run x' } });
  const p = await until(() => W.run().permissions?.[0] || W.run().view.waiting.find(x => x.kind === 'permission'));
  ok(W.run().view.working === false, 'working: false while the only person at work waits for a permission');
  await W.r.stopRun(W.id);
  const before = W.journal();
  const a = await W.r.personDecides(W.id, { id: p.id, allow: true }), b = await W.r.answerPermissions(W.chat('manager').id, [{ id: p.id, allow: true }]);
  ok(!a.ok && !b.ok && W.journal() === before && W.run().view.waiting.length === 0, 'F206: a request of a stopped run cannot be allowed', { a, b, waiting: W.run().view.waiting, lines: [before, W.journal()] });
  W.r.dispose();
}
{
  const W = await start(factory(SIGNAL)); W.devGo();
  const tok = await until(() => W.run().tokens.find(t => t.status === 'wait' && t.wait.signalPath));
  ok(W.run().view.working === false && W.run().view.tree.every(x => x.state.dot !== 'live'), 'working: false while only a Wait runs, and no dot is live');
  await W.r.pause(W.id);
  await W.r.stopRun(W.id);
  ok(W.run().status === 'stopped' && W.run().view.line === 'Stopped' && !W.run().paused && !W.run().waitingOn, 'F206: paused and then stopped, it reads Stopped', { line: W.run().view.line, paused: W.run().paused });
  const e = await W.r.endWait(W.id, tok.id, { key: tok.wait.signalPath.split('key=')[1] });
  ok(!e.ok && /takes no more answers/.test(e.error) && W.run().status === 'stopped' && !W.chat('manager').alive, 'F206: a signal that comes late for a stopped run changes nothing', e);
  W.r.dispose();
}

// ─── F207: crashed is recovered first, then resumed ───
{
  const W = await start(factory(TIME)); W.devGo();
  const tok = await until(() => W.run().tokens.find(t => t.status === 'wait' && t.wait.deadline));
  await W.r.pause(W.id);
  W.r.dispose();
  // Crundi was down for longer than the wait: its deadline in the journal is past when it is back.
  for (const f of ['events.jsonl', 'run.json']) {
    const p = join(W.opts.dataDir, 'factory-runs', W.id, f);
    writeFileSync(p, readFileSync(p, 'utf-8').split(tok.wait.deadline).join(new Date(Date.now() - 60_000).toISOString()));
  }
  W.boot(); W.r.load();
  ok(W.run().status === 'crashed' && W.run().view.waiting.every(x => x.kind === 'crash') && W.run().view.waiting.length === 1 && W.run().view.working === false, 'F207: after the restart it is crashed: only the crash waits on the person, and nobody works', W.run().view.waiting);
  const before = W.journal();
  const res = await W.r.resume(W.id);
  ok(!res.ok && res.error === 'This run crashed: use Recover first, then resume it' && W.run().status === 'crashed' && W.journal() === before, 'F207: Resume is refused while it is crashed, naming Recover', res);
  const rec = await W.r.recover(W.id);
  ok(rec.ok && W.run().status === 'paused', 'F207: Recover works, and it is paused as it was', { rec: rec.error, status: W.run().status });
  await sleep(300);
  ok(W.run().tokens.some(t => t.status === 'wait'), 'F207: the overdue Wait holds while the run is paused');
  const t0 = Date.now();
  const go = await W.r.resume(W.id);
  ok(go.ok && await until(() => W.run().status === 'finishing', 15000), 'F207: resumed, the overdue Wait ends at once and the run goes on to its end', { go, status: W.run().status, ms: Date.now() - t0 });
  W.r.dispose();
}
{
  const W = await start(factory(ASK)); W.devGo();
  const ask = await until(() => W.run().asks[0]);
  W.r.dispose(); W.boot(); W.r.load();
  const a = await W.r.askReply(W.id, ask.tokenId, 'ship', '');
  ok(!a.ok && a.error === 'This run crashed: use Recover first, then answer' && W.run().status === 'crashed', 'F207: an answer to a crashed run is refused too, naming Recover', a);
  await W.r.recover(W.id);
  ok(W.run().asks.length === 1 && (await W.r.askReply(W.id, ask.tokenId, 'ship', '')).ok && await until(() => W.run().status === 'finishing'), 'F207: recovered, the same question is answered and the run goes on');
  W.r.dispose();
}

// ─── F208: the end of the run ends its team ───
for (const [how, word] of [['merge', 'Merge'], ['keep', 'Keep branch'], ['discard', 'Discard']]) {
  const W = await start(factory()); W.devGo();
  await until(() => W.run().status === 'finishing' && W.chat('manager').cards?.[0]);
  ok(W.run().view.working === false && W.run().canDiff === true, `${word}: before it, nobody works and the changes can be read`);
  const res = await W.r.finishAction(W.id, how);
  ok(res.ok && [...W.team.sessions.values()].every(s => !s.alive) && W.ended.join() === W.chat('manager').id, `F208: ${word} ends the team: the members' chats closed, the Director's Claude Code ended and its chat kept`, { res: res.error, ended: W.ended });
  ok(W.run().canDiff === false && W.row().canDiff === false && !existsSync(W.first.worktree), `canDiff: false after ${word}, with the worktree gone`);
  ok(W.run().asks.length === 0 && !(await W.r.askReply(W.id, 't1', 'ship', '')).ok && W.run().view.waiting.length === 0, `F206: ${word}: a finished run takes no answers`);
  if (how === 'merge') {
    ok(existsSync(join(W.dir, 'hello.txt')), 'F208: the merge is in the checkout');
    const un = await W.r.finishAction(W.id, 'undo');
    ok(un.ok && !existsSync(join(W.dir, 'hello.txt')) && W.chat('manager').cards[0].state === 'undone' && !W.chat('manager').alive, 'F208: Undo still works with the team ended, and the card says so', un.error);
  }
  W.r.dispose();
}
{
  // An automatic merge happens inside the Director's own turn: it may say so before its session ends.
  const W = await start(factory(null, { mergeMode: 'auto' }));
  const m = await until(() => W.chat('manager'));
  W.devGo();
  await until(() => W.chat('dev')?.msgs.length);
  m.state = 'working';
  await until(() => W.run().status === 'finished' && !W.chat('dev').alive);
  ok(m.alive && !W.ended.length, 'F208: a Director in the middle of its turn is not cut off by the merge');
  m.state = 'idle'; W.team.emit(m.id, { type: 'state', state: 'idle' });
  await sleep(50);
  m.state = 'working'; W.team.emit(m.id, { type: 'state', state: 'working' });
  await sleep(400);
  ok(m.alive, 'F208: nor by a short stop within it');
  m.state = 'idle'; W.team.emit(m.id, { type: 'state', state: 'idle' });
  ok(await until(() => !m.alive && W.ended.length === 1, 5000), 'F208: and it ends once its turn is over');
  W.r.dispose();
}

// ─── The tree of a run with managers: nothing out once it is stopped (F62) ───
{
  const { branched } = await import('./factory-fixtures.mjs');
  const dir = repo('out');
  const team = fakeTeam({ manager: async (msg) => (msg.includes('call factory_handoff') ? { payload: { summary: 'go', send: [{ branch: 'Mobile', message: 'a' }, { branch: 'Web', message: 'b' }] } } : null) });
  const r = createFactoryRunner({ dataDir: join(base, 'data-out'), agents: team.agents, getProject: () => ({ path: dir }), getFactory: () => ({ factory: branched() }), settleMs: 10_000 });
  team.setRunner(r);
  const st = await r.startRun({ project: 'out', factoryId: 'x', task: 't' });
  await until(() => r.getRun(st.run.id).branches[0]?.list.filter(b => b.out).length === 2 && team.of('lead').length);
  ok(r.getRun(st.run.id).view.working === true, 'working: true while a department works');
  await r.stopRun(st.run.id);
  const b = r.getRun(st.run.id).branches.flatMap(x => x.list);
  ok(b.every(x => !x.out) && b.filter(x => x.stopped).length === 2 && r.getRun(st.run.id).view.out.length === 0, 'F62: once stopped nothing is out; what was out says it was stopped', b);
  r.dispose();
}

// ─── F195: stepCount ───
{
  const f = factory(ASK);
  const s = Store.createFactory({ name: 'Over', definition: f });
  ok(s.ok !== false, 'stepCount: the factory saves', s.error);
  const row = Store.listFactories().find(x => x.name === 'Over');
  ok(row && row.nodeCount === 5 && row.stepCount === 3, 'F195: a factory\'s stepCount leaves Start and End out; nodeCount is as it was', row && { nodeCount: row.nodeCount, stepCount: row.stepCount });
}

try { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* Windows may still hold a file; it is a temp folder */ }
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
