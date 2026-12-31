#!/usr/bin/env node
// Step 6 (Reviewer): the PC client attacked on a seeded dev Crundi (pair.sh), through its own driver, beside the
// Apps builder's native-v2/test/worktrees-live.mjs (which this does not run again): Remove asked again after
// confirm, stale and unmerged and then pressed again; an unmerged branch deleted with a commit made meanwhile;
// a worktree removed elsewhere while its menu, its Remove dialog or its chat's unsent text is open; an attachment
// dropped into a worktree's chat, in the worktree and from the project's workbench; a client restart with a
// worktree open, and with it gone meanwhile; the narrow rail; keys; the big seed; a still screen.
//
//   R=$(mktemp -d); CRUNDI_TEST_PORT=4507 NATIVE_BIN=native-v2/.bin/debug/crundi-v2 native-v2/tools/pc-run.sh \
//     env XDG_RUNTIME_DIR=$R GDK_BACKEND=x11 dbus-run-session --config-file=native-v2/test/tools/session-bus-bare.conf -- \
//     node docs/build/next-4-review/pc-attacks.mjs http://127.0.0.1:4501 /tmp/crundi-next4-pair/seed-new [step …]
//
// Pictures to $SHOTS_DIR (default docs/build/next-4-review/shots/pc), states to $OUT (default /tmp/rv6-pc).
// The same guard as worktrees-shots.mjs: a runtime folder of its own, X11 only, a session bus with no portal.
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const { totpNow } = await import(join(ROOT, 'src/auth-password.js'));
const { driver, sleep } = await import(join(ROOT, 'native-v2/test/lib.mjs'));
const { virtualOnly } = await import(join(ROOT, 'native-v2/test/virtual.mjs'));
const { grabAt } = await import(join(ROOT, 'native-v2/test/tools/xwin.mjs'));

const [BASE, SEED, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = resolve(process.env.NATIVE_BIN || '');
if (!BASE || !SEED || !PORT || !process.env.NATIVE_BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node pc-attacks.mjs <server> <seed> [step …]'); process.exit(2); }
virtualOnly();
{
  const rt = process.env.XDG_RUNTIME_DIR || '';
  const names = spawnSync('dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.ListActivatableNames'], { encoding: 'utf8' }).stdout || '';
  const why = !rt || /^\/run\/user\//.test(rt) ? 'XDG_RUNTIME_DIR is the desktop\'s' : process.env.GDK_BACKEND !== 'x11' ? 'GDK_BACKEND is not x11' : /portal|Notifications/i.test(names) ? 'the session bus can start a portal' : '';
  if (why) { console.error(`Refusing: ${why}.`); process.exit(2); }
}
const SHOTS = process.env.SHOTS_DIR || join(ROOT, 'docs/build/next-4-review/shots/pc');
const OUT = process.env.OUT || '/tmp/rv6-pc';
mkdirSync(SHOTS, { recursive: true }); mkdirSync(OUT, { recursive: true });
const signin = JSON.parse(readFileSync(join(SEED, 'signin.json'), 'utf8'));
const P = 'trees';
const APP = join(SEED, 'repos', 'app');
const RUN = Date.now().toString(36).slice(-4);

// A counting proxy in front of the server: every HTTP request (method, path with its query) while `seen.on`.
const seen = { on: true, full: [], wsIn: 0, wsOut: 0 };
const target = new URL(BASE);
const proxy = net.createServer((c) => {
  const up = net.connect(Number(target.port), target.hostname);
  let ws = false, buf = '';
  c.on('data', (b) => {
    if (!ws) {
      buf += b.toString('latin1');
      for (const m of buf.matchAll(/^(GET|POST|PUT|PATCH|DELETE) (\S+) HTTP\/1\.1\r\n/gm)) if (seen.on) seen.full.push(`${m[1]} ${m[2]}`);
      if (/\r\nupgrade: websocket/i.test(buf)) ws = true;
      buf = buf.slice(buf.lastIndexOf("\r\n") + 2).slice(-2048); // only the unfinished line: a whole one is counted once (F106)
    } else if (seen.on) seen.wsOut++;
    up.write(b);
  });
  up.on('data', (b) => { if (ws && seen.on) seen.wsIn++; c.write(b); });
  const end = () => { c.destroy(); up.destroy(); };
  c.on('error', end); up.on('error', end); c.on('close', end); up.on('close', end);
});
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const CLIENT_URL = `http://127.0.0.1:${proxy.address().port}`;
const KEY = readFileSync(join(SEED, 'data', '.api-key'), 'utf8').trim();

let tok = '';
async function api(path, method = 'GET', body) {
  if (!tok) tok = (await (await fetch(`${BASE}/api/auth/local`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: KEY }) })).json()).token;
  const r = await fetch(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${tok}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t }; }
}
const list = async (p = P) => (await api(`/api/worktrees?project=${p}`)).body;
const rowOf = async (branch) => (await list()).worktrees.find((w) => w.branch === branch || w.name === branch);
const git = (cwd, ...a) => spawnSync('git', ['-c', 'user.name=Review', '-c', 'user.email=review@example.invalid', ...a], { cwd, encoding: 'utf8' });
const make = async (branch) => { const r = await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch }); await sleep(1200); return { r, row: await rowOf(branch) }; };

// The client: started, and started again on the same config folder (a restart).
const configDir = process.env.LIVE_CONFIG || mkdtempSync(join(tmpdir(), 'crundi-v2-config-rv6-'));
process.on('exit', () => { if (!process.env.LIVE_CONFIG) try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(OUT, 'client.log'), { flags: 'a' });
let app = null, d = null, exited = false;
async function launch() {
  const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, XDG_CONFIG_HOME: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt'), ZED_MEASUREMENTS: '1' };
  delete env.WAYLAND_DISPLAY;
  exited = false;
  app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.pipe(log, { end: false }); app.stderr.pipe(log, { end: false });
  app.on('exit', () => { exited = true; });
  d = await driver(PORT, () => !exited);
  await d.send({ cmd: 'resize', w: 1440, h: 900 });
}
async function quit() { await d.send({ cmd: 'quit' }).catch(() => {}); for (let i = 0; i < 40 && !exited; i++) await sleep(150); if (!exited) app.kill(); await sleep(500); }
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const key = (text, mods = []) => d.send({ cmd: 'key', text, mods });
async function until(what, test, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (await test(s)) return s; } catch { /* not yet */ } if (exited) throw new Error('the client ended'); await sleep(150); }
  return null;
}
const must = async (what, test, ms) => { const s = await until(what, test, ms); if (!s) throw new Error(`never came: ${what}`); return s; };
const dump = async (name, extra = {}) => { const s = await state(); writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ state: s, ...extra }, null, 1)); return s; };
async function picture(file) {
  await sleep(400);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(SHOTS, `${file}.png`)]);
}
const close = async () => { for (let i = 0; i < 4 && ((await state()).dialog || (await state()).menu); i++) { await key('Escape'); await sleep(250); } };
const results = [];
const check = (what, ok, detail = '') => { results.push({ what, ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${detail ? `: ${detail}` : ''}`); };
const note = (what, detail) => { results.push({ what, note: true, detail }); console.log(`note  ${what}: ${detail}`); };
const dlg = (s) => s?.dialog ? { title: s.dialog.title, intro: s.dialog.intro || s.dialog.message, lose: (s.dialog.lose || []).map((l) => `${l.mark} ${l.name}`), fields: s.dialog.fields, ok: s.dialog.ok, alert: s.dialog.alert, buttons: s.dialog.buttons, close: s.dialog.close, cancel: s.dialog.cancel } : null;
async function removeDialog(alias) {
  await ui('wt-remove', P, alias);
  return until('Remove asked', (s) => /^Remove /.test(s.dialog?.title || '') || s.toast, 20000);
}

async function signIn() {
  await ui('check-server', CLIENT_URL);
  const st = await until('the login step or signed in', (s) => s.signinStep === 'Login' || (s.signedIn && s.online), 30000);
  if (!(st?.signedIn && st?.online)) {
    await ui('sign-in-password', CLIENT_URL, signin.password, totpNow(signin.secret));
    await must('signed in', (s) => s.signedIn && s.online, 30000);
  }
  await ui('usage-clock', 'off');
}
async function names(on) {
  const shown = (await ui('find', 'Hide project names'))?.ok;
  if (!!shown !== on) { await ui('fold'); await sleep(600); }
}

const STEPS = {};
// Remove asked again after "confirm": nothing to lose at first, a file written before the press.
STEPS.confirm = async () => {
  await ui('select-project', P); await ui('tab', 'workbench');
  const b = `rv6/confirm-${RUN}`;
  const { row } = await make(b);
  const st = await removeDialog(row.alias);
  const d1 = dlg(st);
  const late = `late-${RUN}.txt`;
  writeFileSync(join(row.dir, late), 'written after the dialog opened\n');
  await ui('dialog-answer', 'true');
  const again = await until('asked again', (s) => (s.dialog?.lose || []).some((l) => l.name.includes(late)), 15000);
  const d2 = dlg(again);
  await picture('a1-confirm-asked-again');
  check('Confirm: a clean Remove pressed after a file came is asked again, the file listed', !!again, JSON.stringify({ d1: { intro: d1?.intro, ok: d1?.ok, lose: d1?.lose }, d2 }).slice(0, 500));
  check('…the button and words are the new plan\'s', d2?.ok === 'Remove and lose them' && /lost/i.test(d2?.intro || ''), JSON.stringify({ ok: d2?.ok, intro: d2?.intro, title: d2?.title }));
  await ui('dialog-answer', 'true');
  await until('removed', (s) => !s.dialog, 15000);
  await sleep(1500);
  check('…pressed again, it goes (the file was listed first)', !existsSync(row.dir) && !(await rowOf(b)), `folder ${existsSync(row.dir) ? 'still there' : 'gone'}`);
  await close();
};
// Remove asked again after "stale": a list, then one more file, then pressed twice.
STEPS.stale = async () => {
  await ui('select-project', P);
  const b = `rv6/stale-${RUN}`;
  const { row } = await make(b);
  writeFileSync(join(row.dir, 'first.txt'), '1\n');
  const st = await removeDialog(row.alias);
  const d1 = dlg(st);
  writeFileSync(join(row.dir, 'second.txt'), '2\n');
  await ui('dialog-answer', 'true');
  const again = await until('asked again', (s) => (s.dialog?.lose || []).some((l) => l.name.includes('second.txt')), 15000);
  const d2 = dlg(again);
  await picture('a2-stale-asked-again');
  check('Stale: the whole list drawn again with the new file, the old one kept', !!again && d2.lose.some((l) => l.includes('first.txt')), JSON.stringify({ d1: d1?.lose, d2: d2?.lose, alert: d2?.alert, title: d2?.title }));
  await ui('dialog-answer', 'true');
  await until('removed', (s) => !s.dialog, 15000);
  await sleep(1500);
  check('…pressed again: removed', !existsSync(row.dir), '');
  await close();
};
// Remove asked again after "unmerged": ticked while merged, a commit lands, then pressed.
STEPS.unmerged = async () => {
  await ui('select-project', P);
  const b = `rv6/unmerged-${RUN}`;
  const { row } = await make(b);
  const st = await removeDialog(row.alias);
  const d1 = dlg(st);
  const tick1 = (d1?.fields || []).find((f) => f.name === 'branch');
  git(row.dir, 'commit', '-q', '--allow-empty', '-m', 'a commit after the dialog opened');
  await ui('dialog-answer', 'true');
  const again = await until('asked again', (s) => s.dialog && (s.dialog.alert || (s.dialog.fields || []).some((f) => f.name === 'branch' && /not merged/.test(f.label || f.title || JSON.stringify(f)))), 15000);
  const d2 = dlg(again);
  const tick2 = (d2?.fields || []).find((f) => f.name === 'branch');
  await picture('a3-unmerged-asked-again');
  check('Unmerged: asked again, the tick now off with the unmerged words', !!again && String(tick2?.value) !== 'true' && /not merged/.test(JSON.stringify(tick2)), JSON.stringify({ tick1, tick2, alert: d2?.alert, title: d2?.title, intro: d2?.intro }).slice(0, 500));
  await ui('dialog-answer', 'true');
  await until('removed', (s) => !s.dialog, 15000);
  await sleep(1500);
  const kept = git(APP, 'branch', '--list', b).stdout.trim();
  check('…pressed again as it stands: removed, the branch kept with its commit', !existsSync(row.dir) && kept !== '', `folder ${existsSync(row.dir) ? 'there' : 'gone'}, branch "${kept}"`);
  if (kept) git(APP, 'branch', '-D', b);
  await close();
};
// The branch deleted unmerged, a commit made after the dialog was shown (F45 through this client).
STEPS.late = async () => {
  await ui('select-project', P);
  const b = `rv6/late-${RUN}`;
  const { row } = await make(b);
  git(row.dir, 'commit', '-q', '--allow-empty', '-m', 'one unmerged commit');
  await sleep(500);
  const st = await removeDialog(row.alias);
  const d1 = dlg(st);
  git(row.dir, 'commit', '-q', '--allow-empty', '-m', `late commit ${RUN}`);
  const lateSha = git(row.dir, 'rev-parse', 'HEAD').stdout.trim();
  seen.full = [];
  await ui('dialog-answer', 'true', 'true');
  await until('answered', (s) => !s.dialog || s.dialog.alert, 15000);
  await sleep(1500);
  const s2 = await state();
  const sent = seen.full.filter((q) => /worktree/.test(q));
  const reachable = git(APP, 'branch', '--contains', lateSha).stdout.trim() || git(APP, 'tag', '--contains', lateSha).stdout.trim();
  await picture('a4-late-commit');
  check('Unmerged delete with a commit made after the dialog: not deleted unshown', !!reachable || !!s2.dialog, JSON.stringify({ tick: (d1?.fields || [])[0], branchLeft: git(APP, 'branch', '--list', b).stdout.trim(), lateReachable: !!reachable, dialogAfter: dlg(s2), sent }).slice(0, 500));
  await close();
};
// Removed from elsewhere while its menu is open: then an entry picked.
STEPS.elsemenu = async () => {
  await ui('select-project', P);
  const b = `rv6/menu-${RUN}`;
  const { row } = await make(b);
  await ui('wt-menu', P, row.alias);
  await must('its menu', (s) => s.menu?.items?.length > 0);
  const plan = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(row.alias)}`)).body;
  await api('/api/worktrees/do', 'POST', { act: 'remove', alias: row.alias, token: plan.token, deleteBranch: true });
  await sleep(2500);
  const s1 = await state();
  await picture('a5-menu-after-removed-elsewhere');
  const items = (s1.menu?.items || []).map((i) => `${i.id}${i.enabled === false ? '(off)' : ''}`);
  seen.full = [];
  if (s1.menu) await ui('menu-pick', 'files');
  await sleep(2500);
  const s2 = await state();
  const asked = seen.full.filter((q) => q.includes(encodeURIComponent(row.alias)) || q.includes(row.alias));
  check('Removed elsewhere with its menu open: the menu goes, or Open in Files does not open a gone folder', !s1.menu || (s2.project !== row.alias && asked.length === 0), JSON.stringify({ menuStill: !!s1.menu, items, projectAfter: s2.project, tab: s2.tab, toast: s2.toast, asked: asked.slice(0, 4) }).slice(0, 500));
  if (s2.project === row.alias) { await ui('select-project', P); await sleep(800); }
  await close();
};
// Removed from elsewhere while its Remove dialog is open: then pressed.
STEPS.elsedialog = async () => {
  await ui('select-project', P);
  const b = `rv6/dialog-${RUN}`;
  const { row } = await make(b);
  const st = await removeDialog(row.alias);
  const plan = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(row.alias)}`)).body;
  await api('/api/worktrees/do', 'POST', { act: 'remove', alias: row.alias, token: plan.token });
  await sleep(2500);
  const s1 = await state();
  await ui('dialog-answer', 'true');
  await sleep(2500);
  const s2 = await state();
  await picture('a6-dialog-after-removed-elsewhere');
  check('Removed elsewhere with its Remove dialog open: pressed, it says so and closes (no error text)', !s2.dialog || /gone|no longer|removed/i.test(JSON.stringify(dlg(s2))), JSON.stringify({ before: dlg(st)?.title, still: dlg(s1)?.title, after: dlg(s2), toast: s2.toast }).slice(0, 500));
  check('F76: before the press, the open dialog already says it is gone, Close alone', /gone|no longer/i.test(JSON.stringify(dlg(s1) || {})) && dlg(s1)?.close === true && dlg(s1)?.cancel === 'Close', JSON.stringify(dlg(s1)).slice(0, 500));
  git(APP, 'branch', '-D', b);
  await close();
};
// Removed from elsewhere while its chat holds unsent text.
STEPS.elsedraft = async () => {
  await ui('select-project', P);
  const b = `rv6/draft-${RUN}`;
  const { row } = await make(b);
  const made = await api('/api/ui-sessions/create', 'POST', { project: row.alias });
  const id = made.body?.id;
  await ui('wt-open', P, row.alias);
  await must('it open', (s) => s.project === row.alias, 15000);
  await ui('tab', 'workbench');
  await sleep(2000);
  await ui('pane-focus', `live:${id}`);
  await until('its chat', (s) => s.chat === id, 8000);
  const words = `unsent words ${RUN}`;
  await ui('composer-text', words);
  await sleep(1200);
  await picture('a7-draft-before');
  const plan = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(row.alias)}`)).body;
  const r = await api('/api/worktrees/do', 'POST', { act: 'remove', alias: row.alias, token: plan.token });
  await sleep(4000);
  const s = await state();
  await picture('a7-draft-after');
  note('Removed elsewhere while its chat has unsent text', JSON.stringify({ removeStatus: r.status, removeCode: r.body?.code, reason: r.body?.error || r.body?.preview?.reason, projectAfter: s.project, toast: s.toast, chat: s.chat }).slice(0, 500));
  if (r.status === 200) check('…the worktree removed elsewhere while open: the parent opens and says so', s.project === P && !!s.toast, JSON.stringify({ project: s.project, toast: s.toast }));
  else check('…refused while its chat runs (busy): nothing lost, words kept', r.body?.code === 'busy' && JSON.stringify(s).includes(words), JSON.stringify({ code: r.body?.code, kept: JSON.stringify(s).includes(words) }));
  if (r.status !== 200) {
    await api(`/api/ui-sessions/${id}/close`, 'POST', {}).catch(() => {});
    await api(`/api/terminals/${id}/close`, 'POST', {}).catch(() => {});
  }
  await ui('select-project', P);
  await close();
};
// An attachment dropped into a worktree's chat: opened in the worktree, and from the project's workbench.
STEPS.attach = async () => {
  await ui('select-project', P);
  const b = `rv6/attach-${RUN}`;
  const { row } = await make(b);
  const made = await api('/api/ui-sessions/create', 'POST', { project: row.alias });
  const id = made.body?.id;
  const file = join(OUT, `dropped-${RUN}.txt`); writeFileSync(file, 'a dropped file\n');
  const file2 = join(OUT, `dropped2-${RUN}.txt`); writeFileSync(file2, 'a second dropped file\n');
  const where = (name) => {
    const hits = [];
    for (const dir of [join(row.dir, 'crundi_attachments'), join(APP, 'crundi_attachments')]) if (existsSync(dir)) for (const f of readdirSync(dir)) if (f.includes(name)) hits.push(join(dir, f));
    return hits;
  };
  // In the worktree.
  await ui('wt-open', P, row.alias);
  await must('it open', (s) => s.project === row.alias, 15000);
  await ui('tab', 'workbench'); await sleep(2000);
  await ui('pane-focus', `live:${id}`); await until('its chat', (s) => s.chat === id, 8000);
  seen.full = [];
  await ui('drop-files', 'upload', file);
  await sleep(3000);
  const up1 = seen.full.filter((q) => /upload/.test(q));
  const in1 = where(`dropped-${RUN}`);
  check('Dropped into a worktree\'s chat, in the worktree: saved in its folder', in1.length === 1 && in1[0].startsWith(row.dir), JSON.stringify({ in1, up1 }));
  await picture('a8-attach-in-worktree');
  // From the project's workbench.
  await ui('select-project', P); await ui('tab', 'workbench');
  await must('the project open', (s) => s.project === P, 10000); await sleep(2000);
  await ui('pane-focus', `live:${id}`);
  const f = await until('its chat in the project', (s) => s.chat === id, 8000);
  await ui('drop-files', 'upload', file2);
  await sleep(3000);
  const in2 = where(`dropped2-${RUN}`);
  check('Dropped into a worktree\'s chat from the project\'s workbench: saved in the worktree\'s folder (F46 on the web)', in2.length === 1 && in2[0].startsWith(row.dir), JSON.stringify({ focused: !!f, in2 }));
  await picture('a9-attach-from-project');
  // A path in its log, opened (as a click in the transcript does: the action with its chat).
  writeFileSync(join(row.dir, 'only-here.txt'), 'only in the worktree\n');
  const opened = await ui('open-path', 'only-here.txt', row.alias);
  note('open-path (driver, with the folder given)', JSON.stringify(opened));
  await api(`/api/terminals/${id}/close`, 'POST', {}).catch(() => {});
  await close();
};
// A path in a worktree's chat clicked in the transcript (the log's link, by the mouse), in the project's workbench.
STEPS.path = async () => {
  await ui('select-project', P);
  const b = `rv6/path-${RUN}`;
  const { row } = await make(b);
  writeFileSync(join(row.dir, `only-${RUN}.txt`), 'only in the worktree\n');
  const made = await api('/api/ui-sessions/create', 'POST', { project: row.alias });
  const id = made.body?.id;
  await ui('tab', 'workbench'); await sleep(2000);
  await ui('pane-focus', `live:${id}`); await until('its chat', (s) => s.chat === id, 8000);
  await ui('composer-text', process.env.PATH_DEMO ? 'DEMO' : `Look at ./only-${RUN}.txt please`);
  await ui('composer-send');
  await sleep(5000);
  // Where the bubble's words are (the chat crate's log-texts), then the pointer along them until it is over the path.
  const lt = await ui('log-texts');
  const NEEDLE = process.env.PATH_DEMO ? '/srv/app/src/chat.js' : `./only-${RUN}`;
  const bub = (lt.texts || []).filter((x) => x.text.includes(NEEDLE)).pop();
  let f = { ok: false, error: 'not on screen', texts: (lt.texts || []).map((x) => x.text).slice(0, 6) };
  if (bub) for (let q = 0.02; q < 1; q += 0.02) {
    const p = { x: bub.x + bub.w * q, y: bub.y + bub.h / 2 };
    await d.send({ cmd: 'mouse', kind: 'move', x: p.x, y: p.y }); await sleep(60);
    const c = (await state()).log?.copy;
    if (c && c.what === 'path') { f = { ok: true, ...p, c }; break; }
  }
  // No hover report in this build's state: aim by the characters (the path is the middle of the words).
  if (!f.ok && bub) { const t = bub.text, i = t.indexOf(NEEDLE) + 6; f = { ok: true, aimed: true, keys: Object.keys(await state()), x: bub.x + bub.w * (i / t.length), y: bub.y + bub.h / 2 }; }
  seen.full = [];
  if (f?.ok) await d.send({ cmd: 'mouse', kind: 'click', x: f.x, y: f.y });
  await sleep(3000);
  const asked = seen.full.filter((q) => /files\/(resolve|read)/.test(q));
  const after = await state();
  console.log('      after click:', JSON.stringify({ project: after.project, tab: after.tab, toast: after.toast, full: seen.full.slice(0, 8) }));
  await picture('a15-path-click');
  check('A path clicked in a worktree\'s chat (project\'s workbench) opens the worktree\'s file', f?.ok && asked.some((q) => q.includes(encodeURIComponent(row.alias)) || q.includes(row.alias)), JSON.stringify({ found: f, asked }).slice(0, 500));
  await close();
};
// The menu case again, watched longer: the gone worktree opened from a stale menu, and what the client does next.
STEPS.menu2 = async () => {
  await ui('select-project', P);
  const b = `rv6/menu2-${RUN}`;
  const { row } = await make(b);
  await ui('wt-menu', P, row.alias);
  await must('its menu', (s) => s.menu?.items?.length > 0);
  const plan = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(row.alias)}`)).body;
  await api('/api/worktrees/do', 'POST', { act: 'remove', alias: row.alias, token: plan.token, deleteBranch: true });
  await sleep(3000);
  seen.full = [];
  await ui('menu-pick', 'open');
  const t = [];
  for (const at of [1, 3, 6, 10, 20]) { await sleep((at - (t.at(-1)?.at || 0)) * 1000); const s = await state(); t.push({ at, project: s.project, home: s.home, toast: s.toast }); }
  await picture('a5b-open-from-stale-menu');
  const asked = seen.full.filter((q) => q.includes(encodeURIComponent(row.alias)) || q.includes(row.alias)).map((q) => q.split('?')[0]);
  check('Open picked in a menu whose worktree was removed meanwhile: not opened (or back to the parent at once)', t[0].project !== row.alias, JSON.stringify({ t, asked: [...new Set(asked)] }).slice(0, 600));
  await ui('select-project', P);
};
// Lena, the collaborator, signed in on the PC client: no arrow, no rows, no menu entry, no request.
STEPS.lena = async () => {
  const pass = process.env.LENA_PASS;
  if (!pass) return note('Lena', 'LENA_PASS not given');
  await ui('sign-out'); await sleep(1500);
  seen.full = [];
  await ui('check-server', CLIENT_URL);
  await until('the login step', (s) => s.signinStep === 'Login', 20000);
  await ui('signin-collab', 'true'); await sleep(500);
  await ui('sign-in-collab', 'Lena', pass);
  const s = await until('Lena in', (s) => s.signedIn && s.online, 30000);
  await sleep(4000);
  const st = await dump('lena');
  await ui('wt-project-menu', P);
  const m = await until('her project menu', (s) => s.menu?.items?.length > 0, 5000);
  const items = (m?.menu?.items || []).map((i) => i.id);
  await picture('a16-lena');
  await close();
  const wt = seen.full.filter((q) => /worktree/i.test(q));
  check('Lena on the PC client: no rows, no worktree request, no New worktree', !!s && !Object.keys(st.worktrees?.lists || {}).length && wt.length === 0 && !items.includes('new-worktree'), JSON.stringify({ on: st.worktrees?.on, lists: Object.keys(st.worktrees?.lists || {}), wt, items, projects: st.projects }).slice(0, 500));
  await ui('sign-out'); await sleep(1500);
  await signIn();
};
// The narrow rail: its arrow's menu and a worktree's own menu from it (F41).
STEPS.narrow = async () => {
  await ui('select-project', P);
  await names(false);
  await sleep(800);
  await picture('a10-narrow-rail');
  await ui('wt-project-menu', P);
  const m = await until('the narrow menu', (s) => s.menu?.items?.length > 0, 8000);
  const items = (m?.menu?.items || []).map((i) => `${i.id}:${i.label || i.title || ''}`);
  await picture('a10b-narrow-rail-menu');
  note('The narrow rail\'s project menu (wt-project-menu)', JSON.stringify(items).slice(0, 800));
  await close();
  await names(true);
};
// F41 as a person: the 56 rail's arrow clicked, then a real right-click (xdotool, on this run's own Xvfb) on a worktree's
// row in that menu: its own menu should come (Remove…, Merge back…).
STEPS.rail = async () => {
  await ui('select-project', P);
  await names(false); await sleep(800);
  // The arrow under the project's picture: the first ⌄ under the top picture (the picture at y≈69, its arrow ≈97).
  const ax = Number(process.env.ARROW_X || 27), ay = Number(process.env.ARROW_Y || 97);
  await d.send({ cmd: 'mouse', kind: 'click', x: ax, y: ay });
  const m = await until('the rail menu', (s) => s.menu?.items?.length > 0, 6000);
  const items = (m?.menu?.items || []).map((i) => i.id);
  await picture('a17-rail-arrow-menu');
  const label = process.env.RAIL_ROW || 'spike';
  let f = await ui('find', label);
  if (!f?.ok && process.env.RAIL_X) f = { ok: true, byXY: true, x: Number(process.env.RAIL_X) - 10, y: Number(process.env.RAIL_Y) - 8, w: 20, h: 16 };
  let own = null;
  if (f?.ok) {
    const x = Math.round(f.x + Math.min(30, f.w / 2)), y = Math.round(f.y + f.h / 2);
    const [ox, oy] = grabAt((await state()).window).split(',').map(Number);
    spawnSync('xdotool', ['mousemove', String(ox + x), String(oy + y)]); await sleep(150);
    spawnSync('xdotool', ['click', '3']); await sleep(800);
    own = await state();
    await picture('a18-rail-right-click');
  }
  const ownItems = (own?.menu?.items || []).map((i) => i.id);
  check('F41: the 56 rail\'s arrow opens its menu', items.length > 0, JSON.stringify(items).slice(0, 300));
  check('F41: a right-click on a worktree there opens its own menu (Remove…, Merge back…)', ownItems.includes('remove') && ownItems.includes('merge'), JSON.stringify({ found: f, ownItems, title: own?.menu?.title }).slice(0, 500));
  if (ownItems.includes('remove')) {
    await ui('menu-pick', 'remove');
    const dl = await until('its Remove', (s) => s.dialog?.title, 8000);
    check('F41: …and Remove… from there asks', !!dl, JSON.stringify(dl?.dialog?.title || null));
    await picture('a19-rail-remove');
  }
  await close();
  await names(true);
};
// The pictures by the plan's names (clients-plan.md part G), for the four clients side by side.
STEPS.gshots = async () => {
  const shot = (n) => picture(n);
  await ui('select-project', P); await ui('tab', 'workbench'); await names(true);
  if (!(await state()).worktrees?.open?.includes(P)) await ui('wt-toggle', P);
  await sleep(2500); await shot('g02-arrow-open');
  for (const g of ['factory', 'collaborator', 'worker']) await ui('wt-group', P, g);
  await sleep(1500); await shot('g03-groups-open');
  for (const g of ['factory', 'collaborator', 'worker']) await ui('wt-group', P, g);
  await ui('wt-toggle', 'trees-quiet'); await sleep(2500); await shot('g04-gone-row'); await ui('wt-toggle', 'trees-quiet');
  const menu = async (alias, n) => { await ui('wt-menu', P, `trees@${alias}`); await until('menu', (s) => s.menu?.items?.length > 0, 6000); await shot(n); await close(); };
  await menu('login-page-e0d0e0', 'g06-wt-menu');
  await menu('main-4244a9', 'g06b-factory-menu');
  await ui('wt-project-menu', P); await until('menu', (s) => s.menu?.items?.length > 0, 6000); await shot('g07-project-menu'); await close();
  await ui('wt-new', P); await until('new', (s) => s.dialog, 6000); await ui('dialog-type', 'fix/behind'); await sleep(1200); await shot('g08-new-worktree');
  await ui('dialog-answer', 'true'); await sleep(3000); await shot('g09-new-refused'); await close();
  const rm = async (alias, n) => { await removeDialog(`trees@${alias}`); await sleep(800); await shot(n); await close(); };
  await rm('spike-bb48ef', 'g12-remove-clean');
  await rm('with-env-969f85', 'g13-remove-lose');
  await rm('detached-f195a0', 'g13b-remove-loose');
  await rm('login-page-e0d0e0', 'g13c-remove-unmerged');
  await rm('rv6-path-d49r-2c5888', 'g14-refused-busy');
  await rm('main-4244a9', 'g15-refused-factory');
  await rm('trees--lena-270109-48157b', 'g16-refused-collaborator');
  await rm('5eed0001-7ee5-4c0d-9a11-000000000001-754b44', 'g17-refused-worker');
  await rm('locked-e77419', 'g18-refused-locked');
  await ui('wt-open', P, 'trees@login-page-e0d0e0'); await until('open', (s) => s.project === 'trees@login-page-e0d0e0', 10000); await sleep(2500); await shot('g10-opened');
  await ui('select-project', P); await sleep(2500); await shot('g11-project-chats');
};
// Keys on the worktree's menu and Remove: Escape closes each; arrows and Enter pick in the menu.
STEPS.esc = async () => {
  await ui('select-project', P);
  await ui('wt-remove', P, 'trees@spike-bb48ef'); const d1 = await until('dialog', (s) => s.dialog, 8000);
  await key('Escape'); await sleep(400); const d2 = await state();
  check('Escape closes Remove…', !!d1 && !d2.dialog, JSON.stringify({ before: d1?.dialog?.title, after: d2.dialog?.title || null }));
  await ui('wt-menu', P, 'trees@spike-bb48ef'); const m1 = await until('menu', (s) => s.menu?.items?.length, 6000);
  await key('Escape'); await sleep(400); const m2 = await state();
  check('Escape closes a worktree\'s menu', !!m1 && !m2.menu, JSON.stringify({ after: !!m2.menu }));
  await ui('wt-menu', P, 'trees@spike-bb48ef'); await until('menu', (s) => s.menu?.items?.length, 6000);
  const seen6 = []; for (let i = 0; i < 6; i++) { await key('Down'); await sleep(150); seen6.push((await state()).menu?.items?.find((x) => x.lit || x.hi || x.on)?.id || null); }
  await key('Return'); await sleep(1500); const k = await state();
  check('Arrows and Enter in a worktree\'s menu pick a row (six Downs past an unavailable Merge back: Remove…)', /^Remove /.test(k.dialog?.title || ''), JSON.stringify({ seen6, items: (m1?.menu?.items || []).map((x) => x.id + (x.enabled === false ? '(off)' : '')), menu: !!k.menu, dialog: k.dialog?.title || null, project: k.project }));
  await picture('a20-keys-menu-enter');
  await close();
};
// Keys: Tab through the rail, Enter on an arrow, the focus after it.
STEPS.keys = async () => {
  await ui('select-project', P);
  await names(true);
  const out = [];
  for (let i = 0; i < 6; i++) { await key('tab'); await sleep(200); const s = await state(); out.push(s.focus || s.focused || s.windows?.[0]?.focus || null); }
  note('Tab six times from the page: what the state says is focused', JSON.stringify(out).slice(0, 600));
  await picture('a11-keys');
};
// The big seed's hundred: opened, timed; then a minute still with them open.
STEPS.big = async () => {
  const B = 'trees-many';
  await ui('select-project', B);
  if ((await state()).worktrees?.open?.includes(B)) { await ui('wt-toggle', B); await sleep(1000); }
  const t0 = Date.now();
  await ui('wt-toggle', B);
  const st = await until('its rows', (s) => (s.worktrees?.lists?.[B] || []).length >= 100, 30000);
  check('A hundred worktrees open', !!st, `${(st?.worktrees?.lists?.[B] || []).length} rows in ${Date.now() - t0} ms`);
  await picture('a12-big-open');
};
// A still screen for STILL seconds (300 by default): requests, websocket, git calls on the server, frames.
STEPS.still = async () => {
  const secs = Number(process.env.STILL || 300);
  await ui('select-project', P); await ui('tab', 'workbench');
  if (!(await state()).worktrees?.open?.includes(P)) await ui('wt-toggle', P);
  for (const g of ['factory', 'collaborator', 'worker']) await ui('wt-group', P, g);
  await ui('pane-focus', 'none');
  await d.send({ cmd: 'mouse', kind: 'move', x: 1430, y: 890 });
  await sleep(10000);
  const gitLog = process.env.GIT_LOG || '/tmp/crundi-next4-pair/run/new.git.log';
  const lines = () => { try { return readFileSync(gitLog, 'utf8').split('\n').length; } catch { return 0; } };
  const s0 = await state(); const g0 = lines();
  seen.full = []; seen.wsIn = 0; seen.wsOut = 0;
  await sleep(secs * 1000);
  const s1 = await state();
  const draws = (s1.windows?.[0]?.draws ?? 0) - (s0.windows?.[0]?.draws ?? 0);
  const reqs = seen.full.map((q) => q.split('?')[0]);
  const counts = reqs.reduce((m, q) => (m[q] = (m[q] || 0) + 1, m), {});
  const r = { secs, requests: counts, wsIn: seen.wsIn, wsOut: seen.wsOut, git: lines() - g0, draws };
  writeFileSync(join(OUT, 'still.json'), JSON.stringify(r, null, 1));
  check(`Still ${secs} s with the rows and groups open: no worktree request, no git, no frame`, !reqs.some((q) => /worktree/.test(q)) && r.git === 0 && draws === 0, JSON.stringify(r));
};
// A client restart with a worktree open; then with it removed while the client was down.
// The control: a plain project open when the client restarts. What comes back is what a worktree is held to.
STEPS.restart0 = async () => {
  const other = process.env.OTHER || 'gamma';
  await ui('select-project', other); await must('it open', (s) => s.project === other, 10000);
  await ui('tab', 'files'); await sleep(2000);
  await quit();
  await launch(); await signIn();
  const s1 = await until('back', (s) => s.signedIn && s.online && s.project, 20000);
  await sleep(2500);
  check('Control: a plain project open at a client restart opens again', s1?.project === other, JSON.stringify({ project: s1?.project, tab: s1?.tab }));
  await ui('select-project', P); await sleep(1000);
};
STEPS.restart = async () => {
  const b = `rv6/restart-${RUN}`;
  const { row } = await make(b);
  await ui('wt-open', P, row.alias);
  await must('it open', (s) => s.project === row.alias, 15000);
  await ui('tab', 'files'); await sleep(2000);
  await quit();
  await launch(); await signIn();
  const s1 = await until('back', (s) => s.signedIn && s.online && s.project, 20000);
  await sleep(2500);
  await picture('a13-restart-open');
  check('Client restarted with a worktree open: it opens again (as a project would)', s1?.project === row.alias, JSON.stringify({ project: s1?.project, home: s1?.home, tab: s1?.tab }));
  await quit();
  const plan = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(row.alias)}`)).body;
  await api('/api/worktrees/do', 'POST', { act: 'remove', alias: row.alias, token: plan.token, deleteBranch: true });
  seen.full = [];
  await launch(); await signIn();
  const s2 = await until('back', (s) => s.signedIn && s.online && s.project, 20000);
  await sleep(4000);
  const s3 = await state();
  const asked = seen.full.filter((q) => q.includes(encodeURIComponent(row.alias)) || q.includes(row.alias));
  await picture('a14-restart-gone');
  check('Client restarted after it was removed meanwhile: the parent opens, nothing asked of the gone folder', s3.project === P && asked.length === 0, JSON.stringify({ project: s3.project, toast: s3.toast, asked: asked.slice(0, 5) }));
};

// Step 8 (F28): the worktree open here removed through this client's own Remove: its project opens, and it says so.
STEPS.removeopen = async () => {
  const b = `rv8/rmopen-${RUN}`;
  const { row } = await make(b);
  await ui('wt-open', P, row.alias);
  await must('it open', (s) => s.project === row.alias, 15000);
  await ui('tab', 'files'); await sleep(1500);
  await removeDialog(row.alias);
  seen.full = [];
  await ui('dialog-answer', 'true', 'true');
  const s = await until('back on its project', (x) => !x.dialog && x.project === P, 15000);
  const at = seen.full.length;
  await sleep(2500);
  const s2 = await state();
  const mine = (q) => q.includes(encodeURIComponent(row.alias)) || q.includes(row.alias);
  const asked = seen.full.slice(0, at).filter(mine).map((q) => q.split('?')[0]);
  const after = seen.full.slice(at).filter(mine).map((q) => q.split('?')[0]); note('after, in full', JSON.stringify(seen.full.slice(at).filter(mine)));
  note('removeopen: asked of the worktree before the switch / after', JSON.stringify({ before: asked, after }));
  await picture('b1-removed-while-open');
  check('F28: the open worktree removed here: its project opens, said, nothing asked of the gone folder after', !!s && s2.project === P && !!s2.toast && after.length === 0, JSON.stringify({ project: s2.project, home: s2.home, toast: s2.toast, after }));
};
// Step 8 (F28): the worktree open here removed elsewhere (nothing running in it): its project opens, and it says so.
STEPS.goneopen = async () => {
  const b = `rv8/goneopen-${RUN}`;
  const { row } = await make(b);
  await ui('wt-open', P, row.alias);
  await must('it open', (s) => s.project === row.alias, 15000);
  await ui('tab', 'git'); await sleep(1500);
  const plan = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(row.alias)}`)).body;
  const r = await api('/api/worktrees/do', 'POST', { act: 'remove', alias: row.alias, token: plan.token, deleteBranch: true });
  seen.full = [];
  const s = await until('back on its project', (x) => x.project === P, 15000);
  const at = seen.full.length;
  await sleep(2500);
  const s2 = await state();
  const mine = (q) => q.includes(encodeURIComponent(row.alias)) || q.includes(row.alias);
  const asked = seen.full.slice(0, at).filter(mine).map((q) => q.split('?')[0]);
  const after = seen.full.slice(at).filter(mine).map((q) => q.split('?')[0]); note('after, in full', JSON.stringify(seen.full.slice(at).filter(mine)));
  note('goneopen: asked of the gone worktree before the switch / after', JSON.stringify({ before: asked, after }));
  const at2 = seen.full.length; await sleep(10000);
  const later = seen.full.slice(at2).filter(mine).map((q) => q.split('?')[0]);
  note('goneopen: asked of the gone worktree 2.5 s to 12.5 s after the switch', JSON.stringify(later));
  await picture('b2-removed-elsewhere-while-open');
  check('F28: the open worktree removed elsewhere: its project opens, said', r.status === 200 && !!s && !!s2.toast, JSON.stringify({ removed: r.status, project: s2.project, toast: s2.toast, asked: [...new Set(asked)].slice(0, 6) }));
};
// Step 8: Clean up with two holding commits, and a third that goes gone, holding, after the question was drawn:
// only the two listed are forced; the third is kept and named, its commits still in git.
STEPS.clean2race = async () => {
  await ui('select-project', P);
  const stamp = Date.now() % 100000;
  const mk = (k, n) => {
    const dir = join(SEED, 'trees', 'hand', `rv8cu-${stamp}-${k}`);
    git(APP, 'worktree', 'add', '-q', '--detach', dir, 'HEAD');
    for (let i = 0; i < n; i++) { writeFileSync(join(dir, `c${i}.txt`), `${k}${i}\n`); git(dir, 'add', '.'); git(dir, 'commit', '-qm', `rv8 loose ${k}${i}`); }
    return { dir, head: git(dir, 'rev-parse', 'HEAD').stdout.trim() };
  };
  const A = mk('a', 2), B = mk('b', 1), D = mk('d', 1);
  for (const x of [A, B]) rmSync(x.dir, { recursive: true, force: true });
  await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: `rv8/nudge-${stamp}` });
  let l = await list();
  for (let i = 0; i < 40 && l.worktrees.filter((w) => w.state === 'gone' && w.loose > 0).length < 2; i++) { await sleep(500); l = await list(); }
  const goneBefore = l.worktrees.filter((w) => w.state === 'gone' && !w.locked);
  const dRow = l.worktrees.find((w) => w.dir === D.dir);
  await until('the client lists them', (s) => goneBefore.every((w) => (s.worktrees?.lists?.[P] || []).includes(w.alias)), 20000);
  await ui('wt-menu', P, goneBefore[0].alias);
  await must('its menu', (s) => s.menu?.items?.some((i) => i.id === 'prune'));
  await ui('menu-pick', 'prune');
  const q = await until('Clean up asks', (s) => /^Clean up \d+ worktrees?\?$/.test(s.dialog?.title || ''), 10000);
  // Now the third goes gone, holding a commit, while the question is open.
  rmSync(D.dir, { recursive: true, force: true });
  await sleep(1500);
  await ui('dialog-pick', 'Clean up and lose them');
  const t = await until('done', (s) => !s.dialog && s.toast, 15000);
  await sleep(1500);
  const l2 = await list();
  const dAfter = l2.worktrees.find((w) => w.alias === dRow?.alias);
  const reach = (h) => git(APP, 'cat-file', '-e', h).status === 0;
  await picture('b3-cleanup-race');
  check('Clean up forced: the two listed cleared, the one gone since kept and named, its commit in git', !!q && !l2.worktrees.some((w) => w.dir === A.dir || w.dir === B.dir) && !!dAfter && dAfter.state === 'gone' && reach(D.head),
    JSON.stringify({ asked: dlg(q), toast: t?.toast, dAfter: dAfter && [dAfter.alias, dAfter.state, dAfter.loose], dCommit: reach(D.head) }).slice(0, 700));
  await api('/api/worktrees/do', 'POST', { act: 'prune', project: P, force: dAfter ? [dAfter.alias] : [] });
};
// Step 8 (F28 on an older server): a worktree open here, then the client signed in to v1.21.11 ($OLD_BASE, its seed
// $OLD_SEED): its project opens, nothing with an @ alias is asked, no worktree request.
STEPS.oldkeep = async () => {
  const OB = process.env.OLD_BASE, OS = process.env.OLD_SEED;
  if (!OB || !OS) { note('oldkeep', 'skipped: OLD_BASE and OLD_SEED not given'); return; }
  const b = `rv8/oldkeep-${RUN}`;
  const { row } = await make(b);
  await ui('wt-open', P, row.alias);
  await must('it open', (s) => s.project === row.alias, 15000);
  await ui('tab', 'files'); await sleep(1500);
  await quit();
  const oseen = [];
  const ot = new URL(OB);
  const op = net.createServer((c) => { const up = net.connect(Number(ot.port), ot.hostname); let ws = false, buf = ''; c.on('data', (x) => { if (!ws) { buf += x.toString('latin1'); for (const m of buf.matchAll(/^(GET|POST|PUT|PATCH|DELETE) (\S+) HTTP\/1\.1\r\n/gm)) oseen.push(`${m[1]} ${m[2]}`); if (/\r\nupgrade: websocket/i.test(buf)) ws = true; buf = buf.slice(buf.lastIndexOf("\r\n") + 2).slice(-2048); } up.write(x); }); up.on('data', (x) => c.write(x)); const e = () => { c.destroy(); up.destroy(); }; c.on('error', e); up.on('error', e); c.on('close', e); up.on('close', e); });
  await new Promise((r) => op.listen(0, '127.0.0.1', r));
  const OURL = `http://127.0.0.1:${op.address().port}`;
  const osign = JSON.parse(readFileSync(join(OS, 'signin.json'), 'utf8'));
  await launch();
  // Off the new server first (it would sign in again by itself), then the old one's sign-in.
  await sleep(2000); await ui('sign-out'); await sleep(1500);
  await ui('check-server', OURL);
  await must('the old server\'s login step', (s) => s.signinStep === 'Login', 30000);
  await ui('sign-in-password', OURL, osign.password, totpNow(osign.secret));
  await must('signed in to the old server', (s) => s.signedIn && s.online && oseen.length > 0, 30000);
  await sleep(6000);
  const s = await state();
  await picture('b4-old-server-kept-worktree');
  const at = [...new Set(oseen.filter((x) => /%40|@|\/api\/worktrees/.test(x)).map((x) => x.split('?')[0] + (x.includes('?') ? ' ?' + x.split('?')[1].slice(0, 60) : '')))];
  check('F28 on 1.21.11: a kept worktree is not opened; nothing with an @ alias asked, no worktree request', s.project !== row.alias && at.length === 0, JSON.stringify({ project: s.project, home: s.home, asked: at.slice(0, 6) }));
  await quit(); op.close();
  await launch(); await signIn();
};

// Step 8, part 3: the seven scenes of the side-by-side sheet, each a picture (sheet-*.png) and its words ($OUT/sheet.json).
STEPS.sheet = async () => {
  const out = {};
  const keep = async (name) => { const s = await state(); out[name] = { dialog: dlg(s), menu: s.menu ? { title: s.menu.title, items: (s.menu.items || []).map((i) => `${i.label || i.id}${i.enabled === false ? ' (off)' : ''}${i.note ? ' — ' + i.note : ''}`) } : null, toast: s.toast }; await picture(`sheet-${name}`); };
  await ui('select-project', P); await ui('tab', 'workbench'); await names(true);
  if (!(await state()).worktrees?.open?.includes(P)) await ui('wt-toggle', P);
  await sleep(1500);
  for (const g of ['factory', 'collaborator', 'worker']) await ui('wt-group', P, g);
  await sleep(1200);
  await keep('1-rail');
  const l = await list();
  const lp = l.worktrees.find((w) => w.branch === 'login-page');
  await ui('wt-menu', P, lp.alias); await must('its menu', (s) => s.menu?.items?.length > 0); await sleep(1500);
  await keep('2-menu'); await close();
  await ui('wt-new', P); await must('New worktree', (s) => s.dialog?.title === 'New worktree'); await key('feature/sheet'); await sleep(800);
  await keep('3-new'); await close();
  await removeDialog(lp.alias); await sleep(800);
  await keep('4-remove-lose'); await close();
  const lena = l.worktrees.find((w) => w.kind === 'collaborator' && /lena/i.test(w.branch || ''));
  if (lena) { await removeDialog(lena.alias); await sleep(800); await keep('5-remove-refused'); await close(); }
  const stamp = Date.now() % 100000;
  for (const [k, n] of [['a', 2], ['b', 1]]) {
    const dir = join(SEED, 'trees', 'hand', `rv8sh-${stamp}-${k}`);
    git(APP, 'worktree', 'add', '-q', '--detach', dir, 'HEAD');
    for (let i = 0; i < n; i++) { writeFileSync(join(dir, `c${i}.txt`), `${k}${i}\n`); git(dir, 'add', '.'); git(dir, 'commit', '-qm', `rv8 sheet ${k}${i}`); }
    rmSync(dir, { recursive: true, force: true });
  }
  await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: `rv8/sheet-nudge-${stamp}` });
  let g = await list();
  for (let i = 0; i < 40 && g.worktrees.filter((w) => w.state === 'gone' && w.loose > 0).length < 2; i++) { await sleep(500); g = await list(); }
  const gone = g.worktrees.filter((w) => w.state === 'gone' && !w.locked);
  await until('listed', (s) => gone.every((w) => (s.worktrees?.lists?.[P] || []).includes(w.alias)), 20000);
  await ui('wt-menu', P, gone[0].alias); await must('its menu', (s) => s.menu?.items?.some((i) => i.id === 'prune'));
  await ui('menu-pick', 'prune'); await until('Clean up asks', (s) => /^Clean up/.test(s.dialog?.title || ''), 10000);
  await keep('6-cleanup-two'); await close();
  await ui('wt-open', P, lp.alias); await must('it open', (s) => s.project === lp.alias, 15000);
  await ui('tab', 'workbench'); await sleep(2500);
  await keep('7-opened');
  writeFileSync(join(OUT, 'sheet.json'), JSON.stringify(out, null, 1));
  check('sheet: the seven scenes drawn', Object.keys(out).length >= 6, Object.keys(out).join(' '));
  await ui('select-project', P);
};

let failed = 0;
try {
  await launch();
  await signIn();
  await ui('select-project', P); await ui('tab', 'workbench'); await sleep(1500);
  await names(true);
  if (!(await state()).worktrees?.open?.includes(P)) await ui('wt-toggle', P);
  await sleep(1500);
  for (const [name, how] of Object.entries(STEPS)) {
    if (only.length && !only.includes(name)) continue;
    console.log(`── ${name}`);
    try { await how(); } catch (e) { check(name, false, e.message); if (exited) { await launch(); await signIn(); } }
    try { if ((await state()).menu || (await state()).dialog) await close(); } catch { /* ended */ }
  }
} catch (e) { check('setup', false, e.message); }
failed = results.filter((r) => r.ok === false).length;
writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
console.log(`${results.filter((r) => r.ok).length} ok, ${failed} failed, ${results.filter((r) => r.note).length} notes`);
await quit().catch(() => {});
proxy.close();
process.exit(failed ? 1 : 0);
