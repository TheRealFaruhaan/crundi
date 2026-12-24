#!/usr/bin/env node
// A factory's run opens from everywhere (docs/build/redesign-8-cloud.md, job AK), on a real server with runs: a system
// notification about a factory, a run's link in it, in a message and in the Inbox, a Kanban card's run line; a run of
// another project switches to it first, one that is gone says so in the server's words, and none of it is a collaborator's.
//
//   CRUNDI_TEST_SEED=$PWD/native-v2/test/tools/shots-seed.mjs native-v2/tools/stub-server.sh 4780
//   CRUNDI_TEST_SERVER=http://localhost:4780 CRUNDI_TEST_PORT=4781 NATIVE_BIN=… \
//     dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/open-run.mjs
//   kill $(cat /tmp/crundi-devtest-4780/server.pid)
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { front } from './desktop/kidcard.mjs';
import * as t from './lib.mjs';

const { sleep, check } = t;
const REAL = process.env.CRUNDI_TEST_SERVER, made = JSON.parse(readFileSync(`/tmp/crundi-devtest-${new URL(REAL).port}/shots-4a.json`, 'utf8'));
const F = await front(REAL);
process.env.CRUNDI_TEST_SERVER = F.url;
process.on('exit', () => rmSync(`/tmp/crundi-devtest-${new URL(F.url).port}`, { recursive: true, force: true }));
// (The seed's projects are there already: Demo stands first, so it is the one that opens.)
F.answers['/api/projects'] = (v) => ({ ...v, projects: [...v.projects].sort((x, y) => (y.alias === 'demo') - (x.alias === 'demo')) });
const T = await t.begin('open-run');
const KEY = readFileSync(`/tmp/crundi-devtest-${new URL(REAL).port}/data/.api-key`, 'utf8').trim();
/** A message to the owner, as a chat of Demo sends it. */
const tell = (message) => fetch(`${REAL}/api/mcp/call`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Api-Key': KEY }, body: JSON.stringify({ tool: 'send_message_to_user', args: { alias: 'demo', message } }) }).then((r) => r.json());
await T.d.send({ cmd: 'resize', w: 1440, h: 900 });

const V = (s) => s.planningArea?.factories?.viewer;
const http = async (path, body) => (await T.api.http(body ? 'POST' : 'GET', path, body)).body;
const [a, b] = [made.merged, made.site];
// (The seed's server was stopped, so its runs are found crashed: this one goes on, with its Director.)
await http('/api/factory-runs', { action: 'recover', id: b, note: 'Carry on where you were.' });
let runs = [];
for (let i = 0; i < 60 && !runs.find((r) => r.id === b)?.managerChatId; i++) { await sleep(250); runs = (await http('/api/factory-runs')).runs; }
const run = (id) => runs.find((r) => r.id === id);
const opened = (id) => (s) => s.tab === 'factories' && s.project.toLowerCase() === run(id).project.toLowerCase() && V(s)?.id === id && V(s).shown;
const browser = join(T.configDir, 'open-url.txt');
/** Somewhere else, in another project than the run's. */
const elsewhere = async (tab = 'media') => {
  await T.ui('select-project', 'demo'); await T.ui('tab', tab); await T.ui('toasts-clear');
  await T.until(`(Demo, ${tab})`, (s) => s.project === 'demo' && s.tab === tab);
};
check('the seed has its runs', run(a) && run(b)?.managerChatId, runs.map((r) => [r.id, r.project, r.status]));

// ─── A notification ───
await elsewhere();
await T.ui('desktop:notify-show', `Factory: ${run(b).factoryName}`, 'It waits for you', `/chat/${run(b).managerChatId}`);
await T.ui('desktop:notify-click', run(b).managerChatId);
await T.until('a click on a factory\u2019s notification opens its run, in its project', opened(b));
await elsewhere();
await T.ui('desktop:notify-show', 'The run is done', '', `/#factory-run=${a}`);
await T.ui('desktop:notify-click', `/#factory-run=${a}`);
await T.until('one with a run\u2019s link opens that run', opened(a));
await elsewhere();
await T.ui('desktop:notify-show', 'Harbour', 'The chat is done', '/chat/no_run_of_this');
await T.ui('desktop:notify-click', 'no_run_of_this');
await T.until('a chat\u2019s own notification goes to the chats as before', (s) => s.tab === 'workbench', 8000);

// ─── One that is gone ───
await elsewhere();
await T.ui('desktop:notify-click', '/#factory-run=run_long_gone');
await T.until('a run that is gone says so', (s) => s.toast === 'Run not found', 8000);
check('…where the person is', ((s) => s.tab === 'media' && s.project === 'demo')(await T.state()));
F.answers['/api/factory-runs/get'] = () => ({ ok: false, error: 'The disk is full' });
await T.ui('toasts-clear');
await T.ui('desktop:notify-click', '/#factory-run=run_not_read');
await T.until('one that cannot be read says why', (s) => s.toast === 'The disk is full', 8000);
delete F.answers['/api/factory-runs/get'];

// ─── A chat ───
const link = (id) => `[Open the run](${F.url}/#factory-run=${id})`;
await elsewhere('workbench');
await T.ui('new-chat');
await T.until('(a chat)', (s) => s.chat && s.chatState === 'idle', 30000);
/** The link in the chat's last message, pressed. */
const inChat = async (id) => {
  await T.ui('chat-event', JSON.stringify({ type: 'entry', entry: { id: `link-${id}`, kind: 'assistant-text', text: link(id) } }));
  let at = null;
  for (let i = 0; i < 20 && !at; i++) { await sleep(200); at = (await T.ui('log-texts')).texts?.filter((x) => x.text.includes('Open the run')).at(-1); }
  if (!at) return check('(the link is on the screen)', false);
  await sleep(300);
  await T.mouse('move', at.x + 20, at.y + at.h / 2);
  await T.mouse('click', at.x + 20, at.y + at.h / 2);
};
await inChat('run_long_gone');
await T.until('a link in a chat to a run that is gone says so', (s) => s.toast === 'Run not found', 8000);
check('…and the chat stays', ((s) => s.tab === 'workbench' && s.project === 'demo')(await T.state()));
await T.ui('toasts-clear');
await inChat(a);
await T.until('a link in a chat opens the run, in its project', opened(a));

// ─── The Inbox ───
const box = (s) => s.areas?.desktop?.inbox || {};
const told = [];
/** The link in a new message (the only one there), pressed. */
const inInbox = async (id) => {
  if (told.length) await http('/api/inbox/delete', { ids: told });
  const { inboxId } = await tell(`A run to look at\n\n${link(id)}`);
  told.push(inboxId);
  await elsewhere('inbox');
  await T.until('(its message)', (s) => box(s).threads?.length >= 1);
  await T.ui('desktop:inbox-open', box(await T.state()).threads[0].key);
  await T.until('(…on the screen)', (s) => box(s).items?.some((m) => m.id === inboxId));
  await sleep(600);
  const at = await T.ui('find', 'Open the run');
  if (!check('(the link is on the screen)', at.ok, at)) return;
  await T.mouse('move', at.x + 20, at.y + 8);
  await T.mouse('click', at.x + 20, at.y + 8);
};
await inInbox(b);
await T.until('a link in an Inbox message opens the run, in its project', opened(b));
await inInbox('run_long_gone');
await T.until('…and says so when it is gone', (s) => s.toast === 'Run not found' && s.tab === 'inbox', 8000);
await elsewhere('inbox');
await T.ui('planning:factories-act', 'open-run', b);
await T.until('a message\u2019s Open for a run opens it too', opened(b));

// ─── A Kanban card ───
await elsewhere('kanban');
const kpost = (body) => http('/api/kanban', { project: 'demo', ...body });
const card = (await kpost({ action: 'addTask', title: 'Frost warnings', status: 'in_progress' })).task;
const withRun = (id) => (v) => ({ ...v, ...(v.board ? { board: { ...v.board, tasks: v.board.tasks.map((x) => (x.id === card.id ? { ...x, run: { id, short: 'r1', status: 'done', factoryName: run(id)?.factoryName || 'Web app' } } : x)) } } : {}), ...(v.tasks ? { tasks: v.tasks.map((x) => (x.id === card.id ? { ...x, run: { id, short: 'r1', status: 'done', factoryName: 'Web app' } } : x)) } : {}) });
const K = (s) => s.planningArea?.kanban;
const line = async (what, id, then) => {
  F.answers['/api/kanban'] = withRun(id);
  F.say('kanban', { project: 'demo' });
  await T.ui('tab', 'media'); await T.ui('tab', 'kanban');
  const s = await T.until('(its run line)', (p) => K(p)?.boxes?.controls.some((c) => c.id === card.id && c.control === 'run'), 10000);
  if (!s) return;
  await sleep(400);
  const c = K(await T.state()).boxes.controls.find((x) => x.id === card.id && x.control === 'run');
  await T.mouse('move', c.x + 20, c.y + c.h / 2);
  await T.mouse('click', c.x + 20, c.y + c.h / 2);
  await T.until(what, then, 10000);
};
await line('a press on a card\u2019s run line opens it, in its project', a, opened(a));
await elsewhere('kanban');
await line('…and says so when it is gone', 'run_long_gone', (s) => s.toast === 'Run not found' && s.tab === 'kanban');
delete F.answers['/api/kanban'];

// ─── Never for a collaborator ───
await elsewhere();
F.answers['/api/state'] = (v) => ({ ...v, role: 'collaborator' });
F.say('state', { ...(await http('/api/state')), role: 'collaborator' });
await sleep(800);
await T.ui('desktop:notify-click', `/#factory-run=${a}`);
await T.until('a collaborator hears the server\u2019s words', (s) => s.toast === 'Not available to collaborator access.', 8000);
check('…and is not led to the run', ((s) => s.tab === 'media' && s.project === 'demo')(await T.state()), (await T.state()).tab);
check('no link went to the system\u2019s browser', !existsSync(browser), existsSync(browser) && readFileSync(browser, 'utf8'));
F.close();
await T.end();
