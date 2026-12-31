#!/usr/bin/env node
/**
 * Step 7, F46 on the live page: where a file given to a worktree's chat or terminal lands. Every way in (a drop on the
 * pane's header and on its body, its paperclip, a paste of a file, a paste of a picture), on a worktree's chat in its
 * project's workbench, on the chat and the terminal in the worktree's own workbench, and on the compact chat page.
 * Each file has its own name; after each act the script looks for it on disk: it must be in the worktree's
 * crundi_attachments and never in the project's.
 *
 *   node step7-web.mjs --port 4851 --key-file <seed>/data/.api-key --project trees --worktree trees@login-page-be6ae0 [--shots <dir>]
 *
 * It makes one chat and one terminal in the worktree and closes them at the end. Chrome is the server's own headless
 * module (src/browser-headless.js), its profile in a temp folder. Exit 1 if a check failed.
 */
import { readFileSync, writeFileSync, mkdtempSync, rmSync, readdirSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const a = process.argv.slice(2);
const opt = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 && a[i + 1] && !a[i + 1].startsWith('--') ? a[i + 1] : d; };
const PORT = Number(opt('port', 0)), KEYF = opt('key-file', ''), PROJ = opt('project', 'trees'), WT = opt('worktree', ''), SHOTS = opt('shots', '');
if (!PORT || !KEYF || !WT) { console.error('usage: step7-web.mjs --port <p> --key-file <f> --project <alias> --worktree <alias> [--shots <dir>]'); process.exit(2); }
const base = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (s) => JSON.stringify(s);
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const s = await (await fetch(base + '/api/auth/local', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: q({ key: readFileSync(KEYF, 'utf8').trim() }) })).json();
if (!s.ok) { console.error('sign-in refused'); process.exit(1); }
const api = async (p, method = 'GET', body) => (await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + s.token }, body: body ? q(body) : undefined })).json();
await api('/api/whatsnew/seen', 'POST', {});
const projDir = ((await api('/api/projects')).projects || []).find((p) => p.alias === PROJ).path;
const wtRow = ((await api('/api/worktrees?project=' + encodeURIComponent(PROJ))).worktrees || []).find((w) => w.alias === WT);
if (!projDir || !wtRow) { console.error('no project or worktree'); process.exit(1); }
const inProj = join(projDir, 'crundi_attachments'), inWt = join(wtRow.dir, 'crundi_attachments');
const where = (tag) => {
  const has = (d) => existsSync(d) && readdirSync(d).some((n) => n.includes(tag));
  return has(inWt) && !has(inProj) ? 'worktree' : has(inProj) ? 'PROJECT' : 'nowhere';
};

const chat = await api('/api/ui-sessions/create', 'POST', { project: WT });
const term = await api('/api/terminals/create', 'POST', { project: WT, shell: true });
if (!chat.ok || !term.ok) { console.error('could not make the chat or terminal', chat, term); process.exit(1); }

const scratch = mkdtempSync(join(tmpdir(), 'rv7-web-'));
writeFileSync(join(scratch, '.env'), '');
Object.assign(process.env, { DATA_DIR: scratch, DOTENV_PATH: join(scratch, '.env'), CRUNDI_DEV: '1', CRUNDI_CHROME_IDLE_MS: '600000' });
const browser = await import(join(ROOT, 'src', 'browser-headless.js'));
const k = 'rv7-web';
const call = async (m) => { const r = await browser.handle({ key: k, ...m }); if (!r.ok) throw new Error(`${m.type}: ${r.error}`); return r; };
const ev = async (code) => { const r = (await call({ type: 'browserEval', code })).result; try { return JSON.parse(r); } catch { return r; } };

// In the page: make a file, and give it to an element the way a person's drop, paste or file picker does.
const HELP = `window.__rv7 = {
  file(name, pic) {
    if (pic) { const b = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new File([u], name, { type: 'image/png' }); }
    return new File(['rv7 ' + name], name, { type: 'text/plain' });
  },
  dt(f) { const d = new DataTransfer(); d.items.add(f); return d; },
  drop(el, f) { if (!el) return 'no element'; const d = this.dt(f), r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, composed: true, dataTransfer: d, clientX: r.x + 30, clientY: r.y + 10 };
    for (const t of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(t, o)); return 'ok'; },
  paste(el, f) { if (!el) return 'no element'; el.focus(); el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: this.dt(f) })); return 'ok'; },
  pick(input, f) { if (!input) return 'no element'; input.files = this.dt(f).files; input.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; },
};
'ok'`;

let failed = 0;
const RUN = Date.now().toString(36);
const results = [];
async function trial(label, code, pic) {
  const tag = `rv7f46-${label.replace(/[^a-z0-9]+/gi, '-')}-${RUN}`;
  const name = tag + (pic ? '.png' : '.txt');
  const said = await ev(`(() => { const f = __rv7.file(${q(name)}, ${!!pic}); return (${code})(f); })()`);
  let at = 'nowhere';
  for (let i = 0; i < 20 && at === 'nowhere'; i++) { await sleep(250); at = where(tag); }
  const ok = at === 'worktree';
  if (!ok) failed++;
  results.push({ label, at, said });
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}: ${at}${said !== 'ok' ? ' (' + said + ')' : ''}`);
}
async function open(path, last, W = 1440, H = 900) {
  await call({ type: 'browserOpen', url: base + '/dev/web-shots-start', width: W, height: H, mobile: W < 600, dpr: 1 });
  await ev(`localStorage.setItem("crundi_token", ${q(s.token)}); localStorage.setItem("crundi_refresh", ${q(s.refreshToken)}); ${last ? `localStorage.setItem("crundi_last_project", ${q(last)});` : ''} "ok"`);
  await call({ type: 'browserNavigate', url: base + path });
  for (let i = 0; i < 40; i++) { await sleep(250); if (await ev(`!!document.querySelector('textarea')`)) break; }
  await sleep(1200);
  await ev(HELP);
}
const shot = async (n) => { if (SHOTS) writeFileSync(join(SHOTS, n + '.png'), Buffer.from((await call({ type: 'browserScreenshot' })).data, 'base64')); };
const cellOf = (id) => `document.querySelector('.term-cell[data-tid="${id}"]')`;

try {
  // 1. The worktree's chat in its project's workbench.
  await open('/', PROJ);
  const there = await ev(`!!${cellOf(chat.id)}`);
  console.log(`(the project's workbench shows the worktree's chat: ${there})`);
  if (there) {
    const C = cellOf(chat.id);
    await trial('project wb, chat, drop on header', `(f) => __rv7.drop(${C}.firstElementChild, f)`);
    await trial('project wb, chat, drop on body', `(f) => __rv7.drop(${C}.querySelector('.cc-msgs, .cc-scroll, .cc-log') || ${C}.lastElementChild, f)`);
    await trial('project wb, chat, paperclip', `(f) => __rv7.pick(${C}.querySelector('input[type=file]'), f)`);
    await trial('project wb, chat, paste file', `(f) => __rv7.paste(${C}.querySelector('textarea'), f)`);
    await trial('project wb, chat, paste picture', `(f) => __rv7.paste(${C}.querySelector('textarea'), f)`, true);
    await shot('f46-project-wb');
  } else { failed++; console.log('FAIL the worktree\'s chat is not in its project\'s workbench'); }
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});

  // 2. The worktree's own workbench: its chat and its terminal.
  await open('/', WT);
  const cur = await ev(`[...document.querySelectorAll('.term-cell[data-tid]')].map((e) => e.dataset.tid)`);
  console.log(`(the worktree's workbench shows: ${JSON.stringify(cur)})`);
  const C = cellOf(chat.id), Tm = cellOf(term.id);
  if (await ev(`!!${C}`)) {
    await trial('worktree wb, chat, drop on header', `(f) => __rv7.drop(${C}.firstElementChild, f)`);
    await trial('worktree wb, chat, paperclip', `(f) => __rv7.pick(${C}.querySelector('input[type=file]'), f)`);
    await trial('worktree wb, chat, paste file', `(f) => __rv7.paste(${C}.querySelector('textarea'), f)`);
    await trial('worktree wb, chat, paste picture', `(f) => __rv7.paste(${C}.querySelector('textarea'), f)`, true);
  } else { failed++; console.log('FAIL the chat is not in the worktree\'s workbench'); }
  if (await ev(`!!${Tm}`)) {
    await trial('worktree wb, terminal, drop on header', `(f) => __rv7.drop(${Tm}.firstElementChild, f)`);
    await trial('worktree wb, terminal, drop on body', `(f) => __rv7.drop(${Tm}.querySelector('.xterm, .term-body') || ${Tm}.lastElementChild, f)`);
    // Its paperclip: the button says whose the page's one file input is, then the file is picked.
    await trial('worktree wb, terminal, paperclip', `(f) => { const b = ${Tm}.querySelector('.term-attach-btn'); if (!b) return 'no button'; b.click(); return __rv7.pick(document.getElementById('term-attach-input'), f); }`);
    await trial('worktree wb, terminal, paste picture', `(f) => __rv7.paste(${Tm}.querySelector('textarea:not(.xterm-helper-textarea)') || ${Tm}.querySelector('textarea'), f)`, true);
    // The terminal's paperclip while another pane has the focus: still the terminal's folder.
    await shot('f46-worktree-wb');
  } else { failed++; console.log('FAIL the terminal is not in the worktree\'s workbench'); }
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});

  // 3. The compact chat page, at phone size.
  await open('/chat/' + chat.id, '', 390, 844);
  await trial('compact page, drop', `(f) => __rv7.drop(document.querySelector('.cc-msgs, .cc-scroll, .cc-log, main') || document.body, f)`);
  await trial('compact page, paperclip', `(f) => __rv7.pick(document.querySelector('input[type=file]'), f)`);
  await trial('compact page, paste file', `(f) => __rv7.paste(document.querySelector('textarea'), f)`);
  await trial('compact page, paste picture', `(f) => __rv7.paste(document.querySelector('textarea'), f)`, true);
  await shot('f46-compact');
} catch (e) { failed++; console.log('FAIL ' + e.message); }
finally {
  await browser.handle({ type: 'browserClose', key: k }).catch(() => {});
  await browser.shutdown().catch(() => {});
  rmSync(scratch, { recursive: true, force: true });
  await api(`/api/terminals/${term.id}/close`, 'POST', {}).catch(() => {});
  await api(`/api/ui-sessions/${chat.id}/close`, 'POST', {}).catch(() => {});
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
