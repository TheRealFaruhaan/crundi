#!/usr/bin/env node
/**
 * test-worktrees-store.mjs — a worktree as a project (project-store.js
 * getProject, baseAlias), git's records read without git
 * (worktree-records.js), and src/worktrees.js: the list, create, every
 * refusal of Remove, what would be lost, the races, prune. Real repositories
 * of its own in a temporary folder; never a worktree of this machine.
 *
 * Run: node scripts/test-worktrees-store.mjs
 */

import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

import { sandbox } from './git-fixture.mjs';
// A made home, git with no global config and a fixed identity (git-fixture.mjs).
const sb = sandbox('wt-store');
// Its folder goes however the run ends: a check that throws, ^C, a timeout (Director, step 4).
process.on('exit', () => sb.done());
for (const [s, c] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(s, () => process.exit(c));
const T = sb.root;
const P = join(T, 'projects');
mkdirSync(P, { recursive: true });
mkdirSync(join(T, 'data'), { recursive: true });
writeFileSync(join(T, 'empty.env'), '');
Object.assign(process.env, {
  DATA_DIR: join(T, 'data'), PROJECTS_DIR: P, DOTENV_PATH: join(T, 'empty.env'),
  PROJECT_WORKTREES_DIR: join(T, 'pw'), FACTORY_WORKTREES_DIR: join(T, 'fw'), COLLAB_WORKTREES_DIR: join(T, 'cw'),
});

const ps = await import('../src/project-store.js');
const rec = await import('../src/worktree-records.js');
const { createWorktrees, folderNameFor, parseStatusV2, wtFailure, runHolds } = await import('../src/worktrees.js');
const kanban = await import('../src/kanban-store.js');
const widgets = await import('../src/widget-store.js');

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) { failed++; if (d !== undefined) console.log('      ' + JSON.stringify(d)); } };
const G = (dir, ...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const fail = async (p) => { try { await p; return null; } catch (e) { return wtFailure(e); } };

// ─── A project, a remote ───
const alpha = join(P, 'alpha');
mkdirSync(alpha);
G(alpha, 'init', '-q', '-b', 'main');
writeFileSync(join(alpha, '.gitignore'), '.env\nnode_modules/\n');
writeFileSync(join(alpha, 'a.txt'), 'a\n');
G(alpha, 'add', '.'); G(alpha, 'commit', '-qm', 'one');
const origin = join(T, 'origin.git');
G(T, 'init', '-q', '--bare', origin);
G(alpha, 'remote', 'add', 'origin', origin);
G(alpha, 'push', '-q', 'origin', 'main');
G(alpha, 'push', '-q', 'origin', 'main:remote-only');
G(alpha, 'fetch', '-q', 'origin');

// ─── Ids, folder names, status ───
// The id: the record's name and 6 hex of its folder, always (git gives every factory worktree the record `main`).
const { createHash } = await import('node:crypto');
const h6 = (s) => createHash('sha1').update(s).digest('hex').slice(0, 6);
ok(rec.idOfRecord('login-page', '/w/a/login-page') === `login-page-${h6('/w/a/login-page')}`, 'an id: the record\'s name, then 6 hex of the folder it names');
ok(rec.idOfRecord('main', '/fw/run_a/main') !== rec.idOfRecord('main', '/fw/run_b/main'), 'two records of the same name (every factory run\'s main) get two ids');
ok(/^login-[0-9a-f]{6}$/.test(rec.idOfRecord('Login', '/x')) && /^my-page-[0-9a-f]{6}$/.test(rec.idOfRecord('My Page', '/x')) && /^wt-[0-9a-f]{6}$/.test(rec.idOfRecord('..', '/x')), 'lower case, other characters -, nothing left is wt');
ok(rec.idOfRecord('x'.repeat(90), '/x').length === 47, 'the name part is 40 at most');
ok(folderNameFor('a/b') === 'a-b' && folderNameFor('--x..') === 'x' && folderNameFor('con') === 'con-1' && folderNameFor('LPT3.txt') === 'LPT3.txt-1', 'folder names: slashes, ends, Windows device names');
ok(folderNameFor('///') === 'worktree' && folderNameFor('a'.repeat(100)).length === 60 && folderNameFor('a b  c') === 'a-b-c', 'folder names: nothing left, 60 at most, runs of - one');
const st = parseStatusV2('# branch.oid abc123\0# branch.head x\0# branch.upstream origin/x\0# branch.ab +2 -1\0' + '1 .M N... 100644 100644 100644 a a f.txt\0' + '2 R. N... 100644 100644 100644 a a R100 new\0old\0' + '? u.txt\0' + '! ign\0');
ok(st.changes === 3 && st.ahead === 2 && st.behind === 1 && st.upstream === 'origin/x', 'status v2: changes (renames once, ignored not), ahead and behind');

// A factory run holds its worktree until it has an outcome (changed after the plan's review, 4).
ok(runHolds({ status: 'running' }) && runHolds({ status: 'stopped' }) && runHolds({ status: 'failed' }) && runHolds({ status: 'finished', outcome: { how: 'undone' } }), 'a run holds it while it has no outcome: running, stopped, failed, a merge undone');
ok(!runHolds({ status: 'finished', outcome: { how: 'merged' } }) && !runHolds({ status: 'finished', outcome: { how: 'kept' } }) && !runHolds({ status: 'discarded' }) && !runHolds(null), 'merged, kept, discarded, or no run known: it does not');

// Every root, wherever it is, in what a collaborator never sees (changed after the plan's review, 7).
{
  const roots = await import('../src/worktree-roots.js');
  const out = join(T, 'outside'); const keep = { ...process.env };
  Object.assign(process.env, { FACTORY_WORKTREES_DIR: join(out, 'f'), COLLAB_WORKTREES_DIR: join(out, 'c'), PROJECT_WORKTREES_DIR: join(out, 'p') });
  const hid = roots.collaboratorHidden({ projectsDir: join(out, 'projects'), dataDir: join(out, 'data'), cacheRoot: join(out, 'cache') }, join(T, 'some-home'));
  for (const k of ['FACTORY_WORKTREES_DIR', 'COLLAB_WORKTREES_DIR', 'PROJECT_WORKTREES_DIR']) process.env[k] = keep[k];
  const want = [join(out, 'f'), join(out, 'c'), join(out, 'p'), join(out, 'data', 'workers', 'worktrees'), join(out, 'projects'), join(out, 'cache'), join(out, 'data')];
  ok(want.every((w) => hid.some((h) => resolve(h) === resolve(w))), 'collaboratorHidden: every worktree root outside home, the projects, the cache, the data', hid);
}

// ─── The hooks, set per check ───
const H = { factory: null, collab: null, worker: null, busy: [], left: { closed: [], services: [] }, dropped: 0, events: [] };
const wt = createWorktrees({
  getProject: ps.getProject, listProjects: ps.listProjects, dataDir: join(T, 'data'), home: T,
  owners: {
    factoryRun: (id) => (H.factory && H.factory.id === id ? H.factory : null),
    collaborator: (dir) => (H.collab && resolve(H.collab.dir) === resolve(dir) ? H.collab : null),
    workerChat: (dir) => (H.worker && resolve(H.worker.dir) === resolve(dir) ? H.worker : null),
  },
  busyIn: (alias, dir) => (typeof H.busy === 'function' ? H.busy(alias, dir) : H.busy),
  leftovers: (alias, dir, { drop }) => { if (drop) { H.dropped++; (H.dropLog || []).push(alias); } return H.left; },
  broadcast: (ev, data) => H.events.push([ev, data]),
});

// ─── Create ───
const c1 = await wt.create({ project: 'alpha', branch: 'feat/one' });
ok(c1.ok && c1.worktree.dir === join(T, 'pw', 'alpha', 'feat-one') && c1.worktree.branch === 'feat/one' && c1.worktree.kind === 'crundi', 'create: a new branch, in <root>/<project>/<name>, kind crundi');
const A1 = c1.worktree.alias;
ok(A1 === `alpha@feat-one-${h6(c1.worktree.dir.split('\\').join('/'))}` && c1.worktree.ahead === 0 && c1.worktree.against === 'main', 'create: its alias, and ahead of the project\'s branch when it has no upstream');
ok(H.events.some(([e, d]) => e === 'worktrees' && d.project === 'alpha' && d.rev), 'create: the worktrees event goes out');
const c2 = await wt.create({ project: 'alpha', branch: 'feat-one' });
ok(c2.worktree.dir.endsWith('feat-one-2'), 'a/b and a-b get a-b and a-b-2: the name never decides the branch');
const e1 = await fail(wt.create({ project: 'alpha', branch: 'feat/one' }));
ok(e1 && e1.body.code === 'checked-out-elsewhere' && e1.body.worktree === c1.worktree.dir, 'a branch checked out in another worktree is refused, with where');
const e2 = await fail(wt.create({ project: 'alpha', branch: 'main' }));
ok(e2 && e2.body.code === 'checked-out-elsewhere', 'the project\'s own branch is refused too');
const e3 = await fail(wt.create({ project: 'alpha', branch: 'a..b' }));
ok(e3 && e3.body.code === 'bad-ref', 'a name git refuses is refused');
const before = G(alpha, 'branch', '--list').split('\n').length;
const e4 = await fail(wt.create({ project: 'alpha', branch: 'nope', from: 'no-such-thing' }));
ok(e4 && e4.body.code === 'not-found' && G(alpha, 'branch', '--list').split('\n').length === before && !existsSync(join(T, 'pw', 'alpha', 'nope')), 'a create that fails leaves nothing: no folder, no branch');
const c3 = await wt.create({ project: 'alpha', branch: 'remote-only' });
ok(c3.ok && G(c3.worktree.dir, 'rev-parse', '--abbrev-ref', '@{upstream}') === 'origin/remote-only', 'a branch only on a remote: a local one that follows it');
const c4 = await wt.create({ project: 'alpha', branch: 'Mixed Case Ok' }).catch((e) => wtFailure(e));
ok(c4.body && c4.body.code === 'bad-ref', 'a branch name with spaces is refused');
const old = G(alpha, 'rev-parse', 'HEAD');
writeFileSync(join(alpha, 'b.txt'), 'b\n'); G(alpha, 'add', '.'); G(alpha, 'commit', '-qm', 'two');
const c5 = await wt.create({ project: 'alpha', branch: 'from-old', from: old });
ok(c5.ok && G(c5.worktree.dir, 'rev-parse', 'HEAD') === old && c5.worktree.behind === 1, 'from: cut from the commit given');

// ─── A worktree is a project ───
const p1 = ps.getProject(A1);
ok(p1 && p1.path === c1.worktree.dir && p1.parent === 'alpha' && p1.worktree.id === A1.split('@')[1] && p1.worktree.branch === 'feat/one' && p1.name === 'alpha', 'getProject answers a worktree\'s alias with its folder, the parent and the branch');
ok(ps.getProject(A1.toUpperCase())?.path === c1.worktree.dir, 'the alias is case-blind like any');
ok(!ps.listProjects().some((p) => p.alias.includes('@')), 'never in listProjects()');
ok(ps.baseAlias(A1) === 'alpha' && ps.baseAlias('alpha') === 'alpha' && ps.baseAlias('alpha@gone-one-abc123') === 'alpha' && ps.baseAlias('zzz@x') === 'zzz@x', 'baseAlias: a worktree\'s gives its project, others themselves');
mkdirSync(join(P, 'beta@x'));
ok(ps.getProject('beta@x')?.path === join(P, 'beta@x') && ps.baseAlias('beta@x') === 'beta@x', 'a real project of that alias wins');
ok(ps.getProject('alpha@no-such') === null && ps.getProject('alpha@../x') === null && ps.getProject('alpha@') === null, 'an unknown or malformed id answers null');
ok(ps.getProject(A1.replace(/[0-9a-f]{6}$/, (x) => (x[0] === '0' ? '1' : '0') + x.slice(1))) === null && ps.getProject('alpha@feat-one') === null, 'a hash that no longer fits answers null, and so does the name alone');
kanban.addTask(A1, { title: 'T' });
ok(kanban.getBoard('alpha').tasks?.length === 1 || JSON.stringify(kanban.getBoard('alpha')).includes('"T"'), 'Kanban of a worktree is its project\'s');
ok(widgets.projectKey(A1) === 'alpha', 'widgets of a worktree are its project\'s');
ok(rec.worktreeCount(alpha, Date.now() + 99999) === 4, 'the arrow\'s count, from the record folders');
ok(rec.mainCommonDir(c1.worktree.dir) === null && rec.mainCommonDir(join(alpha, 'nothing')) === null, 'a linked worktree or a sub-folder has no rows of its own');

// ─── The list ───
// By hand, a factory run's, a collaborator's, a worker chat's, and one whose folder goes.
const hand = join(T, 'elsewhere', 'by-hand'); G(alpha, 'worktree', 'add', '-q', '-b', 'hand-made', hand);
const fac = join(T, 'fw', 'alpha', 'run_abc', 'main'); G(alpha, 'worktree', 'add', '-q', '-b', 'factory/x', fac);
const col = join(T, 'cw', 'alpha-sam'); G(alpha, 'worktree', 'add', '-q', '-b', 'collab/sam', col);
const wrk = join(T, 'data', 'workers', 'worktrees', 'alpha', 'c123'); G(alpha, 'worktree', 'add', '-q', '-b', 'pc/c123', wrk);
const goner = join(T, 'elsewhere', 'goner'); G(alpha, 'worktree', 'add', '-q', '-b', 'goner', goner);
rmSync(goner, { recursive: true, force: true });
writeFileSync(join(c1.worktree.dir, 'new.txt'), 'x');
writeFileSync(join(c1.worktree.dir, 'a.txt'), 'changed');
H.factory = { id: 'run_abc', name: 'Nightly', running: true };
H.collab = { dir: col, name: 'Sam', live: true };
H.worker = { dir: wrk, pc: 'desk', title: 'Fix it', chat: 'c123', exists: true };
const L = await wt.list('alpha');
const by = (b) => L.worktrees.find((w) => w.branch === b);
ok(L.ok && L.repo && L.branch === 'main' && L.project === 'alpha' && L.root === '~/pw/alpha', 'list: the project, its branch and Crundi\'s root');
ok(by('feat/one').changes === 2 && by('feat/one').state === 'ok', 'list: changes, untracked counted');
ok(by('hand-made').kind === 'hand' && by('factory/x').kind === 'factory' && by('collab/sam').kind === 'collaborator' && by('pc/c123').kind === 'worker', 'list: who made it, from where it lives');
ok(by('factory/x').owner.label === 'Nightly · abc' && by('factory/x').owner.runId === 'run_abc' && by('factory/x').owner.running, 'list: a factory run\'s name and id (with no title, its id after the name: server review F10)');
ok(by('collab/sam').owner.label === 'Sam' && by('pc/c123').owner.label === 'desk · Fix it' && by('pc/c123').owner.chat === 'c123', 'list: a collaborator\'s name, a PC and its chat');
ok(by('goner').state === 'gone' && L.gone === 1 && ps.getProject(by('goner').alias) === null, 'list: a folder gone is gone, counted for Clean up, and its alias answers nothing');
const kinds = L.worktrees.map((w) => (w.state === 'gone' ? 'gone' : w.kind));
const firstGroup = kinds.findIndex((k) => !['crundi', 'hand'].includes(k));
ok(kinds.slice(0, firstGroup).length === 5 && kinds.indexOf('factory') < kinds.indexOf('collaborator') && kinds.indexOf('collaborator') < kinds.indexOf('worker') && kinds[kinds.length - 1] === 'gone', 'list: Crundi\'s and by hand first by name, then the groups, the gone last');
const names = L.worktrees.slice(0, firstGroup).map((w) => w.name);
ok(JSON.stringify(names) === JSON.stringify([...names].sort((a, b) => a.localeCompare(b))), 'list: by name');
H.factory = null;
const L2 = await wt.list('alpha');
ok(L2.worktrees.find((w) => w.branch === 'factory/x').owner.label === null && L2.worktrees.find((w) => w.branch === 'factory/x').kind === 'factory', 'a run no longer known: label null, still that kind');
const same = await wt.list('alpha', { since: L2.rev });
ok(same.same === true && same.rev === L2.rev, 'since: an unchanged list is { same }');
writeFileSync(join(c1.worktree.dir, 'more.txt'), 'x');
const L3 = await wt.list('alpha', { since: L2.rev });
ok(!L3.same && L3.rev !== L2.rev, 'a changed list has a new rev');
const L4 = await wt.list(A1);
ok(L4.project === 'alpha' && L4.worktrees.length === L3.worktrees.length, 'a worktree\'s alias lists its project\'s worktrees');
// One that git cannot read never fails the list.
const broken = join(T, 'elsewhere', 'broken'); G(alpha, 'worktree', 'add', '-q', '-b', 'broken', broken);
// Git for Windows hides a linked worktree's .git file, which cannot be written over then (EPERM): removed first.
rmSync(join(broken, '.git'), { force: true });
writeFileSync(join(broken, '.git'), 'gitdir: ' + join(T, 'nowhere') + '\n');
const L5 = await wt.list('alpha');
ok(L5.ok && L5.worktrees.find((w) => w.branch === 'broken').error, 'a worktree git cannot read has error, the list is still answered');
// Two at once share one read.
const [a1, a2] = await Promise.all([wt.list('alpha'), wt.list('alpha')]);
ok(a1.rev === a2.rev, 'two lists at once share one read');
// A read held open (the Reviewer's, step 7): a git on PATH that, while `hold` lies there, reads the status at
// once but hands it back only when its own file in held/ is taken away. A request after a change never joins a
// read that began before it; a slow full read that ends after a newer partial one never writes its rows over it.
if (process.platform !== 'win32') {
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const HD = join(T, 'holdgit'); mkdirSync(join(HD, 'held'), { recursive: true });
  writeFileSync(join(HD, 'git'), `#!/bin/sh
case " $* " in *" status "*|*" for-each-repo "*)
  if [ -e "${HD}/hold" ]; then
    o=$(mktemp) e=$(mktemp); "${realGit}" "$@" >"$o" 2>"$e"; c=$?
    touch "${HD}/held/$$"; while [ -e "${HD}/held/$$" ]; do sleep 0.05; done
    cat "$o"; cat "$e" >&2; rm -f "$o" "$e"; exit $c
  fi;;
esac
exec "${realGit}" "$@"
`, { mode: 0o755 });
  const PATH0 = process.env.PATH;
  process.env.PATH = `${HD}:${PATH0}`;
  const { readdirSync } = await import('node:fs');
  const heldNow = () => readdirSync(join(HD, 'held'));
  const waitHeld = async () => { for (let i = 0; i < 200 && !heldNow().length; i++) await new Promise((r) => setTimeout(r, 25)); return heldNow().length > 0; };
  const release = () => { rmSync(join(HD, 'hold'), { force: true }); for (const f of heldNow()) rmSync(join(HD, 'held', f), { force: true }); };
  const c1Of = (l) => l.worktrees.find((w) => w.alias === A1).changes;
  const n0 = c1Of(await wt.list('alpha'));
  // 1. A read under way when something changes: a request after the change reads again.
  writeFileSync(join(HD, 'hold'), '');
  const pOld = wt.list('alpha');
  ok(await waitHeld(), 'the held read is under way');
  writeFileSync(join(c1.worktree.dir, 'late-1.txt'), 'x');
  wt.changed('alpha', A1);
  const pNew = wt.list('alpha');
  await new Promise((r) => setTimeout(r, 300));
  release();
  const [rOld, rNew] = await Promise.all([pOld, pNew]);
  ok(c1Of(rOld) === n0 && c1Of(rNew) === n0 + 1, 'a request after a change does not join the read that began before it: it sees the change', { n0, old: c1Of(rOld), now: c1Of(rNew) });
  // 2. A slow full read, then a change and a quick partial read of that worktree; the full one ends last.
  writeFileSync(join(HD, 'hold'), '');
  const pFull = wt.list('alpha');
  ok(await waitHeld(), 'the slow full read is under way');
  rmSync(join(HD, 'hold'), { force: true }); // what comes now is not held
  writeFileSync(join(c1.worktree.dir, 'late-2.txt'), 'x');
  wt.changed('alpha', A1);
  const partP = wt.list('alpha', { worktree: A1 });
  const part = await Promise.race([partP, new Promise((r) => setTimeout(() => r(null), 4000))]);
  ok(part && c1Of(part) === n0 + 2, 'the partial read after the change neither waits for the older full read nor takes its rows', part && c1Of(part));
  release();
  await pFull; await partP;
  // Another worktree's event: the others, c1 among them, keep their rows from the newest read.
  const other = rNew.worktrees.find((w) => w.branch === 'hand-made').alias;
  wt.changed('alpha', other);
  const after = await wt.list('alpha', { worktree: other });
  ok(c1Of(after) === n0 + 2, 'a full read that began before a newer partial one does not write its older rows over it', { kept: c1Of(after), want: n0 + 2 });
  process.env.PATH = PATH0;
  rmSync(join(c1.worktree.dir, 'late-1.txt'), { force: true }); rmSync(join(c1.worktree.dir, 'late-2.txt'), { force: true });
  wt.changed('alpha');
}
// Not a main working copy.
mkdirSync(join(P, 'plain'));
const Lp = await wt.list('plain');
ok(Lp.ok && Lp.repo === false && Lp.worktrees.length === 0, 'a plain folder: repo false, no rows');

// ─── Remove: every refusal ───
const pv = async (a) => wt.previewRemove(a);
ok((await pv('alpha')).code === 'main', 'refused: the main working copy');
ps.registerProject('own', hand, 'own');
ok((await pv(by('hand-made').alias)).code === 'project', 'refused: a worktree that is a project of its own');
ps.removeProject('own');
G(alpha, 'worktree', 'lock', '--reason', 'kept for later', hand);
const lk = await pv(by('hand-made').alias);
ok(lk.code === 'locked' && /kept for later/.test(lk.reason) && lk.can === false, 'refused: locked, with git\'s reason');
G(alpha, 'worktree', 'unlock', hand);
H.factory = { id: 'run_abc', name: 'Nightly', running: true };
ok((await pv(by('factory/x').alias)).code === 'factory', 'refused: a factory run that is not finished');
H.factory.running = false;
ok((await pv(by('factory/x').alias)).can === true, 'a finished run\'s can go');
ok((await pv(by('collab/sam').alias)).code === 'collaborator', 'refused: a collaborator\'s open session');
H.collab.live = false;
ok((await pv(by('collab/sam').alias)).can === true, 'an ended access\'s can go');
ok((await pv(by('pc/c123').alias)).code === 'worker', 'refused: a worker chat that still exists');
H.busy = [{ kind: 'chat', id: 'c1', title: 'Fixing' }, { kind: 'service', id: 'alpha@x:web', title: 'web' }];
const bz = await pv(A1);
ok(bz.code === 'busy' && /Fixing/.test(bz.reason) && /web/.test(bz.reason) && bz.busy.length === 2, 'refused: a chat or service running in it, named');
const br = await fail(wt.remove({ alias: A1, force: true, token: 'x' }));
ok(br && br.body.code === 'busy' && existsSync(c1.worktree.dir), 'remove refuses by itself too');
H.busy = [];

// ─── What would be lost ───
const ch = await pv(A1);
ok(ch.can && ch.changes.some((c) => c.file === 'a.txt' && c.status === 'modified') && ch.changes.some((c) => c.file === 'new.txt' && c.status === 'untracked') && ch.token, 'uncommitted and untracked are listed, with a token');
const nf = await fail(wt.remove({ alias: A1 }));
ok(nf && nf.body.code === 'confirm' && nf.body.preview.changes.length === ch.changes.length && existsSync(c1.worktree.dir), 'without force: refused, the list given');
const nt = await fail(wt.remove({ alias: A1, force: true }));
ok(nt && nt.body.code === 'stale', 'force without the token: stale');
writeFileSync(join(c1.worktree.dir, 'a.txt'), 'changed again, longer');
const sl = await fail(wt.remove({ alias: A1, force: true, token: ch.token }));
ok(sl && sl.body.code === 'stale' && sl.body.preview.token !== ch.token && existsSync(c1.worktree.dir), 'a file changed after the list: stale, with the new list, nothing removed');
// A chat started between the preview and the remove.
const ch2 = await pv(A1);
H.busy = (alias) => (alias === A1 ? [{ kind: 'chat', id: 'late', title: 'Late chat' }] : []);
const late = await fail(wt.remove({ alias: A1, force: true, token: ch2.token }));
ok(late && late.body.code === 'busy' && existsSync(c1.worktree.dir), 'a chat started between preview and remove: refused');
// While it is removed, nothing can start in it.
let seenDuring = 'unset';
H.busy = (alias) => { seenDuring = ps.getProject(alias); return []; };
H.left = { closed: ['p1', 'p2'], services: ['web'] };
const done = await wt.remove({ alias: A1, force: true, token: ch2.token });
ok(done.ok && !existsSync(c1.worktree.dir) && seenDuring === null, 'removed with the token; while removing, its alias answered nothing');
ok(done.closed === 2 && done.services.length === 1 && H.dropped === 1, 'parked panes and stopped services of it go with it');
ok(ps.getProject(A1) === null && G(alpha, 'branch', '--list', 'feat/one') !== '', 'its alias is gone; the branch stays unless asked');
H.busy = []; H.left = { closed: [], services: [] };

// A gone row: Clean up only (changed after the plan's review, 8).
const gp = await pv(by('goner').alias);
const gr = await fail(wt.remove({ alias: by('goner').alias, force: true, token: gp.token || 'x' }));
ok(gp.code === 'gone' && gp.can === false && gr && gr.status === 409 && gr.body.code === 'gone', 'a gone row: Remove refuses (gone), Clean up clears it');

// Ignored files such as .env, and not node_modules.
const ig = await wt.create({ project: 'alpha', branch: 'ign' });
writeFileSync(join(ig.worktree.dir, '.env'), 'SECRET=1');
mkdirSync(join(ig.worktree.dir, 'node_modules', 'x'), { recursive: true });
writeFileSync(join(ig.worktree.dir, 'node_modules', 'x', 'i.js'), 'abcd');
const ip = await pv(ig.worktree.alias);
ok(ip.ignored.includes('.env') && !ip.ignored.some((f) => f.startsWith('node_modules')) && ip.changes.length === 0, 'what git ignores is listed (.env), node_modules not among them');
ok(ip.skipped.length === 1 && ip.skipped[0].file === 'node_modules/' && ip.skipped[0].bytes === 4 && !ip.skipped[0].capped, 'node_modules is named apart, with its size');
const inf = await fail(wt.remove({ alias: ig.worktree.alias }));
ok(inf && inf.body.code === 'confirm' && existsSync(join(ig.worktree.dir, '.env')), 'an ignored .env alone still needs force');
ok((await wt.remove({ alias: ig.worktree.alias, force: true, token: ip.token })).ok && !existsSync(ig.worktree.dir), 'and goes with the token');

// node_modules and the like alone: listed, no force.
const sk = await wt.create({ project: 'alpha', branch: 'skip-only' });
mkdirSync(join(sk.worktree.dir, 'node_modules'), { recursive: true }); writeFileSync(join(sk.worktree.dir, 'node_modules', 'm.js'), 'x');
const skp = await pv(sk.worktree.alias);
ok(skp.skipped.length === 1 && (await wt.remove({ alias: sk.worktree.alias })).ok && !existsSync(sk.worktree.dir), 'only node_modules in it: named, and removed without force');

// An untracked folder, once, with its file count; a repository of its own in it, marked.
const uf = await wt.create({ project: 'alpha', branch: 'untracked-dirs' });
mkdirSync(join(uf.worktree.dir, 'notes', 'deep'), { recursive: true });
for (const f of ['a.md', 'b.md', join('deep', 'c.md')]) writeFileSync(join(uf.worktree.dir, 'notes', f), 'x');
const nested = join(uf.worktree.dir, 'sub'); mkdirSync(nested); G(nested, 'init', '-q'); writeFileSync(join(nested, 'n.txt'), 'n'); G(nested, 'add', '.'); G(nested, 'commit', '-qm', 'nested');
const ufp = await pv(uf.worktree.alias);
const nrow = ufp.changes.find((c) => c.file === 'notes/'); const srow = ufp.changes.find((c) => c.file === 'sub/');
ok(nrow && nrow.files === 3 && nrow.status === 'untracked' && !ufp.changes.some((c) => c.file.startsWith('notes/') && c.file !== 'notes/'), 'an untracked folder: one row, its file count');
ok(srow && srow.repo === true && srow.files > 1, 'a repository of its own inside: repo true');
writeFileSync(join(uf.worktree.dir, 'notes', 'deep', 'c.md'), 'changed inside');
ok((await fail(wt.remove({ alias: uf.worktree.alias, force: true, token: ufp.token })))?.body.code === 'stale', 'a file changed inside a folder listed once: stale');

// The token covers the branch's tip: a commit made after the list is stale.
const tp = await wt.create({ project: 'alpha', branch: 'tip-one' });
writeFileSync(join(tp.worktree.dir, 'keep.txt'), 'k');
const tpp = await pv(tp.worktree.alias);
G(tp.worktree.dir, 'commit', '-q', '--allow-empty', '-m', 'after the list');
ok((await fail(wt.remove({ alias: tp.worktree.alias, force: true, token: tpp.token })))?.body.code === 'stale', 'a commit on the branch after the list: stale');

// Commits only a detached worktree holds.
const det = join(T, 'elsewhere', 'detached'); G(alpha, 'worktree', 'add', '-q', '--detach', det);
G(det, 'commit', '-q', '--allow-empty', '-m', 'only here');
const dl = (await wt.list('alpha')).worktrees.find((w) => w.dir === det);
ok(dl.detached && dl.branch === null && dl.name === G(det, 'rev-parse', '--short', 'HEAD').slice(0, 7), 'a detached one is named by its short commit');
const dp = await pv(dl.alias);
ok(dp.loose.length === 1 && dp.loose[0].subject === 'only here' && dp.changes.length === 0, 'commits no branch, tag or remote holds are listed');
ok((await fail(wt.remove({ alias: dl.alias })))?.body.code === 'confirm', 'and need force');
ok((await wt.remove({ alias: dl.alias, force: true, token: dp.token })).ok, 'and go with the token');

// The branch: only when asked, an unmerged one only with "unmerged".
const mb = await wt.create({ project: 'alpha', branch: 'merged-one' });
const mp = await pv(mb.worktree.alias);
ok(mp.merged === true && mp.unmerged === 0 && mp.into === 'main', 'a branch with nothing new is merged');
const md = await wt.remove({ alias: mb.worktree.alias, deleteBranch: true });
ok(md.ok && md.branchDeleted === 'merged-one' && G(alpha, 'branch', '--list', 'merged-one') === '', 'deleteBranch: a merged branch goes');
const ub = await wt.create({ project: 'alpha', branch: 'unmerged-one' });
G(ub.worktree.dir, 'commit', '-q', '--allow-empty', '-m', 'new work');
const up = await pv(ub.worktree.alias);
ok(up.merged === false && up.unmerged === 1, 'unmerged: how many commits it holds');
const ur = await fail(wt.remove({ alias: ub.worktree.alias, deleteBranch: true }));
ok(ur && ur.body.code === 'unmerged' && existsSync(ub.worktree.dir), 'deleteBranch true on an unmerged branch: refused before anything is removed');
const uu = await wt.remove({ alias: ub.worktree.alias, deleteBranch: 'unmerged', token: up.token });
ok(uu.ok && uu.branchDeleted === 'unmerged-one', '"unmerged" with the token of what was shown deletes it (F45: never without)');
// Merged is "its tip is in the project's branch now" (merge-base --is-ancestor), whatever its upstream says.
const mm = await wt.create({ project: 'alpha', branch: 'merged-two' });
G(mm.worktree.dir, 'commit', '-q', '--allow-empty', '-m', 'work to merge');
G(mm.worktree.dir, 'push', '-q', '-u', 'origin', 'merged-two');
G(mm.worktree.dir, 'commit', '-q', '--allow-empty', '-m', 'not pushed');
ok((await pv(mm.worktree.alias)).merged === false, 'not in main yet: not merged');
G(alpha, 'merge', '-q', '--no-ff', '-m', 'merge it', 'merged-two');
const mmp = await pv(mm.worktree.alias);
ok(mmp.merged === true && mmp.unmerged === 0, 'merged into main (ahead of its own upstream): merged');
const mmr = await wt.remove({ alias: mm.worktree.alias, deleteBranch: true });
ok(mmr.ok && mmr.branchDeleted === 'merged-two', 'and deleteBranch true deletes it');
const own = await fail(wt.remove({ alias: c2.worktree.alias, from: c2.worktree.alias }));
ok(own && own.body.code === 'own', 'a chat cannot remove the one it runs in');

// Crundi's own files: kept out of git by the shared info/exclude, and not counted as lost.
const { ensureGitignore } = await import('../src/claude-terminals.js');
const cw = await wt.create({ project: 'alpha', branch: 'crundi-files' });
const gi = G(cw.worktree.dir, 'show', 'HEAD:.gitignore');
ensureGitignore(cw.worktree.dir);
ok(/\.mcp\.json/.test(readFileSync(join(alpha, '.git', 'info', 'exclude'), 'utf8')) && readFileSync(join(cw.worktree.dir, '.gitignore'), 'utf8') === readFileSync(join(alpha, '.gitignore'), 'utf8') && gi.length > 0, 'a linked worktree: Crundi\'s names go to the shared info/exclude, its .gitignore is not changed');
writeFileSync(join(cw.worktree.dir, '.mcp.json'), JSON.stringify({ mcpServers: { crundi: { command: 'node', args: ['/x/src/mcp-stdio.js'], env: {} } } }));
mkdirSync(join(cw.worktree.dir, '.claude'));
const hooksOnly = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "/x/src/claude-hook.js" idle' }] }] } };
writeFileSync(join(cw.worktree.dir, '.claude', 'settings.local.json'), JSON.stringify(hooksOnly));
const cp = await pv(cw.worktree.alias);
ok(cp.changes.length === 0 && cp.ignored.length === 0 && (await wt.list('alpha')).worktrees.find((w) => w.alias === cw.worktree.alias).changes === 0, 'Crundi\'s own .mcp.json and hooks are neither changes nor lost');
writeFileSync(join(cw.worktree.dir, '.claude', 'settings.local.json'), JSON.stringify({ ...hooksOnly, permissions: { allow: ['Bash(npm test)'] } }));
writeFileSync(join(cw.worktree.dir, '.mcp.json'), JSON.stringify({ mcpServers: { crundi: { args: ['/x/src/mcp-stdio.js'] }, mine: { command: 'x' } } }));
const cp2 = await pv(cw.worktree.alias);
ok(cp2.ignored.includes('.claude/') && cp2.ignored.includes('.mcp.json'), 'with anything of the person\'s in them, they are listed');

// ─── Gaps found in review (Director, step 2) ───
// 1. A create that fails takes back only its own record: the gone ones of others stay listed.
G(alpha, 'branch', 'clash');
const cf = await fail(wt.create({ project: 'alpha', branch: 'clash/inner' }));
ok(cf && cf.status === 400 && rec.listRecords(alpha).some((r) => r.branch === 'goner' && !r.exists), 'a create that fails forgets no one else\'s gone worktree');
// 3. The token is read last in Remove: a file changed after the list (here, as the last check before it runs) is stale.
const lt = await wt.create({ project: 'alpha', branch: 'late-change' });
writeFileSync(join(lt.worktree.dir, 'keep.txt'), 'k');
const ltp = await pv(lt.worktree.alias);
let calls = 0;
H.busy = () => { if (++calls === 2) writeFileSync(join(lt.worktree.dir, 'keep.txt'), 'changed while removing'); return []; };
const ltr = await fail(wt.remove({ alias: lt.worktree.alias, force: true, token: ltp.token }));
H.busy = [];
ok(ltr && ltr.body.code === 'stale' && existsSync(join(lt.worktree.dir, 'keep.txt')), 'Remove reads what the token covers after its last check: a file changed then is stale, not lost');
// 4. An ignored folder: one entry, counted and sized, its token covering the files inside.
writeFileSync(join(alpha, '.git', 'info', 'exclude'), readFileSync(join(alpha, '.git', 'info', 'exclude'), 'utf8') + 'data/\n');
mkdirSync(join(lt.worktree.dir, 'data', 'in'), { recursive: true });
for (const f of ['a.db', 'b.db', join('in', 'c.db')]) writeFileSync(join(lt.worktree.dir, 'data', f), 'xyz');
const dpv = await pv(lt.worktree.alias);
const dfo = dpv.ignoredFolders.find((x) => x.file === 'data/');
ok(dpv.ignored.includes('data/') && dfo && dfo.files === 3 && dfo.bytes === 9, 'an ignored folder: listed once, with its files and size', dpv.ignoredFolders);
writeFileSync(join(lt.worktree.dir, 'data', 'in', 'c.db'), 'other');
ok((await fail(wt.remove({ alias: lt.worktree.alias, force: true, token: dpv.token })))?.body.code === 'stale', 'a file changed inside an ignored folder: stale');
const dpv2 = await pv(lt.worktree.alias);
ok((await wt.remove({ alias: lt.worktree.alias, force: true, token: dpv2.token })).ok, 'and the fresh token removes it');
// 2. A gone detached worktree may alone hold commits: listed with loose, kept by Clean up unless force.
const dg = join(T, 'elsewhere', 'detached-gone'); G(alpha, 'worktree', 'add', '-q', '--detach', dg);
G(dg, 'commit', '-q', '--allow-empty', '-m', 'only in a gone one');
rmSync(dg, { recursive: true, force: true });
const dgRow = (await wt.list('alpha')).worktrees.find((w) => w.state === 'gone' && w.detached);
ok(dgRow && dgRow.loose === 1, 'a gone detached row says how many commits only it holds', dgRow);

// ─── Prune ───
const gonerAlias = (await wt.list('alpha')).worktrees.find((w) => w.branch === 'goner').alias;
H.dropLog = []; H.left = { closed: ['pg'], services: ['old-web'] };
const pr = await wt.prune({ project: 'alpha' });
ok(pr.ok && pr.cleared.includes('goner') && pr.kept.length === 1 && pr.kept[0].loose === 1 && pr.kept[0].alias === dgRow.alias, 'prune clears the gone ones, named, and keeps one whose commits it alone holds', pr);
// F1: what Remove drops goes with each record Clean up clears (its parked panes, its stopped services), not a kept one's.
ok(H.dropLog.includes(gonerAlias) && !H.dropLog.includes(dgRow.alias) && pr.closed === H.dropLog.length && pr.services.includes('old-web'), 'prune drops the leftovers of each record it clears, and says how many', { log: H.dropLog, pr });
H.dropLog = null; H.left = { closed: [], services: [] };
const prf = await wt.prune({ project: 'alpha', force: true });
ok(prf.cleared.length === 1 && prf.kept.length === 0 && !(await wt.list('alpha')).worktrees.some((w) => w.state === 'gone'), 'with force it goes too');
ok(wt.byPath(c2.worktree.dir)?.alias === c2.worktree.alias && wt.byPath(join(T, 'nowhere')) === null, 'byPath finds a worktree by its folder');

// ─── The server review (docs/build/next-4-review/server-review.md) ───
{
  const wtm = await import('../src/worktrees.js');
  // F2: two removes of one worktree at once: one removes it, the other is told it is under way (409), never a 500,
  // and the mark that keeps chats out stays until the first is done.
  const tw = await wt.create({ project: 'alpha', branch: 'twice' });
  const [ra, rb] = await Promise.allSettled([wt.remove({ alias: tw.worktree.alias }), wt.remove({ alias: tw.worktree.alias })]);
  const fa = ra.status === 'rejected' ? wtFailure(ra.reason) : null, fb = rb.status === 'rejected' ? wtFailure(rb.reason) : null;
  ok(ra.status === 'fulfilled' && ra.value.ok && fb && fb.status === 409 && fb.body.code === 'removing' && !existsSync(tw.worktree.dir), 'F2: two removes at once: one removes it, the other answers 409 removing', [ra.value, fa, fb]);
  const tw2 = await wt.create({ project: 'alpha', branch: 'twice-held' });
  let inBusy = null; let asked = false;
  H.busy = (alias) => { if (alias === tw2.worktree.alias && !asked) { asked = true; inBusy = wt.remove({ alias }).then(() => 'removed', (e) => wtFailure(e)); } return []; };
  const r2 = await wt.remove({ alias: tw2.worktree.alias });
  H.busy = [];
  const second = await inBusy;
  ok(r2.ok && second && second.status === 409 && second.body.code === 'removing', 'F2: a remove asked while one is under way is refused, and does not end the first one\'s mark', second);

  // F12: create answers the row as the list has it: project is null (the folder is no project of the list).
  const cr = await wt.create({ project: 'alpha', branch: 'same-shape' });
  const lr = (await wt.list('alpha')).worktrees.find((w) => w.alias === cr.worktree.alias);
  ok(cr.worktree.project === null && lr && lr.project === null && Object.keys(cr.worktree).sort().join() === Object.keys(lr).sort().join(), 'F12: create\'s row has the list\'s shape, project null', cr.worktree);
  await wt.remove({ alias: cr.worktree.alias, deleteBranch: true });

  // F16: a repository with no commit yet, said in those words; a branch a gone record holds, said with Clean up.
  const empty = join(P, 'empty-repo'); mkdirSync(empty); G(empty, 'init', '-q', '-b', 'main');
  const ne = await fail(wt.create({ project: 'empty-repo', branch: 'first' }));
  ok(ne && ne.status === 400 && ne.body.code === 'no-commit' && /This repository has no commit yet/.test(ne.body.error), 'F16: no commit yet, in those words', ne && ne.body);
  const held = join(T, 'elsewhere', 'held-gone'); G(alpha, 'worktree', 'add', '-q', '-b', 'held-gone', held);
  rmSync(held, { recursive: true, force: true });
  const hg = await fail(wt.create({ project: 'alpha', branch: 'held-gone' }));
  ok(hg && hg.body.code === 'checked-out-elsewhere' && hg.body.gone === true && /folder is gone/.test(hg.body.error) && /Clean up/.test(hg.body.error), 'F16: a branch a gone record holds: its folder is gone, and Clean up frees it', hg && hg.body);

  // F20: Crundi's own files untracked (its .gitignore lines could not be written: a link, read-only) are no change and
  // no loss; a .claude/ folder that also holds the person's own file is still listed.
  {
    const f20 = join(P, 'f20'); mkdirSync(f20); G(f20, 'init', '-q', '-b', 'main'); writeFileSync(join(f20, 'r.txt'), 'r\n'); G(f20, 'add', '.'); G(f20, 'commit', '-qm', 'one');
    const w20 = await wt.create({ project: 'f20', branch: 'ours' });
    const d20 = w20.worktree.dir;
    writeFileSync(join(d20, '.mcp.json'), JSON.stringify({ mcpServers: { crundi: { command: 'node', args: ['/opt/crundi/src/mcp-stdio.js'] } } }));
    mkdirSync(join(d20, '.claude'));
    writeFileSync(join(d20, '.claude', 'settings.local.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node /opt/crundi/src/claude-hook.js stop' }] }] } }));
    const st20 = G(d20, 'status', '--porcelain');
    const row20 = (await wt.list('f20')).worktrees.find((w) => w.alias === w20.worktree.alias);
    const pv20 = await pv(w20.worktree.alias);
    ok(/\?\? \.mcp\.json/.test(st20) && row20.changes === 0 && pv20.can && !pv20.changes.length && !pv20.ignored.length, 'F20: Crundi\'s own files, untracked: no change on the row, nothing listed as lost', { st20, changes: row20.changes, pv: pv20.changes });
    writeFileSync(join(d20, '.claude', 'notes.md'), 'mine');
    const pv21 = await pv(w20.worktree.alias);
    const row21 = (await wt.list('f20')).worktrees.find((w) => w.alias === w20.worktree.alias);
    ok(pv21.changes.some((c) => c.file === '.claude/' && c.files === 1) && row21.changes === 1 && (await fail(wt.remove({ alias: w20.worktree.alias })))?.body.code === 'confirm', 'F20: a .claude/ folder that also holds the person\'s own file is listed, and Remove asks first', pv21.changes);
    rmSync(join(d20, '.claude', 'notes.md'));
    const rr20 = await wt.remove({ alias: w20.worktree.alias }).catch((e) => wtFailure(e));
    ok(rr20.ok && !existsSync(d20), 'F20: with only Crundi\'s own files in it, Remove needs no force', rr20);
  }

  // F3: an initialised submodule: its own changes and the commits only it holds are listed, and Remove works.
  const subSrc = join(T, 'sub-src'); mkdirSync(subSrc); G(subSrc, 'init', '-q', '-b', 'main'); writeFileSync(join(subSrc, 's.txt'), 's\n'); G(subSrc, 'add', '.'); G(subSrc, 'commit', '-qm', 'sub one');
  const sup = join(P, 'super'); mkdirSync(sup); G(sup, 'init', '-q', '-b', 'main'); writeFileSync(join(sup, 'r.txt'), 'r\n'); G(sup, 'add', '.'); G(sup, 'commit', '-qm', 'one');
  G(sup, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', subSrc, 'lib'); G(sup, 'commit', '-qm', 'the submodule');
  const sw = await wt.create({ project: 'super', branch: 'with-sub' });
  G(sw.worktree.dir, '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  const sp0 = await pv(sw.worktree.alias);
  ok(sp0.can && !(sp0.changes || []).length && !(sp0.loose || []).length, 'F3: a clean initialised submodule loses nothing', sp0);
  const sr0 = await wt.remove({ alias: sw.worktree.alias }).catch((e) => wtFailure(e));
  ok(sr0.ok && !existsSync(sw.worktree.dir), 'F3: and Remove removes it (git asks --force for a submodule; it is given)', sr0);
  const sw2 = await wt.create({ project: 'super', branch: 'sub-work' });
  G(sw2.worktree.dir, '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init');
  const subIn = join(sw2.worktree.dir, 'lib');
  G(subIn, 'checkout', '-q', '-b', 'local-only'); writeFileSync(join(subIn, 'n.txt'), 'n\n'); G(subIn, 'add', '.'); G(subIn, 'commit', '-qm', 'only in the submodule');
  writeFileSync(join(subIn, 's.txt'), 'changed\n');
  const sp = await pv(sw2.worktree.alias);
  ok(sp.can && sp.changes.some((c) => c.file === 'lib/s.txt' && c.sub === 'lib') && sp.loose.some((c) => c.subject === 'only in the submodule' && c.sub === 'lib'), 'F3: the submodule\'s own changes and the commits only it holds are listed', sp);
  ok((await fail(wt.remove({ alias: sw2.worktree.alias })))?.body.code === 'confirm', 'F3: so Remove asks first');
  writeFileSync(join(subIn, 's.txt'), 'changed again\n');
  ok((await fail(wt.remove({ alias: sw2.worktree.alias, force: true, token: sp.token })))?.body.code === 'stale', 'F3: a submodule file changed since the list is stale');
  const sp2 = await pv(sw2.worktree.alias);
  const sr = await wt.remove({ alias: sw2.worktree.alias, force: true, token: sp2.token }).catch((e) => wtFailure(e));
  ok(sr.ok && !existsSync(sw2.worktree.dir), 'F3: with the fresh token it is removed, not a 500', sr);

  // F10: two runs of one factory read apart: the run's title (or its short id) after the factory's name.
  H.factory = { id: 'run_aaa111', name: 'Builder', title: 'Login page', running: true };
  const fdir = join(T, 'fw', 'alpha', 'run_aaa111', 'main'); G(alpha, 'worktree', 'add', '-q', '-b', 'factory/aaa', fdir);
  const fr = (await wt.list('alpha')).worktrees.find((w) => w.kind === 'factory' && w.dir === fdir);
  ok(fr && fr.owner.label === 'Builder · Login page', 'F10: a factory run\'s row: the factory, then the run\'s title', fr && fr.owner);
  H.factory = { id: 'run_aaa111', name: 'Builder', short: 'a1b2', running: true };
  const fr2 = (await wt.list('alpha')).worktrees.find((w) => w.dir === fdir);
  ok(fr2 && fr2.owner.label === 'Builder · a1b2', 'F10: or its short id when it has no title', fr2 && fr2.owner);
  H.factory = null;
  G(alpha, 'worktree', 'remove', '--force', fdir);

  // F15: an MCP answer never carries the token (a chat cannot then force what it was not shown).
  const nt = wtm.withoutToken({ ok: false, code: 'confirm', preview: { can: true, token: 'abc', changes: [] } });
  ok(!JSON.stringify(nt).includes('abc') && nt.preview.can === true && wtm.withoutToken({ ok: true, can: true, token: 'x' }).token === undefined, 'F15: withoutToken drops the token from an answer and its preview');

  // F7: a program of this process standing in a folder (a shell cd'd there) is found, on Linux, from /proc.
  {
    const { processesIn } = await import('../src/proc-cwd.js');
    const { spawn } = await import('node:child_process');
    const inDir = join(T, 'elsewhere', 'cd-here', 'deep'); mkdirSync(inDir, { recursive: true });
    const kid = spawn('sleep', ['30'], { cwd: inDir, stdio: 'ignore' });
    await new Promise((r) => setTimeout(r, 150));
    const found = processesIn(join(T, 'elsewhere', 'cd-here'));
    const none = processesIn(join(T, 'elsewhere', 'by-hand'));
    kid.kill();
    if (process.platform === 'linux') ok(found.some((p) => p.pid === kid.pid && p.comm === 'sleep') && !none.some((p) => p.pid === kid.pid), 'F7: a program under this process in a folder inside it is found, not elsewhere', found);
    else ok(found.length === 0, 'F7: off Linux nothing is read (by alias only)');
  }

  // F11: a short cache by alias, forgotten when told.
  let n = 0; let now = 1000;
  const c = wtm.aliasCache((a) => { n++; return { a }; }, { ttl: 2000, now: () => now });
  c.get('x@y'); c.get('X@Y'); now += 1500; c.get('x@y');
  const first = n; c.forget(); c.get('x@y'); const second2 = n; now += 2500; c.get('x@y');
  ok(first === 1 && second2 === 2 && n === 3, 'F11: the alias cache: one read for a while, again after forget or its time', { first, second2, n });
}

// ─── The live review (Director, step 3 of the Web builder: F45, F47, F50, F51, F53, F58) ───
{
  const { chmodSync } = await import('node:fs');
  // F45: an unmerged branch ticked, then a commit in it after the list: stale, never deleted unlisted.
  const um = await wt.create({ project: 'alpha', branch: 'f45/unmerged' });
  G(um.worktree.dir, 'commit', '-q', '--allow-empty', '-m', 'shown in the list');
  const ump = await pv(um.worktree.alias);
  ok(ump.can && ump.merged === false && ump.unmerged === 1 && !ump.changes.length, 'F45: an unmerged branch, nothing else to lose', ump);
  G(um.worktree.dir, 'commit', '-q', '--allow-empty', '-m', 'late commit after the list');
  const umr = await fail(wt.remove({ alias: um.worktree.alias, deleteBranch: 'unmerged', token: ump.token }));
  ok(umr && umr.status === 409 && umr.body.code === 'stale' && existsSync(um.worktree.dir) && G(alpha, 'log', '-1', '--format=%s', 'f45/unmerged') === 'late commit after the list',
    'F45: a commit after the list makes the unmerged delete stale: folder, branch and commit all stay', umr && umr.body);
  ok(umr && umr.body.preview && umr.body.preview.unmerged === 2, 'F45: and the new preview says 2 commits', umr && umr.body.preview);
  const umn = await fail(wt.remove({ alias: um.worktree.alias, deleteBranch: 'unmerged' }));
  ok(umn && umn.body.code === 'stale' && existsSync(um.worktree.dir), 'F45: an unmerged delete without the token is stale too');
  const ump2 = await pv(um.worktree.alias);
  const umok = await wt.remove({ alias: um.worktree.alias, deleteBranch: 'unmerged', token: ump2.token });
  ok(umok.ok && umok.branchDeleted === 'f45/unmerged' && G(alpha, 'branch', '--list', 'f45/unmerged') === '', 'F45: with the token of what was shown, folder and branch go', umok);
  // The merged branch needs no token, as before (nothing of it is lost).
  const mg = await wt.create({ project: 'alpha', branch: 'f45/merged' });
  const mgr = await wt.remove({ alias: mg.worktree.alias, deleteBranch: true });
  ok(mgr.ok && mgr.branchDeleted === 'f45/merged', 'F45: a merged branch still goes without a token', mgr);

  // F53: the busy reason is a sentence.
  const bz = await wt.create({ project: 'alpha', branch: 'f53/busy' });
  H.busy = [{ kind: 'chat', id: 'c1', title: 'Chat (new)' }, { kind: 'terminal', id: 't1', title: 'Shell' }];
  const bzp = await pv(bz.worktree.alias);
  H.busy = [];
  ok(bzp.can === false && /^The chat "Chat \(new\)", the terminal "Shell" run in it\. Close them first$/.test(bzp.reason), 'F53: the busy reason starts with a capital', bzp.reason);
  await wt.remove({ alias: bz.worktree.alias, deleteBranch: true });

  // F47: a submodule's ignored files, nested ones too, are listed, in the token, and asked about.
  const inSrc = join(T, 'f47-inner'); mkdirSync(inSrc); G(inSrc, 'init', '-q', '-b', 'main'); writeFileSync(join(inSrc, '.gitignore'), '.env\n'); writeFileSync(join(inSrc, 'i.txt'), 'i\n'); G(inSrc, 'add', '.'); G(inSrc, 'commit', '-qm', 'inner');
  const midSrc = join(T, 'f47-mid'); mkdirSync(midSrc); G(midSrc, 'init', '-q', '-b', 'main'); writeFileSync(join(midSrc, '.gitignore'), '.env\ncache/\nnode_modules/\n'); writeFileSync(join(midSrc, 'm.txt'), 'm\n'); G(midSrc, 'add', '.'); G(midSrc, 'commit', '-qm', 'mid');
  G(midSrc, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', inSrc, 'inner'); G(midSrc, 'commit', '-qm', 'inner in mid');
  const top = join(P, 'f47top'); mkdirSync(top); G(top, 'init', '-q', '-b', 'main'); writeFileSync(join(top, 't.txt'), 't\n'); G(top, 'add', '.'); G(top, 'commit', '-qm', 'top');
  G(top, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', midSrc, 'lib'); G(top, 'commit', '-qm', 'lib');
  const sw47 = await wt.create({ project: 'f47top', branch: 'f47' });
  G(sw47.worktree.dir, '-c', 'protocol.file.allow=always', 'submodule', 'update', '-q', '--init', '--recursive');
  writeFileSync(join(sw47.worktree.dir, 'lib', '.env'), 'SECRET=1\n');
  mkdirSync(join(sw47.worktree.dir, 'lib', 'cache')); writeFileSync(join(sw47.worktree.dir, 'lib', 'cache', 'c.db'), 'abc');
  mkdirSync(join(sw47.worktree.dir, 'lib', 'node_modules', 'x'), { recursive: true }); writeFileSync(join(sw47.worktree.dir, 'lib', 'node_modules', 'x', 'i.js'), '1');
  writeFileSync(join(sw47.worktree.dir, 'lib', 'inner', '.env'), 'INNER=1\n');
  const p47 = await pv(sw47.worktree.alias);
  const cf = (p47.ignoredFolders || []).find((x) => x.file === 'lib/cache/');
  ok(p47.can && p47.ignored.includes('lib/.env') && p47.ignored.includes('lib/inner/.env') && p47.ignored.includes('lib/cache/') && cf && cf.files === 1 && cf.bytes === 3,
    'F47: a submodule\'s ignored files and folders, a nested one\'s too, are listed (folders counted and sized)', p47);
  ok((p47.skipped || []).some((x) => x.file === 'lib/node_modules/') && !p47.ignored.includes('lib/node_modules/'), 'F47: its build folders are named with their size, as the worktree\'s own', p47.skipped);
  ok((await fail(wt.remove({ alias: sw47.worktree.alias })))?.body.code === 'confirm' && existsSync(join(sw47.worktree.dir, 'lib', '.env')), 'F47: so Remove asks first, and nothing goes');
  writeFileSync(join(sw47.worktree.dir, 'lib', 'inner', '.env'), 'INNER=2 changed\n');
  ok((await fail(wt.remove({ alias: sw47.worktree.alias, force: true, token: p47.token })))?.body.code === 'stale', 'F47: a nested submodule\'s ignored file changed since the list: stale');
  writeFileSync(join(sw47.worktree.dir, 'lib', 'cache', 'c.db'), 'abcd');
  const p47b = await pv(sw47.worktree.alias);
  ok(p47b.token !== p47.token, 'F47: a file in a submodule\'s ignored folder is in the token');
  const r47 = await wt.remove({ alias: sw47.worktree.alias, force: true, token: p47b.token }).catch((e) => wtFailure(e));
  ok(r47.ok && !existsSync(sw47.worktree.dir), 'F47: with the token of what was shown, it is removed', r47);

  // F58: Clean up with force for the aliases agreed to only: another gone one that holds commits is kept and said.
  const mk = (n) => { const d = join(T, 'elsewhere', n); G(alpha, 'worktree', 'add', '-q', '--detach', d); G(d, 'commit', '-q', '--allow-empty', '-m', `only in ${n}`); rmSync(d, { recursive: true, force: true }); return d; };
  mk('f58-shown');
  const shownRow = (await wt.list('alpha')).worktrees.find((w) => w.state === 'gone' && w.dir.endsWith('f58-shown'));
  mk('f58-later'); // gone after the list was read: never shown
  const p58 = await wt.prune({ project: 'alpha', force: [shownRow.alias] });
  const left58 = rec.listRecords(alpha).filter((r) => !r.exists).map((r) => r.dir);
  ok(p58.ok && p58.kept.length === 1 && p58.kept[0].loose === 1 && p58.kept[0].alias !== shownRow.alias && /f58-later/.test(left58.join()) && !/f58-shown/.test(left58.join()),
    'F58: force with the aliases agreed to clears those only; one gone since, holding commits, is kept and named', { p58, left58 });
  ok(typeof p58.closed === 'number' && Array.isArray(p58.services), 'F58: the answer says the closed panes and services too', p58);
  const p58b = await wt.prune({ project: 'alpha', force: true });
  ok(p58b.cleared.length === 1 && p58b.kept.length === 0, 'F58: force: true still clears every one, as before', p58b);

  // F50, F51: one worktree read again; the others keep their changes; ahead and behind fresh for all from one call.
  const ra = await wt.create({ project: 'alpha', branch: 'f51/a' });
  const rb = await wt.create({ project: 'alpha', branch: 'f51/b' });
  await wt.list('alpha');
  writeFileSync(join(ra.worktree.dir, 'new-a.txt'), 'a');
  writeFileSync(join(rb.worktree.dir, 'new-b.txt'), 'b');
  G(rb.worktree.dir, 'commit', '-q', '--allow-empty', '-m', 'b ahead');
  const one = await wt.list('alpha', { worktree: ra.worktree.alias });
  const oa = one.worktrees.find((w) => w.alias === ra.worktree.alias), ob = one.worktrees.find((w) => w.alias === rb.worktree.alias);
  ok(oa.changes === 1 && ob.changes === 0 && ob.ahead === 1 && ob.against === 'main', 'F51: worktree= reads that one\'s changes; the others keep theirs, their ahead fresh', { oa, ob });
  const all = await wt.list('alpha');
  ok(all.worktrees.find((w) => w.alias === rb.worktree.alias).changes === 1, 'F51: a read without it reads every one');
  // An event names the worktree it is about.
  H.events.length = 0;
  wt.changed('alpha', ra.worktree.alias);
  ok(H.events.some(([e, d]) => e === 'worktrees' && d.worktree === ra.worktree.alias), 'F50: the worktrees event names the worktree', H.events);
  // F60 d: it carries the count, so a page that never read the list needs nothing more.
  const evd = H.events.find(([e]) => e === 'worktrees');
  ok(evd && typeof evd[1].count === 'number' && evd[1].count >= 2, 'F60 d: the worktrees event carries how many it has now', evd);
  // F62: a message names a worktree by its project and branch, never its @ alias.
  const fw = ps.folderWords(ra.worktree.alias);
  ok(/ · f51\/a$/.test(fw) && !fw.includes('@') && ps.folderWords('alpha') === 'alpha', 'F62: folderWords: "<Project> · <branch>" for a worktree, a project as before', fw);
  // F64: each busy thing once, however it was found.
  H.busy = [{ kind: 'chat', id: 'c9', title: 'Chat (new)' }, { kind: 'chat', id: 'c9', title: 'Chat (new)' }, { kind: 'terminal', id: 'c9', title: 'Chat (new)' }];
  const dup = await pv(ra.worktree.alias);
  H.busy = [];
  ok(dup.can === false && dup.busy.length === 1 && dup.reason.split('Chat (new)').length === 2, 'F64: a chat found twice is listed once', dup);
  // F63: the statuses come from one git per batch; one that git cannot read sends that batch back to one git each,
  // so the broken one says so and the others are right.
  const rc = await wt.create({ project: 'alpha', branch: 'f63/broken' });
  const dotGit = join(rc.worktree.dir, '.git'); const keepGit = readFileSync(dotGit, 'utf8');
  rmSync(dotGit, { force: true }); // hidden by Git for Windows: not written over (F18)
  writeFileSync(dotGit, 'gitdir: ' + join(T, 'no-such-gitdir') + '\n');
  const br63 = await wt.list('alpha');
  rmSync(dotGit, { force: true }); // hidden by Git for Windows: not written over (F18)
  writeFileSync(dotGit, keepGit);
  const r63 = (a) => br63.worktrees.find((w) => w.alias === a);
  ok(r63(rc.worktree.alias).error && r63(ra.worktree.alias).changes === 1 && !r63(ra.worktree.alias).error && r63(rb.worktree.alias).changes === 1 && r63(rb.worktree.alias).ahead === 1,
    'F63: one worktree git cannot read: it says so, the others are read right all the same', br63.worktrees.map((w) => [w.branch, w.changes, w.ahead, w.error && w.error.slice(0, 40)]));
  // F94 and F93, with a git on PATH that writes down every call: its folder and its arguments.
  if (process.platform !== 'win32') {
    const { realpathSync } = await import('node:fs');
    const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
    const LD = join(T, 'loggit'); mkdirSync(LD, { recursive: true });
    const LOG = join(LD, 'log');
    writeFileSync(join(LD, 'git'), `#!/bin/sh\nprintf '%s\\037' "$(pwd -P)" "$@" >> "${LOG}"; printf '\\n' >> "${LOG}"\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
    const PATH0 = process.env.PATH;
    process.env.PATH = `${LD}:${PATH0}`;
    // Per folder: how many times its status was asked alone, and how many times in a batch (for-each-repo).
    const asked = () => {
      const alone = new Map(); const inBatch = new Map(); let batches = 0;
      const add = (m, d) => m.set(d, (m.get(d) || 0) + 1);
      for (const l of (existsSync(LOG) ? readFileSync(LOG, 'utf8') : '').split('\n')) {
        if (!l) continue;
        const a = l.split('\x1f'); if (a[a.length - 1] === '') a.pop();
        const fe = a.indexOf('for-each-repo');
        if (fe >= 0) {
          batches++;
          const k = (a.find((x) => x.startsWith('--config=')) || '').slice(9);
          for (let i = 1; i < fe; i++) if (a[i] === '-c' && a[i + 1] && a[i + 1].startsWith(k + '=')) add(inBatch, realpathSync(a[i + 1].slice(k.length + 1)));
        } else if (a.includes('status')) add(alone, a[0]);
      }
      return { alone, inBatch, batches, times: (d) => (alone.get(d) || 0) + (inBatch.get(d) || 0) };
    };
    const rcDir = realpathSync(rc.worktree.dir);
    // F94: the read after one found it broken reads that one alone; no other status of its batch is asked twice.
    rmSync(dotGit, { force: true }); // hidden by Git for Windows: not written over (F18)
    writeFileSync(dotGit, 'gitdir: ' + join(T, 'no-such-gitdir') + '\n');
    wt.changed('alpha'); await wt.list('alpha');
    writeFileSync(LOG, '');
    wt.changed('alpha');
    const l94 = await wt.list('alpha');
    const s94 = asked();
    const okDirs = l94.worktrees.filter((w) => w.state === 'ok' && w.alias !== rc.worktree.alias).map((w) => realpathSync(w.dir));
    const twice = okDirs.filter((d) => s94.times(d) !== 1);
    const r94 = (a) => l94.worktrees.find((w) => w.alias === a);
    ok(r94(rc.worktree.alias).error && s94.alone.get(rcDir) === 1 && !s94.inBatch.get(rcDir) && s94.batches >= 1 && okDirs.length >= 3 && !twice.length
      && r94(ra.worktree.alias).changes === 1 && r94(rb.worktree.alias).ahead === 1,
    'F94: a worktree the last read found broken is read alone; every other status is asked once, in a batch', { twice, batches: s94.batches, alone: [...s94.alone], n: okDirs.length });
    // Mended, it is read alone once more (that is how it is found to work), then it is back in the batch.
    rmSync(dotGit, { force: true }); // hidden by Git for Windows: not written over (F18)
    writeFileSync(dotGit, keepGit);
    wt.changed('alpha');
    const mended = await wt.list('alpha');
    writeFileSync(LOG, '');
    wt.changed('alpha');
    const l94b = await wt.list('alpha');
    const s94b = asked();
    ok(!mended.worktrees.find((w) => w.alias === rc.worktree.alias).error && !l94b.worktrees.find((w) => w.alias === rc.worktree.alias).error
      && s94b.inBatch.get(rcDir) === 1 && !s94b.alone.get(rcDir),
    'F94: a worktree that works again comes back into the batch', { alone: [...s94b.alone], inBatch: [...s94b.inBatch] });
    // F93: a crundi.wtstatus the repository's own config names is no folder the server reads the status of. The
    // planted folder's fsmonitor leaves a mark when a git status runs there.
    const planted = join(T, 'planted'); mkdirSync(planted, { recursive: true });
    G(planted, 'init', '-q');
    const mark = join(T, 'planted-ran'); const fsm = join(T, 'planted-fsmonitor.sh');
    writeFileSync(fsm, `#!/bin/sh\ntouch "${mark}"\nexit 1\n`, { mode: 0o755 });
    G(planted, 'config', 'core.fsmonitor', fsm);
    G(planted, 'status', '--porcelain');
    const markWorks = existsSync(mark); rmSync(mark, { force: true });
    G(alpha, 'config', '--add', 'crundi.wtstatus', planted);
    wt.changed('alpha');
    const l93 = await wt.list('alpha');
    G(alpha, 'config', '--unset-all', 'crundi.wtstatus');
    ok(markWorks && !existsSync(mark) && l93.worktrees.every((w) => w.state !== 'ok' || !w.error || w.branch === 'broken') && l93.worktrees.find((w) => w.alias === ra.worktree.alias).changes === 1,
      'F93: a key planted in the repository\'s own config names no folder the server runs git status in', { markWorks, ran: existsSync(mark), rows: l93.worktrees.map((w) => [w.branch, w.state, w.changes, w.error && w.error.slice(0, 60)]) });
    process.env.PATH = PATH0;
    wt.changed('alpha');
  }
  await wt.remove({ alias: rc.worktree.alias, deleteBranch: true });
  // A git without ahead-behind (older than 2.41): the per-worktree way gives the same answer.
  await wt.remove({ alias: ra.worktree.alias, force: true, token: (await pv(ra.worktree.alias)).token, deleteBranch: true });
  await wt.remove({ alias: rb.worktree.alias, force: true, token: (await pv(rb.worktree.alias)).token, deleteBranch: 'unmerged' });
}

// ─── Director, step 3 ───
{
  const { chmodSync, unlinkSync } = await import('node:fs');
  // 2. A failed create takes back only the record whose folder is its own, and a branch only while it is still at
  // the commit this call started it from. Another worktree added by plain git in the same repository meanwhile
  // (a factory run, a collaborator, a worker PC, a person: none holds our lock) keeps its files and its branch.
  const theirs = join(T, 'elsewhere', 'race-theirs');
  const hookFile = join(alpha, '.git', 'hooks', 'post-checkout');
  mkdirSync(join(alpha, '.git', 'hooks'), { recursive: true });
  const q = (x) => `'${x.split('\\').join('/')}'`;
  writeFileSync(hookFile, [
    '#!/bin/sh',
    'b=$(git rev-parse --abbrev-ref HEAD)',
    'case "$b" in',
    `  race/mine) (unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX; cd ${q(alpha)} && git worktree add -q -b race/theirs ${q(theirs)} && echo theirs > ${q(theirs)}/their.txt); echo 'the checkout hook refused this one' >&2; exit 1 ;;`,
    "  race/moved) git commit -q --allow-empty -m 'made in the hook'; exit 1 ;;",
    'esac',
    'exit 0', '',
  ].join('\n'));
  chmodSync(hookFile, 0o755);
  const rf = await fail(wt.create({ project: 'alpha', branch: 'race/mine' }));
  const afterRace = rec.listRecords(alpha);
  ok(rf && rf.status === 400 && afterRace.some((r) => r.branch === 'race/theirs' && r.exists) && existsSync(join(theirs, 'their.txt')) && G(alpha, 'branch', '--list', 'race/theirs') !== '',
    'step 3: a worktree another added while a create failed keeps its record, its files and its branch', afterRace.map((r) => r.branch));
  ok(!afterRace.some((r) => r.branch === 'race/mine') && !existsSync(join(T, 'pw', 'alpha', 'race-mine')) && G(alpha, 'branch', '--list', 'race/mine') === '',
    'step 3: and the failed create\'s own record, folder and branch are gone');
  // F8: the failure says git's reason, not a generic line.
  ok(rf && /hook|refused/i.test(`${rf.body.error} ${rf.body.detail || ''}`), 'step 3 (F8): the failure carries git\'s own reason', rf && rf.body);
  const mv = await fail(wt.create({ project: 'alpha', branch: 'race/moved' }));
  const movedTip = G(alpha, 'branch', '--list', 'race/moved');
  ok(mv && mv.status === 400 && movedTip !== '' && G(alpha, 'log', '-1', '--format=%s', 'race/moved') === 'made in the hook',
    'step 3: a branch whose tip moved off the start is not this call\'s to delete: it stays');
  unlinkSync(hookFile);
  G(alpha, 'worktree', 'remove', '--force', theirs); G(alpha, 'branch', '-D', 'race/theirs', 'race/moved');

  // 3. Clean up fails safe: when git cannot count a gone detached record's commits, the record is kept, loose null.
  const ug = join(T, 'elsewhere', 'unknown-gone'); G(alpha, 'worktree', 'add', '-q', '--detach', ug);
  G(ug, 'commit', '-q', '--allow-empty', '-m', 'only here, unreadable');
  const uh = G(ug, 'rev-parse', 'HEAD');
  rmSync(ug, { recursive: true, force: true });
  const obj = join(alpha, '.git', 'objects', uh.slice(0, 2), uh.slice(2));
  try { chmodSync(obj, 0o644); } catch { /* fine */ }
  unlinkSync(obj); writeFileSync(obj, 'not an object');
  const ugRow = (await wt.list('alpha')).worktrees.find((w) => w.state === 'gone' && w.head === uh);
  ok(ugRow && ugRow.loose === null, 'step 3: a gone detached row whose commits git cannot count says loose null, not 0', ugRow);
  const up = await wt.prune({ project: 'alpha' });
  ok(up.ok && up.kept.some((k) => k.alias === ugRow.alias && k.loose === null) && rec.listRecords(alpha).some((r) => r.head === uh),
    'step 3: Clean up keeps it (unknown is kept), with loose null in kept', up);
  // A commit that no longer exists has nothing left to lose: 0, and Clean up clears it.
  unlinkSync(obj);
  const goneRow = (await wt.list('alpha')).worktrees.find((w) => w.head === uh);
  const up2 = await wt.prune({ project: 'alpha' });
  ok(goneRow && goneRow.loose === 0 && up2.cleared.length === 1 && !rec.listRecords(alpha).some((r) => r.head === uh), 'step 3: a commit git no longer has counts 0, and Clean up clears it', { goneRow, up2 });
}

// awayFor (webapp.js, panes): being at the project counts for its worktree's chat, never the other way round.
{
  const wa = (await wt.list('alpha')).worktrees.find((w) => w.state === 'ok').alias;
  const seen = new Map([['alpha', 5000]]);
  ok(ps.seenAtProject(seen, wa) === 5000 && ps.seenAtProject(seen, wa.toUpperCase()) === 5000 && ps.seenAtProject(new Map([[wa, 7000], ['alpha', 5000]]), wa) === 7000,
    'awayFor: presence at the project counts for its worktree\'s chat (the later of the two)');
  ok(ps.seenAtProject(new Map([[wa, 7000]]), 'alpha') === 0 && ps.seenAtProject(seen, 'beta') === 0 && ps.seenAtProject(seen, 'nope@x-000000') === 0,
    'awayFor: presence in a worktree does not count for its project, nor one project for another');
  ok(/awayFor: \(ms, project\) => Date\.now\(\) - Math\.max\(seenAtProject\(projectSeenAt, project\)/.test(readFileSync(join(import.meta.dirname, '..', 'src', 'webapp.js'), 'utf8')),
    'awayFor: the panes\' awayFor reads it');
}

// ─── The factory's own prune (factory-cleanup.js): only records whose folder was in its root ───
const fGone = join(T, 'fw', 'alpha', 'run_zzz', 'main'); G(alpha, 'worktree', 'add', '-q', '-b', 'factory/zzz', fGone);
const hGone = join(T, 'elsewhere', 'unplugged'); G(alpha, 'worktree', 'add', '-q', '-b', 'on-a-drive', hGone);
rmSync(fGone, { recursive: true, force: true }); rmSync(hGone, { recursive: true, force: true });
const cleanup = await import('../src/factory-cleanup.js');
await cleanup.prune([{ repo: alpha }]);
const after = rec.listRecords(alpha);
ok(!after.some((r) => r.branch === 'factory/zzz') && after.some((r) => r.branch === 'on-a-drive' && !r.exists), 'the factory\'s prune forgets its own gone worktree, never another\'s');

sb.done();
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
