#!/usr/bin/env node
/**
 * Step 7 (A, server side): the web builder's step-3 fixes attacked on a running dev server of the seed, by its API
 * and its event stream, with plain git in the worktrees between the preview and the press.
 *   F45  an unmerged branch deleted with a commit made after the preview; one moved back; a merged one, no token
 *   F47  a submodule's .env, a nested submodule's, an ignored folder and a build folder in one (F3: removed, no 500)
 *   F58  Clean up with force as a list: one gone since the list was read is kept and named
 *   F53/F64  the busy reason: a sentence, each thing once
 *   F49/F50/F51/F63  the events (worktree, count), a read of one (worktree=), what a read costs
 *
 *   node step7-run.mjs --port 4851 --seed /tmp/rv7-pair/seed-new [--git-log /tmp/rv7-pair/run/new.git.log] [--only F45,F47]
 * Makes its own worktrees (rv7x/…) in `trees`; touches none of the seed's.
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const PORT = opt('port', '4851'), SEED = opt('seed', '/tmp/rv7-pair/seed-new'), GITLOG = opt('git-log', '/tmp/rv7-pair/run/new.git.log');
const only = opt('only', '') ? new Set(opt('only').split(',')) : null;
const base = `http://127.0.0.1:${PORT}`;
const KEY = readFileSync(join(SEED, 'data', '.api-key'), 'utf8').trim();
const RUN = Math.random().toString(36).slice(2, 6);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let token = '';
async function signIn() { const s = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: KEY }) })).json(); token = s.token; }
async function api(path, method = 'GET', body) {
  const r = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = { raw: t }; }
  return { status: r.status, ...j };
}
const G = (dir, ...args) => execFileSync('git', ['-c', 'user.name=Rv7', '-c', 'user.email=rv7@example.invalid', '-c', 'protocol.file.allow=always', '-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const Gok = (dir, ...args) => { try { return G(dir, ...args); } catch { return null; } };
const APP = join(SEED, 'repos', 'app');
let fails = 0;
const check = (id, what, ok, detail) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${id}  ${what}${detail !== undefined ? `: ${JSON.stringify(detail).slice(0, 600)}` : ''}`); };
const short = (x) => ({ status: x.status, ok: x.ok, code: x.code, error: x.error, branchDeleted: x.branchDeleted, unmerged: x.preview?.unmerged ?? x.unmerged, ignored: x.preview?.ignored ?? x.ignored, cleared: x.cleared, kept: x.kept });
const preview = (alias) => api(`/api/worktrees/remove?alias=${encodeURIComponent(alias)}`);
const remove = (b) => api('/api/worktrees/do', 'POST', { act: 'remove', ...b });
const create = async (branch, from) => (await api('/api/worktrees/do', 'POST', { act: 'create', project: 'trees', branch, ...(from ? { from } : {}) })).worktree;
const exists = (ref) => Gok(APP, 'rev-parse', '-q', '--verify', ref) !== null;
const commit = (dir, file, msg) => { writeFileSync(join(dir, file), `${msg}\n`); G(dir, 'add', file); G(dir, 'commit', '-qm', msg); return G(dir, 'rev-parse', 'HEAD'); };
const want = (id) => !only || only.has(id);

// The event stream, as a page gets it (SSE, /api/events).
const events = [];
let ws = null;
const ctl = new AbortController();
async function listen() {
  const r = await fetch(`${base}/api/events?token=${encodeURIComponent(token)}`, { headers: { Authorization: 'Bearer ' + token }, signal: ctl.signal });
  (async () => {
    const dec = new TextDecoder(); let buf = '';
    try {
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = /^event: (.*)$/m.exec(block), da = /^data: (.*)$/m.exec(block);
          if (ev && ev[1] === 'worktrees' && da) { try { events.push({ at: Date.now(), ...JSON.parse(da[1]) }); } catch { /* not JSON */ } }
        }
      }
    } catch { /* closed */ }
  })();
  await sleep(500);
}
await signIn();
await listen();

if (want('F45')) {
  // a) A commit after the preview, then the press with the preview's token: 409 stale, nothing removed, the commit kept.
  const w = await create(`rv7x/late-${RUN}`);
  commit(w.dir, 'a.txt', 'rv7: unmerged one');
  const p = await preview(w.alias);
  const late = commit(w.dir, 'late.txt', 'rv7: late after the preview');
  const r = await remove({ alias: w.alias, deleteBranch: 'unmerged', token: p.token });
  check('F45a', 'a commit after the preview: 409 stale with a fresh preview, folder and branch kept, the late commit reachable',
    r.status === 409 && r.code === 'stale' && r.preview && r.preview.unmerged === 2 && existsSync(w.dir) && G(APP, 'rev-parse', `refs/heads/rv7x/late-${RUN}`) === late, short(r));
  const r2 = await remove({ alias: w.alias, deleteBranch: 'unmerged', token: r.preview && r.preview.token });
  check('F45a2', 'pressed again with the new token: removed and the branch deleted', r2.ok && r2.branchDeleted === `rv7x/late-${RUN}` && !exists(`refs/heads/rv7x/late-${RUN}`), short(r2));
  // b) The branch moved back (reset) between the preview and the press.
  const w2 = await create(`rv7x/back-${RUN}`);
  commit(w2.dir, 'b1.txt', 'rv7: b1'); const tip2 = commit(w2.dir, 'b2.txt', 'rv7: b2');
  const p2 = await preview(w2.alias);
  G(w2.dir, 'reset', '-q', '--hard', 'HEAD~1');
  const r3 = await remove({ alias: w2.alias, deleteBranch: 'unmerged', token: p2.token });
  check('F45b', 'the branch moved back after the preview: 409 stale, kept', r3.status === 409 && r3.code === 'stale' && existsSync(w2.dir) && exists(`refs/heads/rv7x/back-${RUN}`), short(r3));
  G(w2.dir, 'reset', '-q', '--hard', tip2);
  const r3b = await remove({ alias: w2.alias, deleteBranch: 'unmerged' });
  check('F45c', '"unmerged" with no token at all: 409 stale, kept', r3b.status === 409 && r3b.code === 'stale' && existsSync(w2.dir), short(r3b));
  const r3c = await remove({ alias: w2.alias, deleteBranch: 'unmerged', token: 'x'.repeat(20) });
  check('F45d', '"unmerged" with a wrong token: 409 stale, kept', r3c.status === 409 && r3c.code === 'stale' && existsSync(w2.dir), short(r3c));
  // c) A merged branch: no token needed, deleted.
  const w3 = await create(`rv7x/merged-${RUN}`);
  const r4 = await remove({ alias: w3.alias, deleteBranch: true });
  check('F45e', 'a merged branch without a token: removed and deleted', r4.ok && r4.branchDeleted === `rv7x/merged-${RUN}` && !existsSync(w3.dir), short(r4));
  // d) Merged at the preview, a commit after it, deleteBranch true with no token: unmerged now, nothing removed.
  const w4 = await create(`rv7x/merged2-${RUN}`);
  await preview(w4.alias);
  const l4 = commit(w4.dir, 'm.txt', 'rv7: after a merged preview');
  const r5 = await remove({ alias: w4.alias, deleteBranch: true });
  check('F45f', 'merged at the preview, a commit after it, no token: 409 unmerged, kept with its commit', r5.status === 409 && r5.code === 'unmerged' && existsSync(w4.dir) && G(APP, 'rev-parse', `refs/heads/rv7x/merged2-${RUN}`) === l4, short(r5));
  // e) Keep the branch: no token needed when nothing is lost (the commits stay on the branch).
  const r6 = await remove({ alias: w4.alias });
  check('F45g', 'the branch kept: removed without a token, the branch and its commit there', r6.ok && r6.branchDeleted == null && G(APP, 'rev-parse', `refs/heads/rv7x/merged2-${RUN}`) === l4, short(r6));
  // f) The branch checked out in another worktree meanwhile: the folder goes, the branch stays.
  const w5 = await create(`rv7x/held-${RUN}`);
  commit(w5.dir, 'h.txt', 'rv7: h');
  const p5 = await preview(w5.alias);
  G(w5.dir, 'checkout', '-q', '--detach');
  const other = join(SEED, 'trees', 'hand', `rv7x-held2-${RUN}`);
  G(APP, 'worktree', 'add', '-q', other, `rv7x/held-${RUN}`);
  const p5b = await preview(w5.alias);
  const r7 = await remove({ alias: w5.alias, deleteBranch: 'unmerged', token: p5b.token || p5.token });
  check('F45h', 'its branch now checked out by another worktree: never deleted from under it', exists(`refs/heads/rv7x/held-${RUN}`) && existsSync(other), { r: short(r7), plan: { branch: p5b.branch, unmerged: p5b.unmerged } });
  G(APP, 'worktree', 'remove', '--force', other); Gok(APP, 'branch', '-D', `rv7x/held-${RUN}`); Gok(APP, 'branch', '-D', `rv7x/merged2-${RUN}`); Gok(APP, 'branch', '-D', `rv7x/back-${RUN}`);
  if (existsSync(w2.dir)) G(APP, 'worktree', 'remove', '--force', w2.dir);
  Gok(APP, 'branch', '-D', `rv7x/back-${RUN}`);
}

if (want('F47')) {
  const S1 = join(SEED, `rv7x-sub1-${RUN}`), S2 = join(SEED, `rv7x-sub2-${RUN}`), S3 = join(SEED, `rv7x-sub3-${RUN}`);
  const repo = (d, ignore, files = {}) => { G(SEED, 'init', '-q', '-b', 'main', d); writeFileSync(join(d, '.gitignore'), ignore); for (const [f, c] of Object.entries(files)) writeFileSync(join(d, f), c); G(d, 'add', '-A'); G(d, 'commit', '-qm', 'init'); };
  repo(S1, '.env\n', { 's.txt': 'one\n' });
  repo(S3, '.env\ncache/\nnode_modules/\n', { 't.txt': 'three\n' });
  repo(S2, '.env\n', { 'u.txt': 'two\n' });
  G(S2, 'submodule', 'add', '-q', S1, 'inner'); G(S2, 'commit', '-qm', 'inner');
  const w = await create(`rv7x/subs-${RUN}`);
  G(w.dir, 'submodule', 'add', '-q', S1, 'lib'); G(w.dir, 'submodule', 'add', '-q', S2, 'lib2'); G(w.dir, 'submodule', 'add', '-q', S3, 'lib3');
  G(w.dir, 'commit', '-qm', 'rv7: three submodules');
  G(w.dir, 'submodule', 'update', '-q', '--init', '--recursive');
  // F3 first: initialised submodules, nothing of theirs to lose.
  const p0 = await preview(w.alias);
  check('F3', 'initialised submodules, nothing to lose: can, nothing listed', p0.can && !(p0.changes || []).length && !(p0.ignored || []).length, { can: p0.can, changes: p0.changes, ignored: p0.ignored, code: p0.code, reason: p0.reason });
  writeFileSync(join(w.dir, 'lib', '.env'), 'SECRET=1\n');
  writeFileSync(join(w.dir, 'lib2', 'inner', '.env'), 'SECRET=2\n');
  mkdirSync(join(w.dir, 'lib3', 'cache'), { recursive: true }); writeFileSync(join(w.dir, 'lib3', 'cache', 'a.bin'), 'a'); writeFileSync(join(w.dir, 'lib3', 'cache', 'b.bin'), 'bb');
  mkdirSync(join(w.dir, 'lib3', 'node_modules', 'x'), { recursive: true }); writeFileSync(join(w.dir, 'lib3', 'node_modules', 'x', 'i.js'), '1');
  const p = await preview(w.alias);
  const ig = p.ignored || [], igf = (p.ignoredFolders || []).map((x) => x.file), sk = (p.skipped || []).map((x) => x.file);
  check('F47a', 'a submodule\'s .env is listed', ig.includes('lib/.env'), { ignored: ig });
  check('F47b', 'a nested submodule\'s .env is listed', ig.includes('lib2/inner/.env'), { ignored: ig });
  check('F47c', 'an ignored folder in a submodule: one entry, with its folder entry (files and size)', ig.includes('lib3/cache/') && igf.includes('lib3/cache/') && (p.ignoredFolders.find((x) => x.file === 'lib3/cache/') || {}).files === 2, { ignored: ig, ignoredFolders: p.ignoredFolders });
  check('F47d', 'a build folder in a submodule is in skipped', sk.includes('lib3/node_modules/'), { skipped: p.skipped });
  const r0 = await remove({ alias: w.alias });
  check('F47e', 'removed without force: 409 confirm, nothing removed', r0.status === 409 && r0.code === 'confirm' && existsSync(join(w.dir, 'lib', '.env')), short(r0));
  writeFileSync(join(w.dir, 'lib2', 'inner', '.env'), 'SECRET=2 changed\n');
  const r1 = await remove({ alias: w.alias, force: true, token: p.token });
  check('F47f', 'the nested .env changed after the preview: 409 stale (it is in the token), kept', r1.status === 409 && r1.code === 'stale' && existsSync(join(w.dir, 'lib2', 'inner', '.env')), short(r1));
  writeFileSync(join(w.dir, 'lib3', 'cache', 'c.bin'), 'ccc');
  const p2 = await preview(w.alias);
  const r1b = await remove({ alias: w.alias, force: true, token: p.token });
  check('F47g', 'a file added in the submodule\'s ignored folder after the preview: 409 stale', r1b.status === 409 && r1b.code === 'stale' && existsSync(w.dir), short(r1b));
  const r2 = await remove({ alias: w.alias, force: true, token: p2.token, deleteBranch: 'unmerged' });
  check('F47h', 'with the fresh token: removed (no 500), the branch too', r2.ok && !existsSync(w.dir), short(r2));
  for (const d of [S1, S2, S3]) rmSync(d, { recursive: true, force: true });
}

if (want('F58')) {
  // Three detached worktrees, each with a commit only it holds; two gone before the list, one after.
  const mk = (n) => { const d = join(SEED, 'trees', 'hand', `rv7x-${n}-${RUN}`); G(APP, 'worktree', 'add', '-q', '--detach', d, 'dev'); const c = commit(d, `${n}.txt`, `rv7: only ${n}`); return { d, c }; };
  const A1 = mk('ga'), A2 = mk('gb'), A3 = mk('gc');
  rmSync(A1.d, { recursive: true, force: true }); rmSync(A2.d, { recursive: true, force: true });
  const L = await api('/api/worktrees?project=trees');
  const rowOf = (d) => (L.worktrees || []).find((w) => w.dir === d);
  const r1 = rowOf(A1.d), r2 = rowOf(A2.d), r3 = rowOf(A3.d);
  check('F58a', 'the two gone ones are listed with loose 1, the third is not gone yet', r1 && r1.state === 'gone' && r1.loose === 1 && r2 && r2.loose === 1 && r3 && r3.state !== 'gone', { r1: r1 && { state: r1.state, loose: r1.loose }, r3: r3 && r3.state });
  rmSync(A3.d, { recursive: true, force: true }); // gone after the list was read
  const pr = await api('/api/worktrees/do', 'POST', { act: 'prune', project: 'trees', force: [r1.alias, r2.alias] });
  const keptAliases = (pr.kept || []).map((k) => k.alias);
  const L2 = await api('/api/worktrees?project=trees');
  const k3 = (L2.worktrees || []).find((w) => w.dir === A3.d);
  check('F58b', 'Clean up with force [the two shown]: those cleared; the one gone since is kept, named, with loose 1', (pr.cleared || []).length >= 2 && !keptAliases.includes(r1.alias) && (pr.kept || []).some((k) => k.alias === (k3 && k3.alias) && k.loose === 1) && !!k3, { cleared: pr.cleared, kept: pr.kept, closed: pr.closed, services: pr.services });
  check('F58c', 'the answer always has closed and services', typeof pr.closed === 'number' && Array.isArray(pr.services), { closed: pr.closed, services: pr.services });
  check('F58d', 'the kept one\'s commit is still in git', Gok(APP, 'cat-file', '-e', A3.c) !== null);
  const prBad = await api('/api/worktrees/do', 'POST', { act: 'prune', project: 'trees', force: ['trees@nonesuch-000000', 42] });
  check('F58e', 'force naming a stranger: it clears no gone one with commits', !(prBad.cleared || []).length || !(prBad.cleared || []).some((n) => /rv7x-gc/.test(n)), short(prBad));
  const prAll = await api('/api/worktrees/do', 'POST', { act: 'prune', project: 'trees', force: [k3.alias] });
  check('F58f', 'then forced by its own alias: cleared', (prAll.cleared || []).length >= 1 && !(prAll.kept || []).some((k) => k.alias === k3.alias), short(prAll));
}

if (want('F64')) {
  const w = await create(`rv7x/busy-${RUN}`);
  const c = await api('/api/ui-sessions/create', 'POST', { project: w.alias });
  const t = await api('/api/terminals/create', 'POST', { project: w.alias, shell: true });
  const p = await preview(w.alias);
  const ids = (p.busy || []).map((b) => b.id);
  check('F53', 'busy: a sentence with a capital, "Close them first"', p.code === 'busy' && /^[A-Z]/.test(p.reason || '') && /Close them first$/.test(p.reason || ''), { reason: p.reason });
  check('F64', 'busy: each thing once', ids.length === new Set(ids).size && ids.length === 2, { busy: p.busy });
  await api(`/api/terminals/${t.id}/close`, "POST", {}).catch(() => {}); await api(`/api/ui-sessions/${c.id}/close`, "POST", {}).catch(() => {});
  await sleep(800);
  await remove({ alias: w.alias, deleteBranch: true });
}

if (want('F50')) {
  const lines = () => (existsSync(GITLOG) ? readFileSync(GITLOG, 'utf8').split('\n').length : 0);
  // F63: a full read of trees-many, and F51: one of it read again with worktree=.
  const t0 = Date.now(); const g0 = lines();
  const M = await api('/api/worktrees?project=trees-many');
  const full = { ms: Date.now() - t0, gits: lines() - g0, rows: (M.worktrees || []).length };
  check('F63', '100 worktrees, a full read: well under the 3.2 s of before', full.rows === 100 && full.ms < 1500, full);
  const one = M.worktrees[5];
  const t1 = Date.now(); const g1 = lines();
  const S = await api(`/api/worktrees?project=trees-many&since=${encodeURIComponent(M.rev)}&worktree=${encodeURIComponent(one.alias)}`);
  const part = { ms: Date.now() - t1, gits: lines() - g1, same: S.same === true };
  check('F51', 'since= with worktree=, nothing changed: { same }, a few gits', part.same && part.gits <= 4, part);
  // F50/F65: a commit by plain git outside Crundi; the worktree's own read (its menu opened) sees it.
  const w = await create(`rv7x/outside-${RUN}`);
  const L0 = await api('/api/worktrees?project=trees');
  const r0 = L0.worktrees.find((x) => x.alias === w.alias);
  commit(w.dir, 'o.txt', 'rv7: by plain git');
  const L1 = await api(`/api/worktrees?project=trees&since=${encodeURIComponent(L0.rev)}&worktree=${encodeURIComponent(w.alias)}`);
  const r1 = (L1.worktrees || []).find((x) => x.alias === w.alias);
  check('F50', 'a commit by plain git: the worktree\'s own read (its menu opened) says ahead 1', r0 && r0.ahead === 0 && r1 && r1.ahead === 1 && !L1.same, { before: r0 && r0.ahead, after: r1 && r1.ahead, same: L1.same });
  // F49: a merge in the project's own folder tells its worktrees changed: an event without worktree.
  events.length = 0;
  const ev0 = Date.now();
  const gdo = async (b) => { let x = await api('/api/git/do', 'POST', b); if (x.status === 409 && x.preview && x.preview.token) x = await api('/api/git/do', 'POST', { ...b, token: x.preview.token, confirm: true }); return x; };
  const r = await gdo({ act: 'merge', project: 'trees', ref: `rv7x/outside-${RUN}` });
  await sleep(1500);
  const projEv = events.filter((e) => e.at >= ev0 && (e.project || e.data?.project) === 'trees');
  check('F49', 'a merge in the project tells its worktrees: an event with no worktree, with count', projEv.some((e) => !(e.worktree || e.data?.worktree) && typeof (e.count ?? e.data?.count) === 'number'), { merge: { status: r.status, ok: r.ok, error: r.error, code: r.code }, events: projEv.slice(0, 4) });
  const L2 = await api(`/api/worktrees?project=trees`);
  const r2 = (L2.worktrees || []).find((x) => x.alias === w.alias);
  check('F49b', '…and its row then says ahead 0 (merged)', r2 && r2.ahead === 0, r2 && { ahead: r2.ahead, behind: r2.behind, against: r2.against });
  // Its own event names it: a git op in it.
  events.length = 0;
  const ev1 = Date.now();
  writeFileSync(join(w.dir, 'p.txt'), 'p');
  await api('/api/git/stage', 'POST', { project: w.alias, files: ['p.txt'] });
  const c2 = await api('/api/git/commit', 'POST', { project: w.alias, message: 'rv7: by the Git tab' });
  await sleep(1500);
  const wEv = events.filter((e) => e.at >= ev1);
  check('F50b', 'a commit by Crundi\'s Git in a worktree: an event naming that worktree', wEv.some((e) => (e.worktree || e.data?.worktree) === w.alias), { commit: { status: c2.status, ok: c2.ok, error: c2.error }, events: wEv.slice(0, 4) });
  await remove({ alias: w.alias, deleteBranch: 'unmerged', token: (await preview(w.alias)).token });
}

ctl.abort();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
