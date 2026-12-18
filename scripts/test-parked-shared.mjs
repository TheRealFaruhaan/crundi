#!/usr/bin/env node
/**
 * test-parked-shared.mjs — the sessions phase's shared pieces (docs/build/redesign-4.md, 1.1, 1.2 and 6.1, W0).
 *
 * CrundiDS.gaugeModel and CrundiDS.parkedModel (app/vendor/crundi-ds.js, loaded as the page loads it, in a vm
 * context) against every case of scripts/fixtures/token-gauge.json and parked-card.json. Android's DsGaugeTest and
 * ParkedCardModelTest read the same cases from their copies under android/app/src/test/resources/, which must be
 * the same files.
 *
 * Then the drawing on a small stand-in for the DOM: CrundiDS.gauge (cells, warn cells, the two ticks at their
 * shares, the head, the title; drawing the same values twice writes nothing), CrundiDS.parkedCard (the rows, the
 * button order and the one primary, never indigo, Mini's hooks of D9, busy and failed, a click reaching on.act) and
 * CrundiDS.peekStrip. Nothing runs on a clock.
 *
 * No browser, no server. Files are read with their line endings normalised, so a Windows checkout passes. The
 * card's times are local, so they hold in whatever zone the test runs.
 *
 * Run: node scripts/test-parked-shared.mjs
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

// ─── A stand-in for the page ───

let writes = 0;
class El {
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this._text = ''; this._cls = ''; this._hidden = false; this.attrs = {}; this.style = {}; this.listeners = {}; }
  get className() { return this._cls; }
  set className(v) { writes++; this._cls = String(v); }
  get classList() {
    const el = this;
    const list = () => el._cls.split(/\s+/).filter(Boolean);
    return {
      contains: (c) => list().includes(c),
      toggle: (c, on) => { const has = list().includes(c); const want = on === undefined ? !has : !!on; if (want !== has) { writes++; el._cls = want ? [...list(), c].join(' ') : list().filter((x) => x !== c).join(' '); } return want; },
    };
  }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { writes++; this._text = String(v); this.children = []; }
  get hidden() { return this._hidden; }
  set hidden(v) { writes++; this._hidden = !!v; }
  get firstChild() { return this.children[0] || null; }
  get lastChild() { return this.children[this.children.length - 1] || null; }
  get disabled() { return 'disabled' in this.attrs; }
  appendChild(c) { writes++; if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; }
  removeChild(c) { writes++; this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute(k, v) { writes++; if (k === 'class') this._cls = String(v); else this.attrs[k] = String(v); }
  getAttribute(k) { return k === 'class' ? this._cls : k in this.attrs ? this.attrs[k] : null; }
  removeAttribute(k) { writes++; delete this.attrs[k]; }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  removeEventListener() {}
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  closest(sel) { const m = /^\[([\w-]+)\]$/.exec(sel); for (let x = this; x; x = x.parentNode) if (m && x.attrs && m[1] in x.attrs) return x; return null; }
  all(pred) { const out = []; const walk = (e) => { for (const c of e.children) { if (pred(c)) out.push(c); walk(c); } }; walk(this); return out; }
  cls(c) { return this.all((e) => e.classList.contains(c)); }
  one(c) { return this.cls(c)[0] || null; }
}
const clocks = [];
const doc = { addEventListener() {}, removeEventListener() {}, createElement: (t) => new El(t), createElementNS: (ns, t) => new El(t), documentElement: new El('html'), body: new El('body') };
const win = {
  addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }),
  setTimeout: () => 0, clearTimeout() {},
  setInterval: (f, ms) => { clocks.push(ms); return 0; },
  requestAnimationFrame: () => { clocks.push('raf'); return 0; },
  CRUNDI_ICONS: { play: '<polygon points="6 4 20 12 6 20 6 4"/>', eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>', 'eye-off': '<path d="M1 1L23 23"/>', plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>', x: '<path d="M18 6L6 18M6 6l12 12"/>', 'alert-triangle': '<line x1="12" y1="9" x2="12" y2="13"/>' },
};
vm.runInContext(read('app', 'vendor', 'crundi-ds.js'), vm.createContext({ window: win, document: doc, Date, Math, Number, String, Array, Object, Promise, isFinite, Uint32Array, console }), { filename: 'crundi-ds.js' });
const DS = win.CrundiDS;
const CALLS = ['gauge', 'gaugeModel', 'parkedModel', 'parkedCard', 'peekStrip'];
ok(!!DS && CALLS.every((f) => typeof DS[f] === 'function'), 'the shared script offers phase 4\'s calls: ' + CALLS.join(', '));

// ─── The two fixtures, and Android's copies ───

const fixture = (name) => {
  const text = read('scripts', 'fixtures', name);
  let android = '';
  try { android = read('android', 'app', 'src', 'test', 'resources', name); } catch { /* missing: the check below fails */ }
  ok(text === android, `Android's copy of ${name} (android/app/src/test/resources/${name}) is the same file`);
  return JSON.parse(text);
};
const local = (s) => {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)(?::(\d\d))?$/.exec(s);
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

{
  const fx = fixture('token-gauge.json');
  ok(fx.cases.length >= 15, `token-gauge.json has the cases of 1.1 (${fx.cases.length})`);
  const wrong = fx.cases.filter((c) => !same(DS.gaugeModel(c.in), c.out));
  ok(wrong.length === 0, 'CrundiDS.gaugeModel gives every case' + (wrong.length ? ': ' + wrong.map((c) => c.name + ' → ' + JSON.stringify(DS.gaugeModel(c.in))).join('; ') : ''));
  const by = (n) => fx.cases.find((c) => c.name.startsWith(n)).out;
  ok(by('123.9k of 1M').sentence === '123.9k tokens of 1M, Opus 5.5. Long from 100k. Auto-compact at 367k' && by('123.9k of 1M').on === 5 && by('123.9k of 1M').warn === 1,
    '123.9k of 1M: five cells, the fifth warn, and the design\'s sentence');
  ok(by('exactly 100k').warn === 0 && by('over the window').on === 40 && by('the auto-compact point over').tickAc === null && by('a window under 100k').tick100 === null,
    'exactly 100k has no warn cell; over the window all 40 fill; a tick past the window is not drawn');
  const free = by('unknown model, 1.2M');
  ok(free.free && free.cells === 120 && free.warn === 110 && free.of === '' && free.tickAc === null && by('unknown model, 9k').cells === 1, 'unknown model: one cell per 10k with no limit, warn past the tenth, no "of", no auto-compact tick');
}

{
  const fx = fixture('parked-card.json');
  ok(fx.cases.length >= 15, `parked-card.json has the rows of 1.2 (${fx.cases.length})`);
  const at = (v) => (typeof v === 'string' ? local(v) : v);
  const wrong = fx.cases.filter((c) => !same(DS.parkedModel({ ...c.row, parkedAt: at(c.row.parkedAt) }, local(fx.now)), c.out));
  ok(wrong.length === 0, 'CrundiDS.parkedModel gives every case' + (wrong.length ? ': ' + wrong.map((c) => c.name + ' → ' + JSON.stringify(DS.parkedModel({ ...c.row, parkedAt: at(c.row.parkedAt) }, local(fx.now)))).join('; ') : ''));
  const outs = fx.cases.map((c) => c.out);
  ok(['Closed while idle', 'Closed', 'Closed when Crundi restarted'].every((w) => outs.some((o) => o.why === w)) && ['chat', 'terminal', 'shell'].every((k) => outs.some((o) => o.kind === k)),
    'every reason and every kind is covered');
  ok(outs.every((o) => !/\.$/.test(o.what)) && outs.every((o) => !/Asleep|Waking/.test(JSON.stringify(o))), 'what Resume does is one line with no full stop; no "Asleep" or "Waking" (O5)');
  const old = fx.cases.find((c) => /O2/.test(c.name)).out;
  ok(old.long === '' && old.primary === 'resume' && old.note === '', 'a chat long only by age is not long: Resume is primary and there is no note (O2, size only)');
  const long = fx.cases.find((c) => /Compact and resume primary/.test(c.name)).out;
  ok(long.primary === 'compact' && same(long.actions, ['resume', 'compact', 'new']) && long.lead + long.note === 'A long conversation. Resuming reloads all of it on every turn. Compacting summarises it once, so later turns stay small.',
    'a long chat: Compact and resume primary, the three actions, the design\'s note');
  const term = fx.cases.find((c) => /terminal with a long/.test(c.name)).out;
  ok(term.primary === 'resume' && same(term.actions, ['resume', 'new']) && !term.peek && !/Compacting/.test(term.note), 'a Claude terminal cannot compact on resume: Resume and New session, no Peek, a note without compacting');
}

// ─── Drawing the gauge ───

{
  const el = new El('div');
  DS.gauge(el, { tokens: 123900, window: 1000000, compactAt: 367000, modelName: 'Opus 5.5' });
  const cells = el.cls('ds-gauge__cell');
  const ticks = el.cls('ds-gauge__tick');
  ok(el.classList.contains('ds-gauge') && el.getAttribute('role') === 'img' && el.getAttribute('title') === '123.9k tokens of 1M, Opus 5.5. Long from 100k. Auto-compact at 367k' && el.getAttribute('aria-label') === el.getAttribute('title'),
    'gauge: ds-gauge, an image whose title and label are the sentence');
  ok(cells.length === 40 && cells.filter((c) => c.classList.contains('is-on')).length === 5 && cells.filter((c) => c.classList.contains('is-warn')).length === 1 && cells[4].classList.contains('is-warn'),
    'gauge: 40 cells, five filled, the fifth (100k to 125k) warn');
  ok(ticks.length === 2 && ticks[0].style.left === '10%' && ticks[1].style.left === '36.7%' && ticks[1].classList.contains('ds-gauge__tick--ac') && !ticks[0].hidden && !ticks[1].hidden,
    'gauge: the 100k tick at 10% and the auto-compact tick (ds-gauge__tick--ac) at 36.7%');
  ok(el.one('ds-gauge__n').textContent === '123.9k' && el.one('ds-gauge__u').textContent === 'tokens' && el.one('ds-gauge__of').textContent === 'of 1M, Opus 5.5', 'gauge: the head "123.9k tokens", "of 1M, Opus 5.5"');
  writes = 0;
  DS.gauge(el, { tokens: 123900, window: 1000000, compactAt: 367000, modelName: 'Opus 5.5' });
  ok(writes === 0, 'gauge: drawn again with the same values it writes nothing');
  DS.gauge(el, { tokens: 260000, window: 1000000, compactAt: 0, modelName: 'Opus 5.5' });
  ok(el.cls('ds-gauge__cell').length === 40 && el.cls('ds-gauge__cell').filter((c) => c.classList.contains('is-on')).length === 11 && el.cls('ds-gauge__tick')[1].hidden, 'gauge: new values change only what changed; no point, no second tick');
  DS.gauge(el, { tokens: 123900 });
  ok(el.classList.contains('ds-gauge--free') && el.cls('ds-gauge__cell').length === 13 && el.cls('ds-gauge__tick')[0].style.left === '25%' && el.cls('ds-gauge__of')[0].hidden, 'gauge: unknown model, 13 free cells, the 100k tick after the tenth, no "of"');
  const row = new El('div');
  DS.gauge(row, { tokens: 123900, window: 1000000, compactAt: 367000, mode: 'row' });
  ok(row.classList.contains('ds-gauge--row') && !row.one('ds-gauge__head'), 'gauge: the row form has no head');
}

// ─── Drawing the parked card ───

{
  const NOW = local('2026-12-18 12:00');
  const longRow = { paneKind: 'ui', hasSession: true, reason: 'idle', parkedAt: local('2026-12-17 08:00'), gauge: { tokens: 123900, model: 'claude-opus-5-5', modelName: 'Opus 5.5', window: 1000000, compactAt: 367000 }, long: { tokens: true, age: true }, heavy: true, tokens: 123900 };
  const m = DS.parkedModel(longRow, NOW);
  const el = new El('div');
  const got = [];
  DS.parkedCard(el, m, { act: (mode) => got.push(mode), peek: () => got.push('peek') });
  const btns = el.all((e) => e.tagName === 'BUTTON' && e.getAttribute('data-pk') && e.getAttribute('data-pk') !== 'dismiss');
  const acts = btns.map((b) => b.getAttribute('data-pk'));
  ok(el.classList.contains('ds-card') && el.classList.contains('ds-pk') && el.classList.contains('pk-veil'), 'card: a ds-card ds-pk, and Mini\'s pk-veil (D9)');
  ok(el.one('ds-dot--parked') && el.one('ds-pk__why').textContent === 'Closed while idle' && el.one('ds-pk__when').textContent === 'yesterday' && el.one('ds-pk__what').textContent === 'Resume picks up this conversation',
    'card: the hollow dot, why, when and what Resume does');
  ok(el.one('ds-pk__why').getAttribute('title') === 'Closed while idle, yesterday', 'card: the why\'s tooltip carries the when too, so a when that gives way stays reachable');
  ok(same(acts, ['peek', 'resume', 'compact', 'new']), 'card: Peek in the head, then Resume, Compact and resume, New session in that order');
  { const g = el.one('ds-pk__gauge'); const css = read('src/design-system/ds.css');
    const fold = (/@container ds-pk \(max-height: 209px\)\s*\{([\s\S]*?)\n\}/.exec(css) || [])[1] || '';
    ok(g && g.classList.contains('ds-gauge') && g.children.some((c) => c.classList.contains('ds-gauge__head')) && /\.ds-pk__gauge > \.ds-gauge__head \{ display: none; \}/.test(fold),
      'card: the gauge is drawn on ds-pk__gauge itself, and the 210 fold hides its head there (D11)'); }
  const primary = btns.filter((b) => b.classList.contains('ds-btn--primary'));
  ok(primary.length === 1 && primary[0].getAttribute('data-pk') === 'compact', 'card: one primary, Compact and resume for a long chat');
  { const nb = btns.find((b) => b.getAttribute('data-pk') === 'new'); const sv = nb && nb.children.find((c) => c.tagName === 'SVG');
    ok(sv && sv.children.length === 2 && sv.children.every((l) => l.tagName === 'LINE' && l.attrs.x1 && l.attrs.y2), 'card: icons keep shapes whose attributes have digits (plus: two lines with x1..y2)'); }
  ok(btns.find((b) => b.getAttribute('data-pk') === 'resume').classList.contains('pk-resume') && btns.find((b) => b.getAttribute('data-pk') === 'compact').classList.contains('pk-alt')
    && btns.find((b) => b.getAttribute('data-pk') === 'compact').getAttribute('data-mode') === 'compact', 'card: Mini\'s hooks, pk-resume and pk-alt[data-mode="compact"] (D9)');
  ok(btns.every((b) => b.classList.contains('ds-btn') && b.classList.contains('ds-btn--sm')) && !JSON.stringify(el.all(() => true).map((e) => e._cls)).includes('accent'), 'card: shared small buttons, nothing indigo (T10)');
  ok(el.one('ds-pk__lead').textContent === 'A long conversation' && el.one('ds-gauge').getAttribute('title').startsWith('123.9k tokens of 1M'), 'card: the note\'s first words apart (--warn) and the gauge');
  ok(el.one('ds-pk__alert').hidden, 'card: no alert line at rest');
  const fire = (b) => el.listeners.click.forEach((f) => f.call(el, { target: b }));
  fire(btns.find((b) => b.getAttribute('data-pk') === 'compact').children.find((c) => c.classList.contains('ds-pk__bt')));
  fire(btns.find((b) => b.getAttribute('data-pk') === 'peek'));
  ok(same(got, ['compact', 'peek']), 'card: a press reaches on.act(mode) and on.peek');
  writes = 0;
  DS.parkedCard(el, DS.parkedModel(longRow, NOW), {});
  ok(writes === 0, 'card: drawn again with the same model it writes nothing');
  DS.parkedCard(el, { ...m, busy: 'compact' }, {});
  const b2 = el.all((e) => e.tagName === 'BUTTON' && e.getAttribute('data-pk'));
  const pressed = b2.find((b) => b.getAttribute('data-pk') === 'compact');
  ok(pressed.getAttribute('aria-busy') === 'true' && pressed.one('ds-pk__bt').textContent === 'Compacting…' && pressed.one('ds-spin')
    && b2.filter((b) => b !== pressed && b.getAttribute('data-pk') !== 'dismiss').every((b) => b.disabled), 'card busy: the pressed button\'s spinner and "Compacting…", the others dead');
  got.length = 0;
  fire(pressed);
  ok(got.length === 0, 'card busy: a second press does nothing');
  DS.parkedCard(el, { ...m, error: 'Could not resume: the file is gone' }, {});
  ok(!el.one('ds-pk__alert').hidden && el.one('ds-alert__t').textContent === 'Could not resume: the file is gone' && el.all((e) => e.tagName === 'BUTTON').every((b) => !b.disabled && b.getAttribute('aria-busy') === null)
    && el.all((e) => e.getAttribute('data-pk') === 'resume')[0].one('ds-pk__bt').textContent === 'Resume', 'card failed: the buttons back, the server\'s words in the alert line');
  fire(el.all((e) => e.getAttribute('data-pk') === 'dismiss')[0]);
  ok(el.one('ds-pk__alert').hidden, 'card: Dismiss puts the alert line away');

  const shell = new El('div');
  DS.parkedCard(shell, DS.parkedModel({ paneKind: 'terminal', shellOnly: true, reason: 'manual', parkedAt: NOW - 60000 }, NOW), {});
  ok(!shell.one('ds-pk__gauge') && !shell.one('ds-pk__peek') && !shell.one('ds-pk__note') && same(shell.all((e) => e.getAttribute('data-pk') && e.getAttribute('data-pk') !== 'dismiss').map((b) => b.getAttribute('data-pk')), ['resume'])
    && shell.one('pk-resume').classList.contains('ds-btn--primary'), 'card: a shell has no gauge, no Peek, no note, and Resume alone, primary');

  { // Mini's layer on the card's root (pk-veil) stays through a rebuild (a change of shape), and only the card's own go.
    const card = new El('div');
    DS.parkedCard(card, m, {});
    const layer = card.appendChild(new El('div')); layer.className = 'cm-layer';
    DS.parkedCard(card, { ...m, peek: false }, {});
    ok(card.children.includes(layer) && card.cls('ds-pk__head').length === 1 && card.cls('ds-pk__acts').length === 1 && !card.one('ds-pk__peek'),
      'card: a rebuild keeps Mini\'s cm-layer on the root and draws its own children once');
    ok(card.classList.contains('ds'), 'card: in the design system\'s scope (its figures in Geist Mono)');
    const nb = card.all((e) => e.getAttribute('data-pk') === 'new')[0];
    ok(nb.getAttribute('title') === 'New session' && nb.getAttribute('aria-label') === 'New session', 'card: New session is named so when it is the plus alone (under 210)');
  }
  { const css = read('src/design-system/ds.css');
    const fold = (/@container ds-pk \(max-height: 209px\)\s*\{([\s\S]*?)\n\}/.exec(css) || [])[1] || '';
    ok(/\.ds-pk__acts \{[^}]*flex-wrap: nowrap/.test(fold) && /\.ds-pk__new > \.ds-pk__bt \{ display: none; \}/.test(fold), 'the 210 fold keeps the buttons on one row, New session the plus alone (D11)');
    ok(/\.ds-pk__when \{[^}]*flex-wrap: wrap[^}]*overflow: hidden/.test(css) && !/\.ds-pk__when \{[^}]*text-overflow/.test(css), 'the when shows whole or not at all, never cut to an ellipsis');
    ok(/\.ds-pk-strip__hint \{[^}]*flex-wrap: wrap[^}]*overflow: hidden/.test(css), 'the strip\'s hint gives way first and whole');
    ok(/@media \(pointer: coarse\) \{[\s\S]*\n  \.ds-pk__acts, \.ds-pk-strip__hide \{ --ds-reach: 8px; \}\n\}/.test(css) && (css.match(/@media \(pointer: coarse\)/g) || []).length === 1, 'on touch the card\'s and the strip\'s buttons reach 8 further (44 high)');
    ok(/\.ds-pk-host:not\(\.is-peek\) > \.ds-pk-log \.xterm-viewport \{ scrollbar-width: none; \}/.test(css), 'a parked terminal shows no scroll bar either');
    ok(/\.ds-pk__new\.is-lead \{ margin-left: -11px; margin-right: 11px; \}/.test(css) && /new window\.ResizeObserver\(function \(\) \{ pkLead\(k\); \}\)/.test(read('app', 'vendor', 'crundi-ds.js')),
      'New session starting a row lines its plus up with the card\'s edge, set from the layout by a ResizeObserver (never a timer), wrapping as before');
  }

  const strip = new El('div');
  const hid = [];
  DS.peekStrip(strip, m, { hide: () => hid.push(1) });
  ok(strip.classList.contains('ds-pk-strip') && strip.one('ds-pk-strip__t').textContent === 'Closed while idle · yesterday' && strip.one('ds-pk-strip__hint').textContent === 'Sending resumes it'
    && strip.one('ds-pk-strip__hide').getAttribute('title') === 'Back to the parked card', 'peek strip: the dot, why and when, "Sending resumes it", Hide');
  strip.listeners.click.forEach((f) => f.call(strip, { target: strip.one('ds-pk-strip__hide') }));
  ok(hid.length === 1, 'peek strip: Hide reaches on.hide');
}

ok(clocks.length === 0, 'nothing here started an interval or a frame loop');

const css = read('src', 'design-system', 'ds.css');
const mine = css.slice(css.indexOf('/* ═══ Phase 4'), css.indexOf('/* ─── What a composer bar gives up')).replace(/\/\*[\s\S]*?\*\//g, '');
ok(mine.length > 1000 && !/animation|transition|filter|blur\(/.test(mine) && !/--accent/.test(mine), 'ds-gauge, ds-pk and ds-pk-strip: no animation, no transition, no filter or blur, no accent');
ok(/\.ds-pk-host:not\(\.is-peek\) > \.ds-pk-log \{[^}]*opacity: \.45;/.test(mine) && /mask-image: linear-gradient\(to bottom, #000 calc\(100% - 48px\), transparent\)/.test(mine),
  'the transcript behind the card is at 45% with a 48 fade as a mask');
ok(/@container ds-pk \(max-height: 329px\)/.test(mine) && /@container ds-pk \(max-height: 209px\)/.test(mine), 'the card folds under 330 and under 210 high (D11)');

console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
