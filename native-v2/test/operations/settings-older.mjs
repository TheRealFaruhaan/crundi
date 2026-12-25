#!/usr/bin/env node
// Settings against a server without some of it (docs/build/redesign-8-cloud.md,
// Job AI): the client signs in through a small front that answers "no such
// route" for what the case leaves out, and passes the rest to the test server.
// Each page still opens, says what is missing or leaves it out, and is still.
//
//   native-v2/tools/stub-server.sh 4466 &
//   CRUNDI_TEST_SERVER=http://localhost:4466 CRUNDI_TEST_PORT=4467 \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/operations/settings-older.mjs
//   kill $(cat /tmp/crundi-devtest-4466/server.pid)
import http from 'node:http';
import net from 'node:net';
import { totpNow } from '../../../src/auth-password.js';
import * as t from '../lib.mjs';

/** The front: `without` are paths that are not there; `change` alters an answer. */
let without = [], change = {}, streams = 0;
async function older(target) {
  const u = new URL(target);
  const srv = http.createServer((q, a) => {
    const path = q.url.split('?')[0];
    if (path === '/api/events') streams++;
    if (without.some((w) => path === w || path.startsWith(`${w}/`))) { a.writeHead(404, { 'content-type': 'application/json' }); return a.end('{"ok":false,"error":"Not found"}'); }
    const edit = q.method === 'GET' && change[path];
    const headers = edit ? { ...q.headers, 'accept-encoding': 'identity' } : q.headers;
    const up = http.request({ host: '127.0.0.1', port: u.port, method: q.method, path: q.url, headers }, (r) => {
      if (!edit) { a.writeHead(r.statusCode, r.headers); a.flushHeaders(); return r.pipe(a); }
      let b = '';
      r.setEncoding('utf8').on('data', (d) => { b += d; }).on('end', () => {
        const out = JSON.stringify(edit(JSON.parse(b))), h = { ...r.headers, 'content-length': Buffer.byteLength(out) };
        delete h['transfer-encoding'];
        a.writeHead(r.statusCode, h); a.end(out);
      });
    });
    up.on('error', () => a.destroy());
    q.pipe(up);
  });
  // The live connection (a WebSocket) goes through as it is.
  srv.on('upgrade', (q, c, head) => {
    const up = net.connect(Number(u.port), '127.0.0.1', () => {
      const h = []; for (let i = 0; i < q.rawHeaders.length; i += 2) h.push(`${q.rawHeaders[i]}: ${q.rawHeaders[i + 1]}`);
      up.write(`${q.method} ${q.url} HTTP/1.1\r\n${h.join('\r\n')}\r\n\r\n`); up.write(head);
      up.pipe(c); c.pipe(up);
    });
    streams++;
    for (const [a, b] of [[c, up], [up, c]]) { a.on('error', () => b.destroy()); a.on('close', () => b.destroy()); }
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  return srv;
}

const T = await t.begin('settings-older');
const front = await older(T.SERVER), url = `http://127.0.0.1:${front.address().port}`;
const st = (p) => p.areas?.ops?.settings || {};
const pg = (p, id) => st(p).pages?.[id] || {};
const has = (p, id) => st(p).list?.some((r) => r.id === id);
const open = (id) => T.ui('ops:settings-open', id);
/** Nothing drawn for 3 s: a page that lacks something does not keep asking. */
async function still(what) {
  await T.ui('toasts-clear');
  await T.settle(1000, 8000);
  const r0 = (await T.state()).renders || {}, m = T.frames.mark();
  await t.sleep(3000);
  const f = T.frames.since(m), r1 = (await T.state()).renders || {};
  t.check(what, f.frames === 0, { frames: f.frames, moved: Object.keys(r1).filter((k) => r1[k] !== (r0[k] ?? 0)).map((k) => [k, r1[k] - (r0[k] ?? 0)]) });
}
/** The case: what is left out, everything read again. */
async function on(name, less, edits, id, test) {
  [without, change] = [less, edits];
  await T.ui('ops:settings-again');
  await t.sleep(600);
  await open(id);
  const p = await T.until(name, (p) => st(p).page === id && pg(p, id).state !== 'loading' && test(p), 15000);
  t.check(`${name}: the client is up`, !T.exited);
  return p;
}

// Its handshake (read at the sign-in) names none of these.
const LESS = ['voice-speaker', 'voice-wakeups', 'voice-tts-stream', 'skills-install-link'];
change = { '/api/handshake': (d) => { d.server.capabilities = d.server.capabilities.filter((c) => !LESS.includes(c)); return d; } };
await T.ui('sign-in-password', url, T.password, totpNow(T.secret));
await t.sleep(2500);
// (A code is good once: the next one, if that was the one that signed in before.)
for (let i = 0; i < 2 && !streams; i++) {
  await t.sleep(31000 - (Date.now() % 30000));
  await T.ui('sign-in-password', url, T.password, totpNow(T.secret));
  await t.sleep(2500);
}
await T.ui('tab', 'settings');
await T.until('Settings, on the server behind the front', (p) => st(p).state === 'data' && p.signedIn && streams > 0, 15000);

await on('no kid mode: no Kid mode and no PIN in the list', ['/api/voice/kid'], {}, 'server', (p) => !has(p, 'kid') && !has(p, 'pin') && has(p, 'voice'));
await still('no kid mode: Updates is still');
await on('no Claude Code updates: Updates says so in its row', ['/api/claude-update'], {}, 'server', (p) => pg(p, 'server').body === 'data' && pg(p, 'server').claude.body === 'error' && /not support/.test(pg(p, 'server').claude.words));
await on('no updates of its own: Updates says so', ['/api/update'], {}, 'server', (p) => pg(p, 'server').body === 'error' && /not support/.test(pg(p, 'server').words));
await T.snap('operations', 'settings-older-updates');
await still('no updates of its own: Updates is still');
await on('no list of ways: Notifications keeps its choices', ['/api/notify'], {}, 'notifications', (p) => pg(p, 'notifications').channels.length === 0 && Object.keys(pg(p, 'notifications').events).length > 10);
await still('no list of ways: Notifications is still');
await on('from before factories: no choice for them', [], { '/api/settings': (d) => { delete d.notifyPrefs.factory; return d; } }, 'notifications', (p) => Object.keys(pg(p, 'notifications').events).length > 9 && !('factory' in pg(p, 'notifications').events));
await on('no list of sign-ins: Signed-in devices says so', ['/api/auth/sessions'], {}, 'sessions', (p) => pg(p, 'sessions').state === 'error' && pg(p, 'sessions').missing);
await T.snap('operations', 'settings-older-sessions');
await still('no list of sign-ins: Signed-in devices is still');
await on('no push key: Phone app says so', ['/api/push/mobile'], {}, 'phone', (p) => pg(p, 'phone').missing === true);
await still('no push key: Phone app is still');
await on('no pairing: Phone app opens', ['/api/pair'], {}, 'phone', (p) => pg(p, 'phone').state === 'data');
await T.ui('ops:settings-do', 'phone-connect');
await T.until('no pairing: the dialog says so', (p) => /not support/.test(st(p).pairing?.line || ''));
await T.ui('ops:settings-do', 'pair-close');
await on('no GitHub sign-in and no Telegram bot told: Sign-in shows what there is', [], { '/api/auth/config': (d) => { delete d.oauth; delete d.telegramBot; delete d.telegramAvailable; return d; } }, 'signin', (p) => !!pg(p, 'signin').methods?.password && !pg(p, 'signin').methods.google);
await on('no keeping warm, no least for idle panes: Usage opens', [], { '/api/settings': (d) => { delete d.limitWarmup; delete d.autoParkMin; delete d.autoParkMinutes; return d; } }, 'general', (p) => pg(p, 'general').autopark === '60' && pg(p, 'general').warm === false);
await on('no prompt of its own, no most: System prompt opens', [], { '/api/settings': (d) => { delete d.systemPrompt; delete d.systemPromptMax; return d; } }, 'prompt', (p) => pg(p, 'prompt').all === '' && pg(p, 'prompt').count === '0 of 8000');
await on('no settings at all: System prompt says so', ['/api/settings'], {}, 'prompt', (p) => pg(p, 'prompt').state === 'error' && pg(p, 'prompt').missing);
await on('no settings at all: Configuration says so', ['/api/settings'], {}, 'config', (p) => pg(p, 'config').state === 'error' && pg(p, 'config').missing);
await still('no settings at all: Configuration is still');
await on('there again: Configuration is read', [], {}, 'config', (p) => pg(p, 'config').state === 'data');

// Cru, Kid mode, Skills and Backup (job AJ).
await on('no voice check, no tickers: Cru without those parts', [], {}, 'voice', (p) => !!pg(p, 'voice').model && pg(p, 'voice').speaker.shown === false && !(pg(p, 'voice').wakes.rows || []).length);
await still('no voice check, no tickers: Cru is still');
await on('no volume, no effort, nothing on its own: Cru leaves the rows out', [], { '/api/voice/settings': (d) => { for (const k of ['volume', 'effort', 'efforts', 'away', 'awayClasses', 'adminMode', 'screenCloseSeconds']) delete d[k]; return d; } }, 'voice', (p) => !!pg(p, 'voice').model);
await T.snap('operations', 'settings-older-voice');
await on('no Cru: its page says so', ['/api/voice/settings'], {}, 'voice', (p) => pg(p, 'voice').hold?.read === 'missing');
await still('no Cru: its page is still');
await on('no installing from a link: Skills, with that off', [], {}, 'skills', (p) => pg(p, 'skills').state === 'data' && pg(p, 'skills').links === false);
t.check('no installing from a link: it cannot be pressed', (await T.ui('ops:settings-do', 'add', 'link')).ok === false);
await on('no skills: the page says so', ['/api/skills'], {}, 'skills', (p) => pg(p, 'skills').hold?.read === 'missing');
await T.snap('operations', 'settings-older-skills');
await still('no skills: the page is still');
await on('no backups: the page says so', ['/api/backup'], {}, 'backup', (p) => pg(p, 'backup').hold?.read === 'missing');
await still('no backups: the page is still');

front.close();
await T.end();
