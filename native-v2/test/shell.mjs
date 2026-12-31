// The shell's own parts against the web's (F78, F79): the first-run
// sign-in (set a password, the restore's layer, the authenticator step),
// the top bar ("/ No project", the connection badge's reconnecting states
// and line), the sidebar (remove, drag to reorder), the sign-in page
// (its prompt, the collaborator's way in), and the start-up screen for a
// saved login. Unlike lib.mjs's begin() it signs the app in through its
// own first-run form, so it starts the app itself.
//
// Run as test/lib.mjs's header says (a FRESH stub server each run):
//   CRUNDI_TEST_SERVER=http://localhost:4881 CRUNDI_TEST_PORT=4886 NATIVE_BIN=… \
//     xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/shell.mjs

import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { check, client, driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';

const SERVER = process.env.CRUNDI_TEST_SERVER, PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!SERVER || !PORT || !BIN) { console.error('Set CRUNDI_TEST_SERVER, CRUNDI_TEST_PORT and NATIVE_BIN'); process.exit(2); }
virtualOnly();
const SCREENS = process.env.SCREENS_DIR || fileURLToPath(new URL('../screens/', import.meta.url));
const OUT = join(tmpdir(), 'crundi-v2-shell-out');
mkdirSync(OUT, { recursive: true });
const api = client(SERVER);
const m0 = await api.http('GET', '/api/auth/methods');
if (!m0.body?.setupRequired) { console.error(`${SERVER} needs to be fresh`); process.exit(2); }

let passed = 0, failed = 0;
const ok = (name, cond, extra) => { if (check(name, !!cond, extra)) passed++; else failed++; return cond; };
const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-shell-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(OUT, 'native-shell.log'), { flags: 'a' });

let app = null, d = null, exited = false;
async function start() {
  const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt') };
  delete env.WAYLAND_DISPLAY;
  exited = false;
  app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  app.stdout.pipe(log); app.stderr.pipe(log);
  app.on('exit', () => { exited = true; });
  d = await driver(PORT, () => !exited);
}
async function stop() {
  try { app.kill(); } catch { /* gone */ }
  d?.close();
  await new Promise((r) => { if (exited) r(); else { app.once('exit', r); setTimeout(r, 3000); } });
}
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
const mouse = (kind, x, y, extra = {}) => d.send({ cmd: 'mouse', kind, x, y, ...extra });
async function snap(file) {
  mkdirSync(join(SCREENS, 'shell'), { recursive: true });
  // (F107/F98: no toast of the step before over it, and its state drawn.)
  await ui('toasts-clear');
  await new Promise((r) => setTimeout(r, 350));
  const r = await d.send({ cmd: 'snapshot', path: join(SCREENS, 'shell', `${file}.png`) });
  if (!r?.ok) console.log(`(no snapshot shell/${file}: ${r?.error})`);
}
async function until(what, test, ms = 20000) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) { last = await state(); try { if (test(last)) { ok(what, true); return last; } } catch { /* not yet */ } await sleep(150); }
  ok(what, false, last);
  return null;
}

// ─── First run: set a password ───
await start();
await ui('check-server', SERVER);
let s = await until('a fresh server: the first-run form', (s) => s.signinStep === 'Login' && s.signin?.setupRequired);
ok('its prompt is the web\'s', s?.signin?.prompt === 'Set up a way to sign in', s?.signin);
await sleep(300);
await snap('signin-setup');
// The restore from a backup (Operations' layer over the sign-in page).
const r0 = await ui('login-restore');
ok('the restore opens from the sign-in page', r0.ok, r0);
await sleep(400);
await snap('signin-restore');
await ui('ops:skills-act', 'lr-back', '');
await sleep(200);
const password = 'native-v2-shell-' + Math.random().toString(36).slice(2, 10);
await ui('set-up-password', password);
s = await until('the authenticator step', (s) => s.signin?.enrol && s.signin?.enrolSecret);
const secret = s?.signin?.enrolSecret;
await sleep(300);
await snap('signin-enrol');
await ui('finish-enrol');
s = await until('signed in after Continue, online', (s) => s.signedIn && s.online, 30000);

// ─── The top bar ───
s = await until('no project: "/ No project"', (s) => s.projectName === 'No project');
await until('the badge says connected', (s) => s.conn?.badge === 'connected');
await sleep(500);
await snap('topbar-no-project');
// The API, signed in as the owner.
const login = await api.http('POST', '/api/auth/password', { password, code: totpNow(secret) });
ok('the test signs in to the API', login.body?.token, login.body);
api.setToken(login.body?.token, login.body?.refreshToken);
const dir = (n) => `/tmp/crundi-devtest-${new URL(SERVER).port}/${n}`;
for (const [alias, name] of [['demo', 'Demo'], ['other', 'Other'], ['third', 'Third']]) {
  const p = await api.http('POST', '/api/projects', { alias, name, path: dir(alias), create: true });
  ok(`project ${alias} added`, p.status < 300, p.body);
}
s = await until('the sidebar lists them', (s) => ['demo', 'other', 'third'].every((a) => s.projects?.includes(a)));
await ui('select-project', 'demo');
await until('the project in the top bar', (s) => s.projectName === 'Demo');
await until('multi mode: projects can be removed', (s) => s.mode === 'multi');

// The connection badge: a drop that comes straight back shows nothing…
const r1 = await state();
await ui('conn-link', 'false'); await ui('conn-link', 'true');
await sleep(1600);
s = await state();
ok('a blink of a drop shows nothing', s.conn?.badge === 'connected' && s.conn?.line === 'Off', s.conn);
// …a real one: still "connected" for 1.2 s, then reconnecting with its line.
await ui('conn-link', 'false');
await sleep(600);
s = await state();
ok('within 1.2 s it still says connected', s.conn?.badge === 'connected', s.conn);
s = await until('then reconnecting, its tooltip, the line', (s) => s.conn?.badge === 'reconnecting' && s.conn?.tip === 'Reconnecting' && s.conn?.line === 'On', 3000);
const rr = (s?.renders || {});
await sleep(300);
await snap('topbar-reconnecting');
const before = await state();
await sleep(1000);
const after = await state();
const d1 = (k) => (after.renders?.[k] ?? 0) - (before.renders?.[k] ?? 0);
ok('the blink redraws the badge and the line, not the bar or the sidebar', d1('top-bar') === 0 && d1('sidebar') === 0 && d1('top-right') === 0 && (d1('conn-badge') > 0 || d1('reconn-line') > 0), after.renders);
s = await until('after 9 s more the tooltip says more', (s) => s.conn?.tip === 'Still trying. Crundi may be restarting, or the network may be down.', 12000);
await ui('conn-link', 'true');
s = await until('back: connected, a moment of green', (s) => s.conn?.badge === 'connected' && s.conn?.line === 'Back', 3000);
await snap('topbar-back');
await until('then no line', (s) => s.conn?.line === 'Off', 4000);
void r1; void rr;
// This device offline (P2a's signal): the drop says so and the line stands still, in red; the
// network back, it is trying again; back, the dot's tooltip and popover name the server (W 2787, 2800).
const host = new URL(SERVER).host;
await ui('conn-offline', 'true'); await ui('conn-link', 'false');
await until('offline: "Offline", "This device is offline.", the line still', (s) => s.conn?.word === 'Offline' && s.conn?.dotTip === 'This device is offline.' && s.conn?.line === 'Offline' && s.conn?.pop?.[0] === `Not connected to ${host}`, 4000);
await ui('conn-offline', 'false');
await until('the network back: reconnecting, the sweep again', (s) => s.conn?.word === 'Reconnecting' && s.conn?.line === 'On' && s.conn?.pop?.[0] === `Reconnecting to ${host}`, 3000);
await ui('conn-link', 'true');
await until('back: "Connected to <host>" in the tooltip and the popover', (s) => s.conn?.word === 'Connected' && s.conn?.dotTip === `Connected to ${host}` && s.conn?.pop?.[0] === `Connected to ${host}`, 3000);
await until('then no line again', (s) => s.conn?.line === 'Off', 4000);

// The meters' model (8.2): worked out when a sample comes, never by a clock.
s = await state();
ok('the meters before a good sample: "Usage unavailable"', /^Usage unavailable/.test(s.meters?.title || ''), s.meters);
const at = (ms) => new Date(Date.now() + ms).toISOString();
await ui('usage-sample', JSON.stringify({ ok: true, fetchedAt: new Date().toISOString(),
  fiveHour: { utilization: 40, resetsAt: at(2.5 * 3600e3) }, week: { utilization: 70, resetsAt: at(3 * 86400e3) } }));
s = await until('a sample: 10 under on the five hours, 13 ahead on the week, the reset', (s) => s.meters?.five?.word === '10 under' && s.meters?.week?.word === '13 ahead' && /^2d 23h|^3d 0h/.test(s.meters?.week?.reset || ''), 3000);
ok('its label and sentence', s?.meters?.label === 'Usage: 5 hours 40%, 10 under pace, week 70%, 13 ahead of pace' && /Updated just now$/.test(s?.meters?.title || ''), s?.meters);
await ui('usage-sample', JSON.stringify({ ok: false, error: 'status 429' }));
s = await until('a failed refresh: last known, its reason', (s) => s.meters?.stale && /Last known: the live refresh failed, status 429/.test(s.meters.title), 3000);

// Somebody is there (presence.rs): told on the socket with the open project.
await until('presence: online, the open project sent', (s) => s.presence?.online && s.presence?.sent?.project === 'demo', 5000);

// The rail's line, one rule (project::facts).
s = await state();
ok('the rail item\'s tooltip is its whole line', s.rail?.find((r) => r.alias === 'demo')?.line === 'Demo', s.rail);

// The jump list's model (8.4): empty, a query, Enter goes and becomes recent.
await ui('jump');
s = await until('the jump list opens (its model; the view comes with the controls)', (s) => s.jump?.open && s.jump.query === '', 3000);
await ui('jump-query', 'thi');
s = await until('a query: the project and nothing else', (s) => s.jump?.lines?.some((l) => l.group === 'Projects' && l.title === 'Third'), 3000);
await ui('jump-query', 'zzz');
await until('nothing found says so', (s) => s.jump?.nothing === 'Nothing matches \u201czzz\u201d', 3000);
await ui('jump-query', 'third');
await ui('jump-enter');
s = await until('Enter: Third open, the list closed, Third recent', (s) => s.projectName === 'Third' && !s.jump?.open && s.jump?.recent?.[0] === 'j:third', 3000);
await ui('jump');
s = await until('reopened empty: Recent first', (s) => s.jump?.open && s.jump.lines?.[0]?.head === 'Recent' && s.jump.lines?.[1]?.id === 'j:third', 3000);
await ui('jump-query', 'sett');
await ui('jump-step', '1'); await ui('jump-step', '-1');
await ui('jump-enter');
await until('a tab: Settings', (s) => s.tab === 'settings' && !s.jump?.open, 3000);
await ui('tab', 'workbench');
await ui('select-project', 'demo');
await until('back on Demo', (s) => s.projectName === 'Demo');

// The project menu (8.3): a right-click on a rail item, beside it; the switcher (Project ▾).
await ui('project-menu', 'third');
// (A server with worktrees, as the test server is since phase 4: New worktree… after Open, for the owner.)
await until('the rail item\'s menu: Open, New worktree…, Icon…, Remove project…', (s) => JSON.stringify(s.shellMenu?.items?.map((i) => i.id)) === '["open","new-worktree","icon","remove"]' && s.shellMenu.items[3].danger, 3000);
await ui('menu-pick', 'open');
await until('its Open: Third', (s) => s.projectName === 'Third' && !s.shellMenu, 3000);
await ui('switcher');
await until('the switcher: every project, then New worktree…, Icon…, Remove project…, Add project', (s) => JSON.stringify(s.shellMenu?.items?.map((i) => i.id)) === '["pick:demo","pick:other","pick:third","new-worktree","icon","remove","add"]', 3000);
await ui('menu-pick', 'pick:demo');
await until('a pick: Demo', (s) => s.projectName === 'Demo' && !s.shellMenu, 3000);

// The tabs fold into More when they do not fit (8.5): never the open tab; measured after the first layout.
await ui('tab', 'settings');
s = await until('the bar has a width and folds', (s) => s.tabsFold?.room > 0, 5000);
await d.send({ cmd: 'resize', w: 1024, h: 700 });
s = await until('at 1024: More holds the machine\'s tabs first, not Settings (the open one)', (s) => s.tabsFold?.more && s.tabsFold.folded.includes('secrets') && !s.tabsFold.folded.includes('settings'), 5000);
await snap('tabs-more');
await ui('tab-more');
await until('More opens its menu: the folded tabs, Secrets among them', (s) => s.shellMenu?.items?.some((i) => i.id === 'secrets'), 3000);
await d.send({ cmd: 'key', text: 'Escape', mods: [] });
await until('Esc closes More\'s menu', (s) => !s.shellMenu, 3000);
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await until('back at 1440: fewer folded', (s) => s.tabsFold && !s.tabsFold.folded.includes('git'), 5000);
await ui('tab', 'workbench');

// The top bar (8.1): crundi / Project, the jump search (gone under 1180); the fold by fit, measured after the first layout.
s = await until('the top bar is measured and needs no fold at 1440', (s) => s.topFit?.room === 1440 && s.topFit.step === 0 && s.topFit.need <= s.topFit.room, 5000);
const jsearch = await ui('find', 'Jump to a panel, card or chat');
ok('the jump search shows at 1440', jsearch?.ok, jsearch);
if (jsearch?.ok) {
  await d.send({ cmd: 'mouse', kind: 'click', x: jsearch.x + jsearch.w / 2, y: jsearch.y + jsearch.h / 2 });
  await until('a press on it opens the jump list', (s) => s.jump?.open, 3000);
  await ui('jump-close');
  await until('it closes', (s) => !s.jump?.open, 3000);
}
const pj = await ui('find', 'Switch project');
ok('Project \u25be is there', pj?.ok, pj);
if (pj?.ok) {
  await d.send({ cmd: 'mouse', kind: 'click', x: pj.x + pj.w / 2, y: pj.y + pj.h / 2 });
  await until('a press on Project \u25be opens the switcher', (s) => s.shellMenu?.items?.[0]?.id === 'pick:demo', 3000);
  await snap('top-switcher');
  await d.send({ cmd: 'key', text: 'Escape', mods: [] });
  await until('Esc closes it', (s) => !s.shellMenu, 3000);
}
// A new inbox message's first line in the name's place, 3.5 s, once (Q9a).
await ui('name-flash', 'Build done');
await sleep(400);
ok('a new message flashes its first line in the name\'s place', (await ui('find', 'Build done'))?.ok);
await sleep(3800);
ok('and the name comes back after 3.5 s', (await ui('find', 'Build done'))?.ok !== true);
await d.send({ cmd: 'resize', w: 1024, h: 700 });
await until('at 1024 the room follows the window', (s) => s.topFit?.room === 1024, 5000);
ok('under 1180 the jump search is gone', (await ui('find', 'Jump to a panel, card or chat'))?.ok !== true);
await snap('top-1024');
await d.send({ cmd: 'resize', w: 1440, h: 900 });
await until('back at 1440', (s) => s.topFit?.room === 1440, 5000);
// (The switches above settle: the tabs' badges and the project's data arrive.)
await sleep(2500);

// Idle: nothing redraws.
await sleep(800);
const i0 = await state(); await sleep(2000); const i1 = await state();
// (The shell's views; another area's screen is that area's suite's.)
const SHELL_VIEWS = ['top-bar', 'meters', 'top-right', 'conn-badge', 'reconn-line', 'sidebar', 'project-bar', 'sign-in'];
const changed = SHELL_VIEWS.filter((k) => (i1.renders?.[k] ?? 0) !== (i0.renders?.[k] ?? 0));
ok('idle: no view of the shell redraws', changed.length === 0, changed);
// The usage history and Icon… open: nothing of theirs draws but with the ground under them. (An empty
// workbench's launcher is live, UI Mode's drift, the owner's call: each of its frames draws the window's
// uncached views again, a modal's body with them; they draw no frame of their own.)
const moved = (a, b, k) => (b.renders?.[k] ?? 0) - (a.renders?.[k] ?? 0);
await ui('usage-open');
await until('the usage history open', (s) => s.usageHistory?.open, 5000);
await sleep(1200);
const u0 = await state(); await sleep(3000); const u1 = await state();
ok('idle: the open usage history draws only with the ground', moved(u0, u1, 'usage-history') <= moved(u0, u1, 'workbench'), [moved(u0, u1, 'usage-history'), moved(u0, u1, 'workbench')]);
ok('idle: its chart, a cached leaf, draws nothing', moved(u0, u1, 'usage-chart') === 0 && moved(u0, u1, 'meters') === 0, [moved(u0, u1, 'usage-chart'), moved(u0, u1, 'meters')]);
await ui('usage-close');
await until('the usage history closed', (s) => !s.usageHistory?.open, 3000);
await ui('icon-open', 'demo');
await until('Icon… open', (s) => s.iconDlg?.step === 'now', 5000);
await sleep(800);
const c0 = await state(); await sleep(2000); const c1 = await state();
ok('idle: Icon… draws only with the ground', moved(c0, c1, 'icon-dialog') <= moved(c0, c1, 'workbench'), [moved(c0, c1, 'icon-dialog'), moved(c0, c1, 'workbench')]);
await ui('icon-close');
await sleep(300);

// ─── The sidebar ───
// The names list (the web's crundi_rail_names; none kept is the rail alone).
ok('the rail alone at first, as on the web', (await state()).railNames === false);
await ui('rail-names', 'true');
s = await until('the names list, its rows drawn', (s) => s.railNames && s.railRows?.length >= 3, 3000);
const rowAt = (a) => { const r = s.railRows.find((x) => x.alias === a); return [r.x + r.w / 2, r.y + r.h / 2]; };
// Hover a row (its remove button went: Remove is in its menu).
await mouse('move', ...rowAt('other'));
await sleep(300);
await snap('sidebar-hover');
// Drag "third" (the third row) above "demo".
await mouse('drag', ...rowAt('third'), { toX: rowAt('demo')[0], toY: rowAt('demo')[1] - 10, steps: 12 });
s = await until('dragged to the top: the new order', (s) => s.projects?.[0] === 'third', 5000);
const order = await api.http('GET', '/api/projects');
const list = (order.body?.projects || order.body || []).map((p) => p.alias);
ok('the server keeps the order', list[0] === 'third', list);
// Remove "other": asked first, then gone, with the web's toast.
await ui('remove-project', 'other');
s = await until('the confirm asks: "Remove Other?", its files stay', (s) => s.dialog && JSON.stringify(s.dialog).includes('Remove Other?') && JSON.stringify(s.dialog).includes('Its files stay where they are'), 3000);
await snap('sidebar-remove-confirm');
await ui('dialog-answer', 'true');
s = await until('removed', (s) => !s.projects?.includes('other'), 8000);
ok('its toast', s && /Removed "Other"/.test(s.toast), s?.toast);

// ─── The sign-in page ───
await ui('sign-out');
s = await until('signed out: the login step', (s) => !s.signedIn && s.signinStep === 'Login');
// (The server is asked again what it offers: a password, by now.)
s = await until('the prompt for a password server', (s) => s.signin?.prompt === 'Sign in with your password and authenticator code', 5000);
await sleep(400);
await snap('signin-login');
await ui('signin-collab', 'true');
await until('the collaborator\'s way in', (s) => s.signin?.collab);
await sleep(200);
await snap('signin-collab');
await ui('sign-in-collab', 'nobody', 'wrong-passcode');
await until('a wrong passcode says so', (s) => /do not match/.test(s.signinError || ''), 8000);
await ui('signin-collab', 'false');

// ─── A saved login: the start-up screen, never the form ───
await ui('sign-in-password', SERVER, password, totpNow(secret));
await until('signed in again', (s) => s.signedIn, 30000);
await stop();
await start();
let sawForm = false, sawBoot = false;
const end = Date.now() + 20000;
while (Date.now() < end) {
  const st = await state();
  if (st.signinStep === 'Boot') sawBoot = true;
  if (!st.signedIn && st.signinStep === 'Login') sawForm = true;
  if (st.signedIn) break;
  await sleep(20);
}
ok('a saved login never shows the sign-in form', !sawForm);
ok('it signs in by itself', (await state()).signedIn);
console.log(sawBoot ? '(saw the start-up screen)' : '(the resume was faster than the poll)');
await stop();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
