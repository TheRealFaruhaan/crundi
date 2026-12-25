#!/usr/bin/env node
/**
 * test-kanban-card-run.mjs — a kanban card's run on a real web app (docs/build/redesign-7a.md 1.5.4,
 * capability 'kanban-card-run', UAT 7a WC-29), in process, on 127.0.0.1 and a port the system picks,
 * with homepool and the tunnel off. No Claude is spawned: the run is a journal on disk that a
 * restart brings back as crashed.
 *   - GET /api/kanban: the card a run started carries { id, short, status, line, tone }; the run's
 *     short id is the one the server gives everywhere (r1); a card no run started carries no run;
 *   - the run changing (Stop) sends the board the 'kanban' event for its project, and the card's
 *     run then reads stopped.
 * Never touches the real ~/.claude: HOME, USERPROFILE and CLAUDE_CONFIG_DIR are temp folders.
 *
 * Run: node scripts/test-kanban-card-run.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import http from 'node:http';

const tmp = mkdtempSync(join(tmpdir(), 'crundi-card-run-'));
for (const k of Object.keys(process.env)) if (/^(TELEGRAM|CLOUDFLARE|CF_|CRUNDI_)/.test(k)) delete process.env[k];
process.env.DATA_DIR = join(tmp, 'data');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.DOTENV_PATH = join(tmp, 'env');
writeFileSync(process.env.DOTENV_PATH, '');
const home = join(tmp, 'home');
mkdirSync(home, { recursive: true });
process.env.HOME = process.env.USERPROFILE = home;
process.env.CLAUDE_CONFIG_DIR = join(tmp, 'claude-config');
process.env.PROJECTS_DIR = join(tmp, 'projects');
process.env.FACTORY_WORKTREES_DIR = join(tmp, 'worktrees');
const projDir = join(tmp, 'projects', 'proj');
mkdirSync(projDir, { recursive: true });
process.env.HOMEPOOL_DISABLE = '1';
process.env.DISABLE_TUNNEL = '1';

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

writeFileSync(join(process.env.DATA_DIR, 'projects.json'), JSON.stringify({ proj: { path: projDir, name: 'Card run test' } }));

// Two cards; the first started a run (its kanban trigger), the second did not.
const kanban = await import('../src/kanban-store.js');
const carded = kanban.addTask('proj', { title: 'Dark mode', status: 'todo' });
const plain = kanban.addTask('proj', { title: 'Nothing started', status: 'backlog' });
const cardId = (carded.task || carded).id, plainId = (plain.task || plain).id;
ok(!!cardId && !!plainId, 'two cards on the board', JSON.stringify([carded, plain]));

// The run: started by the card, begun, then Crundi went away (no stop): it comes back crashed.
const { JOURNAL_VERSION } = await import('../src/factory-journal.js');
const { normalizeFactory } = await import('../src/factory-model.js');
const { standard } = await import('./factory-fixtures.mjs');
const RUN = 'run_cardtest01';
const t0 = Date.now() - 10 * 60_000;
const events = [
  { type: 'start', v: JOURNAL_VERSION, id: RUN, project: 'proj', factory: normalizeFactory(standard()), task: 'Dark mode', cr: null,
    trigger: { id: 'trg_t', name: 'Card to To do', source: 'card "Dark mode"', cardId },
    factoryId: 'f_std', factoryVersion: 1,
    wt: { repo: projDir, root: join(tmp, 'worktrees', RUN), path: join(tmp, 'worktrees', RUN, 'main'), branch: 'factory/dark-mode', parentBranch: 'dev', baseCommit: '', dirty: false },
    at: new Date(t0).toISOString() },
  { type: 'begin', at: new Date(t0 + 1000).toISOString() },
];
mkdirSync(join(process.env.DATA_DIR, 'factory-runs', RUN), { recursive: true });
writeFileSync(join(process.env.DATA_DIR, 'factory-runs', RUN, 'events.jsonl'), events.map((e) => JSON.stringify(e)).join('\n') + '\n');

const { config } = await import('../src/config.js');
config.tlsMode = 'off';
config.webPort = 0;
config.webHost = '127.0.0.1';
const { createClaudeUiSessions } = await import('../src/claude-ui.js');
const { createWebApp } = await import('../src/webapp.js');
const claudeUi = createClaudeUiSessions({});
const app = createWebApp({ config, claudeTerminals: null, claudeUi, bot: null, mcpDispatch: async () => ({}), serverLogs: [], onServerLog: () => {}, getChatId: () => null, setChatId: () => {} });
await app.start(0);
const base = 'http://127.0.0.1:' + app.getPort();
let sse = null;
const done = (code) => { try { sse && sse.destroy(); } catch { /* gone */ } try { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* a temp folder */ } process.exit(code); };

let token = '';
const call = async (method, path, body) => {
  const r = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let d = null;
  try { d = await r.json(); } catch { d = null; }
  return { status: r.status, d };
};

try {
  let r = await call('POST', '/api/auth/setup', { method: 'password', password: 'card-run-route-test' });
  token = (r.d && (r.d.token || r.d.accessToken)) || '';
  ok(!!token, 'signed in as the owner', JSON.stringify(r.d));

  const got = [];
  sse = http.get(base + '/api/events?token=' + encodeURIComponent(token), (res) => {
    res.setEncoding('utf8');
    let buf = '';
    res.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n\n')) >= 0) { const blk = buf.slice(0, i); buf = buf.slice(i + 2); const ev = /^event: (.*)$/m.exec(blk); const da = /^data: (.*)$/m.exec(blk); if (ev) got.push({ event: ev[1], data: da ? da[1] : '' }); } });
  });
  sse.on('error', () => {});
  await sleep(300);

  r = await call('GET', '/api/kanban?project=proj');
  const tasks = (r.d && r.d.board && r.d.board.tasks) || [];
  const card = tasks.find((t) => t.id === cardId), other = tasks.find((t) => t.id === plainId);
  ok(r.status === 200 && card && card.run, 'GET /api/kanban: the card the run started carries its run', JSON.stringify(r.d));
  ok(card && card.run && card.run.id === RUN && card.run.short === 'r1' && card.run.status === 'crashed' && typeof card.run.line === 'string' && card.run.line && typeof card.run.tone === 'string', 'the card\'s run: { id, short r1, status, line, tone }', JSON.stringify(card && card.run));
  ok(other && !('run' in other), 'a card no run started carries no run field', JSON.stringify(other));
  r = await call('GET', '/api/factory-runs?project=proj');
  const listed = JSON.stringify(r.d || {});
  ok(listed.includes('"short":"r1"'), 'the run list gives the same short id', listed.slice(0, 300));

  const before = got.length;
  r = await call('POST', '/api/factory-runs', { action: 'stop', id: RUN });
  ok(r.status === 200 && r.d && r.d.ok, 'Stop the run', JSON.stringify(r.d));
  await sleep(400);
  const told = got.slice(before).filter((e) => e.event === 'kanban').map((e) => { try { return JSON.parse(e.data); } catch { return {}; } });
  ok(told.some((d) => d.project === 'proj'), 'the run changing sends its board the kanban event', JSON.stringify(got.slice(before).map((e) => e.event)));
  r = await call('GET', '/api/kanban?project=proj');
  const after = ((r.d && r.d.board && r.d.board.tasks) || []).find((t) => t.id === cardId);
  ok(after && after.run && after.run.status === 'stopped' && after.run.short === 'r1', 'and the card\'s run now reads stopped, the same r1', JSON.stringify(after && after.run));
} catch (err) {
  ok(false, 'the test ran', err && err.stack);
}
console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
done(failed ? 1 : 0);
