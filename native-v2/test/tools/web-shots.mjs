#!/usr/bin/env node
// The web half of the picture pairs (docs/build/redesign-8.md 11.2): the web
// page in headless Chrome, in the states of the deliveries' tables, each saved
// as <name>-web.png at exactly the size of the native client's picture (device
// scale 1). Clocks stand, nothing moves, no caret blinks.
//
//   node native-v2/test/tools/shots-server.mjs up 4884
//   node native-v2/test/tools/web-shots.mjs http://127.0.0.1:4885 1440x900 [name …]
//   node native-v2/test/tools/shots-server.mjs down 4884
//
//   the address   the front shots-server.mjs prints (it puts the server in each state's scene)
//   the size      1440x900; at any other the file is <name>-<width>-web.png, so the pairs marked * keep both
//   names         none: every state (at another size than 1440x900: those marked for it). A name ending in * takes all that begin so
//   --of <n>      only the states of delivery n (1, 2, 4a, …)
//   --out <dir>   where they go; else native-v2/screens/redesign-8/<n>
//   --list        the states and how each is reached, nothing taken
//
// The native half takes its picture of the same name on the same front, in the
// same scene (POST <front>/__shots {"scene":"stale"}), within a few minutes:
// "2 minutes ago" is each client's own clock.
//
// A DELIVERY'S STATES are a file beside this one, shots-states-<n>.mjs, found by
// its name; shots-kit.mjs has the parts to write them with, shots-states-1.mjs is
// the example. It exports
//
//   states   rows of [name, how, options]. A name is one state in all the files.
//            `how`: null, or async (p) => … with the tools of `page` below (click,
//            type, key, wait, until, eval, file, scene, offline, quiet, session). It
//            starts on the page signed in, at Harbour, the workbench drawn, nothing
//            focused, and must wait for what it opens. Options, all optional:
//              scene      the front's (shots-front.mjs SCENES, or the file's own); base
//              layout     the workbench: a tree of row/col with 'chat', 'term', 'launch',
//                         null (an empty pane), a panel's kind ('git', 'kanban', …) or
//                         'live:$x' (a chat or terminal the seed made as x); LAYOUT
//              project    another project than Harbour (then give its layout as well)
//              store      localStorage before the page loads; session: sessionStorage
//              signedOut  no session; at: another address than /; bare: do not wait for the workbench
//              noProject  none chosen
//              small      also one of the pictures at 1024x700
//              soon       it goes by itself (a toast): no long wait before the picture
//              hold       'start': what is ending is held at its start, not at its end
//   scenes   { name: { answers: { '/api/x': (answer, at) => answer } } }, optional: what
//            the server answers in a scene of its own, on top of base's (shots-front.mjs)
//
// ITS DATA is another file, shots-seed-<n>.mjs, which shots-server.mjs runs after
// delivery 1's: shots-seed.mjs says how it looks. In a selector or a layout, $x is
// session[x], what a seed's `after` gave back ($chat and $term are delivery 1's).
// Chrome: CRUNDI_CHROME, else where src/browser-headless.js finds one.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LAYOUT } from './shots-kit.mjs';

/** Every delivery's rows, each with the delivery it is of. */
const STATES = [];
for (const f of readdirSync(new URL('.', import.meta.url)).sort()) {
  const of = (/^shots-states-(.+)\.mjs$/.exec(f) || [])[1];
  if (!of) continue;
  for (const [name, how, o = {}] of (await import('./' + f)).states) {
    const twin = STATES.find((s) => s[0] === name);
    if (twin) throw new Error(`${f}: "${name}" is a state of shots-states-${twin[2].of}.mjs already`);
    STATES.push([name, how, { ...o, of }]);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// ─── The browser: Chrome over its own two pipes (no port), one page a state ───
async function browser() {
  const dir = mkdtempSync(join(tmpdir(), 'crundi-web-shots-'));
  process.env.DATA_DIR ||= dir; process.env.DOTENV_PATH ||= join(dir, '.env'); process.env.CRUNDI_DEV ||= '1';
  writeFileSync(join(dir, '.env'), '');
  const bin = (await import('../../../src/browser-headless.js')).findChrome();
  if (!bin) { rmSync(dir, { recursive: true, force: true }); throw new Error('No Chrome on this machine: set CRUNDI_CHROME'); }
  // (A desktop's mouse: without it headless Chrome answers (hover: none), and the pages show their
  // touch layout, every row's "…" at once: not the picture of a desktop.)
  const start = (more) => spawn(bin, [...more, '--headless=new', '--disable-gpu', '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4', '--remote-debugging-pipe', '--user-data-dir=' + join(dir, 'profile'), '--no-first-run', '--no-default-browser-check', '--disable-dev-shm-usage', '--disable-background-networking', '--disable-extensions', '--mute-audio', '--force-color-profile=srgb', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let proc = null, id = 0, waiting = new Map(), hear = () => {};
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
    const n = ++id, t = setTimeout(() => { waiting.delete(n); no(new Error(method + ' timed out')); }, 30000);
    waiting.set(n, (m) => { clearTimeout(t); if (m.error) no(new Error(method + ': ' + m.error.message)); else ok(m.result); });
    proc.stdio[3].write(JSON.stringify({ id: n, method, params, sessionId }) + '\0');
  });
  // The sandbox where the machine allows it; without it where it does not (Ubuntu 24.04 with no profile for it).
  for (const more of [[], ['--no-sandbox']]) {
    const mine = proc = start(more);
    let buf = Buffer.alloc(0);
    for (const s of [3, 4]) mine.stdio[s].on('error', () => {});
    mine.on('error', () => {});
    mine.stdio[4].on('data', (c) => { buf = Buffer.concat([buf, c]); for (let i; (i = buf.indexOf(0)) >= 0; buf = buf.subarray(i + 1)) { const m = JSON.parse(buf.subarray(0, i).toString('utf8')); if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); } else hear(m); } });
    const up = await Promise.race([send('Browser.getVersion').then(() => true, () => false), new Promise((r) => mine.once('exit', () => r(false)))]);
    if (up) break;
    proc = null; waiting = new Map();
  }
  if (!proc) { rmSync(dir, { recursive: true, force: true }); throw new Error('Chrome would not start'); }
  const close = async () => {
    const gone = new Promise((r) => { if (proc.exitCode !== null || proc.signalCode) r(); else proc.once('exit', r); });
    send('Browser.close').catch(() => {});
    await Promise.race([gone, sleep(4000).then(() => proc.kill('SIGKILL'))]);
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  };
  return { send, close, on: (fn) => { hear = fn; } };
}

// On every page before its own scripts: a clock that can be stopped, and the width of a scrollbar as it is.
const CLOCK = `(() => { const R = Date; let still = 0; const now = () => still || R.now();
  const D = new Proxy(R, { construct: (T, a, N) => a.length ? Reflect.construct(T, a, N) : new T(now()), apply: () => new R(now()).toString(), get: (T, k) => k === 'now' ? now : T[k] });
  window.Date = D; window.__still = () => { still = R.now(); }; })();`;
// What ends is put at its end, what goes on halfway round, and stays there.
const HOLD = (start) => `(async () => { const s = document.createElement('style'); s.textContent = '*,*::before,*::after{caret-color:transparent!important;transition:none!important;scroll-behavior:auto!important}'; document.head.appendChild(s);
  __still(); await new Promise((r) => setTimeout(r, 60));
  window.requestAnimationFrame = () => 0;
  for (const a of document.getAnimations()) { try { const e = a.effect.getComputedTiming().endTime; if (Number.isFinite(e)) { if (${!!start}) { a.pause(); a.currentTime = 0; } else a.finish(); } else { a.pause(); a.currentTime = a.effect.getComputedTiming().duration / 2; } } catch { /* it ended */ } }
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 2000))]); return true; })()`;

async function open(B, { url, w, h, seed }) {
  const { browserContextId } = await B.send('Target.createBrowserContext');
  const { targetId } = await B.send('Target.createTarget', { url: 'about:blank', browserContextId, width: w, height: h });
  const { sessionId } = await B.send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => B.send(m, p, sessionId), errors = [];
  B.on((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description?.split('\n')[0] || m.params.exceptionDetails.text);
    if (m.method === 'Page.windowOpen' || m.method === 'Page.javascriptDialogOpening') S('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
  });
  await Promise.all(['Page.enable', 'Runtime.enable', 'Network.enable', 'DOM.enable'].map((m) => S(m)));
  await S('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await S('Emulation.setFocusEmulationEnabled', { enabled: true });
  await S('Network.setBypassServiceWorker', { bypass: true });
  await S('Page.addScriptToEvaluateOnNewDocument', { source: CLOCK + `try { if (!sessionStorage.__seeded) { sessionStorage.__seeded = '1'; ${seed} } } catch (e) { /* no storage */ }` });
  const ev = async (js) => {
    const r = await S('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text).split('\n')[0]);
    return r.result.value;
  };
  const until = async (js, ms = 8000) => { for (const end = Date.now() + ms; ;) { let v = null; try { v = await ev(`!!(${js})`); } catch { /* between two pages */ } if (v) return true; if (Date.now() > end) throw new Error('never came: ' + js.slice(0, 160)); await sleep(60); } };
  const VISIBLE = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find((n) => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden')`;
  const page = {
    eval: ev, until,
    wait: (sel, ms) => until(VISIBLE(sel), ms),
    quiet: sleep,
    offline: (on) => S('Network.emulateNetworkConditions', { offline: on, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }),
    /** A real press in the middle of the first one on screen; the pointer then leaves, so nothing stays hovered. */
    async click(sel, { button = 'left' } = {}) {
      await page.wait(sel);
      const at = await ev(`(() => { const n = ${VISIBLE(sel)}; n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      const m = (type, more) => S('Input.dispatchMouseEvent', { type, ...at, button: 'none', ...more });
      await m('mouseMoved'); await m('mousePressed', { button, clickCount: 1 }); await m('mouseReleased', { button, clickCount: 1 });
      await sleep(80);
      await S('Input.dispatchMouseEvent', { type: 'mouseMoved', x: w - 2, y: h - 2, button: 'none' });
      await sleep(180);
    },
    /** The pointer left resting in the middle of the first one on screen (a hover, nothing pressed). */
    async hover(sel) {
      await page.wait(sel);
      const at = await ev(`(() => { const n = ${VISIBLE(sel)}; n.scrollIntoView({ block: 'nearest', inline: 'nearest' }); const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await S('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at, button: 'none' });
      await sleep(200);
    },
    type: (text) => S('Input.insertText', { text }).then(() => sleep(150)),
    async key(key, { ctrl = false } = {}) {
      const code = key.length === 1 ? 'Key' + key.toUpperCase() : key, vk = { Enter: 13, Tab: 9, Escape: 27 }[key] || key.toUpperCase().charCodeAt(0);
      const k = { key, code, windowsVirtualKeyCode: vk, modifiers: ctrl ? 2 : 0, ...(key === 'Enter' ? { text: '\r' } : {}) };
      await S('Input.dispatchKeyEvent', { type: k.text ? 'keyDown' : 'rawKeyDown', ...k }); await S('Input.dispatchKeyEvent', { type: 'keyUp', ...k, text: undefined });
      await sleep(200);
    },
    /** A file chosen in a file field, made in the page. */
    file: (sel, name, bytes) => ev(`(() => { const d = new DataTransfer(), b = Uint8Array.from(atob('${bytes.toString('base64')}'), (c) => c.charCodeAt(0)); d.items.add(new File([b], ${JSON.stringify(name)}, { type: 'image/png' })); const n = document.querySelector(${JSON.stringify(sel)}); n.files = d.files; n.dispatchEvent(new Event('change', { bubbles: true })); })()`),
    async shot(hold) { await ev(HOLD(hold === 'start')); const { data } = await S('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false }); return Buffer.from(data, 'base64'); },
    errors,
    close: () => B.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {}),
  };
  await S('Page.navigate', { url });
  return page;
}

// ─── A state's storage: the session, the project, the workbench as it is laid out ───
function seedOf(o, ses) {
  const project = o.project || 'harbour', keys = { chat: `live:${ses.chat}`, term: `live:${ses.terminal}`, launch: 'pend:shots' };
  const panels = [], pending = [];
  let n = 0;
  const leaf = (k) => {
    if (/^live:/.test(k || '')) keys[k] = fill(k, ses);
    else if (k === 'launch') pending.push('shots');
    else if (k && !keys[k]) { panels.push({ id: k + '-shots', kind: k }); keys[k] = `panel:${k}-shots`; }
    return { t: 'leaf', _id: 'm' + n++, key: k ? keys[k] : null };
  };
  const build = (t) => {
    if (t === null || typeof t === 'string') return leaf(t);
    const kids = t.kids.map((k) => (Array.isArray(k) ? { node: build(k[0]), size: k[1] } : { node: build(k), size: 100 / t.kids.length })), all = kids.reduce((s, k) => s + k.size, 0);
    return { t: 'split', _id: 'm' + n++, dir: t.dir, kids: kids.map((k) => k.node), sizes: kids.map((k) => (100 * k.size) / all) };
  };
  const tree = build(o.layout === undefined ? LAYOUT : o.layout);
  const order = Object.values(keys).filter((k) => JSON.stringify(tree).includes(JSON.stringify(k)));
  const local = {
    ...(o.signedOut ? {} : { crundi_token: ses.token }),
    ...(o.noProject ? {} : { crundi_last_project: project }), crundi_rail_names: '0',
    crundi_wb_mosaic: JSON.stringify({ [project]: tree }),
    crundi_wb_cells: JSON.stringify({ [project]: { cells: panels, order, pending } }),
    ...o.store,
  };
  return `const l = ${JSON.stringify(local)}, s = ${JSON.stringify(o.session || {})}; for (const k in l) localStorage.setItem(k, l[k]); for (const k in s) sessionStorage.setItem(k, s[k]);`;
}
/** 'live:$chat' in a selector is the seeded chat's own id. */
const fill = (sel, ses) => String(sel).replace(/\$(\w+)/g, (all, k) => ses[k === 'term' ? 'terminal' : k] || all);

/** Nothing on the page is still being fetched (a list's own "Reading …"), for a moment on end; one that never ends is what the state shows. */
async function still(p) { for (let calm = 0, n = 0; calm < 5 && n < 80; n++) { calm = await p.eval(`[...document.querySelectorAll('.gt-loading')].some((x) => x.getClientRects().length)`) ? 0 : calm + 1; await p.quiet(100); } }

// ─── The run ───
const args = process.argv.slice(2), take = (f) => { const i = args.indexOf(f); return i < 0 ? '' : args.splice(i, 2)[1]; };
const own = take('--out'), of = take('--of');
const dir = (o) => (own ? resolve(own) : fileURLToPath(new URL(`../../screens/redesign-8/${o.of}/`, import.meta.url)));
if (of && !STATES.some(([, , o]) => o.of === of)) { console.error(`No shots-states-${of}.mjs here`); process.exit(2); }
const HERE = STATES.filter(([, , o]) => !of || o.of === of);
if (args.includes('--list')) { for (const [name, how, o] of HERE) console.log(`${o.of}  ${name}${o.small ? ' *' : ''}${o.scene ? `  [${o.scene}]` : ''}  ${String(how || '').replace(/\s+/g, ' ').slice(0, 110)}`); process.exit(0); }
const [address, size, ...names] = args, [W, H] = String(size || '').split('x').map(Number);
if (!/^https?:/.test(address || '') || !(W > 0) || !(H > 0)) { console.error('usage: web-shots.mjs <front address> <width>x<height> [name …] [--of <delivery>] [--out <dir>]   (--list: the states)'); process.exit(2); }
const main = W === 1440 && H === 900;
const wanted = names.length ? HERE.filter(([n]) => names.some((x) => (x.endsWith('*') ? n.startsWith(x.slice(0, -1)) : x === n))) : HERE.filter(([, , o]) => main || o.small);
const unknown = names.filter((x) => !x.endsWith('*') && !HERE.some(([n]) => n === x));
if (unknown.length || !wanted.length) { console.error(`No such state: ${unknown.join(', ') || names.join(', ')}  (--list shows them)`); process.exit(2); }
const base = address.replace(/\/$/, '');
const info = await fetch(base + '/__shots').then((r) => r.json()).catch(() => null);
if (!info || !info.session || !info.session.token) { console.error(`${base} is not the front of a pictures' server: start one with shots-server.mjs up <port>, and give the address it prints`); process.exit(2); }
const ses = info.session;
const scene = async (name) => { const r = await fetch(base + '/__shots', { method: 'POST', body: JSON.stringify({ scene: name }) }).then((x) => x.json()); if (!r.ok) throw new Error(r.error); };

const B = await browser();
let failed = 0, leaving = false;
const leave = async (code) => { if (leaving) return; leaving = true; await scene('base').catch(() => {}); await B.close(); process.exit(code); };
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => leave(130));
for (const [name, how, o] of wanted) {
  let p = null;
  const file = `${name}${main ? '' : '-' + W}-web.png`;
  try {
    // (A page that never answers cannot be served in its own scene: it is loaded in it all the same, since only /api hangs.)
    await scene(o.scene || 'base');
    // The session as it is now: one lasts a quarter of an hour, a delivery's pictures take longer.
    Object.assign(ses, (await fetch(base + '/__shots').then((r) => r.json())).session);
    p = await open(B, { url: base + (o.at || '/'), w: W, h: H, seed: seedOf(o, ses) });
    p.scene = scene; p.session = ses;
    const click = p.click, wait = p.wait;
    p.click = (sel, x) => click(fill(sel, ses), x); p.wait = (sel, ms) => wait(fill(sel, ses), ms);
    if (o.noProject) { await p.until(`document.querySelector('#app.visible') && document.querySelector('.tab-btn.active[data-tab="info"]')`); await p.quiet(1500); }
    else if (o.signedOut) await p.wait('#login-screen .ar-col > *');
    else if (!o.bare) {
      await p.until(`document.querySelector('#app.visible') && document.getElementById('shl-conn-t').textContent === 'Connected' && document.querySelector('#term-grid .term-cell') && !document.querySelector('#boot:not(.gone)')`, 15000);
      // The chat's log and the panels beside it are there, and the usage has come.
      await p.until(`[...document.querySelectorAll('#term-grid .term-cell[data-chat="1"]')].every((c) => c.querySelector('.cc-log') && c.querySelector('.cc-log').textContent.length > 20) && document.querySelector('#shl-meters').title.indexOf('loading') < 0`, 10000);
      await p.quiet(700);
      await still(p);
      // Nothing has the keys until the state gives them (the page gives them to whichever panel was ready last).
      await p.eval(`document.activeElement && document.activeElement.blur()`);
    } else await p.until(`document.readyState === 'complete' && document.fonts.status === 'loaded'`, 15000);
    if (how) await how(p);
    await p.quiet(o.soon ? 250 : 400);
    if (!o.bare && !o.signedOut && !o.soon) await still(p);
    const png = await p.shot(o.hold);
    if (png.readUInt32BE(16) !== W || png.readUInt32BE(20) !== H) throw new Error(`the picture came ${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`);
    mkdirSync(dir(o), { recursive: true });
    writeFileSync(join(dir(o), file), png);
    console.log(`ok    ${file}${p.errors.length ? `   (the page threw: ${p.errors[0]})` : ''}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${file}: ${e.message}`);
    if (p && process.env.SHOTS_DEBUG) try { writeFileSync(join(dir(o), `${name}-failed.png`), await p.shot()); } catch { /* gone */ }
  }
  if (p) await p.close();
}
console.log(`${wanted.length - failed} of ${wanted.length} in ${[...new Set(wanted.map(([, , o]) => dir(o)))].join(', ')}`);
await leave(failed ? 1 : 0);
