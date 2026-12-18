#!/usr/bin/env node
/**
 * test-cru-shared.mjs — Cru's shared pieces (docs/build/redesign-5.md, 1.1 and
 * 1.2): CrundiDS.cruForm against scripts/fixtures/cru-forms.json and
 * CrundiDS.cruRings against scripts/fixtures/cru-rings.json, with
 * app/vendor/crundi-ds.js loaded in a vm as the page loads it. Android's copies
 * of both fixtures (android/app/src/test/resources/) must be the same bytes
 * once they are there. Pure node; files read with CRLF normalised.
 * Run: node scripts/test-cru-shared.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };

const noop = () => {};
const el = () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, setAttribute: noop, appendChild: noop, addEventListener: noop });
const timers = [];
const win = {
  addEventListener: noop, removeEventListener: noop, matchMedia: () => ({ matches: false }),
  setInterval: () => { timers.push('interval'); return 0; }, requestAnimationFrame: () => { timers.push('raf'); return 0; },
};
const ctx = vm.createContext({ window: win, document: { addEventListener: noop, removeEventListener: noop, createElement: el, documentElement: el(), body: el() }, Date, Math, Number, String, Array, Object, isFinite, console });
vm.runInContext(read('app', 'vendor', 'crundi-ds.js'), ctx, { filename: 'crundi-ds.js' });
const DS = win.CrundiDS;
ok(DS && typeof DS.cruForm === 'function' && typeof DS.cruRings === 'function', 'crundi-ds.js offers cruForm and cruRings');

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ─── Forms ───
const forms = JSON.parse(read('scripts', 'fixtures', 'cru-forms.json'));
for (const c of forms.cases) {
  const got = DS.cruForm(c.in);
  ok(same(got, c.out), 'form: ' + c.name + ' -> ' + c.out.form + (c.out.why ? ' (' + c.out.why + ')' : '') + (same(got, c.out) ? '' : ', got ' + JSON.stringify(got)));
}
ok(forms.cases.some((c) => c.out.why === 'browser') && forms.cases.some((c) => c.out.why === 'narrow') && forms.cases.some((c) => c.out.form === 'dock') && forms.cases.some((c) => c.out.form === 'phone'),
  'the form cases cover phone, float, dock, and both reasons');

// ─── Rings ───
const rings = JSON.parse(read('scripts', 'fixtures', 'cru-rings.json'));
for (const c of rings.cases) {
  const got = DS.cruRings({ ...c.input, now: rings.now });
  ok(same(got, c.expect), 'rings: ' + c.name + (same(got, c.expect) ? '' : '\n      got ' + JSON.stringify(got).slice(0, 400)));
}
{
  // The geometry held by hand, apart from the fixture: 7 and 5 segments, 6 degree gaps, from 12 o'clock.
  const r = DS.cruRings({ week: null, five: null, now: rings.now });
  const wk = r.week.arcs, fv = r.five.arcs;
  ok(wk.length === 7 && fv.length === 5 && wk.every((a) => a.kind === 'track' && a.color === '--bg3') && r.week.tick === null && r.five.tick === null, 'no sample: tracks only, no tick');
  ok(wk[0].a0 === 3 && Math.abs(wk[1].a0 - wk[0].a1 - 6) < 0.02 && Math.abs(wk[6].a1 - 357) < 0.01 && fv[0].a0 === 3 && fv[0].a1 === 69 && fv[4].a1 === 357, 'segments start 3 degrees past 12 o\'clock, 6 degree gaps, end at 357');
  ok(r.label === 'Week: not known yet. 5 hours: not known yet', 'no sample: the label says neither is known');
  const m = rings.cases.find((c) => /mockup/.test(c.name)).expect;
  ok(m.week.arcs.some((a) => a.kind === 'over' && /^#[0-9a-f]{6}$/.test(a.color)) && !m.five.arcs.some((a) => a.kind === 'over'), 'ahead of pace: an over stretch in its colour; under pace: none');
  ok(Math.abs(m.week.tick.a - m.week.arcs.find((a) => a.kind === 'over').a0) < 0.01, 'the tick sits where the fill ends and the over stretch starts');
  ok(/^Week: /.test(m.label) && /\. 5 hours: /.test(m.label), 'label: the week\'s sentence first, then the five hours\'');
}
ok(timers.length === 0, 'loading crundi-ds.js starts no interval and no frame loop');

// ─── Android's copies, byte for byte once they are there ───
for (const f of ['cru-forms.json', 'cru-rings.json']) {
  const a = join(root, 'android', 'app', 'src', 'test', 'resources', f);
  if (!existsSync(a)) { console.log('SKIP  android copy of ' + f + ' not there yet'); continue; }
  ok(readFileSync(a, 'utf8').replace(/\r\n/g, '\n') === read('scripts', 'fixtures', f), 'android/app/src/test/resources/' + f + ' is the same as scripts/fixtures/' + f);
}

console.log(failed ? `\n${failed} FAILED` : '\nAll passed');
process.exit(failed ? 1 : 0);
