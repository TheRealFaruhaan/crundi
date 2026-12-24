/**
 * cru-vm-page.mjs — a stand-in page for Cru's tests: the real app/vendor/crundi-voice.js runs in a node vm with
 * enough of a DOM, a stand-in server and a stand-in microphone to open, render, talk and be read back. No browser,
 * so it runs on Windows too. Used by test-cru-turn-end, test-cru-idle and test-cru-draft.
 *
 *   page({ turn, voice, reduced, store, seed })  one page with Cru's script loaded (see below)
 *   deferredTurns()                              a turn the test answers by hand
 *   openCru(p, opts), type(p, text), sleep(ms)
 *
 * The frame loop runs as the browser would (frames(n): a frame every 16 ms) and is counted, so a test can see that
 * nothing is drawn while nothing moves.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const SRC = readFileSync(join(root, 'app', 'vendor', 'crundi-voice.js'), 'utf8').replace(/\r\n/g, '\n');
const DS_SRC = readFileSync(join(root, 'app', 'vendor', 'crundi-ds.js'), 'utf8').replace(/\r\n/g, '\n');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function anything() {
  // A drawing context, an audio node and the like: every call answers another of itself.
  const f = function () { return p; };
  const p = new Proxy(f, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : k === 'sampleRate' ? 48000 : k === 'state' ? 'running' : p), set: () => true, apply: () => p, construct: () => p });
  return p;
}
export function el(tag = 'div') {
  const cls = new Set();
  const e = {
    tagName: String(tag).toUpperCase(), nodeType: 1, style: { setProperty() {}, removeProperty() {} }, dataset: {}, attrs: {}, listeners: {}, q: {}, children: [], parentNode: null,
    hidden: false, textContent: '', innerHTML: '', value: '', title: '', disabled: false, files: [], isConnected: true,
    scrollHeight: 0, scrollTop: 0, clientHeight: 0, clientWidth: 400, offsetTop: 0, offsetHeight: 0, offsetWidth: 400, width: 400, height: 300,
    classList: { add: (...c) => c.forEach((x) => cls.add(x)), remove: (...c) => c.forEach((x) => cls.delete(x)), contains: (c) => cls.has(c), toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : !!f; if (on) cls.add(c); else cls.delete(c); return on; } },
    get className() { return [...cls].join(' '); }, set className(v) { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach((x) => cls.add(x)); },
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; }, hasAttribute(k) { return k in this.attrs; },
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }, removeEventListener() {},
    querySelector(s) { if (!this.q[s]) { this.q[s] = el(); this.q[s].parentNode = this; } return this.q[s]; }, querySelectorAll() { return []; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }, insertBefore(c) { c.parentNode = this; return c; }, removeChild(c) { c.parentNode = null; return c; },
    remove() { this.parentNode = null; }, contains(x) { return !!x && (x === this || Object.values(this.q).some((c) => c === x || c.contains(x))); }, closest() { return null; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 400, bottom: 300, width: 400, height: 300, x: 0, y: 0 }; },
    getClientRects() { return [1]; },
    focus() { doc.activeElement = this; }, blur() { if (doc.activeElement === this) doc.activeElement = doc.body; }, click() {}, scrollTo() {}, scrollIntoView() {}, select() {}, setPointerCapture() {}, releasePointerCapture() {},
    getContext() { return anything(); }, cloneNode() { return el(tag); }, animate() { return { finished: Promise.resolve(), cancel() {} }; },
  };
  return e;
}
let doc = null;

/**
 * One page with Cru in it.
 *   turn(body)  what the stand-in server does with /api/voice/turn: a promise of its answer
 *   voice       Deepgram set up and the microphone allowed (else keyboard mode, as with no Deepgram key)
 *   reduced     prefers-reduced-motion: reduce
 *   seed        localStorage to start from (the chat view is on unless seed says otherwise)
 *   settings    fields over the stand-in server's voice settings (deepgramLimitReached, say)
 *   history     the server's last turns (GET /api/voice/history): a list, or a function giving one (or a rejection)
 *   wire        what becomes of a new socket: wire(ws, n) instead of its opening after 1 ms (test-cru-link)
 *   env         stand-ins for the page's globals (a clock: setTimeout, clearTimeout, Date)
 *   ds          the page's shared script (crundi-ds.js: CrundiDS.cruRings and the rest) loaded first
 * Gives { win, V, posts, sockets, frames, drawn, apiFetch, store, doc, fieldVisible(on), hide(), show(), micLevel(l) }.
 */
export function page({ turn = () => new Promise(() => {}), voice = false, reduced = false, seed = {}, settings = {}, ds = false, history = [], wire = null, env = {} } = {}) {
  const store = new Map(Object.entries(Object.assign({ crundi_cru_chat_view: '1' }, seed)));
  const raf = [];
  const posts = [];
  const gets = [];
  const sockets = [];
  const ios = [];
  let drawn = 0;
  const body = el('body');
  const document = doc = {
    body, documentElement: el('html'), visibilityState: 'visible', activeElement: body, hidden: false, listeners: {},
    createElement: (t) => el(t), createElementNS: (n, t) => el(t), createTextNode: () => el('text'), getElementById: () => null,
    querySelector: () => null, querySelectorAll: () => [], head: el('head'), fonts: { ready: Promise.resolve() },
    addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }, removeEventListener(t, fn) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== fn); },
  };
  class IO { constructor(cb) { this.cb = cb; this.ts = []; ios.push(this); } observe(t) { this.ts.push(t); this.cb([{ isIntersecting: true, target: t }], this); } unobserve() {} disconnect() { this.off = true; } }
  class RO { constructor(cb) { this.cb = cb; } observe(t) { try { this.cb([{ target: t, contentRect: { width: 400, height: 300 } }], this); } catch { /* not this one's */ } } unobserve() {} disconnect() {} }
  class WebSocket { constructor(url) { this.url = url; this.readyState = 1; sockets.push(this); if (wire) { this.readyState = 0; wire(this, sockets.length); } else setTimeout(() => this.onopen && this.onopen(), 1); } send() {} close() { this.readyState = 3; } }
  const res = (j) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(j), text: () => Promise.resolve(JSON.stringify(j)), headers: { get: () => 'application/json' } });
  const apiFetch = (path, init) => {
    const b = init && init.body ? JSON.parse(init.body) : null;
    gets.push(path);
    if (init && init.method === 'POST') posts.push({ path, body: b });
    if (path === '/api/voice/settings') return res(Object.assign({ ok: true, brain: 'claude-code', anthropicKeySet: false, deepgramKeySet: !!voice, pauseMs: 2000, ttsVoice: '' }, settings));
    if (path === '/api/voice/turn') return turn(b).then((j) => res(j), (e) => Promise.reject(e instanceof Error ? e : new Error('Could not reach the server')));
    if (path.startsWith('/api/voice/history')) return Promise.resolve().then(() => (typeof history === 'function' ? history() : history)).then((turns) => res({ ok: true, turns }));
    return res({ ok: true });
  };
  const listeners = {};
  const win = {
    document, localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    navigator: { userAgent: 'test', language: 'en', platform: 'Linux', mediaDevices: { getUserMedia: () => (voice ? Promise.resolve({ getTracks: () => [{ stop() {} }] }) : Promise.reject(new Error('NotAllowedError'))) } },
    location: { protocol: 'http:', host: '127.0.0.1', origin: 'http://127.0.0.1', href: 'http://127.0.0.1/' },
    matchMedia: (q) => ({ matches: !!(reduced && /prefers-reduced-motion/.test(q)), addEventListener() {}, removeEventListener() {} }), getComputedStyle: () => ({ getPropertyValue: () => '' }),
    requestAnimationFrame: (f) => { raf.push(f); return raf.length; }, cancelAnimationFrame: (i) => { if (raf[i - 1]) raf[i - 1] = null; },
    IntersectionObserver: IO, ResizeObserver: RO, WebSocket, AudioContext: function () { return anything(); },
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); }, removeEventListener(t, fn) { listeners[t] = (listeners[t] || []).filter((x) => x !== fn); }, dispatchEvent() {},
    CustomEvent: class { constructor(n, o) { this.type = n; this.detail = o && o.detail; } },
    Audio: function () { return { play: () => Promise.resolve(), pause() {}, addEventListener() {} }; },
    setTimeout, clearTimeout, Date, Math, JSON, Promise, Uint8Array, Int16Array, Float32Array, devicePixelRatio: 1, innerWidth: 1440, innerHeight: 900, performance: { now: () => Date.now() },
  };
  Object.assign(win, env);
  win.window = win; win.self = win;
  const ctx = vm.createContext(win);
  if (ds) vm.runInContext(DS_SRC, ctx);
  vm.runInContext(SRC, ctx);
  const V = win.CrundiVoice;
  /**
   * The frame loop run as the browser would, up to n frames: 0 when it has stopped asking for frames by then, else
   * how many are still asked for. drawn() counts every frame run since the page began.
   */
  const frames = async (n) => {
    for (let k = 0; k < n; k++) {
      const q = raf.splice(0).filter(Boolean);
      if (!q.length) return 0;
      q.forEach((f) => { drawn++; try { f(Date.now()); } catch { /* a drawing call the stand-in lacks */ } });
      await sleep(16);
    }
    return raf.filter(Boolean).length;
  };
  /** The field scrolled out of view (or back): what the IntersectionObserver would say. */
  const fieldVisible = (on) => ios.filter((o) => !o.off).forEach((o) => o.cb(o.ts.map((t) => ({ isIntersecting: !!on, target: t })), o));
  const setVis = (v) => { document.visibilityState = v; document.hidden = v === 'hidden'; (document.listeners.visibilitychange || []).slice().forEach((f) => f()); };
  /** The voice socket says something (Deepgram's events as the server passes them on). */
  const say = (e) => sockets.forEach((w) => w.readyState === 1 && w.onmessage && w.onmessage({ data: JSON.stringify(e) }));
  return { win, V, posts, gets, sockets, frames, drawn: () => drawn, pending: () => raf.filter(Boolean).length, apiFetch, store, doc: document, listeners, fieldVisible, hide: () => setVis('hidden'), show: () => setVis('visible'), say };
}

/** A turn the test answers by hand: resolve(answer), or reject(error) for a lost response. */
export function deferredTurns() {
  const asked = [];
  const turn = (b) => new Promise((resolve, reject) => asked.push({ body: b, resolve, reject }));
  return { asked, turn };
}

export async function openCru(p, opts = {}) {
  p.V.open(Object.assign({ apiFetch: p.apiFetch, form: 'float', how: 'click', token: () => 't', capabilities: ['voice-cancel', 'cru-workings'] }, opts));
  await sleep(30);
}
/** Typed into Cru's field (each change as the browser's input event), and sent unless send is false. */
export async function type(p, text, send = true) {
  const S = p.V._test.peek();
  const inp = S.ov.querySelector('.crv-type');
  inp.value = text;
  (inp.listeners.input || []).forEach((f) => f.call(inp, { target: inp }));
  if (send) S.ov.querySelector('.crv-send').onclick.call(S.ov.querySelector('.crv-send'), { stopPropagation() {}, preventDefault() {} });
  await sleep(10);
}
