#!/usr/bin/env node
/**
 * A still screen, counted (next-4.md G; "Reading the worktrees does not slow the rail or poll git on a still
 * screen"). Opens a page of a dev Crundi in headless Chrome through a counting proxy, lets it settle, then
 * for a minute counts:
 *   - HTTP requests the page makes (method and path),
 *   - websocket traffic each way (chunks and bytes; the server's own pushes are counted, not judged),
 *   - git processes the server starts (from the git shim's log: pair.sh starts every server with
 *     docs/build/next-4-review/git-shim first in PATH, which logs each call to <run>/<name>.git.log),
 *   - what the page draws: requestAnimationFrame callbacks and running animations.
 *
 *   node idle-count.mjs --server 4726 --key-file <data>/.api-key --git-log <file> [--listen 4729]
 *        [--path /] [--width 1440 --height 900] [--settle 20] [--seconds 60] [--expand] [--baseline] [--json <file>]
 *
 * --expand     before settling, opens every project's worktree arrow it finds ([data-worktree-toggle],
 *              or an element whose aria-label starts with "Worktrees"), so the rows are on screen.
 * --baseline   report only (today's measure); without it, exits 1 when the window had a request or a git call.
 * --proxy-only no browser: the proxy alone, for a client of any kind (the PC client, a phone) pointed at
 *              http://127.0.0.1:<listen>. Waits (up to --wait seconds, default 600) for the client's first
 *              request, lets it settle, then counts the same way (requests, websocket, git); frames are the
 *              client's own to count (the PC harness's frame meter, Android's CountingTransport at rest).
 * Binds 127.0.0.1:<listen> only. Chrome is the server's own headless module, its profile in a temp folder.
 */
import http from 'node:http';
import net from 'node:net';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 && a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : d; };
const flag = (k) => a.includes('--' + k);
const SERVER = Number(opt('server', 0)), LISTEN = Number(opt('listen', 4729));
const KEY = flag('proxy-only') ? 'unused' : readFileSync(String(opt('key-file', '')), 'utf8').trim();
const GITLOG = opt('git-log', '');
const PATH_ = opt('path', '/'), W = Number(opt('width', 1440)), H = Number(opt('height', 900));
const SETTLE = Number(opt('settle', 20)), SECONDS = Number(opt('seconds', 60));
if (!SERVER || !KEY) { console.error('usage: idle-count.mjs --server <port> --key-file <file> [--git-log <file>] ...'); process.exit(2); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── The counting proxy ──
let counting = false;
const reqs = [], ws = { up: { n: 0, bytes: 0 }, down: { n: 0, bytes: 0 } }, allReqs = [];
const proxy = http.createServer((req, res) => {
  const t = Date.now();
  allReqs.push({ t, m: req.method, p: req.url });
  if (counting) reqs.push({ t, m: req.method, p: req.url.replace(/([?&](token|key)=)[^&]+/g, '$1…') });
  const up = http.request({ host: '127.0.0.1', port: SERVER, method: req.method, path: req.url, headers: { ...req.headers, host: `127.0.0.1:${SERVER}` } }, (r) => { res.writeHead(r.statusCode || 502, r.headers); r.pipe(res); });
  up.on('error', (e) => { if (!res.headersSent) res.writeHead(502); res.end(String(e.message)); });
  req.pipe(up);
});
proxy.on('upgrade', (req, sock, head) => {
  const up = net.connect(SERVER, '127.0.0.1', () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${/^host$/i.test(req.rawHeaders[i]) ? `127.0.0.1:${SERVER}` : req.rawHeaders[i + 1]}`);
    up.write(lines.join('\r\n') + '\r\n\r\n'); if (head && head.length) up.write(head);
    sock.on('data', (d) => { if (counting) { ws.up.n++; ws.up.bytes += d.length; } up.write(d); });
    up.on('data', (d) => { if (counting) { ws.down.n++; ws.down.bytes += d.length; } sock.write(d); });
  });
  up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy());
  up.on('close', () => sock.destroy()); sock.on('close', () => up.destroy());
});
await new Promise((ok, no) => { proxy.once('error', no); proxy.listen(LISTEN, '127.0.0.1', ok); });
const base = `http://127.0.0.1:${LISTEN}`;

if (flag('proxy-only')) {
  const gitLines = () => (GITLOG && existsSync(GITLOG) ? readFileSync(GITLOG, 'utf8').split('\n').filter(Boolean) : []);
  console.log(`point the client at ${base} (counting starts ${SETTLE} s after its first request)`);
  const waitEnd = Date.now() + Number(opt('wait', 600)) * 1000;
  while (!allReqs.length && Date.now() < waitEnd) await sleep(500);
  if (!allReqs.length) { console.error('idle-count: no client came'); proxy.close(); process.exit(2); }
  console.log(`first request: ${allReqs[0].m} ${allReqs[0].p.split('?')[0]}; settling ${SETTLE} s (leave the screen as it is to be counted)`);
  await sleep(SETTLE * 1000);
  const git0 = gitLines().length, t0 = Date.now();
  counting = true; await sleep(SECONDS * 1000); counting = false;
  const gitIn = gitLines().slice(git0);
  const byPath = {}; for (const r of reqs) { const k = `${r.m} ${r.p.split('?')[0]}`; byPath[k] = (byPath[k] || 0) + 1; }
  const gitBy = {}; for (const l of gitIn) { const g = (l.split('\t')[2] || l).split(' ').slice(0, 2).join(' '); gitBy[g] = (gitBy[g] || 0) + 1; }
  const res = { server: SERVER, client: opt('client', 'any'), seconds: SECONDS, settle: SETTLE, at: new Date(t0).toISOString(), requests: reqs.length, byPath, websocket: ws, git: gitIn.length, gitBy, gitSample: gitIn.slice(0, 10), requestsBeforeWindow: allReqs.length - reqs.length };
  console.log(`still screen of ${res.client}, ${SECONDS} s after ${SETTLE} s settled:`);
  console.log(`  HTTP requests: ${reqs.length}${reqs.length ? '  ' + JSON.stringify(byPath) : ''}`);
  console.log(`  websocket: up ${ws.up.n} chunks / ${ws.up.bytes} B, down ${ws.down.n} chunks / ${ws.down.bytes} B`);
  console.log(`  git processes: ${gitIn.length}${gitIn.length ? '  ' + JSON.stringify(gitBy) : ''}${GITLOG ? '' : ' (no --git-log: not counted)'}`);
  if (opt('json', '')) writeFileSync(opt('json', ''), JSON.stringify(res, null, 1));
  proxy.close();
  process.exit(!flag('baseline') && (reqs.length || gitIn.length) ? 1 : 0);
}

// ── The browser ──
const scratch = mkdtempSync(join(tmpdir(), 'idle-count-'));
writeFileSync(join(scratch, '.env'), '');
Object.assign(process.env, { DATA_DIR: scratch, DOTENV_PATH: join(scratch, '.env'), CRUNDI_DEV: '1', CRUNDI_CHROME_IDLE_MS: '600000' });
const browser = await import(join(ROOT, 'src', 'browser-headless.js'));
if (!browser.isSupported()) { console.error('no Chrome (set CRUNDI_CHROME)'); process.exit(1); }
let out = null, code = 0;
const k = 'idle-count';
const ev = async (c) => { const r = await browser.handle({ type: 'browserEval', key: k, code: c }); if (!r.ok) throw new Error(r.error); return r.result; };
const gitLines = () => (GITLOG && existsSync(GITLOG) ? readFileSync(GITLOG, 'utf8').split('\n').filter(Boolean) : []);
try {
  const s = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: KEY }) })).json();
  if (!s.ok) throw new Error('sign-in refused: ' + s.error);
  await fetch(base + '/api/whatsnew/seen', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: '{}' }).catch(() => {});
  const o = await browser.handle({ type: 'browserOpen', key: k, url: base + '/dev/idle-count-start', width: W, height: H, mobile: W < 600, dpr: 1 });
  if (!o.ok) throw new Error('could not open a page: ' + o.error);
  await ev(`localStorage.setItem("crundi_token", ${JSON.stringify(s.token)}); localStorage.setItem("crundi_refresh", ${JSON.stringify(s.refreshToken)}); "ok"`);
  const nav = await browser.handle({ type: 'browserNavigate', key: k, url: base + PATH_ });
  if (!nav.ok) throw new Error('could not open ' + PATH_ + ': ' + nav.error);
  await sleep(3000);
  let expanded = 0;
  if (flag('expand')) {
    expanded = await ev(`(() => { const els = [...document.querySelectorAll('[data-worktree-toggle], [aria-label^="Worktrees"], [aria-label^="Show worktrees"]')]; for (const e of els) if (e.getAttribute('aria-expanded') !== 'true') e.click(); return els.length; })()`);
  }
  await sleep(SETTLE * 1000);
  // The page's drawing, from now on.
  await ev(`(() => { window.__idle = { raf: 0, since: performance.now() }; const r = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => r((t) => { window.__idle.raf++; return f(t); }); return "ok"; })()`);
  const git0 = gitLines().length, t0 = Date.now();
  counting = true;
  await sleep(SECONDS * 1000);
  counting = false;
  const gitIn = gitLines().slice(git0);
  const drawnRaw = await ev(`JSON.stringify((() => ({ raf: window.__idle.raf, animations: document.getAnimations().filter((x) => x.playState === 'running').map((x) => (x.animationName || x.constructor.name) + ' on ' + (x.effect && x.effect.target ? (x.effect.target.id || x.effect.target.className || x.effect.target.tagName) : '?')).slice(0, 20), projects: document.querySelectorAll('[data-project], .rail-project, .project-row').length, hidden: document.hidden }))())`);
  const drawn = typeof drawnRaw === 'string' ? JSON.parse(drawnRaw) : drawnRaw;
  const byPath = {}; for (const r of reqs) byPath[`${r.m} ${r.p.split('?')[0]}`] = (byPath[`${r.m} ${r.p.split('?')[0]}`] || 0) + 1;
  const gitBy = {}; for (const l of gitIn) { const args = l.split('\t')[2] || l; const g = args.split(' ').slice(0, 2).join(' '); gitBy[g] = (gitBy[g] || 0) + 1; }
  out = { server: SERVER, path: PATH_, viewport: `${W}x${H}`, settle: SECONDS && SETTLE, seconds: SECONDS, expanded, at: new Date(t0).toISOString(),
    requests: reqs.length, byPath, websocket: ws, git: gitIn.length, gitBy, gitSample: gitIn.slice(0, 10), drawn, requestsBeforeWindow: allReqs.length - reqs.length };
  console.log(`still screen ${PATH_} at ${W}x${H}, ${SECONDS} s after ${SETTLE} s settled${flag('expand') ? `, ${expanded} arrows opened` : ''}:`);
  console.log(`  HTTP requests: ${reqs.length}${reqs.length ? '  ' + JSON.stringify(byPath) : ''}`);
  console.log(`  websocket: up ${ws.up.n} chunks / ${ws.up.bytes} B, down ${ws.down.n} chunks / ${ws.down.bytes} B`);
  console.log(`  git processes: ${gitIn.length}${gitIn.length ? '  ' + JSON.stringify(gitBy) : ''}${GITLOG ? '' : ' (no --git-log: not counted)'}`);
  console.log(`  drawn: ${drawn.raf} animation frames, ${drawn.animations.length} running animations${drawn.animations.length ? ': ' + drawn.animations.join(', ') : ''}`);
  if (!flag('baseline') && (reqs.length || gitIn.length || drawn.raf || drawn.animations.length)) code = 1;
} catch (err) {
  console.error('idle-count: ' + (err.message || err)); code = 2;
} finally {
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  await browser.shutdown().catch(() => {});
  proxy.close();
  rmSync(scratch, { recursive: true, force: true });
}
if (out && opt('json', '')) writeFileSync(opt('json', ''), JSON.stringify(out, null, 1));
process.exit(code);
