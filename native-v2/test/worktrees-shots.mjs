#!/usr/bin/env node
// Phase 4's worktree screens of the PC client (docs/build/next-4.md E), on the fixtures (the shots front's scene
// `wt`, test/tools/shots-states-wt.mjs): the rows under Harbour, its groups open, a worktree's menu, the project's
// New worktree…, Remove…, an open worktree's top bar and the narrow rail's menu. Small pictures, to
// docs/build/next-4/shots/pc-<name>.png.
//
//   tools/pc-run.sh node test/tools/shots-server.mjs up 4480          (the front on 4481)
//   R=$(mktemp -d); CRUNDI_TEST_PORT=4486 NATIVE_BIN=… tools/pc-run.sh env XDG_RUNTIME_DIR=$R GDK_BACKEND=x11 \
//     dbus-run-session --config-file=test/tools/session-bus-bare.conf -- node test/worktrees-shots.mjs <front>
//
// Never with a bus that can start a portal: a file chooser it opened went to the owner's own screen once (GTK found
// his Wayland socket in XDG_RUNTIME_DIR by its default name). So the run refuses unless its runtime folder is its
// own, GDK is X11 only, and its session bus has no portal it could start.
//   tools/pc-run.sh node test/tools/shots-server.mjs down 4480
import { spawn, execFileSync, spawnSync } from 'node:child_process';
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
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/worktrees-shots.mjs <front> [name …]'); process.exit(2); }
virtualOnly();
{
  const rt = process.env.XDG_RUNTIME_DIR || '';
  const names = spawnSync('dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.ListActivatableNames'], { encoding: 'utf8' }).stdout || '';
  const why = !rt || /^\/run\/user\//.test(rt) ? 'XDG_RUNTIME_DIR is the desktop\'s' : process.env.GDK_BACKEND !== 'x11' ? 'GDK_BACKEND is not x11' : /portal|Notifications/i.test(names) ? 'the session bus can start a portal' : '';
  if (why) { console.error(`Refusing: ${why} (see the head of this file).`); process.exit(2); }
}
const DIR = process.env.SHOTS_DIR || fileURLToPath(new URL('../../docs/build/next-4/shots/', import.meta.url));
mkdirSync(DIR, { recursive: true });
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;

const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-wtshots-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-wt-shots.log'));
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, XDG_CONFIG_HOME: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt'), ZED_MEASUREMENTS: '1' };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
async function until(what, test, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (await test(s)) return s; } catch { /* not yet */ } if (exited) throw new Error('the client ended'); await sleep(120); }
  console.log(`(not seen: ${what})`);
  return null;
}
/** A real click on what says `words`; it must be on screen. */
const press = async (words, button) => { const f = await ui('find', words); if (!f?.ok) throw new Error(`not on screen: ${words}`); await d.send({ cmd: 'mouse', kind: 'click', x: f.x + f.w / 2, y: f.y + f.h / 2, ...(button ? { button } : {}) }); };
/** Wait for a state, or fail the picture. */
const must = async (what, test, ms) => { if (!(await until(what, test, ms))) throw new Error(`never came: ${what}`); };
const P = 'harbour';
const alias = (s, name) => (s.worktrees?.lists?.[P] || []).find((a) => a.startsWith(`${P}@${name}-`));
const key = (text) => d.send({ cmd: 'key', text, mods: [] });
async function picture(file) {
  await ui('toasts-clear');
  await sleep(400);
  const w = (await state()).window;
  // Small: two thirds of the window.
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', '-vf', 'scale=iw*2/3:-1', join(DIR, `pc-${file}.png`)]);
  console.log(`ok    pc-${file}.png (${w.w}x${w.h})`);
}

const STATES = [
  ['rail-rows', async () => { await sleep(300); }],
  ['rail-groups', async () => { await ui('wt-group', P, 'factory'); await ui('wt-group', P, 'worker'); await must('the groups open', (s) => s.worktrees?.groups?.length === 2); await sleep(500); }],
  ['worktree-menu', async () => { const s = await state(); await ui('wt-menu', P, alias(s, 'upload')); await must('its menu', (s) => s.menu?.items?.some((i) => i.id === 'remove')); }],
  ['project-menu', async () => { await ui('wt-project-menu', P); await must('the project menu', (s) => s.menu?.items?.some((i) => i.id === 'new-worktree')); }],
  ['new-worktree', async () => { await ui('wt-new', P); await must('New worktree', (s) => s.dialog?.title === 'New worktree'); await ui('dialog-type', 'login-page'); await sleep(300); }],
  ['remove', async () => { const s = await state(); await ui('wt-remove', P, alias(s, 'upload')); await must('Remove', (s) => /^Remove /.test(s.dialog?.title || '')); await sleep(300); }],
  ['open-worktree', async () => { const s = await state(); const a = alias(s, 'upload'); await ui('wt-open', P, a); await must('it open', (s) => s.project === a && s.home === P); await sleep(1200); }],
  ['narrow-menu', async () => { await ui('fold'); await sleep(600); await press('Harbour worktrees'); await must('its menu', (s) => s.menu?.items?.some((i) => i.id === 'new')); }],
];

await scene('wt');
await d.send({ cmd: 'resize', w: 1280, h: 800 });
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'harbour');
await ui('tab', 'workbench');
await sleep(1500);
// The names list (rows are asked there, not in the folded rail).
if ((await ui('find', 'Show project names'))?.ok) await ui('fold');
await must('the names list', async () => (await ui('find', 'Hide project names'))?.ok);
// Harbour's rows open and read (every picture names its worktrees by the list).
if (!(await state()).worktrees?.open?.includes(P)) await ui('wt-toggle', P);
await must('the rows read', (s) => s.worktrees?.open?.includes(P) && alias(s, 'upload'));
await sleep(800);

let failed = 0;
for (const [name, how] of STATES) {
  if (only.length && !only.includes(name)) continue;
  try {
    await how();
    await picture(name);
    if (!/^rail-|open-/.test(name)) { await key('Escape'); await must('closed', (s) => !s.menu && !s.dialog, 3000); }
    await sleep(300);
  } catch (e) { console.log(`FAIL  ${name}: ${e.message}`); failed++; if (exited) break; }
}
await scene('base');
await d.send({ cmd: 'quit' }).catch(() => {});
await sleep(300);
app.kill();
process.exit(failed ? 1 : 0);
