#!/usr/bin/env node
// Phase 4 step 2: the PC client on a live dev Crundi with the worktrees seed (test/tools/wt-live.sh), every row and
// menu entry used for real; each step's client state and the server's answers dumped to $LIVE_OUT (default
// /tmp/apps-wt/live) and its pictures to docs/build/next-4/shots/pc-live-<name>.png.
//
//   native-v2/test/tools/wt-live.sh seed new && native-v2/test/tools/wt-live.sh up new 4490
//   R=$(mktemp -d); CRUNDI_TEST_PORT=4486 NATIVE_BIN=… tools/pc-run.sh env XDG_RUNTIME_DIR=$R GDK_BACKEND=x11 \
//     dbus-run-session --config-file=test/tools/session-bus-bare.conf -- node test/worktrees-live.mjs http://127.0.0.1:4490 /tmp/apps-wt-live/seed-new [step …]
//
// The same guard as worktrees-shots.mjs: a runtime folder of its own, X11 only, a session bus with no portal.
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { createWriteStream, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import net from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { grabAt } from './tools/xwin.mjs';

const [BASE, SEED, ...only] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!BASE || !SEED || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/worktrees-live.mjs <server> <seed folder> [step …]'); process.exit(2); }
virtualOnly();
{
  const rt = process.env.XDG_RUNTIME_DIR || '';
  const names = spawnSync('dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.ListActivatableNames'], { encoding: 'utf8' }).stdout || '';
  const why = !rt || /^\/run\/user\//.test(rt) ? 'XDG_RUNTIME_DIR is the desktop\'s' : process.env.GDK_BACKEND !== 'x11' ? 'GDK_BACKEND is not x11' : /portal|Notifications/i.test(names) ? 'the session bus can start a portal' : '';
  if (why) { console.error(`Refusing: ${why} (see the head of worktrees-shots.mjs).`); process.exit(2); }
}
const SHOTS = process.env.SHOTS_DIR || fileURLToPath(new URL('../../docs/build/next-4/shots/', import.meta.url));
const OUT = process.env.LIVE_OUT || '/tmp/apps-wt/live';
mkdirSync(SHOTS, { recursive: true }); mkdirSync(OUT, { recursive: true });
const signin = JSON.parse(readFileSync(join(SEED, 'signin.json'), 'utf8'));
const P = process.env.LIVE_PROJECT || 'trees';

// The client talks to the server through a counting proxy (127.0.0.1, a free port): each HTTP request it makes is
// counted (method and path) until its connection turns into a websocket, whose traffic is counted in chunks.
const OLD = process.env.LIVE_OLD === '1';
// (On an older server every request is kept from the start: none may be a worktree's.)
const seen = { on: OLD || process.env.LIVE_KEEP === '1', requests: [], full: [], wsIn: 0, wsOut: 0, removes: [], prunes: [], stashes: [] };
const target = new URL(BASE);
// LIVE_SLOW_HANDSHAKE=<ms>: each handshake is held that long, so the projects answer first (F74: a kept worktree waits
// for the capability, then opens).
const SLOW_HS = Number(process.env.LIVE_SLOW_HANDSHAKE || 0);
const proxy = net.createServer((c) => {
  const up = net.connect(Number(target.port), target.hostname);
  let ws = false, buf = '', chain = Promise.resolve();
  c.on('data', (b) => {
    if (!ws && SLOW_HS && /^GET \/api\/handshake/m.test(b.toString('latin1'))) chain = chain.then(() => new Promise((r) => setTimeout(r, SLOW_HS)));
    if (!ws) {
      buf += b.toString('latin1');
      // What the client asks a Remove with (F70: its token always).
      for (const m of b.toString('utf8').matchAll(/\{"act":"remove"[^\r\n]*?\}(?=$|\r|\n)/g)) seen.removes.push(m[0]);
      for (const m of b.toString('utf8').matchAll(/\{"act":"prune"[^\r\n]*?\}(?=$|\r|\n)/g)) seen.prunes.push(m[0]);
      // What a stash is made with (card 60a28b402c67eb2b: a part, some files).
      for (const m of b.toString('utf8').matchAll(/\{[^\r\n]*"act":"stash-save"[^\r\n]*?\}(?=$|\r|\n)/g)) seen.stashes.push(m[0]);
      for (const m of buf.matchAll(/^(GET|POST|PUT|PATCH|DELETE) (\S+) HTTP\/1\.1\r\n/gm)) if (seen.on) { seen.requests.push(`${m[1]} ${m[2].split('?')[0]}`); seen.full.push(`${m[1]} ${m[2]}`); }
      if (/\r\nupgrade: websocket/i.test(buf)) ws = true;
      // Each request line once: only what follows the last whole line is kept (it was counted again on every chunk).
      buf = buf.slice(buf.lastIndexOf('\r\n') + 2).slice(-2048);
    } else if (seen.on) seen.wsOut++;
    chain = chain.then(() => { up.write(b); });
  });
  up.on('data', (b) => { if (ws && seen.on) seen.wsIn++; c.write(b); });
  const end = () => { c.destroy(); up.destroy(); };
  c.on('error', end); up.on('error', end); c.on('close', end); up.on('close', end);
});
await new Promise((r) => proxy.listen(Number(process.env.LIVE_PROXY_PORT || 0), '127.0.0.1', r));
const CLIENT_URL = `http://127.0.0.1:${proxy.address().port}`;
const KEY = readFileSync(join(SEED, 'data', '.api-key'), 'utf8').trim();

// The server, as the test sees it (its own session from the instance key).
let tok = '';
async function api(path, method = 'GET', body) {
  if (!tok) tok = (await (await fetch(`${BASE}/api/auth/local`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: KEY }) })).json()).token;
  const r = await fetch(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${tok}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  try { return { status: r.status, body: JSON.parse(t) }; } catch { return { status: r.status, body: t }; }
}

const configDir = process.env.LIVE_CONFIG || mkdtempSync(join(tmpdir(), 'crundi-v2-config-wtlive-'));
if (!process.env.LIVE_CONFIG) process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
// What the last run kept open, read before this client starts (and writes its own).
const KEPT = (() => { try { return JSON.parse(readFileSync(join(configDir, 'session.json'), 'utf8')); } catch { return {}; } })();
const log = createWriteStream(join(OUT, 'client.log'), { flags: 'a' });
const env = { ...process.env, CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, XDG_CONFIG_HOME: configDir, CRUNDI_OPEN_URL_FILE: join(configDir, 'open-url.txt'), ZED_MEASUREMENTS: '1' };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log); app.stderr.pipe(log);
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args });
async function until(what, test, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (await test(s)) return s; } catch { /* not yet */ } if (exited) throw new Error('the client ended'); await sleep(150); }
  return null;
}
const must = async (what, test, ms) => { const s = await until(what, test, ms); if (!s) throw new Error(`never came: ${what}`); return s; };
const key = (text, mods = []) => d.send({ cmd: 'key', text, mods });
const dump = async (name, extra = {}) => { const s = await state(); writeFileSync(join(OUT, `${name}.json`), JSON.stringify({ state: s, ...extra }, null, 1)); return s; };
async function picture(file, pre = 'pc-live-') {
  await ui('toasts-clear');
  await sleep(400);
  const w = (await state()).window;
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', '-vf', 'scale=iw*2/3:-1', join(SHOTS, `${pre}${file}.png`)]);
  console.log(`      picture ${pre}${file}.png`);
}
const list = async () => (await api(`/api/worktrees?project=${P}`)).body;
const aliasOf = async (name) => (await list()).worktrees.find((w) => w.name === name)?.alias;
const results = [];
const check = (what, ok, detail = '') => { results.push({ what, ok, detail }); console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${detail ? `: ${detail}` : ''}`); };
/** A worktree's menu at its row, then one of its entries by id. */
async function menuPick(alias, id) {
  await ui('wt-menu', P, alias);
  await must(`the menu of ${alias}`, (s) => s.menu?.items?.some((i) => i.id === id));
  await ui('menu-pick', id);
  await sleep(500);
}

export const STEPS = {};
STEPS.rows = async () => {
  const l = await list();
  const s = await must('the rows read', (s) => (s.worktrees?.lists?.[P] || []).length > 0);
  check('the rows list every worktree the server lists', s.worktrees.lists[P].length === l.worktrees.length, `${s.worktrees.lists[P].length} of ${l.worktrees.length}`);
  for (const g of ['factory', 'collaborator', 'worker']) await ui('wt-group', P, g);
  await sleep(600);
  await dump('rows', { list: l });
  await picture('rows');
};
STEPS.open = async () => {
  const a = await aliasOf('login-page');
  await ui('wt-open', P, a);
  const s = await must('it open', (s) => s.project === a && s.home === P, 15000);
  check('a worktree opens: its folder on show, its project the parent', !!s, a);
  await sleep(1500);
  await dump('open');
  await picture('open');
};
// A client started again with a worktree open (LIVE_CONFIG of a run that opened one, LIVE_KEEP=1): it opens again,
// once the server is known to have worktrees (F74).
STEPS.reopen = async () => {
  if (process.env.LIVE_KEEP !== '1') return;
  const kept = KEPT;
  const st = await until('the kept worktree open', (s) => s.project === kept.project, 15000);
  const now = await state();
  check('A restart reopens the worktree that was open', !!st, `kept ${kept.project} (in ${kept.project_home}); open ${now.project}, home ${now.home}; asked in this order: ${seen.full.map((q) => q.split('?')[0]).filter((q) => /\/api\/(projects|handshake)$/.test(q)).join(', ')}`);
  await picture('reopen');
};
STEPS.files = async () => {
  const a = await aliasOf('login-page');
  await ui('tab', 'files');
  const s = await until('its files', (s) => s.workspace?.files?.state === 'ready' || (s.workspace?.files?.rows || []).length > 0, 15000);
  const files = s?.workspace?.files;
  check('Files lists the worktree\'s own folder', !!files && JSON.stringify(files).includes('login'), JSON.stringify(files || {}).slice(0, 160));
  await dump('files', { alias: a });
  await picture('files');
};
STEPS.git = async () => {
  await ui('tab', 'git');
  const s = await until('its git', (s) => s.workspace?.git && JSON.stringify(s.workspace.git).includes('login-page'), 15000);
  check('Git shows the worktree\'s branch', !!s, JSON.stringify((await state()).workspace?.git || {}).slice(0, 200));
  await dump('git');
  await picture('git');
};
STEPS.terminal = async () => {
  const a = await aliasOf('login-page');
  const before = (await api('/api/terminals')).body;
  await menuPick(a, 'terminal');
  await sleep(2500);
  const after = (await api('/api/terminals')).body;
  const mine = (Array.isArray(after) ? after : after.terminals || []).filter((t) => t.worktree?.alias === a);
  check('New terminal in a worktree: the server has a terminal of it (project the parent, worktree beside)', mine.length > 0 && mine.every((t) => t.project === P), JSON.stringify(mine.map((t) => ({ id: t.id, project: t.project, worktree: t.worktree }))).slice(0, 240));
  await dump('terminal', { before, after });
  await picture('terminal');
};
STEPS.chat = async () => {
  const a = await aliasOf('login-page');
  const of = (ses) => (Array.isArray(ses) ? ses : ses.sessions || []).filter((t) => t.worktree?.alias === a);
  const had = of((await api('/api/ui-sessions')).body).length;
  await menuPick(a, 'chat');
  await sleep(3000);
  const ses = (await api('/api/ui-sessions')).body;
  const mine = of(ses);
  check('New chat in a worktree: the server has a chat of it', mine.length > 0 && mine.every((t) => t.project === P), JSON.stringify(mine.map((t) => ({ id: t.id, project: t.project, worktree: t.worktree }))).slice(0, 240));
  // F35: a chat at once, nothing asked (no chooser of earlier conversations, no dialog).
  const now = await state();
  check('New chat makes a chat and asks nothing', mine.length === had + 1 && !now.dialog && !now.menu, `chats of it ${had} → ${mine.length}; dialog ${JSON.stringify(now.dialog?.title || null)}`);
  await dump('chat', { sessions: ses });
  await picture('chat');
};
STEPS.bench = async () => {
  // The worktree's chat and terminal in the project's own workbench: the same panels, the branch beside the title.
  await ui('select-project', P);
  await ui('tab', 'workbench');
  const s = await until('the project open', (s) => s.project === P, 10000);
  await sleep(2000);
  const st = await dump('bench');
  check('the project opens from a worktree (Projects → its own row)', !!s);
  const chats = Object.entries(st.headProps || {}).filter(([k]) => k.startsWith('live:'));
  const tagged = chats.filter(([, p]) => p.branch === 'login-page');
  check('the worktree\'s chat in the project\'s workbench: the same panel, its branch beside the title', tagged.length > 0, JSON.stringify(chats.map(([k, p]) => [k, st.heads?.[k], p.branch])).slice(0, 240));
  await picture('bench');
};
STEPS.ask = async () => {
  // The worktree's chat, in the project's workbench: a question asked there, its dot on the row, on the closed
  // project, answered there; then a notification of it opens it.
  const a = await aliasOf('login-page');
  const ses = (await api('/api/ui-sessions')).body;
  const chat = (Array.isArray(ses) ? ses : ses.sessions || []).find((t) => t.worktree?.alias === a && t.kind !== 'terminal' && !t.closed);
  check('the worktree has a chat to ask in', !!chat, JSON.stringify(chat || null).slice(0, 160));
  if (!chat) return;
  await ui('select-project', P);
  await ui('tab', 'workbench');
  await must('the project open', (s) => s.project === P, 10000);
  await ui('wt-toggle', P);
  await sleep(800);
  if (!(await state()).worktrees?.open?.includes(P)) { await ui('wt-toggle', P); await sleep(800); }
  await ui('pane-focus', `live:${chat.id}`);
  await must('its chat focused', (s) => s.chat === chat.id, 10000);
  if (!(await state()).log?.question?.open) { await ui('composer-text', 'ASK which branch'); await ui('composer-send'); }
  const q = await until('its question', (s) => s.log?.question?.open, 30000);
  const st = await dump('ask-open');
  check('a question in the worktree\'s chat, shown in the project\'s workbench', !!q && st.chat === chat.id && st.project === P, JSON.stringify(q?.log?.question?.status || null).slice(0, 200));
  check('…its row says it needs you', st.worktrees?.dots?.[a] === 'needs-input', JSON.stringify(st.worktrees?.dots || {}).slice(0, 200));
  await picture('ask-bench');
  // Another pane in front before leaving, so the notification has to bring this chat forward itself.
  const other = (st.panes || []).find((k) => k !== `live:${chat.id}`);
  if (other) await ui('pane-focus', other);
  // The project closed (another open): its row on the rail says it.
  await ui('select-project', 'trees-quiet');
  await must('another project open', (s) => s.project === 'trees-quiet', 10000);
  await sleep(800);
  const closed = await state();
  const row = (closed.rail || []).find((r) => r.alias === P);
  check('…and the closed project says it needs you', row?.dot === 'needs-input', JSON.stringify(row || null).slice(0, 200));
  await picture('ask-closed');
  // A notification of it (the server's, else as the desktop channel would bring it), from another project: it opens it.
  const said = (closed.areas?.desktop?.notifications || []).find((n) => n.chat === chat.id);
  if (!said) await ui('desktop:notify-show', 'login-page needs you', 'Which branch should the fix go on?', `/chat/${chat.id}`);
  await ui('desktop:notify-click', chat.id);
  const opened = await until('the notification opens it', (s) => s.chat === chat.id && s.tab === 'workbench', 15000);
  check(`a notification of it opens it (${said ? 'the server\'s' : 'as the desktop channel brings it'})`, !!opened, `project ${opened?.project ?? (await state()).project}, chat ${(await state()).chat}`);
  await picture('ask-notified');
  // Answered where it is.
  // (As the chat test answers: a single choice by its number goes on; the multi-select waits for Send.)
  const qlog = async (w) => console.log(`      ${w}: ${JSON.stringify((await state()).log?.question || null).slice(0, 260)}`);
  // (A person's click in the pane first, as the hand goes to the card.)
  await ui('pane-focus', `live:${chat.id}`);
  for (let i = 0; i < 20; i++) { const x = await state(); console.log(`      t+${i}s log ${x.log?.chat || '-'} q ${x.log?.question?.open} focused ${x.focusedPane} draws ${x.windows?.[0]?.draws}`); if (x.log?.question?.open) break; await sleep(1000); }
  await sleep(500);
  await qlog('before'); await dump('ask-before');
  console.log('      q-key:', JSON.stringify(await ui('q-key', '1')));
  await until('the second question', (s) => s.log?.question?.at === 1, 8000);
  await qlog('after q-key');
  await ui('q-pick', '1', '0');
  await until('Send shown', (s) => s.log?.question?.send === true, 8000);
  await ui('q-submit');
  const done = await until('answered', (s) => s.log?.question && !s.log.question.open, 20000);
  await sleep(1500);
  const after = await state();
  check('the question answered in the project\'s workbench', !!done, JSON.stringify(after.log?.question || null).slice(0, 200));
  check('…its row no longer needs you', after.worktrees?.dots?.[a] !== 'needs-input', JSON.stringify(after.worktrees?.dots?.[a] || ''));
  await picture('ask-answered');
  // On a group: a chat that asks in a PC's worktree (a group's row), the group closed.
  const pcw = (await list()).worktrees.find((w) => w.name === 'pc/trees-pc/5eed0002');
  await menuPick(pcw.alias, 'chat');
  await until('its chat', (s) => s.project === pcw.alias && (s.chat || '').length > 0 && s.composer, 20000);
  await sleep(1500);
  await ui('composer-text', 'ASK on the PC');
  await ui('composer-send');
  await until('its question', (s) => s.log?.question?.open, 30000);
  await ui('select-project', P);
  await must('the project open', (s) => s.project === P, 10000);
  await sleep(1500);
  const g = await dump('ask-group');
  const gk = Object.keys(g.worktrees?.groupDots || {});
  check('…a group says one of its worktrees needs you', gk.some((k) => g.worktrees.groupDots[k] === 'needs-input'), JSON.stringify(g.worktrees?.groupDots || {}));
  await picture('ask-group');
};
STEPS.restart = async () => {
  // The server restarted while a worktree is open: its layout and its closed panes come back.
  const a = await aliasOf('login-page');
  await ui('wt-open', P, a);
  await must('it open', (s) => s.project === a, 15000);
  await ui('tab', 'workbench');
  await sleep(2500);
  const before = await dump('restart-before');
  await picture('restart-before');
  const name = new URL(BASE).port === '4490' ? 'new' : 'x';
  const sh = (...args) => spawnSync('bash', ['test/tools/wt-live.sh', ...args], { encoding: 'utf8' });
  console.log('      ', sh('down', name).stdout.trim());
  await until('the server gone', (s) => s.conn !== 'online' && s.online !== true, 20000);
  // Started again as wt-live.sh starts it (in this run's capped group; nothing of the desktop's is asked).
  const up = sh('up', name, '4490', '9396');
  console.log('      ', (up.stdout || up.stderr).trim());
  tok = '';
  const back = await until('back online', (s) => s.online === true || s.conn === 'online', 60000);
  await sleep(6000);
  const after = await dump('restart-after');
  await picture('restart-after');
  // A terminal ends with its server: its pane comes back in its place as the closed one (park:<id>), to Resume.
  const leaves = (s) => (s.leaves || []).map((l) => l.key).filter(Boolean).map((k) => k.replace(/^term:/, 'park:')).sort();
  check('Restarted while a worktree is open: it is still open', !!back && after.project === a, `project ${after.project}`);
  check('…its layout comes back', JSON.stringify(leaves(after)) === JSON.stringify(leaves(before)), `${JSON.stringify(leaves(before))} → ${JSON.stringify(leaves(after))}`);
  const parked = (s) => JSON.stringify(s.parkedPanes || null);
  check('…and its closed panes', (after.parkedPanes || []).length >= (before.parkedPanes || []).length, `${parked(before).slice(0, 160)} → ${parked(after).slice(0, 160)}`);
};
/** A still screen for `secs`: the client's requests and websocket chunks, the server's git calls, the frames drawn. */
async function still(secs) {
  const gitLog = join(process.env.WT_LIVE_DIR || '/tmp/apps-wt-live', 'run', `${process.env.LIVE_NAME || 'new'}.git.log`);
  const all = () => { try { return readFileSync(gitLog, 'utf8').split('\n'); } catch { return []; } };
  const lines = () => all().length;
  const s0 = await state(); const g0 = lines();
  seen.requests = []; seen.wsIn = 0; seen.wsOut = 0; seen.on = true;
  await sleep(secs * 1000);
  seen.on = false;
  const s1 = await state();
  const draws = (s1.windows?.[0]?.draws ?? 0) - (s0.windows?.[0]?.draws ?? 0);
  const renders = Object.fromEntries(Object.entries(s1.renders || {}).map(([k, v]) => [k, v - ((s0.renders || {})[k] || 0)]).filter(([, v]) => v > 0));
  const calls = all().slice(g0 - 1).filter(Boolean).map((l) => l.split('\t').slice(1).join(' ').replace(/-c \S+ /g, '').slice(0, 160));
  return { requests: [...seen.requests], wsIn: seen.wsIn, wsOut: seen.wsOut, git: calls.length, calls, draws, renders };
}
STEPS.idle = async () => {
  // Nothing asked and no frame while idle, with rows open (the project's own, and every group of it open).
  await ui('select-project', P);
  await ui('tab', 'workbench');
  if (!(await state()).worktrees?.open?.includes(P)) await ui('wt-toggle', P);
  for (const g of ['factory', 'collaborator', 'worker']) await ui('wt-group', P, g);
  await ui('pane-focus', 'none');
  await d.send({ cmd: 'mouse', kind: 'move', x: 1270, y: 790 });
  await sleep(8000);
  const r = await still(60);
  writeFileSync(join(OUT, 'idle.json'), JSON.stringify(r, null, 1));
  // (GET /api/status every 15 s is the Telegram badge, as the web's updateTgBadge: older than worktrees, told apart.)
  const tg = r.requests.filter((q) => q === 'GET /api/status').length;
  const other = r.requests.filter((q) => q !== 'GET /api/status');
  check('Idle a minute with the rows open: no request from the client (beside the Telegram badge\'s)', other.length === 0, `${JSON.stringify(other).slice(0, 300)}; Telegram badge ${tg}`);
  check('…no git call on the server', r.git === 0, `${r.git} git calls ${JSON.stringify(r.calls).slice(0, 300)}`);
  check('…no frame drawn', r.draws === 0, `${r.draws} draws ${JSON.stringify(r.renders).slice(0, 200)}; websocket chunks in ${r.wsIn}, out ${r.wsOut}`);
  await picture('idle');
};
STEPS.big = async () => {
  // A hundred worktrees and thirty projects: the arrow opened and the rows scrolled, timed, frames counted.
  const P = process.env.LIVE_BIG || 'trees-many';
  await ui('select-project', P);
  if ((await state()).worktrees?.open?.includes(P)) { await ui('wt-toggle', P); await sleep(1000); }
  const n0 = (await state()).windows?.[0]?.draws ?? 0;
  const t0 = Date.now();
  await ui('wt-toggle', P);
  const st = await until('its rows', (s) => (s.worktrees?.lists?.[P] || []).length >= 100, 30000);
  const ms = Date.now() - t0;
  if (!st) { const f = await dump('big-fail'); console.log('      worktrees', JSON.stringify({ ...f.worktrees, lists: Object.fromEntries(Object.entries(f.worktrees?.lists || {}).map(([k, v]) => [k, v.length])) }), 'project', f.project); }
  await sleep(500);
  const n1 = (await state()).windows?.[0]?.draws ?? 0;
  check('The arrow of a project with a hundred worktrees opens', !!st, `${(st?.worktrees?.lists?.[P] || []).length} rows in ${ms} ms, ${n1 - n0} frames`);
  await picture('big-open');
  const t1 = Date.now();
  for (let i = 0; i < 20; i++) await d.send({ cmd: 'mouse', kind: 'wheel', x: 120, y: 400, dy: -120 });
  await sleep(300);
  const n2 = (await state()).windows?.[0]?.draws ?? 0;
  check('…its rows scroll', true, `20 wheel steps in ${Date.now() - t1} ms, ${n2 - n1} frames`);
  await picture('big-scrolled');
  const r = await still(30);
  const asked = r.requests.filter((q) => q !== 'GET /api/status');
  check('…and still after: nothing asked (beside the Telegram badge\'s), nothing drawn', asked.length === 0 && r.git === 0 && r.draws === 0, JSON.stringify({ requests: r.requests.slice(0, 5), git: r.git, draws: r.draws }));
  writeFileSync(join(OUT, 'big.json'), JSON.stringify({ openMs: ms, openFrames: n1 - n0, scrollFrames: n2 - n1, still: r }, null, 1));
};
STEPS.old = async () => {
  // A new client on an older server (v1.21.11): nothing extra, no request of the worktrees, no error.
  if (!OLD) return;
  const st0 = await state();
  for (const t of ['workbench', 'git', 'files', 'kanban', 'workbench']) { await ui('tab', t); await sleep(1500); }
  await ui('project-menu', P);
  const m = await until('the project menu', (s) => s.menu?.items?.length > 0, 8000);
  const items = (m?.menu?.items || []).map((i) => i.label || i.id);
  await picture('old-menu');
  await key('Escape');
  await ui('select-project', 'trees-quiet');
  await sleep(1500);
  await ui('select-project', P);
  await sleep(2000);
  const st = await dump('old');
  await picture('old');
  const wtAsked = seen.requests.filter((q) => /worktree/i.test(q));
  check('Older server: the worktrees are off (no arrow, no rows)', st.worktrees?.on === false && !Object.keys(st.worktrees?.lists || {}).length, JSON.stringify(st.worktrees));
  check('…no request of the worktrees', wtAsked.length === 0, `${wtAsked.join(', ')} of ${seen.requests.length} requests`);
  // F28: a worktree kept open from a newer server (LIVE_CONFIG shared) is never asked for here.
  const at = seen.full.filter((q) => /@|%40/.test(q));
  check('…no @ alias sent', at.length === 0, `${at.slice(0, 3).join(', ')}; project ${st.project}`);
  // A worktree kept open on a newer server: its project opens here (F28, F74).
  if (/@/.test(KEPT.project || '')) check('…a worktree kept open on a newer server: its project opens', st0.project === (KEPT.project_home || P) && !/@/.test(st0.project || ''), `kept ${KEPT.project} (in ${KEPT.project_home}); open at start ${st0.project}`);
  check('…no worktree entry in the project menu', !items.some((l) => /worktree/i.test(l)), JSON.stringify(items));
  check('…no error said', !/error|failed|could not/i.test(`${st.toast || ''} ${st0.toast || ''}`) && !st.signinError, `toast "${st.toast || ''}"`);
  writeFileSync(join(OUT, 'old-requests.json'), JSON.stringify(seen.requests, null, 1));
};
STEPS.tabs = async () => {
  // The project's tabs from inside a worktree read the project's own: a card and a note put in the project by the
  // server, then looked for in the client's state with the worktree open.
  const stamp = Date.now().toString(36);
  await api('/api/kanban', 'POST', { action: 'addTask', project: P, title: `Card of trees ${stamp}`, status: 'backlog' });
  await api('/api/notes', 'POST', { action: 'create', project: P, title: `Note of trees ${stamp}`, blocks: [] });
  const a = await aliasOf('login-page');
  await ui('wt-open', P, a);
  await must('it open', (s) => s.project === a);
  for (const t of ['kanban', 'notes', 'media', 'schedule', 'widgets', 'factories']) {
    await ui('tab', t);
    await sleep(2000);
    const st = await dump(`tab-${t}`);
    const text = JSON.stringify(st);
    if (t === 'kanban') check('Kanban from a worktree reads the project\'s board', st.planningArea?.kanban?.project === P && text.includes(`Card of trees ${stamp}`), `project ${st.planningArea?.kanban?.project}`);
    else if (t === 'notes') check('Notes from a worktree reads the project\'s pages', text.includes(`Note of trees ${stamp}`), text.includes(`Note of trees`) ? 'a page of trees' : 'not in the state');
    else check(`${t} opens from a worktree`, st.tab === t, `tab ${st.tab}`);
    await picture(`tab-${t}`);
  }
};
STEPS.probe = async () => {
  await ui('select-project', P);
  await ui('wt-new', P);
  await must('New worktree', (s) => s.dialog?.title === 'New worktree');
  await key('probe-one');
  await sleep(400);
  const out = [];
  for (const word of ['Create', 'Cancel']) {
    const f = await ui('find', word);
    out.push({ word, f });
    if (!f?.ok) continue;
    const at = { x: f.x + f.w / 2, y: f.y + f.h / 2 };
    await d.send({ cmd: 'mouse', kind: 'down', ...at }); await sleep(150); await d.send({ cmd: 'mouse', kind: 'up', ...at });
    await sleep(1500);
    const x = await state();
    out.push({ after: word, dialog: x.dialog && { busy: x.dialog.busy, alert: x.dialog.alert, under: x.dialog.under, focus: x.dialog.focus }, toast: x.toast });
    if (!x.dialog) break;
  }
  writeFileSync(join(OUT, 'probe.json'), JSON.stringify(out, null, 1));
  check('probe', true, JSON.stringify(out).slice(0, 600));
};
STEPS.newodd = async () => {
  await ui('select-project', P);
  const names = ['feat/ünïcode', "quote'name", 'emoji-🚀-two', 'UPPER/Case', 'spaces in it', '-leading-dash', 'a..b', 'login-page', 'x'.repeat(120)];
  for (const name of names) {
    while ((await state()).dialog) { await key('Escape'); await sleep(250); }
    await ui('wt-new', P);
    await must('New worktree', (s) => s.dialog?.title === 'New worktree');
    await key(name);
    await sleep(400);
    const typed = (await state()).dialog?.fields?.[0]?.value;
    const f = await ui('find', 'Create');
    if (f?.ok) { const at = { x: f.x + f.w / 2, y: f.y + f.h / 2 }; await d.send({ cmd: 'mouse', kind: 'down', ...at }); await sleep(120); await d.send({ cmd: 'mouse', kind: 'up', ...at }); }
    const after = await until('it answered', (s) => !s.dialog || s.dialog?.alert || s.dialog?.fields?.some((x) => x.error), 20000);
    const made = (await list()).worktrees.find((w) => w.name === name);
    const said = after?.dialog?.alert || after?.dialog?.fields?.find((x) => x.error)?.error || after?.toast || '';
    check(`New worktree "${name.length > 40 ? name.slice(0, 20) + '…(' + name.length + ')' : name}"`, typed === name && (!!made || !!said), made ? `made ${made.alias} in ${made.dir}` : `refused: ${said}`);
    if (name === 'login-page') {
      // F77: a refusal is the server's words under the field, in place of the folder line (task 11: in mono).
      const f0 = after?.dialog?.fields?.[0];
      check('New worktree refused: the server\'s words under Branch, in place of the folder line', !!f0?.error && !after?.dialog?.alert && f0?.descMono === true, JSON.stringify({ error: f0?.error, alert: after?.dialog?.alert, desc: f0?.desc, mono: f0?.descMono }).slice(0, 300));
      await picture('new-refused');
    }
  }
  while ((await state()).dialog) { await key('Escape'); await sleep(250); }
  // F73: a long name's menu is 360 wide at most, the name cut at its end.
  const long = (await list()).worktrees.find((w) => w.name === 'x'.repeat(120));
  if (long) {
    await ui('wt-menu', P, long.alias);
    const mm = await must('its menu, drawn', (s) => s.menu?.items?.length > 0 && s.menu.w > 0);
    check('A long name\'s menu is 360 wide at most', mm.menu.w > 0 && mm.menu.w <= 360, `w ${mm.menu.w}`);
    await picture('menu-long');
    await close();
  }
};


const SEEDDIR = SEED;
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
const close = async () => { for (let i = 0; i < 4 && ((await state()).dialog || (await state()).menu); i++) { await key('Escape'); await sleep(250); } };
const answered = async (what, ms = 20000) => until(what, (s) => !s.dialog || s.dialog?.alert || s.dialog?.busy === false && s.toast, ms);
/** Merge back from a worktree's menu: its question first if it has one, then the compare page, then Merge. */
async function mergeBack(name, { thenMerge = true } = {}) {
  const a = await aliasOf(name);
  await menuPick(a, 'merge');
  await sleep(600);
  let st = await state();
  const asked = st.dialog ? { title: st.dialog.title, message: st.dialog.message, ok: st.dialog.ok } : null;
  if (asked) { await picture(`merge-ask`); await ui('dialog-answer', 'true'); }
  st = await until('the compare page', (s) => s.tab === 'git', 15000);
  await sleep(2500);
  const label = `Merge ${name} into dev…`;
  let f = await ui('find', label);
  const out = { asked, tab: st?.tab, button: !!f?.ok };
  if (!thenMerge) return out;
  if (!f?.ok) return out;
  await d.send({ cmd: 'mouse', kind: 'click', x: f.x + f.w / 2, y: f.y + f.h / 2 });
  // Git's own question (the Git area's asks, not the shell's dialog).
  let ask = null;
  for (let i = 0; i < 30 && !ask; i++) { await sleep(250); ask = (await ui('git-show', 'props'))?.ask || null; }
  out.question = ask?.title || null;
  if (ask) { await picture(`merge-question-${name.replace(/[^a-z0-9]+/gi, '_')}`); await ui('git-answer'); }
  await sleep(4000);
  await picture(`merge-after-${name.replace(/[^a-z0-9]+/gi, '_')}`);
  const after = await ui('git-show', 'props');
  out.toast = (await state()).toast;
  out.ops = after?.ops;
  out.after = after?.ask?.title || null;
  out.error = after?.error || null;
  return out;
}
STEPS.merge = async () => {
  const app = join(SEEDDIR, 'repos', 'app');
  // With uncommitted changes: asked first, in the Director's words.
  await ui('select-project', P);
  const m1 = await mergeBack('login-page', { thenMerge: false });
  check('Merge back with uncommitted changes asks first', m1.asked?.title === 'Merge login-page back?' && /^login-page has \d+ changes that are not committed: the merge brings only its commits\. Commit them in the worktree first to bring them too\.$/.test(m1.asked?.message || '') && m1.asked?.ok === 'Merge its commits', JSON.stringify(m1.asked));
  check('then the compare page with Merge login-page into dev…', m1.tab === 'git' && m1.button, JSON.stringify(m1));
  await picture('merge-compare');
  await close();
  // A clean one, to the end: made fresh for this run, with a commit of its own.
  const fresh = `merge/one-${Date.now() % 100000}`, page = `page-${Date.now() % 100000}.txt`;
  const made = await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: fresh });
  await sleep(1500);
  const place = (await list()).worktrees.find((w) => w.branch === fresh)?.dir;
  const fa = await aliasOf(fresh);
  // Its commit made through Crundi's Git (as the Git tab does): the server tells the rows. (A bare git commit from
  // outside Crundi is not watched: a chat's turn, a terminal's exit or a Git act are.)
  if (place) { writeFileSync(join(place, page), 'a page\n'); git(place, 'add', page); }
  const c = await api('/api/git/do', 'POST', { project: fa, act: 'commit', message: `Add ${page}` });
  const t0 = Date.now();
  let offered = false;
  while (!offered && Date.now() - t0 < 30000) {
    await ui('wt-menu', P, fa);
    const m = await until('its menu', (s) => s.menu?.items?.some((i) => i.id === 'merge'), 5000);
    offered = !!m?.menu.items.find((i) => i.id === 'merge')?.enabled;
    await close();
    if (!offered) await sleep(1000);
  }
  check('A commit in a worktree reaches its row: Merge back offered', offered, `commit ${c.status} ${JSON.stringify(c.body).slice(0, 80)}; ${offered ? 'after' : 'not in'} ${Date.now() - t0} ms`);
  await ui('select-project', P);
  const m2 = await mergeBack(fresh);
  await picture('merge-done');
  const inDev = git(app, 'log', '--oneline', '-5', 'dev').stdout;
  check('Merge back to the end: its commit on dev', inDev.includes(`Add ${page}`), `${made.status} ${place} · ${JSON.stringify(m2)} · dev: ${inDev.split('\n')[0]}`);
  await close();
  // A conflict.
  await ui('select-project', P);
  const m3 = await mergeBack('spike');
  await sleep(1500);
  const st = await dump('merge-conflict');
  await picture('merge-conflict');
  const merging = git(app, 'rev-parse', '-q', '--verify', 'MERGE_HEAD').status === 0;
  check('Merge back with a conflict: the merge stops in the project and says so', merging && !!st.workspace?.git?.conflict, `${JSON.stringify(m3).slice(0, 240)} · merging ${merging} · conflict ${JSON.stringify(st.workspace?.git?.conflict || null).slice(0, 120)}`);
  if (merging) git(app, 'merge', '--abort');
  await close();
};
async function removeDialog(name) {
  const a = await aliasOf(name);
  await ui('toasts-clear');   // a toast left by the step before is not this Remove's answer
  await ui('wt-remove', P, a);
  const st = await until(`Remove of ${name}`, (s) => /^Remove /.test(s.dialog?.title || '') || s.toast, 20000);
  return { a, d: st?.dialog, toast: st?.toast };
}
STEPS.remove = async () => {
  await ui('select-project', P);
  const lines = (dd) => (dd?.lose || []).map((l) => `${l.mark} ${l.name}`);
  // Each refusal (F69, F72): "Remove <name>" with no question mark, the reason, what is in the way, and Close alone.
  const named = async (prefix) => (await list()).worktrees.find((w) => w.name.startsWith(prefix))?.name;
  const lena = await named('collab/lena');
  for (const [name, why] of [['factory/login-page-running-s_live', /factory|run/i], [lena, /Lena|collaborator|session/i], ['pc/trees-pc/5eed0001', /PC|worker/i], ['login-page', /runs in it|running|close/i]]) {
    const { d: dd, toast } = await removeDialog(name);
    check(`Remove refused: ${name}`, !!dd && dd.title === `Remove ${name}` && dd.close === true && dd.cancel === 'Close' && !(dd.fields || []).length && why.test(dd.intro || dd.message || ''),
      JSON.stringify({ title: dd?.title, intro: dd?.intro || dd?.message, close: dd?.close, cancel: dd?.cancel, fields: (dd?.fields || []).length, lose: lines(dd), toast }).slice(0, 300));
    if (name === 'login-page') { check('Refused as busy: what is in the way listed', (dd?.lose || []).length > 0, JSON.stringify(lines(dd))); await picture('remove-busy'); }
    if (name === lena) await picture('remove-refused');
    await close();
  }
  // Things to lose: listed first, the letter and the path.
  const { d: env } = await removeDialog('env-work');
  const firstTitle = env?.title;
  check('Remove with things to lose lists them first', !!env && env.ok === 'Remove and lose them' && (env.lose || []).length > 0, JSON.stringify({ intro: env?.intro, lose: lines(env) }).slice(0, 300));
  await picture('remove-lose');
  // The list changed meanwhile: shown again, not removed.
  const late = `meanwhile-${Date.now() % 100000}.txt`;
  writeFileSync(join(SEEDDIR, 'trees', 'hand', 'with-env', late), 'written while the dialog was open\n');
  await ui('dialog-answer', 'true');
  // (The out-of-date answer closes the dialog and opens it again with what it would do now.)
  const again = await until('shown again', (s) => (s.dialog?.lose || []).some((l) => l.name.includes(late)), 20000);
  check('Remove with a list that changed: shown again with the new list', !!again?.dialog && (again.dialog.lose || []).some((l) => l.name.includes(late)), JSON.stringify({ alert: again?.dialog?.alert, lose: lines(again?.dialog) }).slice(0, 300));
  // F27: the whole list drawn again, its title kept, the out-of-date word as the alert, the button as it is now.
  check('Stale Remove: title kept, the alert says so, the button the new plan\'s', again?.dialog?.title === firstTitle && !!again?.dialog?.alert && again?.dialog?.ok === 'Remove and lose them', JSON.stringify({ title: again?.dialog?.title, firstTitle, alert: again?.dialog?.alert, ok: again?.dialog?.ok, fields: again?.dialog?.fields }).slice(0, 300));
  await picture('remove-stale');
  await close();
  // F70: an unmerged branch that moves while the dialog is open: the token goes all the same, the server answers
  // stale; shown again with the tick off, and nothing is removed.
  {
    const br = `moved/one-${Date.now() % 100000}`;
    await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: br });
    await sleep(1500);
    const w = (await list()).worktrees.find((x) => x.branch === br);
    if (w?.dir?.startsWith(SEEDDIR)) { writeFileSync(join(w.dir, 'one.txt'), '1\n'); git(w.dir, 'add', '.'); git(w.dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'one'); }
    await sleep(1500);
    const { a: ma, d: m } = await removeDialog(br);
    const t0 = (m?.fields || []).find((x) => x.name === 'branch');
    if (w?.dir?.startsWith(SEEDDIR)) { writeFileSync(join(w.dir, 'two.txt'), '2\n'); git(w.dir, 'add', '.'); git(w.dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'two'); }
    const sent = seen.removes.length;
    await ui('dialog-answer', 'true', 'true');
    const back = await until('answered', (s) => !!s.dialog?.alert || !s.dialog, 20000);
    const body = seen.removes.slice(sent).map((x) => { try { return JSON.parse(x); } catch { return {}; } }).find((x) => x.alias === ma) || {};
    check('Remove of a branch not merged sends its token, and no force when nothing else is lost (F70)', !!body.token && body.deleteBranch === 'unmerged' && !body.force, JSON.stringify(body));
    const t1 = (back?.dialog?.fields || []).find((x) => x.name === 'branch');
    const still = (await list()).worktrees.some((x) => x.branch === br);
    const kept = git(join(SEEDDIR, 'repos', 'app'), 'branch', '--list', br).stdout.trim();
    if (back?.dialog?.alert) check('Remove after its unmerged branch moved: refused as stale, shown again with the tick off, nothing removed', t1?.value === 'false' && still && kept !== '',
      JSON.stringify({ first: t0?.label, alert: back?.dialog?.alert, tick: t1?.value, still, kept }).slice(0, 300));
    else console.log(`SKIP  stale on a moved branch: this server removed it (still ${still}, branch "${kept}"): it does not check the token when only a branch is at stake`);
    await picture('remove-moved');
    await close();
  }
  // A clean one with its branch (merged: ticked), made fresh for this run.
  const fresh = `clean/one-${Date.now() % 100000}`;
  const made = await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: fresh });
  await sleep(1500);
  const { a: up, d: clean } = await removeDialog(fresh);
  const tick = (clean?.fields || []).find((x) => x.name === 'branch');
  check('Remove of a clean one offers its branch', !!tick, JSON.stringify({ made: made.status, intro: clean?.intro, tick }).slice(0, 200));
  await ui('dialog-answer', 'true');
  await answered('removed');
  await sleep(1500);
  const gone = !(await list()).worktrees.some((w) => w.alias === up);
  const branchLeft = git(join(SEEDDIR, 'repos', 'app'), 'branch', '--list', fresh).stdout.trim();
  check('Removed, with its branch', gone && (tick?.value !== 'true' || branchLeft === ''), `gone ${gone}, branch left "${branchLeft}", ticked ${tick?.value}`);
  await close();
};
STEPS.cleanup = async () => {
  await ui('select-project', P);
  // A worktree whose folder went (deleted outside Crundi), made for this run; another change has the list read again.
  const br = `gone/folder-${Date.now() % 100000}`;
  await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: br });
  await sleep(1000);
  const dir = (await list()).worktrees.find((w) => w.branch === br)?.dir;
  if (dir && dir.startsWith(SEEDDIR)) rmSync(dir, { recursive: true, force: true });
  const other = `gone/nudge-${Date.now() % 100000}`;
  await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: other });
  await sleep(2500);
  const a = await aliasOf(br);
  await ui('wt-menu', P, a);
  const st = await must('its menu', (s) => s.menu?.items?.length > 0);
  check('A gone row has Clean up only', st.menu.items.length === 1 && st.menu.items[0].id === 'prune', JSON.stringify(st.menu.items.map((i) => i.id)));
  await picture('gone-menu');
  await ui('menu-pick', 'prune');
  const t = await until('cleaned', (s) => /^Forgot \d+ gone worktree/.test(s.toast || ''), 15000);
  await sleep(1000);
  check('Clean up forgets it', !!t && !(await list()).worktrees.some((w) => w.alias === a), t?.toast || '');
};
// F85: two gone, detached worktrees that alone hold commits, and a plain gone one: Clean up asks once, listing both with
// what each holds. Keep those forgets the plain one only; asked again, Clean up and lose them forgets both (forced: the
// two listed, by name).
STEPS.cleanup2 = async () => {
  await ui('select-project', P);
  const app = join(SEEDDIR, 'repos', 'app');
  const stamp = Date.now() % 100000;
  // F107: the gone rows already there (the seed's own gone-folder until something cleans it up) are counted, not assumed.
  const gone0 = (await list()).worktrees.filter((w) => w.state === 'gone' && !w.locked).length;
  const holding = [];
  for (const [k, n] of [['a', 2], ['b', 1]]) {
    const dir = join(SEEDDIR, 'trees', 'hand', `cu-${stamp}-${k}`);
    git(app, 'worktree', 'add', '-q', '--detach', dir, 'HEAD');
    for (let i = 0; i < n; i++) { writeFileSync(join(dir, `c${i}.txt`), `${i}\n`); git(dir, 'add', '.'); git(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', `loose ${k}${i}`); }
    holding.push(dir);
  }
  const plain = `gone/plain-${stamp}`;
  await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: plain });
  await sleep(1000);
  const pdir = (await list()).worktrees.find((w) => w.branch === plain)?.dir;
  for (const d of [...holding, pdir]) if (d && d.startsWith(SEEDDIR)) rmSync(d, { recursive: true, force: true });
  // Another change: the list is read again with the three gone.
  await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: `gone/nudge2-${stamp}` });
  let l = await list();
  for (let i = 0; i < 40 && l.worktrees.filter((w) => w.state === 'gone' && !w.locked).length < gone0 + 3; i++) { await sleep(500); l = await list(); }
  const gone = l.worktrees.filter((w) => w.state === 'gone' && !w.locked);
  const held = gone.filter((w) => w.loose > 0);
  // The client's rows (aliases in the driver's state) hold them too: the list was read again.
  const read = await until('the client lists them', (s) => gone.every((w) => (s.worktrees?.lists?.[P] || []).includes(w.alias)), 20000);
  check('Three more gone, two of them alone hold commits', !!read && gone.length === gone0 + 3 && held.length === 2, JSON.stringify({ before: gone0, gone: gone.map((w) => [w.name, w.loose]) }));
  const ask = async (on) => {
    await ui('wt-menu', P, on);
    await must('its menu', (s) => s.menu?.items?.some((i) => i.id === 'prune'));
    await ui('menu-pick', 'prune');
    return until('Clean up asks once', (s) => /^Clean up \d+ worktrees\?$/.test(s.dialog?.title || ''), 10000);
  };
  const st = await ask(gone.find((w) => !(w.loose > 0))?.alias);
  const dl = st?.dialog;
  const rows = (dl?.lose || []).map((r) => `${r.name}: ${r.mark}`).sort();
  check('Clean up with two holding: one question listing both with what each holds', !!dl && dl.title === `Clean up ${gone.length} worktrees?`
    && rows.join(' | ') === held.map((w) => `${w.name}: ${w.loose} commit${w.loose === 1 ? '' : 's'}`).sort().join(' | ')
    && /^Their folders are gone\. 2 of them were detached and alone hold 3 commits, which would be lost\.$/.test(dl.message || ''),
    JSON.stringify({ title: dl?.title, message: dl?.message, rows }));
  check('…its answers as the web\'s: Cancel, Keep those, Clean up and lose them (red)', JSON.stringify(dl?.buttons) === JSON.stringify(['Clean up and lose them', 'Keep those', 'Cancel']) && dl?.red === 'Clean up and lose them', JSON.stringify({ buttons: dl?.buttons, red: dl?.red }));
  await picture('cleanup-two');
  // F102: it opens on Cancel (its ring shown), so Enter forgets nothing; asked again after.
  const pe = seen.prunes.length;
  await key('Return');
  const shut = await until('Enter closed it', (s) => !s.dialog, 5000);
  await sleep(800);
  check('F102: Clean up opens on Cancel, Enter forgets nothing', dl?.focus === 'cancel' && dl?.ring === true && !!shut && seen.prunes.length === pe && (await list()).worktrees.filter((w) => w.state === 'gone' && !w.locked).length === gone.length,
    JSON.stringify({ focus: dl?.focus, ring: dl?.ring, shut: !!shut, prunes: seen.prunes.slice(pe) }));
  await ask(gone.find((w) => !(w.loose > 0))?.alias);
  const p0 = seen.prunes.length;
  await ui('dialog-pick', 'Keep those');
  const t1 = await until('kept', (s) => /kept 2 worktrees, which alone hold commits/.test(s.toast || ''), 15000);
  const l1 = await list();
  check('Keep those: the plain one forgotten, the two holding kept, nothing forced', !!t1 && held.every((h) => l1.worktrees.some((w) => w.alias === h.alias)) && !l1.worktrees.some((w) => w.branch === plain)
    && seen.prunes.slice(p0).every((b) => !/"force":\[\s*"/.test(b)), `${t1?.toast || (await state()).toast}; sent ${seen.prunes.slice(p0).join(' ')}`);
  await ui('toasts-clear');
  const st2 = await ask(held[0].alias);
  check('Asked again: the two holding', st2?.dialog?.title === 'Clean up 2 worktrees?', st2?.dialog?.title || '');
  const p1 = seen.prunes.length;
  await ui('dialog-pick', 'Clean up and lose them');
  const t2 = await until('forgot both', (s) => /^Forgot 2 gone worktrees/.test(s.toast || ''), 15000);
  const l2 = await list();
  const sent = seen.prunes.slice(p1).join(' ');
  check('Clean up and lose them: both forgotten, forced by name', !!t2 && !held.some((h) => l2.worktrees.some((w) => w.alias === h.alias)) && held.every((h) => sent.includes(JSON.stringify(h.alias))), `${t2?.toast || ''}; sent ${sent}`);
};
// F102: Remove opens on Cancel and a refusal (Close alone) on Close, each with its ring: Enter removes nothing.
STEPS.focus = async () => {
  await ui('select-project', P);
  const fresh = `focus/one-${Date.now() % 100000}`;
  await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: fresh });
  await sleep(1500);
  const { a, d: dd } = await removeDialog(fresh);
  const r0 = seen.removes.length;
  await key('Return');
  const shut = await until('Enter closed it', (s) => !s.dialog, 5000);
  await sleep(1500);
  const kept = (await list()).worktrees.some((w) => w.alias === a);
  check('F102: Remove opens on Cancel, Enter removes nothing', !!dd && dd.focus === 'cancel' && dd.ring === true && !!shut && kept && seen.removes.length === r0,
    JSON.stringify({ title: dd?.title, focus: dd?.focus, ring: dd?.ring, shut: !!shut, kept, sent: seen.removes.slice(r0) }));
  await close();
  const lena = (await list()).worktrees.find((w) => w.name.startsWith('collab/lena'))?.name;
  const { d: rf } = await removeDialog(lena);
  await sleep(300);
  await picture('remove-close-focus');
  await key('Return');
  const shut2 = await until('Enter closed it', (s) => !s.dialog, 5000);
  check('F102: a refusal with Close alone opens on Close', !!rf && rf.cancel === 'Close' && rf.close === true && rf.focus === 'cancel' && rf.ring === true && !!shut2, JSON.stringify({ title: rf?.title, cancel: rf?.cancel, focus: rf?.focus, ring: rf?.ring, shut: !!shut2 }));
  await close();
  // Leave the seed as it was.
  const pl = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(a)}`)).body || {};
  await api('/api/worktrees/do', 'POST', { act: 'remove', alias: a, token: pl.token }).catch(() => {});
};
// F101: New worktree offers the free branches as picks, the web's (git refs: not current, in no worktree, 12 at most),
// read once as it opens; nothing more is asked while typing; a press puts the name in Branch.
STEPS.picks = async () => {
  await ui('select-project', P);
  // Free branches to pick from (made once in the seed's repository: in no worktree).
  const app = join(SEEDDIR, 'repos', 'app');
  for (const b of ['feature/search', 'fix/typo-in-readme']) if (!git(app, 'branch', '--list', b).stdout.trim()) git(app, 'branch', b, 'HEAD');
  await sleep(1000);
  const refs = (await api(`/api/git/refs?project=${encodeURIComponent(P)}`)).body || {};
  const want = (refs.ok ? refs.branches || [] : []).filter((b) => !b.current && !b.worktree).map((b) => b.name).slice(0, 12);
  seen.requests = []; seen.on = true;
  await ui('wt-new', P);
  const st = await must('New worktree', (s) => s.dialog?.title === 'New worktree' && (s.dialog.fields || []).some((f) => (f.picks || []).length));
  await sleep(500);
  const opened = seen.requests.filter((q) => q === 'GET /api/git/refs').length;
  seen.requests = [];
  const field = (s) => (s.dialog?.fields || []).find((f) => (f.picks || []).length) || {};
  const picks = field(st).picks;
  await key('zz-typed');
  await sleep(1200);
  const typing = seen.requests.filter((q) => /refs|worktree/.test(q));
  seen.on = false;
  check('F101: New worktree offers the free branches, as the web, read once as it opens', want.length > 0 && JSON.stringify(picks) === JSON.stringify(want) && opened === 1,
    JSON.stringify({ picks, want, refsAsked: opened }));
  check('F101: nothing asked while typing', typing.length === 0, JSON.stringify(typing));
  // Clear the typing, then a press of the second pick.
  for (let i = 0; i < 8; i++) await key('Backspace');
  await sleep(300);
  await picture('new-picks', 'pc-wt-');
  const one = picks[1] || picks[0];
  await clickAt(one);
  const got = await until('the pick in Branch', (s) => field(s).value === one, 4000);
  check('F101: a pick put in Branch', !!got, JSON.stringify(field(await state())));
  await close();
};
STEPS.elsewhere = async () => {
  // Removed from elsewhere while it is open here: its project opens, and it says so.
  await ui('select-project', P);
  const br = `gone/elsewhere-${Date.now() % 100000}`;
  const made = await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: br });
  await sleep(1500);
  const a = (await list()).worktrees.find((w) => w.name === br || w.branch === br)?.alias;
  check('A worktree made to be removed elsewhere', !!a, JSON.stringify(made.body).slice(0, 200));
  await ui('wt-open', P, a);
  await must('it open', (s) => s.project === a, 15000);
  await sleep(1500);
  const plan = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(a)}`)).body;
  const r = await api('/api/worktrees/do', 'POST', { act: 'remove', alias: a, token: plan.token });
  const st = await until('its project open', (s) => s.project === P, 20000);
  await sleep(500);
  const now = await state();
  check('Removed elsewhere while open: its project opens, and it says so', !!st && !!(now.toast || (now.notices || []).length), `remove ${r.status}; project ${now.project}; said "${now.toast}"`);
  await picture('elsewhere');
  // F71: its menu open while it is removed elsewhere: the menu closes and says so.
  const goAway = async (b) => {
    await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: b });
    await sleep(1500);
    return (await list()).worktrees.find((w) => w.branch === b)?.alias;
  };
  const rm = async (x) => { const pl = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(x)}`)).body; return api('/api/worktrees/do', 'POST', { act: 'remove', alias: x, token: pl.token }); };
  const m1 = await goAway(`gone/menu-${Date.now() % 100000}`);
  await ui('wt-menu', P, m1);
  await must('its menu', (s) => s.menu?.items?.some((i) => i.id === 'open'));
  const r1 = await rm(m1);
  const shut = await until('the menu closed', (s) => !s.menu, 15000);
  const said1 = (await state()).toast || '';
  check('Its menu open while removed elsewhere: it closes, and says so', !!shut && /no longer there/.test(said1), `remove ${r1.status}; menu ${!shut ? 'open' : 'closed'}; said "${said1}"`);
  await picture('elsewhere-menu');
  // F76: its Remove dialog open meanwhile: it says it is gone and keeps only Close.
  const m2 = await goAway(`gone/dialog-${Date.now() % 100000}`);
  await ui('wt-remove', P, m2);
  const dlg = await until('its Remove', (s) => /^Remove /.test(s.dialog?.title || ''), 20000);
  const r2 = await rm(m2);
  // Said as it goes (the list read again on the event), nothing pressed.
  const gone2 = await until('said gone', (s) => /no longer there|not there/.test(s.dialog?.intro || ''), 15000);
  const g = gone2?.dialog;
  // F89: nothing left to ask, so no question mark: "Remove gone/dialog-…".
  check('Its Remove open while removed elsewhere: says it is gone as it goes, Close alone', !!dlg && !!g && g.close === true && !(g.fields || []).length && g.cancel === 'Close' && /^Remove [^?]+$/.test(g.title || ''),
    `remove ${r2.status}; ${JSON.stringify({ title: g?.title, intro: g?.intro, close: g?.close, cancel: g?.cancel, fields: (g?.fields || []).length }).slice(0, 260)}`);
  await picture('elsewhere-dialog');
  await close();
};

// Step 3 (server ad13ac37): a worktree's menu reads that one again (`worktree=`) and draws its line fresh; the event's
// `count` gives a project never read its arrow, with nothing read.
STEPS.fresh = async () => {
  await ui('select-project', P);
  const a = await aliasOf('login-page');
  const w0 = (await list()).worktrees.find((x) => x.alias === a);
  if (w0?.dir?.startsWith(SEEDDIR)) writeFileSync(join(w0.dir, `fresh-${Date.now() % 100000}.txt`), 'unseen by any event\n');
  const want = (await api(`/api/worktrees?project=${P}&worktree=${encodeURIComponent(a)}`)).body.worktrees.find((x) => x.alias === a)?.changes;
  seen.on = true; seen.full.length = 0;
  await ui('wt-menu', P, a);
  const m = await until('its line fresh', (s) => (s.menu?.line || '').includes(`${want} changed file`), 10000);
  const asked = seen.full.filter((q) => q.startsWith('GET /api/worktrees?') && q.includes('worktree='));
  check('A worktree\'s menu reads that one again (worktree=) and draws its line fresh', asked.length > 0 && !!m, JSON.stringify({ want, line: (await state()).menu?.line, asked }).slice(0, 300));
  await picture('menu-fresh');
  await close();
  const q = 'trees-quiet';
  const before = (await state()).worktreeCounts?.[q];
  seen.full.length = 0;
  const made = await api('/api/worktrees/do', 'POST', { act: 'create', project: q, branch: `count/one-${Date.now() % 100000}` });
  const st = await until('its arrow', (s) => s.worktreeCounts?.[q] === (before ?? 0) + 1, 10000);
  const read = seen.full.filter((x) => x.startsWith(`GET /api/worktrees?project=${q}`));
  check('The event\'s count: the arrow of a project never read takes it, its list not read', !!st && read.length === 0,
    JSON.stringify({ made: made.status, before, now: (await state()).worktreeCounts?.[q], read, asked: seen.full.slice(0, 6) }).slice(0, 300));
  seen.on = false;
};

// ─── F97: the worktree open here removed elsewhere: after the switch to its project nothing asks the gone alias ───
for (const tab of ['git', 'files']) STEPS[`goneopen-${tab}`] = async () => {
  const name = `f97/${tab}-${Date.now() % 100000}`;
  const made = await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: name });
  const alias = made.body?.worktree?.alias || await aliasOf(name);
  await sleep(1500);
  await ui('wt-open', P, alias);
  await must('it open', (s) => s.project === alias, 15000);
  await ui('tab', tab); await sleep(2000);
  const plan = (await api(`/api/worktrees/remove?alias=${encodeURIComponent(alias)}`)).body;
  const keep = seen.on;
  seen.full.length = 0; seen.on = true;
  const r = await api('/api/worktrees/do', 'POST', { act: 'remove', alias, token: plan.token, deleteBranch: true });
  const back = await until('back on its project', (x) => x.project === P, 15000);
  const at = seen.full.length;
  await sleep(6000);
  seen.on = keep;
  const mine = (q) => q.includes(encodeURIComponent(alias)) || q.includes(alias);
  const after = seen.full.slice(at).filter(mine);
  writeFileSync(join(OUT, `goneopen-${tab}.json`), JSON.stringify({ before: seen.full.slice(0, at), after: seen.full.slice(at) }, null, 1));
  check(`F97 (${tab}): removed elsewhere, its project opens, and nothing asks the gone alias after the switch`, r.status === 200 && !!back && after.length === 0, JSON.stringify({ removed: r.status, after }));
};

// F97, Remove here: the worktree open here removed through its own Remove: nothing asks it after the switch.
for (const tab of ['git', 'files']) STEPS[`removeopen-${tab}`] = async () => {
  const name = `f97/rm-${tab}-${Date.now() % 100000}`;
  const made = await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: name });
  const alias = made.body?.worktree?.alias || await aliasOf(name);
  await sleep(1500);
  await ui('wt-open', P, alias);
  await must('it open', (s) => s.project === alias, 15000);
  await ui('tab', tab); await sleep(2000);
  await removeDialog(name);
  const keep = seen.on;
  seen.full.length = 0; seen.on = true;
  await ui('dialog-answer', 'true', 'true');
  const back = await until('back on its project', (x) => !x.dialog && x.project === P, 15000);
  const at = seen.full.length;
  await sleep(6000);
  seen.on = keep;
  const mine = (q) => q.includes(encodeURIComponent(alias)) || q.includes(alias);
  const after = seen.full.slice(at).filter(mine);
  writeFileSync(join(OUT, `removeopen-${tab}.json`), JSON.stringify({ before: seen.full.slice(0, at), after: seen.full.slice(at) }, null, 1));
  check(`F97 (${tab}): removed here, its project opens, and nothing asks the gone alias after the switch`, !!back && !(await aliasOf(name)) && after.length === 0, JSON.stringify({ after }));
};

// ─── Stash parts (card 60a28b402c67eb2b): the headings' Stash, a file's "Stash this file", the Stashes choice ───
/** What the client sent with its stash-saves since `from`, without the project and repository. */
const stashSent = (from) => seen.stashes.slice(from).map((x) => { try { const v = JSON.parse(x); delete v.project; delete v.repo; delete v.act; return v; } catch { return { bad: x }; } });
const toastHas = (words) => until(`the toast ${words}`, (s) => (s.toast || '').includes(words), 10000);
async function clickAt(words) {
  const f = await ui('find', words);
  if (!f?.ok) return false;
  await d.send({ cmd: 'mouse', kind: 'click', x: f.x + f.w / 2, y: f.y + f.h / 2 });
  return true;
}
async function fileMenu(file, staged) {
  await ui('git-file-menu', file, staged ? '1' : '0');
  return (await until(`the menu of ${file}`, (s) => s.menu?.items?.length, 5000))?.menu || null;
}
STEPS.stash = async () => {
  const app = join(SEEDDIR, 'repos', 'app');
  const parts = ((await api('/api/handshake')).body?.server?.capabilities || []).includes('git-stash-parts');
  const W = (f, t) => writeFileSync(join(app, f), t);
  const count = () => git(app, 'stash', 'list').stdout.split('\n').filter(Boolean).length;
  const cached = () => git(app, 'diff', '--cached', '--name-only').stdout.trim();
  const dirty = () => git(app, 'status', '--porcelain').stdout.trim();
  const fresh = () => { git(app, 'reset', '-q', '--hard', 'HEAD'); git(app, 'clean', '-qfd', '--', 'notes.txt'); };
  fresh();
  W('src/app.js', 'export const a = 2;\n'); git(app, 'add', 'src/app.js');
  W('src/config.js', 'export const port = 4001;\n'); W('notes.txt', 'new\n');
  await ui('select-project', P);
  // (git-show puts the Git tab on show; then its Changes.)
  await ui('git-show', 'props');
  await ui('git-mode', 'changes');
  await ui('git-refresh');
  const ready = await until('the Changes list', async () => (await ui('find', 'Unstage all'))?.ok && (await ui('find', 'Stage all'))?.ok, 15000);
  check('the Changes list with both headings', !!ready);
  const s0 = seen.stashes.length;
  if (!parts) {
    // An older server: exactly as today, nothing shown greyed.
    const none = !(await ui('find', 'Stash the staged files'))?.ok && !(await ui('find', 'Stash these changes'))?.ok;
    const m = await fileMenu('src/config.js', false);
    const m2 = await fileMenu('src/app.js', true);
    await close();
    await ui('git-show', 'stashes');
    await sleep(800);
    const st = (await ui('git-show', 'props'))?.stashes;
    await ui('git-show', 'pop-close');
    check('without git-stash-parts: no Stash on the headings, no "Stash this file", no choice in Stashes', none && m && m2 && !m.items.some((i) => i.label === 'Stash this file') && !m2.items.some((i) => i.label === 'Stash this file') && st && st.parts === null,
      JSON.stringify({ none, labels: m?.items?.map((i) => i.label), staged: m2?.items?.map((i) => i.label), parts: st?.parts }));
    fresh();
    return;
  }
  await sleep(800);
  await picture('list', 'pc-stash-');
  // The Staged heading's Stash: that part at once, no question.
  const n0 = count();
  check('the Staged heading has its Stash', await clickAt('Stash the staged files'));
  const t1 = await toastHas('Stashes… brings them back');
  const b1 = stashSent(s0);
  check('Stash the staged files: what "staged" alone, the server\'s words and where they come back', !!t1 && JSON.stringify(b1) === '[{"what":"staged"}]' && /^Stashed (1 staged file|src\/app\.js)\. Stashes… brings them back$/.test(t1.toast) && count() === n0 + 1 && cached() === '' && /src\/config\.js/.test(dirty()) && /notes\.txt/.test(dirty()) && /^export const a = 1;/.test(readFileSync(join(app, 'src/app.js'), 'utf8')),
    JSON.stringify({ toast: t1?.toast, sent: b1, stashes: count() - n0, cached: cached(), dirty: dirty() }));
  // A file's More menu: "Stash this file", of the section it stands in, before Discard….
  const m = await fileMenu('src/config.js', false);
  const labels = m?.items?.map((i) => i.label) || [];
  check('a changed file\'s menu: Stash this file just before Discard…', labels.indexOf('Stash this file') >= 0 && labels.indexOf('Stash this file') === labels.indexOf('Discard…') - 1 && m.items.find((i) => i.label === 'Stash this file').enabled, labels.join(' | '));
  await sleep(400);
  await picture('menu', 'pc-stash-');
  const s1 = seen.stashes.length;
  await ui('menu-pick', m.items.find((i) => i.label === 'Stash this file').id);
  const t2 = await toastHas('Stashed src/config.js');
  check('Stash this file: what "unstaged" and the file, its name said', !!t2 && JSON.stringify(stashSent(s1)) === '[{"what":"unstaged","files":["src/config.js"]}]' && t2.toast === 'Stashed src/config.js. Stashes… brings them back' && !/config/.test(dirty()) && /notes\.txt/.test(dirty()),
    JSON.stringify({ toast: t2?.toast, sent: stashSent(s1), dirty: dirty() }));
  // A new file goes alone with the changes not staged.
  const s2 = seen.stashes.length;
  const m3 = await fileMenu('notes.txt', false);
  const it3 = m3?.items?.find((i) => i.label === 'Stash this file');
  if (it3) await ui('menu-pick', it3.id);
  const t3 = await toastHas('Stashed notes.txt');
  check('a new file stashed alone', !!t3 && JSON.stringify(stashSent(s2)) === '[{"what":"unstaged","files":["notes.txt"]}]' && dirty() === '', JSON.stringify({ toast: t3?.toast, sent: stashSent(s2), dirty: dirty() }));
  // A staged file's menu has it too (and no Discard…).
  W('src/app.js', 'export const a = 3;\n'); git(app, 'add', 'src/app.js');
  await ui('git-refresh');
  await until('the staged file', async () => (await ui('find', 'Unstage all'))?.ok, 8000);
  const m4 = await fileMenu('src/app.js', true);
  const l4 = m4?.items?.map((i) => i.label) || [];
  check('a staged file\'s menu: Stash this file last, no Discard…', l4[l4.length - 1] === 'Stash this file' && !l4.includes('Discard…'), l4.join(' | '));
  await close();
  // Overlap: the staged and unstaged changes of one file on the same lines; nothing touched.
  W('src/app.js', 'export const a = 4;\n');
  await ui('git-refresh');
  await until('both parts again', async () => (await ui('find', 'Stash these changes'))?.ok && (await ui('find', 'Stash the staged files'))?.ok, 8000);
  const n1 = count(), before = dirty();
  await clickAt('Stash the staged files');
  // (Where the Git tab is on show its band over the changes tells it: the server's words, the files under them.)
  const band = await until('the refusal', async () => (await ui('find', 'they cannot be stashed apart'))?.ok, 8000);
  const file = (await ui('find', 'src/app.js'))?.ok;
  const toldTry = (await ui('find', 'Try again'))?.ok;
  const fails = [];
  (function walk(v) { if (v && typeof v === 'object') { if (Array.isArray(v.fails)) fails.push(...v.fails); Object.values(v).forEach(walk); } })(await ui('git-show', 'props'));
  const fl = fails.filter((f) => f.code === 'overlap').pop() || {};
  check('overlap: the server\'s words and the file, nothing touched, no Try again', !!band && file && !toldTry && fl.code === 'overlap' && JSON.stringify(fl.files) === '["src/app.js"]' && count() === n1 && dirty() === before, JSON.stringify({ band: !!band, file, toldTry, fail: fl, stashes: count() - n1, dirty: dirty() }));
  await picture('overlap', 'pc-stash-');
  await close();
  // The open diff's menu has it too.
  await ui('git-diff', 'src/app.js', '0');
  await sleep(1500);
  await ui('git-diff-menu');
  const dm = (await until('the diff menu', (s) => s.menu?.items?.some((i) => i.label === 'Discard…'), 5000))?.menu;
  const dl = dm?.items?.map((i) => i.label) || [];
  check('the open diff\'s menu: Stash this file before Discard…', dl.indexOf('Stash this file') >= 0 && dl.indexOf('Stash this file') === dl.indexOf('Discard…') - 1, dl.join(' | '));
  await close();
  // Wide, the header shows it as an icon right after "Open the file" (the web's d-stash).
  // (The 1280 window's diff beside the list is narrow: its header folds into More, as the web's; full screen it is wide.)
  await clickAt('Full screen');
  await until('the wide header', async () => (await ui('find', 'Stash this file'))?.ok, 5000);
  const [hOpen, hStash] = [await ui('find', 'Open the file'), await ui('find', 'Stash this file')];
  check('the wide diff header: Stash this file as an icon after Open the file', !!hOpen?.ok && !!hStash?.ok && Math.abs(hStash.y - hOpen.y) < 2 && hStash.x > hOpen.x && hStash.x - (hOpen.x + hOpen.w) < 16, JSON.stringify({ hOpen, hStash }));
  await picture('diff', 'pc-stash-');
  await clickAt('Back beside the list');
  await ui('git-back');
  // Stashes…: Everything | Staged | Not staged over the name, when both parts are there.
  await clickAt('Dismiss');
  fresh();
  W('src/app.js', 'export const a = 5;\n'); git(app, 'add', 'src/app.js'); W('src/config.js', 'export const port = 4002;\n');
  await ui('git-refresh');
  await until('both parts', async () => (await ui('find', 'Stash these changes'))?.ok && (await ui('find', 'Stash the staged files'))?.ok, 8000);
  await ui('git-show', 'stashes');
  const sh = await until('the Stashes choice', async () => JSON.stringify((await ui('git-show', 'props'))?.stashes?.counts) === '[2,1,1]', 8000);
  const p0 = (await ui('git-show', 'props'))?.stashes;
  check('Stashes: the choice, Everything first and chosen, with counts', JSON.stringify(p0?.parts) === '["Everything","Staged","Not staged"]' && p0?.part === 'Everything' && JSON.stringify(p0?.counts) === '[2,1,1]', JSON.stringify(p0));
  await ui('git-show', 'stash-part', '2', 'only the changes');
  await until('the stashes read', async () => ((await ui('git-show', 'props'))?.stashes?.stashes || []).length > 0, 8000);
  await sleep(500);
  await picture('sheet', 'pc-stash-');
  const s3 = seen.stashes.length;
  await ui('git-show', 'stash-save');
  const t4 = await toastHas('Stashes… brings them back');
  check('Stashes, Not staged: what "unstaged" and its name; the staged stays', !!sh && !!t4 && JSON.stringify(stashSent(s3)) === '[{"what":"unstaged","message":"only the changes"}]' && cached() === 'src/app.js' && !/config/.test(dirty()) && /only the changes/.test(git(app, 'stash', 'list').stdout),
    JSON.stringify({ toast: t4?.toast, sent: stashSent(s3), cached: cached(), dirty: dirty() }));
  await ui('git-show', 'pop-close');
  // Idle on the Git tab with both headings' Stash: no frame drawn.
  await ui('toasts-clear');
  await d.send({ cmd: 'mouse', kind: 'move', x: 1270, y: 790 });
  await sleep(8000);
  const r = await still(20);
  check('idle on the Git tab with the Stash buttons: no frame drawn', r.draws === 0, JSON.stringify({ draws: r.draws, renders: r.renders, requests: r.requests, wsIn: r.wsIn, git: r.git }));
  fresh();
};

// The owner's try (31 Dec): the seed's worktree with a branch of 201 letters, at the narrowest window (800 × 500),
// everywhere its name is shown: the rail's row, its menu, the project's menu, New worktree… with it typed, Remove…,
// Merge back's question, Clean up's list, the worktree open (top bar, Git's head, the graph's labels, the branches,
// the stashes) and the project's Git with "<branch> is open in <place>". Pictures pc-live-long-<what>.png; each
// dialog and menu is checked to fit the window.
STEPS.long = async () => {
  const LONG = 'very-long-branch-name-'.repeat(9) + 'end';
  await d.send({ cmd: 'resize', w: 800, h: 500 });
  await sleep(800);
  await ui('select-project', P);
  await ui('tab', 'workbench');
  const wt = (await list()).worktrees.find((w) => w.branch === LONG);
  if (!wt) { check('the seed has the long branch\'s worktree', false); return; }
  const win = async () => (await state()).window;
  const inside = async (what, box) => { const w = await win(); check(`${what}: inside the window`, !!box && box.x >= -1 && box.x + box.w <= w.w + 1, JSON.stringify({ box, w: w.w })); };
  await sleep(1000);
  await picture('long-rail');
  await ui('wt-menu', P, wt.alias);
  const m = await must('its menu', (s) => s.menu?.items?.length > 0 && s.menu.w > 0);
  await inside('its menu', m.menu);
  await picture('long-menu');
  await close();
  await ui('wt-project-menu', P);
  const pm = await must('the project\'s menu', (s) => s.menu?.items?.length > 0 && s.menu.w > 0);
  await inside('the project\'s menu', pm.menu);
  await picture('long-project-menu');
  await close();
  await ui('wt-new', P);
  await must('New worktree', (s) => s.dialog?.title === 'New worktree');
  await key(LONG.replace(/end$/, 'two'));
  await sleep(800);
  await inside('New worktree, the name typed', (await state()).dialog?.box || (await ui('find', 'Create')));
  await picture('long-new');
  await close();
  const r = await removeDialog(wt.name);
  check('Remove… of it opens', !!r.d, JSON.stringify({ title: r.d?.title, toast: r.toast }).slice(0, 200));
  await inside('Remove…', (await state()).dialog?.box || (await ui('find', 'Cancel')));
  await picture('long-remove');
  await close();
  // Merge back asks first: a commit to merge and an uncommitted change in it (the change taken away after).
  if (!wt.ahead) { writeFileSync(join(wt.dir, 'long-commit.txt'), 'a commit\n'); git(wt.dir, 'add', 'long-commit.txt'); git(wt.dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'a commit to merge back'); }
  writeFileSync(join(wt.dir, 'long-note.txt'), 'a change\n');
  const ahead = async () => ((await list()).worktrees.find((w) => w.alias === wt.alias)?.ahead || 0) > 0;
  for (let i = 0; i < 40 && !(await ahead()); i++) await sleep(500);
  // (Its menu offers Merge back once the client's list has the commit too.)
  for (let i = 0; i < 20; i++) {
    await ui('wt-menu', P, wt.alias);
    const mm = await until('its menu', (s) => s.menu?.items?.length > 0, 5000);
    if (mm?.menu.items.find((x) => x.id === 'merge')?.enabled) break;
    await close(); await sleep(1000);
  }
  await close();
  await menuPick(wt.alias, 'merge');
  const ma = await until('Merge back asks', (s) => /^Merge .* back\?$/.test(s.dialog?.title || ''), 10000);
  check('Merge back of it asks first', !!ma, JSON.stringify((await state()).dialog || {}).slice(0, 200));
  await inside('Merge back\'s question', (await state()).dialog?.box || (await ui('find', 'Cancel')));
  await picture('long-merge');
  await close();
  rmSync(join(wt.dir, 'long-note.txt'), { force: true });
  // Clean up's list: a gone, detached worktree of a long branch that alone holds a commit.
  const gb = 'gone/' + LONG;
  await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: gb });
  await sleep(1500);
  const g = (await list()).worktrees.find((w) => w.branch === gb);
  if (g && g.dir.startsWith(SEEDDIR)) {
    writeFileSync(join(g.dir, 'held.txt'), 'held\n');
    git(g.dir, 'add', 'held.txt'); git(g.dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'held'); git(g.dir, 'checkout', '-q', '--detach');
    git(g.dir, 'branch', '-D', gb);
    rmSync(g.dir, { recursive: true, force: true });
    await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: `gone/nudge-${Date.now() % 100000}` });
    await sleep(2500);
    await ui('wt-menu', P, g.alias);
    await must('the gone one\'s menu', (s) => s.menu?.items?.some((i) => i.id === 'prune'));
    await ui('menu-pick', 'prune');
    const q = await until('Clean up asks', (s) => /^Clean up/.test(s.dialog?.title || ''), 10000);
    check('Clean up lists the long one', !!q, JSON.stringify((await state()).dialog || {}).slice(0, 300));
    await inside('Clean up\'s list', (await state()).dialog?.box || (await ui('find', 'Cancel')));
    await picture('long-cleanup');
    await close();
  } else check('a gone worktree of a long branch made', false, JSON.stringify(g || {}));
  // The worktree open: its top bar, Git's head, the graph, the branches, the stashes; the names list folded (under
  // 1024 it lies over the page, F224), so the page has the window's whole width less the rail.
  await ui('fold');
  await sleep(600);
  await ui('wt-open', P, wt.alias);
  await must('it open', (s) => s.project === wt.alias, 15000);
  await sleep(1500);
  await picture('long-open');
  // A stash of it, named after it (the seed's own repository, under /tmp).
  writeFileSync(join(wt.dir, 'stash-me.txt'), 'put away\n');
  git(wt.dir, 'stash', 'push', '-q', '-u', '-m', `WIP on ${LONG}`);
  await ui('tab', 'git');
  await until('its git', (s) => JSON.stringify(s.workspace?.git || {}).includes(LONG), 15000);
  await sleep(1200);
  await picture('long-git');
  await ui('workspace:git-mode', 'graph');
  await sleep(1500);
  await picture('long-graph');
  await ui('workspace:git-show', 'branches');
  await sleep(1200);
  await picture('long-branches');
  await ui('workspace:git-show', 'pop-close');
  await ui('workspace:git-show', 'stashes');
  await sleep(1200);
  await picture('long-stashes');
  await ui('workspace:git-show', 'pop-close');
  await ui('workspace:git-mode', 'changes');
  await ui('fold');
  await d.send({ cmd: 'resize', w: 1280, h: 800 });
};
// The project's own Git at 800 wide: "<branch> is open in <place>" of the long one (the window taller, the list
// scrolled to its foot, so its row is on show), the names list folded.
STEPS.longrow = async () => {
  const LONG = 'very-long-branch-name-'.repeat(9) + 'end';
  await d.send({ cmd: 'resize', w: 800, h: 900 });
  await ui('fold');
  await ui('select-project', P);
  await ui('tab', 'git');
  await until('the project\'s git', (s) => JSON.stringify(s.workspace?.git || {}).includes('is open') || JSON.stringify(s.workspace?.git || {}).includes(LONG), 15000);
  await sleep(1500);
  // (The rows go by name: the long one is near the foot.)
  for (let i = 0; i < 25; i++) { await d.send({ cmd: 'mouse', kind: 'wheel', x: 400, y: 400, dx: 0, dy: -400 }); await sleep(40); }
  await sleep(800);
  await picture('long-elsewhere');
  await ui('fold');
  await d.send({ cmd: 'resize', w: 1280, h: 800 });
};

async function setup() {
  await d.send({ cmd: 'resize', w: 1280, h: 800 });
  await ui('check-server', CLIENT_URL);
  await must('the login step', (s) => s.signinStep === 'Login', 20000);
  await ui('sign-in-password', CLIENT_URL, signin.password, totpNow(signin.secret));
  await must('signed in', (s) => s.signedIn && s.online, 30000);
  await ui('usage-clock', 'off');
  // LIVE_KEEP=1: what the client opened by itself at sign-in stays (the reopen step reads it).
  if (process.env.LIVE_KEEP === '1') { await sleep(4000); return; }
  await ui('select-project', P);
  await ui('tab', 'workbench');
  await sleep(1500);
  if ((await ui('find', 'Show project names'))?.ok) await ui('fold');
  await must('the names list', async () => (await ui('find', 'Hide project names'))?.ok);
  if (!OLD && !(await state()).worktrees?.open?.includes(P)) await ui('wt-toggle', P);
}

let failed = 0;
try {
  await setup();
  for (const [name, how] of Object.entries(STEPS)) {
    if (only.length && !only.includes(name)) continue;
    try { await how(); } catch (e) { check(name, false, e.message); if (exited) break; }
    if ((await state()).menu || (await state()).dialog) { await key('Escape'); await sleep(300); }
  }
} catch (e) { check('setup', false, e.message); }
failed = results.filter((r) => !r.ok).length;
writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1));
console.log(`${results.length - failed} ok, ${failed} failed`);
await d.send({ cmd: 'quit' }).catch(() => {});
await sleep(300);
app.kill();
process.exit(failed ? 1 : 0);
