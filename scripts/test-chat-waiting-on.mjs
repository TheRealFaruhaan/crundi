#!/usr/bin/env node
/**
 * test-chat-waiting-on.mjs — what a chat waits on, in words
 * (docs/build/redesign-3.md, 2.4 and D14; capability 'chat-waiting-on'):
 *   - every kind from a built chat, its words exactly, the target;
 *   - several at once: the first by the table's order, and `more`;
 *   - the real parked turn of test/fixtures/parked-turn.stream.jsonl (the
 *     fixture of test-waiting-state.mjs) gives `task` with the command's
 *     description;
 *   - the chat manager and the needs-input notification use the same words.
 *
 * Run: node scripts/test-chat-waiting-on.mjs
 */

import { readFileSync, mkdtempSync, rmSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const ok = (c, l, d) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c || d === undefined ? '' : ' -> ' + d)); if (!c) failed++; };
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');

const W = await import('../src/chat-waiting.js');
const NOW = Date.UTC(2026, 11, 16, 12, 0, 0);
const at = (o) => W.waitingOf(o, { now: NOW });
const perm = (id, toolName, input, extra = {}) => ({ entry: { id, kind: 'permission', toolName, displayName: toolName, input, status: 'pending', ...extra } });
const question = (id, q) => ({ entry: { id, kind: 'question', toolName: 'AskUserQuestion', input: { questions: [{ question: q, options: [] }] }, status: 'pending' } });

ok(at({ state: 'idle', pending: new Map(), messages: [] }) === null, 'nothing: null');
ok(at(null) === null, 'no chat: null');

// permission
let w = at({ pending: new Map([['r1', perm('e1', 'Bash', { command: 'npm test' })]]) });
ok(w && w.kind === 'permission' && w.words === 'Waiting for you: allow npm test' && w.code === 'npm test' && w.target.entryId === 'e1' && w.more === 0, 'permission: "Waiting for you: allow npm test", the command in mono, the card as target', JSON.stringify(w));
w = at({ pending: new Map([['r1', perm('e2', 'Edit', { file_path: 'src/a.js', old_string: 'x' })]]) });
ok(w.words === 'Waiting for you: allow src/a.js', 'permission: a file tool shows its path', w.words);
w = at({ pending: new Map([['r1', perm('e3', 'mcp__crundi__list_services', {})]]) });
ok(w.words === 'Waiting for you: allow mcp__crundi__list_services', 'permission: else the tool\'s name', w.words);
w = at({ pending: new Map([['r1', perm('e4', 'Bash', { command: 'x'.repeat(200) })]]) });
ok(w.code.length === 80 && w.code.endsWith('…'), 'permission: the argument cut at 80');
w = at({ pending: new Map([['r1', perm('e5', 'Bash', { command: 'ls' }, { status: 'allowed' })]]) });
ok(w === null, 'permission: an answered card waits on nothing');

// question
w = at({ pending: new Map([['r2', question('q1', 'Which should I do first?')]]) });
ok(w.kind === 'question' && w.words === 'Waiting for your answer: Which should I do first?' && w.code === '' && w.target.entryId === 'q1', 'question: "Waiting for your answer: <the first question>"', JSON.stringify(w));

// plan
w = at({ pending: new Map([['r3', perm('p1', 'ExitPlanMode', { plan: '# Plan' })]]), plan: { status: 'proposed' } });
ok(w.kind === 'plan' && w.words === 'Waiting for you to approve the plan' && w.target.plan === true && w.more === 0, 'plan: "Waiting for you to approve the plan" (its card is not also a permission)', JSON.stringify(w));
w = at({ plan: { status: 'proposed' } });
ok(w.kind === 'plan', 'plan: a proposed plan alone');
ok(at({ plan: { status: 'executing' } }) === null, 'plan: an approved plan waits on nothing');

// homepool
w = at({ messages: [{ id: 'h1', kind: 'homepool', status: 'pending' }, { id: 'h2', kind: 'homepool', status: 'approved' }] });
ok(w.kind === 'homepool' && w.words === 'Waiting for you: homepool access' && w.target.entryId === 'h1' && w.more === 0, 'homepool: "Waiting for you: homepool access", only a pending one', JSON.stringify(w));

// secret (UAT N47): a request nobody has answered waits on the person, as homepool's does.
w = at({ state: 'working', secrets: [{ name: 'GITHUB_TOKEN', entryId: 's1' }, { name: 'NPM_TOKEN', entryId: '' }] });
ok(w && w.kind === 'secret' && w.words === 'Waiting for you: the secret GITHUB_TOKEN' && w.code === 'GITHUB_TOKEN' && w.target.entryId === 's1' && w.more === 1, 'secret: "Waiting for you: the secret GITHUB_TOKEN", the call that asked as target', JSON.stringify(w));
ok(at({ state: 'working', secrets: [] }) === null, 'secret: answered, it waits on nothing');
{
  const ui = read('src', 'claude-ui.js'), wa = read('src', 'webapp.js');
  ok(/secrets: secretWaitsOf\(s\)/.test(ui) && /setSecretWaits, secretWaitsChanged/.test(ui), 'secret: the chat manager asks the server for them');
  ok(/claudeUi\.setSecretWaits\(\(id\) => /.test(wa) && /claudeUi\.secretWaitsChanged\(id\)/.test(wa), 'secret: the server tells the chat when one comes or is answered');
}

// pc
w = at({ pcWaiting: { pc: 'worker:studio' } });
ok(w.kind === 'pc' && w.words === 'Waiting for you on your PC' && w.target.pc === 'worker:studio', 'pc: "Waiting for you on your PC"');

// task
w = at({ state: 'waiting', waiting: new Map([['b42', { label: 'background command', description: '', command: 'npm run build', until: NOW + 1000 }]]) });
ok(w.kind === 'task' && w.words === 'Waiting for a background task: npm run build' && w.code === 'npm run build' && w.target.taskId === 'b42', 'task: "Waiting for a background task: npm run build"', JSON.stringify(w));
w = at({ state: 'waiting', waiting: new Map([['b43', { description: 'Build the app', command: 'npm run build', until: NOW + 1000 }]]) });
ok(w.words === 'Waiting for a background task: Build the app', 'task: the description first, else the command');
w = at({ state: 'idle', waiting: new Map([['b44', { command: 'x', until: NOW + 1000 }]]) });
ok(w === null, 'task: only while the chat is parked waiting');
w = at({ state: 'waiting', waiting: new Map([['b45', { command: 'y'.repeat(100), until: NOW + 1000 }]]) });
ok(w.code.length === 60, 'task: cut at 60');

// limit
const resetsAt = new Date(2026, 11, 16, 14, 0, 0).getTime();
w = W.waitingOf({ limitResetsAt: resetsAt }, { now: resetsAt - 3600_000 });
ok(w.kind === 'limit' && w.words === 'Waiting for the usage limit: resumes at 14:00' && w.code === '14:00' && w.target.resetsAt === resetsAt, 'limit: "Waiting for the usage limit: resumes at 14:00" (local, 24-hour)', JSON.stringify(w));
ok(W.waitingOf({ limitResetsAt: resetsAt }, { now: resetsAt + 1 }) === null, 'limit: a reset in the past waits on nothing');

// Order and more.
w = W.waitingOf({
  state: 'waiting', limitResetsAt: resetsAt,
  waiting: new Map([['t', { command: 'make', until: resetsAt }]]),
  pcWaiting: { pc: 'worker:a' },
  messages: [{ id: 'h', kind: 'homepool', status: 'pending' }],
  plan: { status: 'proposed' },
  pending: new Map([['a', question('q', 'Pick one')], ['b', perm('p', 'Bash', { command: 'rm -rf build' })]]),
}, { now: resetsAt - 1000 });
ok(w.kind === 'permission' && w.more === 6, 'several: a permission first, more counts the other six', JSON.stringify(w));
w = W.waitingOf({ pending: new Map([['a', question('q', 'Pick one')]]), messages: [{ id: 'h', kind: 'homepool', status: 'pending' }], limitResetsAt: resetsAt }, { now: resetsAt - 1000 });
ok(w.kind === 'question' && w.more === 2, 'several: then a question, then the rest');
ok(W.WAITING_KINDS.join() === 'permission,question,factory,plan,homepool,secret,pc,task,limit', 'the order of who must act first');

// factory (D4): a factory's Director, whose run waits on the person, in the words of
// scripts/fixtures/factory-view/waiting-on.json (the view's waiting items as factory-view.js sends them).
{
  const cases = JSON.parse(read('scripts', 'fixtures', 'factory-view', 'waiting-on.json')).cases;
  const items = [
    { kind: 'permission', id: 'p7', title: 'Allow pnpm build', mono: 'pnpm build' },
    { kind: 'ask', tokenId: 't9', title: 'Which goes first in phase 2?' },
  ];
  let f = at({ factory: { runId: 'run_r7', items } });
  ok(JSON.stringify(f) === JSON.stringify(cases[0]), 'factory: "Waiting for you: allow pnpm build", target { runId, id }, the ask as more', JSON.stringify(f));
  f = at({ factory: { runId: 'run_r7', items: items.slice(1) } });
  ok(JSON.stringify(f) === JSON.stringify(cases[1]), 'factory: an Ask me is "Waiting for your answer: …", target its token', JSON.stringify(f));
  f = at({ pending: new Map([['r1', question('q1', 'Which?')]]), factory: { runId: 'run_r7', items }, plan: { status: 'proposed' } });
  ok(f.kind === 'question' && f.more === 3, 'factory: after the chat\'s own permission and question cards, before the plan');
  ok(at({ factory: { runId: 'run_r7', items: [] } }) === null && at({ factory: null }) === null, 'factory: nothing waiting is null');
  f = at({ factory: { runId: 'run_r7', items: [{ kind: 'permission', id: 'p3', title: 'Allow TodoWrite', mono: '' }] } });
  ok(f && f.words === 'Waiting for you: allow TodoWrite' && f.code === 'TodoWrite', 'factory: a tool without a command reads "allow TodoWrite", never "allow Allow TodoWrite" (UAT WC-26)', JSON.stringify(f));
  const ui = read('src', 'claude-ui.js');
  ok(/s\.factory\.role === 'manager' && factoryWaitsCb/.test(ui) && /setFactoryWaits, factoryWaitsChanged/.test(ui), 'claude-ui: a Director chat asks the runner (setFactoryWaits) and is poked when the run changes');
}
ok(W.waitingKey(null) === '' && W.waitingKey(w) !== W.waitingKey({ ...w, more: 3 }), 'waitingKey tells a change');

// The real parked turn: the chat waits on its background command, by its description.
{
  const lines = read('src', 'claude-ui.js').split('\n');
  const src = lines.join('\n');
  const find = (needle) => { const i = lines.findIndex((l) => l.includes(needle)); if (i < 0) throw new Error(`"${needle}" not in claude-ui.js`); return i; };
  const iAssist = find('  function handleAssistant(s, msg) {');
  const iUser = find('  function handleUser(s, msg) {');
  const iTrig = find('  // ─── Waiting on a trigger ───');
  const iResult = find('  function handleResult(s, msg) {');
  let iEnd = iResult + 1;
  while (iEnd < lines.length && lines[iEnd] !== '  }') iEnd++;
  const seg = (a, b) => lines.slice(a, b).join('\n');
  const setStateFn = src.match(/function setState\(s, state\) \{[^]*?\n {2}\}/)[0];
  const dir = mkdtempSync(join(tmpdir(), 'waiting-on-'));
  const seen = [];
  const { handleMessage } = new Function('deps', `
    const { join, statSync, openSync, readSync, closeSync, waitingOf } = deps;
    function transcriptDir() { return deps.dir; }
    const MAX_TEXT = 4000, MAX_MESSAGES = 500;
    let n = 0; const nextSeq = () => ++n; const genId = () => 'i' + (++n);
    function handleAgentAssistant(){} function handleAgentUser(){} function handleHookFeedback(){}
    function patchEntry(s, e, p){ Object.assign(e, p); } function emitGoal(){} function emitEntry(s, e){ s.messages.push(e); return e; } function noteUsage(){} function noteSignin(){} function expireStalePending(){} function clearSuggestion(){} function scheduleIdleRecap(){} const turnEndCbs = []; function clearRecap(){}
    function noteWaiting(s){ deps.seen.push([s.state, waitingOf({ state: s.state, waiting: s.waiting, pending: new Map(), messages: [] })]); }
    function refreshContext(){ return Promise.resolve(null); }
    ${setStateFn}
    ${seg(iAssist, iUser)}
    ${seg(iUser, iTrig)}
    ${seg(iTrig, iResult)}
    ${seg(iResult, iEnd + 1)}
    function handleMessage(s, msg) {
      switch (msg.type) {
        case 'assistant': return handleAssistant(s, msg);
        case 'user':      return handleUser(s, msg);
        case 'result':    return handleResult(s, msg);
      }
    }
    return { handleMessage };
  `)({ join, statSync, openSync, readSync, closeSync, dir, seen, waitingOf: W.waitingOf });
  const session = { proc: { exitCode: null }, state: 'idle', waiting: new Map(), messages: [], blocks: new Map(), streamedQueue: [], goal: null, emitter: { emit() {} }, onStateChange() {} };
  for (const line of read('test', 'fixtures', 'parked-turn.stream.jsonl').split('\n')) {
    if (line.trim().startsWith('{')) handleMessage(session, JSON.parse(line));
  }
  const parked = seen.find(([st]) => st === 'waiting');
  ok(parked && parked[1] && parked[1].kind === 'task' && parked[1].words === 'Waiting for a background task: Sleep 12 seconds then echo done' && parked[1].target.taskId === 'b42fon2a4',
    'the parked-turn fixture: waiting on the task, by its description, its task id as target', JSON.stringify(parked));
  ok(seen.at(-1)[0] === 'idle' && seen.at(-1)[1] === null, 'the parked-turn fixture: and nothing once it settles');
  rmSync(dir, { recursive: true, force: true });
}

// F35: a usage-limit wait and a task's 'until' end by the clock, so an idle
// chat looks again then (one timer, at the earliest), and close clears it.
{
  const ui = read('src', 'claude-ui.js');
  const fn = (name) => { const m = ui.match(new RegExp('  function ' + name + '\\(s\\) \\{[^]*?\\n  \\}')); if (!m) throw new Error(name + ' not in claude-ui.js'); return m[0]; };
  // The clock and the timers are the test's (no real waiting, so a busy machine cannot make it late): Date.now,
  // setTimeout and clearTimeout inside the copied functions are these, and run() fires a timer when the clock
  // reaches it, as Node would.
  const clock = { now: 1_800_000_000_000 };
  const timers = new Map(); let tid = 0;
  const fakeTimers = {
    Date: { now: () => clock.now },
    setTimeout: (f, ms) => { const id = { n: ++tid, unref() {} }; timers.set(id, { f, at: clock.now + Math.max(0, ms) }); return id; },
    clearTimeout: (id) => { timers.delete(id); },
  };
  const advance = (to) => {
    clock.now = to;
    for (;;) {
      const due = [...timers.entries()].filter(([, t]) => t.at <= clock.now).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) return;
      timers.delete(due[0]);
      due[1].f();
    }
  };
  const make = new Function('deps', `
    const { waitingOf, waitingKey, sessions } = deps; const waitingCbs = [];
    const { Date, setTimeout, clearTimeout } = deps; const secretWaitsOf = () => [];
    ${fn('waitingView')}
    ${fn('waitingOnOf')}
    ${fn('noteWaiting')}
    ${fn('armWaitExpiry')}
    return { noteWaiting };
  `);
  const sessions = new Map();
  const { noteWaiting } = make({ waitingOf: (v) => W.waitingOf(v, { now: clock.now }), waitingKey: W.waitingKey, sessions, ...fakeTimers });
  const metas = [];
  const now = clock.now;
  const s = { id: 'x', state: 'waiting', waiting: new Map([['t1', { label: 'monitor', description: 'watch', until: now + 260_000 }]]), messages: [], pending: new Map(), limitResetsAt: now + 120_000, emitter: { emit: (_t, e) => metas.push(e.waitingOn) } };
  sessions.set('x', s);
  noteWaiting(s);
  ok(metas.length === 1 && metas[0] && metas[0].more === 1, 'two waits: the task and the usage limit', JSON.stringify(metas));
  ok(s.waitExpiry && s.waitExpiryAt === now + 120_000 && timers.size === 1, 'one timer, at the reset');
  advance(now + 119_000);
  ok(metas.length === 1, 'nothing before the reset');
  advance(now + 121_000);
  ok(metas.length === 2 && metas[1] && metas[1].kind === 'task' && !metas[1].more, 'at the reset, with nothing else happening, the limit wait clears', JSON.stringify(metas));
  ok(s.waitExpiryAt === now + 260_000 && timers.size === 1, 're-armed at the task\'s until');
  advance(now + 261_000);
  ok(metas.length === 3 && metas[2] === null, 'at the task\'s until, the task wait clears too', JSON.stringify(metas));
  ok(timers.size === 0, 'nothing armed after');
  ok(!s.waitExpiry, 'and no timer is left');
  ok(/if \(s\.waitExpiry\) \{ clearTimeout\(s\.waitExpiry\); s\.waitExpiry = null; \}\n\s*s\.emitter\.removeAllListeners\(\);/.test(ui), 'close clears the timer');
}

// One function for every place.
{
  const ui = read('src', 'claude-ui.js');
  ok(/waitingOn: waitingOnOf\(s\),/.test(ui) && /waitingOn: s\.proc \? waitingOnOf\(s\) : null,/.test(ui), 'the snapshot, meta() and the chat list carry waitingOn');
  ok(/s\.emitter\.emit\('event', \{ type: 'meta', waitingOn: w \}\);/.test(ui), 'a meta event when it changes');
  const web = read('src', 'webapp.js');
  ok(/notifyEvent\('needsInput', w \? `⏳ \$\{name\}\$\{proj\}: \$\{w\.words\}`/.test(web), 'the needs-input notification says the same words');
  ok(/'chat-waiting-on',/.test(read('src', 'client-version.js')), 'capability: chat-waiting-on');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed.');
process.exit(failed ? 1 : 0);
