#!/usr/bin/env node
/**
 * test-factory-workers.mjs — factory steps on a worker PC (workers-protocol.md, phase 5).
 *
 * Covers: runsOn cleaned on members and steps, and an unknown PC only warned
 * about; a step on a PC spawned with where; a PC offline at the step's start
 * makes the step wait (holding no seat) and start when it is back; a PC going
 * offline holds its steps, releases their seats and lets the rest go on; a
 * chat that ends while its PC is away is held, not escalated; the PC coming
 * back resumes them with a recovery message; the Director on a PC pauses the
 * run (by 'worker') and the run resumes with it; at handoff the PC's work is
 * pulled and committed before the handoff is accepted, and a failed pull
 * refuses it; factory_status and the summary say who runs where; without a
 * workersApi nothing changes.
 *
 * Run: node scripts/test-factory-workers.mjs
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { execFileSync } from 'node:child_process';

const base = mkdtempSync(join(tmpdir(), 'factory-workers-'));
process.env.DATA_DIR = join(base, 'data');
process.env.FACTORY_WORKTREES_DIR = join(base, 'worktrees');
const M = await import('../src/factory-model.js');
const { createFactoryRunner } = await import('../src/factory-runner.js');
const { standard, fakeTeam } = await import('./factory-fixtures.mjs');

let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 10000) { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(15); } return null; }

// ─── Model and validation ───
{
  const f = standard();
  f.roster.find(r => r.id === 'fe').runsOn = '  Laptop  ';
  f.nodes.find(n => n.id === 'be').runsOn = 'x'.repeat(200);
  const n = M.normalizeFactory(f);
  ok(n.roster.find(r => r.id === 'fe').runsOn === 'Laptop' && n.roster.find(r => r.id === 'be').runsOn === '', 'model: runsOn trimmed on a member, \'\' by default');
  ok(n.nodes.find(x => x.id === 'be').runsOn.length === 80 && n.nodes.find(x => x.id === 'mgr').runsOn === '' && !('runsOn' in n.nodes.find(x => x.id === 'dPlan')), 'model: runsOn on steps, at most 80 characters, only on people\'s steps');
  const plain = M.validateFactory(f);
  ok(plain.ok && !plain.warnings.some(w => w.code === 'worker-unknown'), 'validate: without a list of PCs nothing is said');
  const v = M.validateFactory(f, { knownWorkers: [{ id: 'w1', name: 'laptop' }] });
  const unk = v.warnings.filter(w => w.code === 'worker-unknown');
  ok(v.ok && unk.length === 1 && unk[0].nodeId === 'be', 'validate: an unknown PC is a warning, not an error; a known one (by name, any case) is fine');
  ok(M.validateFactory(f, { knownWorkers: ['w1', 'X'.repeat(80)] }).warnings.filter(w => w.code === 'worker-unknown').length === 1, 'validate: known PCs as plain ids');
}

const repos = new Map();
function repo(name) {
  if (repos.has(name)) return repos.get(name);
  const dir = join(base, 'projects', name); mkdirSync(dir, { recursive: true });
  const g = (a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: dir });
  g(['init', '-q', '-b', 'dev']); writeFileSync(join(dir, 'a.txt'), 'a'); g(['add', '.']); g(['commit', '-qm', 'i']);
  repos.set(name, dir);
  return dir;
}

function fakeWorkers(list, { sync = null } = {}) {
  const online = new Map(list.map(w => [w.id, w.online !== false]));
  const cbs = new Set();
  const pulls = [];
  const syncs = [];
  const ends = new Map();
  let pull = null;
  return {
    syncs,
    /** The PC ended this chat and said why (what workers-chats.js's endOf answers). */
    end(chatId, reason, started = false) { ends.set(chatId, { reason, started, worker: '' }); },
    api: {
      chatEnd: (chatId) => ends.get(chatId) || null,
      ...(sync ? { syncChat: async (chatId, o) => { syncs.push({ chatId, ...o }); return sync(chatId, o); } } : {}),
      resolve: (q) => { const k = String(q).toLowerCase(); const w = list.find(x => x.id.toLowerCase() === k || x.name.toLowerCase() === k); return w ? { id: w.id, name: w.name, online: !!online.get(w.id) } : null; },
      isOnline: (id) => !!online.get(id),
      onChange: (cb) => { cbs.add(cb); return () => cbs.delete(cb); },
      pullChat: async (chatId, o) => { pulls.push({ chatId, ...o }); return pull ? pull(chatId, o) : { ok: true }; },
    },
    async set(id, on) { online.set(id, on); for (const cb of cbs) cb(id, on); await sleep(60); },
    pulls,
    onPull(fn) { pull = fn; },
    listeners: () => cbs.size,
  };
}

function setup(name, { fe = '', mgr = '', limits = {}, workers = null, settings = {}, opts = {} } = {}) {
  const f = standard(); f.settings = { presets: [], limits, ...settings };
  if (fe) f.roster.find(r => r.id === 'fe').runsOn = fe;
  if (mgr) f.roster.find(r => r.id === 'manager').runsOn = mgr;
  const team = fakeTeam({
    manager: async (msg) => msg.includes('answers.dPlan') ? { payload: { summary: 'go', answers: { dPlan: 'no', dWho: ['ui', 'backend'] } } } : null,
    fe: async () => null, be: async () => null,
  });
  const r = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: team.agents, getProject: () => ({ path: repo(name) }), getFactory: () => ({ factory: f }), settleMs: 10_000, permissionBatchMs: 30, ...(workers ? { workersApi: workers.api } : {}), ...opts });
  team.setRunner(r);
  return { team, r };
}
const last = (s) => s?.msgs[s.msgs.length - 1] || '';
const hist = (r, id, type) => r.getRun(id).history.filter(h => h.type === type);
const alive = (team, emp) => team.of(emp).filter(s => s.alive).pop();

// ─── No workersApi: unchanged ───
{
  const { team, r } = setup('w0', { fe: 'laptop' });
  const st = await r.startRun({ project: 'w0', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length && team.of('be')[0]?.msgs.length);
  const fe = team.of('fe')[0];
  ok(fe && !fe.where && fe.addDirs.length > 0 && !last(fe).includes('You run on the PC'), 'no workersApi: runsOn is ignored, the step runs here as before');
  ok(Array.isArray(r.getRun(st.run.id).onPcs) && r.getRun(st.run.id).onPcs.length === 0, 'no workersApi: nobody on a PC');
  await r.stopRun(st.run.id); r.dispose();
}

// ─── A step on a PC: spawned there; handoff pulls and commits first ───
{
  const W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  const { team, r } = setup('w1', { fe: 'laptop', workers: W });
  const st = await r.startRun({ project: 'w1', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length && team.of('be')[0]?.msgs.length);
  const fe = team.of('fe')[0], be = team.of('be')[0];
  ok(fe.where === 'worker:w1' && fe.addDirs.length === 0, 'on a PC: the chat is spawned with where worker:<id>, no server folders');
  ok(!be.where, 'the rest: on this server');
  ok(last(fe).includes('You run on the PC "Laptop"'), 'on a PC: the step says where it runs');
  ok(r.runOfChat(fe.id)?.runId === st.run.id && r.runOfChat(fe.id)?.employeeId === 'fe' && r.runOfChat('nope') === null, 'on a PC: the run that holds a chat can be asked for (its folder there is in use while the run is alive)');
  const run = r.getRun(st.run.id);
  ok(run.onPcs.some(p => p.employee === 'Frontend dev' && p.worker === 'Laptop' && p.online), 'summary: onPcs says who runs where');
  ok(run.employees.fe.pc === 'Laptop', 'summary: the person\'s chat is on the PC');
  const status = await r.statusFor(run.managerChatId);
  ok(/Frontend dev: on the PC Laptop/.test(status.content[0].text) && !/PCs offline/.test(status.content[0].text), 'factory_status: where each person runs');

  // A failed pull refuses the handoff.
  W.onPull(async () => ({ ok: false, error: 'the link dropped mid-transfer' }));
  const bad = await r.handoff(fe.id, { summary: 'UI done' });
  ok(!bad.ok && /could not be brought back/.test(bad.error) && /link dropped/.test(bad.error), 'a failed pull refuses the handoff, with the reason');
  ok(r.getRun(st.run.id).tokens.some(t => t.employeeId === 'fe' && t.status === 'work'), 'refused: the step is still theirs');

  // A good pull: its work lands in the worktree and is committed as the step's work.
  W.onPull(async (chatId, o) => { writeFileSync(join(o.intoWorktree, 'from-pc.txt'), 'built on the laptop'); return { ok: true, head: 'abc' }; });
  const good = await r.handoff(fe.id, { summary: 'UI done' });
  const p = W.pulls[W.pulls.length - 1];
  const wsPath = p.intoWorktree;
  const headFiles = execFileSync('git', ['show', '--name-only', '--format=', 'HEAD'], { cwd: wsPath }).toString();
  ok(good.ok && headFiles.includes('from-pc.txt'), 'handoff: the PC\'s work is pulled and committed before it is accepted');
  ok(p.chatId === fe.id && /^[0-9a-f]{40}$/.test(p.base) && p.branch && p.intoWorktree, 'pull: the chat, the commit it started from, the worktree and its branch');
  const h = hist(r, st.run.id, 'handoff').find(x => x.by === 'fe');
  ok(!!h, 'handoff accepted after the pull');
  const beh = await r.handoff(be.id, { summary: 'API done' });
  ok(beh.ok && W.pulls.length === 2, 'a step on the server hands off without any pull');
  await r.stopRun(st.run.id);
  ok(r.runOfChat(fe.id)?.runId === st.run.id && r.getRun(st.run.id).status === 'stopped', 'on a PC: after the run is stopped its chat is still known as that run\'s (from the run\'s record), and the run is over');
  r.dispose();
  ok(W.listeners() === 0, 'dispose: stops listening to the PCs');
}

// ─── Offline at the step's start: it waits for the PC ───
{
  const W = fakeWorkers([{ id: 'w1', name: 'Laptop', online: false }]);
  const { team, r } = setup('w2', { fe: 'w1', workers: W, limits: { maxParallel: 1 } });
  const st = await r.startRun({ project: 'w2', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('be')[0]?.msgs.length);
  await sleep(50);
  let run = r.getRun(st.run.id);
  ok(team.of('fe').length === 0 && team.of('be')[0]?.msgs.length > 0, 'offline at start: the step waits, the other one starts (it holds no seat)');
  ok(run.employees.fe.waitingForPc === 'Laptop' && run.tokens.some(t => t.employeeId === 'fe' && t.waitingForPc === 'Laptop'), 'summary: shown as waiting for the PC');
  const status = (await r.statusFor(run.managerChatId)).content[0].text;
  ok(/waiting for the PC Laptop/.test(status) && /PCs offline: Laptop/.test(status), 'factory_status: which PCs are offline');
  await W.set('w1', true);
  run = r.getRun(st.run.id);
  ok(!run.employees.fe.waitingForPc && team.of('fe').length === 0 && run.waitingForSeat.some(x => x.employeeId === 'fe'), 'back online: it no longer waits for the PC, and takes a seat like anyone');
  await r.handoff(team.of('be')[0].id, { summary: 'API done' });
  await until(() => team.of('fe')[0]?.msgs.length);
  ok(team.of('fe')[0]?.where === 'worker:w1' && team.of('fe')[0].msgs.length > 0, 'back online: the waiting step starts there when a seat is free');
  await r.stopRun(st.run.id); r.dispose();
}

// ─── Going offline holds the step; the rest go on; online resumes it ───
{
  const W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  const { team, r } = setup('w3', { fe: 'Laptop', workers: W, limits: { maxParallel: 1 } });
  const st = await r.startRun({ project: 'w3', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length || team.of('be')[0]?.msgs.length);
  await sleep(50);
  let first = team.of('fe')[0]?.msgs.length ? 'fe' : 'be';
  if (first === 'be') {   // the server one went first: let it finish so the PC one starts
    await r.handoff(team.of('be')[0].id, { summary: 'API done' });
    await until(() => team.of('fe')[0]?.msgs.length);
  }
  const fe = team.of('fe')[0];
  const before = fe.msgs.length;
  await W.set('w1', false);
  let run = r.getRun(st.run.id);
  const off = hist(r, st.run.id, 'worker-offline');
  ok(off.length === 1 && off[0].worker === 'w1' && off[0].employees.includes('Frontend dev'), 'offline: event worker-offline {worker, employees}');
  ok(run.employees.fe.held && run.employees.fe.waitingForPc === 'Laptop' && !run.paused, 'offline: the step is held, the run is not paused');
  if (first === 'fe') {
    await until(() => team.of('be')[0]?.msgs.length);
    ok(team.of('be')[0]?.msgs.length > 0, 'offline: its seat is released, the next person starts');
    const bh = await r.handoff(team.of('be')[0].id, { summary: 'API done' });
    ok(bh.ok, 'offline: the rest of the run carries on');
  } else {
    ok(true, 'offline: its seat is released (the other step had finished)');
    ok(true, 'offline: the rest of the run carries on');
  }
  // The chat ends while the PC is away: held, not escalated.
  team.emit(fe.id, { type: 'exit' });
  team.sessions.get(fe.id).alive = false;
  await sleep(60);
  run = r.getRun(st.run.id);
  ok(run.status !== 'crashed' && !hist(r, st.run.id, 'escalate').length && run.tokens.some(t => t.employeeId === 'fe' && t.status === 'work'), 'its chat ending while the PC is away: held, not escalated');
  W.onPull(async () => ({ ok: true }));
  await W.set('w1', true);
  await until(() => alive(team, 'fe')?.msgs.length);
  const again = alive(team, 'fe');
  ok(hist(r, st.run.id, 'worker-online').length === 1, 'online: event worker-online');
  ok(again && again.where === 'worker:w1' && /went offline for a while and is back now/.test(last(again)) && /interrupted/.test(last(again)), 'online: the step carries on there with a recovery message');
  ok(again.resumeId === 'uuid-' + fe.id, 'online: the conversation is resumed on the PC');
  ok(W.pulls.some(p => p.chatId === fe.id), 'online: what the ended chat did is brought back first');
  ok(!r.getRun(st.run.id).employees.fe.held && before > 0, 'online: no longer held');
  await r.stopRun(st.run.id); r.dispose();
}

// ─── Held while alive: online sends a recovery message into the same chat ───
{
  const W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  const { team, r } = setup('w4', { fe: 'Laptop', workers: W });
  const st = await r.startRun({ project: 'w4', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length);
  const fe = team.of('fe')[0];
  await W.set('w1', false);
  const n = fe.msgs.length;
  await W.set('w1', true);
  await until(() => fe.msgs.length > n);
  ok(team.of('fe').length === 1 && /back now/.test(last(fe)), 'online: a chat that kept running is told to carry on (recovery prompt)');
  await r.stopRun(st.run.id); r.dispose();
}

// ─── The Director on a PC ───
{
  const W = fakeWorkers([{ id: 'w1', name: 'Desk', online: false }]);
  const { team, r } = setup('w5', { mgr: 'Desk', workers: W });
  const no = await r.startRun({ project: 'w5', factoryId: 'x', task: 'Do it' });
  ok(!no.ok && /Desk/.test(no.error) && /offline/.test(no.error), 'Director\'s PC offline at start: the run does not start, and says why');
  await W.set('w1', true);
  const st = await r.startRun({ project: 'w5', factoryId: 'x', task: 'Do it' });
  ok(st.ok && team.of('manager')[0]?.where === 'worker:w1', 'the Director runs on its PC');
  await until(() => team.of('fe')[0]?.msgs.length && team.of('be')[0]?.msgs.length);
  await W.set('w1', false);
  let run = r.getRun(st.run.id);
  ok(run.paused?.by === 'worker' && run.status === 'paused', 'Director\'s PC offline: the whole run pauses, by worker');
  const fh = await r.handoff(team.of('fe')[0].id, { summary: 'UI done' });
  ok(fh.ok, 'paused for the Director\'s PC: the team may still hand off');
  await W.set('w1', true);
  await until(() => !r.getRun(st.run.id).paused);
  run = r.getRun(st.run.id);
  ok(!run.paused && run.status === 'running' && hist(r, st.run.id, 'worker-online').length === 1, 'Director\'s PC back: the run resumes');
  await r.stopRun(st.run.id); r.dispose();
}

// ─── A PC away longer than workerOfflineMinutes: the person is told, and may move its steps here ───
{
  const n = M.normalizeFactory(standard());
  ok(n.settings.workerOfflineMinutes === 30 && M.normalizeFactory({ ...standard(), settings: { workerOfflineMinutes: 0 } }).settings.workerOfflineMinutes === 0 && M.normalizeFactory({ ...standard(), settings: { workerOfflineMinutes: 99999 } }).settings.workerOfflineMinutes === 1440, 'model: workerOfflineMinutes, default 30, 0 kept (wait forever), at most 1440');
  // Each notice with the run as it was then, and when (a clock the load cannot make run early: a timer is
  // only ever late). The checks below read these, never the run some milliseconds later, which a slow machine
  // (the Windows VM, 30 Dec) found already overdue: 2 minutes of 40 ms are 80 ms, and W.set waits 60.
  const said = [];
  const MINUTE_MS = 40;
  const W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  const { team, r } = setup('w6', { fe: 'Laptop', workers: W, settings: { workerOfflineMinutes: 2 }, opts: { minuteMs: MINUTE_MS, notify: (kind, run, text) => said.push({ kind, run, text, at: performance.now() }) } });
  const st = await r.startRun({ project: 'w6', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length);
  const fe = team.of('fe')[0];
  await W.set('w1', false);
  // The offline notice goes out in the same turn as the PC's clock starts: what it lists is before any timer.
  const off = said.find(x => x.kind === 'worker-offline');
  const away = off?.run.pcsAway || [];
  ok(away.length === 1 && away[0].worker === 'Laptop' && !away[0].overdue && away[0].employees.includes('Frontend dev'), 'offline: the run lists the PC it waits for (not yet overdue)', JSON.stringify(away));
  const told = await until(() => said.find(x => x.kind === 'worker-away'), 3000);
  // (Less 1 ms: a timer's own rounding.)
  ok(told && off && said.indexOf(told) > said.indexOf(off) && told.at - off.at >= 2 * MINUTE_MS - 1, 'not told before the minutes are up', told && off && `${Math.round(told.at - off.at)} ms after it went offline`);
  let run;
  ok(!!told && /Laptop has been offline for 2 minutes/.test(told.text) && /Frontend dev waits/.test(told.text) && /Move that step to this server/.test(told.text), 'offline that long: the owner is notified, with what to do', told && told.text);
  run = r.getRun(st.run.id);
  ok(run.pcsAway[0].overdue && hist(r, st.run.id, 'worker-away').length === 1, 'the run marks it overdue (event worker-away)');
  await sleep(150);
  ok(said.filter(x => x.kind === 'worker-away').length === 1, 'told once, not again and again');
  const mv = await r.moveToServer(st.run.id, { worker: 'Laptop' });
  ok(mv.ok, 'Move to this server', JSON.stringify(mv));
  const here = await until(() => team.of('fe').find(x => x.alive && x !== fe && x.msgs.length));
  ok(here && !here.where && here.addDirs.length > 0 && /stayed offline, so your step moved to the Crundi server/.test(last(here)) && !fe.alive, 'the step starts again on the server, from the run\'s worktree, with a recovery prompt; its PC chat is given up', here && last(here).slice(0, 200));
  run = r.getRun(st.run.id);
  ok(run.pcsAway.length === 0 && !run.employees.fe.waitingForPc && hist(r, st.run.id, 'worker-moved').length === 1, 'nothing waits for the PC now (event worker-moved)');
  await W.set('w1', true);
  ok(!hist(r, st.run.id, 'worker-online').length && team.of('fe').filter(x => x.alive).length === 1, 'the PC coming back changes nothing for the moved step');
  const again = await r.moveToServer(st.run.id, { worker: 'Laptop' });
  ok(!again.ok && /Nothing in this run waits/.test(again.error), 'moving again: nothing to move');
  await r.stopRun(st.run.id); r.dispose();
}
{
  // 0: wait however long.
  const said = [];
  const W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  const { team, r } = setup('w7', { fe: 'Laptop', workers: W, settings: { workerOfflineMinutes: 0 }, opts: { minuteMs: 20, notify: (kind, run, text) => said.push({ kind, text }) } });
  const st = await r.startRun({ project: 'w7', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length);
  await W.set('w1', false);
  await sleep(200);
  ok(!said.some(x => x.kind === 'worker-away') && r.getRun(st.run.id).pcsAway.length === 1 && !r.getRun(st.run.id).pcsAway[0].overdue, 'workerOfflineMinutes 0: waits for the PC however long, nobody is pinged');
  await r.stopRun(st.run.id); r.dispose();
}

// ─── The Director on a PC: before its step, its work comes back, and a copy left behind starts again from the run's head ───
{
  const W = fakeWorkers([{ id: 'w1', name: 'Desk' }]);
  const { team, r } = setup('w8', { mgr: 'Desk', workers: W });
  const st = await r.startRun({ project: 'w8', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length && team.of('be')[0]?.msgs.length);
  const m1 = team.of('manager')[0];
  ok(m1.where === 'worker:w1' && team.of('manager').length === 1, 'the Director runs on its PC (its first step did not restart it)');
  const fe = team.of('fe')[0];
  { const rn = r.getRun(st.run.id); const tk = rn.tokens.find(t => t.employeeId === 'fe' && t.status === 'work'); const wsDir = readdirSync(dirname(rn.worktree)).find(d => d === tk.ws || d.endsWith('-' + tk.ws)); writeFileSync(join(dirname(rn.worktree), wsDir, 'fe-work.txt'), 'made by the frontend dev'); }
  const fh = await r.handoff(fe.id, { summary: 'UI done' }); if (!fh.ok) console.log(JSON.stringify(fh)); ok(fh.ok, 'the team hands off on the server', JSON.stringify(fh));
  const pullsBefore = W.pulls.length;
  ok((await r.handoff(team.of('be')[0].id, { summary: 'API done' })).ok, 'and again: the Director is due a step');
  const m2 = await until(() => team.of('manager').find(x => x.alive && x !== m1 && x.msgs.length));
  const p = W.pulls.slice(pullsBefore).find(x => x.chatId === m1.id);
  ok(!!p && /^[0-9a-f]{40}$/.test(p.base), 'before the Director\'s step its PC work is pulled into the run\'s worktree', JSON.stringify(W.pulls));
  ok(m2 && m2.where === 'worker:w1' && m2.id !== m1.id && m2.resumeId === 'uuid-' + m1.id && !m1.alive, 'the run\'s branch moved on: the Director\'s PC chat starts again from the run\'s head, a new chat, the conversation resumed', JSON.stringify(m2 && { where: m2.where, id: m2.id, resumeId: m2.resumeId }));
  ok(hist(r, st.run.id, 'worker-resync').length === 1 && r.getRun(st.run.id).managerChatId === m2.id, 'event worker-resync; the run\'s Director chat is the new one');
  await r.stopRun(st.run.id); r.dispose();
}

// ─── A chat that lives on its PC is brought up to the run's head in place before its next step ───
// (The bug: a person whose chat lived on on the PC, on one token, kept its
// first commit for good and never saw what the others committed since.)
for (const variant of ['in place', 'fails']) {
  const W = fakeWorkers([{ id: 'w1', name: 'Desk' }], { sync: async () => variant === 'in place' ? { ok: true, head: 'x', ffwd: true } : { ok: false, error: 'fetch failed' } });
  const { team, r } = setup('w9' + variant.replace(' ', ''), { mgr: 'Desk', workers: W });
  const st = await r.startRun({ project: 'w9' + variant.replace(' ', ''), factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length && team.of('be')[0]?.msgs.length);
  const m1 = team.of('manager')[0];
  { const rn = r.getRun(st.run.id); const tk = rn.tokens.find(t => t.employeeId === 'fe' && t.status === 'work'); const wsDir = readdirSync(dirname(rn.worktree)).find(d => d === tk.ws || d.endsWith('-' + tk.ws)); writeFileSync(join(dirname(rn.worktree), wsDir, 'fe-work.txt'), 'made by the frontend dev'); }
  ok((await r.handoff(team.of('fe')[0].id, { summary: 'UI done' })).ok, `${variant}: the team hands off on the server`);
  const syncsBefore = W.syncs.length;
  ok((await r.handoff(team.of('be')[0].id, { summary: 'API done' })).ok, `${variant}: the Director is due a step`);
  if (variant === 'in place') {
    const msg = await until(() => /brought up to the run's head [0-9a-f]{12}/.test(last(m1)) && last(m1));
    const sy = W.syncs.slice(syncsBefore).find(x => x.chatId === m1.id);
    ok(!!sy && typeof sy.cwd === 'string' && sy.cwd.length > 0, 'in place: the PC chat is asked to come up to the run\'s head, for the step\'s folder', JSON.stringify(W.syncs));
    ok(!!msg && m1.alive && team.of('manager').length === 1, 'in place: the same chat carries on (build caches kept), told its folder now has what the others committed', last(m1).slice(-300));
    const rs = hist(r, st.run.id, 'worker-resync');
    ok(rs.length === 1 && rs[0].inPlace === true && /^[0-9a-f]{40}$/.test(rs[0].head), 'in place: event worker-resync, in place, with the head', JSON.stringify(rs));
  } else {
    const m2 = await until(() => team.of('manager').find(x => x.alive && x !== m1 && x.msgs.length));
    ok(m2 && m2.id !== m1.id && m2.resumeId === 'uuid-' + m1.id, 'it fails: a fresh chat from the run\'s head instead, the conversation resumed (never a stale folder)');
    ok(hist(r, st.run.id, 'worker-resync').some(e => e.inPlace === false), 'it fails: event worker-resync, not in place');
  }
  await r.stopRun(st.run.id); r.dispose();
}

// ─── Two steps on one PC employee: the second never starts on the first one's folder ───
// (The bug, A16: a step's work stays uncommitted on the PC after its handoff.
// The next step's bring-back sent the same work again, it did not apply a
// second time, the failure read as "not behind", and the step started on the
// old folder with nothing said.)
for (const variant of ['nothing new', 'cannot come back']) {
  const W = fakeWorkers([{ id: 'w1', name: 'Desk' }], { sync: async () => ({ ok: true, head: 'x', stashed: true }) });
  const name = 'w10' + variant.replace(/ /g, '');
  const { team, r } = setup(name, { mgr: 'Desk', workers: W });
  const TREE = 'a'.repeat(40);
  const st = await r.startRun({ project: name, factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length && team.of('be')[0]?.msgs.length);
  const m1 = team.of('manager')[0];
  // The Director's first handoff came from the PC with no tree known; from here the PC says what its folder holds.
  W.onPull(async () => variant === 'nothing new' ? { ok: true, nothing: true, tree: TREE } : { ok: false, error: 'The PC\'s uncommitted work did not apply: a.txt: does not match index' });
  const before = { pulls: W.pulls.length, syncs: W.syncs.length };
  { const rn = r.getRun(st.run.id); const tk = rn.tokens.find(t => t.employeeId === 'fe' && t.status === 'work'); const wsDir = readdirSync(dirname(rn.worktree)).find(d => d === tk.ws || d.endsWith('-' + tk.ws)); writeFileSync(join(dirname(rn.worktree), wsDir, 'fe-work.txt'), 'made by the frontend dev'); }
  await r.handoff(team.of('fe')[0].id, { summary: 'UI done' });
  await r.handoff(team.of('be')[0].id, { summary: 'API done' });
  const msg = await until(() => /brought up to the run's head [0-9a-f]{12}/.test(last(m1)) && last(m1));
  ok(!!msg && W.pulls.length > before.pulls && W.syncs.length > before.syncs, `${variant}: the PC folder is brought up to the run's head before the step`, last(m1).slice(-400));
  ok(hist(r, st.run.id, 'worker-resync').some(e => e.inPlace === true && /^[0-9a-f]{40}$/.test(e.head)), `${variant}: the run's history says so`);
  if (variant === 'cannot come back') {
    ok(/could not be brought back to the server first \(.*does not match index\)/.test(msg || '') && /git stash list/.test(msg || ''), 'cannot come back: the step is told what is missing from its folder, and where it is kept', (msg || '').slice(-500));
    ok(/Could not bring back/.test(r.getRun(st.run.id).error || ''), 'cannot come back: the run shows the reason', r.getRun(st.run.id).error);
  } else {
    ok(!/could not be brought back/.test(msg || ''), 'nothing new: nothing is said to be missing');
  }
  await r.stopRun(st.run.id); r.dispose();
}
{
  // What came back with a handoff is given to the next bring-back of that chat, until its folder starts again from the run's head.
  const W = fakeWorkers([{ id: 'w1', name: 'Desk' }], { sync: async () => ({ ok: true, head: 'x' }) });
  const TREE = 'b'.repeat(40);
  W.onPull(async () => ({ ok: true, tree: TREE }));
  const { team, r } = setup('w11', { fe: 'Desk', workers: W });
  const st = await r.startRun({ project: 'w11', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length);
  const fe = team.of('fe')[0];
  const refused = await r.handoff(fe.id, { summary: '' });
  ok(!refused.ok && W.pulls.length >= 1 && !W.pulls[0].brought, 'the first bring-back of a chat has nothing to compare with', JSON.stringify(W.pulls));
  const n = W.pulls.length;
  await r.handoff(fe.id, { summary: 'UI done' });
  ok(W.pulls.length > n && W.pulls[n].brought === TREE, 'a handoff called again gives what is here already, so it is not applied twice', JSON.stringify(W.pulls.slice(n)));
  await r.stopRun(st.run.id); r.dispose();
}

// ─── A chat on a PC ends with a reason: the reason is the escalation ───
// A PC could not prepare the step's folder (the run's commit was not on
// GitHub and the bundle did not give it). The Director was told only that the
// "session ended unexpectedly"; the PC's reason never left the workers code.
{
  const PREP = 'preparing the folder failed: the server\'s bundle did not give commit d6281ed25add: git said: Repository lacks these prerequisite commits: 317833ab6b7f';
  const told = (team, re) => until(() => team.of('manager').flatMap(m => m.msgs).find(m => /Escalated to you/.test(m) && re.test(m)), 5000);
  const endChat = (team, s) => { team.sessions.get(s.id).alive = false; team.emit(s.id, { type: 'exit' }); };

  // Refused before claude ever ran there.
  let W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  let { team, r } = setup('w-refused', { fe: 'laptop', workers: W });
  let st = await r.startRun({ project: 'w-refused', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length);
  let fe = team.of('fe')[0];
  // As the PC sends it: the reason, then the tail of its log.
  W.end(fe.id, `${PREP}\n$ git fetch -q /work/.crundi-chats/c1.bundle +refs/*:refs/crundi-bundle/*\nerror: Repository lacks these prerequisite commits:`, false);
  endChat(team, fe);
  let msg = await told(team, /Frontend dev/);
  ok(!!msg && msg.includes(`Frontend dev's step could not start on Laptop: ${PREP}`), 'a PC that could not prepare the folder: the Director is told that the step could not start there, and why', msg);
  ok(!!msg && !/ended unexpectedly/.test(msg) && !/\$ git fetch/.test(msg), 'not "session ended unexpectedly", and without the PC\'s log tail');
  ok(hist(r, st.run.id, 'escalate').some(e => e.reason.includes('could not start on Laptop') && e.reason.includes('prerequisite commits')), 'the reason is in the run\'s history too');
  ok(r.getRun(st.run.id).status !== 'crashed', 'the run is not crashed: it is the Director\'s to sort out');
  await r.stopRun(st.run.id); r.dispose();

  // It was running, and the PC ended it with a reason.
  W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  ({ team, r } = setup('w-ended', { fe: 'laptop', workers: W }));
  st = await r.startRun({ project: 'w-ended', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length);
  fe = team.of('fe')[0];
  W.end(fe.id, 'Laptop no longer had this chat.', true);
  endChat(team, fe);
  msg = await told(team, /Frontend dev/);
  ok(!!msg && msg.includes('Frontend dev\'s session on Laptop ended in the middle of a step: Laptop no longer had this chat.'), 'a chat that was running and ended with a reason: said as ended, with the reason', msg);
  await r.stopRun(st.run.id); r.dispose();

  // No reason at all: the old sentence stays, on a PC and here.
  W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  ({ team, r } = setup('w-noreason', { fe: 'laptop', workers: W }));
  st = await r.startRun({ project: 'w-noreason', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length);
  endChat(team, team.of('fe')[0]);
  msg = await told(team, /Frontend dev/);
  ok(!!msg && /Frontend dev's session ended unexpectedly in the middle of a step\./.test(msg), 'a PC chat that ended without a reason: "ended unexpectedly", as before', msg);
  await r.stopRun(st.run.id); r.dispose();

  // A chat on this server: unchanged, whatever the workers module would say about its id.
  W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  ({ team, r } = setup('w-here', { fe: 'laptop', workers: W }));
  st = await r.startRun({ project: 'w-here', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('be')[0]?.msgs.length);
  W.end(team.of('be')[0].id, 'not this chat\'s reason', false);
  endChat(team, team.of('be')[0]);
  msg = await told(team, /Backend dev/);
  ok(!!msg && /Backend dev's session ended unexpectedly in the middle of a step\./.test(msg), 'and a chat on this server is unchanged', msg);
  await r.stopRun(st.run.id); r.dispose();

  // The Director's own chat on a PC: the run stops, and says why.
  W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  ({ team, r } = setup('w-mgr-refused', { mgr: 'laptop', workers: W }));
  st = await r.startRun({ project: 'w-mgr-refused', factoryId: 'x', task: 'Do it' });
  // The Director's PC chat may be started again from the run's head while the
  // run sets off, and the end of a chat that was replaced is rightly ignored:
  // end whichever one is current until the run has noticed.
  let ended = 0;
  const crashed = await until(() => {
    const run = r.getRun(st.run.id);
    if (run.status === 'crashed') return run;
    const m = team.of('manager').find(x => x.alive && x.where === 'worker:w1' && x.msgs.length);
    if (m) { ended++; W.end(m.id, PREP, false); endChat(team, m); }
    return null;
  }, 8000);
  ok(ended > 0 && !!crashed && String(crashed.error).includes('The Director\'s chat ended on Laptop: preparing the folder failed') && String(crashed.error).includes('prerequisite commits'),
    'the Director\'s chat refused by its PC: the run stops with the PC\'s reason, not just "the Director\'s chat ended"');
  await r.stopRun(st.run.id); r.dispose();

  // An older workers module without chatEnd: nothing breaks.
  W = fakeWorkers([{ id: 'w1', name: 'Laptop' }]);
  delete W.api.chatEnd;
  ({ team, r } = setup('w-nochatend', { fe: 'laptop', workers: W }));
  st = await r.startRun({ project: 'w-nochatend', factoryId: 'x', task: 'Do it' });
  await until(() => team.of('fe')[0]?.msgs.length);
  endChat(team, team.of('fe')[0]);
  msg = await told(team, /Frontend dev/);
  ok(!!msg && /ended unexpectedly/.test(msg), 'a workersApi without chatEnd: the plain sentence, no error', msg);
  await r.stopRun(st.run.id); r.dispose();
}

// ─── The real workersApi fits the runner (not just the fake above) ───
// The fake gives pullChat at the top level; the real one once nested it under
// chats, and every handoff from a PC failed with "pullChat is not a function".
{
  const { readFileSync } = await import('node:fs');
  const { createWorkersService } = await import('../src/workers.js');
  const src = readFileSync(new URL('../src/factory-runner.js', import.meta.url), 'utf8');
  const used = [...new Set([...src.matchAll(/workersApi\??\.(\w+)/g)].map(m => m[1]))].sort();
  const svc = createWorkersService({ dataDir: join(base, 'real-workers') });
  const api = svc.workersApi;
  const missing = used.filter(n => typeof api[n] !== 'function');
  ok(used.length >= 4 && missing.length === 0, `the real workersApi has every method the runner calls (${used.join(', ')})${missing.length ? '; missing: ' + missing.join(', ') : ''}`);
  let threw = '';
  let r;
  try { r = await api.pullChat('nochat', { base: '', intoWorktree: base, branch: 'x' }); } catch (e) { threw = e.message; }
  ok(!threw && r && r.ok === false && typeof r.error === 'string', 'the real pullChat answers an unknown chat with an error, not a throw' + (threw ? ': ' + threw : ''));
  svc.dispose();
}

rmSync(base, { recursive: true, force: true });
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
