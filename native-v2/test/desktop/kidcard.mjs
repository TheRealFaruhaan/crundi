#!/usr/bin/env node
// The notices' place under the tab bar (docs/build/redesign-8-cloud.md, job AK), end to end: kid mode's card on a
// grown-up's client while the child is on another device (its words, Pause, Add 15 min, End, what it asks, the fold and
// its keys, where it must not be), "A backup is due" under it, one line and folded below; and what is drawn while nobody
// touches it: nothing with the place empty, the card alone once a minute.
//
// A part of test/desktop.mjs (run(T, t); without a front its scenes are left out), or by itself:
//
//   native-v2/tools/stub-server.sh 4780
//   CRUNDI_TEST_SERVER=http://localhost:4780 CRUNDI_TEST_PORT=4782 NATIVE_BIN=… \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/desktop/kidcard.mjs
//   kill $(cat /tmp/crundi-devtest-4780/server.pid)
//
// The pictures of both clients, on the pictures' server (test/tools/shots-server.mjs up 4784):
//   … node native-v2/test/desktop/kidcard.mjs --shots http://127.0.0.1:4785 <folder> [<folder of the web's>]
import http from 'node:http';
import net from 'node:net';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const MIN = 60_000;

/** Before the server: `answers[path]` (answer => answer) changes what it says, `refuse[path]` refuses the next post
 *  there, and `say(event, data)` is an event of its own to every client. */
export async function front(target) {
  const u = new URL(target), streams = new Set(), answers = {}, refuse = {}, posts = [];
  const srv = http.createServer((q, r) => {
    const path = q.url.split('?')[0], fix = q.method === 'GET' && answers[path];
    if (q.method === 'POST') posts.push(path);
    if (q.method === 'POST' && refuse[path]) {
      const [code, body] = refuse[path];
      delete refuse[path];
      q.resume();
      r.writeHead(code, { 'content-type': 'application/json' });
      return r.end(JSON.stringify(body));
    }
    const headers = { ...q.headers };
    if (fix) delete headers['accept-encoding'];
    const up = http.request({ host: u.hostname, port: u.port, path: q.url, method: q.method, headers }, (a) => {
      const stream = /event-stream/.test(a.headers['content-type'] || '');
      if (!fix && !stream) { r.writeHead(a.statusCode, a.headers); return a.pipe(r); }
      if (stream) {
        r.writeHead(a.statusCode, a.headers);
        streams.add(r);
        r.on('close', () => { streams.delete(r); up.destroy(); });
        // (Whole events alone: one of ours never stands inside another.)
        let buf = '';
        a.on('data', (d) => {
          buf += d;
          for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
            const ev = buf.slice(0, i), name = (/^event: ?(.*)$/m.exec(ev) || [])[1], change = name && answers['/api/' + name];
            const line = /^data: ?(.*)$/m.exec(ev);
            r.write((change && line ? `event: ${name}\ndata: ${JSON.stringify(change(JSON.parse(line[1])))}` : ev) + '\n\n');
          }
        });
        return a.on('end', () => r.end());
      }
      const parts = [];
      a.on('data', (d) => parts.push(d)).on('end', () => {
        const body = Buffer.from(JSON.stringify(fix(JSON.parse(Buffer.concat(parts).toString() || '{}'))));
        r.writeHead(200, { 'content-type': 'application/json', 'content-length': body.length });
        r.end(body);
      });
    });
    up.on('error', () => r.destroy());
    q.pipe(up);
  });
  srv.on('upgrade', (q, s, head) => {
    const up = net.connect(Number(u.port), u.hostname, () => {
      up.write(`${q.method} ${q.url} HTTP/1.1\r\n` + q.rawHeaders.reduce((o, h, i) => o + (i % 2 ? `${h}\r\n` : `${h}: `), '') + '\r\n');
      up.write(head); up.pipe(s); s.pipe(up);
    });
    for (const [a, b] of [[up, s], [s, up]]) a.on('error', () => b.destroy()).on('close', () => b.destroy());
  });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${srv.address().port}`, answers, refuse, posts,
    say: (event, data) => { for (const r of streams) r.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); },
    close: () => { srv.closeAllConnections(); srv.close(); },
  };
}

const ASK = { id: 'k1', source: 'kid', kind: 'time', title: 'Ada asks for more time', detail: '', choices: [{ id: 'yes', label: '15 more minutes' }, { id: 'no', label: 'Not now' }], createdAt: Date.now() };
const delta = (a, b) => Object.fromEntries(Object.keys(b || {}).map((k) => [k, b[k] - ((a || {})[k] || 0)]).filter(([k, v]) => v && k !== 'top-bar'));

export async function run(T, t) {
  const { check, sleep } = t, F = T.front;
  const C = (s) => s.kidCard, shown = (s) => s.notices.shown;
  const appr = (s) => s.areas?.ops?.extras?.appr;
  const press = (what) => T.ui('kid-card:kid-card', what);
  const http_ = async (path, body) => (await T.api.http(body ? 'POST' : 'GET', path, body)).body;
  // (What the state says is drawn a frame or two later.)
  const find = async (words) => { await sleep(350); return T.ui('find', words); };
  const click = async (words) => { const f = await find(words); if (!f?.ok) return check(`"${words}" is on screen`, false, f); await T.mouse('move', f.x + f.w / 2, f.y + f.h / 2); await T.mouse('click', f.x + f.w / 2, f.y + f.h / 2); };
  const away = () => T.mouse('move', 5, 890);
  /** What is drawn in 3 s with nobody there. */
  const still = async () => {
    await away(); await T.settle();
    const a = (await T.state()).renders, m = T.frames.mark();
    await sleep(3000);
    return { frames: T.frames.since(m).frames, views: delta(a, (await T.state()).renders) };
  };

  await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
  // ─── Empty ───
  await T.ui('tab', 'inbox');
  await T.ui('toasts-clear');
  let s = await T.until('nothing stands under the tab bar', (p) => p.tab === 'inbox' && shown(p).length === 0 && !C(p));
  let d = await still();
  check('with the place empty the window is still for 3 s', d.frames === 0 && !Object.keys(d.views).length, d);
  const row = async () => (await find('Refresh')).y ?? (await find('Mark all read')).y;
  const top = await row();

  // ─── The child is on another device ───
  await http_('/api/voice/kid/pin', { pin: '2468' });
  // From a browser's own Settings ("Start kid mode here"): the kid screen is that browser's. (A start that says
  // nothing of where it comes from goes to the PC client used last, this one, since next-2.md D.)
  const began = await (await fetch(T.SERVER + '/api/voice/kid/start', { method: 'POST', body: JSON.stringify({ by: 'settings' }),
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + T.session.token, 'x-crundi-client': 'web/1.21.11' } })).json();
  check('kid mode started elsewhere: in a browser', began.ok && began.screen?.kind === 'web', began);
  // Where first, as the web's and Android's card (F19).
  const W = 'In a browser \u00b7 ';
  s = await T.until('its card is there', (p) => shown(p).join() === 'kid' && C(p)?.line === W + '0 min', 10000);
  check('…not folded, the whole client still in use', C(s) && !C(s).folded && !T.D(s).kid.on, C(s));
  check('…and the page moved down for it, nothing is covered', top === undefined || (await row()) > top + 40, { top, now: await row() });
  d = await still();
  check('with the card in it the window is still for 3 s', d.frames === 0 && !Object.keys(d.views).length, d);
  await click('Pause');
  await T.until('Pause pauses it', (p) => C(p)?.paused && C(p).line === W + '0 min \u00b7 paused' && !C(p).going, 8000);
  check('…on the server', (await http_('/api/voice/kid')).paused === true);
  await click('Resume');
  await T.until('Resume goes on', (p) => C(p) && !C(p).paused && !C(p).going, 8000);
  // Pressed twice at once: once (in one turn of the UI: T.many).
  await T.many(['kid-card:kid-card', 'time'], ['kid-card:kid-card', 'time']);
  await T.until('Add 15 min adds them, once', (p) => C(p)?.line === W + '0 min, +15 added' && !C(p).going, 8000);
  check('…on the server', (await http_('/api/voice/kid')).extraMinutes === 15, await http_('/api/voice/kid'));

  // ─── Folded, by the keys ───
  await click('Fold');
  await T.until('Fold leaves the pill, with the keys', (p) => C(p)?.folded && C(p).focus === 'pill' && /^Kid mode \u00b7 \d+ min$/.test(C(p).pill));
  await T.key('Enter');
  await T.until('Enter on it shows the card, with the keys at Fold', (p) => C(p) && !C(p).folded && C(p).focus === 'fold');
  await T.key('Enter');
  await T.until('…and Enter there folds it', (p) => C(p)?.folded && C(p).focus === 'pill');
  await T.ui('tab', 'media');
  check('it stays folded over another tab', C(await T.until('another tab', (p) => p.tab === 'media'))?.folded);
  await press('show');

  // ─── Where the page says the same ───
  await T.ui('tab', 'settings');
  await T.ui('ops:settings-open', 'kid');
  await T.until('not over Settings, Kid mode', (p) => p.tab === 'settings' && p.notices.page === 'kid' && shown(p).length === 0, 8000);
  await T.ui('ops:settings-open', 'general');
  await T.until('over another page of Settings it is', (p) => p.notices.page === 'general' && shown(p).join() === 'kid', 8000);
  await T.ui('ops:settings-open', 'kid');
  await T.until('(back)', (p) => shown(p).length === 0, 8000);
  await T.ui('tab', 'inbox');
  await T.until('and over another tab', (p) => shown(p).join() === 'kid', 8000);

  if (F) {
    // ─── Its scenes: 12 min, a question, a refusal ───
    const kid = { ok: true, on: true, since: 0, by: 'settings', paused: false, extraMinutes: 0, playing: 'Letters', asks: [] };
    kid.since = Date.now() - 13 * MIN + 9000;
    F.say('voice-kid', kid);
    await T.until('what is played, and how long', (p) => C(p)?.line === '12 min \u00b7 Letters');
    await away(); await T.settle(700, 3000);
    const a = (await T.state()).renders;
    s = await T.until('the minute turns by itself', (p) => C(p)?.line === '13 min \u00b7 Letters', 12000);
    await sleep(400);
    d = delta(a, (await T.state()).renders);
    check('…and the card alone was drawn for it', d['kid-card'] >= 1 && d['kid-card'] <= 2 && Object.keys(d).every((k) => ['kid-card', 'shl-notices'].includes(k)), d);
    // Not on screen: no clock.
    await T.ui('tab', 'settings');
    F.say('voice-kid', { ...kid, asks: [ASK] });
    await T.ui('ops:settings-open', 'general');
    F.answers['/api/approvals'] = () => ({ ok: true, items: [ASK], count: 1 });
    F.say('approvals', { items: [ASK], count: 1 });
    await T.until('what the child asks', (p) => C(p)?.ask === 'Asking you: Ada asks for more time', 8000);
    await sleep(500);
    await press('ask');
    await T.until('Open shows it where it is answered', (p) => appr(p)?.open && appr(p).items[0].title === ASK.title, 5000);
    await press('ask');
    await sleep(300);
    check('…and leaves it open when it is', appr(await T.state()).open);
    await T.ui('ops:extras-appr-toggle');
    F.refuse['/api/voice/kid/pause'] = [409, { ok: false, error: 'Kid mode is off' }];
    await press('pause');
    await T.until('a refusal stands on the card', (p) => C(p)?.failed === 'Kid mode is off' && !C(p).going, 8000);
    await press('time');
    await T.until('…until the next press', (p) => C(p)?.failed === '' && !C(p).going, 8000);

    // ─── A backup is due, under it ───
    const due = (slot) => { const waiting = slot ? { slot, since: Date.now() } : null; F.answers['/api/backup'] = (v) => ({ ...v, waiting }); F.say('backup', { waiting }); };
    due(7);
    await T.until('"A backup is due" stands under the card', (p) => shown(p).join() === 'kid,backup', 8000);
    await T.ui('notice-update', JSON.stringify({ available: true, version: '9.0.0', channel: 'production' }));
    await T.until('the new version stays the first', (p) => shown(p).join() === 'update,kid,backup');
    await T.ui('tab', 'inbox'); await sleep(600);
    const b = (await T.state()).renders;
    F.say('voice-kid', { ...kid, paused: true });
    await T.until('one of them changes', (p) => C(p)?.paused);
    await sleep(400);
    d = delta(b, (await T.state()).renders);
    check('…and the others are not drawn with it', d['kid-card'] >= 1 && !d['backup-notice'] && !d['update-note'], d);
    d = await still();
    check('all three in it: still for 3 s', d.frames === 0 && !Object.keys(d.views).length, d);
    await T.ui('notice-update', '{}');
    // Its place on one line, and folded where there is no room.
    const lines = async () => { const [fold, end, now] = [await find('Fold'), await find('End kid mode'), await find('Run now')]; return { under: end.y - fold.y, next: now.y - end.y }; };
    d = await lines();
    check('one line each where there is room, 8 apart', Math.abs(d.under) < 4 && Math.abs(d.next - 54) < 2, d);
    await T.d.send({ cmd: 'resize', w: 760, h: 700 });
    s = await T.until('narrower: folded, each with its lines', (p) => p.notices.wide === false, 5000);
    d = await lines();
    check('…the buttons under the words', d.under > 40 && d.next > 90, d);
    await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
    await T.until('(wide again)', (p) => p.notices.wide, 5000);
    await T.ui('tab', 'settings'); await T.ui('ops:settings-open', 'backup');
    await T.until('not over Settings, Backup and restore', (p) => shown(p).join() === 'kid', 8000);
    await T.ui('tab', 'inbox');
    await T.until('(another tab)', (p) => shown(p).join() === 'kid,backup', 8000);
    F.refuse['/api/backup/skip'] = [200, { ok: true }];
    F.answers['/api/backup'] = (v) => ({ ...v, waiting: null });
    await click('Skip');
    await T.until('Skip: it goes', (p) => shown(p).join() === 'kid', 8000);
    due(8);
    await T.until('the next one comes', (p) => shown(p).join() === 'kid,backup', 8000);
    await T.ui('ops:skills-due', 'close');
    await T.until('Close: it goes for this once', (p) => shown(p).join() === 'kid', 8000);
    due(8);
    await sleep(600);
    check('…and does not come back for the same one', shown(await T.state()).join() === 'kid');
    due(0);

    // ─── Never for a collaborator ───
    const role = (r) => { F.answers['/api/state'] = (v) => ({ ...v, role: r }); };
    role('collaborator');
    await http_('/api/kanban', { project: 'demo', action: 'addTask', title: 'A card', status: 'todo' });
    F.say('state', { ...(await http_('/api/state')), role: 'collaborator' });
    F.say('voice-kid', { ...kid, playing: 'Numbers' });
    await T.until('not for a collaborator', (p) => !shown(p).includes('kid'), 8000);
    delete F.answers['/api/state'];
    F.say('state', { ...(await http_('/api/state')), role: 'owner' });
    F.say('voice-kid', { ...kid, playing: 'Letters' });
    await T.until('(the owner again)', (p) => shown(p).includes('kid'), 8000);
    delete F.answers['/api/approvals'];
  }

  // ─── The end ───
  await click('End kid mode');
  await T.until('End asks first', (p) => p.dialog?.title === 'End kid mode on the kid screen now?', 5000);
  await T.ui('dialog-answer', 'false');
  await T.until('Cancel: it goes on', (p) => !p.dialog && shown(p).includes('kid'), 5000);
  check('…on the server too', (await http_('/api/voice/kid')).on === true);
  await press('end');
  await T.until('(asked again)', (p) => !!p.dialog, 5000);
  await T.ui('dialog-answer', 'true');
  await T.until('End: the card is gone', (p) => !shown(p).includes('kid') && !C(p), 8000);
  check('…and kid mode is off', (await http_('/api/voice/kid')).on !== true);
  check('…and the page is where it was', (await row()) === top, { top, now: await row() });

  // ─── The child's own device ───
  await T.ui('desktop:kid-start', 'tray');
  await T.until('started on this PC: the kid screen', (p) => T.D(p).kid.on, 15000);
  await sleep(2600);
  check('…and no card on the child\u2019s own device', !shown(await T.state()).includes('kid'), (await T.state()).notices);
  await http_('/api/voice/kid/end', {});
  await T.until('(over)', (p) => !T.D(p).kid.on, 10000);
}

// ─── The pictures ───
const SHOTS = {
  'kid-card': { kid: {} },
  'kid-card-ask': { kid: { extraMinutes: 15, asks: [ASK] } },
  'kid-card-paused': { kid: { paused: true } },
  'kid-card-pill': { kid: {}, fold: true },
  'backup-due': { backup: true },
  both: { kid: {}, backup: true },
  // (The client's alone: a web page has no version of its own to update.)
  'new-version': { kid: {}, backup: true, update: true },
};
const SIZES = [['', 1440, 900], ['-1024', 1024, 700], ['-narrow', 760, 700]];

async function shots(server, out, web) {
  const { driver, sleep } = await import('../lib.mjs');
  const { spawn } = await import('node:child_process');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { totpNow } = await import('../../../src/auth-password.js');
  const seed = (await (await fetch(`${server}/__shots`)).json()).session, F = await front(server);
  mkdirSync(out, { recursive: true });
  const since = () => Date.now() - 12.4 * MIN;
  const scene = async (x) => {
    const k = x.kid ? { on: true, by: 'settings', paused: false, extraMinutes: 0, playing: 'Count the boats', asks: [], ...x.kid, since: since() } : { on: false };
    const w = { waiting: x.backup ? { slot: 5, since: Date.now() } : null };
    F.answers['/api/voice/kid'] = (v) => ({ ...v, ...k, ok: true });
    F.answers['/api/backup'] = (v) => ({ ...v, ...w });
    F.say('voice-kid', k); F.say('backup', w);
    await sleep(500);
  };
  await scene({});
  const files = Object.entries(SHOTS).flatMap(([n, x]) => SIZES.filter(([z]) => z !== '-narrow' || /ask|due|pill/.test(n)).map((z) => [n + z[0], x, z]));
  // ─── The web's ───
  if (web) {
    mkdirSync(web, { recursive: true });
    // (Playwright of the machine's own, NODE_PATH: the repository has none.)
    const { chromium } = createRequire(import.meta.url)('playwright');
    const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
    await p.addInitScript(`localStorage.setItem('crundi_token', ${JSON.stringify(seed.token)}); localStorage.setItem('crundi_last_project', 'harbour'); localStorage.setItem('crundi_rail_names', '0');`);
    await p.goto(F.url);
    await p.waitForSelector('#shl-notices', { state: 'attached' });
    await sleep(3000);
    await p.click('.shl-tabs [data-tab="kanban"], [data-tab="kanban"]');
    for (const [name, x, [, w, h]] of files.filter(([, x]) => !x.update)) {
      await p.setViewportSize({ width: w, height: h });
      await scene(x);
      const on = await p.$('.kid-pill:not([hidden])');
      if (x.kid && !!x.fold !== !!on) await p.click(x.fold ? '.kid-top .ds-ib' : '.kid-pill');
      await p.evaluate(() => document.activeElement?.blur());
      await p.mouse.move(3, h - 3);
      await sleep(400);
      await p.screenshot({ path: join(web, `${name}-web.png`) });
      console.log(`ok    ${name}-web.png`);
      await scene({});
    }
    await b.close();
  }
  // ─── The client's ───
  const config = mkdtempSync(join(tmpdir(), 'crundi-v2-config-kidcard-')), PORT = Number(process.env.CRUNDI_TEST_PORT);
  const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: config, CRUNDI_OPEN_URL_FILE: join(config, 'open-url.txt') };
  delete env.WAYLAND_DISPLAY;
  const app = spawn(process.env.NATIVE_BIN, [], { env, stdio: 'ignore' });
  let gone = false;
  app.on('exit', () => { gone = true; });
  const d = await driver(PORT, () => !gone), ui = (name, ...args) => d.send({ cmd: 'ui', name, args }), state = async () => (await d.send({ cmd: 'state' })).state || {};
  const until = async (test) => { for (let i = 0; i < 100; i++) { const s = await state(); if (test(s)) return s; await sleep(150); } console.log('(not seen)', String(test)); return state(); };
  await d.send({ cmd: 'resize', w: 1440, h: 900 });
  await ui('check-server', F.url);
  await until((s) => s.signinStep === 'Login');
  await ui('sign-in-password', F.url, seed.password, totpNow(seed.secret));
  await until((s) => s.signedIn && s.online);
  await ui('usage-clock', 'off');
  await ui('select-project', 'harbour');
  await ui('tab', 'kanban');
  await until((s) => s.project === 'harbour' && s.tab === 'kanban');
  for (const [name, x, [, w, h]] of files) {
    await d.send({ cmd: 'resize', w, h });
    await scene(x);
    if (x.kid) await ui('kid-card:kid-card', x.fold ? 'fold' : 'show');
    await ui('notice-update', JSON.stringify(x.update ? { available: true, version: '9.0.0', channel: 'production' } : {}));
    await ui('toasts-clear');
    await d.send({ cmd: 'mouse', kind: 'move', x: 3, y: h - 3 });
    await sleep(900);
    const at = (await state()).window;
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${at.w}x${at.h}`, '-i', `${process.env.DISPLAY}+${at.x},${at.y}`, '-frames:v', '1', join(out, `${name}-native.png`)]);
    console.log(`ok    ${name}-native.png (${at.w}x${at.h})`);
    if (x.fold) await ui('kid-card:kid-card', 'show');
    await scene({});
  }
  app.kill(); d.close(); F.close();
  rmSync(config, { recursive: true, force: true });
  process.exit(0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === '--shots') await shots(...process.argv.slice(3));
  else {
    const t = await import('../lib.mjs'), F = await front(process.env.CRUNDI_TEST_SERVER);
    process.env.CRUNDI_TEST_SERVER = F.url;
    process.on('exit', () => rmSync(`/tmp/crundi-devtest-${new URL(F.url).port}`, { recursive: true, force: true }));
    const T = await t.begin('kidcard');
    T.D = (s) => s.areas?.desktop || {};
    T.front = F;
    await run(T, t);
    await T.end();
  }
}
