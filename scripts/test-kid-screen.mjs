#!/usr/bin/env node
/**
 * test-kid-screen.mjs — which device shows the kid screen (capability
 * 'voice-kid-screen', card a9fd5d4549e205bb, docs/build/next-2.md D).
 *
 * First the choice itself (voice/kid-screen.js), Cru's tool and the state
 * kept on disk; then a real server on 127.0.0.1 with throwaway data: a PC
 * client's socket with its page, kid mode started from the phone, from a PC
 * client and from a browser, with none connected, and what every way of
 * hearing kid mode's state says. Windows-safe: a made home, port 0.
 * Run: node scripts/test-kid-screen.mjs
 */
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';
import { sandbox } from './git-fixture.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => import(pathToFileURL(join(ROOT, p)).href);
const wait = (ms) => new Promise((f) => setTimeout(f, ms));
let failed = 0;
const ok = (c, name, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (c || extra === undefined ? '' : ' ' + JSON.stringify(extra).slice(0, 400))); if (!c) failed++; };

const sb = sandbox('kid-screen');
const data = join(sb.root, 'data');
mkdirSync(data);
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_|ALLOWED_|ANTHROPIC|DEEPGRAM)/.test(k)) delete process.env[k];
Object.assign(process.env, {
  DATA_DIR: data, DOTENV_PATH: join(data, '.env'), PROJECTS_DIR: join(sb.root, 'none'),
  COLLAB_WORKTREES_DIR: join(sb.root, 'collab'), FACTORY_WORKTREES_DIR: join(sb.root, 'factory'),
  HOMEPOOL_DISABLE: '1', DISABLE_TUNNEL: '1', WEB_HOST: '127.0.0.1',
});
writeFileSync(process.env.DOTENV_PATH, '');
writeFileSync(join(data, 'projects.json'), '{}');

const ks = await mod('src/voice/kid-screen.js');
const kid = await mod('src/voice/kid.js');

// ─── The choice ───
{
  let t = 0;
  const s = ks.createKidScreens({ now: () => t });
  ok(!s.pick({ kind: 'android' }).ok && s.pick({ kind: 'android' }).error === ks.NO_PC, 'no PC client connected: not started, with the words for it');
  ok(s.pick({ kind: 'web', here: true, browser: 'Firefox' }).screen.kind === 'web', 'a browser\'s own Settings: that browser, PC clients or not');
  const a = { readyState: 1 }, b = { readyState: 1 }, old = { readyState: 1 };
  t = 1; s.add(a, { page: 'win-a', device: 'desk' });
  t = 2; s.add(b, { page: 'win-b', device: 'laptop' });
  ok(s.pick({ kind: 'android' }).screen.page === 'win-b', 'from the phone: the PC client used last (b opened last)');
  t = 3; s.used(a);
  const p = s.pick({ kind: 'android' });
  ok(p.screen.page === 'win-a' && p.screen.device === 'desk' && p.screen.kind === 'pc', 'a message on a\'s socket makes it the one used last', p);
  t = 4; s.usedPage('win-b');
  ok(s.pick({ kind: 'web' }).screen.page === 'win-b', 'a Cru turn from b\'s page; Cru asked from the web goes to it');
  ok(s.pick({ kind: 'desktop', page: 'win-a' }).screen.page === 'win-a', 'started from a PC client: that one, even when another was used last');
  ok(s.pick({ kind: 'desktop', page: '' }).screen.page === '' && s.pick({ kind: 'desktop' }).screen.kind === 'pc', 'an older PC client that sends no page: kind pc, page \'\'');
  t = 9; s.add(old, {});
  ok(s.pick({ kind: 'android' }).screen.page === 'win-b', 'one that says its page comes before an older one that does not, even used later');
  s.remove(a); s.remove(b);
  ok(s.pick({ kind: 'android' }).ok && s.pick({ kind: 'android' }).screen.page === '' && s.pick({ kind: 'android' }).old === true, 'only an older one connected: started as before, page \'\', marked old');
  b.readyState = 3; s.add(b, { page: 'win-b' }); s.remove(old);
  ok(!s.pick({ kind: 'android' }).ok, 'a socket that is closing does not count');
  ok(ks.cleanPage('pg<script>') === '' && ks.cleanPage(' pg1a ') === 'pg1a', 'a page id is a plain id');
  ok(ks.screenWhere({ kind: 'pc', device: 'farhan-pc' }) === 'On the PC, farhan-pc' && ks.screenWhere({ kind: 'pc' }) === 'On the PC' && ks.screenWhere({ kind: 'web' }) === 'In a browser' && ks.screenWhere(null) === '', 'the card\'s words');
}

// The sentence the owner asked for (F22), word for word.
const UPDATE = 'If it does not appear, update the PC client.';

// ─── Cru's tool ───
{
  const none = kid.makeStartKidTool({ canStart: () => '', start: () => ({ ok: false, error: ks.NO_PC }) }).run();
  ok(none.ok === false && none.error === ks.NO_PC, 'start_kid_mode with no PC client: says so, not started');
  const r = kid.makeStartKidTool({ canStart: () => '', start: () => ({ ok: true, where: ks.screenSaid({ kind: 'pc', device: 'farhan-pc' }) }) }).run();
  ok(r.ok && /in the Crundi PC client on farhan-pc/.test(r.note) && !r.note.includes(UPDATE), 'its note says which device shows it', r);
  const o = kid.makeStartKidTool({ canStart: () => '', start: () => ({ ok: true, where: ks.screenSaid({ kind: 'pc' }), old: true }) }).run();
  ok(o.ok && o.note.includes(UPDATE), 'F22: only an older PC client to show it: the note says to update it if it does not appear', o);
}

// ─── A real server ───
const { config } = await mod('src/config.js');
if (!String(config.dataDir).startsWith(sb.root)) throw new Error('not the throwaway data: ' + config.dataDir);
Object.assign(config, { tlsMode: 'off', webPort: 0 });
const { createWebApp } = await mod('src/webapp.js');
const claudeUi = new Proxy({ list: () => [], has: () => false, meta: () => null, entriesForAlias: () => [], closeCollaboratorSessions: () => [], on: () => {}, off: () => {} },
  { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : () => null) });
const app = createWebApp({ config, claudeTerminals: null, claudeUi, bot: null, mcpDispatch: async () => ({ ok: true }), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const port = app.getPort();
const base = 'http://127.0.0.1:' + port;
const PHONE = 'Mozilla/5.0 (Linux; Android 15) CrundiAndroid/1.21.12 (github)';
const call = async (token, method, path, body, headers = {}) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { text }; }
  return { status: r.status, d };
};
const pc = async (token, q) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}&client=desktop/1.21.12${q}`);
  const heard = [];
  ws.on('message', (d) => { try { heard.push(JSON.parse(String(d))); } catch { /* binary */ } });
  await new Promise((f, no) => { ws.on('open', f); ws.on('error', no); });
  return { heard, ws, send: async (m) => { ws.send(JSON.stringify(m)); await wait(60); }, close: async () => { ws.close(); await wait(80); } };
};
const end = async (token) => { await call(token, 'POST', '/api/voice/kid/end', {}); };

try {
  const setup = await call('', 'POST', '/api/auth/setup', { method: 'password', password: 'the-owners-password' });
  const owner = setup.d.token;
  ok(!!owner, 'the owner is signed in');
  ok((await call(owner, 'POST', '/api/voice/kid/pin', { pin: '2468' })).d.ok, 'a PIN is set');

  // Nobody connected.
  let r = await call(owner, 'POST', '/api/voice/kid/start', { by: 'settings' }, { 'User-Agent': PHONE });
  ok(r.status === 409 && r.d.ok === false && r.d.error === ks.NO_PC, 'the phone\'s "Start kid mode on the PC" with no PC client: refused, with the words', r);
  ok((await call(owner, 'GET', '/api/voice/kid')).d.on === false, 'and kid mode is not on');

  // Two PC clients, each with its own sign-in; the phone starts it.
  // A second login (its own family): the local sign-in an MCP server on this machine uses, with the data's key.
  const key = readFileSync(join(config.dataDir, '.api-key'), 'utf-8').trim();
  const owner2 = (await call('', 'POST', '/api/auth/local', { key })).d.token;
  ok(!!owner2 && owner2 !== owner, 'a second sign-in, for the second PC');
  const desk = await pc(owner, '&page=win-desk&device=farhan-desk');
  await wait(20);
  const lap = await pc(owner2, '&page=win-lap&device=farhan-lap');
  // A person's own act on the desk PC: a message to a chat from it.
  await call(owner, 'POST', '/api/ui-sessions/c1/send', { text: 'Hello' }, { 'X-Crundi-Client': 'desktop/1.21.12' });
  // What a client sends by itself does not count (F21): the laptop subscribing again, saying it is present.
  await lap.send({ type: 'subscribe-ui', id: 'none' });
  await lap.send({ type: 'presence', active: true, engaged: true });
  r = await call(owner, 'POST', '/api/voice/kid/start', { by: 'settings' }, { 'User-Agent': PHONE });
  ok(r.status === 200 && r.d.on && r.d.screen && r.d.screen.page === 'win-desk' && r.d.screen.kind === 'pc' && r.d.screen.device === 'farhan-desk', 'from the phone: the PC client used last shows it, named', r.d.screen);
  await wait(80);
  const m = desk.heard.filter((x) => x.type === 'kid-mode').pop();
  ok(m && m.kid.on && m.kid.screen.page === 'win-desk', 'the PC clients hear it on /ws (kid-mode) with screen', m);
  const g = await call(owner, 'GET', '/api/voice/kid');
  ok(g.d.screen && g.d.screen.page === 'win-desk', 'GET /api/voice/kid has it', g.d.screen);
  const kept = JSON.parse(readFileSync(join(data, 'voice.json'), 'utf8')).kidMode;
  ok(kept.screen && kept.screen.page === 'win-desk' && !('pinHash' in (g.d.screen || {})), 'kept with kidMode on disk, so a restart keeps it');
  r = await call(owner, 'POST', '/api/voice/kid/start', { by: 'settings', page: 'win-lap' }, { 'X-Crundi-Client': 'desktop/1.21.12' });
  ok(r.d.on && r.d.screen.page === 'win-desk', 'started again while on: the same screen, no second one');
  await end(owner);
  ok((await call(owner, 'GET', '/api/voice/kid')).d.screen.kind === '', 'off: screen is empty');

  // From a PC client's own Settings: that one.
  r = await call(owner, 'POST', '/api/voice/kid/start', { by: 'settings', page: 'win-lap' }, { 'X-Crundi-Client': 'desktop/1.21.12' });
  ok(r.d.on && r.d.screen.page === 'win-lap' && r.d.screen.device === 'farhan-lap', 'from a PC client (page in /start): that one', r.d.screen);
  await end(owner);

  // A browser's own "Start kid mode here".
  r = await call(owner, 'POST', '/api/voice/kid/start', { by: 'settings' }, { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0', 'X-Crundi-Web': '1.21.12' });
  ok(r.d.on && r.d.screen.kind === 'web', 'a browser\'s Settings: that browser', r.d.screen);
  await end(owner);

  // Only an older PC client (no page): as before.
  await desk.close(); await lap.close();
  const older = await pc(owner, '');
  r = await call(owner, 'POST', '/api/voice/kid/start', { by: 'settings' }, { 'User-Agent': PHONE });
  ok(r.d.on && r.d.screen.kind === 'pc' && r.d.screen.page === '', 'only an older PC client connected: started as before, page \'\'', r.d);
  ok(r.d.note === UPDATE && ks.OLD_PC === UPDATE, 'F22: and the answer says to update the PC client if it does not appear', r.d.note);
  await end(owner);
  await older.close();
  r = await call(owner, 'POST', '/api/voice/kid/start', { by: 'settings' }, { 'User-Agent': PHONE });
  ok(r.status === 409, 'its socket closed: none connected again');
  const caps = (await call(owner, 'GET', '/api/handshake')).d;
  ok(JSON.stringify(caps).includes('voice-kid-screen'), 'the capability is named');
} finally {
  await app.stop?.();
}
console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
