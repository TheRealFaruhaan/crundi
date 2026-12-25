// The browser host: Chromium in a process of its own (webview's client.rs,
// crates/browser-host): lazy start, relaunch, frames only for what is on
// screen, crash and Reload, idle stop, a stale host reaped, the app killed
// (native-gpui/test/desktop.mjs "The browser host…"). It ends the run: the
// app is killed last.

import { readFileSync, writeFileSync, rmSync, readdirSync, symlinkSync, lstatSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { pageServer, dr, relaunch, mcpOf, rendersSince, COLORS, hits } from './drawer.mjs';

export async function run(T, t) {
  const PAGE = await pageServer();
  // ─── The browser host: Chromium in a process of its own (webview's host/, client.rs) ───
  // The processes under a PID (Linux /proc), live ones only (not zombies).
  const procs = () => {
    const out = new Map();
    for (const n of readdirSync('/proc')) {
      if (!/^\d+$/.test(n)) continue;
      try {
        const st = readFileSync(`/proc/${n}/stat`, 'utf8');
        const rest = st.slice(st.lastIndexOf(')') + 2).split(' ');
        out.set(Number(n), { ppid: Number(rest[1]), state: rest[0] });
      } catch { /* gone */ }
    }
    return out;
  };
  const tree = (pid) => {
    const all = procs();
    const found = [];
    const todo = [pid];
    while (todo.length) { const p = todo.pop(); for (const [c, i] of all) if (i.ppid === p && !found.includes(c)) { found.push(c); todo.push(c); } }
    return found.filter((c) => all.get(c).state !== 'Z');
  };
  const live = (pid) => { try { const st = readFileSync(`/proc/${pid}/stat`, 'utf8'); return st.slice(st.lastIndexOf(')') + 2)[0] !== 'Z'; } catch { return false; } };
  const cmd = (pid) => { try { return readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0'); } catch { return []; } };
  const hostsUnder = (pid) => tree(pid).filter((c) => cmd(c).includes('--browser-host'));
  const BH = (p) => T.D(p).browserHost;
  const tab = (p, id) => dr(T, p).tabs.find((x) => x.id === id);

  // Tabs to remember: two in this project, the first active.
  let p = await T.state();
  if (dr(T, p).tabs.length < 2) {
    await T.act('new-tab', `${PAGE}/one`);
    await T.act('new-tab', `${PAGE}/two`);
  }
  p = await T.until('two tabs to remember', (p) => dr(T, p).tabs.length >= 2);
  const [ta, tb] = [dr(T, p).tabs[0].id, dr(T, p).tabs[1].id];
  await T.act('activate', ta);
  await T.act('hide');
  await T.until('the drawer closed, the first tab active', (p) => !dr(T, p).open && dr(T, p).active === ta);

  // A relaunch: no host, the tabs listed but not loaded.
  await relaunch(T, t, { CRUNDI_BROWSER_IDLE_SECS: '4', CRUNDI_BROWSER_UNLOAD_SECS: '8' });
  p = await T.state();
  t.check('no browser host process at launch', BH(p).state === 'off' && hostsUnder(T.app.pid).length === 0, { host: BH(p), under: tree(T.app.pid).map(cmd) });
  // Only the browser host links CEF: the app never maps libcef.
  const libcef = (pid) => { try { return readFileSync(`/proc/${pid}/maps`, 'utf8').split('\n').some((l) => /libcef/.test(l)); } catch { return null; } };
  t.check('the idle app has no libcef mapped (/proc/<pid>/maps)', libcef(T.app.pid) === false && BH(p).libcef === false, { maps: libcef(T.app.pid), props: BH(p).libcef });
  t.check('after a relaunch the tabs are listed, none loaded, the drawer closed', !dr(T, p).open && dr(T, p).tabs.length >= 2 && dr(T, p).tabs.every((x) => x.panel == null), dr(T, p).tabs);
  await t.sleep(1500);
  t.check('…and the host still does not start by itself', hostsUnder(T.app.pid).length === 0 && BH(await T.state()).state === 'off');

  // The drawer opens: the host starts, only the active tab loads.
  await T.act('drawer', 'true');
  p = await T.until('the drawer opens: the browser host starts', (p) => BH(p).state === 'up' && BH(p).pid > 0, 30000);
  const host1 = BH(p).pid;
  t.check('…as a child process of the app', hostsUnder(T.app.pid).includes(host1), { host1, under: hostsUnder(T.app.pid) });
  // (Long: the first page after a start waits on Chromium's keyring look-up under dbus-run-session.)
  p = await T.until('…and the active tab loads', (p) => tab(p, ta)?.panel != null && /page \//.test(tab(p, ta)?.title || ''), 60000);
  t.check('…the other tab does not', tab(p, tb)?.panel == null, tab(p, tb));
  await T.act('activate', tb);
  await T.until('a click on the other tab loads it', (p) => tab(p, tb)?.panel != null && /page \//.test(tab(p, tb)?.title || ''), 30000);
  await T.act('activate', ta);
  t.check('…the host has libcef, the app still does not', libcef(host1) === true && libcef(T.app.pid) === false, { host: libcef(host1), app: libcef(T.app.pid) });

  // No frames for what is not on screen: a tab behind another, the drawer closed.
  const anim = (await T.act('new-tab', `${PAGE}/anim`)).id;
  const fr = (p) => tab(p, anim)?.frames || 0;
  await T.until('an animating tab loads', (p) => tab(p, anim)?.panel != null && fr(p) > 0, 30000);
  {
    const a = fr(await T.state());
    await t.sleep(1500);
    const b = await T.state();
    t.check('…shown, it sends frames all the time', fr(b) > a + 5 && !tab(b, anim)?.paused, { before: a, after: fr(b) });
  }
  await T.act('activate', ta);
  p = await T.until('…behind another tab it is hidden in the host', (p) => tab(p, anim)?.paused, 5000);
  await t.sleep(600);
  let f0 = fr(await T.state());
  const sent0 = BH(await T.state()).frames;
  await t.sleep(2500);
  p = await T.state();
  t.check('…and sends no frames while hidden', fr(p) === f0, { before: f0, after: fr(p) });
  t.check('…(the active tab, a still page, sends none either: nothing at all comes)', BH(p).frames === sent0, { before: sent0, after: BH(p).frames });
  await T.act('activate', anim);
  p = await T.until('…shown again, it draws again at once', (p) => !tab(p, anim)?.paused && fr(p) > f0 + 3, 10000);
  // (Through segments, or with CRUNDI_BROWSER_GPU=1 through slots: GPU frames, nothing copied.)
  p = await T.until('…the host reports what it sent (frames, bytes copied into segments or frames through slots)', (p) => BH(p).host?.sent > 0 && (BH(p).host?.copied > 0 || BH(p).host?.gpu > 0), 6000);
  await T.act('drawer', 'false');
  p = await T.until('the drawer closed: its pages are hidden', (p) => !dr(T, p).open && tab(p, anim)?.paused, 5000);
  await t.sleep(300);
  f0 = fr(await T.state());
  await t.sleep(2000);
  p = await T.state();
  // (Within the idle grace, 4 s here: after it the pages are let go, which is no frames as well.)
  t.check('…and send no frames', fr(p) === f0 || tab(p, anim)?.panel == null, { before: f0, after: fr(p), tab: tab(p, anim) });
  await T.act('drawer', 'true');
  p = await T.until('the drawer again: the animating tab draws again', (p) => dr(T, p).open && !tab(p, anim)?.paused && fr(p) > 3, 30000);
  await T.act('close-tab', anim);
  await T.until('…its tab closed', (p) => !tab(p, anim));
  // Both tabs loaded again (the drawer closed past the grace let them go).
  await T.act('activate', tb);
  await T.until('…the second tab loaded again', (p) => tab(p, tb)?.panel != null && /page \//.test(tab(p, tb)?.title || ''), 30000);
  await T.act('activate', ta);
  await T.until('…and the first', (p) => tab(p, ta)?.panel != null && /page \//.test(tab(p, ta)?.title || ''), 30000);

  // kill -9 the host: the pages show the crash, the app stays, Reload restarts it.
  process.kill(host1, 'SIGKILL');
  p = await T.until('the host killed: its pages show "This page crashed"', (p) => tab(p, ta)?.crashed && tab(p, tb)?.crashed && BH(p).state === 'off' && BH(p).crashes >= 1, 20000);
  t.check('…and the app is still up', !T.exited && live(T.app.pid));
  await t.sleep(500);
  await T.snap('desktop', 'drawer-crashed');
  await T.act('reload', ta);
  p = await T.until('Reload starts a new host and loads the page again', (p) => BH(p).state === 'up' && BH(p).pid !== host1 && !tab(p, ta)?.crashed && /page \//.test(tab(p, ta)?.title || ''), 30000);
  t.check('…only the old host is gone', !live(host1));

  // The drawer closed: its pages go after the grace, then the host stops.
  await T.act('drawer', 'false');
  const host2 = BH(p)?.pid;
  p = await T.until('the drawer closed: its pages go after the unload grace', (p) => dr(T, p).tabs.every((x) => x.panel == null), 20000);
  p = await T.until('…and the host stops after the idle grace with no views', (p) => BH(p).state === 'off' && BH(p).views === 0, 20000);
  await T.until('…its process gone (and its helpers)', () => !live(host2) && hostsUnder(T.app.pid).length === 0 && tree(T.app.pid).every((c) => !cmd(c).some((a) => a.startsWith('--type='))), 10000);
  t.check('…the tabs still listed', dr(T, p).tabs.length >= 2);

  // ─── The picture is right (redesign-8-gpu.md 7.1), in this run's mode ───
  // A page of four known colours, read back from the page texture the drawer
  // draws (desktop:page-colors): after a resize, a hide and show, a reload.
  const ENV = { CRUNDI_BROWSER_IDLE_SECS: '4', CRUNDI_BROWSER_UNLOAD_SECS: '8' };
  const GPU = process.env.CRUNDI_BROWSER_GPU === '1';
  const WANT = COLORS.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  const AT = ['0.25,0.25', '0.75,0.25', '0.25,0.75', '0.75,0.75'];
  const picture = async (id) => { const r = await T.act('page-colors', id, ...AT); return r.ok ? r.picture : { error: r.error }; };
  const right = (pic) => Array.isArray(pic?.at) && WANT.every((c, i) => pic.at[i] && c.every((v, k) => Math.abs(pic.at[i][k] - v) <= 12));
  /** The picture, once it is right (frames come when they come), or the last one read. */
  const rightPicture = async (what, id, ms = 20000, ok = () => true) => {
    let pic = null;
    for (const end = Date.now() + ms; Date.now() < end; await t.sleep(250)) { pic = await picture(id); if (right(pic) && ok(pic)) break; }
    t.check(what, right(pic) && ok(pic), { pic, want: WANT });
    return pic;
  };
  const gpuOf = (p) => BH(p).gpu || {};
  const mcp = mcpOf(T);
  p = await T.state();
  await T.act('drawer', 'true');
  const cs = (await T.act('new-tab', `${PAGE}/colors`)).id;
  await T.until('a page of four colours loads', (p) => tab(p, cs)?.panel != null && tab(p, cs)?.title === 'colors', 60000);
  p = await T.until('…the host says its mode', (p) => gpuOf(p).mode, 10000);
  {
    const g = gpuOf(p);
    // GPU mode on a PC whose window named a GPU: the check must pass. (Without one, as under Xvfb, the CPU path, and the fallbacks below are not tried.)
    if (GPU) t.check(`CRUNDI_BROWSER_GPU=1: the GPU path, its check passed (${g.mode}: ${g.why})`, g.mode === 'gpu' || g.hello !== 'gpu', g);
    else t.check(`CRUNDI_BROWSER_GPU=${process.env.CRUNDI_BROWSER_GPU ?? ''}: the CPU path (${g.why || g.hello})`, g.mode === 'cpu' && g.hello !== 'gpu', g);
  }
  const onGpu = gpuOf(p).mode === 'gpu';
  const pic0 = await rightPicture(`…its picture is right (${gpuOf(p).mode})`, cs);
  console.log(`  (the page texture: ${pic0?.w}x${pic0?.h} ${pic0?.format})`);
  await T.until('registered as the server\'s native host', (p) => Array.isArray(T.D(p).host?.features) && T.D(p).host.features.includes('browser-drawer'), 30000);
  let r = await mcp('browser_resize', { key: `drawer:${cs}`, width: 640, height: 400 });
  t.check('browser_resize 640x400', r.ok, r);
  const pic1 = await rightPicture('…after a resize, the picture is right at the new size', cs, 20000, (pic) => pic.w !== pic0.w && Math.abs(pic.w / pic.h - 1.6) < 0.05);
  r = await mcp('browser_resize', { key: `drawer:${cs}`, width: 900, height: 700 });
  await rightPicture('…and again at another (new slots, a new epoch)', cs, 20000, (pic) => pic.w !== pic1.w && Math.abs(pic.w / pic.h - 9 / 7) < 0.05);
  // (The counters come every 2 s when they moved.)
  if (onGpu) await T.until('…the host shared slots, nothing copied into a segment or read back', (p) => BH(p).host?.slots > 0 && BH(p).host?.gpu > 0 && BH(p).host?.copied === 0 && BH(p).host?.mode === 'gpu', 6000);
  await T.act('activate', ta);
  await T.until('…hidden behind another tab', (p) => tab(p, cs)?.paused, 5000);
  await T.act('activate', cs);
  await T.until('…shown again', (p) => !tab(p, cs)?.paused, 5000);
  await rightPicture('…after a hide and show, the picture is right', cs);
  const h0 = hits('/colors');
  await T.act('reload', cs);
  await T.until('…reloaded', () => hits('/colors') > h0, 20000);
  await rightPicture('…after a reload, the picture is right', cs);

  // Still and hidden (rule 2): a still page sends nothing and draws nothing;
  // a moving page hidden behind it neither. (The host's counters come every
  // 2 s, and a page just loaded may still draw a little: first nothing sent
  // for 2.5 s.)
  const settled = async () => { let a = BH(await T.state()).host?.sent; for (let i = 0; i < 6; i++) { await t.sleep(2500); const b = BH(await T.state()).host?.sent; if (b === a) return; a = b; } };
  await settled();
  {
    const a = await T.state();
    await t.sleep(3000);
    const b = await T.state();
    const d = rendersSince(a, b);
    t.check(`a still page for 3 s (${gpuOf(b).mode}): nothing sent, nothing drawn`, BH(b).host?.sent === BH(a).host?.sent && !d.page && !d['chat-frame'] && !d['cru-frame'], { sent: [BH(a).host?.sent, BH(b).host?.sent], d });
  }
  const mv = (await T.act('new-tab', `${PAGE}/anim`)).id;
  await T.until('a moving page loads', (p) => tab(p, mv)?.frames > 3, 30000);
  await T.act('activate', cs);
  await T.until('…hidden behind the still one', (p) => tab(p, mv)?.paused, 5000);
  await settled();
  {
    const a = await T.state();
    await t.sleep(3000);
    const b = await T.state();
    const d = rendersSince(a, b);
    // (Its frames stay, or it was let go after the unload grace, which is no frames as well.)
    t.check('…hidden, it sends nothing and nothing is drawn', BH(b).host?.sent === BH(a).host?.sent && (tab(b, mv)?.frames === tab(a, mv)?.frames || tab(b, mv)?.panel == null) && !d.page && !d['chat-frame'] && !d['cru-frame'], { host: [BH(a).host, BH(b).host], frames: [tab(a, mv)?.frames, tab(b, mv)?.frames], d });
  }
  await T.act('close-tab', mv);
  await T.until('…its tab closed', (p) => !tab(p, mv));

  // ─── The fallback (3.6): CRUNDI_TEST_GPU_FAIL at each point; the page shows
  // the right colours in every case, unreloaded for import, late and lost ───
  if (GPU && onGpu) {
    const MOVEP = '/colors?anim=400';
    const MOVE = PAGE + MOVEP;
    const fm = (await T.act('new-tab', MOVE)).id;
    await T.until('a page of four colours that moves a while loads', (p) => tab(p, fm)?.title === 'colors', 30000);
    const gpuJson = `${T.configDir}/browser-gpu.json`;
    /** A relaunch with the GPU path asked for and a failure at `fail`; the drawer opened on the moving page. */
    const start = async (fail) => {
      if (!T.exited) await T.act('activate', fm);
      await relaunch(T, t, { ...ENV, CRUNDI_BROWSER_GPU: '1', CRUNDI_TEST_GPU_FAIL: fail });
      const h = hits(MOVEP);
      // (crash: the app ends while it opens the drawer, and that never answers.)
      await Promise.race([T.act('drawer', 'true'), (async () => { while (!T.exited) await t.sleep(100); })()]);
      if (fail === 'crash') { for (let i = 0; i < 300 && !T.exited; i++) await t.sleep(100); return h; }
      await T.until(`${fail || 'no failure'}: the page loads`, (p) => tab(p, fm)?.panel != null && hits(MOVEP) > h, 60000);
      return h;
    };
    const mode = (what, re, ms = 20000) => T.until(what, (p) => re.test(`${gpuOf(p).mode}: ${gpuOf(p).why}`), ms);
    const report = (p) => console.log(`  (mode ${gpuOf(p).mode}: ${gpuOf(p).why})`);
    const once = (h, what) => t.check(`${what}: the page was not loaded again`, hits(MOVEP) === h + 1, { loads: hits(MOVEP) - h });

    // check: the app's comparison fails (a byte flipped).
    await start('check');
    p = await mode('check: the CPU path, the check named', /^cpu: the GPU check failed: the check's picture came back wrong/);
    report(p);
    await rightPicture('check: the picture is right', fm);

    // crash: the app ends during the check; the next start finds "trying".
    await start('crash');
    t.check('crash: the app ended during the check', T.exited);
    t.check('…browser-gpu.json says "trying"', JSON.parse(readFileSync(gpuJson, 'utf8')).state === 'trying', readFileSync(gpuJson, 'utf8'));
    await start('');
    p = await mode('…the next start: the CPU path, since the last check did not finish', /^cpu: the GPU check failed: the last check did not finish/);
    report(p);
    await rightPicture('…the picture is right', fm);
    rmSync(gpuJson, { force: true });

    // open: CEF's texture refused at the view's first frame: made again without shared textures.
    await start('open');
    p = await mode('open: the CPU path, browsers made without shared textures', /^cpu: CEF's texture could not be opened at a view's first frame/);
    report(p);
    await rightPicture('open: the picture is right', fm);

    // import: the app cannot import a slot: new slots once, then the readback; the next host CPU.
    let h = await start('import');
    p = await mode('import: new slots once, then the readback', /^readback: slots kept failing/);
    report(p);
    await rightPicture('import: the picture is right', fm);
    once(h, 'import');
    t.check('…the app counted its failed imports', gpuOf(p).app?.importFailed >= 2, gpuOf(p).app);
    {
      const pid = BH(p).pid;
      process.kill(pid, 'SIGKILL');
      await T.until('…the host killed: the page crashed', (p) => tab(p, fm)?.crashed, 20000);
      await T.act('reload', fm);
      p = await mode('…the next host: the CPU path, as one fell back to the readback', /^cpu: a host fell back to the readback earlier this run/, 30000);
      report(p);
      await rightPicture('…the picture is right', fm);
    }

    // late: a copy fails once later: new slots, and the GPU path goes on.
    h = await start('late');
    p = await T.until('late: the copy failed once (the host says so)', (p) => /CRUNDI_TEST_GPU_FAIL=late/.test(BH(p).host?.error || ''), 30000);
    await t.sleep(1500);
    p = await T.state();
    t.check(`late: still the GPU path after new slots (${gpuOf(p).mode})`, gpuOf(p).mode === 'gpu' && BH(p).host?.mode === 'gpu', { gpu: gpuOf(p), host: BH(p).host });
    await rightPicture('late: the picture is right', fm);
    once(h, 'late');

    // lost: the app's device lost twice within a minute: re-imported once, then the readback.
    h = await start('lost');
    p = await mode('lost: re-imported once, then the readback', /^readback: the app's GPU device was lost twice within a minute/, 30000);
    report(p);
    t.check('…the app counted two losses', gpuOf(p).app?.lost >= 2, gpuOf(p).app);
    await rightPicture('lost: the picture is right', fm);
    once(h, 'lost');

    // died: the host dies twice in GPU mode: the next one starts on the CPU path.
    await start('died');
    for (let n = 1; n <= 2; n++) {
      await T.until(`died: the host died (${n})`, (p) => tab(p, fm)?.crashed, 30000);
      await T.act('reload', fm);
    }
    p = await mode('…the third host: the CPU path', /^cpu: the browser host died twice within 10 minutes in GPU mode/, 30000);
    report(p);
    await T.until('…the page loaded', (p) => !tab(p, fm)?.crashed && tab(p, fm)?.title === 'colors', 30000);
    await rightPicture('died: the picture is right', fm);

    await T.act('close-tab', fm);
    await relaunch(T, t, ENV);
  } else console.log(`(the fallbacks: only with CRUNDI_BROWSER_GPU=1 on a GPU path; here ${gpuOf(await T.state()).mode})`);
  await T.act('close-tab', cs);
  await T.act('activate', ta);
  await T.act('drawer', 'false');

  // A stale host from a crashed run, and a stale CEF lock: reaped at start.
  const stale = spawn(process.env.NATIVE_BIN, ['--browser-host'], { stdio: ['pipe', 'ignore', 'ignore'], detached: true });
  let staleGone = false;
  stale.on('exit', () => { staleGone = true; });
  await t.sleep(800);
  writeFileSync(`${T.configDir}/browser-host.pid`, `${stale.pid}\n`);
  // (Only in this run's own CEF profile, CRUNDI_CEF_CACHE: never a shared one.)
  const cefDir = process.env.CRUNDI_CEF_CACHE;
  const lock = cefDir ? `${cefDir}/SingletonLock` : null;
  if (lock) { try { rmSync(lock, { force: true }); } catch { /* none */ } symlinkSync('no-such-host-4194300', lock); }
  t.check('a stale host is running before the relaunch', !staleGone && live(stale.pid));
  await relaunch(T, t, { CRUNDI_BROWSER_IDLE_SECS: '4', CRUNDI_BROWSER_UNLOAD_SECS: '8' });
  p = await T.state();
  for (let i = 0; i < 40 && !staleGone; i++) await t.sleep(100);
  t.check('a stale host from a previous run is reaped at start', staleGone && BH(p).reaped === stale.pid, { gone: staleGone, host: BH(p) });
  if (lock) {
    let lockLeft = true;
    try { lstatSync(lock); } catch { lockLeft = false; }
    t.check('…and its stale CEF lock cleared', !lockLeft);
  } else console.log('(the stale CEF lock: set CRUNDI_CEF_CACHE to a profile of the run\'s own)');

  // kill -9 the app: nothing of the browser remains.
  await T.act('drawer', 'true');
  p = await T.until('the drawer again: a host with its helpers', (p) => BH(p).state === 'up' && /page \//.test(tab(p, ta)?.title || ''), 60000);
  await t.sleep(1500);
  const shmBefore = new Set(readdirSync('/dev/shm'));
  const under = tree(T.app.pid);
  t.check('…the host and CEF\'s helpers are under the app', under.some((c) => cmd(c).includes('--browser-host')) && under.some((c) => cmd(c).some((a) => a.startsWith('--type='))), under.map((c) => cmd(c).slice(0, 2)));
  const ourShm = () => readdirSync('/dev/shm').filter((n) => /crundi/i.test(n) || (/chromium/i.test(n) && !shmBefore.has(n)));
  const appGone = new Promise((r) => T.app.once('exit', r));
  process.kill(T.app.pid, 'SIGKILL');
  await appGone;
  let left = under;
  for (let i = 0; i < 100 && left.length; i++) { await t.sleep(100); left = under.filter(live); }
  t.check('kill -9 the app: no host or helper process remains', left.length === 0, left.map((c) => cmd(c).slice(0, 2)));
  t.check('…and no shared-memory segment of ours in /dev/shm', ourShm().length === 0, ourShm());
}
