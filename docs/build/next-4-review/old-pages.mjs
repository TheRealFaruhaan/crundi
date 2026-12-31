#!/usr/bin/env node
// What an older client's pages show on this server (task 6 of step 2): opens <base><path> in headless Chrome,
// signed in as the owner, and saves a screenshot, the page's text and its console errors.
//   node old-pages.mjs --base http://127.0.0.1:4728 --key-file <data>/.api-key --out <dir> [--width 1440 --height 900] [--path /] [--name home]
// Chrome is the server's own headless module, its profile in a temp folder. Binds nothing.
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const base = opt('base', 'http://127.0.0.1:4728');
const KEY = readFileSync(opt('key-file'), 'utf8').trim();
const OUT = opt('out', '/tmp/old-pages'); mkdirSync(OUT, { recursive: true });
const W = Number(opt('width', 1440)), H = Number(opt('height', 900));
const paths = opt('path', '/').split(',');
const name = opt('name', 'page');
const clicks = (opt('click', '') || '').split('|').filter(Boolean);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const scratch = mkdtempSync(join(tmpdir(), 'old-pages-'));
writeFileSync(join(scratch, '.env'), '');
Object.assign(process.env, { DATA_DIR: scratch, DOTENV_PATH: join(scratch, '.env'), CRUNDI_DEV: '1', CRUNDI_CHROME_IDLE_MS: '600000' });
const browser = await import(join(ROOT, 'src', 'browser-headless.js'));
const k = 'old-pages';
const ev = async (c) => { const r = await browser.handle({ type: 'browserEval', key: k, code: c }); if (!r.ok) throw new Error(r.error); return r.result; };
try {
  const s = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: KEY }) })).json();
  if (!s.ok) throw new Error('sign-in refused: ' + s.error);
  await fetch(base + '/api/whatsnew/seen', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: '{}' }).catch(() => {});
  const o = await browser.handle({ type: 'browserOpen', key: k, url: base + '/dev/old-pages-start', width: W, height: H, mobile: W < 600, dpr: 1 });
  if (!o.ok) throw new Error('could not open a page: ' + o.error);
  await ev(`localStorage.setItem("crundi_token", ${JSON.stringify(s.token)}); localStorage.setItem("crundi_refresh", ${JSON.stringify(s.refreshToken)}); "ok"`);
  let i = 0;
  for (const p of paths) {
    const nav = await browser.handle({ type: 'browserNavigate', key: k, url: base + p });
    if (!nav.ok) throw new Error('could not open ' + p + ': ' + nav.error);
    await ev(`(() => { window.__errs = []; const e = console.error.bind(console); console.error = (...x) => { window.__errs.push(x.map(String).join(' ').slice(0, 300)); e(...x); }; window.addEventListener('error', (x) => window.__errs.push('onerror ' + x.message)); window.addEventListener('unhandledrejection', (x) => window.__errs.push('rejection ' + String(x.reason && x.reason.message || x.reason))); return 1; })()`);
    await sleep(5000);
    for (const c of clicks) {
      const r = await ev(`(() => { const want = ${JSON.stringify(c)}; const el = [...document.querySelectorAll('button, a, [role=button], [role=tab], li, div, span')].filter((e) => e.offsetParent && (e.getAttribute('aria-label') === want || e.textContent.trim() === want)).pop(); if (!el) return 'no ' + want; el.click(); return 'clicked ' + want; })()`);
      console.log('  ' + r);
      await sleep(2500);
    }
    const shot = await browser.handle({ type: 'browserScreenshot', key: k });
    const tag = `${name}-${i++}-${W}`;
    if (shot.ok) writeFileSync(join(OUT, tag + '.png'), Buffer.from(shot.data, 'base64'));
    const text = await ev(`document.body.innerText.slice(0, 6000)`);
    const errs = await ev(`JSON.stringify(window.__errs || [])`);
    writeFileSync(join(OUT, tag + '.txt'), String(text));
    console.log(`${p} at ${W}x${H}: ${join(OUT, tag + '.png')}\n  console errors: ${errs}\n  text: ${String(text).replace(/\s+/g, ' ').slice(0, 700)}`);
  }
} catch (err) {
  console.error('old-pages: ' + (err.message || err)); process.exitCode = 2;
} finally {
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  await browser.shutdown().catch(() => {});
  rmSync(scratch, { recursive: true, force: true });
}
