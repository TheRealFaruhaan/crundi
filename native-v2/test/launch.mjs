// A new pane's launcher (docs/build/redesign-8-2.md 9.6, P1d), end to end
// against a fresh test server: Empty shell, "Claude" with Chat and Terminal,
// "Starts in …"; still, it draws nothing; Runs on with no PC, one PC (a fake
// PC joined to the server and on its link, as scripts/test-workers-chats.mjs
// joins one), its hint, a launch that goes there (the PC is asked to start
// it), and the PC gone (its choice with it). Bring changes back's dialog
// opens and asks first.
//
// Run as test/lib.mjs's header says (a FRESH stub server each run):
//   CRUNDI_TEST_SERVER=http://localhost:4530 CRUNDI_TEST_PORT=4531 NATIVE_BIN=… \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/launch.mjs

import * as t from './lib.mjs';
import WebSocket from 'ws';

const T = await t.begin('launch');
const snap = (f) => T.snap('launch', f);
const L = (s, key) => s?.launchers?.on?.[key];

await T.ui('tab', 'workbench');
let s = await T.until('a fresh project shows a launcher', (s) => s.panes?.some((k) => k.startsWith('pend:')));
const key = s?.panes.find((k) => k.startsWith('pend:'));
s = await T.until('"Starts in …" from the server\'s chat defaults', (s) => /^Starts (in |with Claude Code’s own setting)/.test(s.launchers?.starts || ''), 8000);

// No PC: no Runs on.
t.check('no PC: Runs on is not offered', (s?.launchers?.places || []).length === 0 && L(s, key)?.place === '', s?.launchers);
await snap('launcher');

// Still: nothing draws.
{
  await T.ui('toasts-clear');
  await T.settle(1500, 12000);
  const from = T.frames.mark();
  const r0 = (await T.state()).renders || {};
  await t.sleep(3000);
  const r1 = (await T.state()).renders || {};
  const idle = T.frames.since(from);
  const drew = Object.fromEntries(Object.keys(r1).filter((k) => r1[k] !== (r0[k] || 0)).map((k) => [k, r1[k] - (r0[k] || 0)]));
  t.check('a still launcher draws nothing for 3 s (no drift)', idle.frames === 0 && !drew.launcher, { idle, drew });
}

// One PC: joined and on its link, it is offered (the workers event asks again).
const join = await T.api.http('POST', '/api/workers', { action: 'join-self', name: 'Studio PC', deviceId: 'dev-studio', kind: 'native', version: '1.30', os: 'linux' });
t.check('a PC joined', join.body?.ok && join.body.key, join.body);
const got = [];
const ws = new WebSocket(T.SERVER.replace('http', 'ws') + '/api/workers/link', { headers: { Authorization: 'Bearer ' + join.body.key } });
ws.on('message', (raw) => { try { got.push(JSON.parse(raw.toString())); } catch { /* not ours */ } });
await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
ws.send(JSON.stringify({ type: 'hello', proto: 1, version: '0.4.0', kind: 'headless', name: 'Studio PC', caps: ['info', 'terminal', 'pause', 'jobs', 'chats'], chats: [],
  info: { os: 'linux', arch: 'x86_64', tools: { git: '2.4', claude: '2.1.300' }, allow: { chats: true, commands: true } } }));
s = await T.until('one PC: Runs on offers it (asked again on the workers event)', (s) => s.launchers?.places?.length === 1 && s.launchers.places[0].name === 'Studio PC', 15000);
const where = s?.launchers?.places?.[0]?.where;
t.check('This server is chosen first', L(s, key)?.place === '' && L(s, key)?.hint === '', L(s, key));
await snap('launcher-runs-on');
await T.ui('workbench:launcher-place', key, where);
s = await T.until('the PC chosen: its hint', (s) => L(s, key)?.place === where && L(s, key).hint === 'Runs on Studio PC: its own Claude, the project cloned there; changes come back to a branch here.');
await snap('launcher-runs-on-pc');

// Empty shell there: the PC is asked to start a shell (the create sent its where).
await T.ui('workbench:launcher-press', key, 'shell');
const spawn = await (async () => { const end = Date.now() + 20000; while (Date.now() < end) { const m = got.find((m) => m.type === 'chat.spawn'); if (m) return m; await t.sleep(200); } return null; })();
t.check('Empty shell on the PC: the PC is asked to start a shell in a terminal', spawn?.command === 'shell' && !!spawn.pty, spawn);
if (spawn) ws.send(JSON.stringify({ type: 'chat.started', chat: spawn.chat, pid: 4242 }));
await T.until('the launcher gave its place to the terminal', (s) => !s.panes?.includes(key), 20000);

// A second launcher: Chat there goes to the PC too (no pty: a chat).
await T.ui('workbench:add-pane', 'terminal');
s = await T.until('a new launcher', (s) => s.panes?.some((k) => k.startsWith('pend:')), 8000);
const key2 = s?.panes.find((k) => k.startsWith('pend:'));
t.check('a new launcher starts on this server', L(s, key2)?.place === '', L(s, key2));
await T.ui('workbench:launcher-place', key2, where);
await T.until('the PC chosen in it', (s) => L(s, key2)?.place === where);
const n0 = got.filter((m) => m.type === 'chat.spawn').length;
await T.ui('workbench:launcher-press', key2, 'chat');
const chatSpawn = await (async () => { const end = Date.now() + 20000; while (Date.now() < end) { const m = got.filter((m) => m.type === 'chat.spawn')[n0]; if (m) return m; await t.sleep(200); } return null; })();
t.check('Chat on the PC: the PC is asked to start Claude (no terminal)', !!chatSpawn && !chatSpawn.pty && !chatSpawn.command, chatSpawn);

// A third launcher, the PC chosen, then the PC goes: its choice goes with it.
await T.ui('workbench:add-pane', 'terminal');
s = await T.until('another launcher', (s) => s.panes?.filter((k) => k.startsWith('pend:')).length >= 1 && s.panes.some((k) => k.startsWith('pend:') && k !== key2), 8000);
const key3 = s?.panes.filter((k) => k.startsWith('pend:')).pop();
await T.ui('workbench:launcher-place', key3, where);
await T.until('the PC chosen in it', (s) => L(s, key3)?.place === where);
ws.close();
s = await T.until('the PC gone: Runs on goes, and its choice with it', (s) => (s.launchers?.places || []).length === 0 && L(s, key3)?.place === '', 15000);

// Bring changes back: the dialog opens and asks first (this chat is not on a PC now).
await T.ui('workbench:pull-open', 'nochat', 'Studio PC');
s = await T.until('Bring changes back opens titled by the PC, and asks', (s) => s.pull?.open && s.pull.title === 'Bring changes back from Studio PC', 8000);
s = await T.until('…a chat not on a PC: its failure in words, with Try again', (s) => s.pull?.screen === 'failed' && s.pull.shows?.text && s.pull.shows.again === true, 10000);
t.check('…and no watch while nothing goes', s?.pull?.watch === false, s?.pull);
await snap('pull-failed');
await T.ui('workbench:pull-act', 'close');
await T.until('Close shuts it', (s) => s.pull?.open === false);

await T.end();
