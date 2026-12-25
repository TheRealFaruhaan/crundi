// The web page in headless Chrome, for a picture (web-shots.mjs, states.mjs): Chrome over its own two pipes (no port),
// one page a state, each in a browser context of its own; the clock can be stood still, nothing moves, no caret blinks.
//
//   const B = await browser();  const p = await open(B, { url, w, h, seed });  …  await p.shot();  await p.close();  await B.close();
//
// `seed`: a script run once on the page before its own (its storage: the session, the project). The tools of `p` are
// web-shots.mjs's (click, hover, type, key, wait, until, eval, file, offline, quiet, shot, errors).
// Chrome: CRUNDI_CHROME, else where src/browser-headless.js finds one.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// ─── The browser: Chrome over its own two pipes (no port), one page a state ───
export async function browser() {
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

export async function open(B, { url, w, h, seed }) {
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

