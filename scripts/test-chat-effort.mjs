#!/usr/bin/env node
/**
 * test-chat-effort.mjs — effort, Ultracode, auto-compact and the context
 * meter of a running chat (docs/build/redesign-3.md, 2.3; capabilities
 * 'chat-effort', 'chat-ultracode', 'chat-autocompact', 'chat-context'), with a
 * stand-in `claude` (scripts/fake-claude.mjs):
 *   - effort and Ultracode send exactly apply_flag_settings (effortLevel /
 *     ultracode), read get_settings back and emit a meta event;
 *   - nextTurn while a turn runs; 400 for an unknown effort; 409 "Not
 *     available on this model" where Ultracode is not;
 *   - auto-compact without live (a phase 3 client, D2 of
 *     docs/build/redesign-4.md) is kept on the chat and its parked pane,
 *     answered from: 'next-start', nothing is sent and nothing launches
 *     with it (the live path is test-chat-autocompact-live.mjs);
 *   - context { tokens, window, compactAt } from get_context_usage, after the
 *     start and after a turn, never mid-turn;
 *   - the routes and the model's nextTurn (source).
 * On Windows the stand-in cannot run (a POSIX script): those parts are skipped, and said.
 *
 * Run: node scripts/test-chat-effort.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-effort-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
mkdirSync(join(tmp, 'projects', 'proj'), { recursive: true });
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(join(tmp, 'home'), { recursive: true });
process.env.FAKE_HOLD_MS = '1200';
process.env.FAKE_EFFORT_CAP = 'max:xhigh';
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV']) delete process.env[k];
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

{
  const web = read('src', 'webapp.js');
  ok(/\|permission-mode\|model\|effort\|ultracode\|autocompact\|/.test(web), 'route: effort, ultracode and autocompact are ui-session actions');
  ok(/action === 'effort' \? await claudeUi\.setEffort\(sid, body\.effort\)/.test(web) && /claudeUi\.setUltracode\(sid, !!body\.on\)/.test(web) && /claudeUi\.setAutocompact\(sid, body\.window === undefined \? body\.autocompact : body\.window, \{ live: body\.live === true \}\)/.test(web), 'route: each calls its own setter with the body of 2.3');
  ok(/return \{ ok: true, model: s\.model, \.\.\.\(busy\(s\) \? \{ nextTurn: true \} : \{\}\) \};/.test(read('src', 'claude-ui.js')), 'model: the answer gains nextTurn while working');
  ok(/if \(!live\) \{[\s\S]{0,400}?from: 'next-start'/.test(read('src', 'claude-ui.js')), 'autocompact: without live, the choice is only stored (D2); /autocompact is sent only with live: true');
}

if (process.platform === 'win32') {
  console.log('SKIP  the chat against the stand-in claude: it is a POSIX script. NOT verified on Windows.');
} else {
  const { installFakeClaude } = await import('./fake-claude.mjs');
  const fake = installFakeClaude(tmp, join(tmp, 'home'));
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const { createClaudeTerminals } = await import('../src/claude-terminals.js');
  const { createPanes } = await import('../src/panes.js');
  const { getProject } = await import('../src/project-store.js');
  const ui = createClaudeUiSessions({});
  const terms = createClaudeTerminals({});
  const panes = createPanes({
    dataDir: process.env.DATA_DIR, claudeTerminals: terms, claudeUi: ui, getProject,
    readTranscriptHistory: () => ({ messages: [] }), timeoutMinutes: () => 0, awayFor: () => false,
    terminalState: () => 'idle', onChange: () => {},
  });
  const c = await ui.create('proj', { title: 'Chat', sessionMode: 'new' });
  ok(c.ok, 'the chat starts (the stand-in claude)', JSON.stringify(c));
  const id = c.id;
  const metas = [];
  ui.on(id, (ev) => { if (ev.type === 'meta') metas.push(ev); });
  const snap = () => ui.history(id) || {};
  // After the start: settings and context are asked, before any turn.
  await until(() => snap().context && snap().effort);
  let h = snap();
  ok(h.effort === 'high' && h.ultracode === false && h.ultracodeAvailable === true && h.modelId === 'claude-opus-5-5', 'start: get_settings read: effort, Ultracode, its availability and the resolved model', JSON.stringify({ e: h.effort, u: h.ultracode, a: h.ultracodeAvailable, m: h.modelId }));
  ok(JSON.stringify(h.context) === JSON.stringify({ tokens: 136000, window: 1000000, compactAt: 967000, max: 1000000, source: 'model-default' }), 'context: { tokens, window, compactAt = maxTokens less the autocompact buffer, max, source }', JSON.stringify(h.context));
  const startCtl = fake.controls().map((x) => x.subtype);
  ok(startCtl.includes('get_settings') && startCtl.includes('get_context_usage'), 'start: asked with get_settings and get_context_usage', startCtl.join());
  ok(fake.controls().find((x) => x.subtype === 'get_context_usage').detail === 'summary', 'context: asked with detail: summary');

  // Effort.
  let n = fake.controls().length;
  let r = await ui.setEffort(id, 'low');
  const sent = fake.controls().slice(n);
  ok(r.ok && r.effort === 'low' && !r.nextTurn, 'effort: set while idle, no nextTurn', JSON.stringify(r));
  ok(sent[0] && sent[0].subtype === 'apply_flag_settings' && JSON.stringify(sent[0].settings) === '{"effortLevel":"low"}' && sent[1] && sent[1].subtype === 'get_settings', 'effort: exactly apply_flag_settings { effortLevel } then get_settings', JSON.stringify(sent));
  ok(metas.some((m) => m.effort === 'low'), 'effort: a meta event with it');
  // A rename is on the chat's own stream too (F78, capability 'chat-rename-meta').
  ui.rename(id, 'Renamed elsewhere');
  ok(metas.some((m) => m.title === 'Renamed elsewhere' && m.titleBy === 'person'), 'rename: a meta event with the title and who named it', JSON.stringify(metas.filter((m) => 'title' in m)));
  ok(/if \(typeof ev\.title === 'string'\) notifyMeta\(\{ title: ev\.title, titleBy: ev\.titleBy \|\| '' \}\);/.test(read('app', 'vendor', 'claude-chat.js')) && /'chat-rename-meta',/.test(read('src', 'client-version.js')),
    'rename: the chat view hands it to its host (onChatMeta), and the capability says so');
  r = await ui.setEffort(id, 'huge');
  ok(!r.ok && r.status === 400, 'effort: an unknown level is refused (400)');

  // Ultracode.
  n = fake.controls().length;
  r = await ui.setUltracode(id, true);
  ok(r.ok && r.ultracode === true && snap().ultracode === true, 'ultracode: on, read back', JSON.stringify(r));
  ok(JSON.stringify(fake.controls().slice(n)[0]) === JSON.stringify({ subtype: 'apply_flag_settings', settings: { ultracode: true } }), 'ultracode: exactly apply_flag_settings { ultracode: true }');
  ok(metas.some((m) => m.ultracode === true), 'ultracode: a meta event with it');
  r = await ui.setUltracode(id, false);
  ok(r.ok && r.ultracode === false, 'ultracode: off');

  // While a turn runs.
  ui.sendMessage(id, 'HOLD a while');
  await until(() => snap().state === 'working');
  const ctxAsks = fake.controls().filter((x) => x.subtype === 'get_context_usage').length;
  r = await ui.setEffort(id, 'max');
  ok(r.ok && r.nextTurn === true, 'effort: nextTurn while a turn runs', JSON.stringify(r));
  ok(r.effort === 'xhigh' && snap().effort === 'xhigh', 'effort: the level Claude Code reports is kept, not the one asked for (F62)', JSON.stringify({ r: r.effort, s: snap().effort }));
  r = ui.setModel(id, 'sonnet');
  ok(r.ok && r.nextTurn === true, 'model: nextTurn while a turn runs');
  await sleep(150);
  ok(fake.controls().filter((x) => x.subtype === 'get_context_usage').length === ctxAsks, 'context: never asked while a turn runs');
  await until(() => snap().state === 'idle');
  await until(() => fake.controls().filter((x) => x.subtype === 'get_context_usage').length > ctxAsks);
  ok(fake.controls().filter((x) => x.subtype === 'get_context_usage').length > ctxAsks, 'context: asked again after the turn\'s result');
  await until(() => snap().modelId === 'claude-sonnet-5-5');
  ok(snap().modelId === 'claude-sonnet-5-5', 'model: the resolved model follows a model change (get_settings asked again)');

  // A model without Ultracode.
  ui.setModel(id, 'haiku-4');
  await until(() => snap().ultracodeAvailable === false);
  r = await ui.setUltracode(id, true);
  ok(!r.ok && r.status === 409 && r.error === 'Not available on this model', 'ultracode: 409 "Not available on this model" where it is not', JSON.stringify(r));
  await until(() => snap().context && snap().context.window === 200000);
  ok(snap().context && snap().context.window === 200000, 'context: the window follows the model (Haiku 4.5: 200k)', JSON.stringify(snap().context));

  // Auto-compact without live (a phase 3 client): stored only.
  r = await ui.setAutocompact(id, 'nope');
  ok(!r.ok && r.status === 400, 'autocompact: a bad window is refused (400)');
  r = await ui.setAutocompact(id, 250000);
  ok(r.ok && r.autocompact === 250000 && r.from === 'next-start', 'autocompact: kept, from the next start', JSON.stringify(r));
  ok(metas.some((m) => m.autocompact === 250000), 'autocompact: a meta event with it');
  ok(!fake.wire().some((m) => /\/autocompact/.test(JSON.stringify(m))) && !fake.controls().some((x) => /autoCompact|autocompact/i.test(JSON.stringify(x))), 'autocompact: nothing is sent to the running chat');
  // Park it and bring it back: the record keeps the window, the launch does not carry it (phase 4).
  const launches = fake.launches().length;
  panes.snapshot();
  const parked = await panes.park(id, 'manual');
  ok(parked && parked.ok !== false, 'autocompact: the chat is parked', JSON.stringify(parked));
  const rec = JSON.parse(readFileSync(join(process.env.DATA_DIR, 'panes.json'), 'utf8'));
  const recOf = (rec.panes || {})[id];
  ok(recOf && recOf.opts && recOf.opts.autocompact === 250000, 'autocompact: the pane record keeps it', JSON.stringify(recOf && recOf.opts));
  const back = await panes.resume(id, 'new');
  ok(back && back.ok, 'autocompact: the pane comes back', JSON.stringify(back));
  await until(() => fake.launches().length > launches);
  const args = fake.launches().at(-1);
  ok(args && !args.includes('--autocompact'), 'autocompact: not given as --autocompact at the next launch (phase 4, D2)', JSON.stringify(args));
  panes.stop();
  ui.closeAll();
  terms.closeAll();
  await sleep(150);
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
