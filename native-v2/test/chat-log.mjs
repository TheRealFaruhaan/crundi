// The chat log's features (F75, F76, F65; PLAN.md Chat: log), end to end on
// a stub server (tools/stub-server.sh: its chats run tools/claude-stub.mjs,
// which thinks, calls tools, asks questions and permissions, proposes a
// plan and offers a suggestion on cue). Server-side things the stub cannot
// make (agents, the goal, a recap, media, a factory card) are played into
// the chat as the live link would bring them (the log's `chat-event`).
// Pictures go to native-v2/screens/chat-log/.
//
//   native-v2/tools/stub-server.sh 4884 &
//   PATH=/tmp/v2-shim:$PATH CRUNDI_TEST_SERVER=http://localhost:4884 CRUNDI_TEST_PORT=4889 \
//     NATIVE_BIN=$HOME/.cache/crundi-v2-chat-target/debug/crundi-v2 \
//     xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/chat-log.mjs
//   kill $(cat /tmp/crundi-devtest-4884/server.pid)

import * as t from './lib.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const T = await t.begin('chat-log');
const snap = (f) => T.snap('chat-log', f);
const log = async () => (await T.state()).log || {};
const untilLog = (what, test, ms) => T.until(what, (s) => test(s.log || {}), ms);
const ev = (e) => T.ui('chat-event', JSON.stringify(e));

// ─── F76: the resume picker is the launcher's chooser ───
// An earlier conversation of the project (a transcript where the stub's
// HOME keeps them), so the picker has something to offer.
const port = new URL(T.SERVER).port;
const enc = T.projDir.replace(/[^a-zA-Z0-9]/g, '-');
const tdir = join(`/tmp/crundi-devtest-${port}-home/.claude/projects`, enc);
mkdirSync(tdir, { recursive: true });
writeFileSync(join(tdir, '0b8a2c1e-1111-4222-8333-944455556666.jsonl'), JSON.stringify({ type: 'ai-title', aiTitle: 'Docs rewrite' }) + '\n' + JSON.stringify({ type: 'user', message: { role: 'user', content: 'rewrite the docs' } }) + '\n');
await T.ui('resume-open');
let s = await untilLog('the picker opens with the earlier conversation', (l) => l.resume?.picker?.rows?.length === 1);
t.check('its heading is the web\'s', s?.log?.resume?.picker?.heading === 'Open Chat', s?.log?.resume);
t.check('the row is the transcript\'s title', s?.log?.resume?.picker?.rows?.[0]?.title === 'Docs rewrite', s?.log?.resume);
await t.sleep(400);
await snap('resume-picker');
await T.ui('resume-new');
s = await untilLog('New session answers "new"', (l) => l.resume?.chosen?.mode === 'new' && !l.resume.picker);

// A chat to work in.
await T.ui('new-chat');
await T.until('a chat pane', (st) => st.chat && st.panes?.length > 0, 30000);
await T.until('the chat is idle', (st) => st.chatState === 'idle', 30000);

// ─── 2.14 / 2.15: thinking, tool calls grouped under their summary line ───
await T.ui('send', 'use tools please');
s = await untilLog('a thinking block streams, open', (l) => l.rows?.some((r) => r.kind === 'thinking' && r.status === 'streaming' && r.open), 30000);
await snap('thinking-streaming');
// The turn's activity row (F159, F180): "Working…" with its spinner at the
// log's end while Claude works (the web's .cc-activity), gone when it ends.
{
  const w = await untilLog('while Claude works: the "Working…" row at the log\'s end (F159)', (l) => l.activity?.label === 'Working…', 30000);
  t.check('the Working row: "Working…" under the newest row while the turn runs', w?.log?.activity?.label === 'Working…', { activity: w?.log?.activity, state: w?.chatState });
  await snap('working-row');
}
s = await untilLog('three calls fold under one summary line', (l) => l.rows?.filter((r) => r.kind === 'tool' && r.tool?.groupSummary).length === 3, 30000);
await T.until('the reply has come and the chat is idle', (st) => st.chatState === 'idle' && st.log?.rows?.some((r) => r.kind === 'assistant'), 30000);
await t.sleep(600);
let l = await log();
t.check('the Working row: gone once the turn ends', !l.activity, l.activity);
const tools = l.rows.filter((r) => r.kind === 'tool');
const head = tools.find((r) => r.tool.group === r.id);
t.check('the group\'s head is its first call', !!head && head.id === tools[0].id, tools);
t.check('the head counts the group\'s calls', head?.groupCount === 3, head);
t.check('folded: the other calls take no room', tools.filter((r) => r !== head).every((r) => r.h === 0), tools.map((r) => r.h));
await snap('tools-group-folded');
await T.ui('tool-toggle', 'g:' + head.tool.group);
await t.sleep(400);
l = await log();
t.check('open: every call is a card', l.rows.filter((r) => r.kind === 'tool').every((r) => r.h > 0 && r.groupOpen), l.rows.filter((r) => r.kind === 'tool'));
await T.ui('tool-toggle', tools[0].id);
await t.sleep(400);
await snap('tools-group-open-card-open');
await T.ui('tool-toggle', tools[0].id);
await T.ui('tool-toggle', 'g:' + head.tool.group);
s = await untilLog('the thinking block folds 5 s after it finished', (l2) => l2.rows?.some((r) => r.kind === 'thinking' && !r.open), 15000);
const th = (await log()).rows.find((r) => r.kind === 'thinking');
await T.ui('think-toggle', th.id);
await untilLog('the reader opens it again (the disclosure)', (l2) => l2.rows?.find((r) => r.id === th.id)?.open);
await t.sleep(300);
await snap('thinking-open');
await T.ui('think-toggle', th.id);

// ─── 2.16: the copy button on code and links, the link menu, a path's hover ───
// (The fold above moves the rows: read where the texts are once it is drawn.)
await t.sleep(800);
const lt = await T.ui('log-texts');
const reply = lt.texts.find((x) => x.text.includes('README.md') && x.text.includes('main.rs'));
t.check('the reply is on screen', !!reply, lt.texts.map((x) => x.text));
if (reply) {
  // The pointer over the path `src/main.rs`: the button after it, the hover colour.
  const at = (frac) => ({ x: reply.x + reply.w * frac, y: reply.y + reply.h / 2 });
  let hit = null;
  for (let f = 0.05; f < 1 && !hit; f += 0.02) {
    const p = at(f);
    await T.mouse('move', p.x, p.y);
    await t.sleep(60);
    const c = (await log()).copy;
    if (c && c.what === 'path') hit = { ...p, c };
  }
  t.check('over a path: the copy button says "Copy path"', !!hit, (await log()).copy);
  t.check('the path takes the hover colour', !!(await log()).hot);
  if (hit) {
    await snap('copy-button-path');
    await T.ui('copy-press');
    const lt2 = await T.ui('log-texts');
    t.check('Copy copies the path, "Copied"', lt2.clipboard === 'src/main.rs' && (await log()).toast === 'Copied', { clip: lt2.clipboard, toast: (await log()).toast });
    t.check('the button turns into a tick', (await log()).copy?.done === true);
  }
  // The web link: the right-click menu.
  let link = null;
  for (let f = 0.05; f < 1 && !link; f += 0.02) {
    const p = at(f);
    await T.mouse('move', p.x, p.y);
    await t.sleep(50);
    const c = (await log()).copy;
    if (c && c.what === 'link') link = p;
  }
  t.check('over a web link: "Copy link"', !!link);
  if (link) {
    await T.ui('log-context', String(link.x), String(link.y));
    l = await log();
    t.check('a right-click on it: Open in browser, Copy link', JSON.stringify(l.menu?.items?.map((i) => i.label)) === '["Open in browser","Copy link"]', l.menu);
    await t.sleep(300);
    await snap('link-menu');
    await T.ui('menu-pick', 'copy');
    const lt3 = await T.ui('log-texts');
    t.check('Copy link: the address, "Link copied"', lt3.clipboard === 'https://example.com/docs' && (await log()).toast === 'Link copied', { clip: lt3.clipboard });
  }
  await T.mouse('move', 5, 5);
}

// ─── 2.13: a question card; a permission card ───
await T.ui('send', 'ask me something');
s = await untilLog('a question card, open', (l2) => l2.question?.open, 30000);
await t.sleep(300);
await snap('question-open');
// A single choice sends at once (8.3: the web's questionNode); its number picks it.
await T.ui('q-key', '2');
s = await untilLog('answered by its number: its tag', (l2) => l2.question?.status === 'allowed' && l2.question?.tags?.includes('SQLite'), 10000);
await T.until('Claude carries on', (st) => st.entries?.some((e) => e.text === 'Thanks, carrying on.') && st.chatState === 'idle', 30000);
await snap('question-answered');
await T.ui('send', 'need permission for this');
s = await untilLog('a permission card, pending', (l2) => l2.rows?.some((r) => r.kind === 'permission' && r.status === 'pending'), 30000);
await t.sleep(300);
await snap('permission-pending');
await T.ui('perm-allow');
await untilLog('allowed', (l2) => l2.rows?.some((r) => r.kind === 'permission' && r.status !== 'pending'), 10000);
await T.until('it carries on', (st) => st.chatState === 'idle', 30000);

// ─── 8.3: the cards (N5) ───
// A question of three, one at a time: "1 of 3"; a single choice goes on;
// Back keeps it; a multi-select and a note wait for Send.
{
  await ev({ type: 'entry', entry: { id: 'q3', kind: 'question', status: 'pending', requestId: 'rq-q3', input: { questions: [
    { header: 'Map', question: 'Where should the lane map go?', options: [{ label: 'Top' }, { label: 'Side' }] },
    { header: 'Lanes', question: 'Which lanes should it show?', multiSelect: true, options: [{ label: 'Food', description: 'Lanes 1 to 4' }, { label: 'Crafts', description: 'Lanes 5 to 7' }, { label: 'Music', description: 'The square' }] },
    { question: 'Anything else?', options: [{ label: 'No' }] }] } } });
  s = await untilLog('a question of three: the first on show', (l) => l.question?.entry === 'q3' && l.question.at === 0 && l.question.questions === 3);
  await T.ui('q-key', '2');
  s = await untilLog('a single choice goes on to the next question', (l) => l.question?.at === 1);
  t.check('  nothing waits for Send yet', s?.log?.question?.send === false, s?.log?.question);
  await T.ui('q-back');
  s = await untilLog('Back: the first again, its choice kept', (l) => l.question?.at === 0 && l.question.picks?.[0]?.chosen?.[0] === 'Side');
  await T.ui('q-next');
  await untilLog('on again', (l) => l.question?.at === 1);
  await T.ui('q-pick', '1', '0');
  s = await untilLog('a multi-select waits for Send', (l) => l.question?.send === true && l.question.picks?.[1]?.chosen?.[0] === 'Food');
  await T.ui('q-note', '1', '1');
  await T.ui('q-note-type', '1', 'below it on a phone');
  s = await untilLog('a note under its choice', (l) => l.question?.picks?.[1]?.noteOpt === 'Crafts' && l.question.picks[1].note === 'below it on a phone');
  await t.sleep(300);
  await snap('question-several');
  await T.ui('q-next');
  await untilLog('the last question', (l) => l.question?.at === 2);
  await ev({ type: 'patch', id: 'q3', patch: { status: 'allowed', answeredInput: { answers: { 'Where should the lane map go?': 'Side', 'Which lanes should it show?': 'Food, Crafts', 'Anything else?': 'No' }, annotations: { 'Which lanes should it show?': { notes: 'below it on a phone' } } } } });
  await untilLog('answered: a line per question', (l) => l.question?.status === 'allowed');
}
// A command on a PC: running (its pill, the tail), away, failed, done with files back.
{
  const job = { id: 'wj1', kind: 'worker-job', job: 'j1', worker: 'Studio PC', command: 'npm run build -- --lanes all', branch: 'crundi/night-market', commit: '9c2e417ab0', copy: { sent: 40, files: 40 }, running: true, state: 'running', tail: 'lane 1   12 stalls\nlane 2   10 stalls' };
  await ev({ type: 'entry', entry: job });
  s = await untilLog('a PC command, running', (l) => l.pc?.entry === 'wj1' && l.pc.word === 'running' && l.pc.dot === 'ok' && l.pc.live && l.pc.cancel);
  t.check('  its meta line: the branch, the commit, the files sent', s?.log?.pc?.meta === 'crundi/night-market 9c2e417 \u00b7 40 of 40 files sent', s?.log?.pc);
  await t.sleep(300);
  await snap('pc-running');
  await ev({ type: 'patch', id: 'wj1', patch: { offline: true } });
  s = await untilLog('the PC away', (l) => l.pc?.word === 'PC away' && l.pc.dot === 'warn' && !l.pc.live);
  await ev({ type: 'patch', id: 'wj1', patch: { offline: false, running: false, state: 'failed', exitCode: 2, durationMs: 131000, tail: 'Error: lane 6 has a stall with no hours' } });
  s = await untilLog('failed: its exit code, how long, no Cancel', (l) => l.pc?.word === 'failed (exit 2)' && l.pc.dot === 'bad' && !l.pc.cancel && l.pc.meta.endsWith('2 min 11 s'));
  await ev({ type: 'entry', entry: { id: 'wj2', kind: 'worker-job', job: 'j2', worker: 'Studio PC', command: 'npm run build', running: false, state: 'done', exitCode: 0, durationMs: 152000, artifacts: { count: 3, bytes: 4.6e6, path: 'dist-studio' }, tail: 'built in 2.4 s' } });
  s = await untilLog('done: the files back and where they were saved', (l) => l.pc?.entry === 'wj2' && l.pc.dot === 'ok' && l.pc.saved === 'dist-studio' && l.pc.meta.includes('3 files back (4.4 MB)'));
  await t.sleep(300);
  await snap('pc-failed');
}
// A homepool request: its limits, why Approve is held back, answered.
{
  await ev({ type: 'entry', entry: { id: 'hp1', kind: 'homepool', requestId: 'rq-hp1', req: { kind: 'chat', reason: 'The shop refuses addresses of a data centre.', networks: ['home'] }, networks: [{ id: 'server', name: 'This server' }, { id: 'home', name: 'Home Wi-Fi' }], status: 'pending' } });
  s = await untilLog('a homepool card: the networks asked for', (l) => l.hp?.entry === 'hp1' && l.hp.title === 'This chat asks for access' && JSON.stringify(l.hp.networks) === '["home"]' && l.hp.expiry === 'Never');
  await T.ui('hp-net', '1');
  s = await untilLog('no network: Approve is held back, and why', (l) => l.hp?.why === 'Pick at least one network');
  await T.ui('hp-net', '0');
  await T.ui('hp-cap', '12a');
  s = await untilLog('a wrong cap: why', (l) => l.hp?.why === 'The daily cap is a number of megabytes');
  await T.ui('hp-cap', '500');
  await T.ui('hp-expiry', '7d');
  await T.ui('hp-fallback');
  s = await untilLog('the limits set', (l) => l.hp?.why === null && l.hp.expiry === 'In 7 days' && l.hp.fallback === true && l.hp.cap === '500');
  await t.sleep(300);
  await snap('homepool-access');
  await ev({ type: 'patch', id: 'hp1', patch: { status: 'approved', decided: { by: 'settings', key: { networks: ['server'], expiresAt: 0 } } } });
  s = await untilLog('answered elsewhere: one line', (l) => l.hp?.answered === 'Homepool access approved, through This server, in Settings');
  await ev({ type: 'entry', entry: { id: 'hp2', kind: 'homepool', requestId: 'rq-hp2', req: { kind: 'browser' }, networks: [], status: 'pending' } });
  s = await untilLog('the browser kind: For this chat', (l) => l.hp?.entry === 'hp2' && l.hp.scope === 'chat' && l.hp.title.startsWith('This chat asks to browse'));
  await T.ui('hp-scope', 'project');
  await untilLog('the whole project', (l) => l.hp?.scope === 'project');
  await ev({ type: 'patch', id: 'hp2', patch: { status: 'refused', decided: { by: 'approvals' } } });
  await untilLog('refused elsewhere', (l) => l.hp?.answered === 'Homepool request refused in Things waiting on you');
}
// Permission: sent on, sent to the owner, answered (one line each).
{
  await ev({ type: 'entry', entry: { id: 'pm1', kind: 'permission', requestId: 'rq-pm1', toolName: 'Bash', input: { command: 'rm -rf dist' }, status: 'pending', escalated: true, routedTo: 'manager' } });
  await untilLog('sent on to whoever decides', (l) => l.rows?.some((r) => r.id === 'pm1' && r.status === 'pending'));
  await ev({ type: 'patch', id: 'pm1', patch: { status: 'allowed', answeredBy: 'cru' } });
  await ev({ type: 'entry', entry: { id: 'pm2', kind: 'permission', requestId: 'rq-pm2', toolName: 'Bash', title: 'Claude wants to delete the build folder', input: { command: 'rm -rf build' }, status: 'unanswered' } });
  await untilLog('never answered: a line', (l) => l.rows?.some((r) => r.id === 'pm2' && r.status === 'unanswered'));
  await t.sleep(300);
  await snap('perm-answered');
}

// ─── 2.19: the plan; the goal bar ───
await T.ui('send', 'plan please');
s = await untilLog('a plan, proposed', (l2) => l2.goal?.plan === 'proposed', 30000);
await T.ui('plan-toggle');
await untilLog('the plan panel opens', (l2) => l2.goal?.planOpen);
await t.sleep(300);
await snap('plan-panel');
await T.ui('plan-toggle');
await T.ui('perm-allow');
await T.until('the plan was answered', (st) => st.chatState === 'idle', 30000);
await ev({ type: 'goal', goal: { condition: 'every test passes', verdicts: 1, looping: false } });
await ev({ type: 'entry', entry: { id: 'gv1', kind: 'goal-verdict', n: 1, text: 'Two tests still fail.' } });
s = await untilLog('the goal bar: its count and stopped line', (l2) => l2.goal?.on && l2.goal.count === 'check 1' && l2.goal.stopped);
await t.sleep(300);
await snap('goal-bar-verdict');
await ev({ type: 'goal', goal: null });

// ─── 2.17: the suggestion, the recap ───
await T.ui('send', 'suggest next please');
s = await untilLog('a suggestion, in the dock', (l2) => l2.suggestion === 'Tell me more about it', 30000);
await ev({ type: 'recap', recap: { text: 'You asked for a plan; it was approved.', why: 'idle' } });
s = await untilLog('the recap, in the band over the foot', (l2) => l2.recap?.why === 'idle' && l2.bandH > 0);
await t.sleep(300);
await snap('dock-recap-suggestion');
await T.ui('recap-dismiss');
await T.ui('sug-dismiss');
await untilLog('both gone, the band with them', (l2) => !l2.recap && !l2.suggestion && l2.bandH === 0);

// ─── 2.18: an agent's row, the dock's badge, its list and panel ───
await ev({ type: 'entry', entry: { id: 'ag1', kind: 'tool', name: 'Task', toolUseId: 'tu-ag1', input: { description: 'Count the lines', subagent_type: 'general-purpose' }, status: 'running' } });
await ev({ type: 'agent', agent: { toolUseId: 'tu-ag1', kind: 'agent', subagentType: 'general-purpose', description: 'Count the lines', status: 'running', prompt: 'Count the lines in src.' } });
await ev({ type: 'agent-entry', toolUseId: 'tu-ag1', entry: { id: 'am1', kind: 'assistant-text', text: 'Counting **now**.' } });
s = await untilLog('the call is its agent\'s row', (l2) => l2.rows?.find((r) => r.id === 'ag1')?.agentRow);
t.check('the agents count', s?.log?.agentDock?.agents === 1 && s.log.agentDock.agentsRunning, s?.log?.agentDock);
const hp = (st) => st.headProps?.[`live:${st.chat}`] || {};
s = await T.until('the header counts the agent, live', (st) => hp(st).counts?.find((c) => c.action === 'chat-agents')?.n === 1 && hp(st).counts.find((c) => c.action === 'chat-agents').running === 1);
t.check('no commands count at 0', hp(s).counts?.find((c) => c.action === 'chat-tasks')?.n === 0, hp(s).counts);
await t.sleep(300);
await snap('agent-row-badge');
await T.ui('chat-head', 'chat-agents');
s = await untilLog('the agents list, under its count', (l2) => l2.agentDock?.sheet === 'agents' && l2.agentDock.rows.length === 1);
t.check('the popover as the web\'s', (await T.state()).headPop?.open === 'agents', (await T.state()).headPop);
await snap('agent-list');
await T.ui('agent-open', 'tu-ag1', 'list');
await untilLog('the agent\'s panel, its transcript', (l2) => l2.agentDock?.sheet === 'panel' && l2.agentDock.entries === 1);
await t.sleep(300);
await snap('agent-panel');
await T.ui('agent-close');

// ─── 8.1: the header: what the chat waits on, its icon, its "…" ───
await ev({ type: 'meta', waitingOn: { kind: 'permission', words: 'Waiting for you: allow npm test', code: 'npm test', target: {}, more: 1 } });
s = await T.until('the head says Needs input, the words as its tip', (st) => hp(st).waiting === 'Waiting for you: allow npm test and 1 more');
s = await untilLog('the wait line: the words, the command in mono', (l2) => l2.wait?.words === 'Waiting for you: allow npm test and 1 more');
await t.sleep(300);
await snap('wait-needs-input');
await ev({ type: 'meta', waitingOn: { kind: 'task', words: 'Waiting on a background command', code: '', target: {}, more: 0 } });
await untilLog('a background command: Waiting', (l2) => l2.wait?.kind === 'task');
await snap('wait-waiting');
await ev({ type: 'meta', waitingOn: null });
await untilLog('nothing waited on: no line', (l2) => !l2.wait);
s = await T.state();
const sid = hp(s).more?.find((r) => /^Session /.test(r.label));
t.check('"…" heads with the session row', !!sid, hp(s).more);
await T.ui('chat-head', 'chat-icon');
s = await T.until('Icon…: the picker', (st) => st.headPop?.open === 'icons');
await T.ui('chat-icon-search', 'bug');
await t.sleep(300);
await snap('icon-picker');
await T.ui('chat-icon-pick', 'bug');
s = await T.until('the chat takes the icon, in its head', (st) => hp(st).icon === 'bug' && !st.headPop, 10000);
await snap('head-icon');

// ─── 2.21: a side question ───
await T.ui('aside-ask', '/btw what are you working on?');
s = await untilLog('the side question is answered, on the side', (l2) => l2.asides?.[0]?.state === 'done' && l2.asides[0].text.includes('design.md'), 30000);
await t.sleep(300);
await snap('side-question');
await T.ui('aside-close', String(s?.log?.asides?.[0]?.id || 1));
await untilLog('× closes it', (l2) => l2.asides?.length === 0);

// ─── 2.16m: media under a call; 2.20: a factory's result card ───
await ev({ type: 'entry', entry: { id: 'med1', kind: 'tool', name: 'mcp__crundi__show_file', toolUseId: 'tu-m1', input: {}, status: 'done', result: JSON.stringify({ items: [{ kind: 'file', id: '0123456789abcdef', filename: 'export.csv', size: 12, caption: 'The export' }, { kind: 'image', name: '00112233445566aa.png', w: 1200, h: 700 }] }) } });
s = await untilLog('the call shows its media: a file card, a picture\'s box', (l2) => l2.rows?.find((r) => r.id === 'med1')?.media?.items?.length === 2);
const media = s?.log?.rows?.find((r) => r.id === 'med1')?.media;
t.check('the file\'s line', media?.items?.[0]?.line === '12 B · The export', media);
await untilLog('a picture no longer stored: gone', (l2) => l2.media?.pics?.['00112233445566aa.png']?.state === 'gone', 10000);
await T.ui('log-jump');
await t.sleep(400);
await snap('media-file-gone-picture');
await ev({ type: 'entry', entry: { id: 'fr1', kind: 'factory-result', runId: 'run1', state: 'ask', factory: 'Docs', branch: 'factory/docs', summary: '## Done\n\nThe **site** is rewritten.', files: [{ path: 'docs/a.md', add: 10, del: 2 }], add: 10, del: 2 } });
s = await untilLog('a factory\'s result card', (l2) => l2.fr?.cards?.length === 1);
await T.ui('fr-toggle', 'fr1', 'files');
await untilLog('its files open', (l2) => l2.fr?.cards?.[0]?.filesOpen);
await T.ui('log-jump');
await t.sleep(400);
await snap('factory-card');

// ─── "Go to the newest message", the streaming caret ───
await T.ui('send', 'count to three hundred please');
await untilLog('a long reply streaming', (l2) => l2.rows?.some((r) => r.kind === 'assistant' && r.status === 'streaming'), 30000);
await t.sleep(800);
await snap('streaming-caret');
await t.sleep(500);
await snap('streaming-caret-2');
await T.ui('log-scroll', '-4000');
s = await untilLog('scrolled up: "Go to the newest message" shows', (l2) => l2.jump?.shown && !l2.following, 10000);
await T.until('the reply ends', (st) => st.chatState === 'idle', 120000);
// Sent from elsewhere (another client), so the log stays scrolled up: a
// message sent from this box goes to the end, as the web's does.
await T.api.http('POST', `/api/ui-sessions/${(await T.state()).chat}/send`, { text: 'one more' });
await untilLog('something arrived below: the button\'s dot', (l2) => l2.jump?.new, 30000);
await snap('jump-button-new');
await T.ui('log-jump');
await untilLog('back at the end, following', (l2) => l2.following && !l2.jump?.shown, 10000);
await T.until('idle', (st) => st.chatState === 'idle', 60000);

// ─── 2.23: a parked pane ───
const chat = (await T.state()).chat;
const pk = await T.api.http('POST', `/api/panes/${chat}/park`, {});
t.check('the server parks the chat', pk.body?.ok, pk.body);
s = await untilLog('the parked card, the composer hidden', (l2) => l2.parked?.why && l2.parked.hidesComposer, 20000);
await t.sleep(500);
await snap('parked-card');
await T.ui('peek', 'on');
await untilLog('Peek: the conversation and its composer', (l2) => l2.parked?.peek && !l2.parked.hidesComposer);
await snap('parked-peek');
await T.ui('peek', 'off');
await T.ui('park-resume', 'resume');
await untilLog('Resume: the chat is live again', (l2) => l2.parked === null || l2.parked === undefined, 30000);

// ─── Idle: nothing animates (the caret's blink stops with the stream) ───
// (Resumed: its history comes again, the head and the composer settle.)
await T.until('the resumed chat is idle', (st) => st.chatState === 'idle', 30000);
await t.sleep(5000);
const idleFrom = T.frames.mark();
const idleR0 = (await T.state()).renders || {};
await t.sleep(4000);
const idle = T.frames.since(idleFrom);
const idleR1 = (await T.state()).renders || {};
t.check('idle: no frames for 4 s', idle.frames === 0, { idle, drew: Object.fromEntries(Object.keys(idleR1).filter((k) => idleR1[k] !== (idleR0[k] || 0)).map((k) => [k, idleR1[k] - (idleR0[k] || 0)])) });
await T.end();
