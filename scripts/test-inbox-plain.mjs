#!/usr/bin/env node
// What Copy gives for a message in the Inbox (app/vendor/crundi-inbox.js, CrundiInbox.plain and whole), held to
// scripts/fixtures/plain-text.json, which the Android app is held to as well; and the times, which never tick.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let failed = 0;
const ok = (cond, name, extra = '') => { console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond || !extra ? '' : ':\n' + extra)); if (!cond) failed++; };

const timers = [];
const win = { setInterval: (f) => timers.push(f), setTimeout: (f) => timers.push(f), requestAnimationFrame: (f) => timers.push(f) };
const src = read('app/vendor/crundi-inbox.js');
vm.runInContext(src, vm.createContext({ window: win, ...win }), { filename: 'crundi-inbox.js' });
const I = win.CrundiInbox;
ok(I && typeof I.plain === 'function' && typeof I.whole === 'function', 'crundi-inbox.js offers plain and whole');
ok(!timers.length, 'loading it starts nothing');

const fx = JSON.parse(read('scripts/fixtures/plain-text.json'));
const show = (want, got) => '  want ' + JSON.stringify(want) + '\n  got  ' + JSON.stringify(got);
for (const c of fx.plain) { const got = I.plain(c.markdown); ok(got === c.text, 'plain: ' + c.name, show(c.text, got)); }
for (const c of fx.whole) { const got = I.whole(c); ok(got === c.whole, 'whole: ' + c.name, show(c.whole, got)); }
for (const c of fx.plain) if (!/[`*_~#>\\[|-]/.test(c.text)) ok(I.plain(c.text) === c.text, 'and again changes nothing: ' + c.name, show(c.text, I.plain(c.text)));
const t0 = Date.now(); I.plain('*_[`(<**'.repeat(2500)); I.plain('[a](b '.repeat(3000)); I.plain('**a '.repeat(5000));
ok(Date.now() - t0 < 4000, 'a message of 20,000 odd marks is read quickly', (Date.now() - t0) + ' ms');

const now = new Date(2026, 11, 23, 15, 0).getTime();
ok(/\d/.test(I.when(now - 60000, now)) && !/ago|now|\dm\b/.test(I.when(now - 60000, now)), 'a time is the clock\'s, never "a minute ago"', I.when(now - 60000, now));
// The one date form (ruling 29): 24 hours, the day first, the year only when it is another one.
const day = (...a) => new Date(...a).getTime();
for (const [at, list, open] of [
  [day(2026, 11, 23, 0, 5), '00:05', '00:05'], [day(2026, 11, 23, 14, 2), '14:02', '14:02'],
  [day(2026, 11, 22, 20, 35), 'Yesterday', 'Yesterday, 20:35'], [day(2026, 11, 20, 14, 2), '20 Dec', '20 Dec, 14:02'],
  [day(2025, 11, 20, 9, 0), '20 Dec 2025', '20 Dec 2025, 09:00'],
]) ok(I.when(at, now) === list && I.when(at, now, true) === open, 'a time: ' + open, I.when(at, now) + ' | ' + I.when(at, now, true));
ok(!/setInterval|requestAnimationFrame/.test(src) && (src.match(/setTimeout\(/g) || []).length === 1, 'the Inbox has no clock: one timeout, for a burst of events');
ok(!/\bconfirm\(/.test(src) && /DS\(\)\.ask\(/.test(src), 'it asks with CrundiDS.ask');
process.exit(failed ? 1 : 0);
