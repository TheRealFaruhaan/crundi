// Delivery 2's front, before the one of shots-front.mjs (shots-seed-2.mjs starts
// it, and gives its address as the session's `front`, so web-shots.mjs and the
// native client both use it without being told). All goes through as it is, but
// in a scene of shots-states-2.mjs, where it does what the other front cannot:
//
//   chat     the snapshot of the one chat ($pics) is changed on its way over /ws,
//            and the real chat's own events are kept back, so nothing moves it
//   calls    [{ method, path (a RegExp), answer(body, now, { session, url }) }]: a call
//            answered here: { status, body }, 'never' (no answer), or nothing (the server's)
//   voice    what the microphone hears: the events of /api/voice/listen, no one listens
//
// A client that is open hears a new scene at once: its snapshot and the
// workbench's rows are sent again. It ends by itself once the server's folder
// or the server is gone (shots-server.mjs down).
//
//   node test/tools/shots-front-2.mjs <its port> <the other front's port> <the server's folder>
import http from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scenes } from './shots-states-2.mjs';

const { WebSocket, WebSocketServer } = createRequire(import.meta.url)('ws');
const json = (res, body, code = 200) => { const b = Buffer.from(JSON.stringify(body)); res.writeHead(code, { 'content-type': 'application/json', 'content-length': b.length, 'cache-control': 'no-store' }); res.end(b); };
const read = async (req) => { const parts = []; for await (const c of req) parts.push(c); return Buffer.concat(parts); };

export function front({ port, behind, session }) {
  const base = `http://127.0.0.1:${behind}`;
  let scene = {}, now = Date.now();
  const views = new Set(), streams = new Set();   // open chats' sockets, and event streams
  const snapshot = (s) => (scene.chat ? scene.chat(s, now) : s);

  async function set(name) {
    scene = scenes[name] || {}; now = Date.now();
    for (const v of views) if (v.last) v.send(JSON.stringify({ ...v.last, session: snapshot(v.last.session) }));
    for (const s of streams) {
      const d = await fetch(base + '/api/state', { headers: { authorization: s.auth } }).then((r) => r.json()).catch(() => null);
      if (d && d.terminals) s.res.write(`event: state\ndata: ${JSON.stringify(d)}\n\n`);
    }
  }
  const pass = (req, res, body) => {
    const up = http.request({ host: '127.0.0.1', port: behind, method: req.method, path: req.url, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      if (!req.url.startsWith('/api/events') || r.statusCode !== 200) { r.pipe(res); return; }
      // Block by block, so that a line of ours never lands inside one of the server's.
      const s = { res, auth: req.headers.authorization || 'Bearer ' + (new URL(req.url, base).searchParams.get('token') || '') };
      let buf = '';
      streams.add(s); r.setEncoding('utf8');
      r.on('data', (c) => { buf += c; const i = buf.lastIndexOf('\n\n'); if (i >= 0) { res.write(buf.slice(0, i + 2)); buf = buf.slice(i + 2); } });
      r.on('end', () => res.end());
      res.on('close', () => { streams.delete(s); r.destroy(); });
    });
    up.on('error', () => res.destroy());
    if (body) up.end(body); else req.pipe(up);
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, base);
      if (url.pathname === '/__shots') {
        const body = await read(req);
        const d = await fetch(base + '/__shots', { method: req.method, ...(req.method === 'POST' ? { body } : {}) }).then((r) => r.json());
        if (d.session) Object.assign(session, d.session);
        if (req.method === 'POST' && d.ok) await set(d.scene);
        return json(res, d, d.ok === false ? 400 : 200);
      }
      const hits = (scene.calls || []).filter((c) => c.method === req.method && c.path.test(url.pathname));
      if (!hits.length) return pass(req, res);
      const body = await read(req);
      let sent = {}; try { sent = JSON.parse(body.toString('utf8') || '{}'); } catch { /* not JSON */ }
      for (const c of hits) {
        const a = c.answer(sent, now, { session, url });
        const said = a && a.body === 'never' ? 'never' : a;
        if (said === 'never') return;
        if (said) return json(res, said.body, said.status || 200);
      }
      pass(req, res, body);
    } catch { res.destroy(); }
  });

  const sockets = new WebSocketServer({ noServer: true });
  // The upstream first, the client's upgrade only once it is open: a front behind that is down (its `down`
  // scene) refuses the client as a dead server would, not with an accept and a close at once (which a client
  // takes for a connection that comes and goes: the native one's badge then never says it is reconnecting).
  server.on('upgrade', (req, sock, head) => {
    if (scene.voice && req.url.startsWith('/api/voice/listen')) {
      return sockets.handleUpgrade(req, sock, head, (ws) => { ws.send(JSON.stringify({ type: 'ready' })); for (const e of scene.voice) setTimeout(() => ws.send(JSON.stringify(e)), 200); });
    }
    const { host, connection, upgrade, ...rest } = req.headers;
    const headers = Object.fromEntries(Object.entries(rest).filter(([k]) => !k.startsWith('sec-websocket')));
    const up = new WebSocket(`ws://127.0.0.1:${behind}${req.url}`, { headers });
    up.once('error', () => sock.destroy());
    sock.once('error', () => { try { up.terminate(); } catch { /* gone */ } });
    up.once('open', () => sockets.handleUpgrade(req, sock, head, (ws) => {
      views.add(ws);
      ws.on('message', (m, bin) => { if (up.readyState === 1) up.send(m, { binary: bin }); });
      up.on('message', (m, bin) => {
        if (ws.readyState !== 1) return;
        if (!bin && session.pics && m.includes(session.pics)) {
          let d = null; try { d = JSON.parse(m.toString('utf8')); } catch { /* as it is */ }
          if (d && d.id === session.pics && d.type === 'ui-history') { ws.last = d; if (scene.chat) return ws.send(JSON.stringify({ ...d, session: snapshot(d.session) })); }
          if (d && d.id === session.pics && d.type === 'ui-event' && scene.chat) return;
        }
        ws.send(m, { binary: bin });
      });
      const end = () => { views.delete(ws); try { ws.close(); } catch { /* gone */ } try { up.close(); } catch { /* gone */ } };
      for (const s of [ws, up]) { s.on('close', end); s.on('error', end); }
    }));
  });
  return new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', () => ok(server)); });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [port, behind, D] = process.argv.slice(2);
  await front({ port: Number(port), behind: Number(behind), session: {} });
  const alive = () => { try { process.kill(Number(readFileSync(`${D}/server.pid`, 'utf8')), 0); return true; } catch { return false; } };
  setInterval(() => { if (!existsSync(D) || !alive()) process.exit(0); }, 2000);
}
