#!/usr/bin/env node
// Every tab and every Settings page in the states a server can leave them in, at 1024 and at the smallest window
// (800): as the server has it (a fresh server: most are empty), on an older server (the routes answer 404: "not
// supported by this server", never a blank page or a crash) and failed (500: why, with Retry). The client signs in
// through a front of our own that answers for the routes of the screen under test. It fails on a crash or an empty
// page; the pictures (native-v2/screens/states/<screen>-<state>-<width>.png) are for the comparison with the web.
//
//   native-v2/tools/test-server.sh 4880 --bare
//   CRUNDI_TEST_SERVER=http://localhost:4880 CRUNDI_TEST_PORT=4881 NATIVE_BIN=… tools/pc-run.sh node native-v2/test/states.mjs
//   ONLY=git,notes,settings:voice   some screens; STATES=old,failed   some states; WIDTHS=800   some widths.

import * as t from './lib.mjs';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';
import { readPng } from './png.mjs';

// What each screen reads (the client's own routes, crates/*/src).
const TABS = {
  inbox: ['/api/inbox'], git: ['/api/git'], files: ['/api/files'], kanban: ['/api/kanban'], notes: ['/api/notes'], mindmap: ['/api/mindmap'],
  media: ['/api/media'], panels: ['/api/widgets'], factories: ['/api/factories'], schedule: ['/api/schedules'], services: ['/api/services'],
  docker: ['/api/docker'], homepool: ['/api/homepool'], workers: ['/api/workers'], browsers: ['/api/browsers'],
  info: ['/api/stats', '/api/server-logs', '/api/maintenance', '/api/tunnel', '/api/forwards', '/api/collaborators'], secrets: ['/api/secrets'],
};
const PAGES = {
  server: ['/api/update', '/api/claude-update', '/api/settings'], config: ['/api/settings'], backup: ['/api/backup'], chats: ['/api/chat-defaults', '/api/claude-autocompact'],
  prompt: ['/api/settings'], skills: ['/api/skills'], general: ['/api/settings'], voice: ['/api/voice'], kid: ['/api/voice/kid'], notifications: ['/api/notify', '/api/push', '/api/settings'],
  signin: ['/api/auth/config', '/api/auth/oauth'], pin: ['/api/lock'], sessions: ['/api/auth/sessions'], phone: ['/api/push/mobile', '/api/pair'], device: ['/api/settings'], whatsnew: ['/api/update'],
};
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const STATES = (process.env.STATES || 'old,failed,as-is').split(',').filter(Boolean);
const WIDTHS = (process.env.WIDTHS || '1024,800').split(',').map(Number).filter(Boolean);

// ─── The front: the server as it is, except the routes of the screen under test ───
const up = new URL(process.env.CRUNDI_TEST_SERVER || 'http://127.0.0.1:1');
let mode = { state: 'as-is', routes: [] };
const asked = [];
const front = createServer((q, a) => {
  const hit = mode.state !== 'as-is' && mode.routes.some((r) => q.url === r || q.url.startsWith(r + '/') || q.url.startsWith(r + '?'));
  if (hit) {
    asked.push(`${mode.state} ${q.method} ${q.url}`);
    q.resume();
    const [status, body] = mode.state === 'old' ? [404, { error: 'Not found' }] : [500, { error: 'The stub server failed on purpose' }];
    a.writeHead(status, { 'content-type': 'application/json' });
    a.end(JSON.stringify(body));
    return;
  }
  const u = request({ host: up.hostname, port: up.port, method: q.method, path: q.url, headers: { ...q.headers, host: up.host } }, (r) => { a.writeHead(r.statusCode, r.headers); a.flushHeaders(); r.pipe(a); });
  u.on('error', () => a.destroy()); a.on('close', () => u.destroy()); q.pipe(u);
});
// The live events and the terminals come over sockets of their own: passed as they are.
front.on('upgrade', (q, c, head) => {
  const u = connect(Number(up.port), up.hostname, () => { u.write(`${q.method} ${q.url} HTTP/1.1\r\n${q.rawHeaders.reduce((l, x, i) => l + x + (i % 2 ? '\r\n' : ': '), '')}\r\n`); u.write(head); u.pipe(c); c.pipe(u); });
  u.on('error', () => c.destroy()); c.on('error', () => u.destroy()); c.on('close', () => u.destroy());
});
await new Promise((r) => front.listen(0, '127.0.0.1', r));

const T = await t.begin('states', { via: `http://127.0.0.1:${front.address().port}` });
const SHOTS = join(new URL('..', import.meta.url).pathname, 'screens', 'states');

/** How much of the page under the bars is drawn: pixels not of the ground's colour (a blank page has a few). */
function drawn(file) {
  const { w, h, rgba } = readPng(file);
  const top = Math.min(h - 1, 96), left = Math.min(w - 1, 64);
  const at = (x, y) => (y * w + x) * 4;
  const g = at(w - 8, h - 8);
  const ground = [rgba[g], rgba[g + 1], rgba[g + 2]];
  let n = 0;
  for (let y = top; y < h; y += 2) for (let x = left; x < w; x += 2) {
    const i = at(x, y);
    if (Math.abs(rgba[i] - ground[0]) + Math.abs(rgba[i + 1] - ground[1]) + Math.abs(rgba[i + 2] - ground[2]) > 24) n++;
  }
  return n;
}

const screens = [...Object.keys(TABS).map((id) => ({ key: id, tab: id, routes: TABS[id] })),
  ...Object.keys(PAGES).map((id) => ({ key: `settings:${id}`, tab: 'settings', page: id, routes: PAGES[id] }))];
const summary = [];
// The older server and the failure first, at both widths: each screen meets them before anything was read (a first
// load, as on a server that never had it), then as the server has it.
for (const state of STATES) {
  for (const width of WIDTHS) {
    await T.d.send({ cmd: 'resize', w: width, h: 720 });
    await t.sleep(600);
    for (const s of screens) {
      if (ONLY.length && !ONLY.includes(s.key) && !ONLY.includes(s.tab)) continue;
      if (T.exited) break;
      mode = { state, routes: s.routes };
      const n0 = asked.length;
      // Away and back: the screen reads what it shows again as it comes on show.
      await T.ui('tab', s.tab === 'workbench' ? 'git' : 'workbench');
      await t.sleep(300);
      await T.ui('tab', s.tab);
      if (s.page) await T.ui('ops:settings-open', s.page);
      await t.sleep(2500);
      // What's new opens its tour over everything: its picture taken, it is skipped (as a person would).
      const skip = async () => { const f = await T.ui('find', 'Skip'); if (f?.ok) { await T.mouse('click', f.x + f.w / 2, f.y + f.h / 2); await t.sleep(500); } };
      const name = `${s.key.replace(':', '-')}-${state}-${width}`;
      const shot = await T.snap('states', name);
      const ink = shot?.ok ? drawn(join(SHOTS, `${name}.png`)) : -1;
      const retry = state === 'failed' ? (await T.ui('find', 'Retry'))?.ok === true : null;
      const what = `${s.key} ${state} at ${width}`;
      t.check(`${what}: the client is up`, !T.exited);
      t.check(`${what}: the page is not empty`, ink > 150, { ink });
      summary.push({ screen: s.key, state, width, ink, retry, refused: asked.length - n0 });
      if (s.page === 'whatsnew') await skip();
    }
  }
}
mode = { state: 'as-is', routes: [] };
// What each state answered, and where Retry was (for the list in the handback; Retry is checked by eye against the web).
for (const r of summary) console.log(`  ${r.screen.padEnd(22)} ${r.state.padEnd(7)} ${String(r.width).padEnd(5)} drawn ${String(r.ink).padStart(6)}  answered ${String(r.refused).padStart(3)}${r.retry === null ? '' : r.retry ? '  Retry' : '  no Retry'}`);
front.close();
await T.end();
