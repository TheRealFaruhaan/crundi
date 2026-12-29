// "Client too old" (read until round 13; shell/src/notices.rs, the web's
// crundi-notices.js outdated()): the server refuses this client (426
// client_too_old) and the cover stands over everything with what it needs;
// with an updater that found the version, Install update and Check for
// update; a server that needs a dev build, Switch to dev builds. Through the
// suite's proxy, which answers for the server. Last: the cover stays.
//
//   CRUNDI_TEST_SERVER=http://localhost:4512 CRUNDI_TEST_PORT=4513 NATIVE_BIN=… \
//     tools/pc-run.sh dbus-run-session -- node test/outdated.mjs
import http from 'node:http';
import * as t from './lib.mjs';

// The updater as in a packaged client (CRUNDI_UPDATE_API, as electron/updates.mjs): a release
// list of the suite's own that has nothing newer, each answer 1.5 s late so a check is seen running.
const FEEDS = ['client-linux.yml', 'latest-linux.yml', 'client-windows.yml', 'latest.yml', 'client-mac.yml', 'latest-mac.yml'];
const gh = http.createServer((req, res) => setTimeout(() => {
  const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) }); res.end(body); };
  const assets = FEEDS.map((name) => ({ name }));
  if (req.url === '/repos/TheRealFaruhaan/crundi/releases/latest') return send(200, JSON.stringify({ tag_name: 'v0.0.1', prerelease: false, draft: false, assets }));
  if (req.url.startsWith('/repos/TheRealFaruhaan/crundi/releases?per_page=30')) return send(200, JSON.stringify([{ tag_name: 'v0.0.1-dev.1', prerelease: true, draft: false, assets }]));
  const m = req.url.match(/\/releases\/download\/v([^/]+)\//);
  if (m) return send(200, `version: ${m[1]}\nfiles:\n  - url: nothing\n    sha512: nope\n    size: 1\npath: nothing\nsha512: nope\n`, 'text/yaml');
  send(404, '{}');
}, 1500));
await new Promise((r) => gh.listen(0, '127.0.0.1', r));
gh.unref();
process.env.CRUNDI_UPDATE_API = `http://127.0.0.1:${gh.address().port}`;

const T = await t.begin('outdated', { proxy: true });
const P = T.proxy;
const N = (s) => s.notices?.outdated;
const find = async (name) => { for (let i = 0; i < 30; i++) { const f = await T.ui('find', name); if (f?.ok) return f; await t.sleep(100); } return null; };
const click = (f) => T.mouse('click', f.x + f.w / 2, f.y + f.h / 2);
const refuse = (needs) => P.answer('GET /api/', 426, { ok: false, error: 'client_too_old', client: { kind: 'desktop', flavor: '', version: '1.0.0' }, minimum: needs, server: needs });

// Phase 2, D (row 13): kid mode from an older server (before `screen` and 'voice-kid-screen'): its state names no
// screen, and the client does as it did before: the kid screen opens on the device that started it (kid-device),
// stays shut on any other, closes anywhere when it is off. (The proxy answers GET /api/voice/kid as such a server.)
const OLD_KID = { ok: true, on: true, since: Date.now() - 60_000, pinSet: true, by: 'settings', paused: false, extraMinutes: 0, playing: '', asks: [] };
const K = (s) => s.areas?.desktop?.kid || {}, CRU = (s) => s.areas?.desktop?.cru || {};
P.answer('GET /api/voice/kid', 200, OLD_KID);
await T.ui('desktop:kid-device', 'false');
await T.ui('desktop:kid-state', JSON.stringify(OLD_KID));
await t.sleep(1500);
let k = await T.state();
t.check('older server, kid mode on, no screen named, not the device that started it: no kid screen here', !K(k).on && !CRU(k).open, K(k));
await T.ui('desktop:kid-device', 'true');
await T.ui('desktop:kid-state', JSON.stringify(OLD_KID));
k = await T.until('…on the device that started it: the kid screen, as before', (s) => K(s).on && CRU(s).open, 8000);
if (k) await T.snap('around', 'kid-old-server-native');
await T.ui('desktop:kid-state', JSON.stringify({ ...OLD_KID, on: false }));
await T.until('…off: closed, and the device let go', (s) => !K(s).on, 8000);
await T.ui('desktop:cru-reset');
P.answer();

// A server that needs a dev build: Switch to dev builds.
refuse('99.0.0-dev.1');
await T.ui('tab', 'settings');
let s = await T.until('refused (426): the cover over everything, what it needs', (s) => /needs version 99\.0\.0-dev\.1 or newer/.test(N(s)?.say || ''), 30000);
// (The updater's first check, 8 s after the start, shows "Checking…" a while.)
if (s) s = await T.until('…its title and buttons: Switch to dev builds, Check for update', (s) => N(s).title === 'Update required' && JSON.stringify(N(s).buttons) === '["dev","check"]', 15000);
await T.snap('around', 'too-old-dev-native-check');
const dev = await find('Switch to dev builds');
t.check('…Switch to dev builds is on screen', !!dev, dev);
if (dev) {
  await click(dev);
  s = await T.until('…a press on it follows dev builds and looks for one', (s) => s.areas?.desktop?.updater?.channel === 'dev', 8000);
  // (Its look over: what follows is told by the driver, and a look under way would be hidden by it.)
  await T.until('…its look over', (s) => s.areas?.desktop?.updater?.checking === false && !/Checking/.test(N(s)?.status || ''), 15000);
}
// Found: Install update; Check for update looks again.
// (Told as found by the driver, again until it holds: the updater's own checks push its state too.)
const found = JSON.stringify({ packaged: true, available: true, version: '99.0.1', channel: 'dev' });
const holds = async (what, ok, tell, ms = 12000) => {
  let s = null;
  for (const end = Date.now() + ms; Date.now() < end; await t.sleep(200)) { s = await T.state(); if (ok(s)) break; if (tell(s)) await T.ui('notice-update', found); s = null; }
  t.check(what, !!s, s && N(s));
  return s;
};
s = await holds('the update found: "Version 99.0.1 is available.", Install update', (s) => N(s)?.status === 'Version 99.0.1 is available.' && (N(s).buttons || [])[0] === 'install', () => true);
const check = await find('Check for update');
if (check) {
  await click(check);
  await T.until('…Check for update: "Checking for an update…"', (s) => N(s)?.status === 'Checking for an update…', 5000);
} else t.check('…Check for update is on screen', false);
await holds('…the check over, the update found again', (s) => N(s)?.status === 'Version 99.0.1 is available.', (s) => N(s)?.status !== 'Checking for an update…');
const inst = await find('Install update');
t.check('…Install update is on screen', !!inst, inst);
// (What Install does, the download and the install, is electron/updates.mjs's, with an updater that has an offer.)
// Nothing moves on it: still, nothing drawn.
await T.settle();
const m = T.frames.mark();
await t.sleep(3000);
t.check('the cover, still: no frames for 3 s', T.frames.since(m).frames === 0, T.frames.since(m));
await T.end();
