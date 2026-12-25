#!/usr/bin/env node
// Nothing drawn while idle, with the seeded widgets in the app's own frames
// (redesign-8 round 16): the server's examples (scripts/seed-widgets.mjs),
// among them one on a source that moves every 2 s (the Server dashboard's
// machine stats, in the Panels tab, not on screen), Task progress on its
// chat's session (a workbench pane, then docked in a chat), and a chip in
// the top bar. Still, the main window draws nothing, and nor does a panel
// window: the widget's own, and a chat with the widget docked in it.
// (nativewidgets.mjs has the widgets in the gallery's window; this is the
// app's panes, heads and windows round them.)
//
//   native-v2/tools/stub-server.sh 4830
//   CRUNDI_TEST_SERVER=http://localhost:4830 CRUNDI_TEST_PORT=4831 NATIVE_BIN=… \
//     tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/operations/widgets-idle.mjs
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as t from '../lib.mjs';
const { sleep, check } = t;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// Seeded before the client starts (the server is fresh; the seed signs nobody in).
const base = `/tmp/crundi-devtest-${new URL(process.env.CRUNDI_TEST_SERVER).port}`;
const data = join(base, 'data');
{
  const out = execFileSync(process.execPath, [join(ROOT, 'scripts/seed-widgets.mjs'), data, 'demo', join(base, 'proj')], { env: { ...process.env, DATA_DIR: data, DOTENV_PATH: join(base, 'config/crundi/.env') } }).toString();
  check('the examples are the server\'s', /Seeded \d+ native/.test(out), out.slice(0, 300));
}
const T = await t.begin('widgets-idle');
const PW = (s) => s.panelWindows || { open: [], hidden: [] };
const of = (s, id) => (s.areas?.nativeWidgets || []).find((w) => w.id === id);
const PANE = 'panel:widget:@task-progress';

/** What draws in `ms`, the panes all still: each window's frames, and the views that rendered. */
async function still(ms = 3000) {
  await T.mouse('move', 5, 890);
  await T.ui('toasts-clear');
  await T.settle(1500, 10000);
  const w0 = await T.windows(), r0 = (await T.state()).renders || {};
  await sleep(ms);
  const w1 = await T.windows(), r1 = (await T.state()).renders || {};
  const draws = Object.fromEntries(w1.map((w) => [w.id, w.draws - (w0.find((x) => x.id === w.id)?.draws ?? w.draws)]).filter(([, n]) => n));
  const renders = Object.fromEntries(Object.keys(r1).map((k) => [k, r1[k] - (r0[k] || 0)]).filter(([, n]) => n));
  return { draws, renders, quiet: !Object.keys(draws).length && !Object.keys(renders).length };
}

/** Back to the workbench by its window's "…" (× on a widget's own pane would close the widget). */
async function back(key) {
  await T.in(`demo/${key}`, { cmd: 'ui', name: 'pane-menu', args: [key] });
  await sleep(300);
  await T.in(`demo/${key}`, { cmd: 'ui', name: 'menu-pick', args: ['back'] });
}

await T.until('the project open', (s) => s.panes?.length >= 1, 10000);
let s = await T.until('Task progress is a pane, read and on the screen', (s) => s.panes?.includes(PANE) && of(s, 'task-progress')?.state === 'Ready' && of(s, 'task-progress')?.onScreen >= 1, 30000);
check('…and the Server dashboard is read, its stats moving on the server', !!(await T.api.http('GET', '/api/widgets/data?project=demo&id=server')).body?.data?.stats);

// ─── The main window ───
{
  const d = await still();
  check('with the seeded widgets (one on a source that moves every 2 s), the main window draws nothing for 3 s', d.quiet, d);
}

// ─── The Panels tab, a still widget shown (the Server's stats moving behind it) ───
await T.ui('tab', 'panels');
await T.ui('ops:panels-select', 'release-builds');
await T.until('Release builds in the tab', (s) => of(s, 'release-builds')?.state === 'Ready' && of(s, 'release-builds')?.onScreen >= 1, 15000);
{
  const d = await still();
  check('the Panels tab with a still widget draws nothing for 3 s', d.quiet, d);
}
await T.ui('tab', 'workbench');
await T.until('the workbench again', (s) => s.panes?.includes(PANE), 5000);

// ─── A pane whose widget moves: that pane draws, not the other ───
// (The Server dashboard as a pane: its stats and its meta move every 2 s.
// GPUI draws the views on the way to what changed, the workbench among
// them, once a change; the other pane's frame, head and body are replayed.)
await T.api.http('POST', '/api/widgets/user', { project: 'demo', id: 'server', patch: { slot: 'cell' } });
await T.until('the Server dashboard as a pane, on the screen', (s) => s.panes?.includes('panel:widget:@server') && of(s, 'server')?.onScreen >= 1, 15000);
{
  await T.settle(1500, 10000);
  const r0 = (await T.state()).renders || {};
  await sleep(6000);
  const r1 = (await T.state()).renders || {};
  const n = (k) => (r1[k] || 0) - (r0[k] || 0);
  const d = Object.fromEntries(['workbench', 'panel-frame', 'head', 'panel-pane', 'nw:view', 'nw:metric'].map((k) => [k, n(k)]));
  check('its stats drawn, the other pane not: one frame, one head, one pane and one view a change', d.workbench >= 1 && d['nw:metric'] >= 1 && d['panel-frame'] <= d.workbench && d.head <= d.workbench && d['panel-pane'] <= d.workbench && d['nw:view'] <= d.workbench, d);
}
await T.api.http('POST', '/api/widgets/user', { project: 'demo', id: 'server', patch: { slot: '' } });
await T.until('back in the Panels tab only', (s) => !s.panes?.includes('panel:widget:@server') && s.panes?.includes(PANE), 10000);

// ─── The widget in a window of its own ───
await T.ui('pane-out', PANE);
s = await T.until('Task progress in its own window', (s) => PW(s).open.some((w) => w.key === PANE), 8000);
{
  const d = await still();
  check('a widget\'s own window and the main window draw nothing for 3 s', d.quiet, d);
}
await back(PANE);
await T.until('back in the workbench', (s) => !PW(s).open.some((w) => w.key === PANE) && s.panes?.includes(PANE), 8000);

// ─── Docked in a chat, the chat in its window ───
await T.ui('new-chat');
s = await T.until('a chat', (s) => s.chat && s.composer?.state === 'idle', 30000);
const chat = `live:${s.chat}`;
{
  // Task progress belongs to this chat now (as widget_open from it would say), so it docks in it.
  const f = join(data, 'widgets', 'demo', 'task-progress', 'meta.json');
  const meta = JSON.parse(readFileSync(f, 'utf8'));
  writeFileSync(f, JSON.stringify({ ...meta, chat: s.chat }, null, 2));
  await T.api.http('POST', '/api/widgets/user', { project: 'demo', id: 'task-progress', patch: { collapsed: false } });
}
s = await T.until('docked in the chat: no pane of its own', (s) => !s.panes?.includes(PANE) && of(s, 'task-progress')?.onScreen >= 1, 10000);
{
  const d = await still();
  check('a chat with a widget docked draws nothing for 3 s', d.quiet, d);
}
await T.ui('pane-out', chat);
await T.until('the chat in its own window', (s) => PW(s).open.some((w) => w.key === chat), 8000);
{
  const d = await still();
  check('…nor in its own window, nor the main window beside it', d.quiet, d);
}
await back(chat);
await T.until('the chat back', (s) => !PW(s).open.some((w) => w.key === chat), 8000);
await T.end();
