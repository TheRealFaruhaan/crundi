/**
 * The Files tab, web (docs/build/redesign-7b.md 1.1, 7.2 F1 to F14): app/vendor/crundi-files.js and
 * src/design-system/files.css.
 *
 *   1. Pure, in Node: sizes, paths with either slash, names, a file's icon.
 *   2. The rules in the sources: only fl- and fw- classes and nothing that moves in files.css, no interval, no debug
 *      output; the page's hooks in src/webapp-html.js; the compact chat page's words.
 *   3. In a headless browser (skipped, loudly, when the machine has none), against a small server over a throwaway
 *      folder, at 1280, 700, 390 (touch) and in a 367 panel: the folder, its path bar, tree and list, tabs, the row
 *      menu by keyboard, several selected, cut and paste, New file and New folder, Rename with everything that
 *      follows it, unsaved text asked about, a save over a newer file, search, uploads with Retry, windows, a picture,
 *      what cannot be shown, someone who may not leave the project, an older server; a same answer writes nothing,
 *      no timer and no animation on a still screen; nothing lost when a file changed, went or came meanwhile, with a
 *      server that has files-guard and with one that has not; Find; a folder of thousands; unsaved text kept over a
 *      reload of the desktop app; the short message; and the compact chat page, which opens files in the same window.
 *
 * The small server answers as src/webapp.js does (docs/build/redesign-7b.md, 5); test-git-files-routes and the server's
 * own tests hold the real one to that.
 *
 * FILES_UI_SHOTS=<folder> keeps a picture of each width (for a look, not a check).
 * Windows-safe: sources are normalised \r\n -> \n, HOME and USERPROFILE point at a temp folder, paths are compared with
 * forward slashes, temp folders go with retries.
 */
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync, mkdirSync, readdirSync, statSync, renameSync, cpSync } from 'node:fs';
import { join, dirname, basename, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'crundi-files-ui-'));
const realHome = process.env.HOME, realUserProfile = process.env.USERPROFILE;
process.env.HOME = tmp;
process.env.USERPROFILE = tmp;
process.env.CRUNDI_DATA_DIR = join(tmp, 'data');

const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let passed = 0, failed = 0;
function ok(cond, name, detail) {
  if (cond) { passed++; console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL ' + name + (detail === undefined ? '' : '\n       ' + String(typeof detail === 'string' ? detail : JSON.stringify(detail)).split('\n').join('\n       '))); }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ─── 1. Pure ─────────────────────────────────────────────────────────────
console.log('files ui: pure');
{
  const win = { document: { addEventListener() {} }, setTimeout, clearTimeout };
  win.window = win;
  vm.runInContext(read('app', 'vendor', 'crundi-files.js'), vm.createContext(win), { filename: 'crundi-files.js' });
  const F = win.CrundiFiles._;
  ok(same([0, 412, 1023, 1024, 3200, 14336, 655360, 1048575, 1468006, 3565158, 1 << 30].map(F.size), ['0 B', '412 B', '1023 B', '1.0 KB', '3.1 KB', '14 KB', '640 KB', '1.0 MB', '1.4 MB', '3.4 MB', '1.0 GB']), 'sizes as the lists show them', [0, 412, 1023, 1024, 3200, 14336, 655360, 1048575, 1468006, 3565158, 1 << 30].map(F.size));
  ok(F.size(null) === '0 B' || F.size(null) === '', 'no size is not a crash');
  ok(F.base('/a/b/c.js') === 'c.js' && F.base('C:\\a\\b.js') === 'b.js' && F.base('/a/b/') === 'b', 'the last part of a path, either slash');
  ok(F.parent('/a/b') === '/a' && F.parent('/a') === '/' && F.parent('C:\\a') === 'C:\\' && F.parent('C:\\a\\b') === 'C:\\a', 'the folder above, up to the root of a drive');
  ok(F.under('/a/b', '/a/b/c') && F.under('/a/b', '/a/b') && !F.under('/a/b', '/a/bc') && F.under('C:\\a', 'C:/a/b'), 'inside a folder, not beside one with a longer name');
  ok(F.join('C:\\a', 'b/c.js') === 'C:\\a\\b\\c.js' && F.join('/a/', 'b/c.js') === '/a/b/c.js', 'joined with the folder\'s own slash');
  { const e = F.endings, w = (d, t) => F.written(d, t); ok(e('a\nb\n').each === null && e('a\r\nb\r\n').most === '\r\n' && e('a\r\nb\r\n').each === null && same([...e('a\r\nb\nc\r\n').each], ['\r\n', '\n', '\r\n']) && w({ eol: '\r\n', eols: e('a\r\nb\nc\r\n').each }, 'a\nb\nc\n') === 'a\r\nb\nc\r\n' && w({ eol: '\r\n', eols: null }, 'a\nb') === 'a\r\nb', 'a file\'s line endings go back as they were, mixed ones line by line'); }
  ok(F.badName('a/b') && F.badName('a\\b') && F.badName('..') && !F.badName('.env') && !F.badName('a b.js'), 'one name, never a path');
  ok(F.iconOf('src', true) === 'folder' && F.iconOf('a.js') === 'code' && F.iconOf('README.md') === 'file-text' && F.iconOf('a.PNG') === 'image' && F.iconOf('x.pdf') === 'book' && F.iconOf('noext') === 'file' && F.iconOf('Dockerfile') === 'docker' && F.iconOf('package-lock.json') === 'lock', 'a file\'s icon by its type');
}

// ─── 2. The sources ──────────────────────────────────────────────────────
console.log('files ui: the sources');
{
  const js = read('app', 'vendor', 'crundi-files.js'), css = read('src', 'design-system', 'files.css'), html = read('src', 'webapp-html.js');
  ok(!/@keyframes|animation\s*:|transition\s*:/.test(css), 'files.css has no animation or transition of its own');
  const sels = (css.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|[{};])\s*([^{};@]+)\{/g) || []).map((s) => s.replace(/^[{};]?\s*/, '').replace(/\{$/, '').trim());
  const bad = sels.flatMap((s) => s.split(/,(?![^(]*\))/).map((x) => x.trim())).filter((x) => x && !/^\.(fl|fw)(?![A-Za-z0-9])/.test(x));
  ok(sels.length > 50 && bad.length === 0, 'every selector of files.css starts .fl or .fw', bad.slice(0, 5).join(' | '));
  ok(!/var\(--(bg-primary|bg-secondary|bg-tertiary|bg-card|bg-hover|border|border-subtle|text-primary|text-secondary|text-muted|green|yellow|red|radius|radius-sm)\b/.test(css), 'files.css reads no old alias');
  ok(!/#[0-9a-f]{3,8}\b/i.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'files.css has no colour of its own');
  ok(!/setInterval\(/.test(js) && !/console\.(log|debug)\(/.test(js), 'crundi-files.js: no interval, no debug output');
  const marks = js.match(/(innerHTML|outerHTML)\s*=[^;]*|insertAdjacentHTML[^;]*/g) || [];
  ok(marks.length > 0 && marks.every((m) => /^innerHTML = svg\(name\)$/.test(m)), 'only an icon is written as markup, never a name, a path or an answer', marks);
  ok(!/\bfeOpen\(|id="file-editor"|\bkanDialog\(/.test(html), 'the old Files code is gone from the page');
  ok(/if \(filesTab\(\)\) filesView\.setProject\(alias\);/.test(html), 'mounted with the first project, so a path in a chat opens before the tab was looked at');
  ok(/if \(filesView && tab !== 'files' && !\(tab === 'workbench' && wbCells\.some\(c => c\.kind === 'files'\)\)\) filesView\.hide\(\);/.test(html), 'leaving it, with no Files panel on screen, stops it');
  ok(/caps: \(\) => \(shlCapsNow \|\| \[\]\)\.filter\(c => c !== 'git-graph' \|\| git\(\)\)/.test(html), 'File history and Blame are offered only with the Git tab that shows them');
  ok(/if \(gitVisible\(\)\) \{[^\n]*\r?\n\s*if \(gitTab && gitTab\.back && gitTab\.back\(\)\) return true;/.test(html), 'the browser\'s Back is the Git tab\'s only while that tab is on view (F46)');
  ok(!/class="toast"|#toast'\)|\.toast\b[ .{]/.test(html) && /function toast\(msg, type = ''\) \{ if \(window\.CrundiToast\) CrundiToast\.show\(msg, type\); \}/.test(html), 'the page\'s short message is the shared one (F126)');
  const clip = read('src', 'design-system', 'files.css'), phone = clip.slice(clip.indexOf('@media (max-width: 640px)'));
  ok(!/\.fl-f[^{]*\{[^}]*border-bottom/.test(phone) && /\.fl-f::before \{[^}]*left: var\(--s-3\); right: var\(--s-3\); bottom: 0; height: 1px; background: var\(--line\)/.test(phone), 'the lines between the phone\'s rows stand in 12 from both edges (F129)');
}

// ─── 3. In a browser ─────────────────────────────────────────────────────
console.log('files ui: in a browser');
const headless = await import('../src/browser-headless.js');
if (!process.env.CRUNDI_CHROME) {
  process.env.HOME = realHome || tmp;
  if (realUserProfile) process.env.USERPROFILE = realUserProfile;
  try { const found = headless.findChrome(); if (found) process.env.CRUNDI_CHROME = found; } finally { process.env.HOME = tmp; process.env.USERPROFILE = tmp; }
}
if (!headless.isSupported()) {
  console.log('  SKIP the browser checks: no headless browser on this machine (none on the system, in Crundi\'s data folder or in the home\'s puppeteer cache; set CRUNDI_CHROME). NOT verified here.');
} else {
  const { getWebappHtml } = await import('../src/webapp-html.js');
  const SP = await import('../src/style-page.js');
  const DSM = await import('../src/design-system.js');
  const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  const iconsJs = DSM.iconsScript(SP.iconPathsFromPage(main));
  const tokens = (/:root\s*\{[\s\S]*?\n\s*\}/.exec(main) || [''])[0];
  const P = join(tmp, 'work', 'harbour');
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8Dwn4GBgYGJAQoAHxcCAr7ZWm0AAAAASUVORK5CYII=', 'base64');
  function reset() {
    rmSync(join(tmp, 'work'), { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    for (const d of ['src/seats', 'src/empty', 'docs']) mkdirSync(join(P, d), { recursive: true });
    mkdirSync(P2, { recursive: true });
    writeFileSync(join(P2, 'only-here.txt'), 'other\n');
    writeFileSync(join(P, 'src', 'seats', 'hold.js'), "import { a } from './b.js';\n" + Array.from({ length: 60 }, (_, i) => 'const n' + i + ' = ' + i + ';').join('\n') + '\n');
    writeFileSync(join(P, 'src', 'seats', 'map.css'), '.a { color: red }\n');
    writeFileSync(join(P, 'README.md'), '# Harbour\n');
    writeFileSync(join(P, 'package.json'), '{ "name": "harbour" }\n');
    writeFileSync(join(P, 'deck.png'), PNG);
    writeFileSync(join(P, 'seats.db'), Buffer.from('SQLite\u0000\u0001'));
    writeFileSync(join(P, 'big.log'), 'x'.repeat(1024 * 1024 + 10));
  }
  const log = [];
  const srv = { failUpload: false, rename: true, guard: true, failRead: false, bigRead: false, failList: false, noList: false, before: null };
  const P2 = join(tmp, 'work', 'other');
  const rev = (f) => createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 16);
  const taken = (dir, name) => (existsSync(join(dir, name)) ? '\u201c' + name + '\u201d already exists' : '');
  const page = '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<style>' + tokens + '\n' + DSM.DS_CSS + '\n' + read('src', 'design-system', 'files.css') + '\nhtml,body{margin:0;height:100%;background:var(--bg0)}#host{height:100vh;display:flex}#host.panel{width:367px;height:600px;background:var(--bg1)}</style>'
    + '<script src="/vendor/crundi-icons.js"></script><script src="/vendor/crundi-ds.js"></script><script src="/vendor/crundi-toast.js"></script><script src="/vendor/codemirror.js"></script><script src="/vendor/crundi-files.js"></script>'
    + '</head><body class="ds"><div id="host"></div><script>window.ROOT=' + JSON.stringify(P).replace(/</g, '\\u003c') + ';window.ROOT2=' + JSON.stringify(P2).replace(/</g, '\\u003c') + ';</script></body></html>';
  // The compact chat page as the server makes it; only its own openPath is reached from outside, as a click in a chat reaches it.
  const { getChatPageHtml } = await import('../src/chat-page.js');
  const chatPage = getChatPageHtml({ version: '1.0.0', rootCss: tokens, dsCss: DSM.DS_CSS, chatCss: DSM.CHAT_CSS, icons: SP.iconPathsFromPage(main), tag: () => 't' });
  const chatJs = read('app', 'vendor', 'crundi-chat-page.js').replace("$('cp-back').onclick = back;", "$('cp-back').onclick = back; meta.project = 'harbour'; window.__cp = { openPath: openPath, back: back };");
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), p = u.pathname, q = (k) => u.searchParams.get(k) || '';
    const json = (o, code) => { res.writeHead(code || 200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (p.startsWith('/chat/')) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(chatPage); }
    if (p === '/vendor/crundi-chat-page.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); return res.end(chatJs); }
    if (p === '/vendor/crundi-icons.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }); return res.end(iconsJs); }
    const v = /^\/vendor\/([a-z0-9._-]+)$/i.exec(p);
    if (v) {
      const f = join(root, 'app', 'vendor', v[1]);
      if (!existsSync(f)) { res.writeHead(404); return res.end(''); }
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
      return res.end(readFileSync(f));
    }
    if (p.startsWith('/dl/')) { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(PNG); }
    if (!p.startsWith('/api/')) { res.writeHead(404); return res.end(''); }
    let raw = ''; for await (const c of req) raw += c;
    const b = raw ? JSON.parse(raw) : {};
    const at = (f) => resolve((q('project') || b.project) === 'other' ? P2 : P, String(f || ''));
    // Something else on the disk, just before this is done: Claude writing, another window.
    if (srv.before && srv.before.path === p) { const go = srv.before.run; srv.before = null; go(); }
    log.push([req.method, p.replace('/api/', ''), b.name || b.op || q('q') || q('dir') || q('file') || b.file || '']);
    try {
      if (p === '/api/files/list') {
        const dir = at(q('dir')), P1 = q('project') === 'other' ? P2 : P;
        if (srv.noList) return json({ ok: false, error: 'Not found' }, 404);
        if (srv.failList) return json({ ok: false, error: 'EACCES: permission denied' }, 500);
        if (srv.slow && q('project') === srv.slow) await new Promise((r) => setTimeout(r, 400));
        if (!existsSync(dir)) return json({ ok: false, error: 'Directory not found' }, 404);
        const entries = readdirSync(dir, { withFileTypes: true }).map((e) => ({ name: e.name, type: e.isDirectory() ? 'dir' : 'file', size: e.isDirectory() ? 0 : statSync(join(dir, e.name)).size, path: join(dir, e.name) }))
          .sort((x, y) => (x.type === y.type ? x.name.localeCompare(y.name) : x.type === 'dir' ? -1 : 1));
        const crumbs = []; let acc = dir;
        for (;;) { const up = dirname(acc); if (up === acc) break; crumbs.unshift({ name: basename(acc), path: acc }); acc = up; }
        return json({ ok: true, entries, crumbs, path: dir, root: P1, parent: dirname(dir), inside: dir === P1 || dir.startsWith(P1 + sep), localShell: null });
      }
      if (p === '/api/files/read') {
        const f = at(q('file'));
        if (srv.failRead) return json({ ok: false, error: 'The disk did not answer' }, 500);
        if (!existsSync(f)) return json({ ok: false, error: 'File not found' }, 404);
        if (statSync(f).size > 1024 * 1024 || srv.bigRead) return json(Object.assign({ ok: false, error: 'File too large (>1MB)' }, srv.guard ? { code: 'too-large', size: statSync(f).size } : null));
        return json(Object.assign({ ok: true, content: readFileSync(f, 'utf8'), size: statSync(f).size }, srv.guard ? { rev: rev(f) } : null));
      }
      if (p === '/api/files/resolve') { const f = at(q('path')); return json(existsSync(f) ? { ok: true, file: q('path'), dir: statSync(f).isDirectory(), size: statSync(f).size } : { ok: false, error: 'File not found' }); }
      if (p === '/api/files/search') {
        const out = [];
        (function walk(d, rel) { for (const e of readdirSync(d, { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name; if (e.name.toLowerCase().includes(q('q').toLowerCase())) out.push({ name: e.name, rel: r, type: e.isDirectory() ? 'dir' : 'file', size: 1, path: join(d, e.name) }); if (e.isDirectory()) walk(join(d, e.name), r); } })(P, '');
        return json({ ok: true, entries: out, truncated: false, gitignoreApplied: true });
      }
      if (p === '/api/git/repos') return json({ ok: true, rev: '1', repos: [{ repo: '', name: 'harbour', dir: P, kind: 'root', git: true }] });
      if (p === '/api/git/info') return json({ ok: true, files: [] });
      if (p === '/api/files/write') {
        const f = at(b.file);
        if (srv.guard && b.base) {
          if (b.base === 'none' ? existsSync(f) : existsSync(f) && rev(f) !== b.base) return json(Object.assign({ ok: false, code: 'stale', error: 'It changed on disk' }, existsSync(f) ? { rev: rev(f) } : null), 409);
          if (b.base !== 'none' && !existsSync(f)) return json({ ok: false, code: 'gone', error: 'It is no longer there' }, 409);
        }
        writeFileSync(f, b.content);
        return json(Object.assign({ ok: true }, srv.guard ? { rev: rev(f) } : null));
      }
      if (p === '/api/files/create') { const t = taken(b.dir, b.name); if (t) return json({ ok: false, error: t }, 409); writeFileSync(join(b.dir, b.name), ''); return json({ ok: true, path: join(b.dir, b.name) }); }
      if (p === '/api/files/mkdir' && srv.rename) { const t = taken(b.dir, b.name); if (t) return json({ ok: false, error: t }, 409); mkdirSync(join(b.dir, b.name)); return json({ ok: true, path: join(b.dir, b.name) }); }
      if (p === '/api/files/rename' && srv.rename) { const d = dirname(b.file), t = taken(d, b.name) || (b.name === 'refused.js' ? 'That name is not allowed here' : ''); if (t) return json({ ok: false, error: t }, 409); renameSync(b.file, join(d, b.name)); return json({ ok: true, path: join(d, b.name) }); }
      if (p === '/api/files/upload') { if (srv.failUpload) return json({ ok: false, error: 'No space left on the disk' }); if (!b.data && !(srv.guard && b.data === '')) return json({ ok: false, error: 'Missing name or data' }, 400); if (srv.guard && b.fresh && existsSync(join(b.dir, b.name))) return json({ ok: false, code: 'exists', error: 'A file with that name is there' }, 409); writeFileSync(join(b.dir, b.name), Buffer.from(String(b.data).replace(/^data:[^,]*,/, ''), 'base64')); return json({ ok: true, path: join(b.dir, b.name) }); }
      if (p === '/api/files/delete') { rmSync(at(b.file || b.path), { recursive: true }); return json({ ok: true }); }
      if (p === '/api/files/transfer') {
        const done = [];
        for (const f of b.items) { const t = join(b.to, basename(f)); if (b.op === 'move') renameSync(f, t); else cpSync(f, t, { recursive: true }); done.push({ from: f, to: t, name: basename(t) }); }
        return json({ ok: true, done, failed: [] });
      }
      if (p === '/api/handshake') return json({ ok: true, server: { capabilities: ['files-rename', 'files-guard'] } });
      if (p === '/api/files/download-link') return json({ ok: true, url: '/dl/1' });
    } catch (err) { return json({ ok: false, error: err.message }, 500); }
    return json({ ok: false, error: 'Not found' }, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const H = (msg) => headless.handle(msg);
  const PRE = `
    const wait = async (f, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { let v; try { v = await f(); } catch (e) { v = null; } if (v) return v; await new Promise((r) => setTimeout(r, 25)); } return null; };
    const $ = (s) => [...document.querySelectorAll(s)].filter((n) => n.getClientRects().length)[0] || null;
    const $$ = (s) => [...document.querySelectorAll(s)].filter((n) => n.getClientRects().length);
    const row = (n) => $('.fl-f[data-fname="' + n + '"]');
    const names = () => $$('.fl-f[data-fname]').map((n) => n.dataset.fname);
    const click = (n, o) => { n.dispatchEvent(new PointerEvent('click', Object.assign({ bubbles: true, cancelable: true, view: window, pointerType: window.TOUCH ? 'touch' : 'mouse' }, o || {}))); };
    const dbl = (n) => { const p = n.dataset.fpath, again = () => $$('.fl-f').find((x) => x.dataset.fpath === p); click(n); click(again()); again().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, view: window })); };   // choosing a row draws it anew
    const right = (n) => { const r = n.getBoundingClientRect(); n.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: r.left + 40, clientY: r.top + 10 })); };
    const key = (k, o) => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: k, bubbles: true, cancelable: true }, o || {})));
    const items = () => $$('.ds-mi').map((n) => (n.querySelector('.ds-mi__title') || n).textContent.trim());
    const pick = (t) => { const n = $$('.ds-mi').find((x) => (x.querySelector('.ds-mi__title') || x).textContent.trim() === t); if (!n) throw new Error('no menu item ' + t + ' in ' + items().join(', ')); n.click(); };
    const dlg = () => $('.ds-dlg.is-open');
    const field = (v) => { const i = dlg().querySelector('input'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); return i; };
    const press = (t) => { const b = [...dlg().querySelectorAll('button')].find((x) => x.textContent.trim() === t); if (!b) throw new Error('no button ' + t); b.click(); };
    const tabs = () => $$('.fl-tab').map((n) => n.textContent.trim());
    const text = () => { const d = $('.cm-content'); return d ? d.textContent : ''; };
    const type = (s) => { const v = CM.EditorView.findFromDOM($('.cm-editor')); v.dispatch({ changes: { from: 0, insert: s } }); };
    const shut = (n) => $$('.fl-tab').find((t) => t.textContent.trim() === n).querySelector('.ds-ib').click();
    const toasts = window.TOASTS = window.TOASTS || [];
    const opts = window.OPTS = window.OPTS || { caps: ['files-rename', 'git-graph', 'files-guard'], role: 'owner', project: 'harbour' };
    const save = () => $$('button').find((b) => b.textContent.trim() === 'Save').click();
    const drop = (n, ...files) => { const dt = new DataTransfer(); for (const [name, body] of files) dt.items.add(new File([body], name)); for (const t of ['dragenter', 'dragover', 'drop']) n.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt })); };
    const idle = () => new Promise((r) => setTimeout(r, 250));
    const labels = (s) => [...$(s).querySelectorAll('button')].map((b) => (b.getAttribute('aria-label') || b.textContent).trim());
    const put = (n, v) => { const i = $('.fl-fb [aria-label="' + n + '"]'); i.focus(); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); return $('.fl-fb__n').textContent; };
    const tick = (t) => { const l = $$('.fl-fb .ds-check').find((x) => x.textContent.trim() === t); l.click(); return $('.fl-fb__n').textContent; };
    const mount = async (o) => {
      Object.assign(opts, o || {});
      window.GIT = [];
      window.V = window.V || CrundiFiles.mount(document.getElementById('host'), {
        apiFetch: (u, i) => fetch(u, i), toast: (t, k) => toasts.push([t, k || '']), project: () => opts.project, role: () => opts.role, caps: () => opts.caps,
        root: (a) => a === 'other' ? ROOT2 : ROOT, download: async (o) => { await idle(); (window.GOT = window.GOT || []).push(o.url.replace(/^.*project=/, '')); }, openInGit: (p, v, at) => window.GIT.push([p.slice(-7), v, at]),
      });
      V.show(); return wait(() => row('README.md'));
    };
  `;
  const run = async (k, code) => {
    const r = await H({ type: 'browserEval', key: k, code: '(async () => { try { return JSON.stringify(await (async () => {' + PRE + code + '})()); } catch (e) { return JSON.stringify({ thrown: String(e && e.stack || e) }); } })()' }).catch((e) => ({ ok: false, error: e.message }));
    if (!r.ok) return { thrown: r.error };
    try { return JSON.parse(r.result); } catch { return { thrown: 'unreadable: ' + r.result }; }
  };
  const shot = async (k, n) => { if (!process.env.FILES_UI_SHOTS) return; const s = await H({ type: 'browserScreenshot', key: k }); if (s.ok) writeFileSync(join(process.env.FILES_UI_SHOTS, n + '.png'), Buffer.from(s.data, 'base64')); };
  const IDLE = `
    await new Promise((r) => setTimeout(r, 400));
    const st = window.setTimeout, si = window.setInterval, rf = window.requestAnimationFrame; let timers = 0, frames = 0;
    window.setTimeout = function (f, ms) { timers++; return st.apply(window, arguments); }; window.setInterval = function () { timers++; return si.apply(window, arguments); }; window.requestAnimationFrame = function (f) { frames++; return rf.call(window, f); };
    let changes = 0; const mo = new MutationObserver((l) => { changes += l.length; }); mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    await new Promise((r) => st(r, 1200)); mo.disconnect(); window.setTimeout = st; window.setInterval = si; window.requestAnimationFrame = rf;
    return { changes, timers, frames, anims: document.getAnimations().length };`;
  const still = (r) => r.changes === 0 && r.timers === 0 && r.frames === 0 && r.anims === 0;
  const keys = [];
  const open = async (k, w, h, mobile, path) => { const o = await H({ type: 'browserOpen', key: k, url: base + (path || '/'), width: w, height: h, mobile: !!mobile, dpr: 1 }); keys.push(k); ok(o.ok, k + ': the page opens', o.error); return o.ok; };
  let r;
  try {
    // ── The wide tab ──
    reset();
    if (await open('wide', 1280, 900)) {
      const k = 'wide';
      r = await run(k, `await wait(() => window.CrundiFiles && window.CrundiDS && window.CM); await mount(); return { names: names(), role: $('.fl-list').getAttribute('role'), sizes: row('README.md').textContent, over: document.documentElement.scrollWidth > innerWidth + 1, crumb: $('.fl-crumbs .ds-crumbs__cur').textContent, said: $('.fl-empty__t').textContent, rowH: row('README.md').getBoundingClientRect().height };`);
      ok(same(r.names, ['docs', 'src', 'big.log', 'deck.png', 'package.json', 'README.md', 'seats.db']) && r.role === 'tree', 'wide: a tree, folders first', r);
      ok(/10 B/.test(r.sizes || '') && r.rowH === 28 && !r.over, 'wide: sizes, rows of 28, nothing wider than the window', r);
      ok(r.crumb === 'harbour' && r.said === 'No file open', 'wide: the path bar ends at the folder; nothing open says so', r);
      r = await run(k, `click(row('src').querySelector('.fl-tg')); await wait(() => row('seats')); click(row('seats').querySelector('.fl-tg')); await wait(() => row('hold.js')); return { names: names(), open: row('src').getAttribute('aria-expanded'), lv: row('hold.js').getAttribute('aria-level') };`);
      ok(r.open === 'true' && r.names.includes('hold.js') && r.lv === '3', 'wide: folders unfold in place', r);
      r = await run(k, `dbl(row('hold.js')); await wait(() => text()); dbl(row('README.md')); await wait(() => /Harbour/.test(text())); dbl(row('hold.js')); await wait(() => /import/.test(text())); return { tabs: tabs(), colours: new Set($$('.cm-line span').map((n) => getComputedStyle(n).color)).size, save: $$('button').filter((b) => b.textContent.trim() === 'Save').length };`);
      ok(same(r.tabs, ['hold.js', 'README.md']) && r.colours > 1 && r.save === 0, 'wide: files open as tabs, once each, coloured; no Save until something changed', r);
      ok(still(r = await run(k, IDLE)), 'wide: with a file open, nothing is drawn, no timer, no frame, no animation', r);
      r = await run(k, `let n = 0; const mo = new MutationObserver((l) => { n += l.length; }); mo.observe(document.getElementById('host'), { subtree: true, childList: true, characterData: true, attributes: true }); V.changed(); await new Promise((r) => setTimeout(r, 500)); V.show(); await new Promise((r) => setTimeout(r, 500)); mo.disconnect(); return { n };`);
      ok(r.n <= 4, 'wide: the same answer again rewrites no row (at most the list saying it is busy)', r);
      r = await run(k, `const a = row('hold.js'); V.changed(); await new Promise((r) => setTimeout(r, 400)); return { kept: a === row('hold.js') };`);
      ok(r.kept, 'wide: a row is the same element after a refresh', r);

      // The row menu, by keyboard.
      r = await run(k, `right(row('hold.js')); await wait(() => items().length); const at = items(); const first = document.activeElement.textContent; key('ArrowDown'); const second = document.activeElement.textContent; key('End'); const last = document.activeElement.textContent; key('Escape'); await wait(() => !items().length); return { at, first, second, last, gone: !items().length };`);
      ok(same(r.at, ['Open', 'Open in a window', 'Select', 'Cut', 'Copy', 'Copy the path', 'Rename\u2026', 'File history', 'Blame', 'New file', 'New folder', 'Download', 'Delete\u2026']), 'wide: the row menu has every action', r);
      ok(r.first !== r.second && /Delete/.test(r.last || '') && r.gone, 'wide: arrows, End and Escape in the menu', r);
      r = await run(k, `right(row('hold.js')); await wait(() => items().length); pick('Blame'); await wait(() => GIT.length); return GIT;`);
      ok(same(r, [['hold.js', 'blame', { repo: '', file: 'src/seats/hold.js' }]]), 'wide: Blame hands the file to the Git tab', r);

      // Unsaved text.
      r = await run(k, `type('// new\\n'); await wait(() => $('.fl-dirty')); shut('hold.js'); await wait(dlg); const t = dlg().textContent, f = document.activeElement.textContent.trim(); press('Cancel'); await wait(() => !dlg()); return { t, f, tabs: tabs(), dirty: CrundiFiles.dirty().length };`);
      ok(/Discard your changes\?/.test(r.t || '') && r.f === 'Cancel' && (r.tabs || []).length === 2 && r.dirty, 'wide: closing with changes asks, with the focus on Cancel; Cancel keeps the text', r);
      r = await run(k, `const cm = $('.cm-content'); cm.focus(); key('s', { ctrlKey: true }); if (CrundiFiles.dirty().length) CrundiFiles.saveTop(); await wait(() => !CrundiFiles.dirty().length); return { dirty: CrundiFiles.dirty().length };`);
      ok(!r.dirty && readFileSync(join(P, 'src', 'seats', 'hold.js'), 'utf8').startsWith('// new\n'), 'wide: saved to disk', r);
      writeFileSync(join(P, 'src', 'seats', 'hold.js'), 'someone else\n');
      r = await run(k, `type('mine\\n'); await wait(() => CrundiFiles.dirty().length); $$('button').find((b) => b.textContent.trim() === 'Save').click(); await wait(dlg); const t = dlg().textContent; press('Cancel'); await wait(() => !dlg()); return { t };`);
      ok(/changed/i.test(r.t || '') && readFileSync(join(P, 'src', 'seats', 'hold.js'), 'utf8') === 'someone else\n', 'wide: a file changed by someone else is not written over without asking', r);
      await run(k, `shut('hold.js'); await wait(dlg); press('Discard'); await wait(() => !dlg()); return 1;`);

      // New file, New folder, Rename.
      r = await run(k, `click(row('docs')); $('.fl-bar [aria-label="New file or folder"]').click(); await wait(() => items().length); const at = items(); pick('New folder'); await wait(dlg); const t = dlg().textContent; field('a/b'); press('Create'); await new Promise((r) => setTimeout(r, 60)); const bad = dlg() && dlg().textContent; field('plans'); press('Create'); await wait(() => !dlg()); await wait(() => row('plans')); return { at, t, bad, shown: !!row('plans') };`);
      ok(same(r.at, ['New file', 'New folder']) && /New folder in docs/.test(r.t || '') && /cannot contain/.test(r.bad || '') && r.shown && existsSync(join(P, 'docs', 'plans')), 'wide: the plus makes a folder where the chosen one is; a bad name stays in the dialog', r);
      r = await run(k, `dbl(row('README.md')); await wait(() => /Harbour/.test(text())); click(row('README.md')); row('README.md').focus(); key('F2'); await wait(dlg); const i = dlg().querySelector('input'); const sel = i.value.slice(i.selectionStart, i.selectionEnd); field('package.json'); press('Rename'); await new Promise((r) => setTimeout(r, 60)); const taken = dlg() && dlg().textContent; field('refused.js'); press('Rename'); await wait(() => dlg() && /not allowed here/.test(dlg().textContent)); const no = dlg() && dlg().textContent; field('INTRO.md'); press('Rename'); await wait(() => !dlg()); await wait(() => row('INTRO.md')); return { sel, taken, no, tabs: tabs(), sel2: row('INTRO.md') && row('INTRO.md').getAttribute('aria-selected') };`);
      ok(r.sel === 'README' && /already here/.test(r.taken || '') && /not allowed here/.test(r.no || ''), 'wide: F2 renames with the name before its extension selected; a refusal stays in the dialog', r);
      ok((r.tabs || []).includes('INTRO.md') && r.sel2 === 'true', 'wide: the open tab and the selection follow the new name', r);

      // Several, cut and paste.
      r = await run(k, `click(row('INTRO.md')); click(row('package.json'), { ctrlKey: true }); const n = $$('.fl-f[aria-selected=true]').length, foot = $('.fl-foot').textContent; $('.fl-list').focus(); (row('package.json')).focus(); key('x', { ctrlKey: true }); await wait(() => $$('.fl-f.is-cut').length); const cut = $$('.fl-f.is-cut').length; right(row('docs')); await wait(() => items().length); const p = items().find((x) => /^Paste/.test(x)); pick(p); await wait(() => !row('INTRO.md') || $$('.fl-f[data-fname="INTRO.md"]').length === 1 && !document.querySelector('.fl-f.is-cut')); await new Promise((r) => setTimeout(r, 300)); return { n, foot, cut, p, tabs: tabs(), last: toasts[toasts.length - 1] };`);
      ok(r.n === 2 && /2 selected/.test(r.foot || '') && r.cut === 2 && existsSync(join(P, 'docs', 'INTRO.md')) && existsSync(join(P, 'docs', 'package.json')), 'wide: two selected, cut, pasted into a folder', r);
      ok(/Moved 2 items to docs/.test((r.last || [])[0] || ''), 'wide: what was moved and where is said', r);

      // Search.
      r = await run(k, `const i = $('.fl-find input'); i.focus(); i.value = 'hold'; i.dispatchEvent(new Event('input', { bubbles: true })); await wait(() => /1 match/.test($('.fl-note') && $('.fl-note').textContent)); const found = $$('.fl-f[data-fname]').map((n) => n.textContent); i.value = 'zzz'; i.dispatchEvent(new Event('input', { bubbles: true })); await wait(() => /zzz/.test($('.fl-left').textContent)); const none = $('.fl-left').textContent; key('Escape'); await wait(() => row('src')); return { found, none, value: i.value, back: names().length };`);
      ok((r.found || []).length === 1 && /src\/seats/.test(r.found[0]) && r.value === '' && r.back > 3, 'wide: found by name with its folder beside it; Escape goes back', r);

      // Uploads.
      srv.failUpload = true;
      r = await run(k, `drop($('.fl-list'), ['photo.txt', 'hello']); await wait(() => $$('button').find((b) => b.textContent.trim() === 'Retry')); return { foot: $$('.fl-foot').map((n) => n.textContent).join('|') };`);
      ok(/photo\.txt/.test(r.foot || '') && /space/i.test(r.foot || ''), 'wide: a failed upload stays with its reason and Retry', r);
      srv.failUpload = false;
      r = await run(k, `$$('button').find((b) => b.textContent.trim() === 'Retry').click(); await wait(() => row('photo.txt')); return { shown: !!row('photo.txt'), left: $$('button').some((b) => b.textContent.trim() === 'Retry') };`);
      ok(r.shown && !r.left && readFileSync(join(P, 'photo.txt'), 'utf8') === 'hello', 'wide: Retry sends it', r);

      // A picture, and what cannot be shown.
      r = await run(k, `dbl(row('deck.png')); await wait(() => $('.fl-doc__b img, .fl-doc__b [class*=pic] img')); const img = !!$('.fl-doc__b img'); dbl(row('big.log')); await wait(() => /larger than 1 MB/.test(document.body.textContent)); const big = $('.fl-doc .fl-empty').textContent; dbl(row('seats.db')); await wait(() => /binary/.test($('.fl-doc .fl-empty') && $('.fl-doc .fl-empty').textContent)); return { img, big, bin: $('.fl-doc .fl-empty').textContent };`);
      ok(r.img && /This file cannot be shown here.*1\.0 MB.*Download/.test(r.big || '') && /binary file, 8 B.*Download/.test(r.bin || ''), 'wide: a picture opens; too large or not text says why, with Download', r);

      // Windows.
      r = await run(k, `await CrundiFiles.open('harbour', 'src/seats/map.css'); await CrundiFiles.open('harbour', 'docs/package.json'); await CrundiFiles.open('harbour', 'src/seats/map.css'); await wait(() => $$('.fw').length === 2); const w = CrundiFiles.windows().map((x) => x.file.split(/[\\\\/]/).pop()); return { n: $$('.fw').length, w };`);
      ok(r.n === 2, 'wide: a path opens in a window; the same file comes to the front instead of twice', r);
      await shot(k, 'wide-windows');
      ok(still(r = await run(k, `await new Promise((r) => setTimeout(r, 3600));` + IDLE)), 'wide: with two windows open and still, nothing is drawn', r);
      r = await run(k, `const f = $$('.fw')[0], was = f.getAttribute('style'), o = {}; for (const w of [332, 360, 620]) { f.style.width = w + 'px'; await idle(); const b = f.getBoundingClientRect(), shown = [...f.querySelectorAll('.fw__h button')].filter((n) => n.offsetWidth); o[w] = { w: Math.round(b.width), out: shown.filter((n) => n.getBoundingClientRect().right > b.right).length, says: shown.map((n) => n.getAttribute('aria-label') || n.title || n.textContent.trim()) }; } f.setAttribute('style', was); return o;`);
      ok([332, 360, 620].every((w) => r[w] && r[w].w === w && r[w].out === 0 && r[w].says.some((t) => /^Close/.test(t)) && r[w].says.some((t) => /^More/.test(t))) && r[620].says.length > r[332].says.length, 'wide: a window as narrow as a third of a small screen keeps Fill and Close in its head, its other tools in "…"', r);
      r = await run(k, `CrundiFiles.closeTop(); await wait(() => $$('.fw').length === 1); CrundiFiles.closeTop(); await wait(() => !$$('.fw').length); return { n: $$('.fw').length };`);
      ok(r.n === 0, 'wide: Escape\'s closeTop closes the front one first', r);

      // The list view, the folder above, and someone who may not leave.
      r = await run(k, `$('.fl-bar .ds-seg [data-v=list]').click(); await wait(() => $('.fl-list').getAttribute('role') === 'listbox'); const up = !!$('.fl-f--up') || /\\.\\./.test($('.fl-list').textContent); return { up, crumbs: $$('.fl-crumbs [data-dir]').length };`);
      ok(r.up && r.crumbs > 1, 'wide: a list with "..", and every folder above in the path bar', r);
      r = await run(k, `$$('.fl-crumbs [data-dir]').slice(-2)[0].click(); await wait(() => /Outside this project/.test($('.fl-left').textContent)); const o = { plus: !!$('.fl-bar [aria-label^="New"]'), find: !!$('.fl-find'), note: $('.fl-note').textContent }; click(row('harbour')); dbl(row('harbour')); await wait(() => row('src')); return o;`);
      ok(!r.plus && !r.find && /Outside this project/.test(r.note || ''), 'wide: above the project it is for reading only, and says so', r);
      r = await run(k, `opts.role = 'collaborator'; V.setProject(''); V.setProject('harbour'); V.show(); await wait(() => row('src')); const at = { crumbs: $$('.fl-crumbs [data-dir]').map((n) => n.textContent), up: /\\.\\./.test($('.fl-list').textContent), above: !!$('.fl-crumbs [aria-haspopup]') }; dbl(row('src')); await wait(() => row('seats')); at.inner = /\\.\\./.test($('.fl-list').textContent); opts.role = 'owner'; return at;`);
      ok(same(r.crumbs, ['harbour']) && !r.up && !r.above && r.inner, 'wide: a collaborator\'s path begins at their folder, with no way above it', r);

      // An older server.
      r = await run(k, `opts.caps = []; V.setProject(''); V.setProject('harbour'); V.show(); await wait(() => row('src')); right(row('deck.png')); await wait(() => items().length); const m = items(); key('Escape'); await wait(() => !items().length); $('.fl-bar [aria-label="New file"]').click(); await wait(dlg); const t = dlg().textContent; press('Cancel'); await wait(() => !dlg()); opts.caps = ['files-rename', 'git-graph', 'files-guard']; return { m, t };`);
      ok(!['Rename\u2026', 'New folder', 'File history', 'Blame'].some((x) => (r.m || []).includes(x)) && /New file in harbour/.test(r.t || ''), 'wide: an older server is not asked for what it does not have', r);
      const n0 = log.length;
      r = await run(k, `V.hide();` + IDLE);
      ok(still(r) && log.length === n0, 'wide: hidden, it asks nothing and keeps no timer', r);
    }

    // ── Nothing lost: a file that changed, went or came meanwhile (F69, F70, F76) ──
    reset();
    if (await open('safe', 1280, 900)) {
      const k = 'safe', file = join(P, 'README.md'), on = () => readFileSync(file, 'utf8');
      const start = `await wait(() => window.CrundiFiles && window.CrundiDS && window.CM); await mount();`;
      await run(k, start + `dbl(row('README.md')); await wait(() => /Harbour/.test(text())); return 1;`);
      for (const guard of [true, false]) {
        const s = guard ? 'with files-guard: ' : 'an older server: ';
        srv.guard = guard;
        await run(k, `opts.caps = ['files-rename', 'git-graph']${guard ? ".concat('files-guard')" : ''}; return 1;`);
        await run(k, `$$('.fl-tab').length && CrundiFiles.dirty().length === 0 && V.show(); await idle(); return 1;`);
        r = await run(k, `type('mine '); save(); await wait(() => !CrundiFiles.dirty().length); return { t: toasts[toasts.length - 1], dlg: !!dlg() };`);
        ok(on().startsWith('mine ') && !r.dlg && (r.t || [])[1] === 'success', s + 'an unchanged file is saved without a question', r);
        // Written by someone in between: found by the write itself, or by the look before it.
        writeFileSync(file, 'theirs\n');
        r = await run(k, `type('more '); save(); await wait(dlg); const t = dlg().textContent; press('Cancel'); await wait(() => !dlg()); await idle(); return { t, band: ($('.fl-band') || {}).textContent, dirty: CrundiFiles.dirty().length };`);
        ok(/Save over a newer README\.md\?/.test(r.t || '') && on() === 'theirs\n' && /changed on disk/.test(r.band || '') && r.dirty === 1, s + 'a newer file is asked about; No keeps both, and the file says it changed, with "Read it again"', r);
        r = await run(k, `save(); await wait(dlg); press('Save over it'); await wait(() => !CrundiFiles.dirty().length); return { dlg: !!dlg(), band: !!$('.fl-band') };`);
        ok(on().startsWith('more mine') && !r.band, s + 'Yes puts the text in its place', r);
        // Gone, and there again: the hole that was (a file marked gone was never looked at).
        rmSync(file);
        await run(k, `type('kept '); V.show(); await wait(() => /no longer on disk/.test(($('.fl-band') || {}).textContent)); return 1;`);
        r = await run(k, `$$('.fl-band button').find((b) => b.textContent.trim() === 'Close').click(); const asked = await wait(dlg, 1500).catch(() => null); const t = asked ? asked.textContent : ''; if (dlg()) press('Cancel'); await wait(() => !dlg()); await idle(); return { t, dirty: CrundiFiles.dirty().length };`);
        ok(/Discard your changes\?/.test(r.t || '') && r.dirty === 1, s + 'closing a file that was deleted on disk asks before its unsaved text is lost', r);
        writeFileSync(file, 'made again\n');
        r = await run(k, `$$('.fl-band button').find((b) => /put it back/.test(b.textContent)).click(); await wait(dlg); const t = dlg() && dlg().textContent; if (dlg()) press('Cancel'); await wait(() => !dlg()); await idle(); return { t, dirty: CrundiFiles.dirty().length };`);
        ok(/Save over a newer/.test(r.t || '') && on() === 'made again\n' && r.dirty === 1, s + 'a file deleted and made again is not written over by "Save to put it back"', r);
        // Deleted just now, and nobody knew.
        rmSync(file);
        r = await run(k, `save(); await wait(dlg); const t = dlg() && dlg().textContent; press('Save'); await wait(() => !CrundiFiles.dirty().length); return { t };`);
        ok(/Put README\.md back\?/.test(r.t || '') && on().startsWith('kept '), s + 'a file that has gone is asked about, then made again', r);
      }
      // The guard's own: written between the question and the answer.
      srv.guard = true;
      await run(k, `opts.caps = ['files-rename', 'git-graph', 'files-guard']; V.show(); await idle(); type('x '); return 1;`);
      writeFileSync(file, 'second\n');
      r = await run(k, `save(); await wait(dlg); return { t: dlg().textContent };`);
      writeFileSync(file, 'third\n');
      r = await run(k, `const a = dlg(); press('Save over it'); await wait(() => dlg() && dlg() !== a || !CrundiFiles.dirty().length); const again = !!dlg(); if (again) press('Cancel'); await wait(() => !dlg()); return { again };`);
      ok(r.again && on() === 'third\n', 'with files-guard: written again while the question was open, it is asked again and not lost', r);
      // A look that fails is no yes.
      srv.guard = false; srv.failRead = true;
      r = await run(k, `opts.caps = []; save(); await wait(() => /Not saved/.test(document.body.textContent)); return { band: $$('.fl-band').map((n) => n.textContent).join('|'), dlg: !!dlg(), dirty: CrundiFiles.dirty().length };`);
      ok(/Not saved: the file on disk could not be checked\. The disk did not answer/.test(r.band || '') && !r.dlg && r.dirty === 1 && on() === 'third\n', 'a check that fails stops the save and says so', r);
      srv.failRead = false;
      // Too large to look at (F208): asked about as a newer file, never a save that cannot be made.
      srv.bigRead = true;
      r = await run(k, `save(); await wait(dlg); const t = dlg().textContent; press('Save over it'); await wait(() => !CrundiFiles.dirty().length); return { t };`);
      ok(/Save over a newer README\.md\?/.test(r.t || '') && /too large to look at/.test(r.t || '') && on().startsWith('x '), 'an older server: a file the read calls too large is asked about, and Yes saves it (F208)', r);
      srv.guard = true; srv.bigRead = false;
      await run(k, `opts.caps = ['files-rename', 'git-graph', 'files-guard']; V.show(); await idle(); type('w '); save(); await wait(() => !CrundiFiles.dirty().length); return 1;`);
      srv.bigRead = true;
      writeFileSync(file, 'fourth\n');
      r = await run(k, `type('y '); save(); await wait(dlg); const t = dlg().textContent; press('Cancel'); await wait(() => !dlg()); await idle(); return { t, dirty: CrundiFiles.dirty().length, band: ($('.fl-band') || {}).textContent };`);
      ok(/Save over a newer README\.md\?/.test(r.t || '') && /too large/.test(r.t || '') && on() === 'fourth\n' && r.dirty === 1 && /changed on disk/.test(r.band || ''), 'with files-guard: a newer file too large to read is asked about; No keeps both (F208)', r);
      r = await run(k, `save(); await wait(dlg); press('Save over it'); await wait(() => !CrundiFiles.dirty().length || dlg() && !/Save over/.test(dlg().textContent)); return { dlg: !!dlg() };`);
      ok(on().startsWith('y w x ') && !r.dlg, 'and Yes writes it with the rev the refusal gave (F208)', { r, on: on().slice(0, 20) });
      srv.bigRead = false;
      await run(k, `type('z '); return 1;`);
      writeFileSync(file, 'third\n');   // as the tests below have it
      srv.guard = true;
      await run(k, `opts.caps = ['files-rename', 'git-graph', 'files-guard']; shut('README.md'); await wait(dlg); press('Discard'); await wait(() => !dlg()); return 1;`);

      // Mixed line endings.
      writeFileSync(join(P, 'docs', 'mixed.txt'), 'one\r\ntwo\nthree\r\nfour\r\n');
      r = await run(k, `await CrundiFiles.open('harbour', 'docs/mixed.txt'); await wait(() => /four/.test(text())); const v = CM.EditorView.findFromDOM($('.fw .cm-editor')); v.dispatch({ changes: { from: 4, insert: 'new\\n' } }); $$('.fw button').find((b) => b.textContent.trim() === 'Save').click(); await wait(() => !CrundiFiles.dirty().length); CrundiFiles.closeTop(); return 1;`);
      ok(readFileSync(join(P, 'docs', 'mixed.txt'), 'utf8') === 'one\r\nnew\r\ntwo\nthree\r\nfour\r\n', 'a file with mixed line endings keeps each line\'s own', readFileSync(join(P, 'docs', 'mixed.txt'), 'utf8'));

      // Uploads onto what is there: a folder never unfolded.
      for (const guard of [true, false]) {
        const s = guard ? 'with files-guard: ' : 'an older server: ', to = join(P, 'docs', 'a.txt');
        srv.guard = guard;
        writeFileSync(to, 'there first');
        r = await run(k, `opts.caps = ['files-rename']${guard ? ".concat('files-guard')" : ''}; if (row('docs').getAttribute('aria-expanded') === 'true') click(row('docs').querySelector('.fl-tg')); await idle(); drop(row('docs'), ['a.txt', 'dropped'], ['b.txt', 'new']); await wait(dlg); const t = dlg().textContent; press('Cancel'); await wait(() => !dlg()); await idle(); return { t };`);
        ok(/Replace .a\.txt.\?/.test(r.t || '') && /in docs already/.test(r.t) && /Leave out/.test(r.t) && readFileSync(to, 'utf8') === 'there first' && !existsSync(join(P, 'docs', 'b.txt')), s + 'a file dropped on a folder not yet unfolded never replaces one without asking (F69)', r);
        r = await run(k, `drop(row('docs'), ['a.txt', 'dropped'], ['b.txt', 'new']); await wait(dlg); press('Leave out'); await wait(() => /Uploaded/.test((toasts[toasts.length - 1] || [])[0])); toasts.push(['', '']); return 1;`);
        ok(readFileSync(to, 'utf8') === 'there first' && readFileSync(join(P, 'docs', 'b.txt'), 'utf8') === 'new', s + 'Leave out sends the rest', r);
        r = await run(k, `drop(row('docs'), ['a.txt', '']); await wait(dlg); press('Replace'); await wait(() => /Uploaded/.test((toasts[toasts.length - 1] || [])[0])); toasts.push(['', '']); return { retry: $$('button').some((b) => b.textContent.trim() === 'Retry') };`);
        ok(readFileSync(to, 'utf8') === '' && !r.retry, s + 'an empty file can take the place of another (FI9)', r);
        rmSync(join(P, 'docs', 'b.txt'));
      }
      // Made after the folder was listed, before the file was sent: the server says so.
      srv.guard = true;
      srv.before = { path: '/api/files/upload', run: () => writeFileSync(join(P, 'docs', 'late.txt'), 'theirs') };
      r = await run(k, `opts.caps = ['files-rename', 'git-graph', 'files-guard']; drop(row('docs'), ['late.txt', 'mine']); await wait(dlg); const t = dlg() && dlg().textContent; press('Cancel'); await wait(() => !dlg()); await idle(); return { t, foot: $$('.fl-foot').length };`);
      ok(/Replace .late\.txt.\?/.test(r.t || '') && r.foot === 0 && readFileSync(join(P, 'docs', 'late.txt'), 'utf8') === 'theirs', 'with files-guard: a file made in between is asked about too, and left when the answer is no', r);
      r = await run(k, `drop(row('docs'), ['late.txt', 'mine']); await wait(dlg); press('Replace'); await wait(() => /Uploaded late/.test((toasts[toasts.length - 1] || [])[0])); return 1;`);
      ok(readFileSync(join(P, 'docs', 'late.txt'), 'utf8') === 'mine', 'and Replace replaces it', r);
      srv.guard = false; srv.failList = true;
      r = await run(k, `opts.caps = []; drop($('.fl-list'), ['c.txt', 'x']); await wait(() => /Nothing uploaded/.test((toasts[toasts.length - 1] || [])[0])); return { t: toasts[toasts.length - 1] };`);
      ok(/Nothing uploaded/.test((r.t || [])[0] || '') && !existsSync(join(P, 'c.txt')), 'an older server whose folder cannot be listed gets nothing', r);
      // A folder that does not load: the red line with Retry, which brings it; a server without the route says so.
      r = await run(k, `opts.project = 'other'; V.setProject('other'); await wait(() => $('.fl-list .ds-alert--bad')); return { t: $('.fl-list .ds-alert__t').textContent };`);
      await shot(k, 'failed-1280');
      srv.failList = false;
      r.back = await run(k, `$('.fl-list .ds-alert__act').click(); return !!(await wait(() => row('only-here.txt')));`);
      srv.noList = true;
      r.none = await run(k, `opts.project = 'harbour'; V.setProject('harbour'); await wait(() => $('.fl-list .ds-empty')); return $('.fl-list .ds-empty').textContent;`);
      srv.noList = false;
      // The folder on show, asked again and refused: its rows stay under the line, and Retry takes the line away (F77).
      await run(k, `await mount({ caps: [] }); await wait(() => row('README.md')); return 1;`);
      srv.failList = true;
      r.old = await run(k, `V.show(); await wait(() => $('.fl-old .ds-alert--bad')); return { t: ($('.fl-old .ds-alert__t') || {}).textContent, row: !!row('README.md'), n: $$('.fl-list .ds-alert').length };`);
      srv.failList = false;
      r.gone = await run(k, `$('.fl-old .ds-alert__act').click(); return !!(await wait(() => !$('.fl-old .ds-alert') && row('README.md')));`);
      ok(/^Could not refresh the folder: Permission denied: /.test(r.old.t || '') && r.old.row && !r.old.n && r.gone, 'a folder on show that is not refreshed keeps its rows and says so', r);
      ok(r.t === 'Could not load the folder: Permission denied' && r.back && r.none === 'This server does not support filesUpdate the server to use it.', 'a folder that does not load says why with Retry, and a server without files says so', r);
      await run(k, `await mount(); return 1;`);
      srv.guard = true;

      // Several downloads, and a switch of project on the way; an answer that comes after a switch.
      r = await run(k, `opts.caps = ['files-rename', 'git-graph', 'files-guard']; V.show(); await idle(); window.GOT = []; click(row('README.md')); click(row('package.json'), { ctrlKey: true }); $('.fl-foot [aria-label=Download]').click(); opts.project = 'other'; V.setProject('other'); await wait(() => GOT.length === 2); await wait(() => row('only-here.txt')); return { got: GOT, names: names() };`);
      ok((r.got || []).length === 2 && r.got.every((x) => x.startsWith('harbour&')) && same(r.names, ['only-here.txt']), 'several downloads stay with the project they were asked in (FI13)', r);
      srv.slow = 'harbour';
      r = await run(k, `opts.project = 'harbour'; V.setProject('harbour'); await new Promise((r) => setTimeout(r, 100)); opts.project = 'other'; V.setProject('other'); await wait(() => row('only-here.txt')); await new Promise((r) => setTimeout(r, 700)); return { names: names() };`);
      ok(same(r.names, ['only-here.txt']), 'an answer that comes after the project was switched is not shown', r);
      srv.slow = '';

      // A folder of thousands.
      mkdirSync(join(P2, 'many'));
      for (let i = 0; i < 3000; i++) writeFileSync(join(P2, 'many', 'f' + String(i).padStart(4, '0') + '.txt'), '');
      r = await run(k, `$('.fl-bar .ds-seg [data-v=list]').click(); V.openFolder(ROOT2 + '/many'); await wait(() => row('f0000.txt')); await wait(() => !row('only-here.txt')); const n = document.querySelectorAll('.fl-f').length, l = $('.fl-list'), h = l.scrollHeight; click(row('f0000.txt')); row('f0000.txt').focus(); key('End'); await wait(() => row('f2999.txt')); const last = document.activeElement.dataset.fname, end = l.scrollTop + l.clientHeight >= h - 40; key('Home'); await wait(() => document.activeElement.dataset.fname === undefined || true); key('a', { ctrlKey: true }); const all = $('.fl-foot').textContent; l.scrollTop = h / 2; await wait(() => row('f1500.txt')); const mid = row('f1500.txt').getAttribute('aria-selected'), n2 = document.querySelectorAll('.fl-f').length; key('Escape'); return { n, h, last, end, all, mid, n2 };`);
      ok(r.n < 250 && r.n2 < 250 && r.h > 3000 * 28 && r.last === 'f2999.txt' && r.end && /3000 selected/.test(r.all || '') && r.mid === 'true', 'of 3000 files only those in sight are drawn; the keys, Select all and the scroll reach every one (FI17)', r);
      ok(still(r = await run(k, IDLE)), 'and it stands still', r);
      // Made taller, and wide all along (F209): the rows now in sight are drawn, not left blank until it is scrolled.
      r = await run(k, `const l = $('.fl-list'), host = $('#host'); l.scrollTop = 0; await idle(); host.style.height = '100px'; await idle(); l.scrollTop = 600; await idle(); l.scrollTop = 0; await idle(); const before = !!row('f0030.txt'); host.style.height = ''; await idle(); const n = Math.ceil(l.clientHeight / 28) - 2, name = 'f' + String(n).padStart(4, '0') + '.txt'; const at = row(name), b = l.getBoundingClientRect(); const shown = !!at && at.getBoundingClientRect().top < b.bottom; return { before, n, name, shown, h: l.clientHeight };`);
      ok(r.before === false && r.shown && r.n >= 29, 'a long list made taller draws the rows that come into sight (F209)', r);

      // Find in a file (F87).
      r = await run(k, `opts.project = 'harbour'; V.setProject('harbour'); $('.fl-bar .ds-seg [data-v=tree]').click(); await wait(() => row('README.md')); await CrundiFiles.open('harbour', 'src/seats/hold.js'); CrundiFiles.closeTop(); await idle(); dbl(row('package.json')); await wait(() => /harbour/.test(text())); const v = CM.EditorView.findFromDOM($('.cm-editor')); v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: 'seat one\\nSeat two\\nseats three\\na.b\\naxb\\n' } }); v.focus(); CM.openSearchPanel(v); await wait(() => $('.fl-fb')); const f = $('.fl-fb'), at = { says: labels('.fl-fb'), fields: [...f.querySelectorAll('.ds-field__input')].map((i) => i.placeholder), checks: [...f.querySelectorAll('.ds-check')].map((n) => n.textContent.trim()), focus: document.activeElement.placeholder, top: f.getBoundingClientRect().top < $('.cm-content').getBoundingClientRect().top, old: !!$('.cm-search, .cm-textfield, .cm-button'), one: put('Find', 'seat') }; key('Enter'); at.two = $('.fl-fb__n').textContent; key('Enter', { shiftKey: true }); key('Enter', { shiftKey: true }); at.three = $('.fl-fb__n').textContent; at.word = tick('Whole word'); at.exact = tick('Match case'); tick('Whole word'); tick('Match case'); at.dot = put('Find', 'a.b'); at.re = tick('Regular expression'); at.bad = put('Find', '('); at.badShown = $('.fl-fb [aria-label=Find]').getAttribute('aria-invalid'); tick('Regular expression'); at.none = put('Find', 'zebra'); at.off = $$('.fl-fb button').filter((b) => b.disabled).map((b) => (b.getAttribute('aria-label') || b.textContent).trim()); return at;`);
      ok(same(r.says, ['The one before', 'The next one', 'Close Find', 'Replace', 'All']) && same(r.fields, ['Find', 'Replace with']) && same(r.checks, ['Match case', 'Whole word', 'Regular expression']) && r.focus === 'Find' && r.top && !r.old, 'Find is the system\'s own bar over the text, in Android\'s words (F87)', r);
      ok(r.one === '1 of 3' && r.two === '2 of 3' && r.three === '3 of 3', 'it says which match of how many; Enter goes on, Shift Enter back, round the ends', r);
      ok(r.word === '1 of 2' && r.exact === '1 of 1' && r.dot === '1 of 1' && r.re === '1 of 2' && r.bad === 'Not valid' && r.badShown === 'true' && r.none === 'None' && same(r.off, ['The one before', 'The next one', 'Replace', 'All']), 'Whole word, Match case and Regular expression; an expression that is not one says so; nothing found switches the rest off', r);
      await run(k, `put('Find', 'seat'); return 1;`);
      await shot(k, 'find-1280');
      ok(still(r = await run(k, IDLE)), 'still while Find is open', r);
      r = await run(k, `put('Replace with', 'chair'); $$('.fl-fb button').find((b) => b.textContent.trim() === 'Replace').click(); const v = CM.EditorView.findFromDOM($('.cm-editor')), a = v.state.doc.line(1).text; $$('.fl-fb button').find((b) => b.textContent.trim() === 'All').click(); const b = v.state.doc.toString(); $('.fl-fb [aria-label=Find]').focus(); key('Escape'); await wait(() => !$('.fl-fb')); return { a, b, gone: !$('.fl-fb'), back: !!document.activeElement.closest('.cm-editor') };`);
      ok(r.a === 'chair one' && r.b === 'chair one\nchair two\nchairs three\na.b\naxb\n' && r.gone && r.back, 'Replace takes one, All the rest; Escape closes it and goes back to the text', r);

      // The rows' "…", the head's order, and what a collaborator is not shown.
      r = await run(k, `const at = { mouse: matchMedia('(hover: hover)').matches }; click(row('README.md')); const o = (n) => getComputedStyle(row(n).querySelector('.fl-more')).opacity; at.rest = o('deck.png'); at.chosen = o('README.md'); at.size = getComputedStyle(row('README.md').querySelector('.fl-z')).visibility; at.head = labels('.fl-tools'); return at;`);
      ok(!r.mouse || (r.rest === '0' && r.chosen === '1' && r.size === 'hidden'), 'with a mouse a row\'s "…" shows on the chosen row, not on every row at rest (F130)', r);
      ok(same(r.head, ['File history', 'Blame', 'Download', 'Open in a window', 'More', 'Save']), 'the wide head: the tools, "…", then Save last (F174)', r);
      r = await run(k, `opts.role = 'collaborator'; V.changed(); right(row('README.md')); await wait(() => items().length); const m = items(); key('Escape'); await wait(() => !items().length); type('z'); await idle(); const head = labels('.fl-tools'); $('.fl-tools [aria-label=More]').click(); await wait(() => items().length); const more = items(); key('Escape'); await wait(() => !items().length); opts.role = 'owner'; return { m, head, more };`);
      ok(['m', 'head', 'more'].every((x) => (r[x] || []).length && !r[x].some((t) => /history|Blame/.test(t))), 'a collaborator is not shown File history or Blame, in the row menu, the head or its "…" (F165)', r);
      await run(k, `CrundiFiles.dirty().length && (shut('package.json'), await wait(dlg), press('Discard'), await wait(() => !dlg())); return 1;`);

      // The desktop app: a reload keeps what was typed (FI14).
      r = await run(k, `window.api = {}; dbl(row('README.md')); await wait(() => /third/.test(text())); type('typed '); await wait(() => CrundiFiles.dirty().length); setTimeout(() => location.reload(), 50); return { on: text().slice(0, 12) };`);
      await new Promise((r2) => setTimeout(r2, 900));
      r = await run(k, `await wait(() => window.CrundiFiles && window.CrundiDS && window.CM); window.api = {}; await mount(); await wait(() => /typed/.test(text())); await wait(() => toasts.length); return { tabs: tabs(), text: text().slice(0, 11), dirty: CrundiFiles.dirty().length, said: toasts[0], left: localStorage.getItem('crundi_files_unsaved') };`);
      ok(same(r.tabs, ['README.md']) && r.text === 'typed third' && r.dirty === 1 && /README\.md is open again/.test((r.said || [])[0] || '') && !r.left, 'the desktop app: unsaved text is there again after a reload', r);
      ok(on() === 'third\n', 'and it is still not saved');
      await run(k, `delete window.api; $$('button').find((b) => b.textContent.trim() === 'Save').click(); await wait(() => !CrundiFiles.dirty().length); return 1;`);
      ok(on() === 'typed third\n', 'it saves as any other');

      // The short message (F126).
      r = await run(k, `const free = CrundiToast.place(1000, 800, 200, 40, []); const over = CrundiToast.place(1000, 800, 200, 40, [[300, 700, 700, 800, 20]]); CrundiToast.show('Saved hold.js', 'success'); await new Promise((r) => setTimeout(r, 300)); const t = document.getElementById('toast'), s = getComputedStyle(t), b = t.getBoundingClientRect(); const under = $$('button, input, [role=tab]').filter((n) => { const c = n.getBoundingClientRect(); return c.left < b.right && c.right > b.left && c.top < b.bottom && c.bottom > b.top; }).length; const edges = [s.borderTopColor, s.borderLeftColor, s.borderRightColor]; const root1 = getComputedStyle(document.documentElement); const probe = document.createElement('i'); probe.style.color = 'var(--line-2)'; probe.style.backgroundColor = 'var(--bg2)'; document.body.appendChild(probe); const p = getComputedStyle(probe); return { free, over, under, edges, line: p.color, bg: s.backgroundColor, bg2: p.backgroundColor, font: s.fontFamily, sans: root1.getPropertyValue('--sans').trim(), text: t.textContent, ev: s.pointerEvents, seen: s.opacity };`);
      ok(same(r.free, { x: 400, y: 744 }) && r.over && (r.over.y + 40 <= 700 || r.over.x >= 700 || r.over.x + 200 <= 300), 'the short message stands low, and beside or over what must not be covered', r);
      ok(r.under === 0 && r.seen === '1' && r.ev === 'none' && r.text === 'Saved hold.js', 'over the Files tab it covers no control and takes no click', r);
      ok((r.edges || []).every((c) => c === r.line) && r.bg === r.bg2 && String(r.font).replace(/["']/g, '').split(',')[0] === String(r.sans).replace(/["']/g, '').split(',')[0], 'its font, ground and edge are the system\'s, with no coloured side', r);
      r = await run(k, `CrundiToast.show('Committed 2 files', 'success'); const t = document.getElementById('toast'), a = t.getBoundingClientRect(), n = document.createElement('button'); n.textContent = 'Stage file'; n.style.cssText = 'position:fixed;z-index:5;left:' + a.left + 'px;top:' + a.top + 'px;width:' + a.width + 'px;height:' + a.height + 'px'; document.body.appendChild(n); await new Promise((r) => setTimeout(r, 600)); const b = t.getBoundingClientRect(), c = n.getBoundingClientRect(); n.remove(); return { off: b.bottom <= c.top || b.right <= c.left || b.left >= c.right, open: t.classList.contains('is-open') };`);
      ok(r.off && r.open, 'a control drawn under it after it is shown is not covered for long: it moves off', r);
      ok(still(r = await run(k, `await new Promise((r) => setTimeout(r, 3600));` + IDLE)), 'gone again, it leaves nothing running', r);
    }

    // ── One column: 700, a panel, and a phone ──
    for (const [k, w, h, mobile, panel] of [['700', 700, 900, false, false], ['panel', 1280, 900, false, true], ['phone', 390, 844, true, false]]) {
      reset();
      if (!await open(k, w, h, mobile)) continue;
      r = await run(k, `await wait(() => window.CrundiFiles && window.CrundiDS && window.CM); window.TOUCH = ${mobile}; if (${panel}) document.getElementById('host').classList.add('panel'); await mount(); const f = $('.fl'), c = $('.fl-crumbs'); return { list: $('.fl-list').getAttribute('role'), crumbs: c.innerText.replace(/\\s+/g, ''), end: c.scrollLeft + c.clientWidth >= c.scrollWidth - 2, seg: !!$('.fl-bar .ds-seg'), find: !!$('.fl-find'), h: row('README.md').getBoundingClientRect().height, over: f.scrollWidth > f.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1 };`);
      ok(r.list === 'listbox' && !r.seg && r.find && !r.over, k + ': one column, a list, the search under the bar, nothing wider than it', r);
      ok(/^…\/harbour$/.test(r.crumbs || '') && r.end, k + ': the folders above are behind "…"', r);
      ok(mobile ? r.h >= 44 : r.h === 28, k + ': rows of ' + (mobile ? 'a finger' : '28'), r);
      await shot(k, k + '-list');
      if (process.env.FILES_UI_SHOTS) {
        srv.failList = true;
        await run(k, `V.show(); await wait(() => $('.fl-old .ds-alert--bad')); return 1;`);
        await shot(k, k + '-failed');
        srv.failList = false;
        await run(k, `$('.fl-old .ds-alert__act').click(); await wait(() => !$('.fl-old .ds-alert')); return 1;`);
      }
      const go = mobile ? 'click' : 'dbl';
      r = await run(k, `$('.fl-crumbs [aria-haspopup]').click(); await wait(() => items().length || $$('.ds-sheet__row').length); const up = items().concat($$('.ds-sheet__row').map((n) => n.textContent.trim())); CrundiDS.closeAll ? CrundiDS.closeAll() : key('Escape'); await wait(() => !items().length && !$$('.ds-sheet__row').length); ${go}(row('src')); await wait(() => row('seats')); ${go}(row('seats')); await wait(() => row('hold.js')); const c = $('.fl-crumbs').innerText.replace(/\\s+/g, ''); ${go}(row('hold.js')); await wait(() => /import/.test(text())); return { up: up[0], c, head: $('.fl-head').textContent, list: !!$('.fl-list') };`);
      ok(r.up === 'work' && r.c === '…/harbour/src/seats', k + ': "…" lists them, the nearest first; the path grows as folders open', r);
      ok(/hold\.js/.test(r.head || '') && /src\/seats/.test(r.head || '') && !r.list, k + ': a file takes the whole column, with its name and folder', r);
      await shot(k, k + '-file');
      ok(still(r = await run(k, IDLE)), k + ': still while a file is open', r);
      r = await run(k, `$('.fl-head [aria-label=Edit]').click(); await wait(() => { const c = $('.cm-content'); return c && c.getAttribute('contenteditable') === 'true'; }); type('// z\\n'); await wait(() => CrundiFiles.dirty().length); $('.fl-head button').click(); await new Promise((r) => setTimeout(r, 250)); const asked = !!dlg(); if (asked) { press('Discard'); await wait(() => !dlg()); } await wait(() => row('hold.js')); return { asked, back: !!row('hold.js'), dirty: CrundiFiles.dirty().length };`);
      ok(r.back && (r.asked || r.dirty), k + ': Edit; going back never loses unsaved text silently', r);
    }

    // The phone's own: a tap opens, a hold is the menu (the page's drag calls rowMenu), a window is the whole screen.
    r = await run('phone', `CrundiFiles.rowMenu(row('map.css'), 100, 300); await wait(() => $('.ds-sheet.is-open, .ds-sheet')); const t = $('.ds-sheet').textContent; CrundiDS.closeAll ? CrundiDS.closeAll() : key('Escape'); await wait(() => !$('.ds-sheet.is-open')); await CrundiFiles.open('harbour', 'docs/none.md'); return { t };`);
    ok(/Rename/.test(r.t || '') && /Delete/.test(r.t || '') && /Select/.test(r.t || ''), 'phone: the row menu is a sheet from the bottom', r);
    r = await run('phone', `await CrundiFiles.open('harbour', 'src/seats/map.css'); const w = await wait(() => $$('.fw').find((n) => /map\\.css/.test(n.textContent))); const b = w.getBoundingClientRect(); return { x: b.left, w: b.width, h: b.height, vw: innerWidth, vh: innerHeight };`);
    ok(r.x === 0 && r.w === r.vw && r.h === r.vh, 'phone: a file opened by its path takes the whole screen', r);
    // ── The compact chat page: a path in the chat opens in the same window (F131, F169, F170, F171) ──
    reset();
    for (const [k, w, h, mobile] of [['chat', 390, 844, true], ['chat-wide', 1280, 900, false]]) {
      if (!await open(k, w, h, mobile, '/chat/abc')) continue;
      r = await run(k, `await wait(() => window.__cp); const n = document.scripts.length; __cp.openPath('src/seats/hold.js:40'); await wait(() => /const n/.test(text())); await idle(); const v = CM.EditorView.findFromDOM($('.cm-editor')), b = $('.fw').getBoundingClientRect(), sc = v.scrollDOM.getBoundingClientRect(), line = v.coordsAtPos(v.state.selection.main.head); return { late: n, at: v.state.doc.lineAt(v.state.selection.main.head).number, seen: !!line && line.top > sc.top && line.bottom < sc.bottom, numbers: $$('.cm-lineNumbers .cm-gutterElement').length, colours: new Set($$('.cm-line span').map((n) => getComputedStyle(n).color)).size, full: b.width === innerWidth && b.height === innerHeight, head: $('.fw').querySelector('.fl-head, .fw__h').textContent, tools: labels('.fw .fl-tools, .fw .ds-ph__tools'), onTop: !!document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2).closest('.fw') };`);
      ok(r.at === 40 && r.seen && r.numbers > 10 && r.colours > 1 && r.onTop, k + ': "file:40" opens at line 40, with line numbers and colours, over the chat', r);
      ok(mobile ? r.full && same(r.tools, ['Edit', 'More']) : !r.full && !(r.tools || []).some((t) => /Files tab|Open in a window/.test(t)) && (r.tools || []).includes('Download'), k + ': the same head as in Files', r);
      await shot(k, k + '-file');
      if (mobile) {
        r = await run(k, `$('.fw [aria-label=Edit]').click(); await idle(); type('// here\\n'); await wait(() => CrundiFiles.dirty().length); const order = labels('.fw .fl-tools'); $$('.fw button').find((b) => b.textContent.trim() === 'Save').click(); await wait(() => !CrundiFiles.dirty().length); const v = CM.EditorView.findFromDOM($('.cm-editor')); CM.openSearchPanel(v); const n = put('Find', 'const'); const f = $('.fl-fb').getBoundingClientRect(); return { order, n, w: f.width, over: $$('.fl-fb button, .fl-fb label').some((x) => x.getBoundingClientRect().right > innerWidth) };`);
        ok(same(r.order, ['Save', 'More']) && readFileSync(join(P, 'src', 'seats', 'hold.js'), 'utf8').startsWith('// here\n') && /^\d+ of 60$/.test(r.n || '') && r.w === 390 && !r.over, 'chat: Edit, Save (before "…") and Find work there', r);
        await shot(k, 'chat-find');
        ok(still(r = await run(k, IDLE)), 'chat: nothing is drawn while the file is still', r);
      }
      r = await run(k, `const l = history.length; history.back(); await wait(() => !$('.fw')); const a = location.pathname; __cp.openPath('README.md'); await wait(() => $('.fw') && /Harbour/.test(text())); return { gone: a, l, l2: history.length };`);
      ok(r.gone === '/chat/abc' && r.l2 <= r.l + 1, k + ': the browser\'s Back closes the file and stays in the chat; the next file opens as before', r);
      r = await run(k, `if (${mobile}) { $('.fw [aria-label=Edit]').click(); await idle(); } type('x'); await wait(() => CrundiFiles.dirty().length); history.back(); await wait(dlg); const t = dlg().textContent; press('Cancel'); await wait(() => !dlg()); const open1 = !!$('.fw'); await idle(); history.back(); await wait(dlg); press('Discard'); await wait(() => !$('.fw')); return { t, open1, gone: !$('.fw'), at: location.pathname };`);
      ok(/Discard your changes\?/.test(r.t || '') && r.open1 && r.gone && r.at === '/chat/abc', k + ': Back with unsaved text asks first', r);
      r = await run(k, `__cp.openPath('deck.png'); const i = await wait(() => { const n = $('.fw .fl-pic__i'); return n && n.complete && n.naturalWidth ? n : null; }); const p = $('.fw .fl-pic'), a = i.getBoundingClientRect(), b = p.getBoundingClientRect(); return { dx: Math.abs((a.left + a.right) / 2 - (b.left + b.right) / 2), dy: Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2), ground: getComputedStyle(p).backgroundImage + getComputedStyle(i).backgroundImage };`);
      ok(r.dx < 1.5 && r.dy < 1.5 && r.ground === 'nonenone', k + ': a picture stands in the middle on the plain ground', r);
      r = await run(k, `CrundiFiles.back(); await wait(() => !$('.fw')); __cp.openPath('src'); await wait(() => /That is a folder/.test((document.getElementById('toast') || {}).textContent)); const f = document.getElementById('toast').textContent; __cp.openPath('nothing.js'); await wait(() => /File not found/.test(document.getElementById('toast').textContent)); return { f, bad: document.getElementById('toast').className };`);
      ok(/That is a folder: src/.test(r.f || '') && /ds-toast--bad/.test(r.bad || ''), k + ': a folder or a file that is not there is said, in the shared short message', r);
    }

    for (const k of keys) {
      const c = await H({ type: 'browserConsole', key: k });
      const errs = (c.logs || []).map((l) => l.text || JSON.stringify(l)).filter((t) => /Uncaught|TypeError|ReferenceError/.test(t));
      ok(errs.length === 0, k + ': no errors from the scripts', errs.join('\n'));
    }
  } finally {
    for (const k of keys) await H({ type: 'browserClose', key: k }).catch(() => {});
    await headless.shutdown().catch(() => {});
    server.close();
  }
}

process.env.HOME = realHome;
rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
console.log(`\nfiles ui: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
