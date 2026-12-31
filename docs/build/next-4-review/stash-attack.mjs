#!/usr/bin/env node
/**
 * Reviewer, next-4 step 9: an independent attack on src/git/stash-parts.js and the staged-part Pop (stash.js).
 *
 * Each scenario builds a repository once (a template). Then for every part (staged, unstaged) and every file of
 * that part alone, on a fresh copy:
 *   refused  → folder bytes, index (ls-files -s -t, intent-to-add) and the stash list exactly as before;
 *   made     → every path outside the answer's `paths` byte for byte as before (folder and index); the taken ones:
 *              staged → their index entry is HEAD's, unstaged → their folder equals the index (untracked gone);
 *              stash^1 is HEAD; for staged, stash^2 holds the index entries as they were;
 *              then the stash is popped in place with the app's own stashPop and folder and index must be
 *              exactly as before (an intent-to-add entry coming back untracked is noted, as git's own stash);
 *              a staged part pops back onto files that keep their unstaged part too (F110).
 *
 *   node docs/build/next-4-review/stash-attack.mjs [--only name,…] [--keep]
 *
 * Scratch in a mkdtemp under /tmp (rv9-stash-*), removed at the end unless --keep.
 */
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, lstatSync, readlinkSync, symlinkSync, chmodSync, mkdirSync, rmSync, renameSync, existsSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const args = process.argv.slice(2);
const ONLY = (args[args.indexOf('--only') + 1] || '').split(',').filter((x) => args.includes('--only') && x);
const KEEP = args.includes('--keep');
const SCR = mkdtempSync(join(tmpdir(), 'rv9-stash-'));
const HOME = join(SCR, 'home'); mkdirSync(HOME);
writeFileSync(join(HOME, '.gitconfig'), '[user]\n\tname = Rv\n\temail = rv@example.invalid\n[init]\n\tdefaultBranch = main\n[protocol "file"]\n\tallow = always\n');
Object.assign(process.env, { HOME, USERPROFILE: HOME, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' });
delete process.env.GIT_DIR; delete process.env.GIT_INDEX_FILE;
const { stashPart } = await import(join(ROOT, 'src/git/stash-parts.js'));
const { stashPop, stashApply, stashBranch, stashList } = await import(join(ROOT, 'src/git/stash.js'));

const sh = (dir, ...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const shOk = (dir, ...a) => spawnSync('git', a, { cwd: dir, encoding: 'utf8' });
const w = (dir, p, c) => { mkdirSync(dirname(join(dir, p)), { recursive: true }); writeFileSync(join(dir, p), c); };
const L = (n = 30, tag = 'line') => Array.from({ length: n }, (_, i) => `${tag} ${i}`).join('\n') + '\n';
const ed = (s, n, to) => s.replace(new RegExp(`^(\\S+) ${n}$`, 'm'), to ?? `EDIT ${n}`);

let pass = 0, fail = 0; const notes = []; const fails = [];
const ok = (name, cond, info = '') => { if (cond) pass++; else { fail++; fails.push(`${name} ${info}`.slice(0, 900)); console.log(`FAIL  ${name} ${String(info).slice(0, 900)}`); } };
const note = (s) => { notes.push(s); console.log(`note  ${s}`); };

/** Every path under dir except .git (a nested repository's .git is kept out too): type, exec bit, bytes. */
function folder(dir) {
  const m = new Map();
  const walk = (d) => {
    for (const e of readdirSync(d)) {
      if (e === '.git') continue;
      const a = join(d, e), r = process.platform === 'win32' ? relative(dir, a).split('\\').join('/') : relative(dir, a);
      const st = lstatSync(a);
      if (st.isSymbolicLink()) m.set(r, 'L:' + readlinkSync(a));
      else if (st.isDirectory()) { if (!readdirSync(a).length) m.set(r + '/', 'D'); else walk(a); }
      else m.set(r, ((st.mode & 0o111) ? 'X:' : 'F:') + createHash('sha256').update(readFileSync(a)).digest('hex').slice(0, 16));
    }
  };
  walk(dir);
  return m;
}
function index(dir) {
  const m = new Map();
  for (const l of sh(dir, 'ls-files', '-s', '-z').split('\0').filter(Boolean)) { const t = l.indexOf('\t'); m.set(l.slice(t + 1), l.slice(0, t)); }
  for (const l of sh(dir, 'ls-files', '-t', '-z').split('\0').filter(Boolean)) { const p = l.slice(2); if (l[0] !== 'H') m.set(p, (m.get(p) || '') + ' tag:' + l[0]); }
  const df = sh(dir, 'diff-files', '-z', '--name-status').split('\0');
  for (let i = 0; i < df.length - 1; i += 2) if (df[i] === 'A') m.set(df[i + 1], (m.get(df[i + 1]) || '') + ' ita');
  return m;
}
const snap = (dir) => ({ f: folder(dir), i: index(dir), s: sh(dir, 'stash', 'list', '--format=%H').trim() });
const diffMaps = (a, b, skip = () => false) => {
  const out = [];
  for (const k of new Set([...a.keys(), ...b.keys()])) if (!skip(k) && a.get(k) !== b.get(k)) out.push(`${k}: ${a.get(k) ?? '-'} → ${b.get(k) ?? '-'}`);
  return out;
};
const headEntry = (dir, p) => { const r = shOk(dir, 'ls-tree', '-z', 'HEAD', '--', ':(literal)' + p).stdout.split('\0')[0]; if (!r) return null; const [mode, , sha] = r.split('\t')[0].split(' '); return `${mode} ${sha} 0`; };
const treeEntry = (dir, rev, p) => { const r = shOk(dir, 'ls-tree', '-z', rev, '--', ':(literal)' + p).stdout.split('\0')[0]; if (!r) return null; const [mode, , sha] = r.split('\t')[0].split(' '); return `${mode} ${sha} 0`; };

let tpl = 0;
/** A repository with `files` committed (an object path → content, or a function(dir) for odd things). */
function repo(setup) {
  const dir = join(SCR, `t${tpl++}`);
  mkdirSync(dir); sh(dir, 'init', '-q');
  setup(dir);
  return dir;
}
const copy = (src, tag) => { const d = `${src}-${tag}`; execFileSync('cp', ['-a', src, d]); return d; };
/** Which files each part holds, as the client's list would. */
function parts(dir) {
  const staged = sh(dir, 'diff-index', '--cached', '-z', '--name-only', '--no-renames', 'HEAD').split('\0').filter(Boolean);
  const ita = new Set(); const df = sh(dir, 'diff-files', '-z', '--name-status').split('\0');
  for (let i = 0; i < df.length - 1; i += 2) if (df[i] === 'A') ita.add(df[i + 1]);
  const unstaged = [...new Set([...sh(dir, 'diff-files', '-z', '--name-only').split('\0').filter(Boolean), ...sh(dir, 'ls-files', '-z', '--others', '--exclude-standard').split('\0').filter(Boolean)])];
  return { staged: staged.filter((p) => !ita.has(p)), unstaged };
}

/** One stash of a part (files: null for all of it) on a fresh copy of the template, with every check. */
async function attack(name, src, what, files, expect = {}) {
  const dir = copy(src, `${what}-${Math.random().toString(36).slice(2, 7)}`);
  const pre = snap(dir);
  const label = `${name} ${what}${files ? ' ' + JSON.stringify(files) : ''}`;
  let r, e;
  try { r = await stashPart({ dir: expect.sub ? join(dir, expect.sub) : dir, what, files }); } catch (x) { e = x; }
  const post = snap(dir);
  if (e) {
    const d = [...diffMaps(pre.f, post.f), ...diffMaps(pre.i, post.i)];
    ok(`${label}: refused (${e.code}) and nothing touched`, !d.length && pre.s === post.s, d.join('; '));
    if (expect.code) ok(`${label}: refused with ${expect.code}`, e.code === expect.code, `got ${e.code}: ${e.message} ${e.detail || ''}`);
    else if (expect.made) ok(`${label}: expected to be made`, false, `${e.code}: ${e.message} ${(e.detail || '').slice(0, 200)} ${JSON.stringify(e.files || '')}`);
    else note(`${label}: refused ${e.code}${e.files ? ' ' + JSON.stringify(e.files) : ''}`);
    rmSync(dir, { recursive: true, force: true });
    return { code: e.code };
  }
  if (expect.code) ok(`${label}: expected ${expect.code}`, false, `made ${JSON.stringify(r.paths)}`);
  const taken = new Set(r.paths);
  // Untouched: everything outside the answer.
  const out = [...diffMaps(pre.f, post.f, (k) => taken.has(k) || [...taken].some((t) => k.startsWith(t.replace(/[^/]+$/, '')) && k.endsWith('/'))), ...diffMaps(pre.i, post.i, (k) => taken.has(k))];
  ok(`${label}: nothing outside its files touched`, !out.length, out.join('; '));
  ok(`${label}: one stash more`, post.s.split('\n').filter(Boolean).length === pre.s.split('\n').filter(Boolean).length + 1);
  ok(`${label}: its first parent is HEAD`, sh(dir, 'rev-parse', 'stash@{0}^1').trim() === sh(dir, 'rev-parse', 'HEAD').trim());
  if (what === 'staged') {
    const bad = [...taken].filter((p) => (post.i.get(p) ?? null) !== headEntry(dir, p));
    ok(`${label}: its files' index back to HEAD`, !bad.length, bad.map((p) => `${p}: ${post.i.get(p)} vs HEAD ${headEntry(dir, p)}`).join('; '));
    const st = [...taken].filter((p) => (pre.i.get(p)?.split(' tag')[0] ?? null) !== treeEntry(dir, 'stash@{0}^2', p));
    ok(`${label}: the stash's index commit holds them as they were staged`, !st.length, st.map((p) => `${p}: was ${pre.i.get(p)} stash ${treeEntry(dir, 'stash@{0}^2', p)}`).join('; '));
  } else {
    const left = sh(dir, 'diff-files', '-z', '--name-only', '--', ...[...taken].map((p) => ':(literal)' + p)).split('\0').filter(Boolean);
    const unt = sh(dir, 'ls-files', '-z', '--others', '--exclude-standard', '--', ...[...taken].map((p) => ':(literal)' + p)).split('\0').filter(Boolean);
    ok(`${label}: its files equal the index, untracked gone`, !left.length && !unt.length, JSON.stringify({ left, unt }));
  }
  const sr = shOk(dir, 'stash', 'show', '--include-untracked', '--name-only', '--no-renames', '-z', 'stash@{0}');
  if (sr.status !== 0) ok(`${label}: git stash show reads it`, false, sr.stderr.trim());
  const shown = new Set(sr.stdout.split('\0').filter(Boolean));
  const diffShown = [...taken].filter((p) => !shown.has(p));
  ok(`${label}: git stash show names its files`, !diffShown.length, `not shown ${JSON.stringify(diffShown)}; shown ${JSON.stringify([...shown])}`);
  // Back: the app's own Pop, in place.
  let pe;
  try { await stashPop({ dir, hash: r.hash }); } catch (x) { pe = x; }
  // F110: a staged part pops back onto files that keep their unstaged part (the state right after the stash).
  const both = what === 'staged' ? [...taken].filter((p) => pre.f.get(p) !== undefined && shOk(src, 'diff', '--quiet', '--', ':(literal)' + p).status === 1) : [];
  if (both.length) ok(`${label}: Pop brings the staged part back onto ${both.length} file(s) with both parts (F110)`, !pe, pe && `${pe.code} ${pe.message}`);
  if (pe && pe.code === 'dirty') {
    // git refuses to pop onto a file with changes of its own (git's own --staged stash too). Checked instead: the
    // folder is what git's merge-file makes of (the folder before, the index before, HEAD); then those changes are
    // thrown away by hand and the Pop must bring the staged part back exactly as it was staged.
    note(`${label}: Pop refused (${pe.code}: ${pe.message}) while the file keeps its unstaged part`);
    const wrong = [];
    for (const p of taken) {
      if (!existsSync(join(src, p)) || shOk(src, 'cat-file', '-e', `:${p}`).status !== 0 || shOk(src, 'cat-file', '-e', `HEAD:${p}`).status !== 0) continue;
      const t = mkdtempSync(join(SCR, 'mf-'));
      const pull = (rev, f) => writeFileSync(join(t, f), execFileSync('git', ['cat-file', 'blob', rev], { cwd: src, maxBuffer: 1 << 28 }));
      // In git's clean form (filters and line endings as git add takes them), so CRLF and a filter compare fairly.
      const wb = execFileSync('git', ['hash-object', '-w', '--', p], { cwd: src, encoding: 'utf8' }).trim();
      pull(wb, 'w'); pull(`:${p}`, 'i'); pull(`HEAD:${p}`, 'h');
      const mf = spawnSync('git', ['merge-file', '-p', join(t, 'w'), join(t, 'i'), join(t, 'h')], { maxBuffer: 1 << 28 });
      const now = execFileSync('git', ['hash-object', '--', p], { cwd: dir, encoding: 'utf8' }).trim();
      const want = mf.status === 0 ? execFileSync('git', ['hash-object', '--stdin'], { cwd: src, input: mf.stdout, encoding: 'utf8' }).trim() : '';
      if (mf.status !== 0 || now !== want) wrong.push(p);
      rmSync(t, { recursive: true, force: true });
    }
    ok(`${label}: the folder kept is git merge-file's (the staged change taken out)`, !wrong.length, wrong.join(', '));
    sh(dir, 'checkout', '-q', '--', ...[...taken].filter((p) => shOk(dir, 'ls-files', '--error-unmatch', '--', ':(literal)' + p).status === 0).map((p) => ':(literal)' + p));
    pe = null;
    try { await stashPop({ dir, hash: r.hash }); } catch (x) { pe = x; }
    const bad = [...taken].filter((p) => (pre.i.get(p)?.split(' tag')[0] ?? null) !== (snap(dir).i.get(p)?.split(' tag')[0] ?? null));
    ok(`${label}: on a clean file the Pop stages it again exactly`, !pe && !bad.length, pe ? `${pe.code} ${pe.message}` : bad.join(', '));
    ok(`${label}: popped, the stash list as before`, snap(dir).s === pre.s);
    rmSync(dir, { recursive: true, force: true });
    return { r, dirty: true };
  }
  const back = snap(dir);
  ok(`${label}: popped`, !pe, pe && `${pe.code} ${pe.message} ${pe.detail || ''}`);
  const df = [...diffMaps(pre.f, back.f)];
  const di = [...diffMaps(pre.i, back.i)];
  const itaOnly = di.length && di.every((x) => / ita → -$/.test(x) || /ita → -$/.test(x));
  ok(`${label}: popped, the folder byte for byte as before`, !df.length, df.join('; '));
  if (itaOnly) note(`${label}: popped, an intent-to-add entry came back untracked (${di.join('; ')})`);
  else ok(`${label}: popped, the index exactly as before (staged again)`, !di.length, di.join('; '));
  ok(`${label}: popped, the stash list as before`, back.s === pre.s);
  rmSync(dir, { recursive: true, force: true });
  return { r };
}

/** Every part and every file of it, alone. */
async function all(name, src, o = {}) {
  const P = parts(src);
  for (const what of ['staged', 'unstaged']) {
    if (!P[what].length) continue;
    await attack(name, src, what, null, o[what] || {});
    if (o.each !== false) for (const f of P[what]) await attack(name, src, what, [f], (o.files || {})[`${what}:${f}`] || {});
  }
}

const S = {};
// ─── One file, staged and unstaged ───
S.farAdjSame = async () => {
  const src = repo((d) => {
    for (const f of ['far', 'adj', 'same', 'stdel', 'newed', 'delmade', 'empty', 'nonl']) w(d, `${f}.txt`, L());
    w(d, 'nonl.txt', 'a\nb\nc'); w(d, 'empty.txt', '');
    sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
    w(d, 'far.txt', ed(L(), 3)); sh(d, 'add', 'far.txt'); w(d, 'far.txt', ed(ed(L(), 3), 25));
    w(d, 'adj.txt', ed(L(), 10)); sh(d, 'add', 'adj.txt'); w(d, 'adj.txt', ed(ed(L(), 10), 11));
    w(d, 'same.txt', ed(L(), 10)); sh(d, 'add', 'same.txt'); w(d, 'same.txt', ed(L(), 10, 'OTHER 10'));
    w(d, 'stdel.txt', ed(L(), 5)); sh(d, 'add', 'stdel.txt'); rmSync(join(d, 'stdel.txt'));
    w(d, 'newfile.txt', 'new\n'); sh(d, 'add', 'newfile.txt'); w(d, 'newfile.txt', 'new\nedited\n');
    sh(d, 'rm', '-q', 'delmade.txt'); w(d, 'delmade.txt', 'made again\n');
    w(d, 'empty.txt', 'now text\n'); sh(d, 'add', 'empty.txt');
    w(d, 'nonl.txt', 'a\nB\nc'); sh(d, 'add', 'nonl.txt'); w(d, 'nonl.txt', 'a\nB\nc\nd');
  });
  await all('one-file', src);
};
S.modeRenameLink = async () => {
  const src = repo((d) => {
    w(d, 'mode.sh', L()); w(d, 'ren.txt', L(40, 'row')); w(d, 'ren2.txt', L(40, 'col')); w(d, 'tgt.txt', 'x\n'); w(d, 'other.txt', 'o\n'); w(d, 'type.txt', 'file\n');
    symlinkSync('tgt.txt', join(d, 'lnk'));
    sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
    chmodSync(join(d, 'mode.sh'), 0o755); sh(d, 'add', 'mode.sh'); w(d, 'mode.sh', ed(L(), 20));
    sh(d, 'mv', 'ren.txt', 'ren-new.txt');
    sh(d, 'mv', 'ren2.txt', 'ren2-new.txt'); w(d, 'ren2-new.txt', ed(L(40, 'col'), 30)); // rename, its edit unstaged
    rmSync(join(d, 'lnk')); symlinkSync('other.txt', join(d, 'lnk')); sh(d, 'add', 'lnk');
    rmSync(join(d, 'type.txt')); symlinkSync('tgt.txt', join(d, 'type.txt')); sh(d, 'add', 'type.txt'); // type change staged
  });
  await all('mode-rename-link', src);
};
S.eol = async () => {
  for (const ac of ['true', 'input']) {
    const src = repo((d) => {
      sh(d, 'config', 'core.autocrlf', ac);
      w(d, 'a.txt', L()); w(d, 'b.txt', L());
      sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
      w(d, 'a.txt', ed(L(), 2).replace(/\n/g, '\r\n')); sh(d, 'add', 'a.txt'); w(d, 'a.txt', ed(ed(L(), 2), 27).replace(/\n/g, '\r\n'));
      w(d, 'b.txt', ed(L(), 4).replace(/\n/g, '\r\n'));
    });
    await all(`autocrlf-${ac}`, src);
  }
  const src = repo((d) => {
    w(d, '.gitattributes', '*.crlf text eol=crlf\n*.rot filter=rot\n');
    sh(d, 'config', 'filter.rot.clean', 'tr A-Za-z N-ZA-Mn-za-m'); sh(d, 'config', 'filter.rot.smudge', 'tr A-Za-z N-ZA-Mn-za-m');
    w(d, 'x.crlf', L().replace(/\n/g, '\r\n')); w(d, 'y.rot', L());
    sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
    w(d, 'x.crlf', ed(L(), 1).replace(/\n/g, '\r\n')); sh(d, 'add', 'x.crlf'); w(d, 'x.crlf', ed(ed(L(), 1), 28).replace(/\n/g, '\r\n'));
    w(d, 'y.rot', ed(L(), 1)); sh(d, 'add', 'y.rot'); w(d, 'y.rot', ed(ed(L(), 1), 28));
  });
  await all('attributes-eol-filter', src);
};
S.bytes = async () => {
  const lat = (s) => Buffer.from(s, 'latin1');
  const big = Buffer.alloc(6 * 1024 * 1024); for (let i = 0; i < big.length; i++) big[i] = (i * 7) % 251;
  const bigText = L(200000);
  const src = repo((d) => {
    w(d, 'latin.txt', lat('caf\xe9\nna\xefve\n' + L())); w(d, 'bin.dat', big); w(d, 'big.txt', bigText);
    sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
    w(d, 'latin.txt', lat('caf\xe9 cr\xe8me\nna\xefve\n' + L())); sh(d, 'add', 'latin.txt'); w(d, 'latin.txt', lat('caf\xe9 cr\xe8me\nna\xefve\n' + ed(L(), 25, 'd\xe9j\xe0 25')));
    const b2 = Buffer.from(big); b2[100] ^= 1; w(d, 'bin.dat', b2); sh(d, 'add', 'bin.dat'); const b3 = Buffer.from(b2); b3[5_000_000] ^= 1; w(d, 'bin.dat', b3);
    w(d, 'big.txt', ed(bigText, 5)); sh(d, 'add', 'big.txt'); w(d, 'big.txt', ed(ed(bigText, 5), 150000));
  });
  await all('bytes', src);
};
S.names = async () => {
  const names = ['with space.txt', 'q"uote\'s.txt', '-lead.txt', 'g*lob?[x].txt', 'ünï ✓.txt', ...(process.platform === 'win32' ? [] : ['new\nline.txt', 'back\\slash.txt']), 'dir with/space/f.txt', ':colon.txt'];
  const src = repo((d) => {
    for (const n of names) w(d, n, L());
    w(d, 'gx.txt', L()); // a glob of g*lob?[x].txt would match others
    sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
    for (const n of names) { w(d, n, ed(L(), 2)); sh(d, 'add', '--', ':(literal)' + n); w(d, n, ed(ed(L(), 2), 26)); }
    w(d, 'gx.txt', ed(L(), 9)); sh(d, 'add', 'gx.txt');
    w(d, 'untracked dir/n e w.txt', 'u\n'); w(d, '-untracked.txt', 'u\n');
  });
  await all('names', src);
};
S.indexKinds = async () => {
  const src = repo((d) => {
    w(d, '.gitignore', '*.log\nignored-dir/\n'); w(d, 'a.txt', L()); w(d, 'sw.txt', L()); w(d, 'au.txt', L()); w(d, 'b.txt', L());
    sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
    w(d, 'x.log', 'ignored\n'); w(d, 'ignored-dir/y', 'ignored\n');
    sh(d, 'update-index', '--skip-worktree', 'sw.txt'); w(d, 'sw.txt', 'changed under skip-worktree\n');
    sh(d, 'update-index', '--assume-unchanged', 'au.txt'); w(d, 'au.txt', 'changed under assume-unchanged\n');
    w(d, 'a.txt', ed(L(), 3)); sh(d, 'add', 'a.txt'); w(d, 'a.txt', ed(ed(L(), 3), 20));
    w(d, 'b.txt', ed(L(), 7));
  });
  await all('index-kinds', src);
  // The same with the split index, the untracked cache and (when git has it) the builtin fsmonitor.
  for (const [k, cfg] of [['split', ['core.splitIndex', 'true']], ['ucache', ['core.untrackedCache', 'true']], ['fsmonitor', ['core.fsmonitor', 'true']]]) {
    const s2 = copy(src, k);
    sh(s2, 'config', ...cfg);
    if (k === 'split') sh(s2, 'update-index', '--split-index');
    if (k === 'ucache') sh(s2, 'update-index', '--untracked-cache');
    if (k === 'fsmonitor') { const r = shOk(s2, 'fsmonitor--daemon', 'start'); if (r.status !== 0) { note(`fsmonitor: not on this git (${r.stderr.trim().slice(0, 80)})`); continue; } }
    sh(s2, 'status', '--porcelain');
    await all(`index-${k}`, s2, { each: false });
    if (k === 'fsmonitor') shOk(s2, 'fsmonitor--daemon', 'stop');
  }
};
S.ita = async () => {
  // An intent-to-add file beside the parts (git's own `stash push -- <file>` fails outright with one there).
  const src = repo((d) => { w(d, 'a.txt', L()); w(d, 'b.txt', L()); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base'); w(d, 'ita.txt', 'intent\n'); sh(d, 'add', '-N', 'ita.txt'); w(d, 'a.txt', ed(L(), 3)); sh(d, 'add', 'a.txt'); w(d, 'b.txt', ed(L(), 7)); });
  await all('ita', src);
};
S.submodules = async () => {
  const sub = repo((d) => { w(d, 's.txt', L()); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 's1'); w(d, 's.txt', ed(L(), 1)); sh(d, 'commit', '-qam', 's2'); });
  const src = repo((d) => {
    w(d, 'a.txt', L()); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
    sh(d, '-c', 'protocol.file.allow=always', 'submodule', '-q', 'add', sub, 'mod'); sh(d, 'commit', '-qm', 'sub');
    sh(d + '/mod', 'checkout', '-q', 'HEAD~1'); // pointer moved
    w(d, 'mod/s.txt', 'own change\n'); // its own change
    mkdirSync(join(d, 'nested')); sh(join(d, 'nested'), 'init', '-q'); w(d, 'nested/n.txt', 'n\n'); // a nested repository, untracked
    w(d, 'a.txt', ed(L(), 3)); sh(d, 'add', 'a.txt'); w(d, 'a.txt', ed(ed(L(), 3), 20));
  });
  // The pointer moved and staged too, in a copy.
  await all('submodules', src);
  const s2 = copy(src, 'ptrstaged'); sh(s2, 'add', 'mod'); await all('submodule-pointer-staged', s2, { each: false });
};
S.sparse = async () => {
  const src = repo((d) => {
    w(d, 'in/a.txt', L()); w(d, 'out/b.txt', L()); w(d, 'top.txt', L());
    sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
    sh(d, 'sparse-checkout', 'set', 'in');
    w(d, 'in/a.txt', ed(L(), 3)); sh(d, 'add', 'in/a.txt'); w(d, 'in/a.txt', ed(ed(L(), 3), 20));
    w(d, 'top.txt', ed(L(), 4));
  });
  await all('sparse', src);
};
S.places = async () => {
  // A linked worktree (the stash list is the main folder's), a detached HEAD, a sub-folder, before the first commit.
  const main = repo((d) => { w(d, 'a.txt', L()); w(d, 'sub/b.txt', L()); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base'); });
  const wt = join(SCR, 'linked'); sh(main, 'worktree', 'add', '-q', '-b', 'lw', wt);
  w(wt, 'a.txt', ed(L(), 3)); sh(wt, 'add', 'a.txt'); w(wt, 'sub/b.txt', ed(L(), 20)); w(wt, 'new.txt', 'n\n');
  w(main, 'a.txt', ed(L(), 9)); sh(main, 'add', 'a.txt');
  for (const what of ['staged', 'unstaged']) {
    const preW = snap(wt), preM = snap(main);
    const r = await stashPart({ dir: wt, what });
    const postM = snap(main);
    ok(`linked ${what}: the main folder untouched`, !diffMaps(preM.f, postM.f).length && !diffMaps(preM.i, postM.i).length);
    ok(`linked ${what}: the stash is in the shared list`, sh(main, 'stash', 'list', '--format=%H').split('\n')[0] === r.hash);
    await stashPop({ dir: wt, hash: r.hash });
    const back = snap(wt);
    ok(`linked ${what}: popped back exactly`, !diffMaps(preW.f, back.f).length && !diffMaps(preW.i, back.i).length, [...diffMaps(preW.f, back.f), ...diffMaps(preW.i, back.i)].join('; '));
  }
  const det = repo((d) => { w(d, 'a.txt', L()); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base'); w(d, 'b.txt', 'b\n'); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'two'); sh(d, 'checkout', '-q', '--detach', 'HEAD~1'); w(d, 'a.txt', ed(L(), 3)); sh(d, 'add', 'a.txt'); w(d, 'a.txt', ed(ed(L(), 3), 20)); });
  await all('detached', det);
  const subf = repo((d) => { w(d, 'a.txt', L()); w(d, 'pkg/b.txt', L()); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base'); w(d, 'a.txt', ed(L(), 1)); sh(d, 'add', 'a.txt'); w(d, 'pkg/b.txt', ed(L(), 2)); sh(d, 'add', 'pkg/b.txt'); w(d, 'pkg/b.txt', ed(ed(L(), 2), 22)); });
  // From the sub-folder: the whole repository's part (the project is a sub-folder of it), as the app sends it.
  await attack('sub-folder', subf, 'staged', null, { sub: 'pkg' });
  await attack('sub-folder', subf, 'unstaged', ['pkg/b.txt'], { sub: 'pkg' });
  const none = repo((d) => { w(d, 'a.txt', 'a\n'); sh(d, 'add', 'a.txt'); w(d, 'a.txt', 'a\nb\n'); });
  await attack('no-commit', none, 'staged', null, { code: 'no-commits' });
  await attack('no-commit', none, 'unstaged', null, { code: 'no-commits' });
};
S.underWay = async () => {
  const mk = (fn) => repo((d) => {
    w(d, 'a.txt', L()); w(d, 'b.txt', L()); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base');
    sh(d, 'checkout', '-q', '-b', 'side'); w(d, 'a.txt', ed(L(), 5, 'SIDE')); sh(d, 'commit', '-qam', 'side');
    sh(d, 'checkout', '-q', 'main'); w(d, 'a.txt', ed(L(), 5, 'MAIN')); sh(d, 'commit', '-qam', 'main');
    fn(d);
    w(d, 'b.txt', ed(L(), 9)); sh(d, 'add', 'b.txt'); w(d, 'b.txt', ed(ed(L(), 9), 25));
  });
  const conflicted = { merge: (d) => shOk(d, 'merge', 'side'), 'cherry-pick': (d) => shOk(d, 'cherry-pick', 'side'), rebase: (d) => shOk(d, 'rebase', 'side'), revert: (d) => { shOk(d, 'revert', '--no-commit', 'HEAD~1'); } };
  for (const [k, fn] of Object.entries(conflicted)) {
    const src = mk(fn);
    const st = shOk(src, 'status', '--porcelain').stdout;
    for (const what of ['staged', 'unstaged']) await attack(`under-way ${k} (${/^UU/m.test(st) ? 'conflicts' : 'no conflict'})`, src, what, null, { code: /^UU/m.test(st) ? 'conflict' : 'in-progress' });
    // Conflicts resolved and staged, the merge not committed: refused.
    if (/^UU/m.test(st)) {
      const s2 = copy(src, 'resolved'); w(s2, 'a.txt', ed(L(), 5, 'BOTH')); sh(s2, 'add', 'a.txt');
      for (const what of ['staged', 'unstaged']) await attack(`under-way ${k} resolved`, s2, what, null, { code: 'in-progress' });
    }
  }
  const bis = mk((d) => { sh(d, 'bisect', 'start'); sh(d, 'bisect', 'bad'); sh(d, 'bisect', 'good', 'HEAD~1'); });
  await all('bisect', bis, { each: false });
};
S.partsAndPaths = async () => {
  const src = repo((d) => { w(d, 'a.txt', L()); w(d, 'd/b.txt', L()); w(d, 'd/e/c.txt', L()); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base'); w(d, 'a.txt', ed(L(), 1)); w(d, 'd/b.txt', ed(L(), 2)); sh(d, 'add', '.'); w(d, 'd/e/c.txt', ed(L(), 3)); w(d, 'd/new.txt', 'n\n'); });
  await attack('paths', src, 'staged', ['.'], { made: true });
  await attack('paths', src, 'unstaged', ['.'], { made: true });
  await attack('paths', src, 'unstaged', ['d'], { made: true });
  await attack('paths', src, 'staged', ['d'], { made: true });
  await attack('paths', src, 'staged', ['../outside.txt'], { code: 'bad-input' });
  await attack('paths', src, 'unstaged', ['/etc/passwd'], { code: 'bad-input' });
  await attack('paths', src, 'staged', ['d/e/c.txt'], { code: 'stale' }); // not in that part
  await attack('paths', src, 'staged', [], { code: 'bad-input' });
};
S.popStaged = async () => {
  // Pop and Apply of a staged part: staged again, others untouched; a conflict and its Abort; Pop twice; stash branch;
  // a plain stash as before; a stash made by git's own command.
  const base = repo((d) => { for (const f of ['a', 'b', 'c', 'n']) w(d, `${f}.txt`, L()); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base'); });
  const d = copy(base, 'pop');
  w(d, 'a.txt', ed(L(), 3)); sh(d, 'add', 'a.txt'); w(d, 'a.txt', ed(ed(L(), 3), 25));
  const r = await stashPart({ dir: d, what: 'staged' });
  // Meanwhile: other files staged and changed, and a.txt staged further down.
  w(d, 'b.txt', ed(L(), 4)); sh(d, 'add', 'b.txt'); w(d, 'c.txt', ed(L(), 6)); w(d, 'a.txt', ed(ed(L(), 25), 28)); sh(d, 'add', 'a.txt');
  const pre = snap(d);
  await stashPop({ dir: d, hash: r.hash });
  const post = snap(d);
  ok('pop staged part: b and c untouched (b staged, c unstaged)', post.i.get('b.txt') === pre.i.get('b.txt') && post.f.get('b.txt') === pre.f.get('b.txt') && post.f.get('c.txt') === pre.f.get('c.txt') && post.i.get('c.txt') === pre.i.get('c.txt'));
  const stagedA = sh(d, 'show', ':a.txt');
  ok('pop staged part: a.txt staged again with both staged changes', stagedA === ed(ed(ed(L(), 3), 25), 28), JSON.stringify(stagedA.split('\n').slice(0, 5)));
  ok('pop staged part: a.txt in the folder keeps the unstaged too', readFileSync(join(d, 'a.txt'), 'utf8') === ed(ed(ed(L(), 3), 25), 28));
  // Apply (kept), then Pop twice.
  const d2 = copy(base, 'pop2'); w(d2, 'n.txt', ed(L(), 2)); sh(d2, 'add', 'n.txt');
  const r2 = await stashPart({ dir: d2, what: 'staged' });
  await stashApply({ dir: d2, hash: r2.hash });
  ok('apply staged part: staged again, the stash kept', sh(d2, 'diff', '--cached', '--name-only').trim() === 'n.txt' && sh(d2, 'stash', 'list', '--format=%H').trim() === r2.hash);
  let e2; try { await stashPop({ dir: d2, hash: r2.hash }); } catch (x) { e2 = x; }
  ok('pop after apply: the same change again is no loss (applied or refused, nothing lost)', sh(d2, 'show', ':n.txt') === ed(L(), 2) && readFileSync(join(d2, 'n.txt'), 'utf8') === ed(L(), 2), e2 && `${e2.code} ${e2.message}`);
  let e3; try { await stashPop({ dir: d2, hash: r2.hash }); } catch (x) { e3 = x; }
  ok('pop of a stash gone: refused', !!e3 || sh(d2, 'stash', 'list').trim() === '', 'no error');
  // A conflict: HEAD moved under its lines.
  const d3 = copy(base, 'conf'); w(d3, 'a.txt', ed(L(), 3)); sh(d3, 'add', 'a.txt');
  const r3 = await stashPart({ dir: d3, what: 'staged' });
  w(d3, 'a.txt', ed(L(), 3, 'THEIRS 3')); sh(d3, 'commit', '-qam', 'moved'); w(d3, 'b.txt', ed(L(), 1)); sh(d3, 'add', 'b.txt');
  const pre3 = snap(d3);
  let e4; try { await stashPop({ dir: d3, hash: r3.hash }); } catch (x) { e4 = x; }
  ok('pop staged part on moved lines: stops on the conflict, the stash kept', e4?.code === 'conflict' && sh(d3, 'stash', 'list', '--format=%H').trim() === r3.hash, e4 && `${e4.code} ${e4.message}`);
  ok('…b.txt still staged as it was', snap(d3).i.get('b.txt') === pre3.i.get('b.txt'));
  // stash branch of a staged part.
  const d4 = copy(base, 'br'); w(d4, 'a.txt', ed(L(), 3)); sh(d4, 'add', 'a.txt'); w(d4, 'c.txt', ed(L(), 8));
  const r4 = await stashPart({ dir: d4, what: 'staged' });
  w(d4, 'c.txt', L()); // c's unstaged change thrown away by hand so the branch can be made
  let e5; try { await stashBranch({ dir: d4, hash: r4.hash, branch: 'from-part' }); } catch (x) { e5 = x; }
  ok('stash branch of a staged part: made, a.txt back (staged, as git does with --index)', !e5 && sh(d4, 'rev-parse', '--abbrev-ref', 'HEAD').trim() === 'from-part' && readFileSync(join(d4, 'a.txt'), 'utf8') === ed(L(), 3), e5 && `${e5.code} ${e5.message}`);
  note(`stash branch of a staged part: index after: ${JSON.stringify(sh(d4, 'diff', '--cached', '--name-only').trim())}`);
  // A plain git stash (both parts) and git's own staged-only stash, popped by the app.
  const d5 = copy(base, 'plain'); w(d5, 'a.txt', ed(L(), 3)); sh(d5, 'add', 'a.txt'); w(d5, 'a.txt', ed(ed(L(), 3), 25)); w(d5, 'b.txt', ed(L(), 1));
  const pre5 = snap(d5); sh(d5, 'stash', '-q'); const h5 = sh(d5, 'rev-parse', 'stash@{0}').trim();
  await stashPop({ dir: d5, hash: h5 });
  const p5 = snap(d5);
  ok('a plain git stash popped by the app: the folder as before, nothing staged (as git pop without --index)', !diffMaps(pre5.f, p5.f).length && sh(d5, 'diff', '--cached', '--name-only').trim() === '', diffMaps(pre5.f, p5.f).join('; '));
  const d6 = copy(base, 'gitstaged'); w(d6, 'a.txt', ed(L(), 3)); sh(d6, 'add', 'a.txt'); w(d6, 'b.txt', ed(L(), 1));
  const g6 = shOk(d6, 'stash', 'push', '--staged', '-q');
  if (g6.status === 0) {
    const h6 = sh(d6, 'rev-parse', 'stash@{0}').trim(); w(d6, 'c.txt', ed(L(), 2)); sh(d6, 'add', 'c.txt');
    await stashPop({ dir: d6, hash: h6 });
    ok('git\'s own --staged stash popped by the app: staged again beside c.txt', sh(d6, 'diff', '--cached', '--name-only').trim().split('\n').sort().join(',') === 'a.txt,c.txt', sh(d6, 'diff', '--cached', '--name-only'));
  } else note(`git stash push --staged: ${g6.stderr.trim()}`);
};
S.races = async () => {
  // Another program between the read and the write, index.lock, a read-only folder, a cancel, two at once.
  // A git on PATH that runs the real one and does one thing at one moment (RV9_AT: the git subcommand; RV9_DO: a shell line).
  const bin = join(SCR, 'bin'); mkdirSync(bin, { recursive: true });
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  writeFileSync(join(bin, 'git'), `#!/bin/sh\nfor a in "$@"; do case "$a" in -*|*=*) ;; *) sub="$a"; break;; esac; done\nif [ -n "$RV9_AT" ] && [ "$sub" = "$RV9_AT" ] && [ ! -e "$RV9_ONCE" ]; then if [ -n "$RV9_BEFORE" ]; then touch "$RV9_ONCE"; sh -c "$RV9_DO"; "${real}" "$@"; exit $?; fi; "${real}" "$@"; c=$?; touch "$RV9_ONCE"; sh -c "$RV9_DO"; exit $c; fi\nexec "${real}" "$@"\n`);
  chmodSync(join(bin, 'git'), 0o755);
  const PATH0 = process.env.PATH;
  const base = repo((d) => { for (const f of ['a', 'b']) w(d, `${f}.txt`, L()); w(d, 'ro/u.txt', 'u\n'); sh(d, 'add', 'a.txt', 'b.txt'); sh(d, 'commit', '-qm', 'base'); w(d, 'a.txt', ed(L(), 3)); sh(d, 'add', 'a.txt'); w(d, 'a.txt', ed(ed(L(), 3), 25)); w(d, 'b.txt', ed(L(), 7)); });
  const at = async (label, what, sub, cmd, expect, before = false, theirs = []) => {
    const d = copy(base, label.replace(/\W/g, ''));
    const pre = snap(d);
    Object.assign(process.env, { PATH: `${bin}:${PATH0}`, RV9_AT: sub, RV9_DO: cmd.replace(/\$D/g, d), RV9_ONCE: join(d, '.git', 'rv9-once'), RV9_BEFORE: before ? '1' : '' });
    let r, e; try { r = await stashPart({ dir: d, what }); } catch (x) { e = x; }
    process.env.PATH = PATH0; delete process.env.RV9_AT;
    rmSync(join(d, '.git', 'rv9-once'), { force: true }); rmSync(join(d, '.git', 'index.lock'), { force: true });
    const post = snap(d);
    ok(`race ${label}: ${expect}`, (expect === 'made' ? !!r : e?.code === expect), e ? `${e.code} ${e.message} ${e.detail || ''} ${JSON.stringify({ part: e.part, cause: e.cause, files: e.files })}` : 'made');
    // Nothing lost: every byte the folder and the index had before is in the folder, the index or a stash now.
    const blobs = new Set(); for (const h of sh(d, 'stash', 'list', '--format=%H').split('\n').filter(Boolean)) for (const rev of [h, `${h}^2`, ...(shOk(d, 'rev-parse', '-q', '--verify', `${h}^3`).status === 0 ? [`${h}^3`] : [])]) for (const l of sh(d, 'ls-tree', '-r', '-z', rev).split('\0').filter(Boolean)) blobs.add(l.split(' ')[2].split('\t')[0]);
    for (const l of sh(d, 'ls-files', '-s', '-z').split('\0').filter(Boolean)) blobs.add(l.split(' ')[1]);
    for (const [p] of folder(d)) if (!p.endsWith('/') && existsSync(join(d, p)) && !lstatSync(join(d, p)).isSymbolicLink()) blobs.add(execFileSync('git', ['hash-object', '--', p], { cwd: d, encoding: 'utf8' }).trim());
    const lost = [];
    for (const [p, e1] of pre.i) if (!theirs.includes(p) && !blobs.has(e1.split(' ')[1])) lost.push(`index ${p}`);
    const ref = base;
    for (const [p] of pre.f) { if (p.endsWith('/') || theirs.includes(p)) continue; const h = execFileSync('git', ['hash-object', '--no-filters', join(ref, p)], { encoding: 'utf8' }).trim(); if (!blobs.has(h)) lost.push(`folder ${p}`); }
    ok(`race ${label}: nothing in neither the folder, the index nor a stash`, !lost.length, lost.join(', '));
    return { d, r, e, pre, post };
  };
  await at('file edited after the read', 'staged', 'commit-tree', `printf 'late edit\\n' >> $D/a.txt`, 'stale', false, ['a.txt']);
  await at('file staged after the read', 'unstaged', 'commit-tree', `cd $D && printf 'x\\n' >> b.txt && git add b.txt`, 'stale', false, ['b.txt']);
  await at('HEAD moved after the read', 'staged', 'commit-tree', `cd $D && git commit -q --allow-empty -m moved`, 'stale');
  await at('index.lock held before the store', 'staged', 'stash', `touch $D/.git/index.lock`, 'stash-kept', true);
  await at('index.lock taken after the store', 'unstaged', 'stash', `touch $D/.git/index.lock`, 'stash-kept');
  await at('folder read-only after the store', 'unstaged', 'update-index', `chmod a-w $D/ro`, 'stash-kept');
  for (const d of readdirSync(SCR)) if (/-folderreadonly/.test(d)) try { chmodSync(join(SCR, d, 'ro'), 0o755); } catch {}
  // A cancel half way: the signal aborts while the folder is written.
  {
    const d = copy(base, 'cancel'); const pre = snap(d); const ac = new AbortController();
    Object.assign(process.env, { PATH: `${bin}:${PATH0}`, RV9_AT: 'checkout-index', RV9_DO: 'sleep 2', RV9_ONCE: join(d, '.git', 'rv9-once'), RV9_BEFORE: '1' });
    const p = stashPart({ dir: d, what: 'unstaged', signal: ac.signal }).then((x) => ({ x }), (e) => ({ e }));
    const iv = setInterval(() => { if (existsSync(join(d, '.git', 'rv9-once'))) { clearInterval(iv); setTimeout(() => ac.abort(), 300); } }, 20);
    const { x, e } = await p; process.env.PATH = PATH0; delete process.env.RV9_AT; rmSync(join(d, '.git', 'rv9-once'), { force: true });
    ok('race cancel while the folder is written: stash-kept (made) or made', (e && e.code === 'stash-kept') || !!x, e && `${e.code} ${e.cause}`);
    const back = sh(d, 'stash', 'list', '--format=%H').trim();
    ok('race cancel: the stash is there', back.split('\n').filter(Boolean).length === 1);
    note(`cancel half way: ${e ? `${e.code} part ${e.part} cause ${e.cause}` : 'it finished first'}`);
  }
  // Two at once: the staged part and the unstaged part asked together.
  {
    const d = copy(base, 'two'); const pre = snap(d);
    const [x, y] = await Promise.all([stashPart({ dir: d, what: 'staged' }).catch((e) => e), stashPart({ dir: d, what: 'unstaged' }).catch((e) => e)]);
    ok('two at once: both made, one after the other', !!x.hash && !!y.hash, `${x.code || 'ok'} ${y.code || 'ok'}`);
    if (x.hash && y.hash) {
      await stashPop({ dir: d, hash: x.hash }); await stashPop({ dir: d, hash: y.hash });
      const back = snap(d);
      ok('two at once: popped in turn, everything back', !diffMaps(pre.f, back.f).length && !diffMaps(pre.i, back.i).length, [...diffMaps(pre.f, back.f), ...diffMaps(pre.i, back.i)].join('; '));
    }
  }
};
S.many = async () => {
  const src = repo((d) => { for (let i = 0; i < 5000; i++) w(d, `m/${i % 50}/f${i}.txt`, `${i}\n`); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'base'); for (let i = 0; i < 5000; i++) w(d, `m/${i % 50}/f${i}.txt`, `${i}\nchanged\n`); sh(d, 'add', 'm/1', 'm/2'); });
  for (const what of ['staged', 'unstaged']) {
    const t = Date.now();
    await attack('5000 files', src, what, null, { made: true });
    note(`5000 files ${what}: stash, checks and pop took ${((Date.now() - t) / 1000).toFixed(1)} s`);
  }
  const d = copy(src, 'time'); const t = Date.now(); await stashPart({ dir: d, what: 'unstaged' }); note(`5000 files: the unstaged part alone took ${((Date.now() - t) / 1000).toFixed(1)} s`);
};

console.log(`git ${sh(SCR, 'version').trim()}; scratch ${SCR}`);
for (const [k, fn] of Object.entries(S)) {
  if (ONLY.length && !ONLY.includes(k)) continue;
  console.log(`── ${k}`);
  try { await fn(); } catch (e) { fail++; fails.push(`${k} threw ${e.stack}`); console.log(`FAIL  ${k} threw ${e.stack}`); }
}
console.log(`\n${pass} ok, ${fail} failed, ${notes.length} notes`);
if (!KEEP) rmSync(SCR, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
