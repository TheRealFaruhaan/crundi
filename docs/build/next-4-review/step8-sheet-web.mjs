#!/usr/bin/env node
/**
 * Step 8, part 3: the web page's seven scenes for the side-by-side sheet, at 1440 (and the compact chat page of a
 * worktree's chat at 390), against a dev Crundi with the seed: the rail with groups open, a worktree's menu, New
 * worktree, Remove with something to lose, Remove refused, Clean up with two, an opened worktree. Each a picture
 * (<out>/sheet-<n>.png) and its words (<out>/sheet-web.json).
 *
 *   node step8-sheet-web.mjs --port 4681 --key-file <seed>/data/.api-key --seed <seed> --out <dir>
 *
 * Clean up's two are made here (detached worktrees with commits, their folders deleted) and cleared at the end.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 && a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : d; };
const PORT = Number(opt('port', 0)), KEYF = opt('key-file', ''), SEED = opt('seed', ''), OUT = opt('out', '');
if (!PORT || !KEYF || !SEED || !OUT) { console.error('usage: step8-sheet-web.mjs --port <p> --key-file <f> --seed <seed> --out <dir>'); process.exit(2); }
const P = 'trees', APP = join(SEED, 'repos', 'app');
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (s) => JSON.stringify(s);
const git = (cwd, ...x) => spawnSync('git', ['-c', 'user.name=Review', '-c', 'user.email=review@example.invalid', ...x], { cwd, encoding: 'utf8' });
mkdirSync(OUT, { recursive: true });

const signIn = async () => (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: q({ key: readFileSync(KEYF, 'utf8').trim() }) })).json();
// One sign-in for the API and the page (a new local sign-in ends the one before); renewed on a 401.
let own = await signIn();
const api = async (p, method = 'GET', body) => {
  const go = () => fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + own.token }, body: body ? q(body) : undefined });
  let r = await go(); if (r.status === 401) { own = await signIn(); r = await go(); }
  return r.json();
};
await api('/api/whatsnew/seen', 'POST', {});

const scratch = mkdtempSync(join(tmpdir(), 'rv8-sheet-'));
writeFileSync(join(scratch, '.env'), '');
Object.assign(process.env, { DATA_DIR: scratch, DOTENV_PATH: join(scratch, '.env'), CRUNDI_DEV: '1', CRUNDI_CHROME_IDLE_MS: '600000' });
const browser = await import(join(ROOT, 'src', 'browser-headless.js'));
const k = 'rv8-sheet';
const call = async (m) => { const r = await browser.handle({ key: k, ...m }); if (!r.ok) throw new Error(`${m.type}: ${r.error}`); return r; };
const ev = async (code) => { const r = (await call({ type: 'browserEval', code })).result; try { return JSON.parse(r); } catch { return r; } };
async function open(path, { last = P, names = '1', W = 1440, H = 900 } = {}) {
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  const page = await signIn(); // each page its own: a refresh token used twice ends its sign-in
  await call({ type: 'browserOpen', url: base + '/dev/web-shots-start', width: W, height: H, mobile: W < 600, dpr: 1 });
  await ev(`localStorage.setItem("crundi_token", ${q(page.token)}); localStorage.setItem("crundi_refresh", ${q(page.refreshToken)}); localStorage.setItem("crundi_rail_names", ${q(names)}); localStorage.setItem("crundi_last_project", ${q(last)}); "ok"`);
  await call({ type: 'browserNavigate', url: base + path });
  for (let i = 0; i < 40; i++) { await sleep(250); if (await ev(`!!document.querySelector('[data-project], textarea')`)) break; }
  await sleep(1800);
}
const words = {};
const keep = async (name, what) => {
  words[name] = await ev(`(() => { const vis = (e) => !e.hidden && e.getClientRects().length > 0; const outer = (l) => l.filter((e) => !l.some((o) => o !== e && o.contains(e))); const m = outer([...document.querySelectorAll('.shl-menu, .ds-menu, .ds-pop, [role=menu]')].filter(vis)); const d = outer([...document.querySelectorAll('[role=dialog], [role=alertdialog], .ds-dlg, dialog[open]')].filter(vis)); return { menu: m.map((e) => e.innerText.replace(/\\n+/g, ' | ')), dialog: d.map((e) => e.innerText.replace(/\\n+/g, ' | ')), ${what ? `extra: (${what})()` : 'extra: null'} }; })()`);
  writeFileSync(join(OUT, `sheet-${name}.png`), Buffer.from((await call({ type: 'browserScreenshot' })).data, 'base64'));
  console.log(`${name}: ${q(words[name]).slice(0, 300)}`);
};
const ARROW = `[...document.querySelectorAll('[data-worktree-toggle="${P}"]')].find((n) => !n.closest('.ds-sheet'))`;
const rowEl = (alias) => `[...document.querySelectorAll('[data-worktree-row="${alias}"]')].find((n) => !n.closest('.ds-sheet') && !n.closest('.shl-menu'))`;
const right = (el) => `(async () => { const e = ${el}; if (!e) return false; e.scrollIntoView({ block: 'center', behavior: 'instant' }); await new Promise((r) => setTimeout(r, 500)); const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.x + 20, clientY: r.y + 8 })); return true; })()`;
const click = (re, within = 'button, [role=menuitem], .ds-mi') => `(() => { const e = [...document.querySelectorAll(${q(within)})].reverse().find((x) => x.offsetParent && ${re}.test(x.textContent.trim())); if (e) e.click(); return !!e; })()`;
const esc = async () => { for (let i = 0; i < 3; i++) { await ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); 1`); await sleep(250); } };
const openRows = async () => {
  await ev(`(async () => { let a; for (let i = 0; i < 40 && !(a = ${ARROW}); i++) await new Promise((r) => setTimeout(r, 250)); if (!a) return 0; if (a.getAttribute('aria-expanded') !== 'true') a.click(); await new Promise((r) => setTimeout(r, 1500)); for (const kind of ['factory', 'collaborator', 'worker']) { const g = [...document.querySelectorAll('[data-worktree-group="' + kind + '"]')].find((n) => !n.closest('.ds-sheet')); if (g && g.getAttribute('aria-expanded') !== 'true') { g.click(); await new Promise((r) => setTimeout(r, 600)); } } return 1; })()`);
  await sleep(800);
};

let made = [];
try {
  const L = (await api(`/api/worktrees?project=${P}`)).worktrees;
  const lp = L.find((w) => w.branch === 'login-page');
  const lena = L.find((w) => w.kind === 'collaborator' && /lena/i.test(w.branch || ''));
  await open('/');
  await openRows();
  await ev(`(() => { const g = [...document.querySelectorAll('[data-worktree-group]')].find((n) => !n.closest('.ds-sheet')); if (g) g.scrollIntoView({ block: 'start', behavior: 'instant' }); return !!g; })()`); await sleep(500);
  await keep('1-rail');
  await ev(right(rowEl(lp.alias))); await sleep(1500);
  await keep('2-menu'); await esc();
  await ev(right(`document.querySelector('#project-list [data-project="${P}"]')`)); await sleep(600);
  await ev(click('/^New worktree/')); await sleep(800);
  await ev(`(() => { const i = [...document.querySelectorAll('input')].find((x) => x.getClientRects().length && x.closest('.ds-dlg, [role=dialog]')); if (!i) return 0; i.focus(); document.execCommand('insertText', false, 'feature/sheet'); return 1; })()`); await sleep(900);
  await keep('3-new'); await esc();
  await open('/'); await openRows();
  await ev(right(rowEl(lp.alias))); await sleep(1200);
  await ev(click('/^Remove/')); await sleep(1800);
  await keep('4-remove-lose'); await esc();
  if (lena) {
    await open('/'); await openRows();
    console.log('lena row found:', await ev(right(rowEl(lena.alias))), lena.alias); await sleep(1200);
    await ev(click('/^Remove/')); await sleep(1800);
    await keep('5-remove-refused'); await esc();
  }
  // Two gone, holding commits.
  const stamp = Date.now() % 100000;
  for (const [x, n] of [['a', 2], ['b', 1]]) {
    const dir = join(SEED, 'trees', 'hand', `rv8web-${stamp}-${x}`);
    git(APP, 'worktree', 'add', '-q', '--detach', dir, 'HEAD');
    for (let i = 0; i < n; i++) { writeFileSync(join(dir, `c${i}.txt`), `${x}${i}\n`); git(dir, 'add', '.'); git(dir, 'commit', '-qm', `rv8 web ${x}${i}`); }
    rmSync(dir, { recursive: true, force: true });
  }
  const nudge = await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: `rv8/web-nudge-${stamp}` });
  if (nudge.worktree) made.push(nudge.worktree.alias);
  await sleep(1500);
  await open('/'); await openRows();
  await ev(right(`document.querySelector('#project-list [data-project="${P}"]')`)); await sleep(600);
  await ev(click('/^Clean up/')); await sleep(1500);
  await keep('6-cleanup-two'); await esc();
  await open('/', { last: lp.alias }); await sleep(800);
  await keep('7-opened', `() => (document.querySelector('.shl-top, header') || document.body).innerText.replace(/\\s+/g, ' ').slice(0, 120)`);
  // The compact chat page of a chat in it, at 390.
  const c = await api('/api/ui-sessions/create', 'POST', { project: lp.alias });
  await open('/chat/' + c.id, { W: 390, H: 844 }); await sleep(800);
  await keep('7b-compact', `() => (document.querySelector('.cp-where') || {}).textContent || ''`);
  await api(`/api/ui-sessions/${c.id}/close`, 'POST', {});
  writeFileSync(join(OUT, 'sheet-web.json'), JSON.stringify(words, null, 1));
} catch (e) { console.error('FAILED:', e.stack || e); process.exitCode = 1; } finally {
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  await browser.shutdown().catch(() => {});
  rmSync(scratch, { recursive: true, force: true });
  const g = (await api(`/api/worktrees?project=${P}`)).worktrees.filter((w) => w.state === 'gone' && /rv8web-/.test(w.dir || ''));
  if (g.length) await api('/api/worktrees/do', 'POST', { act: 'prune', project: P, force: g.map((w) => w.alias) });
  for (const al of made) { const p = await api('/api/worktrees/remove?alias=' + encodeURIComponent(al)); await api('/api/worktrees/do', 'POST', { act: 'remove', alias: al, deleteBranch: true, token: p.token }); }
}
