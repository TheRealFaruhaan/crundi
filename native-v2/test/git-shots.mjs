#!/usr/bin/env node
// Git's screens of the client, to lay beside the web's of the same names
// (screens/redesign-8/web/git-<name>-web.png): the client signed in to the
// shots front (test/tools/shots-server.mjs), in each state of
// test/tools/shots-states-4a.mjs that this job has, a picture of the window as
// screens/redesign-8/cloud/U/<name>-native.png.
//
//   node test/tools/shots-server.mjs up 4784        (it prints the front's address)
//   CRUNDI_TEST_PORT=4790 NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/git-shots.mjs http://127.0.0.1:4785 [name …]
//   node test/tools/shots-server.mjs down 4784
//
// The states that change the repositories come last; a second run wants a fresh server.
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [FRONT, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/git-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
const DIR = process.env.PAIRS_DIR || process.env.SHOTS_DIR || fileURLToPath(new URL('../screens/redesign-8/cloud/U/', import.meta.url));
mkdirSync(DIR, { recursive: true });
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-gitshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-git-shots.log'));
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, XDG_CONFIG_HOME: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const act = (op, ...args) => ui(`workspace:git-${op}`, ...args);
const git = async () => (await state()).workspace?.git || {};
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
async function until(what, test, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s.workspace?.git || {}, s)) return s; } catch { /* not yet */ } if (exited) throw new Error('the client ended'); await sleep(120); }
  console.log(`(not seen: ${what})`);
  return null;
}
const press = async (words, button) => { const f = await ui('find', words); if (!f?.ok) { console.log(`(not found: ${words})`); return false; } await d.send({ cmd: 'mouse', kind: 'click', x: f.x + f.w / 2, y: f.y + f.h / 2, ...(button ? { button } : {}) }); return true; };
async function picture(file) {
  await ui('toasts-clear');
  await sleep(350);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(DIR, `${file}.png`)]);
  console.log(`ok    ${file}.png (${w.w}x${w.h})`);
}

const open = async (project) => { await ui('select-project', project); await until(`${project} open`, (_, s) => s.project === project); };
/** Git's tab of a project, its changes on show. */
async function tab(project) {
  await open(project);
  await ui('tab', 'git');
  await until('git is read', (g) => g.project === project && g.state === 'ok');
  if ((await git()).mode === 'graph') await act('mode', 'changes');
  await act('back'); await act('back');
}
const file = async (f, staged = '0') => { await act('open', f, staged); await until(`the diff of ${f}`, (g) => (g.diff?.file === f && g.diff.view?.ready) || (g.conflict?.file === f && !g.conflict.reading)); await sleep(500); };
const SERVER = () => file('src/server.js');
const key = (text) => d.send({ cmd: 'key', text, mods: [] });
/** The graph on show, its rows read. */
const GRAPH = async () => { await act('show', 'graph'); await until('the graph', (g) => g.graph?.graph?.rows > 5 || g.graph?.graph?.rows?.length > 5); await sleep(900); };
/** A commit of the graph by its message (its rows are painted: no words to find), opened or its menu. */
const inGraph = (subject, menu) => async () => {
  await GRAPH();
  const g = (await git()).graph || {}, i = (g.first || []).findIndex((r) => r.subject === subject);
  if (i < 0) { console.log(`(not found: ${subject})`); return; }
  await (menu ? act('show', 'menu', String(i + (g.work != null ? 1 : 0))) : act('show', 'commit', g.first[i].hash.slice(0, 7)));
  await sleep(menu ? 500 : 1200);
};
async function panel(project, w = 420) {
  await open(project);
  await ui('tab', 'workbench');
  const gw = (await state()).grid?.w || 1100, first = (100 * w) / (gw - 7);
  await ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [first, 100 - first], kids: [{ t: 'leaf', _id: 2, key: 'panel:git' }, { t: 'leaf', _id: 3, key: null }] }, next_id: 4 }));
  await sleep(2500);
}

// [name, project, how, scene, small]
const T = 'try-git';
const STATES = [
  ['changes', T, SERVER, null, true],
  ['unified', T, async () => { await SERVER(); await act('layout', 'unified'); }],
  ['lines', T, async () => { await SERVER(); await act('lines', '0', '3'); }],
  ['whole', T, async () => { await SERVER(); await act('whole', '1'); await sleep(900); }],
  ['menu-file', T, async () => { await SERVER(); await act('layout', 'split'); await act('whole', '0'); await sleep(600); await act('file-menu', 'src/server.js'); await sleep(400); }],
  ['repo-picker', T, async () => { await press('gitproj'); await sleep(400); }],
  ['repos', 'try-two', async () => { await press('index.html'); await sleep(1500); }],
  ['compare', T, async () => { await act('mode', 'graph'); await act('tool', 'compare', 'dev', 'feature/ready'); await until('compared', (g) => g.tool?.diff?.view?.ready); await sleep(400); }],
  ['history', T, async () => { await SERVER(); await act('tool', 'history', 'src/server.js'); await until('the history', (g) => g.tool?.diff?.view?.ready); await sleep(400); }],
  ['blame', T, async () => { await SERVER(); await act('tool', 'blame', 'src/server.js'); await until('the blame', (g) => g.tool?.data); await sleep(400); }],
  ['merge-side', T, async () => { await act('show', 'graph'); await until('the graph', (g) => JSON.stringify(g.graph || '').includes('8227363') || g.graph?.graph?.rows > 5 || g.graph?.graph?.rows?.length > 5); await act('show', 'commit', '8227363'); await sleep(1200); await act('show', 'against', '1'); await sleep(800); await press('src/part3.js'); await sleep(1200); }],
  // The web's graph, branch and stash rows (shots-states-4a.mjs) that leave the repositories as they are and that the
  // driver reaches (a branch's or tag's own menu is pressed on the painted graph: none).
  ['graph', T, GRAPH, null, true],
  ['commit', T, inGraph('Dev: README')],
  ['merge-commit', T, inGraph("Merge branch 'main' into dev")],
  ['menu-commit', T, inGraph('Dev: README', true)],
  ['branches', T, async () => { await press('dev'); await sleep(900); }],
  ['branch-new', T, async () => { await press('dev'); await sleep(900); await key('fix/basket'); await sleep(500); }],
  ['stashes', T, async () => { await press('Stashes'); await sleep(900); }],
  ['under-way', 'clash', null],
  ['conflict-choose', 'clash', () => file('src/clock.js'), null, true],
  ['conflict-edit', 'clash', async () => { await file('src/clock.js'); await act('conflict', 'edit'); await sleep(500); await act('conflict', 'edit'); }],
  ['conflict-deleted', 'clash', async () => { await act('conflict', 'choose'); await file('src/chimes.js'); }],
  ['conflict-resolved', 'clash', async () => { await press('docs/keeper.md'); await sleep(600); }],
  ['no-repository', 'attic', null],
  ['panel', T, null, null, false, 'panel'],
  ['panel-diff', T, async () => { await press('src/server.js'); await sleep(1500); }, null, false, 'panel'],
  ['panel-graph', T, async () => { await press('Graph'); await sleep(1500); }, null, false, 'panel'],
  ['panel-conflict', 'clash', async () => { await press('src/clock.js'); await sleep(1500); }, null, false, 'panel'],
  ['old-server', T, SERVER, '4a-old'],
  ['failed', T, async () => { await act('commit', 'An unread step'); await until('it failed', (g) => g.bands?.fails?.length, 15000); }],
  ['running', T, async () => { await act('commit', 'A step taken slowly'); await until('it runs', (g) => g.bands?.run); await sleep(700); }],
];

// What the server can do is asked once, at sign in: a state of an older server wants a client of its own.
const first = STATES.find((s) => only.length === 1 && s[0] === only[0])?.[3];
// (A fresh server starts on its base scene: these are of delivery 4a's.)
await scene(first || '4a');
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await ui('check-server', FRONT);
await until('the login step', (_, s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (_, s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');

for (const [name, project, how, sc, small, where] of STATES) {
  if (only.length && !only.includes(name)) continue;
  if (sc && sc !== first) { console.log(`skip  ${name}: run it alone`); continue; }
  try {
    for (const [w, h, ext] of [[1440, 900, ''], ...(small ? [[1024, 700, '-1024']] : [])]) {
      await d.send({ cmd: 'resize', w, h });
      await (where ? panel(project) : project === 'attic' ? (async () => { await open(project); await ui('tab', 'git'); await sleep(1500); })() : tab(project));
      await how?.();
      if (process.env.SHOTS_DEBUG) console.log(name, JSON.stringify(await git()).slice(0, 3000));
      await picture(`${name}${ext}-native`);
      await d.send({ cmd: 'key', text: 'Escape', mods: [] });
    }
  } catch (e) { console.log(`FAIL  ${name}: ${e.message}`); if (exited) break; }
}
if (first) await scene('4a');
await d.send({ cmd: 'quit' }).catch(() => {});
await sleep(300);
app.kill();
process.exit(0);
