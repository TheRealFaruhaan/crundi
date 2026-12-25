#!/usr/bin/env node
/**
 * test-session-titles.mjs — the session chooser shows each conversation's
 * last chat title, not text from its transcript.
 *
 * Before: every row was labelled from the transcript (Claude Code's
 * ai-title, else the last prompt, else the first user text), so a chat the
 * person had renamed showed its first prompt, and a continued conversation
 * showed "This session is being continued from a previous conversation that
 * ran out of context…".
 *
 * Now: Crundi keeps, by session id, the title of the chat (or Claude
 * terminal) that last used the conversation (src/chat-title-store.js), and
 * the chooser shows that. Only a conversation Crundi has nothing on is
 * labelled from its transcript, and never with the continuation summary.
 *
 * Real transcript files in a temp HOME, the real chat store, terminal store
 * and title store over a temp data folder, a stand-in `claude`. Nothing here
 * reads or writes the real ~/.claude or the live data folder.
 *
 * Run: node scripts/test-session-titles.mjs
 */
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, unlinkSync, openSync, writeSync, closeSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, delimiter } from 'node:path';

const tmp = mkdtempSync(join(tmpdir(), 'crundi-sess-titles-'));
writeFileSync(join(tmp, 'env'), '');
process.env.DATA_DIR = join(tmp, 'data');
process.env.DOTENV_PATH = join(tmp, 'env');
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.env.PROJECTS_DIR = join(tmp, 'projects');
const PROJ = join(tmp, 'projects', 'proj');
mkdirSync(PROJ, { recursive: true });
writeFileSync(join(PROJ, 'a.txt'), 'a\n');
// os.homedir() reads HOME on Linux and macOS, USERPROFILE on Windows.
process.env.HOME = process.env.USERPROFILE = join(tmp, 'home');
mkdirSync(join(tmp, 'home', '.local', 'bin'), { recursive: true });
process.env.PATH = join(tmp, 'home', '.local', 'bin') + delimiter + process.env.PATH;
for (const k of ['CRUNDI_API_URL', 'CRUNDI_API_KEY', 'CRUNDI_UI_SESSION', 'CRUNDI_CHAT_ID', 'CRUNDI_TERMINAL_ID', 'CRUNDI_PROJECT']) delete process.env[k];

// Everything this makes is in its own temp folder, removed however it ends.
process.on('exit', () => { try { rmSync(tmp, { recursive: true, force: true }); } catch { /* leave it */ } });
process.on('uncaughtException', (err) => { console.log('FAIL  the test itself: ' + (err && err.stack ? err.stack : err)); process.exit(1); });
process.on('unhandledRejection', (err) => { console.log('FAIL  the test itself: ' + (err && err.stack ? err.stack : err)); process.exit(1); });

let failed = 0;
const ok = (cond, name, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond || !detail ? '' : '\n      ' + detail}`);
  if (!cond) failed++;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(20); } return null; };

const SUMMARY = 'This session is being continued from a previous conversation that ran out of context. The summary below covers the earlier portion of the conversation.\n\nSummary:\n1. Primary Request and Intent: the person asked for the billing export.';

// Where Claude Code keeps this project's transcripts (in the temp HOME).
const TDIR = join(process.env.HOME, '.claude', 'projects', PROJ.replace(/[^a-zA-Z0-9]/g, '-'));
mkdirSync(TDIR, { recursive: true });
const tfile = (id) => join(TDIR, id + '.jsonl');
const user = (text, extra = {}) => ({ type: 'user', message: { role: 'user', content: text }, isSidechain: false, cwd: PROJ, ...extra });
const transcript = (id, records) => writeFileSync(tfile(id), records.map((r) => JSON.stringify({ sessionId: id, ...r })).join('\n') + '\n');

// The stand-in `claude`. A chat (stream-json): its session id is the one it
// resumes, a new one when it forks or is told the CLI gives a resumed
// conversation a new id (FAKE_NEW_ID), else FAKE_ID; it writes its transcript
// the way Claude Code does, a continued one opening with the summary.
const fakeClaude = `#!/usr/bin/env node
const fs = require('fs'), path = require('path'), os = require('os');
const args = process.argv.slice(2);
if (args.includes('--version')) { console.log('2.1.999 (Claude Code)'); process.exit(0); }
if (!args.includes('stream-json')) {
  process.stdout.write('\\x1b]0;\\u2733 Terminal job title\\x07ready\\r\\n');
  setInterval(() => {}, 1000);
} else {
  const resume = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : '';
  const moved = !!resume && (args.includes('--fork-session') || !!process.env.FAKE_NEW_ID);
  const sid = moved ? (process.env.FAKE_NEW_ID || process.env.FAKE_ID) : (resume || process.env.FAKE_ID);
  const file = path.join(os.homedir(), '.claude', 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'), sid + '.jsonl');
  const rec = (o) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, JSON.stringify({ sessionId: sid, cwd: process.cwd(), ...o }) + '\\n'); };
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  let first = true;
  require('readline').createInterface({ input: process.stdin }).on('line', (line) => {
    let m; try { m = JSON.parse(line); } catch { return; }
    if (m.type === 'control_request') {
      const sub = m.request && m.request.subtype;
      out({ type: 'control_response', response: { subtype: 'success', request_id: m.request_id, response: sub === 'initialize' ? { commands: [], models: [] } : {} } });
      return;
    }
    if (m.type !== 'user') return;
    if (first && moved && !fs.existsSync(file)) rec({ type: 'user', isSidechain: false, message: { role: 'user', content: ${JSON.stringify(SUMMARY)} } });
    first = false;
    const c = m.message && m.message.content;
    rec({ type: 'user', isSidechain: false, message: { role: 'user', content: typeof c === 'string' ? c : (c.find((b) => b.type === 'text') || {}).text } });
    out({ type: 'system', subtype: 'init', session_id: sid, tools: [] });
    out({ type: 'assistant', message: { id: 'a' + Date.now(), role: 'assistant', content: [{ type: 'text', text: 'Done.' }] }, parent_tool_use_id: null });
    out({ type: 'result', subtype: 'success', num_turns: 1, total_cost_usd: 0 });
  });
}
`;
writeFileSync(join(tmp, 'home', '.local', 'bin', 'claude'), fakeClaude, { mode: 0o755 });

const { createClaudeUiSessions, listResumable, latestTranscript } = await import('../src/claude-ui.js');
const { createClaudeTerminals } = await import('../src/claude-terminals.js');
const { chatTitleStore, sessionLabel, SESSIONS_KEEP } = await import('../src/chat-title-store.js');
const { getProject } = await import('../src/project-store.js');
const STORE = join(process.env.DATA_DIR, 'chat-titles.json');
const saved = () => JSON.parse(readFileSync(STORE, 'utf8'));
const row = (id) => listResumable(PROJ).find((x) => x.id === id);
const label = (id) => (row(id) || {}).title;

// ─── The order of the label ───
ok(sessionLabel({ title: 'My billing work', long: 'ignored', by: 'person' }) === 'My billing work', 'label: the person\'s own title when they named the chat');
ok(sessionLabel({ title: 'Billing export', long: 'Export the billing data to a spreadsheet', by: 'auto' }) === 'Export the billing data to a spreadsheet', 'label: else the automatic long title');
ok(sessionLabel({ title: 'Billing export', long: '', by: 'auto' }) === 'Billing export', 'label: else the short title');
ok(sessionLabel({ title: 'Nightly report', by: '' }) === 'Nightly report', 'label: a title whoever made the chat gave it counts');
ok(['Chat', 'Chat (skip perms)', 'Chat (resumed)', 'Chat (compacted)', 'Terminal', 'Claude'].every((t) => sessionLabel({ title: t, by: '' }) === '' && sessionLabel({ title: t, by: 'auto' }) === ''), 'label: a launch title is no label (the transcript is asked next)');
ok(sessionLabel({ title: 'Chat', by: 'person' }) === 'Chat', 'label: unless the person typed it');
ok(sessionLabel(null) === '' && sessionLabel({ title: '' }) === '', 'label: nothing on record is no label');

// ─── A conversation Crundi never saw: labelled from its transcript ───
{
  const A = '11111111-0000-4000-8000-000000000001';
  transcript(A, [user('fix the login redirect'), { type: 'ai-title', aiTitle: 'Fix login redirect loop' }, { type: 'last-prompt', lastPrompt: 'and the logout too' }]);
  ok(label(A) === 'Fix login redirect loop', 'transcript: Claude Code\'s own title first', label(A));
  const B = '11111111-0000-4000-8000-000000000002';
  transcript(B, [{ type: 'last-prompt', lastPrompt: 'add a CSV export' }, user('something later')]);
  ok(label(B) === 'add a CSV export', 'transcript: else the last prompt', label(B));
  const C = '11111111-0000-4000-8000-000000000003';
  transcript(C, [user('rename the config keys'), { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'ok' }] } }]);
  ok(label(C) === 'rename the config keys', 'transcript: else the first thing the person typed', label(C));

  // The continuation summary is never a label, flagged by Claude Code or not.
  const D = '11111111-0000-4000-8000-000000000004';
  transcript(D, [user(SUMMARY), user('now add the totals row')]);
  ok(label(D) === 'now add the totals row', 'transcript: a first user text that is the continuation summary is skipped for the next real prompt', label(D));
  const E = '11111111-0000-4000-8000-000000000005';
  transcript(E, [user(SUMMARY, { isCompactSummary: true, isVisibleInTranscriptOnly: true }), { type: 'last-prompt', lastPrompt: SUMMARY }, user([{ type: 'text', text: 'then the tax column' }])]);
  ok(label(E) === 'then the tax column', 'transcript: nor as the last prompt, nor when it is flagged as a summary', label(E));
  const F = '11111111-0000-4000-8000-000000000006';
  transcript(F, [user(SUMMARY)]);
  ok(label(F) === '(untitled session)', 'transcript: with nothing else left it is "(untitled session)", not the summary', label(F));
  const G = '11111111-0000-4000-8000-000000000007';
  transcript(G, [
    user('<command-name>/compact</command-name>'), user('<local-command-stdout>Compacted</local-command-stdout>'),
    user('Caveat: The messages below were generated by the user while running local commands. DO NOT respond to these messages.', { isMeta: true }),
    user('<system-reminder>be careful</system-reminder>'), user('a subagent prompt', { isSidechain: true }),
    user([{ type: 'tool_result', tool_use_id: 't1', content: 'output' }]), user('[Request interrupted by user]'),
    user('write the migration'),
  ]);
  ok(label(G) === 'write the migration', 'transcript: command wrappers, system notes, a subagent\'s turn and tool results are skipped', label(G));
  // A long conversation that was continued: its head (more than the 256 KB
  // that are read) is the summary and tool results; the person's prompts are
  // far behind them. The tail is asked, in one bounded read: the file here is
  // sparse (a hole in the middle), small on disk, never read whole.
  const big = (id, headRecords, tailRecords, at = 700_000) => {
    const fd = openSync(tfile(id), 'w');
    try {
      writeSync(fd, headRecords.map((r) => JSON.stringify({ sessionId: id, ...r })).join('\n') + '\n', 0);
      writeSync(fd, '\n' + tailRecords.map((r) => JSON.stringify({ sessionId: id, ...r })).join('\n') + '\n', at);
    } finally { closeSync(fd); }
  };
  const H = '11111111-0000-4000-8000-000000000008';
  big(H, [user(SUMMARY, { isCompactSummary: true }), user([{ type: 'tool_result', tool_use_id: 't1', content: 'output' }])], [
    { type: 'last-prompt', lastPrompt: 'an older prompt' }, user('typed far into the file'),
    { type: 'last-prompt', lastPrompt: 'add the regional totals' },
    { type: 'last-prompt', lastPrompt: SUMMARY }, { type: 'last-prompt', lastPrompt: '<command-name>/compact</command-name>' },
  ]);
  ok(statSync(tfile(H)).size > 600_000 && label(H) === 'add the regional totals', 'transcript: a head of only summary and tool results asks the tail for the newest last prompt of the person\'s', label(H));
  const I = '11111111-0000-4000-8000-000000000009';
  big(I, [user(SUMMARY)], [{ type: 'last-prompt', lastPrompt: 'older' }, { type: 'ai-title', aiTitle: 'Regional totals for the tax report' }, { type: 'last-prompt', lastPrompt: 'newer' }]);
  ok(label(I) === 'Regional totals for the tax report', 'transcript: Claude Code\'s own title in the tail comes before a prompt there', label(I));
  const J = '11111111-0000-4000-8000-00000000000a';
  big(J, [user('the first prompt, in the head')], [{ type: 'last-prompt', lastPrompt: 'a prompt in the tail' }]);
  ok(label(J) === 'the first prompt, in the head', 'transcript: a head that gives a label is enough, the tail is not asked', label(J));
  const K = '11111111-0000-4000-8000-00000000000b';
  big(K, [user(SUMMARY)], [{ type: 'last-prompt', lastPrompt: SUMMARY }, user('typed, but no last-prompt record')]);
  ok(label(K) === '(untitled session)', 'transcript: with nothing in the tail either it is "(untitled session)"', label(K));
  ok(!JSON.stringify(listResumable(PROJ)).includes('being continued'), 'no row of the chooser shows the continuation summary');
  ok(!existsSync(STORE) || Object.keys(saved().sessions || {}).length === 0, 'none of these is on record: the store holds only what a chat or terminal used');
}

// From here on the chats and terminals are real ones that start the stand-in
// `claude`: a script with a `#!` line, which Windows cannot start as a
// program. There the rest is skipped, and said; what is above has run.
if (process.platform === 'win32') {
  console.log('SKIP  the real chat and terminal stores, the saved panes, the pruning and the chooser\'s answer: the stand-in claude is a POSIX script. NOT verified on Windows.');
  console.log(failed ? `\n${failed} check(s) failed.` : '\nAll session-title checks that can run on Windows passed.');
  process.exit(failed ? 1 : 0);
}

// ─── The real stores ───
const boot = () => ({ ui: createClaudeUiSessions({}), terms: createClaudeTerminals({}) });
const stop = async (S) => { S.ui.closeAll(); S.terms.closeAll(); await sleep(150); };
let S = boot();
ok(!!getProject('proj'), 'the test project is there');
const U1 = 'aaaaaaaa-0000-4000-8000-000000000001';
const U2 = 'aaaaaaaa-0000-4000-8000-000000000002';
const U3 = 'aaaaaaaa-0000-4000-8000-000000000003';
const say = async (id, text) => { const n = S.ui.meta(id).messageCount || 0; S.ui.sendMessage(id, text); await until(() => S.ui.list().find((x) => x.id === id)?.agentState === 'idle' && S.ui.list().find((x) => x.id === id).sessionId); await sleep(80); return n; };

// A new chat: nobody named it, so its row is the transcript's.
const c1 = await S.ui.create('proj', { title: 'Chat', sessionMode: 'new', extraEnv: { FAKE_ID: U1 } });
ok(c1.ok, 'a chat starts (the stand-in claude)', JSON.stringify(c1));
await say(c1.id, 'export the billing data');
ok(S.ui.list().find((x) => x.id === c1.id).sessionId === U1 && existsSync(tfile(U1)), 'it is on its conversation, and the transcript is on disk');
ok(label(U1) === 'export the billing data', 'an unnamed chat ("Chat"): the launch title falls through to the transcript', label(U1));
// Claude names it: the long form is the label; with no long form, the short one.
S.ui.rename(c1.id, 'Billing export', { auto: true });
ok(label(U1) === 'Billing export', 'an automatic title with no long form: the short title', label(U1));
S.ui.rename(c1.id, 'Billing export', { auto: true, long: 'Export the billing data to a spreadsheet' });
ok(label(U1) === 'Export the billing data to a spreadsheet', 'an automatic title: its long form', label(U1));
// THE CARD'S TEST, first half: a renamed chat's session shows the new title.
S.ui.rename(c1.id, 'March billing for Aisha');
ok(label(U1) === 'March billing for Aisha', 'a renamed chat\'s session shows the new title in the chooser', label(U1));
ok(saved().sessions[U1].by === 'person' && saved().sessions[U1].chat === c1.id && saved().sessions[U1].cwd === PROJ, 'written down at once, by session id, with who named it', JSON.stringify(saved().sessions[U1]));
ok(latestTranscript(PROJ).id === U1 && latestTranscript(PROJ).title === 'March billing for Aisha', 'the "continue the newest" question names it the same way');
{
  const before = readFileSync(STORE, 'utf8');
  await say(c1.id, 'and the totals');
  ok(readFileSync(STORE, 'utf8') === before, 'a turn that changes no title writes nothing');
}

// The chat is closed: the title stays with the conversation.
S.ui.close(c1.id);
await sleep(100);
ok(label(U1) === 'March billing for Aisha', 'after the chat is closed, its conversation still shows its title', label(U1));

// A restart: new stores over the same data folder.
await stop(S);
S = boot();
ok(label(U1) === 'March billing for Aisha', 'after a restart the title is still there (the store saved and read again)', label(U1));

// THE CARD'S TEST, second half. The conversation is picked from the chooser
// and goes on under a NEW session id whose transcript opens with the summary
// (a resume the CLI gives a new id; a compaction that starts a new file).
const chat = (id) => S.ui.list().find((x) => x.id === id);
const c2 = await S.ui.create('proj', { title: 'Chat (resumed)', sessionMode: 'resume', resumeId: U1, extraEnv: { FAKE_NEW_ID: U2 } });
ok(c2.ok && c2.id !== c1.id, 'the conversation is resumed in a new chat', JSON.stringify(c2));
// The pane opens under the title its row shows, and a typed one is still the person's.
ok(chat(c2.id).title === 'March billing for Aisha' && chat(c2.id).titleBy === 'person' && chat(c2.id).longTitle === '' && S.ui.meta(c2.id).titleHeld, 'a resumed conversation with a typed title opens under that title, held as the person\'s', JSON.stringify(chat(c2.id)));
await say(c2.id, 'carry on with the tax column');
ok(chat(c2.id).sessionId === U2, 'which goes on under a new session id');
ok(readFileSync(tfile(U2), 'utf8').split('\n')[0].includes('This session is being continued'), 'whose transcript opens with the continuation summary');
ok(label(U2) === 'March billing for Aisha', 'a compacted (continued) one shows its title, not the summary', label(U2));
ok(label(U1) === 'March billing for Aisha', 'and the transcript it came from still shows the title', label(U1));
ok(saved().sessions[U1].chat === c2.id && saved().sessions[U2].chat === c2.id, 'both ids are linked to the chat that is on the conversation now');
// Claude's next automatic title does not replace it: not in the chat, not in the chooser.
{
  const auto = S.ui.rename(c2.id, 'Billing, tax', { auto: true, long: 'Billing export with the tax column' });
  ok(!auto.ok && auto.keptTitle === 'March billing for Aisha' && chat(c2.id).title === 'March billing for Aisha' && label(U1) === 'March billing for Aisha' && label(U2) === 'March billing for Aisha',
    'an automatic rename of the resumed chat is refused: the chat and both rows keep the typed title', JSON.stringify({ auto, U1: label(U1), U2: label(U2) }));
  // The namer of a new chat (wired as webapp.js wires it) is given no title to work on.
  const { createAutoTitler } = await import('../src/chat-autotitle.js');
  const namer = createAutoTitler({
    claudeBin: () => null, currentTitle: (id) => { const m = S.ui.meta(id); return m && !m.collaborator && !m.titleHeld ? m.title : null; },
    apply: (id, t, long) => S.ui.rename(id, t, { auto: true, long: long || '' }), fromChat: async () => 'Named by the namer',
  });
  ok(namer.maybe(c2.id, 'carry on with the tax column') === false, 'the namer does not start on it');
}
// A title the person types reaches both ids.
S.ui.rename(c2.id, 'Aisha: billing and tax');
ok(label(U1) === 'Aisha: billing and tax' && label(U2) === 'Aisha: billing and tax', 'the chat\'s next typed title is shown for its old and its new session id', label(U1) + ' / ' + label(U2));

// A restart in between changes nothing about the link: the chat comes back
// under its id (a pane restored), knows only its current session id, and a
// rename still reaches the old one.
await stop(S);
S = boot();
const c2b = await S.ui.create('proj', { id: c2.id, title: 'Aisha: billing and tax', titleBy: 'person', sessionMode: 'resume', resumeId: U2 });
ok(c2b.ok && c2b.id === c2.id, 'the chat comes back under its own id after a restart');
S.ui.rename(c2.id, 'Aisha: Q1 billing');
ok(label(U1) === 'Aisha: Q1 billing' && label(U2) === 'Aisha: Q1 billing', 'a rename after the restart reaches every session id the chat has used', label(U1) + ' / ' + label(U2));

// A fork: the conversation is open in c2, so a second chat on it gets a copy
// under its own id. The copy takes the conversation's title too; the
// original stays the title of the chat that is on it.
const c3 = await S.ui.create('proj', { title: 'Chat (resumed)', sessionMode: 'resume', resumeId: U2, extraEnv: { FAKE_ID: U3 } });
ok(c3.ok && c3.forked !== false, 'a second chat on an open conversation starts (a fork)', JSON.stringify(c3));
ok(chat(c3.id).title === 'Aisha: Q1 billing' && chat(c3.id).titleBy === 'person', 'the fork opens under the conversation\'s title, and who named it', JSON.stringify(chat(c3.id)));
await say(c3.id, 'a different direction');
ok(chat(c3.id).sessionId === U3, 'the fork has its own session id');
ok(label(U3) === 'Aisha: Q1 billing', 'the fork\'s row shows that title, not the summary', label(U3));
S.ui.rename(c3.id, 'Refund report');
ok(label(U3) === 'Refund report' && label(U2) === 'Aisha: Q1 billing' && label(U1) === 'Aisha: Q1 billing', 'the fork\'s own title is its own; the original keeps the title of the chat that is on it', [label(U3), label(U2), label(U1)].join(' / '));

// An automatic title is carried as automatic; a new session starts unnamed.
const U4 = 'aaaaaaaa-0000-4000-8000-000000000004';
const c4 = await S.ui.create('proj', { title: 'Chat (new)', sessionMode: 'new', extraEnv: { FAKE_ID: U4 } });
ok(c4.ok && chat(c4.id).title === 'Chat (new)' && chat(c4.id).titleBy === '' && !S.ui.meta(c4.id).titleHeld, '"New session" starts unnamed, as before', JSON.stringify(chat(c4.id)));
await say(c4.id, 'total the refunds by month');
S.ui.rename(c4.id, 'Refund totals', { auto: true, long: 'Total the refunds by month' });
S.ui.close(c4.id);
await sleep(120);
const c5 = await S.ui.create('proj', { title: 'Chat (resumed)', sessionMode: 'resume', resumeId: U4 });
ok(c5.ok && chat(c5.id).title === 'Refund totals' && chat(c5.id).longTitle === 'Total the refunds by month' && chat(c5.id).titleBy === 'auto' && !S.ui.meta(c5.id).titleHeld,
  'a resumed conversation with an automatic title shows it at once, as Claude\'s', JSON.stringify(chat(c5.id)));
ok(label(U4) === 'Total the refunds by month' && saved().sessions[U4].chat === c5.id, 'the row and the opened chat agree');
{
  const next = S.ui.rename(c5.id, 'Refund chart', { auto: true, long: 'Chart the refunds by month' });
  ok(next.ok && chat(c5.id).title === 'Refund chart' && label(U4) === 'Chart the refunds by month', 'and Claude may rename it by its usual rule, in the chat and in the chooser', JSON.stringify(next));
}
S.ui.close(c5.id);
await sleep(120);
// A conversation Crundi has no title for starts as before.
{
  const A = '11111111-0000-4000-8000-000000000001';
  const c6 = await S.ui.create('proj', { title: 'Chat (resumed)', sessionMode: 'resume', resumeId: A });
  ok(c6.ok && chat(c6.id).title === 'Chat (resumed)' && chat(c6.id).titleBy === '', 'a conversation with no recorded title opens with its launch title, as before', JSON.stringify(chat(c6.id)));
  ok(label(A) === 'Fix login redirect loop', 'and its row stays the transcript\'s', label(A));
  S.ui.close(c6.id);
  await sleep(120);
}

// "Let Claude name it" on a typed title: the label follows what the title reads.
await S.ui.letClaudeName(c2.id);
ok(label(U2) === (S.ui.meta(c2.id).longTitle || S.ui.meta(c2.id).title), 'after "Let Claude name it" the row shows the title as it reads now', label(U2));

// ─── A Claude terminal ───
// Crundi knows a terminal's conversation from its launch flags (a resume) and
// from its hooks (setSessionId), so the same rule applies to its row.
const T1 = 'bbbbbbbb-0000-4000-8000-000000000001';
const T2 = 'bbbbbbbb-0000-4000-8000-000000000002';
transcript(T1, [user(SUMMARY), user('deploy the staging build')]);
const t = await S.terms.create('proj', { sessionMode: 'new' });
ok(t.ok, 'a Claude terminal starts', JSON.stringify(t));
await until(() => S.terms.meta(t.id).titleBy === 'auto');
ok(label(T1) === 'deploy the staging build', 'before Crundi knows the terminal\'s conversation, its row is the transcript\'s (minus the summary)', label(T1));
S.terms.setSessionId(t.id, T1);
ok(label(T1) === (S.terms.meta(t.id).longTitle || S.terms.meta(t.id).title) && /Terminal job title/.test(label(T1)), 'a terminal\'s conversation shows the title Claude Code gave the terminal', label(T1));
S.terms.rename(t.id, 'Staging deploys');
ok(label(T1) === 'Staging deploys', 'and the title the person typed for the terminal', label(T1));
transcript(T2, [user(SUMMARY)]);
S.terms.setSessionId(t.id, T2);
ok(label(T2) === 'Staging deploys' && label(T1) === 'Staging deploys', 'a terminal that moves to a new session id keeps its title on both');
// A terminal that resumes a conversation knows it from its launch flag, and
// opens under the conversation's title: a typed one stays held over the
// title Claude Code shows for the session.
S.terms.close(t.id);
await sleep(150);
const tr = await S.terms.create('proj', { sessionMode: 'resume', resumeId: T2, title: 'Terminal' });
ok(tr.ok && tr.title === 'Staging deploys' && S.terms.meta(tr.id).titleBy === 'person' && saved().sessions[T2].chat === tr.id, 'a terminal that resumes a conversation with a typed title opens under it, linked at launch', JSON.stringify(tr));
await sleep(400);   // the stand-in has shown its window title by now
ok(S.terms.meta(tr.id).title === 'Staging deploys' && label(T2) === 'Staging deploys', 'Claude Code\'s own session title does not replace it, in the terminal or in the chooser', S.terms.meta(tr.id).title);
// One with an automatic title: shown at once, then Claude Code's title takes over as usual.
const tu = await S.terms.create('proj', { sessionMode: 'resume', resumeId: U4 });
ok(tu.ok && tu.title === 'Refund chart', 'a terminal that resumes a conversation with an automatic title starts with it', JSON.stringify(tu));
ok(!!(await until(() => /Terminal job title/.test(S.terms.meta(tu.id).longTitle || S.terms.meta(tu.id).title))), 'and takes the title Claude Code shows next');
const tn = await S.terms.create('proj', { sessionMode: 'new' });
ok(tn.ok && tn.title === 'Terminal' && S.terms.meta(tn.id).titleBy === '', 'a new terminal session starts unnamed', JSON.stringify(tn));
S.terms.close(tn.id);
const sh = await S.terms.create('proj', { shell: true });
S.terms.setSessionId(sh.id, 'cccccccc-0000-4000-8000-000000000001');
ok(!saved().sessions['cccccccc-0000-4000-8000-000000000001'], 'a plain shell has no conversation: nothing is written for it');

// ─── A store that starts empty is filled from the saved panes ───
// After the update that brings the store (or a lost file) every pane is
// parked and nothing is on record, although panes.json holds each pane's
// title, who named it and its session id.
{
  const { createPanes } = await import('../src/panes.js');
  const mkPanes = (X) => createPanes({
    dataDir: process.env.DATA_DIR, claudeTerminals: X.terms, claudeUi: X.ui, getProject,
    readTranscriptHistory: () => ({ messages: [] }), timeoutMinutes: () => 0, awayFor: () => false,
    terminalState: () => 'idle', onChange: () => {},
  });
  mkPanes(S).snapshot();                       // the running server's pane records: c2 (U2), c3 (U3), the terminals
  const keep = readFileSync(STORE, 'utf8');    // put back afterwards, for the checks further down
  const was = { U2: label(U2), U3: label(U3), T2: label(T2) };
  await stop(S);
  unlinkSync(STORE);
  S = boot();                                  // a server starting with no store
  ok(label(U3) === 'a different direction' && label(T2) === '(untitled session)', 'with an empty store the rows are the transcripts\'', label(U3) + ' / ' + label(T2));
  const P = mkPanes(S); P.start(); P.stop();   // its panes come back parked
  ok(P.listParked().length >= 3, 'the panes are parked');
  ok(label(U2) === was.U2 && label(U3) === 'Refund report' && label(T2) === 'Staging deploys', 'parked panes label their rows after a start with an empty store', [label(U2), label(U3), label(T2)].join(' / '));
  ok(saved().sessions[U3].chat === c3.id && saved().sessions[U3].by === 'person' && saved().sessions[U3].cwd === PROJ, 'each under its pane\'s id, with who named it', JSON.stringify(saved().sessions[U3]));
  ok(!saved().sessions[U1], 'only the conversations the panes are on: nothing is made up for the others');
  // An entry that exists is never overwritten.
  const store = chatTitleStore();
  store.note({ chat: 'c0ffee00000000aa', uuid: U3, cwd: PROJ, title: 'Named since', by: 'person' });
  const P2 = mkPanes(S); P2.start(); P2.stop();
  ok(label(U3) === 'Named since' && saved().sessions[U3].chat === 'c0ffee00000000aa', 'an entry that exists is left as it is');
  // What is not noted: a launch title, a conversation with no transcript here, a bad id.
  const n = store.seed([
    { chat: 'c0ffee00000000ab', uuid: '11111111-0000-4000-8000-000000000003', cwd: PROJ, title: 'Chat (resumed)', by: '' },
    { chat: 'c0ffee00000000ac', uuid: '12121212-0000-4000-8000-000000000001', cwd: PROJ, title: 'No transcript on this server', by: 'person' },
    { chat: 'c0ffee00000000ad', uuid: 'not a session id', cwd: PROJ, title: 'Bad id', by: 'person' },
    { chat: 'c0ffee00000000ae', uuid: '11111111-0000-4000-8000-000000000002', cwd: '', title: 'No folder', by: 'person' },
  ]);
  ok(n === 0 && label('11111111-0000-4000-8000-000000000003') === 'rename the config keys', 'a launch title, a conversation whose transcript is not here, a bad id or no folder: nothing is noted', String(n));
  writeFileSync(STORE, keep);
  chatTitleStore({ fresh: true });
}

await stop(S);

// ─── Bounded: entries for deleted transcripts are dropped ───
{
  const old = Date.now() - 2 * 3600e3;
  const age = () => { const d = saved(); for (const e of Object.values(d.sessions)) e.at = old; writeFileSync(STORE, JSON.stringify(d)); };
  // When the chooser lists the project.
  age();
  let store = chatTitleStore({ fresh: true });
  ok(!!store.session(T1) && !!store.session(U3), 'entries whose transcripts are there are kept, however old');
  unlinkSync(tfile(T1));
  ok(label(T1) === undefined && !store.session(T1) && !saved().sessions[T1], 'a transcript deleted from disk: its entry is dropped when the chooser lists the project');
  ok(!!store.session(T2) && !!store.session(U1), 'the others stay');
  // When the store is opened.
  unlinkSync(tfile(U3));
  store = chatTitleStore({ fresh: true });
  ok(!store.session(U3) && !saved().sessions[U3], 'and when the store is opened (a server starting)');
  // A conversation that has not written its transcript yet is not "gone".
  const fresh = 'dddddddd-0000-4000-8000-000000000001';
  store.note({ chat: 'c0ffee0000000001', uuid: fresh, cwd: PROJ, title: 'Just opened', by: 'person' });
  listResumable(PROJ);
  ok(!!chatTitleStore({ fresh: true }).session(fresh), 'a chat whose transcript is not written yet keeps its entry');

  // The cap: the oldest changes go first.
  const d = saved();
  const now = Date.now();
  for (let i = 0; i < SESSIONS_KEEP + 40; i++) d.sessions['eeeeeeee-0000-4000-8000-' + String(i).padStart(12, '0')] = { chat: 'c0ffee0000000002', cwd: PROJ, title: 'Entry ' + i, long: '', by: 'auto', at: now - 60000 + i };
  writeFileSync(STORE, JSON.stringify(d));
  store = chatTitleStore({ fresh: true });
  store.note({ chat: 'c0ffee0000000003', uuid: 'ffffffff-0000-4000-8000-000000000001', cwd: PROJ, title: 'The newest', by: 'person' });
  const kept = saved().sessions;
  ok(Object.keys(kept).length === SESSIONS_KEEP && !!kept['ffffffff-0000-4000-8000-000000000001'] && !kept[U1], `never more than ${SESSIONS_KEEP} entries: the oldest go first`, String(Object.keys(kept).length));
  const bytes = readFileSync(STORE).length;
  ok(bytes < 1.5 * 1024 * 1024, 'the file stays small', bytes + ' bytes');
}

// ─── A4's typed-title holds live in the same file ───
{
  const store = chatTitleStore();
  store.holds.set('abcdefabcdefabcd', 'A factory chat I named');
  ok(saved().holds.abcdefabcdefabcd.title === 'A factory chat I named' && !!saved().sessions, 'one store, one file: the typed-title holds and the session titles');
  // An older data folder: the holds file of its own is read, then folded in.
  const dir2 = join(tmp, 'data2');
  mkdirSync(dir2, { recursive: true });
  writeFileSync(join(dir2, 'chat-title-holds.json'), JSON.stringify({ v: 1, holds: { '1234123412341234': { title: 'Typed before', at: Date.now() } } }));
  const s2 = chatTitleStore({ dataDir: dir2 });
  ok(s2.holds.get('1234123412341234')?.title === 'Typed before', 'a holds file from before is still read');
  s2.holds.set('1234123412341235', 'Another');
  ok(existsSync(join(dir2, 'chat-titles.json')) && !existsSync(join(dir2, 'chat-title-holds.json')), 'and is folded into the one file at the next write');
}

// ─── The answer and the clients ───
{
  const root = new URL('..', import.meta.url);
  const read = (p) => readFileSync(new URL(p, root), 'utf8');
  const web = read('src/webapp.js');
  ok(/const sessions = listResumable\(project\.path\)\.map\(x => \(\{ \.\.\.x, inUse: claimed\.has\(x\.id\)(?:, \.\.\.iconOfRow\(x\.id\))? \}\)\);/.test(web), 'GET /api/ui-sessions/resumable: `title` carries the label, the answer\'s shape is unchanged (an optional `icon` aside, chat-icons)');
  const html = read('src/webapp-html.js');
  // Phase 4 (3.4): the chooser's rows are the shared two-line row; the chat's icon in its status slot, then the title.
  ok(/icon: chatIconHtml\(s, 13\) \|\| ic\('message-square'\), name: escHtml\(s\.title \|\| 'Untitled conversation'\)/.test(html)
    && /'<span class="ds-row__st">' \+ o\.icon \+ '<\/span><span class="ds-row__name">' \+ o\.name \+ '<\/span>/.test(html), 'web: the chooser shows the server\'s title as it is (after the chat\'s icon, 3.13)');
  const shellCss = read('src/design-system/shell.css').replace(/\r\n/g, '\n');
  const crTitle = (shellCss.match(/\.shl-cr__row \.ds-row__name \{[^}]*\}/) || [''])[0];
  ok(!!crTitle && /white-space: normal/.test(crTitle) && !/ellipsis|nowrap/.test(crTitle) && /\.shl-cr__row\.ds-row--2 \{ height: auto;/.test(shellCss), 'web: a long title wraps, it is not cut to one line', crTitle);
  const kt = read('android/app/src/main/java/mv/obitech/crundi/ui/workbench/SessionChooser.kt');
  ok(/fun chooserTitle\(s: ResumableSession\): String = s\.title\.ifBlank \{ "Untitled conversation" \}/.test(kt)
    && /chooserTitle\(s\), \{ onPick\(s\) \}[^\n]*\n\s*nameMaxLines = Int\.MAX_VALUE/.test(kt), 'Android: the chooser shows the server\'s title as it is, with no line limit');
  const terms = read('src/claude-terminals.js');
  ok(/noteSession\(entry, from\);/.test(terms) && /if \(forking\) entry\.forkedFrom = attachedTo; else noteSession\(entry\);/.test(terms), 'a terminal notes its conversation at launch and when its hooks report a new id');
}

console.log(failed ? `\n${failed} check(s) failed.` : '\nAll session-title checks passed.');
process.exit(failed ? 1 : 0);
