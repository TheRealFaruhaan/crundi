/**
 * widget-doc.js — turns a widget's source into the document its frame loads,
 * and builds the harness page Claude's own test renders go through.
 *
 * The frame is `sandbox="allow-scripts"` with no allow-same-origin, so it has
 * an opaque origin: it cannot read Crundi's localStorage (where the session
 * tokens live), cannot call /api, cannot navigate the top window. The CSP
 * below then removes the network altogether. What is left is a page that can
 * draw, and talk to its host by postMessage. That is the whole security model,
 * and it is why the document is assembled here rather than served as a file.
 */

import { readFileSync, statSync } from 'node:fs';
import { join, resolve as resolvePath, sep, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from './widget-store.js';
import { iconPathsFromPage, EXTRA_ICONS } from './icons.js';
import { format as formatValue, servesNative, lintNative, problemText, fallbackHtml } from './widget-native.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RUNTIME_DIR = join(__dirname, 'widget-runtime');
const VENDOR_DIR = join(__dirname, '..', 'app', 'vendor');

export const CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ');

/** The sandbox tokens every widget frame gets. Never add allow-same-origin. */
export const SANDBOX = 'allow-scripts';

/**
 * Permissions-policy features handed to the frame. Audio only: without it a
 * widget cannot make a sound until it is touched, again after every reload.
 * Not a sandbox token; it grants no network, storage or origin.
 */
export const FRAME_ALLOW = 'autoplay';

// Re-read when the file changes, so editing the kit does not need a restart.
const fileCache = new Map();
function runtimeFile(name) {
  const p = join(RUNTIME_DIR, name);
  let mtime = 0;
  try { mtime = statSync(p).mtimeMs; } catch { return ''; }
  const hit = fileCache.get(name);
  if (hit && hit.mtime === mtime) return hit.text;
  const text = readFileSync(p, 'utf8');
  fileCache.set(name, { mtime, text });
  return text;
}

// ─── Design tokens, taken from the app itself so they cannot drift ───

let appCss = null;
async function loadAppCss() {
  if (appCss) return appCss;
  let page = '';
  try {
    const { getWebappHtml } = await import('./webapp-html.js');
    page = getWebappHtml('');
  } catch { /* fall through to the fallback tokens */ }
  const style = /<style>([\s\S]*?)<\/style>/.exec(page);
  const css = style ? style[1] : '';
  const root = /:root\s*\{([^}]*)\}/.exec(css);
  appCss = {
    all: css,
    tokens: root ? root[1].replace(/\/\*[\s\S]*?\*\//g, '').trim() : FALLBACK_TOKENS,
    // The page's own icon set (ICON_PATHS), so the harness draws the same icons.
    icons: iconPathsFromPage(page),
  };
  return appCss;
}

const FALLBACK_TOKENS = `--bg-primary:#0a0a0f;--bg-secondary:#12121a;--bg-tertiary:#1a1a28;--bg-hover:#22223a;--bg-card:#14141f;
--border:#2a2a3d;--border-subtle:#1e1e30;--text-primary:#e8e8f0;--text-secondary:#8888a8;--text-muted:#5a5a78;
--accent:#6366f1;--accent-hover:#818cf8;--accent-dim:rgba(99,102,241,0.15);--green:#10b981;--green-dim:rgba(16,185,129,0.15);
--red:#ef4444;--red-dim:rgba(239,68,68,0.15);--yellow:#f59e0b;--yellow-dim:rgba(245,158,11,0.15);--sky:#38bdf8;
--radius:10px;--radius-sm:6px;--mono:"Cascadia Code","Fira Code","JetBrains Mono","Consolas",monospace;
--accent-grad:linear-gradient(135deg,#6366f1 0%,#818cf8 100%);--shadow-sm:0 1px 2px rgba(0,0,0,0.45);
--shadow-md:0 6px 20px rgba(0,0,0,0.5);--surface-hi:inset 0 1px 0 rgba(255,255,255,0.045);--ring:0 0 0 3px rgba(99,102,241,0.28);
--bg0:#0e0f11;--bg1:#141518;--bg2:#1a1b1f;--bg3:#212226;--line:rgba(230,232,238,.07);--line-2:rgba(230,232,238,.12);
--t1:#e7e8eb;--t2:#a2a4ac;--t3:#6b6e77;--ok:#5fb98a;--warn:#d6a24a;--bad:#d0736c;
--ok-dim:rgba(95,185,138,.14);--warn-dim:rgba(214,162,74,.14);--bad-dim:rgba(208,115,108,.14);
--brand-1:#818cf8;--brand-2:#4f46e5;--brand-warm:#fbbf24;--cru-listen:#38bdf8;--cru-think:#c084fc;--cru-speak:#10b981;
--r-ctl:8px;--r-card:12px;--r-panel:12px;--r-sheet:16px;--shadow-float:0 12px 32px rgba(0,0,0,.45);--scrim:rgba(0,0,0,.55);
--sans:"Geist",ui-sans-serif,system-ui,sans-serif;--ease:cubic-bezier(.2,.7,.2,1);--t-fast:120ms;--t-enter:180ms;
--s-05:2px;--s-1:4px;--s-2:8px;--s-3:12px;--s-4:16px;--s-5:20px;--s-6:24px;--s-8:32px;
--h-pill:24px;--h-sm:28px;--h-ctl:32px;--h-field:40px;--h-row:48px;
--series-1:#68b2ef;--series-2:#e5955d;--series-3:#52bfb9;--series-4:#e38ab5;--series-5:#b699eb;--series-6:#c0aa54;--series-7:#7dbd7f;--series-8:#e39096;`;

/** Token names and values, for the authoring guide. */
export async function tokenList() {
  const { tokens } = await loadAppCss();
  const out = [];
  for (const m of tokens.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) out.push({ name: m[1], value: m[2].trim() });
  return out;
}

// ─── Fonts: Geist and Geist Mono as data: (the frame's CSP allows no other) ───

/** The two files the frame carries (src/widget-runtime/fonts/README.md: Latin, weights 400 to 500). */
export const FRAME_FONT_FILES = Object.freeze([
  Object.freeze({ family: 'Geist', file: 'Geist-Latin.woff2' }),
  Object.freeze({ family: 'Geist Mono', file: 'GeistMono-Latin.woff2' }),
]);

let frameFonts = null;
/**
 * The frame's @font-face rules, the fonts inline as data:. Read and encoded
 * once (about 60 KB of text); a missing file leaves its face out and the
 * family falls back to the system's, as before.
 */
export function frameFontCss() {
  if (frameFonts !== null) return frameFonts;
  frameFonts = FRAME_FONT_FILES.map((f) => {
    let b64 = '';
    try { b64 = readFileSync(join(RUNTIME_DIR, 'fonts', f.file)).toString('base64'); } catch { return ''; }
    return `@font-face{font-family:"${f.family}";src:url(data:font/woff2;base64,${b64}) format("woff2");font-weight:400 500;font-style:normal;font-display:swap}`;
  }).filter(Boolean).join('\n');
  return frameFonts;
}

// ─── Source → frame document ───

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
};

const isRemote = (u) => /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(u);
const isInlineUrl = (u) => /^(data:|blob:|#|about:)/i.test(u);

/** Read a file from the widget's own folder, refusing anything outside it. */
function readLocal(dir, ref, budget) {
  const clean = String(ref || '').split(/[?#]/)[0];
  if (!clean || clean.startsWith('/')) return null;
  const abs = resolvePath(dir, clean);
  const root = dir.endsWith(sep) ? dir : dir + sep;
  if (!abs.startsWith(root)) return null;
  try {
    const st = statSync(abs);
    if (!st.isFile() || st.size > store.LIMITS.asset) return { tooBig: true };
    if (budget.used + st.size > store.LIMITS.assetsTotal) return { tooBig: true };
    budget.used += st.size;
    return { buf: readFileSync(abs), ext: extname(abs).toLowerCase() };
  } catch { return null; }
}

/** Pull local scripts, stylesheets and images into the document itself. */
function inlineAssets(html, dir, problems) {
  const budget = { used: 0 };
  const note = (ref, why) => { if (problems.length < 12) problems.push(`${ref}: ${why}`); };
  const blocked = (ref) => note(ref, 'blocked. Widgets have no network; put the file in the widget folder and reference it relatively.');

  let out = html.replace(/<script\b([^>]*?)\bsrc\s*=\s*(["'])(.*?)\2([^>]*)>\s*<\/script>/gi, (m, pre, _q, src, post) => {
    if (isRemote(src)) { blocked(src); return `<!-- blocked: ${src.replace(/--/g, '')} -->`; }
    const f = readLocal(dir, src, budget);
    if (!f) { note(src, 'not found in the widget folder'); return ''; }
    if (f.tooBig) { note(src, 'too large to inline'); return ''; }
    const attrs = (pre + ' ' + post).replace(/\b(type|defer|async|crossorigin|integrity)\s*=\s*(["']).*?\2|\b(defer|async)\b/gi, '').trim();
    return `<script${attrs ? ' ' + attrs : ''}>${f.buf.toString('utf8').replace(/<\/script/gi, '<\\/script')}</script>`;
  });

  out = out.replace(/<link\b[^>]*?>/gi, (m) => {
    const href = (/\bhref\s*=\s*(["'])(.*?)\1/i.exec(m) || [])[2] || '';
    if (!/\brel\s*=\s*(["'])?stylesheet/i.test(m)) return isRemote(href) ? (blocked(href), '') : m;
    if (isRemote(href)) { blocked(href); return ''; }
    const f = readLocal(dir, href, budget);
    if (!f) { note(href, 'not found in the widget folder'); return ''; }
    if (f.tooBig) { note(href, 'too large to inline'); return ''; }
    return `<style>${f.buf.toString('utf8').replace(/<\/style/gi, '<\\/style')}</style>`;
  });

  out = out.replace(/(<(?:img|source|video|audio|image|use)\b[^>]*?\s)(src|href|xlink:href|poster)\s*=\s*(["'])(.*?)\3/gi, (m, head, attr, q, ref) => {
    if (!ref || isInlineUrl(ref)) return m;
    if (isRemote(ref)) { blocked(ref); return `${head}${attr}=${q}${q}`; }
    const f = readLocal(dir, ref, budget);
    if (!f) { note(ref, 'not found in the widget folder'); return m; }
    if (f.tooBig) { note(ref, 'too large to inline (512 KB each, 2 MB in total)'); return m; }
    const mime = MIME[f.ext];
    if (!mime) { note(ref, 'unsupported file type'); return m; }
    return `${head}${attr}=${q}data:${mime};base64,${f.buf.toString('base64')}${q}`;
  });

  // url(...) in CSS and remote @import are the other ways out.
  out = out.replace(/@import\s+(?:url\()?\s*["']?(https?:)?\/\/[^;]+;/gi, (m) => { blocked(m.slice(0, 80)); return ''; });
  return out;
}

/** Accept either a fragment or a whole page; return what goes in <head> and <body>. */
function splitAuthorHtml(html) {
  const src = String(html || '').replace(/^\uFEFF/, '').replace(/<!doctype[^>]*>/i, '');
  const body = /<body\b[^>]*>([\s\S]*?)<\/body\s*>/i.exec(src);
  if (!body) return { head: '', body: src.replace(/<\/?(?:html|head)\b[^>]*>/gi, '') };
  const head = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(src);
  // Keep the author's styles and scripts from <head>; drop titles and metas,
  // which mean nothing in a frame and could try to restate the CSP.
  const keep = head ? (head[1].match(/<(style|script)\b[\s\S]*?<\/\1\s*>|<link\b[^>]*>/gi) || []).join('\n') : '';
  return { head: keep, body: body[1] };
}

const jsonForScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c').replace(/[\u2028\u2029]/g, (c) => '\\u' + c.charCodeAt(0).toString(16));

function placeholder(title, message) {
  return `<div class="c-empty"><div class="c-title">${escapeHtml(title)}</div><div>${escapeHtml(message)}</div></div>`;
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * The complete document for a widget's frame.
 * @returns {Promise<{ok:boolean, html:string, title:string, manifest:object, problems:string[], error?:string}>}
 */
export async function buildDoc(alias, id, { harness = false, chip = false } = {}) {
  const meta = store.get(alias, id);
  const problems = [];
  const m = store.readManifest(alias, id);
  if (!m.ok) problems.push(m.error);
  const manifest = m.ok ? m.manifest : {};
  const title = (meta && meta.title) || manifest.title || id || 'Widget';
  const h = store.readHtml(alias, id);
  let head = '', body = '';
  // A native widget (widgets-native, D3): linted against the schema; its view goes to a newer client beside the
  // document, and the document itself is the page an older client shows ("needs a newer Crundi"), so it never breaks.
  let native = null;
  if (m.ok && servesNative(manifest)) {
    const { icons } = await loadAppCss();
    const names = Object.keys(icons || {});
    const lint = lintNative(manifest, { hasHtml: h.ok, ...(names.length ? { icons: names } : {}) });
    for (const e of lint.errors) problems.push(problemText(e));
    for (const w of lint.warnings) problems.push('Warning: ' + problemText(w));
    const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
    native = {
      ok: lint.ok, view: lint.view, chipView: lint.chipView, when: lint.when || [], errors: lint.errors, warnings: lint.warnings,
      state: obj(manifest.state), storeDefaults: obj(manifest.store), density: manifest.density === 'compact' ? 'compact' : 'regular',
    };
    body = fallbackHtml({ chip });
  } else if (h.ok) {
    const parts = splitAuthorHtml(h.html);
    const dir = store.sourceDir(alias, id);
    head = inlineAssets(parts.head, dir, problems);
    body = inlineAssets(parts.body, dir, problems);
  } else {
    problems.push(h.error);
    body = placeholder(title, 'This widget has no index.html yet.');
  }
  const { tokens } = await loadAppCss();
  const boot = { id, title, harness: !!harness, chip: !!chip };
  const html = '<!doctype html><html lang="en"' + (chip ? ' data-frame="chipbar"' : '') + '><head><meta charset="utf-8">'
    + `<meta http-equiv="Content-Security-Policy" content="${CSP}">`
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    // Without this the frame's canvas is opaque white wherever the body is
    // transparent (inline cards), whatever the page around it looks like.
    + '<meta name="color-scheme" content="dark">'
    + `<title>${escapeHtml(title)}</title>`
    + `<style data-crundi>${frameFontCss()}\n:root{${tokens}}\n${runtimeFile('kit.css')}</style>`
    + `<script data-crundi>window.__CRUNDI_BOOT__=${jsonForScript(boot)};</script>`
    + `<script data-crundi>${runtimeFile('runtime.js')}</script>`
    + (harness ? `<script data-crundi>${runtimeFile('lint.js')}</script>` : '')
    + head
    + '</head><body>' + body + '</body></html>';
  if (native) return { ok: native.ok, html, title, manifest, problems, native, error: native.ok ? '' : (problems[0] || 'This widget could not be drawn') };
  return { ok: h.ok && m.ok, html, title, manifest, problems, error: h.ok ? (m.ok ? '' : m.error) : h.error };
}

// ─── The harness: a widget inside Crundi's real chrome, for a headless render ───

/**
 * Named frames. Width and height are the browser viewport; `mobile` turns on
 * touch, a phone user agent and 2x density in the headless browser.
 */
export const FRAMES = {
  cell: { width: 560, height: 460, slot: 'cell', label: 'workbench cell (desktop)' },
  dock: { width: 420, height: 620, slot: 'dock', label: 'docked above a chat (desktop, narrow cell)' },
  'dock-wide': { width: 1100, height: 620, slot: 'dock', label: 'docked beside a chat (desktop, wide cell)' },
  tab: { width: 1280, height: 760, slot: 'tab', label: 'full tab (desktop)' },
  inline: { width: 560, height: 420, slot: 'inline', label: 'inline card in the chat' },
  chip: { width: 520, height: 96, slot: 'chipbar', label: 'top bar chip: only the [data-chip] element, one line' },
  'mobile-chip': { width: 390, height: 150, slot: 'chipbar', mobile: true, label: 'the chip on a phone: a row of the More sheet\'s Widgets group, the title and the labelled value on the right (a face shows in the top bar only)' },
  mobile: { width: 390, height: 844, slot: 'cell', mobile: true, label: 'phone, workbench cell' },
  'mobile-dock': { width: 390, height: 844, slot: 'dock', mobile: true, label: 'phone, docked above a chat' },
  'mobile-tab': { width: 390, height: 844, slot: 'tab', mobile: true, label: 'phone, full tab' },
};

// The harness page's own layout: where the sample chat, the top bar and the
// tab sit in a viewport the size of the frame. Nothing here is a frame's look:
// the frames, the panel, the chat, the sheet and the tab are the app's own
// classes (DS_CSS, CHAT_CSS, WIDGETS_CSS in the page's stylesheet).
const HARNESS_CSS = `
  html, body { height: 100%; margin: 0; }
  body.hz { display: flex; flex-direction: column; min-height: 0; overflow: hidden; background: var(--bg0); --shl-top: 44px; }
  body.hz.hz--phone { --shl-top: 48px; }
  .hz-stage { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; padding: 8px; }
  .hz--phone .hz-stage { padding: 0; }
  .hz-stage > .ds-pn { flex: 1 1 auto; }
  .hz--phone .hz-stage > .ds-pn { border-width: 1px 0 0; border-radius: 0; }
  .hz-pbody { position: relative; flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; background: var(--bg1); }
  .hz-pbody > .wf-docked { flex: 1 1 auto; }
  .hz-talk { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; }
  .hz-talk > .cc-root { flex: 1 1 auto; height: auto; }
  .hz-talk .cc-log { display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; }
  .hz-talk .cc-log.hz-top { justify-content: flex-start; }
  .hz-compose { flex: none; padding: 0 12px 12px; background: var(--bg1); }
  .hz-top-bar { padding-left: 12px; }
  .hz-top-bar .hz-proj { font-size: 13px; color: var(--t2); white-space: nowrap; }
  .hz-sp { flex: 1 1 auto; }
  .hz-tabs { flex: none; display: flex; gap: 2px; padding: 4px 8px; border-bottom: 1px solid var(--line); }
  .hz-note { padding: 10px 16px; font-size: 12px; color: var(--t3); }
  .hz-msheet { position: static; max-height: none; flex: 1 1 auto; border-radius: 16px 16px 0 0; }
  .hz-hold { position: absolute; left: -10000px; top: 0; width: 200px; height: 24px; }
  .hz-tabfill { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; }
  .hz-tabfill > .wf-tab { flex: 1 1 auto; height: auto; }
  .hz-stagefill { display: flex; flex-direction: column; height: 100%; }
  .hz-label { position: fixed; right: 6px; bottom: 4px; font: 10px/1 var(--mono); color: var(--t3); opacity: 0.7; pointer-events: none; }
`;

// The sample chat's title in the dock and inline frames (its header's kind says Chat).
const CHAT_TITLE = 'Storefront migration';
const TAB_ICONS = [['panel', 'Workbench'], ['git-branch', 'Git'], ['folder', 'Files'], ['kanban', 'Kanban'], ['file-text', 'Notes'], ['grid', 'Widgets']];

// The dock's ceiling, the page's own (app/vendor/crundi-widgets.js syncDock): 44% of the chat's body, less 52 (the
// card's 36 header and the dock's 8 above and below), never under 120. One pair of numbers, so widget_render shows
// the dock as tall as the person sees it; scripts/test-widgets.mjs holds the page to the same.
export const DOCK_MAX = { share: 0.44, less: 52, min: 120 };

/** A value at a dotted path ("a.b.0.c"). */
function pathGet(obj, path) {
  let v = obj;
  for (const k of String(path || '').split('.').filter(Boolean)) { if (v == null) return undefined; v = v[k]; }
  return v;
}

/**
 * A value in one of the formats a widget may name (store.VALUE_FORMATS), by the reference formatter every client
 * matches (widget-native.js format: the web's CrundiNative.format, Android's NativeBind), so a meta reads here as it
 * does on the page. An unknown format is no format; a missing value is nothing.
 */
function fmtValue(v, f) {
  if (v == null || v === '') return '';
  return formatValue(v, store.VALUE_FORMATS.includes(f) ? f : '', { empty: '' });
}

/**
 * The meta beside the title, from the data the harness feeds: a template
 * ("{{task.done}} of {{task.total}}", "{{x|pct}}") or { source, path, format }.
 */
export function metaText(meta, data) {
  const val = (source, path) => { const d = data && data[source]; return pathGet(d && 'value' in d ? d.value : d, path); };
  if (typeof meta === 'string') {
    // As the page's metaFrom: a missing value is nothing, and a template none of whose values has arrived says nothing.
    let any = false;
    const out = meta.replace(/\{\{\s*([a-zA-Z_][\w-]*)((?:\.[\w-]+)*)\s*(?:\|\s*([a-z0-9]+))?\s*\}\}/g, (_m, src, rest, f) => {
      const v = val(src, rest.slice(1));
      if (v == null) return '';
      any = true;
      return fmtValue(v, f);
    });
    if (!any && /\{\{/.test(meta)) return '';
    return out.trim().slice(0, 80);
  }
  if (meta && typeof meta === 'object' && meta.source) return fmtValue(val(meta.source, meta.path), meta.format).slice(0, 80);
  return '';
}

/**
 * The page's stylesheet as a desktop window of `width` sees it. A desktop frame
 * is a narrow cell (420, 560) in a wide window, but the harness's viewport is
 * the cell, so the page's own width queries (the phone's sizes under 640) would
 * fire. Each (max-width: N) and (min-width: N) is settled for that window
 * instead; the frame's own document is not touched (its queries are the widget's).
 */
export function cssForWindow(css, width = 1440) {
  return String(css).replace(/\((max|min)-width\s*:\s*(\d+(?:\.\d+)?)px\s*\)/g, (m, kind, n) => {
    const holds = kind === 'max' ? width <= Number(n) : width >= Number(n);
    // Always true, or never: (max-width: 100000px) and (min-width: 0px) hold in any window, (max-width: 0px) and
    // (min-width: 100000px) in none.
    if (kind === 'max') return holds ? '(max-width: 100000px)' : '(max-width: 0px)';
    return holds ? '(min-width: 0px)' : '(min-width: 100000px)';
  });
}

/**
 * @param {object} o
 * @param {string} o.doc          the widget document (from buildDoc with harness:true)
 * @param {string} o.title
 * @param {string} o.frame        a key of FRAMES
 * @param {object} o.data         { source: { value, error } } to feed the widget
 * @param {object} [o.store]
 * @param {string|object} [o.meta]  the widget's meta (publicMeta), shown beside the title
 * @param {object} [o.chip]       the chip's { source, path, label }, for the labelled value
 * @param {boolean} [o.face]      the widget marks a chip face (data-chip): the top bar shows it, else the labelled chip
 * @param {object} [o.native]     a native widget (buildDoc's `native`): its view is drawn in the page by the web
 *                                renderer itself (CrundiNative, widget-native.css), in place of the frame (D10)
 * @param {string[]} [o.check]    native: the forms (or fields) whose checks to show, a fixture's "$check"
 */
export async function buildHarnessPage({ doc, title, frame, data, store: kv = {}, stateName = '', meta = null, chip = null, face = true, native = null, check = null }) {
  const f = FRAMES[frame] || FRAMES.cell;
  const { all, icons } = await loadAppCss();
  const I = (name, cls = '') => harnessIcon(icons, name, cls);
  const mobile = !!f.mobile;
  const t = escapeHtml(title || 'Widget');
  const metaNow = escapeHtml(metaText(meta, data));
  // (A native widget has no frame: its root is mounted where the frame would be, by NATIVE_HOST_JS.)
  if (native) face = !!(native.chipView && native.chipView.length);
  const frameEl = (cls = 'wf-frame') => (native ? '<template id="hz-native"></template>' : `<iframe class="${cls}" id="hz-frame" sandbox="${SANDBOX}" allow="${FRAME_ALLOW}" title="${t}"></iframe>`);
  const ib = (ic, label, extra = '') => `<button type="button" class="ds-ib ds-ib--row${extra ? ' ' + extra : ''}" title="${label}" aria-label="${label}">${I(ic)}</button>`;
  // The card frame's header (dock, inline, the chip's popover): grid icon, title, meta, then its tools.
  const head = (tools) => `<div class="wf-head"><span class="wf-head__ic">${I('grid')}</span><span class="wf-head__t">${t}</span>`
    + `<span class="wf-head__meta" id="hz-meta">${metaNow}</span><span class="wf-head__tools">${tools}</span></div>`;
  // A workbench header in its fixed order: its own tools, "…", pin, full screen, close.
  const cellHead = (ic, name, kind, tools = '', close = 'Close') => `<div class="ds-ph"><span class="ds-ph__ic">${I(ic)}</span><span class="ds-ph__title">${escapeHtml(name)}</span>`
    + (kind ? `<span class="ds-ph__kind">${kind}</span>` : '') + '<span class="ds-ph__sp"></span><span class="ds-ph__tools">' + tools
    + `<button type="button" class="ds-ib ds-ph__fold" title="More" aria-label="More" aria-haspopup="menu">${I('more')}</button>`
    + (mobile ? '' : `<button type="button" class="ds-ib ds-ph__tool" title="Pin size and position" aria-label="Pin size and position">${I('pin')}</button><button type="button" class="ds-ib ds-ph__tool" title="Full screen" aria-label="Full screen">${I('maximize')}</button>`)
    + `<button type="button" class="ds-ib ds-ph__close" title="${close}" aria-label="${close}">${I('x')}</button></span></div>`;
  const talk = (lines, top = false) => `<div class="hz-talk"><div class="cc-root"><div class="cc-logwrap"><div class="cc-log${top ? ' hz-top' : ''}">${lines}</div></div>`
    + `<div class="hz-compose"><div class="ds-composer"><textarea class="ds-composer__text" rows="1" placeholder="Message Claude…" aria-label="Message" disabled></textarea></div></div></div></div>`;
  const user = (x) => `<div class="cc-entry cc-user"><div class="cc-user-body">${x}</div></div>`;
  const said = (x) => `<div class="cc-entry cc-assistant"><p>${x}</p></div>`;
  const phoneTop = () => `<div class="shl-top hz-top-bar">${I('menu')}<span class="hz-proj">demo-project</span><span class="hz-sp"></span></div>`;
  const chipValue = () => { if (!chip || !chip.source) return ''; const d = data && data[chip.source]; const v = pathGet(d && 'value' in d ? d.value : d, chip.path); return v == null ? '' : escapeHtml(String(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 60)); };
  let main;
  if (f.slot === 'dock') {
    // Docked: the page's own structure (crundi-widgets.js syncDock), the chat's body a wf-docked holding the dock
    // column (wf-dock) and the messages. Above the messages; when the chat is 900 or wider (wf-docked--side) the dock
    // is the column on their right, as the person sees it.
    const side = !mobile && f.width >= 900;
    main = (mobile ? phoneTop() : '') + `<div class="hz-stage"><div class="ds-pn">${cellHead('message-square', CHAT_TITLE, mobile ? '' : 'Chat')}<div class="hz-pbody">`
      + `<div class="wf-docked${side ? ' wf-docked--side' : ''}"><div class="ds wf-dock"><div class="wf-card wf-card--dock${side ? ' wf-card--side' : ''}">`
      + head(ib('more', 'More') + ib('x', 'Close widget')) + `<div class="wf-body">${frameEl(side ? 'wf-frame' : 'wf-frame wf-frame--auto')}</div></div></div>`
      + `<div class="chat-mount">${talk(user('Run the migration and keep me posted.') + said('Working on it. Progress is in the widget.'))}</div>`
      + '</div></div></div></div>';
  } else if (f.slot === 'inline') {
    // In the transcript, where the call was: at most 460 wide, as tall as its content up to 460.
    main = `<div class="hz-stage"><div class="ds-pn">${cellHead('message-square', CHAT_TITLE, 'Chat')}<div class="hz-pbody">`
      + talk(user('What does the build look like?') + `<div class="cc-entry"><div class="wf-card wf-card--inline">${head(ib('more', 'More') + ib('maximize', 'Open as a pane'))}`
        + `<div class="wf-body">${frameEl('wf-frame wf-frame--auto')}</div></div></div>`, true)
      + '</div></div></div>';
  } else if (f.slot === 'chipbar' && mobile) {
    // A phone has no room for chips in the bar: each is a row of the More sheet's Widgets group, the title and
    // its labelled value on the right. The widget's own face shows in the top bar only (desktop and tablet), so
    // its frame runs out of sight here, for the checks.
    // The row as the page draws it (shlChipRows): the grid icon, the title, and on the right the value with its
    // label before it in --t3 (when the label is not the title); no chevron.
    const v = chipValue();
    const lab = chip && chip.label && chip.label !== title ? `<span class="wf-chip-row__l">${escapeHtml(chip.label)} </span>` : '';
    main = `<div class="ds-sheet hz-msheet"><div class="ds-sheet__grp">Widgets</div>`
      + `<button type="button" class="ds-sheet__row">${I('grid')}<span>${t}</span>${v ? `<span class="ds-sheet__value"><span class="wf-chip-row__v">${lab}${v}</span></span>` : ''}</button>`
      + `<button type="button" class="ds-sheet__row">${I('grid')}<span>Another widget</span><span class="ds-sheet__value"><span class="wf-chip-row__v"><span class="wf-chip-row__l">Builds </span>3 today</span></span></button>`
      + `</div><div class="hz-hold">${frameEl()}</div>`;
  } else if (f.slot === 'chipbar') {
    // The top bar, with the chip where it sits: the widget's own face inside the chip's button, or, for a widget
    // with no face, the labelled chip (its label or title, and its value) while its frame runs out of sight.
    const v = chipValue();
    const own = face
      ? `<button type="button" class="wf-chip wf-chip--face" title="${t}" aria-label="${t}"><span class="wf-chip__face">${frameEl()}</span></button>`
      : `<button type="button" class="wf-chip" title="${t}"><span class="wf-chip__l">${escapeHtml((chip && chip.label) || title || 'Widget')}</span>${v ? `<span class="wf-chip__v">${v}</span>` : ''}</button>`;
    main = `<div class="shl-top hz-top-bar"><span class="hz-proj">demo-project</span><span class="hz-sp"></span><span class="wf-chips">` + own
      + '<button type="button" class="wf-chip" title="Another widget"><span class="wf-chip__dot wf-chip__dot--ok"></span><span class="wf-chip__l">Builds</span><span class="wf-chip__v">3 today</span></button>'
      + '</span></div><div class="hz-note">' + (native ? (face ? 'The chip is the widget\'s chip.view, on one line.' : 'The widget has no chip.view, so the chip is labelled.') : face ? 'The chip is the element marked data-chip, shown alone on one line.' : 'No element is marked data-chip, so the chip is labelled.') + ' Tapping it opens the whole widget.</div>'
      + (face ? '' : `<div class="hz-hold">${frameEl()}</div>`);
  } else if (f.slot === 'tab') {
    // The Widgets tab: the list (a strip of chips on the phone), the bar, the widget at full size on the stage.
    const bar = mobile
      ? `<div class="wf-tab__bar"><span class="wf-tab__t">${t}</span>${ib('more', 'More')}</div>`
      : `<div class="wf-tab__bar"><span class="wf-tab__t">${t}</span>`
        + ['Move to', 'Keep', 'Make global', 'Refresh', 'Checks', 'History', 'Close'].map((w) => `<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost">${w}</button>`).join('')
        + '<button type="button" class="ds-btn ds-btn--sm ds-btn--ghost ds-btn--danger">Delete</button></div>';
    const list = mobile ? '' : `<div class="wf-tab__list"><div class="wf-tab__group">Widgets</div>`
      + `<button type="button" class="ds-row ds-row--click" aria-selected="true"><span class="ds-dot ds-dot--ok" aria-hidden="true"></span><span class="ds-row__name">${t}</span><span class="ds-row__value">in the Widgets tab</span></button>`
      + '<button type="button" class="ds-row ds-row--click"><span class="ds-dot ds-dot--ok" aria-hidden="true"></span><span class="ds-row__name">Another widget</span><span class="ds-row__value">docked to a chat</span></button></div>';
    const strip = mobile ? `<div class="ds-strip" role="tablist" aria-label="Widgets"><button type="button" class="ds-chip" role="tab" aria-selected="true"><span class="ds-dot ds-dot--ok ds-chip__dot" aria-hidden="true"></span><span class="ds-chip__t">${t}</span></button>`
      + '<button type="button" class="ds-chip" role="tab" aria-selected="false"><span class="ds-dot ds-dot--ok ds-chip__dot" aria-hidden="true"></span><span class="ds-chip__t">Another widget</span></button></div>' : '';
    main = (mobile ? phoneTop() : `<div class="shl-top hz-top-bar"><span class="hz-proj">demo-project</span><span class="hz-sp"></span></div><div class="hz-tabs ds-tabs">`
        + TAB_ICONS.map(([ic, w]) => `<button type="button" class="ds-tab"${w === 'Widgets' ? ' aria-selected="true"' : ''}>${I(ic)}${w}</button>`).join('') + '</div>')
      + strip + `<div class="hz-tabfill"><div class="wf-tab">${list}<div class="wf-tab__main">${bar}<div class="wf-tab__stage"><div class="hz-stagefill">${frameEl()}</div></div></div></div></div>`;
  } else {
    // A workbench cell, kind "Widget", Refresh before the cell's own tools.
    main = (mobile ? phoneTop() : '') + `<div class="hz-stage"><div class="ds-pn">${cellHead('grid', title || 'Widget', 'Widget', `<button type="button" class="ds-ib ds-ph__tool" title="Refresh" aria-label="Refresh">${I('refresh')}</button>`, 'Close widget')}`
      + `<div class="hz-pbody">${frameEl()}</div></div></div>`;
  }
  const payload = {
    doc, data, store: kv,
    context: { frame: f.slot === 'chipbar' ? 'chipbar' : f.slot, platform: mobile ? 'mobile' : 'desktop', touch: mobile, harness: true, title },
    // Frames that size to their content in the real page do so here too.
    auto: f.slot === 'chipbar' ? 'chip' : f.slot === 'inline' ? 'inline' : (f.slot === 'dock' && !(!mobile && f.width >= 900) ? 'dock' : ''),
  };
  if (native) {
    payload.native = { view: native.view, chipView: native.chipView || null, state: native.state || {}, storeDefaults: native.storeDefaults || {}, density: native.density || 'regular' };
    payload.check = Array.isArray(check) ? check.map(String).slice(0, 10) : [];
    payload.chipFrame = f.slot === 'chipbar' && !mobile && face;
  }
  const nat = native ? nativeAssets() : null;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">'
    + `<title>Crundi widget harness</title><link rel="icon" href="data:,"><style>${mobile ? all : cssForWindow(all)}\n${HARNESS_CSS}</style>`
    + (nat ? `<style>${mobile ? nat.css : cssForWindow(nat.css)}\n${HARNESS_NATIVE_CSS}</style>` : '')
    + `</head><body class="ds hz${mobile ? ' hz--phone' : ''}">`
    + main
    + `<div class="hz-label">${escapeHtml(frame)}${stateName ? ' · ' + escapeHtml(stateName) : ''} · ${f.width}×${f.height}</div>`
    + `<script>window.__HZ__=${jsonForScript(payload)};</script>`
    + (nat
      ? `<script>window.CRUNDI_ICONS=${jsonForScript(icons || {})};</script><script>${nat.ds}</script><script>${nat.renderer}</script><script>${scriptText(runtimeFile('lint.js'))}</script><script>${NATIVE_HOST_JS}</script>`
      : `<script>${HARNESS_HOST_JS}</script>`)
    + '</body></html>';
}

/** An icon from the page's own set, as ic() draws it; a plain square for a name the set lacks. */
function harnessIcon(icons, name, cls) {
  const p = (icons && icons[name]) || EXTRA_ICONS[name] || '<rect x="4" y="4" width="16" height="16" rx="3"/>';
  return `<svg class="ic${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

// The harness's side of the bridge. It answers every call with a stub, feeds
// the data it was given, then asks the frame to lint itself.
const HARNESS_HOST_JS = `
(function () {
  var P = window.__HZ__, frame = document.getElementById('hz-frame');
  var asked = false;
  window.__wgAskLint = function () { if (asked) return false; asked = true; send({ t: 'lint', seq: 1 }); return true; };
  var R = window.__wgResult = { ready: false, done: false, faults: [], calls: [], lint: null, height: 0 };
  function send(m) { m.crundi = 1; frame.contentWindow.postMessage(m, '*'); }
  function ctx() { var r = frame.getBoundingClientRect(); var c = {}; for (var k in P.context) c[k] = P.context[k]; c.width = Math.round(r.width); c.height = Math.round(r.height); return c; }
  window.addEventListener('message', function (e) {
    if (e.source !== frame.contentWindow) return;
    var m = e.data; if (!m || m.crundi !== 1) return;
    if (m.t === 'ready') {
      R.ready = true;
      send({ t: 'init', data: P.data, store: P.store, context: ctx() });
      // Size first, then judge: a chip or an inline card linted at its
      // starting size would be reported as overflowing a frame it never has.
      setTimeout(function () { send({ t: 'measure' }); }, 250);
      setTimeout(function () { send({ t: 'measure' }); }, 450);
      // The lint itself is asked for from outside (window.__wgAskLint), by
      // the renderer, AFTER it has made the browser draw a frame. A headless
      // page does not repaint on its own, and until it does the widget's frame
      // still believes it is the size it started at: a 174px chip was being
      // judged in the 24px it began with. If nobody asks, do it anyway.
      R.readyAt = Date.now();
      setTimeout(function () { if (!asked) window.__wgAskLint(); }, 4000);
    } else if (m.t === 'fault') { R.faults.push({ message: m.message, where: m.where });
    } else if (m.t === 'height') {
      R.height = m.h;
      if (P.auto === 'inline') { var lg = frame.closest('.cc-log'), lh = lg ? lg.clientHeight : 0; frame.style.height = Math.max(40, Math.min(lh ? Math.max(120, Math.min(460, lh - 104)) : 460, m.h)) + 'px'; }
      // The same ceiling the page applies: the chip's face is at most 238 wide in its 260 button. A face
      // wider than that is cut off there, and the lint will say so. (A phone shows no face: its row is the
      // labelled value, and the frame runs out of sight at 200.)
      if (P.auto === 'chip') { R.chipWidth = m.w || 0; frame.style.width = Math.max(16, Math.min(P.context.platform === 'mobile' ? 200 : 238, m.w || 16)) + 'px'; }
      if (P.auto === 'dock') {
        // Same rule as the page (DOCK_MAX): content height, up to 44% of the chat's body less 52, never under 120.
        var pane = frame.closest('.wf-docked') || frame.closest('.hz-pbody');
        var max = Math.max(${DOCK_MAX.min}, Math.round((pane ? pane.clientHeight : 400) * ${DOCK_MAX.share}) - ${DOCK_MAX.less});
        frame.style.height = Math.max(36, Math.min(max, m.h)) + 'px';
      }
    } else if (m.t === 'meta') {
      // crundi.meta(text): the latest shows beside the title, until the frame reloads.
      var me = document.getElementById('hz-meta'); if (me) me.textContent = String(m.text || '').slice(0, 80);
    } else if (m.t === 'call') {
      R.calls.push({ op: m.op, args: m.args });
      send({ t: 'result', seq: m.seq, ok: true, value: { ok: true, harness: true } });
    } else if (m.t === 'lint') {
      R.lint = m.report;
      // One more frame so anything the lint pass did not wait for has painted.
      requestAnimationFrame(function () { setTimeout(function () { R.done = true; }, 80); });
    }
  });
  frame.srcdoc = P.doc;
  setTimeout(function () { if (!R.ready) { R.faults.push({ message: 'The widget never signalled ready. A script error before the page finished loading stops it; check the console lines below.' }); R.done = true; } }, 5000);
  setTimeout(function () { R.done = true; }, 8000);
})();
`;

// ─── The harness for a native widget (D10): drawn in the page by the web renderer, no frame ───

/** Script text safe inside <script>…</script> ("</script" cannot end it early). */
const scriptText = (js) => String(js || '').replace(/<\/(script)/gi, '<\\/$1');

let nativeCache = null;
/** The web renderer, the design system's script it draws with, and its CSS, as the pages load them. Re-read when they change. */
function nativeAssets() {
  const files = { ds: join(VENDOR_DIR, 'crundi-ds.js'), renderer: join(VENDOR_DIR, 'crundi-native-widgets.js'), css: join(__dirname, 'design-system', 'widget-native.css') };
  let stamp = '';
  for (const p of Object.values(files)) { try { stamp += statSync(p).mtimeMs + ':'; } catch { stamp += 'x:'; } }
  if (nativeCache && nativeCache.stamp === stamp) return nativeCache;
  const read = (p) => { try { return readFileSync(p, 'utf8').replace(/\r\n/g, '\n'); } catch { return ''; } };
  nativeCache = { stamp, ds: scriptText(read(files.ds)), renderer: scriptText(read(files.renderer)), css: read(files.css).replace(/<\/style/gi, '<\\/style') };
  return nativeCache;
}

// Where the root sits in the harness's frames: the card's body (dock, inline: the frame CSS pads it), a pane's body
// and the tab's stage (which scroll it), the chip's face (one line).
const HARNESS_NATIVE_CSS = `
  .hz-pbody > .wv-root, .hz-stagefill > .wv-root { flex: 1 1 auto; min-height: 0; overflow-x: hidden; overflow-y: auto; }
  .hz-pbody > .wv-root { padding: var(--s-3); }
  .hz-stagefill > .wv-root { padding: var(--s-4); }
  .wf-card--inline > .wf-body > .wv-root { max-height: 460px; overflow-x: hidden; overflow-y: auto; }
  .wf-chip__face > .wv-root { pointer-events: none; }
`;

// The native harness's side: mounts the view with the data it was given (calls answered by a stub, as the frame
// harness does), shows a fixture's checks, sizes the dock as the page does, then lints the root on request.
const NATIVE_HOST_JS = `
(function () {
  var P = window.__HZ__, slot = document.getElementById('hz-native');
  var asked = false;
  var R = window.__wgResult = { ready: false, done: false, faults: [], calls: [], lint: null, height: 0 };
  var host = slot ? slot.parentElement : document.body;
  if (slot) slot.remove();
  var data = {}, errors = {};
  for (var k in P.data) {
    if (!Object.prototype.hasOwnProperty.call(P.data, k)) continue;
    var d = P.data[k];
    if (d && typeof d === 'object' && !Array.isArray(d) && ('value' in d || 'error' in d)) { data[k] = d.value; if (d.error) errors[k] = d.error; }
    else data[k] = d;
  }
  var frame = P.context.frame === 'chipbar' ? 'chip' : P.context.frame;
  var m = null;
  try {
    if (!window.CrundiNative) throw new Error('the web renderer (crundi-native-widgets.js) did not load');
    m = window.CrundiNative.mount(host, {
      view: P.native.view, chipView: P.native.chipView, chip: frame === 'chip', when: [], density: P.native.density,
      data: data, errors: errors, store: P.store || {}, storeDefaults: P.native.storeDefaults, state: P.native.state,
      context: { frame: frame, platform: P.context.platform, touch: !!P.context.touch },
      call: function (op, args) { R.calls.push({ op: op, args: args }); return Promise.resolve({ ok: true, harness: true }); },
      upload: function () { return Promise.resolve({ ok: false, error: 'a check render keeps no files' }); },
      fileUrl: function () { return ''; },
      openLink: function () {}, toast: function () {}, download: function () { return Promise.resolve({ ok: true }); },
      speak: function () { return Promise.resolve(false); },
      onFault: function (e) { R.faults.push({ message: String((e && e.message) || e) }); }
    });
    (P.check || []).forEach(function (id) { try { m.check(id); } catch (e) { R.faults.push({ message: '$check "' + id + '": ' + e.message }); } });
  } catch (e) { R.faults.push({ message: 'The view could not be drawn: ' + e.message }); }
  var root = host.querySelector('.wv-root');
  // An inline card: as tall as its content, up to 460 and never taller than the transcript shows (inlineMax in
  // crundi-widgets.js), its own scroll past that.
  if (root && P.auto === 'inline') {
    var log = host.closest('.cc-log');
    var lh = log ? log.clientHeight : 0;
    root.style.maxHeight = (lh ? Math.max(120, Math.min(460, lh - 104)) : 460) + 'px'; root.style.overflowX = 'hidden'; root.style.overflowY = 'auto';
  }
  if (root && P.auto === 'dock') {
    var pane = host.closest('.hz-pbody');
    var max = Math.max(120, Math.round((pane ? pane.clientHeight : 400) * 0.44) - 36);
    root.style.maxHeight = max + 'px'; root.style.overflowX = 'hidden'; root.style.overflowY = 'auto';
  }
  R.ready = !!root; R.readyAt = Date.now();
  window.__wgAskLint = function () {
    if (asked) return false; asked = true;
    var r = host.querySelector('.wv-root');
    try {
      R.lint = window.__crundiLint ? window.__crundiLint({ context: { platform: P.context.platform, frame: frame }, errors: errors }, r || host) : null;
      if (R.lint && R.lint.metrics) R.lint.metrics.chipFace = frame === 'chip' && !!(P.native.chipView && P.native.chipView.length);
    } catch (e) { R.faults.push({ message: 'The checks failed: ' + e.message }); }
    R.height = r ? r.scrollHeight : 0;
    requestAnimationFrame(function () { setTimeout(function () { R.done = true; }, 80); });
    return true;
  };
  setTimeout(function () { if (!asked) window.__wgAskLint(); }, 4000);
  setTimeout(function () { R.done = true; }, 8000);
})();
`;
