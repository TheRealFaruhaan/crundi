#!/usr/bin/env node
/**
 * test-chat-defaults.mjs — what new chats start with (docs/build/redesign-3.md,
 * 2.2, D6 and O5; capability 'chat-defaults'): the record in
 * <dataDir>/chat-defaults.json (mode 0600), its values and refusals, a new
 * store reading what the last one saved, and the routes (owner only, an SSE
 * 'chat-defaults' event on a change).
 *
 * Run: node scripts/test-chat-defaults.mjs
 */

import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-defaults-'));
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(process.env.HOME, { recursive: true });
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

const D = await import('../src/chat-defaults.js');
const file = join(tmp, 'data', 'chat-defaults.json');
const store = D.createChatDefaults({ file });
ok(JSON.stringify(store.get()) === '{"permissionMode":"","autocompact":""}', 'nothing set: both empty (Claude Code\'s own setting)');
ok(!existsSync(file), 'nothing set: no file written until something is');

const heard = [];
store.onChange((r) => heard.push(r));
let r = store.set({ permissionMode: 'acceptEdits' });
ok(r.ok && r.permissionMode === 'acceptEdits' && r.autocompact === '', 'POST permissionMode: the record comes back', JSON.stringify(r));
ok(heard.length === 1 && heard[0].permissionMode === 'acceptEdits', 'a change is told (the route sends it as the SSE event)');
r = store.set({ autocompact: '400000' });
ok(r.ok && r.autocompact === 400000 && r.permissionMode === 'acceptEdits', 'POST autocompact: a number (as a string too), the other field kept');
r = store.set({ autocompact: 'auto' });
ok(r.ok && r.autocompact === 'auto', 'autocompact: auto');
r = store.set({ permissionMode: 'manual' });
ok(r.ok && r.permissionMode === 'default', 'permissionMode: "manual" (Claude Code 2.1.347\'s name) is stored as default');
for (const m of ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions', '']) {
  ok(store.set({ permissionMode: m }).permissionMode === m, `permissionMode: "${m}" taken`);
}
const before = JSON.stringify(store.get());
for (const bad of [{ permissionMode: 'yolo' }, { autocompact: 99999 }, { autocompact: 1000001 }, { autocompact: 'big' }, { autocompact: 250000.5 }, {}]) {
  const x = store.set(bad);
  ok(!x.ok && typeof x.error === 'string', 'refused: ' + JSON.stringify(bad), JSON.stringify(x));
}
ok(JSON.stringify(store.get()) === before, 'a refused change changes nothing');
const n = heard.length;
store.set(store.get());
ok(heard.length === n, 'the same record again: nobody is told');

store.set({ permissionMode: 'plan', autocompact: 300000 });
if (process.platform !== 'win32') ok((statSync(file).mode & 0o777) === 0o600, 'the file is the owner\'s alone (0600)', (statSync(file).mode & 0o777).toString(8));
else console.log('SKIP  file mode: Windows has no 0600');
const again = D.createChatDefaults({ file });
ok(JSON.stringify(again.get()) === '{"permissionMode":"plan","autocompact":300000}', 'a new store (a restart) reads what was saved');

ok(JSON.stringify(D.autocompactArgs(300000)) === '["--autocompact","300000"]' && JSON.stringify(D.autocompactArgs('auto')) === '["--autocompact","auto"]' && D.autocompactArgs('').length === 0, 'the launch flag: --autocompact <auto|tokens>, none when not set');
ok(D.AUTOCOMPACT_SIZES.join() === '200000,300000,400000,600000,800000,1000000', 'the sizes the clients offer (D13)');

// The routes.
const web = read('src', 'webapp.js');
const route = web.slice(web.indexOf("if (path === '/api/chat-defaults'"), web.indexOf("if (path === '/api/chat-models'"));
ok(/if \(isConfined\(principal\)\) return json\(res, \{ ok: false, error: 'Only the owner can change this' \}, 403\);/.test(route), 'route: owner only (403 for a collaborator), GET and POST');
ok(/if \(req\.method === 'GET'\) return json\(res, \{ ok: true, \.\.\.store\.get\(\) \}\);/.test(route), 'route: GET → { ok, permissionMode, autocompact }');
ok(/if \(!result\.ok\) return json\(res, result, 400\);/.test(route) && /broadcastOwnerSSE\('chat-defaults', store\.get\(\)\);/.test(route), 'route: POST refuses with 400, and sends the SSE chat-defaults event');
ok(/'chat-defaults',/.test(read('src', 'client-version.js')), 'capability: chat-defaults');

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
