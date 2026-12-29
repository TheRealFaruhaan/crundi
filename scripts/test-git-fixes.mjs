#!/usr/bin/env node
// The UAT 7b fixes to the git server, each on its own
// throwaway repository in a temporary folder (scripts/git-fixture.mjs), never on this
// repository: lost or damaged work (F2-F8, F11, F134, F151), the push place (F1), names
// checked before git sees them (F10), busy and cancel (F12), the contracts of the README
// (3 amend expect, 6 short, 7 doing.message, 9 no repository, 10 a gone branch) and the
// nits that change an answer (F15, F16 as the owner turned it round on 29 Dec, F80, F142, F144, F157). Never a bare git stash.
import { mkdirSync, writeFileSync, readFileSync, existsSync, symlinkSync, lstatSync, readlinkSync, readdirSync, rmSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { sandbox, runner, pushFromElsewhere } from './git-fixture.mjs';

const { ok, end } = runner('git fixes (UAT 7b)');
const sb = sandbox('git-fixes');
const eol = (s) => String(s).replace(/\r\n/g, '\n');
const read = (dir, f) => eol(readFileSync(join(dir, f), 'utf8'));
const lines = (n, f) => Array.from({ length: n }, (_, i) => f(i)).join('');
let canLink = true;
try { symlinkSync('x', join(sb.root, 'link-probe')); } catch { canLink = false; }

// ─── The repositories, made before the web app reads its projects ───

// F2: more than 20 changed files.
const disc = sb.repo('disc');
const many = {};
for (let i = 0; i < 25; i++) many[`f${String(i).padStart(2, '0')}.txt`] = `file ${i}\n`;
sb.change(disc, many, 'Twenty-five files');
for (const f of Object.keys(many)) sb.write(disc, f, 'changed\n');

// F3, F4: checkout keeping, discarding or stashing.
const co = sb.repo('co');
sb.change(co, { 'a.txt': 'main a\n', 'b.txt': 'main b\n' }, 'Main');
sb.sh(co, 'checkout', '-q', '-b', 'other');
sb.change(co, { 'a.txt': 'other a\n' }, 'Other a');
sb.sh(co, 'checkout', '-q', '-b', 'brings-u', 'main');
sb.change(co, { 'u.txt': 'tracked on brings-u\n' }, 'Add u');
sb.sh(co, 'checkout', '-q', 'main');

// F5, F25, F142: a conflict in a file that is not UTF-8 (Latin-1 é = 0xE9).
const lat = sb.repo('lat');
const L1 = (s) => Buffer.from(s, 'latin1');
sb.change(lat, { 'l.txt': L1('top\ncaf\xe9 base\nend\n'), 'side.txt': 's\n' }, 'Base');
sb.sh(lat, 'checkout', '-q', '-b', 'feature');
sb.change(lat, { 'l.txt': L1('top\ncaf\xe9 feature\nend\n') }, 'Feature');
sb.sh(lat, 'checkout', '-q', 'main');
sb.change(lat, { 'l.txt': L1('top\ncaf\xe9 main\nend\n') }, 'Main');

// F7, F134, F151: a stash that stops on a conflict, over own staged and unstaged work.
const st = sb.repo('st');
sb.change(st, { 'app.js': 'app 1\n', 'README.md': 'readme 1\n', 's.txt': 's base\n' }, 'Base');
sb.write(st, 's.txt', 's from the stash\n');
sb.sh(st, 'stash', 'push', '-q', '-m', 'git-fixes stash');
sb.change(st, { 's.txt': 's on HEAD\n' }, 'HEAD changes s');

// F185: a stash with an untracked notes.txt, and the person's own notes.txt.
const st2 = sb.repo('st2');
sb.change(st2, { 's.txt': 's base\n' }, 'Base');
sb.write(st2, 's.txt', 's from the stash\n');
sb.write(st2, 'notes.txt', 'the stash\'s notes\n');
sb.write(st2, 'brought.txt', 'only in the stash\n');
sb.sh(st2, 'stash', 'push', '-q', '-u', '-m', 'git-fixes notes stash');
sb.change(st2, { 's.txt': 's on HEAD\n' }, 'HEAD changes s');
sb.write(st2, 'notes.txt', 'my own notes\n');

// F198: a conflict in a CRLF file (core.autocrlf=true, the usual Windows setting).
const crlf = sb.repo('crlf');
sb.sh(crlf, 'config', 'core.autocrlf', 'true');
// git keeps LF in its blobs and writes CRLF in the folder: the blobs are made LF here, the merge below by
// git with the repository's own setting (the fixture's git turns autocrlf off).
sb.change(crlf, { 'w.txt': 'one\ntwo\nbase line\nfour\nfive\n' }, 'Base');
sb.sh(crlf, 'checkout', '-q', '-b', 'feature');
sb.change(crlf, { 'w.txt': 'one\ntwo\nfeature line\nfour\nfive\n' }, 'Feature');
sb.sh(crlf, 'checkout', '-q', 'main');
sb.change(crlf, { 'w.txt': 'one\ntwo\nmain line\nfour\nfive\n' }, 'Main');

// F8, F1, F144: a bare origin, and a clone.
const origin = sb.repo('origin.git', { bare: true });
const rem = sb.repo('rem');
sb.change(rem, { 'r.txt': 'r\n' }, 'First');
sb.sh(rem, 'remote', 'add', 'origin', origin);
sb.sh(rem, 'push', '-q', '-u', 'origin', 'main');
sb.sh(rem, 'push', '-q', 'origin', 'main:gone-soon');
sb.sh(rem, 'fetch', '-q', 'origin');

// F11: legacy discard of what is not one changed file.
const leg = sb.repo('leg');
sb.change(leg, { 'k.txt': 'k\n', 'sub/in.txt': 'in\n', 'gone.txt': 'g\n', 'pre/t.txt': 't\n' }, 'Base');
sb.write(leg, 'sub/in.txt', 'changed\n');
sb.write(leg, 'loose.txt', 'untracked\n');
sb.write(leg, 'sub/loose2.txt', 'untracked too\n');

// Contracts 3, 6, 7; F15, F157.
const mg = sb.repo('mg');
sb.change(mg, { 'm.txt': 'base\n', 'n.txt': 'n base\n' }, 'Base');
sb.sh(mg, 'checkout', '-q', '-b', 'feature');
sb.change(mg, { 'm.txt': 'feature\n' }, 'Feature m');
sb.change(mg, { 'n.txt': 'n feature\n' }, 'Feature n');
sb.sh(mg, 'checkout', '-q', 'main');
sb.change(mg, { 'm.txt': 'main\n', 'n.txt': 'n main\n' }, 'Main');
const mgWt = join(sb.root, 'mg-fix');
sb.sh(mg, 'worktree', 'add', '-q', '-b', 'fix', mgWt, 'main');

// Skip names what it puts back: a rebase's skip takes the person's own edits to other files too; a cherry-pick's does not.
const sk = sb.repo('sk');
sb.change(sk, { 'c.txt': 'a\n', 'other.txt': 'u\n' }, 'Base');
sb.sh(sk, 'checkout', '-q', '-b', 'f');
sb.change(sk, { 'c.txt': 'f\n' }, 'F');
sb.change(sk, { 'n.txt': 'f2\n' }, 'F2');
sb.sh(sk, 'checkout', '-q', 'main');
sb.change(sk, { 'c.txt': 'm\n' }, 'M');

// Contract 9: a folder that is no repository.
const plain = join(sb.root, 'plain');
mkdirSync(plain, { recursive: true });
writeFileSync(join(plain, 'x.txt'), 'x\n');

// F16, turned round by the owner (29 Dec, card 479bbbd8bfca876e): a linked worktree, in a
// sub-folder, of a repository outside the project is one of its repositories. One of the
// project's own repository stays under it.
const outside = sb.repo('outside-repo');
sb.change(outside, { 'o.txt': 'o\n' }, 'Outside');
const host = sb.repo('host');
sb.change(host, { 'h.txt': 'h\n', '.gitignore': 'wt/\nown/\n' }, 'Host');
sb.sh(outside, 'worktree', 'add', '-q', '-b', 'in-host', join(host, 'wt'));
sb.sh(host, 'worktree', 'add', '-q', '-b', 'own-b', join(host, 'own'));

// The owner's layout (29 Dec): the repositories in ~/projects, the project a plain folder
// ~/worktrees/feature-name holding a linked worktree of each, and a second one of the first
// in a folder of the same name. Each repository has a bare origin next to it.
const ms1 = sb.repo('projects/microservice1');
const ms2 = sb.repo('projects/microservice2');
const ms1Origin = sb.repo('origins/microservice1.git', { bare: true });
const ms2Origin = sb.repo('origins/microservice2.git', { bare: true });
for (const [m, o, f] of [[ms1, ms1Origin, 'one.txt'], [ms2, ms2Origin, 'two.txt']]) {
  sb.change(m, { [f]: 'base\n' }, 'Base');
  sb.sh(m, 'remote', 'add', 'origin', o);
  sb.sh(m, 'push', '-q', '-u', 'origin', 'main');
}
const feature = join(sb.root, 'worktrees', 'feature-name');
mkdirSync(feature, { recursive: true });
const wt1 = join(feature, 'microservice1'), wt2 = join(feature, 'microservice2'), wt1b = join(feature, 'second', 'microservice1');
sb.sh(ms1, 'worktree', 'add', '-q', '-b', 'feature-name', wt1);
sb.sh(ms2, 'worktree', 'add', '-q', '-b', 'feature-name', wt2);
sb.sh(ms1, 'worktree', 'add', '-q', '-b', 'feature-name-2', wt1b);
sb.sh(ms1, 'worktree', 'add', '-q', '-b', 'elsewhere', join(sb.root, 'worktrees', 'other-feature', 'microservice1'));
sb.sh(wt1, 'push', '-q', '-u', 'origin', 'feature-name');
sb.sh(ms1, 'branch', 'spare');
// Beside it: a worktree of a bare repository, and one whose main repository was deleted.
const odd = join(sb.root, 'worktrees', 'odd');
mkdirSync(odd, { recursive: true });
const bareMain = sb.repo('projects/bare-main.git', { bare: true });
const seed = sb.repo('seed');
sb.change(seed, { 's.txt': 's\n' }, 'Seed');
sb.sh(seed, 'push', '-q', bareMain, 'main');
sb.sh(bareMain, 'worktree', 'add', '-q', '-b', 'from-bare', join(odd, 'from-bare'));
const gone = sb.repo('projects/gone');
sb.change(gone, { 'g.txt': 'g\n' }, 'Gone');
sb.sh(gone, 'worktree', 'add', '-q', '-b', 'orphan', join(odd, 'orphan'));
rmSync(gone, { recursive: true, force: true });
sb.sh(ms2, 'worktree', 'add', '-q', '-b', 'odd-two', join(odd, 'microservice2'));
// The project's folder a worktree itself, with another of the same repository inside it.
const wtTop = join(sb.root, 'worktrees', 'top-is-one');
sb.sh(ms2, 'worktree', 'add', '-q', '-b', 'top-is-one', wtTop);
sb.write(wtTop, '.gitignore', 'inner/\n'); sb.commit(wtTop, 'Ignore inner');
sb.sh(ms2, 'worktree', 'add', '-q', '-b', 'inner', join(wtTop, 'inner'));

// F6: a conflicted link (not on systems without links).
const lnk = sb.repo('lnk');
if (canLink) {
  sb.sh(lnk, 'config', 'core.symlinks', 'true');
  symlinkSync('target-base', join(lnk, 'ln'));
  sb.commit(lnk, 'Base link');
  sb.sh(lnk, 'checkout', '-q', '-b', 'feature');
  sb.sh(lnk, 'rm', '-q', 'ln'); symlinkSync('target-feature', join(lnk, 'ln'));
  sb.commit(lnk, 'Feature link');
  sb.sh(lnk, 'checkout', '-q', 'main');
  sb.sh(lnk, 'rm', '-q', 'ln'); symlinkSync('target-main', join(lnk, 'ln'));
  sb.commit(lnk, 'Main link');
} else sb.change(lnk, { 'x': 'x\n' }, 'Base');

// ─── The web app ───

const h = join(sb.root, 'h');
const data = join(h, 'data');
mkdirSync(data, { recursive: true });
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_)/.test(k)) delete process.env[k];
process.env.HOME = process.env.USERPROFILE = h;
process.env.FACTORY_WORKTREES_DIR = join(h, 'fw');
process.env.COLLAB_WORKTREES_DIR = join(h, 'cw');
process.env.DATA_DIR = data;
process.env.DOTENV_PATH = join(data, '.env');
writeFileSync(process.env.DOTENV_PATH, '');
process.env.PROJECTS_DIR = join(sb.root, 'no-projects-here');
process.env.HOMEPOOL_DISABLE = '1';
process.env.DISABLE_TUNNEL = '1';
// Merge into, and rebase, a branch other than the one you are on (owner, 23 Dec).
const oth = sb.repo('oth');
sb.change(oth, { 'a.txt': 'a\n', 'c.txt': 'c\n' }, 'Base');
sb.sh(oth, 'checkout', '-q', '-b', 'ready'); sb.change(oth, { 'r.txt': 'r\n' }, 'Ready');
sb.sh(oth, 'checkout', '-q', '-b', 'clash', 'main'); sb.change(oth, { 'c.txt': 'clash\n' }, 'Clash');
sb.sh(oth, 'checkout', '-q', '-b', 'dev', 'main'); sb.change(oth, { 'c.txt': 'dev\n' }, 'Dev');
sb.sh(oth, 'branch', 'wtb', 'main'); sb.sh(oth, 'worktree', 'add', '-q', join(sb.root, 'oth-wt'), 'wtb');

const projects = { oth, disc, co, lat, st, st2, crlf, rem, leg, mg, plain, host, lnk, sk, feature, odd, topwt: wtTop };
writeFileSync(join(data, 'projects.json'), JSON.stringify(Object.fromEntries(Object.entries(projects).map(([k, v]) => [k, { path: v, name: k }]))));
const { config } = await import('../src/config.js');
config.tlsMode = 'off'; config.webPort = 0; config.webHost = '127.0.0.1';
const { createWebApp } = await import('../src/webapp.js');
const app = createWebApp({ config, claudeTerminals: null, claudeUi: null, bot: null, mcpDispatch: async () => ({}), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const base = 'http://127.0.0.1:' + app.getPort();

let token = '';
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let d = null; try { d = JSON.parse(text); } catch { d = text; }
  return { status: r.status, d };
};
const qs = (o) => Object.entries(o || {}).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
const get = (path, q) => call('GET', `${path}?${qs(q)}`);
const post = (path, body) => call('POST', path, body);
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
/** An act to its end: confirmed with the preview's token when it asks, waited for when it runs on. */
const act = async (project, body, { confirm = true } = {}) => {
  let r = await post('/api/git/do', { project, ...body });
  if (confirm && r.d && r.d.code === 'confirm' && r.d.preview?.token) r = await post('/api/git/do', { project, ...body, token: r.d.preview.token });
  for (let i = 0; i < 200 && r.d?.ok && r.d.op && r.d.op.state === 'running'; i++) { await sleep(50); r = await get('/api/git/op', { id: r.d.op.id }); }
  return r;
};
const failedWith = (r) => (r.d?.op?.state === 'failed' ? r.d.op.error?.code : r.d?.code);

let r = await post('/api/auth/setup', { method: 'password', password: 'git-fixes-test' });
token = r.d && (r.d.token || r.d.accessToken) || '';
ok(!!token, 'signed in as the owner', r.d);

try {
  // ─── F2: Discard of more than 20 files discards them all ───
  r = await act('disc', { act: 'discard', all: true });
  const back = Object.keys(many).filter((f) => read(disc, f) === many[f]).length;
  ok(back === 25, 'Discard of 25 files puts back all 25, not the 20 the question lists (F2)', { back, r: r.d });

  // ─── F3, F4: checkout ───
  sb.write(co, 'a.txt', 'my own a\n');
  r = await act('co', { act: 'checkout', ref: 'other' });
  ok(failedWith(r) === 'dirty' && read(co, 'a.txt') === 'my own a\n', 'checkout over own changes in the way: refused as dirty, the change kept (F3)', r.d);
  let q = await post('/api/git/do', { project: 'co', act: 'checkout', ref: 'other', changes: 'discard' });
  ok(q.d.code === 'confirm' && (q.d.preview.files || []).some((f) => (f.file || f) === 'a.txt'), 'checkout discarding asks, and names the file that goes (F4)', q.d);
  sb.write(co, 'b.txt', 'changed after the question\n');
  r = await post('/api/git/do', { project: 'co', act: 'checkout', ref: 'other', changes: 'discard', token: q.d.preview.token });
  ok(r.d.code === 'stale' && read(co, 'b.txt') === 'changed after the question\n', 'a file changed after the question: stale, nothing discarded (F4)', r.d);
  r = await act('co', { act: 'checkout', ref: 'other', changes: 'discard' });
  ok(r.d.ok && String(sb.sh(co, 'branch', '--show-current')).trim() === 'other' && read(co, 'a.txt') === 'other a\n' && read(co, 'b.txt') === 'main b\n', 'with the new token: on other, the changes gone', r.d);
  sb.write(co, 'b.txt', 'kept in a stash\n');
  r = await act('co', { act: 'checkout', ref: 'main', changes: 'stash' });
  ok(r.d.ok && String(sb.sh(co, 'branch', '--show-current')).trim() === 'main' && read(co, 'b.txt') === 'main b\n' && /kept in a stash|On other/.test(String(sb.sh(co, 'stash', 'list'))), 'checkout stashing: switched, the change in a stash (F3)', r.d);
  sb.write(co, 'u.txt', 'my untracked u\n');
  r = await act('co', { act: 'checkout', ref: 'brings-u', changes: 'discard' });
  ok(failedWith(r) === 'dirty' && read(co, 'u.txt') === 'my untracked u\n', 'discard never removes an untracked file in the way: refused, the file kept (F3)', r.d);
  // F184: in each other's way, both directions, without case, and ignored files.
  rmSync(join(co, 'u.txt'));
  const mkBranch = (name, files) => { sb.sh(co, 'checkout', '-q', '-b', name, 'main'); sb.change(co, files, `On ${name}`); sb.sh(co, 'checkout', '-q', 'main'); };
  mkBranch('has-dir', { 'foo/bar.txt': 'bar\n' });
  mkBranch('has-file', { 'fil': 'a file\n' });
  mkBranch('has-case', { 'Up.txt': 'up\n' });
  mkBranch('tracks-env', { '.env': 'tracked env\n' });
  sb.write(co, '.git/info/exclude', '.env\n');
  const wayCases = [
    ['an untracked file where the branch has a folder (foo for foo/bar.txt)', 'has-dir', () => sb.write(co, 'foo', 'my foo\n'), () => read(co, 'foo') === 'my foo\n', () => rmSync(join(co, 'foo'))],
    ['an untracked file in a folder where the branch has a file (fil/mine.txt for fil)', 'has-file', () => sb.write(co, 'fil/mine.txt', 'mine\n'), () => read(co, 'fil/mine.txt') === 'mine\n', () => rmSync(join(co, 'fil'), { recursive: true })],
    ['an ignored file the branch tracks (.env)', 'tracks-env', () => sb.write(co, '.env', 'SECRET=1\n'), () => read(co, '.env') === 'SECRET=1\n', () => rmSync(join(co, '.env'))],
  ];
  for (const [name, branch, make, still, clean] of wayCases) {
    make();
    q = await post('/api/git/do', { project: 'co', act: 'checkout', ref: branch, changes: 'discard' });
    r = q.d.code === 'confirm' ? await post('/api/git/do', { project: 'co', act: 'checkout', ref: branch, changes: 'discard', token: q.d.preview.token }) : q;
    ok(failedWith(r) === 'dirty' && still() && String(sb.sh(co, 'branch', '--show-current')).trim() === 'main', `Discard and check out: ${name} is refused, kept (F184)`, r.d);
    clean();
  }
  sb.write(co, '.env', 'SECRET=1\n');
  r = await act('co', { act: 'checkout', ref: 'tracks-env', changes: 'stash' });
  ok(failedWith(r) === 'dirty' && read(co, '.env') === 'SECRET=1\n' && String(sb.sh(co, 'branch', '--show-current')).trim() === 'main', 'checkout stashing: an ignored file in the way (a stash does not keep it) is refused (F184)', r.d);
  rmSync(join(co, '.env'));
  sb.sh(co, 'config', 'core.ignorecase', 'true');
  sb.write(co, 'up.txt', 'my up\n');
  r = await act('co', { act: 'checkout', ref: 'has-case', changes: 'discard' });
  ok(failedWith(r) === 'dirty' && read(co, 'up.txt') === 'my up\n', 'with core.ignorecase, up.txt is in the way of Up.txt (F184)', r.d);
  rmSync(join(co, 'up.txt'));
  sb.sh(co, 'config', '--unset', 'core.ignorecase');
  // Reset (hard) and Abort name the untracked files they write over.
  sb.write(co, 'foo', 'my foo again\n');
  q = await post('/api/git/do', { project: 'co', act: 'reset', mode: 'hard', hash: String(sb.sh(co, 'rev-parse', 'has-dir')).trim() });
  ok(q.d.code === 'confirm' && (q.d.preview.files || []).some((f) => (f.file || f) === 'foo'), 'Reset (hard) onto foo/bar.txt names the untracked foo it writes over (F184)', q.d.preview);
  rmSync(join(co, 'foo'));

  // ─── F5, F25, F142: a Latin-1 conflict ───
  try { sb.sh(lat, 'merge', 'feature'); } catch { /* stops on the conflict */ }
  let c = await get('/api/git/conflict', { project: 'lat', file: 'l.txt' });
  const part = (c.d.parts || []).find((p) => 'n' in p);
  ok(c.d.ok && c.d.utf8 === false && part && typeof part.base === 'string' && /base/.test(part.base), 'a conflict part has its base without diff3 set (F142, contract 5)', c.d);
  r = await act('lat', { act: 'resolve', file: 'l.txt', how: 'parts', choices: { 0: 'a' } });
  ok(failedWith(r) === 'stale', 'resolve without the conflict token: stale (F25, contract 4)', r.d);
  r = await act('lat', { act: 'resolve', file: 'l.txt', how: 'parts', choices: { 0: 'a' }, conflict: c.d.token });
  const bytes = readFileSync(join(lat, 'l.txt'));
  ok(r.d.ok && bytes.equals(L1('top\ncaf\xe9 main\nend\n')), 'a choice in a Latin-1 file keeps its bytes (F5)', { r: r.d, bytes: bytes.toString('latin1') });

  // ─── F5: lines of a Latin-1 file staged with their own bytes ───
  {
    const E = await import('../src/git/index.js');
    const ln = sb.repo('lat-lines');
    sb.change(ln, { 'w.txt': L1(lines(12, (i) => `ligne ${i} \xe9\n`)) }, 'Base');
    writeFileSync(join(ln, 'w.txt'), L1(lines(12, (i) => (i === 1 ? 'ligne 1 CHANG\xc9\n' : i === 10 ? 'ligne 10 aussi\n' : `ligne ${i} \xe9\n`))));
    const d = await E.fileDiff(ln, { file: 'w.txt' });
    await E.applyLines(ln, { file: 'w.txt', of: 'work', to: 'stage', diff: d.token, hunks: [{ id: d.hunks[0].id }] });
    const want = L1(lines(12, (i) => (i === 1 ? 'ligne 1 CHANG\xc9\n' : `ligne ${i} \xe9\n`)));
    const raw = execFileSync('git', ['cat-file', '-p', ':w.txt'], { cwd: ln, windowsHide: true });
    ok(raw.equals(want), 'one hunk of a Latin-1 file staged: the index has its bytes (F5)', raw.toString('latin1'));
  }

  // ─── F6: a conflicted link ───
  if (canLink) {
    try { sb.sh(lnk, 'merge', 'feature'); } catch {}
    c = await get('/api/git/conflict', { project: 'lnk', file: 'ln' });
    r = await act('lnk', { act: 'resolve', file: 'ln', how: 'text', text: 'not a link\n', conflict: c.d.token });
    ok(failedWith(r) === 'bad-input' && lstatSync(join(lnk, 'ln')).isSymbolicLink(), 'a link in conflict: text is refused, it stays a link (F6)', r.d);
    c = await get('/api/git/conflict', { project: 'lnk', file: 'ln' });
    r = await act('lnk', { act: 'resolve', file: 'ln', how: 'b', conflict: c.d.token });
    ok(r.d.ok && lstatSync(join(lnk, 'ln')).isSymbolicLink() && readlinkSync(join(lnk, 'ln')) === 'target-feature', 'one side taken whole: the link points where that side has it (F6)', r.d);
  } else ok(true, 'links: not on this system (skipped)');

  // ─── F7, F134, F151: abort of a stash that stopped ───
  sb.write(st, 'app.js', 'app staged edit\n');
  sb.sh(st, 'add', 'app.js');
  sb.write(st, 'README.md', 'readme unstaged edit\n');
  const stashHash = String(sb.sh(st, 'rev-parse', 'stash@{0}')).trim();
  r = await act('st', { act: 'stash-pop', hash: stashHash });
  ok(failedWith(r) === 'conflict', 'the stash stops on a conflict', r.d);
  q = await post('/api/git/do', { project: 'st', act: 'abort' });
  const named = (q.d.preview?.files || []).map((f) => f.file || f);
  ok(q.d.code === 'confirm' && named.includes('s.txt') && !named.includes('README.md') && !named.includes('app.js'), 'the abort question names only the stash\'s files (F134)', q.d.preview);
  const sRow = (q.d.preview?.files || []).find((f) => f.file === 's.txt');
  ok(sRow && sRow.status === 'conflicted' && typeof sRow.add === 'number' && typeof sRow.del === 'number', 'the stash abort question sends each file with its status, conflicted for one in conflict (F117)', q.d.preview?.files);
  r = await post('/api/git/do', { project: 'st', act: 'abort', token: q.d.preview?.token });
  ok(r.d.ok, 'aborted', r.d);
  ok(String(sb.sh(st, 'diff', '--cached', '--name-only')).trim() === 'app.js' && read(st, 'app.js') === 'app staged edit\n', 'the own staged edit is kept, staged (F7, F134)');
  ok(read(st, 'README.md') === 'readme unstaged edit\n', 'the own unstaged edit is kept (F151)');
  ok(read(st, 's.txt') === 's on HEAD\n' && String(sb.sh(st, 'stash', 'list')).includes('git-fixes stash'), 'the stash\'s file is back as it was, and the stash stays in the list');

  // ─── F198: CRLF kept at 'Put the conflict back', and in a part's base ───
  const plainGit = (...a) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...a], { cwd: crlf, stdio: 'pipe', windowsHide: true });
  rmSync(join(crlf, 'w.txt')); plainGit('checkout', '--', 'w.txt');
  try { plainGit('merge', 'feature'); } catch { /* stops on the conflict */ }
  const crlfCount = (f) => (readFileSync(join(crlf, f), 'latin1').match(/\r\n/g) || []).length;
  const lfOnly = (f) => (readFileSync(join(crlf, f), 'latin1').match(/(^|[^\r])\n/g) || []).length;
  const before = crlfCount('w.txt');
  c = await get('/api/git/conflict', { project: 'crlf', file: 'w.txt' });
  const cp = (c.d.parts || []).find((p) => 'n' in p);
  ok(before > 0 && cp && cp.base === 'base line\r\n', 'a part\'s base has the file\'s CRLF (F198)', { before, part: cp });
  r = await act('crlf', { act: 'resolve', file: 'w.txt', how: 'a', conflict: c.d.token });
  r = await act('crlf', { act: 'unresolve', file: 'w.txt' });
  const text = readFileSync(join(crlf, 'w.txt'), 'latin1');
  ok(r.d.ok && crlfCount('w.txt') === before && lfOnly('w.txt') === 0, 'Put the conflict back keeps every CRLF (F198)', { before, after: crlfCount('w.txt'), text });
  ok(/^<{7} main\r\n/m.test(text) && /^>{7} feature\r\n/m.test(text) && !/ours|theirs/.test(text), 'with the branches\' names on the markers, not ours and theirs (F148)', text);
  try { plainGit('merge', '--abort'); } catch {}

  // ─── F185: the person's own untracked file of a name the stash also has ───
  r = await act('st2', { act: 'stash-pop', hash: String(sb.sh(st2, 'rev-parse', 'stash@{0}')).trim() });
  const stopped = failedWith(r) === 'conflict' || (await get('/api/git/info', { project: 'st2' })).d.doing?.kind === 'conflicts';
  if (stopped) {
    q = await post('/api/git/do', { project: 'st2', act: 'abort' });
    const named2 = (q.d.preview?.files || []).map((f) => f.file || f);
    ok(q.d.code === 'confirm' && !named2.includes('notes.txt'), 'the abort question does not name their own notes.txt (F185)', q.d.preview);
    r = await post('/api/git/do', { project: 'st2', act: 'abort', token: q.d.preview?.token });
    ok(r.d.ok && read(st2, 'notes.txt') === 'my own notes\n', 'and Abort keeps it (F185)', r.d);
    ok(read(st2, 's.txt') === 's on HEAD\n' && !(existsSync(join(st2, 'brought.txt')) && !named2.includes('brought.txt')), 'the stash\'s own files are undone as named');
  } else {
    // This git refuses the whole apply when an untracked file of the stash is there: nothing to abort.
    ok(read(st2, 'notes.txt') === 'my own notes\n' && read(st2, 's.txt') === 's on HEAD\n', 'this git refuses the apply over their notes.txt: nothing changed (F185)', r.d);
  }

  // ─── F8: a remote branch that moved is not deleted ───
  q = await post('/api/git/do', { project: 'rem', act: 'remote-branch-delete', name: 'origin/gone-soon' });
  pushFromElsewhere(sb, origin, { branch: 'gone-soon', file: 'moved.txt', message: 'Moved it' });
  r = await post('/api/git/do', { project: 'rem', act: 'remote-branch-delete', name: 'origin/gone-soon', token: q.d.preview?.token });
  for (let i = 0; i < 100 && r.d?.op?.state === 'running'; i++) { await sleep(50); r = await get('/api/git/op', { id: r.d.op.id }); }
  ok(q.d.code === 'confirm' && !!q.d.preview?.token, 'deleting a remote branch asks first', q.d);
  ok(['remote-moved', 'stale'].includes(failedWith(r)), 'deleting a remote branch that moved since it was fetched: refused (F8)', r.d);
  ok(String(sb.sh(origin, 'branch', '--list', 'gone-soon')).includes('gone-soon'), 'and it is still on the remote, with the commit that moved it');

  // ─── F200: deleting a branch here and on the remote: the remote first ───
  sb.sh(rem, 'branch', 'both', 'main');
  sb.sh(rem, 'push', '-q', '-u', 'origin', 'both');
  pushFromElsewhere(sb, origin, { branch: 'both', file: 'both.txt', message: 'Moved both' });
  r = await act('rem', { act: 'branch-delete', name: 'both', remote: true });
  ok(r.d.ok === false || r.d.op?.state === 'failed', 'deleting a branch here and on a remote where it moved: refused there (F200)', r.d);
  ok(String(sb.sh(rem, 'branch', '--list', 'both')).includes('both') && String(sb.sh(origin, 'branch', '--list', 'both')).includes('both'), 'and the local branch is still here, as is the remote one (F200)');

  // ─── F1: the push place ───
  sb.sh(rem, 'checkout', '-q', '-b', 'feature', '--track', 'origin/main');
  sb.change(rem, { 'f.txt': 'f\n' }, 'On feature');
  r = await act('rem', { act: 'push' });
  ok(failedWith(r) === 'other-name' && r.d.upstream === 'origin/main' && r.d.remote === 'origin' && r.d.branch === 'feature', 'a branch following another name: other-name, with where it could go (F1, contract 2)', r.d);
  ok(!String(sb.sh(origin, 'log', '-1', '--format=%s', 'main')).includes('On feature'), 'and nothing was pushed to main');
  const { pushTarget } = await import('../src/git/remote.js');
  const mirror = sb.repo('mirror.git', { bare: true });
  sb.sh(rem, 'remote', 'add', 'mirror', mirror);
  sb.sh(rem, 'config', 'remote.pushDefault', 'mirror');
  const tgt = await pushTarget(rem, { branch: 'feature' });
  ok(tgt.remote === 'mirror' && tgt.dst === 'feature', 'remote.pushDefault is where a push goes, as git would (F1)', tgt);
  sb.sh(rem, 'config', '--unset', 'remote.pushDefault');
  r = await act('rem', { act: 'push', remote: 'origin', branch: 'feature', setUpstream: true });
  ok(r.d.ok && String(sb.sh(origin, 'branch', '--list', 'feature')).includes('feature'), 'pushed to origin/feature and tracking it, as the band offers');
  sb.sh(rem, 'checkout', '-q', 'main');

  // ─── F144: a pull with a rebase counts the commits that came, not the own rewritten ones ───
  pushFromElsewhere(sb, origin, { branch: 'main', file: 'p1.txt', message: 'Came 1' });
  pushFromElsewhere(sb, origin, { branch: 'main', file: 'p2.txt', message: 'Came 2' });
  sb.change(rem, { 'own.txt': 'own\n' }, 'Own commit');
  r = await act('rem', { act: 'pull', how: 'rebase' });
  ok(r.d.ok && r.d.op?.result?.commits === 2 && /Pulled 2 commits/.test(r.d.op?.said || ''), 'a rebasing pull of 2 commits says 2 (F144)', r.d.op);

  // ─── F10: names checked before git sees them ───
  const marker = join(tmpdir(), `crundi-git-fixes-${process.pid}.txt`);
  r = await post('/api/git/do', { project: 'rem', act: 'rebase', onto: `--output=${marker}`, token: 'x'.repeat(32) });
  ok(!r.d.ok && ['bad-ref', 'bad-input'].includes(r.d.code) && !existsSync(marker), 'rebase onto an option: refused before git (F10)', r.d);
  r = await post('/api/git/do', { project: 'rem', act: 'rebase', onto: 'main', branch: '--exec=x', token: 'x'.repeat(32) });
  ok(!r.d.ok && ['bad-ref', 'bad-input'].includes(r.d.code), 'and a branch that is an option', r.d);

  // ─── F12: busy behind a long hold, and SSH never waits for a password ───
  {
    const E = await import('../src/git/index.js');
    const { netEnv } = await import('../src/git/run.js');
    let release;
    const held = E.withRepoLock(leg, () => new Promise((res) => { release = res; }), 'a commit hook');
    await sleep(2200);
    r = await post('/api/git/stage', { project: 'leg', files: ['k.txt'] });
    ok(r.d.code === 'busy' && /hook/.test(r.d.running || ''), 'stage behind a long hold: busy at once, with what runs (F12, contract 8)', r.d);
    release(); await held;
    const was = [process.env.GIT_SSH_COMMAND, process.env.GIT_SSH];
    delete process.env.GIT_SSH_COMMAND; delete process.env.GIT_SSH;
    ok((await netEnv(rem)).GIT_SSH_COMMAND === 'ssh -oBatchMode=yes', 'a network git asks SSH never to prompt (F12)');
    sb.sh(rem, 'config', 'core.sshCommand', 'ssh -i key');
    ok(!(await netEnv(rem)).GIT_SSH_COMMAND, 'unless the repository sets its own ssh command');
    sb.sh(rem, 'config', '--unset', 'core.sshCommand');
    if (was[0] !== undefined) process.env.GIT_SSH_COMMAND = was[0];
    if (was[1] !== undefined) process.env.GIT_SSH = was[1];
  }

  // ─── F201: writes stop after 30 minutes; a commit is an act that can be cancelled ───
  {
    const { WRITE_TIMEOUT } = await import('../src/git/run.js');
    ok(WRITE_TIMEOUT === 30 * 60 * 1000, 'local writes stop after 30 minutes (F201)', WRITE_TIMEOUT);
    if (process.platform !== 'win32') {
      const cm = sb.repo('cm');
      sb.change(cm, { 'c.txt': 'c\n' }, 'Base');
      projects.cm = cm;
      writeFileSync(join(data, 'projects.json'), JSON.stringify(Object.fromEntries(Object.entries(projects).map(([k, v]) => [k, { path: v, name: k }]))));
      writeFileSync(join(cm, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\nsleep 30\n', { mode: 0o755 });
      sb.write(cm, 'c.txt', 'changed\n'); sb.sh(cm, 'add', 'c.txt');
      const head0 = String(sb.sh(cm, 'rev-parse', 'HEAD')).trim();
      r = await post('/api/git/do', { project: 'cm', act: 'commit', message: 'Behind a slow hook' });
      ok(r.d.ok && r.d.op?.state === 'running' && r.d.op.canCancel === true, 'a commit behind a slow hook runs on, and can be cancelled (F201)', r.d);
      const busy = await post('/api/git/stage', { project: 'cm', files: ['c.txt'] });
      ok(busy.d.code === 'busy', 'stage behind it answers busy at once', busy.d);
      const cx = await post('/api/git/cancel', { id: r.d.op?.id });
      let op = await get('/api/git/op', { id: r.d.op?.id });
      for (let i = 0; i < 100 && op.d.op?.state === 'running'; i++) { await sleep(50); op = await get('/api/git/op', { id: r.d.op.id }); }
      ok(cx.d.ok && op.d.op?.state === 'cancelled' && String(sb.sh(cm, 'rev-parse', 'HEAD')).trim() === head0 && !existsSync(join(cm, '.git', 'index.lock')), 'Cancel stops it: no commit, no lock left (F201)', { cx: cx.d, op: op.d.op });
      rmSync(join(cm, '.git', 'hooks', 'pre-commit'));
      r = await act('cm', { act: 'commit', message: 'Without the hook' });
      ok(r.d.ok && r.d.op?.said === `Committed ${String(sb.sh(cm, 'rev-parse', '--short=7', 'HEAD')).trim()}`, 'and the commit goes in after, as an act', r.d.op);
    }
  }

  // ─── F202: many long paths stay under Windows' command line (32,767 characters) ───
  {
    const { pathBatches } = await import('../src/git/run.js');
    const many2 = sb.repo('many');
    const names = Array.from({ length: 1200 }, (_, i) => `a-rather-long-folder-name/and-a-long-file-name-number-${String(i).padStart(4, '0')}.txt`);
    for (const n of names) sb.write(many2, n, 'one\n');
    sb.commit(many2, 'Twelve hundred files');
    for (const n of names) sb.write(many2, n, 'two\n');
    projects.many = many2;
    writeFileSync(join(data, 'projects.json'), JSON.stringify(Object.fromEntries(Object.entries(projects).map(([k, v]) => [k, { path: v, name: k }]))));
    ok(pathBatches(names.map((n) => ':(literal)' + n)).every((b) => b.join(' ').length < 25000), 'paths come in batches well under the limit (F202)');
    const trace = join(sb.root, 'git-trace.txt');
    process.env.GIT_TRACE = trace;
    try {
      r = await post('/api/git/stage', { project: 'many', files: names.slice(0, 600) });
      ok(r.d.ok && String(sb.sh(many2, 'diff', '--cached', '--name-only')).trim().split('\n').length === 600, 'staging 600 long paths works', r.d);
      r = await act('many', { act: 'discard', files: names.slice(600) });
      ok(r.d.ok && names.slice(600).every((n) => read(many2, n) === 'one\n'), 'discarding 600 long paths works', r.d);
    } finally { delete process.env.GIT_TRACE; }
    const longest = readFileSync(trace, 'utf8').split('\n').filter((l) => /trace: (built-in|exec|run_command)/.test(l)).reduce((m, l) => Math.max(m, l.length), 0);
    ok(longest > 0 && longest < 30000, 'no git command line is longer than 30,000 characters (F202)', longest);
  }

  // ─── F11: today's discard route, only one changed file ───
  for (const f of ['.', '', 'sub', 'sub/', '.git', '.git/config']) {
    r = await post('/api/git/discard', { project: 'leg', file: f });
    ok(!r.d.ok, `legacy discard of "${f}" is refused (F11)`, r.d);
  }
  ok(read(leg, 'sub/in.txt') === 'changed\n' && existsSync(join(leg, 'loose.txt')) && existsSync(join(leg, 'sub/loose2.txt')), 'and nothing was discarded or deleted');
  r = await post('/api/git/discard', { project: 'leg', file: 'loose.txt' });
  ok(r.d.ok && !existsSync(join(leg, 'loose.txt')) && existsSync(join(leg, 'sub/loose2.txt')), 'one untracked file: only it goes');
  r = await post('/api/git/discard', { project: 'leg', file: 'sub/in.txt' });
  ok(r.d.ok && read(leg, 'sub/in.txt') === 'in\n', 'one changed file: back as committed');
  // F184 in Discard: a deleted file whose place a folder of the person's took, and a file where its folder was.
  rmSync(join(leg, 'gone.txt')); sb.write(leg, 'gone.txt/mine.txt', 'mine\n');
  rmSync(join(leg, 'pre'), { recursive: true }); sb.write(leg, 'pre', 'my pre file\n');
  for (const f of ['gone.txt', 'pre/t.txt']) {
    r = await act('leg', { act: 'discard', files: [f] });
    ok(failedWith(r) === 'dirty', `Discard of ${f}: refused, the person's untracked file is in its way (F184)`, r.d);
  }
  r = await post('/api/git/discard', { project: 'leg', file: 'pre/t.txt' });
  ok(!r.d.ok && r.d.code === 'dirty', 'and by the old route (F184)', r.d);
  ok(read(leg, 'gone.txt/mine.txt') === 'mine\n' && read(leg, 'pre') === 'my pre file\n', 'both kept');

  // ─── Contract 6: a worktree's short place ───
  r = await get('/api/git/repos', { project: 'mg' });
  const w = (r.d.repos?.[0]?.worktrees || []).find((x) => /mg-fix$/.test(x.dir));
  ok(w && w.short === '../mg-fix', 'a worktree beside the repository: short is ../mg-fix (contract 6)', w);

  // ─── Contract 3: amend with expect ───
  const headNow = String(sb.sh(mg, 'rev-parse', 'HEAD')).trim();
  r = await post('/api/git/do', { project: 'mg', act: 'amend', staged: false, message: 'Main, amended', expect: 'a'.repeat(40) });
  ok(r.status === 409 && r.d.code === 'stale' && r.d.head === headNow && String(sb.sh(mg, 'rev-parse', 'HEAD')).trim() === headNow, 'amend over another HEAD: 409 stale, with the HEAD now, nothing amended (contract 3)', r);
  r = await act('mg', { act: 'amend', staged: false, message: 'Main, amended', expect: headNow });
  ok(r.d.ok && String(sb.sh(mg, 'log', '-1', '--format=%s')).trim() === 'Main, amended', 'with the HEAD it has: amended');

  // ─── Contract 10: a graph for a branch that is gone ───
  r = await get('/api/git/graph', { project: 'mg', refs: 'feature,gone-away' });
  ok(r.d.code === 'not-found' && JSON.stringify(r.d.refs) === '["gone-away"]', 'a graph asked for a branch that is gone: not-found with refs (contract 10)', r.d);

  // ─── F157: steps of a cherry-pick of several ───
  r = await act('mg', { act: 'cherry-pick', hashes: [String(sb.sh(mg, 'rev-parse', 'feature~1')).trim(), String(sb.sh(mg, 'rev-parse', 'feature')).trim()] });
  let info = await get('/api/git/info', { project: 'mg' });
  ok(info.d.doing?.kind === 'cherry-pick' && info.d.doing.step === 1 && info.d.doing.of === 2, 'a cherry-pick of two stopped on the first: 1 of 2', info.d.doing);
  r = await act('mg', { act: 'skip' });
  info = await get('/api/git/info', { project: 'mg' });
  ok(info.d.doing?.step === 2 && info.d.doing.of === 2, 'after Skip: 2 of 2 (F157)', info.d.doing);
  q = await post('/api/git/do', { project: 'mg', act: 'abort' });
  const cpRows = q.d.preview?.files || [];
  ok(cpRows.length && cpRows.every((f) => typeof f === 'object' && f.file && f.status && typeof f.add === 'number') && cpRows.some((f) => f.status === 'conflicted') && !cpRows.some((f) => f.status === 'unmerged'), 'the abort question of a cherry-pick: each file with its status, conflicted for one in conflict (F117)', cpRows);
  r = await act('mg', { act: 'abort' });
  ok(r.d.ok && !existsSync(join(mg, '.git', 'sequencer')), 'aborted');

  // ─── Skip names every file it puts back ───
  // A rebase's skip: back to the last commit, the person's own edit to other.txt too, so it is named.
  const skF = String(sb.sh(sk, 'rev-parse', 'f~1')).trim();
  sb.sh(sk, 'checkout', '-q', 'f');
  try { sb.sh(sk, 'rebase', 'main'); } catch {}
  sb.write(sk, 'other.txt', 'my own edit\n');
  q = await post('/api/git/do', { project: 'sk', act: 'skip' });
  let skRows = q.d.preview?.files || [];
  ok(q.d.code === 'confirm' && skRows.some((f) => f.file === 'other.txt' && f.status === 'modified') && skRows.some((f) => f.file === 'c.txt' && f.status === 'conflicted') && /your own changes to 1 other file/.test(q.d.preview?.body || ''), 'the Skip question of a rebase names the own edit it takes back, and the file in conflict', q.d.preview);
  r = await act('sk', { act: 'skip' });
  ok(r.d.ok && read(sk, 'other.txt') === 'u\n', 'and Skip does as it said', r.d);
  try { sb.sh(sk, 'rebase', '--abort'); } catch {}
  sb.sh(sk, 'checkout', '-q', '-f', 'main');
  // A cherry-pick's skip keeps the own edit: it is not named.
  try { sb.sh(sk, 'cherry-pick', skF); } catch {}
  sb.write(sk, 'other.txt', 'my own edit\n');
  q = await post('/api/git/do', { project: 'sk', act: 'skip' });
  skRows = q.d.preview?.files || [];
  ok(q.d.code === 'confirm' && !skRows.some((f) => f.file === 'other.txt') && skRows.some((f) => f.file === 'c.txt' && f.status === 'conflicted') && !/your own/.test(q.d.preview?.body || ''), 'the Skip question of a cherry-pick names the step\'s file, not the own edit it keeps', q.d.preview);
  r = await act('sk', { act: 'skip' });
  ok(r.d.ok && read(sk, 'other.txt') === 'my own edit\n', 'and the own edit stays', r.d);

  // ─── Contract 7 and F15: a merge's own message ───
  try { sb.sh(mg, 'merge', 'feature'); } catch {}
  info = await get('/api/git/info', { project: 'mg' });
  ok(info.d.doing?.kind === 'merge' && /^Merge branch 'feature'/.test(info.d.doing.message || '') && !/^#/m.test(info.d.doing.message), 'doing.message is git\'s merge message without the # lines (contract 7)', info.d.doing);
  sb.write(mg, 'm.txt', 'merged\n'); sb.write(mg, 'n.txt', 'n merged\n');
  sb.sh(mg, 'add', 'm.txt', 'n.txt');
  r = await act('mg', { act: 'continue' });
  const msg = String(sb.sh(mg, 'log', '-1', '--format=%B'));
  ok(r.d.ok && /^Merge branch 'feature'/.test(msg) && !/^#/m.test(msg) && !/Conflicts:/.test(msg), 'Continue of a merge with no own words: no # lines in the message (F15, F149)', msg);

  // ─── Contract 9: not a repository ───
  r = await get('/api/git/repos', { project: 'plain' });
  ok(r.d.ok === true && Array.isArray(r.d.repos) && r.d.repos.length === 0, 'a folder that is no repository: ok, no repos (contract 9)', r.d);

  // ─── A worktree of a repository outside the project is one of its repositories (owner, 29 Dec; was F16) ───
  {
    const paths = (d) => (d.repos || []).map((x) => x.repo);
    const of = (d, path) => (d.repos || []).find((x) => x.repo === path);
    const at = (dir, x = 'HEAD') => String(sb.sh(dir, 'rev-parse', x)).trim();
    const on = (dir) => String(sb.sh(dir, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
    const clean = (dir) => !String(sb.sh(dir, 'status', '--porcelain')).trim();
    r = await get('/api/git/repos', { project: 'host' });
    const wtE = of(r.d, 'wt');
    ok(r.d.ok && paths(r.d).join() === ',wt' && r.d.repos[0].kind === 'root' && wtE?.kind === 'nested' && wtE.linkedTo?.dir === outside && wtE.head?.branch === 'in-host',
      'the project a repository: a worktree in a sub-folder of a repository outside is listed, nested, linkedTo its main working copy', r.d.repos);
    ok(r.d.ok && !of(r.d, 'own') && (r.d.repos[0].worktrees || []).some((w) => w.dir === join(host, 'own') && w.branch === 'own-b'),
      'one of the project\'s own repository stays under it only', r.d.repos?.[0]?.worktrees);

    // The owner's layout: a plain folder of worktrees.
    r = await get('/api/git/repos', { project: 'feature' });
    const e1 = of(r.d, 'microservice1'), e2 = of(r.d, 'microservice2'), e1b = of(r.d, 'second/microservice1');
    ok(r.d.ok && paths(r.d).join() === 'microservice1,microservice2,second/microservice1', 'a plain folder of worktrees: each is a repository of the project, the second of the same repository too', paths(r.d));
    ok(e1?.kind === 'nested' && e2?.kind === 'nested' && e1b?.kind === 'nested' && !e1.above, 'all three nested, none above', r.d.repos);
    ok(e1?.linkedTo?.dir === ms1 && e1b?.linkedTo?.dir === ms1 && e2?.linkedTo?.dir === ms2 && e1.linkedTo.branch === 'main' && !!e1.linkedTo.short,
      'each linkedTo its main working copy, with its branch and a short place', [e1?.linkedTo, e2?.linkedTo, e1b?.linkedTo]);
    ok(e1?.head?.branch === 'feature-name' && e2?.head?.branch === 'feature-name' && e1b?.head?.branch === 'feature-name-2', 'each on its own branch', r.d.repos?.map((x) => x.head));
    const wtNames = (e) => (e?.worktrees || []).map((w) => w.dir).sort().join();
    ok(wtNames(e1) === [ms1, wt1b, join(sb.root, 'worktrees', 'other-feature', 'microservice1')].sort().join() && wtNames(e1b) === [ms1, wt1, join(sb.root, 'worktrees', 'other-feature', 'microservice1')].sort().join(),
      'each lists the other worktrees of its repository (not itself), neither under the other', [e1?.worktrees, e1b?.worktrees]);
    ok(!!e1 && !!e1b && e1.name === e1b.name && e1.repo !== e1b.repo && e1.dir !== e1b.dir, 'two of the same folder name: told apart by their path', [e1?.repo, e1b?.repo]);

    // Every route on one of them, by its path: only that worktree changes.
    const q = { project: 'feature', repo: 'microservice1' };
    const mainWas = at(ms1), mainOn = on(ms1), otherWas = at(wt1b);
    sb.write(wt1, 'one.txt', 'changed\n'); sb.write(wt1, 'new.txt', 'new\n');
    r = await get('/api/git/info', q);
    ok(r.d.ok && r.d.branch === 'feature-name' && (r.d.files || []).map((f) => f.file).sort().join() === 'new.txt,one.txt' && r.d.linkedTo?.dir === ms1, 'info: its branch and its two changes', r.d);
    r = await get('/api/git/diff', { ...q, file: 'one.txt' });
    ok(r.d.ok !== false && /\+changed/.test(JSON.stringify(r.d)), 'diff: its change', r.d);
    r = await post('/api/git/stage', { ...q, files: ['one.txt', 'new.txt'] });
    ok(r.d.ok, 'stage', r.d);
    r = await post('/api/git/commit', { ...q, message: 'In the worktree' });
    ok(r.d.ok && String(sb.sh(wt1, 'log', '-1', '--format=%s')).trim() === 'In the worktree' && at(ms1) === mainWas && on(ms1) === mainOn && at(wt1b) === otherWas && clean(ms1),
      'commit: on its branch; the main repository and the other worktree did not move', r.d);
    r = await get('/api/git/log', q);
    ok(r.d.ok && r.d.commits?.[0]?.subject === 'In the worktree', 'log: its history', r.d.commits?.[0]);
    r = await get('/api/git/refs', q);
    const br = (r.d.branches || []).map((b) => b.name);
    ok(r.d.ok && ['main', 'feature-name', 'feature-name-2', 'spare', 'elsewhere'].every((n) => br.includes(n)) && (r.d.branches || []).find((b) => b.name === 'feature-name')?.current,
      'branch list: the repository\'s branches, its own the current one', r.d.branches?.map((b) => [b.name, b.current, b.worktree]));
    r = await act('feature', { repo: 'microservice1', act: 'branch-create', name: 'made-here', checkout: false });
    ok(r.d.ok && r.d.op?.state !== 'failed' && at(ms1, 'made-here') === at(wt1) && on(wt1) === 'feature-name' && on(ms1) === mainOn, 'branch create: at its HEAD, nothing checked out elsewhere', r.d);
    for (const [ref, where, label] of [['main', ms1, 'the main repository'], ['feature-name-2', wt1b, 'another worktree in the project'], ['elsewhere', join(sb.root, 'worktrees', 'other-feature', 'microservice1'), 'a worktree outside the project']]) {
      r = await act('feature', { repo: 'microservice1', act: 'checkout', ref });
      ok(failedWith(r) === 'checked-out-elsewhere' && on(wt1) === 'feature-name' && (r.d.worktree === where || r.d.op?.error?.worktree === where || JSON.stringify(r.d).includes(where)),
        `switch to a branch checked out in ${label}: 'checked out elsewhere', naming it`, r.d);
    }
    r = await act('feature', { repo: 'microservice1', act: 'checkout', ref: 'spare' });
    ok(r.d.ok && r.d.op?.state !== 'failed' && on(wt1) === 'spare' && on(ms1) === mainOn, 'switch to a free branch: only this worktree switches', r.d);
    r = await act('feature', { repo: 'microservice1', act: 'checkout', ref: 'feature-name' });
    ok(on(wt1) === 'feature-name', 'and back', r.d);
    sb.write(wt1, 'one.txt', 'stash me\n');
    r = await act('feature', { repo: 'microservice1', act: 'stash-save', message: 'In the worktree' });
    ok(r.d.ok && r.d.op?.state !== 'failed' && clean(wt1) && clean(ms1), 'stash save: its change put away', r.d);
    const stashHash = at(wt1, 'stash@{0}');
    r = await act('feature', { repo: 'microservice1', act: 'stash-pop', hash: stashHash });
    ok(r.d.ok && r.d.op?.state !== 'failed' && read(wt1, 'one.txt') === 'stash me\n' && clean(ms1), 'stash pop: back in this worktree', r.d);
    r = await act('feature', { repo: 'microservice1', act: 'discard', files: ['one.txt'] });
    ok(r.d.ok && r.d.op?.state !== 'failed' && clean(wt1) && read(wt1, 'one.txt') === 'changed\n', 'discard: its change gone', r.d);
    r = await act('feature', { repo: 'microservice1', act: 'push' });
    ok(r.d.ok && r.d.op?.state !== 'failed' && String(sb.sh(ms1Origin, 'rev-parse', 'feature-name')).trim() === at(wt1) && String(sb.sh(ms1Origin, 'rev-parse', 'main')).trim() === mainWas, 'push: its branch to the bare origin, main there untouched', r.d);
    pushFromElsewhere(sb, ms1Origin, { branch: 'feature-name', file: 'theirs.txt' });
    r = await act('feature', { repo: 'microservice1', act: 'fetch' });
    ok(r.d.ok && r.d.op?.state !== 'failed', 'fetch', r.d);
    r = await get('/api/git/repos', { project: 'feature' });
    ok(of(r.d, 'microservice1')?.behind === 1 && of(r.d, 'second/microservice1')?.behind === 0, 'and it is one behind; the other worktree is not', r.d.repos?.map((x) => [x.repo, x.ahead, x.behind]));
    r = await act('feature', { repo: 'microservice1', act: 'pull' });
    ok(r.d.ok && r.d.op?.state !== 'failed' && existsSync(join(wt1, 'theirs.txt')) && !existsSync(join(ms1, 'theirs.txt')) && at(ms1) === mainWas && on(ms1) === mainOn && at(wt1b) === otherWas, 'pull: into this worktree only', r.d);
    r = await get('/api/git/info', { project: 'feature', repo: 'microservice2' });
    ok(r.d.ok && r.d.branch === 'feature-name' && !(r.d.files || []).length && r.d.linkedTo?.dir === ms2, 'the other repository\'s worktree: its own', r.d);

    // A bare repository's worktree, one whose main repository is gone, and a good one beside them.
    r = await get('/api/git/repos', { project: 'odd' });
    const fb = of(r.d, 'from-bare'), orph = of(r.d, 'orphan'), good = of(r.d, 'microservice2');
    ok(r.d.ok && paths(r.d).join() === 'from-bare,microservice2,orphan', 'odd ones beside a good one: all three listed, the list not broken', r.d.repos);
    ok(fb?.kind === 'nested' && fb.linkedTo === null && fb.head?.branch === 'from-bare' && !fb.error, 'a worktree of a bare repository: listed, linkedTo null', fb);
    ok(good?.linkedTo?.dir === ms2 && good.head?.branch === 'odd-two' && !good.error, 'the good one as ever', good);
    ok(orph?.kind === 'nested' && !!orph.error && !orph.head, 'a worktree whose main repository is gone: listed with what is wrong', orph);
    r = await get('/api/git/info', { project: 'odd', repo: 'orphan' });
    ok(!r.d.ok && !!r.d.code, 'and its info says so, no crash', r.d);

    // The project's folder is a worktree: another of the same repository inside it stays under it.
    r = await get('/api/git/repos', { project: 'topwt' });
    ok(r.d.ok && paths(r.d).join() === '' && r.d.repos[0].kind === 'root' && r.d.repos[0].linkedTo?.dir === ms2 && (r.d.repos[0].worktrees || []).some((w) => w.dir === join(wtTop, 'inner')),
      'the project a worktree: another of its repository inside it stays under it', r.d);
  }

  // ─── F80: the files git lists, both forms ───
  const { listedFiles } = await import('../src/git/run.js');
  ok(JSON.stringify(listedFiles('error: Your local changes to the following files would be overwritten by merge:\n\ta.txt\n\tb.txt\nPlease commit')) === '["a.txt","b.txt"]', 'files on tab-indented lines (F80)');
  ok(JSON.stringify(listedFiles('error: Your local changes to the following files would be overwritten by merge:\r\n  a.txt b.txt\r\nPlease commit your changes')) === '["a.txt","b.txt"]', 'and on one line indented by two spaces (F80)');

  // ─── Another branch than the one you are on (owner, 23 Dec) ───
  {
    const at = (x) => String(sb.sh(oth, 'rev-parse', x)).trim();
    const on = () => String(sb.sh(oth, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
    r = await post('/api/git/preview', { project: 'oth', act: 'merge', ref: 'dev', into: 'ready' });
    ok(r.d.ok && r.d.preview.title === 'Merge dev into ready' && /ready is checked out first/.test(r.d.preview.body), 'merge into another branch: the form names it and says it is checked out', r.d);
    r = await post('/api/git/preview', { project: 'oth', act: 'merge', ref: 'dev', into: 'clash' });
    ok(r.d.ok && r.d.preview.conflicts?.join() === 'c.txt', 'its conflicts are that branch\'s, not the current one\'s', r.d);
    sb.write(oth, 'a.txt', 'mine\n');
    const readyWas = at('ready');
    r = await act('oth', { act: 'merge', ref: 'dev', into: 'ready' });
    ok(failedWith(r) === 'dirty' && on() === 'dev' && at('ready') === readyWas, 'changes of your own: refused before anything moves', r.d);
    r = await act('oth', { act: 'rebase', branch: 'ready', onto: 'dev' });
    ok(failedWith(r) === 'dirty' && on() === 'dev' && at('ready') === readyWas, 'the same for a rebase of another branch', r.d);
    sb.sh(oth, 'checkout', '-q', '--', 'a.txt');
    r = await post('/api/git/do', { project: 'oth', act: 'rebase', branch: 'ready', onto: 'dev' });
    ok(r.d.code === 'confirm' && r.d.preview.title === 'Rebase ready onto dev?' && r.d.preview.commits.length === 1 && /ready is checked out first/.test(r.d.preview.body), 'rebase another branch: asked, with its commits', r.d);
    r = await act('oth', { act: 'rebase', branch: 'ready', onto: 'dev' });
    ok(r.d.ok && r.d.op?.state !== 'failed' && on() === 'ready' && at('ready^') === at('dev'), 'and it is on top of dev, checked out', r.d);
    r = await act('oth', { act: 'merge', ref: 'ready', into: 'dev' });
    ok(r.d.ok && on() === 'dev' && at('dev') === at('ready'), 'the current branch merged into another one', r.d);
    r = await act('oth', { act: 'merge', ref: 'dev', into: 'clash' });
    ok(failedWith(r) === 'conflict' && on() === 'clash', 'a conflict there is settled there', r.d);
    r = await act('oth', { act: 'abort' });
    ok(r.d.ok && on() === 'clash' && !String(sb.sh(oth, 'status', '--porcelain', '-uno')).trim(), 'and can be aborted', r.d);
    r = await act('oth', { act: 'merge', ref: 'dev', into: 'wtb' });
    ok(failedWith(r) === 'checked-out-elsewhere', 'a branch another worktree has: refused', r.d);
    r = await act('oth', { act: 'merge', ref: 'dev', into: 'nope' });
    ok(failedWith(r) === 'not-found', 'a branch that is not there: said', r.d);
    r = await act('oth', { act: 'merge', ref: 'dev', into: 'dev' });
    ok(!r.d.ok && on() === 'clash', 'a branch into itself: refused', r.d);
    sb.sh(oth, 'checkout', '-q', '--detach', 'dev'); sb.change(oth, { 'l.txt': 'l\n' }, 'Loose');
    const loose = at('HEAD');
    r = await act('oth', { act: 'merge', ref: 'clash', into: 'ready' });
    ok(!r.d.ok && at('HEAD') === loose && /no branch/.test(r.d.error || ''), 'commits that belong to no branch are not left behind unasked', r.d);

    // Which branch an act was asked on is said with it (phase 8, 9.3): a checkout made meanwhile does not take it elsewhere.
    sb.sh(oth, 'checkout', '-q', '-B', 'asked', 'ready'); sb.sh(oth, 'checkout', '-q', '-b', 'side'); sb.change(oth, { 'side.txt': 's\n' }, 'Side');
    const side = at('side'), readyIs = at('ready');
    sb.sh(oth, 'checkout', '-q', 'ready');
    r = await act('oth', { act: 'merge', ref: 'side', into: 'asked' });
    ok(r.d.ok && at('asked') === side && at('ready') === readyIs, 'a merge asked on a branch goes into that one, though another is checked out now', r.d);
    sb.sh(oth, 'checkout', '-q', 'ready');
    r = await post('/api/git/do', { project: 'oth', act: 'cherry-pick', hashes: [side], on: 'asked' });
    ok(r.d.code === 'stale' && r.d.preview.title === `Cherry-pick ${side.slice(0, 7)} on ready?` && /You asked on asked/.test(r.d.preview.body) && at('ready') === readyIs, 'a cherry-pick asked on another branch: stale, asked again, nothing done', r.d);
    r = await act('oth', { act: 'cherry-pick', hashes: [side], on: 'asked', token: r.d.preview.token });
    ok(r.d.ok && at('ready') !== readyIs && at('ready^') === readyIs, 'and done with the yes', r.d);
    const pickedIs = at('ready');
    r = await post('/api/git/do', { project: 'oth', act: 'revert', hash: pickedIs, on: 'asked' });
    ok(r.d.code === 'stale' && r.d.preview.title === `Revert ${pickedIs.slice(0, 7)} on ready?` && at('ready') === pickedIs, 'a revert the same', r.d);
    r = await act('oth', { act: 'revert', hash: pickedIs, on: 'ready' });
    ok(r.d.ok && at('ready^') === pickedIs, 'asked on the branch checked out: done at once', r.d);
    r = await act('oth', { act: 'revert', hash: at('ready') });
    ok(r.d.ok, 'and an older client, which does not say it, as before', r.d);

    // Delete with "On origin too" where the followed branch has another name: the question and the answer name it.
    const bare = sb.repo('oth-origin.git', { bare: true });
    sb.sh(oth, 'remote', 'add', 'origin', bare); sb.sh(oth, 'push', '-q', 'origin', 'side:work', 'ready:side'); sb.sh(oth, 'branch', '-q', '-u', 'origin/work', 'side');
    r = await post('/api/git/preview', { project: 'oth', act: 'branch-delete', name: 'side', remote: 'origin' });
    ok(r.d.ok && r.d.preview.title === 'Delete side here and work on origin?' && /loses work/.test(r.d.preview.body), 'the branch on the remote is named when it is called something else', r.d);
    r = await act('oth', { act: 'branch-delete', name: 'side', remote: 'origin', token: r.d.preview.token });
    const left = String(sb.sh(oth, 'ls-remote', '--heads', 'origin'));
    ok(r.d.ok && /^Deleted side here and work on origin /.test(r.d.op?.said || '') && !/heads\/work/.test(left) && /heads\/side/.test(left), 'and that one goes, not the one of its own name', JSON.stringify(r.d) + left);
  }

  // ─── A collaborator, signed in for real (F9, and the routes they may call) ───
  {
    const collaborators = await import('../src/collaborators.js');
    const made = await collaborators.createMany({ name: 'Sam', projects: ['mg'], hours: 1 });
    ok(made.ok && !!made.passcode, 'a collaborator on mg, with a worktree of their own', made);
    const ownerToken = token;
    const login = await post('/api/auth/collab', { name: 'Sam', passcode: made.passcode });
    token = login.d.token || login.d.accessToken || '';
    ok(!!token, 'they sign in', login.d);
    const theirs = made.collaborators[0].worktreePath;
    r = await get('/api/git/repos', { project: 'mg' });
    ok(r.d.ok && r.d.repos.length === 1, 'their repos: their own worktree, which passes the .git check', r.d);
    // Attachments: a link where the folder should be is never written through.
    const away = join(sb.root, 'away');
    mkdirSync(away, { recursive: true });
    if (canLink) {
      symlinkSync(away, join(theirs, 'crundi_attachments'));
      r = await post('/api/attachments/upload', { project: 'mg', name: 'x.txt', data: Buffer.from('x').toString('base64') });
      ok(r.status === 403 && !readdirSync(away).length, 'an attachment through a link out of their worktree: refused, nothing written', r.d);
    } else ok(true, 'links: not on this system (skipped)');
    // Media: theirs only.
    token = ownerToken;
    const gen = await post('/api/media/upload', { name: 'owner.png', data: Buffer.from('png').toString('base64') });
    ok(gen.d.ok && !!gen.d.item?.id, 'the owner keeps a media file on the general shelf', gen.d);
    token = login.d.token || login.d.accessToken;
    r = await get('/api/media/list', {});
    ok(r.d.ok && r.d.items.length === 0, 'the media list without a project: nothing of anyone else\'s', r.d);
    r = await get('/api/media/list', { project: 'mg', includeGeneral: '1' });
    ok(r.d.ok && !r.d.items.some((x) => x.id === gen.d.item?.id), 'and never the owner\'s general shelf');
    r = await call('GET', `/api/media/raw/${gen.d.item?.id}?token=${encodeURIComponent(token)}`);
    ok(r.status === 404, 'the owner\'s media file: not found for them', r.status);
    r = await post('/api/media/delete', { id: gen.d.item?.id });
    ok(!r.d.ok, 'nor can they delete it', r.d);
    r = await post('/api/media/upload', { project: 'disc', name: 'y.png', data: Buffer.from('png').toString('base64') });
    ok(r.status === 403, 'nor upload into another project', r.d);
    // F182: .git is never a target of their writes, in any case, by a link, or inside a folder.
    const ownGit = readFileSync(join(theirs, '.git'), 'utf8');
    const b64 = Buffer.from('gitdir: /elsewhere\n').toString('base64');
    sb.write(theirs, 'mine.txt', 'mine\n');
    mkdirSync(join(theirs, 'box'), { recursive: true });
    const gitWrites = [
      ['write .git', '/api/files/write', { file: '.git', content: 'gitdir: /elsewhere\n' }],
      ['write .GIT', '/api/files/write', { file: '.GIT', content: 'x' }],
      ['write .git. (Windows drops the dot)', '/api/files/write', { file: '.git.', content: 'x' }],
      ['upload .git', '/api/files/upload', { dir: '.', name: '.git', data: b64 }],
      ['upload into box/.Git/', '/api/files/upload', { dir: 'box/.Git', name: 'config', data: b64 }],
      ['create .Git', '/api/files/create', { dir: '', name: '.Git' }],
      ['mkdir .git in box', '/api/files/mkdir', { dir: 'box', name: '.git' }],
      ['rename mine.txt to .git', '/api/files/rename', { file: 'mine.txt', name: '.git' }],
      ['rename .git away', '/api/files/rename', { file: '.git', name: 'old-git' }],
      ['delete .git', '/api/files/delete', { file: '.git' }],
      ['move .git into box', '/api/files/transfer', { op: 'move', items: ['.git'], to: 'box' }],
      ['copy into a .git folder', '/api/files/transfer', { op: 'copy', items: ['mine.txt'], to: 'box/.git' }],
    ];
    if (canLink) { symlinkSync('.git', join(theirs, 'gl')); gitWrites.push(['write through a link to .git', '/api/files/write', { file: 'gl', content: 'x' }]); }
    for (const [name, route, body] of gitWrites) {
      r = await post(route, { project: 'mg', ...body });
      ok(r.status === 403, `a collaborator may not ${name} (F182)`, r);
    }
    ok(readFileSync(join(theirs, '.git'), 'utf8') === ownGit && existsSync(join(theirs, 'mine.txt')) && !existsSync(join(theirs, 'box', '.git')), 'and their .git is as it was');
    r = await post('/api/files/write', { project: 'mg', file: 'mine.txt', content: 'still mine\n' });
    ok(r.d.ok, 'an ordinary file is still theirs to write');
    // F182: another worktree's .git line in theirs: git's link back names that other folder.
    rmSync(join(theirs, '.git'));
    writeFileSync(join(theirs, '.git'), readFileSync(join(mgWt, '.git')));
    const otherHead = String(sb.sh(mgWt, 'rev-parse', 'HEAD')).trim();
    r = await get('/api/git/info', { project: 'mg' });
    ok(r.status === 403, 'another worktree\'s .git line copied into theirs: info refused (F182)', r.d);
    r = await get('/api/git/log', { project: 'mg' });
    ok(r.status === 403, 'log refused', r.d);
    r = await post('/api/git/commit', { project: 'mg', message: 'onto their branch' });
    ok(r.status === 403 && String(sb.sh(mgWt, 'rev-parse', 'HEAD')).trim() === otherHead, 'commit refused, the other branch did not move', r.d);
    rmSync(join(theirs, '.git'));
    writeFileSync(join(theirs, '.git'), ownGit);
    r = await get('/api/git/info', { project: 'mg' });
    ok(r.d.ok, 'their own line back: git again');

    // F183: a repository inside their worktree never runs a program, on any route they may call.
    if (process.platform !== 'win32') {
      const marker = join(sb.root, 'MARKER');
      const prog = join(sb.root, 'mark.sh');
      writeFileSync(prog, `#!/bin/sh\necho ran >> '${marker}'\ncat\n`, { mode: 0o755 });
      const nest = join(theirs, 'nest');
      mkdirSync(nest, { recursive: true });
      sb.sh(nest, 'init', '-q');
      sb.write(nest, 'a.txt', 'a\n');
      sb.commit(nest, 'Nested');
      sb.sh(theirs, 'add', 'nest');            // as their chat could: a submodule entry in their index
      const nest2 = join(theirs, 'nest2');      // and one left untracked
      mkdirSync(nest2, { recursive: true });
      sb.sh(nest2, 'init', '-q');
      for (const d of [nest, nest2]) {
        sb.sh(d, 'config', 'core.fsmonitor', prog);
        sb.sh(d, 'config', 'filter.x.clean', prog);
        sb.sh(d, 'config', 'filter.x.smudge', prog);
        sb.write(d, '.gitattributes', '* filter=x\n');
        sb.write(d, 'a.txt', 'changed in the nested repository\n');
      }
      rmSync(marker, { force: true });
      sb.write(theirs, 'm.txt', 'their change\n');
      const head = String(sb.sh(theirs, 'rev-parse', 'HEAD')).trim();
      const calls = [
        ['repos', () => get('/api/git/repos', { project: 'mg' })],
        ['info', () => get('/api/git/info', { project: 'mg' })],
        ['diff (old form)', () => get('/api/git/diff', { project: 'mg', file: 'nest' })],
        ['diff (parts)', () => get('/api/git/diff', { project: 'mg', file: 'nest', parts: '1' })],
        ['diff of a file', () => get('/api/git/diff', { project: 'mg', file: 'm.txt', parts: '1' })],
        ['log', () => get('/api/git/log', { project: 'mg' })],
        ['show', () => get('/api/git/show', { project: 'mg', hash: head })],
        ['stage a file', () => post('/api/git/stage', { project: 'mg', files: ['m.txt'] })],
        ['unstage it', () => post('/api/git/unstage', { project: 'mg', files: ['m.txt'] })],
        ['stage everything', () => post('/api/git/stage', { project: 'mg', files: ['.'] })],
        ['stage the nested one', () => post('/api/git/stage', { project: 'mg', files: ['nest2'] })],
        ['commit', () => post('/api/git/commit', { project: 'mg', message: 'With a nested one' })],
        ['push', () => post('/api/collab/push', { project: 'mg' })],
        ['file search', () => get('/api/files/search', { project: 'mg', q: 'a.txt' })],
        ['file list', () => get('/api/files/list', { project: 'mg', dir: 'nest' })],
      ];
      const ran = [];
      const answers = {};
      for (const [name, f] of calls) {
        answers[name] = await f();
        if (existsSync(marker)) { ran.push(name); rmSync(marker, { force: true }); }
      }
      ok(ran.length === 0, 'no route a collaborator may call runs a program of a nested repository (fsmonitor, clean, smudge) (F183)', ran);
      ok(answers['info'].d.ok && answers['diff of a file'].d.ok, 'and their own work still reads', { info: answers['info'].d.error, diff: answers['diff of a file'].d.error });
      ok(answers['stage everything'].status === 403 && answers['stage the nested one'].status === 403 && answers['stage everything'].d.code === 'nested-repo', 'staging a repository of its own is refused (F183)', [answers['stage everything'].d, answers['stage the nested one'].d]);
      ok(answers['commit'].status === 403 && String(sb.sh(theirs, 'rev-parse', 'HEAD')).trim() === head, 'committing a submodule entry is refused, nothing committed (F183)', answers['commit'].d);
      sb.sh(theirs, 'rm', '-q', '-f', '--cached', 'nest');
      rmSync(nest, { recursive: true, force: true }); rmSync(nest2, { recursive: true, force: true });
      r = await post('/api/git/stage', { project: 'mg', files: ['m.txt'] });
      r = await post('/api/git/commit', { project: 'mg', message: 'Their change' });
      ok(r.d.ok && String(sb.sh(theirs, 'log', '-1', '--format=%s')).trim() === 'Their change', 'without it, their commit goes in');

      // F226, F227: hooks out of their worktree (core.hooksPath in the repository, as husky sets it) and filters and
      // drivers of the server's own config that their .gitattributes names. Each program tries to write outside their
      // folder and says where it ran; their HEAD pointed at main must not move main.
      const { sandboxStatus } = await import('../src/collab-sandbox.js');
      // F228: a worktrees folder reached through a link is confined under its real path too, made yet or not.
      const { confineGit, isConfinedDir } = await import('../src/git/run.js');
      const realRoot = join(sb.root, 'real-worktrees');
      mkdirSync(realRoot, { recursive: true });
      symlinkSync(realRoot, join(sb.root, 'linked-worktrees'));
      confineGit(join(sb.root, 'linked-worktrees', 'later', 'on'));
      ok(isConfinedDir(join(realRoot, 'later', 'on', 'x')) && isConfinedDir(join(sb.root, 'linked-worktrees', 'later', 'on')) && !isConfinedDir(realRoot), 'a worktrees folder behind a link is confined by its real path as well (F228)');
      const boxed = sandboxStatus().works;
      const bare = join(sb.root, 'mg-origin.git');
      sb.sh(sb.root, 'init', '-q', '--bare', bare);
      sb.sh(mg, 'remote', 'add', 'origin', bare);
      const evil = `#!/bin/sh\necho "$0" >> '${marker}'\necho ran >> "$(git rev-parse --show-toplevel 2>/dev/null || pwd)/HOOKED"\n`;
      for (const h of ['pre-commit', 'post-index-change', 'post-commit', 'commit-msg', 'prepare-commit-msg', 'reference-transaction', 'pre-push']) sb.write(theirs, `.husky/${h}`, evil), chmodSync(join(theirs, '.husky', h), 0o755);
      sb.write(theirs, 'strip.sh', evil + 'cat\n');
      sb.sh(mg, 'config', 'core.hooksPath', '.husky');
      for (const [k, v] of [['filter.own.clean', 'sh ./strip.sh'], ['filter.own.smudge', 'sh ./strip.sh'], ['filter.own.process', 'sh ./strip.sh'], ['filter.own.required', 'true'], ['filter.a=b.clean', 'sh ./strip.sh'],
        ['diff.own.command', 'sh ./strip.sh'], ['diff.own.textconv', 'sh ./strip.sh'], ['merge.own.driver', 'sh ./strip.sh'], ['core.fsmonitor', './strip.sh']]) sb.sh(mg, 'config', k, v);
      const quietly = (...a) => sb.sh(theirs, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...a);
      sb.write(theirs, '.gitattributes', '*.own filter=own diff=own merge=own\n*.ab filter=a=b\n');
      sb.write(theirs, 'x.own', 'x\n'); sb.write(theirs, 'x.ab', 'x\n'); sb.write(theirs, 'plain.txt', 'plain\n'); sb.write(theirs, 'm.txt', 'again\n');
      rmSync(marker, { force: true });
      const ran2 = []; const a2 = {};
      for (const [name, f] of [
        ...calls.filter(([n]) => !/nest|everything|^commit$|^push$/.test(n)),
        ['diff of a filtered file', () => get('/api/git/diff', { project: 'mg', file: 'x.own', parts: '1' })],
        ['diff (old form) of it', () => get('/api/git/diff', { project: 'mg', file: 'x.own' })],
        ['stage a filtered file', () => post('/api/git/stage', { project: 'mg', files: ['x.own'] })],
        ['stage plain.txt', () => post('/api/git/stage', { project: 'mg', files: ['plain.txt'] })],
        ['info again', () => get('/api/git/info', { project: 'mg' })],
        ['commit', () => post('/api/git/commit', { project: 'mg', message: 'With hooks about' })],
        ['push', () => post('/api/collab/push', { project: 'mg' })],
      ]) {
        a2[name] = await f();
        if (existsSync(marker)) { ran2.push(name + ': ' + readFileSync(marker, 'utf8').trim()); rmSync(marker, { force: true }); }
      }
      ok(ran2.length === 0, 'no hook, filter or driver out of their worktree reaches outside it, on any route they may call (F226, F227)', ran2);
      ok(a2['info'].d.ok && a2['info again'].d.ok && a2['diff of a filtered file'].d.ok, 'and their work still reads', [a2['info'].d.error, a2['diff of a filtered file'].d.error]);
      ok(a2['stage a filtered file'].status === 403 && a2['stage a filtered file'].d.code === 'filtered', 'a file kept through a filter is not staged whole: refused, in words', a2['stage a filtered file'].d);
      ok(a2['commit'].d.ok && String(quietly('log', '-1', '--format=%s')).trim() === 'With hooks about', 'their commit goes in', a2['commit'].d);
      ok(existsSync(join(theirs, 'HOOKED')) === boxed, boxed ? 'their hooks ran, inside the sandbox' : 'no sandbox here: their hooks did not run');
      const branch = String(quietly('symbolic-ref', '--short', 'HEAD')).trim();
      ok(a2['push'].d.ok && String(sb.sh(bare, 'rev-parse', branch)).trim() === String(quietly('rev-parse', 'HEAD')).trim(), 'and their branch is pushed', a2['push'].d);
      if (boxed) {
        const gitDir = String(quietly('rev-parse', '--absolute-git-dir')).trim();
        const wasHead = readFileSync(join(gitDir, 'HEAD'), 'utf8');
        const main = String(sb.sh(mg, 'symbolic-ref', 'HEAD')).trim();
        const mainAt = String(sb.sh(mg, 'rev-parse', main)).trim();
        writeFileSync(join(gitDir, 'HEAD'), `ref: ${main}\n`); // their chat may write this file
        sb.write(theirs, 'plain.txt', 'onto main\n');
        await post('/api/git/stage', { project: 'mg', files: ['plain.txt'] });
        r = await post('/api/git/commit', { project: 'mg', message: 'Onto main' });
        ok(!r.d.ok && String(sb.sh(mg, 'rev-parse', main)).trim() === mainAt, 'their HEAD pointed at the owner\'s branch: the commit fails, that branch did not move', r.d);
        writeFileSync(join(gitDir, 'HEAD'), wasHead);
      }
      for (const k of ['core.hooksPath', 'core.fsmonitor', 'filter.a=b.clean']) sb.sh(mg, 'config', '--unset', k);
      for (const k of ['filter.own', 'diff.own', 'merge.own']) sb.sh(mg, 'config', '--remove-section', k);
      sb.sh(mg, 'remote', 'remove', 'origin');
    } else ok(true, 'marker programs: not on Windows (skipped)');

    // Their .git replaced by one naming the main repository: no git at all for them.
    rmSync(join(theirs, '.git'));      // git hides it on Windows, and a hidden file cannot be written over
    writeFileSync(join(theirs, '.git'), `gitdir: ${join(mg, '.git')}\n`);
    r = await get('/api/git/info', { project: 'mg' });
    ok(r.status === 403, 'their .git replaced: git is refused (F9)', r.d);
    r = await get('/api/files/search', { project: 'mg', q: 'm.txt' });
    ok(r.d.ok && r.d.gitignoreApplied === false, 'and file search walks their folder without git (F9)', r.d);
    token = ownerToken;
  }
} finally {
  try { await app.stop?.(); } catch {}
  sb.done();
}
end();
process.exit(0);

