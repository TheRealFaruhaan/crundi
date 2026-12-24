// What an outside collaborator's sign-in can reach, asked of a real server.
//
// One server on 127.0.0.1 with throwaway data, an owner and two collaborators (Ann and Bob, both on "mine", neither
// on "secret"), and each of them asking for what is not theirs. Everything is checked by what the server answers and
// by what reached the other side; nothing here reads the source.
//
// The chats are a stand-in (no Claude is started), the browser is a stand-in desktop app, and the push service is
// this script. Windows-safe: a made home, no port of its own, no paths compared as text.
import { createECDH, randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';
import { sandbox } from './git-fixture.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const mod = (p) => import(pathToFileURL(join(ROOT, p)).href);
const wait = (ms) => new Promise((f) => setTimeout(f, ms));

let failed = 0;
const ok = (c, name, extra) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (c || extra === undefined ? '' : ' ' + JSON.stringify(extra).slice(0, 400))); if (!c) failed++; };

const sb = sandbox('collab-server');
const data = join(sb.root, 'data');
mkdirSync(data);
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_|ALLOWED_)/.test(k)) delete process.env[k];
Object.assign(process.env, {
  DATA_DIR: data, DOTENV_PATH: join(data, '.env'), PROJECTS_DIR: join(sb.root, 'none'),
  COLLAB_WORKTREES_DIR: join(sb.root, 'collab'), FACTORY_WORKTREES_DIR: join(sb.root, 'factory'),
  HOMEPOOL_DISABLE: '1', DISABLE_TUNNEL: '1', WEB_HOST: '127.0.0.1',
});
writeFileSync(process.env.DOTENV_PATH, '');
const projects = {};
for (const p of ['mine', 'secret']) {
  const dir = sb.repo(p);
  sb.write(dir, 'a.txt', 'a\n'); sb.commit(dir, 'First');
  projects[p] = { path: dir, name: p };
}
writeFileSync(join(data, 'projects.json'), JSON.stringify(projects));

const { config } = await mod('src/config.js');
if (!String(config.dataDir).startsWith(sb.root)) throw new Error('not the throwaway data: ' + config.dataDir);
Object.assign(config, { tlsMode: 'off', webPort: 0 });
const collaborators = await mod('src/collaborators.js');
const { createWebApp } = await mod('src/webapp.js');

// ─── The stand-in chats ───
const chats = [];              // what the server's chat manager would list
const reached = [];            // every call that got through to a chat
const listeners = new Map();   // chat id -> Set of handlers
const claudeUi = new Proxy({
  list: () => chats,
  has: (id) => chats.some((c) => c.id === id),
  meta: (id) => chats.find((c) => c.id === id) || null,
  entriesForAlias: () => [],
  closeCollaboratorSessions: () => [],
  history: (id) => { reached.push(['history', id]); return { id, messages: [{ kind: 'user', text: 'words of ' + id }] }; },
  on: (id, f) => { if (!listeners.has(id)) listeners.set(id, new Set()); listeners.get(id).add(f); },
  off: (id, f) => { if (listeners.has(id)) listeners.get(id).delete(f); },
  sendMessage: (id, text, o) => { reached.push(['send', id, text, o && o.by]); return { ok: true }; },
  respond: (id, b) => { reached.push(['respond', id, b.behavior]); return { ok: true }; },
  create: async (alias, o) => { reached.push(['create', alias, o]); return { ok: true, id: 'made' }; },
}, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : (id) => { if (typeof id === 'string') reached.push([String(k), id]); return null; }) });

// ─── The stand-in desktop app: the browsers are "in" it ───
const browsers = await mod('src/browser.js');
const asked = [];              // what the app was told to do, with a browser's key
const host = browsers.setRemoteHost({
  name: 'The owner’s PC', deviceId: 'owners-pc', capabilities: ['browser-drawer'],
  send: (m) => { asked.push([m.type, m.key, m.url]); setTimeout(() => browsers.handleHostMessage({ type: 'browserResult', requestId: m.requestId, ok: true, data: 'cGljdHVyZQ==', tabs: [] }, host.hostId), 0); },
});
const tools = [];              // every tool call that got past the server's checks

// ─── The stand-in push service: https://push.example/<name> ───
const pushed = [];             // who was sent something, by the name in the address
const realFetch = globalThis.fetch;
globalThis.fetch = (u, o) => (String(u).startsWith('https://push.example/') ? (pushed.push(String(u).split('/').pop()), Promise.resolve(new Response('', { status: 201 }))) : /^http:\/\/127\.0\.0\.1:/.test(String(u)) ? realFetch(u, o) : Promise.reject(new Error('this test asks nothing of the internet')));
const subscription = (name) => { const e = createECDH('prime256v1'); return { endpoint: 'https://push.example/' + name, keys: { p256dh: e.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') } }; };
const sentTo = async () => { await wait(120); return pushed.splice(0).sort().join(); };

// ─── A factory run of the owner's, started by a card on "mine" and over by now: its journal, as the runner keeps it ───
const { addTask } = await mod('src/kanban-store.js');
const cardId = addTask('mine', { title: 'A card that started a run' }).task.id;
{
  const at = new Date().toISOString(), dir = join(data, 'factory-runs', 'run_made');
  mkdirSync(dir, { recursive: true });
  const factory = { name: 'The owner’s team', nodes: [{ id: 's', type: 'start' }, { id: 'e', type: 'end' }], edges: [{ id: 'x', from: 's', to: 'e' }], employees: [] };
  writeFileSync(join(dir, 'events.jsonl'), [
    { type: 'start', at, v: 2, id: 'run_made', project: 'mine', factory, factoryId: 'f', task: 'x', trigger: { kind: 'kanban', cardId }, wt: { repo: projects.mine.path, root: projects.mine.path, path: projects.mine.path, branch: 'b', parentBranch: 'main', baseCommit: '' } },
    { type: 'stop', at },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n');
}

const app = createWebApp({
  config, claudeTerminals: null, claudeUi, bot: null, mcpDispatch: async (tool, a) => { tools.push([tool, a.key || '', a.url || '', a.on || '', a.by || '']); if (tool === 'browser_list') return { ok: true, ...await browsers.listAllBrowsers(a.alias) }; return { ok: true }; },
  serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {},
});
await app.start(0);
const port = app.getPort();
const base = 'http://127.0.0.1:' + port;
const call = async (token, method, path, body) => {
  const r = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let d; try { d = JSON.parse(text); } catch { d = { text }; }
  return { status: r.status, d };
};
/** A socket of this person's, with everything it has heard. */
const socket = async (token) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
  const heard = [];
  ws.on('message', (d) => { try { heard.push(JSON.parse(String(d))); } catch { /* binary */ } });
  await new Promise((f, no) => { ws.on('open', f); ws.on('error', no); });
  let closed = false;
  ws.on('close', () => { closed = true; });
  return { heard, closed: () => closed, send: async (m) => { ws.send(JSON.stringify(m)); await wait(80); }, close: () => ws.close() };
};
/** This person's event stream, as { name, data } in the order they came. */
const stream = async (token) => {
  const stop = new AbortController();
  const res = await fetch(base + '/api/events?token=' + encodeURIComponent(token), { signal: stop.signal });
  const s = { heard: [], ended: false, close: () => stop.abort(), names: () => [...new Set(s.heard.map((e) => e.name))].sort(), last: (name) => s.heard.filter((e) => e.name === name).pop()?.data };
  (async () => {
    let buf = '';
    try {
      for await (const chunk of res.body) {
        buf += Buffer.from(chunk).toString('utf8');
        for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) {
          const m = /(?:^|\n)event: (.*)\ndata: (.*)$/.exec(buf.slice(0, i));
          if (m) s.heard.push({ name: m[1], data: JSON.parse(m[2]) });
        }
      }
    } catch { /* closed from here */ }
    s.ended = true;
  })();
  await wait(150);
  return s;
};
/** A request whose body arrives only when told to: what is asked at its start may no longer be so at its end. */
const slow = (path, body) => {
  const b = JSON.stringify(body);
  const sock = connect(port, '127.0.0.1');
  let out = '';
  const answer = new Promise((f) => { sock.on('data', (c) => { out += c; }); sock.on('close', () => f(out)); sock.on('error', () => f(out)); });
  sock.write(`POST ${path} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(b)}\r\n\r\n`);
  return { finish: () => { sock.write(b); return answer; } };
};

let owner = '', ann = '', bob = '';
const person = async (name) => {
  const c = await collaborators.createMany({ name, projects: ['mine'], days: 1 });
  if (!c.ok) throw new Error(c.error);
  const r = await call('', 'POST', '/api/auth/collab', { name, passcode: c.passcode });
  return { token: r.d.token, refreshToken: r.d.refreshToken, key: collaborators.identityOf(c.collaborators[0]), id: c.collaborators[0].id };
};

try {
  // ─── Signing in ───
  const early = slow('/api/auth/setup', { method: 'password', password: 'a-stranger-was-slow' });
  await wait(100);
  let r = await call('', 'POST', '/api/auth/setup', { method: 'password', password: 'the-owners-password' });
  ok(r.status === 200 && !!r.d.token && !!r.d.totpSecret, 'setup: with nothing set up yet, the first person sets the password and is in', r);
  owner = r.d.token;
  const late = await early.finish();
  ok(/^HTTP\/1\.1 401 /.test(late) && !/token/i.test(late), 'setup: a request begun before that and finished after it is refused', late.slice(0, 200));
  const passwordFile = () => readFileSync(join(data, 'auth.json'), 'utf8');
  const A = await person('Ann'), B = await person('Bob');
  ann = A.token; bob = B.token;
  ok(!!ann && !!bob, 'Ann and Bob sign in with their passcodes');

  // ─── F62: how people sign in is the owner's ───
  {
    const before = passwordFile();
    const env = () => readFileSync(process.env.DOTENV_PATH, 'utf8');
    const p = await call(ann, 'POST', '/api/auth/setup', { method: 'password', password: 'taken-by-ann-1' });
    ok(p.status === 403 && !p.d.token && !p.d.totpSecret, 'setup: a collaborator cannot set the owner’s password', p);
    ok(passwordFile() === before, 'setup: and the owner’s password is as it was');
    const t = await call(ann, 'POST', '/api/auth/setup', { method: 'telegram', botToken: '1234:made-up', username: 'ann' });
    ok(t.status === 403 && !/made-up|ann/.test(env()), 'setup: nor put her own Telegram bot in the server’s settings', t);
    ok((await call('', 'POST', '/api/auth/setup', { method: 'password', password: 'nobody-at-all-1' })).status === 401, 'setup: nobody signed in: 401, as before');
    const mine = await call(owner, 'POST', '/api/auth/config', { action: 'set-password', password: 'the-owners-second' });
    ok(mine.status === 200 && !!mine.d.totpSecret && passwordFile() !== before, 'setup: the owner changes his password from Settings (web, Android and PC all use this)', mine);
    const again = await call(owner, 'POST', '/api/auth/setup', { method: 'password', password: 'the-owners-third' });
    ok(again.status === 200 && !!again.d.token, 'setup: and through the setup route, as an older client might', again);
  }

  // ─── F63: a chat is its own person's, whoever holds its id ───
  {
    const chat = (id, collaborator) => ({ id, project: 'mine', kind: 'ui', title: id, status: 'running', collaborator, pending: [] });
    chats.push(chat('owners-chat', null), chat('anns-chat', { id: A.id, key: A.key, name: 'Ann' }), chat('bobs-chat', { id: B.id, key: B.key, name: 'Bob' }));
    const acts = [['send', { text: 'do this' }], ['respond', { requestId: 'q', behavior: 'allow' }], ['answer-closed', { entryId: 'e' }], ['cancel-queued', { uuid: 'u' }], ['interrupt', {}], ['close', {}],
      ['rename', { title: 'x' }], ['model', { model: 'opus' }], ['effort', { effort: 'low' }], ['ultracode', { on: true }], ['icon', { icon: 'star' }], ['dismiss-agents', { all: true }]];
    const none = await call(ann, 'GET', '/api/ui-sessions/no-such-chat/history');
    for (const [whose, id] of [['the owner’s', 'owners-chat'], ['Bob’s', 'bobs-chat']]) {
      reached.length = 0;
      const read = await call(ann, 'GET', `/api/ui-sessions/${id}/history`);
      ok(read.status === 404 && JSON.stringify(read) === JSON.stringify(none), `chats: Ann cannot read ${whose}: the same answer as for a chat that does not exist`, read);
      const out = [];
      for (const [act, body] of acts) out.push((await call(ann, 'POST', `/api/ui-sessions/${id}/${act}`, body)).status);
      ok(out.every((x) => x === 404) && !reached.length, `chats: nor write in it, answer for it, stop it, close it or change it`, { out, reached });
    }
    reached.length = 0;
    const own = await call(ann, 'GET', '/api/ui-sessions/anns-chat/history');
    const said = await call(ann, 'POST', '/api/ui-sessions/anns-chat/send', { text: 'hello' });
    await call(ann, 'POST', '/api/ui-sessions/anns-chat/icon', { icon: 'star' });
    ok(own.d.ok && said.d.ok && reached.some((x) => x[0] === 'send' && x[3] === 'collaborator') && reached.some((x) => x[0] === 'setIcon'), 'chats: her own is hers to read, write in and mark', { own, said, reached });
    reached.length = 0;
    const theirs = await call(owner, 'POST', '/api/ui-sessions/anns-chat/send', { text: 'from the owner' });
    ok(theirs.d.ok && reached.some((x) => x[0] === 'send' && x[3] === 'owner'), 'chats: the owner reaches every chat, a collaborator’s too', reached);

    const s = await socket(ann);
    for (const id of ['owners-chat', 'bobs-chat', 'anns-chat']) await s.send({ type: 'subscribe-ui', id });
    for (const id of ['owners-chat', 'bobs-chat', 'anns-chat']) for (const f of listeners.get(id) || []) f({ type: 'entry', text: 'said in ' + id });
    await wait(80);
    ok(s.heard.some((m) => m.id === 'anns-chat' && m.type === 'ui-history') && s.heard.some((m) => m.id === 'anns-chat' && m.type === 'ui-event') && !s.heard.some((m) => /owner|bob/.test(m.id || '')), 'chats: the socket plays her own chat and no other', s.heard);
    s.close();
  }

  // ─── F64: what a collaborator's open page is told ───
  {
    const a = await stream(ann), b = await stream(bob), o = await stream(owner);
    const allowed = ['kanban', 'media', 'mindmap', 'state'];
    const quiet = (s) => { const n = s.heard.filter((e) => e.name !== 'state').map((e) => e.name + ' ' + JSON.stringify(e.data)); s.heard.length = 0; return n; };
    const both = async (project) => {
      await call(owner, 'POST', '/api/notes', { project, action: 'create', title: 'T' });
      await call(owner, 'POST', '/api/kanban', { project, action: 'addTask', title: 'T' });
      const n = await call(owner, 'POST', '/api/mindmap', { action: 'addNode', text: 'T', project });
      if (n.d.ok) await call(owner, 'POST', '/api/mindmap', { action: 'scopeProject', id: n.d.node.id, project });
      await call(owner, 'POST', '/api/media/upload', { project, name: 'p.txt', data: Buffer.from('p').toString('base64') });
      await call(owner, 'POST', '/api/schedules', { action: 'add', schedule: { name: 'S', project, when: { type: 'daily', time: '03:00' }, action: { type: 'message', text: 'x' } } });
      await wait(120);
      return n.d.node && n.d.node.id;
    };
    const st = [a.last('state'), b.last('state')];
    ok(st[0] && st[1] && st[0].collab.name === 'Ann' && st[1].collab.name === 'Bob', 'events: two collaborators at once: each is sent their own state, not the other’s', st.map((x) => x && x.collab.name));
    ok(st[0] && st[1] && st[0].terminals.map((t) => t.id).join() === 'anns-chat' && st[1].terminals.map((t) => t.id).join() === 'bobs-chat' && st[0].projects.map((p) => p.alias).join() === 'mine', 'events: with only their own chats and projects in it');
    ok(o.names().includes('secret-requests') && !a.names().some((n) => !allowed.includes(n)), 'events: what the owner is sent on connecting (secret requests, approvals, usage) does not reach her', a.names());
    quiet(a); quiet(b); quiet(o);
    await both('secret');
    const seen = quiet(o), other = quiet(a);
    ok(['notes', 'kanban', 'mindmap', 'media', 'schedule'].every((n) => seen.some((e) => e.startsWith(n + ' '))), 'events: the owner hears of notes, board, map, media and schedules', seen);
    ok(!other.length, 'events: of a project she is not in, Ann hears nothing at all', other);
    await both('mine');
    const mine = quiet(a);
    ok(['kanban', 'mindmap', 'media'].every((n) => mine.some((e) => e.startsWith(n + ' '))) && mine.every((e) => allowed.includes(e.split(' ')[0])), 'events: of her own: the board, the map and the media, and not the owner’s notes or schedules', mine);
    const bobs = quiet(b);
    ok(['kanban', 'mindmap', 'media'].every((n) => bobs.some((e) => e.startsWith(n + ' '))), 'events: and Bob, in the same project, hears of them too', bobs);
    a.close(); b.close(); o.close();
  }

  // ─── F65: a browser belongs to its project ───
  {
    const at = (key, act) => '/api/browsers/' + encodeURIComponent(key) + '/' + act;
    // The server's own browser, as in the all-in-one app: its parent process opens it.
    const wasEnv = process.env.ELECTRON_RUN, wasSend = process.send;
    process.env.ELECTRON_RUN = '1';
    process.send = (m) => { if (!m.requestId) return true; asked.push(['server ' + m.type, m.key, m.url]); setTimeout(() => browsers.handleHostMessage({ type: 'browserResult', requestId: m.requestId, ok: true, data: 'cGljdHVyZQ==' }), 0); return true; };
    const theirs = await call(owner, 'POST', '/api/browsers/open', { alias: 'secret', name: 'one', url: 'https://example.com/secret', on: 'desktop' });
    const drawer = 'drawer:3';
    ok(theirs.d.ok, 'browsers: the owner opens one for project secret', theirs);
    const n = asked.length;
    const open = await call(ann, 'POST', '/api/browsers/open', { alias: 'secret', name: 'two', url: 'https://example.com/' });
    ok(open.status === 403, 'browsers: Ann cannot open one for it', open);
    ok((await call(ann, 'POST', '/api/browsers/open', { name: 'two', url: 'https://example.com/' })).status === 403, 'browsers: nor one for no project');
    const out = [];
    for (const key of [theirs.d.key, theirs.d.key.toUpperCase(), drawer]) out.push((await call(ann, 'GET', at(key, 'screenshot'))).status, (await call(ann, 'POST', at(key, 'navigate'), { url: 'https://example.com/' })).status, (await call(ann, 'POST', at(key, 'close'))).status);
    ok(out.every((x) => x === 404) && asked.length === n, 'browsers: nor look into, steer or close it by its key, nor a tab of the owner’s own drawer', { out, asked: asked.slice(n) });
    // One the owner opened for her project on his own PC: from there a page reaches his network.
    const onPc = await call(owner, 'POST', '/api/browsers/open', { alias: 'mine', name: 'his', url: 'https://example.com/his', on: 'desktop' });
    const pc = [(await call(ann, 'GET', at(onPc.d.key, 'screenshot'))).status, (await call(ann, 'POST', at(onPc.d.key, 'navigate'), { url: 'http://192.168.1.1/' })).status, (await call(ann, 'POST', at(onPc.d.key, 'close'))).status];
    ok(onPc.d.on === 'desktop' && pc.every((x) => x === 404), 'browsers: nor one of her own project that runs on the owner’s PC', { onPc, pc });
    const mine = await call(ann, 'POST', '/api/browsers/open', { alias: 'mine', name: 'hers', url: 'https://example.com/mine', on: 'desktop' });
    ok(mine.d.on === 'server' && asked.some((x) => x[0] === 'server browserOpen' && x[1] === 'mine:hers') && !asked.some((x) => x[0] === 'browserOpen' && x[1] === 'mine:hers'), 'browsers: hers opens on the server, even when she asks for the PC', { mine, asked });
    // One the owner opened for her project on the server: he may be signed in there (F88).
    const his = await call(owner, 'POST', '/api/browsers/open', { alias: 'mine', name: 'signed-in', url: 'https://example.com/account', on: 'server' });
    const n2 = asked.length, no = [(await call(ann, 'GET', at(his.d.key, 'screenshot'))).status, (await call(ann, 'POST', at(his.d.key, 'navigate'), { url: 'https://example.com/' })).status, (await call(ann, 'POST', at(his.d.key, 'close'))).status];
    ok(his.d.ok && no.every((x) => x === 404) && asked.length === n2, 'browsers: nor his in her project on the server (F88)', { his, no });
    const same = await call(ann, 'POST', '/api/browsers/open', { alias: 'mine', name: 'signed-in', url: 'https://example.com/' });
    ok(same.d.ok && same.d.key === 'mine:signed-in-2', 'browsers: a name he has is not told to her: hers gets the next one', same);
    await call(ann, 'POST', at(same.d.key, 'close'));
    // Both open the name nobody gave, at the same moment: each has their own page (F88).
    const at1 = asked.length, both = await Promise.all([call(ann, 'POST', '/api/browsers/open', { alias: 'mine', url: 'https://example.com/ann' }), call(owner, 'POST', '/api/browsers/open', { alias: 'mine', url: 'https://example.com/owner', on: 'server' })]);
    const pages = asked.slice(at1).filter((x) => x[0] === 'server browserOpen').map((x) => x[1] + ' ' + x[2].split('/').pop()), keys = both.map((x) => x.d.ok ? x.d.key : '');
    const hersNow = (await call(ann, 'GET', '/api/browsers')).d.browsers, page = (k) => pages.filter((x) => x.startsWith(k + ' '));
    ok(both[0].d.ok && page(keys[0]).join() === keys[0] + ' ann' && (!both[1].d.ok || keys[1] !== keys[0] && page(keys[1]).join() === keys[1] + ' owner') && hersNow.every((b) => !/owner$/.test(b.url)), 'browsers: two opened at once under one name are two, each their own (F88)', { both, pages });
    for (const k of keys) if (k) await call(owner, 'POST', at(k, 'close'));
    // Closed while it opens: the page goes once it is there.
    const at2 = asked.length, opening = call(owner, 'POST', '/api/browsers/open', { alias: 'mine', name: 'quick', url: 'https://example.com/', on: 'server' });
    const quick = browsers.openBrowser({ alias: 'mine', name: 'quick2', url: 'https://example.com/', on: 'server' }), shut = browsers.closeBrowser('mine:quick2');
    await quick; await shut; await opening; await call(owner, 'POST', at('mine:quick', 'close'));
    const order = asked.slice(at2).filter((x) => x[1] === 'mine:quick2').map((x) => x[0]);
    ok(order.join() === 'server browserOpen,server browserClose' && !browsers.listBrowsers('mine').some((b) => b.name === 'quick2'), 'browsers: one closed while it opens is closed once it has', order);
    const bobs = await call(bob, 'POST', '/api/browsers/open', { alias: 'mine', name: 'bobs', url: 'https://example.com/' });
    ok(bobs.d.ok && (await call(ann, 'GET', at(bobs.d.key, 'screenshot'))).status === 404, 'browsers: nor another collaborator’s', bobs);
    const list = await call(ann, 'GET', '/api/browsers');
    ok(mine.d.ok && (await call(ann, 'GET', at(mine.d.key, 'screenshot'))).d.data && (await call(ann, 'POST', at(mine.d.key, 'navigate'), { url: 'http://127.0.0.1:5000/' })).d.ok, 'browsers: her project’s she opens, looks at and steers', mine);
    ok(list.d.browsers.map((b) => b.key).join() === 'mine:hers' && !list.d.places.desktop && !JSON.stringify(list.d.places).includes('PC') && (await call(owner, 'GET', '/api/browsers')).d.browsers.length === 5, 'browsers: her list has hers alone, and not the owner’s PCs; his has all five', list);
    const files = [];
    for (const u of ['file:///etc/passwd', 'FILE:///C:/', 'view-source:file:///etc/passwd', 'chrome://version', 'javascript:1', 'http://169.254.169.254/latest/', 'http://0xa9fea9fe/', 'http://metadata.google.internal/']) files.push((await call(ann, 'POST', at(mine.d.key, 'navigate'), { url: u })).status, (await call(ann, 'POST', '/api/browsers/open', { alias: 'mine', name: 'f', url: u })).status);
    ok(files.every((x) => x === 403), 'browsers: it goes to web addresses, not to the server’s files', files);

    // The same browsers, asked for by her Claude's tools.
    const tool = (name, args) => fetch(base + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': collaborators.apiKeyOf(A.id) }, body: JSON.stringify({ tool: name, args }) }).then((x) => x.json());
    for (const key of [theirs.d.key, onPc.d.key, his.d.key, bobs.d.key, drawer, '', undefined]) for (const t of ['browser_screenshot', 'browser_eval', 'browser_cookies', 'browser_close', 'browser_read_page']) await tool(t, { alias: 'mine', key, code: '1' });
    await tool('browser_navigate', { alias: 'mine', key: mine.d.key, url: 'file:///etc/passwd' });
    await tool('browser_open', { alias: 'mine', url: 'file:///etc/passwd' });
    ok(!tools.length, 'browsers: her Claude’s tools stop at the same place', tools);
    await tool('browser_screenshot', { alias: 'mine', key: mine.d.key });
    await tool('browser_open', { alias: 'mine', url: 'https://example.com/', on: 'desktop' });
    ok(tools.length === 2 && tools[1][3] === 'server' && tools[1][4] === A.key, 'browsers: and work on her own, on the server, opened as hers', tools);
    const herList = await tool('browser_list', { alias: 'mine' });
    ok(herList.ok && herList.browsers.map((b) => b.key).join() === 'mine:hers' && !/his|signed-in|bobs|PC|drawer/.test(JSON.stringify(herList)), 'browsers: her Claude’s list has hers alone, and not the owner’s PC or what he has open there', herList);
    await call(ann, 'POST', at(mine.d.key, 'close'));
    await call(owner, 'POST', at(theirs.d.key, 'close'));
    await call(owner, 'POST', at(onPc.d.key, 'close'));
    await call(owner, 'POST', at(his.d.key, 'close'));
    if (wasEnv === undefined) delete process.env.ELECTRON_RUN; else process.env.ELECTRON_RUN = wasEnv;
    if (wasSend) process.send = wasSend; else delete process.send;
  }

  // ─── F66: a notification goes to whose it is ───
  {
    const { isEnabled } = await mod('src/notify-channels.js');
    const sub = (t, name) => call(t, 'POST', '/api/push/subscribe', { subscription: subscription(name), label: 'a browser' });
    const testPush = () => call(owner, 'POST', '/api/push/test', {});
    const a = await sub(ann, 'anns'), b = await sub(bob, 'bobs');
    ok(a.d.ok && a.d.count === 1 && b.d.count === 1, 'push: Ann and Bob each subscribe a browser, and count only their own', { a, b });
    ok(!isEnabled('webpush'), 'push: which does not turn on the owner’s channel');
    await testPush();
    ok(!(await sentTo()), 'push: what is meant for the owner reaches neither', pushed);
    await sub(owner, 'owners'); await sub(owner, 'anns');
    ok(isEnabled('webpush'), 'push: the owner subscribing turns it on, as before');
    await testPush();
    ok((await sentTo()) === 'anns,owners', 'push: he gets his in each of his browsers, one he shares with Ann too');
    const bad = [];
    for (const endpoint of ['http://127.0.0.1:8888/x', 'https://localhost/x', 'https://127.0.0.1/x', 'https://127.0.0.1#.com', 'https://push.example:8888/x', 'nonsense']) bad.push((await call(ann, 'POST', '/api/push/subscribe', { subscription: { ...subscription('x'), endpoint } })).status);
    ok(bad.every((x) => x === 400), 'push: a collaborator cannot have the server post to an address of its own', bad);
    const rq = await call(ann, 'POST', '/api/collab/request', { project: 'mine', message: 'May I?' });
    ok((await sentTo()) === 'anns,owners', 'push: her request reaches the owner’s browsers, once each', rq);
    await call(owner, 'POST', '/api/approvals', { id: rq.d.request && rq.d.request.id, approve: true });
    ok((await sentTo()) === 'anns', 'push: the answer to Ann’s request goes to Ann alone', rq);
    // Stored before the server kept whose they are: the owner's, and his go on.
    ok(JSON.parse(readFileSync(join(data, 'web-push.json'), 'utf8')).subscriptions.filter((x) => !x.who).length === 2, 'push: his are stored as they always were, so one from before is his');
  }

  // ─── F67: a chat she starts is an ordinary one, in her own folder ───
  {
    reached.length = 0;
    const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const wanted = { project: 'mine', title: 'My chat', model: 'opus', effort: 'low', sessionMode: 'resume', resumeId: id };
    const more = {
      factory: { runId: 'run_x', role: 'employee', employeeId: 'e' }, background: true, cwd: projects.secret.path, skipPermissions: true, permissionMode: 'bypassPermissions',
      userLayers: false, systemPromptExtra: 'x', persistSession: false, addDirs: [projects.secret.path], extraEnv: { A: '1' }, allowedTools: ['Bash'], disallowedTools: ['Read'], mcpConfigFile: 'x',
      id: 'owners-chat', order: 0, titleBy: 'person', longTitle: 'x', titleWanted: true, autocompact: 1, launchAutocompact: 1, collaborator: { key: 'pc:bob' }, somethingNew: true,
    };
    const made = await call(ann, 'POST', '/api/ui-sessions/create', { ...wanted, ...more });
    const o = (reached.find((x) => x[0] === 'create') || [])[2] || {};
    ok(made.d.ok && Object.keys(wanted).every((k) => o[k] === wanted[k]), 'create: the title, model, effort and conversation she chose are used', { made, o });
    ok(Object.keys(o).sort().join() === [...Object.keys(wanted), 'cwd', 'skipPermissions', 'collaborator'].sort().join() && o.skipPermissions === false && o.collaborator.key === A.key && o.cwd !== projects.secret.path, 'create: and nothing else of what she sent: not a factory’s employee, not in the background, not another folder', Object.keys(o));
    reached.length = 0;
    await call(ann, 'POST', '/api/ui-sessions/create', { project: 'mine', sessionMode: 'resume', resumeId: '--dangerously-skip-permissions', model: '--add-dir', effort: { a: 1 } });
    const f = (reached.find((x) => x[0] === 'create') || [])[2] || {};
    ok(!f.resumeId && !f.model && !f.effort, 'create: no word of hers becomes a flag of Claude Code', f);
    ok((await call(ann, 'POST', '/api/ui-sessions/create', { project: 'mine', where: 'worker:pc' })).status === 403 && (await call(ann, 'POST', '/api/ui-sessions/create', { project: 'secret' })).status === 403, 'create: not on the owner’s PC, not in another project');
    reached.length = 0;
    await call(owner, 'POST', '/api/ui-sessions/create', { project: 'mine', permissionMode: 'plan', background: true });
    const w = (reached.find((x) => x[0] === 'create') || [])[2] || {};
    ok(w.permissionMode === 'plan' && w.background === true, 'create: the owner’s own options pass as before', w);
  }

  // ─── What waits for the owner's yes waits for his ───
  {
    const own = chats.find((c) => c.id === 'anns-chat');
    own.pending = [{ requestId: 'leave', kind: 'permission', toolName: 'SandboxNetworkAccess', escalated: true }, { requestId: 'which', kind: 'question' }];
    const answer = (t, requestId, behavior) => call(t, 'POST', '/api/ui-sessions/anns-chat/respond', { requestId, behavior });
    reached.length = 0;
    const r1 = await answer(ann, 'leave', 'allow'), r2 = await answer(ann, 'leave', undefined);
    ok(r1.status === 403 && r2.status === 403 && !reached.length, 'approvals: Ann cannot allow what her own Claude asked the owner for', { r1, r2, reached });
    const r3 = await answer(ann, 'which', 'allow'), r4 = await answer(ann, 'leave', 'deny');
    ok(r3.d.ok && r4.d.ok && reached.length === 2, 'approvals: she answers its questions, and can take a request back');
    ok((await answer(owner, 'leave', 'allow')).d.ok, 'approvals: the owner allows it, in the chat too');
    own.pending = [];

    const { registerService, updateRegistered, getRegistered } = await mod('src/service-registry.js');
    const { deleteService } = await mod('src/services.js');
    const reg = registerService({ alias: 'mine', name: 'site', command: 'true', cwd: sb.root, tunnelPort: 5173, tunnelEnabled: true, createdBy: A.key });
    const tunnel = (body) => call(ann, 'POST', '/api/services/mine:site/tunnel', body);
    updateRegistered('mine:site', { tunnelPort: 5173, tunnelEnabled: true });   // as he approved it
    const other = await tunnel({ port: 5432 });
    ok(reg.ok && other.status === 202 && other.d.pendingApproval && getRegistered('mine:site').tunnelPort === 5173, 'approvals: a public address he approved for one port is not moved to another without him', other);
    ok((await tunnel({ enabled: true, port: 5173 })).d.pendingApproval, 'approvals: nor is one switched on without him');
    const off = await tunnel({ enabled: false });
    ok(off.d.ok && getRegistered('mine:site').tunnelEnabled === false && (await tunnel({ port: 5174 })).d.ok && getRegistered('mine:site').tunnelPort === 5174, 'approvals: she can switch it off, and set the port of one that is off', off);
    deleteService('mine:site');
  }

  // ─── A new address of the same name, in one step (replace: true, the capability forward-replace) ───
  {
    const { registerService } = await mod('src/service-registry.js');
    const { deleteService } = await mod('src/services.js');
    registerService({ alias: 'mine', name: 'site', command: 'true', cwd: sb.root, tunnelPort: 5173, createdBy: A.key });
    registerService({ alias: 'mine', name: 'bobs', command: 'true', cwd: sb.root, tunnelPort: 5180, createdBy: B.key });
    const domain = config.tlsDomain;
    config.tlsDomain = 'example.test';
    const post = (t, body) => call(t, 'POST', '/api/forwards', body);
    const all = async () => (await call(owner, 'GET', '/api/forwards')).d.forwards;
    const at = async (host) => { const f = (await all()).find((x) => x.host === host); return f ? [f.port, f.mode, f.public, f.project, f.description, !!f.watch].join() : 'gone'; };
    const watch = (host) => call(owner, 'PATCH', '/api/forwards/' + host, { watch: true });
    const answer = (id, approve) => call(owner, 'POST', '/api/approvals', { id, approve });
    const caps = (await call(ann, 'GET', '/api/handshake')).d.server.capabilities;
    ok(caps.includes('forward-replace'), 'replace: the server says it can', caps);

    // The owner's: at once, with its watch, project and description; refused, it is as it was.
    await post(owner, { name: 'docs', port: 5200, mode: 'path', project: 'secret', description: 'The docs' });
    await watch('docs');
    const taken = await post(owner, { name: 'docs', port: 5200, mode: 'subdomain' });
    ok(taken.status === 400 && /already in use/.test(taken.d.error) && await at('docs') === '5200,path,false,secret,The docs,true', 'replace: without it a name in use is refused, as before', taken);
    const swap = await post(owner, { name: 'docs', port: 5201, mode: 'subdomain', public: true, replace: true });
    ok(swap.status === 200 && /^https?:\/\/docs\.example\.test$/.test(swap.d.forward.url) && await at('docs') === '5201,subdomain,true,secret,The docs,true' && (await all()).filter((f) => f.host === 'docs').length === 1, 'replace: the owner’s new address takes the old one’s place in one step, with its watch, project and description', { swap, now: await at('docs') });
    const bad = await post(owner, { name: 'docs', port: 0, mode: 'path', replace: true });
    ok(bad.status === 400 && await at('docs') === '5201,subdomain,true,secret,The docs,true', 'replace: refused, the old one is as it was', bad);
    await post(owner, { name: 'docs', port: 5201, mode: 'path', project: 'mine', description: 'Mine', replace: true });
    ok(await at('docs') === '5201,path,false,mine,Mine,true', 'replace: a project and a description it names are taken', await at('docs'));
    const fresh = await post(owner, { name: 'fresh', port: 5202, mode: 'path', replace: true });
    ok(fresh.d.ok && await at('fresh') === '5202,path,false,,,false', 'replace: with no forward of that name it adds one', fresh);

    // Hers: private at once, public once the owner says yes; until then, and after a no, the old one stands.
    const web = { name: 'web', port: 5173, project: 'mine' };
    await post(ann, { ...web, mode: 'path', description: 'Hers' });
    await watch('web');
    const priv = await post(ann, { ...web, mode: 'subdomain', replace: true });
    ok(priv.status === 200 && await at('web') === '5173,subdomain,false,mine,Hers,true', 'replace: her own private address is changed at once', { priv, now: await at('web') });
    const ask = { ...web, mode: 'path', public: true, replace: true }, stood = await at('web');
    const no = await post(ann, ask);
    ok(no.status === 202 && no.d.pendingApproval && await at('web') === stood, 'replace: her public one waits for the owner, and the old one stands', no);
    const said = (await call(owner, 'GET', '/api/approvals')).d;
    ok(/It takes the place of https?:\/\/web\.example\.test, which stays until you approve\./.test(JSON.stringify(said)), 'replace: the owner reads what it takes the place of', said);
    const declined = await answer(no.d.requestId, false);
    ok(declined.d.ok && await at('web') === stood, 'replace: declined, nothing changed', declined);
    const yes = await post(ann, ask), approved = await answer(yes.d.requestId, true);
    ok(approved.status === 200 && approved.d.forward.ok && await at('web') === '5173,path,true,mine,Hers,true', 'replace: approved, the change is made', { approved, now: await at('web') });

    // Never somebody else's of that name: refused before the owner is asked, and again when he answers.
    await post(owner, { name: 'keys', port: 5300, mode: 'path', project: 'secret' });
    await post(owner, { name: 'same-port', port: 5173, mode: 'path', project: 'secret' });
    await post(bob, { name: 'bobs', port: 5180, mode: 'path', project: 'mine' });
    const others = ['keys', 'same-port', 'bobs', 'fresh'], was = await Promise.all(others.map(at)), waiting = () => call(owner, 'GET', '/api/approvals').then((r) => (r.d.pending || r.d.requests || []).filter((x) => x.status === 'pending').length);
    const before = await waiting(), out = [];
    for (const name of others) for (const pub of [false, true]) { const r = await post(ann, { ...web, name, mode: 'path', public: pub, replace: true }); out.push([r.status, /already in use/.test(r.d.error)].join()); }
    ok(out.every((x) => x === '400,true') && (await waiting()) === before && JSON.stringify(await Promise.all(others.map(at))) === JSON.stringify(was), 'replace: a name of the owner’s, of Bob’s or of another project is in use for her, and the owner is not asked', out);
    const port = await post(ann, { ...web, port: 5180, name: 'bobs', mode: 'path', replace: true });
    ok(port.status === 403 && await at('bobs') === was[2], 'replace: nor on the port of a service that is not hers', port);
    const late = await post(ann, { ...web, name: 'later', mode: 'path', public: true, replace: true });
    await post(owner, { name: 'later', port: 5400, mode: 'path', project: 'secret' });
    const lost = await answer(late.d.requestId, true);
    ok(late.status === 202 && lost.status === 409 && /already in use/.test(lost.d.forward.error) && await at('later') === '5400,path,false,secret,,false', 'replace: a name somebody else took while the owner was asked stays theirs', lost);
    const del = await call(ann, 'DELETE', '/api/forwards/same-port');
    ok(del.status === 403 && await at('same-port') === was[1] && (await call(ann, 'DELETE', '/api/forwards/web')).d.ok, 'replace: another project’s forward on her service’s port is not hers to remove, her own is', del);
    for (const f of await all()) await call(owner, 'DELETE', '/api/forwards/' + f.host);
    config.tlsDomain = domain;
    deleteService('mine:site'); deleteService('mine:bobs');
  }

  // ─── An idea belongs to its project, on the page and for her Claude ───
  {
    const map = (t, body) => call(t, 'POST', '/api/mindmap', body);
    const idea = async (text, project) => { const n = (await map(owner, { action: 'addNode', text })).d.node.id; if (project) await map(owner, { action: 'scopeProject', id: n, project }); return n; };
    const secret = await idea('a secret plan', 'secret'), general = await idea('the owner’s own', '');
    const all = async (t) => (await call(t, 'GET', '/api/mindmap')).d.mindmap.nodes;
    const mine = await map(ann, { action: 'addNode', text: 'from Ann' });
    const herId = mine.d.node ? mine.d.node.id : 'none';
    ok(mine.d.ok && (await all(ann)).some((n) => n.id === herId), 'map: the idea she adds, naming no project as the clients do, is in her project’s map', mine);
    const before = JSON.stringify((await all(owner)).filter((n) => n.id !== herId));
    const out = [];
    for (const id of [secret, general]) for (const b of [{ action: 'addNode', text: 'x', parentId: id }, { action: 'addNode', text: 'x', parentId: id, project: 'mine' }, { action: 'moveNode', id: herId, parentId: id }, { action: 'moveNode', id: herId, parentId: id, project: 'mine' }, { action: 'updateNode', id, text: 'x', project: 'mine' }, { action: 'deleteNode', id, project: 'mine' }]) out.push((await map(ann, b)).status);
    ok(out.every((x) => x === 403), 'map: she adds and moves nothing under another project’s idea or the owner’s, and changes neither', out);
    const tool = (name, args) => fetch(base + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': collaborators.apiKeyOf(A.id) }, body: JSON.stringify({ tool: name, args: { alias: 'mine', ...args } }) }).then((x) => x.json());
    const said = [];
    for (const id of [secret, general]) for (const [t, a] of [['mindmap_update_node', { id, text: 'x' }], ['mindmap_delete_node', { id }], ['mindmap_add_note', { id, text: 'x' }], ['mindmap_link_node', { id, taskId: 't' }], ['mindmap_unlink_node', { id }], ['mindmap_add_node', { parentId: id, text: 'x' }], ['mindmap_move_node', { id: herId, parentId: id }], ['mindmap_get_subtree', { id }]]) said.push((await tool(t, a)).ok);
    ok(said.every((x) => x === false) && JSON.stringify((await all(owner)).filter((n) => n.id !== herId)) === before, 'map: nor does her Claude, and the owner’s ideas are as they were', said);
    const under = await map(ann, { action: 'addNode', text: 'under it', parentId: herId });
    const underId = under.d.node ? under.d.node.id : 'none';
    const up = await map(ann, { action: 'moveNode', id: underId });
    ok(up.d.ok && (await tool('mindmap_update_node', { id: underId, text: 'renamed' })).ok && (await all(ann)).some((n) => n.id === underId && n.text === 'renamed'), 'map: her own she moves to the top, where it is still hers, and her Claude renames it', { under, up });
  }

  // ─── The checker her Claude runs beside its sandbox ───
  {
    const wt = collaborators.get(A.id).worktreePath;
    writeFileSync(join(wt, 'bad.json'), 'words of her own');
    const outside = join(sb.root, 'keys.json');
    writeFileSync(outside, 'KEY=made-up');
    const child = spawn(process.execPath, [join(ROOT, 'src/mcp-stdio.js')], { cwd: wt, env: { ...process.env, CRUNDI_TOOL_SCOPE: 'collaborator', CRUNDI_API_URL: base }, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    let text = '';
    const answered = new Promise((f) => { child.stdout.on('data', (c) => { text += c; if (/"id":2/.test(text)) f(); }); child.on('close', f); setTimeout(f, 15000).unref(); });
    const line = (m) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
    line({ id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
    line({ method: 'notifications/initialized' });
    line({ id: 2, method: 'tools/call', params: { name: 'syntax_check', arguments: { files: [outside, join(wt, 'bad.json')] } } });
    await answered;
    child.kill();
    ok(/not valid JSON|Unexpected token/.test(text) && !/KEY/.test(text), 'tools: the syntax check reads her own files and says nothing of another’s', text.slice(-400));
  }

  // ─── F76: the small ones: the counts, a card's run, a file put in the chat, a request taken back ───
  {
    const { registerService } = await mod('src/service-registry.js');
    const { deleteService } = await mod('src/services.js');
    registerService({ alias: 'mine', name: 'one', command: 'true', cwd: sb.root });
    registerService({ alias: 'secret', name: 'two', command: 'true', cwd: sb.root });
    Object.assign(config, { botToken: '1234:made-up' });
    const his = (await call(owner, 'GET', '/api/status')).d, hers = (await call(ann, 'GET', '/api/status')).d;
    ok(his.projectCount === 2 && his.totalServices === 2 && hers.projectCount === 1 && hers.totalServices === 1, 'status: she is told of her own project and its services only, the owner of all', { his, hers });
    ok(his.botConfigured === true && hers.botConfigured === false && !hers.botUsername && !hers.botConnected && Object.keys(his).sort().join() === Object.keys(hers).sort().join(), 'status: and nothing of his Telegram bot, in the same fields as before', { his, hers });
    Object.assign(config, { botToken: '' });
    deleteService('mine:one'); deleteService('secret:two');

    const of = async (t) => ((await call(t, 'GET', '/api/kanban?project=mine')).d.board.tasks || []).find((x) => x.id === cardId);
    const c1 = await of(owner), c2 = await of(ann);
    ok(!!(c1 && c1.run) && !!c2 && !('run' in c2) && c2.title === c1.title, 'board: the factory run a card started is on the owner’s card and not on hers', { owner: c1 && c1.run, ann: c2 });

    // A column with a trigger starts one of the owner's runs, which works as him: only for a card he moves.
    const t = await call(owner, 'POST', '/api/factory-triggers', { action: 'save', trigger: { name: 'To do', kind: 'kanban', project: 'mine', factoryId: 'gone', kanban: { status: 'todo' }, cr: { title: '{{card.title}}' } } });
    const fired = async () => { await wait(60); return (await call(owner, 'GET', '/api/factory-triggers?project=mine')).d.triggers[0].history.length; };
    const board = (who, body) => call(who, 'POST', '/api/kanban', { project: 'mine', ...body });
    const hersToDo = await board(ann, { action: 'addTask', title: 'Run me', status: 'todo' });
    const later = await board(ann, { action: 'addTask', title: 'And me', status: 'backlog' });
    await board(ann, { action: 'moveTask', taskId: later.d.task.id, status: 'todo' });
    await board(ann, { action: 'updateTask', taskId: later.d.task.id, status: 'backlog' });
    const byClaude = await fetch(base + '/api/mcp/call', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': collaborators.apiKeyOf(A.id) }, body: JSON.stringify({ tool: 'kanban_move_task', args: { alias: 'mine', taskId: later.d.task.id, status: 'todo' } }) }).then((x) => x.json());
    const n0 = await fired();
    await board(owner, { action: 'addTask', title: 'His', status: 'todo' });
    const n1 = await fired();
    ok(t.d.ok && hersToDo.d.ok && later.d.ok && byClaude.ok && n0 === 0 && n1 === 1, 'board: a card she or her Claude moves is moved, and starts no factory run; the owner’s does', { t, byClaude, n0, n1 });
    await call(owner, 'POST', '/api/factory-triggers', { action: 'delete', id: t.d.trigger && t.d.trigger.id });

    const up = await call(ann, 'POST', '/api/attachments/upload', { project: 'mine', name: 'note.txt', data: Buffer.from('hello').toString('base64') });
    const inHers = up.d.ok && readdirSync(join(collaborators.get(A.id).worktreePath, 'crundi_attachments')).includes(up.d.name);
    ok(inHers && !existsSync(join(projects.mine.path, 'crundi_attachments')), 'attachments: a file she puts in a chat goes into her own folder', up);
    const away = await call(ann, 'POST', '/api/attachments/upload', { project: 'secret', name: 'note.txt', data: 'aGk=' });
    ok(!away.d.ok && !existsSync(join(projects.secret.path, 'crundi_attachments')), 'attachments: and none into another project', away);

    const asks = async (t) => ((await call(t, 'POST', '/api/collab/request', { project: 'mine', message: 'may I?' })).d.request || {}).id;
    const waits = async (t) => ((await call(t, 'GET', '/api/collab/me')).d.requests || []).map((x) => x.id);
    const a1 = await asks(ann), b1 = await asks(bob), both = [await waits(ann), await waits(bob)];
    const c = await call(ann, 'POST', '/api/collab/cancel', { id: b1 }), d = await call(ann, 'POST', '/api/collab/cancel', { id: a1 });
    const left = [await waits(ann), await waits(bob)];
    ok(!!a1 && !!b1 && both[0].includes(a1) && c.status === 404 && d.d.ok && !left[0].includes(a1) && left[1].includes(b1), 'requests: she takes her own back, not Bob’s', { a1, b1, both, c, d, left });
  }

  // ─── A sign-in that is ended takes what it has open with it ───
  {
    const phone = (await call(owner, 'POST', '/api/auth/setup', { method: 'password', password: 'the-owners-fourth' })).d.token;
    const s = await stream(phone), w = await socket(phone), here = await stream(owner), hs = await socket(owner), a = await stream(ann);
    const id = (await call(phone, 'GET', '/api/auth/sessions')).d.sessions.find((x) => x.current).id;
    const r0 = await call(owner, 'POST', '/api/auth/sessions/revoke', { id });
    await wait(200);
    ok(r0.d.ok && s.ended && w.closed() && !here.ended && !hs.closed() && !a.ended, 'sign-ins: ending a phone’s closes its open stream and socket at once, and nobody else’s', { r0, stream: s.ended, socket: w.closed() });
    for (const x of [s, w, here, hs, a]) x.close();
  }

  // ─── F54: whose sign-ins a person sees and ends ───
  {
    const list = async (t) => (await call(t, 'GET', '/api/auth/sessions')).d.sessions || [];
    const all = await list(owner), hers = await list(ann);
    const his = all.find((x) => x.current).id;
    ok(all.length >= 3 && hers.length === 1 && hers[0].current, 'sign-ins: Ann sees her own, the owner sees everyone’s', { all: all.length, hers });
    const r1 = await call(ann, 'POST', '/api/auth/sessions/revoke', { id: his }), r2 = await call(ann, 'POST', '/api/auth/sessions/revoke', { id: 'made-up' });
    ok(r1.status === 404 && JSON.stringify(r1) === JSON.stringify(r2), 'sign-ins: she cannot end the owner’s: the same answer as for one that does not exist', { r1, r2 });
    const r3 = await call(ann, 'POST', '/api/auth/sessions/revoke', { others: true });
    ok(r3.d.revoked === 0 && (await call(owner, 'GET', '/api/projects')).status === 200 && (await call(bob, 'GET', '/api/projects')).status === 200, 'sign-ins: “everywhere else” is her other sign-ins, and nobody else is signed out', r3);
  }

  // ─── What ends with their access (Bob's ends here) ───
  {
    const b = await stream(bob), a = await stream(ann);
    const r1 = await call(owner, 'POST', '/api/collaborators', { action: 'revoke', id: B.id });
    await wait(150);
    b.heard.length = 0;
    await call(owner, 'POST', '/api/kanban', { project: 'mine', action: 'addTask', title: 'after Bob' });
    await wait(150);
    ok(r1.d.ok && b.ended && !b.heard.length && !a.ended && a.heard.some((e) => e.name === 'kanban'), 'ended: Bob’s open page is told nothing more and its stream is closed; Ann’s goes on', { ended: b.ended, heard: b.names() });
    ok(!readFileSync(join(data, 'web-push.json'), 'utf8').includes('/bobs') && readFileSync(join(data, 'web-push.json'), 'utf8').includes('/anns'), 'ended: his browser’s subscription is gone, hers is not');
    ok((await call(bob, 'GET', '/api/projects')).status === 401 && (await call(ann, 'GET', '/api/projects')).status === 200, 'ended: and his sign-in opens nothing');
    ok(!(await call(owner, 'GET', '/api/browsers')).d.browsers.some((b) => b.name === 'bobs'), 'ended: the browser he had open on the server is closed');
    // Somebody is invited under the same name again: what he was signed in with before does not come back with it.
    const again = await collaborators.createMany({ name: 'Bob', projects: ['mine'], days: 1 });
    const old = await call('', 'POST', '/api/auth/refresh', { refreshToken: B.refreshToken });
    ok(again.ok && !!B.refreshToken && old.status === 401, 'ended: nor after a new invitation under his name', { again: again.ok, had: !!B.refreshToken, old });
    a.close(); b.close();
  }

  // ─── A socket that asks for nothing ends with the access that ran out (F89) ───
  {
    const cy = await collaborators.createMany({ name: 'Cy', projects: ['mine'], hours: 24 });
    const now = Date.now, to = cy.collaborators[0].expiresAt - now() - 1200;
    Date.now = () => now() + to;
    try {
      const r = await call('', 'POST', '/api/auth/collab', { name: 'Cy', passcode: cy.passcode });
      const s = await socket(r.d.token);
      await wait(300);
      const open = !s.closed();
      await wait(1500);
      ok(open && s.closed(), 'ended: a socket closes the moment the access runs out (F89)', { open, r });
    } finally { Date.now = now; }
  }
} catch (e) {
  failed++;
  console.log('FAIL the script stopped: ' + (e && e.stack || e));
}

try { await app.stop?.(); } catch { /* going */ }
await wait(50);
sb.done();
console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
