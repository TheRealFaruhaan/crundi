#!/usr/bin/env node
/**
 * The web page's and the compact chat page's pictures for part G (clients-plan.md), by name, at the plan's sizes,
 * from a steps file, against a dev Crundi (pair.sh). Each step opens a fresh page signed in with the instance's
 * own key, does what it lists, and saves <out>/<name>.png. The same names are used for every client, so
 * side-by-side.mjs can lay them out.
 *
 *   node web-shots.mjs --server <port> --key-file <data>/.api-key --steps <steps.json> --out <dir> [--width 390 --height 844] [--only g02,g06]
 * A step's own width and height win over --width/--height (one steps file for web-1440 and web-390).
 *
 * steps.json: [{ "name": "g02-arrow-open", "path": "/", "width": 1440, "height": 900,
 *               "do": [ { "click": "<css>" } | { "clickText": "<text>", "within": "<css>" } | { "right": "<css>" }
 *                     | { "eval": "<js>" } | { "wait": 800 } | { "until": "<js that returns true>", "max": 8000 } ] }]
 * A step whose action finds nothing fails by name (the picture would show the wrong thing), and the run goes on.
 * Binds nothing; Chrome is the server's own headless module, its profile in a temp folder. Exit 1 if a step failed.
 */
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 && a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : d; };
const SERVER = Number(opt('server', 0)), OUT = opt('out', ''), STEPS = opt('steps', '');
if (!SERVER || !OUT || !STEPS || !opt('key-file', '')) { console.error('usage: web-shots.mjs --server <port> --key-file <file> --steps <json> --out <dir> [--only a,b]'); process.exit(2); }
const KEY = readFileSync(opt('key-file'), 'utf8').trim();
const only = opt('only', '') ? new Set(opt('only').split(',')) : null;
const steps = JSON.parse(readFileSync(STEPS, 'utf8')).filter((s) => !only || only.has(s.name) || only.has(s.name.split('-')[0]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const base = `http://127.0.0.1:${SERVER}`;
mkdirSync(OUT, { recursive: true });

const scratch = mkdtempSync(join(tmpdir(), 'web-shots-'));
writeFileSync(join(scratch, '.env'), '');
Object.assign(process.env, { DATA_DIR: scratch, DOTENV_PATH: join(scratch, '.env'), CRUNDI_DEV: '1', CRUNDI_CHROME_IDLE_MS: '600000' });
const browser = await import(join(ROOT, 'src', 'browser-headless.js'));
if (!browser.isSupported()) { console.error('no Chrome (set CRUNDI_CHROME)'); process.exit(1); }
const k = 'web-shots';
const call = async (m) => { const r = await browser.handle({ key: k, ...m }); if (!r.ok) throw new Error(`${m.type}: ${r.error}`); return r; };
// The module answers with the result as JSON text (a string as itself): read it back, so false is false.
const ev = async (code) => { const r = (await call({ type: 'browserEval', code })).result; try { return JSON.parse(r); } catch { return r; } };
const q = (s) => JSON.stringify(s);
// One action: true when it found what it acts on.
const act = async (d) => {
  if (d.wait) { await sleep(d.wait); return true; }
  if (d.eval) { await ev(d.eval); return true; }
  if (d.until) { const end = Date.now() + (d.max || 8000); while (Date.now() < end) { if (await ev(`!!(${d.until})`)) return true; await sleep(200); } return false; }
  const find = d.clickText
    ? `[...document.querySelectorAll(${q(d.within || 'button, a, [role=button], [role=menuitem], li, div')})].reverse().find((e) => e.offsetParent !== null && e.textContent.trim() === ${q(d.clickText)})`
    : `document.querySelector(${q(d.click || d.right)})`;
  const how = d.right
    ? `e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.getBoundingClientRect().x + 4, clientY: e.getBoundingClientRect().y + 4 }))`
    : 'e.click()';
  return !!(await ev(`(() => { const e = ${find}; if (!e) return false; e.scrollIntoView({ block: 'nearest' }); ${how}; return true; })()`));
};

let failed = 0, session = null;
try {
  const s = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: KEY }) })).json();
  if (!s.ok) throw new Error('sign-in refused: ' + s.error);
  session = s;
  await fetch(base + '/api/whatsnew/seen', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: '{}' }).catch(() => {});
  for (const st of steps) {
    const W = st.width || Number(opt('width', 1440)), H = st.height || Number(opt('height', 900));
    try {
      await call({ type: 'browserOpen', url: base + '/dev/web-shots-start', width: W, height: H, mobile: W < 600, dpr: 1 });
      await ev(`localStorage.setItem("crundi_token", ${q(session.token)}); localStorage.setItem("crundi_refresh", ${q(session.refreshToken)}); "ok"`);
      await call({ type: 'browserNavigate', url: base + (st.path || '/') });
      await sleep(st.settle ?? 2500);
      let missing = '';
      for (const d of st.do || []) { if (!(await act(d))) { missing = JSON.stringify(d); break; } await sleep(d.after ?? 400); }
      const shot = await call({ type: 'browserScreenshot' });
      writeFileSync(join(OUT, st.name + '.png'), Buffer.from(shot.data, 'base64'));
      if (missing) { failed++; console.log(`FAIL ${st.name} (${W}x${H}): found nothing for ${missing}; the picture is what was on screen`); }
      else console.log(`ok   ${st.name} (${W}x${H})`);
    } catch (e) { failed++; console.log(`FAIL ${st.name}: ${e.message}`); }
    finally { await browser.handle({ type: 'browserClose', key: k }).catch(() => {}); }
  }
} catch (e) { console.error('web-shots: ' + e.message); failed++; }
finally {
  await browser.shutdown().catch(() => {});
  rmSync(scratch, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
