#!/usr/bin/env node
/**
 * test-chat-ended-turn.mjs — a chat that ends in the middle of a turn (UAT F242): nothing of it is left running.
 *
 *   - its Claude ends (Stop, Discard, a merge, a killed process) with a tool, an agent and its call, and a thinking
 *     block under way: each is settled, in the live events a page follows and when the chat is read again, also what
 *     Claude Code still said as it went;
 *   - the chat closed (parked, or the server going down) in the middle of one is written down settled;
 *   - a copy saved unsettled by an older server reads back settled when the chat is resumed, and the stored entries
 *     after it carry on as before;
 *   - a chat whose Claude is running keeps its running tool, read again as often as a page likes.
 * Needs the stand-in claude (a POSIX script): skipped on Windows, and said.
 *
 * Run: node scripts/test-chat-ended-turn.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

if (process.platform === 'win32') { console.log('SKIP  the stand-in claude is a POSIX script. NOT verified on Windows.'); process.exit(0); }
const tmp = mkdtempSync(join(tmpdir(), 'crundi-ended-'));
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
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + JSON.stringify(d))); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };

const { installFakeClaude } = await import('./fake-claude.mjs');
installFakeClaude(tmp, join(tmp, 'home'));
const { createClaudeUiSessions } = await import('../src/claude-ui.js');
const ui = createClaudeUiSessions({});
const UUID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

/** What of a chat still moves on a page: a running tool, a block still streaming, an agent or its call. */
const moving = (h) => [
  ...h.messages.filter((m) => (m.kind === 'tool' && m.status === 'running') || m.streaming).map((m) => m.kind + ':' + (m.name || '')),
  ...h.agents.filter((a) => a.status === 'running').map((a) => 'agent:' + a.description),
  ...h.agents.flatMap((a) => (a.messages || []).filter((m) => m.kind === 'tool' && m.status === 'running').map((m) => 'agent tool:' + m.name)),
  ...(h.state === 'idle' ? [] : ['state:' + h.state]), ...(h.workingSince ? ['workingSince'] : []),
];
/** The chat as a page that only follows the live events has it. */
function follow(id) {
  const h = JSON.parse(JSON.stringify(ui.history(id)));
  const msgs = new Map(h.messages.map((m) => [m.id, m])), agents = new Map(h.agents.map((a) => [a.toolUseId, a]));
  const page = { get messages() { return [...msgs.values()]; }, get agents() { return [...agents.values()]; }, state: h.state, workingSince: 0, after: [] };
  let gone = false;
  ui.on(id, (e) => {
    const ev = JSON.parse(JSON.stringify(e));
    if (gone) page.after.push(ev.type + ':' + (ev.state || ''));
    if (ev.type === 'entry') msgs.set(ev.entry.id, ev.entry);
    if (ev.type === 'patch') Object.assign(msgs.get(ev.id) || {}, ev.patch);
    if (ev.type === 'state') page.state = ev.state;
    if (ev.type === 'agent') agents.set(ev.agent.toolUseId, { messages: [], ...agents.get(ev.agent.toolUseId), ...ev.agent });
    if (ev.type === 'agent-entry') agents.get(ev.toolUseId)?.messages.push(ev.entry);
    if (ev.type === 'agent-patch') Object.assign(agents.get(ev.toolUseId)?.messages.find((m) => m.id === ev.id) || {}, ev.patch);
    if (ev.type === 'exit') gone = true;
  });
  return page;
}
async function hang(opts = {}) {
  const c = await ui.create('proj', { title: 'Chat', sessionMode: 'new', ...opts });
  await until(() => ui.meta(c.id).state === 'idle' && ui.history(c.id).effort);
  ui.sendMessage(c.id, 'HANG in the middle');
  await until(() => ui.history(c.id).messages.some((m) => m.streaming));
  return c.id;
}
const ALL = ['tool:Agent', 'tool:Bash', 'thinking:', 'agent:Look around', 'agent tool:Read', 'state:working', 'workingSince'];

// ─── Its Claude ends ───
for (const late of ['', '1']) {
  process.env.FAKE_LATE = late;
  const id = await hang();
  const page = follow(id);
  const now = moving(ui.history(id));
  ok(ALL.every((x) => now.includes(x)), 'in the middle of a turn everything of it runs', now);
  await sleep(300);
  ok(ALL.every((x) => moving(ui.history(id)).includes(x)), 'and it keeps running, read again, while its Claude does');
  ui.endProcess(id);
  await until(() => ui.history(id).status === 'exited');
  await sleep(300);
  const h = ui.history(id);
  const how = late ? ' (Claude Code said more as it went)' : '';
  ok(!moving(h).length, 'F242: ended, read again: nothing of it runs' + how, moving(h));
  ok(!moving(page).length, 'F242: and nothing runs on a page that was open' + how, moving(page));
  ok(!page.after.includes('state:working') && !page.after.includes('state:waiting'), 'F242: nothing after the exit says it works' + how, page.after);
  if (late) ok(h.messages.some((m) => m.toolUseId === 'toolu_late' && m.status === 'done'), 'what it still said is in the chat, settled');
  const bash = h.messages.find((m) => m.kind === 'tool' && m.name === 'Bash');
  ok(bash.status === 'done' && !bash.isError && bash.result === null, 'the call reads as one in the transcript that was never answered: done, no result, no failure', bash);
  ui.close(id);
  await sleep(100);
}
process.env.FAKE_LATE = '';

// ─── The chat is closed in the middle of one, and the copy an older server left ───
const DIR = join(process.env.DATA_DIR, 'chat-history');
const stored = () => JSON.parse(readFileSync(join(DIR, readdirSync(DIR).find((f) => f.endsWith('.json'))), 'utf8'));
{
  const id = await hang();
  await until(() => stored().messages.some((m) => m.name === 'Bash' && m.status === 'running'), 5000);
  const old = stored();
  ok(moving({ state: 'idle', ...old }).length > 0, 'the running chat is saved as it stands');
  ui.close(id);
  ok(!moving({ state: 'idle', ...stored() }).length, 'F242: closed in the middle of a turn, it is saved settled', moving({ state: 'idle', ...stored() }));
  await sleep(1800);   // the last debounced save

  const f = join(DIR, readdirSync(DIR).find((x) => x.endsWith('.json')));
  writeFileSync(f, JSON.stringify(old));
  const c = await ui.create('proj', { title: 'Chat', sessionMode: 'resume', resumeId: UUID });
  const h = await until(() => { const x = ui.history(c.id); return x.messages.some((m) => m.name === 'Bash') && x; });
  ok(h && !moving(h).length, 'F242: a chat already saved in the middle of a turn reads back settled', h && moving(h));
  // The resumed chat works as any other: its own calls run.
  await until(() => ui.meta(c.id).state === 'idle' && ui.history(c.id).effort);
  ui.sendMessage(c.id, 'HANG again');
  await until(() => ui.history(c.id).messages.some((m) => m.streaming));
  const running = ui.history(c.id).messages.filter((m) => m.kind === 'tool' && m.status === 'running').map((m) => m.name);
  ok(running.length === 2, 'and what the resumed Claude runs now does run', running);
}
ui.closeAll();
await sleep(150);
console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
