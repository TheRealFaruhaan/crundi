#!/usr/bin/env node
/**
 * test-usage-pace.mjs — the usage pacing model of the shell's meters (docs/build/redesign-2.md, 2.7; T12).
 *
 * CrundiDS.pace and CrundiDS.paceSentence (app/vendor/crundi-ds.js, loaded as the page loads it, in a vm
 * context) against every case of scripts/fixtures/usage-pace.json: what is known, the share gone, the
 * gap, the tick's segment and place in it, each segment's fill and over-pace stretch, the over colour, the
 * word, the reset and the hover sentence. Android's PacingTest reads the same cases from its copy,
 * android/app/src/test/resources/usage-pace.json, which must be the same file.
 *
 * Then CrundiDS.meter and CrundiDS.meters on a small stand-in for the DOM: the markup they build, and that
 * drawing the same sample twice writes nothing the second time (nothing is redrawn while nothing changes).
 *
 * No browser, no server. Files are read with their line endings normalised, so a Windows checkout passes.
 *
 * Run: node scripts/test-usage-pace.mjs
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
  constructor(tag) { this.tagName = String(tag).toUpperCase(); this.children = []; this.parentNode = null; this._text = ''; this._cls = ''; this._hidden = false; this.attrs = {}; this.style = new FakeStyle(); this._title = ''; }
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
  get title() { return this._title; }
  set title(v) { writes++; this._title = String(v); }
  get firstChild() { return this.children[0] || null; }
  appendChild(c) { writes++; if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.children.push(c); return c; }
  removeChild(c) { writes++; this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute(k, v) { writes++; this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { writes++; delete this.attrs[k]; }
  addEventListener() {}
  removeEventListener() {}
  all(cls) { const out = []; const walk = (e) => { for (const c of e.children) { if (c.classList.contains(cls)) out.push(c); walk(c); } }; walk(this); return out; }
  one(cls) { return this.all(cls)[0] || null; }
}
const intervals = [];
const fakeDocument = {
  addEventListener() {}, removeEventListener() {},
  createElement: (t) => new FakeEl(t),
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
};
const fakeWindow = {
  addEventListener() {}, removeEventListener() {},
  matchMedia: () => ({ matches: false }),
  setTimeout: (f, ms) => 0, clearTimeout() {},
  setInterval: (f, ms) => { intervals.push(ms); return 0; },
  requestAnimationFrame: () => { intervals.push('raf'); return 0; },
};
const context = vm.createContext({ window: fakeWindow, document: fakeDocument, Date, Math, Number, String, Array, Object, Promise, URL, isFinite, console });
vm.runInContext(read('app', 'vendor', 'crundi-ds.js'), context, { filename: 'crundi-ds.js' });
const DS = fakeWindow.CrundiDS;
ok(!!DS && ['pace', 'paceSentence', 'resetText', 'meter', 'meters', 'crop', 'jump'].every((f) => typeof DS[f] === 'function'), 'the shared script loads and offers pace, paceSentence, resetText, meter, meters, crop and jump');
ok(intervals.length === 0, 'loading it starts no interval and no frame loop');

// ─── The fixture, and Android's copy of it ───

const fixtureText = read('scripts', 'fixtures', 'usage-pace.json');
const androidText = read('android', 'app', 'src', 'test', 'resources', 'usage-pace.json');
ok(fixtureText === androidText, 'Android\'s copy of the cases (android/app/src/test/resources/usage-pace.json) is the same file');
const fixture = JSON.parse(fixtureText);
ok(fixture.cases.length >= 20, `the fixture has the cases of 2.7 (${fixture.cases.length})`);
const names = fixture.cases.map((c) => c.name).join(' | ');
ok(['under', 'on pace', 'just ahead', '25 ahead', '40 ahead', '0 used', '100 used', 'no reset', 'reset in the past', 'first segment', 'last segment', 'exactly +0.5', 'exactly -0.5', 'exactly 18.5', 'used 2.5'].every((w) => names.includes(w)),
  'it covers under, on pace, just ahead, 25 and 40 ahead, 0 and 100 used, no reset, a reset in the past, the tick in the first and last segment, and rounding at exactly .5 (half up, not half to even)');

const near = (a, b) => (a === null || b === null) ? a === b : Math.abs(a - b) < 1e-4;
for (const c of fixture.cases) {
  const i = c.input, e = c.expect;
  const m = DS.pace({ used: i.used, resetsAt: i.resetsAt, windowMs: i.windowMs, segments: i.segments, now: fixture.now });
  const wrong = [];
  if (m.known !== e.known) wrong.push(`known ${m.known}`);
  if (m.past !== e.past) wrong.push(`past ${m.past}`);
  if (!near(m.gone, e.gone)) wrong.push(`gone ${m.gone}`);
  if (!near(m.gap, e.gap)) wrong.push(`gap ${m.gap}`);
  if (!!m.tick !== !!e.tick || (m.tick && (m.tick.seg !== e.tick.seg || !near(m.tick.at, e.tick.at)))) wrong.push(`tick ${JSON.stringify(m.tick)}`);
  if (m.over !== e.over) wrong.push(`over ${m.over}`);
  if (m.ahead !== e.ahead) wrong.push(`ahead ${m.ahead}`);
  if (m.word !== e.word) wrong.push(`word "${m.word}"`);
  if (m.overColor !== e.overColor) wrong.push(`colour ${m.overColor}`);
  if (m.reset !== e.reset) wrong.push(`reset "${m.reset}"`);
  if (m.segs.length !== e.segs.length || m.segs.some((s, k) => !near(s.fill, e.segs[k].fill) || !near(s.over, e.segs[k].over))) wrong.push('segments ' + JSON.stringify(m.segs));
  const sentence = DS.paceSentence(i.name, m, {
    now: fixture.now,
    updatedAt: i.updatedAgoMs === undefined ? undefined : fixture.now - i.updatedAgoMs,
    stale: !!i.stale, error: i.error,
  });
  if (sentence !== e.sentence) wrong.push(`sentence "${sentence}"`);
  ok(wrong.length === 0, `case: ${c.name}` + (wrong.length ? ' — ' + wrong.join('; ') : ''));
}

// The rules of 2.7 said once more in plain numbers, so a fixture that drifted would show here too.
{
  const week = 7 * 86400000, now = fixture.now;
  const m = DS.pace({ used: 70, resetsAt: new Date(now + 0.49 * week).toISOString(), windowMs: week, segments: 7, now });
  ok(m.known && Math.round(m.gone) === 51 && m.word === '19 ahead' && m.reset === '3d 10h', 'an ISO reset time works as well as milliseconds (the server sends ISO)');
  ok(DS.pace({ used: 50, resetsAt: now + week / 2, windowMs: week, segments: 7, now }).overColor === null, 'on pace: no colour');
  ok(DS.pace({ used: 100, resetsAt: now + week / 2, windowMs: week, segments: 7, now }).overColor === '#d0736c', '25 or more ahead is --bad, #d0736c');
  ok(DS.pace({ used: 50.01, resetsAt: now + week / 2, windowMs: week, segments: 7, now }).overColor === '#f59e0b', 'a hair ahead is amber, #f59e0b');
  ok(DS.resetText(42 * 60000) === '42m' && DS.resetText(4 * 3600000 + 12 * 60000) === '4h 12m' && DS.resetText(3 * 86400000 + 10 * 3600000 + 59 * 60000) === '3d 10h' && DS.resetText(30000) === '<1m' && DS.resetText(0) === '',
    'reset times read "3d 10h", "4h 12m", "42m", "<1m", and nothing once it has passed');
  ok(DS.pace({ used: 'x', resetsAt: 'not a time', windowMs: week, segments: 7, now }).known === false, 'nonsense in gives nothing known, not an error');
}

// ─── Drawing: the markup, and nothing written twice ───
{
  const week = 7 * 86400000, five = 5 * 3600000, now = fixture.now;
  const sample = (u5, uw) => ({
    five: { label: '5 hours', short: '5h', model: DS.pace({ used: u5, resetsAt: now + 0.84 * five, windowMs: five, segments: 5, now }) },
    week: { label: 'Week', short: 'Wk', model: DS.pace({ used: uw, resetsAt: now + 0.49 * week, windowMs: week, segments: 7, now }), showReset: true },
  });
  const btn = new FakeEl('button');
  DS.meters(btn, sample(3, 70), { now, updatedAt: now - 120000 });
  const meters = btn.all('ds-meter');
  ok(btn.classList.contains('ds-meters') && meters.length === 2, 'meters() makes one ds-meters button holding two ds-meter');
  const [m5, mw] = meters;
  ok(m5.all('ds-meter__seg').length === 5 && mw.all('ds-meter__seg').length === 7 && m5.one('ds-meter__track').classList.contains('ds-meter__track--5'), 'five hours has 5 segments (the 80 track), the week 7');
  ok(m5.one('ds-meter__l').textContent === '5 hours' && m5.one('ds-meter__s').textContent === '5h' && mw.one('ds-meter__v').textContent === '70%', 'labels and percentages are drawn');
  ok(mw.one('ds-meter__p').textContent === '19 ahead' && mw.one('ds-meter__p').style.color === '#d97d55' && m5.one('ds-meter__p').style.color === '', 'the word ahead takes the over colour; under keeps --t3');
  ok(mw.one('ds-meter__r').textContent === '3d 10h' && !mw.one('ds-meter__r').hidden && m5.one('ds-meter__r').hidden, 'the week shows its reset, five hours does not');
  ok(mw.one('ds-meter__tick').style.left === 'calc((100% - 12px) / 7 * 3.57 + 6px)', 'the tick sits in its own segment, gaps counted: ' + mw.one('ds-meter__tick').style.left);
  const segs = mw.all('ds-meter__seg');
  ok(segs[2].one('ds-meter__fill').style.width === '100%' && segs[3].one('ds-meter__fill').style.width === '57%' && segs[3].one('ds-meter__over').style.left === '57%' && segs[3].one('ds-meter__over').style.background === '#d97d55' && segs[5].one('ds-meter__over').style.width === '0%',
    'the neutral fill runs to the tick and only the stretch past it is coloured');
  ok(btn.title === '5 hours: 3% used, 16% of the window gone, 13 points under pace. Resets in 4h 12m\nWeek: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h. Updated 2 minutes ago',
    'its title is both sentences, when the sample was taken said once at the end');
  ok(btn.getAttribute('aria-label') === 'Usage: 5 hours 3%, 13 under pace, week 70%, 19 ahead of pace', 'its label says the same in short: ' + btn.getAttribute('aria-label'));

  writes = 0;
  DS.meters(btn, sample(3, 70), { now, updatedAt: now - 120000 });
  ok(writes === 0, `drawing the same sample again writes nothing (${writes} writes)`);
  DS.meters(btn, sample(3, 71), { now, updatedAt: now - 120000 });
  const changedWrites = writes;
  ok(changedWrites > 0 && changedWrites <= 10, `a sample that moves the week by a point writes only what changed (${changedWrites} writes)`);

  DS.meters(btn, sample(3, 70), { now, updatedAt: now - 120000, stale: true, error: '429' });
  ok(btn.classList.contains('is-stale') && btn.one('ds-meter__stale').textContent === 'last known' && /Last known: the live refresh failed, status 429$/.test(btn.title), 'a stale sample says "last known" and why, as one plain clause (F284, F301)');

  const phone = new FakeEl('button');
  DS.meters(phone, sample(3, 70), { compact: true, now });
  ok(phone.classList.contains('ds-meters--compact') && phone.all('ds-meter--compact').length === 2, 'compact: two ds-meter--compact in a ds-meters--compact');
  ok(phone.all('ds-meter')[1].one('ds-meter__v').style.color === '#d97d55' && phone.all('ds-meter')[0].one('ds-meter__v').style.color === '', 'compact: the percentage takes the over colour when ahead');

  const none = new FakeEl('button');
  DS.meters(none, null, { unavailable: true, reason: 'the server has no Claude sign-in' });
  ok(!none.one('ds-meters__none').hidden && none.all('ds-meter').every((m) => m.hidden) && none.title === 'Usage unavailable: the server has no Claude sign-in', 'never a sample: "Usage unavailable" and why, on the desktop');
  const nonePhone = new FakeEl('button');
  DS.meters(nonePhone, null, { unavailable: true, compact: true });
  ok(nonePhone.one('ds-meters__none').hidden && nonePhone.all('ds-meter').every((m) => !m.hidden && m.one('ds-meter__tick').hidden && m.one('ds-meter__v').textContent === '' && m.one('ds-meter__v').style.color === ''
    && m.all('ds-meter__fill').every((f) => f.style.width === '0%')), 'and two empty tracks on the phone, with no percentage: unknown usage is not 0%');
  // A pair that had samples and then loses them (unavailable again) drops its figures too.
  DS.meters(phone, null, { unavailable: true, compact: true });
  ok(phone.all('ds-meter').every((m) => m.one('ds-meter__v').textContent === '' && m.one('ds-meter__v').style.color === '' && m.one('ds-meter__tick').hidden), 'a pair that had a sample and then has none shows empty tracks, not the old figures');

  // A side the sample does not have (the screen leaves it out): drawn empty, read "unknown", never "0%".
  const half = new FakeEl('button');
  DS.meters(half, { five: null, week: sample(3, 70).week }, { now, updatedAt: now - 120000 });
  const [h5, hw] = half.all('ds-meter');
  ok(h5.one('ds-meter__v').textContent === '' && h5.one('ds-meter__tick').hidden && hw.one('ds-meter__v').textContent === '70%', 'a missing five hours: an empty track and no figure, the week drawn as usual');
  ok(half.getAttribute('aria-label') === 'Usage: 5 hours unknown, week 70%, 19 ahead of pace', 'its label says "5 hours unknown": ' + half.getAttribute('aria-label'));
  ok(half.title.split('\n')[0] === '5 hours: not known yet' && /^Week: 70% used/.test(half.title.split('\n')[1]), 'its title says "5 hours: not known yet", never "0% used": ' + JSON.stringify(half.title));
  // The same button when the window arrives, at 0% with no reset known: the one writer updates the title and label.
  DS.meters(half, { five: { label: '5 hours', short: '5h', model: DS.pace({ used: 0, windowMs: five, segments: 5, now }) }, week: sample(3, 70).week }, { now, updatedAt: now - 120000 });
  ok(half.title.split('\n')[0] === '5 hours: 0% used. When it resets is not known' && half.getAttribute('aria-label') === 'Usage: 5 hours 0%, week 70%, 19 ahead of pace', 'once the window is known its own figures replace "unknown"');
  const noWeek = new FakeEl('button');
  DS.meters(noWeek, { five: sample(3, 70).five, week: null }, { now, updatedAt: now - 120000, stale: true, error: '429' });
  ok(noWeek.title.split('\n')[1] === 'Week: not known yet. Updated 2 minutes ago. Last known: the live refresh failed, status 429', 'a missing week keeps when the sample was taken and why it is stale: ' + JSON.stringify(noWeek.title));
  ok(none.getAttribute('aria-label') === 'Usage unavailable: the server has no Claude sign-in' && nonePhone.getAttribute('aria-label') === 'Usage unavailable',
    'never a sample: read as "Usage unavailable" with its reason, on the desktop and the phone, as Android reads it');
  const noneWhy = new FakeEl('button');
  DS.meters(noneWhy, null, { unavailable: true, compact: true, reason: 'no sample yet' });
  ok(noneWhy.getAttribute('aria-label') === 'Usage unavailable: no sample yet' && noneWhy.title === 'Usage unavailable: no sample yet', 'and the phone\'s pair keeps the reason for a screen reader too');
  ok(DS.meterLabel({ label: '5 hours', model: DS.pace({ segments: 5 }), empty: true }) === '5 hours unknown' && DS.meterLabel(sample(3, 70).week) === 'week 70%, 19 ahead of pace', 'meterLabel says one meter in short, "unknown" when it is empty');
}

// ─── The script runs on no clock ───
{
  const src = read('app', 'vendor', 'crundi-ds.js');
  ok(!/setInterval\s*\(/.test(src) && !/requestAnimationFrame\s*\(/.test(src), 'crundi-ds.js uses no setInterval and no requestAnimationFrame');
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nAll passed');
process.exit(0);
