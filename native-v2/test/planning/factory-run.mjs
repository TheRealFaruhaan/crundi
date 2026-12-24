#!/usr/bin/env node
// The Factories tab's run screen (docs/build/redesign-8-cloud.md, job AD), end to end on a real server with runs that
// wait and work (the pictures' seed: test/tools/shots-seed-4a.mjs) and a stand-in Claude: Live with its canvas and the
// docked Director's chat, a step's card, a person's transcript, the replay and back, Pause and Resume, what waits
// answered in the docked chat, Detail with its limits, the run's diff, how a finished run ends, Recover, the ways in, and
// what a run draws while nobody touches it.
//
//   CRUNDI_TEST_SEED=$PWD/native-v2/test/tools/shots-seed.mjs native-v2/tools/stub-server.sh 4780
//   VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json CRUNDI_TEST_SERVER=http://localhost:4780 CRUNDI_TEST_PORT=4781 \
//     NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node native-v2/test/planning/factory-run.mjs
//   (RUN_PARTS=live,kiln … runs some parts; each needs a fresh server, so several side by side take under a minute.)
//   kill $(cat /tmp/crundi-devtest-4780/server.pid)
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { totpNow } from '../../../src/auth-password.js';
import { FrameMeter } from '../../tools/frames.mjs';
import * as t from '../lib.mjs';

const { sleep, check } = t;
const T = await start();
const F = (s) => s.planningArea?.factories || {};
const V = (s) => F(s).viewer;
const view = (...a) => T.ui('planning:factories-run', ...a);
const act = (a, x = '', y = '') => T.ui('planning:factories-act', a, x, y);
const post = async (body) => (await T.api.http('POST', '/api/factory-runs', body)).body;
const run = async (id) => (await T.api.http('GET', `/api/factory-runs/get?id=${id}`)).body.run;
const events = async (id) => (await T.api.http('GET', `/api/factory-runs/events?id=${id}&from=0`)).body.events;
const at = async (words) => { for (let i = 0; i < 20; i++) { const r = await T.ui('find', words); if (r?.w || r?.bounds || r?.x) return r; await sleep(150); } return null; };
/** A press on the control with these words, as a person's. */
const press = async (words) => { const r = await at(words); if (!r) { check(`"${words}" is on screen`, false, r); return; } const b = r.bounds || r; await T.mouse('move', b.x + b.w / 2, b.y + b.h / 2); await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2); };
const open = async (id, project) => {
  if (project && (await T.state()).project !== project) { await T.ui('select-project', project); await T.until(`${project} is open`, (s) => s.project === project); }
  await T.ui('tab', 'factories');
  await act('open-run', id);
  return T.until(`the run is on show`, (s) => V(s)?.id === id && V(s).came && V(s).shown);
};
const away = () => T.mouse('move', 5, 890);
/** What was drawn in so many ms: the views by name with how often, and the frames. */
const drawn = async (ms) => {
  const a = (await T.state()).renders || {}, m = T.frames.mark();
  await sleep(ms);
  const b = (await T.state()).renders || {};
  return { frames: T.frames.since(m).frames, views: Object.fromEntries(Object.keys(b).filter((k) => b[k] !== a[k]).map((k) => [k, b[k] - (a[k] || 0)])) };
};
// (The window's own bar at its top is not the run's.)
// (A dot is drawn with the views round it; what stands beside it is not.)
const DOTS = ['canvas-dot', 'canvas-clock', 'canvas-bar', 'canvas-frame', 'fx-run', 'fx-run-strip', 'fx-run-top'];
const only = (d, ...names) => Object.keys(d.views).filter((k) => k !== 'top-bar').every((k) => names.includes(k));

const made = JSON.parse(readFileSync(`/tmp/crundi-devtest-${new URL(T.SERVER).port}/shots-4a.json`, 'utf8'));
// (The seed's server was stopped: its runs are found crashed, but for Loom's they go on.)
const PARTS = (process.env.RUN_PARTS || 'live,past,detail,kiln,mill,loom,ways').split(','), part = (...p) => p.some((x) => PARTS.includes(x));
const back = async (id) => { await post({ action: 'recover', id, note: 'Carry on where you were.' }); };
if (part('live', 'past', 'detail', 'ways')) await back(made.site);
await T.d.send({ cmd: 'resize', w: 1440, h: 900 });

let s = await T.state(), total = 0;
if (part('live', 'past', 'detail')) s = await open(made.site, 'orchard');

// ─── Live ───
if (part('live')) {
check('Live: its name, its id, at work, with a clock', V(s).view === 'live' && V(s).title === 'Orchard website' && V(s).short && V(s).running && V(s).clock && V(s).state === 'Running', V(s));
check('the canvas draws its steps', V(s).shown.canvas?.cards >= 10, V(s).shown.canvas);
s = await T.until('the Director\'s chat is docked, live, with what was said', (x) => V(x).shown.dock?.chat === V(x).director && V(x).shown.dock.messages > 0);
check('who works stands under the bar', V(s).working.length >= 2 && V(s).working.every((w) => w.name && w.chat), V(s).working);
await away();
await sleep(2500);
const busy = await drawn(3000);
check('one at work: only its dots and clocks move in 3 s', only(busy, ...DOTS), busy);
check('and what holds a clock alone once a second', (busy.views['canvas-bar'] || 0) <= 6, busy.views);

// ─── A step, a person ───
const node = (who) => V(s).nodes.find((n) => n.who === who || n.id === who)?.id;
await view('step', node('planner'));
s = await T.until('a step\'s card: who, now, its visit', (x) => V(x).step?.name === 'Planner' && V(x).step.visits.length === 1);
await view('press', node('basketdev'));
s = await T.until('a person at work: their transcript over the canvas, the docked chat beside it', (x) => V(x).transcript && V(x).shown.over?.chat === V(x).transcript.chat && V(x).shown.over.back === 'Canvas' && V(x).shown.dock);
await T.until('with what was said in it', (x) => V(x).shown.over.messages > 0);
const said = V(await T.state()).shown.over.messages;
await view('head', 'send', 'One word from the run\'s screen');
await T.until('it can be written in', (x) => V(x).shown.over.messages > said || JSON.stringify(V(x).shown.over).includes('queued'), 8000);
await view('head', 'rename', 'Basket, renamed');
await T.until('and renamed', (x) => V(x).shown.over.title === 'Basket, renamed');
await press('Canvas');
await T.until('"Canvas" leads back', (x) => !V(x).transcript && !V(x).shown.over && V(x).shown.canvas);

// ─── The docked chat ───
await view('head', 'send', 'Hello from the run');
await T.until('the Director\'s chat takes a message', (x) => V(x).shown.dock.messages > 0);
await view('chat', 'width', '520');
await T.until('its width is the person\'s', (x) => V(x).chatW === 520);
await view('chat', 'width', '5000');
await T.until('and 60% of the screen at most', (x) => V(x).chatW > 520 && V(x).chatW < 900);
await view('chat', 'width', '420');
await view('chat', 'hide');
await T.until('put away: the canvas has its room', (x) => V(x).chatHidden && !V(x).shown.dock);
await view('chat', 'show');
await T.until('and back', (x) => !V(x).chatHidden && V(x).shown.dock);

}

// ─── The replay ───
if (part('past')) {
s = await T.state();
total = V(s).slider.total;
await view('at', '3');
s = await T.until('a past moment: its line, "Replay", no clock, nobody at work', (x) => !V(x).live && V(x).slider.n === 3 && !V(x).clock && V(x).working.length === 0 && /^Replay/.test(V(x).state));
await away();
await T.settle(800, 8000);
const past = await drawn(3000);
check('it draws nothing', Object.keys(past.views).filter((k) => /^(fx-run|canvas|factory|chat)/.test(k)).length === 0, past);
await press('Step forward');
await T.until('a line on', (x) => V(x).slider.n === 4);
await press('Back to live');
await T.until('Back to live: the last line, its clock', (x) => V(x).live && V(x).slider.n === V(x).slider.total && V(x).slider.total >= total && V(x).clock);

// ─── Pause ───
await press('Pause');
await T.until('Pause asks how', (x) => V(x).asking === false);
await press('Carry on by itself when usage resets');
await T.until('(ticked)', (x) => V(x).asking === true);
await T.key('Escape');
await T.until('Esc puts it away, the run goes on', (x) => V(x).asking === null && V(x).pause);
await press('Pause');
await press('Let current steps finish');
await T.until('paused: Resume, no clock, a line that says so', (x) => V(x).resume && !V(x).pause && !V(x).clock && V(x).need?.act === 'Resume' && V(x).state === 'Paused');
check('and the server has it', !!(await run(made.site)).paused);
await press('Resume');
await T.until('and it goes on', (x) => V(x).pause && V(x).clock && !V(x).need);

}

// ─── Detail ───
const D = (x) => V(x).detail;
if (part('detail')) {
total = V(await T.state()).slider.total;
await view('detail');
s = await T.until('Detail: the handoffs, newest first, the lanes, the limits, the cost', (x) => V(x).view === 'detail' && V(x).detail.rows.length > 20 && V(x).detail.lanes.length > 3 && V(x).detail.limits.length > 1 && V(x).detail.costs.length > 2);
check('a crash and what was said when it went on have their rows, with their words', D(s).rows.some((r) => r.main === 'Crashed' && r.tone === 'bad' && r.sub) && D(s).rows.some((r) => r.main === 'Recovered' && r.sub === 'Carry on where you were.'), D(s).rows.slice(0, 4));
await view('filter', 'Needs you');
await T.until('one filter', (x) => D(x).filter === 'Needs you' && D(x).rows.length < D(x).total);
await view('filter', 'All');
await view('dept', 'Shop lead');
await T.until('another department: its lanes and rounds', (x) => D(x).lanes[0]?.name === 'Shop lead' && /^Shop lead, out since/.test(D(x).deptLine));
await press('Change');
await T.until('Change opens the limits\' fields', (x) => D(x).change);
await view('limit', 'pauseAt5h', '85');
await view('apply', 'usage');
await T.until('Apply: the server\'s number, the fields put away', (x) => !D(x).change);
check('and the server has it', (await run(made.site)).limits?.pauseAt5h === 85, (await run(made.site)).limits);
await view('mode', 'team', 'bypass');
await T.until('the team\'s mode', (x) => D(x).teamBypass);
await view('mode', 'team', 'ask');
await T.until('and back', (x) => !D(x).teamBypass);
await away();
await T.settle(800, 8000);
const detail = await drawn(3000);
check('Detail draws no more than its clocks in 3 s', !Object.keys(detail.views).some((k) => /^canvas/.test(k)) && (detail.views['fx-run-limits'] || 0) <= 4 && !detail.views['fx-run-handoffs'] && !detail.views['fx-run-lanes'] && !detail.views['fx-run-history'], detail);
const row = D(await T.state()).rows.find((r) => r.replay > 1 && r.replay < total);
await view('jump', String(row.replay));
await T.until('a row goes to its moment on the canvas', (x) => V(x).view === 'live' && V(x).slider.n === row.replay && V(x).shown.canvas);
await view('now');

}

// ─── What waits: answered in the docked chat ───
if (part('kiln')) {
await back(made.kiln);
for (let i = 0; i < 100 && !(await run(made.kiln)).view.waiting.some((w) => w.kind === 'permission'); i++) await sleep(200);
s = await open(made.kiln, 'kiln');
check('Kiln\'s run waits on the person, and says for what', V(s).state === 'Waiting on you' && /The kiln/.test(V(s).need?.text) && V(s).need.act === 'Answer', V(s));
await T.until('its Director\'s chat needs input', (x) => V(x).shown.dock?.messages > 0);
await away();
await T.settle(1200, 8000);
const quiet = await drawn(3000);
check('a run that waits draws nothing in 3 s but its clocks', quiet.frames <= 8 && Object.entries(quiet.views).every(([k, n]) => DOTS.concat('fx-run-top').includes(k) && k !== 'canvas-dot' && n <= (k === 'canvas-clock' ? 16 : 4)), { ...quiet, working: V(await T.state()).working, nodes: V(await T.state()).nodes.filter((n) => n.state || n.dot) });
await press('Allow once');
for (let i = 0; i < 60 && (await run(made.kiln)).view.waiting.some((w) => w.kind === 'permission'); i++) await sleep(150);
check('Allow once in the band: the server has it', (await events(made.kiln)).some((e) => /perm/.test(e.type) && /allow/.test(JSON.stringify(e))) && !(await run(made.kiln)).view.waiting.some((w) => w.kind === 'permission'));
await press('Answer');
await T.until('Answer leads to where it is answered', (x) => V(x).view === 'detail' && D(x).asked);
await press('1,240 °C');
for (let i = 0; i < 60 && (await run(made.kiln)).view.waiting.some((w) => w.kind === 'ask'); i++) await sleep(150);
await T.until('the answer is the run\'s: nothing is asked any more', (x) => !D(x).asked && !V(x).need);

}

// ─── Finished: its diff, and what becomes of it ───
if (part('mill')) {
await back(made.mill);
for (let i = 0; i < 100 && (await run(made.mill)).status !== 'finishing'; i++) await sleep(200);
s = await open(made.mill, 'mill');
check('a finished run waits for the decision', /your decision/.test(V(s).state) && V(s).need.act === 'Open the result', V(s).state);
await view('detail');
await T.until('Detail says how it stands', (x) => D(x).merge.finishing);
await view('press', 'diff');
s = await T.until('Open the diff: its files, the first one\'s lines', (x) => V(x).diff?.files?.length === 2 && V(x).diff.lines);
await press('Open in a window');
await T.until('in a window of its own', (x) => JSON.stringify(x.views || x.windows || x).includes('factory-diff') || !V(x).diff);
await T.key('Escape');
await view('diff-close');
await T.until('and closed', (x) => !V(x).diff);
await view('press', 'discard');
await T.until('Discard asks first', (x) => /Discard this run/.test(JSON.stringify(x.dialog || F(x).dialog || '')));
await T.ui('dialog-answer', 'false', '');
check('refused: nothing happened', (await run(made.mill)).status === 'finishing', (await run(made.mill)).status);
await view('press', 'keep');
await T.until('Keep the branch: the run is over', (x) => !V(x).running && D(x).merge.end && !D(x).merge.finishing, 30000);

}

// ─── Crashed: Recover with a note ───
if (part('loom')) {
s = await open(made.loom, 'loom');
check('a crash, with its reason and Recover', V(s).state === 'Crashed' && V(s).need.tone === 'bad' && V(s).need.act === 'Recover' && !V(s).clock, V(s).need);
await view('detail');
await view('note', 'Use the other loom');
await view('recover-note');
await T.until('Recover: it goes on', (x) => V(x).state !== 'Crashed' && !D(x).crash, 30000);
check('and the note went with it', JSON.stringify(await events(made.loom)).includes('Use the other loom'));
await view('stop');
await T.until('Stop asks first', (x) => /Stop this factory/.test(JSON.stringify(x.dialog || F(x).dialog || '')));
await T.ui('dialog-answer', 'true', '');
await T.until('stopped: no controls, its past to look at', (x) => !V(x).running && !V(x).stop && !V(x).pause && V(x).slider.total > 1, 30000);

}

// ─── The ways in, and the editor's unsaved changes ───
if (part('ways')) {
s = await open(made.site, 'orchard');
await press('Factories');
await T.until('the crumb leads back to the list', (x) => !V(x));
await T.ui('select-project', 'orchard');
await T.until('(Orchard)', (x) => x.project === 'orchard');
await act('edit', (await T.api.http('GET', '/api/factories')).body.factories[0].id);
await T.until('(an editor is open)', (x) => F(x).editor?.name);
T.proxy.fail?.('POST /api/factories');
await T.ui('planning:factories-edit', 'ed', 'name', '');
await sleep(300);
await act('open-run', made.site);
s = await T.until('a run opened over the editor: the changes are saved, or asked about', (x) => V(x)?.id === made.site || /unsaved|not saved|valid|name/i.test(JSON.stringify(x.dialog || F(x).dialog || '')));
if (!V(s)) { await T.ui('dialog-answer', 'true', ''); await T.until('answered: the run is there', (x) => V(x)?.id === made.site); }
}

await T.end();

/** The client signed in on the seeded server, as t.begin() does it on a bare one (whose first project is its own). */
async function start() {
  const { CRUNDI_TEST_SERVER: SERVER, NATIVE_BIN: BIN, DISPLAY } = process.env, PORT = Number(process.env.CRUNDI_TEST_PORT || 0);
  if (!SERVER || !PORT || !BIN) { console.error('Set CRUNDI_TEST_SERVER, CRUNDI_TEST_PORT and NATIVE_BIN'); process.exit(2); }
  if (!DISPLAY || DISPLAY === ':0') { console.error('Run under xvfb-run.'); process.exit(2); }
  const OUT = process.env.DRIVE_OUT || join(tmpdir(), 'crundi-v2-factory-run-out');
  mkdirSync(OUT, { recursive: true });
  const api = t.client(SERVER), password = 'factory-run-' + Math.random().toString(36).slice(2, 10);
  const setup = await api.http('POST', '/api/auth/setup', { method: 'password', password });
  if (!setup.body?.token) { console.error(`${SERVER} needs to be fresh`, setup.body); process.exit(2); }
  api.setToken(setup.body.token);
  const proxy = await t.proxy(SERVER), dir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-factory-run-'));
  process.on('exit', () => { try { rmSync(dir, { recursive: true, force: true }); } catch { /* gone */ } });
  const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: dir, CRUNDI_OPEN_URL_FILE: join(dir, 'open-url.txt'), ZED_MEASUREMENTS: '1' };
  delete env.WAYLAND_DISPLAY;
  const log = createWriteStream(join(OUT, 'native-factory-run.log')), app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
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
      check(what, false, last?.planningArea?.factories?.viewer);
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
