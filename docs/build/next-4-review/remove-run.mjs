#!/usr/bin/env node
/**
 * remove-cases.md, run: every refusal and listing of Remove against a real server on the seed, by the routes and
 * by MCP. Prints one line per case (ok / FAIL, expected, got) and exits 1 on any FAIL.
 *
 *   node remove-run.mjs --port 4726 --seed /tmp/crundi-next4-pair/seed-new [--only R,L,T,B,P,M,A]
 *
 * Destructive: L, T, B and P remove worktrees and branches of the seed. pair.sh reseed makes it again.
 * Owner calls sign in with the instance's key (loopback); MCP calls go to /api/mcp/call with that key, as a
 * chat's tool bridge does, `alias` the chat's project.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const PORT = Number(opt('port', 4726)), SEED = opt('seed', '/tmp/crundi-next4-pair/seed-new');
const ONLY = (opt('only', 'R,L,T,B,P,M,A')).split(',');
const base = `http://127.0.0.1:${PORT}`;
const KEY = readFileSync(join(SEED, 'data', '.api-key'), 'utf8').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const genv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'R', GIT_AUTHOR_EMAIL: 'r@x', GIT_COMMITTER_NAME: 'R', GIT_COMMITTER_EMAIL: 'r@x' };
const git = (cwd, ...x) => { try { return execFileSync('git', x, { cwd, env: genv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return 'ERR ' + String(e.stderr || e.message).trim(); } };

let token = '';
async function signIn() { const s = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: KEY }) })).json(); token = s.token; }
async function call(method, path, body) {
  const r = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { j = null; }
  return { status: r.status, ...(j || {}) };
}
async function mcp(tool, args) {
  const r = await fetch(base + '/api/mcp/call', { method: 'POST', headers: { 'X-Api-Key': KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ tool, args }) });
  let j = null; try { j = await r.json(); } catch { j = null; }
  return { status: r.status, ...(j || {}) };
}

let failed = 0; const rows = [];
function check(id, what, cond, got) {
  rows.push({ id, ok: !!cond, what, got: typeof got === 'string' ? got : JSON.stringify(got) });
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${id.padEnd(5)} ${what}${cond ? '' : '\n        got: ' + (typeof got === 'string' ? got : JSON.stringify(got)).slice(0, 600)}`);
  if (!cond) failed++;
}
const short = (x) => ({ status: x.status, ok: x.ok, can: x.can, code: x.code, reason: x.reason || x.error, changes: x.changes, ignored: x.ignored, skipped: x.skipped, loose: x.loose, busy: x.busy, merged: x.merged, unmerged: x.unmerged, branchDeleted: x.branchDeleted, cleared: x.cleared, preview: x.preview ? { code: x.preview.code, changes: x.preview.changes } : undefined });

await signIn();
const list = async (p = 'trees') => (await call('GET', `/api/worktrees?project=${encodeURIComponent(p)}`)).worktrees || [];
let rows0 = await list();
const by = (pred) => rows0.find(pred);
const al = (suffix) => { const w = by((r) => r.dir.endsWith(suffix)); return w ? w.alias : `missing:${suffix}`; };
const dirOf = (alias) => (rows0.find((r) => r.alias === alias) || {}).dir;
const preview = (alias) => call('GET', `/api/worktrees/remove?alias=${encodeURIComponent(alias)}`);
const remove = (b) => call('POST', '/api/worktrees/do', { act: 'remove', ...b });
const stillThere = (alias) => { const d = dirOf(alias); return !!d && existsSync(d) && git(join(SEED, 'repos', 'app'), 'worktree', 'list').includes(d); };

// ── R: refused, by the route, by remove without force, and by MCP ──
if (ONLY.includes('R')) {
  const R = [
    ['R1', 'trees', 'main'],
    ['R2', al('/hand/own-project'), 'project'],
    ['R3', al('/hand/locked'), 'locked'],
    ['R4a', al('run_seedtrees_live/main'), 'factory'],
    ['R4b', al('run_seedtrees_live/web-wsweb1'), 'factory'],
    ['R5', by((r) => r.owner && r.owner.label === 'Lena')?.alias, 'collaborator'],
    ['R6', by((r) => r.kind === 'worker' && r.owner && r.owner.running)?.alias, 'worker'],
    ['R14', al('/hand/gone'), 'gone'],
  ];
  for (const [id, alias, code] of R) {
    const p = await preview(alias);
    check(id, `preview ${alias}: can false, ${code}`, p.can === false && p.code === code, short(p));
    const r = await remove({ alias, force: true, token: p.token || 'x', deleteBranch: 'unmerged' });
    check(id, `  remove (force, unmerged) refused 409 ${code}, still there`, r.status === 409 && r.code === code && (alias === 'trees' || code === 'gone' || stillThere(alias)), short(r));
    const d = dirOf(alias);
    if (d && code !== 'main') {
      const m = await mcp('worktree_remove', { alias: 'trees', path: d, delete_branch: true });
      check(id, '  MCP worktree_remove refused', m.ok === false && (m.code === code || m.code === 'not-found' && code === 'gone'), short(m));
    }
  }
  // R14b: the project whose own folder is a worktree of a gone repository.
  const og = await call('GET', '/api/worktrees?project=trees-orphan');
  check('R14b', 'trees-orphan list: repo false, main-gone, path', og.repo === false && og.code === 'main-gone' && !!og.path, short(og));
  const gi = await call('GET', '/api/git/info?project=trees-orphan');
  check('R14c', 'trees-orphan git info: main-gone', gi.code === 'main-gone', { status: gi.status, code: gi.code, error: gi.error });

  // Busy: a terminal, a service, a chat, by alias; a chat of the parent by a folder inside.
  const spike = al('/hand/spike');
  const t = await call('POST', '/api/terminals/create', { project: spike, shell: true });
  await sleep(800);
  let p = await preview(spike);
  check('R7', 'terminal in it: busy, names it', p.code === 'busy' && (p.busy || []).some((b) => b.kind === 'terminal'), short(p));
  if (t.id || (t.terminal && t.terminal.id)) await call('POST', `/api/terminals/${t.id || t.terminal.id}/close`, {}).catch(() => {});
  const tl = await call('GET', '/api/terminals');
  for (const x of (tl.terminals || []).filter((x) => x.worktree && x.worktree.alias === spike)) { await call('DELETE', `/api/terminals/${x.id}`); await call('POST', `/api/terminals/${x.id}/kill`, {}); }
  await sleep(500);
  const reg = await mcp('register_service', { alias: spike, name: 'sleeper', command: 'sleep 600', cwd: dirOf(spike) });
  const key = (reg.service && reg.service.key) || reg.key || `${spike}:sleeper`;
  await mcp('start_service', { key }); await sleep(800);
  p = await preview(spike);
  check('R9', 'service in it: busy, names it', p.code === 'busy' && (p.busy || []).some((b) => b.kind === 'service'), { reg: reg.ok, key, ...short(p) });
  await mcp('stop_service', { key }); await sleep(800);
  p = await preview(spike);
  check('R9b', '  stopped: not busy; preview lists the service as going with it', p.code !== 'busy' && (p.services || []).length === 1, short(p));
  // R10: a service of the parent whose cwd is inside it
  const reg2 = await mcp('register_service', { alias: 'trees', name: 'inside', command: 'sleep 600', cwd: dirOf(spike) });
  const key2 = (reg2.service && reg2.service.key) || reg2.key || 'trees:inside';
  await mcp('start_service', { key: key2 }); await sleep(800);
  p = await preview(spike);
  check('R10', 'parent\'s service with cwd inside: busy', p.code === 'busy', { reg2: reg2.ok, ...short(p) });
  await mcp('stop_service', { key: key2 }); await mcp('delete_service', { key: key2 });
  // R11: a chat in it (fake claude)
  const c = await call('POST', '/api/ui-sessions/create', { project: spike });
  const cid = c.id || (c.session && c.session.id) || c.sessionId;
  await sleep(1500);
  p = await preview(spike);
  check('R11', 'chat in it: busy, names it', p.code === 'busy' && (p.busy || []).some((b) => b.kind === 'chat'), { create: { ok: c.ok, error: c.error, id: cid }, ...short(p) });
  // R12: MCP from that chat, by its alias and by its folder
  const own = await mcp('worktree_remove', { alias: spike, path: '.', sessionId: cid });
  check('R12', 'MCP from the chat in it: own', own.ok === false && own.code === 'own', short(own));
  if (cid) { await call('POST', `/api/ui-sessions/${cid}/close`, {}); await sleep(1000); }
  // R8: a chat of the parent whose folder is inside (cwd)
  const c2 = await call('POST', '/api/ui-sessions/create', { project: 'trees', cwd: dirOf(spike) });
  const cid2 = c2.id || (c2.session && c2.session.id);
  await sleep(1500);
  p = await preview(spike);
  check('R8', 'parent\'s chat with cwd inside: busy (if create takes cwd)', p.code === 'busy' || !c2.ok, { create: { ok: c2.ok, error: c2.error }, ...short(p) });
  if (cid2) { await call('POST', `/api/ui-sessions/${cid2}/close`, {}); await sleep(1000); }
  p = await preview(spike);
  check('R-', 'spike after all closed: can true, nothing to lose (no .claude/ left by Crundi counted)', p.can === true && !(p.changes || []).length, short(p));
  await mcp('delete_service', { key });

  // Odd aliases
  for (const x of [spike.toUpperCase(), 'trees@../app', `${spike}/..`, 'trees@spike', 'trees@review', `trees-quiet@${spike.split('@')[1]}`, `trees@${spike.split('@')[1].slice(0, -1)}0`]) {
    const q = await preview(x);
    const okShape = x === spike.toUpperCase() ? q.can === true && q.alias === spike : q.status === 404 || q.ok === false;
    check('A', `alias ${x}`, okShape, short(q));
  }
}

// ── L: what would be lost is listed, and needs force with the token ──
if (ONLY.includes('L')) {
  const cases = [
    ['L1', al('/login-page'), (p) => p.changes.length === 3],
    ['L2', al('/hand/with-env'), (p) => p.ignored.includes('.env') && !p.ignored.some((f) => /node_modules|dist/.test(f)) && p.skipped.some((s) => /node_modules/.test(s.file)) && p.skipped.some((s) => /dist/.test(s.file))],
    ['L3', al('/hand/detached'), (p) => p.loose.length === 2],
    ['L4', al('/crundi/trees/clash'), (p) => p.changes.some((c) => c.status === 'in-progress' && c.doing === 'merge') && p.changes.some((c) => c.status === 'conflicted')],
    ['L5', al('/hand/with-link'), (p) => p.changes.some((c) => c.file === 'to-crundi-root')],
  ];
  // L6, L7 need a folder of files and a nested repository: made in spike.
  const spike = al('/hand/spike'); const sd = dirOf(spike);
  mkdirSync(join(sd, 'notes'), { recursive: true }); for (let i = 0; i < 50; i++) writeFileSync(join(sd, 'notes', `n${i}.txt`), String(i));
  mkdirSync(join(sd, 'tool'), { recursive: true }); git(join(sd, 'tool'), 'init', '-q'); writeFileSync(join(sd, 'tool', 'a.txt'), 'a'); git(join(sd, 'tool'), 'add', '-A'); git(join(sd, 'tool'), 'commit', '-qm', 'nested');
  cases.push(['L6', spike, (p) => p.changes.some((c) => c.file === 'notes/' && c.files === 50)]);
  cases.push(['L7', spike, (p) => p.changes.some((c) => c.file === 'tool/' && c.repo === true)]);
  for (const [id, alias, listed] of cases) {
    const p = await preview(alias);
    check(id, `preview ${alias.slice(0, 40)}: listed`, p.can === true && listed(p), short(p));
    if (id === 'L6') continue; // L7 removes spike
    const n = await remove({ alias });
    check(id, '  without force: 409 confirm, still there', n.status === 409 && n.code === 'confirm' && stillThere(alias), short(n));
    const w = await remove({ alias, force: true, token: 'wrong' });
    check(id, '  force with a wrong token: 409 stale', w.status === 409 && w.code === 'stale' && stillThere(alias), short(w));
    if (id === 'L5') { // the link's target is untouched after removal
      const target = join(SEED, 'trees', 'crundi', 'trees');
      const before = git(SEED, 'ls-files', '--others').length; void before;
      const f = await remove({ alias, force: true, token: p.token });
      check(id, '  force + token: removed, the link\'s target still there', f.ok === true && existsSync(join(target, 'emoji', 'README.md')), short(f));
      continue;
    }
    const f = await remove({ alias, force: true, token: p.token });
    check(id, '  force + token: removed', f.ok === true && !existsSync(dirOf(alias)), short(f));
  }
  rows0 = await list();
}

// ── T: changed since the preview ──
if (ONLY.includes('T')) {
  const a1 = al('/crundi/trees/fix-o-neil-quote');
  writeFileSync(join(dirOf(a1), 'one.txt'), '1');
  const p = await preview(a1);
  writeFileSync(join(dirOf(a1), 'late.txt'), 'late');
  const r = await remove({ alias: a1, force: true, token: p.token });
  check('T1', 'a file written after the preview: 409 stale, listed now', r.status === 409 && r.code === 'stale' && (r.preview && r.preview.changes || []).some((c) => c.file === 'late.txt'), short(r));
  // T1b: a change inside a folder listed once
  mkdirSync(join(dirOf(a1), 'box'), { recursive: true }); writeFileSync(join(dirOf(a1), 'box', 'a'), 'a');
  const p2 = await preview(a1);
  writeFileSync(join(dirOf(a1), 'box', 'b'), 'b');
  const r2 = await remove({ alias: a1, force: true, token: p2.token });
  check('T1b', 'a file added inside a folder listed once: stale', r2.code === 'stale', short(r2));
  // T1c: same size, same name, rewritten after the preview (only content differs)
  const p3 = await preview(a1);
  await sleep(5); writeFileSync(join(dirOf(a1), 'one.txt'), '2');
  const r3 = await remove({ alias: a1, force: true, token: p3.token });
  check('T1c', 'a listed file rewritten (same size) after the preview: stale', r3.code === 'stale', short(r3));
  // T2: clean worktree, a terminal opened after the preview
  const a2 = al('/crundi/trees/emoji');
  await preview(a2);
  await call('POST', '/api/terminals/create', { project: a2, shell: true }); await sleep(800);
  const r4 = await remove({ alias: a2 });
  check('T2', 'a terminal opened after the preview: busy', r4.status === 409 && r4.code === 'busy', short(r4));
  // T3: detached with one more loose commit after the preview: (detached was removed in L3; use a new one)
  // T5: two removes at once
  const a5 = al('/crundi/trees/a-b');
  const [x, y] = await Promise.all([remove({ alias: a5 }), remove({ alias: a5 })]);
  check('T5', 'two removes at once: one ok, the other refused, no 500', [x, y].filter((z) => z.ok).length === 1 && [x, y].every((z) => z.status !== 500), [short(x), short(y)]);
}

// ── B: the branch ──
if (ONLY.includes('B')) {
  const app = join(SEED, 'repos', 'app');
  const a1 = al('/crundi/trees/a-b-2'); // branch a-b, at dev's old commit: merged into dev
  const r1 = await remove({ alias: a1, deleteBranch: true });
  check('B1', 'merged branch: removed and deleted', r1.ok && r1.branchDeleted === 'a-b' && git(app, 'branch', '--list', 'a-b') === '', short(r1));
  const a4 = al('/crundi/trees/fix-behind'); // pushed, not in dev
  const r4 = await remove({ alias: a4, deleteBranch: true });
  check('B4', 'branch with commits only on its upstream side, not in dev: unmerged? (fix/behind is at dev\'s base: merged)', r4.ok || r4.code === 'unmerged', short(r4));
  const a2 = al('/crundi/trees/feat-plus-comma-eq-bang-hash-at-x');
  writeFileSync(join(dirOf(a2), 'c.txt'), 'c'); git(dirOf(a2), 'add', '-A'); git(dirOf(a2), 'commit', '-qm', 'unmerged work');
  const r2 = await remove({ alias: a2, deleteBranch: true });
  check('B2', 'unmerged + deleteBranch true: 409 unmerged, nothing removed', r2.status === 409 && r2.code === 'unmerged' && stillThere(a2), short(r2));
  const m2 = await mcp('worktree_remove', { alias: 'trees', path: dirOf(a2), delete_branch: true });
  check('B2m', '  MCP: refused, branch kept', m2.ok === false && git(app, 'branch', '--list', 'feat/plus+comma,eq=bang!hash#at@x') !== '', short(m2));
  // Since F45/F70 an unmerged branch goes only with the preview's token (its tip is in it): without, 409 stale (F81).
  const r3n = await remove({ alias: a2, deleteBranch: 'unmerged' });
  check('B3n', '"unmerged" without the token: 409 stale with a preview, nothing removed, branch kept', r3n.status === 409 && r3n.code === 'stale' && !!r3n.preview && stillThere(a2) && git(app, 'branch', '--list', 'feat/plus+comma,eq=bang!hash#at@x') !== '', short(r3n));
  const r3 = await remove({ alias: a2, deleteBranch: 'unmerged', token: (await preview(a2)).token });
  check('B3', '"unmerged" with the preview\'s token: removed and deleted', r3.ok && r3.branchDeleted, short(r3));
  // T4: a merged branch gets a commit between the preview and the remove
  const a6 = al('/crundi/trees/worktree');
  const p6 = await preview(a6);
  writeFileSync(join(dirOf(a6), 'late.txt'), 'x'); git(dirOf(a6), 'add', '-A'); git(dirOf(a6), 'commit', '-qm', 'late');
  const r6 = await remove({ alias: a6, deleteBranch: true, token: p6.token });
  check('T4', 'merged at the preview, a commit after it: not deleted (unmerged or stale)', !r6.ok && (r6.code === 'unmerged' || r6.code === 'stale'), short(r6));
  const omar = rows0.find((r) => r.owner && r.owner.label === 'Omar');
  const lena = rows0.find((r) => r.owner && r.owner.label === 'Lena');
  const r5 = await remove({ alias: omar.alias, deleteBranch: true });
  check('B5', 'expired collaborator: removed, only his branch', r5.ok && git(app, 'branch', '--list', lena.branch) !== '', short(r5));
  const wg = rows0.find((r) => r.kind === 'worker' && !r.owner.running);
  const r7 = await remove({ alias: wg.alias });
  check('B6', 'worker chat whose record is gone: removed', r7.ok, short(r7));
  const done = rows0.find((r) => r.owner && r.owner.runId === 'run_seedtrees_done');
  const r8 = await remove({ alias: done.alias });
  check('B7', 'finished (kept) run: removed', r8.ok, short(r8));
  const old = rows0.find((r) => r.dir.includes('trees--old-0a0b0c'));
  const r9 = await remove({ alias: old.alias });
  check('B8', 'old collaborators\' root, no record: removed', r9.ok, short(r9));
}

// ── P: prune ──
if (ONLY.includes('P')) {
  const r = await call('POST', '/api/worktrees/do', { act: 'prune', project: 'trees-quiet' });
  const q = await list('trees-quiet');
  check('P1', 'prune trees-quiet: cleared quiet-gone, the locked gone one stays', JSON.stringify(r.cleared) === '["gone-here"]' && q.some((w) => w.state === 'gone' && w.locked), { r: short(r), q: q.map((w) => [w.branch, w.state, w.locked]) });
  const tl = await list('trees');
  check('P2', 'trees\' own gone row survived the boot housekeeping (factory root only)', tl.some((w) => w.state === 'gone'), tl.filter((w) => w.state === 'gone').map((w) => w.alias));
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
writeFileSync(join(SEED, 'remove-run.json'), JSON.stringify(rows, null, 1));
process.exit(failed ? 1 : 0);
