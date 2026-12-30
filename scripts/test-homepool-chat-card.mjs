#!/usr/bin/env node
/**
 * test-homepool-chat-card.mjs — homepool requests in the chat
 * (docs/build/redesign-3.md, 2.6; capability 'homepool-in-chat'):
 *   - the store tells its listeners when a request is added and decided, and
 *     keeps where it was decided (by);
 *   - a waiting homepool_request / browserAsk returns on the decision itself
 *     (no 1.5 s poll), approved or refused, wherever decided: it has its
 *     answer before a 0 ms timer set at the decision fires. (It was "within
 *     100 ms" on the clock, which a loaded machine moves: 3ce09ff7720bb492.);
 *   - a request from a chat becomes an entry in it, and a decision patches it
 *     (through request-decide with by 'chat', through the store, through
 *     approvals); waitingOn says "Waiting for you: homepool access" meanwhile;
 *   - the approvals inbox and its POST, the notification's words (source).
 * The chat part needs the stand-in claude (a POSIX script): skipped on Windows, and said.
 * Binds no ports (the homepool engine is not started).
 *
 * Run: node scripts/test-homepool-chat-card.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-hpcard-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
mkdirSync(join(tmp, 'projects', 'proj'), { recursive: true });
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(join(tmp, 'home'), { recursive: true });
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV']) delete process.env[k];
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(10); } return null; };
// Settled by the decision, not by a timer: [p] has its answer before a 0 ms timer set now fires.
// Order, not time, so a loaded machine cannot move it; a poll of any length answers on a timer.
const byDecision = (p) => new Promise((resolve) => { let done = false; p.then(() => { if (!done) { done = true; resolve(true); } }, () => {}); setTimeout(() => { if (!done) { done = true; resolve(false); } }, 0); });
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

const { createHomepoolService } = await import('../src/homepool-service.js');
const { chatToken } = await import('../src/chat-token.js');
const svc = createHomepoolService({ dataDir: join(tmp, 'hp'), basePort: 17700, publicUrl: () => '', notifyOwner: () => {}, log: () => {}, chatInfo: (id) => (id === 'chat-x' ? { title: 'Read the public posts', project: 'insta' } : null) });
svc.store.setSettings({ poolBridge: { enabled: false } });
const decide = (id, approve, extra = {}) => {
  const res = {};
  return svc.handleApi({ method: 'POST', url: '/api/homepool' }, res, '/api/homepool', {
    principal: { role: 'owner' }, readBody: async () => JSON.stringify({ action: 'request-decide', id, approve, ...extra }),
    json: (r, d) => { r.d = d; }, isOwner: (p) => p.role === 'owner',
  }).then(() => res.d);
};

// ─── The store's changes, and where it was decided ───
const heard = [];
svc.store.onChange((r, what) => heard.push([what, r.id, r.status, r.decidedBy || '']));
{
  const me = { sessionId: 'chat-x', project: 'insta', chatToken: chatToken('chat-x', 'insta') };
  // Approved through request-decide from the chat's card: the waiting call returns at once.
  let p = svc.mcp('homepool_request', { ...me, networks: ['home'], reason: 'read public posts' });
  await until(() => svc.store.requests().some((r) => r.status === 'pending'));
  const r1 = svc.store.requests().find((r) => r.status === 'pending');
  ok(heard.some(([w, id]) => w === 'added' && id === r1.id), 'store: an added request is told');
  let t0 = Date.now();
  const d1 = await decide(r1.id, true, { by: 'chat' });
  let first = await byDecision(p);
  let out = await p;
  let took = Date.now() - t0;
  ok(out.ok && out.status === 'approved' && first, `wait: the tool call returns on the decision, before any timer (${took} ms), approved`, JSON.stringify(out));
  ok(d1 && d1.ok !== false && d1.request && d1.request.decidedBy === 'chat', 'request-decide with by: chat is recorded as decided in the chat', JSON.stringify(d1));
  ok(heard.some(([w, id, st, by]) => w === 'decided' && id === r1.id && st === 'approved' && by === 'chat'), 'store: a decision is told, with by');
  ok(svc.store.requests().find((r) => r.id === r1.id).decidedBy === 'chat', 'Settings\' list shows it decided (and where)');
  // Refused through the store (as the approvals inbox does).
  const me2 = { sessionId: 'chat-y', project: 'insta', chatToken: chatToken('chat-y', 'insta') };
  p = svc.mcp('homepool_request', { ...me2, networks: ['home'], reason: 'x' });
  await until(() => svc.store.requests().some((r) => r.status === 'pending'));
  const r2 = svc.store.requests().find((r) => r.status === 'pending');
  t0 = Date.now();
  svc.store.decideRequest(r2.id, { approve: false, by: 'approvals' });
  first = await byDecision(p);
  out = await p;
  took = Date.now() - t0;
  ok(!out.ok && out.status === 'refused' && first, `wait: refusing returns refused on the decision, before any timer (${took} ms)`, JSON.stringify(out));
  ok(svc.store.requests().find((r) => r.id === r2.id).decidedBy === 'approvals', 'by: approvals');
  // request-decide without by: Settings.
  const me3 = { sessionId: 'chat-z', project: 'insta', chatToken: chatToken('chat-z', 'insta') };
  await svc.mcp('homepool_request', { ...me3, networks: ['home'], reason: 'y', wait: false });
  const r3 = svc.store.requests().find((r) => r.status === 'pending');
  await decide(r3.id, false);
  ok(svc.store.requests().find((r) => r.id === r3.id).decidedBy === 'settings', 'by: settings when the route does not say');
  ok(!/setTimeout\(res, 1500\)/.test(read('src', 'homepool-service.js')), 'no 1.5 s poll is left in the service');
  // The entry for a chat.
  const e = svc.chatEntryOf(svc.store.requests().find((r) => r.id === r1.id));
  ok(e.requestId === r1.id && e.status === 'approved' && e.req.kind === 'chat' && e.req.reason === 'read public posts' && e.networks.some((n) => n.id === 'home' && n.name) && e.decided.by === 'chat' && e.decided.key && Array.isArray(e.decided.key.networks),
    'entry: { requestId, req, networks, status, decided: { by, key } }', JSON.stringify(e));
}

// ─── In a live chat ───
if (process.platform === 'win32') {
  console.log('SKIP  the card in a live chat: the stand-in claude is a POSIX script. NOT verified on Windows.');
} else {
  const { installFakeClaude } = await import('./fake-claude.mjs');
  installFakeClaude(tmp, join(tmp, 'home'));
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const ui = createClaudeUiSessions({});
  // Wired as webapp.js wires it.
  svc.store.onChange((r) => { if (r && r.chatId && ui.has(r.chatId)) ui.emitHomepool(r.chatId, svc.chatEntryOf(r)); });
  const c = await ui.create('proj', { title: 'Chat', sessionMode: 'new' });
  await until(() => ui.meta(c.id) && ui.meta(c.id).state === 'idle');
  const me = { sessionId: c.id, project: 'proj', chatToken: chatToken(c.id, 'proj') };
  const p = svc.mcp('homepool_request', { ...me, networks: ['home'], reason: 'check the site from home' });
  const card = await until(() => (ui.history(c.id).messages || []).find((m) => m.kind === 'homepool'));
  ok(card && card.status === 'pending' && typeof card.at === 'number' && card.req.reason === 'check the site from home', 'chat: the request is an entry in the chat', JSON.stringify(card));
  const w = ui.history(c.id).waitingOn;
  ok(w && w.kind === 'homepool' && w.words === 'Waiting for you: homepool access' && w.target.entryId === card.id, 'chat: and the chat waits on it', JSON.stringify(w));
  await decide(card.requestId, true, { by: 'chat' });
  await p;
  const after = (ui.history(c.id).messages || []).filter((m) => m.kind === 'homepool');
  ok(after.length === 1 && after[0].status === 'approved' && after[0].decided.by === 'chat', 'chat: the decision patches the same entry', JSON.stringify(after));
  ok(ui.history(c.id).waitingOn === null, 'chat: and it waits on nothing any more');
  ui.closeAll();
  await sleep(150);
}

// ─── Settings › Homepool names the chat ('homepool-chat-title', F72) ───
{
  const ov = svc.overview();
  const known = (ov.requests || []).filter((r) => r.chatId === 'chat-x');
  const unknown = (ov.requests || []).filter((r) => r.chatId === 'chat-y');
  ok(known.length > 0 && known.every((r) => r.chatTitle === 'Read the public posts'), 'GET /api/homepool: a request carries its chat\'s title while the server knows the chat', JSON.stringify(known.map((r) => r.chatTitle)));
  ok(unknown.length > 0 && unknown.every((r) => !('chatTitle' in r)), 'and none for a chat it does not know (the id stays)');
  const keys = (ov.keys || []).filter((k) => k.kind === 'chat' && k.chatId === 'chat-x');
  ok(keys.length > 0 && keys.every((k) => k.chatTitle === 'Read the public posts'), 'a key for one chat carries its title too', JSON.stringify(keys.map((k) => k.chatTitle)));
  ok(/'homepool-chat-title',/.test(read('src', 'client-version.js')), 'capability: homepool-chat-title');
  const page = read('app', 'vendor', 'crundi-homepool.js');
  ok(/From ' \+ chatName\(r\)/.test(page) && !/From chat ' \+ esc\(String\(r\.chatId\)/.test(page), 'Settings › Homepool › Requests says which chat by its title, the id only without one');
  const kt = read('android', 'app', 'src', 'main', 'java', 'mv', 'obitech', 'crundi', 'ui', 'operations', 'Homepool.kt');
  ok(/chatName\(r\.chatTitle, r\.chatId\)/.test(kt) && /val chatTitle: String = ""/.test(read('android', 'app', 'src', 'main', 'java', 'mv', 'obitech', 'crundi', 'api', 'model', 'Homepool.kt')), 'and Android\'s Homepool screen does the same');
}

// ─── The inbox, the routes, the words (source) ───
{
  const web = read('src', 'webapp.js');
  ok(/source: 'homepool', sessionId: r\.chatId \|\| '', title: `Homepool: access for \$\{/.test(web), 'approvals: pending homepool requests listed as source homepool, titled "Homepool: access for <chat>"');
  ok(/if \(body\.source === 'homepool'\) \{[^]*?decideRequest\(String\(body\.id \|\| ''\), \{ approve: !!body\.approve, by: 'approvals' \}\)/.test(web), 'approvals: POST with source homepool decides it (by approvals)');
  ok(/if \(src === 'homepool'\) \{ try \{ homepool\.store\.decideRequest\(id, \{ approve: false, by: 'approvals' \}\)/.test(web), 'approvals: dismissing refuses it');
  ok(/homepool\.store\.onChange\(\(r\) => \{[^]*?claudeUi\.emitHomepool\(r\.chatId, homepool\.chatEntryOf\(r\)\)[^]*?broadcastApprovals\(\)/.test(web), 'server: a change reaches the chat and the inbox');
  ok((read('src', 'homepool-service.js').match(/Approve it in the chat, or in Homepool\./g) || []).length === 2, 'notification: "Approve it in the chat, or in Homepool", carrying the chat');
  ok(/'homepool-in-chat',/.test(read('src', 'client-version.js')), 'capability: homepool-in-chat');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
