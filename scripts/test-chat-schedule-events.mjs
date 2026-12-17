#!/usr/bin/env node
/**
 * test-chat-schedule-events.mjs: a scheduled message added, cancelled or sent tells the pages, so the
 * composer's scheduled rows and the project list refresh on it (no polling).
 *
 * Covers: chat-schedule's onChange reporting {projects, chats} for add, remove and delivery; the server
 * passing it on as the owner's 'chat-schedule' SSE and as a 'schedule' event on each live chat of those
 * projects (claude-ui emitSchedule); the chat (Region K) reloading its scheduled rows on that event; the
 * main page handing the SSE on as a window event; the capability named in CAPABILITIES.
 *
 * Run: node scripts/test-chat-schedule-events.mjs
 */
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'chat-sched-events-'));
process.env.DATA_DIR = dir;
process.env.CRUNDI_DATA_DIR = dir;
process.env.HOME = dir;
process.env.USERPROFILE = dir;
const { createChatSchedule } = await import('../src/chat-schedule.js');

let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');

const sessions = [{ id: 'A', project: 'crundi', status: 'running', agentState: 'idle', sessionId: 'conv-A', title: 'A chat' }];
const claudeUi = {
  list: () => sessions,
  meta: (id) => { const s = sessions.find((x) => x.id === id); return s ? { id: s.id, sessionId: s.sessionId, title: s.title } : null; },
  sendMessage: () => ({ ok: true }),
};
const cs = createChatSchedule({ claudeUi, getLatestUsage: () => null });
const seen = [];
cs.onChange((c) => seen.push(c));

const r = cs.add({ project: 'crundi', text: 'later', trigger: { type: 'turn-end' }, chatId: 'A' });
const last = () => seen[seen.length - 1] || {};
ok(r.ok && JSON.stringify(last().projects) === '["crundi"]' && JSON.stringify(last().chats) === '["A"]', 'add: the change names its project and its chat');

const n = seen.length;
cs.onTurnEnd('crundi', 'A');
ok(seen.length > n && JSON.stringify(last().chats) === '["A"]', 'sent: the change names the chat it went to');

const r2 = cs.add({ project: 'crundi', text: 'cancel me', trigger: { type: 'turn-end' }, chatId: 'A' });
const n2 = seen.length;
cs.remove(r2.item.id);
ok(seen.length === n2 + 1 && JSON.stringify(last().projects) === '["crundi"]', 'cancelled: the change names its project');
ok(!cs.remove('nope').ok && seen.length === n2 + 1, 'nothing removed: no change reported');
cs.stop && cs.stop();

const webapp = read('src/webapp.js');
ok(/chatSchedule\.onChange\(\(changed\) => \{[\s\S]{0,400}broadcastOwnerSSE\('chat-schedule'[\s\S]{0,200}claudeUi\.emitSchedule\(c\)/.test(webapp),
  'the server sends it to the owner\'s pages and to the live chats');
const ui = read('src/claude-ui.js');
ok(/function emitSchedule\(\{ projects = \[\], chats = \[\] \} = \{\}\)[\s\S]{0,400}type: 'schedule'/.test(ui) && /emitHomepool, emitSchedule/.test(ui),
  'claude-ui emits a schedule event on each live chat of those projects');
const chat = read('app/vendor/claude-chat.js');
ok(/case 'schedule': loadSchedRows\(\); break;/.test(chat), 'the chat reloads its scheduled rows on it');
const html = read('src/webapp-html.js');
ok(/es\.addEventListener\('chat-schedule'[^\n]*crundi-chat-schedule/.test(html), 'the main page hands it on as a window event for the project list');
{
  const chat = read('app/vendor/claude-chat.js');
  ok(/window\.addEventListener\('crundi-chat-schedule', onWinSched\);/.test(chat) && /window\.removeEventListener\('crundi-chat-schedule', onWinSched\);/.test(chat)
    && /function onWinSched\(ev\) \{[\s\S]{0,500}?popOpen\(listPop\)\) loadSchedList\(\);/.test(chat),
    'and the open Scheduled messages list listens to it (F41), until the chat view goes');
}
const caps = read('src/client-version.js');
ok(/'chat-schedule-events'/.test(caps) && /'chat-exit-code'/.test(caps), 'CAPABILITIES names chat-schedule-events and chat-exit-code');

rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
