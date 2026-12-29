#!/usr/bin/env node
/**
 * test-file-serving.mjs: a file that cannot be read never stops the server.
 *
 * A read stream piped into a response with no error listener throws its error
 * as an uncaught exception, and src/index.js shuts the server down on one:
 * one download of a file the server may not read ended every chat on it.
 *   - no createReadStream in src/ is piped without an error listener;
 *   - on a real web app: a folder, a missing file, a file the server may not
 *     read, a pipe, and a file cut short while it is read each end their own
 *     response, and the server answers the next request.
 *
 * Run: node scripts/test-file-serving.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, chmodSync, truncateSync, realpathSync, openSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import http from 'node:http';

let failed = 0; let passed = 0;
const ok = (cond, name, detail = '') => { if (cond) passed++; else failed++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond || !detail ? '' : '\n      ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`); };
const uncaught = [];
process.on('uncaughtException', (e) => { uncaught.push(e); });

// ─── The source: every piped read is heard ───
const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? files(join(d, e.name)) : /\.(js|mjs)$/.test(e.name) ? [join(d, e.name)] : []);
/** The createReadStream(…) calls in `code` whose chain reaches .pipe( with no .on('error' before it. */
function unheard(code) {
  const out = [];
  for (const m of code.matchAll(/\bcreateReadStream\(/g)) {
    // Past the call's own brackets, then along the chain to the end of the statement.
    const skip = (i) => { let n = 1; while (i < code.length && n) { if (code[i] === '(') n++; else if (code[i] === ')') n--; i++; } return i; };
    let i = skip(m.index + m[0].length); let heard = false;
    for (;;) {
      const next = /^\s*\.(\w+)\(/.exec(code.slice(i, i + 200));
      if (!next) break;
      const at = i + next[0].length;
      if (next[1] === 'on' && /^\s*['"]error['"]/.test(code.slice(at, at + 20))) heard = true;
      if (next[1] === 'pipe' && !heard) { out.push(code.slice(0, m.index).split('\n').length); break; }
      i = skip(at);
    }
  }
  return out;
}
ok(unheard('createReadStream(f).pipe(res);').length === 1 && unheard("createReadStream(f, { a: g(1) })\n  .on('error', () => end()).pipe(res)").length === 0, 'the check tells the two apart');
const bad = files(src).flatMap((f) => unheard(readFileSync(f, 'utf8')).map((n) => `${relative(src, f)}:${n}`));
ok(bad.length === 0, 'src/: no createReadStream is piped without an error listener (use sendFile, src/vendor-file.js)', bad.join(', '));

// ─── A real web app ───
const t = realpathSync.native(mkdtempSync(join(tmpdir(), 'crundi-file-serving-')));
const h = join(t, 'home'); const data = join(h, 'data'); const proj = join(t, 'proj');
mkdirSync(data, { recursive: true }); mkdirSync(proj, { recursive: true });
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_)/.test(k)) delete process.env[k];
Object.assign(process.env, { HOME: h, USERPROFILE: h, DATA_DIR: data, WEB_HOST: '127.0.0.1', DOTENV_PATH: join(data, '.env'), PROJECTS_DIR: join(t, 'none'), HOMEPOOL_DISABLE: '1', DISABLE_TUNNEL: '1', FACTORY_WORKTREES_DIR: join(h, 'fw'), COLLAB_WORKTREES_DIR: join(h, 'cw') });
writeFileSync(process.env.DOTENV_PATH, '');
writeFileSync(join(data, 'projects.json'), JSON.stringify({ srv: { path: proj, name: 'Srv' } }));
const { config } = await import('../src/config.js');
config.tlsMode = 'off'; config.webPort = 0; config.webHost = '127.0.0.1';
const { createWebApp } = await import('../src/webapp.js');
const app = createWebApp({ config, claudeTerminals: null, claudeUi: null, bot: null, mcpDispatch: async () => ({}), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const base = 'http://127.0.0.1:' + app.getPort();
let token = '';
/** { status, body, cut }: cut when the connection ended before the whole answer. */
const get = (path) => new Promise((resolve) => {
  const req = http.get(base + path, { headers: token ? { Authorization: 'Bearer ' + token } : {}, agent: false }, (res) => {
    const parts = []; const end = (cut) => resolve({ status: res.statusCode, body: Buffer.concat(parts), cut });
    res.on('data', (b) => parts.push(b)); res.on('end', () => end(!res.complete)); res.on('error', () => end(true)); res.on('aborted', () => end(true));
  });
  req.on('error', (e) => resolve({ status: 0, body: Buffer.alloc(0), cut: true, error: e.code }));
  req.setTimeout(8000, () => { req.destroy(); resolve({ status: 0, body: Buffer.alloc(0), cut: true, error: 'no answer in 8 s' }); });
});
const post = async (path, body) => (await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) })).json();
const dl = (file) => get(`/api/files/download?${new URLSearchParams({ project: 'srv', file })}`);
const up = async (name) => { const n = uncaught.length; writeFileSync(join(proj, 'fine.txt'), 'fine'); const r = await dl('fine.txt'); ok(n === 0 && uncaught.length === 0 && r.status === 200 && r.body.toString() === 'fine', `${name}: nothing uncaught, and the next request is answered`, uncaught.map(String).join('; ') || r); };

try {
  const s = await post('/api/auth/setup', { method: 'password', password: 'file-serving-test' });
  token = s.token || s.accessToken || '';
  ok(!!token, 'signed in as the owner');

  mkdirSync(join(proj, 'folder'));
  let r = await dl('folder');
  ok(r.status === 400, 'download of a folder: refused', r.status);
  r = await dl('nothing-here.txt');
  ok(r.status === 404, 'download of a missing file: 404', r.status);
  await up('a folder and a missing file');

  // A file the server may not read: the plain way this happened. (Root reads anything; Windows has no such mode.)
  if (process.platform !== 'win32' && process.getuid() !== 0) {
    writeFileSync(join(proj, 'secret.bin'), 'x'.repeat(5000)); chmodSync(join(proj, 'secret.bin'), 0);
    r = await dl('secret.bin');
    ok(r.cut || r.status >= 400, 'download of a file the server may not read: that response ends', { ...r, body: r.body.length });
    await up('an unreadable file');
    chmodSync(join(proj, 'secret.bin'), 0o600);
  } else console.log('SKIP  an unreadable file (this account reads every file)');
  if (process.platform !== 'win32') {
    execFileSync('mkfifo', [join(proj, 'pipe')]);
    r = await dl('pipe');
    ok(r.status === 400, 'download of a pipe: refused, not waited on', r);
    await up('a pipe');
  }

  // Cut short while it is read.
  const big = join(proj, 'big.bin'); closeSync(openSync(big, 'w')); truncateSync(big, 200 * 1024 * 1024);
  await new Promise((resolve) => {
    const req = http.get(`${base}/api/files/download?${new URLSearchParams({ project: 'srv', file: 'big.bin' })}`, { headers: { Authorization: 'Bearer ' + token }, agent: false }, (res) => {
      res.once('data', () => { res.pause(); try { truncateSync(big, 0); rmSync(big); } catch { /* held open on Windows */ } res.resume(); });
      res.on('end', resolve); res.on('error', resolve); res.on('aborted', resolve);
      setTimeout(() => { req.destroy(); resolve(); }, 6000).unref();
    });
    req.on('error', resolve);
  });
  await up('a file cut short and removed while it is read');

  // Media whose file has become a folder, or is gone.
  const m = await post('/api/media/upload', { project: 'srv', name: 'pic.png', data: Buffer.from('not really').toString('base64'), type: 'image/png' });
  const id = m.item?.id || m.media?.id || m.id || '';
  ok(!!id, 'a media file is added', m);
  const { getMedia, mediaFilePath } = await import('../src/media-store.js');
  const fp = mediaFilePath(getMedia(id));
  r = await get('/api/media/raw/' + id);
  ok(r.status === 200 && r.body.toString() === 'not really', 'a media file is sent whole', r.status);
  rmSync(fp); mkdirSync(fp);
  r = await get('/api/media/raw/' + id);
  ok(r.status === 404, 'media that is a folder now: 404', r.status);
  rmSync(fp, { recursive: true });
  r = await get('/api/media/raw/' + id);
  ok(r.status === 404, 'media whose file is gone: 404', r.status);
  await up('media that cannot be read');

  for (const p of ['/assets/no-such.png', '/dl/' + 'a'.repeat(64)]) { r = await get(p); ok(r.status === 404 || r.status === 410, `${p.slice(0, 20)}: ${r.status}`, r.status); }
  await up('the open routes');
} catch (e) { ok(false, 'the test ran to the end', e.stack || String(e)); }

try { await app.stop?.(); } catch { /* ending anyway */ }
// Windows keeps the server's open files busy: then the folder stays. (An error here would
// be swallowed by the listener above, and the test would never end.)
try { rmSync(t, { recursive: true, force: true, maxRetries: 3 }); } catch { /* left in the temp folder */ }
console.log(failed ? `\n${failed} failed` : `\nall ${passed} passed`);
process.exit(failed ? 1 : 0);
