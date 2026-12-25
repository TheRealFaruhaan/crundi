#!/usr/bin/env node
/**
 * test-pc-pull-dialog.mjs — the web's "bring changes back" dialog
 * (app/vendor/crundi-pc-pull.js), run as it is against a small stand-in for
 * the page (elements, clicks, the page's apiFetch), with no browser.
 *
 * Covers what a client must never get wrong (specs/workers-protocol.md,
 * Owner API): a Start whose request got no answer is ASKED about; the run
 * the server already had (when the dialog opened, or one that ended in it)
 * is never shown as the new attempt's result; a status that gets no answer
 * either is asked again until the server says; and a pull that is running
 * or has ended meanwhile is picked up. Also: the PC chip of the main page
 * and the compact chat page show a pull under way (pc.pulling).
 *
 * Run: node scripts/test-pc-pull-dialog.mjs
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let failed = 0;
const ok = (c, l, extra = '') => { console.log((c ? 'PASS  ' : 'FAIL  ') + l + (c ? '' : '  ' + String(extra).slice(0, 600))); if (!c) failed++; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// ── A page, as far as the dialog uses one ──
class El {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this.className = ''; this._text = ''; this.attrs = {}; this.dataset = {}; this.style = {}; this.listeners = {}; this.disabled = false; }
  get textContent() { return this._text + this.children.map(c => c.textContent).join(''); }
  set textContent(v) { for (const c of this.children) c.parentNode = null; this.children = []; this._text = String(v == null ? '' : v); }
  insertAdjacentHTML(_where, v) { this._html = (this._html || '') + String(v); }
  set innerHTML(v) { this.textContent = ''; this._html = String(v); }
  get firstChild() { return this.children[0] || null; }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; }
  insertBefore(c, ref) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); return c; }
  removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parentNode = null; } return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  addEventListener(t, fn) { (this.listeners[t] = this.listeners[t] || []).push(fn); }
  removeEventListener(t, fn) { this.listeners[t] = (this.listeners[t] || []).filter(f => f !== fn); }
  contains(x) { for (let e = x; e; e = e.parentNode) if (e === this) return true; return false; }
  all() { return this.children.flatMap(c => [c, ...c.all()]); }
  matches(sel) {
    const not = /:not\(:disabled\)$/.test(sel);
    const s = sel.replace(/:not\(:disabled\)$/, '').trim();
    if (not && this.disabled) return false;
    if (s.startsWith('.')) return this.className.split(/\s+/).includes(s.slice(1));
    return this.tagName === s.toUpperCase();
  }
  querySelectorAll(sel) { const parts = sel.split(',').map(x => x.trim()); return this.all().filter(e => parts.some(p => e.matches(p))); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
  focus() { doc.activeElement = this; }
}
const doc = new El('#document');
doc.head = doc.appendChild(new El('head'));
doc.body = doc.appendChild(new El('body'));
doc.createElement = (t) => new El(t);
doc.activeElement = doc.body;

// The dialog's clock runs 50 times faster here, so "nothing heard for 4 seconds" is 80 ms.
const FAST = 50;
const win = {};
const ctx = vm.createContext({
  window: win, document: doc, console,
  setInterval: (fn, ms) => setInterval(fn, Math.max(1, ms / FAST)), clearInterval,
  setTimeout, clearTimeout,
  Date: { now: () => Date.now() * FAST },
  JSON, String, Number, Math, Array, Object, Promise, Error,
});
vm.runInContext(readFileSync(join(root, 'app', 'vendor', 'crundi-pc-pull.js'), 'utf8'), ctx, { filename: 'crundi-pc-pull.js' });
const PP = win.CrundiPcPull;

// ── The server, as the page reaches it ──
let answers = {};      // action -> (body) => answer object, or 'drop' for a request that gets no answer
const sent = [];
const toasts = [];
const apiFetch = (path, opts) => {
  const body = JSON.parse(opts.body);
  sent.push(body);
  const a = answers[body.action];
  const r = typeof a === 'function' ? a(body) : a;
  if (r === 'drop' || r === undefined) return Promise.reject(new Error('Failed to fetch'));
  return Promise.resolve({ status: r.ok === false ? (r.status || 400) : 200, json: async () => r });
};
PP.configure({ apiFetch, toast: (m, t) => toasts.push([m, t]), openPlace: () => {} });

const dialog = () => doc.body.children.find(e => e.className === 'ds cc-pcp') || null;
const text = () => { const d = dialog(); return d ? d.all().filter(e => !e.children.length && e._text).map(e => e._text).join(' | ') : '(no dialog)'; };
const button = (label) => (dialog() ? dialog().querySelectorAll('button') : []).find(b => b.textContent === label) || null;
const click = async (label) => { const b = button(label); if (!b) throw new Error(`no button "${label}" in: ${text()}`); if (b.disabled) throw new Error(`button "${label}" is disabled`); b.onclick(); await sleep(15); };
const settle = () => sleep(15);

const preview = { ok: true, preview: { supported: true, pc: 'Studio PC', source: 'git', nothing: false, commits: null, more: null,
  rows: [{ path: 'src/app.js', size: 72, status: 'changed', ticked: true }, { path: 'web/node_modules/', dir: true, cache: true, files: 7, size: 140, status: 'added', ticked: false }],
  destination: { kind: 'branch', branch: 'pc/studio-pc/d11dcb57', path: '/srv/wt', project: 'demo' }, choice: { leave: [], take: [] } } };
const run = (state, id, extra = {}) => ({ id, chat: 'c1', pc: 'Studio PC', state, receivedBytes: 0, totalBytes: 0, files: -1, canCancel: state === 'running', result: null, ...extra });
const done = (id, words) => run('done', id, { result: { ok: true, text: words, leftText: '', destination: { kind: 'branch', branch: 'pc/studio-pc/d11dcb57', path: '/srv/wt', project: 'demo' } } });
const idle = { ok: true, pull: { id: '', chat: 'c1', pc: 'Studio PC', state: 'idle', canCancel: false, result: null } };
const NOT_RECEIVED = 'The server did not get the request. Nothing was brought back.';

async function openOn(statusAnswer) {
  PP.close();
  sent.length = 0;
  answers = { 'chat-pull-status': () => statusAnswer, 'chat-pull-preview': () => preview };
  PP.open('c1', { pcName: 'Studio PC' });
  await settle(); await settle();
}

// ── The look first, and what Start sends ──
{
  await openOn(idle);
  ok(/Bring changes back from Studio PC/.test(text()) && /src\/app\.js/.test(text()) && /web\/node_modules\//.test(text()) && !!button('Bring back'), 'the dialog opens on the list', text());
  ok(sent.map(b => b.action).join() === 'chat-pull-status,chat-pull-preview', 'it asks how things stand, then for the preview', sent.map(b => b.action).join());
  answers['chat-pull-start'] = () => ({ ok: true, pull: run('running', 'r1', { receivedBytes: 1048576, totalBytes: 4054726, files: 1 }) });
  await click('Bring back');
  const st = sent.find(b => b.action === 'chat-pull-start');
  ok(st && JSON.stringify(st.leave) === '[]' && JSON.stringify(st.take) === '[]' && st.chat === 'c1', 'Bring back sends what is unticked and what was taken', JSON.stringify(st));
  ok(/1\.0 MB of 3\.9 MB/.test(text()) && !!button('Cancel') && !!button('Hide'), 'the answer to Start is the bar', text());
  PP.handleEvent({ type: 'pc-pull', id: 'c1', pull: done('r1', 'Brought back 1 file, 72 B, to branch pc/studio-pc/d11dcb57.') });
  await settle();
  ok(/Brought back 1 file, 72 B/.test(text()) && !!button('Open the folder'), 'the live event ends it with the result', text());
}

// ── A Start that got no answer: the run the server already had is not this attempt ──
{
  // The dialog opens on a server whose last run of this chat ended a while ago.
  await openOn({ ok: true, pull: done('old', 'Brought back 9 files, 1.2 MB, to branch pc/studio-pc/d11dcb57.') });
  ok(!!button('Bring back') && !/Brought back 9 files/.test(text()), 'an earlier, ended run does not show when the dialog opens: the list does', text());
  // Bring back; the request never reaches the server, which still knows only that earlier run.
  answers['chat-pull-start'] = 'drop';
  await click('Bring back');
  await settle();
  ok(text().includes(NOT_RECEIVED) && !!button('Try again'), 'the request never arrived: said so, with Try again', text());
  ok(!/Brought back 9 files/.test(text()), 'the earlier run\'s result is NOT shown as this attempt\'s (it was a false success)', text());

  // The same press, but this time the server did get it and it has already ended: that is this attempt.
  await click('Try again');
  await settle();
  answers['chat-pull-status'] = () => ({ ok: true, pull: done('new', 'Brought back 1 file, 72 B, to branch pc/studio-pc/d11dcb57.') });
  await click('Bring back');
  await settle();
  ok(/Brought back 1 file, 72 B/.test(text()) && !text().includes(NOT_RECEIVED), 'a run that is not the earlier one is this attempt: its result is shown', text());

  // Or it is still running: the bar is picked up from the status.
  await openOn({ ok: true, pull: done('old', 'Brought back 9 files.') });
  answers['chat-pull-start'] = 'drop';
  const b = button('Bring back');
  answers['chat-pull-status'] = () => ({ ok: true, pull: run('running', 'new2', { receivedBytes: 2097152, totalBytes: 4054726, files: 1 }) });
  b.onclick(); await settle(); await settle();
  ok(/2\.0 MB of 3\.9 MB/.test(text()) && !!button('Cancel'), 'a pull the status shows running is picked up: progress, with Cancel', text());
  // The server knows of none at all (idle): the same words.
  await openOn(idle);
  answers['chat-pull-start'] = 'drop';
  await click('Bring back');
  await settle();
  ok(text().includes(NOT_RECEIVED), 'the server knows of no pull at all: the request never arrived', text());
}

// ── A run that ended in this dialog is the earlier run for the next attempt ──
{
  await openOn(idle);
  answers['chat-pull-start'] = () => ({ ok: true, pull: run('running', 'f1', { receivedBytes: 10, totalBytes: 100 }) });
  await click('Bring back');
  const failedRun = run('failed', 'f1', { canCancel: false, result: { ok: false, error: 'Studio PC disconnected while sending the work, 3 times in a row.', text: 'Studio PC disconnected while sending the work, 3 times in a row.' } });
  PP.handleEvent({ type: 'pc-pull', id: 'c1', pull: failedRun });
  await settle();
  ok(/disconnected while sending the work/.test(text()) && !!button('Try again'), 'a pull fails in the dialog: its reason, with Try again', text());
  // Try again, Bring back; that Start never reaches the server, whose last run is the one that just failed.
  await click('Try again');
  await settle();
  answers['chat-pull-start'] = 'drop';
  answers['chat-pull-status'] = () => ({ ok: true, pull: failedRun });
  await click('Bring back');
  await settle();
  ok(text().includes(NOT_RECEIVED) && !/disconnected while sending/.test(text()), 'the failure of a moment ago is not shown as the new attempt\'s: the request never arrived', text());
}

// ── Start gets no answer, and the status gets none either: it is asked again until the server says ──
{
  await openOn({ ok: true, pull: done('old', 'Brought back 9 files.') });
  answers['chat-pull-start'] = 'drop';
  answers['chat-pull-status'] = 'drop';
  await click('Bring back');
  await settle();
  ok(/Starting/.test(text()) && !text().includes(NOT_RECEIVED) && !/Brought back/.test(text()), 'no answer to Start nor to the status: no verdict yet, the bar waits', text());
  const asked = sent.filter(b => b.action === 'chat-pull-status').length;
  await sleep(250);   // more than "4 seconds" of the dialog's clock, twice over
  ok(sent.filter(b => b.action === 'chat-pull-status').length > asked && /Starting/.test(text()), 'the status is asked again while there is no answer', String(sent.filter(b => b.action === 'chat-pull-status').length - asked));
  // The connection is back; the server still knows only the earlier run.
  answers['chat-pull-status'] = () => ({ ok: true, pull: done('old', 'Brought back 9 files.') });
  await sleep(250);
  ok(text().includes(NOT_RECEIVED) && !!button('Try again') && !/Brought back 9 files/.test(text()), 'once it answers with only the earlier run: the request never arrived, with Try again', text());
  const after = sent.filter(b => b.action === 'chat-pull-status').length;
  await sleep(200);
  ok(sent.filter(b => b.action === 'chat-pull-status').length === after, 'and the asking stops', String(sent.filter(b => b.action === 'chat-pull-status').length - after));

  // The same outage, but the pull did start: back, the bar is picked up where it is.
  await openOn(idle);
  answers['chat-pull-start'] = 'drop';
  answers['chat-pull-status'] = 'drop';
  await click('Bring back');
  await settle();
  answers['chat-pull-status'] = () => ({ ok: true, pull: run('running', 'late', { receivedBytes: 3145728, totalBytes: 4054726, files: 1 }) });
  await sleep(250);
  ok(/3\.0 MB of 3\.9 MB/.test(text()) && !!button('Cancel'), 'once it answers with a pull that is running: progress, with Cancel', text());
  PP.close();
}

// ── A pull that is going when the dialog opens: the bar at once (unchanged) ──
{
  await openOn({ ok: true, pull: run('running', 'g1', { receivedBytes: 2097152, totalBytes: 4054726, files: 37 }) });
  ok(/2\.0 MB of 3\.9 MB/.test(text()) && !sent.some(b => b.action === 'chat-pull-preview'), 'opened mid-pull: progress at once, no preview asked', text());
  PP.close();
}

// ── The PC chip shows a pull under way (pc.pulling), on the main page and on /chat/<id> ──
{
  const html = readFileSync(join(root, 'src', 'webapp-html.js'), 'utf8');
  const page = readFileSync(join(root, 'src', 'chat-page.js'), 'utf8');
  const pageJs = readFileSync(join(root, 'app', 'vendor', 'crundi-chat-page.js'), 'utf8');
  ok(/pctag\.className = 'term-pc-tag' \+ \(pc\.online \? '' : ' off'\) \+ \(pc\.pulling \|\| pctag\.dataset\.busy === '1' \? ' busy' : ''\);/.test(html), 'main page: the chip is busy while pc.pulling is true (and while the one-request fallback runs)');
  ok(!/pctag\.classList\.contains\('busy'\) \? ' busy'/.test(html), 'and its busy look no longer feeds on itself (it clears when the pull ends)');
  ok(/pc\.pulling \? '\. Bringing changes back now\. Click: see how far it is'/.test(html), 'its title says a pull is under way and what a click does');
  ok(/\.term-pc-tag\.busy \{[^}]*opacity/.test(html), 'with the busy look the page already has');
  ok(/\(meta\.pc\.pulling \? 'bringing back from ' : 'on '\) \+ meta\.pc\.name/.test(pageJs), 'chat page: the line under the title says "bringing back from <PC>" (at any width, before what a phone cuts off)');
  ok(/var busy = on && !!meta\.pc\.pulling;/.test(pageJs) && /rowText\('pull', busy \? 'Bringing changes back from ' \+ \(meta\.pc\.name \|\| 'the PC'\) \+ ': see how far it is'/.test(pageJs) && page.includes("act: 'pull'") && !page.includes('id="cp-pc"'), 'chat page: the "Bring changes back" row of the "…" list (phase 2: no header button) says a pull is under way, and opens the dialog to see how far it is');
}

console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
