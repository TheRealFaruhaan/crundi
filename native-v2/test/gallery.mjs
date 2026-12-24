#!/usr/bin/env node
// The shared controls' gallery (crates/app/src/gallery.rs, debug builds):
// every section is drawn, a picture of each into screens/redesign-8/1 to lay
// beside /dev/style's block of the same name (test/tools/style-shots.mjs),
// and nothing draws while a section is at rest (the spinner's and the live
// dot's sections excepted, and they stop when another section shows).
// Then the live parts: a menu from a pill, the split button's menu, a
// question, a form refused, then stale, then done, a toast of each kind,
// the date picker open.
//
//   tools/stub-server.sh 4560
//   CRUNDI_TEST_SERVER=http://localhost:4560 CRUNDI_TEST_PORT=4561 \
//     tools/pc-run.sh dbus-run-session -- xvfb-run -a -s "-screen 0 1600x1700x24" node test/gallery.mjs
import * as t from './lib.mjs';
const { sleep, check } = t;
process.env.CRUNDI_GALLERY = '1';
const T = await t.begin('gallery');
const AREA = 'redesign-8/1';
await T.d.send({ cmd: 'resize', w: 1440, h: 1600 });
await sleep(600);

// The driver's snapshot (xwd and ImageMagick, or ffmpeg where they are missing).
const snap = async (file, opts) => { const r = await T.snap(AREA, file, opts); if (!r?.ok) console.log(`(no picture ${file}: ${JSON.stringify(r)})`); };

const SECTIONS = ['button', 'ib', 'split', 'pill', 'seg', 'field', 'kbd', 'switch', 'check', 'menu', 'select', 'card', 'row', 'tag', 'dot', 'count', 'ask', 'form', 'toast', 'when',
  'meters', 'panel', 'rail', 'jump', 'crop', 'conn', 'mark'];
for (const key of SECTIONS) {
  const r = await T.ui('gallery', key);
  check(`the gallery shows ${key}`, r?.ok, r);
  const s = await T.until(`${key} is the section shown`, (s) => s.gallery?.section === key, 4000);
  await snap(`gallery-${key}-native`);
  if (s && !s.gallery.moving) {
    await T.settle(800, 6000);
    const m = T.frames.mark(); await sleep(1200);
    check(`${key} at rest draws no frame`, T.frames.since(m).frames === 0, T.frames.since(m));
  }
}
check('no such section is refused', !(await T.ui('gallery', 'nothing'))?.ok);

// Delivery 2's controls (redesign-8-2.md 3.6), their pictures beside the web's in redesign-8/2.
const AREA2 = 'redesign-8/2';
const snap2 = async (file, opts) => { const r = await T.snap(AREA2, file, opts); if (!r?.ok) console.log(`(no picture ${file}: ${JSON.stringify(r)})`); };
for (const key of ['ctx', 'gauge', 'parked', 'pkstrip', 'wait', 'alert', 'rec', 'pop', 'chic', 'chatrows', 'submenu', 'split', 'row2', 'field']) {
  const r = await T.ui('gallery', key);
  check(`the gallery shows ${key}`, r?.ok, r);
  const s = await T.until(`${key} is the section shown`, (s) => s.gallery?.section === key, 4000);
  await snap2(`gallery-${key}-native`);
  if (s && !s.gallery.moving) {
    await T.settle(800, 6000);
    const m = T.frames.mark(); await sleep(1200);
    check(`${key} at rest draws no frame`, T.frames.since(m).frames === 0, T.frames.since(m));
  }
}

// A control by its words, clicked as a person would.
const click = async (words) => {
  const b = await T.ui('find', words);
  if (!b?.ok) { check(`"${words}" is on screen`, false, b); return false; }
  await T.mouse('click', b.x + b.w / 2, b.y + b.h / 2);
  await sleep(300);
  return true;
};
const last = async () => (await T.state()).gallery?.last;

// The moving sections stop when another shows.
await T.ui('gallery', 'dot'); await sleep(500);
await T.ui('gallery', 'card'); await T.settle(800, 6000);
{ const m = T.frames.mark(); await sleep(1200); check('the live dot stops when its section goes', T.frames.since(m).frames === 0, T.frames.since(m)); }
await T.ui('gallery', 'conn'); await sleep(500);
{ const m = T.frames.mark(); await sleep(600); check('the reconnect line sweeps while it is shown', T.frames.since(m).frames > 0, T.frames.since(m)); }
await T.ui('gallery', 'card'); await T.settle(800, 6000);
{ const m = T.frames.mark(); await sleep(1200); check('the sweep stops when its section goes', T.frames.since(m).frames === 0, T.frames.since(m)); }

// The live example under a grid: 8 under its caption, its first control
// at the caption's left (gallery.rs live()); `dx`, `h` the control's.
const under = async (caption, dx, h) => {
  const c = await T.ui('find', caption);
  if (!c?.ok) { check(`"${caption}" is on screen`, false, c); return null; }
  return { x: c.x + dx, y: c.y + c.h + 8 + h / 2 };
};

// The segmented control's keys: a press chooses; Right moves the focus
// (never the choice), Enter chooses where it is; Right wraps round.
await T.ui('gallery', 'seg'); await sleep(400);
{
  const p = await under('Live', 30, 30);
  if (p) {
    await T.mouse('click', p.x, p.y); await sleep(300);
    check('a press chooses Board', (await T.state()).gallery.seg[0] === 0, (await T.state()).gallery);
    await T.key('Right'); await sleep(200);
    check('Right moves the focus, not the choice', (await T.state()).gallery.seg[0] === 0, (await T.state()).gallery);
    await snap('gallery-seg-focus-native');
    await T.key('Return'); await sleep(300);
    check('Enter chooses List', (await T.state()).gallery.seg[0] === 1, (await T.state()).gallery);
    await T.key('Right'); await T.key('Space'); await sleep(300);
    check('Right wraps to Board and Space chooses it', (await T.state()).gallery.seg[0] === 0, (await T.state()).gallery);
  }
}

// The meters and the connection dot open their popovers (here: say so).
await T.ui('gallery', 'meters'); await sleep(400);
{
  const p = await under('Live: one button for both meters; its title is the two sentences', 60, 28);
  if (p) { await T.mouse('click', p.x, p.y); await sleep(300); check('the meters open', await last() === 'meters', await last()); await snap('gallery-meters-open-native'); }
}
await T.ui('gallery', 'conn'); await sleep(400);
{
  const p = await under('Live', 20, 28);
  if (p) { await T.mouse('click', p.x, p.y); await sleep(300); check('the connection dot opens', await last() === 'conn', await last()); }
}

// Menus: the permission mode menu from the live pill, keys move and pick.
await T.ui('gallery', 'pill'); await sleep(400);
{
  const p = await under('Live: the permission mode menu', 30, 24);
  if (p) {
    await T.mouse('click', p.x, p.y); await sleep(400);
    check('the pill opens its menu', !!(await T.state()).gallery.menu, (await T.state()).gallery);
    await snap('gallery-pill-open-native');
    // Opened by the mouse nothing is lit: the first Down lights the first item.
    await T.key('Down'); await T.key('Down'); await T.key('Return'); await sleep(400);
    const s = await T.state();
    check('Down, Down, Enter picks the second mode and closes', !s.gallery.menu && s.gallery.last === 'accept', s.gallery);
  }
}

// The split button: its first half sends, its second opens Send later.
await T.ui('gallery', 'split'); await sleep(400);
{
  const p = await under('Live: the second half opens Send later', 14, 28);
  if (p) {
    await T.mouse('click', p.x, p.y); await sleep(300);
    check('the first half sends', await last() === 'send', await last());
    await T.mouse('click', p.x + 25, p.y); await sleep(400);
    check('the second half opens Send later', !!(await T.state()).gallery.menu, (await T.state()).gallery);
    await snap('gallery-split-open-native');
    await T.key('Escape'); await sleep(300);
    check('Esc closes it', !(await T.state()).gallery.menu);
  }
}

// A question: Discard, its list, then Cancel.
await T.ui('gallery', 'ask'); await sleep(400);
if (await click('Discard 8 files')) {
  const s = await T.until('the question is open', (s) => s.dialog?.title === 'Discard 8 files?', 4000);
  check('it lists what is lost', (s?.dialog?.lose || []).length > 0, s?.dialog);
  check('the focus starts on Cancel', s?.dialog?.focus === 'cancel', s?.dialog?.focus);
  await snap('gallery-ask-open-native');
  await T.key('Escape'); await sleep(400);
  check('Esc cancels', await last() === 'cancel', await last());
}
// Reset: stale first, then the answer.
if (await click('Reset main')) {
  await T.until('reset asks', (s) => s.dialog?.title?.startsWith('Reset main'), 4000);
  await T.ui('dialog-answer', 'true'); await sleep(500);
  const s = await T.state();
  check('a stale answer asks again with the alert', !!s.dialog?.alert, s.dialog);
  await snap('gallery-ask-stale-native');
  await T.key('Escape'); await sleep(300);
}

// A form: refused under its field, then made.
await T.ui('gallery', 'form'); await sleep(400);
if (await click('New file')) {
  await T.until('the form is open', (s) => s.dialog?.title === 'New file in src/seats', 4000);
  await T.key('a', ['ctrl']); await T.key('hold.js'); await T.ui('dialog-answer', 'true'); await sleep(500);
  const s = await T.state();
  check('hold.js is refused and the form stays', s.dialog?.title === 'New file in src/seats' && JSON.stringify(s.dialog).includes('already here'), s.dialog);
  await snap('gallery-form-refused-native');
  await T.key('a', ['ctrl']); await T.key('sweep.js'); await T.ui('dialog-answer', 'true'); await sleep(500);
  check('another name is made and the form closes', !(await T.state()).dialog && await last() === 'created', await last());
}

// Toasts, each kind.
await T.ui('gallery', 'toast'); await sleep(400);
for (const [words, file] of [['Path copied', 'info'], ['Saved hold.js', 'ok'], ['Not deleted', 'bad']]) {
  if (await click(words)) { await sleep(300); check(`the ${file} toast shows`, (await T.state()).toast !== '', (await T.state()).toast); await snap(`gallery-toast-${file}-native`, { keepToast: true }); }
}
await T.ui('toasts-clear');

// The toast's place (crundi-toast.js): at 960 with a dialog open it keeps
// off the dialog's buttons; with nothing under it, bottom centre.
await T.d.send({ cmd: 'resize', w: 960, h: 700 }); await sleep(600);
await T.ui('gallery', 'ask'); await sleep(400);
if (await click('Discard 8 files')) {
  await T.until('the question is open', (s) => s.dialog?.title === 'Discard 8 files?', 4000);
  await T.ui('toast', 'info', 'Path copied'); await sleep(400);
  const t = await T.ui('find', 'Path copied');
  const hits = [];
  for (const b of ['Cancel', 'Discard']) { const r = await T.ui('find', b); if (r?.ok && t?.ok && t.x < r.x + r.w && r.x < t.x + t.w && t.y < r.y + r.h && r.y < t.y + t.h) hits.push(b); }
  check('with a dialog open at 960 the toast covers none of its buttons', t?.ok && hits.length === 0, { t, hits });
  await snap2('gallery-toast-dialog-960-native', { keepToast: true });
  await T.key('Escape'); await sleep(300);
  await T.ui('toasts-clear');
}
await T.ui('gallery', 'card'); await sleep(400);
await T.ui('toast', 'info', 'Path copied'); await sleep(400);
{
  const t = await T.ui('find', 'Path copied');
  check('with nothing under it the toast is at the bottom centre', t?.ok && Math.abs(t.x + t.w / 2 - 960 / 2) < 40 && t.y + t.h > 700 - 80, t);
  await snap2('gallery-toast-960-native', { keepToast: true });
  await T.ui('toasts-clear');
}
await T.d.send({ cmd: 'resize', w: 1440, h: 1600 }); await sleep(600);

// The menu's submenu: Effort opens in place, Backspace goes back; the kept
// row (a switch) flips and the menu stays; the unavailable row says why.
await T.ui('gallery', 'submenu'); await sleep(400);
if (await click('Opus 5.5')) {
  check('the model menu opens', !!(await T.state()).gallery.menu, (await T.state()).gallery);
  await T.key('Down'); await T.key('Down'); await T.key('Down'); await T.key('Right'); await sleep(300);
  let s = await T.state();
  check('Right on Effort opens its rows in place', !!s.gallery.menu?.sub, s.gallery.menu);
  await snap2('gallery-submenu-open-native');
  await T.key('Backspace'); await sleep(300);
  s = await T.state();
  check('Backspace goes back to the menu', !!s.gallery.menu && !s.gallery.menu.sub, s.gallery.menu);
  const was = s.gallery.chat?.think;
  await T.key('Down'); await T.key('Return'); await sleep(400);
  s = await T.state();
  check('the kept row flips and the menu stays open', !!s.gallery.menu && s.gallery.chat?.think === !was, s.gallery);
  check('the unavailable row says why', JSON.stringify(s.gallery.menu || {}).includes('cannot switch to it'), s.gallery.menu);
  await T.key('Escape'); await sleep(300);
  check('Esc closes it', !(await T.state()).gallery.menu);
}

// The popover: the Agents button opens it, Esc closes it.
await T.ui('gallery', 'pop'); await sleep(400);
{
  const p = await under("Live: the header's Agents button opens it", 14, 28);
  if (p) {
    await T.mouse('click', p.x, p.y); await sleep(400);
    check('the Agents button opens the popover', (await T.state()).gallery.chat?.pop === true, (await T.state()).gallery.chat);
    await snap2('gallery-pop-open-native');
    await T.key('Escape'); await sleep(300);
    check('Esc closes it', (await T.state()).gallery.chat?.pop === false, (await T.state()).gallery.chat);
    await T.mouse('click', p.x, p.y); await sleep(300);
    await T.mouse('click', p.x, p.y); await sleep(300);
    check('its button closes it again', (await T.state()).gallery.chat?.pop === false, (await T.state()).gallery.chat);
    await T.settle(800, 6000);
    { const m = T.frames.mark(); await sleep(1200); check('the closed popover draws no frame', T.frames.since(m).frames === 0, T.frames.since(m)); }
  }
}

// The date picker: open on the day field, a picture, Esc keeps the value.
await T.ui('gallery', 'when'); await sleep(400);
if (await click('Tue 15 Dec 2026')) {
  await sleep(300); await snap('gallery-when-open-native');
  await T.key('Escape'); await sleep(300);
  check('Esc keeps the day', (await T.state()).gallery.when[0] === '2026-12-15', (await T.state()).gallery.when);
}
if (await click('09:30')) {
  await sleep(300); await snap('gallery-when-time-native');
  await T.key('Escape'); await sleep(300);
}
await T.settle(800, 6000);
{ const m = T.frames.mark(); await sleep(1200); check('the picker closed draws no frame', T.frames.since(m).frames === 0, T.frames.since(m)); }

await T.end();
