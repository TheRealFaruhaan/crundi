// The drawer's networks really apply (aeefa9cb): a tab on the Server
// network goes out through the app's proxy to the server (its requests
// counted by the proxy), back on Client it does not; a tab whose proxy could
// not be set never loads on this PC's network instead (it says why, offers
// Try again, and the page server sees nothing); the switch survives an app
// restart; the chat's tools do the same; a homepool network goes through its
// own proxy too.
//
// Needs a server the client sees as another machine (not localhost: else
// the Server network is this PC's own and no proxy is used). Run it with
// CRUNDI_TEST_SERVER on 127.0.0.2 through a relay (tools/stub-server.sh's
// port relayed); and CRUNDI_TEST_PROXY_FAIL=<a file path> (the browser host
// refuses a proxy while that file exists).

import http from 'node:http';
import { writeFileSync, rmSync } from 'node:fs';
import { dr, mcpOf, relaunch } from './drawer.mjs';

export async function run(T, t) {
  const server = new URL(T.SERVER).hostname;
  if (server === 'localhost' || server === '127.0.0.1' || server === '[::1]') {
    console.log('(networks: the server is this PC here, so the Server network uses no proxy: skipped; see the file\'s head)');
    return;
  }
  const FAIL = process.env.CRUNDI_TEST_PROXY_FAIL;
  const seen = [];
  const srv = http.createServer((req, res) => { seen.push(req.url); res.setHeader('Content-Type', 'text/html'); res.end(`<!doctype html><title>net ${req.url}</title>`); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  srv.unref();
  const P = `http://127.0.0.1:${srv.address().port}`;
  const D = (p) => dr(T, p);
  const tabOf = (p, id) => D(p).tabs.find((x) => x.id === id);
  const taken = (p) => T.D(p || {}).networks?.server?.taken || 0;
  // A wait for tab `id` that, failing, shows the tab and the proxies (the
  // failed check's state is cut short).
  const wait = async (what, id, f, ms) => {
    const p = await T.until(what, f, ms);
    if (!p) { const s = await T.state().catch(() => null); console.log('     tab', JSON.stringify(s && tabOf(s, id)), 'networks', JSON.stringify(s && T.D(s).networks)); }
    return p;
  };
  const mcp = mcpOf(T);
  if (!D(await T.state())?.open) await T.act('drawer', 'true');

  // A refused proxy first (the Server profile's first use): never direct.
  if (FAIL) {
    writeFileSync(FAIL, '1');
    const r = await T.act('new-tab', `${P}/blocked`, 'server');
    let p = await wait('a Server tab whose proxy is refused says so', r.id, (p) => tabOf(p, r.id)?.netFailed && /could not be set up/.test(tabOf(p, r.id)?.loadError || ''), 30000);
    await t.sleep(1500);
    t.check('…and its page was never fetched (not on this PC\'s network either)', !seen.includes('/blocked'), seen);
    t.check('…nor through the proxy', taken(await T.state()) === 0, T.D(await T.state()).networks);
    await T.snap('desktop', 'drawer-network-failed');
    rmSync(FAIL, { force: true });
    await T.act('net-retry', r.id);
    p = await wait('Try again: the proxy takes, the page loads through it', r.id, (p) => tabOf(p, r.id)?.title === 'net /blocked' && taken(p) > 0, 30000);
    t.check('…fetched once, now', seen.filter((u) => u === '/blocked').length === 1, seen);
    await T.act('close-tab', r.id);
  }

  // A Server tab: through the proxy; switched to Client: not.
  let p0 = await T.state();
  const r = await T.act('new-tab', `${P}/srv`, 'server');
  let p = await wait('a Server tab loads', r.id, (p) => tabOf(p, r.id)?.title === 'net /srv', 30000);
  t.check('…through the Server network\'s proxy', taken(p) > taken(p0), { before: T.D(p0).networks, after: T.D(p).networks });
  await T.act('pop', 'net');
  await T.act('pick', 'client');
  await T.until('switched to Client', (p) => tabOf(p, r.id)?.network === 'client');
  p0 = await T.state();
  await T.act('go', `${P}/cli`);
  p = await T.until('…loads on this PC', (p) => tabOf(p, r.id)?.title === 'net /cli', 30000);
  t.check('…not through the proxy', taken(p) === taken(p0), T.D(p).networks);
  await T.act('pop', 'net');
  await T.act('pick', 'server');
  p = await T.until('switched back to Server: the open tab at once, through the proxy', (p) => tabOf(p, r.id)?.network === 'server' && tabOf(p, r.id)?.title === 'net /cli' && taken(p) > taken(p0), 30000);

  // An app restart: the tab is still on Server, through the proxy.
  await relaunch(T, t);
  await T.act('drawer', 'true');
  p = await T.until('after a restart the tab is on Server and loads through its proxy', (p) => tabOf(p, r.id)?.network === 'server' && tabOf(p, r.id)?.title === 'net /cli' && taken(p) > 0, 40000);
  await T.act('close-tab', r.id);

  // From a chat: browser_drawer_open on Server, browser_tab_network.
  p0 = await T.state();
  let m = await mcp('browser_drawer_open', { url: `${P}/mcp`, network: 'server' });
  t.check('browser_drawer_open with network "server"', m.ok && /^drawer:/.test(m.key || ''), m);
  const key = m.key || 'drawer:none';
  p = await T.until('…a Server tab, through the proxy', (p) => tabOf(p, key.slice(7))?.network === 'server' && taken(p) > taken(p0), 30000);
  m = await mcp('browser_tab_network', { key, network: 'client' });
  t.check('browser_tab_network to Client', m.ok && m.network === 'client', m);
  p0 = await T.state();
  m = await mcp('browser_navigate', { key, url: `${P}/mcp2` });
  p = await T.state();
  t.check('…goes out on this PC', m.ok && taken(p) === taken(p0), { m, n: T.D(p).networks });
  await mcp('browser_close', { key });

  // Homepool: its own proxy (the drawer's homepool part sets the network up;
  // with no exit up, the proxy's own page says so: it went through it).
  const hp = T.D(await T.state()).hp?.offered?.[0]?.id;
  if (hp) {
    const h = await T.act('new-tab', `${P}/hp`, `hp:${hp}`);
    p = await T.until('a homepool tab goes through its own proxy', (p) => (T.D(p).networks?.[`hp:${hp}`]?.taken || 0) > 0 && !tabOf(p, h.id)?.netFailed, 30000);
    t.check('…never on this PC\'s network', !seen.includes('/hp'), seen);
    await T.act('close-tab', h.id);
  } else console.log('(networks: no homepool network offered here: its tab not checked)');
}
