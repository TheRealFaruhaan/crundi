#!/usr/bin/env node
/**
 * Step 9: stashing a part on the web page, live against a dev Crundi with the worktrees seed (project trees-quiet,
 * files rv9/* committed there by this script). At 1440 and 390: both headings' Stash, a file's menu, Stashes… with the
 * choice and a name, the toast said once, overlap and a held index.lock (stash-kept) without Try again, off with the
 * reason during a merge, the old server (pages of the new one on 1.21.11's API: nothing extra), 60 s still on the Git tab.
 *
 *   node step9-web-stash.mjs --port 4721 --old-port 4722 --key-file <seed>/data/.api-key --seed <seed> --out <dir>
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const PORT = Number(opt('port')), OLD = Number(opt('old-port', 0)), KEYF = opt('key-file'), SEED = opt('seed'), OUT = opt('out');
const OLDKEY = opt('old-key-file', '');
mkdirSync(OUT, { recursive: true });
const P = 'trees-quiet', REPO = join(SEED, 'repos', 'quiet');
const q = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const git = (...x) => execFileSync('git', ['-c', 'user.name=Rv', '-c', 'user.email=rv@example.invalid', ...x], { cwd: REPO, encoding: 'utf8' });
const L = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n') + '\n';
const ed = (s, n, to) => s.replace(`line ${n}\n`, `${to ?? 'EDIT ' + n}\n`);
const w = (p, c) => { mkdirSync(dirname(join(REPO, p)), { recursive: true }); writeFileSync(join(REPO, p), c); };

const signIn = async (port, keyf) => (await (await fetch(`http://127.0.0.1:${port}/api/auth/local`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: q({ key: readFileSync(keyf, 'utf8').trim() }) })).json());
let own = await signIn(PORT, KEYF);
const api = async (p, method = 'GET', body) => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + own.token }, body: body ? q(body) : undefined })).json();

const scratch = mkdtempSync(join(tmpdir(), 'rv9-web-'));
writeFileSync(join(scratch, '.env'), '');
Object.assign(process.env, { DATA_DIR: scratch, DOTENV_PATH: join(scratch, '.env'), CRUNDI_DEV: '1', CRUNDI_CHROME_IDLE_MS: '600000' });
const browser = await import(join(ROOT, 'src', 'browser-headless.js'));
const k = 'rv9-web';
const call = async (m) => { const r = await browser.handle({ key: k, ...m }); if (!r.ok) throw new Error(`${m.type}: ${r.error}`); return r; };
const ev = async (code) => { const r = (await call({ type: 'browserEval', code })).result; try { return JSON.parse(r); } catch { return r; } };
async function open({ port = PORT, keyf = KEYF, W = 1440, H = 900 } = {}) {
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  const page = await signIn(port, keyf);
  const base = `http://127.0.0.1:${port}`;
  await call({ type: 'browserOpen', url: base + '/dev/web-shots-start', width: W, height: H, mobile: W < 600, dpr: 1 });
  await ev(`localStorage.setItem("crundi_token", ${q(page.token)}); localStorage.setItem("crundi_refresh", ${q(page.refreshToken)}); localStorage.setItem("crundi_last_project", ${q(P)}); "ok"`);
  await call({ type: 'browserNavigate', url: base + '/' });
  for (let i = 0; i < 60; i++) { await sleep(250); if (await ev(`!!document.querySelector('[data-tab="git"]')`)) break; }
  await sleep(1200);
  // Toasts said, and every request the page makes, counted from here.
  await ev(`(() => { window.__said = []; const o = CrundiToast.show; CrundiToast.show = function (m) { window.__said.push(String(m)); return o.apply(this, arguments); };
    window.__req = []; const f = window.fetch; window.fetch = function (u, o2) { window.__req.push((o2 && o2.method || 'GET') + ' ' + String(u).replace(location.origin, '') + (o2 && o2.body && /stash/.test(String(o2.body)) ? ' ' + String(o2.body) : '')); return f.apply(this, arguments); };
    window.__raf = 0; const r = window.requestAnimationFrame; window.requestAnimationFrame = function (cb) { window.__raf++; return r.call(window, cb); }; return 1; })()`);
  await ev(`(() => { const t = [...document.querySelectorAll('[data-shl-nav="git"], [data-tab="git"]')].find((x) => x.offsetParent || x.getClientRects().length); if (t) t.click(); return !!t; })()`);
  for (let i = 0; i < 60; i++) { await sleep(250); if (await ev(`!!document.querySelector('.gt-f[data-file]')`)) break; }
  await sleep(1500);
}
const shot = async (name) => writeFileSync(join(OUT, `${name}.png`), Buffer.from((await call({ type: 'browserScreenshot' })).data, 'base64'));
const said = async () => ev(`JSON.stringify(window.__said)`);
const vis = `(e) => !e.hidden && e.getClientRects().length > 0`;
const menuWords = () => ev(`(() => { const vis = ${vis}; const m = [...document.querySelectorAll('.ds-menu, .ds-pop, [role=menu], .ds-sheet')].filter(vis).pop(); return m ? [...m.querySelectorAll('[role=menuitem], .ds-mi, .ds-sheet__row, button')].filter(vis).map((x) => (x.textContent.trim() || x.getAttribute('aria-label') || '') + (x.disabled || x.getAttribute('aria-disabled') === 'true' ? ' (off)' : '')) : null; })()`);
const heads = () => ev(`(() => { const vis = ${vis}; return [...document.querySelectorAll('[data-gt="s-stash-staged"], [data-gt="s-stash-changes"]')].filter(vis).map((b) => ({ gt: b.getAttribute('data-gt'), title: b.getAttribute('title') || b.getAttribute('aria-label'), off: !!b.disabled || b.getAttribute('aria-disabled') === 'true' || b.classList.contains('is-off'), row: [...b.parentElement.querySelectorAll('button')].map((x) => x.getAttribute('title') || x.getAttribute('aria-label') || x.textContent.trim()) })); })()`);
const press = (sel) => ev(`(() => { const vis = ${vis}; const e = [...document.querySelectorAll(${q(sel)})].filter(vis)[0]; if (e) e.click(); return !!e; })()`);
const rowMenu = (file, staged) => ev(`(() => { const vis = ${vis}; const e = [...document.querySelectorAll('.gt-f[data-file]')].filter(vis).find((x) => x.getAttribute('data-file') === ${q(file)} && x.getAttribute('data-staged') === '${staged ? 1 : 0}' && !x.closest('.gt-cdwrap, .gt-tool, .gt-fs')); if (!e) return false; const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 30, clientY: r.y + 8 })); return true; })()`);
const pick = (re) => ev(`(() => { const vis = ${vis}; const m = [...document.querySelectorAll('.ds-menu, .ds-pop, [role=menu], .ds-sheet')].filter(vis).pop(); const e = m && [...m.querySelectorAll('[role=menuitem], .ds-mi, .ds-sheet__row, button')].filter(vis).find((x) => ${re}.test(x.textContent.trim())); if (e) e.click(); return !!e; })()`);
const esc = async () => { await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 1`); await sleep(300); };
const status = () => git('status', '--porcelain', '--', 'rv9').replace(/\n+$/, '');
const until = async (code, ms = 20000) => { for (let t = 0; t < ms; t += 400) { if (await ev(code)) return true; await sleep(400); } return false; };
const stagedShown = `!!document.querySelector('.gt-f[data-staged="1"][data-file^="rv9/"]') && !!document.querySelector('.gt-f[data-staged="0"][data-file="rv9/x.txt"]')`;
const results = {}; let failed = 0;
const check = (name, ok, info) => { results[name] = { ok: !!ok, info }; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${info !== undefined ? ' ' + (typeof info === 'string' ? info : q(info)).slice(0, 600) : ''}`); };
const note = (name, info) => { results[name] = { note: info }; console.log(`note  ${name} ${(typeof info === 'string' ? info : q(info)).slice(0, 600)}`); };

function setUp() {
  git('reset', '-q', '--hard'); git('clean', '-fdq', '--', 'rv9');
  if (!existsSync(join(REPO, 'rv9', 'w.txt'))) { w('rv9/w.txt', L); w('rv9/x.txt', L); git('add', 'rv9'); git('commit', '-qm', 'rv9 files'); }
  w('rv9/w.txt', ed(L, 3)); git('add', 'rv9/w.txt'); w('rv9/w.txt', ed(ed(L, 3), 25));
  w('rv9/x.txt', ed(L, 10)); w('rv9/new.txt', 'new\n');
}
const stashes = () => git('stash', 'list', '--format=%H %gs').trim().split('\n').filter(Boolean);
const popAll = () => { for (let i = 0; i < 10 && stashes().length; i++) { try { git('checkout', '-q', '--', 'rv9'); } catch {} git('clean', '-fdq', '--', 'rv9'); try { git('stash', 'pop', '-q', '--index'); } catch { git('stash', 'drop', '-q'); } } };

try {
  for (const [W, H, tag] of [[1440, 900, '1440'], [390, 844, '390']].filter((x) => !process.env.RV9_SIZES || process.env.RV9_SIZES.split(',').includes(x[2]))) {
    popAll(); setUp();
    await open({ W, H });
    const h = await heads();
    check(`${tag}: both headings have their Stash, first in the row`, h.length === 2 && h.every((x) => x.row[0] === x.title) && h.some((x) => x.title === 'Stash the staged files') && h.some((x) => x.title === 'Stash these changes'), h);
    await shot(`web-${tag}-list`);
    await rowMenu('rv9/x.txt', false); await sleep(700);
    const m1 = await menuWords(); check(`${tag}: a changed file's menu: Stash this file just before Discard…`, !!m1 && m1.indexOf('Stash this file') >= 0 && m1.indexOf('Stash this file') === m1.findIndex((x) => /^Discard/.test(x)) - 1, m1);
    await shot(`web-${tag}-menu`); await esc();
    await rowMenu('rv9/w.txt', true); await sleep(700);
    const m2 = await menuWords(); check(`${tag}: a staged file's menu: Stash this file, no Discard…`, !!m2 && m2.includes('Stash this file') && !m2.some((x) => /^Discard/.test(x)), m2); await esc();
    // The Staged heading's Stash: one press, the staged part of w.txt only.
    await ev(`window.__said.length = 0; 1`);
    await press('[data-gt="s-stash-staged"]'); await sleep(2500);
    const s1 = await said();
    check(`${tag}: Stash the staged files: said once, with how it comes back`, s1.length === 1 && /^Stashed (rv9\/w\.txt|1 staged file)\. Stashes… brings them back$/.test(s1[0]), s1);
    check(`${tag}: …the staged part only went (w.txt keeps line 25, x.txt and new.txt stay)`, status().split('\n').sort().join('|') === [' M rv9/w.txt', ' M rv9/x.txt', '?? rv9/new.txt'].join('|') && readFileSync(join(REPO, 'rv9/w.txt'), 'utf8') === ed(L, 25), status());
    // A file's own Stash this file (unstaged x.txt), from its menu.
    await ev(`window.__said.length = 0; 1`);
    await rowMenu('rv9/x.txt', false); await sleep(600); await pick('/^Stash this file$/'); await sleep(2500);
    const s2 = await said();
    check(`${tag}: Stash this file: "Stashed rv9/x.txt. Stashes… brings them back", once; x.txt clean`, s2.length === 1 && s2[0] === 'Stashed rv9/x.txt. Stashes… brings them back' && !/x\.txt/.test(status()), { said: s2, status: status() });
    const sent = (await ev(`JSON.stringify(window.__req.filter((r) => /stash-save/.test(r)))`));
    check(`${tag}: what was sent: what staged alone, then what unstaged with the file`, sent.length === 2 && /"what":"staged"/.test(sent[0]) && !/"files"/.test(sent[0]) && /"what":"unstaged"/.test(sent[1]) && /"files":\["rv9\/x.txt"\]/.test(sent[1]) && !sent.some((x) => /"untracked"/.test(x)), sent);
    // Stashes… with the choice: put the staged part back first so both parts are there.
    popAll(); setUp(); check(`${tag}: the list shows both parts again (8 s poll)`, await until(stagedShown));
    const opened = await ev(`(() => { const vis = ${vis}; const b = [...document.querySelectorAll('button, [role=menuitem]')].filter(vis).find((x) => /^Stashes…?/.test((x.textContent || '').trim()) || /^Stashes/.test(x.getAttribute('title') || '')); if (b) b.click(); return b ? (b.textContent || b.getAttribute('title')).trim() : null; })()`);
    if (!opened) { await press('button.gt-more'); await sleep(500); await pick('/^Stashes/'); }
    await sleep(1200);
    const pop = await ev(`(() => { const vis = ${vis}; const segs = [...document.querySelectorAll('[data-gt="s-what"]')].filter(vis); const un = document.querySelector('.gt-pop__un'); return { parts: segs.map((x) => x.textContent.replace(/\\s+/g, ' ').trim()), chosen: (segs.find((x) => x.getAttribute('aria-checked') === 'true') || {}).textContent, untracked: !!un && !un.hidden, name: !!document.querySelector('[data-gt="s-msg"]') }; })()`);
    check(`${tag}: Stashes…: the choice Everything | Staged | Not staged with counts, Everything chosen, the untracked tick shown`, pop.parts.length === 3 && /^Everything/.test(pop.parts[0]) && /^Staged/.test(pop.parts[1]) && /^Not staged/.test(pop.parts[2]) && /^Everything/.test(pop.chosen || '') && pop.untracked && pop.name, pop);
    await shot(`web-${tag}-stashes`);
    // Its spacing: the choice and the name field 8 apart (the Director's look on the apps).
    const gap = await ev(`(() => { const c = document.querySelector('.gt-pop__what'); const f = document.querySelector('[data-gt="s-msg"]'); if (!c || !f) return null; const fb = (f.closest('.ds-field') || f).getBoundingClientRect(); return Math.round(fb.top - c.getBoundingClientRect().bottom); })()`);
    note(`${tag}: Stashes…: from the choice to the name field`, `${gap} px`);
    await ev(`(() => { const b = [...document.querySelectorAll('[data-gt="s-what"]')].find((x) => x.getAttribute('data-v') === 'staged'); b.click(); return 1; })()`); await sleep(300);
    const unHidden = await ev(`(() => { const un = document.querySelector('.gt-pop__un'); return !un || un.hidden; })()`);
    check(`${tag}: Staged chosen: the untracked tick goes`, unHidden);
    await ev(`(() => { const i = document.querySelector('[data-gt="s-msg"] input, input[data-gt="s-msg"], [data-gt="s-msg"]'); const x = i.tagName === 'INPUT' ? i : i.querySelector('input'); x.focus(); document.execCommand('insertText', false, 'rv9 named ${tag}'); return 1; })()`);
    await shot(`web-${tag}-stashes-staged`);
    await ev(`window.__said.length = 0; 1`);
    await press('[data-gt="s-save"]'); await sleep(2500);
    const s3 = await said(); const top = stashes()[0] || '';
    check(`${tag}: Stashes… Staged with a name: stashed by that name, staged only, said once`, s3.length === 1 && /On \S+: rv9 named/.test(top) && git('diff', '--cached', '--name-only', '--', 'rv9').trim() === '' && /w\.txt/.test(status()), { said: s3, top, status: status() });
    // Overlap: x.txt staged and changed on the same line; its Stash this file from the Staged row.
    popAll(); setUp();
    w('rv9/x.txt', ed(L, 10, 'STAGED 10')); git('add', 'rv9/x.txt'); w('rv9/x.txt', ed(L, 10, 'OTHER 10')); await until(`!!document.querySelector('.gt-f[data-staged="1"][data-file="rv9/x.txt"]')`);
    const before = status() + readFileSync(join(REPO, 'rv9/x.txt'), 'utf8');
    await ev(`window.__said.length = 0; 1`);
    await rowMenu('rv9/x.txt', true); await sleep(600); await pick('/^Stash this file$/'); await sleep(2500);
    const ov = await ev(`(() => { const vis = ${vis}; const t = document.body.innerText; return { words: (t.match(/[^\\n]*same lines[^\\n]*/) || [''])[0], tryAgain: [...document.querySelectorAll('button')].filter(vis).some((b) => /^Try again$/.test(b.textContent.trim())), said: window.__said }; })()`);
    check(`${tag}: overlap: the server's words, nothing touched, no Try again`, /rv9\/x\.txt has staged and unstaged changes on the same lines/.test(ov.words + ov.said.join(' ')) && !ov.tryAgain && status() + readFileSync(join(REPO, 'rv9/x.txt'), 'utf8') === before, ov);
    await shot(`web-${tag}-overlap`);
    // A held index.lock: the stash is made, the files cannot be put back (stash-kept), no Try again.
    popAll(); setUp(); await until(stagedShown);
    const n0 = stashes().length;
    writeFileSync(join(REPO, '.git', 'index.lock'), '');
    await ev(`window.__said.length = 0; 1`);
    await press('[data-gt="s-stash-changes"]'); await sleep(3000);
    const kept = await ev(`(() => { const vis = ${vis}; const t = document.body.innerText; return { words: (t.match(/[^\\n]*Nothing is lost[^\\n]*/) || [''])[0], tryAgain: [...document.querySelectorAll('button')].filter(vis).some((b) => /^Try again$/.test(b.textContent.trim())), said: window.__said }; })()`);
    rmSync(join(REPO, '.git', 'index.lock'), { force: true });
    check(`${tag}: index.lock held: stash-kept in the server's words, the stash there, no Try again`, /The stash was made, but .*Nothing is lost/.test(kept.words + kept.said.join(' ')) && stashes().length === n0 + 1 && !kept.tryAgain, kept);
    await shot(`web-${tag}-stash-kept`);
    // A merge under way: the Stash buttons off, with the reason.
    popAll(); setUp(); git('stash', 'push', '-q', '--include-untracked');
    git('checkout', '-q', '-b', `rv9-side-${tag}`); w('rv9/x.txt', ed(L, 5, 'SIDE')); git('commit', '-qam', 'side'); git('checkout', '-q', '-'); w('rv9/x.txt', ed(L, 5, 'MAIN')); git('commit', '-qam', 'main');
    try { git('merge', `rv9-side-${tag}`); } catch {}
    w('rv9/w.txt', ed(L, 3)); git('add', 'rv9/w.txt'); w('rv9/w.txt', ed(ed(L, 3), 25)); await until(`/merg/i.test(document.body.innerText) && !!document.querySelector('.gt-f[data-staged="1"]')`);
    const hm = await heads();
    check(`${tag}: a merge under way: the Stash buttons off, with the reason as their title`, hm.length >= 1 && hm.every((x) => x.off && /merge/i.test(x.title || '')), hm);
    await shot(`web-${tag}-merge`);
    git('reset', '-q', '--hard'); git('reset', '-q', '--hard', 'HEAD~1'); git('branch', '-qD', `rv9-side-${tag}`); git('checkout', '-q', '--', '.');
    try { git('stash', 'pop', '-q', '--index'); } catch {}
  }
  // The old server: pages of the new one on 1.21.11's API (old-newpages): nothing extra, nothing with what sent.
  if (OLD && OLDKEY) {
    await open({ port: OLD, keyf: OLDKEY });
    const h = await heads();
    const any = await ev(`document.querySelectorAll('[data-gt="s-stash-staged"], [data-gt="s-stash-changes"], [data-gt="s-what"], [data-gt="d-stash"]').length`);
    const first = await ev(`(() => { const e = document.querySelector('.gt-f[data-file]'); return e ? e.getAttribute('data-file') + ':' + e.getAttribute('data-staged') : null; })()`);
    let m = null;
    if (first) { const [f, s] = first.split(':'); await rowMenu(f, s === '1'); await sleep(600); m = await menuWords(); await esc(); }
    check('old server: no Stash on the headings, no choice, no Stash this file in a file\'s menu', !h.length && !any && (!m || !m.includes('Stash this file')), { heads: h, any, first, menu: m });
    await shot('web-old-list');
  }
  // 60 s still on the Git tab (1440): requests beyond the usual, frames asked for.
  popAll(); setUp();
  await open({});
  await sleep(20000);
  await ev(`window.__req.length = 0; window.__raf = 0; 1`);
  await sleep(60000);
  const still = await ev(`JSON.stringify({ req: window.__req, raf: window.__raf })`);
  note('still 60 s on the Git tab', still);
} catch (e) { console.error('FAILED:', e.stack || e); failed++; } finally {
  writeFileSync(join(OUT, 'step9-web.json'), JSON.stringify(results, null, 1));
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  await browser.shutdown().catch(() => {});
  rmSync(scratch, { recursive: true, force: true });
  try { popAll(); git('reset', '-q', '--hard'); git('clean', '-fdq', '--', 'rv9'); } catch {}
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
