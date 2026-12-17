#!/usr/bin/env node
/**
 * test-chat-times.mjs — when each thing in a chat was said
 * (docs/build/redesign-3.md, 2.4 and D17; capabilities 'chat-times' and
 * 'chat-working-since'):
 *   - history read from Claude Code's transcript takes each record's
 *     timestamp as `at` (user, text, thinking, tools, a compaction);
 *   - live entries carry `at` when emitted (with a stand-in claude);
 *   - workingSince: set when a chat starts working, in the state event
 *     (`since`), meta() and the chat list, cleared when it stops.
 * The live part needs the stand-in claude (a POSIX script): skipped on Windows, and said.
 *
 * Run: node scripts/test-chat-times.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-times-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
const proj = join(tmp, 'projects', 'proj');
mkdirSync(proj, { recursive: true });
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(join(tmp, 'home'), { recursive: true });
process.env.FAKE_HOLD_MS = '600';
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV']) delete process.env[k];
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };

const { readTranscriptHistory, createClaudeUiSessions } = await import('../src/claude-ui.js');

// ─── History from a transcript ───
{
  const uuid = '11111111-2222-3333-4444-555555555555';
  const dir = join(process.env.HOME, '.claude', 'projects', resolve(proj).replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(dir, { recursive: true });
  const T = (s) => `2026-12-14T09:0${s}:00.000Z`;
  const recs = [
    { type: 'user', timestamp: T(1), message: { role: 'user', content: 'Fix the build' } },
    { type: 'assistant', timestamp: T(2), message: { id: 'm1', role: 'assistant', content: [{ type: 'thinking', thinking: 'Looking.' }, { type: 'text', text: 'On it.' }] } },
    { type: 'assistant', timestamp: T(3), message: { id: 'm2', role: 'assistant', content: [{ type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'npm run build' } }] } },
    { type: 'user', timestamp: T(4), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'ok' }] } },
    { type: 'system', subtype: 'compact_boundary', timestamp: T(5) },
    { type: 'user', message: { role: 'user', content: 'No timestamp on this one' } },
  ];
  writeFileSync(join(dir, `${uuid}.jsonl`), recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const h = readTranscriptHistory(proj, uuid);
  const by = (k, t) => h.messages.find((m) => m.kind === k && (!t || m.text === t));
  ok(by('user', 'Fix the build').at === Date.parse(T(1)), 'transcript: a user message takes its record\'s timestamp');
  ok(by('thinking').at === Date.parse(T(2)) && by('assistant-text', 'On it.').at === Date.parse(T(2)), 'transcript: thinking and text take theirs');
  ok(by('tool').at === Date.parse(T(3)), 'transcript: a tool call takes its own (not its result\'s)');
  ok(by('notice').at === Date.parse(T(5)), 'transcript: a compaction notice too');
  ok(!('at' in by('user', 'No timestamp on this one')), 'transcript: a record without one gets no at (no guessed day)');
}

// ─── Live ───
if (process.platform === 'win32') {
  console.log('SKIP  live entries against the stand-in claude: it is a POSIX script. NOT verified on Windows.');
} else {
  const { installFakeClaude } = await import('./fake-claude.mjs');
  installFakeClaude(tmp, join(tmp, 'home'));
  const ui = createClaudeUiSessions({});
  const c = await ui.create('proj', { title: 'Chat', sessionMode: 'new' });
  ok(c.ok, 'the chat starts (the stand-in claude)');
  const states = [];
  ui.on(c.id, (ev) => { if (ev.type === 'state') states.push(ev); });
  await until(() => ui.meta(c.id).state === 'idle' && ui.history(c.id).effort);
  const before = Date.now();
  ui.sendMessage(c.id, 'HOLD then answer');
  await until(() => ui.meta(c.id).state === 'working');
  const m = ui.meta(c.id);
  ok(m.workingSince >= before && m.workingSince <= Date.now(), 'working: meta() carries workingSince', String(m.workingSince));
  const listed = ui.list().find((x) => x.id === c.id);
  ok(listed.workingSince === m.workingSince, 'working: and so does the chat list (the SSE state)');
  ok(states.some((e) => e.state === 'working' && e.since === m.workingSince), 'working: the state event says since', JSON.stringify(states));
  ok(ui.history(c.id).workingSince === m.workingSince, 'working: and the snapshot');
  await until(() => ui.meta(c.id).state === 'idle');
  ok(ui.meta(c.id).workingSince === 0 && states.at(-1).since === 0, 'idle: workingSince cleared');
  const msgs = ui.history(c.id).messages;
  const live = msgs.filter((e) => ['user', 'assistant-text', 'result'].includes(e.kind));
  ok(live.length >= 3 && live.every((e) => typeof e.at === 'number' && e.at >= before && e.at <= Date.now()), 'live: every entry carries at when emitted', JSON.stringify(live.map((e) => [e.kind, e.at])));
  ui.closeAll();
  await sleep(150);
}

{
  const src = readFileSync(join(root, 'src', 'claude-ui.js'), 'utf8').replace(/\r\n/g, '\n');
  ok(/function agentEntry\(s, a, entry\) \{\s*entry\.seq = nextSeq\(\);\s*if \(!entry\.at\) entry\.at = Date\.now\(\);/.test(src), 'subagents: their entries carry at too');
  const cv = readFileSync(join(root, 'src', 'client-version.js'), 'utf8');
  ok(/'chat-times',/.test(cv) && /'chat-working-since',/.test(cv), 'capabilities: chat-times, chat-working-since');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
