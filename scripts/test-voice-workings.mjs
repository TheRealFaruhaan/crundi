#!/usr/bin/env node
/**
 * test-voice-workings.mjs — Cru's workings (phase 5, C2; capability
 * 'cru-workings'): every tool call of a turn is a step { tool, what, ok,
 * result, ms }, kept with the turn (memory index column workings), answered
 * by POST /api/voice/turn and GET /api/voice/history, and sent live as SSE
 * 'voice-step' (start, then end). Pure node; Windows-safe (temp HOME and
 * USERPROFILE, sources read with CRLF normalised).
 * Run: node scripts/test-voice-workings.mjs
 */
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'voice-workings-test-'));
process.env.DATA_DIR = join(dir, 'data');
process.env.HOME = dir;
process.env.USERPROFILE = dir;
mkdirSync(process.env.DATA_DIR, { recursive: true });

const { createVoiceAgent, runVoiceTool, describeStep, workingsOf, MAX_WORKINGS } = await import('../src/voice/agent.js');
const { splitTurn, createMemoryIndex } = await import('../src/voice/memory-index.js');
const vs = await import('../src/voice/settings.js');
const cv = await import('../src/client-version.js');

let failed = 0;
const ok = (c, m) => { if (c) console.log('PASS  ' + m); else { failed++; console.log('FAIL  ' + m); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const sig = (o = {}) => ({ pending: [], needsUnlock: false, phoneActions: [], close: false, acted: [], media: [], updates: [], workings: [], requestId: 'r1', ...o });
const fakeEmbedder = { embed: async () => null, status: 'off' };

try {
  // ─── runVoiceTool: a step per call ───
  {
    const s = sig();
    const live = [];
    s.onStep = (e) => live.push(e);
    const board = { name: 'get_kanban', run: async () => ({ ok: true, columns: ['Backlog', 'Doing'] }) };
    const bad = { name: 'service_control', run: async () => ({ ok: false, error: 'No such service' }) };
    const throws = { name: 'read_file', run: async () => { throw new Error('ENOENT'); } };
    const long = { name: 'read_chat', run: async () => 'x'.repeat(2000) };
    const pic = { name: 'view_widget', run: async () => ({ content: [{ type: 'image', data: 'AAAA', mimeType: 'image/png' }, { type: 'text', text: 'the widget' }] }) };
    await runVoiceTool(board, 'get_kanban', {}, s);
    await runVoiceTool(bad, 'service_control', { name: 'x', action: 'restart' }, s);
    await runVoiceTool(throws, 'read_file', { path: '/x' }, s);
    await runVoiceTool(long, 'read_chat', {}, s);
    await runVoiceTool(pic, 'view_widget', {}, s);
    await runVoiceTool(null, 'nope', {}, s);
    const w = workingsOf(s);
    ok(w.length === 6, 'a step for every call, the missing tool too');
    ok(w[0].tool === 'get_kanban' && w[0].what === 'Reading the board' && w[0].ok === true && /Backlog/.test(w[0].result) && typeof w[0].ms === 'number', 'a step: tool, Cru\'s words, ok, result, ms');
    ok(w[1].ok === false && w[2].ok === false && /ENOENT/.test(w[2].result) && w[5].ok === false, 'a failed call, a thrown one and a missing tool are failed steps');
    ok(w[3].result.length === 400, 'the result is cut to 400 characters');
    ok(/^\(picture\)/.test(w[4].result) && /the widget/.test(w[4].result), 'a picture is "(picture)"');
    ok(!('i' in w[0]), 'the answer carries no internal index');
    const starts = live.filter((e) => 'what' in e); const ends = live.filter((e) => 'ok' in e);
    ok(starts.length === 6 && ends.length === 6 && live[0].i === 0 && 'what' in live[0] && 'ok' in live[1] && live[1].i === 0, 'live: start then end, in order, per step');
    ok(describeStep('send_to_chat', { text: 'hello' }) === 'Sent "hello" to the chat' && describeStep('some_new_tool') === 'Some new tool', 'an action and an unknown tool in words');
  }
  // The cap: 40, then "and N more".
  {
    const s = sig();
    const t = { name: 'list_projects', run: async () => 'p' };
    for (let i = 0; i < 52; i++) await runVoiceTool(t, 'list_projects', {}, s);
    const w = workingsOf(s);
    ok(w.length === MAX_WORKINGS + 1 && MAX_WORKINGS === 40 && w[40].what === 'and 12 more', 'at most 40 steps, then "and 12 more"');
  }
  // A screen with no workings list (an older caller): nothing recorded, nothing breaks.
  {
    const s = sig(); delete s.workings;
    const r = await runVoiceTool({ name: 'x', run: async () => 'ok' }, 'x', {}, s);
    ok(r.content === 'ok' && workingsOf(s).length === 0, 'signals without workings: the call works as before');
  }

  // ─── A turn: answered, kept, cancelled ───
  vs.updateSettings({ anthropicKey: 'sk-test', model: 'claude-haiku-5-5' });
  {
    const script = [
      { stop_reason: 'tool_use', usage: {}, content: [{ type: 'tool_use', id: 't1', name: 'get_kanban', input: {} }, { type: 'tool_use', id: 't2', name: 'say_now', input: { text: 'Looking.' } }] },
      { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: 'Two cards, Sir.' }] },
    ];
    const tools = [
      { name: 'get_kanban', description: '', input_schema: { type: 'object' }, run: async () => ({ ok: true, cards: 2 }) },
      { name: 'say_now', description: '', input_schema: { type: 'object' }, run: async () => ({ ok: true, heard: 'said', update: { speak: 'Looking.' } }) },
    ];
    const remembered = []; const live = [];
    const agent = createVoiceAgent({ tools, client: () => ({ messages: { create: async () => script.shift() } }), onTurnDone: (t) => remembered.push(t), onStep: (e) => live.push(e) });
    const r = await agent.turn('what is on the board', { requestId: 'q7' });
    ok(r.ok && Array.isArray(r.workings) && r.workings.length === 2 && r.workings[0].tool === 'get_kanban' && r.workings[1].tool === 'say_now', 'the turn\'s answer carries its workings, say_now listed as a step');
    ok(!/Looking/.test(r.workings[1].result), 'say_now\'s words are not repeated in its step');
    ok(remembered[0] && remembered[0].workings.length === 2, 'onTurnDone carries the workings');
    ok(live.length === 4 && live.every((e) => e.requestId === 'q7'), 'voice-step events name the request');
  }
  {
    let release;
    const gate = new Promise((r) => { release = r; });
    const script = [
      { stop_reason: 'tool_use', usage: {}, content: [{ type: 'tool_use', id: 't1', name: 'send_to_chat', input: { text: 'hi' } }] },
      { stop_reason: 'end_turn', usage: {}, content: [{ type: 'text', text: 'Done.' }] },
    ];
    const tools = [{ name: 'send_to_chat', description: '', input_schema: { type: 'object' }, run: async () => { await gate; return { ok: true }; } }];
    const agent = createVoiceAgent({ tools, client: () => ({ messages: { create: async () => script.shift() } }) });
    const p = agent.turn('send hi', { requestId: 'c1' });
    await sleep(10);
    agent.cancel();
    release();
    const r = await p;
    ok(r.cancelled && Array.isArray(r.workings) && r.workings.length === 1 && r.workings[0].tool === 'send_to_chat', 'a cancelled turn keeps the steps it did');
  }

  // ─── Kept: the memory index ───
  {
    const old = join(dir, 'old');
    mkdirSync(old, { recursive: true });
    // A database from before phase 5: no workings column.
    const db = new DatabaseSync(join(old, 'index.db'));
    db.exec('CREATE TABLE entries (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref TEXT, at INTEGER NOT NULL, project TEXT, text TEXT NOT NULL, vec BLOB, media TEXT, updates TEXT)');
    db.prepare("INSERT INTO entries (kind, at, text) VALUES ('turn', 1000, 'Owner: hello\nCru: Hello, Sir.')").run();
    db.close();
    const idx = createMemoryIndex({ dir: old, embedder: fakeEmbedder });
    idx.add('turn', 'Owner: the board\nCru: Two cards.', { at: 2000, workings: [{ tool: 'get_kanban', what: 'Reading the board', ok: true, result: 'cards: 2', ms: 12 }] });
    const turns = idx.turns({});
    ok(turns.length === 2, 'an old database gains the column and keeps its turns');
    ok(turns[0].workings && turns[0].workings[0].what === 'Reading the board' && turns[0].workings[0].ms === 12, 'a turn\'s workings are kept and read back');
    ok(!('workings' in turns[1]), 'an old turn has no workings');
    idx.close();
    const t = splitTurn({ id: 1, at: 1, text: 'Owner: a\nCru: b', workings: '[{"tool":"x","what":"X","ok":false,"result":"","ms":1}]' });
    ok(t.workings && t.workings[0].ok === false, 'splitTurn returns workings when present');
    ok(!('workings' in splitTurn({ id: 1, at: 1, text: 'Owner: a\nCru: b', workings: 'not json' })), 'unreadable workings are left out');
  }

  // ─── Served (source checks on webapp.js) and listed ───
  {
    const web = read('../src/webapp.js');
    ok(/onStep: \(e\) => \{ try \{ broadcastOwnerSSE\('voice-step', e\)/.test(web), 'voice-step goes to the owner\'s pages only');
    ok(/path === '\/api\/voice\/history'[\s\S]{0,400}voiceMemory\.turns/.test(web) && /remember\(\{ said, speak = '', show = '', device = '', media = null, updates = null, workings = null/.test(read('../src/voice/memory.js')), 'history turns come from the index, which carries workings');
    const cli = read('../src/voice/agent-cli.js');
    ok(/workings: \[\]/.test(cli) && /workingsOf\(turnSignals\)/.test(cli) && /onStep = null/.test(cli), 'the Claude Code brain records and answers workings too');
    ok(cv.CAPABILITIES.includes('cru-workings'), 'cru-workings is in CAPABILITIES');
  }
} finally {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
