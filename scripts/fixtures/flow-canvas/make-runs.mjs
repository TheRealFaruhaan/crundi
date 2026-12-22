#!/usr/bin/env node
/**
 * Writes scripts/fixtures/flow-canvas/runs.json: three real runs of the
 * branched example (scripts/factory-fixtures.mjs), each as the web view
 * reads it (its journal and its summary from /api/factory-runs/get):
 *   running   both of the Director's branches out, the Mobile lead's Backend
 *             back and sent out again (round 2), its UI out (round 1)
 *   paused    the same run, paused by the person
 *   finished  the run done and waiting for the person's decision
 * A scripted team, no Claude, no tokens. Run it again only when the journal's
 * shape changes: node scripts/fixtures/flow-canvas/make-runs.mjs
 * Used by scripts/test-factory-flow-idle.mjs and the canvas pictures.
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const base = mkdtempSync(join(tmpdir(), 'flow-canvas-'));
process.env.DATA_DIR = join(base, 'data');
process.env.FACTORY_WORKTREES_DIR = join(base, 'worktrees');
process.env.HOME = base; process.env.USERPROFILE = base;
const { createFactoryRunner } = await import('../../../src/factory-runner.js');
const { branched, fakeTeam } = await import('../../factory-fixtures.mjs');
const { layoutFactory } = await import('../../../src/factory-model.js');

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const dir = join(base, 'projects', 'p');
mkdirSync(dir, { recursive: true });
const g = (a) => execFileSync('git', a, { cwd: dir });
g(['init', '-q', '-b', 'dev']); writeFileSync(join(dir, 'a.txt'), 'a\n');
g(['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.']); g(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i']);

const opened = new Set(['lead:start', 'lead:Backend1', 'lead:UI1', 'lead:Backend2', 'dir:start', 'dir:Mobile1', 'dir:Web1']);
let waiting = [];
const gate = (k) => new Promise(res => { if (opened.has(k)) res(); else waiting.push({ k, res }); });
const release = (...ks) => { for (const k of ks) { opened.add(k); for (const w of waiting.filter(x => x.k === k)) w.res(); waiting = waiting.filter(x => x.k !== k); } };
const workIn = (msg) => (msg.match(/^Work in: (.+)$/m) || [])[1];
const branchStates = (msg) => Object.fromEntries([...msg.matchAll(/^ {4}"([^"]+)": (not sent yet|out now|back)/gm)].map(m => [m[1], m[2]]));
const cameBack = (msg) => (msg.match(/Your branch "([^"]+)" has come back \(round (\d+)\)/) || []).slice(1);
const moreWaiting = (msg) => /more returns? waits? for you/.test(msg);
const worker = (key, extra = {}) => async (msg) => {
  if (!msg.includes('call factory_handoff')) return null;
  await gate(key);
  writeFileSync(join(workIn(msg), key + '.txt'), key + '\n');
  return { payload: { summary: key + ' done', ...extra } };
};
const team = fakeTeam({
  manager: async (msg) => {
    if (!msg.includes('call factory_handoff')) return null;
    const s = branchStates(msg);
    const [b, round] = cameBack(msg);
    await gate('dir:' + (b ? b + round : 'start'));
    if (s.Mobile === 'not sent yet' && s.Web === 'not sent yet') return { payload: { summary: 'Two tracks', send: [{ branch: 'Mobile', message: 'Build the app' }, { branch: 'Web', message: 'Build the site' }] } };
    if (Object.values(s).includes('out now') || moreWaiting(msg)) return { payload: { summary: 'Noted ' + cameBack(msg).join(' ') } };
    return { payload: { summary: 'Shipped', finish: true } };
  },
  lead: async (msg) => {
    if (!msg.includes('call factory_handoff')) return null;
    const s = branchStates(msg);
    const [b, round] = cameBack(msg);
    await gate('lead:' + (b ? b + round : 'start'));
    if (s.Backend === 'not sent yet' && s.UI === 'not sent yet') return { payload: { summary: 'Split', send: [{ branch: 'Backend', message: 'API and data' }, { branch: 'UI', message: 'Screens' }], answers: { dParts: ['api', 'data'] } } };
    if (b === 'Backend' && round === '1') return { payload: { summary: 'Backend again', send: [{ branch: 'Backend', message: 'Now sync' }], answers: { dParts: ['sync'] } } };
    if (Object.values(s).includes('out now') || moreWaiting(msg)) return { payload: { summary: 'Noted ' + b + ' ' + round } };
    return { payload: { summary: 'Mobile is done', finish: true } };
  },
  api: worker('api'), data: worker('data'), sync: worker('sync'), uia: worker('uia'), uir: worker('uir'), wa: worker('wa'),
  wr: worker('wr', { answers: { dOk: 'yes' } }),
});
const r = createFactoryRunner({ dataDir: join(base, 'data'), agents: team.agents, getProject: () => ({ path: dir }), getFactory: () => ({ factory: { ...layoutFactory(branched()), id: 'branched' } }), settleMs: 10_000, permissionBatchMs: 20 });
team.setRunner({ handoff: (id, p) => r.handoff(id, p) });
const until = async (fn, ms = 60000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(8); } throw new Error('timed out'); };
const hist = (id) => r.getRun(id).history.filter(h => h.type === 'handoff');
const by = (id, who) => hist(id).filter(h => h.by === who);
const started = (who) => team.of(who).some(s => s.msgs.length);

const st = await r.startRun({ project: 'p', factoryId: 'branched', task: 'Ship the product' });
if (!st.ok) throw new Error(st.error);
const id = st.run.id;
const snap = () => {
  const run = r.getRun(id);
  const ev = r.runEvents(id, 0);
  // Only what the view reads; the chat ids are kept, the folders made plain.
  return { events: ev.events, run: JSON.parse(JSON.stringify(run).split(base).join('/tmp/run')) };
};
await until(() => by(id, 'lead').length >= 1 && started('api') && started('data') && started('uia') && started('wa'));
release('api', 'data');
await until(() => by(id, 'lead').length >= 2 && started('sync'));
await sleep(50);
const running = snap();
await r.pause(id, { mode: 'finish' });
await sleep(50);
const paused = snap();
await r.resume(id);
release('sync', 'uia', 'uir', 'wa', 'wr');
await until(() => r.getRun(id).status === 'finishing');
await sleep(80);
const finished = snap();
const out = { note: 'Written by make-runs.mjs: the branched example run (scripts/factory-fixtures.mjs) as the web view reads it.', running, paused, finished };
writeFileSync(join(here, 'runs.json'), JSON.stringify(out, null, 1) + '\n');
r.dispose?.();
rmSync(base, { recursive: true, force: true });
console.log('wrote', join(here, 'runs.json'), running.events.length, paused.events.length, finished.events.length, 'events');
process.exit(0);
