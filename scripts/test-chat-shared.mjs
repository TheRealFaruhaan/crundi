#!/usr/bin/env node
/**
 * test-chat-shared.mjs — the chat panel's pure shared pieces (docs/build/redesign-3.md, 1.1 and 6.1, T-W0).
 *
 * CrundiDS.dayLabel, CrundiDS.lineDiff and CrundiDS.uploadError (app/vendor/crundi-ds.js, loaded as the page
 * loads it, in a vm context) against every case of their fixtures, scripts/fixtures/chat-days.json, chat-diff.json
 * and upload-error.json. Android's ChatDaysTest, ChatDiffTest and UploadWordsTest read the same cases from their
 * copies under android/app/src/test/resources/, which must be the same files.
 *
 * Then the rest of 1.1's script on a small stand-in for the DOM: CrundiDS.ic and chatIcon (the set's markup, the
 * sizes and tints, nothing for an unknown name), CrundiDS.ctx (the meter's parts, its words, and that drawing the
 * same values twice writes nothing the second time), pullHint, and the popover's calls.
 *
 * No browser, no server. Files are read with their line endings normalised, so a Windows checkout passes. The
 * day cases are local times, so they hold in whatever zone the test runs.
 *
 * Run: node scripts/test-chat-shared.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

// ─── A stand-in for the page: enough DOM for the script to load and for a meter to be drawn ───

let writes = 0;
class FakeStyle {
  constructor() { this._v = {}; return new Proxy(this, { set: (t, k, v) => { writes++; t._v[k] = String(v); return true; }, get: (t, k) => (k in t ? t[k] : t._v[k] || '') }); }
}
class FakeEl {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this._text = ''; this._cls = ''; this._hidden = false; this.attrs = {}; this.style = new FakeStyle(); }
  get className() { return this._cls; }
  set className(v) { writes++; this._cls = String(v); }
  get classList() {
    const el = this;
    const list = () => el._cls.split(/\s+/).filter(Boolean);
    return {
      contains: (c) => list().includes(c),
      add: (c) => { if (!list().includes(c)) { writes++; el._cls = [...list(), c].join(' '); } },
      remove: (c) => { if (list().includes(c)) { writes++; el._cls = list().filter((x) => x !== c).join(' '); } },
      toggle: (c, on) => { const has = list().includes(c); const want = on === undefined ? !has : !!on; if (want !== has) { writes++; el._cls = want ? [...list(), c].join(' ') : list().filter((x) => x !== c).join(' '); } return want; },
    };
  }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { writes++; this._text = String(v); this.children = []; }
  get hidden() { return this._hidden; }
  set hidden(v) { writes++; this._hidden = !!v; }
  get firstChild() { return this.children[0] || null; }
  appendChild(c) { writes++; if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; }
  removeChild(c) { writes++; this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute(k, v) { writes++; this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { writes++; delete this.attrs[k]; }
  addEventListener() {}
  removeEventListener() {}
  one(cls) { const walk = (e) => { for (const c of e.children) { if (c.classList.contains(cls)) return c; const d = walk(c); if (d) return d; } return null; }; return walk(this); }
}
const clocks = [];
const fakeDocument = { addEventListener() {}, removeEventListener() {}, createElement: (t) => new FakeEl(t), documentElement: new FakeEl('html'), body: new FakeEl('body') };
const fakeWindow = {
  addEventListener() {}, removeEventListener() {},
  matchMedia: () => ({ matches: false }),
  setTimeout: () => 0, clearTimeout() {},
  setInterval: (f, ms) => { clocks.push(ms); return 0; },
  requestAnimationFrame: () => { clocks.push('raf'); return 0; },
};
const context = vm.createContext({ window: fakeWindow, document: fakeDocument, Date, Math, Number, String, Array, Object, Promise, isFinite, Uint32Array, console });
vm.runInContext(read('app', 'vendor', 'crundi-ds.js'), context, { filename: 'crundi-ds.js' });
const DS = fakeWindow.CrundiDS;
const CALLS = ['ic', 'chatIcon', 'dayLabel', 'lineDiff', 'uploadError', 'ctx', 'pullHint', 'openPop', 'closePop', 'popOpen'];
ok(!!DS && CALLS.every((f) => typeof DS[f] === 'function'), 'the shared script offers phase 3\'s calls: ' + CALLS.join(', '));
ok(clocks.length === 0, 'loading it starts no interval and no frame loop');

// ─── The three fixtures, and Android's copies ───

const fixture = (name) => {
  const text = read('scripts', 'fixtures', name);
  let android = '';
  try { android = read('android', 'app', 'src', 'test', 'resources', name); } catch { /* missing: the check below fails */ }
  ok(text === android, `Android's copy of ${name} (android/app/src/test/resources/${name}) is the same file`);
  return JSON.parse(text);
};

// Day markers. now and at are local "YYYY-MM-DD HH:MM", read in this process's zone, as Android reads them in its own.
const local = (s) => { const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(s); return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime(); };
{
  const fx = fixture('chat-days.json');
  ok(fx.cases.length >= 12, `chat-days.json has the cases of D17 (${fx.cases.length})`);
  const labels = fx.cases.map((c) => c.label);
  ok(['Today', 'Yesterday', 'Monday', 'Thursday', 'Wed 9 Dec', '14 Dec 2025'].every((w) => labels.includes(w)), 'they cover Today, Yesterday, a weekday, a date this year and a date with its year');
  const wrong = fx.cases.filter((c) => DS.dayLabel(local(c.at), local(c.now)) !== c.label);
  ok(wrong.length === 0, 'CrundiDS.dayLabel gives every case\'s label' + (wrong.length ? ': ' + wrong.map((c) => c.name + ' → ' + JSON.stringify(DS.dayLabel(local(c.at), local(c.now))) + ', not ' + JSON.stringify(c.label)).join('; ') : ''));
  ok(DS.dayLabel(null, Date.now()) === '' && DS.dayLabel('not a time', Date.now()) === '' && DS.dayLabel(Date.now()) === 'Today', 'a time that is not one gives nothing, and now left out is the clock');
}

// Line diffs.
{
  const fx = fixture('chat-diff.json');
  ok(fx.cases.length >= 15, `chat-diff.json has the cases of D22 (${fx.cases.length})`);
  const wrong = fx.cases.filter((c) => {
    const r = DS.lineDiff(c.a, c.b, c.max === undefined ? undefined : { max: c.max });
    return JSON.stringify({ lines: r.lines, add: r.add, del: r.del, total: r.total, more: r.more }) !== JSON.stringify({ lines: c.lines, add: c.add, del: c.del, total: c.total, more: c.more });
  });
  ok(wrong.length === 0, 'CrundiDS.lineDiff gives every case\'s lines, counts and what is left out' + (wrong.length ? ': ' + wrong.map((c) => c.name).join('; ') : ''));
  const big = fx.cases.find((c) => /million/.test(c.name));
  ok(!!big && big.del === 1001 && big.add === 1000, 'past a million cells it removes everything, then adds everything (no common line is looked for)');
  const t0 = Date.now();
  const many = Array.from({ length: 1000 }, (_, i) => 'line ' + i).join('\n');
  const r = DS.lineDiff(many, many.replace('line 500', 'line five hundred'), {});
  ok(r.add === 1 && r.del === 1 && r.lines.length === 400 && r.more === r.total - 400 && Date.now() - t0 < 2000, 'a thousand lines with one changed: one each way, the first 400 lines shown, quickly');
}

// The upload error's line.
{
  const fx = fixture('upload-error.json');
  ok(fx.cases.length >= 15, `upload-error.json has the causes of 3.3.6 (${fx.cases.length})`);
  const wrong = fx.cases.filter((c) => DS.uploadError(c.file, c.err) !== c.line);
  ok(wrong.length === 0, 'CrundiDS.uploadError gives every case\'s line' + (wrong.length ? ': ' + wrong.map((c) => c.name + ' → ' + DS.uploadError(c.file, c.err)).join('; ') : ''));
  // The web's own case (Android's answers always carry a status): the server answered { ok: false } with no words.
  ok(DS.uploadError('a.png', { status: 0, message: '', answered: true }) === 'Could not upload a.png: the server refused it'
    && DS.uploadError('a.png', { status: 0, message: '' }) === 'Could not upload a.png: the server cannot be reached. Check the connection and try again',
    'an answer with no words and no status is the server refusing it, not "cannot be reached" (F47)');
  const lines = fx.cases.map((c) => c.line);
  ok(lines.includes('Could not upload Screenshot.jpg: the server had a problem (520). Try again')
    && lines.includes('Could not upload Screenshot.jpg: the server cannot be reached. Check the connection and try again')
    && lines.includes('Could not upload video.mp4: the file is too large for the server')
    && lines.includes('Could not upload Screenshot.jpg: you are signed out. Sign in again')
    && lines.includes('Could not upload Screenshot.jpg: this chat has no project'),
    'the table\'s words, each said once');
  ok(lines.every((l) => (l.match(/Could not upload/g) || []).length === 1 && !/\.$/.test(l)), 'no line says its reason twice or ends in a full stop');
  ok(DS.uploadError('a.png', 520) === fx.cases[0].line.replace('Screenshot.jpg', 'a.png') && DS.uploadError('a.png', 'File type not allowed. Only pictures.') === 'Could not upload a.png: file type not allowed'
    && DS.uploadError('a.png', Object.assign(new TypeError('Failed to fetch'))) === 'Could not upload a.png: the server cannot be reached. Check the connection and try again',
    'it also takes a bare status, the server\'s words alone, or the Error fetch threw');
  const gone = DS.unreached(new TypeError('Failed to fetch')), quit = Object.assign(new Error('stopped'), { name: 'AbortError' });
  ok(gone.name === 'TypeError' && gone.offline === true && gone.message === 'The server cannot be reached. Check the connection and try again.' && DS.unreached(quit) === quit
    && DS.uploadError('a.png', gone.message) === 'Could not upload a.png: the server cannot be reached. Check the connection and try again',
    'a fetch that did not reach the server is said in our words, never the browser\'s; one that was stopped stays as it is');
  ok(/\}, err => \{ throw CrundiDS\.unreached\(err\); \}\);/.test(read('src', 'webapp-html.js')) && /\}, function \(err\) \{ throw window\.CrundiDS\.unreached\(err\); \}\);/.test(read('app', 'vendor', 'crundi-chat-page.js')),
    'both pages\' apiFetch throw it');
  ok(DS.uploadError('a.png', { ok: false }) === 'Could not upload a.png: the server refused it'
    && DS.uploadError('a.png', { ok: false, status: 400 }) === 'Could not upload a.png: the server refused it (400)'
    && DS.uploadError('a.png', {}) === 'Could not upload a.png: the server cannot be reached. Check the connection and try again',
    'an answer with no words and no status reads as refused, never "cannot be reached": the server did answer (F47)');
}

// ─── Icons ───
{
  const html = read('src', 'webapp-html.js');
  const start = html.indexOf('const ICON_PATHS = {');
  const body = html.slice(start, html.indexOf('\n    };', start));
  const icons = {};
  for (const m of body.matchAll(/^\s*(?:'([^']+)'|([A-Za-z0-9_-]+)):\s*'([^']*)',?\s*$/gm)) icons[m[1] || m[2]] = m[3];
  fakeWindow.CRUNDI_ICONS = icons;
  const NEW = ['aside', 'alert-triangle', 'circle', 'check-square', 'slash', 'corner-down-left', 'chevron-up', 'code',
    'bug', 'rocket', 'flask', 'book', 'pen-tool', 'database', 'tag', 'cpu', 'cloud', 'package', 'tool', 'lightbulb', 'dollar-sign', 'shopping-bag', 'home', 'heart', 'smile', 'gamepad', 'calendar', 'users', 'star', 'flag'];
  const lacking = NEW.filter((n) => !icons[n]);
  ok(lacking.length === 0, 'ICON_PATHS has every icon 1.2 adds' + (lacking.length ? ': ' + lacking.join(', ') : ''));
  // Android's generator draws path, line, polyline, polygon, circle and rect, nothing else (android/tools/gen-icons.mjs).
  const odd = NEW.filter((n) => icons[n] && /<(?!\/?(?:path|line|polyline|polygon|circle|rect)\b)[a-z]/i.test(icons[n]));
  ok(odd.length === 0, 'each is drawn with the shapes Android\'s generator reads' + (odd.length ? ': ' + odd.join(', ') : ''));
  const extra = JSON.parse(read('android', 'tools', 'icons-extra.json'));
  const differ = NEW.filter((n) => extra[n] && extra[n] !== icons[n]);
  ok(differ.length === 0, 'where Android\'s extra set had one of them, the drawing is the same' + (differ.length ? ': ' + differ.join(', ') : ''));
  ok(DS.ic('check') === '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + icons.check + '</svg>'
    && DS.ic('check', 'ds-mi__tick').startsWith('<svg class="ic ds-mi__tick" ') && DS.ic('check', '"><x') .startsWith('<svg class="ic x" ') && DS.ic('no-such-icon') === '' && DS.ic('constructor') === '',
    'CrundiDS.ic writes the page\'s own ic() markup, a class it is given made safe, and nothing for a name the set does not have');
  ok(DS.chatIcon({ name: 'rocket' }) === '<span class="ds-chic ds-chic--15">' + DS.ic('rocket') + '</span>' && DS.chatIcon({ name: 'rocket' }, 13).includes('ds-chic--13') && DS.chatIcon({ name: 'rocket' }, 20).includes('ds-chic--20')
    && DS.chatIcon({ name: 'rocket', color: 'teal' }, 15).includes('ds-chic--teal') && DS.chatIcon({ name: 'rocket', color: '#F472B6' }).includes('ds-chic--rose') && !DS.chatIcon({ name: 'rocket', color: 'red;x' }).includes('style')
    && DS.chatIcon(null) === '' && DS.chatIcon({ name: '' }) === '' && DS.chatIcon({ name: 'no-such-icon' }) === '',
    'CrundiDS.chatIcon draws a chat\'s icon at 13, 15 or 20 in the text\'s colour (a tint only by its name or value), and nothing for no icon');
  ok(DS.pullHint().includes('class="ds-pull"') && DS.pullHint().includes(DS.ic('aside')) && DS.pullHint().includes('pathLength="1"') && DS.pullHint().includes('Pull up for side chat'), 'CrundiDS.pullHint draws the ring round the aside icon and the words');
}

// ─── The context meter ───
{
  const el = new FakeEl('span');
  DS.ctx(el, { tokens: 136000, window: 1000000, compactAt: 400000 });
  const bar = el.one('ds-ctx__bar'), fill = el.one('ds-ctx__fill'), tick = el.one('ds-ctx__tick'), v = el.one('ds-ctx__v');
  ok(el.classList.contains('ds-ctx') && el.classList.contains('is-heavy') && !!bar && !!fill && !!tick && !!v && v.textContent === '136.0k' && fill.style.width === '13.6%' && tick.style.left === '40%' && !tick.hidden && !bar.hidden
    && el.getAttribute('title') === 'Context: 136.0k of 1M, auto-compact at 400k' && el.getAttribute('aria-label') === el.getAttribute('title') && el.classList.contains('ds-ctx'),
    'CrundiDS.ctx: the bar filled to 13.6% (--warn: past 100k), the tick at the auto-compact point, "136.0k", its title "Context: 136.0k of 1M, auto-compact at 400k"');
  const before = writes;
  DS.ctx(el, { tokens: 136000, window: 1000000, compactAt: 400000 });
  ok(writes === before, 'drawing the same values again writes nothing');
  DS.ctx(el, { tokens: 136040, window: 1000000, compactAt: 400000 });
  ok(writes - before <= 1 && v.textContent === '136.0k', 'a change that the figure does not show writes only the fill\'s width');
  DS.ctx(el, { tokens: 612400, window: 1000000, compactAt: 400000 });
  ok(el.classList.contains('is-heavy') && v.textContent === '612.4k', 'past 100k the fill takes the warning colour (is-heavy)');
  DS.ctx(el, { tokens: 99000, window: 1000000, compactAt: 400000 });
  ok(!el.classList.contains('is-heavy') && v.textContent === '99.0k', 'at 100k or under it does not');
  DS.ctx(el, { tokens: 1200000, window: 1000000 });
  ok(fill.style.width === '100%' && tick.hidden && v.textContent === '1.2M', 'over the window it is full, and with no auto-compact point there is no tick');
  DS.ctx(el, { tokens: 52300 });
  ok(bar.hidden && v.textContent === '52.3k' && el.getAttribute('title') === 'Context: 52.3k', 'no window known: the figure alone');
  DS.ctx(el, {});
  ok(el.hidden, 'nothing known: the meter is hidden');
  const long = new FakeEl('span');
  DS.ctx(long, { tokens: 136000, window: 1000000, compactAt: 400000, long: true });
  ok(long.classList.contains('ds-ctx--long') && long.one('ds-ctx__v').textContent === '136.0k of 1M', 'in a sheet row (long): "136.0k of 1M"');
  DS.ctx(long, { tokens: 90000, window: 200000, compactAt: 167000, long: true });
  ok(long.one('ds-ctx__v').textContent === '90.0k of 200k' && long.getAttribute('title') === 'Context: 90.0k of 200k, auto-compact at 167k', 'a 200k window: "90.0k of 200k", auto-compact at 167k');
  // The figures as Android's DsContext writes them (used: "850", "136.0k", "1.2M"; size: "1M", "1.5M", "400k").
  const F = DS.ctxFigures;
  const used = [[0, '0'], [850, '850'], [999, '999'], [1000, '1.0k'], [52300, '52.3k'], [136000, '136.0k'], [999949, '999.9k'], [1000000, '1.0M'], [1200000, '1.2M'], [1500000, '1.5M']];
  const size = [[0, '0'], [850, '850'], [1000, '1k'], [167000, '167k'], [200000, '200k'], [400000, '400k'], [999600, '1000k'], [1000000, '1M'], [1500000, '1.5M'], [2000000, '2M']];
  const badU = used.filter(([n, w]) => F.used(n) !== w), badS = size.filter(([n, w]) => F.size(n) !== w);
  ok(!!F && badU.length === 0 && badS.length === 0, 'the meter\'s figures match Android\'s DsContext: 850, 136.0k, 1.2M; a window 1M, 1.5M, 400k'
    + (badU.length || badS.length ? ': ' + badU.concat(badS).map(([n, w]) => n + ' -> ' + (badU.some((x) => x[0] === n) ? F.used(n) : F.size(n)) + ' (want ' + w + ')').join(', ') : ''));
  const big = new FakeEl('span');
  DS.ctx(big, { tokens: 850, window: 1500000, compactAt: 1200000, long: true });
  ok(big.one('ds-ctx__v').textContent === '850 of 1.5M' && big.getAttribute('title') === 'Context: 850 of 1.5M, auto-compact at 1.2M', 'a 1.5M window: "850 of 1.5M", auto-compact at 1.2M');
}

// ─── The popover's calls, on a page with no layer open ───
{
  ok(DS.popOpen(new FakeEl('div')) === false, 'popOpen is false for a popover that is not open');
  let threw = false;
  try { DS.closePop(); DS.openPop(null, null); } catch { threw = true; }
  ok(!threw, 'closing with nothing open, or opening nothing, does nothing');
  const src = read('app', 'vendor', 'crundi-ds.js');
  ok(/kind: 'pop'/.test(src) && /layer\.kind === 'sheet' \|\| layer\.kind === 'pop'\) && e\.key === 'Tab'/.test(src) && /else if \(layer\.kind === 'pop'\) closePop\(\);/.test(src),
    'a popover is a layer of its own: Tab stays in it and Esc closes it');
  ok(/var asSheet = typeof opts\.sheet === 'boolean' \? opts\.sheet : onPhone\(\);/.test(src) && /pop\.classList\.toggle\('ds-pop--sheet', asSheet\);/.test(src), 'on a phone it opens as a bottom sheet with the same parts');
  ok(/for \(var i = layers\.indexOf\(layer\); i < layers\.length; i\+\+\) if \(layers\[i\]\.el\.contains\(e\.target\)\) return;/.test(src), 'a press outside it closes it, but not a press in a menu opened over it');
  ok(/var SWIPE_AT = 80;/.test(src) && /if \(e\.pointerType !== 'touch' \|\| swipe\) return;/.test(src) && /var x = s\.el\.querySelector\('\.ds-alert__x'\);/.test(src) && /swipeListen\(true\);/.test(src),
    'an alert line goes with a finger\'s sideways drag over 80 px, by pressing its own Dismiss; the move listener is on the page only during the drag');
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
