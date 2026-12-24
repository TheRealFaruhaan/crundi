#!/usr/bin/env node
/**
 * test-cru-link.mjs — Cru's socket to the server (/api/voice/listen) is brought back whenever it is lost
 * (app/vendor/crundi-voice.js, openLink and mergeTurns): at once, then after 1, 2, 4 and 8 s, then every 15 s; at
 * once when the page's connection is back or the page is shown again; never while Cru is closed or the page is hidden;
 * nothing drawn while it waits; what came meanwhile is fetched once and shown once.
 * The real script in a node vm (cru-vm-page.mjs) on a clock the test moves. No browser, so it runs on Windows too.
 * Run: node scripts/test-cru-link.mjs
 */
import { page, openCru, type } from './cru-vm-page.mjs';

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : '\n      ' + JSON.stringify(d).slice(0, 700))); if (!c) failed++; };

/** A clock moved by hand: go(ms) runs what falls due, in order, letting the promises between settle. */
function clock() {
  let now = Date.parse('2026-12-25T09:00:00Z'), id = 0;
  const due = new Map();
  const settle = async () => { for (let i = 0; i < 30; i++) await null; await new Promise((r) => setImmediate(r)); };
  class D extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
  return {
    env: { Date: D, setTimeout: (f, ms = 0) => { due.set(++id, { at: now + Math.max(0, ms), f }); return id; }, clearTimeout: (i) => { due.delete(i); } },
    now: () => now,
    async go(ms) {
      const end = now + ms;
      await settle();
      for (;;) {
        const next = [...due].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!next) break;
        due.delete(next[0]); now = Math.max(now, next[1].at); next[1].f(); await settle();
      }
      now = end; await settle();
    },
  };
}
/** Cru open on a stand-in server whose socket the test cuts and mends: net.up, net.cut(), net.tries (when each came). */
async function cru(o = {}) {
  const c = clock(), net = { up: o.up !== false, tries: [], hang: false }, server = { turns: o.turns || [] };
  const wire = (ws) => {
    net.tries.push(c.now());
    if (net.hang) return;
    c.env.setTimeout(() => {
      if (ws.readyState !== 0) return;
      if (!net.up) { ws.readyState = 3; if (ws.onclose) ws.onclose(); return; }
      ws.readyState = 1; if (ws.onopen) ws.onopen();
      if (ws.onmessage) ws.onmessage({ data: JSON.stringify(/keyboard=1/.test(ws.url) ? { type: 'ready', keyboard: true } : { type: 'ready', echoFilter: true }) });
    }, 5);
  };
  // Typing with a Deepgram key set (Ready, not Unavailable); voice: with the microphone.
  const p = page({ voice: true, wire, env: c.env, turn: o.turn, history: () => server.turns.slice(), seed: o.voice ? {} : { crundi_cru_keyboard: '1' } });
  // openCru waits on the real clock; the rest is on this one.
  await openCru(p); await c.go(50);
  net.cut = () => { net.up = false; p.sockets.filter((w) => w.readyState === 1).forEach((w) => { w.readyState = 3; if (w.onclose) w.onclose(); }); };
  net.live = () => p.sockets.filter((w) => w.readyState === 1).length;
  const S = () => p.V._test.peek();
  return { c, p, net, server, S, word: () => S().ov.querySelector('.crv-st').textContent, fire: (n) => (p.listeners[n] || []).slice().forEach((f) => f({})),
    texts: () => (S().msgs || []).flatMap((m) => [m.said && 'me: ' + m.said, m.speak && 'cru: ' + m.speak].filter(Boolean)) };
}
const gaps = (tries, from) => tries.map((t, i) => t - (i ? tries[i - 1] : from));
const near = (v, w) => v >= w * 0.9 - 1 && v <= w * 1.1 + 10;

// ─── The waits ───
{
  const t = await cru();
  const { linkWait } = t.p.V._test;
  ok([0, 1, 2, 3, 4, 5, 6, 60].map((n) => linkWait(n, () => 0.5)).join() === '0,1000,2000,4000,8000,15000,15000,15000', 'at once, then 1, 2, 4, 8 and 15 s');
  ok(linkWait(5, () => 0) === 13500 && linkWait(5, () => 1) === 16500 && linkWait(0, () => 1) === 0, 'each with a little chance in it, the first at once');
  t.p.V.close();
}

// ─── Keyboard mode: cut, away, back ───
{
  const t = await cru({ turns: [{ at: Date.parse('2026-12-25T08:00:00Z'), said: 'Good morning', speak: 'Good morning, Sir.', show: '' }] });
  ok(t.net.tries.length === 1 && t.net.live() === 1 && t.word() === 'Ready', 'typing: one socket, Ready', [t.net.tries.length, t.word()]);
  t.p.V.close();
}
{
  const t = await cru({ turns: [{ at: Date.parse('2026-12-25T08:00:00Z'), said: 'Good morning', speak: 'Good morning, Sir.', show: '' }] });
  t.S().form = 'dock';                                    // docked: never closes itself
  await t.c.go(20000);
  const n0 = t.net.tries.length, at = t.c.now();
  t.net.cut();
  const wordAtOnce = t.word();
  await t.c.go(100);
  ok(wordAtOnce === 'Ready' && t.word() === 'Offline', 'the first try goes at once and only its failing is said: Offline', [wordAtOnce, t.word()]);
  await t.p.frames(60);
  // While it waits nothing is written or drawn: every setter of the word and the conversation is watched.
  const box = t.S().ov, html0 = box.querySelector('.crv-msgs').innerHTML, drawn0 = t.p.drawn(), asks0 = t.p.gets.length;
  let writes = 0;
  const watch = (e, k) => { let v = e[k]; Object.defineProperty(e, k, { get: () => v, set: (x) => { writes++; v = x; } }); };
  watch(box.querySelector('.crv-st'), 'textContent'); watch(box.querySelector('.crv-msgs'), 'innerHTML');
  await t.c.go(62000);
  const g = gaps(t.net.tries.slice(n0), at);
  ok(g[0] <= 1 && near(g[1], 1000) && near(g[2], 2000) && near(g[3], 4000) && near(g[4], 8000) && near(g[5], 15000) && near(g[6], 15000), 'tried again at once, after 1, 2, 4, 8 and then every 15 s', g);
  ok(writes === 0 && box.querySelector('.crv-msgs').innerHTML === html0 && t.p.drawn() === drawn0 && !t.p.pending() && t.p.gets.length === asks0, 'nothing is drawn, written or asked while it waits', { writes, asked: t.p.gets.slice(asks0), drawn: t.p.drawn() - drawn0, pending: t.p.pending() });
  // Meanwhile: two pieces of news and a line of a turn from another device.
  t.server.turns = t.server.turns.concat([
    { at: at + 5000, said: '', speak: 'The build passed.', show: '', report: true },
    { at: at + 9000, said: 'What is next?', speak: 'The release, Sir.', show: '' },
    { at: at + 12000, said: '', speak: 'The deploy is done.', show: 'Three services.', updates: ['Deploying now.'], report: true },
  ]);
  t.net.up = true;
  t.fire('crundi-connected'); await t.c.go(200);
  ok(t.net.live() === 1 && t.word() === 'Ready', 'the page\'s own connection back: Cru\'s comes back at once, and says Ready', [t.net.live(), t.word()]);
  const want = ['me: Good morning', 'cru: Good morning, Sir.', 'cru: The build passed.', 'me: What is next?', 'cru: The release, Sir.', 'cru: Deploying now.', 'cru: The deploy is done.'];
  ok(t.texts().join('|') === want.join('|'), 'what came meanwhile is in the conversation, each once, in order', t.texts());
  ok(t.p.gets.slice(asks0).filter((x) => /history/.test(x)).length === 1, 'fetched once', t.p.gets.slice(asks0));
  // The last of them comes down the new socket as well, a moment later; then real news.
  t.p.say({ type: 'report', speak: 'The deploy is done.', show: 'Three services.' }); await t.c.go(50);
  ok(t.texts().join('|') === want.join('|') && t.S().reply === 'The deploy is done.', 'the same news down the socket is not shown twice', t.texts());
  t.p.say({ type: 'report', speak: 'All quiet.', show: '' }); await t.c.go(50);
  ok(t.texts().length === want.length + 1 && t.texts().at(-1) === 'cru: All quiet.', 'and the next news arrives as before', t.texts());
  // Lost once more: the news shown live is in the history now, and is not shown again.
  t.server.turns.push({ at: t.c.now() - 20, said: '', speak: 'All quiet.', show: '', report: true });
  await t.c.go(15000); t.net.cut(); t.net.up = true; await t.c.go(200);
  ok(t.net.live() === 1 && t.texts().length === want.length + 1 && t.word() === 'Ready', 'a blip: back at once, nothing twice', t.texts());
  // Back and lost again within a few seconds: not hammered.
  const k = t.net.tries.length; t.net.cut(); await t.c.go(500);
  ok(t.net.tries.length === k, 'lost again within 10 s: the waits go on, no try at once', t.net.tries.length - k);
  await t.c.go(3000);
  ok(t.net.tries.length > k, 'then tried', t.net.tries.length - k);
  t.p.V.close(); const z = t.net.tries.length; await t.c.go(60000); t.fire('crundi-connected'); t.fire('online'); await t.c.go(1000);
  ok(t.net.tries.length === z, 'Cru closed: no more tries');
}

// ─── Hidden, and shown again; a try that hangs; a socket that is dead and looks open ───
{
  const t = await cru(); t.S().form = 'dock'; await t.c.go(20000);
  t.p.hide(); const n = t.net.tries.length; t.net.cut(); await t.c.go(120000);
  ok(t.net.tries.length === n, 'hidden: no tries', t.net.tries.length - n);
  t.fire('crundi-connected'); await t.c.go(100);
  ok(t.net.tries.length === n, 'hidden: not for the page\'s connection either');
  t.net.up = true; t.p.show(); await t.c.go(100);
  ok(t.net.tries.length === n + 1 && t.net.live() === 1, 'shown again: at once');
  await t.c.go(15000); t.net.cut(); await t.c.go(1500); t.p.hide(); const m = t.net.tries.length; await t.c.go(60000);
  ok(t.net.tries.length === m, 'hidden while it waits: the wait stops');
  t.net.hang = true; t.p.show(); await t.c.go(14000); const h = t.net.tries.length;
  ok(h === m + 1 && t.word() === 'Offline', 'a try that hangs is one try, said Offline', [h - m, t.word()]);
  t.net.hang = false; t.net.up = true; await t.c.go(4000);
  ok(t.net.live() === 1 && t.word() === 'Ready', 'and is given up after 15 s for a new one', [t.net.tries.length - h, t.word()]);
  // The network changed under an open socket: the page came back, so Cru's is made anew too.
  await t.c.go(20000); const q = t.net.tries.length; t.fire('crundi-connected'); await t.c.go(100);
  ok(t.net.tries.length === q + 1 && t.net.live() === 1 && t.word() === 'Ready', 'the page reconnected while hers looked open and silent: a new one in its place, only one open', [t.net.tries.length - q, t.net.live()]);
  t.p.V.close();
}

// ─── Opened while the server is away ───
{
  const c = clock(); let up = false; const socks = [];
  const p = page({ voice: true, seed: { crundi_cru_keyboard: '1' }, env: c.env, wire: (ws) => { socks.push(ws); c.env.setTimeout(() => { ws.readyState = 1; ws.onopen && ws.onopen(); }, 5); } });
  const far = (path, init) => (up ? p.apiFetch(path, init) : Promise.reject(new TypeError('Failed to fetch')));
  await openCru(p, { apiFetch: far, form: 'dock' }); await c.go(1500);
  const S = p.V._test.peek(), word = () => S.ov.querySelector('.crv-st').textContent;
  ok(word() === 'Offline' && !S.blockedWhy, 'opened with the server away: Offline, not given up', [word(), S.blockedWhy]);
  up = true; await c.go(5000);
  ok(word() === 'Ready' && socks.filter((w) => w.readyState === 1).length === 1, 'it starts when the server is there', [word(), socks.length]);
  p.V.close();
}

// ─── With the microphone ───
{
  const t = await cru({ voice: true }); t.S().form = 'dock'; await t.c.go(12000);
  const sent = []; const S = t.S();
  ok(t.net.live() === 1 && /linear16/.test(t.p.sockets.at(-1).url) && t.word() === 'Listening', 'the microphone\'s socket: Listening', t.word());
  t.p.say({ type: 'interim', text: 'turn the' });
  t.net.cut(); await t.c.go(1000);
  ok(t.word() === 'Offline', 'cut: Offline');
  t.net.up = true; await t.c.go(4000);
  ok(t.net.live() === 1 && /linear16/.test(t.p.sockets.at(-1).url) && t.word() === 'Listening' && S.heard === '' && S.live && S.streaming, 'back on the same microphone: Listening, streaming, the half words gone', [t.word(), S.heard, S.live, S.streaming]);
  // Asleep: no socket, no tries, not Offline; waking fetches what came.
  const n = t.net.tries.length; await t.c.go(40000);
  ok(t.word() === 'Asleep' && t.net.live() === 0 && t.net.tries.length === n, 'asleep: no socket and no tries', [t.word(), t.net.live()]);
  t.server.turns = [{ at: t.c.now(), said: '', speak: 'The night run is done.', show: '', report: true }];
  t.p.V.setUnread(1); await t.c.go(50);
  ok(t.texts().join() === 'cru: The night run is done.', 'news that came while she slept shows (docked, the conversation in view)', t.texts());
  t.p.V.wake(); await t.c.go(200);
  ok(t.word() === 'Listening' && t.texts().length === 1, 'awake again, and it is there once', [t.word(), t.texts()]);
  // Typing, then voice again: the microphone is heard.
  t.S().ov.querySelector('.crv-kbb').onclick({ stopPropagation() {} }); await t.c.go(100);
  t.S().ov.querySelector('.crv-voiceb').onclick({ stopPropagation() {} }); await t.c.go(100);
  ok(t.net.live() === 1 && t.S().streaming && t.word() === 'Listening', 'typing and back to voice: one socket, and what is said goes out', [t.net.live(), t.S().streaming, t.word()]);
  t.p.V.close();
}

// ─── An answer on its way while the socket is lost ───
{
  let answer = null;
  const t = await cru({ turn: () => new Promise((r) => { answer = r; }) }); t.S().form = 'dock'; await t.c.go(12000);
  type(t.p, 'How far is it?'); await t.c.go(50);
  t.net.cut(); await t.c.go(400);
  t.server.turns = [{ at: t.c.now() - 200, said: 'How far is it?', speak: 'Two hours, Sir.', show: '' }];
  t.net.up = true; await t.c.go(1500);
  ok(t.texts().join() === 'me: How far is it?', 'the history has the answer first: it is left to the turn', t.texts());
  answer({ ok: true, speak: 'Two hours, Sir.', show: '' }); await t.c.go(50);
  ok(t.texts().join() === 'me: How far is it?,cru: Two hours, Sir.', 'the answer shows once', t.texts());
  t.p.V.close();
}

// ─── The merge itself ───
{
  const t = await cru(); const { mergeTurns } = t.p.V._test;
  const said = (l) => l.map((m) => (m.said || '') + '>' + (m.speak || '')).join('|');
  const live = (o) => Object.assign({ said: '', speak: '', show: '', live: true }, o);
  let r = mergeTurns([live({ at: 10, said: 'a', speak: 'A' })], [{ at: 1, said: 'x', speak: 'X' }, { at: 9, said: 'a', speak: 'A' }]);
  ok(said(r.msgs) === 'x>X|a>A' && r.added.length === 1 && r.msgs[1].live && r.msgs[1].srv === 9, 'a live exchange and its copy in the history are one (the live one kept)', r);
  r = mergeTurns([live({ at: 10, speak: 'Done.' })], [{ at: 5, said: '', speak: 'Done.' }, { at: 9, said: '', speak: 'Done.' }]);
  ok(r.msgs.length === 2 && r.added.length === 1, 'the same words said twice are two messages, one of them new');
  const lost = live({ at: 10, said: 'b', lost: {} });
  r = mergeTurns([lost], [{ at: 9, said: 'b', speak: 'B', workings: [{ tool: 't' }] }]);
  ok(r.msgs.length === 1 && r.msgs[0] === lost && lost.speak === 'B' && !lost.lost && r.filled === 1, 'a message said to be lost whose answer is there: the answer comes in under it, no Resend');
  const mine = live({ at: 20, said: 'yes' });
  r = mergeTurns([live({ at: 3, said: 'yes', speak: 'Fine.' }), mine], [{ at: 2, said: 'yes', speak: 'Fine.' }, { at: 12, said: '', speak: 'News.' }], mine);
  ok(said(r.msgs) === 'yes>Fine.|>News.|yes>' && r.msgs[2] === mine, 'the turn being answered stays last, news from before it above it', said(r.msgs));
  r = mergeTurns([], [{ at: 1, said: '', speak: 'N1' }, { at: 2, said: '', speak: 'N2' }], null, [{ speak: 'N2', show: '' }]);
  ok(said(r.msgs) === '>N1', 'news waiting to be told is left to its telling');
  r = mergeTurns([{ at: 1, said: 'old', speak: 'O' }, { at: 5, said: 'c', speak: 'C' }], [{ at: 5, said: 'c', speak: 'C' }, { at: 6, said: 'd', speak: 'D' }]);
  ok(said(r.msgs) === 'old>O|c>C|d>D', 'older messages paged in stay above');
  r = mergeTurns([live({ at: 10, said: 'open sent by', speak: 'Opened.' })], [{ at: 9, said: 'open sentiq', speak: 'Opened.' }]);
  ok(r.msgs.length === 1 && !r.added.length, 'a misheard name the server put right is still his message');
  t.p.V.close();
}

console.log(failed ? '\n' + failed + ' failed.' : '\nAll passed.');
process.exit(failed ? 1 : 0);
