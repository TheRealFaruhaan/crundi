/**
 * The Git tab, web (docs/build/redesign-7b.md 1.1, 3.4, 5, G5 and G6): app/vendor/crundi-diff.js, app/vendor/crundi-git.js
 * and src/design-system/git.css, drawn as mockups/git-redesign.html: the diff view, the data layer, the graph's rows and,
 * mounted in a page, the tab's screens of step A (G1 to G11, G15 to G18).
 *
 *   1. Pure, in Node: changed words, git's patch to the 3.4 shape (CRLF kept), two texts to it (CRLF against LF is not
 *      a change), the rows and changes of both layouts, and a patch of chosen lines applied by git itself to a
 *      throwaway repository (LF and CRLF; never this repository).
 *   2. The data layer against a stub apiFetch: a same answer emits nothing; only a repository whose rev moved, and is
 *      on view, is asked for info; no timer while hidden or out of sight; one request at a time; git and git-op
 *      events; do, ask, do again with the token, and stale; the older server's routes (no repo sent), its diff built
 *      here and its flat history; the commit text per repository; folds per project.
 *   3. The graph's rows: lanes, bends with one rounded corner, the dot, HEAD's ring, the three sets of sizes
 *      (scripts/fixtures/git/geometry.json), lanes past the most drawn at 40%.
 *   4. In a headless browser (skipped, loudly, when the machine has none): the diff view at 390, 700 and 1280 and in a
 *      367 panel; side by side only where wide, scrolled together; only rows in view drawn on a long diff; changed
 *      words; click, Shift-click, Ctrl-click, hold and drag on touch; every state; nothing changes while idle and no
 *      animation; until the person chooses, side by side from 900 and unified below. Then the mounted tab at 1920,
 *      700 and 390 and in a 420 panel: repositories, changes, a diff beside the list or on its own screen with Back,
 *      the graph and a commit's details, the branch list with create, the stashes, a conflict, menus by keyboard, an
 *      ask; nothing written by a same answer, nothing moving while still. GIT_UI_SHOTS=<folder> keeps a picture of each.
 *
 * Fixtures: the server's own, scripts/fixtures/git/ and scripts/fixtures/git-graph/ (one-merge for the graph).
 * Windows-safe: files read are normalised \r\n -> \n; HOME and USERPROFILE point at a temp folder; git runs with
 * GIT_CONFIG_GLOBAL and GIT_CONFIG_SYSTEM at an empty file; temp folders go with retries.
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-git-ui-'));
const realHome = process.env.HOME;
const realUserProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');

const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
// The server's own fixtures (scripts/fixtures/git/, written from the real routes by scripts/gen-git-fixtures), under the
// names this test has always used; the graph is one of the shapes in scripts/fixtures/git-graph/, as the route sends it.
const FXDIR = ['scripts', 'fixtures', 'git'];
const ALIAS = { 'diff-eol': 'diff-crlf', conflict: 'conflict-text', 'confirm-discard': 'do-confirm' };
const fx = (name) => {
  if (name === 'graph-merge') {
    const g = JSON.parse(read('scripts', 'fixtures', 'git-graph', 'one-merge.json'));
    return { ok: true, rev: 'rev-g1', cursor: null, total: g.rows.length, flat: false, rows: g.rows };
  }
  return JSON.parse(read(...FXDIR, (ALIAS[name] || name) + '.json'));
};
const fxui = fx;
let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail ? '\n       ' + String(detail).split('\n').join('\n       ') : '')); }
}
const J = (x) => JSON.stringify(x);

// ─── Loading the two scripts outside a browser ──────────────────────────
function fakeStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), _m: m };
}
function loadScripts() {
  const listeners = {};
  const document = {
    visibilityState: 'visible',
    addEventListener: (n, f) => { (listeners[n] = listeners[n] || []).push(f); },
    removeEventListener: (n, f) => { listeners[n] = (listeners[n] || []).filter((x) => x !== f); },
    fire: (n) => (listeners[n] || []).forEach((f) => f()),
  };
  const win = { localStorage: fakeStorage(), document, setTimeout, clearTimeout, confirm: () => true };
  win.window = win;
  const c = vm.createContext(win);
  vm.runInContext(read('app', 'vendor', 'crundi-diff.js'), c, { filename: 'crundi-diff.js' });
  vm.runInContext(read('app', 'vendor', 'crundi-git.js'), c, { filename: 'crundi-git.js' });
  return { D: win.CrundiDiff, G: win.CrundiGit, win, document };
}
const { D, G, win } = loadScripts();

// ─── 1. Pure ─────────────────────────────────────────────────────────────
console.log('git ui: the diff, pure');
{
  const w = D.words('  let a = 1;', '  let a = 2;');
  ok(J(w) === J({ a: [[10, 11]], b: [[10, 11]] }), 'changed words: only the changed token is marked, UTF-16 offsets, end exclusive', J(w));
  const w2 = D.words('return fetch(url)', 'return await fetch(url, opts)');
  ok(w2.a.length === 0 && w2.b.length === 2, 'an insertion marks only what was added', J(w2));
  ok(J(D.words('same', 'same')) === J({ a: [], b: [] }), 'equal lines have no marks');

  const patch = [
    'diff --git a/src/a.js b/src/a.js',
    'index 111..222 100644',
    '--- a/src/a.js',
    '+++ b/src/a.js',
    '@@ -1,3 +1,4 @@ function load()',
    ' one\r',
    '-two\r',
    '+TWO\r',
    '+three\r',
    ' four\r',
    '@@ -9 +10 @@',
    '-last',
    '\\ No newline at end of file',
    '+final',
    '\\ No newline at end of file',
  ].join('\n');
  const p = D.parsePatch(patch, { file: 'src/a.js' });
  ok(p.hunks.length === 2 && p.add === 3 && p.del === 2, 'git\'s patch: two hunks, +3 −2', J({ n: p.hunks.length, add: p.add, del: p.del }));
  ok(p.hunks[0].head === 'function load()' && p.hunks[0].oldStart === 1 && p.hunks[0].newLines === 4 && p.hunks[1].oldLines === 1, 'hunk heads and counts as git wrote them');
  ok(p.hunks[0].lines[1].t === 'two' && p.hunks[0].lines[1]._raw === '-two\r', 't has no line ending; the raw line keeps its CR');
  ok(p.eol === 'mixed', 'mixed line endings are said', p.eol);
  ok(J(p.hunks[0].lines.map((l) => [l.k, l.o == null ? null : l.o, l.n == null ? null : l.n])) === J([[' ', 1, 1], ['-', 2, null], ['+', null, 2], ['+', null, 3], [' ', 3, 4]]), 'line numbers on both sides');
  ok(J(p.hunks[0].lines[1].w) === J([[0, 3]]) && J(p.hunks[0].lines[2].w) === J([[0, 3]]), 'the nth removed line is paired with the nth added one for its words');
  ok(p.hunks[1].lines[1].k === '\\' && p.hunks[1].lines[1].t === 'No newline at end of file', 'no newline at the end is its own line');
  const ren = D.parsePatch('diff --git a/x b/y\nsimilarity index 100%\nrename from old.md\nrename to new.md\n', { file: 'new.md' });
  ok(ren.from === 'old.md' && ren.status === 'renamed' && !ren.hunks.length, 'a rename with no change');
  ok(D.parsePatch('diff --git a/i.png b/i.png\nBinary files a/i.png and b/i.png differ\n', { file: 'i.png' }).binary, 'a binary file');
  ok(D.parsePatch('@@ -1 +1 @@\n-Subproject commit 9f3c1a2b4c5d6e7f8091a2b3c4d5e6f708192a3b\n+Subproject commit c062048b72ee1234567890abcdef1234567890ab\n', { file: 'libs/x' }).submodule, 'a submodule\'s moved commit');

  const t1 = D.fromTexts('a\r\nb\r\nc\r\n', 'a\nb\nc\n', { file: 'f' });
  ok(!t1.hunks.length && t1.add === 0 && t1.del === 0, 'CRLF against LF is not a change of every line');
  const t2 = D.fromTexts('', 'x\ny\n', { file: 'n', status: 'untracked' });
  ok(t2.hunks.length === 1 && t2.add === 2 && t2.hunks[0].lines.every((l) => l.k === '+'), 'a new file is one hunk, all added');
  const big = Array.from({ length: 50 }, (_, i) => 'line ' + i);
  const big2 = big.slice(); big2[10] = 'changed 10'; big2[40] = 'changed 40';
  const t3 = D.fromTexts(big.join('\n'), big2.join('\n'), { file: 'b' });
  ok(t3.hunks.length === 2 && t3.hunks[0].oldStart === 8 && t3.hunks[0].lines.length === 8, 'changed parts: three lines of context around each change', J(t3.hunks.map((h) => [h.oldStart, h.lines.length])));
  const t4 = D.fromTexts(big.join('\n'), big2.join('\n'), { file: 'b', context: 'all' });
  ok(t4.hunks.length === 1 && t4.hunks[0].lines.length === 52, 'whole file: one hunk with every line');

  const F = fx('diff-words');
  const u = D.rows(F, { mode: 'unified' });
  ok(u.changes.length === 2 && u.rows.filter((r) => r.t === 'hunk').length === 2 && u.rows.filter((r) => r.t === 'line').length === 17, 'unified: a head per hunk, every line, two changes', J({ c: u.changes.length, n: u.rows.length }));
  ok(u.changes[0].whole && J(u.changes[0].lines) === J([3, 4, 5, 6, 7]), 'a change knows its lines and that it is its hunk\'s only one');
  const sp = D.rows(F, { mode: 'split' });
  const pairs = sp.rows.filter((r) => r.t === 'pair');
  ok(pairs.length === 15 && J(pairs[3]) === J({ t: 'pair', h: 0, l: 3, r: 5 }) && J(pairs[4]) === J({ t: 'pair', h: 0, l: 4, r: 6 }) && J(pairs[5]) === J({ t: 'pair', h: 0, l: -1, r: 7 }), 'side by side: the removed lines beside their added ones, then a gap', J(pairs.slice(0, 6)));
  const wh = D.rows(F, { mode: 'unified', whole: true });
  ok(wh.rows.filter((r) => r.t === 'chg').length === 2 && !wh.rows.some((r) => r.t === 'hunk'), 'whole file: a change head before each run, no @@ heads');
  const nn = D.rows(fx('diff-nonewline'), { mode: 'split' });
  ok(nn.rows.filter((r) => r.t === 'eof').map((r) => r.side).join() === 'b', 'no newline: under the side it belongs to (the new side lost it)', J(nn.rows.filter((r) => r.t === 'eof')));
  const both = D.rows(D.parsePatch('@@ -1 +1 @@\n-old\n\\ No newline at end of file\n+new\n\\ No newline at end of file\n', { file: 'f' }), { mode: 'split' });
  ok(both.rows.filter((r) => r.t === 'eof').map((r) => r.side).join() === 'a,b', 'no newline on both sides: one note under each', J(both.rows));
}

// A patch of chosen lines, applied by git to a throwaway repository.
console.log('git ui: chosen lines, applied by git');
{
  let haveGit = true;
  try { execFileSync('git', ['--version'], { stdio: 'ignore' }); } catch { haveGit = false; }
  if (!haveGit) console.log('  SKIP no git on this machine. NOT verified here.');
  else {
    const empty = join(tmp, 'empty.gitconfig');
    writeFileSync(empty, '');
    const env = Object.assign({}, process.env, { GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_SYSTEM: empty, GIT_CONFIG_NOSYSTEM: '1', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' });
    const run = (cwd, args, input) => execFileSync('git', args, { cwd, env, encoding: 'utf8', input, windowsHide: true });
    for (const eol of ['\n', '\r\n']) {
      const dir = join(tmp, 'repo-' + (eol === '\n' ? 'lf' : 'crlf'));
      mkdirSync(dir);
      run(dir, ['init', '-q']);
      run(dir, ['config', 'user.name', 'Test']);
      run(dir, ['config', 'user.email', 'test@example.com']);
      run(dir, ['config', 'core.autocrlf', 'false']);
      writeFileSync(join(dir, 'f.txt'), ['a', 'b', 'c', 'd', 'e'].join(eol) + eol);
      run(dir, ['add', '.']);
      run(dir, ['commit', '-qm', 'one']);
      writeFileSync(join(dir, 'f.txt'), ['a', 'B', 'c', 'd2', 'd3', 'e'].join(eol) + eol);
      const parsed = D.parsePatch(run(dir, ['diff', '--', 'f.txt']), { file: 'f.txt' });
      const h = parsed.hunks[0];
      // Choose only the added "d3": "d" stays, "B" is not staged.
      const iD3 = h.lines.findIndex((l) => l.k === '+' && l.t === 'd3');
      const patch = D.patchFor(parsed, [{ id: h.id, lines: [iD3] }]);
      run(dir, ['apply', '--cached', '--recount', '--allow-empty', '-'], patch);
      const staged = run(dir, ['show', ':f.txt']);
      ok(staged === ['a', 'b', 'c', 'd', 'd3', 'e'].join(eol) + eol, (eol === '\n' ? 'LF' : 'CRLF') + ': one chosen added line is staged alone, line endings kept', J(staged));
      // The whole hunk of what is left.
      const left = D.parsePatch(run(dir, ['diff', '--', 'f.txt']), { file: 'f.txt' });
      run(dir, ['apply', '--cached', '--recount', '--allow-empty', '-'], D.patchFor(left, left.hunks.map((x) => ({ id: x.id }))));
      ok(run(dir, ['diff', '--', 'f.txt']) === '', (eol === '\n' ? 'LF' : 'CRLF') + ': the rest, as whole hunks, leaves nothing unstaged');
    }
    ok(D.patchFor(fx('diff-words'), [{ id: 0, lines: [] }]) === '', 'nothing chosen: no patch');
  }
}

// ─── 2. The data layer ───────────────────────────────────────────────────
console.log('git ui: the data layer');
function makeServer(o = {}) {
  const calls = [];
  const res = (status, body) => ({ status, json: async () => body });
  const st = {
    list: fx('repos-several'),
    info: fx('info-mixed'),
    older: !!o.older,
    doAnswers: [],
  };
  const apiFetch = async (path, init) => {
    const u = new URL(path, 'http://x');
    const body = init && init.body ? JSON.parse(init.body) : null;
    const params = Object.fromEntries(u.searchParams);
    calls.push({ path: u.pathname, params, body });
    const p = u.pathname;
    if (st.older && !['/api/git/info', '/api/git/diff', '/api/git/log', '/api/git/show', '/api/git/stage', '/api/git/unstage', '/api/git/commit', '/api/git/push', '/api/git/pull', '/api/git/discard', '/api/git/stageHunk'].includes(p)) return res(404, { error: 'Not found' });
    if (p === '/api/git/repos') {
      if (params.since && params.since === st.list.rev) return res(200, { ok: true, same: true, rev: st.list.rev });
      return res(200, st.list);
    }
    if (p === '/api/git/info') {
      if (st.older) return res(200, { ok: true, branch: 'dev', files: st.info.files.map((f) => ({ file: f.file, xy: f.xy, staged: f.staged, status: f.status, add: f.add, del: f.del })), ahead: 2, behind: 1 });
      const repo = params.repo || '';
      if (st.infoAnswer) { const ia = st.infoAnswer(params); if (ia) return res(200, ia); }
      const r = st.list.repos.find((x) => x.repo === repo);
      if (params.since && r && params.since === r.rev) return res(200, { ok: true, same: true, rev: r.rev });
      return res(200, Object.assign({}, st.info, { repo, rev: r ? r.rev : null }));
    }
    if (p === '/api/git/do') { const a = st.doAnswers.shift(); return res(200, typeof a === 'function' ? a(body) : a || { ok: true, rev: 'x', op: { id: 'g1', state: 'done', said: 'Done' } }); }
    if (p === '/api/git/op') return res(200, st.opAnswer ? st.opAnswer(params) : { ok: true, op: st.op || { id: params.id, state: 'running' } });
    if (p === '/api/git/diff') {
      if (st.older) return res(200, { ok: true, file: params.file, diff: 'diff --git a/src/a.js b/src/a.js\n--- a/src/a.js\n+++ b/src/a.js\n@@ -1,2 +1,2 @@\n one\n-two\n+TWO', old: 'one\ntwo\n', new: 'one\nTWO\n' });
      return res(200, fx('diff-words'));
    }
    if (p === '/api/git/log') return res(200, { ok: true, commits: [{ hash: 'a'.repeat(40), short: 'aaaaaaa', parents: [], author: 'A', email: '', date: '', refs: ['HEAD -> dev', 'origin/dev', 'origin/HEAD', 'tag: v1', 'feature/x'], subject: 's', body: '' }], more: true });
    if (p === '/api/git/graph') return res(200, st.graphAnswer ? st.graphAnswer(params) : fx('graph-merge'));
    return res(200, { ok: true });
  };
  return { calls, st, apiFetch };
}
function makeEnv() {
  const timers = new Map();
  let id = 0;
  const document = { visibilityState: 'visible', ls: [], addEventListener(n, f) { this.ls.push(f); }, removeEventListener(n, f) { this.ls = this.ls.filter((x) => x !== f); }, fire() { this.ls.forEach((f) => f()); } };
  return {
    timers, document, storage: fakeStorage(),
    setTimeout: (f, ms) => { id++; timers.set(id, { f, ms }); return id; },
    clearTimeout: (t) => { timers.delete(t); },
    runTimers() { const all = [...timers.entries()]; timers.clear(); all.forEach(([, t]) => t.f()); },
  };
}
const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };

{
  // New server: one quiet question, same -> nothing.
  const srv = makeServer();
  const env = makeEnv();
  const events = [];
  const s = G.store({ apiFetch: srv.apiFetch, caps: () => ['git-repos', 'git-graph'], project: () => 'demo' }, env);
  s.on((t, d) => events.push(t + ':' + (d && d.repo != null ? d.repo : '')));
  s.setProject('demo');
  ok(srv.calls.length === 0 && env.timers.size === 0, 'nothing is asked and no timer runs before the tab is shown');
  s.start();
  await flush();
  ok(srv.calls[0].path === '/api/git/repos' && !srv.calls[0].params.since, 'shown: the list at once', J(srv.calls[0]));
  ok(srv.calls.filter((c) => c.path === '/api/git/info').length === 0, 'several repositories: none is asked for info until one is on view');
  ok(env.timers.size === 1 && [...env.timers.values()][0].ms === 8000, 'then one timer of 8 s');
  s.want('tools/helper', true);
  await flush();
  const inf = srv.calls.filter((c) => c.path === '/api/git/info');
  ok(inf.length === 1 && inf[0].params.repo === 'tools/helper', 'a repository on view is asked for its info, by repo', J(inf));
  events.length = 0;
  const n0 = srv.calls.length;
  env.runTimers(); await flush();
  ok(srv.calls.length === n0 + 1 && srv.calls[n0].params.since === fx('repos-several').rev, 'the quiet question carries since=<rev>', J(srv.calls.slice(n0)));
  ok(events.length === 0, 'a same answer: no event at all (nothing to write)', J(events));
  // One repository moves.
  srv.st.list = JSON.parse(J(srv.st.list));
  srv.st.list.rev = 'r-list-2';
  const helper = srv.st.list.repos.find((r) => r.repo === 'tools/helper');
  helper.rev = 'r-helper-2';
  helper.counts.unstaged = 2;
  srv.st.list.repos.find((r) => r.repo === '').rev = 'r-root-2';
  const n1 = srv.calls.length;
  env.runTimers(); await flush();
  const asked = srv.calls.slice(n1).filter((c) => c.path === '/api/git/info').map((c) => c.params.repo || '');
  ok(J(asked) === J(['tools/helper']), 'only the moved repository that is on view is asked for info (the root moved but is folded)', J(asked));
  ok(events.includes('list:') || events.some((e) => e.startsWith('list')), 'its row changed: the list says so', J(events));
  // A git event with the rev we already have asks nothing.
  const n2 = srv.calls.length;
  s.event('git', { project: 'demo', repo: 'tools/helper', rev: 'r-helper-2' });
  await flush();
  ok(srv.calls.length === n2, 'a git event for a rev already known asks nothing');
  s.event('git', { project: 'other', repo: '', rev: 'zzz' });
  await flush();
  ok(srv.calls.length === n2, 'a git event of another project asks nothing');
  s.event('git', { project: 'DEMO', repo: '', rev: 'r-root-3' });
  await flush();
  ok(srv.calls.length === n2 + 1 && srv.calls[n2].path === '/api/git/repos', 'a git event that moved: the quiet question at once');
  // One request at a time.
  const n3 = srv.calls.length;
  const pa = s.refresh(), pb = s.refresh();
  await pa; await pb; await flush();
  ok(srv.calls.length - n3 <= 2, 'two asks at once make one request and one follow-up at most', srv.calls.length - n3);
  // Hidden: no timer.
  s.stop();
  ok(env.timers.size === 0, 'hidden: no timer left');
  s.event('git', { project: 'demo', repo: '', rev: 'r-root-9' });
  await flush();
  ok(env.timers.size === 0, 'hidden: a git event schedules nothing');
  s.start(); await flush();
  env.document.visibilityState = 'hidden'; env.document.fire();
  ok(env.timers.size === 0, 'the page out of sight: the timer goes');
  const n4 = srv.calls.length;
  env.document.visibilityState = 'visible'; env.document.fire(); await flush();
  ok(srv.calls.length > n4 && env.timers.size === 1, 'back in sight: asked at once, and one timer again');
  // Commit text and folds, per device.
  s.setCommitText('tools/helper', 'Half a thought');
  ok(s.commitText('tools/helper') === 'Half a thought' && s.commitText('') === '', 'the commit text is kept per repository');
  s.setFold('libs/shared', true);
  ok(J(s.folds()) === J({ 'libs/shared': 1 }), 'folds are kept per project');
  await s.commit('tools/helper', 'Done');
  const cm = srv.calls.filter((c) => c.path === '/api/git/commit').pop();
  ok(cm.body.repo === 'tools/helper' && cm.body.message === 'Done' && s.commitText('tools/helper') === '', 'commit sends repo; the kept text goes once committed', J(cm));
  // do, ask, do again with the token; stale asks again.
  const asks = [];
  s.destroy();
  const s2 = G.store({ apiFetch: srv.apiFetch, caps: () => ['git-repos', 'git-graph'], project: () => 'demo', ask: async (pv, o) => { asks.push(pv); let a = await o.onOk(); while (a && a.stale) { asks.push(a.preview); a = await o.onOk(); } return true; } }, makeEnv());
  s2.setProject('demo');
  const C = fx('confirm-discard');
  const stale = { ok: false, code: 'stale', error: 'This changed since you were asked. Check it again', preview: Object.assign({}, C.preview, { token: 'tok-discard-2', body: 'Now 2 files' }) };
  srv.st.doAnswers = [C, stale, { ok: true, rev: 'r9', op: { id: 'g2', state: 'done', said: 'Discarded your changes to a.js' } }];
  const r = await s2.act('tools/helper', 'discard', { files: ['src/a.js'] });
  const dos = srv.calls.filter((c) => c.path === '/api/git/do').slice(-3);
  ok(r.ok && r.op.said === 'Discarded your changes to a.js', 'the act is done after the question', J(r));
  ok(dos.length === 3 && !dos[0].body.token && dos[1].body.token === C.preview.token && dos[2].body.token === 'tok-discard-2' && dos.every((d) => d.body.repo === 'tools/helper' && d.body.act === 'discard'), 'do; do again with the preview\'s token; stale: the new token', J(dos.map((d) => d.body)));
  ok(asks.length === 2 && asks[0].title === C.preview.title && asks[1].stale === true && asks[1].body === 'Now 2 files', 'the question as sent; stale: the same question changed in place, saying so', J(asks));
  srv.st.doAnswers = [C];
  const s3 = G.store({ apiFetch: srv.apiFetch, caps: () => ['git-repos', 'git-graph'], project: () => 'demo', ask: async () => false }, makeEnv());
  s3.setProject('demo');
  const before = srv.calls.filter((c) => c.path === '/api/git/do').length;
  const r3 = await s3.act('', 'discard', { files: ['src/a.js'] });
  ok(!r3.ok && r3.code === 'cancelled' && srv.calls.filter((c) => c.path === '/api/git/do').length === before + 1, 'Cancel: nothing sent again');
  // A running operation, then its event.
  const env4 = makeEnv();
  const opEvents = [];
  const s4 = G.store({ apiFetch: srv.apiFetch, caps: () => ['git-repos', 'git-graph'], project: () => 'demo' }, env4);
  s4.on((t, d) => { if (t === 'op') opEvents.push(d.op.state); });
  s4.setProject('demo'); s4.start(); await flush();
  srv.st.doAnswers = [fx('op-running')];
  const r4 = await s4.act('', 'push', {});
  ok(r4.ok && s4.running().length === 1 && s4.running()[0].id === fx('op-running').op.id, 'a push still running after 2 s is kept as running', J(s4.ops()));
  ok([...env4.timers.values()].some((t) => t.ms === 1500), 'while it runs, its state is asked now and then');
  s4.event('git-op', { project: 'demo', repo: '', op: Object.assign({}, fx('op-running').op, { state: 'done', said: 'Pushed 2 commits to origin/dev', endedAt: 1797800005000 }) });
  ok(s4.running().length === 0 && opEvents.join() === 'running,done', 'the git-op event ends it', J(opEvents));
  s4.stop();
  ok(env4.timers.size === 0, 'hidden: no timer for operations either');
  // The graph.
  const g = s4.graph('');
  await flush();
  ok(g.rows.length === 4 && g.done && srv.calls.some((c) => c.path === '/api/git/graph' && c.params.limit === '100'), 'the graph\'s first page', J({ n: g.rows.length }));
  s4.destroy(); s2.destroy(); s3.destroy();
}
{
  // The older server: no git-repos, no git-graph.
  const srv = makeServer({ older: true });
  const env = makeEnv();
  const events = [];
  const s = G.store({ apiFetch: srv.apiFetch, caps: () => [], project: () => 'demo', ask: async (pv, o) => { await o.onOk(); return true; } }, env);
  s.on((t) => events.push(t));
  s.setProject('demo');
  events.length = 0;
  s.start(); await flush();
  ok(srv.calls[0].path === '/api/git/info' && !('repo' in srv.calls[0].params), 'older: today\'s info, no repo sent', J(srv.calls[0]));
  const L = s.list();
  ok(L && L.repos.length === 1 && L.repos[0].head.branch === 'dev' && L.repos[0].counts.untracked === fx('info-mixed').files.filter((f) => f.status === 'untracked').length && L.repos[0].counts.staged === fx('info-mixed').files.filter((f) => f.staged).length, 'older: the root repository, made from info', J(L));
  ok(events.join() === 'list,info', 'older: drawn once', J(events));
  events.length = 0;
  env.runTimers(); await flush();
  ok(events.length === 0 && env.timers.size === 1, 'older: info again after 8 s, equal text is the same: nothing written');
  const m = await s.act('', 'merge', { ref: 'feature/x' });
  ok(!m.ok && m.code === 'unsupported-server' && m.error === 'This server does not support it yet. Update the server to use it', 'older: an act it lacks says the server does not support it', J(m));
  ok(!srv.calls.some((c) => c.path === '/api/git/do'), 'older: /api/git/do is never asked');
  const d = await s.diff('', 'src/a.js', { of: 'work' });
  ok(d.hunks.length === 1 && d.add === 1 && d.del === 1 && d.older && J(d.hunks[0].lines[1].w) === J([[0, 3]]), 'older: the diff from git\'s own patch, words marked here', J(d));
  const dw = await s.diff('', 'src/a.js', { of: 'work', whole: true });
  ok(dw.hunks.length === 1 && dw.hunks[0].lines.length === 3, 'older: the whole file from the two texts');
  ok((await s.diff('', 'src/a.js', { of: 'commit:abc' })).code === 'unsupported-server', 'older: a commit\'s diff by parts is not there');
  await s.act('', 'push', {});
  ok(srv.calls.some((c) => c.path === '/api/git/push' && J(c.body) === J({ project: 'demo' })), 'older: Push is today\'s route');
  await s.act('', 'discard', { files: ['café.txt'] });
  ok(srv.calls.some((c) => c.path === '/api/git/discard' && c.body.file === 'café.txt'), 'older: Discard asks, then today\'s route');
  const dd = await s.diff('', 'src/a.js', {});
  await s.act('', 'lines', { file: 'src/a.js', of: 'work', to: 'stage', hunks: [{ id: 0, lines: [2] }], diffFile: dd });
  const sh = srv.calls.filter((c) => c.path === '/api/git/stageHunk').pop();
  ok(sh && /\n\+TWO\n/.test(sh.body.patch) && / two\n/.test(sh.body.patch), 'older: lines staged through today\'s stageHunk with a patch made here', sh && sh.body.patch);
  const g = s.graph('');
  await flush();
  ok(g.flat && g.older && g.rows.length === 1 && srv.calls.some((c) => c.path === '/api/git/log'), 'older: history is /api/git/log, a flat list');
  ok(J(g.rows[0].refs) === J([{ name: 'dev', kind: 'branch', current: true }, { name: 'origin/dev', kind: 'remote' }, { name: 'v1', kind: 'tag' }, { name: 'feature/x', kind: 'branch' }]), 'older: its refs as marks, origin/HEAD left out', J(g.rows[0].refs));
  ok((await s.refs('')).code === 'unsupported-server', 'older: the branch list says it needs an update');
  ok((await s.stage('tools/helper', ['x'])).code === 'unsupported-server', 'older: a sub-folder repository is never sent to it (it would act on the root)');
  s.destroy();
}
{
  // An older server that says it has the capabilities but has not the route: a 404 "Not found" falls back.
  const calls = [];
  const s = G.store({ apiFetch: async (p) => { calls.push(p); return /repos/.test(p) ? { status: 404, json: async () => ({ error: 'Not found' }) } : { status: 200, json: async () => ({ ok: true, branch: 'main', files: [], ahead: 0, behind: 0 }) }; }, caps: () => ['git-repos'], project: () => 'demo' }, makeEnv());
  s.setProject('demo'); s.start(); await flush();
  ok(s.list() && s.list().older && /\/api\/git\/info/.test(calls[1] || ''), 'a route that is not there: today\'s info instead', J(calls));
  s.destroy();
  // Not a repository: the server answers { ok: true, repos: [] } (never not-a-repo); after git init the list has one (F137).
  let plain = { ok: true, rev: 'r-none', repos: [] };
  const s2 = G.store({ apiFetch: async (p) => { const since = new URL(p, 'http://x').searchParams.get('since'); return { status: 200, json: async () => (since && since === plain.rev ? { ok: true, same: true, rev: plain.rev } : plain) }; }, caps: () => ['git-repos', 'git-graph'], project: () => 'demo' }, makeEnv());
  let lists = 0; s2.on((t) => { if (t === 'list') lists++; });
  s2.setProject('demo'); lists = 0; s2.start(); await flush();
  await s2.refresh(); await flush();
  ok(!s2.error() && s2.list() && s2.list().repos.length === 0 && lists === 1, 'not a repository ({ ok: true, repos: [] }): an empty list, said once, not again on the same answer (F137)', J({ list: s2.list(), lists }));
  plain = fx('repos-one');
  await s2.refresh(); await flush();
  ok(s2.list().repos.length === 1 && lists === 2, 'after git init: the repository comes by itself, no reload (F137)', J({ n: s2.list().repos.length, lists }));
  s2.destroy();
}
{
  // F29: an operation the server no longer knows (it restarted) is dropped and the list read again; never asked for ever.
  const srv = makeServer();
  const env = makeEnv();
  const opEv = [];
  const s = G.store({ apiFetch: srv.apiFetch, caps: () => ['git-repos', 'git-graph'], project: () => 'demo' }, env);
  s.on((t, d) => { if (t === 'op') opEv.push(d.op.state); });
  s.setProject('demo'); s.start(); await flush();
  srv.st.doAnswers = [fx('op-running')];
  await s.act('', 'push', {});
  srv.st.opAnswer = () => ({ ok: false, code: 'not-found', error: 'That operation is not known' });
  const n0 = srv.calls.length;
  [...env.timers.entries()].filter(([, t]) => t.ms === 1500).forEach(([k, t]) => { env.timers.delete(k); t.f(); });
  await flush();
  const after = srv.calls.slice(n0).map((c) => c.path);
  ok(s.running().length === 0 && opEv.slice(-1)[0] === 'gone' && after.includes('/api/git/repos') && ![...env.timers.values()].some((t) => t.ms === 1500), 'an operation the server does not know: dropped, the list read again, no more asking (F29)', J({ running: s.running(), opEv, after }));
  // The list's op: null drops one still running here; an ended one never runs again.
  srv.st.opAnswer = null;
  srv.st.doAnswers = [fx('op-running')];
  await s.act('', 'push', {});
  ok(s.running().length === 1, 'a second push runs');
  await new Promise((r) => setTimeout(r, 5));
  srv.st.list = JSON.parse(J(srv.st.list)); srv.st.list.rev = 'r-list-op'; srv.st.list.repos.forEach((r) => { r.op = null; });
  // The list answers before the operation's own end (the page was hidden): its own state is asked, and it ends with its
  // result, never dropped without a word (F195).
  const opCalls0 = srv.calls.filter((c) => c.path === '/api/git/op').length;
  srv.st.opAnswer = (q) => ({ ok: true, op: { id: q.id, act: 'push', state: 'failed', error: { code: 'auth', error: 'The remote refused the sign-in' } } });
  opEv.length = 0;
  await s.refresh(); await flush();
  ok(s.running().length === 0 && srv.calls.filter((c) => c.path === '/api/git/op').length === opCalls0 + 1 && J(opEv) === J(['failed']), 'the list says op: null: its own answer is asked, and it ends failed with its error, not dropped (F29, F195)', J({ ops: s.ops(), opEv }));
  srv.st.opAnswer = null;
  const id = fx('op-running').op.id;
  s.event('git-op', { project: 'demo', repo: '', op: Object.assign({}, fx('op-running').op, { state: 'done', said: 'Pushed' }) });
  s.event('git-op', { project: 'demo', repo: '', op: Object.assign({}, fx('op-running').op) });
  ok(!s.running().some((o) => o.id === id), 'an ended operation never goes back to running (F29)', J(s.ops()));
  s.destroy();
}
{
  // F91: the list on show cannot be asked for again: it stays, why is said over it, once; the next answer takes it away.
  const srv = makeServer(), ev = [];
  const s = G.store({ apiFetch: (u, i) => (srv.st.down && /git\/repos/.test(String(u)) ? Promise.resolve(new Response(JSON.stringify({ ok: false, code: 'git', error: 'Could not read git' }), { status: 500 })) : srv.apiFetch(u, i)), caps: () => ['git-repos', 'git-graph'], project: () => 'demo' }, makeEnv());
  s.on((t) => ev.push(t));
  s.setProject('demo'); s.start(); await flush();
  const n = s.list().repos.length; ev.length = 0; srv.st.down = true;
  await s.refresh(); await flush(); await s.refresh(); await flush();
  ok(s.stale() && s.stale().error === 'Could not read git' && s.list().repos.length === n && !s.error() && J(ev) === J(['stale']), 'a list on show that cannot be asked for again stays, and why is said once (F91)', J([ev, s.stale()]));
  srv.st.down = false; ev.length = 0;
  await s.refresh(); await flush();
  ok(!s.stale() && ev.includes('stale'), 'the next answer takes it away (F91)', J(ev));
  s.destroy();
}
{
  // F33: a failed info read says so with Try again and is not asked for ever; a list that is "same" still reads info owed.
  const srv = makeServer();
  const env = makeEnv();
  const ev = [];
  const s = G.store({ apiFetch: srv.apiFetch, caps: () => ['git-repos', 'git-graph'], project: () => 'demo' }, env);
  s.on((t, d) => ev.push(t + ':' + (d && d.error ? 'error' : '')));
  s.setProject('demo'); s.start(); await flush();
  srv.st.infoAnswer = () => ({ ok: false, code: 'timeout', error: 'Git took too long' });
  s.want('tools/helper', true); await flush();
  ok(s.infoError('tools/helper') && s.infoError('tools/helper').code === 'timeout' && ev.includes('info:error'), 'a failed info read: the error is kept and said (F33)', J(ev));
  const asked = () => srv.calls.filter((c) => c.path === '/api/git/info').length;
  const a0 = asked();
  env.runTimers(); await flush(); env.runTimers(); await flush();
  ok(asked() === a0, 'an error stops asking: the quiet question does not read it again by itself (F33)', asked() - a0);
  srv.st.infoAnswer = null;
  await s.retryInfo('tools/helper'); await flush();
  ok(!s.infoError('tools/helper') && s.info('tools/helper') && asked() === a0 + 1, 'Try again reads it once more, and the error goes (F33)');
  // While its info is being read again (the list moved), the view knows it is behind: a loading line, never 'No changes' (F83).
  srv.st.list = JSON.parse(J(srv.st.list)); srv.st.list.rev = 'r-list-b'; srv.st.list.repos.find((r) => r.repo === 'tools/helper').rev = 'r-helper-b';
  let behindWhileReading = null;
  srv.st.infoAnswer = () => { behindWhileReading = s.infoBehind('tools/helper'); return null; };
  await s.refresh(); await flush();
  ok(behindWhileReading === true && !s.infoBehind('tools/helper'), 'info behind the list while it is read, level after (F83)', J({ behindWhileReading, after: s.infoBehind('tools/helper') }));
  // F187: older info held, one read fails: the error is said with the old info kept; a moved rev reads it again, and so
  // does Refresh at the same rev; the error goes when a read works, even when the answer is the same as held.
  srv.st.list = JSON.parse(J(srv.st.list)); srv.st.list.rev = 'r-list-c'; srv.st.list.repos.find((r) => r.repo === 'tools/helper').rev = 'r-helper-c';
  srv.st.infoAnswer = () => ({ ok: false, code: 'timeout', error: 'Git took too long' });
  const held = s.info('tools/helper'); ev.length = 0;
  await s.refresh(); await flush();
  ok(s.infoError('tools/helper') && s.info('tools/helper') === held && ev.includes('info:error'), 'older info held and a read fails: the error is said, the old info stays under it (F187)', J(ev));
  const b0 = asked();
  env.runTimers(); await flush();
  ok(asked() === b0, 'the same rev: not asked again by itself (F33)', asked() - b0);
  srv.st.list = JSON.parse(J(srv.st.list)); srv.st.list.rev = 'r-list-d'; srv.st.list.repos.find((r) => r.repo === 'tools/helper').rev = 'r-helper-d';
  await s.refresh(); await flush();
  ok(asked() === b0 + 1 && s.infoError('tools/helper'), 'its rev moved: read again by itself (F187)', asked() - b0);
  await s.refresh({ fresh: true }); await flush();
  ok(asked() === b0 + 2, 'Refresh at the same rev: read again (F187)', asked() - b0);
  srv.st.infoAnswer = null; ev.length = 0;
  await s.refresh({ fresh: true }); await flush();
  ok(!s.infoError('tools/helper') && s.info('tools/helper') && ev.includes('info:'), 'a read that works: the error goes and the view is told, even when the info is the same (F187)', J(ev));
  s.destroy();
}
{
  // F30, F136: a failed graph page is not asked again by itself; Try again asks once; a filter whose branch is gone drops it.
  const srv = makeServer();
  const env = makeEnv();
  const s = G.store({ apiFetch: srv.apiFetch, caps: () => ['git-repos', 'git-graph'], project: () => 'demo' }, env);
  s.setProject('demo'); s.start(); await flush();
  const G1 = fx('graph-merge');
  srv.st.graphAnswer = (q) => (q.cursor ? { ok: false, code: 'timeout', error: 'Git took too long' } : Object.assign({}, G1, { cursor: 'c-2' }));
  const g = s.graph(''); await flush();
  const asks = () => srv.calls.filter((c) => c.path === '/api/git/graph').length;
  await s.graphMore(''); await flush();
  const a0 = asks();
  for (let i = 0; i < 20; i++) await s.graphMore('');
  await flush();
  ok(g.error && g.error.code === 'timeout' && asks() === a0 && g.rows.length === G1.rows.length, 'a failed next page: kept as an error, never asked again by itself (F30, F136)', J({ asks: asks() - a0, err: g.error }));
  srv.st.graphAnswer = (q) => (q.cursor ? Object.assign({}, G1, { rows: [], cursor: null }) : G1);
  await s.graphRetry(''); await flush();
  ok(!g.error && asks() === a0 + 1 && g.done, 'Try again: asked once, and the error goes (F30)', J({ asks: asks() - a0 }));
  // An error on the first page, with no rows: no next page either.
  srv.st.graphAnswer = () => ({ ok: false, code: 'offline', error: 'The server cannot be reached' });
  const gr = await s.graphReset('', {}); await flush();
  const a1 = asks();
  for (let i = 0; i < 10; i++) await s.graphMore('');
  ok(gr.error && asks() === a1, 'no rows and an error: nothing asked again (F136)', asks() - a1);
  // A filter on a branch deleted elsewhere: not-found with the missing refs; the filter drops it and asks once more.
  srv.st.graphAnswer = (q) => (q.refs && /gone-branch/.test(q.refs) ? { ok: false, code: 'not-found', error: 'That branch is not here', refs: ['gone-branch'] } : G1);
  const a2 = asks();
  const gf = await s.graphReset('', { refs: ['gone-branch'] }); await flush();
  ok(!gf.error && gf.refs === null && gf.rows.length === G1.rows.length && asks() === a2 + 2, 'a deleted branch\'s filter: dropped, asked again once (README contract)', J({ refs: gf.refs, asks: asks() - a2, err: gf.error }));
  s.destroy();
}
{
  // F31, F32, F84, F138: a moved repository marks its graph old; read again it keeps as many rows as were loaded; the same rows write nothing.
  const srv = makeServer();
  const env = makeEnv();
  const gev = [];
  const s = G.store({ apiFetch: srv.apiFetch, caps: () => ['git-repos', 'git-graph'], project: () => 'demo' }, env);
  s.on((t) => { if (t === 'graph') gev.push(t); });
  s.setProject('demo'); s.start(); await flush();
  const base = fx('graph-merge');
  const many = (n, tag) => Array.from({ length: n }, (_, i) => Object.assign({}, base.rows[i % base.rows.length], { hash: (tag + i).padEnd(40, '0'), short: (tag + i).slice(0, 7) }));
  const all = many(250, 'a');
  srv.st.graphAnswer = (q) => { const from = q.cursor ? +q.cursor : 0, lim = +q.limit || 100; const rows = all.slice(from, from + lim); return { ok: true, rev: 'g-1', flat: false, rows, cursor: from + lim < all.length ? String(from + lim) : null }; };
  const g = s.graph(''); await flush();
  await s.graphMore(''); await flush();
  ok(g.rows.length === 200, 'two pages loaded', g.rows.length);
  srv.st.list = JSON.parse(J(srv.st.list)); srv.st.list.rev = 'r-list-m'; srv.st.list.repos.find((r) => r.repo === '').rev = 'r-root-m';
  await s.refresh(); await flush();
  ok(s.graphState('').stale === true, 'the repository moved while its graph is not on view: the graph is marked old (F31, F138)');
  gev.length = 0;
  const n0 = srv.calls.length;
  await s.graphRefresh(''); await flush();
  const q0 = srv.calls.slice(n0).filter((c) => c.path === '/api/git/graph');
  ok(q0.length === 1 && q0[0].params.limit === '200' && gev.length === 0 && !s.graphState('').stale, 'read again with as many rows as were loaded; the same rows: nothing written (F32)', J({ q: q0.map((c) => c.params), gev }));
  // HEAD moved (a detached checkout outside the tab): the marks differ, so the rows are written, the count kept.
  all[0] = Object.assign({}, all[0], { refs: [{ name: 'HEAD', kind: 'head' }] });
  await s.graphRefresh(''); await flush();
  ok(gev.length === 1 && s.graphState('').rows.length === 200 && J(s.graphState('').rows[0].refs) === J([{ name: 'HEAD', kind: 'head' }]), 'HEAD moved with no branch moving: the marks are read again, the place kept (F84, F32)', J({ gev, n: s.graphState('').rows.length }));
  s.destroy();
}

// ─── 3. The graph's rows ─────────────────────────────────────────────────
console.log('git ui: the graph\'s rows');
{
  const GEO = JSON.parse(read('scripts', 'fixtures', 'git', 'geometry.json'));
  ok(J(JSON.parse(J(G.GEOMETRY))) === J(GEO), 'the sizes are the one constant, equal to scripts/fixtures/git/geometry.json', J(G.GEOMETRY));
  const rows = fx('graph-merge').rows;
  const lw = (cols, set) => 12 + cols * GEO[set].lane + (set === 'wide' ? 4 : 0);
  ok(G.lanesWidth(2, 'wide') === lw(2, 'wide') && G.lanesWidth(2, 'panel') === lw(2, 'panel') && G.lanesWidth(3, 'phone') === lw(3, 'phone'), 'the lanes column: 12 + lanes, and 4 more on the desktop');
  const W = GEO.wide, x0 = W.first, x1 = W.first + W.lane, H = W.row, mid = H / 2;
  const s0 = G.graphRow(rows[0], { head: true });
  ok(new RegExp('width="' + lw(2, 'wide') + '" height="' + H + '"').test(s0), 'a row as wide as its lanes, as high as the set\'s row', s0);
  ok(s0.includes('d="M' + x0 + ' ' + mid + 'V' + H + '"') && s0.includes('d="M' + x0 + ' ' + mid + 'H' + (x1 - W.corner) + 'Q' + x1 + ' ' + mid + ' ' + x1 + ' ' + (mid + W.corner) + 'V' + H + '"') && !/C/.test(s0.replace(/class="[^"]*"/g, '')), 'from the dot: straight down, and a bend as a level run with one rounded corner (no cubic)', s0);
  ok(s0.includes('<circle class="gt-knock" cx="' + x0 + '" cy="' + mid + '" r="7"/>') && s0.includes('class="gt-dot--head" cx="' + x0 + '" cy="' + mid + '" r="' + GEO.head + '"') && s0.includes('class="gt-dot--hd" cx="' + x0 + '" cy="' + mid + '" r="' + GEO.headDot + '"'), 'HEAD: a ring with a dot in it, on a knock-out', s0);
  const s1 = G.graphRow(rows[2]);
  ok(s1.includes('d="M' + x1 + ' 0V' + H + '"') && s1.includes('class="gt-c1"') && s1.includes('d="M' + x0 + ' 0V' + mid + '"'), 'a lane passing through, and one into the dot', s1);
  ok(s1.includes('class="gt-c0 gt-dot" cx="' + x0 + '" cy="' + mid + '" r="' + GEO.dot + '"'), 'a commit\'s dot, in its lane\'s colour', s1);
  ok(G.graphRow(rows[0]).includes('class="gt-c0 gt-dot--merge" cx="' + x0 + '" cy="' + mid + '" r="' + GEO.merge + '"') && !/gt-dot--merge/.test(s1), 'a merge commit\'s dot is open');
  const s2 = G.graphRow(rows[3]);
  ok(s2.includes('d="M' + x1 + ' 0V' + (mid - W.corner) + 'Q' + x1 + ' ' + mid + ' ' + (x1 - W.corner) + ' ' + mid + 'H' + x0 + '"'), 'a lane coming in from the right: down, one rounded corner, then level into the dot', s2);
  ok(new RegExp('width="' + lw(3, 'wide') + '"').test(G.graphRow(rows[3], { cols: 3 })), 'cols: every row on view as wide as the widest, so the text lines up');
  const P = GEO.panel, sp = G.graphRow(rows[0], { set: 'panel' });
  ok(new RegExp('width="' + lw(2, 'panel') + '" height="' + P.row + '"').test(sp) && sp.includes('H' + (P.first + P.lane - P.corner) + 'Q'), 'a panel\'s rows: ' + P.row + ' high, lanes ' + P.lane + ' apart, corner ' + P.corner, sp);
  ok(new RegExp('height="' + GEO.phone.row + '"').test(G.graphRow(rows[0], { set: 'phone' })), 'the phone\'s rows: ' + GEO.phone.row + ' high');
  const many = { lane: 10, color: 10, width: 12, parents: ['a'], segs: [{ from: 9, to: 9, color: 9, part: 'through' }, { from: 0, to: 0, color: 0, part: 'through' }] };
  const sm = G.graphRow(many, { set: 'panel' }), last = P.first + (P.max - 1) * P.lane;
  ok(/class="gt-c1 gt-more" d="M/.test(sm) && sm.includes('class="gt-c2 gt-dot gt-more" cx="' + last + '"') && new RegExp('width="' + lw(P.max, 'panel') + '"').test(sm), 'lanes past the most drawn share the last column, at 40%; colours wrap at eight', sm);
  ok(/class="gt-dot--dash"/.test(G.graphRow({ lane: 0, color: 0, width: 1, segs: [{ from: 0, to: 0, color: 0, part: 'out' }] }, { dash: true })), 'the changes not committed: a dashed dot');
}

// ─── 4. In a browser ─────────────────────────────────────────────────────
console.log('git ui: in a browser');
const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  const home = process.env.HOME, profile = process.env.USERPROFILE;
  process.env.HOME = realHome || home;
  if (realUserProfile) process.env.USERPROFILE = realUserProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = home; process.env.USERPROFILE = profile; }
}
if (!headless.isSupported()) {
  console.log('  SKIP the browser checks: no headless browser on this machine (none on the system, in Crundi\'s data folder or in the home\'s puppeteer cache; set CRUNDI_CHROME). NOT verified here.');
} else {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const SP = await import('../src/style-page.js');
  const DSM = await import('../src/design-system.js');
  const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  const iconsJs = DSM.iconsScript(SP.iconPathsFromPage(main));
  const tokens = (/:root\s*\{[\s\S]*?\n\s*\}/.exec(main) || [''])[0];
  const fixtures = {};
  for (const n of ['diff-words', 'diff-nonewline', 'diff-binary', 'diff-submodule', 'diff-eol', 'diff-truncated', 'diff-renamed', 'graph-merge', 'repos-several', 'info-mixed', 'preview-reset']) fixtures[n] = fx(n);
  for (const n of ['refs', 'stash', 'show-merge', 'conflicts', 'conflict', 'confirm-discard', 'compare', 'file-history', 'blame']) fixtures[n] = fxui(n);
  // The merge form's question (/api/git/preview, act merge), in the server's shape (shapePreview).
  const MERGE_PV = { ok: true, preview: { act: 'merge', title: 'Merge feature/x into dev?', body: '1 commit, 1 file. 1 file will conflict: src/a.js', note: '', confirm: 'Merge', danger: false, token: 'tok-m',
    files: [{ file: 'src/a.js', status: 'modified', add: 2, del: 1 }], moreFiles: 0, commits: [{ hash: 'e'.repeat(40), short: 'eeeeeee', subject: 'Add the login form', date: '2026-01-01T09:05:00Z', author: 'Ada Lovelace' }], moreCommits: 0, conflicts: [{ file: 'src/a.js', status: 'modified' }] } };
  // The same repositories mid-merge, with one file in conflict (G10, G11).
  const K = JSON.parse(J(fixtures['repos-several']));
  K.rev = 'r-list-k'; K.repos[0].rev = 'r-root-k'; K.repos[0].counts.conflicted = 1;
  K.repos[0].doing = { kind: 'merge', label: 'Merging feature/x into dev', canSkip: false };
  const KI = JSON.parse(J(fixtures['info-mixed']));
  KI.files.unshift({ file: 'src/a.js', xy: 'UU', staged: false, status: 'conflicted', add: 0, del: 0, from: null, conflict: 'both-modified', submodule: false, binary: false });
  // The fake's knobs (/__set?j=<json>): empty (no repository), bump (the list moved), doQ (the next /do or /commit answers),
  // opAns (what /api/git/op says), graphErr, infoErr, diffAlt (the file changed underneath), resolved (files marked resolved).
  // doingMsg (git's merge message), noRemote (no remote in the refs), infoMore (files not listed), stageAns, detached (the root's HEAD).
  const SV = { doing: false, dos: [], longConflict: false, empty: false, bump: 0, doQ: [], opAns: null, graphErr: null, reposErr: null, graphAsks: 0, infoErr: null, diffAlt: false, resolved: [], doingMsg: null, noRemote: false, infoMore: 0, stageAns: null, detached: false };
  const bumped = (l) => {
    if (!SV.bump && !SV.doingMsg && !SV.detached) return l;
    const c = JSON.parse(J(l));
    if (SV.bump) { c.rev += '-' + SV.bump; c.repos[0].rev += '-' + SV.bump; }
    if (SV.doingMsg && c.repos[0].doing) c.repos[0].doing.message = SV.doingMsg;
    if (SV.detached) { c.rev += '-d'; c.repos[0].rev += '-d'; c.repos[0].head = Object.assign({}, c.repos[0].head, { detached: true, branch: '', short: '340f18a' }); c.repos[0].upstream = null; }
    return c;
  };
  const DIFF_ALT = (() => { const d = JSON.parse(J(fixtures['diff-words'])); d.token = 'tok-2'; d.hunks[0].lines.forEach((l) => { if (l.k === '+') l.t = l.t + ' // changed'; }); return d; })();
  const page = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<style>' + tokens + '\n' + DSM.DS_CSS + '\n' + DSM.SHELL_CSS + '\n' + DSM.FACTORY_CSS + '\n' + read('src', 'design-system', 'git.css') + '\nhtml,body{margin:0;height:100%;background:#0e0f11}#host{height:100vh;display:flex}#host.panel{width:367px;height:600px}#host.panel420{width:420px;height:100vh;border-left:1px solid var(--line);background:var(--bg1)}</style>'
    + '<script src="/vendor/crundi-icons.js"></script><script src="/vendor/crundi-ds.js"></script><script src="/vendor/crundi-diff.js"></script><script src="/vendor/crundi-git.js"></script>'
    + '</head><body class="ds"><div id="host"></div><script>window.FX=' + JSON.stringify(fixtures).replace(/</g, '\\u003c') + ';</script></body></html>';
  let sameAnswers = 0;
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const p = u.pathname;
    const json = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (p === '/vendor/crundi-icons.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); return res.end(iconsJs); }
    const vmm = /^\/vendor\/([a-z0-9._-]+)$/i.exec(p);
    if (vmm) {
      const f = join(root, 'app', 'vendor', vmm[1]);
      if (!existsSync(f)) { res.writeHead(404); return res.end(''); }
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      return res.end(readFileSync(f));
    }
    const q = (k) => u.searchParams.get(k);
    if (p === '/__set') { if (q('doing') != null) SV.doing = q('doing') === '1'; if (q('j')) Object.assign(SV, JSON.parse(q('j'))); return json({ ok: true }); }
    if (p === '/__sv') return json(SV);
    const list = bumped(SV.doing ? K : fixtures['repos-several']);
    if (p === '/api/git/repos' && SV.reposErr) return json(SV.reposErr, SV.reposErr.status || 200);
    if (p === '/api/git/repos' && SV.empty) { const e = { ok: true, rev: 'r-empty', repos: [] }; return json(q('since') === e.rev ? { ok: true, same: true, rev: e.rev } : e); }
    if (p === '/api/git/repos') { if (q('since') === list.rev) { sameAnswers++; return json({ ok: true, same: true, rev: list.rev }); } return json(list); }
    if (p === '/api/git/info' && SV.infoErr) return json(SV.infoErr);
    if (p === '/api/git/info') {
      const r = list.repos.find((x) => x.repo === (q('repo') || '')) || list.repos[0];
      if (q('since') && q('since') === r.rev) return json({ ok: true, same: true, rev: r.rev });
      return json(Object.assign({}, SV.doing && !q('repo') ? KI : fixtures['info-mixed'], { repo: r.repo, rev: r.rev }, SV.infoMore ? { more: SV.infoMore } : {}));
    }
    if (p === '/api/git/diff') return json(SV.diffAlt ? DIFF_ALT : fixtures['diff-words']);
    if (p === '/api/git/graph') { SV.graphAsks++; return json(SV.graphErr || fixtures['graph-merge']); }
    if (p === '/api/git/refs' && SV.otherRef) return json(Object.assign({}, fixtures.refs, { branches: fixtures.refs.branches.map((b) => (b.name === 'feature/x' ? Object.assign({}, b, { upstream: SV.otherRef === 'gone' ? null : SV.otherRef }) : b)), remotes: fixtures.refs.remotes.map((m) => Object.assign({}, m, { branches: m.branches.filter((b) => b.name !== 'origin/feature/x') })) }));
    if (p === '/api/git/refs') return json(SV.noRemote ? Object.assign({}, fixtures.refs, { remotes: [] }) : fixtures.refs);
    if (p === '/api/git/stage' && req.method === 'POST') { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { SV.dos.push(Object.assign({ route: 'stage' }, JSON.parse(b || '{}'))); json(SV.stageAns || { ok: true }); }); return; }
    if (p === '/api/git/stash') return json(fixtures.stash);
    if (p === '/api/git/show' && q('against') && SV.against) return json({ ok: true, commit: Object.assign({}, fixtures['show-merge'].commit, { against: q('against'), files: [{ file: 'src/theirs.js', from: null, status: 'modified', add: 2, del: 1, binary: false }] }) });
    if (p === '/api/git/show') return json(fixtures['show-merge']);
    if (p === '/api/git/conflicts') {
      if (!SV.doing) return json({ ok: true, doing: null, files: [], resolved: [], canContinue: false });
      const c = fixtures.conflicts;
      return json(Object.assign({}, c, { files: c.files.filter((f) => !SV.resolved.includes(f.file)), resolved: SV.resolved.slice() }));
    }
    if (p === '/api/git/conflict') {
      const f = q('file') || 'src/a.js', c0 = fixtures.conflict;
      const c = SV.longConflict ? Object.assign({}, c0, { parts: c0.parts.map((x) => (x.n != null ? Object.assign({}, x, { a: '\tlet a = "' + 'a'.repeat(160) + '";\n' }) : x)) }) : c0;
      return json(f === 'src/a.js' ? c : Object.assign({}, c, { file: f, token: 'tok-' + f, parts: [{ t: 'one\n' }, { n: 0, a: 'x\n', b: 'y\n', base: '' }], text: 'one\n<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> feature/clash\n' }));
    }
    if (p === '/api/git/op') return json(SV.opAns ? Object.assign({}, SV.opAns, { op: Object.assign({ id: q('id') }, SV.opAns.op) }) : { ok: true, op: { id: q('id'), state: 'done', said: 'Done' } });
    if (p === '/api/git/compare') return json(Object.assign({}, fixtures.compare, { from: q('from'), to: q('to') }));
    if (p === '/api/git/file-history') return json(fixtures['file-history']);
    if (p === '/api/git/blame') return json(Object.assign({}, fixtures.blame, { rev: q('rev') || 'HEAD' }));
    if (p === '/__dos') { const d = SV.dos.slice(); SV.dos.length = 0; return json(d); }
    if (p === '/api/git/preview' && req.method === 'POST') { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { const body = JSON.parse(b || '{}'); SV.dos.push(Object.assign({ preview: true }, body));
        const fxr = fixtures['preview-reset'];
        json(body.act === 'reset' ? Object.assign({}, fxr, { preview: Object.assign({}, fxr.preview, { token: 'tok-' + body.mode, confirm: body.mode === 'hard' ? 'Reset and discard' : 'Reset' }) })
          : /-delete$/.test(body.act) ? { ok: true, preview: { act: body.act, title: 'Delete ' + body.name + '?', body: body.remote ? 'It goes from origin too' : '', confirm: 'Delete', danger: true, token: 'tok-' + (body.remote ? 'both' : 'here') } } : MERGE_PV); }); return; }
    if (p === '/api/git/do' && req.method === 'POST') {
      let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { const body = JSON.parse(b || '{}'); SV.dos.push(body);
        if (body.act === 'resolve' && body.file && !SV.resolved.includes(body.file)) SV.resolved.push(body.file);
        if (SV.doQ.length) return json(SV.doQ.shift());
        json(body.act === 'discard' && !body.token ? fixtures['confirm-discard'] : { ok: true, rev: 'r-x', op: { id: 'g-' + SV.dos.length, state: 'done', said: 'Done' } }); });
      return;
    }
    if (p === '/api/git/commit' && req.method === 'POST') {
      let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { const body = JSON.parse(b || '{}'); SV.dos.push(Object.assign({ route: 'commit' }, body)); json(SV.doQ.length ? SV.doQ.shift() : { ok: true, rev: 'r-c' }); });
      return;
    }
    res.writeHead(404); res.end(JSON.stringify({ error: 'Not found' }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const H = (msg) => headless.handle(msg);
  const evalJs = async (key, code) => {
    const r = await H({ type: 'browserEval', key, code: '(async () => { try { return JSON.stringify(await (async () => {' + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) return { thrown: r.error };
    try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
  };
  const pre = 'const wait = async (f, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 30)); } return null; };'
    + 'const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));'
    + 'await wait(() => window.CrundiDiff && window.CrundiGit && window.CrundiDS);'
    + 'const host = document.getElementById("host");'
    + 'const acts = window.ACTS = window.ACTS || [];'
    + 'const mk = (f, o) => { host.innerHTML = ""; if (window.V) window.V.destroy(); window.V = CrundiDiff.render(host, f, Object.assign({ actions: { stage: true, discard: true }, onAct: (a, d) => acts.push([a, d]) }, o || {})); return window.V; };'
    + 'const longFile = (n) => { const lines = []; for (let i = 1; i <= n; i++) lines.push({ k: i % 50 === 0 ? "+" : " ", o: i % 50 === 0 ? undefined : i, n: i, t: "line " + i + " of the long file" }); return { ok: true, file: "big.txt", status: "modified", add: Math.floor(n / 50), del: 0, hunks: [{ id: 0, oldStart: 1, oldLines: n, newStart: 1, newLines: n, head: "", lines }] }; };';
  const open = async (key, w, h, mobile) => {
    const o = await H({ type: 'browserOpen', key, url: base + '/', width: w, height: h, mobile: !!mobile, dpr: 1 });
    return o.ok ? null : o.error;
  };
  const idleCheck = `
    await new Promise((r) => setTimeout(r, 300));
    let changes = 0; const mo = new MutationObserver((l) => { changes += l.length; });
    mo.observe(host, { subtree: true, childList: true, characterData: true, attributes: true });
    await new Promise((r) => setTimeout(r, 1200)); mo.disconnect();
    return { changes, anims: document.getAnimations().length };`;
  try {
    for (const [w, h, mobile, panel] of [[1280, 900, false, false], [700, 900, false, false], [390, 844, true, false], [1280, 900, false, true]]) {
      const key = 'gd-' + w + (panel ? '-panel' : '');
      const label = panel ? '367 panel' : String(w);
      const err = await open(key, w, h, mobile);
      ok(!err, label + ': the page opens', err);
      if (err) continue;
      let r = await evalJs(key, pre + `
        CrundiDiff.setPref('mode', 'split');
        if (${panel}) host.classList.add('panel');
        const v = mk(FX['diff-words']);
        await frames();
        const panes = [...host.querySelectorAll('.gd-pane')];
        const rows = [...host.querySelectorAll('.gd-l')];
        return {
          mode: v.mode(), panes: panes.length, words: host.querySelectorAll('.gd-w').length,
          modeHidden: host.querySelector('.gd-head__mode') ? host.querySelector('.gd-head__mode').hidden : null,
          at: host.querySelector('.gd-head__at').textContent,
          over: document.documentElement.scrollWidth > innerWidth + 1,
          rootW: Math.round(host.querySelector('.gd').getBoundingClientRect().width),
          headOver: host.querySelector('.gd-head').scrollWidth > host.querySelector('.gd-head').clientWidth + 1,
          rowH: Math.round(rows[0].getBoundingClientRect().height),
          addBg: getComputedStyle(host.querySelector('.gd-l--add')).backgroundColor,
          font: getComputedStyle(host.querySelector('.gd-code')).fontFamily,
          nos: [...host.querySelectorAll('.gd-pane--' + (v.mode() === 'split' ? 'b' : 'u') + ' .gd-l')].slice(0, 3).map((x) => x.textContent.replace(/\\s+/g, ' ').trim()),
          hunkActs: [...host.querySelectorAll('.gd-hunk [data-act]')].map((b) => b.textContent || b.getAttribute('aria-label')),
          hunkIcons: [...host.querySelectorAll('.gd-hunk [data-act]')].map((b) => !!b.querySelector('svg')),
        };
      `);
      // GIT_UI_SHOTS=<folder>: a picture of each width, for a look (not a check).
      if (process.env.GIT_UI_SHOTS) {
        await evalJs(key, pre + 'const n = window.V.el.querySelector(\'.gd-pane--b .gd-l[data-k="0:5"] .gd-no--pick, .gd-pane--u .gd-l[data-k="0:5"] .gd-no--pick\'); if (n) n.click(); return 1;');
        const shot = await H({ type: 'browserScreenshot', key });
        if (shot.ok) writeFileSync(join(process.env.GIT_UI_SHOTS, key + '.png'), Buffer.from(shot.data, 'base64'));
        await evalJs(key, 'window.V.clearSelection(); return 1;');
      }
      const wide = w >= 641 && !panel;
      ok(r.mode === (wide ? 'split' : 'unified') && r.panes === (wide ? 2 : 1), label + ': ' + (wide ? 'side by side, two panes' : 'unified only (not wide enough), one pane'), J(r));
      ok(r.modeHidden === !wide, label + ': the Unified | Side by side switch only where it can be used', J(r));
      ok(r.words === 4, label + ': the changed words marked', J(r));
      ok(r.at === '2 changes', label + ': "2 changes" before one is chosen', r.at);
      ok(!r.over && !r.headOver, label + ': nothing wider than the window; the head wraps rather than cut', J(r));
      ok(r.rowH === (mobile ? 22 : 20) && /Geist Mono/.test(r.font) && /rgba\(95, 185, 138, 0\.08\)|color\(srgb 0\.37/.test(r.addBg), label + ': rows of one height, Geist Mono, added on --ok 8%', J(r));
      ok(J(r.hunkActs) === J(['Stage', 'Discard…', 'Stage', 'Discard…']) && r.hunkIcons.every(Boolean), label + ': each change\'s actions: + Stage, then the discard icon named Discard… (F103, F177)', J(r));
      {
        const d = await evalJs(key, pre + `
          CrundiDiff.setPref('mode', '');
          const v = mk(FX['diff-words']); await frames();
          const m = v.mode(), sw = host.querySelector('.gd-head__mode') ? !host.querySelector('.gd-head__mode').hidden : false;
          CrundiDiff.setPref('mode', 'split');
          mk(FX['diff-words']); await frames();
          return { m, sw, w: Math.round(host.querySelector('.gd').getBoundingClientRect().width), at: CrundiDiff.SPLIT_AT };`);
        const want = !panel && w >= 900 ? 'split' : 'unified';
        ok(d.at === 900 && d.m === want && d.sw === (!panel && w >= 641), label + ': not chosen yet, ' + want + ' (side by side from 900 of its own width); the switch from 641', J(d));
      }
      // Next and previous.
      r = await evalJs(key, pre + `
        const v = window.V;
        host.querySelector('[data-gd="next"]').click(); await frames();
        const a1 = host.querySelector('.gd-head__at').textContent;
        host.querySelector('[data-gd="next"]').click(); await frames();
        const a2 = host.querySelector('.gd-head__at').textContent;
        host.querySelector('[data-gd="prev"]').click(); await frames();
        return { a1, a2, a3: host.querySelector('.gd-head__at').textContent };
      `);
      ok(r.a1 === 'Change 1 of 2' && r.a2 === 'Change 2 of 2' && r.a3 === 'Change 1 of 2', label + ': "Change 1 of 2" with previous and next', J(r));
      // Choosing lines with the mouse (desktop) or touch (phone).
      if (!mobile) {
        r = await evalJs(key, pre + `
          acts.length = 0;
          const v = window.V; v.clearSelection();
          const side = v.mode() === 'split' ? 'b' : 'u';
          const no = (k) => host.querySelector('.gd-pane--' + side + ' .gd-l[data-k="' + k + '"] .gd-no--pick');
          const pa = (k) => host.querySelector('.gd-pane--a .gd-l[data-k="' + k + '"] .gd-no--pick');
          no('0:5').click(); v.clearSelection(); no('0:5').click();
          const one = { n: v.count(), bar: host.querySelector('.gd-selbar').textContent };
          no('1:3').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }));
          const range = { n: v.count(), sel: J(v.selection()) };
          no('0:6').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
          const toggled = v.count();
          host.querySelector('[data-gd="lines"][data-act="stage"]').click();
          const act = acts[acts.length - 1];
          const marked = host.querySelectorAll('.gd-l.is-sel').length;
          (v.mode() === 'split' ? pa('0:3') : no('0:3')).click();
          const fromLeft = v.selection();
          host.querySelector('.gd').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          return { one, range, toggled, act, marked, fromLeft, cleared: v.count(), barHidden: host.querySelector('.gd-selbar').hidden };
          function J(x) { return JSON.stringify(x); }
        `);
        ok(r.one && r.one.n === 1 && /1 line/.test(r.one.bar), label + ': a click on a line number chooses it, the bar says "1 line"', J(r));
        // Side by side, the removed line on a row passed is passed too (it sits beside an added one).
        const between = wide ? [4, 5, 6, 7] : [5, 6, 7];
        ok(r.range && r.range.n === between.length + 1 && r.range.sel === J([{ id: 0, lines: between }, { id: 1, lines: [3] }]), label + ': Shift-click chooses every changed line between, across hunks', J(r.range));
        ok(r.toggled === between.length && r.act && r.act[0] === 'stage' && r.act[1].scope === 'lines' && r.act[1].count === between.length, label + ': Ctrl-click takes one out; the bar\'s Stage sends the chosen lines', J(r.act));
        ok(r.marked === between.length, label + ': the chosen lines are marked', r.marked);
        ok(J(r.fromLeft) === J([{ id: 0, lines: [3] }]), label + ': a removed line is chosen by its own number', J(r.fromLeft));
        ok(r.cleared === 0 && r.barHidden, label + ': Esc clears the choice and the bar goes');
      } else {
        r = await evalJs(key, pre + `
          const v = window.V; v.clearSelection();
          const row = (k) => host.querySelector('.gd-l[data-k="' + k + '"]');
          const no = (k) => row(k).querySelector('.gd-no--pick');
          const touchOn = (type, el, x, y) => {
            const t = new Touch({ identifier: 1, target: el, clientX: x, clientY: y });
            el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
          };
          const c = (el) => { const b = el.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
          // A tap toggles.
          let [x, y] = c(no('0:6'));
          touchOn('touchstart', no('0:6'), x, y); touchOn('touchend', no('0:6'), x, y);
          const tap = v.count();
          touchOn('touchstart', no('0:6'), x, y); touchOn('touchend', no('0:6'), x, y);
          const untap = v.count();
          // Hold, then drag to another line.
          touchOn('touchstart', no('0:5'), x, y = c(no('0:5'))[1]);
          await new Promise((r) => setTimeout(r, 480));
          const held = v.count();
          const [x2, y2] = c(no('0:7'));
          touchOn('touchmove', no('0:5'), x2, y2);
          touchOn('touchend', no('0:5'), x2, y2);
          // A pan that moves before the hold chooses nothing.
          const before = v.count();
          [x, y] = c(no('1:3'));
          touchOn('touchstart', no('1:3'), x, y); touchOn('touchmove', no('1:3'), x, y + 30);
          await new Promise((r) => setTimeout(r, 480));
          touchOn('touchend', no('1:3'), x, y + 30);
          return { tap, untap, held, dragged: J(v.selection()), panned: v.count() === before };
          function J(x) { return JSON.stringify(x); }
        `);
        ok(r.tap === 1 && r.untap === 0, label + ': a tap on a number chooses the line, a second tap lets it go', J(r));
        ok(r.held === 1 && r.dragged === J([{ id: 0, lines: [5, 6, 7] }]), label + ': hold, then drag, chooses every line passed', J(r));
        ok(r.panned, label + ': a finger that moves before the hold scrolls and chooses nothing');
      }
      r = await evalJs(key, pre + idleCheck);
      ok(r.changes === 0 && r.anims === 0, label + ': still: nothing changes and nothing animates', J(r));
    }

    // A long diff: only rows in view, side by side scrolled together.
    {
      const key = 'gd-1280';
      let r = await evalJs(key, pre + `
        CrundiDiff.setPref('mode', 'split');
        const v = mk(longFile(20000), { whole: true });
        await frames();
        const n0 = host.querySelectorAll('.gd-l').length;
        const panes = [...host.querySelectorAll('.gd-pane')];
        panes[1].scrollTop = 200000;
        await wait(() => Math.abs(panes[0].scrollTop - panes[1].scrollTop) < 1 && host.querySelector('.gd-pane--b .gd-l [data-x]') === null && [...host.querySelectorAll('.gd-pane--b .gd-l')].some((l) => /line 100\\d\\d /.test(l.textContent)), 3000);
        await frames();
        const n1 = host.querySelectorAll('.gd-l').length;
        const nums = [...host.querySelectorAll('.gd-pane--b .gd-l')].map((l) => +l.querySelector('.gd-no').textContent).filter(Boolean);
        const tops = [0, 1].map((i) => panes[i].scrollTop);
        v.next(); v.next(); await frames();
        const at = host.querySelector('.gd-head__at').textContent;
        const spacerH = parseFloat(host.querySelector('.gd-spacer').style.height);
        return { n0, n1, min: Math.min(...nums), max: Math.max(...nums), tops, at, spacerH, wide: panes[1].scrollWidth >= panes[1].querySelector('.gd-spacer').getBoundingClientRect().width - 1 };
      `);
      ok(r.n0 > 0 && r.n0 < 800 && r.n1 < 800, '20,000 lines: only the rows near the view are in the page (' + r.n0 + ', then ' + r.n1 + ')', J(r));
      ok(r.min > 9000 && r.max < 11500, 'scrolled half way: the rows there are drawn, the first ones are gone', J(r));
      ok(Math.abs(r.tops[0] - r.tops[1]) < 1, 'side by side: the two panes scroll together', J(r.tops));
      ok(/^Change \d+ of 400$/.test(r.at) && r.spacerH > 20000 * 19, 'the arrows step over 400 changes in the whole file', J(r));
      r = await evalJs(key, pre + idleCheck);
      ok(r.changes === 0 && r.anims === 0, 'the long diff, still: nothing changes', J(r));
    }

    // The compact form at 390 (F86, the owner): never a sideways scroll; long lines wrap, in
    // virtual rows as tall as their wrapped lines.
    {
      const key = 'gd-390';
      const r = await evalJs(key, pre + `
        const fileOf = (n) => { const lines = []; for (let i = 1; i <= n; i++) { const k = i % 7 === 0 ? '+' : ' '; const t = i % 5 === 0 ? 'const longName = ' + 'x'.repeat(i % 3 === 0 ? 300 : 120) + ';' : i % 11 === 0 ? '\\tif (y) return "' + 'y'.repeat(37) + '";' : 'line ' + i; lines.push({ k, o: k === '+' ? undefined : i, n: i, t }); } return { ok: true, file: 'src/server.js', status: 'modified', add: Math.floor(n / 7), del: 0, hunks: [{ id: 0, oldStart: 1, oldLines: n, newStart: 1, newLines: n, head: 'function serve()', lines }] }; };
        const out = {};
        for (const n of [60, 3000]) {
          const v = mk(fileOf(n), { compact: true });
          await frames();
          const pane = host.querySelector('.gd-pane');
          const head0 = (host.querySelector('.gd-hunk__t') || {}).textContent;
          pane.scrollTop = n > 100 ? 30000 : 0;
          await frames(); await frames();
          const ls = [...host.querySelectorAll('.gd-l')].filter((x) => x.offsetParent);
          let overlap = 0, gap = 0;
          for (let i = 1; i < ls.length; i++) { const a = ls[i - 1].getBoundingClientRect(), b = ls[i].getBoundingClientRect(); if (+ls[i].dataset.r !== +ls[i - 1].dataset.r + 1) continue; if (b.top < a.bottom - 1) overlap++; if (b.top > a.bottom + 1) gap++; }
          const tall = ls.filter((x) => x.getBoundingClientRect().height > 30).length;
          out[n] = { compact: !!host.querySelector('.gd--compact'), sw: pane.scrollWidth, cw: pane.clientWidth, docOver: document.documentElement.scrollWidth > innerWidth, nos: Math.max(...ls.filter((x) => !x.classList.contains('gd-l--eof')).map((x) => x.querySelectorAll('.gd-no').length)), head: head0, tall, overlap, gap, sb: getComputedStyle(pane).scrollbarWidth };
        }
        return out;`);
      for (const n of ['60', '3000']) {
        const x = r[n] || {};
        ok(x.compact && x.sw === x.cw && !x.docOver && x.nos === 1 && x.head === 'function serve()' && x.sb === 'none', '390, ' + n + ' lines: no sideways scroll (scrollWidth ' + x.sw + ' = clientWidth ' + x.cw + '), one number column, the function\'s name, no scrollbar (F86)', J(x));
        ok(x.tall > 0 && x.overlap === 0 && x.gap === 0, '390, ' + n + ' lines: long lines wrap, each row as tall as its lines, none over another' + (n === '3000' ? ' (virtual rows take the wrapped heights)' : ''), J(x));
      }
    }

    // Every state.
    {
      const key = 'gd-700';
      const r = await evalJs(key, pre + `
        acts.length = 0;
        const out = {};
        const text = () => host.querySelector('.gd').textContent.replace(/\\s+/g, ' ').trim();
        mk(FX['diff-binary']); out.binary = text();
        mk(FX['diff-submodule']); out.sub = text();
        mk(FX['diff-eol']); out.eol = text();
        mk(FX['diff-renamed']); out.renamed = text(); out.from = !!host.querySelector('.gd-head__from');
        mk(FX['diff-nonewline']); out.eof = [...host.querySelectorAll('.gd-l--eof')].map((e) => (e.closest('.gd-pane').dataset.side + ':' + e.textContent.trim()));
        mk(FX['diff-truncated']); out.trunc = text();
        host.querySelector('[data-gd="full"]').click();
        out.full = acts.map((a) => a[0]);
        const v = mk(FX['diff-words']);
        v.changed(); out.changed = text();
        host.querySelector('[data-gd="reload"]').click();
        host.querySelector('[data-gd="whole"][data-v="1"]').click();
        host.querySelector('[data-gd="open"]').click();
        out.acts = acts.map((a) => a[0]);
        out.pref = CrundiDiff.prefs().whole;
        CrundiDiff.setPref('whole', false);
        // Per change in the whole file: the change's own lines.
        const w = mk(FX['diff-words'], { whole: true });
        host.querySelector('.gd-hunk--chg [data-act="discard"]').click();
        out.chg = acts[acts.length - 1];
        out.chgHeads = [...host.querySelectorAll('.gd-pane--b .gd-hunk--chg .gd-hunk__t, .gd-pane--u .gd-hunk--chg .gd-hunk__t')].map((e) => e.textContent);
        return out;
      `);
      ok(/Binary file/.test(r.binary) && !/@@/.test(r.binary), 'binary: said, no lines', r.binary);
      const subAt = /from (\w+) to (\w+)/.exec(fx('diff-submodule').note) || [];
      ok(new RegExp('Submodule\\s*' + subAt[1] + ' to ' + subAt[2]).test(r.sub) && !/change/.test(r.sub), 'submodule: "' + subAt[1] + ' to ' + subAt[2] + '", no change counter', r.sub);
      ok(/Only the line endings changed: LF to CRLF/.test(r.eol) && !/No differences/.test(r.eol) && !/@@|\d changes?\b/.test(r.eol), 'line endings only: the note as sent, alone; the lines are not drawn as changed (3.4)', r.eol);
      ok(r.from && /docs\/old name\.md/.test(r.renamed), 'a rename shows its old name', r.renamed);
      ok(J(r.eof) === J(['a:', 'b:No newline at end of file']), 'no newline at the end, on the side it belongs to (the new one here)', J(r.eof));
      ok(/only part of it is shown/.test(r.trunc) && J(r.full) === J(['full']), 'too large: says so, with "Show all of it"', r.trunc);
      ok(/The file changed\s*Reload/.test(r.changed), 'changed underneath: "The file changed" with Reload', r.changed);
      ok(J(r.acts.slice(-3)) === J(['reload', 'whole', 'open']) && r.pref === true, 'Reload, Whole file (remembered on this device), Open the file', J(r));
      ok(r.chg && r.chg[0] === 'discard' && r.chg[1].scope === 'change' && J(r.chg[1].hunks) === J([{ id: 0 }]) && J(r.chgHeads) === J(['Change 1, 5 lines', 'Change 2, 1 line']), 'whole file: a change\'s own head and actions', J(r));
    }

    // The graph's rows in the page.
    {
      const key = 'gd-1280';
      const r = await evalJs(key, pre + `
        host.innerHTML = '<div class="ds gt-root" id="g"></div>';
        const g = document.getElementById('g');
        FX['graph-merge'].rows.forEach((row, i) => { const d = document.createElement('div'); d.style.height = CrundiGit.GEOMETRY.row + 'px'; d.innerHTML = CrundiGit.graphRow(row, { cols: 2, head: i === 0 }); g.appendChild(d); });
        const svgs = [...g.querySelectorAll('svg.gt-lanes')];
        const p = g.querySelector('path.gt-c1');
        const cs = getComputedStyle(p);
        return { n: svgs.length, w: svgs.map((s) => s.getBoundingClientRect().width), stroke: cs.stroke, fill: cs.fill, s2: getComputedStyle(document.body).getPropertyValue('--series-2').trim(), ring: (() => { const c = getComputedStyle(g.querySelector('circle.gt-dot--head')); return { fill: c.fill, stroke: c.stroke }; })(), t1: getComputedStyle(document.body).color, hd: getComputedStyle(g.querySelector('circle.gt-dot--hd')).fill, knock: getComputedStyle(g.querySelector('circle.gt-knock')).fill };
      `);
      ok(r.n === 4 && r.w.every((x) => x === 12 + 2 * 16 + 4), 'one small SVG per row, all as wide as the widest', J(r));
      ok(/rgb\(229, 149, 93\)/.test(r.stroke) && r.fill === 'none' && r.s2 === '#e5955d', 'lane colours from the chart palette (O5), lines not filled', J(r));
      ok(r.ring && r.ring.fill === 'none' && r.hd !== 'none' && r.ring.stroke === r.hd, 'HEAD: a ring in the text colour with a dot in it', J(r));
      ok(/rgb\(14, 15, 17\)/.test(r.knock), 'under each dot a knock-out in the row\'s colour', r.knock);
    }

    // The mounted tab: a same answer writes nothing; hidden, no timer.
    {
      const key = 'gd-1280';
      const r = await evalJs(key, pre + `
        if (window.V) { window.V.destroy(); window.V = null; }
        host.innerHTML = '';
        const ctx = { apiFetch: (p, i) => fetch(p, i), caps: () => ['git-repos', 'git-graph'], project: () => 'demo', role: () => 'owner', ic: (n) => CrundiDS.ic(n) };
        const m = CrundiGit.mount(host, ctx);
        m.show();
        await wait(() => m.store.list());
        await frames();
        await new Promise((r) => setTimeout(r, 500));
        let changes = 0; const what = []; const mo = new MutationObserver((l) => { changes += l.length; l.forEach((x) => what.push(x.type + ' ' + (x.attributeName || '') + ' ' + (x.target.className || x.target.nodeName))); });
        mo.observe(host, { subtree: true, childList: true, characterData: true, attributes: true });
        await m.store.refresh(); await m.store.refresh();
        await frames(); mo.disconnect();
        const timerWhileShown = !!m.store.state.timer;
        m.hide();
        const timerHidden = m.store.state.timer;
        m.store.event('git', { project: 'demo', repo: '', rev: 'moved' });
        await new Promise((r) => setTimeout(r, 100));
        const out = { changes, what: what.slice(0, 6), timerWhileShown, timerHidden, timerAfterEvent: m.store.state.timer, anims: document.getAnimations().length };
        m.destroy();
        return out;
      `);
      ok(r.changes === 0, 'the mounted tab: two same answers write nothing in the page', J(r));
      ok(r.timerWhileShown && !r.timerHidden && !r.timerAfterEvent, 'shown: one timer; hidden: none, not even after an event', J(r));
      ok(r.anims === 0, 'no animation on the mounted tab');
      ok(sameAnswers >= 2, 'the server was asked with since and answered same', sameAnswers);
    }

    // The mounted tab's screens (step A): 1920, 700, 390 and a 420 panel.
    const tabPre = pre + `
      const TOASTS = window.TOASTS = window.TOASTS || [];
      const CALLS = window.CALLS = window.CALLS || [];
      const mountTab = async (o) => {
        if (window.V) { window.V.destroy(); window.V = null; }
        if (window.M) { window.M.destroy(); window.M = null; }
        document.querySelectorAll('.gt-menu, .gt-pop, .ds-dlg, #win').forEach((n) => n.remove());
        host.innerHTML = ''; host.className = o && o.panel ? 'panel420' : '';
        CrundiDiff.setPref('mode', '');
        const ctx = {
          apiFetch: (p, i) => fetch(p, i), caps: () => ['git-repos', 'git-graph'].concat((o && o.caps) || []), project: () => 'demo', role: () => (o && o.role) || 'owner', ic: (n) => CrundiDS.ic(n),
          toast: (m, k) => TOASTS.push([m, k]), openFile: (p) => CALLS.push(['openFile', p]), showInFiles: (p) => CALLS.push(['showInFiles', p]),
          openWindow: (t) => { const w = document.createElement('div'); w.id = 'win'; w.className = 'ds gt-win'; w.style.cssText = 'position:fixed;left:0;top:0;width:900px;height:500px'; document.body.appendChild(w); CALLS.push(['openWindow', t]); return { el: w, onClose: () => {} }; },
          wireDrag: () => {}, openTerminal: () => CALLS.push(['terminal']),
        };
        const m = window.M = CrundiGit.mount(host, ctx);
        m.show();
        if (o && o.noWait) { await frames(); return m; }
        await wait(() => host.querySelector('.gt-f'));
        await frames();
        return m;
      };
      const over = () => { const r = host.querySelector('.gt-root'); return document.documentElement.scrollWidth > innerWidth + 1 || (r && r.scrollWidth > r.clientWidth + 1); };
      const txt = (sel) => { const n = document.querySelector(sel); return n ? n.textContent.replace(/\\s+/g, ' ').trim() : null; };`;
    const shotOf = async (key, name) => {
      if (!process.env.GIT_UI_SHOTS) return;
      const sh = await H({ type: 'browserScreenshot', key });
      if (sh.ok) writeFileSync(join(process.env.GIT_UI_SHOTS, key + '-' + name + '.png'), Buffer.from(sh.data, 'base64'));
    };
    const SIZES = [['gt-1920', 1920, 1000, false, false, 'wide'], ['gt-700', 700, 900, false, false, 'panel'], ['gt-390', 390, 844, true, false, 'phone'], ['gt-420', 1920, 1000, false, true, 'panel']];
    for (const [key, w, h, mobile, panel, mode] of SIZES) {
      const label = panel ? 'the tab in a 420 panel' : 'the tab at ' + w;
      const narrow = mode !== 'wide';
      const err = await open(key, w, h, mobile);
      ok(!err, label + ': the page opens', err);
      if (err) continue;
      // G1, G2, G3, G4: repositories, the head, the changes, the commit box.
      let r = await evalJs(key, tabPre + `
        await mountTab({ panel: ${panel} });
        const root = host.querySelector('.gt-root');
        return {
          mode: [...root.classList].filter((c) => /^gt-root--/.test(c)).join(), repos: host.querySelectorAll('.gt-r').length, picker: !!host.querySelector('[data-gt="repo-pick"]'),
          files: host.querySelectorAll('.gt-f').length, commit: !!host.querySelector('.gt-commit textarea'), bar: !!host.querySelector('.gt-bar'), over: over(),
          branch: txt('button[data-gt="branches"]:not(.gt-rh__b) .gt-branch__n'), views: [...host.querySelectorAll('[data-gt="view"]')].map((b) => b.textContent.replace(/\\d+/g, '').trim()),
        };`);
      ok(r.mode === 'gt-root--' + mode, label + ': the ' + mode + ' layout', J(r));
      ok(narrow ? r.picker : r.repos >= 3, label + (narrow ? ': several repositories, one picker' : ': several repositories, listed'), J(r));
      ok(r.files > 0 && r.commit && r.bar && r.branch === 'dev', label + ': the head, the changes and the commit box', J(r));
      ok(J(r.views) === J(['Changes', 'Graph']), label + ': Changes and Graph', J(r.views));
      ok(!r.over, label + ': nothing wider than the tab', J(r));
      await shotOf(key, '1-changes');
      // G5: a diff beside the list, or on its own screen with Back.
      r = await evalJs(key, tabPre + `
        const m = window.M;
        host.querySelector('.gt-f[data-gt="f-open"]:not([data-conflict])').click();
        await wait(() => host.querySelector('.gd-l'));
        await frames();
        const out = { beside: !!host.querySelector('.gt-two .gt-right .gd') && !!host.querySelector('.gt-two > .gt-left'), screen: !!host.querySelector('.gt-screen .gd, .gt-one > .gd, .gt-one .gt-dbody .gd'), list: !!host.querySelector('.gt-f'),
          back: !!host.querySelector('.gt-back'), over: over(), mode: window.V ? null : (host.querySelector('.gd-body--split') ? 'split' : 'unified'), win: !!host.querySelector('[data-gt="d-window"]') };
        return out;`);
      ok(narrow ? r.screen && r.back && !r.list : r.beside && r.list, label + (narrow ? ': a diff on its own screen, with Back' : ': a diff beside the list'), J(r));
      ok(r.mode === (narrow ? 'unified' : 'split'), label + ': the diff ' + (narrow ? 'unified' : 'side by side') + ' until chosen', J(r));
      ok(!r.over, label + ': the diff fits', J(r));
      await shotOf(key, '2-diff');
      // The diff's head at every width of its own (a small screen, a tiled window): nothing past its edge, and Stage, Discard and "…" to press.
      if (!narrow) {
        r = await evalJs(key, tabPre + `
          const dh = host.querySelector('.gt-dh'), box = dh.parentElement, was = box.style.cssText, out = [];
          for (const w of [900, 700, 640, 480, 330]) {
            box.style.cssText = was + ';flex:none;width:' + w + 'px;min-width:0'; await frames();
            const R = dh.getBoundingClientRect(), see = [...dh.children].filter((x) => x.getBoundingClientRect().width > 0), g = (n) => see.find((x) => x.dataset.gt === n);
            out.push({ w, head: Math.round(R.width), past: see.filter((x) => x.getBoundingClientRect().right > R.right + 0.5 || x.getBoundingClientRect().left < R.left - 0.5).map((x) => x.className), stage: !!g('d-stage') || !!g('d-unstage'), discard: !!g('d-discard') || !!g('d-unstage'), view: !!g('d-whole') || !!g('d-more') });
          }
          box.style.cssText = was; await frames();
          return out;`);
        ok(Array.isArray(r) && r.length === 5 && r.every((x) => x.head === x.w && !x.past.length && x.stage && x.discard && x.view), label + ': the diff\'s head from 900 to 330 wide: Stage, Discard and the view\'s tools inside it', J(r));
      }
      r = await evalJs(key, tabPre + `
        const m = window.M;
        if (${narrow}) { const b = m.back(); await wait(() => host.querySelector('.gt-f')); await frames(); return { b, list: !!host.querySelector('.gt-f'), screen: !!host.querySelector('.gt-back') }; }
        host.querySelector('[data-gt="d-window"]').click();
        await wait(() => document.querySelector('#win .gd-l'));
        const win = !!document.querySelector('#win .gd-l'); document.getElementById('win').remove();
        return { win, call: CALLS.filter((c) => c[0] === 'openWindow').length };`);
      ok(narrow ? r.b === true && r.list && !r.screen : r.win && r.call === 1, label + (narrow ? ': Back (the phone\'s too) goes back to the list' : ': Open in a window: the floating window keeps the diff'), J(r));
      // G6, G7: the graph, a commit's details.
      r = await evalJs(key, tabPre + `
        host.querySelector('[data-gt="view"][data-v="graph"]').click();
        await wait(() => host.querySelectorAll('.gt-g[data-h]').length >= 4);
        await frames();
        const rows = [...host.querySelectorAll('.gt-g')];
        return { n: rows.filter((x) => x.dataset.h).length, dash: !!host.querySelector('.gt-g--dash'), h: Math.round(rows[0].getBoundingClientRect().height), svg: +host.querySelector('.gt-g svg.gt-lanes').getAttribute('height'),
          search: !!host.querySelector('[data-gt="g-q"]'), filter: !!host.querySelector('[data-gt="g-filter"]'), refs: [...host.querySelectorAll('.gt-ref')].map((x) => x.textContent.trim()), over: over() };`);
      const GH = { wide: 28, panel: 44, phone: 56 }[mode];
      ok(r.n === 4 && r.dash, label + ': the graph, its four commits and the changes not committed (dashed)', J(r));
      ok(r.h === GH && r.svg === GH, label + ': graph rows ' + GH + ' high, their lanes too', J(r));
      ok(r.search && r.filter && r.refs.includes('dev') && r.refs.includes('feature/x'), label + ': search, the branch filter, the ref marks', J(r));
      ok(!r.over, label + ': the graph fits', J(r));
      await shotOf(key, '3-graph');
      r = await evalJs(key, tabPre + `
        const q = host.querySelector('[data-gt="g-q"]');
        performance.clearResourceTimings();
        q.value = 'lanes'; q.dispatchEvent(new Event('input', { bubbles: true }));
        const asks = () => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\\/api\\/git\\/graph/.test(n) && /q=lanes/.test(n)).length;
        await wait(asks, 3000);
        const asked = asks();
        q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise((r) => setTimeout(r, 300));
        host.querySelector('[data-gt="g-filter"]').click();
        await wait(() => document.querySelector('.gt-menu'));
        const menu = [...document.querySelectorAll('.gt-menu [role^="menuitem"]')].map((x) => x.textContent.trim());
        document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        CrundiDS.closeMenu && CrundiDS.closeMenu(); CrundiDS.closeSheet && CrundiDS.closeSheet();
        await frames();
        return { asked, menu };`);
      ok(r.asked >= 1, label + ': search asks the server with q, after a pause', J(r));
      ok(r.menu.some((t) => /All branches|All/.test(t)) && r.menu.some((t) => /feature\/x/.test(t)), label + ': the branch filter lists the branches', J(r));
      r = await evalJs(key, tabPre + `
        host.querySelector('.gt-g[data-h="' + FX['graph-merge'].rows[0].hash + '"]').click();
        await wait(() => host.querySelector('.gt-cd h2'));
        await frames();
        return { subject: txt('.gt-cd h2'), against: [...host.querySelectorAll('.gt-cdp [data-v]')].map((b) => b.textContent.trim()), files: host.querySelectorAll('.gt-cdwrap .gt-f, .gt-detail .gt-f, .gt-screen .gt-f').length,
          beside: !!host.querySelector('.gt-two--graph .gt-detail'), back: !!host.querySelector('.gt-back'), over: over() };`);
      const SM = fx('show-merge').commit;
      ok(r.subject === SM.subject && r.files === SM.files.length, label + ': a commit\'s details, its files', J(r));
      ok(J(r.against) === J(SM.parents.map((p) => 'Against ' + p.slice(0, 7))), label + ': a merge: the changes against either parent', J(r.against));
      ok(narrow ? r.back && !r.beside : r.beside, label + (narrow ? ': the details on their own screen, with Back' : ': the details beside the graph'), J(r));
      ok(!r.over, label + ': the details fit', J(r));
      await shotOf(key, '4-commit');
      // Against the other parent the files are that parent's own: from the server, or (one that does not know `against`) the compare's.
      for (const knows of [true, false]) {
        r = await evalJs(key, tabPre + `
          await fetch('/__set?j=' + encodeURIComponent(JSON.stringify({ against: ${knows} })));
          const names = () => [...host.querySelectorAll('.gt-cdwrap .gt-f, .gt-detail .gt-f, .gt-screen .gt-f')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim());
          if (!${knows}) { ${narrow ? 'window.M.back(); await frames();' : ''} host.querySelector('.gt-g[data-h="' + FX['graph-merge'].rows[1].hash + '"]').click(); await frames(); ${narrow ? 'window.M.back(); await frames();' : ''} host.querySelector('.gt-g[data-h="' + FX['graph-merge'].rows[0].hash + '"]').click(); }
          await wait(() => host.querySelector('.gt-cdp [data-v="1"]')); await frames();
          const first = names();
          host.querySelector('.gt-cdp [data-v="1"]').click();
          await wait(() => names().join() !== first.join()); await frames();
          const second = names(), on = host.querySelector('.gt-cdp [data-v="1"]').getAttribute('aria-checked');
          host.querySelector('.gt-cdp [data-v="0"]').click(); await frames();
          return { first, second, on, back: names() };`);
        ok(r.on === 'true' && r.second && (knows ? r.second.length === 1 && /theirs/.test(r.second[0]) : r.second.length === fx('compare').files.length) && J(r.back) === J(r.first), label + ': a merge against its other parent lists that parent\'s files' + (knows ? '' : ', from an older server too'), J(r));
      }
      // G8: the branches, with create.
      r = await evalJs(key, tabPre + `
        const m = window.M;
        if (${narrow}) m.back();
        host.querySelector('[data-gt="view"][data-v="changes"]').click();
        await wait(() => host.querySelector('.gt-f'));
        host.querySelector('[data-gt="branches"]').click();
        await wait(() => document.querySelectorAll('.gt-branches .gt-bi').length >= 3);
        await frames();
        const names = [...document.querySelectorAll('.gt-branches .gt-bi .gt-bi__n')].map((x) => x.textContent.trim());
        const inp = document.querySelector('.gt-branches input');
        inp.value = 'try/new-thing'; inp.dispatchEvent(new Event('input', { bubbles: true }));
        await frames();
        const make = [...document.querySelectorAll('.gt-branches .gt-bi')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim()).filter((t) => /^Create try\\/new-thing/.test(t));
        return { names, make, sheet: !!document.querySelector('.ds-sheet.gt-branches, .gt-branches.ds-sheet') };`);
      ok(r.names.includes('dev') && r.names.includes('feature/x') && r.names.includes('fix/login'), label + ': the branch list', J(r));
      ok(r.make.length === 1, label + ': a name that is not there offers Create', J(r));
      await shotOf(key, '5-branches');
      // G9: the stashes.
      r = await evalJs(key, tabPre + `
        CrundiDS.closeMenu && CrundiDS.closeMenu(); CrundiDS.closeSheet && CrundiDS.closeSheet(); CrundiDS.closePop && CrundiDS.closePop();
        document.querySelectorAll('.gt-pop, .gt-menu').forEach((n) => n.remove());
        await frames();
        const b = host.querySelector('[data-gt="stashes"]');
        if (b) b.click();
        else {
          host.querySelector('[data-gt="more"]').click();
          await wait(() => document.querySelector('.gt-menu'));
          const it = [...document.querySelectorAll('.gt-menu [role^="menuitem"]')].find((x) => /^Stashes/.test(x.textContent.trim()));
          if (it) it.click();
        }
        await wait(() => document.querySelectorAll('.gt-stashes .gt-st').length >= FX.stash.stashes.length);
        await frames();
        return { n: document.querySelectorAll('.gt-stashes .gt-st').length, first: txt('.gt-stashes .gt-st b'), save: !!document.querySelector('.gt-stashes [data-gt="s-save"]') };`);
      ok(r.n === fx('stash').stashes.length && r.first === fx('stash').stashes[0].message && r.save, label + ': the stashes, and Stash with a message', J(r));
      await shotOf(key, '6-stashes');
      // G10, G11, G15: mid-merge: the band, a file in conflict, both sides.
      r = await evalJs(key, tabPre + `
        CrundiDS.closeMenu && CrundiDS.closeMenu(); CrundiDS.closeSheet && CrundiDS.closeSheet(); CrundiDS.closePop && CrundiDS.closePop();
        document.querySelectorAll('.gt-pop, .gt-menu').forEach((n) => n.remove());
        await fetch('/__set?doing=1');
        const m = window.M;
        await m.store.refresh({ fresh: true });
        await wait(() => host.querySelector('.gt-f[data-conflict]'));
        const band = txt('.gt-band');
        host.querySelector('.gt-f[data-conflict]').click();
        await wait(() => host.querySelectorAll('.gt-cf').length >= 1);
        await frames();
        const out = { band, n: host.querySelectorAll('.gt-cf').length, uses: [...host.querySelectorAll('.gt-cf [data-gt="k-pick"]')].map((b) => b.textContent.trim()).slice(0, 4), whole: [...host.querySelectorAll('.gt-whole [data-gt="k-whole"]')].map((b) => b.textContent.trim()), over: over() };
        host.querySelector('.gt-cf [data-gt="k-pick"][data-v="b"]').click();
        await frames();
        out.done = host.querySelectorAll('.gt-cf--done').length;
        return out;`);
      ok(/Merging feature\/x into dev/.test(r.band || ''), label + ': mid-merge: the band says so', J(r));
      const CS = fx('conflict').sides;
      ok(r.n === fx('conflict').parts.filter((x) => x.n != null).length && J(r.uses) === J(['Use ' + CS.a.label, 'Use ' + CS.b.label, 'Both, ' + CS.a.label + ' first', 'Both, ' + CS.b.label + ' first']), label + ': a conflict: each side, named, and both orders', J(r));
      ok(J(r.whole) === J(['Use ' + CS.a.label, 'Use ' + CS.b.label]), label + ': the whole file from one side, in the same words', J(r.whole));
      ok(r.done === 1, label + ': a choice is kept and shown', J(r));
      ok(!r.over, label + ': the conflict fits', J(r));
      await shotOf(key, '7-conflict');
      // G16 and menus by keyboard: a file's menu, then Discard asks first.
      r = await evalJs(key, tabPre + `
        await fetch('/__set?doing=0');
        const m = await mountTab({ panel: ${panel} });
        const f = host.querySelector('.gt-f[data-gt="f-open"][data-staged="0"]:not([data-conflict])');
        f.focus();
        f.dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true }));
        await wait(() => document.querySelector('.gt-menu'));
        await frames();
        const items = [...document.querySelectorAll('.gt-menu [role^="menuitem"]')].map((x) => x.textContent.trim());
        const inMenu = !!(document.activeElement && document.activeElement.closest('.gt-menu'));
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await frames();
        const closed = !document.querySelector('.gt-menu:not([hidden])') || !!document.querySelector('.gt-menu[hidden]');
        const u = [...host.querySelectorAll('.gt-f [data-gt="f-discard"]')][0];
        u.click();
        await wait(() => document.querySelector('.ds-dlg:not([hidden])'));
        await frames();
        const dlg = { title: txt('.ds-dlg:not([hidden]) .ds-dlg__t'), lose: document.querySelectorAll('.ds-dlg:not([hidden]) .ds-lose__r').length, buttons: [...document.querySelectorAll('.ds-dlg:not([hidden]) .ds-dlg__foot button')].map((b) => b.textContent.trim()) };
        return { items, inMenu, closed, dlg };`);
      ok(r.items.some((t) => /^Stage/.test(t)) && r.items.some((t) => /^Discard/.test(t)) && r.items.some((t) => /Copy/.test(t)), label + ': a file\'s menu, from the keyboard', J(r.items));
      ok(r.inMenu && r.closed, label + ': the menu takes the focus and Esc closes it', J(r));
      ok(r.dlg.title === 'Discard your changes to a.js?' && r.dlg.lose >= 1 && r.dlg.buttons.includes('Discard') && r.dlg.buttons.includes('Cancel'), label + ': Discard asks first, with what is lost', J(r.dlg));
      await shotOf(key, '8-ask');
      r = await evalJs(key, tabPre + `
        const c = [...document.querySelectorAll('.ds-dlg:not([hidden]) .ds-dlg__foot button')].find((b) => b.textContent.trim() === 'Cancel');
        c.click();
        await frames();
        await new Promise((r) => setTimeout(r, 700)); // the closed dialog leaves the page once its sheet has slid away (400 ms)
        let changes = 0; const what = []; const mo = new MutationObserver((l) => { changes += l.length; l.forEach((x) => what.push(x.type + ' ' + (x.attributeName || '') + ' ' + (x.target.className || x.target.nodeName))); });
        mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
        await window.M.store.refresh(); await window.M.store.refresh();
        await new Promise((r) => setTimeout(r, 1200)); mo.disconnect();
        return { changes, what: what.slice(0, 6), anims: document.getAnimations().length, open: !!document.querySelector('.ds-dlg:not([hidden])') };`);
      ok(!r.open && r.changes === 0 && r.anims === 0, label + ': still, and two same answers: nothing is written and nothing moves', J(r));
      // Step B (6.3): the menus' acts, compare, a file's history and blame.
      const GR = fx('graph-merge').rows;
      r = await evalJs(key, tabPre + `
        await fetch('/__dos');
        await mountTab({ panel: ${panel} });
        const open = async (el, how) => { if (how === 'ctx') el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 200 })); else el.click(); await wait(() => document.querySelector('.gt-menu:not([hidden])')); await frames(); };
        const items = () => [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"]')].map((x) => ({ t: (x.querySelector('.ds-mi__title, .shl-row__title') || x).textContent.trim(), off: x.getAttribute('aria-disabled') === 'true', why: (x.querySelector('.ds-mi__desc, .ds-sheet__sub') || { textContent: '' }).textContent.trim(), el: x }));
        const pick = async (re) => { const it = items().find((x) => re.test(x.t)); if (!it) return false; it.el.click(); await frames(); return true; };
        const dlg = () => document.querySelector('.ds-dlg:not([hidden])');
        const dos = async () => (await (await fetch('/__dos')).json());
        const out = {};
        host.querySelector('[data-gt="view"][data-v="graph"]').click();
        await wait(() => host.querySelectorAll('.gt-g[data-h]').length >= 4);
        // A commit's menu: every act of 6.3 in its place.
        await open(host.querySelector('.gt-g[data-h="${GR[1].hash}"]'), 'ctx');
        out.commitMenu = items().map((x) => x.t);
        await pick(/^Reset dev to here/);
        await wait(() => dlg() && dlg().querySelector('.ds-opt'));
        out.tiles = [...dlg().querySelectorAll('.ds-opt .ds-opt__t')].map((x) => x.textContent);
        out.resetLoses = dlg().querySelectorAll('.ds-lose__r').length;
        const tile = dlg().querySelectorAll('.ds-opt')[2]; tile.focus(); tile.click();
        out.resetWaits = dlg().querySelector('[data-ds-dlg="ok"]').disabled;
        await wait(() => /discard/.test(dlg().querySelector('[data-ds-dlg="ok"]').textContent));
        out.resetFocus = document.activeElement === tile && tile.isConnected;
        dlg().querySelector('[data-ds-dlg="ok"]').click();
        await new Promise((r) => setTimeout(r, 200));
        out.reset = (await dos()).filter((d) => d.act === 'reset');
        // Two commits chosen with Ctrl: cherry-picked oldest first.
        await new Promise((r) => setTimeout(r, 500));
        host.querySelector('.gt-g[data-h="${GR[1].hash}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
        host.querySelector('.gt-g[data-h="${GR[3].hash}"]').dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }));
        await frames();
        out.chosen = host.querySelectorAll('.gt-g.is-sel').length;
        out.pickBar = txt('.gt-gnote');
        host.querySelector('[data-gt="g-pick-go"]').click();
        await new Promise((r) => setTimeout(r, 200));
        out.cpDos = (await dos()).filter((d) => d.act === 'cherry-pick'); out.cp = out.cpDos.map((d) => d.hashes);
        out.cleared = host.querySelectorAll('.gt-g.is-sel').length;
        // The branch you are on: its acts keep their place and say why (4.3).
        await open(host.querySelector('.gt-ref[data-kind="branch"][data-name="dev"]'));
        out.devMenu = items().filter((x) => x.off).map((x) => x.t + ': ' + x.why);
        CrundiDS.closeMenu && CrundiDS.closeMenu(); CrundiDS.closeSheet && CrundiDS.closeSheet();
        await new Promise((r) => setTimeout(r, 450));
        // Merge from another branch's mark: what comes in, what will conflict, a message, always a merge commit, squash.
        await open(host.querySelector('.gt-ref[data-kind="branch"][data-name="feature/x"]'));
        out.branchMenu = items().map((x) => x.t);
        await pick(/^Merge into dev/);
        await wait(() => dlg() && dlg().querySelector('textarea'));
        await frames();
        out.mergeForm = { title: dlg().querySelector('.ds-dlg__t').textContent, words: dlg().querySelector('.ds-dlg__p').textContent, lose: dlg().querySelectorAll('.ds-lose__r').length, checks: [...dlg().querySelectorAll('.ds-check__t')].map((x) => x.firstChild.textContent), ok: dlg().querySelector('[data-ds-dlg="ok"]').textContent.trim() };
        dlg().querySelectorAll('.ds-check__input')[0].click();
        dlg().querySelector('[data-ds-dlg="ok"]').click();
        await new Promise((r) => setTimeout(r, 200));
        out.merge = (await dos()).map((d) => ({ act: d.act, preview: !!d.preview, ref: d.ref, noFf: d.noFf, squash: d.squash, message: d.message }));
        await new Promise((r) => setTimeout(r, 450));
        // Into another branch (owner, 23 Dec): asked again for it, git's words follow, and it is sent; a rebase of it onto yours.
        await open(host.querySelector('.gt-ref[data-kind="branch"][data-name="feature/x"]'));
        await pick(/^Merge into dev/);
        await wait(() => dlg() && dlg().querySelector('select[name="into"], [name="into"]'));
        { const f = dlg().querySelector('form') || dlg().closest('form'), c = f.elements.into; const to = 'feature/old';
          c.value = to; c.dispatchEvent(new Event('change', { bubbles: true }));
          await wait(() => !dlg().querySelector('[data-ds-dlg="ok"]').disabled);
          out.into = { to, message: dlg().querySelector('textarea').value };
          dlg().querySelector('[data-ds-dlg="ok"]').click(); await new Promise((r) => setTimeout(r, 200));
          out.into.dos = (await dos()).map((d) => [d.act, !!d.preview, d.ref, d.into || '', d.message || '']); }
        await new Promise((r) => setTimeout(r, 450));
        await open(host.querySelector('.gt-ref[data-kind="branch"][data-name="feature/x"]'));
        await pick(/^Rebase it onto dev/);
        await new Promise((r) => setTimeout(r, 200));
        out.rebaseIt = (await dos()).map((d) => [d.act, d.onto, d.branch]);
        await new Promise((r) => setTimeout(r, 450));
        // Delete, with the remote's too.
        await open(host.querySelector('.gt-ref[data-kind="branch"][data-name="feature/x"]'));
        await pick(/^Delete…/);
        await wait(() => dlg() && dlg().querySelector('.ds-check__input'));
        out.del = { acts: await dos() };
        out.del.box = dlg().querySelector('.ds-check__t').textContent;
        dlg().querySelector('.ds-check__input').click();
        await wait(() => dlg().querySelector('.ds-dlg__p'));
        out.del.words = (dlg().querySelector('.ds-dlg__p') || {}).textContent;
        dlg().querySelector('[data-ds-dlg="ok"]').click();
        await new Promise((r) => setTimeout(r, 200));
        out.del.acts = out.del.acts.concat(await dos());
        await new Promise((r) => setTimeout(r, 450));
        // Upstream of a branch that is not on the remote: it starts on None, and Save as it stands sends nothing.
        await fetch('/__set?j=' + encodeURIComponent(JSON.stringify({ otherRef: 'gone' })));
        const upForm = async () => { await open(host.querySelector('.gt-ref[data-kind="branch"][data-name="feature/x"]')); await pick(/^Upstream…/); await wait(() => dlg() && dlg().querySelector('[name="upstream"]')); };
        // The menu still has the upstream it knew: kept, and said to be gone. Then as it is now.
        await upForm();
        const gone = dlg().querySelector('.ds-field__v').textContent;
        dlg().querySelector('[data-ds-dlg="cancel"]').click();
        await new Promise((r) => setTimeout(r, 450));
        await upForm();
        out.up = { gone,  v: dlg().querySelector('[name="upstream"]').value, words: dlg().querySelector('.ds-field__v') && dlg().querySelector('.ds-field__v').textContent };
        dlg().querySelector('[data-ds-dlg="ok"]').click();
        await new Promise((r) => setTimeout(r, 450));
        out.up.dos = await dos();
        await fetch('/__set?j=' + encodeURIComponent(JSON.stringify({ otherRef: '' })));
        // Compare with dev (G12).
        await open(host.querySelector('.gt-ref[data-kind="branch"][data-name="feature/x"]'));
        await pick(/^Compare with dev/);
        await wait(() => host.querySelector('.gt-cmpseg'));
        await frames();
        out.cmp = { seg: [...host.querySelectorAll('.gt-cmpseg .ds-seg__item')].map((b) => b.textContent.trim()), rows: host.querySelectorAll('.gt-cl__r').length, files: host.querySelectorAll('.gt-tool .gt-f, .gt-screen .gt-f').length,
          ends: [...host.querySelectorAll('.gt-cmp .ds-field__v')].map((x) => x.textContent), diff: !!host.querySelector('.gt-tool .gt-right'), back: !!host.querySelector('.gt-back, [data-gt="t-close"]'), over: over() };
        ${narrow ? `host.querySelector('.gt-screen [data-gt="t-file"]').click(); await wait(() => host.querySelector('.gt-screen .gt-top [data-gt="back"]') && !host.querySelector('.gt-cmpseg')); out.cmpDiff = !!host.querySelector('.gt-screen .gt-dbody'); window.M.back(); out.cmpBack = !!host.querySelector('.gt-cmpseg'); await wait(() => host.querySelector('.gt-cmpseg')); await frames();` : `await wait(() => host.querySelector('.gt-tool .gt-right .gt-dh, .gt-tool .gt-right .gd'), 3000); out.cmpDiff = !!host.querySelector('.gt-tool .gt-right .gt-dh, .gt-tool .gt-right .gd'); out.cmpBack = true;`}
        // The merge of the other end: on while it brings something; swapped, dev already has everything in feature/x.
        const mb = () => host.querySelector('[data-gt="t-merge"]');
        const isOff = (b) => !!b && (b.disabled || b.getAttribute('aria-disabled') === 'true');
        out.mergeOn = !!mb() && !isOff(mb());
        host.querySelector('[data-gt="t-swap"]').click();
        await wait(() => (host.querySelector('.gt-cmp .ds-field__v') || {}).textContent === 'feature/x');
        await wait(() => host.querySelector('.gt-cmpseg')); await frames();
        out.swapped = { off: isOff(mb()), why: mb() && mb().getAttribute('title') };
        out.cmpShot = 1;
        return out;`);
      const CMP = fx('compare');
      ok(['Cherry-pick onto dev', 'New branch here…', 'Revert', 'Merge into dev…', 'Rebase dev onto this…', 'Reset dev to here…', 'New tag here…', 'Compare with dev', 'Check out this commit', 'Copy the hash', 'Copy the message'].every((t) => (r.commitMenu || []).includes(t)), label + ': a commit\'s menu has every act of 6.3', J(r.commitMenu));
      ok(J(r.tiles) === J(['Keep the changes staged', 'Keep the changes, not staged', 'Throw the changes away']) && r.resetLoses > 0 && r.resetWaits && r.resetFocus && r.reset && J(r.reset.map((d) => [!!d.preview, d.mode, d.token || ''])) === J([[true, 'mixed', ''], [true, 'hard', ''], [false, 'hard', 'tok-hard']]) && r.reset[2].hash === GR[1].hash, label + ': Reset: the three modes over what the chosen one loses, one question; another mode reads it again in place', J({ tiles: r.tiles, loses: r.resetLoses, waits: r.resetWaits, focus: r.resetFocus, reset: r.reset }));
      ok(r.del && r.del.box === 'On origin too' && r.del.words === 'It goes from origin too' && J(r.del.acts.map((d) => [!!d.preview, d.act, d.name, !!d.remote, d.token || ''])) === J([[true, 'branch-delete', 'feature/x', false, ''], [true, 'branch-delete', 'feature/x', true, ''], [false, 'branch-delete', 'feature/x', true, 'tok-both']]), label + ': Delete a branch: one question, "On origin too" reads it again', J(r.del));
      ok(r.up && r.up.gone === 'origin/feature/x, no longer there' && r.up.v === '' && r.up.words === 'None' && J(r.up.dos) === '[]', label + ': Upstream of a branch the remote has not: it starts on None, never on another branch', J(r.up));
      ok(r.chosen === 2 && /2 commits chosen/.test(r.pickBar || '') && J(r.cp) === J([[GR[3].hash, GR[1].hash]]) && r.cpDos[0].on === 'dev' && r.cleared === 0, label + ': Ctrl chooses two; "Cherry-pick 2 commits" sends them oldest first and says the branch it was asked on, then the choice goes', J({ chosen: r.chosen, bar: r.pickBar, cp: r.cp }));
      ok((r.devMenu || []).some((t) => /^Check out: This is the branch you are on$/.test(t)) && (r.devMenu || []).some((t) => /^Delete…: This is the branch you are on$/.test(t)), label + ': what cannot be done keeps its place and says why (4.3)', J(r.devMenu));
      ok(['Merge into dev…', 'Rebase it onto dev…', 'Rebase dev onto it…', 'Compare with dev', 'Rename…', 'Upstream…', 'Delete…'].every((t) => (r.branchMenu || []).includes(t)), label + ': a branch\'s menu', J(r.branchMenu));
      ok(r.mergeForm && /^Merge feature\/x into dev/.test(r.mergeForm.title) && /will conflict/.test(r.mergeForm.words) && r.mergeForm.lose >= 2 && J(r.mergeForm.checks) === J(['Always make a merge commit', 'Squash into one change']) && r.mergeForm.ok === 'Merge', label + ': the merge form: what comes in and what will conflict, in the server\'s words; a merge commit always; squash', J(r.mergeForm));
      ok(J(r.merge) === J([{ act: 'merge', preview: true, ref: 'feature/x' }, { act: 'merge', preview: false, ref: 'feature/x', noFf: true, squash: false, message: '' }]), label + ': asked by /api/git/preview, then done by /api/git/do (git\'s own message, unchanged, left to git)', J(r.merge));
      ok(r.into && r.into.to && r.into.message === "Merge branch 'feature/x' into feature/old" && J(r.into.dos) === J([['merge', true, 'feature/x', 'dev', ''], ['merge', true, 'feature/x', r.into.to, ''], ['merge', false, 'feature/x', r.into.to, '']]), label + ': Into another branch: asked again for it, then sent with it', J(r.into));
      ok(J(r.rebaseIt) === J([['rebase', 'dev', 'feature/x']]), label + ': "Rebase it onto dev" sends that branch', J(r.rebaseIt));
      ok(r.cmp && J(r.cmp.seg) === J(['Only in feature/x' + CMP.aheadCount, 'Only in dev' + CMP.behindCount]) && r.cmp.rows === CMP.ahead.length && r.cmp.files === CMP.files.length && J(r.cmp.ends) === J(['dev', 'feature/x']) && r.cmp.back && !r.cmp.over, label + ': Compare (G12): the two ends with a swap, commits each way with counts, the files', J(r.cmp));
      ok(r.mergeOn && r.swapped && r.swapped.off && r.swapped.why === 'dev already has everything in feature/x', label + ': the compare\'s merge is on while the other end brings something, else off and says why', J({ on: r.mergeOn, swapped: r.swapped }));
      ok(r.cmpDiff && r.cmpBack, label + (narrow ? ': a file\'s diff on its own screen; Back returns to the compare' : ': a file\'s diff beside the compare'), J(r));
      await shotOf(key, '9-compare');
      r = await evalJs(key, tabPre + `
        const m = window.M;
        m.openFile('src/signin.js', 'history', { repo: '', file: 'src/signin.js' });
        await wait(() => host.querySelectorAll('.gt-cl__r').length);
        await frames();
        const out = { rows: host.querySelectorAll('.gt-cl__r').length, renamed: [...host.querySelectorAll('.gt-cl__m')].map((x) => x.textContent).filter((t) => /renamed from src\\/login\\.js/.test(t)).length, named: [...host.querySelectorAll('.gt-cl__m')].filter((x) => /then named src\\/login\\.js/.test(x.textContent)).length,
          views: [...host.querySelectorAll('[data-gt="t-view"]')].map((b) => b.textContent.trim()), over: over() };
        host.querySelector('[data-gt="t-view"][data-v="blame"]').click();
        await wait(() => host.querySelector('.gt-l--bl'));
        await frames();
        out.blame = { lines: host.querySelectorAll('.gt-l--bl').length, heads: host.querySelectorAll('.gt-bl[data-bi]').length, you: [...host.querySelectorAll('.gt-bl__w')].filter((x) => x.textContent === 'You').length, over: over() };
        const b = [...host.querySelectorAll('.gt-bl[data-bi]')].find((x) => x.querySelector('.gt-bl__w').textContent !== 'You');
        b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 200 }));
        await wait(() => document.querySelector('.gt-menu:not([hidden])'));
        out.blMenu = [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"]')].map((x) => (x.querySelector('.ds-mi__title, .shl-row__title') || x).textContent.trim() + (x.getAttribute('aria-disabled') === 'true' ? ' (off)' : ''));
        CrundiDS.closeMenu && CrundiDS.closeMenu(); CrundiDS.closeSheet && CrundiDS.closeSheet();
        await new Promise((r) => setTimeout(r, 450));
        let changes = 0; const mo = new MutationObserver((l) => { changes += l.length; });
        mo.observe(host, { subtree: true, childList: true, characterData: true, attributes: true });
        await new Promise((r) => setTimeout(r, 900)); mo.disconnect();
        out.still = { changes, anims: document.getAnimations().length };
        return out;`);
      const FH = fx('file-history'), BL = fx('blame');
      ok(r.rows === FH.commits.length && r.renamed === 1 && r.named === 1 && J(r.views) === J(['History', 'Blame']) && !r.over, label + ': File history (G13) from Files: every commit across the rename, with History and Blame', J(r));
      ok(r.blame && r.blame.lines === BL.text.length && r.blame.heads === BL.blocks.length && r.blame.you === BL.blocks.filter((x) => x.uncommitted).length && !r.blame.over, label + ': Blame (G14): every line, the commit beside each block, "You" for what is not committed', J(r.blame));
      ok(J(r.blMenu) === J(['Open the commit', 'Before this (off)', 'Copy the hash']), label + ': a block\'s menu: the commit, and "Before this" (off where the lines began)', J(r.blMenu));
      ok(r.still && r.still.changes === 0 && r.still.anims === 0, label + ': blame, still: nothing changes and nothing animates', J(r.still));
      await shotOf(key, '10-blame');
    }
    // The wide layout from 900 of the tab's own width; on wide too the repository's name in the bar is a picker.
    {
      const key = 'gt-1920';
      const r = await evalJs(key, tabPre + `
        await mountTab({});
        const modeAt = async (w) => { host.style.width = w + 'px'; await new Promise((r) => setTimeout(r, 120)); await frames(); return [...host.querySelector('.gt-root').classList].filter((c) => /^gt-root--/.test(c)).join(); };
        const out = { at900: await modeAt(900), at899: await modeAt(899) };
        host.style.width = ''; await new Promise((r) => setTimeout(r, 120)); await frames();
        out.picker = !!host.querySelector('.gt-bar [data-gt="repo-pick"]');
        // Push to…: a select whose options carry a line under each; every one can be chosen.
        host.querySelector('[data-gt="more"]').click();
        await wait(() => document.querySelector('.gt-menu:not([hidden])')); await frames();
        [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"]')].find((x) => /^Push to/.test(x.textContent.trim())).click();
        const dlg = await wait(() => document.querySelector('.ds-dlg:not([hidden]) .ds-field--select'));
        dlg.click();
        await wait(() => [...document.querySelectorAll('button.ds-mi')].some((x) => x.offsetParent)); await frames();
        out.pushOpts = [...document.querySelectorAll('button.ds-mi')].filter((x) => x.offsetParent).map((x) => x.textContent.trim() + (x.getAttribute('aria-disabled') === 'true' ? ' (off)' : ''));
        document.activeElement && document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await frames();
        const cancel = document.querySelector('.ds-dlg:not([hidden]) [data-ds-dlg="cancel"]'); if (cancel) cancel.click();
        return out;`);
      ok(r.at900 === 'gt-root--wide' && r.at899 === 'gt-root--panel', 'wide from 900 of the tab\'s own width, the panel layout under it', J(r));
      ok(r.picker, 'wide: the repository in the bar is a picker', J(r));
      ok(J(r.pushOpts) === J(['dev', 'feature/old', 'feature/x', 'fix/login']), 'Push to…: every branch can be chosen (a line under an option does not turn it off)', J(r.pushOpts));
    }
    // A phone and a panel (the owner's phone, 22 Dec): no side scroll at all, long lines wrapped, every row under the one before.
    for (const [key, w] of [['gd-390', 390], ['gd-1280-panel', 367]]) {
      const r = await evalJs(key, pre + `
        if (${w} === 367) host.classList.add('panel');
        const words = 'step(17); // the server and its step, ';
        const texts = ['short', words.repeat(6), '\\tif (a) {\\t// ' + words, 'x'.repeat(44), 'y'.repeat(45), 'z'.repeat(46), '漢字かな交じり文'.repeat(12), 'ދިވެހި '.repeat(20), '😀'.repeat(40), 'a b '.repeat(40), ''];
        const lines = []; for (let i = 0; i < 400; i++) { const add = i % 5 === 0; lines.push({ k: add ? '+' : ' ', o: add ? null : i + 1, n: i + 1, t: texts[i % texts.length] }); }
        const v = mk({ file: 'a.js', status: 'modified', add: 80, del: 0, hunks: [{ id: 0, oldStart: 1, oldLines: 320, newStart: 1, newLines: 400, head: 'function step()', lines }] });
        await frames();
        const p = host.querySelector('.gd-pane');
        const gaps = () => { const rs = [...host.querySelectorAll('.gd-block')].sort((a, b) => a.dataset.b - b.dataset.b).flatMap((b) => [...b.children]); let bad = 0; for (let i = 1; i < rs.length; i++) if (Math.abs(rs[i].getBoundingClientRect().top - rs[i - 1].getBoundingClientRect().bottom) > 1) bad++; return bad; };
        const cut = () => [...host.querySelectorAll('.gd-code')].filter((c) => c.scrollWidth > c.clientWidth + 1).length;
        const out = { side: p.scrollWidth - p.clientWidth, bar: p.offsetWidth - p.clientWidth, nos: host.querySelector('.gd-l').querySelectorAll('.gd-no').length, gaps: [gaps()], cut: [cut()], head: host.querySelector('.gd-hunk__t').textContent,
          tall: Math.round(host.querySelectorAll('.gd-l')[1].getBoundingClientRect().height / host.querySelectorAll('.gd-l')[0].getBoundingClientRect().height) };
        for (const f of [.3, .6, 1, .5, 0]) { p.scrollTop = f * (p.scrollHeight - p.clientHeight); await frames(); await frames(); out.gaps.push(gaps()); out.cut.push(cut()); out.side = Math.max(out.side, p.scrollWidth - p.clientWidth); if (f === 1) { const all = [...host.querySelectorAll('.gd-l')].map((x) => +x.dataset.r); out.end = Math.max(...all); out.endGap = Math.round(p.scrollHeight - p.scrollTop - p.clientHeight); } }
        out.over = document.documentElement.scrollWidth > innerWidth + 1;
        // Turned or resized: wrapped anew, the first line stays.
        p.scrollTop = p.scrollHeight / 2; await frames(); await frames();
        const firstRow = () => { const t = p.getBoundingClientRect().top; return +[...host.querySelectorAll('.gd-l')].find((x) => x.getBoundingClientRect().bottom > t + 1).dataset.r; };
        const at = firstRow(); host.style.width = '300px'; await new Promise((r) => setTimeout(r, 150)); await frames();
        const p2 = host.querySelector('.gd-pane'); const t2 = p2.getBoundingClientRect().top; const at2 = +[...host.querySelectorAll('.gd-l')].find((x) => x.getBoundingClientRect().bottom > t2 + 1).dataset.r;
        out.turned = [at, at2, gaps(), p2.scrollWidth - p2.clientWidth]; host.style.width = '';
        return out;`);
      ok(r.side === 0 && r.bar === 0 && !r.over, 'a diff at ' + w + ': nothing to scroll to the side, no bar taking room', J(r));
      ok(r.nos === 1 && r.head === 'function step()' && r.tall > 4, 'a diff at ' + w + ': one number column, the function in the head, long lines wrapped', J(r));
      ok(r.gaps.every((x) => x === 0) && r.cut.every((x) => x === 0) && r.end === 400 && r.endGap === 0, 'a diff at ' + w + ': no row over another and none cut, scrolled anywhere (tabs, wide letters, Dhivehi, emoji)', J(r));
      ok(Math.abs(r.turned[0] - r.turned[1]) <= 1 && r.turned[2] === 0 && r.turned[3] === 0, 'a diff at ' + w + ': made narrower, it wraps anew and keeps its place', J(r));
    }
    // Another repository chosen in the bar: its own files, commit box and graph, never the one before's (the owner's phone, 22 Dec).
    for (const [key, w, narrow] of [['gt-1920', 1920, false], ['gt-700', 700, true], ['gt-390', 390, true]]) {
      const r = await evalJs(key, tabPre + `
        await mountTab({});
        const list = () => [...host.querySelectorAll('.gt-f[data-repo]')].map((x) => x.dataset.repo);
        const choose = async (i) => {
          host.querySelector('.gt-bar [data-gt="repo-pick"]').click();
          await wait(() => [...document.querySelectorAll('.gt-pr')].some((x) => x.offsetParent)); await frames();
          const b = [...document.querySelectorAll('.gt-pr')].filter((x) => x.offsetParent)[i], name = b.querySelector('b').textContent;
          b.click(); await frames(); await new Promise((r) => setTimeout(r, 400)); await frames();
          return name;
        };
        const boxes = () => [...host.querySelectorAll('.gt-commit textarea')].map((x) => x.value);
        const out = { first: list() };
        const ta = host.querySelector('.gt-commit textarea'); if (${narrow}) { ta.value = 'for the first'; ta.dispatchEvent(new Event('input', { bubbles: true })); }
        out.name = await choose(1);
        out.bar = txt('.gt-bar .gt-repo'); out.second = list(); out.box = boxes();
        await choose(0);
        out.back = list(); out.boxBack = boxes();
        if (${narrow}) { const t2 = host.querySelector('.gt-commit textarea'); t2.value = ''; t2.dispatchEvent(new Event('input', { bubbles: true })); }
        host.querySelector('[data-gt="view"][data-v="graph"]').click();
        await wait(() => host.querySelectorAll('.gt-g[data-h]').length >= 4); await frames();
        performance.clearResourceTimings();
        out.gname = await choose(1);
        out.asked = performance.getEntriesByType('resource').map((e) => new URL(e.name)).filter((u) => u.pathname === '/api/git/graph').map((u) => u.searchParams.get('repo'));
        await choose(0);
        host.querySelector('[data-gt="view"][data-v="changes"]').click(); await frames();
        return out;`);
      const label = 'another repository at ' + w;
      if (narrow) {
        ok(r.bar === r.name && r.first.length && r.first.every((x) => x === '') && r.second.every((x) => x !== ''), label + ': its own changes, none of the one before', J(r));
        ok(J(r.box) === J(['']) && J(r.boxBack) === J(['for the first']), label + ': its own commit box; the words typed for the first wait there', J(r));
        ok(J(r.back) === J(r.first), label + ': and back again', J(r));
      }
      ok(r.asked.length > 0 && r.asked.every((x) => x), label + ': the graph is read for the one chosen', J(r));
    }
    // G18: a collaborator sees the tab, cut down.
    {
      const key = 'gt-1920';
      const r = await evalJs(key, tabPre + `
        await mountTab({ role: 'collaborator' });
        return { discard: host.querySelectorAll('[data-gt="f-discard"], [data-gt="s-discard-all"]').length, amend: !!host.querySelector('[data-gt="amend"]'), stash: !!host.querySelector('[data-gt="stashes"]'),
          branches: !!host.querySelector('button[data-gt="branches"]'), views: [...host.querySelectorAll('[data-gt="view"]')].map((b) => b.textContent.replace(/\\d+/g, '').trim()), commit: !!host.querySelector('.gt-commit textarea') };`);
      ok(r.discard === 0 && !r.amend && !r.stash && !r.branches && r.commit, 'a collaborator: their changes and the commit box; no discard, amend, stash or branch list', J(r));
      ok(J(r.views) === J(['Changes', 'History']), 'a collaborator: History, not the graph', J(r.views));
    }
    // The fix round: each blocking fix, in the page.
    const setSV = (o) => `await fetch('/__set?j=' + encodeURIComponent(${JSON.stringify(JSON.stringify(o))}));`;
    const RESET = setSV({ doing: false, longConflict: false, empty: false, bump: 0, doQ: [], opAns: null, graphErr: null, reposErr: null, graphAsks: 0, infoErr: null, diffAlt: false, resolved: [], doingMsg: null, noRemote: false, infoMore: 0, stageAns: null, detached: false }) + 'await fetch("/__dos");';
    for (const key of ['gt-1920', 'gt-390']) {
      const narrow = key !== 'gt-1920';
      const label = 'fix round, ' + (narrow ? '390' : '1920');
      // F137: no repository: G17, and it comes by itself after git init.
      let r = await evalJs(key, tabPre + RESET + setSV({ empty: true }) + `
        await mountTab({ noWait: true });
        await wait(() => /not a git repository/i.test(host.textContent), 4000);
        const out = { g17: /not a git repository/i.test(host.textContent), blank: !host.textContent.trim() };
        ` + setSV({ empty: false }) + `
        await window.M.store.refresh();
        out.back = !!(await wait(() => host.querySelector('.gt-f'), 4000));
        return out;`);
      ok(r.g17 && !r.blank && r.back, label + ': not a repository ({ ok: true, repos: [] }): G17, then the repository by itself (F137)', J(r));
      // F81, F139: under way and failed: the under-way bar stays, the failure under it; a later act that starts clears it.
      r = await evalJs(key, tabPre + RESET + setSV({ doing: true, doQ: [{ ok: false, code: 'network', error: 'The remote cannot be reached', act: 'fetch' }] }) + `
        await mountTab({});
        await wait(() => /Merging feature/.test(txt('.gt-bands') || ''));
        const b = document.createElement('button'); b.setAttribute('data-gt', 'fetch'); host.querySelector('.gt-root').appendChild(b); b.click(); b.remove();
        await wait(() => /cannot be reached/.test(txt('.gt-bands') || ''));
        await frames();
        const bands = [...host.querySelectorAll('.gt-bands .gt-band')].map((x) => x.textContent.replace(/\\s+/g, ' ').trim());
        const out = { bands, abort: !!host.querySelector('.gt-bands [data-gt="abort"]'), cont: !!host.querySelector('.gt-bands [data-gt="continue"]'), tryAgain: !!host.querySelector('.gt-bands [data-gt="help"]') };
        return out;`);
      ok(r.bands && r.bands.length === 2 && /Merging feature/.test(r.bands[0]) && /cannot be reached/.test(r.bands[1]) && r.abort && r.cont && r.tryAgain, label + ': a failure stands under the under-way bar, which keeps Abort and Continue; Try again on it (F81, F139, F43)', J(r));
      // F82, F143: the conflict's lines are the file's own: no empty line after each part, the numbers as in the file.
      r = await evalJs(key, tabPre + `
        host.querySelector('.gt-f[data-conflict][data-file="src/a.js"]').click();
        await wait(() => host.querySelectorAll('.gt-cf').length >= 1);
        await frames();
        const part = (side) => [...host.querySelectorAll('.gt-cf')][0].querySelectorAll('.gt-cf__p')[side === 'a' ? 0 : 1];
        const rows = (el) => [...el.querySelectorAll('.gt-l')].map((x) => [x.querySelector('.gt-ln').textContent, x.querySelector('.gt-code').textContent]);
        const out = { a: rows(part('a')), b: rows(part('b')) };
        host.querySelector('.gt-cf [data-gt="k-pick"][data-v="b"]').click();
        await frames();
        out.kept = rows(host.querySelector('.gt-cf--done'));
        out.after = [...host.querySelectorAll('.gt-l--one')].map((x) => [x.querySelector('.gt-ln').textContent, x.querySelector('.gt-code').textContent]).filter((x) => x[1] === '}');
        return out;`);
      ok(J(r.a) === J([['2', '\tlet a = 2;']]) && J(r.b) === J([['2', '\tlet a = 3;']]) && J(r.kept) === J([['2', '\tlet a = 3;']]) && J(r.after) === J([['3', '}']]), label + ': a conflict\'s lines with their real numbers (2, then 3 for "}"), no blank line after a part (F82, F143)', J(r));
      // F36: the sides chosen are kept for the file and its token when the view changes and comes back.
      r = await evalJs(key, tabPre + `
        const m = window.M;
        if (${narrow}) { m.back(); await frames(); }
        host.querySelector('[data-gt="view"][data-v="graph"]').click();
        await wait(() => host.querySelectorAll('.gt-g[data-h]').length >= 4);
        host.querySelector('[data-gt="view"][data-v="changes"]').click();
        await wait(() => host.querySelector('.gt-f[data-conflict][data-file="src/a.js"]'));
        host.querySelector('.gt-f[data-conflict][data-file="src/a.js"]').click();
        await wait(() => host.querySelectorAll('.gt-cf').length >= 1);
        await frames();
        return { done: host.querySelectorAll('.gt-cf--done').length, resolve: !!host.querySelector('[data-gt="k-done"]:not([disabled])') };`);
      ok(r.done === 1 && r.resolve, label + ': a choice made survives a change of view (kept per file and token) (F36)', J(r));
      // F140: Mark resolved goes on to the next file in conflict, on every width.
      r = await evalJs(key, tabPre + `
        host.querySelector('[data-gt="k-done"]').click();
        await wait(() => { const n = (host.querySelector('.gt-dh__n, .gt-top__t b') || {}).textContent; return n && n !== 'a.js' ? n : null; }, 4000);
        await frames();
        return { name: (host.querySelector('.gt-dh__n, .gt-top__t b') || {}).textContent, sent: (await (await fetch('/__dos')).json()).filter((d) => d.act === 'resolve').map((d) => d.file) };`);
      ok(r.name && r.name !== 'a.js' && J(r.sent) === J(['src/a.js']), label + ': Mark resolved goes on to the next file in conflict (F140)', J(r));
      // F83: a file resolved is listed once, under Resolved, never also as still in conflict.
      r = await evalJs(key, tabPre + `
        const m = window.M;
        if (${narrow}) { m.back(); await frames(); }
        await wait(() => host.querySelector('.gt-f[data-repo=""][data-file="src/a.js"].is-done'), 3000);
        const rows = [...host.querySelectorAll('.gt-f[data-repo=""][data-file="src/a.js"]')];
        return { conflictRows: rows.filter((x) => x.hasAttribute('data-conflict')).length, done: rows.filter((x) => x.classList.contains('is-done')).length };`);
      ok(r.conflictRows === 1 && r.done === 1, label + ': a resolved file is listed once, as resolved, never also as in conflict (F83)', J(r));
      // F135: a file in conflict has no Stage in its menu; staging it as it is asks first.
      r = await evalJs(key, tabPre + `
        const f = host.querySelector('.gt-f[data-conflict]:not(.is-done)');
        f.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 200 }));
        await wait(() => document.querySelector('.gt-menu:not([hidden])'));
        const items = [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"]')].map((x) => (x.querySelector('.ds-mi__title, .shl-row__title') || x).textContent.trim());
        CrundiDS.closeMenu && CrundiDS.closeMenu(); CrundiDS.closeSheet && CrundiDS.closeSheet();
        await new Promise((r) => setTimeout(r, 450));
        return { items };`);
      ok(r.items && r.items[0] === 'Choose what to keep' && !r.items.some((t) => /^Stage/.test(t)), label + ': a file in conflict: Choose what to keep, no Stage (F135)', J(r));
      if (narrow) {
        // No sideways scroll in the conflict view, blame or a commit's diff at 390 (the owner).
        r = await evalJs(key, tabPre + RESET + setSV({ doing: true, longConflict: true }) + `
          await mountTab({});
          const noSide = (sel) => { const els = [...host.querySelectorAll(sel)].filter((x) => x.offsetParent); return els.length ? els.map((x) => x.scrollWidth - x.clientWidth) : null; };
          host.querySelector('.gt-f[data-conflict][data-file="src/a.js"]').click();
          await wait(() => host.querySelectorAll('.gt-cf').length >= 1); await frames();
          const out = { conflict: noSide('.gt-screen .gt-dbody, .gt-screen .gt-diff, .gt-screen .gt-cf'), wrapped: [...host.querySelectorAll('.gt-cf .gt-l')].some((x) => x.getBoundingClientRect().height > 30) };
          // Edit wraps too, and every number and tint is as tall as its wrapped line (F179).
          host.querySelector('[data-gt="k-mode"][data-v="edit"]').click(); await frames();
          {
            const ta = host.querySelector('textarea.gt-edit');
            const put = async (v) => { ta.value = v; ta.dispatchEvent(new Event('input', { bubbles: true })); await frames(); const c = ta.style.height; const h = ta.offsetHeight; ta.style.height = '0px'; const need = ta.scrollHeight; ta.style.height = c; const ls = [...host.querySelectorAll('.gt-ed__l')]; return { n: ls.length, same: ls.map((x) => x.textContent).join('\\n') === v, box: h, need, tall: ls.filter((x) => x.offsetHeight > 30).length, side: ta.scrollWidth - ta.clientWidth, w: ta.clientWidth }; };
            const was = ta.value, L = 'word '.repeat(60) + 'x'.repeat(200);
            out.edit = [await put(was), await put('one\\n' + was + '\\n\\n' + L + '\\n\\tend\\n'), await put(L + '\\n' + was), await put(was)];
          }
          window.M.back(); await frames();
          host.querySelector('[data-gt="view"][data-v="graph"]').click();
          await wait(() => host.querySelectorAll('.gt-g[data-h]').length >= 4);
          host.querySelector('.gt-g[data-h="' + FX['graph-merge'].rows[0].hash + '"]').click();
          await wait(() => host.querySelector('.gt-screen .gt-f'));
          host.querySelector('.gt-screen .gt-f').click();
          await wait(() => host.querySelector('.gt-screen .gd-l')); await frames();
          out.commitDiff = noSide('.gt-screen .gd-pane');
          window.M.back(); await frames(); window.M.back(); await frames();
          window.M.openFile('src/signin.js', 'blame', { repo: '', file: 'src/signin.js' });
          await wait(() => host.querySelector('.gt-l--bl')); await frames();
          out.blame = noSide('.gt-dbody--blame');
          out.doc = document.documentElement.scrollWidth - innerWidth;
          return out;`);
        const flat = (a) => a == null ? [1] : a;
        ok((r.edit || []).length === 4 && r.edit.every((x) => x.same && x.side <= 0 && Math.abs(x.box - x.need) <= 1) && r.edit[1].tall >= 1, label + ': Edit wraps, with its numbers and tints as tall as each wrapped line, also while typing (F179)', J(r.edit));
        ok(flat(r.conflict).every((d) => d === 0) && r.wrapped && flat(r.commitDiff).every((d) => d === 0) && flat(r.blame).every((d) => d === 0) && r.doc <= 0, label + ': no sideways scroll in the conflict view (long lines wrap), a commit\'s diff or blame (the owner, F86)', J(r));
      }
      // F57: on the phone's diff screen a failure is said on the screen too.
      if (narrow) {
        r = await evalJs(key, tabPre + RESET + setSV({ doQ: [{ ok: false, code: 'git', error: 'Git could not stage these lines' }] }) + `
          await mountTab({});
          host.querySelector('.gt-f[data-gt="f-open"][data-staged="0"]:not([data-conflict])').click();
          await wait(() => host.querySelector('.gt-screen .gd-l'));
          const touch = (el) => { const b = el.getBoundingClientRect(), x = b.left + 4, y = b.top + 4, t = new Touch({ identifier: 1, target: el, clientX: x, clientY: y }); el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] })); el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] })); };
          touch(host.querySelector('.gt-screen .gd-no--pick'));
          await frames();
          const st = host.querySelector('.gd-selbar [data-gd="lines"][data-act="stage"]'); if (st) st.click();
          const band = await wait(() => { const b = host.querySelector('.gt-screen .gt-band'); return b && b.offsetParent ? b : null; }, 3000);
          return { band: band ? band.textContent.replace(/\\s+/g, ' ').trim() : null, chose: !!st,
            compact: !!host.querySelector('.gt-screen .gd--compact'), nos: Math.max(...[...host.querySelectorAll('.gt-screen .gd-l:not(.gd-l--eof)')].map((x) => x.querySelectorAll('.gd-no').length)),
            head: (host.querySelector('.gt-screen .gd-hunk__t') || {}).textContent || '', wrap: getComputedStyle(host.querySelector('.gt-screen .gd-code')).whiteSpace };`);
        ok(r.chose && /could not stage these lines/.test(r.band || ''), label + ': a failure on the diff screen is said there, not only on the list (F57)', J(r));
        ok(r.compact && r.nos === 1 && !/^@@/.test(r.head) && /^(break-spaces|pre-wrap)$/.test(r.wrap), label + ': the phone\'s diff: one number column, the function\'s name as the head, long lines wrapped (F86)', J(r));
      }
    }
    // The fix round after UAT 2 (F186 to F221), at 390 and 1920.
    const PAGE_FOCUS = (/:where\(a, button, input[^)]*\):focus-visible \{[^}]*\}/.exec(read('src', 'webapp-html.js')) || [''])[0];
    for (const key of ['gt-390', 'gt-1920']) {
      const narrow = key === 'gt-390', label = 'fix round 2, ' + (narrow ? '390' : '1920');
      // F191: every branch row has its '…' (with no pointer always in sight), and it opens the row's menu.
      let r = await evalJs(key, tabPre + RESET + `
        await mountTab({});
        host.querySelector('[data-gt="branches"]').click();
        await wait(() => document.querySelectorAll('.gt-branches .gt-bi').length >= 3);
        const rows = [...document.querySelectorAll('.gt-branches .gt-bw')];
        const more = rows.map((w) => w.querySelector('.gt-bw__m[aria-label^="More for"]'));
        const seen = more.map((m) => !!m && getComputedStyle(m).display !== 'none');
        const fx = rows.find((w) => /feature\\/x/.test(w.textContent));
        fx.querySelector('.gt-bw__m').click();
        await wait(() => document.querySelector('.gt-menu:not([hidden])'));
        const items = [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"]')].map((x) => (x.querySelector('.ds-mi__title, .shl-row__title') || x).textContent.trim());
        const nested = !!document.querySelector('.gt-branches button button');
        if (CrundiDS.closeMenu) CrundiDS.closeMenu(); if (CrundiDS.closeSheet) CrundiDS.closeSheet();
        await new Promise((r) => setTimeout(r, 450));
        if (CrundiDS.closePop) CrundiDS.closePop(); if (CrundiDS.closeSheet) CrundiDS.closeSheet();
        await new Promise((r) => setTimeout(r, 450));
        return { n: rows.length, more: more.map(Boolean), seen, items, nested };`);
      ok(r.n >= 3 && !!r.more && r.more.every(Boolean) && r.items.some((t) => /^Rename/.test(t)) && !r.nested, label + ': each branch row has its …, which opens its menu (F191, F48e)', J(r));
      if (narrow) ok(!!r.seen && r.seen.every(Boolean), label + ': with no pointer the branch rows\' … is always in sight (F191)', J(r));
      // F222: a collaborator's file in conflict asks nothing; its page says the owner finishes it, with no Try again.
      r = await evalJs(key, tabPre + RESET + setSV({ doing: true }) + `
        await mountTab({ role: 'collaborator' });
        performance.clearResourceTimings();
        host.querySelector('.gt-f[data-conflict][data-file="src/a.js"]').click();
        await wait(() => /The owner will finish this merge/.test(host.textContent), 3000); await frames();
        await new Promise((r) => setTimeout(r, 300));
        const asked = performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname).filter((p) => p === '/api/git/conflict' || p === '/api/git/conflicts');
        const page = host.querySelector('.gt-right, .gt-screen');
        const out = { said: /The owner will finish this merge/.test(host.textContent), asked, retry: !!(page && page.querySelector('[data-gt="k-reload"]')), choose: !!host.querySelector('[data-gt="k-pick"], [data-gt="k-mode"]') };
        if (${narrow}) { window.M.back(); await frames(); }
        return out;`);
      ok(r.said && r.asked && r.asked.length === 0 && !r.retry && !r.choose, label + ': a collaborator\'s file in conflict asks nothing and says the owner will finish the merge, no Try again (F222, F167)', J(r));
      if (narrow) {
        // F213: Amend on one line; the reason whole, on its own line above the button.
        r = await evalJs(key, tabPre + RESET + `
          localStorage.removeItem('crundi_git_msg:demo:');
          await mountTab({});
          const ta = host.querySelector('.gt-commit textarea'); ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); await frames();
          const am = host.querySelector('.gt-commit .gt-amend'), why = host.querySelector('.gt-commit .gt-commit__why'), go = host.querySelector('.gt-commit [data-gt="commit"]');
          return { amendH: am ? Math.round(am.getBoundingClientRect().height) : null, why: why && why.textContent, cut: why ? why.scrollWidth - why.clientWidth : null, above: !!why && why.getBoundingClientRect().bottom <= go.getBoundingClientRect().top + 1 };`);
        ok(r.amendH && r.amendH <= 24 && r.why === 'Write a message first' && r.cut <= 0 && r.above, label + ': Amend stays on one line and the reason is whole, on its own line above the button (F213)', J(r));
        // F93: detached, the hash is never cut, and the band names the branch last checked out.
        r = await evalJs(key, tabPre + RESET + `
          await mountTab({});
          ` + setSV({ detached: true }) + `
          await window.M.store.refresh();
          await wait(() => host.querySelector('.gt-bar .gt-branch--det'), 4000); await frames();
          const b = host.querySelector('.gt-bar .gt-branch--det'), h = b.querySelector('.gt-branch__h'), bb = b.getBoundingClientRect(), hb = h.getBoundingClientRect();
          const out = { hash: h.textContent, inside: hb.right <= bb.right && hb.left >= bb.left, whole: h.scrollWidth <= h.clientWidth + 1, last: [...host.querySelectorAll('[data-gt="checkout-last"]')].map((x) => x.textContent.trim()), over: over() };
          ` + setSV({ detached: false }) + `
          await window.M.store.refresh(); await frames();
          return out;`);
        ok(r.hash === '340f18a' && r.inside && r.whole && !r.over && r.last.includes('Check out dev'), label + ': detached, the hash is whole in its button and the band offers "Check out dev" (F93)', J(r));
      }
    }
    // F85 in real windows of 1280 and 1920 with a commit open: each subject keeps 120 px (or all it needs),
    // a mark is at most 160 and ends in an ellipsis when cut, and the author goes before the time.
    for (const [key, w, h] of [['gt-1280', 1280, 900], ['gt-1920', 1920, 1000]]) {
      if (key === 'gt-1280') { const err = await open(key, w, h, false); ok(!err, 'the tab at 1280: the page opens', err); if (err) continue; }
      const r = await evalJs(key, tabPre + RESET + `
        await mountTab({});
        host.querySelector('[data-gt="view"][data-v="graph"]').click();
        await wait(() => host.querySelectorAll('.gt-g[data-h]').length >= 4); await frames();
        host.querySelectorAll('.gt-g[data-h]')[1].click();
        await wait(() => host.querySelector('.gt-detail .gt-cd'), 4000); await new Promise((r) => setTimeout(r, 200)); await frames();
        const longN = host.querySelector('.gt-g[data-h] .gt-ref__n'); if (longN) longN.textContent = 'feature/a-branch-with-a-name-far-too-long-for-its-mark'; await frames();
        const rows = [], shown = (n) => !!n && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0;
        host.querySelectorAll('.gt-g[data-h]').forEach((g) => {
          const s = g.querySelector('.gt-g__s'), a = g.querySelector('.gt-g__a'), t = g.querySelector('.gt-g__t');
          if (!s) return;
          const refs = [...g.querySelectorAll('.gt-ref')].map((x) => { const l = x.querySelector('.gt-ref__n') || x; return { w: Math.round(x.getBoundingClientRect().width), cut: l.scrollWidth > l.clientWidth + 1, ell: getComputedStyle(l).textOverflow }; });
          rows.push({ sub: Math.round(s.getBoundingClientRect().width), need: Math.min(120, s.scrollWidth), refs, author: shown(a), time: shown(t) });
        });
        const gw = Math.round(host.querySelector('.gt-graph').getBoundingClientRect().width);
        return { gw, n: rows.length, refs: rows.reduce((k, x) => k + x.refs.length, 0), cut: rows.reduce((k, x) => k + x.refs.filter((f) => f.cut).length, 0), maxRef: Math.max(0, ...rows.flatMap((x) => x.refs.map((f) => f.w))), minSub: Math.min(...rows.map((x) => x.sub)),
          author: rows.some((x) => x.author), time: rows.some((x) => x.time),
          bad: rows.filter((x) => x.sub < x.need - 1 || x.refs.some((f) => f.w > 161 || (f.cut && f.ell !== 'ellipsis')) || (!x.time && x.author)) };`);
      ok(r.n >= 4 && r.refs >= 1 && r.cut >= 1 && r.bad.length === 0, 'F85 in a real ' + w + ' window with a commit open: subjects keep 120 px, marks at most 160 with an ellipsis, the author hidden before the time', J(r));
      await shotOf(key, 'r2-graph');
      console.log('    F85 measure at ' + w + ': graph ' + r.gw + ' px, smallest subject ' + r.minSub + ' px, widest mark ' + r.maxRef + ' px, ' + r.cut + ' marks cut, author ' + (r.author ? 'shown' : 'hidden') + ', time ' + (r.time ? 'shown' : 'hidden'));
    }
    // Pictures of what this round changed, on demand (GIT_UI_SHOTS=<folder>).
    if (process.env.GIT_UI_SHOTS) {
      for (const key of ['gt-390', 'gt-1920']) {
        await evalJs(key, tabPre + RESET + setSV({ detached: true }) + `await mountTab({}); host.querySelector('[data-gt="branches"]').click(); await wait(() => document.querySelectorAll('.gt-branches .gt-bi').length >= 3); await new Promise((r) => setTimeout(r, 400)); return 1;`);
        await shotOf(key, 'r2-branches');
        await evalJs(key, tabPre + `if (CrundiDS.closePop) CrundiDS.closePop(); if (CrundiDS.closeSheet) CrundiDS.closeSheet(); await new Promise((r) => setTimeout(r, 450));` + RESET + setSV({ reposErr: { ok: false, code: 'timeout', error: 'Git took too long' } }) + `await mountTab({ noWait: true }); await wait(() => host.querySelector('.gt-failed'), 4000); return 1;`);
        await shotOf(key, 'failed');
        await evalJs(key, tabPre + setSV({ reposErr: null }) + `return 1;`);
        await evalJs(key, tabPre + `if (CrundiDS.closePop) CrundiDS.closePop(); if (CrundiDS.closeSheet) CrundiDS.closeSheet(); await new Promise((r) => setTimeout(r, 450)); localStorage.removeItem('crundi_git_msg:demo:'); return 1;`);
        await shotOf(key, 'r2-detached');
        await evalJs(key, tabPre + RESET + setSV({ doing: true }) + `await mountTab({}); host.querySelector('.gt-f[data-conflict][data-file="src/a.js"]').click(); await wait(() => host.querySelectorAll('.gt-cf').length >= 1); host.querySelector('[data-gt="k-mode"][data-v="edit"]').click(); await frames(); const t = host.querySelector('textarea.gt-edit'); t.value = 'const longest = "' + 'a very long line '.repeat(30) + '";\\n' + t.value; t.dispatchEvent(new Event('input', { bubbles: true })); t.focus(); await frames(); return 1;`);
        await shotOf(key, 'r2-edit');
        await evalJs(key, tabPre + RESET + setSV({ infoErr: { ok: false, code: 'timeout', error: 'Git took too long' }, bump: 9 }) + `host.querySelector('textarea.gt-edit') && host.querySelector('textarea.gt-edit').blur(); if (window.M) window.M.back(); await frames(); await window.M.store.refresh(); await wait(() => host.querySelector('.gt-note--bad'), 3000); await frames(); return 1;`);
        await shotOf(key, 'r2-ierr');
        await evalJs(key, tabPre + RESET + `await mountTab({}); host.querySelector('.gt-f[data-gt="f-open"][data-staged="0"]:not([data-conflict])').click(); await wait(() => host.querySelector('.gd-hunk')); await frames(); return 1;`);
        await shotOf(key, 'r2-diff');
      }
    }
    {
      const key = 'gt-1920', label = 'fix round 2, 1920';
      // F186: Try again and "Stash them, then try again" act on the failure's repository, after another one was chosen.
      let r = await evalJs(key, tabPre + RESET + setSV({ doQ: [{ ok: false, code: 'network', error: 'The remote cannot be reached', act: 'push' }] }) + `
        await mountTab({});
        const fire = (g) => { const b = document.createElement('button'); b.setAttribute('data-gt', g); b.setAttribute('data-repo', 'tools/helper'); host.querySelector('.gt-root').appendChild(b); b.click(); b.remove(); };
        const help = (re) => [...host.querySelectorAll('.gt-bands [data-gt="help"]')].find((x) => re.test(x.textContent));
        const sent = async () => (await (await fetch('/__dos')).json()).map((d) => [d.act, d.repo || '']);
        fire('push');
        await wait(() => help(/Try again/));
        host.querySelector('.gt-f[data-repo=""]').click(); await frames();
        const chosen = window.M._ui.repo;
        await fetch('/__dos');
        help(/Try again/).click();
        await new Promise((r) => setTimeout(r, 400));
        const retry = await sent();
        ` + setSV({ doQ: [{ ok: false, code: 'dirty', error: 'Your changes to 2 files are in the way', act: 'pull' }] }) + `
        fire('pull');
        await wait(() => help(/Stash them/));
        host.querySelector('.gt-f[data-repo=""]').click(); await frames();
        await fetch('/__dos');
        help(/Stash them/).click();
        await new Promise((r) => setTimeout(r, 600));
        return { chosen, retry, stash: await sent() };`);
      ok(r.chosen === '' && J(r.retry) === J([['push', 'tools/helper']]), label + ': Try again acts on the failure\'s repository, not the one chosen since (F186)', J(r));
      ok(J(r.stash) === J([['stash-save', 'tools/helper'], ['pull', 'tools/helper']]), label + ': "Stash them, then try again" stashes and acts again in the failure\'s repository (F186)', J(r));
      // F187: older changes held and one read fails: the error line with Try again above the rows; Try again clears it.
      r = await evalJs(key, tabPre + RESET + `
        await mountTab({});
        const rows0 = host.querySelectorAll('.gt-f[data-repo=""]').length;
        ` + setSV({ infoErr: { ok: false, code: 'timeout', error: 'Git took too long' }, bump: 3 }) + `
        await window.M.store.refresh();
        await wait(() => host.querySelector('.gt-note--bad [data-gt="info-retry"]'), 4000);
        const n = host.querySelector('.gt-note--bad'), f = host.querySelector('.gt-f[data-repo=""]');
        const out = { rows0, rows1: host.querySelectorAll('.gt-f[data-repo=""]').length, line: txt('.gt-note--bad'), above: !!n && !!f && n.getBoundingClientRect().bottom <= f.getBoundingClientRect().top + 1, spin: !!host.querySelector('.gt-loading .ds-spin') };
        ` + setSV({ infoErr: null }) + `
        host.querySelector('.gt-note--bad [data-gt="info-retry"]').click();
        out.gone = !!(await wait(() => !host.querySelector('.gt-note--bad'), 4000));
        // Another folder's row with a branch of 190 characters: the name gives way, the place stays, nothing scrolls sideways.
        const wt = host.querySelector('.gt-wt');
        if (wt) {
          const w = wt.cloneNode(true); wt.after(w); w.querySelector('.gt-wt__b').textContent = 'very-long-branch-name-'.repeat(9);
          const p = w.querySelector('.gt-wt__p').getBoundingClientRect(), r0 = w.getBoundingClientRect(), b = w.querySelector('.gt-wt__b');
          out.wt = { over: w.scrollWidth - w.clientWidth, name: b.scrollWidth > b.clientWidth, place: p.width >= 24 && p.right <= r0.right + 1 };
          w.remove();
        }
        return out;`);
      ok(r.rows0 > 0 && r.rows1 === r.rows0 && /Could not refresh the changes: Git took too long/.test(r.line || '') && /took too long/.test(r.line || '') && r.above && !r.spin, label + ': one failed read with older changes held: the error line with Try again above the rows, no spinner (F187)', J(r));
      ok(r.gone, label + ': Try again reads them and the error line goes (F187)', J(r));
      ok(r.wt && r.wt.over <= 0 && r.wt.name && r.wt.place, label + ': a very long branch open in another folder is shortened, its place stays, and the row scrolls nowhere (owner, 31 Dec)', J(r.wt));
      // F188: a quiet read again of a finished graph draws no "Older commits" row, even when the page redraws meanwhile.
      r = await evalJs(key, tabPre + RESET + `
        await mountTab({});
        host.querySelector('[data-gt="view"][data-v="graph"]').click();
        await wait(() => host.querySelectorAll('.gt-g[data-h]').length >= 4); await frames();
        const p = window.M.store.graphRefresh('');
        window.M.store.retryInfo('');
        await frames();
        const during = !!host.querySelector('.gt-gload');
        await p; await new Promise((r) => setTimeout(r, 400)); await frames();
        return { during, after: !!host.querySelector('.gt-gload'), spin: host.querySelectorAll('.gt-graph .ds-spin').length };`);
      ok(!r.during && !r.after && r.spin === 0, label + ': a finished graph read again quietly keeps no spinner row (F188)', J(r));
      // F216: the first click on a commit keeps the focus on the graph, so the arrows work at once.
      r = await evalJs(key, tabPre + `
        host.querySelector('[data-gt="view"][data-v="changes"]').click(); await frames();
        host.querySelector('[data-gt="view"][data-v="graph"]').click();
        await wait(() => host.querySelectorAll('.gt-g[data-h]').length >= 4); await frames();
        const row = host.querySelectorAll('.gt-g[data-h]')[1], b = row.getBoundingClientRect();
        const at = { bubbles: true, cancelable: true, clientX: b.left + 200, clientY: b.top + 10, button: 0 };
        row.dispatchEvent(new PointerEvent('pointerdown', at)); row.dispatchEvent(new MouseEvent('mousedown', at)); host.querySelector('.gt-graph').focus();
        row.dispatchEvent(new PointerEvent('pointerup', at)); row.dispatchEvent(new MouseEvent('mouseup', at)); row.dispatchEvent(new MouseEvent('click', at));
        await wait(() => host.querySelector('.gt-detail .gt-cd'), 4000); await frames();
        const a = document.activeElement, first = !!a && a.classList.contains('gt-graph');
        a.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); await frames();
        return { first, key: (host.querySelector('.gt-g.is-key') || {}).getAttribute ? host.querySelector('.gt-g.is-key').getAttribute('data-h') : null, second: host.querySelectorAll('.gt-g[data-h]')[2].getAttribute('data-h') };`);
      ok(r.first && r.key === r.second, label + ': after the first click on a commit the graph keeps the focus, and ArrowDown moves on (F216)', J(r));
      // F85: with a commit open in a 1280 tab, no mark runs into the author and every subject keeps 120 px.
      r = await evalJs(key, tabPre + `
        host.style.width = '1280px'; await new Promise((r) => setTimeout(r, 200)); await frames();
        const out = [];
        host.querySelectorAll('.gt-g[data-h]').forEach((g) => {
          const m = g.querySelector('.gt-g__m'), a = g.querySelector('.gt-g__a'), s = g.querySelector('.gt-g__s');
          if (!m || !s) return;
          const mb = m.getBoundingClientRect(), ab = a && getComputedStyle(a).display !== 'none' ? a.getBoundingClientRect() : null, sb = s.getBoundingClientRect();
          const refsOut = [...m.querySelectorAll('.gt-ref')].filter((x) => x.getBoundingClientRect().right > mb.right + 1).length;
          out.push({ into: ab ? mb.right > ab.left + 1 : false, refsOut, sub: Math.round(sb.width), need: Math.min(120, s.scrollWidth) });
        });
        host.style.width = ''; await new Promise((r) => setTimeout(r, 200));
        return { rows: out.length, bad: out.filter((x) => x.into || x.refsOut || x.sub < x.need - 1) };`);
      ok(r.rows >= 4 && r.bad.length === 0, label + ': a 1280 tab with a commit open: marks never run into the author column and each subject keeps 120 px (F85)', J(r));
      // F193: git's merge message goes from the commit box when the merge ends; words the person changed stay.
      r = await evalJs(key, tabPre + RESET + setSV({ doing: true, doingMsg: "Merge branch 'feature/x' into dev" }) + `
        Object.keys(localStorage).filter((k) => /^crundi_git_msg:/.test(k)).forEach((k) => localStorage.removeItem(k));
        await mountTab({});
        const ta = () => host.querySelector('.gt-commit textarea');
        await wait(() => ta() && ta().value, 4000);
        const filled = ta().value;
        ` + setSV({ doing: false, doingMsg: null, bump: 5 }) + `
        await window.M.store.refresh(); await frames();
        await wait(() => ta() && !ta().value, 3000);
        const after = ta() ? ta().value : null;
        ` + setSV({ doing: true, doingMsg: "Merge branch 'feature/x' into dev", bump: 6 }) + `
        await window.M.store.refresh(); await wait(() => ta() && ta().value, 3000);
        const again = ta().value;
        ta().value = again + ', with the fix'; ta().dispatchEvent(new Event('input', { bubbles: true }));
        ` + setSV({ doing: false, doingMsg: null, bump: 7 }) + `
        await window.M.store.refresh(); await frames(); await new Promise((r) => setTimeout(r, 300));
        const edited = ta() ? ta().value : null;
        ta().value = ''; ta().dispatchEvent(new Event('input', { bubbles: true }));
        return { filled, after, again, edited };`);
      ok(/^Merge branch/.test(r.filled || '') && r.after === '' && r.again === r.filled, label + ': git\'s merge message leaves the commit box when the merge ends, and comes back for the same merge again (F193)', J(r));
      ok(/, with the fix$/.test(r.edited || ''), label + ': a merge message the person changed stays when the merge ends (F193)', J(r));
      // F194, F217: no remote: Fetch is off and the greyed Force push has a grey icon; one added, Refresh turns Fetch on.
      r = await evalJs(key, tabPre + RESET + setSV({ noRemote: true }) + `
        await mountTab({});
        host.querySelector('.gt-bar [data-gt="repo-pick"]').click();
        await wait(() => [...document.querySelectorAll('.gt-pr')].some((x) => x.offsetParent)); await frames();
        [...document.querySelectorAll('.gt-pr')].filter((x) => x.offsetParent).find((x) => /helper/.test(x.textContent)).click();
        const fetchB = () => host.querySelector('.gt-bar [data-gt="fetch"]');
        await wait(() => fetchB() && fetchB().disabled && /no remote/.test(fetchB().title), 4000);
        const before = { off: fetchB().disabled, title: fetchB().title };
        host.querySelector('.gt-bar [data-gt="more"]').click();
        await wait(() => document.querySelector('.gt-menu:not([hidden])'));
        const items = [...document.querySelectorAll('.gt-menu:not([hidden]) .ds-mi')];
        const force = items.find((x) => /Force push/.test(x.textContent));
        const fc = force ? { off: force.getAttribute('aria-disabled'), icon: getComputedStyle(force.querySelector('svg')).color, title: getComputedStyle(force.querySelector('.ds-mi__title')).color } : null;
        ` + setSV({ noRemote: false }) + `
        items.find((x) => /^Refresh/.test(x.textContent.trim())).click();
        const on = !!(await wait(() => fetchB() && !fetchB().disabled, 4000));
        return { before, fc, on };`);
      ok(r.before && r.before.off && r.on, label + ': Fetch is off with no remote, and Refresh turns it on once a remote was added (F194)', J(r));
      ok(r.fc && r.fc.off === 'true' && r.fc.icon === r.fc.title, label + ': the greyed "Force push…" has its icon greyed with its label (F217)', J(r));
      // F196, F214, F215: Edit starts from the sides chosen since; text typed stays over a later choice; it wraps at 1920;
      // focused, one ring.
      r = await evalJs(key, tabPre + RESET + setSV({ doing: true }) + `
        await mountTab({});
        host.querySelector('.gt-f[data-conflict][data-file="src/a.js"]').click();
        await wait(() => host.querySelectorAll('.gt-cf').length >= 1);
        const mode = async (v) => { host.querySelector('[data-gt="k-mode"][data-v="' + v + '"]').click(); await frames(); };
        const text = () => host.querySelector('textarea.gt-edit').value;
        await mode('edit'); const first = text();
        await mode('choose'); host.querySelector('.gt-cf [data-gt="k-pick"][data-v="b"]').click(); await frames();
        await mode('edit'); const second = text();
        const ta = host.querySelector('textarea.gt-edit'); ta.value = second + 'typed\\n'; ta.dispatchEvent(new Event('input', { bubbles: true }));
        await mode('choose'); const again = host.querySelector('[data-gt="k-again"]'); if (again) again.click(); await frames();
        await mode('edit'); const third = text();
        const t2 = host.querySelector('textarea.gt-edit'); t2.value = 'x'.repeat(3000) + '\\n' + third; t2.dispatchEvent(new Event('input', { bubbles: true })); await frames();
        const side = t2.scrollWidth - t2.clientWidth, tall = host.querySelector('.gt-ed__l').offsetHeight, box = t2.offsetHeight, layer = host.querySelector('.gt-ed__t').offsetHeight;
        const st = document.createElement('style'); st.textContent = ${JSON.stringify(PAGE_FOCUS)}; document.head.appendChild(st);
        t2.focus(); await frames();
        const cs = getComputedStyle(t2), ring = { shadow: cs.boxShadow, outline: cs.outlineStyle, edge: getComputedStyle(host.querySelector('.gt-ed__g')).borderRightColor, box: getComputedStyle(host.querySelector('.gt-ed')).borderTopColor };
        st.remove(); t2.blur();
        await mode('choose');
        return { first: /<<<<<<</.test(first), second: /<<<<<<</.test(second), third: /typed/.test(third), side, tall, box, layer, ring, rule: ${JSON.stringify(PAGE_FOCUS)}.length > 0 };`);
      ok(r.first && !r.second, label + ': Edit starts from the side chosen since, not the first text with its markers (F196, F115)', J(r));
      ok(r.third, label + ': text typed in Edit stays over a later choice (F196)', J(r));
      ok(r.side <= 0 && r.tall > 100 && Math.abs(r.box - r.layer) <= 2, label + ': the wide Edit wraps a long line, nothing to scroll sideways, its numbers and tints as tall (F214)', J(r));
      ok(r.rule && r.ring && r.ring.shadow === 'none' && r.ring.outline === 'none' && r.ring.edge !== r.ring.box, label + ': focused, Edit has one ring, the box\'s own: none at the numbers\' edge (F215)', J(r));
      // F197: past the listed files, "Staged the N files listed" only when it worked.
      r = await evalJs(key, tabPre + RESET + setSV({ infoMore: 7, stageAns: { ok: false, code: 'git', error: 'Git could not stage it' } }) + `
        await mountTab({});
        TOASTS.length = 0;
        host.querySelector('[data-gt="s-stage-all"][data-repo=""]').click();
        await new Promise((r) => setTimeout(r, 500));
        const failed = TOASTS.map((t) => t[0]);
        ` + setSV({ stageAns: null }) + `
        host.querySelector('[data-gt="s-stage-all"][data-repo=""]').click();
        await wait(() => TOASTS.length, 3000);
        return { failed, worked: TOASTS.map((t) => t[0]) };`);
      ok(!r.failed.some((t) => /^Staged the/.test(t)) && r.worked.some((t) => /^Staged the \d+ files listed; 7 more/.test(t)), label + ': "Staged the N files listed" is said only when the stage worked (F197)', J(r));
      // F117: in a question's list a file still in conflict has its '!' in --warn, and M is --t2.
      r = await evalJs(key, tabPre + `
        const done = CrundiDS.ask({ title: 'Abort the merge?', body: 'Your files return to how they were before', files: [{ file: 'src/a.js', status: 'conflicted' }, { file: 'README.md', status: 'modified' }], confirm: 'Abort', danger: true }, {});
        await wait(() => document.querySelector('.ds-dlg:not([hidden]) .ds-lose__s'));
        const probe = document.createElement('i'); probe.style.color = 'var(--warn)'; probe.style.backgroundColor = 'var(--t2)'; document.body.appendChild(probe);
        const pc = getComputedStyle(probe), warn = pc.color, t2 = pc.backgroundColor; probe.remove();
        const ls = [...document.querySelectorAll('.ds-dlg:not([hidden]) .ds-lose__s')].map((x) => [x.textContent, getComputedStyle(x).color]);
        const names = [...document.querySelectorAll('.ds-dlg:not([hidden]) .ds-lose__n')].map((x) => Math.round(x.getBoundingClientRect().left));
        document.querySelector('.ds-dlg:not([hidden]) [data-ds-dlg="cancel"]').click(); await done;
        return { ls, warn, t2, names };`);
      ok(r.ls && J(r.ls) === J([['!', r.warn], ['M', r.t2]]) && r.names[0] === r.names[1], label + ': a question\'s list: the file in conflict has its \'!\' in --warn, M is --t2, the names in line (F117)', J(r));
      // F212: the toast looks for its place again when the screen under it changes.
      r = await evalJs(key, tabPre + `
        if (!window.CrundiToast) { const sc = document.createElement('script'); sc.src = '/vendor/crundi-toast.js'; document.head.appendChild(sc); await wait(() => window.CrundiToast); }
        CrundiToast.show('Merged feature/x', 'success');
        await new Promise((r) => setTimeout(r, 600));
        const t = document.getElementById('toast'), a = t.getBoundingClientRect();
        const n = document.createElement('button'); n.textContent = 'Abort…'; n.style.cssText = 'position:fixed;z-index:5;left:' + a.left + 'px;top:' + a.top + 'px;width:' + a.width + 'px;height:' + a.height + 'px'; document.body.appendChild(n);
        await new Promise((r) => setTimeout(r, 450));
        const b = t.getBoundingClientRect(), c = n.getBoundingClientRect(); n.remove();
        await new Promise((r) => setTimeout(r, 3000));
        return { moved: b.bottom <= c.top || b.right <= c.left || b.left >= c.right || b.top >= c.bottom, gone: !t.classList.contains('is-open') };`);
      ok(r.moved && r.gone, label + ': the toast moves off a control that came under it after it was shown, then goes (F212)', J(r));
    }
    {
      const key = 'gt-1920', label = 'fix round, 1920';
      // F28: a failure's help acts on its own repository, not the one selected since.
      let r = await evalJs(key, tabPre + RESET + setSV({ doQ: [{ ok: false, code: 'non-fast-forward', error: 'The remote has commits you do not have', act: 'push' }] }) + `
        await mountTab({});
        const b = document.createElement('button'); b.setAttribute('data-gt', 'push'); b.setAttribute('data-repo', 'tools/helper'); host.querySelector('.gt-root').appendChild(b); b.click(); b.remove();
        await wait(() => /commits you do not have/.test(txt('.gt-bands') || ''));
        host.querySelector('.gt-f[data-repo=""]').click();
        await frames();
        const sub = txt('.gt-bands .gt-band');
        const force = [...host.querySelectorAll('.gt-bands [data-gt="help"]')].find((x) => /Force/.test(x.textContent));
        await fetch('/__dos');
        force.click();
        await new Promise((r) => setTimeout(r, 300));
        const dos = (await (await fetch('/__dos')).json()).filter((d) => d.act === 'push');
        document.querySelectorAll('.ds-dlg [data-ds-dlg="cancel"]').forEach((x) => x.click());
        return { sub, dos: dos.map((d) => [d.repo, !!d.force]) };`);
      ok(r.dos && r.dos.length >= 1 && r.dos.every((d) => d[0] === 'tools/helper' && d[1]) && /tools\/helper|helper/.test(r.sub || ''), label + ': a failure says its repository, and its Force push goes to that repository (F28)', J(r));
      // F80: an operation that fails as dirty keeps the way on of the act that started it (Stash them, then try again).
      r = await evalJs(key, tabPre + RESET + setSV({ doQ: [{ ok: true, rev: 'r-o', op: { id: 'op-m', act: 'merge', repo: '', title: 'Merging feature/x', state: 'running', canCancel: false } }], opAns: { ok: true, op: { act: 'merge', repo: '', state: 'failed', endedAt: Date.now(), error: { error: 'Your changes to 2 files are in the way', code: 'dirty', detail: 'error: x' } } } }) + `
        await mountTab({});
        const b = document.createElement('button'); b.setAttribute('data-gt', 'fetch'); host.querySelector('.gt-root').appendChild(b); b.click(); b.remove();
        await wait(() => /in the way/.test(txt('.gt-bands') || ''), 5000);
        return { band: txt('.gt-bands'), help: [...host.querySelectorAll('.gt-bands [data-gt="help"]')].map((x) => x.textContent.trim()) };`);
      ok(/2 files are in the way/.test(r.band || '') && r.help.some((t) => /Stash/.test(t)), label + ': a failed operation keeps its act\'s way on: "Stash them, then try again" (F80)', J(r));
      // F35: a commit still running after 2 s keeps the message until it is done; it fails: the text is still there.
      r = await evalJs(key, tabPre + RESET + setSV({ doQ: [{ ok: true, rev: 'r-c', op: { id: 'op-c', act: 'commit', repo: '', title: 'Committing', state: 'running' } }], opAns: { ok: true, op: { act: 'commit', repo: '', state: 'failed', endedAt: Date.now(), error: { error: 'The pre-commit hook refused it', code: 'hook', detail: 'lint failed' } } } }) + `
        await mountTab({ caps: ['git-commit-act'] });
        const ta = host.querySelector('.gt-commit textarea');
        ta.value = 'Keep this message'; ta.dispatchEvent(new Event('input', { bubbles: true }));
        await frames();
        host.querySelector('.gt-commit [data-gt="commit"]').click();
        await new Promise((r) => setTimeout(r, 300));
        const during = host.querySelector('.gt-commit textarea').value;
        await wait(() => /hook refused/.test(txt('.gt-bands') || ''), 5000);
        return { during, after: host.querySelector('.gt-commit textarea').value, band: txt('.gt-bands') };`);
      ok(r.during === 'Keep this message' && r.after === 'Keep this message' && /hook refused/.test(r.band || ''), label + ': a commit that fails after it ran on keeps its message (F35)', J(r));
      ok(SV.dos.some((d) => d.act === 'commit' && d.message === 'Keep this message' && d.route !== 'commit'), label + ': a commit goes as an act where the server has it, so a slow hook can be cancelled (F201)', J(SV.dos));
      // F27: lines chosen in a diff that then changed: the old token goes with the old lines.
      r = await evalJs(key, tabPre + RESET + `
        await mountTab({});
        host.querySelector('.gt-f[data-gt="f-open"][data-staged="0"]:not([data-conflict])').click();
        await wait(() => host.querySelector('.gt-right .gd-l'));
        host.querySelector('.gt-right .gd-pane--b .gd-no--pick, .gt-right .gd-pane--u .gd-no--pick').click();
        ` + setSV({ diffAlt: true, bump: 1 }) + `
        await window.M.store.refresh();
        await wait(() => /The file changed/.test(txt('.gt-right') || ''), 4000);
        await fetch('/__dos');
        host.querySelector('.gt-right [data-gd="lines"][data-act="stage"]').click();
        await new Promise((r) => setTimeout(r, 300));
        const sent = (await (await fetch('/__dos')).json()).filter((d) => d.act === 'lines');
        return { changed: /The file changed/.test(txt('.gt-right') || ''), sent: sent.map((d) => d.diff) };`);
      ok(r.changed && J(r.sent) === J(['tok-1']), label + ': lines chosen in a diff that changed go with the drawn diff\'s token, so the server says it changed (F27)', J(r));
      // F34: the buttons in a diff's window work; F79: full screen takes the whole width with several repositories, Esc leaves it.
      r = await evalJs(key, tabPre + `
        host.querySelector('.gt-right [data-gt="d-window"]').click();
        await wait(() => document.querySelector('#win .gd-l'));
        await wait(() => document.querySelector('#win .gt-nav'));
        const n0 = (document.querySelector('#win .gt-nav') || {}).textContent;
        document.querySelector('#win [data-gt="d-next"]').click();
        await frames();
        document.querySelector('#win [data-gt="d-next"]').click();
        await frames();
        const nav = [n0, (document.querySelector('#win .gt-nav') || {}).textContent];
        document.getElementById('win').remove();
        host.querySelector('.gt-right [data-gt="d-full"]').click();
        await wait(() => host.querySelector('.gt-two--full .gt-right .gd-l')); await frames();
        const two = host.querySelector('.gt-two'), wFull = Math.round(host.querySelector('.gt-right').getBoundingClientRect().width), wAll = Math.round(two.getBoundingClientRect().width);
        const focusFull = document.activeElement && document.activeElement.getAttribute('data-gt') === 'd-full';
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await wait(() => document.activeElement && document.activeElement.getAttribute('data-gt') === 'd-full', 2000);
        return { nav, wFull, wAll, focusFull, left: !host.querySelector('.gt-two--full'), focusBack: !!document.activeElement && document.activeElement.getAttribute('data-gt') === 'd-full' };`);
      ok(r.nav && r.nav[0] === '1/2' && r.nav[1] === '2/2', label + ': a diff\'s window: its own buttons work (F34)', J(r));
      ok(r.wFull >= r.wAll - 2 && r.focusFull && r.left && r.focusBack, label + ': Full screen takes the whole width with several repositories; Esc leaves it, the focus on its button (F79)', J(r));
      // F30, F136: a graph that fails: said once with Try again, not asked again by itself.
      r = await evalJs(key, tabPre + RESET + setSV({ graphErr: { ok: false, code: 'timeout', error: 'Git took too long' } }) + `
        await mountTab({});
        host.querySelector('[data-gt="view"][data-v="graph"]').click();
        await wait(() => host.querySelector('[data-gt="g-retry"]'), 4000);
        await new Promise((r) => setTimeout(r, 1500));
        const sv = await (await fetch('/__sv')).json();
        return { retry: !!host.querySelector('[data-gt="g-retry"]'), asks: sv.graphAsks, words: /took too long/.test(host.textContent), line: txt('.gt-gmsg .ds-alert--bad .ds-alert__t'), btn: txt('.gt-gmsg .ds-alert__act') };`);
      ok(r.line === 'Could not load the graph: Git took too long' && r.btn === 'Retry', label + ': the graph that did not load is the red line with Retry (ruling 33)', J(r));
      await shotOf(key, 'graph-failed');
      ok(r.retry && r.words && r.asks <= 2, label + ': a graph that fails says so with Try again and is not asked again by itself (F30, F136)', J(r));
      // F31, F138: the graph is read again when shown after the repository moved: once, however often the view is built
      // again while that read is out (the info read re-lays the tab; seen twice on Windows at 1920), and a move during the
      // read leads to another read after it. The graph's answers are held back in the page, so nothing waits on a time.
      r = await evalJs(key, tabPre + RESET + `
        await mountTab({});
        const view = (v) => host.querySelector('[data-gt="view"][data-v="' + v + '"]').click();
        view('graph');
        await wait(() => host.querySelectorAll('.gt-g[data-h]').length >= 4);
        view('changes');
        await wait(() => host.querySelector('.gt-f'));
        const realFetch = window.fetch, held = [];
        let asks = 0;
        window.fetch = (p, i) => {
          if (!String(p).startsWith('/api/git/graph')) return realFetch(p, i);
          asks++;
          return new Promise((res) => held.push(() => res(realFetch(p, i))));
        };
        const release = () => held.splice(0).forEach((f) => f());
        const settled = async () => { await wait(() => !held.length && !window.M.store.graph('').loading, 4000); await frames(); };
        const out = {};
        try {
          ` + setSV({ bump: 2 }) + `
          await window.M.store.refresh(); await frames();
          out.hidden = asks;
          view('graph');
          await wait(() => asks >= 1, 3000); await frames();
          // Built again, twice, while its read is out: no second read.
          view('changes'); await wait(() => host.querySelector('.gt-f')); view('graph'); await frames();
          view('changes'); await wait(() => host.querySelector('.gt-f')); view('graph'); await frames();
          await window.M.store.refresh(); await frames();
          out.rebuilt = asks;
          // A move while that read is out, the graph not on view: after the answer it is still to be read.
          view('changes'); await wait(() => host.querySelector('.gt-f'));
          ` + setSV({ bump: 3 }) + `
          await window.M.store.refresh(); await frames();
          out.movedHidden = asks;
          release(); await settled();
          out.afterAnswer = asks;
          view('graph');
          await wait(() => asks >= 2, 3000); await frames();
          out.shownAgain = asks;
          release(); await settled();
          // On view: a move while its read is out is read again too.
          ` + setSV({ bump: 4 }) + `
          await window.M.store.refresh();
          await wait(() => asks >= 3, 3000);
          ` + setSV({ bump: 5 }) + `
          await window.M.store.refresh();
          await wait(() => asks >= 4, 3000);
          release(); await settled();
          out.onView = asks;
          out.rows = host.querySelectorAll('.gt-g[data-h]').length;
        } finally { window.fetch = realFetch; release(); }
        return out;`);
      ok(r.hidden === 0 && r.rebuilt === 1, label + ': the graph, not on view while the repository moved, is read once when shown, however often its view is built again meanwhile (F31, F138)', J(r));
      ok(r.movedHidden === 1 && r.afterAnswer === 1 && r.shownAgain === 2, label + ': a move while that read is out, off view, is read when the graph is shown again', J(r));
      ok(r.onView === 4 && r.rows >= 4, label + ': on view, a move while its read is out is read again, and the graph is drawn', J(r));
      // F88, F162: Esc from a commit's menu gives the focus back to its row; F85: marks capped, the subject kept.
      r = await evalJs(key, tabPre + `
        const row = host.querySelectorAll('.gt-g[data-h]')[1];
        row.focus(); host.querySelector('.gt-graph').focus();
        host.querySelector('.gt-graph').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
        await frames();
        host.querySelector('.gt-graph').dispatchEvent(new KeyboardEvent('keydown', { key: 'ContextMenu', bubbles: true }));
        await wait(() => document.querySelector('.gt-menu:not([hidden])'));
        await frames();
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await frames(); await new Promise((r) => setTimeout(r, 100));
        const a = document.activeElement;
        const ref = host.querySelector('.gt-g__m .gt-ref'), sub = host.querySelector('.gt-g__m .gt-g__s');
        return { back: !!a && !!a.closest && !!a.closest('.gt-graph'), cls: a && a.className, refMax: ref && getComputedStyle(ref).maxWidth, subMin: sub && getComputedStyle(sub).flexBasis };`);
      ok(r.back, label + ': Esc from a commit\'s menu gives the focus back to the graph and its row (F88, F162)', J(r));
      ok(r.refMax === '160px' && r.subMin === '120px', label + ': ref marks capped at 160 with an ellipsis, the subject keeps 120 (F85, F156)', J(r));
      // F141, F175: the branch list closes after an act from a row's menu; a bad new name stays in it with the reason.
      r = await evalJs(key, tabPre + RESET + `
        await mountTab({});
        host.querySelector('[data-gt="branches"]').click();
        await wait(() => document.querySelectorAll('.gt-branches .gt-bi').length >= 3);
        const inp = document.querySelector('.gt-branches input');
        inp.value = 'bad name'; inp.dispatchEvent(new Event('input', { bubbles: true }));
        await frames();
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        await frames();
        const pop = document.querySelector('.gt-branches');
        const shown = (n) => !!n && n.isConnected && !n.hidden && n.getBoundingClientRect().height > 0;
        const kept = { open: shown(pop), text: inp.value, note: txt('.gt-branches .ds-pop__note') };
        inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true }));
        await frames();
        const fx = [...document.querySelectorAll('.gt-branches .gt-bi')].find((x) => /feature\\/x/.test(x.textContent));
        fx.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 300, clientY: 300 }));
        await wait(() => document.querySelector('.gt-menu:not([hidden])'));
        const it = [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"]')].find((x) => /^Rename/.test(x.textContent.trim()));
        it.click();
        await wait(() => document.querySelector('.ds-dlg:not([hidden])'));
        await frames();
        await new Promise((r) => setTimeout(r, 450));
        const closed = !shown(document.querySelector('.gt-branches'));
        const okOff = document.querySelector('.ds-dlg:not([hidden]) [data-ds-dlg="ok"]');
        const dlgInput = document.querySelector('.ds-dlg:not([hidden]) input');
        dlgInput.value = ''; dlgInput.dispatchEvent(new Event('input', { bubbles: true }));
        const greyed = okOff.disabled;
        document.querySelector('.ds-dlg:not([hidden]) [data-ds-dlg="cancel"]').click();
        return { kept, closed, greyed };`);
      ok(r.kept && r.kept.open && r.kept.text === 'bad name' && /will not work/.test(r.kept.note || ''), label + ': a bad name stays in the branch list with the reason (F175)', J(r));
      ok(r.closed, label + ': an act from a branch row\'s menu closes the list (F141)', J(r));
      ok(r.greyed, label + ': a form\'s button is greyed while its required name is empty (F120)', J(r));
      // Ruling 33: the tab's own first load. Refused: the red line with Retry, which brings it.
      r = await evalJs(key, tabPre + RESET + setSV({ reposErr: { ok: false, code: 'timeout', error: 'Git took too long' } }) + `
        await mountTab({ noWait: true });
        await wait(() => host.querySelector('.gt-failed'), 4000);
        const a = host.querySelector('.gt-failed'), out = { line: txt('.gt-failed .ds-alert__t'), top: a && Math.round(a.getBoundingClientRect().top - host.getBoundingClientRect().top) }; return out;`);
      await shotOf(key, 'failed');
      r.back = await evalJs(key, tabPre + setSV({ reposErr: null }) + `host.querySelector('.gt-failed .ds-alert__act').click(); return !!(await wait(() => host.querySelector('.gt-bar'), 4000));`);
      ok(r.line === 'Could not load the repository: Git took too long' && r.top <= 24 && r.back === true, label + ': a tab that does not load: one red line at the top with Retry, which brings it (ruling 33)', J(r));
      // F91: with rows shown, the list fails: they stay under "Could not refresh the repository", and Retry takes it away.
      r = await evalJs(key, tabPre + setSV({ reposErr: { ok: false, code: 'git', error: 'Could not read git', status: 500 } }) + `
        await window.M.store.refresh();
        const line = await wait(() => host.querySelector('.gt-bands .gt-stale'), 4000), out = { line: line && line.querySelector('.ds-alert__t').textContent, bar: !!host.querySelector('.gt-bar') };
        return out;`);
      await shotOf(key, 'stale');
      Object.assign(r, await evalJs(key, tabPre + setSV({ reposErr: null }) + `
        const line = host.querySelector('.gt-bands .gt-stale'), out = {};
        line && line.querySelector('[data-gt="retry"]').click();
        await wait(() => !host.querySelector('.gt-bands .gt-stale'), 4000);
        out.gone = !host.querySelector('.gt-bands .gt-stale'); return out;`));
      ok(r.line === 'Could not refresh the repository: Could not read git' && r.bar && r.gone, label + ': rows that cannot be asked for again stay, why over them, with Retry (F91)', J(r));
      // F33: info that cannot be read: said with Try again; not asked again by itself.
      r = await evalJs(key, tabPre + RESET + setSV({ infoErr: { ok: false, code: 'timeout', error: 'Git took too long' } }) + `
        await mountTab({ noWait: true });
        await wait(() => /Could not load the changes: Git took too long/.test(host.textContent), 4000);
        // Every repository's first read in (each fails): only what is asked after that counts.
        await new Promise((r) => setTimeout(r, 500));
        performance.clearResourceTimings();
        await window.M.store.refresh(); await new Promise((r) => setTimeout(r, 600));
        const again = performance.getEntriesByType('resource').filter((e) => /\\/api\\/git\\/info/.test(e.name)).length;
        const retry = !!host.querySelector('[data-gt="info-retry"]');
        ` + setSV({ infoErr: null }) + `
        host.querySelector('[data-gt="info-retry"]').click();
        const back = !!(await wait(() => host.querySelector('.gt-f'), 4000));
        return { retry, again, spin: !!host.querySelector('.gt-loading .ds-spin'), back };`);
      ok(r.retry && r.again === 0 && r.back, label + ': changes that cannot be read say so with Try again, never a spinner for ever (F33)', J(r));
      r = await evalJs(key, tabPre + RESET + idleCheck.replace('return {', 'return { open: 1,'));
      ok(r.changes === 0 && r.anims === 0, label + ': after it all, still: nothing changes and nothing animates', J(r));
    }
    // Card 60a28b402c67eb2b (G9): stash a part, at 1440 and 390. The headings' Stash buttons, a file's "Stash this file"
    // (its row's menu and its diff's), the Stashes… choice; only with git-stash-parts, never for a collaborator.
    for (const [key, w, h, mobile] of [['gt-1440', 1440, 900, false], ['gt-390', 390, 844, true]]) {
      const label = 'stash parts, ' + w;
      if (key === 'gt-1440') { const err = await open(key, w, h, mobile); ok(!err, 'the tab at 1440: the page opens', err); if (err) continue; }
      const STASHED = (said) => ({ ok: true, rev: 'r-st', op: { id: 'op-st-' + said.length, act: 'stash-save', repo: '', state: 'done', said } });
      const common = `
        const open = async (el, how) => { if (how === 'ctx') el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 200 })); else el.click(); await wait(() => document.querySelector('.gt-menu:not([hidden])')); await frames(); };
        const items = () => [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"], .gt-menu:not([hidden]) .ds-menu__sep')].map((x) => x.classList.contains('ds-menu__sep') ? '-' : (x.querySelector('.ds-mi__title, .shl-row__title') || x).textContent.trim());
        const pick = async (re) => { const it = [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"]')].find((x) => re.test((x.querySelector('.ds-mi__title, .shl-row__title') || x).textContent.trim())); if (!it) return false; it.click(); await frames(); return true; };
        const shut = async () => { CrundiDS.closeMenu && CrundiDS.closeMenu(); CrundiDS.closeSheet && CrundiDS.closeSheet(); document.querySelectorAll('.gt-pop, .gt-menu').forEach((n) => n.remove()); await frames(); };
        const dos = async () => (await (await fetch('/__dos')).json()).filter((d) => d.act === 'stash-save').map((d) => { const o = {}; Object.keys(d).filter((k) => k !== 'act' && k !== 'project').sort().forEach((k) => { o[k] = d[k]; }); return o; });
        const heads = () => [...host.querySelectorAll('.gt-sect')].filter((s) => s.querySelector('.ds-sect__r [data-repo=""]')).map((s) => ({ t: (s.querySelector('.ds-sect__t') || {}).textContent, b: [...s.querySelectorAll('.ds-sect__r button')].map((b) => b.getAttribute('aria-label')) })).filter((x) => x.t === 'Staged' || x.t === 'Changes');
        const row = (file, staged) => host.querySelector('.gt-f[data-repo=""][data-file="' + file + '"][data-staged="' + (staged ? 1 : 0) + '"]');
        // The head's Stashes button; on the phone it is in the head's More menu.
        const stashes = async () => {
          const b = host.querySelector('[data-gt="stashes"]');
          if (b) b.click();
          else { await open(host.querySelector('[data-gt="more"]')); await pick(/^Stashes/); }
          return wait(() => document.querySelector('.gt-stashes [data-gt="s-save"]'));
        };
        // Choose a repository: wide, its heading opens it; on the phone, the repository picker.
        const repoTo = async (repo) => {
          const go = host.querySelector('[data-gt="repo-go"][data-repo="' + repo + '"]');
          if (go) { go.click(); await frames(); return; }
          host.querySelector('[data-gt="repo-pick"]').click();
          const it = await wait(() => [...document.querySelectorAll('.gt-pr')].find((x) => x.textContent.includes(repo.split('/').pop())));
          if (it) it.click();
          await frames();
        };`;
      // An older server: nothing new is offered (it would stash everything).
      let r = await evalJs(key, tabPre + RESET + common + `
        await mountTab({});
        const out = { heads: heads() };
        await open(row('src/webapp.js', false), 'ctx'); out.menu = items(); await shut();
        await stashes(); await frames();
        out.seg = !!document.querySelector('.gt-stashes [data-gt="s-what"]'); await shut();
        return out;`);
      ok(r.heads && r.heads.every((x) => !x.b.some((b) => /^Stash/.test(b))) && !r.menu.includes('Stash this file') && !r.seg, label + ': an older server (no git-stash-parts): no Stash buttons, no "Stash this file", no choice in Stashes…', J(r));
      // The headings: each its Stash button beside its others; one press stashes that part at once; the toast says how it comes back.
      r = await evalJs(key, tabPre + RESET + setSV({ doQ: [STASHED('Stashed 3 staged files'), STASHED('Stashed 6 unstaged files')] }) + common + `
        await mountTab({ caps: ['git-stash-parts'] });
        TOASTS.length = 0;
        const out = { heads: heads(), over: over() };
        const btns = [...host.querySelectorAll('[data-gt="s-stash-staged"], [data-gt="s-stash-changes"]')];
        out.fit = btns.every((b) => { const r = b.getBoundingClientRect(), s = b.closest('.gt-sect').getBoundingClientRect(); return r.width > 0 && r.right <= s.right + 1 && r.left >= s.left - 1; });
        out.icon = btns.every((b) => !!b.querySelector('svg'));
        host.querySelector('[data-gt="s-stash-staged"][data-repo=""]').click();
        await wait(() => TOASTS.length >= 1, 3000);
        host.querySelector('[data-gt="s-stash-changes"][data-repo=""]').click();
        await wait(() => TOASTS.length >= 2, 3000);
        out.dlg = !!document.querySelector('.ds-dlg:not([hidden])');
        out.toasts = TOASTS.map((t) => t[0]);
        out.sent = await dos();
        return out;`);
      const hs = r.heads || [];
      ok(J(hs.map((x) => x.t)) === J(['Staged', 'Changes']) && J((hs[0] || {}).b) === J(['Stash the staged files', 'Unstage all']) && J((hs[1] || {}).b) === J(['Stash these changes', 'Discard all…', 'Stage all']), label + ': Staged has "Stash the staged files" beside Unstage all; Changes has "Stash these changes" beside Discard all… and Stage all', J(r.heads));
      ok(r.fit && r.icon && !r.over, label + ': the Stash buttons are icons inside their headings, nothing overflows', J(r));
      ok(J(r.sent) === J([{ what: 'staged' }, { what: 'unstaged' }]) && !r.dlg, label + ': one press stashes that part (what staged, what unstaged, no files), with no question', J(r));
      ok(J(r.toasts) === J(['Stashed 3 staged files. Stashes… brings them back', 'Stashed 6 unstaged files. Stashes… brings them back']), label + ': the toast says the server\'s words and that Stashes… brings them back', J(r.toasts));
      await shotOf(key, 'stash-1-list');
      // With several repositories, each acts on its own.
      r = await evalJs(key, tabPre + RESET + setSV({ doQ: [STASHED('Stashed tools/x.js')] }) + common + `
        await repoTo('tools/helper');
        const b = await wait(() => host.querySelector('[data-gt="s-stash-changes"][data-repo="tools/helper"]'), 4000);
        if (b) b.click();
        await new Promise((r) => setTimeout(r, 300));
        const out = { b: !!b, sent: await dos() };
        return out;`);
      ok(r.b && J(r.sent) === J([{ repo: 'tools/helper', what: 'unstaged' }]), label + ': with several repositories, a heading\'s Stash acts on its own', J(r));
      // A file's menu: "Stash this file" in its own part, before Discard…; not for a submodule's own changes.
      r = await evalJs(key, tabPre + RESET + setSV({ doQ: [STASHED('Stashed src/webapp.js'), STASHED('Stashed src/git/run.js')] }) + common + `
        await mountTab({ caps: ['git-stash-parts'] });
        const out = {};
        await open(row('src/webapp.js', false), 'ctx'); out.unstaged = items();
        await pick(/^Stash this file$/);
        await new Promise((r) => setTimeout(r, 300));
        await shut();
        await open(row('src/git/run.js', true), 'ctx'); out.staged = items();
        // For the picture: the new item in view (the phone's sheet is taller than the screen).
        const last = [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"]')].pop();
        if (last) { last.scrollIntoView({ block: 'end' }); await frames(); }
        return out;`);
      const un = r.unstaged || [], sg = r.staged || [];
      // The phone's sheet draws no rules: there the order is checked alone.
      const rule = (list, i) => mobile || list[i] === '-';
      ok(un.indexOf('Stash this file') > 0 && un[un.indexOf('Stash this file') + 1] === 'Discard…' && rule(un, un.indexOf('Stash this file') - 1) && un[un.indexOf('Stash this file') - 1 - (mobile ? 0 : 1)] === 'Copy the path', label + ': a file in Changes: "Stash this file" after Copy the path and a rule, just before Discard…', J(un));
      ok(sg[sg.length - 1] === 'Stash this file' && rule(sg, sg.length - 2) && !sg.includes('Discard…'), label + ': a staged file: "Stash this file" last, after a rule (no Discard… there)', J(sg));
      await shotOf(key, 'stash-2-menu');
      r = await evalJs(key, tabPre + common + `
        await pick(/^Stash this file$/);
        await new Promise((r) => setTimeout(r, 300));
        await shut();
        const out = { sent: await dos() };
        await open(host.querySelector('.gt-f[data-repo=""][data-file="libs/shared"]'), 'ctx'); out.sub = items(); await shut();
        return out;`);
      ok(J(r.sent) === J([{ files: ['src/webapp.js'], what: 'unstaged' }, { files: ['src/git/run.js'], what: 'staged' }]), label + ': "Stash this file" stashes that file\'s own part only', J(r));
      ok(r.sub && r.sub.length && !r.sub.includes('Stash this file'), label + ': a submodule\'s own changes are not offered', J(r.sub));
      // The open diff's menu has it too; wide, where the head shows that menu's items as buttons, it is one of them.
      r = await evalJs(key, tabPre + RESET + setSV({ doQ: [STASHED('Stashed src/webapp.js'), STASHED('Stashed src/webapp.js')] }) + common + `
        await mountTab({ caps: ['git-stash-parts'] });
        row('src/webapp.js', false).click();
        const shown = (b) => b.getBoundingClientRect().width > 0;
        await wait(() => host.querySelector('.gt-dh, .gt-top [data-gt="d-more"]'), 4000); await frames();
        const out = {};
        const btn = [...host.querySelectorAll('[data-gt="d-stash"]')].find(shown);
        out.btn = btn ? btn.getAttribute('aria-label') : null;
        if (btn) { btn.click(); await new Promise((r) => setTimeout(r, 300)); out.byBtn = await dos(); }
        // A narrow diff (its pane under 800): the More menu.
        const pane = [...host.querySelectorAll('.gt-dh')].find(shown) || host;
        if (!${mobile}) { pane.style.maxWidth = '600px'; await frames(); await frames(); }
        const more = await wait(() => [...host.querySelectorAll('[data-gt="d-more"]')].find(shown), 3000);
        out.btnNarrow = !![...host.querySelectorAll('[data-gt="d-stash"]')].find(shown);
        if (more) { await open(more); out.menu = items(); await pick(/^Stash this file$/); await new Promise((r) => setTimeout(r, 300)); out.byMenu = await dos(); }
        await shut();
        pane.style.maxWidth = '';
        if (${mobile}) { window.M.back(); await frames(); }
        return out;`);
      const dm = r.menu || [], ONE = J([{ files: ['src/webapp.js'], what: 'unstaged' }]);
      ok(dm.indexOf('Stash this file') > 0 && dm[dm.indexOf('Stash this file') + 1] === 'Discard…' && J(r.byMenu) === ONE && !r.btnNarrow, label + ': the open diff\'s More menu: "Stash this file" before Discard…, and it stashes that file', J(r));
      if (!mobile) ok(r.btn === 'Stash this file' && J(r.byBtn) === ONE, label + ': a wide diff\'s head: "Stash this file" as its button, as history, blame and the file are', J(r));
      // Stashes…: both parts there: Everything | Staged | Not staged over the name, Everything first; the untracked tick only with Everything.
      r = await evalJs(key, tabPre + RESET + setSV({ doQ: [STASHED('Stashed 3 staged files')] }) + common + `
        await mountTab({ caps: ['git-stash-parts'] });
        TOASTS.length = 0;
        await stashes();
        await wait(() => document.querySelector('.gt-stashes [data-gt="s-what"]')); await frames();
        const P = document.querySelector('.gt-stashes');
        const seg = () => [...P.querySelectorAll('[data-gt="s-what"]')].map((b) => [b.firstChild.textContent, b.getAttribute('aria-checked')]);
        const tick = () => { const u = P.querySelector('.gt-pop__un'); return !!u && !u.hidden && u.getBoundingClientRect().height > 0; };
        return { seg0: seg(), tick0: tick(), above: P.querySelector('[data-gt="s-what"]').getBoundingClientRect().bottom <= P.querySelector('[data-gt="s-msg"]').getBoundingClientRect().top, over: P.scrollWidth > P.clientWidth + 1 };`);
      ok(J((r.seg0 || []).map((x) => x[0])) === J(['Everything', 'Staged', 'Not staged']) && r.seg0[0][1] === 'true' && r.above && !r.over, label + ': Stashes… with both parts: Everything | Staged | Not staged over the name, Everything chosen', J(r));
      await shotOf(key, 'stash-3-pop');
      const tick0 = r.tick0;
      r = await evalJs(key, tabPre + `
        const P = document.querySelector('.gt-stashes');
        const b = P.querySelector('[data-gt="s-what"][data-v="staged"]'); b.focus(); b.click(); await frames();
        const u = P.querySelector('.gt-pop__un');
        return { seg1: [...P.querySelectorAll('[data-gt="s-what"]')].map((b) => b.getAttribute('aria-checked')), tick1: !!u && !u.hidden && u.getBoundingClientRect().height > 0 };`);
      ok(tick0 && !r.tick1 && J(r.seg1) === J(['false', 'true', 'false']), label + ': the untracked tick only with Everything', J(r));
      await shotOf(key, 'stash-4-pop-staged');
      r = await evalJs(key, tabPre + common + `
        const P = document.querySelector('.gt-stashes');
        const m = P.querySelector('[data-gt="s-msg"]'); m.value = 'Half done'; m.dispatchEvent(new Event('input', { bubbles: true }));
        P.querySelector('[data-gt="s-save"]').click();
        await wait(() => TOASTS.length >= 1, 3000);
        const out = { sent: await dos(), toasts: TOASTS.map((t) => t[0]) };
        await stashes(); await frames();
        document.querySelector('.gt-stashes [data-gt="s-save"]').click();
        await new Promise((r) => setTimeout(r, 300));
        out.all = await dos();
        await shut();
        return out;`);
      ok(J(r.sent) === J([{ message: 'Half done', what: 'staged' }]) && J(r.toasts) === J(['Stashed 3 staged files. Stashes… brings them back']), label + ': Stashes… with Staged chosen stashes that part, with its name', J(r));
      ok(J(r.all) === J([{ untracked: true }]), label + ': Everything stays as it was: everything, with the untracked tick', J(r.all));
      // Off while a merge is under way, as the plain stash; a collaborator has none of it.
      r = await evalJs(key, tabPre + RESET + setSV({ doing: true }) + common + `
        await mountTab({ caps: ['git-stash-parts'] });
        await wait(() => /Merging feature/.test(txt('.gt-bands') || ''));
        const b = host.querySelector('[data-gt="s-stash-changes"][data-repo=""]');
        const out = { off: !!b && b.disabled, why: b && b.title };
        await open(row('src/webapp.js', false), 'ctx');
        const it = [...document.querySelectorAll('.gt-menu:not([hidden]) [role^="menuitem"]')].find((x) => /Stash this file/.test(x.textContent));
        out.menuOff = !!it && it.getAttribute('aria-disabled') === 'true';
        await shut();
        ` + setSV({ doing: false }) + `
        await mountTab({ caps: ['git-stash-parts'], role: 'collaborator' });
        out.collab = host.querySelectorAll('[data-gt="s-stash-staged"], [data-gt="s-stash-changes"]').length;
        await open(row('src/webapp.js', false), 'ctx'); out.collabMenu = items(); await shut();
        return out;`);
      ok(r.off && /Finish the merge/.test(r.why || '') && r.menuOff, label + ': during a merge the Stash buttons and the menu item are off and say why', J(r));
      ok(r.collab === 0 && !(r.collabMenu || []).includes('Stash this file'), label + ': a collaborator: no Stash buttons, no "Stash this file"', J(r));
      r = await evalJs(key, tabPre + RESET + `await mountTab({ caps: ['git-stash-parts'] });` + idleCheck);
      ok(r.changes === 0 && r.anims === 0, label + ': still: nothing changes and nothing animates', J(r));
    }
    // No console errors from the two scripts.
    for (const key of ['gd-1280', 'gd-700', 'gd-390', 'gd-1280-panel', 'gt-1440', 'gt-1920', 'gt-700', 'gt-390', 'gt-420']) {
      const c = await H({ type: 'browserConsole', key });
      const errs = (c.logs || []).filter((l) => /error/i.test(l.type || l.level || '') || /Uncaught|TypeError|ReferenceError/.test(l.text || '')).map((l) => l.text || J(l)).filter((t) => /crundi-(diff|git)|CrundiDiff|CrundiGit/.test(t));
      ok(errs.length === 0, key + ': no errors from the scripts', errs.join('\n'));
    }
  } finally {
    for (const key of ['gd-1280', 'gd-700', 'gd-390', 'gd-1280-panel', 'gt-1280', 'gt-1440', 'gt-1920', 'gt-700', 'gt-390', 'gt-420']) await H({ type: 'browserClose', key }).catch(() => {});
    await headless.shutdown().catch(() => {});
    server.close();
  }
}

// ─── 5. The page's hooks ─────────────────────────────────────────────────
console.log('git ui: the page\'s hooks (src/webapp-html.js)');
{
  const HTML = read('src', 'webapp-html.js');
  ok(!/crundi_git_next/.test(HTML) && /function gitTabOn\(\) \{ return !!window\.CrundiGit; \}/.test(HTML), 'the new tab is on: no crundi_git_next any more');
  ok(!/function (loadGitInfo|gitPanelHtml|renderGitFile|gitStage|gitViewDiff|feOpenDiff|stageChunk|wordDiffHtml|myersMiddle|simpleDiff)\(/.test(HTML) && !/gitRefreshTimer|case 'git-(stage|unstage|commit|push|pull|diff|discard)'|diff-stage-chunk/.test(HTML), 'today\'s Git JS is gone, its actions and its 8 s timer too');
  ok(!/\.(git-branch|git-files|git-file|git-section-head|git-commit-bar|git-commit-btns)\b/.test(HTML) && !/git-empty/.test(HTML), 'today\'s Git CSS is gone');
  ok(/if \(tab === 'git'\) gitTabShow\(\);/.test(HTML) && /else if \(kind === 'git'\) gitTabShow\(\);/.test(HTML), 'the tab and the workbench panel show it');
  ok(/if \(gitTab && gitTab\.back && gitTab\.back\(\)\) return true;/.test(HTML), 'the phone\'s Back steps back inside the tab first');
  ok(/const COLLAB_HIDDEN_TABS = \['secrets'/.test(HTML) && /const COLLAB_HIDDEN_WB = \['factory', 'notes'\];/.test(HTML), 'a collaborator sees the Git tab and panel (O1)');
  ok(/openWindow: \(title\) =>[\s\S]{0,700}CrundiFiles\.openWindow\(\{/.test(HTML) && /onClose: \(\) => done\.splice\(0\)/.test(HTML), 'Open in a window: the page\'s floating window, told when it closes');
  ok(/if \(gitTab && tab !== 'git' && !\(tab === 'workbench' && wbCells\.some\(c => c\.kind === 'git'\)\)\) gitTab\.hide\(\);/.test(HTML), 'leaving it, with no Git panel on screen, stops its quiet question');
  ok(/if \(gitTab\) gitTab\.setProject\(alias\);/.test(HTML), 'switching project switches it');
  ok(/es\.addEventListener\('git', [\s\S]{0,160}gitTab\.event\('git'/.test(HTML) && /es\.addEventListener\('git-op', [\s\S]{0,160}gitTab\.event\('git-op'/.test(HTML), 'the git and git-op events reach it');
  const CSS = read('src', 'design-system', 'git.css');
  ok(!/@keyframes|animation\s*:|transition\s*:/.test(CSS), 'git.css has no animation or transition of its own');
  const sels = CSS.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|\})\s*([^{}@]+)\{/g) || [];
  const bad = sels.map((s) => s.replace(/^\}?\s*/, '').replace(/\{$/, '').trim()).flatMap((s) => s.split(',').map((x) => x.trim())).filter((x) => x && !/^\.(gt-|gd(?![A-Za-z0-9_])|gd-|ds(?![A-Za-z0-9_])|ds-)/.test(x));
  ok(bad.length === 0, 'every selector of git.css starts .gt-, .gd, .gd- or .ds', bad.slice(0, 5).join(' | '));
  const OLD = /var\(--(bg-primary|bg-secondary|bg-tertiary|bg-card|bg-hover|border|border-subtle|text-primary|text-secondary|text-muted|green|yellow|red|radius|radius-sm)\b/;
  ok(!OLD.test(CSS), 'git.css reads no old alias');
  for (const f of ['crundi-diff.js', 'crundi-git.js']) {
    const src = read('app', 'vendor', f);
    ok(!/setInterval\(/.test(src), f + ': no interval');
    ok(!/console\.(log|debug)\(/.test(src), f + ': no debug output');
  }
}

rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
console.log(`\ngit ui: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
