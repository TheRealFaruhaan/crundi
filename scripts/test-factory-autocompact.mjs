#!/usr/bin/env node
/**
 * test-factory-autocompact.mjs — Auto-compact per factory employee
 * (docs/build/redesign-7a.md, 2.2).
 *
 * Covers: the roster field as normalizeFactory keeps it; the save that
 * refuses a bad value, keeps a stored size when an entry comes back without
 * the key (an older client), clears it on "auto" and sets a size; the launch
 * through the real path (claudeUiAgents → claudeUi.create, the stand-in
 * claude) with --autocompact <n> exactly once after --effort on a new chat, a
 * resume, the Director and a PC, none for anyone without it, and every
 * launch of a factory without it equal to the base commit's
 * (fixtures/factory-spawn-args.json); the runner passing it on a first spawn
 * and on a recovery; a Claude Code that refuses the flag started again
 * without it, once, said in the run's history; the over-window warning.
 *
 * Run: node scripts/test-factory-autocompact.mjs
 */
import { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'factory-autocompact-'));
process.env.DATA_DIR = join(dir, 'data');
mkdirSync(process.env.DATA_DIR, { recursive: true });
writeFileSync(join(dir, 'env'), '');
process.env.DOTENV_PATH = join(dir, 'env');
process.env.PROJECTS_DIR = join(dir, 'projects');
mkdirSync(join(dir, 'projects', 'proj'), { recursive: true });
process.env.HOME = process.env.USERPROFILE = join(dir, 'home');
mkdirSync(join(dir, 'home'), { recursive: true });
process.env.FACTORY_WORKTREES_DIR = join(dir, 'worktrees');
for (const k of ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV', 'IS_SANDBOX']) delete process.env[k];
const m = await import('../src/factory-model.js');
const store = await import('../src/factory-store.js');
const { standard, finishOnward, fakeTeam } = await import('./factory-fixtures.mjs');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(10); } return null; };
const count = (args, flag) => args.filter(a => a === flag).length;
const valueOf = (args, flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : null; };

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };
const withAc = (v) => { const f = standard(); f.roster.find(r => r.id === 'fe').autocompact = v; return f; };
const feOf = (f) => f.roster.find(r => r.id === 'fe');

try {
  // normalize keeps a number in range; Auto, empty and anything invalid are absent.
  ok(feOf(m.normalizeFactory(withAc(400000))).autocompact === 400000, 'normalize keeps 400000');
  ok(feOf(m.normalizeFactory(withAc('400000'))).autocompact === 400000, 'and reads "400000" as the number');
  ok(feOf(m.normalizeFactory(withAc(100000))).autocompact === 100000 && feOf(m.normalizeFactory(withAc(1000000))).autocompact === 1000000, 'both ends of the range are kept');
  for (const v of ['auto', '', 50000, 'abc', 1000001, 400000.5, null, -1]) {
    ok(!('autocompact' in feOf(m.normalizeFactory(withAc(v)))), 'normalize drops ' + JSON.stringify(v));
  }
  // A factory without it is saved exactly as before: no key on anyone.
  const plain = m.normalizeFactory(standard());
  ok(plain.roster.every(r => !('autocompact' in r)), 'a factory without it gains no autocompact key');
  ok(JSON.stringify(m.normalizeFactory(plain).roster) === JSON.stringify(plain.roster), 'and its roster normalizes to itself');

  // The save refuses a bad value with the reason, and keeps a good one.
  const made = store.createFactory({ definition: standard() });
  ok(made.ok, 'a factory is created');
  const bad = store.saveFactory(made.factory.id, { ...made.factory, roster: made.factory.roster.map(r => r.id === 'fe' ? { ...r, autocompact: 50000 } : r) });
  ok(!bad.ok && bad.error === 'Auto-compact for "Frontend dev" is Auto or a number of tokens from 100000 to 1000000', 'save refuses 50000 with the words');
  ok(store.getFactory(made.factory.id).factory.roster.every(r => !('autocompact' in r)), 'and nothing was written');
  const good = store.saveFactory(made.factory.id, { ...made.factory, roster: made.factory.roster.map(r => r.id === 'fe' ? { ...r, autocompact: 600000 } : r) });
  ok(good.ok && feOf(store.getFactory(made.factory.id).factory).autocompact === 600000, 'save keeps 600000');
  const auto = store.saveFactory(made.factory.id, { ...good.factory, roster: good.factory.roster.map(r => r.id === 'fe' ? { ...r, autocompact: 'auto' } : r) });
  ok(auto.ok && !('autocompact' in feOf(store.getFactory(made.factory.id).factory)), 'saving "auto" clears it (Auto is the field absent)');
  ok(!store.createFactory({ definition: withAc('abc') }).ok, 'create refuses a bad value too');

  // The Finish onward example carries one, for the clients' fixtures.
  const fo = JSON.parse(readFileSync(join(root, 'scripts', 'fixtures', 'factory-finish-onward.json'), 'utf8'));
  ok(m.normalizeFactory(fo).roster.find(r => r.id === 'weblead').autocompact === 400000, 'the Finish onward example keeps Web lead\'s 400000');

  // An older client saves the factory back without the field: the stored size stays (the Director's decision, phase 7a).
  const withSize = store.saveFactory(made.factory.id, { ...made.factory, roster: made.factory.roster.map(r => r.id === 'fe' ? { ...r, autocompact: 400000 } : r) });
  const cur = withSize.factory;
  const older = { ...cur, roster: cur.roster.map(({ autocompact: _a, ...r }) => r) };
  const kept = store.saveFactory(made.factory.id, older);
  ok(kept.ok && feOf(store.getFactory(made.factory.id).factory).autocompact === 400000, 'save without the key keeps the stored size (an older client does not know it)');
  const cleared = store.saveFactory(made.factory.id, { ...cur, roster: cur.roster.map(r => r.id === 'fe' ? { ...r, autocompact: 'auto' } : r) });
  ok(cleared.ok && !('autocompact' in feOf(store.getFactory(made.factory.id).factory)), 'save with "auto" clears it');
  const set = store.saveFactory(made.factory.id, { ...cleared.factory, roster: cleared.factory.roster.map(r => r.id === 'fe' ? { ...r, autocompact: 800000 } : r) });
  ok(set.ok && feOf(store.getFactory(made.factory.id).factory).autocompact === 800000, 'save with a size sets it');
  const web = readFileSync(join(root, 'src', 'webapp.js'), 'utf8').replace(/\r\n/g, '\n');
  ok(/an entry with no autocompact key keeps the\s+\/\/ stored size/.test(web), 'the save route says so in its comment');

  // The over-window warning.
  const models = { windowOf: (m) => (/haiku-4/.test(m) ? 200000 : 1000000), nameOf: (m) => (/haiku-4/.test(m) ? 'Haiku 4.5' : 'Opus 5.5') };
  const over = (() => { const f = withAc(1000000); feOf(f).model = 'claude-haiku-4-5-20251001'; return m.validateFactory(f, { models }); })();
  ok(over.warnings.some(w => w.code === 'autocompact-over-window' && w.message === 'Auto-compact at 1M is past Haiku 4.5\'s window of 200k; Claude Code uses its own.' && w.employeeId === 'fe'), 'a size past the model\'s window is warned of, in the words');
  ok(!m.validateFactory(withAc(400000), { models }).warnings.some(w => w.code === 'autocompact-over-window'), 'and a size inside it is not');
  ok(!m.validateFactory(over && (() => { const f = withAc(1000000); feOf(f).model = 'claude-haiku-4-5-20251001'; return f; })()).warnings.some(w => w.code === 'autocompact-over-window'), 'without the model table (the editor\'s bundle, an older caller) nothing is said');

  // ─── The launch, through the real path ───
  if (process.platform === 'win32') {
    console.log('SKIP  launches against the stand-in claude: it is a POSIX script. NOT verified on Windows.');
  } else {
    const { installFakeClaude } = await import('./fake-claude.mjs');
    const fake = installFakeClaude(dir, join(dir, 'home'));
    const { probe, spawnCases, plainArgs } = await import('./factory-spawn-probe.mjs');
    const base = JSON.parse(readFileSync(join(root, 'scripts', 'fixtures', 'factory-spawn-args.json'), 'utf8').replace(/\r\n/g, '\n'));
    // The system prompt Crundi adds to every chat is not the factory's to hold still: compared apart.
    const flags = (args) => { const a = args.slice(); const i = a.indexOf('--append-system-prompt'); if (i >= 0) a[i + 1] = '<prompt>'; return a; };
    const plain = await probe({ tmp: dir, fake });
    for (const name of Object.keys(base.args)) {
      ok(JSON.stringify(flags(plain.out[name])) === JSON.stringify(flags(base.args[name])), `without autocompact, the ${name} launch is the base commit's, flag for flag` + (JSON.stringify(flags(plain.out[name])) === JSON.stringify(flags(base.args[name])) ? '' : '\n   got ' + JSON.stringify(flags(plain.out[name])) + '\n  want ' + JSON.stringify(flags(base.args[name]))));
      ok(valueOf(plain.out[name], '--append-system-prompt') === valueOf(base.args[name], '--append-system-prompt') || /You are Web lead in a factory\./.test(valueOf(plain.out[name], '--append-system-prompt')), `and its system prompt still carries the factory's part (${name})`);
    }
    const sized = await probe({ tmp: dir, fake, extra: () => ({ autocompact: 400000 }) });
    for (const name of ['new', 'resume', 'director']) {
      const a = sized.out[name];
      ok(count(a, '--autocompact') === 1 && valueOf(a, '--autocompact') === '400000' && a.indexOf('--autocompact') === a.indexOf('--effort') + 2, `--autocompact 400000 exactly once, after --effort, on the ${name} launch`);
      const without = a.slice(); without.splice(a.indexOf('--autocompact'), 2);
      ok(JSON.stringify(flags(without)) === JSON.stringify(flags(plain.out[name])), `and nothing else changes (${name})`);
    }
    // An ordinary chat given launchAutocompact gets nothing (only a factory chat launches with it).
    {
      const { createClaudeUiSessions } = await import('../src/claude-ui.js');
      const ui = createClaudeUiSessions({});
      const n = fake.launches().length;
      const c = await ui.create('proj', { title: 'Chat', sessionMode: 'new', launchAutocompact: 400000 });
      await until(() => fake.launches().length > n);
      ok(c.ok && !fake.launches().at(-1).includes('--autocompact'), 'a chat that is not a factory\'s never gets the flag');
      ui.close(c.id);
      // A PC: the args the worker is asked to launch carry it too.
      let remoteArgs = null;
      const ui2 = createClaudeUiSessions({ launchRemote: async (_w, o) => { remoteArgs = o.args; const p = new EventEmitter(); p.stdout = new PassThrough(); p.stdin = new PassThrough(); p.stderr = new PassThrough(); p.pid = 1; p.kill = () => {}; return p; } });
      const pcCase = spawnCases(dir)[0][1];
      const { claudeUiAgents } = await import('../src/factory-runner.js');
      const pc = await claudeUiAgents(ui2, { dataDir: process.env.DATA_DIR }).spawn({ ...pcCase, where: 'worker:w1', autocompact: 400000 });
      ok(pc.ok && remoteArgs && count(remoteArgs, '--autocompact') === 1 && valueOf(remoteArgs, '--autocompact') === '400000', 'a PC spawn is asked for --autocompact 400000 too');
      const pc2 = await claudeUiAgents(ui2, { dataDir: process.env.DATA_DIR }).spawn({ ...pcCase, where: 'worker:w1' });
      ok(pc2.ok && remoteArgs && !remoteArgs.includes('--autocompact'), 'and a PC spawn of someone without it is not');
      // An older Claude Code that refuses the flag: the chat says so on its way out.
      const ui3 = createClaudeUiSessions({ launchRemote: async () => { const p = new EventEmitter(); p.stdout = new PassThrough(); p.stdin = new PassThrough(); p.stderr = new PassThrough(); p.pid = 2; p.kill = () => {}; setTimeout(() => { p.stderr.write("error: unknown option '--autocompact'\n"); setTimeout(() => p.emit('exit', 1), 20); }, 20); return p; } });
      const old = await claudeUiAgents(ui3, { dataDir: process.env.DATA_DIR }).spawn({ ...pcCase, where: 'worker:w1', autocompact: 400000 });
      const seen = [];
      ui3.on(old.id, (ev) => { if (ev && ev.type === 'exit') seen.push(ev); });
      await until(() => seen.length);
      ok(seen[0] && seen[0].autocompactRefused === true, 'a Claude Code that does not know --autocompact: its exit says the flag was refused');
    }
  }

  // ─── The runner: the person's size on every spawn of them ───
  {
    const repoDir = join(dir, 'projects', 'repo');
    mkdirSync(repoDir, { recursive: true });
    const g = (a) => execFileSync('git', a, { cwd: repoDir });
    g(['init', '-q', '-b', 'dev']); writeFileSync(join(repoDir, 'a.txt'), 'a\n');
    g(['-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.']); g(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'i']);
    const { createFactoryRunner } = await import('../src/factory-runner.js');
    const spawns = [];
    const make = (brains) => {
      const team = fakeTeam(brains);
      const real = team.agents.spawn;
      team.agents.spawn = (o) => { spawns.push(o); return real(o); };
      const r = createFactoryRunner({ dataDir: process.env.DATA_DIR, agents: team.agents, getProject: () => ({ path: repoDir }), getFactory: () => ({ factory: finishOnward() }), settleMs: 10_000 });
      team.setRunner(r);
      return { team, r };
    };
    const brains = {
      manager: async (msg) => (msg.includes('call factory_handoff') && /"Web": not sent yet/.test(msg) ? { payload: { summary: 'go', send: ['Web'] } } : null),
      weblead: async () => null,
    };
    let w = make(brains);
    const st = await w.r.startRun({ project: 'repo', factoryId: 'x', task: 'Size me' });
    await until(() => w.team.of('weblead')[0]?.msgs.length);
    const leadSpawn = spawns.filter(o => o.employeeId === 'weblead');
    ok(st.ok && leadSpawn.length === 1 && leadSpawn[0].autocompact === 400000, 'runner: Web lead\'s chat is spawned with its 400000');
    ok(spawns.filter(o => o.employeeId === 'manager').every(o => !('autocompact' in o)), 'runner: the Director, who has none, is spawned without the field (as before)');
    // The PC's Claude Code refuses it: started again without it, the step given again, said once.
    const first = w.team.of('weblead')[0];
    first.alive = false;
    w.team.emit(first.id, { type: 'exit', code: 1, autocompactRefused: true });
    await until(() => spawns.filter(o => o.employeeId === 'weblead').length === 2 && w.team.of('weblead').some(s => s.id !== first.id && s.msgs.length));
    const again = spawns.filter(o => o.employeeId === 'weblead');
    const run = w.r.getRun(st.run.id);
    ok(again.length === 2 && !('autocompact' in again[1]) && w.team.of('weblead').some(s => s.id !== first.id && /Your step: Web lead/.test(s.msgs[0] || '')), 'retry: refused, Web lead is started again without the flag and given its step again');
    ok(run.status === 'running' && (run.history || []).filter(h => h.type === 'autocompact-off').length === 1 && /started without it/.test((run.history || []).find(h => h.type === 'autocompact-off')?.text || ''), 'retry: one line in the run\'s history, and the run goes on');
    // A recovery after a restart: spawned with it again on a new runner (the flag was refused on this server in this run, so: not).
    w.r.halt ? w.r.halt() : w.r.dispose();
    spawns.length = 0;
    w = make(brains);
    w.r.load();
    const rec = await w.r.recover(st.run.id, { note: '' });
    await until(() => spawns.some(o => o.employeeId === 'weblead'));
    ok(rec.ok && spawns.filter(o => o.employeeId === 'weblead').every(o => !('autocompact' in o)), 'recovery: a run where the flag was refused keeps starting Web lead without it');
    w.r.dispose();
    // A fresh run, recovered: Web lead's size again.
    spawns.length = 0;
    w = make(brains);
    const st2 = await w.r.startRun({ project: 'repo', factoryId: 'x', task: 'Size me again' });
    await until(() => w.team.of('weblead')[0]?.msgs.length);
    w.r.halt ? w.r.halt() : w.r.dispose();
    spawns.length = 0;
    w = make(brains);
    w.r.load();
    const rec2 = await w.r.recover(st2.run.id, { note: '' });
    await until(() => spawns.some(o => o.employeeId === 'weblead'));
    const rs = spawns.filter(o => o.employeeId === 'weblead');
    ok(st2.ok && rec2.ok && rs.length >= 1 && rs.every(o => o.autocompact === 400000), 'recovery: Web lead is started again with its 400000' + ` (${JSON.stringify(rs.map(o => [o.autocompact, !!o.resumeId]))}, ${rec2.ok ? '' : rec2.error})`);
    w.r.dispose();
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
