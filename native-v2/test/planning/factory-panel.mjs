#!/usr/bin/env node
// The workbench's Factory panel (docs/build/redesign-8-cloud.md, job AC), end to end on a real server with runs that
// wait and work (the pictures' seed: test/tools/shots-seed-4a.mjs) and a stand-in Claude: the tree and its folds, the
// canvas, a person's transcript, a permission allowed, one denied, one answered too late and one answered elsewhere, a
// question answered, pause and resume, Stop, no run, a trigger, a switch between projects, and what a run draws.
//
//   CRUNDI_TEST_SEED=$PWD/native-v2/test/tools/shots-seed.mjs native-v2/tools/stub-server.sh 4780
//   VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json CRUNDI_TEST_SERVER=http://localhost:4780 CRUNDI_TEST_PORT=4781 \
//     NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/planning/factory-panel.mjs
//   kill $(cat /tmp/crundi-devtest-4780/server.pid)
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { totpNow } from '../../../src/auth-password.js';
import { FrameMeter } from '../../tools/frames.mjs';
import * as t from '../lib.mjs';
import { virtualOnly } from '../virtual.mjs';

const { sleep, check } = t;
const T = await start();
const P = (s) => s.planningArea?.factories?.panel;
const D = (s) => s.planningArea?.factories?.dialogs;
const panel = (...a) => T.ui('planning:factories-panel', ...a);
const post = async (body) => (await T.api.http('POST', '/api/factory-runs', body)).body;
const run = async (id) => (await T.api.http('GET', `/api/factory-runs/get?id=${id}`)).body.run;
const at = async (words) => { for (let i = 0; i < 20; i++) { const r = await T.ui('find', words); if (r?.w || r?.bounds || r?.x) return r; await sleep(150); } return null; };
/** A press on the control with these words, as a person's. */
const press = async (words) => { const r = await at(words); if (!r) { check(`"${words}" is on screen`, false, r); return; } const b = r.bounds || r; await T.mouse('move', b.x + b.w / 2, b.y + b.h / 2); await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2); };
/** The project open, its panel `px` wide with nothing beside it. */
const open = async (alias, px = 560) => {
  if ((await T.state()).project !== alias) await T.ui('select-project', alias);
  await T.until(`${alias} is open, and its own panel`, (s) => s.project === alias && P(s)?.project === alias);
  await wide(px);
};
// Beside it the project's running chat (the Director's), as the workbench keeps it: a layout without it
// would have it put back a moment later (chat::sync), moving the Director's band under a later check.
const wide = async (px) => {
  const s = await T.state(), one = (100 * px) / ((s.grid?.w || 1360) - 7), chat = (s.panes || []).find((k) => k.startsWith('live:')) || null;
  await T.ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [one, 100 - one], kids: [{ t: 'leaf', _id: 2, key: 'panel:factory' }, { t: 'leaf', _id: 3, key: chat }] }, next_id: 4 }));
  await sleep(400);
};
const live = (id) => (s) => P(s).state === 'live' && P(s).run?.id === id && P(s).run.came;
const kinds = (s) => P(s).run.waiting.map((w) => w.kind);

const made = JSON.parse(readFileSync(`/tmp/crundi-devtest-${new URL(T.SERVER).port}/shots-4a.json`, 'utf8'));
for (const id of [made.site, made.kiln]) await post({ action: 'recover', id, note: 'Carry on where you were.' });
for (let i = 0; i < 100 && !(await run(made.kiln)).view.waiting.some((w) => w.kind === 'permission'); i++) await sleep(200);
await T.d.send({ cmd: 'resize', w: 1440, h: 900 });
await T.ui('tab', 'workbench');

// ─── The tree ───
await open('orchard');
await panel('tree');
const tree = await T.until('Orchard\'s run is shown as its tree', (s) => live(made.site)(s) && P(s).view === 'tree' && P(s).shown?.tree?.length > 6);
check('it is named, at work, with a clock', P(tree).run.live && P(tree).run.clock && P(tree).run.name === 'Orchard website', P(tree).run);
const head = (s) => Object.values(s.headProps || {}).find((h) => h && JSON.stringify(h).includes('fac-')) || s.headProps?.['panel:factory'];
for (const [px, tools] of [[620, false], [440, true]]) { await wide(px); const h = head(await T.state()); check(`${px} wide the header ${tools ? 'folds' : 'has'} its own buttons`, h?.folds?.controls === tools || h?.folds?.tools === tools, h); }
await wide(560);
const rows = P(tree).shown.tree.length;
await press('Close all');
await T.until('Close all folds the departments', (s) => P(s).shown.tree.length < rows);
await T.ui('select-project', 'attic'); await T.until('(another project)', (s) => P(s)?.project === 'attic');
await open('orchard');
await T.until('the folds are kept for the run', (s) => live(made.site)(s) && P(s).shown?.tree?.length > 0 && P(s).shown.tree.length < rows);
await press('Open all');
await T.until('Open all shows every row', (s) => P(s).shown.tree.length === rows);
// A run at work draws its dots and its clocks, and nothing else.
await T.mouse('move', 5, 890);
await sleep(1500);
const parts = async (ms) => { const a = (await T.state()).renders || {}, m = T.frames.mark(); await sleep(ms); const b = (await T.state()).renders || {}; return { frames: T.frames.since(m).frames, drawn: Object.keys(b).filter((k) => /factor/.test(k) && b[k] !== a[k]).map((k) => `${k} ${b[k] - (a[k] || 0)}`) }; };
// (The tree holds the rows' dots and clocks, the tiles the time: each is drawn with its own.)
const clocks = (drawn, dots) => drawn.every((x) => { const [k, n] = x.split(' '); return (k === 'factory-tiles' && n <= 4) || (k === 'factory-tree' && (dots || n <= 4)); });
const busy = await parts(3000);
check('a run at work: only what holds a dot or a clock is drawn in 3 s', busy.frames > 0 && clocks(busy.drawn, true), busy);

// ─── A person's transcript over it ───
const person = (await run(made.site)).view.tree.find((r) => r.kind === 'branch' && r.target?.chatId);
await panel('row', person.id);
await T.until('a row\'s person: their transcript over the panel', (s) => P(s).over?.chat === person.target.chatId && P(s).shown?.over === person.target.chatId && P(s).over.back === 'Tree');
await T.key('Escape');
await T.until('Esc goes back to the tree', (s) => !P(s).over && P(s).view === 'tree');

// ─── The canvas ───
await panel('canvas');
await T.until('Canvas draws the run\'s graph, fitted to the panel, following', (s) => P(s).view === 'canvas' && P(s).shown?.canvas?.follow && P(s).shown.canvas.zoom > 0 && P(s).shown.canvas.cards >= 5);
const none = (await run(made.site)).view.tree.find((r) => r.target?.nodeId && !r.target?.chatId && r.kind !== 'ask');
await panel('tree');
await T.until('Tree is back, the canvas let go', (s) => P(s).view === 'tree' && !P(s).shown?.canvas);
if (none) { await panel('row', none.id); await T.until('a row nobody works on shows its step on the canvas', (s) => P(s).view === 'canvas' && JSON.stringify(P(s).shown.canvas).includes(none.target.nodeId)); }
await panel('tree');

// ─── Pause and Resume ───
await press('Pause');
await T.until('Pause asks how', (s) => P(s).shown?.pop);
await T.key('Escape');
await T.until('Esc closes it, the run goes on', (s) => !P(s).shown?.pop && P(s).run.act === 'Pause');
await panel('pause'); await sleep(300); await press('Let current steps finish');
await T.until('paused: Resume in its place, no clock', (s) => P(s).run.act === 'Resume' && !P(s).run.clock && !P(s).shown?.pop);
await press('Resume');
await T.until('and it goes on', (s) => P(s).run.act === 'Pause' && P(s).run.clock);

// ─── What waits: a permission allowed ───
await open('kiln');
const w = await T.until('Kiln\'s own run waits: a permission and a question', (s) => live(made.kiln)(s) && kinds(s).includes('permission') && kinds(s).includes('ask'));
const key = (s, kind) => P(s).run.waiting.find((x) => x.kind === kind).key;
await T.mouse('move', 5, 890);
await T.settle(800, 8000);
const quiet = await parts(3000);
check('a run that waits draws nothing in 3 s but its clocks, once a second', quiet.frames <= 8 && clocks(quiet.drawn), quiet);
const dev = (await run(made.kiln)).view.tree.find((r) => r.name === 'Repair')?.target?.chatId;
/** Another request of the developer's. */
const again = async () => { const r = await T.api.http('POST', `/api/ui-sessions/${dev}/send`, { text: 'You need permission to clean the folder again.' }); if (r.status >= 300 || r.body?.ok === false) check('(another request could be made)', false, r.body); };
await press('Allow once');
await T.until('Allow once: the server has it, and it is not asked any more', (s) => !kinds(s).includes('permission') && kinds(s).includes('ask'));
const log = async () => JSON.stringify((await run(made.kiln)).perms || (await T.api.http('GET', `/api/factory-runs/events?id=${made.kiln}&from=0`)).body.events.filter((e) => /perm/.test(e.type)));
check('it was allowed by the person', /allow/.test(await log()), (await log()).slice(-300));

// ─── A permission the server refuses ───
await again();
let s1 = await T.until('the next one comes by itself', (s) => kinds(s).includes('permission'));
await panel('card', key(s1, 'permission'));
await T.until('its whole card opens under its row', (s) => P(s).shown.card === key(s1, 'permission'));
// Answered elsewhere, and this client has not heard: its answer comes too late.
T.proxy.hold('GET /api/events');
const id1 = (await run(made.kiln)).view.waiting.find((x) => x.kind === 'permission').id;
check('(denied elsewhere)', (await post({ action: 'permission', id: id1, runId: made.kiln, allow: false, scope: 'once' })).ok);
await press('Allow for this run');
await T.until('too late: the server\'s words say so, and the card goes', (s) => /no longer waiting: it was denied/.test(JSON.stringify(s.toast)) && !kinds(s).includes('permission') && !P(s).shown.card);
T.proxy.hold('');

// ─── One answered elsewhere ───
await again();
s1 = await T.until('a third request, and the second one gone', (s) => kinds(s).includes('permission') && P(s).run.waiting.every((x) => !x.key.includes(id1)) && !P(s).shown.card);
await panel('card', key(s1, 'permission'));
await T.until('its card is open', (s) => !!P(s).shown.card);
const id2 = (await run(made.kiln)).view.waiting.find((x) => x.kind === 'permission').id;
await post({ action: 'permission', id: id2, runId: made.kiln, allow: true, scope: 'once' });
await T.until('answered elsewhere: the card goes by itself', (s) => !kinds(s).includes('permission') && !P(s).shown.card);

// ─── One denied ───
await again();
s1 = await T.until('a fourth request', (s) => kinds(s).includes('permission'));
await panel('card', key(s1, 'permission'));
await T.until('(its card is open)', (s) => !!P(s).shown.card);
await press('Deny');
await T.until('Deny: it is not asked any more', (s) => !kinds(s).includes('permission'));
check('and the server has it as denied', /deni|deny/.test((await log()).slice(-400)), (await log()).slice(-400));

// ─── The question ───
await panel('canvas');
await T.until('over the canvas: a line that says what waits', (s) => /Waiting for you/.test(P(s).run.line || '') && P(s).shown.canvas);
await panel('card', key(await T.state(), 'ask'));
await T.until('its card opens under the line', (s) => P(s).shown.card === key(s, 'ask'));
await press('1,240 °C');
await T.until('a reply answers it', (s) => !kinds(s).includes('ask'));
await panel('tree');

// ─── A switch ───
await T.ui('select-project', 'orchard');
const back = await T.until('back in Orchard: its own run, kept', (s) => P(s)?.project === 'orchard' && live(made.site)(s));
check('never the other project\'s', P(back).run.id === made.site, P(back)?.run?.id);

// ─── Stop, and no run ───
await wide(560);
const task = (await run(made.site)).task;
await panel('stop');
await T.until('Stop asks first', (s) => /Stop this factory/.test(JSON.stringify(s.dialog || s.planningArea.factories.dialog || '')));
await T.ui('dialog-answer', 'true', '');
const idle = await T.until('stopped: a new start, and the earlier run', (s) => P(s).state === 'idle' && P(s).earlier[0]?.chip === 'Stopped', 30000);
check('the earlier run is the one stopped', P(idle).earlier[0].id === made.site && task.includes(P(idle).earlier[0].task.slice(0, 20)), P(idle).earlier[0]);
await open('attic');
await T.until('a project where nothing ran', (s) => P(s).state === 'idle' && P(s).earlier.length === 0);
await press('Start a factory');
await T.until('Start a factory opens the form', (s) => D(s).start.open);
await T.key('Escape');
await T.until('Esc closes it', (s) => !D(s).start.open);
await T.mouse('move', 5, 890);
await T.settle(800, 8000);
const still = await parts(3000);
check('with no run it draws nothing', still.drawn.length === 0, still);

// A trigger of this project (test/planning/factories.mjs had it).
await press('Add a trigger');
await T.until('Add a trigger opens a new one', (s) => D(s).trigger.open && !D(s).trigger.loading && D(s).trigger.title === 'New trigger');
await T.ui('planning:factories-edit', 'trig', 'name', 'Cards to the team');
await T.ui('planning:factories-act', 'tr-save');
await T.until('saved: the panel lists it, Triggers open', (s) => !D(s).trigger.open && P(s).triggersOpen && P(s).triggers.some((x) => x.name === 'Cards to the team' && x.task === 'When a card enters To do'));

await T.end();

/** The client signed in on the seeded server, as t.begin() does it on a bare one (whose first project is its own). */
async function start() {
  const { CRUNDI_TEST_SERVER: SERVER, NATIVE_BIN: BIN, DISPLAY } = process.env, PORT = Number(process.env.CRUNDI_TEST_PORT || 0);
  if (!SERVER || !PORT || !BIN) { console.error('Set CRUNDI_TEST_SERVER, CRUNDI_TEST_PORT and NATIVE_BIN'); process.exit(2); }
  virtualOnly();
  const OUT = process.env.DRIVE_OUT || join(tmpdir(), 'crundi-v2-factory-panel-out');
  mkdirSync(OUT, { recursive: true });
  const api = t.client(SERVER), password = 'factory-panel-' + Math.random().toString(36).slice(2, 10);
  const setup = await api.http('POST', '/api/auth/setup', { method: 'password', password });
  if (!setup.body?.token) { console.error(`${SERVER} needs to be fresh`, setup.body); process.exit(2); }
  api.setToken(setup.body.token);
  const proxy = await t.proxy(SERVER), dir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-factory-panel-'));
  process.on('exit', () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* gone */ } });
  const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: dir, CRUNDI_OPEN_URL_FILE: join(dir, 'open-url.txt'), ZED_MEASUREMENTS: '1' };
  delete env.WAYLAND_DISPLAY;
  const log = createWriteStream(join(OUT, 'native-factory-panel.log')), app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let exited = false;
  app.on('exit', () => { exited = true; });
  app.stdout.pipe(log);
  const frames = new FrameMeter(app.stderr, (l) => log.write(l)), d = await t.driver(PORT, () => !exited);
  const state = async () => (await d.send({ cmd: 'state' })).state || {}, ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
  const T = {
    SERVER, api, d, frames, proxy, state, ui,
    key: (text) => d.send({ cmd: 'key', text, mods: [] }),
    mouse: (kind, x, y) => d.send({ cmd: 'mouse', kind, x, y }),
    async settle(quiet, max) { for (const end = Date.now() + max; Date.now() < end;) { const m = frames.mark(); await sleep(quiet); if (!frames.since(m).frames) return; } },
    async until(what, test, ms = 20000) {
      let last;
      for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { last = await state(); try { if (test(last)) { check(what, true); return last; } } catch { /* not yet */ } }
      check(what, false, last?.planningArea?.factories?.panel);
      return last;
    },
    async end() {
      check('the client is still there', !exited);
      app.kill(); proxy.close(); d.close();
      await sleep(300);
      const { passed, failed } = t.counts();
      console.log(`\n${passed} passed, ${failed} failed`);
      process.exit(failed ? 1 : 0);
    },
  };
  await ui('check-server', proxy.url);
  await T.until('the login step', (s) => s.signinStep === 'Login');
  await ui('sign-in-password', proxy.url, password, totpNow(setup.body.totpSecret));
  await T.until('signed in, online', (s) => s.signedIn && s.online, 30000);
  await ui('usage-clock', 'off');
  return T;
}
