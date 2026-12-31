#!/usr/bin/env node
/**
 * test-chat-schedule-gone.mjs — a scheduled message whose project is gone fails once, with the reason, and a chat
 * that cannot be woken is not tried again before the wait is over (review F1, docs/build/next-4.md).
 *
 * Seen in the review: a worktree's folder deleted while Crundi was down, its chat parked by the restart, a message
 * for that chat due. Every ~5 s: "waking a parked chat … could not wake the chat: Project … no longer exists", a
 * save of chat-schedule.json each time, for as long as the server ran. The message without a chat stayed pending.
 *
 * Covers: a message for a parked chat of a gone project, and one without a chat, both fail at once with a reason
 * that names the project, the chat is never resumed, and they stay failed; a project that is there but whose chat
 * cannot be woken: woken once, not again 6 s later (the old loop), again once the wait is over; a project that is
 * not registered but has a live chat is not taken for gone.
 *
 * Run: node scripts/test-chat-schedule-gone.mjs
 */
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'chat-sched-gone-'));
process.env.DATA_DIR = dir;
process.env.CRUNDI_DATA_DIR = dir;
const { createChatSchedule } = await import('../src/chat-schedule.js');

let failed = 0;
const ok = (c, l, extra = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || !extra ? '' : '  ' + extra)); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const past = () => new Date(Date.now() - 1000).toISOString();

// Live chats: one of a project that is not registered (the tests' kind) and busy.
const sessions = [{ id: 'L', project: 'live-only', status: 'running', agentState: 'working', sessionId: 'conv-L', title: 'Live' }];
const claudeUi = {
  list: () => sessions,
  // A parked chat is not in the list, but it was open when its message was written: meta knows it.
  meta: (id) => { const s = sessions.find((x) => x.id === id) || (['P-gone', 'P-there'].includes(id) ? { id, sessionId: 'conv-' + id, title: 'Chat' } : null); return s ? { id: s.id, sessionId: s.sessionId, title: s.title } : null; },
  sendMessage: () => ({ ok: true }),
};
const resumed = [];
const parked = new Set(['P-gone', 'P-there']);
const panes = {
  has: (id) => parked.has(id),
  resume: async (id) => { resumed.push(id); return { ok: false, error: id === 'P-gone' ? 'Project "trees@cr-one-2-b59412" no longer exists' : 'resume refused' }; },
};
const known = new Set(['there']);
const warns = [];
const warn = console.warn;
console.warn = (...a) => { warns.push(a.join(' ')); };
try {
  const cs = createChatSchedule({ claudeUi, panes, getLatestUsage: () => null, projectExists: (a) => known.has(a) || sessions.some((s) => s.project === a) });
  const a = cs.add({ project: 'trees@cr-one-2-b59412', text: 'for the gone chat', trigger: { type: 'time', at: past() }, chatId: 'P-gone' });
  const items = () => [...cs.list('trees@cr-one-2-b59412'), ...cs.recent('trees@cr-one-2-b59412', 10)];
  const b = cs.add({ project: 'trees@cr-one-2-b59412', text: 'no chat', trigger: { type: 'time', at: past() } });
  ok(a.ok && b.ok, 'two messages for a gone project added', JSON.stringify([a, b]));
  cs.tick();
  await sleep(50);
  const after = items();
  ok(after.length === 2 && after.every((x) => x.status === 'failed'), 'both failed on the first tick', JSON.stringify(after.map((x) => x.status)));
  ok(after.every((x) => /trees@cr-one-2-b59412/.test(x.error) && /no longer exists/.test(x.error)), 'with a reason that names the project', JSON.stringify(after.map((x) => x.error)));
  ok(!resumed.includes('P-gone'), 'the gone chat was never resumed', JSON.stringify(resumed));
  const w0 = warns.length;
  for (let i = 0; i < 4; i++) cs.tick();
  await sleep(50);
  ok(items().every((x) => x.status === 'failed') && warns.length === w0, 'and stays failed, said once', JSON.stringify(warns.slice(w0)));

  // A project that is there, whose chat cannot be woken.
  const c = cs.add({ project: 'there', text: 'for the stuck chat', trigger: { type: 'time', at: past() }, chatId: 'P-there' });
  ok(c.ok, 'a message for a project that is there');
  cs.tick();
  await sleep(100);
  ok(resumed.filter((x) => x === 'P-there').length === 1, 'woken once', JSON.stringify(resumed));
  // The old loop tried again 5 s after a failed resume, and every 5 s after that.
  await sleep(6000);
  cs.tick();
  await sleep(100);
  ok(resumed.filter((x) => x === 'P-there').length === 1, 'not again 6 s later (the wait holds after a failed resume)', JSON.stringify(resumed));
  ok(cs.list('there').some((x) => x.text === 'for the stuck chat' && x.status === 'pending'), 'still pending: its project is there');
  // Past the wait: tried again.
  const realNow = Date.now;
  Date.now = () => realNow() + 3 * 60_000;
  try { cs.tick(); await sleep(100); } finally { Date.now = realNow; }
  ok(resumed.filter((x) => x === 'P-there').length === 2, 'again once the wait is over', JSON.stringify(resumed));

  // F61: a worktree of a project that is there, gone: said by its branch and the project's name, never its @ alias.
  const ps = await import('../src/project-store.js');
  mkdirSync(join(dir, 'harbour-folder'), { recursive: true });
  ps.registerProject('harbour', join(dir, 'harbour-folder'), 'Harbour');
  known.add('harbour');
  cs.add({ project: 'harbour@login-page-3fa91c', text: 'for a gone worktree', trigger: { type: 'time', at: past() } });
  cs.tick();
  await sleep(50);
  const g61 = cs.recent('harbour@login-page-3fa91c', 10).find((x) => x.text === 'for a gone worktree');
  ok(g61 && g61.status === 'failed' && /The worktree login-page of the project Harbour is gone/.test(g61.error) && !/@/.test(g61.error), 'F61: a gone worktree\'s message says its branch and its project, not the alias', g61 && g61.error);

    // Not registered, but a chat of it is open: not gone.
  cs.add({ project: 'live-only', text: 'waits for the busy chat', trigger: { type: 'time', at: past() } });
  cs.tick();
  await sleep(50);
  ok(cs.list('live-only').some((x) => x.status === 'pending'), 'a project with an open chat is not taken for gone');
  cs.stop();
} finally {
  console.warn = warn;
  rmSync(dir, { recursive: true, force: true });
}
if (failed) { console.log(`\n${failed} FAILED`); process.exit(1); }
console.log('\nchat schedule, gone projects: all passed');
