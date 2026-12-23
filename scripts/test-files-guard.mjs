#!/usr/bin/env node
/**
 * test-files-guard.mjs — the Files routes that keep a person's work (UAT 7b,
 * contract 1 'files-guard'; F69, F70, F72, F75, FI9, FI12, FI15, F22), on a real web app in
 * process, on 127.0.0.1 and a port the system picks, with a project in a temporary folder:
 *   - read answers rev; write with base refuses a newer copy (stale), a deleted one (gone), and
 *     base 'none' refuses a file that is there; without base, as before;
 *   - upload with fresh never replaces a file; an empty file can be uploaded;
 *   - transfer refuses more than 200 items and moves nothing;
 *   - a download of a name beyond Latin-1 works, by the route and by /dl/;
 *   - a broken link is deleted, its target never; a link to a folder is listed as a folder;
 *   - search finds a nested repository's file after a root with many matches, and says it cut.
 *
 * Run: node scripts/test-files-guard.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync, lstatSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

let failed = 0; let passed = 0;
const ok = (cond, name, detail = '') => { if (cond) passed++; else failed++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond || !detail ? '' : '\n      ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`); };

const t = realpathSync.native(mkdtempSync(join(tmpdir(), 'crundi-files-guard-')));
const h = join(t, 'home'); const data = join(h, 'data'); const proj = join(t, 'proj');
mkdirSync(data, { recursive: true }); mkdirSync(proj, { recursive: true });
const emptyCfg = join(h, 'empty.gitconfig'); writeFileSync(emptyCfg, '');
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_)/.test(k)) delete process.env[k];
Object.assign(process.env, {
  HOME: h, USERPROFILE: h, DATA_DIR: data, DOTENV_PATH: join(data, '.env'), PROJECTS_DIR: join(t, 'no-projects-here'),
  HOMEPOOL_DISABLE: '1', DISABLE_TUNNEL: '1', GIT_CONFIG_GLOBAL: emptyCfg, GIT_CONFIG_SYSTEM: emptyCfg, GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Ada', GIT_AUTHOR_EMAIL: 'ada@example.com', GIT_COMMITTER_NAME: 'Ada', GIT_COMMITTER_EMAIL: 'ada@example.com',
  FACTORY_WORKTREES_DIR: join(h, 'fw'), COLLAB_WORKTREES_DIR: join(h, 'cw'),
});
writeFileSync(process.env.DOTENV_PATH, '');
writeFileSync(join(data, 'projects.json'), JSON.stringify({ guard: { path: proj, name: 'Guard' } }));
const gitIn = (cwd, ...a) => execFileSync('git', a, { cwd, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });

const { config } = await import('../src/config.js');
config.tlsMode = 'off'; config.webPort = 0; config.webHost = '127.0.0.1';
const { createWebApp, contentDisposition } = await import('../src/webapp.js');
const app = createWebApp({ config, claudeTerminals: null, claudeUi: null, bot: null, mcpDispatch: async () => ({}), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const base = 'http://127.0.0.1:' + app.getPort();
let token = '';
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const buf = Buffer.from(await r.arrayBuffer());
  let d = null; try { d = JSON.parse(buf.toString('utf8')); } catch { d = buf; }
  return { status: r.status, d, headers: r.headers };
};
const get = (path, q) => call('GET', `${path}?${new URLSearchParams({ project: 'guard', ...q })}`);
const post = (path, body) => call('POST', path, { project: 'guard', ...body });
const rev = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const at = (...p) => join(proj, ...p);
const text = (...p) => readFileSync(at(...p), 'utf8').replace(/\r\n/g, '\n');

try {
  const s = await call('POST', '/api/auth/setup', { method: 'password', password: 'files-guard-test' });
  token = s.d && (s.d.token || s.d.accessToken) || '';
  ok(!!token, 'signed in as the owner');
  const { HANDSHAKE_PATH } = await import('../src/client-version.js');
  const caps = await call('GET', HANDSHAKE_PATH);
  ok(JSON.stringify(caps.d).includes('files-guard'), 'files-guard is in the capabilities', caps.d);

  // ─── read and write with base (F70) ───
  writeFileSync(at('a.txt'), 'one\n');
  let r = await get('/api/files/read', { file: 'a.txt' });
  ok(r.d.ok && r.d.rev === rev('one\n') && /^[0-9a-f]{16}$/.test(r.d.rev), 'read answers rev, 16 hex of the sha-256 of the bytes', r.d);
  const r1 = r.d.rev;
  r = await post('/api/files/write', { file: 'a.txt', content: 'two\n', base: r1 });
  ok(r.status === 200 && r.d.ok && r.d.rev === rev('two\n') && text('a.txt') === 'two\n', 'write with the rev it was read at: written, with the new rev', r.d);
  writeFileSync(at('a.txt'), 'changed elsewhere\n');
  r = await post('/api/files/write', { file: 'a.txt', content: 'mine\n', base: rev('two\n') });
  ok(r.status === 409 && r.d.code === 'stale' && text('a.txt') === 'changed elsewhere\n', 'write over a newer copy: 409 stale, and the newer copy stays', r.d);
  rmSync(at('a.txt'));
  r = await post('/api/files/write', { file: 'a.txt', content: 'mine\n', base: rev('changed elsewhere\n') });
  ok(r.status === 409 && r.d.code === 'gone' && !existsSync(at('a.txt')), 'write to a file deleted since: 409 gone, nothing made', r.d);
  r = await post('/api/files/write', { file: 'n.txt', content: 'new\n', base: 'none' });
  ok(r.d.ok && text('n.txt') === 'new\n' && r.d.rev === rev('new\n'), "base 'none' makes a new file");
  r = await post('/api/files/write', { file: 'n.txt', content: 'over\n', base: 'none' });
  ok(r.status === 409 && r.d.code === 'stale' && text('n.txt') === 'new\n', "base 'none' over a file that is there: 409 stale", r.d);
  r = await post('/api/files/write', { file: 'n.txt', content: 'as before\n' });
  ok(r.d.ok && text('n.txt') === 'as before\n', 'without base, as before: written');
  r = await post('/api/files/write', { file: 'n.txt', content: '', base: rev('as before\n') });
  ok(r.d.ok && readFileSync(at('n.txt')).length === 0, 'a file can be saved empty');

  // ─── upload with fresh (F69), and an empty file (FI9) ───
  mkdirSync(at('drop'), { recursive: true });
  writeFileSync(at('drop', 'a.txt'), 'there already\n');
  r = await post('/api/files/upload', { dir: 'drop', name: 'a.txt', data: Buffer.from('dropped\n').toString('base64'), fresh: true });
  ok(r.status === 409 && r.d.code === 'exists' && text('drop', 'a.txt') === 'there already\n', 'upload with fresh onto a file that is there: 409 exists, the file stays', r.d);
  r = await post('/api/files/upload', { dir: 'drop', name: 'b.txt', data: Buffer.from('dropped\n').toString('base64'), fresh: true });
  ok(r.d.ok && text('drop', 'b.txt') === 'dropped\n', 'upload with fresh of a new name: written');
  r = await post('/api/files/upload', { dir: 'drop', name: 'empty.txt', data: '' });
  ok(r.d.ok && existsSync(at('drop', 'empty.txt')) && readFileSync(at('drop', 'empty.txt')).length === 0, 'an empty file can be uploaded', r.d);
  r = await post('/api/files/upload', { dir: 'drop', name: 'b.txt', data: '' });
  ok(r.d.ok && readFileSync(at('drop', 'b.txt')).length === 0, 'and a file replaced by an empty one (without fresh, as before)', r.d);
  r = await post('/api/files/upload', { dir: 'drop', name: 'c.txt' });
  ok(r.status === 400, 'an upload without data is still refused');
  // A folder with that name (F210): said as a folder, never code exists (which asks to replace it).
  mkdirSync(at('drop', 'sub'), { recursive: true });
  for (const fresh of [true, false]) {
    r = await post('/api/files/upload', { dir: 'drop', name: 'sub', data: Buffer.from('x').toString('base64'), fresh });
    ok(!r.d.ok && r.d.code !== 'exists' && /folder/i.test(r.d.error || '') && lstatSync(at('drop', 'sub')).isDirectory(), `an upload onto a folder's name${fresh ? ' with fresh' : ''}: a folder has that name, not code exists (F210)`, r.d);
  }

  // ─── a file over 1 MB (F208): code too-large, its size and its rev, so a save over it can be guarded ───
  const big = 'b'.repeat(1024 * 1024 + 10) + '\n';
  writeFileSync(at('big.txt'), big);
  r = await get('/api/files/read', { file: 'big.txt' });
  ok(!r.d.ok && r.d.code === 'too-large' && r.d.size === big.length && r.d.rev === rev(big) && /too large/i.test(r.d.error || ''), 'reading a file over 1 MB answers too-large, with its size and its rev (F208)', { ...r.d });
  r = await post('/api/files/write', { file: 'big.txt', content: 'small now\n', base: rev(big) });
  ok(r.d.ok && text('big.txt') === 'small now\n', 'and a save with that rev goes through (F208)', r.d);

  // ─── transfer of more than 200 (F72) ───
  mkdirSync(at('many'), { recursive: true }); mkdirSync(at('dest'), { recursive: true });
  const names = Array.from({ length: 201 }, (_, i) => `many/f${i}.txt`);
  for (const n of names) writeFileSync(at(n), 'x');
  r = await post('/api/files/transfer', { op: 'move', to: 'dest', items: names });
  ok(r.status === 400 && r.d.code === 'too-many' && existsSync(at('many', 'f0.txt')) && !existsSync(at('dest', 'f0.txt')), 'moving 201 items is refused, and nothing moves', r.d);
  r = await post('/api/files/transfer', { op: 'move', to: 'dest', items: names.slice(0, 200) });
  ok(r.d.ok && r.d.done.length === 200 && existsSync(at('dest', 'f199.txt')) && existsSync(at('many', 'f200.txt')), 'a batch of 200 moves', r.d.error);

  // ─── downloads of any name (F75) ───
  const odd = 'ދިވެހި “quote” 😀.txt';
  writeFileSync(at(odd), 'odd name\n');
  r = await get('/api/files/download', { file: odd });
  const cd = r.headers.get('content-disposition') || '';
  ok(r.status === 200 && Buffer.isBuffer(r.d) && r.d.toString() === 'odd name\n', 'a name beyond Latin-1 downloads', r.status);
  ok(/filename\*=UTF-8''/.test(cd) && decodeURIComponent(cd.split("UTF-8''")[1]) === odd && /filename="[\x20-\x7e]+"/.test(cd), 'with the real name in filename* and an ASCII stand-in', cd);
  r = await post('/api/files/download-link', { file: odd });
  const dl = r.d.ok ? await call('GET', r.d.url) : { status: 0, headers: new Map() };
  ok(dl.status === 200 && /filename\*=UTF-8''/.test(dl.headers.get('content-disposition') || ''), 'and by its /dl/ link', dl.status);
  ok(contentDisposition('inline', "it's (1)*.png") === `inline; filename="it's (1)*.png"; filename*=UTF-8''it%27s%20%281%29%2A.png`, 'the header escapes what RFC 5987 does not allow');

  // ─── links: a broken one is deleted (FI12), a folder's is a folder (FI15) ───
  let canLink = true;
  try { mkdirSync(at('real-dir')); writeFileSync(at('real-dir', 'in.txt'), 'in'); symlinkSync(at('real-dir'), at('dir-link'), 'dir'); symlinkSync(at('missing-target'), at('broken-link'), 'file'); } catch { canLink = false; }
  if (canLink) {
    r = await get('/api/files/list', { dir: '' });
    const e = (r.d.entries || []).find((x) => x.name === 'dir-link');
    ok(e && e.type === 'dir' && e.link === true, 'a link to a folder is listed as a folder', e);
    r = await get('/api/files/list', { dir: 'dir-link' });
    ok(r.d.ok && r.d.entries.some((x) => x.name === 'in.txt'), 'and opens as one');
    r = await post('/api/files/delete', { file: 'broken-link' });
    let still = true; try { lstatSync(at('broken-link')); } catch { still = false; }
    ok(r.d.ok && !still, 'a broken link is deleted', r.d);
    r = await post('/api/files/delete', { file: 'dir-link' });
    ok(r.d.ok && existsSync(at('real-dir', 'in.txt')), 'deleting a link to a folder leaves the folder and its files');
  } else console.log('SKIP  links: this system will not make one here');

  // ─── search reaches a nested repository after a large root (F22) ───
  const sr = join(t, 'search'); mkdirSync(sr, { recursive: true });
  writeFileSync(join(data, 'projects.json'), JSON.stringify({ guard: { path: proj, name: 'Guard' }, search: { path: sr, name: 'Search' } }));
  gitIn(sr, 'init', '-q');
  for (let i = 0; i < 500; i++) writeFileSync(join(sr, `match-${i}.txt`), 'x');
  writeFileSync(join(sr, '.gitignore'), 'tools/helper/\n');
  mkdirSync(join(sr, 'tools', 'helper'), { recursive: true });
  gitIn(join(sr, 'tools', 'helper'), 'init', '-q');
  writeFileSync(join(sr, 'tools', 'helper', 'match-nested.txt'), 'x');
  r = await call('GET', `/api/files/search?${new URLSearchParams({ project: 'search', q: 'match' })}`);
  ok(r.d.ok && r.d.entries.some((x) => x.rel === 'tools/helper/match-nested.txt'), 'search finds the nested repository\'s file after 500 matches in the root', r.d.error || r.d.entries?.length);
  ok(r.d.truncated === true && r.d.entries.length <= 400, 'and says it left some out', [r.d.truncated, r.d.entries?.length]);
  r = await call('GET', `/api/files/search?${new URLSearchParams({ project: 'search', q: 'nested' })}`);
  ok(r.d.ok && r.d.entries.length === 1 && r.d.truncated === false, 'a search with few matches is not cut', r.d);

  // ─── the walk is asynchronous, and stops when the request is gone (F199) ───
  const wk = join(t, 'walk');
  for (let i = 0; i < 40; i++) for (let j = 0; j < 60; j++) { const d = join(wk, `top${i}`, `sub${j}`); mkdirSync(d, { recursive: true }); writeFileSync(join(d, 'f.txt'), 'x'); }
  writeFileSync(join(data, 'projects.json'), JSON.stringify({ guard: { path: proj, name: 'Guard' }, search: { path: sr, name: 'Search' }, walk: { path: wk, name: 'Walk' } }));
  const fsp = (await import('node:fs')).promises;
  const realReaddir = fsp.readdir;
  let reads = 0;
  fsp.readdir = function (...a) { reads++; return realReaddir.apply(this, a); };
  try {
    let gap = 0; let last = Date.now();
    const tick = setInterval(() => { const n = Date.now(); gap = Math.max(gap, n - last); last = n; }, 5);
    await call('GET', `/api/files/search?${new URLSearchParams({ project: 'walk', q: 'warm' })}`); // the repositories' walk, kept for a while
    const t0 = reads;
    r = await call('GET', `/api/files/search?${new URLSearchParams({ project: 'walk', q: 'nothing-like-it' })}`);
    clearInterval(tick);
    const all = reads - t0;
    ok(r.d.ok && all === 1 + 40 + 40 * 60, 'the walk reads every folder, one by one (F199)', { all, d: r.d });
    ok(gap < 1000, 'and the server keeps answering while it walks', gap);
    const ac = new AbortController();
    const start = reads;
    const p = fetch(`${base}/api/files/search?${new URLSearchParams({ project: 'walk', q: 'nothing-like-it' })}`, { headers: { Authorization: 'Bearer ' + token }, signal: ac.signal }).catch(() => null);
    const until = Date.now() + 3000;
    while (reads - start < 20 && Date.now() < until) await new Promise((res) => setImmediate(res));
    ac.abort(); await p;
    await new Promise((res) => setTimeout(res, 300));
    const c1 = reads - start;
    await new Promise((res) => setTimeout(res, 300));
    const c2 = reads - start;
    ok(c1 >= 20 && c1 === c2 && c1 < all, 'a search whose request is gone stops walking (F199)', { c1, c2, all });
    // A repository of many files: git's list is gone through a part at a time, the server given back between (F199).
    const bg = join(t, 'bigrepo');
    for (let i = 0; i < 12; i++) { mkdirSync(join(bg, `d${i}`), { recursive: true }); for (let j = 0; j < 1000; j++) writeFileSync(join(bg, `d${i}`, `f${j}.txt`), ''); }
    gitIn(bg, 'init', '-q');
    writeFileSync(join(data, 'projects.json'), JSON.stringify({ guard: { path: proj, name: 'Guard' }, walk: { path: wk, name: 'Walk' }, big: { path: bg, name: 'Big' } }));
    await call('GET', `/api/files/search?${new URLSearchParams({ project: 'big', q: 'warm' })}`);
    const realImm = globalThis.setImmediate;
    let gave = 0;
    globalThis.setImmediate = function (...a) { gave++; return realImm.apply(this, a); };
    try { r = await call('GET', `/api/files/search?${new URLSearchParams({ project: 'big', q: 'f999' })}`); } finally { globalThis.setImmediate = realImm; }
    ok(r.d.ok && r.d.entries.length === 12 && gave >= 2, 'a repository of 12,000 files is searched a part at a time, the server given back between (F199)', { gave, n: r.d.entries?.length, e: r.d.error });
  } finally { fsp.readdir = realReaddir; }
} finally {
  await app.stop();
  // Windows holds an open database: the temp folder is then the system's to clear.
  try { rmSync(t, { recursive: true, force: true, maxRetries: 3 }); } catch { /* as above */ }
}
console.log(failed ? `\nfiles guard: ${failed} failed, ${passed} passed` : `\nfiles guard: all ${passed} passed`);
process.exit(failed ? 1 : 0);
