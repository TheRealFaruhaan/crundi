#!/usr/bin/env node
/**
 * test-git-stash-parts.mjs — src/git/stash-parts.js (card 60a28b402c67eb2b): stash the staged part, or the
 * unstaged part (with untracked files), all of it or one file, and nothing else.
 *
 * Each part on a repository holding every kind of change (only staged, only unstaged, both far apart, new,
 * deleted, renamed, binary, exec bit, a link, CRLF, names with a space, a quote, non-ASCII and a leading dash,
 * an intent-to-add file, an ignored file, a submodule): the other side byte for byte as it was, the stash
 * holding that part only, git's own stash pop bringing everything back exactly. Then each file alone, both
 * on the same lines (overlap, nothing touched), a file changed between the read and the write (stale,
 * nothing touched), a merge with conflicts (refused), and an older git (2.25, faked: no --staged, no
 * --pathspec-from-file).
 *
 * Run: node scripts/test-git-stash-parts.mjs
 */
import { readFileSync, writeFileSync, readdirSync, lstatSync, readlinkSync, chmodSync, symlinkSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sandbox, runner } from './git-fixture.mjs';

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const WIN = process.platform === 'win32';

// ─── The older git, run as a child of this script (git's version is read once per process) ───
if (process.env.STASH_PARTS_OLD_GIT) {
  const { stashPart } = await import('../src/git/stash-parts.js');
  const dir = process.env.STASH_PARTS_OLD_GIT;
  const r = await stashPart({ dir, what: process.env.STASH_PARTS_WHAT || 'staged' }).then((x) => ({ ok: true, x }), (e) => ({ ok: false, code: e.code, message: e.message, detail: e.detail }));
  process.stdout.write(JSON.stringify(r));
  process.exit(0);
}

const sb = sandbox('stash-parts');
process.on('exit', () => sb.done());
for (const [s, c] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(s, () => process.exit(c));
const { ok, throws, end } = runner('stash parts');
const { stashPart } = await import('../src/git/stash-parts.js');
const { stashList, stashShow, stashApply, stashPop, stashBranch, stashFootprint } = await import('../src/git/stash.js');
const W = await import('../src/git/words.js');

const L = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n') + '\n';
const edit = (s, n, to = `LINE ${n}`) => s.replace(`line ${n}\n`, `${to}\n`);
const BIN1 = Buffer.from([0, 1, 2, 3, 255, 0, 10, 20]);
const BIN2 = Buffer.from([0, 9, 9, 9, 255, 0, 10, 21]);

let k = 0;
/** A repository with every kind of change. → { dir, sh } */
function build({ overlap = false } = {}) {
  const dir = sb.repo(`r${k++}`);
  const sh = (...a) => sb.sh(dir, ...a);
  const w = (p, c) => sb.write(dir, p, c);
  w('.gitignore', 'build.log\n');
  for (const f of ['staged-only.txt', 'unstaged-only.txt', 'both-far.txt', 'del-staged.txt', 'del-unstaged.txt', 'ünï.txt', '-dash.txt', 'both-same.txt']) w(f, L);
  w('ren-a.txt', L.replace(/line/g, 'row'));
  w('bin-staged.bin', BIN1); w('bin-unstaged.bin', BIN1);
  w('crlf.txt', 'one\r\ntwo\r\nthree\r\n');
  w('exec-staged.sh', '#!/bin/sh\necho s\n'); w('exec-unstaged.sh', '#!/bin/sh\necho u\n');
  if (!WIN) { symlinkSync('staged-only.txt', join(dir, 'link-staged')); symlinkSync('unstaged-only.txt', join(dir, 'link-unstaged')); }
  // A submodule, left alone: its pointer changed and its files dirty, never stashed nor touched.
  const subSrc = sb.repo(`sub-src-${k}`);
  sb.write(subSrc, 's.txt', 's\n'); sb.commit(subSrc, 'sub one');
  sb.sh(dir, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', subSrc, 'sub');
  sb.commit(dir, 'one');
  const sub = join(dir, 'sub');
  sb.write(sub, 's.txt', 's two\n'); sb.commit(sub, 'sub two'); sb.write(sub, 's.txt', 's dirty\n');
  // Staged.
  w('staged-only.txt', edit(L, 1)); sh('add', 'staged-only.txt');
  w('both-far.txt', edit(L, 1)); sh('add', 'both-far.txt');
  w('new staged.txt', 'new\n'); sh('add', 'new staged.txt');
  sh('rm', '-q', 'del-staged.txt');
  sh('mv', 'ren-a.txt', 'ren-b.txt');
  w('bin-staged.bin', BIN2); sh('add', 'bin-staged.bin');
  sh('update-index', '--chmod=+x', 'exec-staged.sh'); if (!WIN) chmodSync(join(dir, 'exec-staged.sh'), 0o755);
  w('ünï.txt', edit(L, 3)); sh('add', 'ünï.txt');
  if (!WIN) { rmSync(join(dir, 'link-staged')); symlinkSync('both-far.txt', join(dir, 'link-staged')); sh('add', 'link-staged'); }
  if (overlap) { w('both-same.txt', edit(L, 7, 'STAGED 7')); sh('add', 'both-same.txt'); }
  // Unstaged.
  w('unstaged-only.txt', edit(L, 5));
  w('both-far.txt', edit(edit(L, 1), 28));
  w("untracked 'quote'.txt", 'u\n');
  w('deep/er/new.txt', 'deep\n');
  rmSync(join(dir, 'del-unstaged.txt'));
  w('bin-unstaged.bin', BIN2);
  if (!WIN) chmodSync(join(dir, 'exec-unstaged.sh'), 0o755);
  w('-dash.txt', edit(L, 9));
  w('crlf.txt', 'one\r\nTWO\r\nthree\r\n');
  if (!WIN) { rmSync(join(dir, 'link-unstaged')); symlinkSync('both-far.txt', join(dir, 'link-unstaged')); }
  w('ita.txt', 'intent\n'); sh('add', '-N', 'ita.txt');
  w('build.log', 'ignored, never touched\n');
  if (overlap) w('both-same.txt', edit(L, 7, 'FOLDER 7'));
  return { dir, sh };
}

/** Every file of the folder (not .git, not inside the submodule): kind, exec bit, bytes or link. And the index. */
function snap(dir) {
  const files = {};
  const walk = (d) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n); const rel = relative(dir, p).split('\\').join('/');
      if (rel === '.git' || rel === 'sub') continue;
      const st = lstatSync(p);
      if (st.isDirectory()) walk(p);
      else files[rel] = st.isSymbolicLink() ? 'link:' + readlinkSync(p) : (WIN ? '' : (st.mode & 0o111 ? 'x:' : '-:')) + readFileSync(p).toString('base64');
    }
  };
  walk(dir);
  const index = sb.sh(dir, '-c', 'core.quotepath=false', 'ls-files', '-s').split('\n').filter(Boolean).sort();
  const ita = sb.sh(dir, 'diff-files', '--name-only', '--diff-filter=A').split('\n').filter(Boolean);
  const sub = { head: sb.sh(join(dir, 'sub'), 'rev-parse', 'HEAD').trim(), s: readFileSync(join(dir, 'sub', 's.txt'), 'utf8') };
  return { files, index, ita, sub };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const diffKeys = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((x) => a[x] !== b[x]).sort();
/** git diff --raw as [":m1 m2 s1 s2 X path"], sorted; paths as they are (-z). */
const raw = (dir, ...a) => {
  const z = sb.sh(dir, '-c', 'core.quotepath=false', 'diff', '--raw', '-z', '--no-renames', '--no-abbrev', ...a).split('\0');
  const out = [];
  for (let i = 0; i + 1 < z.length; i += 2) if (z[i]) out.push(`${z[i]} ${z[i + 1]}`);
  return out.sort();
};
const rawPath = (l) => l.split(' ').slice(5).join(' ');
const stashHashes = (dir) => sb.sh(dir, 'stash', 'list', '--format=%H').split('\n').filter(Boolean);
const popByHash = (dir, h, index) => {
  const at = stashHashes(dir).indexOf(h);
  return sb.try(dir, 'stash', 'pop', ...(index ? ['--index'] : []), `stash@{${at}}`);
};

// The paths of each part, as the list shows them.
const STAGED = ['staged-only.txt', 'both-far.txt', 'new staged.txt', 'del-staged.txt', 'ren-a.txt', 'ren-b.txt', 'bin-staged.bin', 'exec-staged.sh', 'ünï.txt', ...(WIN ? [] : ['link-staged'])];
const UNSTAGED = ['unstaged-only.txt', 'both-far.txt', "untracked 'quote'.txt", 'deep/er/new.txt', 'del-unstaged.txt', 'bin-unstaged.bin', '-dash.txt', 'crlf.txt', 'ita.txt', ...(WIN ? [] : ['exec-unstaged.sh', 'link-unstaged'])];

// ─── The staged part, all of it ───
{
  const { dir, sh } = build();
  const s0 = snap(dir);
  const cached0 = raw(dir, '--cached', 'HEAD').filter((l) => !/ ita\.txt$/.test(l));
  const r = await stashPart({ dir, what: 'staged' });
  const s1 = snap(dir);
  ok(r.what === 'staged' && r.files === STAGED.length - 1 && same([...r.paths].sort(), [...STAGED].sort()), 'staged: the staged files, a rename one row', r);
  ok(sh('write-tree').trim() === sh('rev-parse', 'HEAD^{tree}').trim() && same(s1.ita, ['ita.txt']), 'staged: the index is HEAD again, the intent-to-add entry kept');
  const untouched = Object.keys(s0.files).filter((f) => !STAGED.includes(f));
  ok(untouched.every((f) => s0.files[f] === s1.files[f]), 'staged: every file not staged is byte for byte as it was (unstaged, untracked, ignored, CRLF, links, exec bit)', untouched.filter((f) => s0.files[f] !== s1.files[f]));
  ok(readFileSync(join(dir, 'both-far.txt'), 'utf8') === edit(L, 28) && sh('diff', '--', 'both-far.txt').includes('+LINE 28') && !sh('diff', '--', 'both-far.txt').includes('LINE 1'), 'staged: a file with both keeps its unstaged change only');
  ok(readFileSync(join(dir, 'staged-only.txt'), 'utf8') === L && !existsSync(join(dir, 'new staged.txt')) && readFileSync(join(dir, 'del-staged.txt'), 'utf8') === L && existsSync(join(dir, 'ren-a.txt')) && !existsSync(join(dir, 'ren-b.txt'))
    && readFileSync(join(dir, 'bin-staged.bin')).equals(BIN1) && (WIN || !(lstatSync(join(dir, 'exec-staged.sh')).mode & 0o111)) && (WIN || readlinkSync(join(dir, 'link-staged')) === 'staged-only.txt'),
  'staged: the staged files back as HEAD has them (new gone, deleted back, rename undone, binary, exec bit, link)');
  ok(same(raw(dir, 'HEAD', 'stash@{0}'), cached0) && sh('rev-parse', 'stash@{0}^1').trim() === sh('rev-parse', 'HEAD').trim() && sb.try(dir, 'rev-parse', '-q', '--verify', 'stash@{0}^3').code !== 0,
    'staged: the stash holds the staged changes exactly, first parent HEAD, no untracked part');
  ok(same(raw(dir, 'HEAD', 'stash@{0}^2'), cached0), 'staged: its index commit holds them too (apply --index stages them again)');
  ok(same(s1.sub, s0.sub) && sh('diff', '--', 'sub').includes('Subproject commit'), 'staged: the submodule left alone (its commit and its files)');
  const list = await stashList(dir);
  ok(list[0].message === 'Staged changes' && list[0].branch === 'main' && sh('stash', 'list').startsWith('stash@{0}: On main: Staged changes'), 'staged: an ordinary stash, named "Staged changes", on main (git stash list too)', list[0]);
  const show = await stashShow({ dir, hash: list[0].hash });
  ok(show.files.length === STAGED.length - 1 && !show.untracked.length, 'staged: stashShow lists its files', show.files.map((f) => f.file));
  // The rest stashed too, then git's own pops bring it all back exactly.
  const r2 = await stashPart({ dir, what: 'unstaged' });
  ok(sh('status', '--porcelain', '--ignore-submodules=all').trim() === '', 'then unstaged: nothing left but the ignored file', sh('status', '--porcelain'));
  const p1 = popByHash(dir, r.hash, true); const p2 = popByHash(dir, r2.hash, false);
  const s2 = snap(dir);
  ok(p1.code === 0 && p2.code === 0 && same(s2.files, s0.files) && same(s2.index.filter((l) => !/\tita\.txt$/.test(l)), s0.index.filter((l) => !/\tita\.txt$/.test(l))),
    'staged, unstaged, then git stash pop --index and pop: folder and index exactly as they were', { p1: p1.err, p2: p2.err, files: diffKeys(s0.files, s2.files) });
}

// ─── The unstaged part, all of it ───
{
  const { dir, sh } = build();
  const s0 = snap(dir);
  const r = await stashPart({ dir, what: 'unstaged' });
  const s1 = snap(dir);
  ok(same([...r.paths].sort(), [...UNSTAGED].sort()), 'unstaged: the changed, untracked and intent-to-add files', r.paths);
  ok(same(s1.index, s0.index.filter((l) => !/\tita\.txt$/.test(l))), 'unstaged: the index exactly as it was (the intent-to-add entry stashed with its file)');
  ok(sh('diff', '--name-only').split('\n').filter(Boolean).every((f) => f === 'sub') && !sh('ls-files', '--others', '--exclude-standard').trim(), 'unstaged: the folder equal to the index, no untracked file left');
  ok(s1.files['build.log'] === s0.files['build.log'] && same(s1.sub, s0.sub), 'unstaged: the ignored file and the submodule untouched');
  ok(STAGED.filter((f) => f !== 'both-far.txt').every((f) => s0.files[f] === s1.files[f]), 'unstaged: the staged-only files byte for byte as they were');
  ok(readFileSync(join(dir, 'both-far.txt'), 'utf8') === edit(L, 1), 'unstaged: a file with both keeps its staged change, in the folder too');
  ok(sh('show', 'stash@{0}:both-far.txt') === edit(L, 28) && sh('rev-parse', 'stash@{0}^2^{tree}').trim() === sh('rev-parse', 'HEAD^{tree}').trim(),
    'unstaged: the stash holds the unstaged change only, laid on HEAD; its index commit is HEAD (nothing staged in it)');
  const u = sh('ls-tree', '-r', '--name-only', 'stash@{0}^3').split('\n').filter(Boolean).sort();
  ok(same(u, ['deep/er/new.txt', 'ita.txt', "untracked 'quote'.txt"].sort()), 'unstaged: its third parent holds the untracked files (and the intent-to-add one)', u);
  ok(!existsSync(join(dir, 'deep')), 'unstaged: a folder left empty goes, as git clean does');
  ok(sh('stash', 'show', '--name-only', 'stash@{0}').includes('crlf.txt') && sh('show', 'stash@{0}:crlf.txt') === 'one\r\nTWO\r\nthree\r\n', 'unstaged: CRLF kept in the stash');
  // apply (keep) then pop of the staged rest: all back.
  const fp = await stashFootprint(dir, r.hash);
  ok(fp.files.includes('unstaged-only.txt') && fp.files.includes('ita.txt'), 'stashFootprint sees its files (Abort of an apply that stopped)', fp.files);
  const r2 = await stashPart({ dir, what: 'staged' });
  const p1 = popByHash(dir, r2.hash, true);
  await stashApply({ dir, hash: r.hash });
  const s2 = snap(dir);
  ok(p1.code === 0 && same(s2.files, s0.files) && same(s2.index.filter((l) => !/\tita\.txt$/.test(l)), s0.index.filter((l) => !/\tita\.txt$/.test(l))) && stashHashes(dir).includes(r.hash),
    'unstaged, staged, then pop --index and our stashApply: exactly as it was, the stash kept', { p1: p1.err, files: diffKeys(s0.files, s2.files) });
  await stashPart({ dir, what: 'unstaged' }).catch(() => null);
}

// ─── Each file alone, in its own part ───
for (const [what, list] of [['staged', STAGED.filter((f) => f !== 'ren-a.txt')], ['unstaged', UNSTAGED]]) {
  const bad = [];
  for (const f of list) {
    const { dir, sh } = build();
    const s0 = snap(dir);
    const mine = f === 'ren-b.txt' ? ['ren-a.txt', 'ren-b.txt'] : [f];
    const cached0 = raw(dir, '--cached', 'HEAD').filter((l) => mine.includes(rawPath(l)));
    const tracked0 = new Set(sh('-c', 'core.quotepath=false', 'ls-files', '-z').split('\0').filter((x) => x && !s0.ita.includes(x)));
    let r;
    try { r = await stashPart({ dir, what, files: [f] }); } catch (e) { bad.push(`${f}: threw ${e.code} ${e.message}`); continue; }
    const s1 = snap(dir);
    const touched = diffKeys(s0.files, s1.files);
    if (touched.some((x) => !mine.includes(x))) bad.push(`${f}: touched ${touched}`);
    const idxOthers = (s) => s.index.filter((l) => !mine.some((x) => l.endsWith('\t' + x)));
    if (!same(idxOthers(s1), idxOthers(s0))) bad.push(`${f}: the index of other files changed`);
    const tracked = raw(dir, 'HEAD', 'stash@{0}');
    const hasU = sb.try(dir, 'rev-parse', '-q', '--verify', 'stash@{0}^3').code === 0;
    const untrackedIn = hasU ? sh('-c', 'core.quotepath=false', 'ls-tree', '-r', '-z', '--name-only', 'stash@{0}^3').split('\0').filter(Boolean) : [];
    const inStash = [...tracked.map(rawPath), ...untrackedIn];
    if (inStash.some((x) => !mine.includes(x)) || !inStash.length) bad.push(`${f}: the stash holds ${inStash}`);
    if (r.files !== 1 || r.one !== f || r.message !== f) bad.push(`${f}: said ${JSON.stringify(r)}`);
    // What applying it brings back: the staged change exactly; the folder's bytes (a file with both: its unstaged change on HEAD).
    if (what === 'staged' && !same(tracked, cached0)) bad.push(`${f}: the stash is not the staged change ${tracked} / ${cached0}`);
    if (what === 'unstaged') {
      const payload = (v) => String(v || '').replace(/^(x:|-:|link:)/, '');
      const blob = (spec) => sb.try(dir, 'cat-file', '-p', spec);
      const got = untrackedIn.includes(f) ? blob(`stash@{0}^3:${f}`) : blob(`stash@{0}:${f}`);
      const want = f === 'both-far.txt' ? Buffer.from(edit(L, 28)).toString('base64') : payload(s0.files[f]);
      const gotText = got.code === 0 ? (s0.files[f] || '').startsWith('link:') ? got.out : Buffer.from(execFileSync('git', ['cat-file', 'blob', untrackedIn.includes(f) ? `stash@{0}^3:${f}` : `stash@{0}:${f}`], { cwd: dir })).toString('base64') : null;
      if (!(f in s0.files) ? got.code === 0 : gotText !== want) bad.push(`${f}: the stash's content is not the folder's`);
      if ((untrackedIn.includes(f)) === tracked0.has(f)) bad.push(`${f}: ${tracked0.has(f) ? 'tracked, yet in the untracked part' : 'untracked, yet not in the untracked part'}`);
      if (!WIN && f === 'exec-unstaged.sh' && !/^100755 /.test(sh('ls-tree', 'stash@{0}', '--', f))) bad.push(`${f}: the exec bit is not in the stash`);
    }
  }
  ok(!bad.length, `${what}, one file at a time (${list.length}): only that file touched, only it in the stash, named by it, holding exactly its change`, bad);
}

// ─── Both on the same lines: overlap, nothing touched ───
{
  const { dir } = build({ overlap: true });
  const s0 = snap(dir); const n0 = stashHashes(dir).length;
  for (const what of ['staged', 'unstaged']) {
    const e = await throws(() => stashPart({ dir, what }), 'overlap', `${what}: a file with staged and unstaged changes on the same lines is refused (overlap)`);
    ok(e && same(e.files, ['both-same.txt']) && e.http === 409 && /^both-same\.txt has staged and unstaged changes too close together to stash apart$/.test(e.message), `${what}: overlap names it, 409`, e && { files: e.files, message: e.message });
    ok(same(snap(dir), s0) && stashHashes(dir).length === n0, `${what}: and nothing is touched, no stash made`);
  }
  const r = await stashPart({ dir, what: 'staged', files: ['staged-only.txt'] });
  ok(r.files === 1, 'another file of the same repository is stashed all the same');
}

// ─── A same-size edit in the moment after the file was staged (racy git) ───
// File times tick coarsely: an edit a few milliseconds after `git add` can carry the very stat data the index
// holds. git itself then compares the content, as the index is as new as the file; a copy of the index made
// later (the engine's temporary ones) must not trust the stat data either, or the edit reads as unchanged and
// is lost from the stash (seen: 3 in 60 here before the copies were dated back). 120 rounds,
// 30 on Windows, where each starts git at about 0.7 s a round.
{
  const misses = [];
  const rounds = WIN ? 30 : 120;
  for (let i = 0; i < rounds; i++) {
    const dir = sb.repo(`racy${i}`);
    sb.write(dir, 'a.txt', L); sb.commit(dir, 'one');
    sb.write(dir, 'a.txt', edit(L, 7, 'STAGED 7')); sb.sh(dir, 'add', 'a.txt');
    writeFileSync(join(dir, 'a.txt'), edit(L, 7, 'FOLDER 7'));
    const r = await stashPart({ dir, what: 'unstaged' }).then(() => 'stashed', (e) => e.code);
    if (r !== 'overlap') misses.push(`${i}: ${r}`);
    rmSync(dir, { recursive: true, force: true });
  }
  ok(!misses.length, `racy: a same-size edit right after staging is always seen (${rounds} rounds: overlap each time)`, misses);
}

// ─── Nothing there, a file not in that part, a bad request ───
{
  const dir = sb.repo('empty'); sb.write(dir, 'a.txt', L); sb.commit(dir, 'one');
  const e = await throws(() => stashPart({ dir, what: 'staged' }), 'empty', 'nothing staged: empty');
  ok(e && e.http === 400, 'empty is a 400');
  sb.write(dir, 'a.txt', edit(L, 2));
  const st = await throws(() => stashPart({ dir, what: 'staged', files: ['a.txt'] }), 'stale', 'a file named that is not in that part: stale (the list was old)');
  ok(st && st.http === 409 && same(st.files, ['a.txt']), 'stale is a 409 with the file');
  await throws(() => stashPart({ dir, what: 'both' }), 'bad-input', 'what must be staged or unstaged');
  await throws(() => stashPart({ dir, what: 'unstaged', files: ['../x'] }), 'bad-path', 'a path outside the repository is refused');
  const fresh = sb.repo('unborn'); sb.write(fresh, 'a.txt', 'a'); sb.sh(fresh, 'add', 'a.txt');
  await throws(() => stashPart({ dir: fresh, what: 'staged' }), 'no-commits', 'no commit yet: refused, as git stash is');
}

// ─── A file changed between the read and the write: stale, nothing touched ───
if (!WIN) {
  const { dir } = build();
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const shim = join(sb.root, 'editor-git'); mkdirSync(shim, { recursive: true });
  // While the stash's commits are made, an editor writes the file.
  writeFileSync(join(shim, 'git'), `#!/bin/sh\ncase " $* " in *" commit-tree "*) printf 'typed meanwhile\\n' >> "${join(dir, 'unstaged-only.txt')}";; esac\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
  const PATH0 = process.env.PATH; process.env.PATH = `${shim}:${PATH0}`;
  const s0 = snap(dir); const n0 = stashHashes(dir).length;
  const e = await throws(() => stashPart({ dir, what: 'unstaged' }), 'stale', 'unstaged: a file written meanwhile: stale');
  process.env.PATH = PATH0;
  const s1 = snap(dir);
  ok(e && e.files.includes('unstaged-only.txt') && stashHashes(dir).length === n0 && same(s1.index, s0.index) && diffKeys(s0.files, s1.files).join() === 'unstaged-only.txt' && readFileSync(join(dir, 'unstaged-only.txt'), 'utf8').endsWith('typed meanwhile\n'),
    'and nothing is touched: no stash, the index as it was, the edit kept', e && e.files);
  // A staged-only file written meanwhile (its folder side is the index's): kept too.
  writeFileSync(join(shim, 'git'), `#!/bin/sh\ncase " $* " in *" commit-tree "*) printf 'typed\\n' >> "${join(dir, 'staged-only.txt')}";; esac\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
  process.env.PATH = `${shim}:${PATH0}`;
  await throws(() => stashPart({ dir, what: 'staged', files: ['staged-only.txt'] }), 'stale', 'staged: a staged file written meanwhile: stale');
  process.env.PATH = PATH0;
  ok(readFileSync(join(dir, 'staged-only.txt'), 'utf8').endsWith('typed\n') && stashHashes(dir).length === n0, 'and its edit is kept');
}

// ─── A merge with conflicts: refused, as the plain stash is ───
{
  const dir = sb.repo('conflicted');
  sb.write(dir, 'a.txt', 'base\n'); sb.commit(dir, 'base');
  sb.sh(dir, 'checkout', '-q', '-b', 'other'); sb.write(dir, 'a.txt', 'other\n'); sb.commit(dir, 'other');
  sb.sh(dir, 'checkout', '-q', 'main'); sb.write(dir, 'a.txt', 'main\n'); sb.commit(dir, 'main');
  sb.try(dir, 'merge', 'other');
  sb.write(dir, 'b.txt', 'new\n');
  const e = await throws(() => stashPart({ dir, what: 'unstaged' }), 'conflict', 'conflicts: refused with the plain stash\'s own code');
  ok(e && same(e.files, ['a.txt']) && /needs merge/.test(e.detail) && existsSync(join(dir, 'b.txt')), 'conflicts: the file named, nothing touched', e && { files: e.files, detail: e.detail });
}

// ─── An operation under way with its conflicts all resolved: refused, nothing touched (stashed, the merge's result
// would go and MERGE_HEAD stay, and Continue would make a merge without its content) ───
{
  const dir = sb.repo('resolved');
  sb.write(dir, 'a.txt', 'base\n'); sb.write(dir, 'c.txt', 'c\n'); sb.commit(dir, 'base');
  sb.sh(dir, 'checkout', '-q', '-b', 'other'); sb.write(dir, 'a.txt', 'other\n'); sb.commit(dir, 'other');
  sb.sh(dir, 'checkout', '-q', 'main'); sb.write(dir, 'a.txt', 'main\n'); sb.commit(dir, 'main');
  sb.try(dir, 'merge', 'other');
  sb.write(dir, 'a.txt', 'both\n'); sb.sh(dir, 'add', 'a.txt');
  sb.write(dir, 'c.txt', 'c, not staged\n'); sb.write(dir, 'new.txt', 'new\n');
  // No submodule here: the index and the three files.
  const snap = (d) => ({ index: sb.sh(d, 'ls-files', '-s'), files: ['a.txt', 'c.txt', 'new.txt'].map((f) => readFileSync(join(d, f), 'utf8')) });
  const s0 = snap(dir), n0 = stashHashes(dir).length;
  for (const what of ['staged', 'unstaged']) {
    const e = await throws(() => stashPart({ dir, what }), 'in-progress', `a merge resolved, not committed: ${what} refused (in-progress)`);
    ok(e && e.operation && e.operation.kind === 'merge' && W.errorText(e.code, e) === 'A merge is under way here. Continue or abort it first', `  in checkout's words: "${e && W.errorText(e.code, e)}"`);
  }
  const s1 = snap(dir);
  ok(same(s1, s0) && stashHashes(dir).length === n0 && existsSync(join(dir, '.git', 'MERGE_HEAD')), 'and nothing is touched: no stash, the index and the folder as they were, the merge still under way');
  // A cherry-pick stopped and resolved the same way.
  sb.sh(dir, 'commit', '-q', '-m', 'merged', '--no-edit');
  sb.sh(dir, 'checkout', '-q', '-f', 'other'); sb.write(dir, 'a.txt', 'pick me\n'); sb.commit(dir, 'pick');
  const pick = sb.sh(dir, 'rev-parse', 'HEAD').trim();
  sb.sh(dir, 'checkout', '-q', 'main'); sb.try(dir, 'cherry-pick', pick);
  sb.write(dir, 'a.txt', 'picked\n'); sb.sh(dir, 'add', 'a.txt');
  await throws(() => stashPart({ dir, what: 'staged' }), 'in-progress', 'a cherry-pick resolved, not committed: refused too');
}

// ─── The stash stored, then the index cannot be written (an index.lock there from just after the store):
// the answer says the stash was made and the changes are still here; the stash is kept and nothing is lost ───
if (!WIN) {
  const { dir } = build();
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const shim = join(sb.root, 'lock-git'); mkdirSync(shim, { recursive: true });
  const lock = join(dir, '.git', 'index.lock');
  writeFileSync(join(shim, 'git'), `#!/bin/sh\n"${realGit}" "$@"; c=$?\ncase " $* " in *" stash store "*) : > "${lock}";; esac\nexit $c\n`, { mode: 0o755 });
  const PATH0 = process.env.PATH; process.env.PATH = `${shim}:${PATH0}`;
  const s0 = snap(dir); const n0 = stashHashes(dir).length;
  let e = null;
  try { e = await throws(() => stashPart({ dir, what: 'staged' }), 'stash-kept', 'the index locked after the store: stash-kept, not a bare git error'); } finally { process.env.PATH = PATH0; rmSync(lock, { force: true }); }
  const s1 = snap(dir), hs = stashHashes(dir);
  ok(e && e.part === 'index' && e.cause === 'locked' && hs.length === n0 + 1 && hs[0] === e.hash, '  its part (index), its cause (locked), and the stash kept, first in the list', e && { part: e.part, cause: e.cause, hash: e.hash, hs });
  ok(e && W.errorText(e.code, e) === 'The stash was made, but the staged files could not be put back: another program is using this repository (index.lock). Nothing is lost: the changes are in the stash and still here too', `  said: "${e && W.errorText(e.code, e)}"`);
  ok(same(s1, s0), '  and the changes are all still here: the index and the folder as they were');
  // The stash is an ordinary one with the staged part in it: git shows it.
  ok(e && sb.sh(dir, 'stash', 'show', '--name-only', e.hash).split('\n').includes('staged-only.txt'), '  git shows the stash, with the staged part in it');
  // A file in the folder that cannot be removed (its folder not writable): the folder's part, said the same way.
  const { dir: d2 } = build();
  const deep = join(d2, 'deep', 'er');
  const n2 = stashHashes(d2).length;
  let e2 = null;
  if (process.getuid && process.getuid() !== 0) {
    chmodSync(deep, 0o555);
    try { e2 = await throws(() => stashPart({ dir: d2, what: 'unstaged', files: ['deep/er/new.txt'] }), 'stash-kept', 'an untracked file that cannot be removed: stash-kept'); } finally { chmodSync(deep, 0o755); }
    ok(e2 && e2.part === 'folder' && e2.cause === 'held' && stashHashes(d2).length === n2 + 1 && existsSync(join(deep, 'new.txt')), '  the folder\'s part, the stash kept, the file still here', e2 && { part: e2.part, cause: e2.cause });
  }
}

// ─── Branch from a stash of one part, and pop through our own call ───
// (git's own apply, and so stash branch, wants no other staged change in the index: as for any stash.)
{
  const dir = sb.repo('branching'); const sh = (...a) => sb.sh(dir, ...a);
  for (const f of ['staged-only.txt', 'unstaged-only.txt', 'other.txt']) sb.write(dir, f, L);
  sb.commit(dir, 'one');
  sb.write(dir, 'staged-only.txt', edit(L, 1)); sh('add', 'staged-only.txt');
  sb.write(dir, 'other.txt', edit(L, 2)); sh('add', 'other.txt');
  sb.write(dir, 'unstaged-only.txt', edit(L, 5));
  const r = await stashPart({ dir, what: 'staged', files: ['staged-only.txt'], message: 'Login fix' });
  await stashPart({ dir, what: 'staged', files: ['other.txt'] });
  const listed = await stashList(dir);
  ok(listed.find((s) => s.hash === r.hash).message === 'Login fix' && listed[0].message === 'other.txt', 'a message given names it; one file without one is named by it', listed.map((s) => s.message));
  await stashBranch({ dir, hash: r.hash, branch: 'from-part' });
  ok(sh('rev-parse', '--abbrev-ref', 'HEAD').trim() === 'from-part' && sh('diff', '--cached', '--name-only').trim() === 'staged-only.txt' && readFileSync(join(dir, 'staged-only.txt'), 'utf8') === edit(L, 1)
    && readFileSync(join(dir, 'unstaged-only.txt'), 'utf8') === edit(L, 5) && !stashHashes(dir).includes(r.hash),
    'New branch from this stash: on HEAD, its staged change staged again, the rest of the folder kept');
  const r2 = await stashPart({ dir, what: 'unstaged', files: ['unstaged-only.txt'] });
  await stashPop({ dir, hash: r2.hash });
  ok(readFileSync(join(dir, 'unstaged-only.txt'), 'utf8') === edit(L, 5) && !stashHashes(dir).includes(r2.hash), 'our stashPop brings a part back and drops it');
}

// ─── Pop and Apply bring a staged part back staged (F104); every other stash as before ───
{
  const { abortStash, previewAbortStash } = await import('../src/git/ops.js');
  let n = 0;
  /** A small repository: a.txt … e.txt committed. */
  const small = () => {
    const dir = sb.repo(`back${n++}`);
    for (const f of ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt']) sb.write(dir, f, L);
    sb.commit(dir, 'one');
    return { dir, sh: (...a) => sb.sh(dir, ...a), w: (p, c) => sb.write(dir, p, c), rd: (p) => readFileSync(join(dir, p), 'utf8') };
  };
  const names = (s) => s.split('\n').filter(Boolean).sort();
  const cached = (sh) => names(sh('diff', '--cached', '--name-only'));
  const unstaged = (sh) => names(sh('diff', '--name-only'));

  for (const how of ['pop', 'apply']) {
    const { dir, sh, w, rd } = small();
    w('a.txt', edit(L, 1)); w('-new file.txt', 'new\n'); sh('add', '--', 'a.txt', '-new file.txt'); sh('rm', '-q', 'e.txt');
    w('b.txt', edit(L, 5));
    const r = await stashPart({ dir, what: 'staged' });
    // Meanwhile another file staged, and another changed.
    w('c.txt', edit(L, 9)); sh('add', 'c.txt'); w('d.txt', edit(L, 12));
    await (how === 'pop' ? stashPop : stashApply)({ dir, hash: r.hash });
    ok(same(cached(sh), ['-new file.txt', 'a.txt', 'c.txt', 'e.txt']) && same(unstaged(sh), ['b.txt', 'd.txt']) && !existsSync(join(dir, 'e.txt')) && rd('a.txt') === edit(L, 1) && rd('b.txt') === edit(L, 5) && rd('d.txt') === edit(L, 12)
      && sh('show', ':c.txt') === edit(L, 9) && stashHashes(dir).includes(r.hash) === (how === 'apply'),
    `a staged part (a change, a new file, a deletion), then our stash${how === 'pop' ? 'Pop' : 'Apply'}: staged again, the unstaged changes elsewhere untouched, a file staged meanwhile still staged`, { cached: cached(sh), unstaged: unstaged(sh) });
  }

  // Files that are not UTF-8 (Latin-1 text, a binary) and CRLF: staged again byte for byte.
  {
    const { dir, sh, w } = small();
    const files = { 'a.txt': Buffer.from(edit(L, 1, 'caf\xe9 \xe8'), 'latin1'), 'b.txt': Buffer.from(edit(L, 5).replace(/\n/g, '\r\n')), 'pic.bin': Buffer.from([0, 1, 255, 254, 13, 10, 0, 233]) };
    for (const [f, c] of Object.entries(files)) w(f, c);
    sh('add', '.');
    const want = sh('write-tree');
    const r = await stashPart({ dir, what: 'staged' });
    await stashPop({ dir, hash: r.hash });
    ok(sh('write-tree') === want && !unstaged(sh).length && Object.entries(files).every(([f, c]) => readFileSync(join(dir, f)).equals(c)),
      'a staged part with a Latin-1 file, CRLF lines and a binary: staged again byte for byte', { cached: cached(sh), unstaged: unstaged(sh) });
  }

  // A moved HEAD: the staged part still applies to the index, so staged again; one with a change beside its lines
  // (git's --index: "Conflicts in index. Try without --index") is merged and staged again too (F110).
  {
    const { dir, sh, w, rd } = small();
    w('a.txt', edit(L, 1)); sh('add', 'a.txt');
    const r = await stashPart({ dir, what: 'staged' });
    w('e.txt', edit(L, 20)); sb.commit(dir, 'moved on');
    await stashPop({ dir, hash: r.hash });
    ok(same(cached(sh), ['a.txt']) && rd('a.txt') === edit(L, 1) && !stashHashes(dir).includes(r.hash), 'a moved HEAD, the part still fits: staged again', cached(sh));
  }
  {
    const { dir, sh, w, rd } = small();
    w('a.txt', edit(L, 1)); sh('add', 'a.txt');
    w('c.txt', edit(L, 9)); sh('add', 'c.txt');
    const r = await stashPart({ dir, what: 'staged', files: ['a.txt'] });
    w('a.txt', edit(L, 4)); sh('add', 'a.txt'); sh('commit', '-q', '-m', 'line 4, in the part\'s context', '--', 'a.txt');
    await stashPop({ dir, hash: r.hash });
    ok(rd('a.txt') === edit(edit(L, 1), 4) && sh('show', ':a.txt') === edit(edit(L, 1), 4) && same(cached(sh), ['a.txt', 'c.txt']) && !unstaged(sh).length && !stashHashes(dir).includes(r.hash),
      'a moved HEAD with a change beside the part\'s lines (git\'s --index: "Conflicts in index"): merged, staged again, the other staged file still staged (F110)', { cached: cached(sh), unstaged: unstaged(sh), a: rd('a.txt') });
  }

  // A conflict: the same stop as before (conflict, the stash kept, its footprint), and Abort puts things back.
  {
    const { dir, sh, w, rd } = small();
    w('a.txt', edit(L, 1, 'STASHED 1')); sh('add', 'a.txt');
    const r = await stashPart({ dir, what: 'staged' });
    w('a.txt', edit(L, 1, 'COMMITTED 1')); sb.commit(dir, 'clash');
    w('c.txt', edit(L, 9)); sh('add', 'c.txt');
    const e = await throws(() => stashPop({ dir, hash: r.hash }), 'conflict', 'a staged part that conflicts: conflict, as before');
    ok(e && e.kept === true && e.stash === r.hash && same(e.files, ['a.txt']) && e.stop && e.stop.stash === r.hash && e.stop.files.includes('a.txt') && stashHashes(dir).includes(r.hash),
      '  kept, its file and its footprint (for Abort)', e && { kept: e.kept, files: e.files, stop: e.stop });
    const p = await previewAbortStash({ dir, stop: e.stop });
    await abortStash({ dir, stop: e.stop, token: p.token });
    ok(rd('a.txt') === edit(L, 1, 'COMMITTED 1') && same(cached(sh), ['c.txt']) && !names(sh('diff', '--name-only', '--diff-filter=U')).length && stashHashes(dir).includes(r.hash),
      '  Abort: the file as it was, the other staged file still staged, the stash still in the list', { cached: cached(sh), a: rd('a.txt') });
  }

  // An unstaged part comes back unstaged; a plain stash of both parts as before (all unstaged).
  {
    const { dir, sh, w } = small();
    w('a.txt', edit(L, 1)); sh('add', 'a.txt');
    w('b.txt', edit(L, 5));
    const r = await stashPart({ dir, what: 'unstaged' });
    await stashApply({ dir, hash: r.hash });
    ok(same(cached(sh), ['a.txt']) && same(unstaged(sh), ['b.txt']), 'an unstaged part comes back unstaged, the staged file still staged', { cached: cached(sh), unstaged: unstaged(sh) });
  }
  {
    const { dir, sh, w, rd } = small();
    w('a.txt', edit(L, 1)); sh('add', 'a.txt');
    w('b.txt', edit(L, 5));
    sh('stash', 'push', '-q', '-m', 'both parts');
    const h = stashHashes(dir)[0];
    await stashPop({ dir, hash: h });
    ok(!cached(sh).length && same(unstaged(sh), ['a.txt', 'b.txt']) && rd('a.txt') === edit(L, 1) && rd('b.txt') === edit(L, 5), 'a plain stash with both parts: as before, all back unstaged', { cached: cached(sh), unstaged: unstaged(sh) });
  }

  // ─── F110, F111: Pop and Apply of a staged part onto files that keep their unstaged part (the folder right after
  // "Stash the staged files"): index and folder byte for byte as before the stash ───
  /** The folder's bytes and modes, the index (ls-files -s) and its intent-to-add entries. */
  const state = (dir) => {
    const files = {};
    const walk = (d) => {
      for (const e of readdirSync(d)) {
        if (e === '.git') continue;
        const a = join(d, e); const st = lstatSync(a); const rel = relative(dir, a).split('\\').join('/');
        if (st.isDirectory()) walk(a);
        else files[rel] = st.isSymbolicLink() ? 'link:' + readlinkSync(a) : (WIN ? '' : (st.mode & 0o111 ? 'x:' : '-:')) + readFileSync(a).toString('base64');
      }
    };
    walk(dir);
    return { files, index: sb.sh(dir, 'ls-files', '-s').split('\n').filter(Boolean).sort(), ita: names(sb.sh(dir, 'diff-files', '--name-only', '--diff-filter=A')) };
  };
  const back = (a, b) => [...diffKeys(a.files, b.files).map((f) => 'folder ' + f), ...(same(a.index, b.index) ? [] : ['index']), ...(same(a.ita, b.ita) ? [] : ['ita'])];
  /** Both parts on files, stash the staged part, then Pop (or Apply): exactly as before. */
  const roundTrip = async (label, setup, { how = 'pop', files = null, init } = {}) => {
    const { dir, sh, w, rd } = small();
    if (init) init({ dir, sh, w });
    setup({ dir, sh, w, rd });
    const s0 = state(dir);
    const r = await stashPart({ dir, what: 'staged', files });
    const mid = state(dir);
    let e = null;
    try { await (how === 'pop' ? stashPop : stashApply)({ dir, hash: r.hash }); } catch (x) { e = x; }
    const s1 = state(dir);
    ok(!e && !back(s0, s1).length && !same(mid, s0) && stashHashes(dir).includes(r.hash) === (how === 'apply'), `${label}: ${how === 'pop' ? 'Pop' : 'Apply'} brings it back, index and folder byte for byte as before the stash`,
      e ? `${e.code}: ${e.message}` : back(s0, s1));
    return { dir, sh, w, rd, r, s0 };
  };
  await roundTrip('a.txt line 3 staged, line 25 unstaged', ({ sh, w }) => { w('a.txt', edit(L, 3)); sh('add', 'a.txt'); w('a.txt', edit(edit(L, 3), 25)); });
  await roundTrip('the same, Apply', ({ sh, w }) => { w('a.txt', edit(L, 3)); sh('add', 'a.txt'); w('a.txt', edit(edit(L, 3), 25)); }, { how: 'apply' });
  await roundTrip('three files side by side with both parts, one staged only, one unstaged only', ({ sh, w }) => {
    for (const f of ['a.txt', 'b.txt', 'c.txt']) { w(f, edit(L, 3)); sh('add', f); w(f, edit(edit(L, 3), 25)); }
    w('d.txt', edit(L, 7)); sh('add', 'd.txt'); w('e.txt', edit(L, 9));
  });
  await roundTrip('a staged deletion, a new file, a rename, beside a file with both parts', ({ sh, w }) => {
    sh('rm', '-q', 'b.txt'); w('new.txt', 'new\n'); sh('add', 'new.txt'); sh('mv', 'c.txt', 'c2.txt');
    w('a.txt', edit(L, 3)); sh('add', 'a.txt'); w('a.txt', edit(edit(L, 3), 25));
  });
  if (!WIN) {
    await roundTrip('an exec bit staged, a line unstaged on the same file', ({ dir, sh, w }) => {
      sh('update-index', '--chmod=+x', 'a.txt'); chmodSync(join(dir, 'a.txt'), 0o755); w('a.txt', edit(L, 25)); chmodSync(join(dir, 'a.txt'), 0o755);
    });
  }
  await roundTrip('CRLF with core.autocrlf, line 3 staged, line 25 unstaged', ({ sh, w }) => {
    const crlf = (s) => s.replace(/\n/g, '\r\n');
    w('a.txt', crlf(edit(L, 3))); sh('add', 'a.txt'); w('a.txt', crlf(edit(edit(L, 3), 25)));
  }, { init: ({ dir, sh, w }) => { sh('config', 'core.autocrlf', 'true'); for (const f of ['a.txt', 'b.txt', 'c.txt', 'd.txt', 'e.txt']) w(f, L.replace(/\n/g, '\r\n')); sh('add', '.'); sb.commit(dir, 'crlf'); } });
  await roundTrip('Latin-1 text, line 3 staged, line 25 unstaged; a binary staged', ({ sh, w }) => {
    const lat = (s) => Buffer.from(s.replace('line 0', 'caf\xe9 \xe8'), 'latin1');
    w('a.txt', lat(edit(L, 3))); sh('add', 'a.txt'); w('a.txt', lat(edit(edit(L, 3), 25)));
    w('pic.bin', Buffer.from([0, 1, 255, 254, 13, 10, 0, 233])); sh('add', 'pic.bin');
  }, { init: ({ dir, sh, w }) => { w('a.txt', Buffer.from(L.replace('line 0', 'caf\xe9 \xe8'), 'latin1')); w('pic.bin', Buffer.from([0, 1, 2, 3])); sh('add', '.'); sb.commit(dir, 'latin-1'); } });
  {
    const { dir, sh } = await roundTrip('git add -N elsewhere (F111)', ({ sh, w }) => {
      w('ita.txt', 'intent\n'); sh('add', '-N', 'ita.txt');
      w('a.txt', edit(L, 3)); sh('add', 'a.txt'); w('a.txt', edit(edit(L, 3), 25));
    }, { files: ['a.txt'] });
    ok(same(state(dir).ita, ['ita.txt']) && sh('diff', '--name-only').includes('ita.txt'), '  the intent-to-add entry still intent-to-add');
  }
  {
    // Another file staged and another changed meanwhile, then HEAD moved: index merged, folder merged, the rest kept.
    const { dir, sh, w, rd } = small();
    w('a.txt', edit(L, 3)); sh('add', 'a.txt'); w('a.txt', edit(edit(L, 3), 25));
    const r = await stashPart({ dir, what: 'staged' });
    w('e.txt', edit(L, 20)); sh('add', 'e.txt'); sh('commit', '-q', '-m', 'moved on', '--', 'e.txt');
    w('c.txt', edit(L, 9)); sh('add', 'c.txt'); w('d.txt', edit(L, 12));
    const ix = sh('ls-files', '-s', 'c.txt');
    await stashPop({ dir, hash: r.hash });
    ok(sh('show', ':a.txt') === edit(L, 3) && rd('a.txt') === edit(edit(L, 3), 25) && sh('ls-files', '-s', 'c.txt') === ix && rd('d.txt') === edit(L, 12) && !sh('diff', '--cached', '--name-only', '--', 'd.txt').trim() && !stashHashes(dir).includes(r.hash),
      'another file staged and another changed meanwhile, HEAD moved: a.txt staged again with its unstaged part kept, the others untouched', { cached: cached(sh), unstaged: unstaged(sh) });
    // Apply twice: the second finds it all there already, and changes nothing.
    const r2 = await stashPart({ dir, what: 'staged', files: ['a.txt'] });
    await stashApply({ dir, hash: r2.hash });
    const once = state(dir);
    let e = null; try { await stashApply({ dir, hash: r2.hash }); } catch (x) { e = x; }
    ok(!e && !back(once, state(dir)).length && stashHashes(dir).includes(r2.hash), 'Apply twice: the second changes nothing, the stash kept', e ? `${e.code}: ${e.message}` : back(once, state(dir)));
  }
  {
    // Staged on the same lines the index has meanwhile: not worked out, git's own way: the same conflict stop as before.
    const { dir, sh, w } = small();
    w('a.txt', edit(L, 3)); sh('add', 'a.txt'); w('a.txt', edit(edit(L, 3), 25));
    const r = await stashPart({ dir, what: 'staged' });
    w('a.txt', edit(L, 3, 'MINE 3')); sh('add', 'a.txt');
    const s0 = state(dir);
    const e = await throws(() => stashPop({ dir, hash: r.hash }), 'conflict', 'the index has the same lines meanwhile: git\'s own apply, its conflict stop as before');
    ok(e && e.kept === true && e.stop && stashHashes(dir).includes(r.hash) && back(s0, state(dir)).length > 0, '  the stash kept, its footprint for Abort', e && { code: e.code, kept: e.kept });
  }
  {
    // An untracked file where the stash brings a new one: git's own way, its refusal, the file and the stash kept.
    const { dir, sh, w, rd } = small();
    w('new.txt', 'from the stash\n'); sh('add', 'new.txt');
    const r = await stashPart({ dir, what: 'staged' });
    w('new.txt', 'mine, untracked\n');
    let e = null; try { await stashPop({ dir, hash: r.hash }); } catch (x) { e = x; }
    ok(e && rd('new.txt') === 'mine, untracked\n' && stashHashes(dir).includes(r.hash), 'an untracked file in the way: refused as before, the file and the stash kept', e && { code: e.code, message: e.message });
  }
  {
    // A staged-only stash with an untracked part (git stash push -u): git's own apply, then staged again (F104).
    const { dir, sh, w, rd } = small();
    w('a.txt', edit(L, 3)); sh('add', 'a.txt'); w('u.txt', 'untracked\n');
    sh('stash', 'push', '-q', '-u', '-m', 'staged and untracked');
    await stashPop({ dir, hash: stashHashes(dir)[0] });
    ok(same(cached(sh), ['a.txt']) && rd('u.txt') === 'untracked\n' && rd('a.txt') === edit(L, 3), 'a staged-only stash with untracked files: git\'s own apply, staged again, the untracked file back', cached(sh));
  }
  if (!WIN) {
    // The write stops half way: the stash is not dropped, and the words say so.
    const { dir, sh, w } = small();
    w('a.txt', edit(L, 3)); sh('add', 'a.txt'); w('a.txt', edit(edit(L, 3), 25));
    const r = await stashPart({ dir, what: 'staged' });
    const lock = join(dir, '.git', 'index.lock');
    writeFileSync(lock, '');
    const s0 = state(dir);
    let e = null;
    try { e = await throws(() => stashPop({ dir, hash: r.hash }), 'stash-kept', 'Pop with an index.lock there: stash-kept'); } finally { rmSync(lock, { force: true }); }
    ok(e && e.act === 'apply' && e.part === 'index' && e.cause === 'locked' && stashHashes(dir).includes(r.hash) && !back(s0, state(dir)).length, '  the index part, locked, the stash not dropped, nothing touched', e && { act: e.act, part: e.part, cause: e.cause });
    ok(e && W.errorText(e.code, e) === 'The stash could not be put back: another program is using this repository (index.lock). Nothing changed, and the stash is still in the list', `  said: "${e && W.errorText(e.code, e)}"`);
    if (process.getuid && process.getuid() !== 0) {
      // A folder that cannot be written: the index is back, the folder not, the stash kept.
      const { dir: d2, sh: sh2, w: w2 } = small();
      w2('deep/x.txt', L); sb.commit(d2, 'deep');
      w2('deep/x.txt', edit(L, 3)); sh2('add', 'deep/x.txt'); w2('deep/x.txt', edit(edit(L, 3), 25));
      const r2 = await stashPart({ dir: d2, what: 'staged' });
      chmodSync(join(d2, 'deep'), 0o555);
      let e2 = null;
      try { e2 = await throws(() => stashPop({ dir: d2, hash: r2.hash }), 'stash-kept', 'Pop onto a folder that cannot be written: stash-kept'); } finally { chmodSync(join(d2, 'deep'), 0o755); }
      ok(e2 && e2.act === 'apply' && e2.part === 'folder' && stashHashes(d2).includes(r2.hash) && readFileSync(join(d2, 'deep/x.txt'), 'utf8') === edit(L, 25), '  the folder part, the stash not dropped, the file as it was', e2 && { part: e2.part, cause: e2.cause });
      ok(e2 && /^The staged files are back, but not all of the files in the folder could be written.*The stash is still in the list, so nothing is lost$/.test(W.errorText(e2.code, e2)), `  said: "${e2 && W.errorText(e2.code, e2)}"`);
    }
  }
}

// ─── F112: every cause of overlap in words that are true for it; F113: a repository named as a file; F114: a file
// staged deleted and made again, its unstaged part held once ───
{
  let n = 0;
  const fresh = () => {
    const dir = sb.repo(`words${n++}`);
    sb.write(dir, 'a.txt', L); sb.write(dir, 'pic.bin', BIN1); sb.write(dir, 'tail.txt', 'one\ntwo');
    sb.commit(dir, 'one');
    return { dir, sh: (...a) => sb.sh(dir, ...a), w: (p, c) => sb.write(dir, p, c) };
  };
  const causes = {
    'lines side by side': ({ sh, w }) => { w('a.txt', edit(L, 3)); sh('add', 'a.txt'); w('a.txt', edit(edit(L, 3), 4)); return 'a.txt'; },
    'a new file staged, then edited': ({ sh, w }) => { w('n.txt', 'one\n'); sh('add', 'n.txt'); w('n.txt', 'one\ntwo\n'); return 'n.txt'; },
    'staged, then deleted': ({ dir, sh, w }) => { w('a.txt', edit(L, 3)); sh('add', 'a.txt'); rmSync(join(dir, 'a.txt')); return 'a.txt'; },
    'no newline at the end, then an append': ({ sh, w }) => { w('tail.txt', 'ONE\ntwo'); sh('add', 'tail.txt'); w('tail.txt', 'ONE\ntwo\nthree\n'); return 'tail.txt'; },
    'a binary changed on both sides': ({ sh, w }) => { w('pic.bin', BIN2); sh('add', 'pic.bin'); w('pic.bin', Buffer.from([7, 7, 7])); return 'pic.bin'; },
  };
  for (const [cause, make] of Object.entries(causes)) {
    const r = fresh(); const f = make(r);
    const before = sb.sh(r.dir, 'ls-files', '-s') + sb.sh(r.dir, 'status', '--porcelain');
    let e = null; for (const what of ['staged', 'unstaged']) { try { await stashPart({ dir: r.dir, what }); } catch (x) { if (x.code === 'overlap') e = x; } }
    ok(e && W.errorText(e.code, { files: e.files }) === `${f} has staged and unstaged changes too close together to stash apart` && before === sb.sh(r.dir, 'ls-files', '-s') + sb.sh(r.dir, 'status', '--porcelain'),
      `overlap, ${cause}: "${e && W.errorText(e.code, { files: e.files })}", nothing touched`);
  }
  ok(W.errorText('overlap', { files: ['a', 'b', 'c'] }) === '3 files have staged and unstaged changes too close together to stash apart', 'overlap, three files: "3 files have …"');

  // F113: a submodule and an untracked nested repository named as a file.
  {
    const { dir, sh } = fresh();
    const subSrc = sb.repo(`words-sub-${n}`); sb.write(subSrc, 's.txt', 's\n'); sb.commit(subSrc, 'sub');
    sh('-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', subSrc, 'libs/shared'); sb.commit(dir, 'sub');
    sb.write(join(dir, 'libs', 'shared'), 's.txt', 'dirty\n');
    sh('init', '-q', 'nested'); const nested = join(dir, 'nested'); sb.sh(nested, 'config', 'core.autocrlf', 'false'); sb.write(nested, 'x.txt', 'x\n'); sb.commit(nested, 'nested');
    for (const [what, f] of [['unstaged', 'libs/shared'], ['staged', 'libs/shared'], ['unstaged', 'nested'], ['unstaged', 'nested/']]) {
      const e = await throws(() => stashPart({ dir, what, files: [f] }), 'bad-input', `${what} files ['${f}']: bad-input, not stale`);
      ok(e && e.message.replace(/\.$/, '') === `${f.replace(/\/$/, '')} is a repository of its own`, `  said: "${e && e.message}"`);
    }
  }

  // F114: staged deleted, made again, its unstaged part stashed: held once (git stash show -u reads it), git's own pop.
  {
    const { dir, sh, w } = fresh();
    sh('rm', '-q', '--cached', 'a.txt'); w('a.txt', 'made again\n');
    const before = { ix: sh('ls-files', '-s'), st: sh('status', '--porcelain') };
    const r = await stashPart({ dir, what: 'unstaged', files: ['a.txt'] });
    const show = sb.try(dir, 'stash', 'show', '-u', '--name-status', r.hash);
    ok(show.code === 0 && sb.try(dir, 'rev-parse', '-q', '--verify', `${r.hash}:a.txt`).code !== 0 && sh('show', `${r.hash}^3:a.txt`) === 'made again\n',
      'F114: the made-again file only in the untracked parent: git stash show -u reads it', show.err || show.out);
    const p = popByHash(dir, r.hash, false);
    ok(p.code === 0 && sh('ls-files', '-s') === before.ix && sh('status', '--porcelain') === before.st && readFileSync(join(dir, 'a.txt'), 'utf8') === 'made again\n',
      '  and git\'s own pop brings it back: staged deleted, the file there again', p.err);
  }
}

// ─── An older git: 2.25, no --staged, no --pathspec-from-file ───
if (!WIN) {
  const { dir } = build();
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  const shim = join(sb.root, 'old-git'); mkdirSync(shim, { recursive: true });
  writeFileSync(join(shim, 'git'), `#!/bin/sh
for a in "$@"; do
  case "$a" in --version) echo "git version 2.25.1"; exit 0;; --staged|--pathspec-from-file*|--object-id) echo "error: unknown option \\\`$a'" >&2; exit 129;; esac
done
exec "${realGit}" "$@"
`, { mode: 0o755 });
  const s0 = snap(dir);
  const run = (what) => JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url)], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, PATH: `${shim}:${process.env.PATH}`, STASH_PARTS_OLD_GIT: dir, STASH_PARTS_WHAT: what } }));
  const a = run('staged'); const b = run('unstaged');
  const s1 = snap(dir);
  ok(a.ok && b.ok && a.x.files === STAGED.length - 1 && b.x.files === UNSTAGED.length && sb.sh(dir, 'status', '--porcelain', '--ignore-submodules=all').trim() === '',
    'an older git (2.25 faked): both parts stashed all the same, nothing left', { a, b });
  const p1 = popByHash(dir, a.x.hash, true); const p2 = popByHash(dir, b.x.hash, false);
  const s2 = snap(dir);
  ok(p1.code === 0 && p2.code === 0 && same(s2.files, s0.files), 'and back exactly', diffKeys(s0.files, s2.files));
  void s1;
}

end();
