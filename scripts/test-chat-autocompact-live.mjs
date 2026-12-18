#!/usr/bin/env node
/**
 * test-chat-autocompact-live.mjs — the model menu's Auto-compact row applying at once
 * (docs/build/redesign-4.md, 2.4, D2, D4, D5; capability 'chat-autocompact-live'), with a stand-in
 * `claude` (scripts/fake-claude.mjs) taught /autocompact as Claude Code 2.1.347 answers it (2.8):
 *   - live: true while idle sends exactly "/autocompact 300000" (and "auto"), answers from: 'now' with
 *     Claude Code's words (said) and emits meta { context, autocompact } with the new max and source;
 *   - while working: from: 'turn-end', sent after the turn ends, the last pick only;
 *   - no user entry, no result line, the cost line unchanged, one notice live; from history (a transcript
 *     of 2.1.347) the command and its stdout become one notice;
 *   - the auto-titler and the recap are not called for it (source);
 *   - a collaborator 403 (route), CLAUDE_CODE_AUTO_COMPACT_WINDOW 409;
 *   - without live: from: 'next-start' and nothing sent (D2).
 *   - typed /autocompact: one notice, held for a late initialize answer (F68), never sent as a prompt; with no
 *     such command in Claude Code, the 409 words.
 * Windows: the stand-in is a POSIX script, so the live parts are skipped there, and said.
 *
 * Run: node scripts/test-chat-autocompact-live.mjs
 */

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-ac-live-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
const projDir = join(tmp, 'projects', 'proj');
mkdirSync(projDir, { recursive: true });
const home = join(tmp, 'home');
mkdirSync(home, { recursive: true });
process.env.HOME = process.env.USERPROFILE = home;
process.env.CLAUDE_CONFIG_DIR = join(tmp, 'claude-config');
process.env.FAKE_HOLD_MS = '900';
delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT', 'CRUNDI_DEV']) delete process.env[k];
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });

let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

// ─── Routes and the side paths (source) ───
{
  const web = read('src', 'webapp.js');
  ok(/if \(action === 'autocompact' && isConfined\(principal\)\) return json\(res, \{ ok: false, error: 'Only the owner can change this' \}, 403\);/.test(web), 'route: a collaborator gets 403 "Only the owner can change this"');
  ok(/claudeUi\.setAutocompact\(sid, [^)]*\{ live: body\.live === true \}\)/.test(web), 'route: live only when the body says live: true');
  ok(!/\|autocompact\|/.test(read('src', 'access-policy.js')), 'policy: autocompact is off the collaborator\'s list');
  // The auto-titler runs from the message route only; the internal command never passes it.
  const titled = web.match(/autoTitler\.maybe\(/g) || [];
  ok(titled.length === 1 && /if \(sent && sent\.ok && !sent\.command && !isConfined\(principal\)\) autoTitler\.maybe\(sid, body\.text\);/.test(web), 'the auto-titler is called from the message route alone (never for the internal command)');
  const src = read('src', 'claude-ui.js');
  ok(/case 'result':\s*if \(s\.internalCommand && !msg\.num_turns && !msg\.duration_api_ms\) \{[^}]*return; \}[\s\S]{0,600}?if \(s\.internalLate && !msg\.num_turns && !msg\.duration_api_ms && AC_ANSWER\.test\(String\(msg\.result \|\| ''\)\)\) \{[\s\S]{0,300}?return; \}\s*\}\s*return handleResult\(s, msg\);/.test(src), 'the command\'s result never reaches handleResult, a late one neither (no result line, no cost, no recap, no turn-end listeners)');
  ok(/'chat-autocompact-live'/.test(read('src', 'client-version.js')), 'capability chat-autocompact-live is listed');
}

// ─── History: the command and its stdout are one notice ───
{
  const { readTranscriptHistory } = await import('../src/claude-ui.js');
  const tdir = join(home, '.claude', 'projects', resolve(projDir).replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(tdir, { recursive: true });
  const uuid = '99999999-9999-9999-9999-999999999999';
  // CRLF as git may check it out on Windows.
  writeFileSync(join(tdir, uuid + '.jsonl'), read('scripts', 'fixtures', 'autocompact-transcript-2.1.347.jsonl').replace(/\n/g, '\r\n'));
  const h = readTranscriptHistory(projDir, uuid);
  const msgs = (h && h.messages) || [];
  const notices = msgs.filter((m) => m.kind === 'notice');
  ok(notices.length === 2 && notices[0].text === 'Auto-compact window for Haiku 5.5 set to 250k tokens' && notices[0].command === 'autocompact', 'history: "/autocompact 250000" is one notice with Claude Code\'s words', JSON.stringify(notices));
  ok(notices[1].text === 'Auto-compact window for Haiku 5.5: 250k tokens (from settings)', 'history: the bare command\'s notice is its first line');
  ok(!msgs.some((m) => m.kind === 'user' && /autocompact|local-command/.test(m.text)), 'history: no user entry for the command or its caveat', JSON.stringify(msgs.filter((m) => m.kind === 'user')));
  ok(msgs.filter((m) => m.kind === 'user').length === 2, 'history: the person\'s own messages stay');
}

if (process.platform === 'win32') {
  console.log('SKIP  the live chat against the stand-in claude: it is a POSIX script. NOT verified on Windows.');
} else {
  const { installFakeClaude } = await import('./fake-claude.mjs');
  const fake = installFakeClaude(tmp, home);
  const { createClaudeUiSessions } = await import('../src/claude-ui.js');
  const ui = createClaudeUiSessions({});
  const c = await ui.create('proj', { title: 'Chat', sessionMode: 'new' });
  ok(c.ok, 'the chat starts (the stand-in claude)', JSON.stringify(c));
  const id = c.id;
  const events = [];
  ui.on(id, (ev) => events.push(ev));
  const snap = () => ui.history(id) || {};
  await until(() => snap().context && snap().state === 'idle');
  const sentCmds = () => fake.wire().map((m) => (typeof m.message.content === 'string' ? m.message.content : '')).filter((t) => t.startsWith('/autocompact'));
  const entries = () => snap().messages || [];
  const costBefore = snap().totalCostUsd || 0;

  // Without live: stored only (D2).
  let r = await ui.setAutocompact(id, 300000);
  ok(r.ok && r.from === 'next-start' && sentCmds().length === 0, 'no live: from next-start, nothing sent', JSON.stringify(r));

  // Idle, live.
  const n0 = entries().length;
  r = await ui.setAutocompact(id, 300000, { live: true });
  ok(r.ok && r.from === 'now' && r.autocompact === 300000, 'idle: from: now', JSON.stringify(r));
  ok(r.said === 'Auto-compact window for Opus 5.5 set to 300k tokens', 'idle: said is Claude Code\'s words', JSON.stringify(r.said));
  ok(JSON.stringify(sentCmds()) === JSON.stringify(['/autocompact 300000']), 'idle: exactly "/autocompact 300000" was sent', JSON.stringify(sentCmds()));
  ok(r.context && r.context.max === 300000 && r.context.source === 'settings' && r.context.compactAt === 267000, 'idle: the answer\'s context has the new window', JSON.stringify(r.context));
  ok(events.some((e) => e.type === 'meta' && e.context && e.context.max === 300000 && e.autocompact === 300000), 'idle: meta { context, autocompact } emitted');
  const added = entries().slice(n0);
  ok(added.length === 1 && added[0].kind === 'notice' && added[0].text === r.said && added[0].command === 'autocompact', 'idle: one notice entry, no user entry, no result line', JSON.stringify(added));
  ok((snap().totalCostUsd || 0) === costBefore, 'idle: the cost line is unchanged');
  ok(snap().state === 'idle', 'idle: the chat stays idle');

  r = await ui.setAutocompact(id, 'auto', { live: true });
  ok(r.ok && sentCmds().at(-1) === '/autocompact auto' && r.context.source === 'model-default', '"auto" is sent as "/autocompact auto"', JSON.stringify(r));
  r = await ui.setAutocompact(id, 50, { live: true });
  ok(!r.ok && r.status === 400, 'a window out of range is refused (400)');

  // Working: held to the turn's end, the last pick wins.
  const sentBefore = sentCmds().length;
  ui.sendMessage(id, 'HOLD this turn');
  await until(() => snap().state === 'working');
  const a = await ui.setAutocompact(id, 250000, { live: true });
  const b = await ui.setAutocompact(id, 400000, { live: true });
  ok(a.ok && a.from === 'turn-end' && b.ok && b.from === 'turn-end', 'working: from: turn-end', JSON.stringify([a, b]));
  ok(sentCmds().length === sentBefore, 'working: nothing sent mid-turn');
  await until(() => sentCmds().length > sentBefore, 8000);
  await until(() => snap().context && snap().context.max === 400000, 8000);
  await sleep(300);
  ok(JSON.stringify(sentCmds().slice(sentBefore)) === JSON.stringify(['/autocompact 400000']), 'working: after the turn, the last pick only', JSON.stringify(sentCmds().slice(sentBefore)));
  ok(snap().context && snap().context.max === 400000, 'working: the context follows', JSON.stringify(snap().context));
  const results = entries().filter((e) => e.kind === 'result');
  ok(results.length === 1, 'only the real turn drew a result line', String(results.length));
  ok(entries().filter((e) => e.kind === 'notice' && e.command === 'autocompact').length === 3, 'three notices for three commands');

  // The environment variable wins (2.8 item 3): refused before anything is sent.
  process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = '200000';
  const sent3 = sentCmds().length;
  r = await ui.setAutocompact(id, 300000, { live: true });
  ok(!r.ok && r.status === 409 && r.error === 'CLAUDE_CODE_AUTO_COMPACT_WINDOW is set and takes precedence. Unset it to change this setting.', 'env: 409 with Claude Code\'s words', JSON.stringify(r));
  ok(sentCmds().length === sent3, 'env: nothing sent');
  delete process.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW;

  // Typed by the person (F7, 2.4: it reads the same): one notice, no user entry, no result line, no turn,
  // the listeners told (Settings › Chats, parked cards); the auto-titler is skipped (the route's sent.command).
  const told = [];
  ui.onAutocompact((sid, v) => told.push([sid, v]));
  let n1 = entries().length;
  const sentT = sentCmds().length;
  const evT = events.length;
  r = ui.sendMessage(id, '/autocompact 600000');
  ok(r.ok && r.command === 'autocompact' && r.injected === false && r.from === 'now', 'typed: answered as the command', JSON.stringify(r));
  await until(() => snap().context && snap().context.max === 600000, 8000);
  await sleep(200);
  ok(JSON.stringify(sentCmds().slice(sentT)) === JSON.stringify(['/autocompact 600000']), 'typed: sent once, as typed', JSON.stringify(sentCmds().slice(sentT)));
  let addedT = entries().slice(n1);
  ok(addedT.length === 1 && addedT[0].kind === 'notice' && addedT[0].command === 'autocompact' && /600k/.test(addedT[0].text), 'typed: one notice, no user entry, no result line', JSON.stringify(addedT));
  ok(JSON.stringify(told) === JSON.stringify([[id, 600000]]), 'typed: the listeners are told', JSON.stringify(told));
  ok(snap().state === 'idle', 'typed: no turn');
  ok(events.slice(evT).some((e) => e.type === 'state' && e.state === 'idle'), 'typed: the page is told the chat is idle (it went busy on send)');
  n1 = entries().length;
  r = ui.sendMessage(id, '/autocompact');
  await until(() => entries().length > n1, 8000);
  await sleep(200);
  addedT = entries().slice(n1);
  ok(r.ok && addedT.length === 1 && addedT[0].kind === 'notice' && /from settings/.test(addedT[0].text) && told.length === 1, 'typed bare: Claude Code\'s status as one notice, nothing changed', JSON.stringify(addedT));
  {
    const web = read('src', 'webapp.js');
    ok(/if \(sent && sent\.ok && !sent\.command && !isConfined\(principal\)\) autoTitler\.maybe\(sid, body\.text\);/.test(web), 'typed: the auto-titler is not called for it (route)');
  }

  // F71: Claude Code's own forms ("500k", "1M", "250" as thousands) are read: sent as a size, the chat's value and
  // the listeners follow. A form Crundi does not read goes as typed, and its answer ("… set to 300k tokens") still tells them.
  const forms = [['500k', 500000], ['1M', 1000000], ['250', 250000], ['400000', 400000]];
  for (const [typed, want] of forms) {
    const toldN = told.length, sentN = sentCmds().length;
    r = ui.sendMessage(id, '/autocompact ' + typed);
    await until(() => told.length > toldN, 8000);
    await sleep(100);
    ok(r.ok && r.command === 'autocompact' && JSON.stringify(told.at(-1)) === JSON.stringify([id, want]) && sentCmds().slice(sentN)[0] === '/autocompact ' + want && snap().context.max === want,
      'F71: typed "' + typed + '" is ' + want + ': sent as the size, the listeners told', JSON.stringify([r, told.at(-1), sentCmds().slice(sentN)]));
  }
  {
    const toldN = told.length, sentN = sentCmds().length;
    r = ui.sendMessage(id, '/autocompact 300kt');
    await until(() => told.length > toldN, 8000);
    ok(sentCmds().slice(sentN)[0] === '/autocompact 300kt' && JSON.stringify(told.at(-1)) === JSON.stringify([id, 300000]), 'F71: a form Crundi does not read goes as typed, and "set to" in the answer tells the listeners', JSON.stringify([sentCmds().slice(sentN), told.at(-1)]));
    ok(events.some((e) => e.type === 'meta' && e.autocompact === 300000), 'F71: ...and the chat\'s value follows');
  }

  // F73: typed while a turn runs, held for its end: the answer says what is held (the page shows it, and the row).
  ui.sendMessage(id, 'HOLD this turn');
  await until(() => snap().state === 'working');
  r = ui.sendMessage(id, '/autocompact 500k');
  ok(r.ok && r.command === 'autocompact' && r.from === 'turn-end' && r.autocompact === 500000 && r.text === '/autocompact 500k', 'F73: typed during a turn: held, the answer carries the size and the words', JSON.stringify(r));
  await until(() => snap().state === 'idle' && snap().context && snap().context.max === 500000, 10000);
  ok(snap().context.max === 500000, 'F73: sent when the turn ends');
  await sleep(300);

  // A late answer (F6): after Crundi stopped waiting, still no result or cost line, and what it did shows.
  process.env.CRUNDI_AC_TIMEOUT_MS = '300';
  process.env.FAKE_AC_DELAY_MS = '900';
  const c2 = await ui.create('proj', { title: 'Late', sessionMode: 'new' });
  const id2 = c2.id;
  const snap2 = () => ui.history(id2) || {};
  await until(() => snap2().context && snap2().state === 'idle');
  const cost2 = snap2().totalCostUsd || 0;
  r = await ui.setAutocompact(id2, 300000, { live: true });
  ok(!r.ok && r.error === 'Claude Code did not answer in time', 'late: Crundi stops waiting', JSON.stringify(r));
  await until(() => (snap2().messages || []).some((e) => e.kind === 'notice' && e.command === 'autocompact'), 8000);
  await sleep(300);
  const m2 = snap2().messages || [];
  ok(!m2.some((e) => e.kind === 'result') && (snap2().totalCostUsd || 0) === cost2, 'late: no result line, no cost line', JSON.stringify(m2.map((e) => e.kind)));
  ok(m2.filter((e) => e.kind === 'notice' && e.command === 'autocompact').length === 1 && snap2().context.max === 300000, 'late: its notice and the new context', JSON.stringify(snap2().context));
  delete process.env.CRUNDI_AC_TIMEOUT_MS;
  delete process.env.FAKE_AC_DELAY_MS;

  // F72: a late answer that never comes leaves its tombstone, but another local command's lone result (/cost) is
  // that command's: a result as usual, never taken for the /autocompact answer.
  process.env.CRUNDI_AC_TIMEOUT_MS = '300';
  process.env.FAKE_AC_DELAY_MS = '60000';
  r = await ui.setAutocompact(id2, 600000, { live: true });
  ok(!r.ok && r.error === 'Claude Code did not answer in time', 'F72: Crundi stops waiting (the answer is far off)', JSON.stringify(r));
  delete process.env.FAKE_AC_DELAY_MS;
  const toldL = told.length;
  const n2 = (snap2().messages || []).length;
  ui.sendMessage(id2, '/cost');
  await until(() => (snap2().messages || []).slice(n2).some((e) => e.kind === 'result'), 8000);
  await sleep(200);
  const after = (snap2().messages || []).slice(n2);
  ok(after.some((e) => e.kind === 'result') && !after.some((e) => e.kind === 'notice' && e.command === 'autocompact'), 'F72: /cost\'s lone result goes through as usual, not as an auto-compact notice', JSON.stringify(after.map((e) => e.kind + ':' + (e.text || ''))));
  ok(told.length === toldL, 'F72: /cost\'s answer is not taken as the window being set: no listener told', JSON.stringify(told.slice(toldL)));
  delete process.env.CRUNDI_AC_TIMEOUT_MS;

  // A pick held for the turn's end is dropped when the chat ends (nothing sent into a dead chat).
  ui.sendMessage(id2, 'HOLD this turn');
  await until(() => snap2().state === 'working');
  r = await ui.setAutocompact(id2, 250000, { live: true });
  ok(r.ok && r.from === 'turn-end', 'held: from turn-end');
  const wire2 = fake.wire().length;
  ui.close(id2);
  await sleep(2000);
  ok(!fake.wire().slice(wire2).some((m) => typeof m.message.content === 'string' && m.message.content.startsWith('/autocompact')), 'held at exit: dropped, never sent');

  // A Claude Code without /autocompact (an older one, a PC's): refused, nothing sent, typed goes as typed (F5).
  process.env.FAKE_NO_AUTOCOMPACT = '1';
  const c3 = await ui.create('proj', { title: 'Old', sessionMode: 'new' });
  const id3 = c3.id;
  await until(() => (ui.history(id3) || {}).state === 'idle' && (ui.history(id3) || {}).context);
  const sent4 = sentCmds().length;
  r = await ui.setAutocompact(id3, 300000, { live: true });
  ok(!r.ok && r.status === 409 && r.error === 'This chat’s Claude Code has no /autocompact. Update Claude Code where the chat runs.', 'no command: 409 with its words', JSON.stringify(r));
  ok(sentCmds().length === sent4, 'no command: nothing sent');
  const wire3 = fake.wire().length;
  r = ui.sendMessage(id3, '/autocompact 300000');
  ok(!r.ok && r.status === 409 && r.error === 'This chat’s Claude Code has no /autocompact. Update Claude Code where the chat runs.', 'no command: typed is answered with the 409 words, two sentences with their full stops (F74)', JSON.stringify(r));
  ok(r.command === 'autocompact', 'no command: the answer says it was the command (the page keeps the words in the field and shows just the reason)', JSON.stringify(r));
  await sleep(300);
  ok(fake.wire().length === wire3, 'no command: typed is never sent as a prompt (F68)');
  delete process.env.FAKE_NO_AUTOCOMPACT;

  // F68: typed before Claude Code has answered initialize (a send from Peek right after the resume): held, then run
  // as the internal command once the answer lists it. Never sent as a prompt.
  const asPrompt = (from) => fake.wire().slice(from).filter((m) => Array.isArray(m.message.content) && m.message.content.some((c) => /\/autocompact/.test(c.text || '')));
  process.env.FAKE_INIT_DELAY_MS = '900';
  const c4 = await ui.create('proj', { title: 'Early', sessionMode: 'new' });
  const id4 = c4.id;
  const snap4 = () => ui.history(id4) || {};
  const ev4 = [];
  ui.on(id4, (e) => ev4.push(e));
  const w4 = fake.wire().length;
  r = ui.sendMessage(id4, '/autocompact 400000');
  ok(r.ok && r.command === 'autocompact' && r.injected === false, 'early: answered as the command while initialize is pending', JSON.stringify(r));
  await sleep(300);
  ok(fake.wire().length === w4, 'early: nothing sent before Claude Code has answered initialize');
  await until(() => (snap4().messages || []).some((e) => e.kind === 'notice' && e.command === 'autocompact'), 8000);
  await sleep(300);
  const sent5 = fake.wire().slice(w4).map((m) => (typeof m.message.content === 'string' ? m.message.content : '')).filter((t) => t.startsWith('/autocompact'));
  ok(JSON.stringify(sent5) === JSON.stringify(['/autocompact 400000']), 'early: then sent once, as the internal command', JSON.stringify(sent5));
  ok(asPrompt(w4).length === 0, 'early: never sent as a prompt');
  const m4 = snap4().messages || [];
  ok(!m4.some((e) => e.kind === 'user' || e.kind === 'result') && m4.filter((e) => e.kind === 'notice' && e.command === 'autocompact').length === 1, 'early: one notice, no user bubble, no result line', JSON.stringify(m4.map((e) => e.kind)));
  ok(snap4().context && snap4().context.max === 400000 && ev4.some((e) => e.type === 'state' && e.state === 'idle'), 'early: the new window, and the page is told the chat is idle', JSON.stringify(snap4().context));

  // ...and when the late answer says the command is not there: the 409 words as a notice, still nothing sent.
  process.env.FAKE_NO_AUTOCOMPACT = '1';
  const c5 = await ui.create('proj', { title: 'Early old', sessionMode: 'new' });
  const id5 = c5.id;
  const snap5 = () => ui.history(id5) || {};
  const w5 = fake.wire().length;
  r = ui.sendMessage(id5, '/autocompact 300000');
  ok(r.ok && r.command === 'autocompact', 'early, no command: held while initialize is pending', JSON.stringify(r));
  await until(() => (snap5().messages || []).some((e) => e.kind === 'notice' && e.command === 'autocompact'), 8000);
  await sleep(300);
  const n5 = (snap5().messages || []).filter((e) => e.kind === 'notice' && e.command === 'autocompact');
  ok(n5.length === 1 && n5[0].text === 'Auto-compact: This chat’s Claude Code has no /autocompact. Update Claude Code where the chat runs.', 'early, no command: the 409 words as one notice', JSON.stringify(n5));
  ok(fake.wire().length === w5 && !(snap5().messages || []).some((e) => e.kind === 'user'), 'early, no command: nothing sent, no user bubble');
  delete process.env.FAKE_NO_AUTOCOMPACT;
  delete process.env.FAKE_INIT_DELAY_MS;
  {
    const src = read('src', 'claude-ui.js');
    ok(/if \(changed && !s\.where\) for \(const cb of autocompactCbs\)/.test(src), 'a PC\'s chat does not re-broadcast the server\'s settings (source)');
  }

  ui.closeAll();
  await sleep(150);
}

// ─── F65: a parked chat's draft is its own alone (claude-chat.js chatDrafts, run as the page runs it) ───
{
  const src = readFileSync(join(root, 'app', 'vendor', 'claude-chat.js'), 'utf8');
  // A fresh page each time: the claims are page-lifetime.
  const page = (seed = {}) => {
    const m = new Map(Object.entries(seed));
    const store = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), key: (i) => [...m.keys()][i] || null, get length() { return m.size; } };
    const win = {};
    win.window = win;
    const noop = () => {};
    vm.runInContext(src, vm.createContext({ window: win, localStorage: store, navigator: { userAgent: '' }, setTimeout, clearTimeout, console,
      document: { addEventListener: noop, createElement: () => ({ style: {}, setAttribute: noop, appendChild: noop }), head: { appendChild: noop }, querySelector: () => null } }));
    const text = (k) => { const v = store.getItem(k); return v == null ? '' : (v.charAt(0) === '{' ? JSON.parse(v).v : v); };
    return { D: win.CrundiChat._drafts, store, text };
  };
  const P = 'crundi_chat_draft_p_proj';
  const rec = (v) => JSON.stringify({ v, t: Date.now() });
  // The workbench reloads with a parked chat that holds a Peek draft: its body restores it before it knows it is
  // parked. Nothing goes under the project, and a new chat of the project starts empty.
  let pg = page({ crundi_chat_draft_aaaa: rec('typed in gauge peek') });
  let pk = pg.D('aaaa', 'proj');
  ok(pk.restore() === 'typed in gauge peek' && pg.text(P) === '', 'F65: a parked body restores its own draft without writing the project\'s copy', pg.text(P));
  ok(pk.parked('typed in gauge peek') === 'typed in gauge peek', 'F65: it keeps its own draft once it knows it is parked');
  pk.save('typed in gauge peek, more');
  ok(pg.text('crundi_chat_draft_aaaa') === 'typed in gauge peek, more' && pg.text(P) === '', 'F65: typing in Peek saves under its own id only');
  ok(pg.D('bbbb', 'proj').restore() === '', 'F65: a new chat in the project does not take the Peek draft');
  // A chat that was live (its copy went under the project) and is now parked: the copy goes, its own stays.
  pg = page({ crundi_chat_draft_aaaa: rec('typed while live'), [P]: rec('typed while live') });
  pk = pg.D('aaaa', 'proj');
  pk.restore();
  pk.parked('typed while live');
  ok(pg.text(P) === '' && pg.text('crundi_chat_draft_aaaa') === 'typed while live', 'F65: a copy left under the project while live goes when the chat turns out parked');
  ok(pg.D('bbbb', 'proj').restore() === '', 'F65: ...so a new chat in the project starts empty');
  // A parked body that adopted the project's stranded draft at mount gives it back, untouched, to the next chat.
  pg = page({ [P]: rec('stranded by a restart') });
  pk = pg.D('aaaa', 'proj');
  ok(pk.restore() === 'stranded by a restart', 'F65: a body with no draft of its own adopts the project\'s at mount');
  ok(pk.parked('stranded by a restart') === '' && pg.text('crundi_chat_draft_aaaa') === '' && pg.text(P) === 'stranded by a restart', 'F65: parked, it gives it back: its field empties, the project\'s copy stays');
  ok(pg.D('cccc', 'proj').restore() === 'stranded by a restart', 'F65: ...and the next live chat of the project adopts it');
  // What the project copy is for still works: a restart renames a live chat, the new one takes the draft up.
  pg = page({ [P]: rec('half a message') });
  const live = pg.D('dddd', 'proj');
  ok(live.restore() === 'half a message', 'drafts: a live chat renamed by a restart adopts the project\'s draft');
  live.save('half a message, finished');
  ok(pg.text(P) === 'half a message, finished', 'drafts: and keeps the project\'s copy up to date');
  ok(pg.D('eeee', 'proj').restore() === '', 'drafts: a second chat does not take a draft another open chat holds');
  const cc = src.replace(/\r\n/g, '\n');
  ok(/draft = drafts\.restore\(\);/.test(cc) && /function saveDraft\(\) \{\s*try \{ drafts\.save\(input\.value\); \}/.test(cc) && /var keep = drafts\.parked\(input\.value\);/.test(cc), 'F65: the chat body uses chatDrafts for restore, save and parked');
}

// The row's words on the web (3.5), the same as Android's ModelSheetAutocompactTest (source checks).
{
  const cc = readFileSync(join(root, 'app', 'vendor', 'claude-chat.js'), 'utf8').replace(/\r\n/g, '\n');
  const has = (t) => cc.includes(t);
  ok(/c\.source === 'model-default' \|\| c\.source === 'experiment'/.test(cc), 'row: Auto when the source is model-default or experiment');
  ok(has("'Compacts on the next message'"), 'row: a size under the conversation says it compacts on the next message');
  ok(has("'Applies now, and becomes Claude Code\\'s setting for every ' + acModelWords() + ' chat and terminal'"), 'row: the closing line');
  ok(has("'Claude Code\\'s setting for every ' + acModelWords() + ' chat'"), 'row: the description');
  ok(has("return 'From the end of this turn'"), 'row: while working or a pick is held');
  ok(has("'Auto-compact ' + (v === 'auto' ? 'Auto' : sizeText(v)) + ' from the end of this turn'"), 'row: the turn-end toast');
  ok(has("'Only the owner can change this'") && has("'Set on the server by CLAUDE_CODE_AUTO_COMPACT_WINDOW'"), 'row: the unavailable words');
  ok(has("', raised by Claude Code from '"), 'meter: raised by Claude Code from');
  ok(/if \(d && d\.command === 'autocompact' && d\.from === 'turn-end'\) \{\s*heldCmd = String\(d\.text \|\| text\);[\s\S]{0,200}?cs\.acPending = d\.autocompact;/.test(cc) && /<b>Held<\/b> \\u00b7 until this turn ends/.test(cc) && /cs\.acPending = null; dropHeld\(\);/.test(cc), 'F73: a typed /autocompact held for the turn\'s end shows in the queued style, the row shows its size, both until its answer comes');
  ok(/var v = acPick\(\);\s*return v === 'auto' \? 'Auto' : v \? sizeText\(v\) : '';/.test(cc), 'F73: the row\'s value is the held size while one is held');
  ok(/if \(slot\) giveBack\(slot\); else putTextBack\(text\);/.test(cc) && /showAlert\(d\.command \? String\(d\.error \|\| 'The server refused it\.'\)/.test(cc), 'F74: a refused command keeps its words in the field, and the alert says just the reason, full stop kept (it fits two lines)');
  ok(/\/\/ Not known yet[^\n]*\n\s*return '';\s*\}/.test(cc) && /return v === 'auto' \? 'Auto' : v \? sizeText\(v\) : '';/.test(cc), 'row: no value while no context is known (no stored-value fallback)');
  ok(/if \(cs\.running && !cs\.sharedAsked\) \{ cs\.sharedAsked = true;[^\n]*loadShared\(false\)/.test(cc), 'a view mounted parked loads the capabilities and models once it shows a running chat (Peek, back in place)');
  ok(/if \(!x\.d \|\| !Object\.keys\(x\.d\)\.length\) \{ if \(SHARED\[key\] && SHARED\[key\]\.p === p\) delete SHARED\[key\]; \}/.test(cc), 'an empty answer (a parked view\'s read) is not cached for the page\'s other chats');
  ok(/if \(snap && src\.status === 'parked' && !cs\.parkedSeen\) \{ cs\.parkedSeen = true; draftParked\(\); \}/.test(cc), 'F65: the first parked snapshot tells the drafts');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
