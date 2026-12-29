#!/usr/bin/env node
// Card 479bbbd8bfca876e on the PC client (next-2.md J): a project that is a plain folder of linked worktrees whose main
// repositories are outside it (microservice1 and microservice2, and a second worktree of microservice1 in second/).
// The client signed in to a test server (tools/test-server.sh) that has that project; it says what the Git tab shows
// (the three, their branches and changes, "This is a worktree of …", the picker's two of the same name told apart),
// stages and commits in one, and takes a picture of the tab and of the picker (WT_SHOTS).
//
//   CRUNDI_TEST_PORT=<p> NATIVE_BIN=… dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1000x24" node test/worktrees-probe.mjs <server> <session.json> <project>
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [SERVER, SESSION, PROJECT] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN, SHOTS = process.env.WT_SHOTS || '';
if (!SERVER || !SESSION || !PROJECT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/worktrees-probe.mjs <server> <session.json> <project>'); process.exit(2); }
virtualOnly();
const seed = JSON.parse(readFileSync(SESSION, 'utf8'));
const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-wtprobe-'));
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, XDG_CONFIG_HOME: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: 'ignore' });
app.on('exit', () => { exited = true; });
const stop = () => { try { app.kill(); } catch { /* gone */ } rmSync(configDir, { recursive: true, force: true }); };
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const act = (op, ...args) => ui(`workspace:git-${op}`, ...args);
const git = async () => (await state()).workspace?.git || {};
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s.workspace?.git || {}, s)) return s; } catch { /* not yet */ } if (exited) throw new Error('the client ended'); await sleep(150); }
  console.log(`(not seen: ${what})`);
  return null;
}
let fails = 0;
const check = (name, ok, seen) => { if (!ok) fails++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${seen ? `: ${seen}` : ''}`); };
const find = async (words) => { const f = await ui('find', words); return f?.ok ? f : null; };
const press = async (words) => { const f = await find(words); if (!f) return false; await d.send({ cmd: 'mouse', kind: 'click', x: f.x + f.w / 2, y: f.y + f.h / 2 }); return true; };
async function picture(file) {
  if (!SHOTS) return;
  await ui('toasts-clear'); await sleep(400);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(SHOTS, `${file}.png`)]);
  console.log(`picture ${file}.png`);
}
try {
  await d.send({ cmd: 'resize', w: 1440, h: 900 });
  await ui('check-server', SERVER);
  await until('the login step', (_, s) => s.signinStep === 'Login');
  await ui('sign-in-password', SERVER, seed.password, totpNow(seed.secret));
  await until('signed in', (_, s) => s.signedIn && s.online, 30000);
  await ui('usage-clock', 'off');
  await ui('select-project', PROJECT);
  await until(`${PROJECT} open`, (_, s) => s.project === PROJECT);
  await ui('tab', 'git');
  const s1 = await until('git is read', (g) => g.project === PROJECT && g.state === 'ok', 20000);
  const g = (s1 || await state()).workspace?.git || {};
  if (process.env.WT_DUMP) console.log(JSON.stringify(g).slice(0, 6000));
  const repos = g.repos || g.list || [];
  check('the Git tab is read, no "no repository"', g.state === 'ok', `state ${g.state}`);
  const want = ['microservice1', 'microservice2', 'second/microservice1'];
  check('all three listed', want.every((r) => repos.includes(r)) && repos.length === 3, JSON.stringify(repos));
  const rows = g.list?.rows || [];
  for (const r of want) {
    const ch = rows.filter((x) => x.repo === r && x.k === 'Changes').map((x) => `${x.letter} ${x.file}`);
    check(`${r}: its change in the list`, ch.includes('M src/index.js'), ch.join(', '));
  }
  check('the one open: its branch', g.repo === 'microservice1' && g.head?.branch === 'feature/ms1', `${g.repo} on ${g.head?.branch}`);
  const wts = []; let cur = null;
  for (const x of rows) { if (x.k === 'repo') cur = x.repo; if (x.k === 'worktree') wts.push(`${cur}: ${x.branch} at ${x.place}`); }
  console.log('     the worktree rows under each:', wts.join('; '));
  await sleep(1500);
  await picture('worktrees-pc-tab');
  // The picker: two named microservice1, told apart by their path and branch.
  // (The repository button, "microservice1 ⌄", the bar's first: its tip is no mark find reads; pressed where
  // the bar draws it at 1440, left of the branch's button, which find does read.)
  const br = await find('feature/ms1');
  const opened = br ? (await d.send({ cmd: 'mouse', kind: 'click', x: br.x - 70, y: br.y + br.h / 2 }), true) : await press('Choose a repository');
  const m = opened ? (await until('the picker', (_, s) => s.shellMenu?.items?.length >= 3, 5000))?.shellMenu : null;
  const items = (m?.items || []).map((i) => `${i.label} [${i.desc}] ${i.value}`);
  console.log('     the picker:', items.join(' | '));
  const ms1 = (m?.items || []).filter((i) => i.label === 'microservice1');
  check('the picker tells the two microservice1 apart', ms1.length === 2 && new Set(ms1.map((i) => i.desc)).size === 2 && ms1.some((i) => i.desc.includes('second/microservice1')), ms1.map((i) => i.desc).join(' / '));
  await picture('worktrees-pc-picker');
  await d.send({ cmd: 'key', text: 'escape', mods: [] });
  await sleep(300);
  // Stage and commit in the second worktree of microservice1: only its branch moves.
  await act('repo', 'second/microservice1');
  await until('the second one open', (x) => x.repo === 'second/microservice1' && x.head?.branch === 'feature/ms1-second');
  await act('stage', 'src/index.js');
  await until('staged', (x) => x.repo === 'second/microservice1' && (x.staged || []).length === 1);
  await act('commit', 'A change in the second worktree');
  const c = await until('committed', (x) => x.repo === 'second/microservice1' && (x.head?.files ?? 1) === 0 && !(x.changes || []).length, 15000);
  check('stage and commit in second/microservice1', !!c, c ? `head ${c.workspace.git.head.short} on ${c.workspace.git.head.branch}` : JSON.stringify((await git()).bands));
} finally { stop(); }
process.exit(fails ? 1 : 0);
