#!/usr/bin/env node
// The operations area (AREAS.md), end to end against a fresh test server,
// ported from native-gpui/test/operations.mjs: every screen of the area,
// each section in test/operations/<screen>.mjs (run(T, t)). ONLY=services,vault
// runs some.
//
//   native-v2/tools/test-server.sh 4880 --bare
//   native-v2/tools/build.sh
//   VK_ICD_FILENAMES=/usr/share/vulkan/icd.d/lvp_icd.json CRUNDI_TEST_SERVER=http://localhost:4880 CRUNDI_TEST_PORT=4881 \
//     NATIVE_BIN=$HOME/.cache/crundi-native-target/debug/crundi-v2 \
//     xvfb-run -a -s "-screen 0 1440x900x24" node native-v2/test/operations.mjs
//   kill $(cat /tmp/crundi-devtest-4880/server.pid)
//
// Each section ends with an idle check: nothing animating, no frames.

import * as t from './lib.mjs';

const SECTIONS = ['services', 'workers', 'docker', 'homepool', 'vault', 'extras', 'info', 'settings', 'cru', 'skills', 'panels'];
const ONLY = (process.env.ONLY || '').split(',').filter(Boolean);

const T = await t.begin('operations');
// native-gpui's suites' names for the driver: act ("ops:<name>"), props and
// mine (the state; the area's own under areas.ops), snap (a picture in
// screens/operations), dialog and menuPick (the ask layer).
const withNames = (s) => ({ ...s, currentTab: s.tab, currentProject: s.project });
T.act = (n, ...args) => T.ui(`ops:${n}`, ...args.map(String));
T.props = async () => withNames(await T.state());
T.mine = async () => (await T.state()).areas?.ops;
const until = T.until;
T.until = (what, test, ms) => until(what, (s) => test(withNames(s)), ms);
const snap = T.snap;
T.snap = (file) => snap('operations', file);
T.dialog = (ok, value = '') => T.ui('dialog-answer', ok ? 'true' : 'false', value);
T.menuPick = (id) => T.ui('menu-pick', id);

/** No frames for a while with nothing animating (rule 6): the toasts
 *  cleared first (a toast fades out), the tab's own data in (`ready`), and
 *  the window at rest (no frame for a while: a page shown again paints once,
 *  a busy machine's answers come late); then 3 s with no frame and no view
 *  of the window rendered. Waited for, not a fixed time (card
 *  9eb48e45726df8d5: under load the info tab's sections landed after the
 *  1.5 s this waited). A tab that never rests is measured all the same, and
 *  fails. The downloads tray is emptied first too: a saved file's row goes
 *  by itself 4.5 s after (crates/shell/src/downloads.rs SAVED_FOR), which
 *  was the panels tab's one frame inside its 3 s (F5, 30 Dec: the panels
 *  section saves one just before; the tray, empty, counts no render). */
async function quiet() {
  await T.ui('toasts-clear');
  for (const r of (await T.state()).downloads?.rows || []) await T.ui('dl-x', String(r.n));
  await T.until('the downloads tray empty', (s) => !(s.downloads?.rows?.length), 10000);
}
const SHELL = ['top-bar', 'sidebar', 'project-bar', 'meters', 'top-right', 'conn-badge', 'reconn-line'];
async function idle(name, live = null, ready = null) {
  await quiet();
  if (ready) await T.until(`${name}: its data in`, ready, 30000);
  // (A live tab draws its figures each poll: at rest between two polls.)
  const rested = await T.settle(live ? Math.min(1500, live.every / 2) : 1500, 15000);
  const s0 = await T.state(), r0 = s0.renders || {};
  const m = T.frames.mark();
  await t.sleep(3000);
  const f = T.frames.since(m);
  const s1 = await T.state(), r1 = s1.renders || {};
  // What woke the desktop area meanwhile, and the pages' own frames (a widget's page in the host).
  const b0 = s0.areas?.desktop || {}, b1 = s1.areas?.desktop || {}, pumps = (b1.pumps ?? 0) - (b0.pumps ?? 0);
  Object.assign(f, { rested, pumps, why: pumps > 0 ? (b1.pumpWhy || []).slice(-pumps) : [], pageFrames: (b1.browserHost?.frames ?? 0) - (b0.browserHost?.frames ?? 0) });
  const drawn = Object.keys(r1).filter((k) => r1[k] !== (r0[k] ?? 0));
  // The shell's bars redraw on the server's own pushes (the top bar's usage):
  // such a frame is not this area's (the tab's layout view re-runs with the
  // shell). Anything of the area drawing, or more frames than those, fails.
  const shellDrew = SHELL.reduce((n, k) => n + ((r1[k] ?? 0) - (r0[k] ?? 0)), 0);
  const mine = drawn.filter((k) => !SHELL.includes(k) && k !== 'ops-tab');
  if (!live) return t.check(`${name}: idle draws no frames`, mine.length === 0 && f.frames <= shellDrew, { f, drawn });
  // A screen of live figures (the web polls them too): it redraws only when
  // a poll brings new ones, at most once per poll, and nothing else draws
  // (its page's rows, "ops-row", are that screen's: crates/operations/src/rows.rs).
  t.check(`${name}: still, it redraws only for new figures (at most once per ${live.every / 1000} s poll)`,
    f.frames <= Math.ceil(3000 / live.every) + shellDrew && mine.every((k) => [].concat(live.view).includes(k) || k === 'ops-row'), { f, drawn });
}

for (const name of SECTIONS) {
  if (ONLY.length && !ONLY.includes(name)) continue;
  console.log(`\n── ${name} ──`);
  const mod = await import(`./operations/${name}.mjs`);
  try {
    await mod.run(T, t);
  } catch (e) {
    t.check(`${name}: ran to the end`, false, String(e?.stack || e));
  }
  // Leave the window as each section found it: no dialog, the workbench
  // (whose New terminal launcher animates by the owner's call: no idle check there).
  await T.dialog(false);
  await T.ui('tab', 'workbench');
}

// Every operations tab on show, still: no frames (a poll that finds nothing
// new draws nothing; nothing animates).
if (!ONLY.length || ONLY.includes('idle')) {
  console.log('\n── idle tabs ──');
  // Info's sections, each its own answer: all in before it is still.
  const info = (s) => s.areas?.ops?.info;
  const infoIn = (s) => { const i = info(s); return !!i?.shown && i.polling && i.sys?.ready && !i.logsLoading && ['maint', 'collab', 'forwards'].every((k) => i[k]?.state !== 'loading'); };
  // Each tab's own data in, as its state says (F15: the tab shown was all these waited for), or its error.
  const READY = {
    panels: (o) => o.panels?.loaded === true || !!o.panels?.error,
    services: (o) => !!o.services?.shown && (o.services.loaded === true || !!o.services.error) && !o.services.loading,
    docker: (o) => !!o.docker?.shown && o.docker.gate !== 'asking' && (o.docker.gate !== 'ok' || o.docker.loaded === true || !!o.docker.error),
    homepool: (o) => !!o.homepool?.shown && o.homepool.state !== 'loading',
    secrets: (o) => o.vault?.loaded === true || !!o.vault?.error,
    settings: (o) => !!o.settings?.state && o.settings.state !== 'loading',
    info: (_, s) => infoIn(s),
  };
  for (const tab of ['panels', 'services', 'docker', 'homepool', 'info', 'secrets', 'settings']) {
    if (tab === 'panels') {
      // F5: a fixed 8 s from the moment it is shown, nothing settled away first: its own first frames,
      // then none (bar the shell's own, on the server's pushes).
      await quiet();
      await T.settle(1500, 15000);
      const s0 = await T.state(), from = T.frames.mark();
      await T.ui('tab', tab);
      await t.sleep(8000);
      const s1 = await T.state(), r0 = s0.renders || {}, r1 = s1.renders || {};
      const at = T.frames.frames.filter(([w]) => w >= from && w <= from + 8000).map(([w]) => w - from);
      // Its first frames: up to the first second with none.
      let end = 0;
      for (const w of at) { if (w - end >= 1000 && end > 0) break; end = w; }
      const late = at.filter((w) => w > end);
      const shellDrew = SHELL.reduce((n, k) => n + ((r1[k] ?? 0) - (r0[k] ?? 0)), 0);
      t.check('the panels tab, 8 s from when it is shown: its first frames, then nothing draws', late.length <= shellDrew, { at, end, late, shellDrew });
    }
    await T.ui('tab', tab);
    // Info's machine figures (2 s) and Docker's container list (3 s) are live.
    const live = { info: { every: 2000, view: 'info' }, docker: { every: 3000, view: ['docker', 'docker-list'] } }[tab] || null;
    await idle(`the ${tab} tab`, live, (s) => s.tab === tab && (READY[tab] || infoIn)(s.areas?.ops || {}, s));
  }
  await T.ui('tab', 'workbench');
}
await T.end();
