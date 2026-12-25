#!/usr/bin/env node
/**
 * test-phase4-routes.mjs — phase 4's routes exercised on a real web app (docs/build/redesign-4.md 2.3, 2.5,
 * 6.1), in process, on 127.0.0.1 and a port the system picks, with homepool and the tunnel off:
 *   - GET /api/claude-autocompact: every model with its versioned name ('Opus 5.5') even when the list came
 *     from Claude Code with bare names (source 'claude'), its saved value and where it comes from;
 *   - POST saves into Claude Code's settings (a temp CLAUDE_CONFIG_DIR), answers the new list and sends the
 *     owner's pages the 'claude-autocompact' event; a bad value and an unknown model are 400;
 *   - a settings file that is not valid JSON: GET and POST answer 409 with the spec's words, and the file is
 *     left as it was;
 *   - GET /api/panes/<id>: a parked chat's row with its gauge (200), anything else 404 'This pane is not parked';
 *   - without a sign-in: 401.
 * A collaborator's 403 on these routes is held by the access policy (test-collaborator-access.mjs).
 * Never touches the real ~/.claude: HOME, USERPROFILE and CLAUDE_CONFIG_DIR are temp folders.
 *
 * Run: node scripts/test-phase4-routes.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-p4-routes-'));
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_)/.test(k)) delete process.env[k];
delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
process.env.DATA_DIR = join(tmp, 'data');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.DOTENV_PATH = join(tmp, 'env');
writeFileSync(process.env.DOTENV_PATH, '');
const home = join(tmp, 'home');
mkdirSync(home, { recursive: true });
process.env.HOME = process.env.USERPROFILE = home;
const cfg = join(tmp, 'claude-config');
process.env.CLAUDE_CONFIG_DIR = cfg;
process.env.PROJECTS_DIR = join(tmp, 'projects');
const projDir = join(tmp, 'projects', 'proj');
mkdirSync(projDir, { recursive: true });
process.env.HOMEPOOL_DISABLE = '1';
process.env.DISABLE_TUNNEL = '1';

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };

// Claude Code's own list, as the live server keeps it: bare names (F27).
writeFileSync(join(process.env.DATA_DIR, 'chat-models.json'), JSON.stringify({ savedAt: 1, models: [
  { id: 'fable', full: 'claude-fable-5-2', name: 'Fable', description: 'For your toughest challenges', efforts: [] },
  { id: 'opus', full: 'claude-opus-5-5', name: 'Opus', description: 'For complex work and everyday tasks', efforts: [] },
  { id: 'sonnet', full: 'claude-sonnet-5-5', name: 'Sonnet', description: 'Most efficient for simpler tasks', efforts: [] },
], limits: { 'claude-opus-5-5': { buffer: 33000, autoMax: 400000 } } }));

// A parked chat with a transcript where Claude Code keeps it.
const PANE = 'ab12ab12ab12ab12';
const UUID = '77777777-7777-7777-7777-777777777777';
const tdir = join(home, '.claude', 'projects', resolve(projDir).replace(/[^a-zA-Z0-9]/g, '-'));
mkdirSync(tdir, { recursive: true });
writeFileSync(join(tdir, UUID + '.jsonl'), [
  JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } }),
  JSON.stringify({ type: 'assistant', message: { model: 'claude-opus-5-5', role: 'assistant', content: [{ type: 'text', text: 'x' }], usage: { input_tokens: 10, cache_read_input_tokens: 123890, cache_creation_input_tokens: 0, output_tokens: 3 } } }),
].join('\r\n') + '\r\n');
writeFileSync(join(process.env.DATA_DIR, 'projects.json'), JSON.stringify({ proj: { path: projDir, name: 'Phase 4 test' } }));
writeFileSync(join(process.env.DATA_DIR, 'panes.json'), JSON.stringify({ v: 1, panes: {
  [PANE]: { id: PANE, project: 'proj', kind: 'ui', title: 'Parked', order: 0, sessionId: UUID, cwd: projDir, opts: {}, status: 'parked', parkedAt: Date.now() - 3600_000, reason: 'idle' },
} }));

const { config } = await import('../src/config.js');
config.tlsMode = 'off';
config.webPort = 0;
config.webHost = '127.0.0.1';
const { createWebApp } = await import('../src/webapp.js');
const app = createWebApp({ config, claudeTerminals: null, claudeUi: null, bot: null, mcpDispatch: async () => ({}), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const base = 'http://127.0.0.1:' + app.getPort();
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let token = '';
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let d = null;
  try { d = await r.json(); } catch { d = null; }
  return { status: r.status, d };
};

let r = await call('POST', '/api/auth/setup', { method: 'password', password: 'phase-4-routes-test' });
const owner = r.d && (r.d.token || r.d.accessToken) || '';
ok(!!owner, 'signed in as the owner (password set up)', JSON.stringify(r.d));
r = await call('GET', '/api/claude-autocompact');
ok(r.status === 401, 'without a sign-in: 401', String(r.status));
r = await call('GET', '/api/panes/' + 'ab12ab12ab12ab12');
ok(r.status === 401, 'without a sign-in: the pane is 401 too', String(r.status));
token = owner;

// ─── The owner's SSE, to see the event ───
const events = [];
const sse = http.get(base + '/api/events?token=' + encodeURIComponent(token), (res) => {
  res.setEncoding('utf8');
  let buf = '';
  res.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /^event: (.*)$/m.exec(blk); const da = /^data: (.*)$/m.exec(blk); if (ev) events.push({ event: ev[1], data: da ? da[1] : '' }); } });
});
sse.on('error', () => {});
await new Promise((res) => setTimeout(res, 300));

// ─── GET /api/claude-autocompact ───
r = await call('GET', '/api/claude-autocompact');
const names = (r.d && r.d.models || []).map((m) => m.name).join(', ');
ok(r.status === 200 && r.d.ok, 'GET: 200', JSON.stringify(r.d));
ok(names === 'Fable 5.2, Opus 5.5, Sonnet 5.5', 'GET: versioned names from a source-claude list (F27)', names);
const opus = (r.d.models || []).find((m) => m.id === 'opus') || {};
ok(opus.full === 'claude-opus-5-5' && opus.value === 'auto' && opus.from === 'none' && opus.window === 1000000, 'GET: a model\'s full id, saved value (none: Auto), source and window', JSON.stringify(opus));
ok(r.d.env === null && Array.isArray(r.d.sizes) && r.d.sizes.length > 0, 'GET: env and the sizes', JSON.stringify([r.d.env, r.d.sizes]));

// ─── POST ───
const before = events.length;
r = await call('POST', '/api/claude-autocompact', { model: 'opus', value: 300000 });
ok(r.status === 200 && r.d.ok && (r.d.models.find((m) => m.id === 'opus') || {}).value === 300000, 'POST: saved, the new list answered', JSON.stringify(r.d));
const saved = JSON.parse(readFileSync(join(cfg, 'settings.json'), 'utf8'));
ok(saved.modelSettings['claude-opus-5-5'].autoCompactWindow === 300000, 'POST: written to Claude Code\'s settings (its full id)', JSON.stringify(saved));
await new Promise((res) => setTimeout(res, 300));
const ev = events.slice(before).find((e) => e.event === 'claude-autocompact');
ok(!!ev && JSON.parse(ev.data).models.some((m) => m.id === 'opus' && m.value === 300000), 'POST: the owner\'s pages get the claude-autocompact event', JSON.stringify(events.slice(before).map((e) => e.event)));
r = await call('POST', '/api/claude-autocompact', { model: 'opus', value: 'auto' });
ok(r.status === 200 && JSON.parse(readFileSync(join(cfg, 'settings.json'), 'utf8')).modelSettings['claude-opus-5-5'].autoCompactWindow === 'auto', 'POST: Auto written as the string "auto"');
r = await call('POST', '/api/claude-autocompact', { model: 'opus', value: 12 });
ok(r.status === 400, 'POST: a bad value is 400', JSON.stringify(r));
r = await call('POST', '/api/claude-autocompact', { model: 'claude-mystery-9', value: 300000 });
ok(r.status === 400 && r.d.error === 'Unknown model', 'POST: an unknown model is 400', JSON.stringify(r));

// ─── A settings file that is not valid JSON (F3) ───
const bad = '{ "theme": "dark", oops }\n';
writeFileSync(join(cfg, 'settings.json'), bad);
r = await call('GET', '/api/claude-autocompact');
ok(r.status === 409 && r.d.invalid === true && r.d.error === 'Claude Code’s settings file is not valid JSON. Fix it on the server first.', 'invalid file: GET 409 with the words', JSON.stringify(r));
r = await call('POST', '/api/claude-autocompact', { model: 'opus', value: 300000 });
ok(r.status === 409 && r.d.error === 'Claude Code’s settings file is not valid JSON. Fix it on the server first.', 'invalid file: POST 409 with the words, not 400 Unknown model', JSON.stringify(r));
ok(readFileSync(join(cfg, 'settings.json'), 'utf8') === bad, 'invalid file: left as it was');
rmSync(join(cfg, 'settings.json'));

// ─── GET /api/panes/<id> ───
r = await call('GET', '/api/panes/' + PANE);
const g = r.d && r.d.pane && r.d.pane.gauge;
ok(r.status === 200 && r.d.ok && r.d.pane.id === PANE && r.d.pane.kind === 'parked', 'pane: a parked chat\'s row (200)', JSON.stringify(r.d));
ok(g && g.tokens === 123900 && g.model === 'claude-opus-5-5' && g.modelName === 'Opus 5.5' && g.window === 1000000 && g.compactAt === 367000, 'pane: its gauge, the versioned name, compactAt from Auto\'s learnt window', JSON.stringify(g));
ok(r.d.pane.long && r.d.pane.long.tokens === true, 'pane: long by size', JSON.stringify(r.d.pane.long));
ok(r.d.pane.projectName === 'Phase 4 test', 'pane: the project\'s display name, as /api/ui-sessions gives it (F58)', JSON.stringify(r.d.pane.projectName));
r = await call('GET', '/api/chat-models');
ok(r.status === 200 && r.d.source === 'claude' && r.d.models.map((m) => m.name).join(', ') === 'Fable 5.2, Opus 5.5, Sonnet 5.5', 'chat-models: versioned names from a source-claude list', JSON.stringify(r.d && r.d.models && r.d.models.map((m) => m.name)));
r = await call('GET', '/api/panes/cdcdcdcdcdcdcdcd');
ok(r.status === 404 && r.d.error === 'This pane is not parked', 'pane: one not parked is 404 with the words', JSON.stringify(r));

ok(!existsSync(join(home, '.claude', 'settings.json')), 'nothing written to the temp HOME\'s settings');
sse.destroy();
await app.stop();
console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
