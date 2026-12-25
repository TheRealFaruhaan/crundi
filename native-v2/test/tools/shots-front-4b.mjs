// Delivery 4b's front, before the ones of the deliveries before it (shots-seed-4b.mjs
// starts it and gives its address as the session's `front`). Notes, the mind map,
// the schedules and the media are the server's own; Docker, Homepool, the workers,
// the machine, the browsers and most of Settings are answered here in every scene
// of this delivery: they would show the machine the pictures are taken on, or need
// a container, a PC or a network that no picture may start.
//
// A scene is one of `scenes` in shots-answers-4b.mjs:
//
//   calls    { '/api/x' (a GET), 'POST /api/x', '/api/x/*': answer }: an object, or fn(sent, { now, q, path }):
//            an object, say(status, object), over(fn) (the server's own answer, changed; a GET), NEVER (it is
//            never answered) or nothing (the server's own)
//   events   [[name, data], …]: said on the event stream when the scene begins
//   stream   { name: fn(data) }: what the event stream itself says, changed
//   hear     (message, send) of a socket, true when it is answered here
//   page     put at the start of the page's head: a script that stands in for the PC app's bridge
//   behind   the scene of the fronts behind it, one of shots-states-4b.mjs's; else `4b`
//
// `everywhere` is under all of them. The other fronts are put in the scene of the
// same delivery (`4b` of shots-states-4b.mjs), so another delivery's projects are
// not shown. It ends by itself once the server's folder or the server is gone.
//
//   node test/tools/shots-front-4b.mjs <its port> <the front behind it> <the server's folder>
import http from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NEVER, Over, Said, everywhere, scenes, unheard } from './shots-answers-4b.mjs';

const { WebSocket, WebSocketServer } = createRequire(import.meta.url)('ws');
const json = (res, body, code = 200) => { const b = Buffer.from(JSON.stringify(body)); res.writeHead(code, { 'content-type': 'application/json', 'content-length': b.length, 'cache-control': 'no-store' }); res.end(b); };
const read = async (req) => { const parts = []; for await (const c of req) parts.push(c); return Buffer.concat(parts); };
/** The answer for a call: the scene's, else the one under all of them; a name ending in /* takes all below it. */
export function answerFor(scene, method, path) {
  const name = method === 'GET' ? path : `${method} ${path}`;
  for (const calls of [scene.calls || {}, everywhere]) {
    if (name in calls) return calls[name];
    const wide = Object.keys(calls).find((k) => k.endsWith('/*') && name.startsWith(k.slice(0, -1)));
    if (wide) return calls[wide];
  }
  return undefined;
}

const STATE = new Over(null);

export function front({ port, behind }) {
  const base = `http://127.0.0.1:${behind}`;
  let scene = null, now = Date.now();
  const streams = new Set();
  const withServices = (d) => { const a = answerFor(scene, 'GET', '/api/services'); return a?.services && d?.services ? { ...d, services: a.services } : d; };
  const pass = (req, res, body) => {
    const up = http.request({ host: '127.0.0.1', port: behind, method: req.method, path: req.url, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      if (!req.url.startsWith('/api/events') || r.statusCode !== 200) { r.pipe(res); return; }
      // Block by block, so that a line of ours never lands inside one of the server's.
      let buf = '';
      streams.add(res); r.setEncoding('utf8');
      // What the page is told of the server says the same services as its own list.
      const ours = (b) => { const m = scene && /^event: (.+)\ndata: (.*)$/.exec(b), f = m && (m[1] === 'state' ? withServices : scene.stream?.[m[1]]); return f ? `event: ${m[1]}\ndata: ${JSON.stringify(f(JSON.parse(m[2])))}` : b; };
      r.on('data', (c) => { buf += c; const all = buf.split('\n\n'); buf = all.pop(); if (all.length) res.write(all.map((b) => ours(b) + '\n\n').join('')); });
      r.on('end', () => res.end());
      res.on('close', () => { streams.delete(res); r.destroy(); });
    });
    up.on('error', () => res.destroy());
    if (body) up.end(body); else req.pipe(up);
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, base);
      if (url.pathname === '/__shots') {
        const body = await read(req), want = req.method === 'POST' ? String(JSON.parse(body.toString('utf8') || '{}').scene || '') : '';
        const d = await fetch(base + '/__shots', { method: req.method, ...(want ? { body: JSON.stringify({ scene: scenes[want] ? scenes[want].behind || '4b' : want }) } : {}) }).then((r) => r.json());
        if (want && d.ok) { scene = scenes[want] || null; now = Date.now(); for (const [name, data] of scene?.events || []) for (const s of streams) s.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`); }
        return json(res, { ...d, ...(want ? { scene: want } : { scenes: [...(d.scenes || []), ...Object.keys(scenes)] }) }, d.ok === false ? 400 : 200);
      }
      if (scene?.page && url.pathname === '/') {
        const r = await fetch(base + req.url, { headers: { accept: 'text/html', cookie: req.headers.cookie || '' } }), html = Buffer.from((await r.text()).replace('<head>', (m) => m + scene.page));
        res.writeHead(r.status, { 'content-type': 'text/html; charset=utf-8', 'content-length': html.length, 'cache-control': 'no-store' });
        return res.end(html);
      }
      const answer = scene ? url.pathname === '/api/state' && req.method === 'GET' ? STATE : answerFor(scene, req.method, url.pathname) : undefined;
      if (answer === undefined) return pass(req, res);
      const body = await read(req);
      let sent = {}; try { sent = JSON.parse(body.toString('utf8') || '{}'); } catch { /* not JSON */ }
      const a = typeof answer === 'function' ? await answer(sent, { now, q: url.searchParams, path: url.pathname }) : answer;
      if (a === NEVER) return;
      if (a instanceof Over) {
        const r = await fetch(base + req.url, { headers: { authorization: req.headers.authorization || '' } }), d = await r.json();
        return json(res, r.ok && a === STATE ? withServices(d) : r.ok ? a.fn(d, { now, q: url.searchParams, path: url.pathname }) : d, r.status);
      }
      if (a instanceof Said) return Buffer.isBuffer(a.body) ? (res.writeHead(a.status, { 'content-type': a.type }), res.end(a.body)) : json(res, a.body, a.status);
      if (a) return json(res, a);
      pass(req, res, body);
    } catch { res.destroy(); }
  });

  const sockets = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, sock, head) => sockets.handleUpgrade(req, sock, head, (ws) => {
    const { host, connection, upgrade, ...rest } = req.headers;
    const headers = Object.fromEntries(Object.entries(rest).filter(([k]) => !k.startsWith('sec-websocket')));
    const up = new WebSocket(`ws://127.0.0.1:${behind}${req.url}`, { headers }), wait = [];
    ws.on('message', (m, bin) => {
      if (!bin && scene) { let d = null; try { d = JSON.parse(m.toString('utf8')); } catch { /* as it is */ } if (d && (((say) => unheard(d, say) || scene.hear?.(d, say))((x) => ws.readyState === 1 && ws.send(JSON.stringify(x))))) return; }
      if (up.readyState === 1) up.send(m, { binary: bin }); else wait.push([m, bin]);
    });
    up.on('open', () => { for (const [m, bin] of wait) up.send(m, { binary: bin }); });
    up.on('message', (m, bin) => { if (ws.readyState === 1) ws.send(m, { binary: bin }); });
    const end = () => { try { ws.close(); } catch { /* gone */ } try { up.close(); } catch { /* gone */ } };
    for (const s of [ws, up]) { s.on('close', end); s.on('error', end); }
  }));
  return new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => ok(server)); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [port, behind, D] = process.argv.slice(2);
  await front({ port: Number(port), behind: Number(behind) });
  const alive = () => { try { process.kill(Number(readFileSync(`${D}/server.pid`, 'utf8')), 0); return true; } catch { return false; } };
  setInterval(() => { if (!existsSync(D) || !alive()) process.exit(0); }, 2000);
}
