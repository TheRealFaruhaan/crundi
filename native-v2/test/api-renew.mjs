#!/usr/bin/env node
// The suites' own HTTP API (lib.mjs client()) renews its access token once on a 401, as the client
// renews its own. An access token lives 15 minutes; the operations suite on a busy machine ran longer,
// and from the settings section on every call of its own was "Unauthorized" (cru, skills, lifetimes).
// Against a stub of the server's sign-in (127.0.0.1, a port the system picks): no client, no Xvfb.
//
//   dbus-run-session -- node native-v2/test/api-renew.mjs
import { createServer } from 'node:http';
import * as t from './lib.mjs';

const live = new Set(['a1']);
const refresh = new Map([['r1', 'a2']]);
let renewals = 0;
const srv = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const send = (code, v) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(v)); };
    if (req.url === '/api/auth/refresh') {
      const next = refresh.get(JSON.parse(body || '{}').refreshToken);
      if (!next) return send(401, { ok: false, error: 'Invalid refresh token' });
      renewals++;
      refresh.clear(); refresh.set('r2', 'a3');
      live.add(next);
      return send(200, { ok: true, token: next, refreshToken: 'r2' });
    }
    const tok = (req.headers.authorization || '').replace(/^Bearer /, '');
    if (!live.has(tok)) return send(401, { error: 'Unauthorized' });
    send(200, { ok: true, as: tok });
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;

const api = t.client(`http://127.0.0.1:${port}`);
api.setToken('a1', 'r1');
let r = await api.http('GET', '/api/status');
t.check('a call with a live token goes through, nothing renewed', r.status === 200 && r.body.as === 'a1' && renewals === 0, r);
live.delete('a1');   // its 15 minutes are up
r = await api.http('GET', '/api/status');
t.check('once it has expired, the call is renewed and goes through', r.status === 200 && r.body.as === 'a2' && renewals === 1, r);
t.check('the session object is the renewed one (T.session reads it)', api.session.token === 'a2' && api.session.refreshToken === 'r2', api.session);
r = await api.http('GET', '/api/status', null, 'someone-else');
t.check('a call with a token of its own is not renewed', r.status === 401 && renewals === 1, r);
r = await api.http('POST', '/api/auth/password', {});
t.check('nor a sign-in call', renewals === 1, renewals);
live.delete('a2');
refresh.clear();
r = await api.http('GET', '/api/status');
t.check('a refresh token that is no good: the 401 is what the caller gets', r.status === 401 && api.session.token === 'a2', r);
// A token set alone (a sign-in's, a stub's) keeps no older refresh token beside it: renewing from that
// spent one is what the server takes for a stolen token (F14).
api.setToken('a9', 'r9');
api.setToken('b1');
t.check('setToken with a token alone keeps no older refresh token', api.session.token === 'b1' && api.session.refreshToken === '', api.session);
t.check('…so a 401 then is not renewed from it', (await api.renew()) === false && renewals === 1, renewals);
srv.close();
const { passed, failed } = t.counts();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
