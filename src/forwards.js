/**
 * forwards.js — expose a local port on a subdomain of this server.
 *
 * `myapp.crundi.example.com` → `localhost:3000`, routed inside the server we
 * already run. No second cloudflared process, no random hostname that changes
 * every restart, and nothing to wait for.
 *
 * A SUBDOMAIN rather than a path. Path-based proxying looks tidier until you
 * point it at a real dev server: Vite and friends emit root-absolute asset
 * URLs, set cookies at Path=/, and open their HMR socket at /. Under /f/myapp/
 * every one of those misses, and rewriting HTML on the way past is a losing
 * game. On its own hostname the app is at / and none of it arises.
 *
 * ─── Who can reach these ───
 *
 * Private by default: a forward sits behind the same session check as the rest
 * of Crundi, so it is reachable by you and not by the internet. That is the
 * opposite of a quick tunnel, which is public by construction — deliberately,
 * because "let me look at this on my phone" is the common case and quietly
 * publishing someone's dev database is not a default worth having.
 *
 * `public: true` opts out for the cases that need it — a webhook from Stripe,
 * a preview for someone with no account. Those get an unguessable hostname
 * rather than the pretty name, so the URL itself is the secret.
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'fs';
import { join } from 'path';
import { randomBytes } from 'crypto';
import { request as httpRequest } from 'http';
import { config } from './config.js';

const FILE = () => join(config.dataDir, 'forwards.json');
const NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;

// Names that would shadow infrastructure people usually have on a domain. Kept
// deliberately short: pointing the MAIN domain here means a wildcard DNS record,
// and an explicit record for mail or www beats a wildcard anyway — this is
// belt-and-braces, not a policy. "api" and "admin" are not on the list because
// they are perfectly ordinary things to call a forward.
const RESERVED = new Set(['www', 'mail', 'ns', 'ns1', 'ns2', 'mx', 'autodiscover', 'autoconfig']);

let store = null;

function load() {
  if (store) return store;
  try {
    if (existsSync(FILE())) {
      const d = JSON.parse(readFileSync(FILE(), 'utf-8'));
      if (d && Array.isArray(d.forwards)) { store = d; return store; }
    }
  } catch { /* defaults */ }
  store = { forwards: [] };
  return store;
}

function save() {
  try {
    mkdirSync(config.dataDir, { recursive: true });
    const tmp = FILE() + '.tmp';
    writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
    renameSync(tmp, FILE());
    return true;
  } catch (err) {
    console.error('[forwards] Could not save:', err.message);
    return false;
  }
}

/** The domain forwards live under, e.g. crundi.example.com. */
export function baseDomain() {
  return String(config.tlsDomain || config.forwardDomain || '').trim().toLowerCase();
}

/**
 * Warn when the chosen domain is probably not covered by a certificate.
 *
 * Cloudflare's free Universal SSL covers example.com and *.example.com — ONE
 * level. Nested under a subdomain, *.crundi.example.com is not covered, and the
 * failure is invisible until you try: DNS resolves, the edge answers, ping is
 * perfectly happy, and only the TLS handshake fails. Saying so at startup is
 * cheaper than discovering it from a browser error.
 *
 * Deliberately a hint rather than a rule: the label count cannot distinguish
 * example.co.uk from crundi.example.com without a public-suffix list, which is
 * more machinery than a warning deserves.
 */
export function warnIfLikelyUncovered() {
  const base = baseDomain();
  if (!base) return;
  const labels = base.split('.').length;
  if (labels < 3) return;                    // example.com — fine
  if (config.tlsWildcard && config.cfDnsToken) return;   // issuing our own wildcard
  console.warn('');
  console.warn(`[forwards] Forwards are set up under *.${base}`);
  console.warn('[forwards] If that domain sits behind Cloudflare, the free Universal SSL');
  console.warn('[forwards] certificate covers only one level of subdomain, so these will');
  console.warn(`[forwards] resolve and proxy but fail the TLS handshake ("not covered by a`);
  console.warn('[forwards] certificate").');
  console.warn('[forwards]');
  console.warn('[forwards] A certificate on THIS machine does not fix that. While a record is');
  console.warn('[forwards] proxied there are two TLS legs: browser->Cloudflare uses');
  console.warn(`[forwards] Cloudflare's certificate, and only Cloudflare->origin uses ours.`);
  console.warn('[forwards] The handshake fails on the first leg, so the request never arrives');
  console.warn('[forwards] here and our certificate is never offered.');
  console.warn('[forwards]');
  console.warn('[forwards] Fixes: move the forwards one level up so the existing wildcard');
  console.warn('[forwards] covers them, buy Advanced Certificate Manager, or set the records');
  console.warn('[forwards] to DNS-only and use TLS_WILDCARD=1 — which exposes this origin IP.');
  console.warn('');
}

/**
 * What ways of exposing a port are available here, and what each costs.
 *
 * Presented as a choice rather than decided for the user: the right answer
 * depends on whether the thing needs to be public, whether it copes with not
 * being at the root of its origin, and whether they are willing to spend money
 * or expose an IP. None of that is knowable from here.
 */
export function options() {
  const base = baseDomain();
  const labels = base ? base.split('.').length : 0;
  const nested = labels >= 3;
  // One level up, so the free wildcard covers it. Crude — it cannot tell
  // example.co.uk from crundi.example.com — so it is offered as a suggestion
  // for the user to confirm, never applied silently.
  const ownWildcard = !!(config.tlsWildcard && config.cfDnsToken);
  // Going one level up only makes sense when relying on Cloudflare's free
  // certificate, which covers a single wildcard level. With our own Let's
  // Encrypt wildcard for *.<base> the nesting is already covered, and
  // suggesting the parent domain sends people to a name they may not even own
  // a certificate for.
  const suggested = (nested && !ownWildcard) ? base.split('.').slice(-2).join('.') : base;

  return {
    domain: base,
    choices: [
      {
        id: 'path',
        label: 'A path on this server',
        example: `${base ? scheme() + '://' + base : 'http://<this server>'}${PATH_PREFIX}/myapp/`,
        available: true,
        setup: 'None. Works immediately, including through a tunnel.',
        caveat: 'The app is not at the root of its origin. Fine for APIs, webhooks and '
              + 'simple servers; dev servers that emit root-absolute asset URLs (Vite, CRA) '
              + 'will not load correctly.',
      },
      {
        id: 'subdomain',
        label: 'Its own subdomain',
        example: base ? `${scheme()}://myapp.${nested ? suggested : base}` : '(needs a domain)',
        available: !!base,
        setup: base
          ? (nested && !ownWildcard
              ? `A wildcard DNS record for *.${suggested}. Using *.${base} instead would need `
                + `paid Advanced Certificate Manager, because Cloudflare's free certificate covers `
                + `only one level of subdomain — or set those records to DNS-only and let Crundi `
                + `issue a Let's Encrypt wildcard, which exposes this machine's IP.`
              : `A wildcard DNS record for *.${base}.`)
          : 'Set TLS_DOMAIN or FORWARD_DOMAIN first.',
        caveat: 'The app is at the root of its own hostname, so anything works. '
              + 'Needs DNS, and certificate coverage for the name you choose.',
        suggestedDomain: suggested,
        // Only "nested" in the sense that matters: needing a name one level up
        // because the certificate will not stretch to this one.
        nested: nested && !ownWildcard,
        ownWildcard,
      },
      {
        id: 'tunnel',
        label: 'A Cloudflare quick tunnel',
        example: 'https://<random-words>.trycloudflare.com',
        available: true,
        setup: 'None, but it starts another cloudflared process and takes a few seconds.',
        caveat: 'Public to anyone with the link, and the hostname is random and changes '
              + 'every time. Good for a one-off share or a webhook; poor for anything you '
              + 'want to keep reaching.',
      },
    ],
  };
}

export function list() {
  return load().forwards.map(f => ({ ...f, url: urlFor(f) }));
}

function urlFor(f) {
  const base = baseDomain();
  if (f.mode === 'path') {
    // Relative to whatever address Crundi is already reached on, so this works
    // through a tunnel, over plain HTTP, from a LAN address — anywhere.
    return `${base ? `${scheme()}://${base}` : ''}${PATH_PREFIX}/${f.host}/`;
  }
  if (!base) return `http://localhost:${f.port}`;
  return `${scheme()}://${f.host}.${base}`;
}

/**
 * Which scheme the world reaches these on.
 *
 * Not the same question as whether WE terminate TLS. Behind a Cloudflare tunnel
 * or a reverse proxy the origin speaks plain HTTP while the public URL is https,
 * so deriving this from TLS_MODE alone reported http:// for a URL that is only
 * reachable over https.
 */
function scheme() {
  if (config.forwardScheme) return config.forwardScheme;
  if (config.tlsMode && config.tlsMode !== 'off') return 'https';
  if (config.tunnelToken || config.tunnelUrl) return 'https';   // fronted by Cloudflare
  return 'http';
}

/**
 * Make a forward. replace: the one of that name, when there is one, takes the new port, way and visibility in one
 * save, so its address is never down in between; its watch goes with it, and so do its project and description
 * where none is given. Refused, nothing has changed.
 */
export function add({ name, port, mode = '', isPublic = false, description, project, replace = false } = {}) {
  const p = Number(port);
  if (!Number.isInteger(p) || p < 1 || p > 65535) return { ok: false, error: `Not a usable port: ${port}` };

  let host = String(name || '').toLowerCase().trim();
  if (!host) host = 'app' + randomBytes(2).toString('hex');
  if (!NAME_RE.test(host)) {
    return { ok: false, error: 'Use lowercase letters, digits and hyphens (max 32), not starting or ending with a hyphen.' };
  }
  if (RESERVED.has(host)) return { ok: false, error: `"${host}" is reserved.` };

  const s = load();
  const had = s.forwards.find(f => f.host === host) || null;
  if (had && !replace) return { ok: false, error: inUse(host) };

  const f = {
    host,
    port: p,
    // 'subdomain' needs DNS and certificate coverage; 'path' needs neither and
    // works the moment it is created, at the cost of the app having to cope
    // with not being at the root of its origin.
    mode: mode === 'path' ? 'path' : 'subdomain',
    // Public means "no Crundi sign-in", not "unguessable". This used to replace
    // the chosen name with name-<random>, on the theory that a public URL should
    // carry its own entropy - but that silently changes the hostname the user
    // just typed, which breaks the two things public forwards are actually for:
    // an OAuth redirect URI, which must be a stable hostname registered with the
    // provider, and an app that has its own sign-in and wants a real name.
    //
    // Private is still the default, and publishing is still an explicit choice.
    public: !!isPublic,
    description: String(description ?? had?.description ?? '').slice(0, 200),
    // The project this forward serves. Outside collaborators on that project
    // may open it while private; nobody else outside can.
    project: String((project ?? had?.project) || '').toLowerCase().trim(),
    createdAt: had?.createdAt || Date.now(),
    ...(had?.watch ? { watch: true } : {}),
  };
  const before = s.forwards;
  s.forwards = had ? before.map(x => (x === had ? f : x)) : [...before, f];
  if (!save()) { s.forwards = before; return { ok: false, error: 'Could not save' }; }
  console.log(`[forwards] ${f.host} -> localhost:${p}${isPublic ? ' (public)' : ''}${had ? ' (replaced)' : ''}`);
  return { ok: true, forward: { ...f, url: urlFor(f) } };
}

/** What is said of a name that is taken. */
export function inUse(host) { return `"${host}" is already in use.`; }

export function remove(host) {
  const s = load();
  const before = s.forwards.length;
  s.forwards = s.forwards.filter(f => f.host !== host);
  if (s.forwards.length === before) return { ok: false, error: 'Not found' };
  save();
  return { ok: true };
}

/**
 * Say which project a forward serves ('' for none). Outside collaborators on
 * that project may open it while it is private. Forwards made before projects
 * were recorded have none, and only match by service port until assigned.
 */
export function setProject(host, project) {
  const s = load();
  const f = s.forwards.find(x => x.host === host);
  if (!f) return { ok: false, error: 'Not found' };
  f.project = String(project || '').toLowerCase().trim();
  if (!save()) return { ok: false, error: 'Could not save' };
  return { ok: true, forward: { ...f, url: urlFor(f) } };
}

/**
 * Watch a forward: warn when nothing answers behind it any more, and when it
 * answers again (see checkForwardHealth in webapp.js). The same warning a
 * service gives when it stops, for the many forwards that point at something
 * Crundi did not start: a container, a dev server run by hand.
 */
export function setWatch(host, on) {
  const s = load();
  const f = s.forwards.find(x => x.host === host);
  if (!f) return { ok: false, error: 'Not found' };
  f.watch = !!on;
  if (!save()) return { ok: false, error: 'Could not save' };
  return { ok: true, forward: { ...f, url: urlFor(f) } };
}

export const PATH_PREFIX = '/tunnel';

/**
 * Match a request path to a path-mode forward.
 *
 * Returns the forward and the upstream path with the prefix removed, so the app
 * sees the URL it expects rather than one nested under /tunnel/name.
 */
export function matchPath(reqUrl) {
  const u = String(reqUrl || '');
  if (!u.startsWith(PATH_PREFIX + '/')) return null;
  const rest = u.slice(PATH_PREFIX.length + 1);
  const slash = rest.indexOf('/');
  const qmark = rest.indexOf('?');
  const cut = slash === -1 ? (qmark === -1 ? rest.length : qmark) : slash;
  const name = rest.slice(0, cut).toLowerCase();
  if (!name) return null;
  const f = load().forwards.find(x => x.host === name && x.mode === 'path');
  if (!f) return null;
  const tail = rest.slice(cut) || '/';
  return { forward: f, upstreamPath: tail.startsWith('/') ? tail : '/' + tail };
}

/** Match an incoming Host header to a subdomain forward, or null. */
export function match(hostHeader) {
  const base = baseDomain();
  if (!base || !hostHeader) return null;
  const h = String(hostHeader).toLowerCase().replace(/:\d+$/, '');
  if (!h.endsWith('.' + base)) return null;
  const sub = h.slice(0, -(base.length + 1));
  // Only one level: a.b.crundi.example.com is not a forward, and treating it as
  // one would make the wildcard certificate's coverage a lie.
  if (sub.includes('.')) return null;
  return load().forwards.find(f => f.host === sub && f.mode !== 'path') || null;
}

/**
 * How long a proxied stream may sit blocked on a reader that takes nothing
 * before both ends are torn down. Not an idle timeout: a quiet SSE stream with
 * a live client never trips it, because nothing is waiting to be written. It
 * only runs while bytes are queued for a side that has stopped accepting them.
 */
const STALL_TIMEOUT_MS = Math.max(1000, Number(process.env.FORWARD_STALL_TIMEOUT_MS) || 120_000);

/** After one side of an upgraded connection ends, how long the other gets to finish. */
const HALF_CLOSE_GRACE_MS = 5_000;

/** Probe interval for dead peers on upgraded connections that carry no traffic. */
const KEEPALIVE_MS = 30_000;

/**
 * Copy src to dst with backpressure, and notice when dst stops draining.
 *
 * This replaces src.pipe(dst), which has two holes that between them leaked
 * every upstream socket whose client left mid-stream. When dst closes, pipe()
 * only unpipes: src is left paused and open, so the upstream keeps sending
 * until the kernel receive buffer is full and then the socket sits there for
 * good, megabytes deep. And when dst merely stalls — a frozen phone tab, a
 * tunnel that went away without a FIN — pipe() waits for a 'drain' that never
 * comes. Enough of those and the box hits TCP memory pressure, which throttles
 * everything on it, not just the forward.
 *
 * Closing is the caller's job (see the 'close' handlers at each call site);
 * this only reports a stall. Progress is judged by bytes actually leaving on
 * dst's socket, so a slow reader of a large buffered chunk is not a stall.
 */
function pump(src, dst, onStall) {
  let timer = null;
  let seen = 0;
  const written = () => (dst.socket || dst).bytesWritten || 0;
  const disarm = () => { if (timer) { clearTimeout(timer); timer = null; } };
  const arm = () => {
    disarm();
    seen = written();
    timer = setTimeout(() => {
      timer = null;
      if (dst.destroyed) return;
      if (written() !== seen) arm(); else onStall();
    }, STALL_TIMEOUT_MS);
    timer.unref?.();
  };
  src.on('data', (chunk) => {
    if (dst.destroyed || dst.writableEnded) return;
    if (!dst.write(chunk)) { src.pause(); arm(); }
  });
  dst.on('drain', () => { disarm(); src.resume(); });
  src.on('end', () => {
    if (dst.destroyed || dst.writableEnded) return;
    // The tail still has to reach dst; keep watching until it has.
    if (dst.writableNeedDrain || dst.writableLength) arm();
    dst.end();
  });
  dst.on('finish', disarm);
  dst.on('close', disarm);
}

/**
 * Proxy a request to the forwarded port.
 *
 * Headers pass through mostly untouched: the app believes it is at the root of
 * its own hostname, which is the entire reason for doing it this way. Only
 * X-Forwarded-* are added, so an app that cares can tell.
 *
 * The two connections live and die together. Whichever way the client leaves —
 * finished, closed, reset, aborted mid-upload, or stalled past the timeout —
 * the upstream request is destroyed with it, and an upstream that dies
 * mid-response takes the client's response down rather than leaving it hung.
 */
// ─── The gate's own cookies ───
// crundi_fwd (the owner's) and crundi_fwdc (a collaborator's) open the private
// forwards, and are set for the whole forward domain. What is behind a forward
// is somebody's app, or another Crundi of any version with the same domain:
// it may neither see them nor set or clear them. A Crundi behind a private
// forward of the live one set its own crundi_fwd over the live one's at
// sign-in (and on every call), and cleared it at sign-out, which locked the
// owner out of the live server's private forwards (card 8e0f68c8a7801ccb).
// Its other cookies pass both ways.
const GATE_COOKIES = new Set(['crundi_fwd', 'crundi_fwdc']);
const cookieName = (pair) => { const s = String(pair).trim(); const i = s.indexOf('='); return (i < 0 ? s : s.slice(0, i)).trim(); };

/** A request's Cookie header without the gate's cookies ('' when nothing is left). */
export function cookiesForUpstream(header) {
  return String(header || '').split(';').filter((p) => p.trim() && !GATE_COOKIES.has(cookieName(p))).map((p) => p.trim()).join('; ');
}

/** An answer's Set-Cookie lines without any that set or clear the gate's cookies. */
export function setCookiesFromUpstream(lines) {
  return [].concat(lines || []).filter((l) => !GATE_COOKIES.has(cookieName(String(l).split(';')[0])));
}

/** Request headers for the upstream: the gate's cookies taken out. */
function upstreamHeaders(reqHeaders) {
  const headers = { ...reqHeaders };
  if (headers.cookie !== undefined) {
    const kept = cookiesForUpstream(headers.cookie);
    if (kept) headers.cookie = kept; else delete headers.cookie;
  }
  return headers;
}

/** The upstream's answer headers for the client: the gate's cookies taken out. */
function clientHeaders(upHeaders) {
  const headers = { ...upHeaders };
  if (headers['set-cookie'] !== undefined) {
    const kept = setCookiesFromUpstream(headers['set-cookie']);
    if (kept.length) headers['set-cookie'] = kept; else delete headers['set-cookie'];
  }
  return headers;
}

export function proxy(forward, req, res, upstreamPath) {
  const headers = upstreamHeaders(req.headers);
  delete headers['accept-encoding'];   // avoid double-encoding through the hop
  headers['x-forwarded-proto'] = req.socket.encrypted ? 'https' : 'http';
  headers['x-forwarded-host'] = req.headers.host || '';
  headers['x-forwarded-for'] = req.socket.remoteAddress || '';

  const teardown = () => {
    if (!upstream.destroyed) upstream.destroy();
    if (!res.destroyed) res.destroy();
  };

  const upstream = httpRequest({
    host: '127.0.0.1',
    port: forward.port,
    method: req.method,
    path: upstreamPath || req.url,
    headers,
  }, (up) => {
    // The client may have gone while the upstream was thinking. Nobody is
    // left to read this; an unread response is exactly the leak.
    if (res.destroyed) { upstream.destroy(); return; }
    // Upstream closed before its response was complete: say so to the client
    // by closing, instead of leaving a response that will never end.
    up.on('close', () => { if (!up.complete) teardown(); });
    up.on('error', () => { /* 'close' follows and does the work */ });
    try {
      res.writeHead(up.statusCode || 502, clientHeaders(up.headers));
    } catch {
      teardown();
      return;
    }
    pump(up, res, teardown);
  });

  // 'close' is the one event every client exit ends in: response finished,
  // connection closed or reset, request aborted mid-body, res.destroy(). If
  // the response did not finish, the upstream has no reader — destroy it. On a
  // clean finish the upstream socket has already gone back to the keep-alive
  // pool and this must leave it alone.
  res.on('close', () => {
    if (!res.writableFinished && !upstream.destroyed) upstream.destroy();
  });
  req.on('error', () => { /* res 'close' follows */ });

  upstream.on('error', (err) => {
    if (res.destroyed) return;                       // we destroyed it ourselves
    if (res.headersSent) { try { res.destroy(); } catch { /* ignore */ } return; }
    res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(
      `Nothing is answering on port ${forward.port}.\n\n`
      + `This hostname forwards to localhost:${forward.port} on the machine running Crundi. `
      + `Start whatever should be listening there, or remove the forward.\n\n`
      + `(${err.code || err.message})\n`
    );
  });

  // Same watchdog for the upload direction: an upstream that stops reading a
  // request body would otherwise hold the client's socket the same way.
  pump(req, upstream, teardown);
}

/**
 * Proxy a WebSocket upgrade.
 *
 * Without this every dev server's hot reload dies at the first hop, which is
 * exactly the thing you notice ten minutes later and blame on something else.
 *
 * As with proxy(), neither socket outlives the other: close, error, a refused
 * upgrade, a stall, or a peer that vanished without a FIN all end both.
 */
export function proxyUpgrade(forward, req, socket, head, upstreamPath) {
  const upstream = httpRequest({
    host: '127.0.0.1',
    port: forward.port,
    method: req.method,
    path: upstreamPath || req.url,
    headers: upstreamHeaders(req.headers),
  });

  let upSocket = null;
  let grace = null;
  const teardown = () => {
    if (grace) { clearTimeout(grace); grace = null; }
    if (!socket.destroyed) socket.destroy();
    if (upSocket && !upSocket.destroyed) upSocket.destroy();
    if (!upstream.destroyed) upstream.destroy();
  };

  // From the moment the server hands the socket over it has no listeners of
  // its own, so these have to exist before the upstream answers: an error here
  // would otherwise be uncaught, and a client that left early would leave the
  // upstream request waiting on nobody.
  socket.on('error', teardown);
  socket.on('close', teardown);

  upstream.on('upgrade', (upRes, sock, upHead) => {
    upSocket = sock;
    upSocket.on('error', teardown);
    upSocket.on('close', teardown);
    if (socket.destroyed) { teardown(); return; }

    // A WebSocket that says nothing gives TCP no reason to notice its peer is
    // gone. Keepalive probes turn a vanished phone into an error on the socket.
    try { socket.setKeepAlive(true, KEEPALIVE_MS); upSocket.setKeepAlive(true, KEEPALIVE_MS); } catch { /* ignore */ }

    const lines = [`HTTP/1.1 ${upRes.statusCode} ${upRes.statusMessage}`];
    for (const [k, v] of Object.entries(clientHeaders(upRes.headers))) {
      for (const one of [].concat(v)) lines.push(`${k}: ${one}`);
    }
    socket.write(lines.join('\r\n') + '\r\n\r\n');
    // upHead is the UPSTREAM's own first bytes — whatever arrived in the same
    // read as its 101. They belong to the client, so write them there. It was
    // socket.unshift(upHead), which put them on the client socket's READABLE
    // side: the pipe below then reflected the server's first packet straight
    // back at the server, and the client never saw it. A WebSocket server
    // rejects its own unmasked frame — "bad MASK" — and the failure reads as
    // an application bug. Only servers that speak immediately on upgrade hit
    // it (chisel, SSH-over-WS, WS-RPC, terminals); HMR stays silent until
    // spoken to, so this sat here looking fine.
    if (upHead?.length) socket.write(upHead);
    pump(upSocket, socket, teardown);
    pump(socket, upSocket, teardown);

    // pump() passes a FIN along. The far side should then close; one that
    // never does would hold both sockets half-open indefinitely.
    const halfClosed = () => {
      if (grace) return;
      grace = setTimeout(teardown, HALF_CLOSE_GRACE_MS);
      grace.unref?.();
    };
    socket.on('end', halfClosed);
    upSocket.on('end', halfClosed);
  });

  // Upstream refused to upgrade and sent an ordinary response instead. Destroy
  // the request too: its body is never read, and leaving it open is the leak.
  upstream.on('response', teardown);
  upstream.on('error', teardown);
  if (head?.length) upstream.write(head);
  upstream.end();
}
