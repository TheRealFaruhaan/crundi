#!/usr/bin/env node
// Every tab and every Settings page in the states a server can leave them in, at 1440, 1024 and at the smallest window
// (800): as the server has it (a fresh server: most are empty), on an older server (the routes answer 404: "not
// supported by this server", never a blank page or a crash) and failed (500: why, with Retry); and as a collaborator
// (AS=collaborator: Noor, invited to Demo by test/tools/collaborator.mjs: which tabs she is offered, and each of hers
// as she has it). The client signs in through a front of our own that answers for the routes of the screen under
// test; the web page beside it (headless Chrome, test/tools/web-page.mjs) comes through the same front, in the same
// state, as the same person, at the same size. It fails on a crash or an empty page; the pictures
// (<screen>-<state>-<width>-{native,web}.png in native-v2/screens/states, or STATES_DIR) are for the comparison.
//
//   native-v2/tools/stub-server.sh 4880
//   CRUNDI_TEST_SERVER=http://127.0.0.1:4880 CRUNDI_TEST_PORT=4881 NATIVE_BIN=… tools/pc-run.sh node native-v2/test/states.mjs
//   ONLY=git,notes,settings:voice   some screens; STATES=old,failed   some states; WIDTHS=800   some widths;
//   AS=collaborator   as Noor (a stub server's only); WEB=0   the client alone.

import * as t from './lib.mjs';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readPng } from './png.mjs';
import { browser, open } from './tools/web-page.mjs';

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
// The tabs' words in the bar, and where the web keeps each (its Widgets tab is the Panels one; the inbox is a button).
const LABEL = { inbox: 'Inbox', git: 'Git', files: 'Files', kanban: 'Kanban', notes: 'Notes', mindmap: 'Mindmap', media: 'Media', panels: 'Widgets',
  factories: 'Factories', schedule: 'Schedule', services: 'Services', docker: 'Docker', homepool: 'Homepool', workers: 'Workers', browsers: 'Browsers',
  info: 'Info', secrets: 'Secrets', settings: 'Settings' };
const WEB_TAB = (id) => (id === 'inbox' ? '#inbox-btn' : `.tab-btn[data-tab="${id === 'panels' ? 'widgets' : id}"]`);
const AS = process.env.AS || '';
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);
const STATES = (process.env.STATES || (AS ? 'as-is' : 'old,failed,as-is')).split(',').filter(Boolean);
const WIDTHS = (process.env.WIDTHS || '1440,1024,800').split(',').map(Number).filter(Boolean);
const WEB = process.env.WEB !== '0';
const tall = (w) => (w >= 1440 ? 900 : 720);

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

const FRONT = `http://127.0.0.1:${front.address().port}`;
const T = await t.begin('states', { via: FRONT, as: AS });
const SHOTS = process.env.STATES_DIR || join(new URL('..', import.meta.url).pathname, 'screens', 'states');
mkdirSync(SHOTS, { recursive: true });

// ─── The web page beside it: a page of its own for each picture, signed in as the client is ───
const B = WEB ? await browser() : null;
async function signedIn() {
  const post = (path, body) => fetch(up.origin + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  // (Her own door each time. The owner's: the suite's one session (T.api) renewed by its owner, so every
  // later renewal uses the refresh token this one handed back, never a spent one (F14: a copy here rotated
  // it, and the next renewal of T.api's own was taken for a stolen token). The page is given no refresh
  // token, so it never renews ours.)
  const d = AS ? await post('/api/auth/collab', { name: T.collab.name, passcode: T.collab.passcode })
    : (await T.api.renew()) ? { token: T.session.token } : { error: 'the suite\'s session could not be renewed' };
  if (!d.token) throw new Error('the web page could not be signed in: ' + (d.error || 'no token'));
  // The tour of what is new is seen (the client's opens only from Settings): it would cover every page.
  await fetch(up.origin + '/api/whatsnew/seen', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + d.token }, body: '{}' }).catch(() => {});
  return d.token;
}
async function webShot(s, width, file) {
  const token = await signedIn();
  const p = await open(B, { url: FRONT + '/', w: width, h: tall(width), seed: `localStorage.setItem('crundi_token', ${JSON.stringify(token)}); localStorage.setItem('crundi_last_project', 'demo');` });
  try {
    await p.until(`document.querySelector('#app.visible') && document.getElementById('shl-conn-t') && document.getElementById('shl-conn-t').textContent === 'Connected' && !document.querySelector('#boot:not(.gone)')`, 20000);
    await p.quiet(800);
    const sel = WEB_TAB(s.tab), there = await p.eval(OFFERED(sel));
    // (One folded under More is chosen there: its button pressed as More's row does.)
    if (there) { if (await p.eval(`!!${VISIBLE(sel)}`)) await p.click(sel); else await p.eval(`document.querySelector(${JSON.stringify(sel)}).click()`); }
    if (there && s.page) { await p.wait('[data-st-page]'); const page = `[data-st-page="${s.page}"]`; if (await p.eval(`!!${VISIBLE(page)}`)) await p.click(page); else return { offered: true, page: false }; }
    await p.quiet(2500);
    writeFileSync(join(SHOTS, file), await p.shot());
    return { offered: there, page: true, threw: p.errors[0] || '' };
  } finally { await p.close(); }
}
/** The web offers a tab: its button is there and not taken from a collaborator (in the bar, or folded under More); the inbox's is shown. */
const OFFERED = (sel) => `(() => { const b = document.querySelector(${JSON.stringify(sel)}); return !!b && !b.classList.contains('collab-hide') && (${JSON.stringify(sel)} !== '#inbox-btn' || getComputedStyle(b).display !== 'none'); })()`;
const VISIBLE = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((n) => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden')`;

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
const wanted = (s) => !ONLY.length || ONLY.includes(s.key) || ONLY.includes(s.tab);
const summary = [], offered = [];

// As a collaborator: which tabs each client offers her (in the bar at the widest window, or under its More). A tab
// she is not offered is not opened: only the driver could reach it.
let hers = null;
if (AS) {
  await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
  await T.ui('tab', 'workbench');
  await t.sleep(1500);
  const p = WEB ? await open(B, { url: FRONT + '/', w: 1440, h: 900, seed: `localStorage.setItem('crundi_token', ${JSON.stringify(await signedIn())}); localStorage.setItem('crundi_last_project', 'demo');` }) : null;
  if (p) await p.until(`document.querySelector('#app.visible') && document.getElementById('shl-conn-t') && document.getElementById('shl-conn-t').textContent === 'Connected'`, 20000).catch(() => {});
  hers = new Set();
  for (const id of Object.keys(TABS).concat('settings')) {
    const f = await T.ui('find', LABEL[id]), fold = (await T.state()).tabsFold || {};
    const native = !!(f?.ok && f.y < 80) || (fold.folded || []).includes(id);
    const web = p ? await p.eval(OFFERED(WEB_TAB(id))) : null;
    if (native) hers.add(id);
    offered.push({ id, native, web });
    t.check(`${id}: offered to a collaborator by both clients alike`, web === null || native === web, { native, web });
  }
  if (p) { writeFileSync(join(SHOTS, 'collaborator-tabs-1440-web.png'), await p.shot()); await p.close(); }
  await T.d.send({ cmd: 'snapshot', path: join(SHOTS, 'collaborator-tabs-1440-native.png') });
}

// The older server and the failure first, at every width: each screen meets them before anything was read (a first
// load, as on a server that never had it), then as the server has it.
for (const state of STATES) {
  const label = AS ? (state === 'as-is' ? 'collaborator' : `collaborator-${state}`) : state;
  for (const width of WIDTHS) {
    await T.d.send({ cmd: 'resize', w: width, h: tall(width) });
    await t.sleep(600);
    for (const s of screens) {
      if (!wanted(s) || (hers && !hers.has(s.tab))) continue;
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
      const name = `${s.key.replace(':', '-')}-${label}-${width}`;
      const shot = await T.d.send({ cmd: 'snapshot', path: join(SHOTS, `${name}-native.png`) });
      const ink = shot?.ok ? drawn(join(SHOTS, `${name}-native.png`)) : -1;
      const retry = state === 'failed' ? (await T.ui('find', 'Retry'))?.ok === true : null;
      const what = `${s.key} ${label} at ${width}`;
      t.check(`${what}: the client is up`, !T.exited);
      t.check(`${what}: the page is not empty`, ink > 150, { ink });
      if (s.page === 'whatsnew') await skip();
      let web = null;
      if (WEB) { try { web = await webShot(s, width, `${name}-web.png`); } catch (e) { web = { error: e.message.slice(0, 120) }; } }
      summary.push({ screen: s.key, state: label, width, ink, retry, refused: asked.length - n0, web });
    }
  }
}
mode = { state: 'as-is', routes: [] };
// What each state answered, and where Retry was (for the list in the handback; Retry is checked by eye against the web).
for (const o of offered) console.log(`  offered to her: ${o.id.padEnd(10)} native ${o.native ? 'yes' : 'no '}  web ${o.web === null ? '-' : o.web ? 'yes' : 'no'}`);
const webSaid = (w) => (!w ? '' : w.error ? `  web: ${w.error}` : !w.offered ? '  web: no such tab' : !w.page ? '  web: no such page' : w.threw ? `  web threw: ${w.threw.slice(0, 80)}` : '');
for (const r of summary) console.log(`  ${r.screen.padEnd(22)} ${r.state.padEnd(12)} ${String(r.width).padEnd(5)} drawn ${String(r.ink).padStart(6)}  answered ${String(r.refused).padStart(3)}${r.retry === null ? '' : r.retry ? '  Retry' : '  no Retry'}${webSaid(r.web)}`);
front.close();
if (B) await B.close();
await T.end();
