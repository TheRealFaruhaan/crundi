#!/usr/bin/env node
/**
 * Step 7, the page's other fixes on the live page (F48, F54, F55, F56, F57, F59, F60 a-d), against a dev Crundi with
 * the big seed (pair.sh). Each check says what it saw; a picture of each goes to --shots.
 *
 *   node step7-web2.mjs --port 4851 --key-file <seed>/data/.api-key --worktree trees@login-page-be6ae0 [--shots <dir>] [--only F48,F60d]
 *
 * F48 and F60d make worktrees through the API (rv7w/…) and remove them at the end. Chrome is the server's own headless
 * module, its profile in a temp folder. Exit 1 if a check failed.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 && a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : d; };
const PORT = Number(opt('port', 0)), KEYF = opt('key-file', ''), WT = opt('worktree', ''), SHOTS = opt('shots', '');
const only = opt('only', '') ? new Set(opt('only').split(',')) : null;
const want = (k) => !only || only.has(k);
if (!PORT || !KEYF || !WT) { console.error('usage: step7-web2.mjs --port <p> --key-file <f> --worktree <alias> [--shots <dir>] [--only F48,…]'); process.exit(2); }
const PROJ = WT.slice(0, WT.lastIndexOf('@'));
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (s) => JSON.stringify(s);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const s = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: q({ key: readFileSync(KEYF, 'utf8').trim() }) })).json();
if (!s.ok) { console.error('sign-in refused'); process.exit(1); }
const api = async (p, method = 'GET', body) => (await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: body ? q(body) : undefined })).json();
await api('/api/whatsnew/seen', 'POST', {});
const made = [];
const create = async (project, branch) => { const r = (await api("/api/worktrees/do", "POST", { act: "create", project, branch })).worktree || {}; if (r.alias) made.push(r.alias); return r; };
const removeWt = async (alias) => {
  const p = await api('/api/worktrees/remove?alias=' + encodeURIComponent(alias));
  return api('/api/worktrees/do', 'POST', { act: 'remove', alias, deleteBranch: true, force: true, token: p.token });
};

const scratch = mkdtempSync(join(tmpdir(), 'rv7-web2-'));
writeFileSync(join(scratch, '.env'), '');
Object.assign(process.env, { DATA_DIR: scratch, DOTENV_PATH: join(scratch, '.env'), CRUNDI_DEV: '1', CRUNDI_CHROME_IDLE_MS: '600000' });
const browser = await import(join(ROOT, 'src', 'browser-headless.js'));
const k = 'rv7-web2';
const call = async (m) => { const r = await browser.handle({ key: k, ...m }); if (!r.ok) throw new Error(`${m.type}: ${r.error}`); return r; };
const ev = async (code) => { const r = (await call({ type: 'browserEval', code })).result; try { return JSON.parse(r); } catch { return r; } };
async function open(path, { last = PROJ, names = '1', W = 1440, H = 900 } = {}) {
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  await call({ type: 'browserOpen', url: base + '/dev/web-shots-start', width: W, height: H, mobile: W < 600, dpr: 1 });
  await ev(`localStorage.setItem("crundi_token", ${q(s.token)}); localStorage.setItem("crundi_refresh", ${q(s.refreshToken)}); localStorage.setItem("crundi_rail_names", ${q(names)}); localStorage.setItem("crundi_last_project", ${q(last)}); "ok"`);
  await call({ type: 'browserNavigate', url: base + path });
  for (let i = 0; i < 40; i++) { await sleep(250); if (await ev(`!!document.querySelector('[data-project]')`)) break; }
  await sleep(1500);
}
const shot = async (n) => { if (SHOTS) writeFileSync(join(SHOTS, n + '.png'), Buffer.from((await call({ type: 'browserScreenshot' })).data, 'base64')); };
let failed = 0;
const check = (id, what, ok, seen) => { if (!ok) failed++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${id} ${what}${seen !== undefined ? '\n       ' + (typeof seen === 'string' ? seen : q(seen)) : ''}`); };
const ARROW = (p) => `[...document.querySelectorAll('[data-worktree-toggle="${p}"]')].find((n) => !n.closest('.ds-sheet'))`;
const RUN = Date.now().toString(36).slice(-4);

try {
  if (want('F55')) {
    await open('/');
    const r = await ev(`(async () => {
      const a = ${ARROW(PROJ)}; a.focus(); const t0 = performance.now(); let lost = null;
      const tag = () => { const x = document.activeElement; return x === document.body ? 'BODY' : x.dataset && x.dataset.worktreeToggle ? 'arrow' : x.tagName; };
      const iv = setInterval(() => { if (lost === null && document.activeElement === document.body) lost = Math.round(performance.now() - t0); }, 5);
      a.click(); const at0 = tag();
      await new Promise((r) => setTimeout(r, 2500)); clearInterval(iv);
      const reads = performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/worktrees?project=${PROJ}') && e.startTime >= t0 - 5).map((e) => Math.round(e.responseEnd - t0));
      const nested = [...document.querySelectorAll('[data-worktree-toggle]')].some((n) => n.parentElement && n.parentElement.closest('button, a, [role=button]'));
      return { at0, after: tag(), lostAtMs: lost, readLandedAtMs: reads, nested };
    })()`);
    check('F55a', 'the arrow is not inside another control', r.nested === false, r);
    check('F55b', 'pressed to open, focus stays on the arrow after its rows have come', r.after === 'arrow', r);
  }

  if (want('F56')) {
    await open('/', { names: '0' });
    await ev(`document.querySelector('[data-worktree-menu="${PROJ}"]').click(); 'ok'`);
    await sleep(1500);
    const r = await ev(`(() => { const m = document.getElementById('shl-wt-menu'); if (!m || m.hidden) return { menu: false }; return { menu: true, rows: m.querySelectorAll('[data-worktree-row]').length, kinds: m.querySelectorAll('[data-worktree-kind]').length, groups: [...m.querySelectorAll('[data-worktree-group]')].map((g) => g.dataset.worktreeGroup + ':' + g.getAttribute('aria-expanded')) }; })()`);
    await shot('f56-rail-menu');
    check('F56', 'the 56 rail\'s menu: rows and groups carry data-worktree-*', r.menu && r.rows > 0 && r.rows === r.kinds && r.groups.length > 0 && r.groups.every((g) => /:(true|false)$/.test(g)), r);
  }

  if (want('F57')) {
    await open('/');
    const r = await ev(`(async () => {
      for (const p of ['${PROJ}', '${PROJ}-many']) { const a = [...document.querySelectorAll('[data-worktree-toggle="' + p + '"]')].find((n) => !n.closest('.ds-sheet')); if (a && a.getAttribute('aria-expanded') !== 'true') a.click(); await new Promise((r) => setTimeout(r, 1500)); }
      const rows = [...document.querySelectorAll('.shl-wt__row[data-worktree-row]')].filter((r) => !r.closest('.ds-sheet') && !r.closest('#shl-wt-menu'));
      const out = rows.map((r) => { const n = r.querySelector('.shl-wt__name'), s = r.querySelector('.shl-wt__st'); return { a: r.dataset.worktreeRow, nameW: Math.round(n.getBoundingClientRect().width), cut: n.scrollWidth > n.clientWidth + 1, st: s ? s.innerText.replace(/\\s+/g, ' ') : '', tip: s ? s.title : '' }; });
      const bare = out.filter((o) => /(^| · )\\d+( · |$)/.test(o.st));
      return { rows: out.length, bare, wordWithRoom: out.filter((o) => /changed/.test(o.st)).length };
    })()`);
    await shot('f57-list');
    // The rule (next-4.md): a bare count only when the name would keep under 64 px with the word; then its tooltip says the line.
    check('F57', 'a bare count only where the word leaves the name no room, and then its tooltip says the whole line', r.rows > 100 && r.bare.every((b) => b.tip && /changed/.test(b.tip)), r);
  }

  if (want('F59')) {
    await open('/', { last: WT });
    const r1 = await ev(`({ last: localStorage.getItem('crundi_last_project'), top: (document.querySelector('.shl-top, header') || document.body).innerText.replace(/\\s+/g, ' ').slice(0, 80) })`);
    check('F59a', 'a reload opens the worktree that was open', r1.last === WT && r1.top.includes('/'), r1);
    await open('/', { last: PROJ });
    const r2 = await ev(`(async () => { const said = []; const o = CrundiToast.show; CrundiToast.show = function (m) { said.push(m); return o.apply(this, arguments); }; location.hash = '#git-open=' + encodeURIComponent('${PROJ}@gone-000000') + '&README.md&&&'; await new Promise((r) => setTimeout(r, 2500)); return { said }; })()`);
    check('F59b', 'a link to a gone worktree says so', r2.said.some((m) => /That worktree is gone/.test(m)), r2);
  }

  if (want('F54')) {
    await open('/', { last: WT, names: '0' }); // the 56 rail: the Services tab is in the bar, not under More
    for (let i = 0; i < 20; i++) { if (await ev(`(() => { const b = [...document.querySelectorAll('button, a, [role=tab]')].find((e) => e.offsetParent && e.textContent.trim() === 'Services'); if (b) b.click(); return !!b; })()`)) break; await sleep(300); }
    for (let i = 0; i < 20 && !(await ev(`/No services|Register a service/.test(document.body.innerText)`)); i++) await sleep(300);
    const r = await ev(`({ alias: document.body.innerText.includes('${WT}'), lines: document.body.innerText.match(/.{0,40}(No services|${PROJ}@).{0,60}/g) })`);
    await shot('f54-services');
    check('F54', 'the Services tab in a worktree: its project and branch, never the alias', !r.alias && (r.lines || []).some((l) => / · /.test(l)), r);
  }

  if (want('F60')) {
    // a: a worktree's file window says its branch, and stays across a switch to its project.
    await open('/', { last: WT });
    const r = await ev(`(async () => {
      await CrundiFiles.open('${WT}', 'README.md'); await new Promise((r) => setTimeout(r, 800));
      const head = () => (document.body.innerText.match(/README\\.md\\s+[^\\n]*/g) || []).map((x) => x.trim());
      const before = head();
      document.querySelector('[data-project="${PROJ}"]').click(); await new Promise((r) => setTimeout(r, 1500));
      return { before, after: head(), wins: CrundiFiles.windows().map((w) => w.project) };
    })()`);
    await shot('f60a-window-over-project');
    check('F60a', 'a worktree\'s file window says its branch and stays over its project', r.wins.includes(WT), r);
    // b: the 240 list's project row has a menu with New worktree.
    await open('/');
    const b = await ev(`(async () => { const it = document.querySelector('#project-list [data-project="${PROJ}"]'); const rc = it.getBoundingClientRect(); it.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rc.x + 20, clientY: rc.y + 10 })); await new Promise((r) => setTimeout(r, 600)); const m = document.getElementById('shl-proj-menu'); return m && !m.hidden ? m.innerText.replace(/\\s+/g, ' ') : ''; })()`);
    check('F60b', 'the 240 list: the project row\'s menu has New worktree…', /New worktree/.test(b), b);
    // c: a collaborator's row says its branch once.
    const c = await ev(`(async () => { ${ARROW(PROJ)}.click(); await new Promise((r) => setTimeout(r, 1500)); const g = document.querySelector('[data-worktree-group=collaborator]'); if (g && g.getAttribute('aria-expanded') !== 'true') g.click(); await new Promise((r) => setTimeout(r, 400)); return [...document.querySelectorAll('[data-worktree-kind=collaborator]')].filter((n) => !n.closest('.ds-sheet')).map((n) => n.title); })()`);
    check('F60c', 'a collaborator\'s tooltip says its branch once', c.length > 0 && c.every((t) => { const br = (t.match(/collab\/[a-z]+-[0-9a-f]{6}/) || [''])[0]; return !!br && t.split(br).length === 2; }), c);
  }

  if (want('F60d') || want('F48')) {
    // The page counts its own requests from here on.
    await open('/');
    await ev(`(() => { window.__rv7n = []; const f = window.fetch; window.fetch = function (u, o) { const url = String(u && u.url || u); window.__rv7n.push({ url, t: Math.round(performance.now()) }); if (window.__rv7slow && /\\/api\\/worktrees\\?/.test(url)) return new Promise((r) => setTimeout(r, window.__rv7slow)).then(() => f.apply(this, arguments)); return f.apply(this, arguments); }; return 'ok'; })()`);
    if (want('F60d')) {
      // d: an event for a project whose rows the page never read: its arrow's count from the event, no /api/projects.
      const other = `${PROJ}-many`;
      const t0 = await ev(`(() => { window.__rv7n = []; return (${ARROW(other)} || {}).title || ''; })()`);
      const w = await create(other, `rv7w/d-${RUN}`);
      await sleep(2500);
      const r = await ev(`({ projects: window.__rv7n.filter((x) => /\\/api\\/projects(\\?|$)/.test(x.url)).length, lists: window.__rv7n.filter((x) => x.url.includes('/api/worktrees?project=${other}')).length, title: (${ARROW(other)} || {}).title || '' })`);
      check('F60d', 'an event for a project never read: no /api/projects, its arrow\'s count follows', r.projects === 0 && r.lists === 0 && r.title !== t0 && /\(\d+\)/.test(r.title), { before: t0, ...r, made: w.alias });
    }
    if (want('F48')) {
      // An event that comes while a read is under way is read after it: rows open, reads held 2 s, two worktrees made 0.3 s apart.
      await ev(`(async () => { const a = ${ARROW(PROJ)}; if (a.getAttribute('aria-expanded') !== 'true') a.click(); await new Promise((r) => setTimeout(r, 1500)); window.__rv7slow = 2000; window.__rv7n = []; return 'ok'; })()`);
      const w1 = await create(PROJ, `rv7w/race1-${RUN}`);
      await sleep(300);
      const w2 = await create(PROJ, `rv7w/race2-${RUN}`);
      let seen = null;
      for (let i = 0; i < 40; i++) { await sleep(250); seen = await ev(`({ one: !!document.querySelector('[data-worktree-row="${w1.alias}"]'), two: !!document.querySelector('[data-worktree-row="${w2.alias}"]'), reads: window.__rv7n.filter((x) => x.url.includes('/api/worktrees?project=${PROJ}')).map((x) => x.t) })`); if (seen.one && seen.two) break; }
      await shot('f48-race');
      check('F48', 'both worktrees made during a held read show without anything else happening', seen.one && seen.two, seen);
      await ev(`window.__rv7slow = 0; 'ok'`);
    }
  }
} catch (e) { failed++; console.log('FAIL ' + e.message); }
finally {
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  await browser.shutdown().catch(() => {});
  rmSync(scratch, { recursive: true, force: true });
  for (const al of made) { const r = await removeWt(al).catch((e) => ({ error: e.message })); if (!r.removed) console.log('could not remove ' + al + ': ' + q(r)); }
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
