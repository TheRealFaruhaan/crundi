// The front of the pictures' server (shots-server.mjs starts it): a proxy
// before the stub server that puts both clients, the web page and the native
// one, in the same scene. A scene changes only what the server answers, so
// nothing in either client is special for a picture.
//
//   POST <front>/__shots {"scene":"stale"}      the scene from now on; open clients hear it at once
//   GET  <front>/__shots                        { scene, scenes, session } (session: what the seed made)
//
//   node test/tools/shots-front.mjs <front port> <server port> <session.json>
import http from 'node:http';
import net from 'node:net';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const iso = (t) => new Date(t).toISOString();

/** The account's usage as /api/usage gives it: ahead of pace in both windows, the resets counted from `at`. */
export function usageAhead(at) {
  return {
    ok: true, subscriptionType: 'max', rateLimitTier: 'default_claude_max_20x',
    fiveHour: { utilization: 86, resetsAt: iso(at + HOUR + 23 * MIN) },
    week: { utilization: 81, resetsAt: iso(at + 2 * DAY + 4 * HOUR) },
    weekOpus: { utilization: 44, resetsAt: iso(at + 2 * DAY + 4 * HOUR) },
    weekSonnet: { utilization: 12, resetsAt: iso(at + 2 * DAY + 4 * HOUR) },
    extraUsage: null, fetchedAt: iso(at),
  };
}
const usageStale = (at) => ({ ...usageAhead(at), stale: true, error: 'Usage API returned 429', fetchedAt: iso(at - 42 * MIN) });
const NO_USAGE = { ok: false, error: 'Not signed in to Claude (no OAuth token found)' };

const USAGE = ['/api/usage', '/api/usage/latest'];
const usage = (fn) => Object.fromEntries(USAGE.map((p) => [p, (_, at) => fn(at)]));
const NONE_WAITING = { '/api/approvals': (d) => ({ ...d, items: [], count: 0 }) };
const NO_TOUR = { '/api/whatsnew': (d) => ({ ...d, steps: [] }) };
// No chips but in the scene about them: they take the project's name its room.
const noChips = (d) => ({ ...d, ...(d.widgets ? { widgets: d.widgets.filter((w) => w.slot !== 'chip') } : {}), ...(d.panels ? { panels: d.panels.filter((w) => w.slot !== 'chip') } : {}) });
const NO_CHIPS = { '/api/widgets': noChips, '/api/panels': noChips };
// One machine in every picture: not the figures, the addresses and the containers of the one it is taken on.
const GB = 1024 ** 3, wave = (from, by, n) => Array.from({ length: 90 }, (_, i) => Math.round(10 * (from + by * Math.sin(i / n) + (by / 3) * Math.sin(i * 1.7))) / 10);
const MACHINE = (at) => ({
  at, cpu: { overall: 34, cores: [41, 28, 36, 31] }, mem: { total: 16 * GB, available: 9.5 * GB, used: 6.5 * GB, cached: 4 * GB, swapTotal: 8 * GB, swapUsed: GB },
  disk: { path: '/', total: 200 * GB, free: 78 * GB, used: 122 * GB }, net: { rxPerSec: 84000, txPerSec: 212000 }, load: { one: 1.42, five: 1.18, fifteen: 0.96 },
  interfaces: [{ name: 'eth0', addresses: [{ address: '192.0.2.10', family: 'IPv4' }, { address: '2001:db8::10', family: 'IPv6' }] }],
  uptimeSec: 12 * 86400 + 5 * 3600, processUptimeSec: 3 * 3600 + 120, processRssBytes: 240 * 1024 ** 2,
  host: { hostname: 'harbour-server', platform: 'linux', release: '6.8.0', arch: 'x64', cpuModel: 'AMD EPYC Processor', cores: 4, nodeVersion: 'v22.23.2' },
  history: { cpu: wave(34, 12, 6), mem: wave(41, 2, 11) },
});
const TASKS = [['docker-build-cache', 3.1 * GB], ['docker-images', 2.2 * GB], ['npm-cache', 640 * 1024 ** 2]];
const LABELS = { 'docker-build-cache': ['Docker build cache', 'Layers kept to make rebuilds fast. Removing them frees the most space; the next build is slower.'], 'docker-images': ['Unused Docker images', 'Image layers no longer referenced by a tag or a container. Running containers are untouched.'], 'npm-cache': ['npm cache', 'Packages npm keeps so reinstalls skip the download. It refills itself as needed.'] };
const MACHINES = { '/api/stats': (d, at) => ({ ...d, system: MACHINE(at) }) };
const SAID = { '/api/maintenance': { ok: true, tasks: TASKS.map(([id, bytes]) => ({ id, label: LABELS[id][0], description: LABELS[id][1], elevated: false, danger: false, details: [], available: true, bytes: Math.round(bytes) })) } };
const FULL = { ...usage(usageAhead), ...NONE_WAITING, ...NO_TOUR, ...MACHINES }, BASE = { ...FULL, ...NO_CHIPS };
const ways = (o) => ({ '/api/auth/methods': (d) => ({ ...d, telegram: false, google: true, github: true, password: true, setupRequired: false, ...o }) });

/**
 * The scenes. `answers`: a path and what becomes of the server's answer there
 * (fn(answer, time of the scene)); `events`: the same for the event stream's
 * events. `down`: every connection is cut and refused; `hang`: the paths a
 * client starts with are never answered (not all: a browser has six connections); `old`: 426 to every call, this client is too old.
 */
export const SCENES = {
  base: { answers: BASE },
  stale: { answers: { ...BASE, ...usage(usageStale) } },
  'no-usage': { answers: { ...BASE, ...usage(() => NO_USAGE), '/api/usage/history': (d) => ({ ...d, records: [] }) } },
  'telegram-off': { answers: { ...BASE, '/api/status': (d) => ({ ...d, botConfigured: true, botConnected: false }) } },
  chips: { answers: FULL },
  waiting: { answers: { ...BASE, '/api/approvals': (d) => d } },
  // A server from before your own project icons.
  'no-own-icon': { answers: { ...BASE, '/api/handshake': (d) => ({ ...d, server: { ...d.server, capabilities: d.server.capabilities.filter((c) => c !== 'project-icon-own') } }) } },
  // Nothing runs anywhere, so no project is picked by itself.
  'nothing-open': { answers: { ...BASE, '/api/state': (d) => ({ ...d, terminals: [] }) } },
  whatsnew: { answers: { ...BASE, '/api/whatsnew': (d) => d }, all: ['/api/whatsnew'] },
  'signed-out': { answers: { ...BASE, ...ways({}) } },
  provider: { answers: { ...BASE, ...ways({}) }, posts: {
    '/api/auth/oauth/start': { ok: true, mode: 'poll', url: 'about:blank', confirmCode: 'K7-42P', pollId: 'shots' },
    '/api/auth/oauth/poll': { ok: true, status: 'waiting' } } },
  'first-run': { answers: { ...BASE, ...ways({ google: false, github: false, password: false, setupRequired: true }) } },
  down: { down: true },
  hang: { hang: ['/api/status', '/api/state', '/api/projects', '/api/auth/methods', '/api/auth/refresh'] },
  old: { old: true },
};
/**
 * A later delivery's own scenes (shots-states-<n>.mjs, web-shots.mjs says how), each on top of base's answers. What its
 * seed adds that every picture would show, its file names: `export const own = { projects: [aliases], factories: /ids/ }`;
 * only that file's scenes show it.
 */
export async function moreScenes(dir = new URL('.', import.meta.url)) {
  const files = [];
  for (const f of readdirSync(dir).sort()) if (/^shots-states-.+\.mjs$/.test(f)) files.push([f, await import(new URL(f, dir).href)]);
  const hidden = (but) => files.filter(([f, m]) => f !== but && m.own).map(([, m]) => m.own);
  for (const s of Object.values(SCENES)) if (s.answers) s.answers = without(hidden(''), s.answers);
  for (const [f, m] of files) for (const [n, s] of Object.entries(m.scenes || {})) {
    if (SCENES[n]) throw new Error(`${f}: there is a scene "${n}" already`);
    SCENES[n] = { ...s, answers: without(hidden(f), { ...BASE, ...s.answers }) };
  }
}
/** These answers without what other deliveries' seeds made. */
function without(own, answers) {
  if (!own.length) return answers;
  const there = (alias) => !own.some((o) => (o.projects || []).includes(alias)), kept = (id) => !own.some((o) => o.factories && o.factories.test(id));
  const cut = (list, is) => (d) => (Array.isArray(d[list]) ? { ...d, [list]: d[list].filter(is) } : d);
  const all = { '/api/projects': [cut('projects', (p) => there(p.alias))], '/api/factories': [cut('factories', (f) => kept(f.id))],
    '/api/factory-runs': [cut('runs', (r) => there(r.project))], '/api/factory-triggers': [cut('triggers', (t) => there(t.project))],
    '/api/state': [cut('projects', (p) => there(p.alias)), cut('terminals', (t) => there(t.project)), cut('factoryRuns', (r) => there(r.project))] };
  const out = { ...answers };
  for (const [path, cuts] of Object.entries(all)) { const was = answers[path]; out[path] = (d, at) => cuts.reduce((x, fn) => fn(x), was ? was(d, at) : d); }
  return out;
}

const asJson = (res, body, code = 200) => { const b = Buffer.from(JSON.stringify(body)); res.writeHead(code, { 'content-type': 'application/json', 'content-length': b.length, 'cache-control': 'no-store' }); res.end(b); };

/** One block of the event stream, changed by the scene. */
export function changeEvent(block, scene, at) {
  const name = (/^event: ?(.*)$/m.exec(block) || [])[1];
  const fn = /^(usage|approvals|state)$/.test(name) && scene.answers ? scene.answers['/api/' + name] : null;
  if (!fn) return block;
  let data = {};
  try { data = JSON.parse(block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5)).join('\n')); } catch { return block; }
  return `event: ${name}\ndata: ${JSON.stringify(fn(data, at))}`;
}

export function front({ port, target, session = {}, file = '' }) {
  let name = 'base', scene = SCENES.base, at = Date.now();
  const sockets = new Set(), streams = new Set();
  const ask = (path, headers) => fetch(`http://127.0.0.1:${target}${path}`, { headers }).then((r) => r.json());

  // The session handed out is always a good one: renewed here once its hour is over, so no page has to (a page that
  // renews it leaves the next one with a dead token; web-shots.mjs gives them none to renew it with).
  async function current() {
    const r = await fetch(`http://127.0.0.1:${target}/api/status`, { headers: { authorization: 'Bearer ' + session.token } }).catch(() => null);
    if (r && r.status === 401) {
      const d = await fetch(`http://127.0.0.1:${target}/api/auth/refresh`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ refreshToken: session.refreshToken }) }).then((x) => x.json()).catch(() => ({}));
      if (d.token) { session.token = d.token; session.refreshToken = d.refreshToken || session.refreshToken; if (file) writeFileSync(file, JSON.stringify(session, null, 2), { mode: 0o600 }); }
    }
    return session;
  }

  async function set(next) {
    name = next; scene = SCENES[next]; at = Date.now();
    if (scene.down) { for (const s of sockets) s.destroy(); return; }
    // What an open client would only learn at the next event, now.
    for (const s of streams) for (const [event, path] of [['usage', '/api/usage'], ['approvals', '/api/approvals']]) {
      if (!scene.answers) continue;
      const d = await ask(path, { authorization: s.auth }).catch(() => ({}));
      s.res.write(changeEvent(`event: ${event}\ndata: ${JSON.stringify(d)}`, scene, at) + '\n\n');
    }
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'), path = url.pathname;
    if (path === '/__shots') {
      if (req.method !== 'POST') return asJson(res, { ok: true, scene: name, scenes: Object.keys(SCENES), session: await current() });
      let raw = ''; for await (const c of req) raw += c;
      const next = String(JSON.parse(raw || '{}').scene || '');
      if (!SCENES[next]) return asJson(res, { ok: false, error: `No scene "${next}"` }, 400);
      asJson(res, { ok: true, scene: next });
      // (After the answer has gone: `down` cuts every connection but this one.)
      sockets.delete(req.socket); await set(next); sockets.add(req.socket);
      return;
    }
    if (scene.down) return req.socket.destroy();
    const api = path.startsWith('/api/');
    if (scene.hang && scene.hang.includes(path)) return;   // never answered
    if (api && scene.old && path !== '/api/handshake') {
      const web = req.headers['x-crundi-web'];
      return asJson(res, { ok: false, error: 'client_too_old', client: { kind: web ? 'web' : 'desktop', flavor: '', version: web || '1.21.10' }, minimum: '1.23.0', server: '1.23.0' }, 426);
    }
    if (SAID[path] && !scene.down) { req.resume(); return req.method === 'GET' ? asJson(res, SAID[path]) : asJson(res, { ok: false, error: 'Not from a picture' }, 403); }
    if (req.method === 'POST' && scene.posts && scene.posts[path]) { req.resume(); return asJson(res, scene.posts[path]); }
    // A route the stub does not have, answered by the scene itself (fn(url, time of the scene)).
    if (req.method === 'GET' && scene.fixed && scene.fixed[path]) { req.resume(); return asJson(res, scene.fixed[path](url, at)); }

    const change = req.method === 'GET' && scene.answers ? scene.answers[path] : null;
    let to = req.url;
    if (scene.all && scene.all.includes(path)) to += (url.search ? '&' : '?') + 'all=1';
    const headers = { ...req.headers };
    if (change || path === '/api/events') headers['accept-encoding'] = 'identity';
    const up = http.request({ host: '127.0.0.1', port: target, method: req.method, path: to, headers }, (r) => {
      if (change && r.statusCode === 200) {
        const parts = [];
        r.on('data', (c) => parts.push(c));
        r.on('end', () => { try { asJson(res, change(JSON.parse(Buffer.concat(parts).toString('utf8')), at)); } catch (e) { asJson(res, { ok: false, error: 'front: ' + e.message }, 502); } });
        return;
      }
      res.writeHead(r.statusCode, r.headers);
      if (path !== '/api/events' || r.statusCode !== 200) { r.pipe(res); return; }
      const s = { res, auth: req.headers.authorization || 'Bearer ' + (url.searchParams.get('token') || '') };
      streams.add(s);
      let buf = '';
      r.setEncoding('utf8');
      r.on('data', (c) => { buf += c; for (let i; (i = buf.indexOf('\n\n')) >= 0; buf = buf.slice(i + 2)) res.write(changeEvent(buf.slice(0, i), scene, at) + '\n\n'); });
      r.on('end', () => res.end());
      res.on('close', () => { streams.delete(s); r.destroy(); });
    });
    up.on('error', () => res.destroy());
    req.pipe(up);
  });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); s.on('error', () => {}); });
  server.on('upgrade', (req, sock, head) => {
    if (scene.down || scene.hang || scene.old) return sock.destroy();
    const up = net.connect(target, '127.0.0.1', () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
      up.write(lines.join('\r\n') + '\r\n\r\n'); up.write(head);
      up.pipe(sock); sock.pipe(up);
    });
    up.on('error', () => sock.destroy()); sock.on('error', () => up.destroy());
    sock.on('close', () => up.destroy()); up.on('close', () => sock.destroy());
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => ok(server)); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [port, target, file] = process.argv.slice(2);
  await moreScenes();
  await front({ port: Number(port), target: Number(target), session: JSON.parse(readFileSync(file, 'utf8')), file });
  console.log(`front on http://127.0.0.1:${port}`);
}
