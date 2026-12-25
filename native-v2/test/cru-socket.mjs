// Cru's socket comes back by itself (round 13; design-system.md "Cru's
// socket lost (every client, 25 Dec)", the web's scripts/test-cru-link.mjs):
// tried again at once, then after 1, 2, 4 and 8 s, then every 15 s, each up
// to a tenth earlier or later; the first step again once it was up 10 s; a
// try that hangs given up after 15 s; no tries while she is closed or the
// server is known gone, at once when the client's own connection is back;
// Offline from the first try's failing until it is back (a blip shows
// nothing); the conversation read once when it is back; nothing drawn while
// it waits. Through the suite's proxy, which drops, turns away or swallows
// her socket (GET /api/voice/listen) as a server or a network would.
//
//   CRUNDI_TEST_SERVER=http://localhost:4510 CRUNDI_TEST_PORT=4511 NATIVE_BIN=… \
//     tools/pc-run.sh dbus-run-session -- node test/cru-socket.mjs
import * as t from './lib.mjs';

const T = await t.begin('cru-socket', { proxy: true });
const P = T.proxy;
const act = (n, ...a) => T.ui(`desktop:${n}`, ...a.map(String));
const C = (s) => s.areas?.desktop?.cru || {};
const L = (s) => C(s).link || {};
const SOCK = 'GET /api/voice/listen';
// The conversation read again (its count in her state: the API's connections are kept, the proxy sees no new one).
const reads = (s) => L(s).reads || 0;
const since = (line, at) => P.tries(line).filter((x) => x >= at);
const cruRenders = (s) => s.renders?.cru ?? 0;
const up = (s) => C(s).socket === 'keyboard' && L(s).up && !L(s).down;
// A wait of `w` ms, a tenth either way, and a little for the machine.
const near = (gap, w) => Math.abs(gap - w) <= w * 0.1 + 400;
const steady = () => t.sleep(10500);

// A brain for her here, keyboard mode: her socket is the keyboard's.
// (She stays open through the run: her quiet close, 60 s, put at its longest, 600 s.)
const set = await T.api.http('POST', '/api/voice/settings', { brain: 'claude-code', screenCloseSeconds: 600 });
t.check('her brain set, her quiet close at 600 s', set.status < 300 && set.body?.ok !== false, set.body);
await act('cru-keyboard', 'true');
await act('cru');
await T.until('Cru open, her keyboard socket up', (s) => C(s).open && up(s) && C(s).phase === 'listen', 15000);
await t.sleep(1500);

// 1. A blip: the server drops it, back at once, nothing said and nothing drawn; the conversation read once.
{
  const s0 = await T.state(), r0 = cruRenders(s0), n0 = reads(s0);
  const at = Date.now();
  t.check('the server drops her socket', P.cut(SOCK) >= 1);
  const s = await T.until('…back by itself', (s) => up(s) && since(SOCK, at).length >= 1, 5000);
  const first = since(SOCK, at)[0];
  t.check('…at once (under a second)', first != null && first - at < 1000, first != null && first - at);
  await t.sleep(800);
  t.check('…the conversation read once', reads(await T.state()) === n0 + 1, reads(await T.state()) - n0);
  const s2 = await T.state();
  t.check('…a blip says nothing: not Offline, still listening, nothing of her drawn', !L(s2).said && C(s2).phase === 'listen' && cruRenders(s2) === r0, { link: L(s2), phase: C(s2).phase, renders: [r0, cruRenders(s2)] });
  void s;
}

// 2. Turned away: at once, then after 1, 2 and 4 s; Offline from the first try's failing; nothing drawn while it waits.
{
  await steady();
  P.refuse(SOCK);
  const at = Date.now();
  P.cut(SOCK);
  await t.sleep(1600);
  t.check('turned away: Offline once the try at once failed too', L(await T.state()).said === true, L(await T.state()));
  await t.sleep(2200);
  // (Between the third try, about 3 s after, and the fourth, about 7 s: a wait.)
  const r0 = cruRenders(await T.state());
  await t.sleep(2400);
  const r1 = cruRenders(await T.state());
  t.check('…nothing of her drawn while it waits', r1 === r0, { before: r0, after: r1 });
  await t.sleep(2200);
  const ts = since(SOCK, at);
  const gaps = ts.slice(1).map((x, i) => x - ts[i]);
  t.check(`…tried at once, then after 1, 2 and 4 s, a tenth either way (${gaps.map((g) => (g / 1000).toFixed(2)).join(', ')} s)`,
    ts.length >= 4 && ts[0] - at < 1000 && [1000, 2000, 4000].every((w, i) => near(gaps[i], w)), { tries: ts.map((x) => x - at), gaps });
  t.check('…counted', L(await T.state()).tries >= 4, L(await T.state()));
  const h = reads(await T.state());
  P.refuse('');
  await T.until('…let through: back at its next try (8 s after the fourth), Offline gone', (s) => up(s) && !L(s).said, 14000);
  const ts2 = since(SOCK, at);
  t.check('…a fifth try, 8 s after the fourth', ts2.length >= 5 && near(ts2[4] - ts2[3], 8000), ts2.map((x) => x - at));
  await t.sleep(800);
  t.check('…the conversation read once for it', reads(await T.state()) === h + 1, reads(await T.state()) - h);
}

// 3. Up less than 10 s: the next loss goes on from the step it was at; up 10 s, from the first again.
{
  const at = Date.now();
  P.cut(SOCK);
  await T.until('lost again soon after: back', (s) => up(s) && since(SOCK, at).length >= 1, 25000);
  const first = since(SOCK, at)[0] - at;
  t.check('…not at once: it goes on from where it was (about 15 s)', first > 10000, first);
  await steady();
  const at2 = Date.now();
  P.cut(SOCK);
  await T.until('…up 10 s, lost again: back', (s) => up(s) && since(SOCK, at2).length >= 1, 5000);
  t.check('…at once: the first step again', since(SOCK, at2)[0] - at2 < 1000, since(SOCK, at2)[0] - at2);
}

// 4. A try that hangs: Offline after a blip, given up after 15 s, tried again.
{
  await steady();
  P.stall(SOCK);
  const at = Date.now();
  P.cut(SOCK);
  await t.sleep(2600);
  const s = await T.state();
  t.check('a try that hangs: Offline after a blip', L(s).said === true && L(s).down, L(s));
  P.stall('');
  await T.until('…given up after 15 s and tried again: back', (s) => up(s) && !L(s).said, 22000);
  const ts = since(SOCK, at);
  t.check('…the next try 15 s after the one that hung', ts.length >= 2 && Math.abs(ts[1] - ts[0] - 15000 - 1000) < 1600, ts.map((x) => x - at));
}

// 5. The server gone: no tries while the client knows it; back at once with its connection.
{
  P.refuse('*');
  P.cut('');
  await T.until('the server gone: the client knows', (s) => C(s).serverGone, 45000);
  await t.sleep(1000);
  const n = P.tries(SOCK).length;
  await t.sleep(6000);
  t.check('…no tries for her socket meanwhile', P.tries(SOCK).length === n, P.tries(SOCK).length - n);
  const at = Date.now();
  P.refuse('');
  await T.until('…the connection back', (s) => !C(s).serverGone, 45000);
  const back = Date.now();
  await T.until('…her socket back too, Offline gone', (s) => up(s) && !L(s).said, 8000);
  const first = since(SOCK, at)[0];
  t.check('…tried at once with it (under 1.5 s)', first != null && first - back < 1500, first != null && first - back);
}

// 6. Closed, no tries.
{
  await act('cru');
  await T.until('Cru closed', (s) => !C(s).open, 5000);
  const at = Date.now();
  P.cut(SOCK);
  await t.sleep(3000);
  t.check('closed: no tries', since(SOCK, at).length === 0, since(SOCK, at).length);
}

await T.end();
