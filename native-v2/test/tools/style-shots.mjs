#!/usr/bin/env node
// The web's twin of the gallery's pictures (test/gallery.mjs): each block of
// /dev/style the gallery has a section for, photographed in a headless
// Chrome with a 1440 x 900 window, into screens/redesign-8/1/gallery-<key>-web.png.
// Chrome runs with a profile folder of its own (gone after), never the
// person's; the server is a stub one (tools/stub-server.sh, --dev).
//
//   tools/pc-run.sh node test/tools/style-shots.mjs http://127.0.0.1:4830 [4832]
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER = process.argv[2] || 'http://127.0.0.1:4830';
const PORT = Number(process.argv[3] || 4832);
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
// SHOTS_AREA=2: delivery 2's controls (gallery/chat.rs), into redesign-8/2.
const AREA = process.env.SHOTS_AREA === '2' ? '2' : '1';
const OUT = fileURLToPath(new URL(`../../screens/redesign-8/${AREA}/`, import.meta.url));
// (key, the block's id on /dev/style): gallery.rs SECTIONS.
const BLOCKS = [['button', 'c-button'], ['ib', 'c-ib'], ['split', 'c-split'], ['pill', 'c-pill'], ['seg', 'c-seg'], ['field', 'c-field'], ['kbd', 'c-kbd'],
  ['switch', 'c-switch'], ['check', 'p-check'], ['menu', 'c-menu'], ['select', 'p-select'], ['card', 'c-card'], ['row', 'c-row'], ['tag', 'p-tag'],
  ['dot', 'c-dot'], ['count', 'c-count'], ['ask', 'p-ask'], ['form', 'p-form'], ['toast', 'c-toast'], ['when', 'pg-when'],
  ['meters', 'c-meters'], ['panel', 'c-panel'], ['rail', 'c-rail'], ['jump', 'c-jump'], ['crop', 'c-crop'], ['conn', 'c-conn'], ['mark', 'c-crumark']];
const BLOCKS_2 = [['ctx', 'c-ctx'], ['gauge', 'c-gauge'], ['parked', 'c-parked'], ['pkstrip', 'c-pkstrip'], ['wait', 'c-wait'], ['alert', 'c-alert'], ['rec', 'c-rec'],
  ['pop', 'c-pop'], ['chic', 'c-chic'], ['split', 'c-split'], ['row2', 'c-row2'], ['field', 'c-field'], ['menu', 'c-menu']];
if (AREA === '2') BLOCKS.splice(0, BLOCKS.length, ...BLOCKS_2);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(join(tmpdir(), 'crundi-style-shots-'));
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORT}`, '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', '--window-size=1440,900', 'about:blank'], { stdio: 'ignore' });
const done = () => { try { chrome.kill(); } catch { /* gone */ } try { rmSync(profile, { recursive: true, force: true }); } catch { /* gone */ } };
process.on('exit', done);

let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page'); } catch { /* not yet */ }
}
if (!target) { console.error('Chrome did not start'); process.exit(2); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let n = 0;
const waiting = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;

await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.enable');
await send('Page.navigate', { url: `${SERVER}/dev/style` });
for (let i = 0; i < 50; i++) { await sleep(200); if (await evaluate('document.readyState') === 'complete') break; }
await evaluate('document.fonts.ready.then(() => true)');
await sleep(500);
mkdirSync(OUT, { recursive: true });
let made = 0;
for (const [key, id] of BLOCKS) {
  const r = await evaluate(`(() => { const el = document.getElementById(${JSON.stringify(id)}); if (!el) return null; el.scrollIntoView({ block: 'start' }); const b = el.getBoundingClientRect(); return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: Math.min(b.height, 1800) }; })()`);
  if (!r) { console.log(`no block ${id} on /dev/style`); continue; }
  await sleep(150);
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: r.x, y: r.y, width: r.w, height: r.h, scale: 1 } });
  if (!shot.result?.data) { console.log(`no picture of ${id}`, shot.error); continue; }
  writeFileSync(join(OUT, `gallery-${key}-web.png`), Buffer.from(shot.result.data, 'base64'));
  made++;
}
console.log(`${made} of ${BLOCKS.length} blocks photographed into ${OUT}`);
ws.close();
done();
process.exit(made === BLOCKS.length ? 0 : 1);
