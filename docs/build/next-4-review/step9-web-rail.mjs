#!/usr/bin/env node
/**
 * Step 9, C: the web rail against a dev Crundi with the worktrees seed (project trees). F99 the rows' order with every
 * group open (to /tmp/rv9-order-web.txt, for the comparison with the PC's and Android's); F98 the icons; F100 a page
 * loaded with an own, a grouped and a gone worktree open, closed again stays closed through a worktrees event, and the
 * phone's project sheet.
 *
 *   node step9-web-rail.mjs --port 4721 --key-file <seed>/data/.api-key --out <dir>
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const drop = (w) => { if (!w?.dir) return; const app = execFileSync('git', ['-C', w.dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim().replace(/\/\.git$/, ''); execFileSync('git', ['-C', app, 'worktree', 'remove', '--force', w.dir]); execFileSync('git', ['-C', app, 'branch', '-D', w.branch || w.name]); };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
const PORT = Number(opt('port')), KEYF = opt('key-file'), OUT = opt('out');
mkdirSync(OUT, { recursive: true });
const P = 'trees';
const q = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const signIn = async (port, keyf) => (await (await fetch(`http://127.0.0.1:${port}/api/auth/local`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: q({ key: readFileSync(keyf, 'utf8').trim() }) })).json());
let own = await signIn(PORT, KEYF);
const api = async (p, method = 'GET', body) => (await fetch(`http://127.0.0.1:${PORT}${p}`, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + own.token }, body: body ? q(body) : undefined })).json();

const scratch = mkdtempSync(join(tmpdir(), 'rv9-rail-'));
writeFileSync(join(scratch, '.env'), '');
Object.assign(process.env, { DATA_DIR: scratch, DOTENV_PATH: join(scratch, '.env'), CRUNDI_DEV: '1', CRUNDI_CHROME_IDLE_MS: '600000' });
const browser = await import(join(ROOT, 'src', 'browser-headless.js'));
const k = 'rv9-rail';
const call = async (m) => { const r = await browser.handle({ key: k, ...m }); if (!r.ok) throw new Error(`${m.type}: ${r.error}`); return r; };
const ev = async (code) => { const r = (await call({ type: 'browserEval', code })).result; try { return JSON.parse(r); } catch { return r; } };


const results = {}; let failed = 0;
const check = (name, ok, info) => { results[name] = { ok: !!ok, info }; if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${info !== undefined ? ' ' + (typeof info === 'string' ? info : q(info)).slice(0, 700) : ''}`); };
const note = (name, info) => { results[name] = { note: info }; console.log(`note  ${name} ${(typeof info === 'string' ? info : q(info)).slice(0, 900)}`); };
const shot = async (name) => writeFileSync(join(OUT, `${name}.png`), Buffer.from((await call({ type: 'browserScreenshot' })).data, 'base64'));
const until = async (code, ms = 15000) => { for (let t = 0; t < ms; t += 300) { if (await ev(code)) return true; await sleep(300); } return false; };
const list = async () => api(`/api/worktrees?project=${P}`);

/** A fresh page load with <alias> as the last project; the arrows' open state as given (default all closed). */
async function load(alias, { W = 1440, H = 900, open = {} } = {}) {
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  own = await signIn(PORT, KEYF);
  const base = `http://127.0.0.1:${PORT}`;
  await call({ type: 'browserOpen', url: base + '/dev/web-shots-start', width: W, height: H, mobile: W < 600, dpr: 1 });
  await ev(`localStorage.setItem("crundi_token", ${q(own.token)}); localStorage.setItem("crundi_refresh", ${q(own.refreshToken)}); localStorage.setItem("crundi_last_project", ${q(alias)}); localStorage.setItem("crundi_wt_open", ${q(q(open))}); localStorage.setItem("crundi_rail_names", "1"); "ok"`);
  await call({ type: 'browserNavigate', url: base + '/' });
  await until(`!!document.querySelector('[data-tab="workbench"]')`);
  await ev(`(() => { window.__said = []; const o = CrundiToast.show; CrundiToast.show = function (m) { window.__said.push(String(m)); return o.apply(this, arguments); }; window.__req = []; const f = window.fetch; window.__wtReq = 0; window.fetch = function (u, o2) { const s = String(u); if (s.indexOf('/api/worktrees') >= 0) window.__req.push(s.replace(location.origin, '')); return f.apply(this, arguments); }; return 1; })()`);
  await sleep(2500);
}
const railState = () => ev(`(() => {
  const box = document.querySelector('#project-list .shl-wt[data-wtp="${P}"]');
  const arrow = document.querySelector('#project-list [data-worktree-toggle="${P}"]');
  const rows = box ? [...box.querySelectorAll('.shl-wt__row')].map((n) => ({ alias: n.dataset.alias || null, grp: n.dataset.worktreeGroup || null, open: n.getAttribute('aria-expanded'), on: n.classList.contains('is-on'), text: n.querySelector('.shl-wt__name') ? n.querySelector('.shl-wt__name').textContent.trim() : n.textContent.trim(), icon: (n.querySelector('svg.ic') || { innerHTML: '' }).innerHTML.slice(0, 60), sub: n.classList.contains('is-sub'), seen: (() => { const r = n.getBoundingClientRect(), l = document.getElementById('project-list').getBoundingClientRect(); return r.bottom > l.top && r.top < l.bottom; })() })) : null;
  return { project: (document.getElementById('current-project') || {}).textContent, wt: (document.getElementById('current-worktree') || {}).textContent, arrow: arrow ? arrow.getAttribute('aria-expanded') : null, rows, said: window.__said, stored: localStorage.getItem('crundi_wt_open') };
})()`);
const onRow = (s) => (s.rows || []).find((r) => r.on);

try {
  const l = await list();
  const by = Object.fromEntries(l.worktrees.map((w) => [w.alias, w]));
  const own1 = 'trees@spike-e2ab8c';
  const lena = l.worktrees.find((w) => w.kind === 'collaborator' && /lena/.test(w.name)).alias;
  const gone = l.worktrees.find((w) => w.state === 'gone').alias;

  // F100 a: an own worktree open at load: its project's rows open, its row marked and in view.
  await load(own1);
  await until(`!!document.querySelector('#project-list .shl-wt__row.is-on')`, 10000);
  let s = await railState();
  check('F100: loaded with an own worktree open: the rows open, its row is-on and in view', s.arrow === 'true' && onRow(s)?.alias === own1 && onRow(s)?.seen, { arrow: s.arrow, on: onRow(s), project: s.project, wt: s.wt });
  await shot('web-rail-own-open');
  // F98 and F99: every group opened, the order and icons read.
  for (let i = 0; i < 4; i++) { const n = await ev(`(() => { const g = [...document.querySelectorAll('#project-list .shl-wt[data-wtp="${P}"] .shl-wt__grp[aria-expanded="false"]')][0]; if (g) g.click(); return !!g; })()`); if (!n) break; await sleep(400); }
  s = await railState();
  const order = s.rows.map((r) => r.grp ? `[${r.grp}]` : (r.sub ? '  ' : '') + r.alias);
  writeFileSync('/tmp/rv9-order-web.txt', order.join('\n') + '\n');
  note('F99: the web rail order (all groups open)', order);
  const branchIcon = s.rows.find((r) => r.alias === own1).icon;
  const heads = s.rows.filter((r) => r.grp), subs = s.rows.filter((r) => r.sub);
  check('F98: every worktree row (in a group too) has the branch icon; each group heading its own, not the branch', subs.length > 0 && subs.every((r) => r.icon === branchIcon) && s.rows.filter((r) => r.alias && !r.sub).every((r) => r.icon === branchIcon) && heads.every((r) => r.icon !== branchIcon) && new Set(heads.map((r) => r.icon)).size === heads.length, { groups: heads.map((r) => r.grp), subs: subs.length });
  await ev(`document.getElementById('project-list').scrollTop = 1e6; 1`); await sleep(300);
  await shot('web-rail-groups-open');

  // F100 b: closed again stays closed, through a worktrees event (a worktree made elsewhere).
  await load(own1);
  await until(`!!document.querySelector('#project-list .shl-wt__row.is-on')`, 10000);
  await ev(`document.querySelector('#project-list [data-worktree-toggle="${P}"]').click(); 1`); await sleep(500);
  const before = await railState();
  const nb = `rv9/event-${Date.now() % 100000}`;
  const made = await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: nb });
  await sleep(4000);
  const reqs = await ev(`JSON.stringify(window.__req)`);
  s = await railState();
  check('F100: the project closed after load stays closed when a worktrees event comes', before.arrow === 'false' && s.arrow === 'false' && !s.rows, { before: before.arrow, after: s.arrow, made: made.ok, stored: s.stored, asked: reqs });
  // …and opened again by hand: the new worktree there, and a closed group stays closed.
  await ev(`document.querySelector('#project-list [data-worktree-toggle="${P}"]').click(); 1`); await sleep(1500);
  s = await railState();
  check('…opened again by hand: the new worktree is in the rows', (s.rows || []).some((r) => r.alias === made.worktree?.alias), (s.rows || []).length);
  drop(made.worktree);

  // F100 c: a grouped worktree (Lena's) open at load: its group opens too, its row marked.
  await load(lena);
  await until(`!!document.querySelector('#project-list .shl-wt__row.is-on')`, 10000);
  s = await railState();
  const cg = s.rows && s.rows.find((r) => r.grp === 'collaborator');
  check('F100: loaded with a grouped worktree open: its group open, its row is-on and in view', s.arrow === 'true' && cg?.open === 'true' && onRow(s)?.alias === lena && onRow(s)?.sub && onRow(s)?.seen, { arrow: s.arrow, group: cg, on: onRow(s) });
  await shot('web-rail-grouped-open');
  // The group closed by hand, then an event: stays closed.
  await ev(`document.querySelector('#project-list .shl-wt__grp[data-worktree-group="collaborator"]').click(); 1`); await sleep(500);
  const nb2 = `rv9/event2-${Date.now() % 100000}`;
  const made2 = await api('/api/worktrees/do', 'POST', { act: 'create', project: P, branch: nb2 });
  await sleep(4000);
  s = await railState();
  const cg2 = s.rows && s.rows.find((r) => r.grp === 'collaborator');
  check('F100: its group closed by hand stays closed when a worktrees event comes', cg2?.open === 'false' && (s.rows || []).some((r) => r.alias === made2.worktree?.alias), { group: cg2?.open, newRow: (s.rows || []).some((r) => r.alias === made2.worktree?.alias) });
  drop(made2.worktree);

  // F100 d: a gone worktree open at load: its project instead, said once; nothing marked, nothing forced open.
  await load(gone);
  await sleep(2500);
  s = await railState();
  check('F100: loaded with a gone worktree: its project opens and says so, no row marked', !s.wt && !onRow(s) && s.said.filter((x) => /That worktree is gone/.test(x)).length === 1, { project: s.project, wt: s.wt, said: s.said, arrow: s.arrow, on: onRow(s) || null });
  await shot('web-rail-gone-open');

  // F100 e: the phone (390): the project sheet shows the open worktree's row, marked, in view.
  await load(own1, { W: 390, H: 844 });
  await ev(`document.getElementById('shl-proj').click(); 1`); await sleep(1500);
  const ph = await ev(`(() => { const sh = document.getElementById('shl-projects'); if (!sh || sh.hidden) return { sheet: false }; const r = [...sh.querySelectorAll('.shl-wt__row[data-alias]')].find((n) => n.classList.contains('is-on')); const b = sh.querySelector('.shl-sheet__body').getBoundingClientRect(); const rr = r && r.getBoundingClientRect(); return { sheet: true, on: r ? r.dataset.alias : null, seen: !!rr && rr.bottom > b.top && rr.top < b.bottom, rows: sh.querySelectorAll('.shl-wt__row').length }; })()`);
  check('F100: the phone\'s project sheet: the open worktree\'s row marked and in view', ph.sheet && ph.on === own1 && ph.seen, ph);
  await shot('web-390-projects-sheet');
} catch (e) { console.error('FAILED:', e.stack || e); failed++; } finally {
  writeFileSync(join(OUT, 'step9-rail.json'), JSON.stringify(results, null, 1));
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  await browser.shutdown().catch(() => {});
  rmSync(scratch, { recursive: true, force: true });
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
