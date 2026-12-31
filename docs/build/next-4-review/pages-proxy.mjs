#!/usr/bin/env node
/**
 * One origin made of two Crundis: the pages (/, /chat/<id>, the vendor files, What's new art)
 * from one, everything a page asks of the server (/api/*, the websockets) from the other.
 * For next-4.md F: "old server with new pages" and "new server with old pages".
 *
 *   node pages-proxy.mjs --listen <port> --pages <port> --api <port>
 *
 * Binds 127.0.0.1 only. Logs one line per request routed to stderr when VERBOSE=1.
 */
import http from 'node:http';
import net from 'node:net';

const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? Number(process.argv[i + 1]) : 0; };
const LISTEN = arg('--listen'), PAGES = arg('--pages'), API = arg('--api');
if (!LISTEN || !PAGES || !API) { console.error('usage: pages-proxy.mjs --listen <port> --pages <port> --api <port>'); process.exit(2); }

/** Is this a request of the server's (API, events, MCP), not a page or a file of the page? */
export const isApi = (path) => /^\/(api|ws|mcp|voice-ws|homepool|workers)(\/|$|\?)/.test(path);

const server = http.createServer((req, res) => {
  const to = isApi(req.url) ? API : PAGES;
  if (process.env.VERBOSE === '1') console.error(`${req.method} ${req.url} -> ${to === API ? 'api' : 'pages'}`);
  const up = http.request({ host: '127.0.0.1', port: to, method: req.method, path: req.url, headers: { ...req.headers, host: `127.0.0.1:${to}` } }, (r) => {
    res.writeHead(r.statusCode || 502, r.headers);
    r.pipe(res);
  });
  up.on('error', (e) => { if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end(`pages-proxy: ${e.message}`); });
  req.pipe(up);
});
// Websockets always go to the API side.
server.on('upgrade', (req, sock, head) => {
  const up = net.connect(API, '127.0.0.1', () => {
    const lines = [`${req.method} ${req.url} HTTP/${req.httpVersion}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${/^host$/i.test(req.rawHeaders[i]) ? `127.0.0.1:${API}` : req.rawHeaders[i + 1]}`);
    up.write(lines.join('\r\n') + '\r\n\r\n');
    if (head && head.length) up.write(head);
    sock.pipe(up).pipe(sock);
  });
  up.on('error', () => sock.destroy());
  sock.on('error', () => up.destroy());
});
server.listen(LISTEN, '127.0.0.1', () => console.error(`pages-proxy on 127.0.0.1:${LISTEN}: pages from ${PAGES}, API from ${API}`));
