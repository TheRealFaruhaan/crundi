#!/usr/bin/env node
// The worktrees' try-out ground (scripts/seed-worktrees.mjs, docs/build/next-4.md G): that it makes what it says, on
// `git worktree list` and on the records a dev Crundi reads; that it writes only inside its folder; that it refuses
// a folder inside a repository, a data folder outside its folder and a second seed; that --undo leaves the folder as it
// was, also in a data folder it did not make; and the big size (a hundred worktrees, thirty projects).
// Windows-safe: HOME and USERPROFILE are a temp folder, paths are compared resolved, no exact line endings.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUOTE_BRANCH } from './seed-worktrees.mjs';

let failed = 0;
const ok = (cond, name, extra) => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || extra === undefined ? '' : '\n     ' + String(extra).slice(0, 1500))); if (!cond) failed++; };
const tmp = realpathSync.native(mkdtempSync(join(tmpdir(), 'seedwt-')));
const seedJs = join(dirname(fileURLToPath(import.meta.url)), 'seed-worktrees.mjs');
const home = join(tmp, 'home'); mkdirSync(home);
const env = { ...process.env, HOME: home, USERPROFILE: home, PROJECTS_DIR: join(tmp, 'projects'), DATA_DIR: '', DOTENV_PATH: '', TRY_DIR: '',
  FACTORY_WORKTREES_DIR: '', COLLAB_WORKTREES_DIR: '', PROJECT_WORKTREES_DIR: '', SEED_REAL_HOME: '' };
const run = (...a) => { try { return { ok: true, out: execFileSync(process.execPath, [seedJs, ...a], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 << 20 }) }; } catch (e) { return { ok: false, out: String(e.stdout || '') + String(e.stderr || '') }; } };
const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: join(home, 'none'), GIT_CONFIG_NOSYSTEM: '1' };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, env: gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).replace(/\r\n/g, '\n').trim();
const json = (...p) => JSON.parse(readFileSync(join(...p), 'utf8'));
const same = (a, b) => resolve(a) === resolve(b);
const within = (p, c) => { const r = relative(p, c); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
const tree = (dir) => { const out = []; const walk = (d) => { for (const n of readdirSync(d, { withFileTypes: true })) { const p = join(d, n.name); out.push(relative(dir, p)); if (n.isDirectory() && !n.isSymbolicLink()) walk(p); } }; walk(dir); return out.sort(); };
/** git worktree list --porcelain as entries. */
function list(repo) {
  const out = []; let cur = null;
  for (const line of git(repo, 'worktree', 'list', '--porcelain').split('\n')) {
    if (line.startsWith('worktree ')) out.push(cur = { path: line.slice(9) });
    else if (!cur || !line) continue;
    else if (line.startsWith('branch ')) cur.branch = line.slice(7).replace(/^refs\/heads\//, '');
    else if (line === 'detached') cur.detached = true;
    else if (line.startsWith('locked')) { cur.locked = true; cur.lockReason = line.slice(7); }
    else if (line.startsWith('prunable')) cur.prunable = true;
  }
  return out;
}

try {
  // ── Refusals ──
  const inRepo = join(tmp, 'a-repo'); mkdirSync(inRepo); git(inRepo, 'init', '-q');
  let r = run(join(inRepo, 'seed'));
  ok(!r.ok && /inside a git repository/.test(r.out) && !existsSync(join(inRepo, 'seed', 'repos')), 'refuses a folder inside a git repository', r.out);
  r = run(join(tmp, 'x'), '--data', join(tmp, 'elsewhere'));
  ok(!r.ok && /outside/.test(r.out) && !existsSync(join(tmp, 'elsewhere')), 'refuses a data folder outside its folder', r.out);
  r = run(home);
  ok(!r.ok && /home folder/.test(r.out), 'refuses the home folder', r.out);
  mkdirSync(join(home, '.config', 'crundi', 'data'), { recursive: true });
  r = run(join(tmp, 'y'), '--data', join(tmp, 'y', 'data')); // fine; then the live one:
  ok(r.ok, 'a folder of its own is taken', r.out);
  run(join(tmp, 'y'), '--undo');
  r = run(join(home, '.config', 'crundi', 'try'));
  ok(!r.ok && /live server/.test(r.out), 'refuses a folder in the live server\'s data', r.out);

  // ── The small seed ──
  const F = join(tmp, 'seed');
  r = run(F, '--json');
  ok(r.ok, 'the seed runs', r.out);
  // A seed that failed prints its error, not the manifest: stop here and say so, rather than crash on it (F19).
  let man = null;
  try { man = JSON.parse(r.out); } catch { ok(false, 'the seed\'s --json answer is its manifest', r.out); }
  if (!man) throw Object.assign(new Error('the seed did not run; nothing more to check'), { stop: true });
  const D = man.data, P = man.alias;
  ok(same(D, join(F, 'data')) && man.dataMade, 'its data folder is <folder>/data by default');
  ok(readdirSync(home).filter((n) => n !== '.config').length === 0 && !existsSync(join(tmp, 'projects')), 'nothing written to HOME or PROJECTS_DIR', readdirSync(home).join(', '));
  ok(readdirSync(tmp).sort().join(',') === ['a-repo', 'home', 'seed', 'y'].sort().join(','), 'nothing written beside its folder', readdirSync(tmp).join(', '));
  const envFile = readFileSync(join(F, 'seed-worktrees.env'), 'utf8');
  ok(['DATA_DIR', 'FACTORY_WORKTREES_DIR', 'COLLAB_WORKTREES_DIR', 'PROJECT_WORKTREES_DIR'].every((k) => envFile.includes(k + '=')), 'it writes the dev server\'s roots', envFile);
  r = run(F);
  ok(!r.ok && /seeded already/.test(r.out), 'a second seed into the same folder is refused', r.out);

  const app = join(F, 'repos', 'app');
  const wl = list(app);
  const byPath = new Map(wl.map((w) => [resolve(w.path), w]));
  const mine = man.worktrees.filter((w) => w.project === P);
  ok(mine.length >= 28 && mine.every((w) => byPath.has(resolve(w.path))), `git worktree list has every one of the ${mine.length} worktrees of ${P}`, mine.filter((w) => !byPath.has(resolve(w.path))).map((w) => w.path).join('\n'));
  ok(mine.filter((w) => w.branch).every((w) => byPath.get(resolve(w.path)).branch === w.branch), 'each is on the branch it says', mine.filter((w) => w.branch && byPath.get(resolve(w.path))?.branch !== w.branch).map((w) => `${w.path}: ${byPath.get(resolve(w.path))?.branch} != ${w.branch}`).join('\n'));
  const kinds = new Set(man.worktrees.map((w) => w.kind));
  ok(['crundi', 'hand', 'factory', 'collaborator', 'worker'].every((k) => kinds.has(k)), 'every kind is there', [...kinds].join(','));
  // F103: on Windows the very long branch needs core.longpaths: set in the seed's own repositories (their worktrees
  // share it), never in the machine's config; elsewhere nothing is set.
  const longPaths = (d) => { try { return git(d, 'config', '--local', '--get', 'core.longpaths'); } catch { return ''; } };
  const own = ['app', 'quiet', 'app-origin.git'].map((n) => join(F, 'repos', n));
  ok(own.every((d) => longPaths(d) === (process.platform === 'win32' ? 'true' : '')) && !existsSync(join(home, '.gitconfig')) && mine.some((w) => /^(very-long-branch-name-){9}end$/.test(w.branch || '')),
    process.platform === 'win32' ? 'core.longpaths is on in the seed\'s own repositories (the very long branch), not in the machine\'s config' : 'core.longpaths is left alone off Windows', own.map((d) => d + ': ' + longPaths(d)).join('\n'));
  const rootOf = { factory: man.env.FACTORY_WORKTREES_DIR, collaborator: man.env.COLLAB_WORKTREES_DIR, crundi: man.env.PROJECT_WORKTREES_DIR, worker: join(D, 'workers', 'worktrees') };
  const wrongRoot = man.worktrees.filter((w) => w.kind !== 'hand' && !(within(rootOf[w.kind], w.path) || (w.kind === 'collaborator' && within(join(D, 'worktrees'), w.path))));
  ok(!wrongRoot.length, 'each lives in the root of its kind (the old collaborators\' root too)', wrongRoot.map((w) => w.path).join('\n'));
  const handInRoots = man.worktrees.filter((w) => w.kind === 'hand' && Object.values(rootOf).some((x) => within(x, w.path)));
  ok(!handInRoots.length, 'the hand-made ones are in none of the roots', handInRoots.map((w) => w.path).join('\n'));
  const at = (suffix) => man.worktrees.find((w) => w.path.replace(/\\/g, '/').endsWith(suffix));
  const wlAt = (suffix) => byPath.get(resolve(at(suffix).path));
  ok(wlAt('/hand/locked').locked && wlAt('/hand/locked').lockReason === 'On the USB disk', 'locked, with its reason');
  ok(wlAt('/hand/gone').prunable && !existsSync(at('/hand/gone').path), 'folder gone: git calls it prunable');
  ok(wlAt('/hand/detached').detached && git(at('/hand/detached').path, 'for-each-ref', '--contains', 'HEAD', '--format=%(refname)') === '', 'detached, with commits no branch, tag or remote holds');
  ok(Number(git(at('/hand/detached').path, 'rev-list', '--count', 'HEAD', '--not', '--branches', '--tags', '--remotes')) === 2, 'two loose commits');
  const login = at('/crundi/' + P + '/login-page').path;
  ok(git(login, 'rev-list', '--left-right', '--count', '@{upstream}...HEAD') === '0\t2', 'login-page: 2 ahead of origin/login-page', git(login, 'rev-list', '--left-right', '--count', '@{upstream}...HEAD'));
  ok(git(login, 'status', '--porcelain').split('\n').length === 3, 'login-page: 3 changed (modified, staged, untracked)');
  const fb = at('/crundi/' + P + '/fix-behind').path;
  ok(git(fb, 'rev-list', '--left-right', '--count', '@{upstream}...HEAD') === '1\t0', 'fix-behind: 1 behind its upstream');
  const clash = at('/crundi/' + P + '/clash').path;
  ok(existsSync(join(git(clash, 'rev-parse', '--absolute-git-dir'), 'MERGE_HEAD')), 'clash: a merge in progress');
  const envWt = at('/hand/with-env').path;
  const ign = git(envWt, 'status', '--porcelain', '--ignored');
  ok(/!! \.env/.test(ign) && /!! node_modules\//.test(ign) && /(^| )M README\.md/m.test(ign), 'with-env: .env and node_modules ignored, README changed', ign);
  const recs = readdirSync(join(app, '.git', 'worktrees'));
  // Blind to case (Windows, macOS), git makes the second one review1 or so: two records all the same, the manifest's names.
  const caseRecs = man.worktrees.filter((w) => /^case-(upper|lower)$/.test(w.branch)).map((w) => w.record);
  ok(caseRecs.length === 2 && caseRecs.every((n) => recs.includes(n)) && caseRecs[0] !== caseRecs[1] && caseRecs.every((n) => /^review\d*$/i.test(n))
    && (process.platform !== 'linux' || (recs.includes('Review') && recs.includes('review'))), 'two of git\'s records that differ only in case (on Linux), as the manifest names them', [recs.join(','), caseRecs]);
  ok([QUOTE_BRANCH, 'ветка/проверка', '功能/测试', 'فرع/تجربة', 'emoji-🚀', 'feat/plus+comma,eq=bang!hash#at@x', 'a/b', 'a-b'].every((b) => wl.some((w) => w.branch === b)), 'branch names with quotes, punctuation, other scripts and an emoji');
  const orphan = man.worktrees.find((w) => w.mainGone);
  const gd = readFileSync(join(orphan.path, '.git'), 'utf8').replace(/^gitdir:\s*/, '').trim();
  ok(existsSync(orphan.path) && !existsSync(gd), 'a worktree whose main repository is gone', gd);

  const quietRepo = join(F, 'repos', 'quiet'), ql = list(quietRepo);
  const qGone = ql.filter((w) => !existsSync(w.path));
  ok(qGone.length === 2 && qGone.some((w) => w.prunable && !w.locked) && qGone.some((w) => w.locked && !w.prunable), '<p>-quiet: two folders gone, one prunable, one locked (git keeps it)', JSON.stringify(ql));

  // ── The records ──
  const projects = json(D, 'projects.json');
  ok(man.projects.every((a) => projects[a] && existsSync(projects[a].path)) && same(projects[P].path, app), 'the projects are registered, with folders that exist', Object.keys(projects).join(','));
  ok(same(projects[`${P}-wt`].path, at('/hand/own-project').path), 'a linked worktree that is a project of its own');
  const collabs = json(D, 'collaborators.json').collaborators;
  const lena = collabs.find((c) => c.name === 'Lena'), omar = collabs.find((c) => c.name === 'Omar');
  ok(lena && omar && lena.expiresAt > Date.now() && !lena.revoked && omar.expiresAt < Date.now(), 'collaborators: Lena\'s access is live, Omar\'s ran out');
  ok(lena && omar && byPath.get(resolve(lena.worktreePath))?.branch === lena.branch && byPath.get(resolve(omar.worktreePath))?.branch === omar.branch, 'their records name their worktrees and branches');
  const chats = json(D, 'workers', 'chats.json').chats;
  const kept = man.worktrees.find((w) => w.kind === 'worker' && w.refuse === 'worker'), gone = man.worktrees.find((w) => w.kind === 'worker' && !w.refuse);
  ok(chats.length === 1 && chats[0].chat === kept.owner.chat && same(chats[0].worktree, kept.path) && chats[0].branch === kept.branch, 'worker: one chat\'s record names its worktree', JSON.stringify(chats).slice(0, 400));
  ok(!chats.some((c) => c.chat === gone.owner.chat) && byPath.has(resolve(gone.path)), 'worker: the other chat\'s record is gone, its worktree is not');
  ok(json(D, 'workers.json').workers.some((w) => w.id === kept.owner.worker), 'worker: the PC is known');
  {
    const { reduce, UNFINISHED } = await import('../src/factory-journal.js');
    const status = (id) => { let rec = null; for (const l of readFileSync(join(D, 'factory-runs', id, 'events.jsonl'), 'utf8').split('\n').filter(Boolean)) rec = reduce(rec, JSON.parse(l)); return rec; };
    const live = status('run_seedtrees_live'), done = status('run_seedtrees_done');
    ok(UNFINISHED.has(live.state.status) && !UNFINISHED.has(done.state.status), `factory: one run unfinished (${live.state.status}), one finished (${done.state.status})`);
    ok(live.state.snapshot.settings.autoRecover === false, 'factory: the running one never recovers by itself (no chat is started)');
    const fw = man.worktrees.filter((w) => w.kind === 'factory');
    ok(fw.length === 3 && fw.every((w) => byPath.has(resolve(w.path))) && same(live.run.worktree, fw.find((w) => w.owner.runId === 'run_seedtrees_live').path), 'factory: the journals name their worktrees (and the running one has a branch worktree)');
  }

  // ── Undo, in a data folder it made ──
  r = run(F, '--undo');
  ok(r.ok && existsSync(F) && readdirSync(F).length === 0, '--undo leaves the folder empty, as it was', existsSync(F) ? readdirSync(F).join(',') : 'gone');

  // ── In a data folder it did not make, with records of its own (owner-try.sh) ──
  const T = join(tmp, 'try'), TD = join(T, 'devdata');
  mkdirSync(TD, { recursive: true });
  mkdirSync(join(T, 'devproj'));
  writeFileSync(join(TD, 'projects.json'), JSON.stringify({ mine: { path: join(T, 'devproj'), name: 'Mine' } }));
  writeFileSync(join(TD, 'collaborators.json'), JSON.stringify({ collaborators: [{ id: 'keepme', name: 'Kept', project: 'mine' }] }));
  writeFileSync(join(TD, 'workers.json'), JSON.stringify({ version: 1, workers: [{ id: 'w_keep', name: 'Kept PC' }] }));
  const before = tree(T).filter((p) => !p.endsWith('.json'));
  r = run(T, '--data', TD, '--alias', 'demo-trees');
  ok(r.ok && /demo-trees demo-trees-wt/.test(r.out), 'seeds into a try\'s data folder under another alias', r.out);
  r = run(T, '--undo');
  ok(r.ok, '--undo there', r.out);
  ok(JSON.stringify(json(TD, 'projects.json')) === JSON.stringify({ mine: { path: join(T, 'devproj'), name: 'Mine' } }), 'its projects go, the try\'s stays', readFileSync(join(TD, 'projects.json'), 'utf8'));
  ok(json(TD, 'collaborators.json').collaborators.map((c) => c.id).join() === 'keepme' && json(TD, 'workers.json').workers.map((w) => w.id).join() === 'w_keep', 'its collaborators and PC go, the try\'s stay');
  const after = tree(T).filter((p) => !p.endsWith('.json'));
  ok(after.join('\n') === before.join('\n'), 'nothing of it is left in the try', after.filter((p) => !before.includes(p)).join('\n'));

  // ── The big size ──
  const B = join(tmp, 'big');
  const t0 = Date.now();
  r = run(B, '--size', 'big', '--json');
  ok(r.ok, `the big seed runs (${Math.round((Date.now() - t0) / 1000)} s)`, r.out);
  if (r.ok) {
    const mb = JSON.parse(r.out);
    ok(mb.projects.length === 30, `thirty projects (${mb.projects.length})`);
    ok(list(join(B, 'repos', 'many')).length === 101, 'a hundred worktrees in one project (and its own copy)');
    const repos = readdirSync(join(B, 'repos')).map((n) => join(B, 'repos', n)).filter((d) => existsSync(join(d, '.git')));
    const inGit = repos.reduce((n, d) => n + list(d).length - 1, 0) + 1; // + the orphan, whose repository is gone
    ok(mb.worktrees.length === inGit, `the manifest lists every one (${mb.worktrees.length}, git has ${inGit})`);
    r = run(B, '--undo');
    ok(r.ok && readdirSync(B).length === 0, '--undo takes the big one away too');
  }
} catch (e) {
  if (!e?.stop) throw e;
  console.log('stopped: ' + e.message);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
