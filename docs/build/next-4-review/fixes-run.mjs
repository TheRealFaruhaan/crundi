#!/usr/bin/env node
/**
 * The server's fixes of next-4's review (step 5), against a running scratch server of the seed (pair.sh scratch):
 * F1 (a gone worktree's chat, terminal, service and messages, then Clean up), F2 (two removes at once), F3 (an
 * initialised submodule, also with its own changes and commits), F4/F20 (a terminal in a clean worktree on a dev
 * server; info/exclude as a link; a .claude/ with the person's own file), F7 (a parent's shell cd'd in), F31 (gone
 * and detached: loose, kept, force, and loose null when git cannot count), and a failed create that must take back
 * only its own record and branch while another worktree is made meanwhile.
 *
 *   node fixes-run.mjs --port 4534 [--pair-dir /tmp/crundi-next4-pair] [--seed <pair-dir>/seed-scratch] [--base 4530] [--only F1,F2,…]
 *
 * Destructive on the scratch seed (pair.sh scratch reseed makes it again). F1 stops and starts the scratch server.
 */
import { readFileSync, writeFileSync, existsSync, rmSync, mkdirSync, symlinkSync, statSync, readdirSync, chmodSync, unlinkSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { WebSocket } = await import(join(WS_ROOT, 'node_modules', 'ws', 'index.js')).then((m) => ({ WebSocket: m.WebSocket || m.default }));
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const PORT = Number(opt('port', 4534)), BASE = opt('base', '4530');
// The pair's folder (F82): --pair-dir, else $PAIR_DIR, else pair.sh's default; the seed and the log are in it, and
// F1's restart is told it, so a run with another folder never starts a stray server on the default one.
const PAIR_DIR = opt('pair-dir', process.env.PAIR_DIR || '/tmp/crundi-next4-pair'), SEED = opt('seed', join(PAIR_DIR, 'seed-scratch'));
const ONLY = opt('only', 'F2,F3,F4,F7,F31,CR,F1').split(',');
const base = `http://127.0.0.1:${PORT}`;
const KEY = () => readFileSync(join(SEED, 'data', '.api-key'), 'utf8').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const genv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'R', GIT_AUTHOR_EMAIL: 'r@x', GIT_COMMITTER_NAME: 'R', GIT_COMMITTER_EMAIL: 'r@x' };
const git = (cwd, ...x) => { try { return execFileSync('git', x, { cwd, env: genv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return 'ERR ' + String(e.stderr || e.message).trim(); } };

let token = '';
async function signIn() { for (let i = 0; i < 60; i++) { try { const s = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: KEY() }) })).json(); if (s.token) { token = s.token; return; } } catch { /* not up */ } await sleep(1000); } throw new Error('no sign-in'); }
async function call(method, path, body) {
  const r = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { j = null; }
  return { status: r.status, ...(j || {}) };
}
const doit = (b) => call('POST', '/api/worktrees/do', b);
const preview = (alias) => call('GET', '/api/worktrees/remove?alias=' + encodeURIComponent(alias));
const listOf = (p) => call('GET', '/api/worktrees?project=' + encodeURIComponent(p));
const short = (x) => String(JSON.stringify(x)).slice(0, 600);

let failed = 0;
function check(id, what, cond, got) { console.log(`${cond ? 'ok  ' : 'FAIL'} ${id.padEnd(5)} ${what}${cond ? '' : '\n      got: ' + short(got)}`); if (!cond) failed++; }
const note = (id, s) => console.log(`NOTE ${id.padEnd(5)} ${s}`);

/** A terminal's websocket: type into it. */
async function typeInto(id, text) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?token=${encodeURIComponent(token)}`);
  await new Promise((ok, no) => { ws.once('open', ok); ws.once('error', no); });
  ws.send(JSON.stringify({ type: 'subscribe', id }));
  await sleep(300);
  ws.send(JSON.stringify({ type: 'input', id, data: text }));
  await sleep(1200);
  ws.close();
}
const RUN = Date.now().toString(36).slice(-4);
const made = async (project, b) => { const branch = `${b}-${RUN}`; const r = await doit({ act: 'create', project, branch }); if (!r.ok) throw new Error(`create ${branch}: ${short(r)}`); return r.worktree; };

await signIn();
const trees = await listOf('trees');
if (!trees.ok) throw new Error('no trees: ' + short(trees));

// ── A project of its own for the submodule, link and loose cases ──
const X = join(SEED, 'fixes'); const ARUN = join(X, 'arun'), SUB = join(X, 'sublib.git');
async function arun() {
  if (existsSync(ARUN)) return;
  mkdirSync(X, { recursive: true });
  const seedSub = join(X, 'sub-src'); mkdirSync(seedSub);
  git(seedSub, 'init', '-q', '-b', 'main'); writeFileSync(join(seedSub, 's.txt'), 's\n'); git(seedSub, 'add', '.'); git(seedSub, 'commit', '-qm', 'sub one');
  git(X, 'clone', '-q', '--bare', seedSub, SUB);
  mkdirSync(ARUN); git(ARUN, 'init', '-q', '-b', 'main'); writeFileSync(join(ARUN, 'a.txt'), 'a\n'); git(ARUN, 'add', '.'); git(ARUN, 'commit', '-qm', 'one');
  git(ARUN, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', SUB, 'lib'); git(ARUN, 'commit', '-qm', 'with lib');
  const r = await call('POST', '/api/projects', { alias: 'arun', path: ARUN, name: 'arun' });
  if (!r.ok) throw new Error('register arun: ' + short(r));
}

if (ONLY.includes('F2')) {
  const w = await made('trees', 'f2-twice');
  const [x, y] = await Promise.all([doit({ act: 'remove', alias: w.alias }), doit({ act: 'remove', alias: w.alias })]);
  const okOne = [x, y].filter((z) => z.ok).length === 1, other = [x, y].find((z) => !z.ok) || {};
  check('F2', 'two removes at once: one ok, the other 409 removing (or 404 once gone); never a 500', okOne && other.status < 500 && (other.code === 'removing' || other.status === 404), [x, y]);
  note('F2', `the other answered ${other.status} ${other.code || ''} "${other.error || ''}"`);
}

if (ONLY.includes('F3')) {
  await arun();
  const w = await made('arun', 'f3-plain');
  git(w.dir, '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  const p = await preview(w.alias);
  check('F3', 'initialised submodule, nothing of its own: can, nothing listed', p.can === true && !(p.changes || []).length && !(p.loose || []).length && !(p.ignored || []).length, p);
  const r = await doit({ act: 'remove', alias: w.alias });
  check('F3', '  removed without force (the server gives git --force), folder gone', r.ok && !existsSync(w.dir), r);
  const w2 = await made('arun', 'f3-own');
  git(w2.dir, '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  const lib = join(w2.dir, 'lib');
  git(lib, 'checkout', '-q', '-b', 'mine'); writeFileSync(join(lib, 'c.txt'), 'committed\n'); git(lib, 'add', '.'); git(lib, 'commit', '-qm', 'sub loose one');
  writeFileSync(join(lib, 's.txt'), 'changed\n'); writeFileSync(join(lib, '.env'), 'X=1\n'); writeFileSync(join(lib, '.gitignore'), '.env\n');
  const p2 = await preview(w2.alias);
  const subCh = (p2.changes || []).filter((c) => c.sub === 'lib'), subLoose = (p2.loose || []).filter((c) => c.sub === 'lib');
  check('F3b', 'submodule with its own change and commit: listed with sub "lib" (changes and loose)', subCh.length > 0 && subLoose.length > 0, p2);
  note('F3b', `changes ${short(p2.changes)}; loose ${short(p2.loose)}; ignored ${short(p2.ignored)}`);
  const r2 = await doit({ act: 'remove', alias: w2.alias });
  check('F3b', '  remove without force: 409 confirm, nothing removed', r2.status === 409 && r2.code === 'confirm' && existsSync(w2.dir), r2);
  const r3 = await doit({ act: 'remove', alias: w2.alias, force: true, token: (r2.preview || p2).token });
  check('F3b', '  with force and the token: removed, folder gone', r3.ok && !existsSync(w2.dir), r3);
}

if (ONLY.includes('F4')) {
  await arun();
  // F4: a terminal in a clean worktree on this dev server: Crundi's own files are no change.
  const w = await made('trees', 'f4-clean');
  const t = await call('POST', '/api/terminals/create', { project: w.alias, shell: true });
  await sleep(1500);
  const has = existsSync(join(w.dir, '.claude', 'settings.local.json'));
  await call('POST', `/api/terminals/${encodeURIComponent(t.id)}/close`, {}); await sleep(800);
  const p = await preview(w.alias);
  const row = (await listOf('trees')).worktrees.find((x) => x.alias === w.alias) || {};
  check('F4', 'terminal in a clean worktree (dev): can, nothing listed, row 0 changes', t.ok && p.can === true && !(p.changes || []).length && row.changes === 0, { t: t.ok, has, p, changes: row.changes });
  note('F4', `Crundi's hooks file written: ${has}`);
  // F20: info/exclude a link (cannot be written), no .gitignore line: still no change, still no force.
  const ex = join(ARUN, '.git', 'info', 'exclude');
  writeFileSync(join(X, 'exclude-elsewhere'), '# kept elsewhere\n');
  try { unlinkSync(ex); } catch { /* none */ }
  mkdirSync(dirname(ex), { recursive: true }); symlinkSync(join(X, 'exclude-elsewhere'), ex);
  const w2 = await made('arun', 'f20-link');
  const t2 = await call('POST', '/api/terminals/create', { project: w2.alias, shell: true });
  await sleep(1500);
  const has2 = existsSync(join(w2.dir, '.claude', 'settings.local.json'));
  const st = git(w2.dir, 'status', '--porcelain', '--untracked-files=all');
  await call('POST', `/api/terminals/${encodeURIComponent(t2.id)}/close`, {}); await sleep(800);
  const p2 = await preview(w2.alias);
  const row2 = (await listOf('arun')).worktrees.find((x) => x.alias === w2.alias) || {};
  check('F20', 'info/exclude a link: git sees Crundi\'s file, Crundi does not count it (preview and row)', has2 && /settings\.local\.json|\.claude/.test(st) && p2.can === true && !(p2.changes || []).length && row2.changes === 0, { has2, st, p2, changes: row2.changes });
  check('F20', '  the link was left as it was', readFileSync(join(X, 'exclude-elsewhere'), 'utf8') === '# kept elsewhere\n');
  const r2 = await doit({ act: 'remove', alias: w2.alias });
  check('F20', '  removed without force; folder gone', r2.ok && !existsSync(w2.dir), r2);
  // F20b: a .claude/ that also holds the person's own file: listed, with its count.
  const w3 = await made('arun', 'f20-own');
  const t3 = await call('POST', '/api/terminals/create', { project: w3.alias, shell: true });
  await sleep(1500);
  writeFileSync(join(w3.dir, '.claude', 'mine.md'), 'my notes\n');
  await call('POST', `/api/terminals/${encodeURIComponent(t3.id)}/close`, {}); await sleep(800);
  const p3 = await preview(w3.alias);
  const c3 = (p3.changes || []).find((c) => /^\.claude/.test(c.file));
  check('F20b', 'a .claude/ with the person\'s own file: listed (with a count), confirm needed', !!c3 && p3.can === true, p3);
  note('F20b', `the entry: ${short(c3)}`);
  const r3 = await doit({ act: 'remove', alias: w3.alias });
  check('F20b', '  remove without force: 409 confirm', r3.status === 409 && r3.code === 'confirm' && existsSync(w3.dir), r3);
}

if (ONLY.includes('F7')) {
  const w = await made('trees', 'f7-cd');
  const t = await call('POST', '/api/terminals/create', { project: 'trees', shell: true });
  await sleep(1200);
  await typeInto(t.id, `cd '${w.dir}'\r`);
  const p = await preview(w.alias);
  const proc = (p.busy || []).find((b) => b.kind === 'process');
  check('F7', 'a parent\'s shell cd\'d into it: busy, a process named with its pid', p.can === false && p.code === 'busy' && !!proc, p);
  note('F7', `busy: ${short(p.busy)} reason "${p.reason || ''}"`);
  const r = await doit({ act: 'remove', alias: w.alias });
  check('F7', '  remove refused 409 busy, folder there', r.status === 409 && r.code === 'busy' && existsSync(w.dir), r);
  await typeInto(t.id, 'cd /\r');
  const p2 = await preview(w.alias);
  check('F7', '  after cd out: can again', p2.can === true, p2);
  await call('POST', `/api/terminals/${encodeURIComponent(t.id)}/close`, {}).catch(() => {});
  const r2 = await doit({ act: 'remove', alias: w.alias });
  check('F7', '  then removed', r2.ok, r2);
}

if (ONLY.includes('F31')) {
  await arun();
  // Two gone, detached worktrees made by hand: one with 2 loose commits, one whose count git cannot give.
  const d1 = join(X, 'gone-loose'), d2 = join(X, 'gone-unknown');
  git(ARUN, 'worktree', 'add', '-q', '--detach', d1);
  for (const i of [1, 2]) git(d1, 'commit', '-q', '--allow-empty', '-m', `loose ${i}`);
  git(ARUN, 'worktree', 'add', '-q', '--detach', d2);
  for (const i of [1, 2]) git(d2, 'commit', '-q', '--allow-empty', '-m', `unknown ${i}`);
  const parent2 = git(d2, 'rev-parse', 'HEAD~1');
  rmSync(d1, { recursive: true, force: true }); rmSync(d2, { recursive: true, force: true });
  // The parent of d2's head, taken out of the object store: git's count fails ("Could not read …").
  const obj = join(ARUN, '.git', 'objects', parent2.slice(0, 2), parent2.slice(2));
  const objThere = existsSync(obj); if (objThere) { chmodSync(obj, 0o644); unlinkSync(obj); }
  const l = await listOf('arun');
  const r1 = l.worktrees.find((w) => w.dir === d1 || (w.short || '').endsWith('gone-loose')), r2 = l.worktrees.find((w) => w.dir === d2 || (w.short || '').endsWith('gone-unknown'));
  check('F31', 'list: the gone detached rows carry loose (2, and null when git cannot count)', r1 && r1.state === 'gone' && r1.loose === 2 && r2 && r2.state === 'gone' && r2.loose === null, { r1, r2, objThere });
  const p = await doit({ act: 'prune', project: 'arun' });
  const k1 = (p.kept || []).find((k) => k.loose === 2), k2 = (p.kept || []).find((k) => k.loose === null);
  check('F31', 'prune without force: both kept (2 and null), neither cleared', p.ok && k1 && k2 && !(p.cleared || []).length, p);
  const l2 = await listOf('arun');
  check('F31', '  their records are still there', l2.worktrees.filter((w) => w.state === 'gone').length >= 2, l2.worktrees.map((w) => [w.name, w.state, w.loose]));
  const pf = await doit({ act: 'prune', project: 'arun', force: true });
  check('F31', 'prune with force: both cleared', pf.ok && (pf.cleared || []).length >= 2 && !(pf.kept || []).length, pf);
}

if (ONLY.includes('CR')) {
  await arun();
  // A create whose git fails after git made its record (a post-checkout hook that fails), while another worktree is
  // made in the same repository meanwhile (by the hook, by hand): only the failed one's record and branch go.
  const hook = join(ARUN, '.git', 'hooks', 'post-checkout');
  const other = join(X, 'meanwhile-' + RUN), MW = 'meanwhile-' + RUN, CRF = 'cr-fails-' + RUN, CRM = 'cr-moved-' + RUN;
  writeFileSync(hook, `#!/bin/sh\n[ -n "$CR_INNER" ] && exit 0\nenv -u GIT_DIR -u GIT_WORK_TREE -u GIT_INDEX_FILE CR_INNER=1 git -C '${ARUN}' worktree add -q -b ${MW} '${other}' >/dev/null 2>&1\n[ -n "$CR_MOVE" ] || [ -f '${X}/move' ] && git -c user.name=h -c user.email=h@x commit -q --allow-empty -m moved\nexit 1\n`);
  chmodSync(hook, 0o755);
  const r = await doit({ act: 'create', project: 'arun', branch: CRF });
  const wl = git(ARUN, 'worktree', 'list', '--porcelain');
  check('CR', 'the create fails (the hook refused)', !r.ok, r);
  note('CR', `answer ${r.status} ${r.code || ''} "${(r.error || '').slice(0, 160)}"`);
  check('CR', '  its own record, folder and branch are gone', !wl.includes(CRF) && /^ERR|^$/.test(git(ARUN, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + CRF)), { wl, br: git(ARUN, 'branch', '--list', CRF) });
  check('CR', '  the one made meanwhile keeps its record, folder and branch', wl.includes(other) && existsSync(join(other, 'a.txt')) && git(ARUN, 'branch', '--list', MW).includes(MW), { wl, there: existsSync(other) });
  // Again, with the new branch moved on by the hook before it fails: the branch is kept (not at the start commit).
  git(ARUN, 'worktree', 'remove', '--force', other); git(ARUN, 'branch', '-D', MW);
  writeFileSync(join(X, 'move'), '');
  const r2 = await doit({ act: 'create', project: 'arun', branch: CRM });
  const wl2 = git(ARUN, 'worktree', 'list', '--porcelain');
  check('CR', 'a failed create whose branch moved on meanwhile: the branch stays, its record goes', !r2.ok && !wl2.includes(CRM) && git(ARUN, 'branch', '--list', CRM).includes(CRM), { r2, wl2, br: git(ARUN, 'branch', '--list', CRM) });
  unlinkSync(hook); unlinkSync(join(X, 'move'));
  if (existsSync(other)) { git(ARUN, 'worktree', 'remove', '--force', other); git(ARUN, 'branch', '-D', MW); }
}

if (ONLY.includes('F1')) {
  const w = await made('trees', 'f1-gone');
  const t = await call('POST', '/api/terminals/create', { project: w.alias, shell: true });
  const c = await call('POST', '/api/ui-sessions/create', { project: w.alias });
  const reg = await call('POST', '/api/services', { alias: w.alias, name: 'f1svc', command: 'sleep 900', cwd: w.dir });
  const key = reg.key || `${w.alias}:f1svc`;
  const st = await call('POST', `/api/services/${encodeURIComponent(key)}/start`, {});
  const at = new Date(Date.now() + 75000).toISOString();
  const m1 = await call('POST', '/api/chat-schedule', { project: w.alias, text: 'to the chat', trigger: { type: 'time', at }, chat: c.id });
  const m2 = await call('POST', '/api/chat-schedule', { project: w.alias, text: 'to no chat', trigger: { type: 'time', at } });
  check('F1', 'setup: terminal, chat, service started, two messages', t.ok && c.ok && reg.ok && st.ok && m1.ok && m2.ok, { t: t.ok, c: c.ok, reg, st, m1, m2 });
  const sh = (cmd) => execFileSync('bash', [join(WS_ROOT, 'docs/build/next-4-review/pair.sh'), 'scratch', cmd], { env: { ...process.env, PAIR_BASE: BASE, PAIR_DIR }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  sh('down'); await sleep(2500);
  rmSync(w.dir, { recursive: true, force: true });
  sh('up'); await signIn();
  const row = (await listOf('trees')).worktrees.find((x) => x.alias === w.alias) || {};
  check('F1', 'after the restart: the row is gone (folder deleted)', row.state === 'gone', row);
  const p = await doit({ act: 'prune', project: 'trees' });
  check('F1', 'Clean up clears it and says what went with it: closed panes, the service', p.ok && (p.cleared || []).includes(w.branch || w.name) && p.closed >= 2 && (p.services || []).includes('f1svc'), p);
  const state = await call('GET', '/api/state');
  const left = { terms: (state.terminals || []).filter((x) => x.worktree?.alias === w.alias || x.project === w.alias).length, svcs: (state.services || []).filter((x) => x.worktree?.alias === w.alias || x.key === key).length };
  check('F1', '  nothing of it left in the state (panes, service)', left.terms === 0 && left.svcs === 0, left);
  // Its messages: failed with the reason, once; no waking loop.
  const logf = join(PAIR_DIR, 'run', 'scratch.log'), schedf = join(SEED, 'data', 'chat-schedule.json');
  const logAt = readFileSync(logf, 'utf8').length;
  const mt = () => { try { return statSync(schedf).mtimeMs; } catch { return 0; } };
  let saves = 0, last = mt();
  const until = Date.now() + 110000;
  while (Date.now() < until) { await sleep(1000); const m = mt(); if (m !== last) { saves++; last = m; } }
  const logNew = readFileSync(logf, 'utf8').slice(logAt);
  const items = [...((await call('GET', '/api/chat-schedule?project=' + encodeURIComponent(w.alias))).items || []), ...((await call('GET', '/api/chat-schedule?project=trees')).items || [])].filter((i) => /to (the|no) chat/.test(i.text || ''));
  const rec = [...((await call('GET', '/api/chat-schedule?project=' + encodeURIComponent(w.alias))).recent || []), ...((await call('GET', '/api/chat-schedule?project=trees')).recent || [])].filter((i) => /to (the|no) chat/.test(i.text || ''));
  const all = [...items, ...rec];
  const waking = (logNew.match(/waking a parked chat/g) || []).length;
  check('F1', 'both messages end failed with a reason, none pending', all.length >= 2 && all.every((i) => i.status === 'failed' && i.error) && !all.some((i) => i.status === 'pending'), all.map((i) => [i.text, i.status, i.error]));
  check('F1', '  no waking loop: at most one wake try and two saves in 110 s', waking <= 1 && saves <= 3, { waking, saves, log: logNew.split('\n').filter((x) => /chat-schedule|waking/.test(x)).slice(0, 8) });
  note('F1', `reasons: ${all.map((i) => `"${i.error}"`).join(' / ')}`);
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
