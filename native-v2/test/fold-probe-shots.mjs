#!/usr/bin/env node
// The Reviewer's probe of next-2.md C on the PC client (not part of pairs.mjs): the fold in the virtual list,
// against the pictures front (test/tools/shots-server.mjs) and the probe scenes of shots-states-2.mjs.
//   - a 500-entry log: time to open it, frames while it opens and while it is scrolled end to top, rows that jump
//     (a row seen before and after a scroll must move by the scroll), idle frames after;
//   - the wrapped paragraph across the 10-line limit by a narrower panel and by the largest text size;
//   - Show more while Claude writes (the log follows its end), a message arriving under an open one,
//     several open at once; a drag across a folded bubble, copied; a press where a hidden link lies.
// Old builds (no fold) answer the 500-entry part only. Prints one line per check, and a JSON summary.
//
//   node test/tools/shots-server.mjs up 4750                 (the front on 4754)
//   CRUNDI_TEST_PORT=4757 NATIVE_BIN=… tools/pc-run.sh dbus-run-session -- node test/fold-probe-shots.mjs http://127.0.0.1:4754 [500-only]
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, createWriteStream } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { totpNow } from '../../src/auth-password.js';
import { driver, sleep } from './lib.mjs';
import { virtualOnly } from './virtual.mjs';
import { FrameMeter } from '../tools/frames.mjs';

const [FRONT, mode] = process.argv.slice(2);
const PORT = Number(process.env.CRUNDI_TEST_PORT || 0), BIN = process.env.NATIVE_BIN;
if (!FRONT || !PORT || !BIN) { console.error('usage: CRUNDI_TEST_PORT=… NATIVE_BIN=… node test/fold-probe-shots.mjs <front> [500-only]'); process.exit(2); }
virtualOnly();
const seed = (await (await fetch(`${FRONT}/__shots`)).json()).session;
const configDir = mkdtempSync(join(tmpdir(), 'crundi-v2-config-foldprobe-'));
process.on('exit', () => { try { rmSync(configDir, { recursive: true, force: true }); } catch { /* gone */ } });
const log = createWriteStream(join(tmpdir(), 'crundi-v2-fold-probe.log'), { flags: 'a' });
const URLS = join(configDir, 'open-url.txt');
const env = { ...process.env, ZED_MEASUREMENTS: '1', CRUNDI_TEST_PORT: String(PORT), CRUNDI_CONFIG_DIR: configDir, CRUNDI_OPEN_URL_FILE: URLS };
delete env.WAYLAND_DISPLAY;
let exited = false;
const app = spawn(BIN, [], { env, stdio: ['ignore', 'pipe', 'pipe'] });
app.stdout.pipe(log);
const frames = new FrameMeter(app.stderr, (l) => log.write(l));
app.on('exit', () => { exited = true; });
const d = await driver(PORT, () => !exited);
const state = async () => (await d.send({ cmd: 'state' })).state || {};
const ui = (n, ...args) => d.send({ cmd: 'ui', name: n, args: args.map(String) });
const scene = (name) => fetch(`${FRONT}/__shots`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ scene: name }) });
const out = {};
let bad = 0;
const check = (what, ok, info) => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${info === undefined ? '' : '   ' + JSON.stringify(info)}`); return ok; };
async function until(what, test, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const s = await state(); try { if (test(s)) return s; } catch { /* not yet */ } await sleep(100); }
  console.log(`(not seen: ${what})`);
  return null;
}
async function calm(ms = 600, max = 15000) { const end = Date.now() + max; while (Date.now() < end) { const m = frames.mark(); await sleep(ms); if (frames.since(m).frames === 0) return true; } return false; }
const rows = (s) => s?.log?.rows || [];
const row = (s, id) => rows(s).find((r) => r.id === id);

await d.send({ cmd: 'resize', w: 1440, h: 900 });
await scene('chat');
await ui('check-server', FRONT);
await until('the login step', (s) => s.signinStep === 'Login');
await ui('sign-in-password', FRONT, seed.password, totpNow(seed.secret));
await until('signed in', (s) => s.signedIn && s.online, 30000);
await ui('usage-clock', 'off');
await ui('select-project', 'lantern');
await until('Lantern open', (s) => s.project === 'lantern');
await ui('tab', 'workbench');
await sleep(1500);
const PICS = `live:${seed.pics}`;
const lay = async (px, key = PICS) => {
  if (!px) return ui('wb-layout', JSON.stringify({ root: { t: 'leaf', _id: 1, key }, next_id: 2 }));
  const gw = (await state()).grid?.w || 1344, a = (100 * px) / (gw - 7);
  return ui('wb-layout', JSON.stringify({ root: { t: 'split', _id: 1, dir: 'row', sizes: [a, 100 - a], kids: [{ t: 'leaf', _id: 2, key }, { t: 'leaf', _id: 3, key: null }] }, next_id: 4 }));
};
const empty = () => ui('wb-layout', JSON.stringify({ root: { t: 'leaf', _id: 1, key: null }, next_id: 2 }));

// ─── Growing boxes (next-2.md F): the composer at 1, 2, 4 and 10 lines, the caret at its end and at its start ───
if (mode === 'boxes') {
  const { execFileSync } = await import('node:child_process');
  const { grabAt } = await import('./tools/xwin.mjs');
  const OUT = process.env.BOXES_OUT || '/tmp/rv-boxes';
  (await import('node:fs')).mkdirSync(OUT, { recursive: true });
  await scene('chat'); await lay(null); await calm(800);
  const L = ['Put the lane map beside the list,', 'and below it on a phone.', 'Light the stalls that are open,', 'and grey out the rest.', 'The stage has five slots,', 'the drums at seven,', 'the choir at eight,', 'then the boats come in,', 'then the lanterns,', 'and the music square shuts at eleven.'];
  for (const n of [1, 2, 4, 10]) for (const at of ['end', 'start']) {
    await ui('composer-focus'); await ui('composer-text', L.slice(0, n).join('\n')); await sleep(300);
    if (at === 'start') { await d.send({ cmd: 'key', text: 'Home', mods: ['ctrl'] }); await sleep(300); }
    await calm(300);
    const w = (await state()).window;
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${w.w}x${w.h}`, '-i', `${process.env.DISPLAY}+${grabAt(w)}`, '-frames:v', '1', join(OUT, `composer-${n}-${at}.png`)]);
    console.log(`ok    composer-${n}-${at}.png  ${JSON.stringify((await state()).composer || {}).slice(0, 160)}`);
  }
  await ui('composer-text', ''); try { app.kill(); } catch { /* gone */ } d.close(); process.exit(0);
}

// ─── Row 12 at the largest text size, 1440x900 and 1024x700: the cards with long texts ───
if (mode === 'cards') {
  const { execFileSync } = await import('node:child_process');
  const { grabAt } = await import('./tools/xwin.mjs');
  const OUT = process.env.BOXES_OUT || '/tmp/rv-boxes';
  (await import('node:fs')).mkdirSync(OUT, { recursive: true });
  for (const [w, h] of [[1440, 900], [1024, 700]]) {
    await d.send({ cmd: 'resize', w, h });
    for (const sc of ['perm-long', 'q-long', 'hp-long', 'pc-long', 'chat-bash-lines', 'factory-long']) {
      await scene(sc); await lay(null); await calm(600);
      await ui('chat-font', 'max'); await calm(400);
      if (sc === 'factory-long') { await ui('fr-toggle', 'shot-fr', 'fu'); await calm(300); }
      await ui('log-jump'); await calm(600, 6000);
      const win = (await state()).window;
      execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${win.w}x${win.h}`, '-i', `${process.env.DISPLAY}+${grabAt(win)}`, '-frames:v', '1', join(OUT, `max-${sc}-${w}.png`)]);
      console.log(`ok    max-${sc}-${w}.png`);
      await ui('chat-font', 'reset');
    }
  }
  try { app.kill(); } catch { /* gone */ } d.close(); process.exit(0);
}

// ─── 500 entries: opening, scrolling end to top, idle ───
await empty();
await scene(mode === '500-short' ? 'probe-500-short' : 'probe-500');
await calm();
for (let k = 0; k < 3; k++) {
  await empty(); await calm(400);
  const m = frames.mark(), t0 = Date.now();
  await lay(null);
  const s = await until('500 rows in the log', (s) => rows(s).length >= 500 && rows(s).some((r) => r.y != null), 20000);
  const tRows = Date.now() - t0;
  await calm(500);
  const f = frames.since(m);
  out[`open${k}`] = { ms: tRows, settledMs: Date.now() - t0 - 500, frames: f.frames, p95: f.p95, max: f.max };
  console.log(`open ${k}: rows after ${tRows} ms, settled ${Date.now() - t0 - 500} ms, ${f.frames} frames, p95 ${f.p95} ms, max ${f.max} ms${s ? '' : ' (rows not seen)'}`);
}
{
  await ui('log-jump'); await calm(400);
  let jumps = 0, steps = 0, stuck = 0;
  const m = frames.mark();
  for (let i = 0; i < 400; i++) {
    const a = await state();
    await ui('log-scroll', '-700');
    await sleep(60);
    const b = await state();
    steps++;
    const both = rows(a).filter((r) => r.y != null).map((r) => [r, row(b, r.id)]).filter(([, x]) => x?.y != null);
    const moved = both.map(([r, x]) => Math.round(x.y - r.y));
    const uniq = [...new Set(moved)];
    if (uniq.length > 1 && Math.max(...uniq) - Math.min(...uniq) > 2) { jumps++; if (jumps <= 3) console.log(`   rows moved unevenly at step ${i}: ${JSON.stringify(both.slice(0, 6).map(([r, x]) => [r.id, Math.round(r.y), Math.round(x.y), r.h, x.h]))}`); }
    if (uniq.length === 1 && uniq[0] === 0) { if (++stuck >= 3) break; } else stuck = 0;
  }
  const f = frames.since(m);
  out.scroll = { steps, jumps, frames: f.frames, p95: f.p95, max: f.max, over16: f.over16 };
  check(`scrolled end to top in ${steps} steps: no row moved unlike its neighbours`, jumps === 0, out.scroll);
  await calm(500);
  const m2 = frames.mark(); await sleep(3000);
  check('500 entries, still: no frames for 3 s', frames.since(m2).frames === 0, frames.since(m2));
  const s = await state();
  out.folds500 = rows(s).filter((r) => r.fold?.folded).length;
  console.log(`   folded rows known after the scroll: ${out.folds500} (of 70 long)`);
}
if (/^500/.test(mode || '')) { console.log(JSON.stringify(out)); try { app.kill(); } catch { /* gone */ } d.close(); process.exit(0); }

// ─── Across the limit: the wrapped paragraph, wide then narrow; the largest text ───
await scene('chat-fold');
await lay(null); await calm();
await ui('log-show', 'shot-fwrap'); await calm(400);
let s = await state();
const wide = row(s, 'shot-fwrap')?.fold;
await lay(360); await calm(500);
await ui('log-show', 'shot-fwrap'); await calm(400);
s = await state();
const narrow = row(s, 'shot-fwrap')?.fold;
check('the paragraph: whole when wide, folded at a 360 px panel', wide && !wide.folded && narrow?.folded, { wide, narrow });
await lay(null); await calm(500);
s = await state();
check('…wide again: whole', !row(s, 'shot-fwrap')?.fold?.folded, row(s, 'shot-fwrap')?.fold);
await ui('chat-font', 'max'); await calm(500);
await ui('log-show', 'shot-f10'); await calm(400);
s = await state();
check(`largest text (${s.log?.textSize}): 10 short lines whole, the paragraph folded`, row(s, 'shot-f10')?.fold && !row(s, 'shot-f10').fold.folded && row(s, 'shot-fwrap')?.fold?.folded, { f10: row(s, 'shot-f10')?.fold, wrap: row(s, 'shot-fwrap')?.fold });
// (Opening at the largest size keeps its top too.)
const y0 = row(s, 'shot-f10')?.y;
await ui('chat-font', 'reset'); await calm(500);

// ─── Several open, and a message arriving under an open one ───
await ui('log-show', 'shot-f11'); await calm(300);
for (const id of ['shot-f11', 'shot-fcol', 'shot-f40']) { await ui('fold-toggle', id); await calm(300); }
// The driver reports a fold only for rows that are drawn: each is brought into view before it is read (five rows do not
// fit one screen, so reading them all from one state failed on a good build).
const seen = {};
for (const id of ['shot-f11', 'shot-fcol', 'shot-f40', 'shot-fown', 'shot-fsys']) { await ui('log-show', id); await calm(300); seen[id] = row(await state(), id)?.fold || null; }
check('three opened, the others folded', ['shot-f11', 'shot-fcol', 'shot-f40'].every((id) => seen[id]?.open) && ['shot-fown', 'shot-fsys'].every((id) => seen[id]?.folded), seen);
await ui('log-show', 'shot-f40'); await calm(400);
s = await state();
const before = row(s, 'shot-f40');
await scene('probe-fold-more');
await until('the new message', (x) => row(x, 'shot-fnew') || rows(x).some((r) => /fnew/.test(r.id)), 8000);
await calm(500);
s = await state();
const after = row(s, 'shot-f40');
check('a message arriving while one is read open: still open, its top where it was, the log not pulled to the end', after?.fold?.open && Math.abs((after?.y ?? 1e9) - (before?.y ?? 0)) <= 1 && !s.log.following, { before: [before?.y, before?.fold?.open], after: [after?.y, after?.fold?.open], following: s.log?.following });

// ─── Show more while Claude writes ───
await scene('chat-fold');
await calm(500);
await scene('probe-fold-stream');
await ui('log-jump'); await calm(800, 6000);
s = await state();
const f40 = row(s, 'shot-f40');
check('Claude writing, the log at its end: following', s.log?.following, { following: s.log?.following });
if (f40?.fold?.open) { await ui('fold-toggle', 'shot-f40'); await calm(300); await ui('log-jump'); await calm(500, 6000); s = await state(); }
const fb = row(s, 'shot-f40');
if (fb?.y != null) {
  await ui('fold-toggle', 'shot-f40'); await sleep(500);
  const fa = row(await state(), 'shot-f40');
  check('…Show more on a message in view while writing: its top stays', fa?.fold?.open && Math.abs(fa.y - fb.y) <= 1, { before: fb.y, after: fa?.y, open: fa?.fold?.open });
} else console.log('(skipped: the 40-line message is not in view at the end while writing)');
await scene('chat-fold'); await calm(500);

// ─── A press where a hidden link lies; a drag across a folded bubble, copied ───
await scene('probe-fold-link');
await lay(null); await calm(800);
await ui('log-show', 'shot-flink'); await calm(500);
s = await state();
const lk = row(s, 'shot-flink');
check('the linked message folded', lk?.fold?.folded, lk?.fold);
if (lk?.y != null) {
  const t = await ui('log-texts');
  const texts = t?.texts;
  // A folded message lays out only its shown lines (Apps round 3), so it is found by its first line, not the hidden link.
  const mine = Array.isArray(texts) ? texts.find((x) => JSON.stringify(x).includes('Notes for the map, from the council')) : null;
  console.log(`   the linked text's rect: ${JSON.stringify(mine)?.slice(0, 200)}`);
  // The link is on line 9: under the six shown lines (lh 13 × 1.5 ≈ 20) and the 44 px control.
  // The line height from the rect: an older client laid out all 14 lines, a newer one the six it shows.
  const shownLines = mine && typeof mine.text === 'string' ? mine.text.split('\n').length : 6;
  const r = mine, lh = r ? r.h / Math.max(1, shownLines) : 19.5;
  const x = r?.x != null ? r.x + 80 : 900, y = r?.y != null ? r.y + 8.5 * lh : null;
  if (y != null) {
    await d.send({ cmd: 'mouse', kind: 'move', x, y }); await sleep(200);
    await d.send({ cmd: 'mouse', kind: 'click', x, y }); await sleep(600);
    check('a press where the hidden link lies opens nothing', !existsSync(URLS) || !readFileSync(URLS, 'utf8').includes('hidden-link'), existsSync(URLS) ? readFileSync(URLS, 'utf8') : '(no url opened)');
    // A drag from the message above to the one below, over the folded bubble; Ctrl+C.
    const top = r.y - 30, bottom = r.y + 6 * lh + 44 + 40;   // under the six shown lines and the control, either client
    await d.send({ cmd: 'mouse', kind: 'drag', x: 400, y: top, toX: 1100, toY: bottom, steps: 12 }); await sleep(300);
    await d.send({ cmd: 'key', text: 'c', mods: ['ctrl'] }); await sleep(400);
    const after = await ui('log-texts');
    const clip = after?.clipboard || '';
    console.log(`   selection: ${JSON.stringify((after?.selection || '').slice(0, 160))}`);
    check('…a drag across the folded bubble, copied: the hidden lines too, with their line breaks', /hidden-link/.test(clip) && /note 13/.test(clip) && /\n- note 2/.test(clip), clip.slice(0, 300));
  } else console.log('(skipped: no rect for the linked text from log-texts)');
}
const m3 = frames.mark(); await sleep(3000);
check('the end, still: no frames for 3 s', frames.since(m3).frames === 0, frames.since(m3));
console.log(JSON.stringify(out));
try { app.kill(); } catch { /* gone */ }
await scene('base');
d.close();
process.exit(bad ? 1 : 0);
