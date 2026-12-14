#!/usr/bin/env node
/**
 * test-design-system.mjs — the design system's foundations, and the promise
 * that adding them changed nothing anyone can see.
 *
 * Until phase 7 of the redesign the old CSS variables keep their values on the
 * page's own token block and the new palette lives in a scope (class "ds") that
 * only restyled screens carry. This test holds that line: an old value that
 * moves, a body font that changes, a stylesheet rule that could reach a page
 * outside the scope, a font from somewhere else, a dev page that could show on
 * a production server. docs/build/redesign-1.md, section 10, numbers the checks.
 *
 * No browser, no server, no network. Every file is read with its line endings
 * normalised, so a Windows checkout passes.
 *
 * Run: node scripts/test-design-system.mjs
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The server's modules read their folders from the environment as they load. Give them a
// throwaway data folder and home (HOME and USERPROFILE: the same folder on every platform),
// so nothing here reads or writes a real install's.
const sandbox = mkdtempSync(join(tmpdir(), 'crundi-ds-test-'));
process.env.DATA_DIR = join(sandbox, 'data');
process.env.DOTENV_PATH = join(sandbox, '.env');
process.env.HOME = sandbox;
process.env.USERPROFILE = sandbox;
mkdirSync(process.env.DATA_DIR, { recursive: true });
process.on('exit', () => { try { rmSync(sandbox, { recursive: true, force: true }); } catch { /* the temp folder is the system's to clear */ } });

const { getWebappHtml } = await import('../src/webapp-html.js');
const { getChatPageHtml } = await import('../src/chat-page.js');
const { DS_CSS, DS_COMPONENT_CSS, DS_TOKEN_NAMES, DS_FONT_FILES, DS_FONT_DIR, DS_FONT_NAME, fontFaceCss } = await import('../src/design-system.js');
const { stylePageEnabled, getStylePageHtml, iconPathsFromPage, readTokens, scopeBlock } = await import('../src/style-page.js');
const { getLayoutPreviewHtml } = await import('../src/style-layout.js');
const { tokenList } = await import('../src/widget-doc.js');
const { guideTokenLines } = await import('../src/widget-api.js');
const { artPage } = await import('../src/whatsnew.js');
const { comparePng, compareFolders, encodePng, decodePng } = await import('./ui-compare.mjs');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => readFileSync(join(root, ...p), 'utf8').replace(/\r\n/g, '\n');
let failed = 0;
const ok = (c, l) => { console.log((c ? 'PASS  ' : 'FAIL  ') + l); if (!c) failed++; };
const noComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

// ─── What is frozen ─────────────────────────────────────────────────────

// T1. Every old variable, with the value it has today. Until phase 7 none of these moves.
const OLD = {
  '--bg-primary': '#0a0a0f', '--bg-secondary': '#12121a', '--bg-tertiary': '#1a1a28', '--bg-hover': '#22223a', '--bg-card': '#14141f',
  '--border': '#2a2a3d', '--border-subtle': '#1e1e30',
  '--text-primary': '#e8e8f0', '--text-secondary': '#8888a8', '--text-muted': '#5a5a78',
  '--accent': '#6366f1', '--accent-hover': '#818cf8', '--accent-deep': '#4f46e5', '--amber': '#fbbf24', '--accent-dim': 'rgba(99, 102, 241, 0.15)',
  '--green': '#10b981', '--green-dim': 'rgba(16, 185, 129, 0.15)', '--red': '#ef4444', '--red-dim': 'rgba(239, 68, 68, 0.15)',
  '--yellow': '#f59e0b', '--sky': '#38bdf8', '--yellow-dim': 'rgba(245, 158, 11, 0.15)',
  '--sidebar-width': '240px', '--topbar-height': '48px', '--radius': '10px', '--radius-sm': '6px',
  '--mono': '"Cascadia Code", "Fira Code", "JetBrains Mono", "Consolas", monospace',
  '--accent-grad': 'linear-gradient(135deg, #6366f1 0%, #818cf8 100%)',
  '--shadow-sm': '0 1px 2px rgba(0,0,0,0.45)', '--shadow-md': '0 6px 20px rgba(0,0,0,0.5)', '--shadow-lg': '0 24px 60px rgba(0,0,0,0.6)',
  '--surface-hi': 'inset 0 1px 0 rgba(255,255,255,0.045)', '--ring': '0 0 0 3px rgba(99,102,241,0.28)', '--glow': '0 0 24px rgba(99,102,241,0.35)',
};

// T2. The design system's names beside them (docs/build/redesign-1.md, section 2.1).
const NEW = {
  '--bg0': '#0e0f11', '--bg1': '#141518', '--bg2': '#1a1b1f', '--bg3': '#212226',
  '--line': 'rgba(230,232,238,.07)', '--line-2': 'rgba(230,232,238,.12)',
  '--t1': '#e7e8eb', '--t2': '#a2a4ac', '--t3': '#6b6e77',
  '--ok': '#5fb98a', '--warn': '#d6a24a', '--bad': '#d0736c',
  '--ok-dim': 'rgba(95,185,138,.14)', '--warn-dim': 'rgba(214,162,74,.14)', '--bad-dim': 'rgba(208,115,108,.14)',
  '--brand-1': '#818cf8', '--brand-2': '#4f46e5', '--brand-warm': '#fbbf24',
  '--cru-listen': '#38bdf8', '--cru-think': '#c084fc', '--cru-speak': '#10b981',
  '--r-ctl': '8px', '--r-card': '12px', '--r-panel': '12px', '--r-sheet': '16px',
  '--shadow-float': '0 12px 32px rgba(0,0,0,.45)', '--scrim': 'rgba(0,0,0,.55)',
  '--sans': '"Geist", ui-sans-serif, system-ui, sans-serif',
  '--ease': 'cubic-bezier(.2,.7,.2,1)', '--t-fast': '120ms', '--t-enter': '180ms',
  '--s-05': '2px', '--s-1': '4px', '--s-2': '8px', '--s-3': '12px', '--s-4': '16px', '--s-5': '20px', '--s-6': '24px', '--s-8': '32px',
  '--h-pill': '24px', '--h-sm': '28px', '--h-ctl': '32px', '--h-field': '40px', '--h-row': '48px',
};

// T3. What the scope makes of the old names (section 3.2).
const SCOPE = {
  '--accent': '#8b8ef5', '--mono': '"Geist Mono", ui-monospace, "Cascadia Code", monospace',
  '--bg-primary': 'var(--bg0)', '--bg-secondary': 'var(--bg1)', '--bg-tertiary': 'var(--bg2)', '--bg-card': 'var(--bg2)', '--bg-hover': 'var(--bg3)',
  '--border': 'var(--line-2)', '--border-subtle': 'var(--line)',
  '--text-primary': 'var(--t1)', '--text-secondary': 'var(--t2)', '--text-muted': 'var(--t3)',
  '--green': 'var(--ok)', '--yellow': 'var(--warn)', '--red': 'var(--bad)',
  '--green-dim': 'var(--ok-dim)', '--yellow-dim': 'var(--warn-dim)', '--red-dim': 'var(--bad-dim)',
  '--radius': 'var(--r-card)', '--radius-sm': 'var(--r-ctl)',
  '--shadow-sm': 'none', '--shadow-md': 'var(--shadow-float)', '--shadow-lg': 'var(--shadow-float)',
  '--ring': '0 0 0 2px var(--accent)', '--glow': 'none',
};

// T4. The font stack of every existing page's body.
const BODY_FONT = '-apple-system, "Segoe UI", system-ui, sans-serif';
const BODY_FONT_TIGHT = '-apple-system,"Segoe UI",system-ui,sans-serif';

// T11. The components and their classes (section 5.2), and which of them answer to hover, focus, press, disabled.
const CLASSES = [
  'ds-btn', 'ds-btn--primary', 'ds-btn--ghost', 'ds-btn--danger', 'ds-btn--sm',
  'ds-ib', 'ds-ib--row', 'ds-ib--count', 'ds-ib__n',
  'ds-split', 'ds-split__main', 'ds-split__more',
  'ds-pill', 'ds-pill--select', 'ds-pill__chev', 'ds-pill--mono',
  'ds-seg', 'ds-seg__item', 'ds-tabs', 'ds-tab',
  'ds-field', 'ds-field__input', 'ds-composer', 'ds-composer__text', 'ds-composer__bar',
  'ds-kbd',
  'ds-menu', 'ds-menu__title', 'ds-menu__desc', 'ds-menu__sep', 'ds-menu__note',
  'ds-mi', 'ds-mi--switch', 'ds-mi__tick', 'ds-mi__body', 'ds-mi__title', 'ds-mi__desc', 'ds-mi__value',
  'ds-scrim', 'ds-sheet', 'ds-sheet__grab', 'ds-sheet__title', 'ds-sheet__row', 'ds-sheet__row--danger', 'ds-sheet__value',
  'ds-switch', 'ds-switch__knob',
  'ds-card', 'ds-card--click', 'ds-card__title', 'ds-card__body', 'ds-card__meta', 'ds-card__stat',
  'ds-row', 'ds-row--click', 'ds-row--sm', 'ds-row__name', 'ds-row__sub', 'ds-row__value',
  'ds-dot', 'ds-dot--ok', 'ds-dot--warn', 'ds-dot--bad', 'ds-dot--idle', 'ds-dot--parked', 'ds-dot--rail',
  'ds-count', 'ds-spin',
  'ds-mono', 'ds-t-label', 'ds-t-desc', 'ds-t-meta', 'ds-t-small',
];
// class -> the states its row of the table names. h hover, f focus, a pressed, d disabled.
const STATES = {
  'ds-btn': 'hfad', 'ds-ib': 'hfad', 'ds-split__main': 'hfad', 'ds-split__more': 'hfad', 'ds-pill--select': 'hfad',
  'ds-seg__item': 'hfad', 'ds-tab': 'hfad', 'ds-kbd': 'hfad', 'ds-mi': 'hfa', 'ds-sheet__row': 'hfad',
  'ds-card--click': 'hfa', 'ds-row--click': 'hfa', 'ds-switch': 'fd', 'ds-field': 'fd', 'ds-composer': 'fd',
};

// ─── A small reader of CSS: rules, and the at-rules round them ──────────

/** @returns {{prelude:string, body:string, rules:object[]|null}[]} */
function parseCss(css) {
  const out = [];
  let i = 0;
  const text = noComments(css);
  while (i < text.length) {
    const open = text.indexOf('{', i);
    if (open < 0) break;
    const prelude = text.slice(i, open).trim();
    let depth = 1, j = open + 1;
    while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
    const body = text.slice(open + 1, j - 1);
    const nested = prelude.startsWith('@') && !/^@(font-face|keyframes)\b/.test(prelude);
    out.push({ prelude, body, rules: nested ? parseCss(body) : null });
    i = j;
  }
  return out;
}

/** Every style rule, with the at-rules it sits in. */
function flatRules(rules, inside = []) {
  const out = [];
  for (const r of rules) {
    if (r.rules) out.push(...flatRules(r.rules, [...inside, r.prelude]));
    else out.push({ ...r, inside });
  }
  return out;
}

/** A selector list split at its top-level commas. */
function splitSelectors(prelude) {
  const out = [];
  let depth = 0, cur = '';
  for (const ch of prelude) {
    if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** The compound selectors of one selector, with what is in brackets taken out. */
function compounds(selector) {
  let s = selector, prev;
  do { prev = s; s = s.replace(/\([^()]*\)/g, ''); } while (s !== prev);
  s = s.replace(/\[[^\]]*\]/g, '');
  return s.split(/\s*[>+~]\s*|\s+/).filter(Boolean);
}

// ─── The pages, built as the server builds them ─────────────────────────

const source = read('src', 'webapp-html.js');
const main = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
const rootBlock = /:root\s*\{[^}]*\}/.exec(source)[0];
const rootRendered = /:root\s*\{[^}]*\}/.exec(main)[0];
const tag = () => 't';
const chatWith = getChatPageHtml({ version: '1.0.0', rootCss: rootRendered, dsCss: DS_CSS, tag });
const chatWithout = getChatPageHtml({ version: '1.0.0', rootCss: rootRendered, tag });
const icons = iconPathsFromPage(main);
const stylePage = getStylePageHtml({ rootCss: rootRendered, dsCss: DS_CSS, icons, tag, version: '1.0.0' });
const layoutPage = getLayoutPreviewHtml({ rootCss: rootRendered, dsCss: DS_CSS, icons, version: '1.0.0' });
const webappJs = read('src', 'webapp.js');

// ─── T1, T2: the page's token block ─────────────────────────────────────
{
  const got = readTokens(noComments(rootBlock));
  const moved = Object.keys(OLD).filter((k) => got[k] !== OLD[k]);
  ok(Object.keys(OLD).length === 34 && moved.length === 0, 'T1  every old variable (34) keeps today\'s value on the page\'s token block' + (moved.length ? ': ' + moved.map((k) => `${k} is "${got[k]}"`).join(', ') : ''));

  const wrong = Object.keys(NEW).filter((k) => got[k] !== NEW[k]);
  ok(wrong.length === 0, 'T2  every new name is in the same block with its value' + (wrong.length ? ': ' + wrong.join(', ') : ''));
  ok(JSON.stringify([...DS_TOKEN_NAMES]) === JSON.stringify(Object.keys(NEW)), 'T2  DS_TOKEN_NAMES is exactly those names, in order');
  const extra = Object.keys(got).filter((k) => !(k in OLD) && !(k in NEW));
  ok(extra.length === 0, 'T2  the block holds nothing else' + (extra.length ? ': ' + extra.join(', ') : ''));
  ok((rootBlock.match(/\{/g) || []).length === 1 && (rootBlock.match(/\}/g) || []).length === 1 && !rootBlock.includes('${') && !rootBlock.includes('`'),
    'T2  the block has no brace, interpolation or backtick inside it (the pages that lift it stop at the first closing brace)');
  ok(got['--accent'] === '#6366f1' && got['--mono'] === OLD['--mono'], 'T2  --accent and --mono are still the old ones there');
  ok(rootRendered.replace(/\s+/g, ' ') === rootBlock.replace(/\s+/g, ' '), 'T2  the rendered page starts with the same block');
}

// ─── T3: the scope ──────────────────────────────────────────────────────
{
  const got = readTokens(scopeBlock(DS_COMPONENT_CSS));
  const wrong = Object.keys(SCOPE).filter((k) => got[k] !== SCOPE[k]);
  ok(wrong.length === 0, 'T3  the scope holds the new --accent, the new --mono and every alias' + (wrong.length ? ': ' + wrong.map((k) => `${k} is "${got[k]}"`).join(', ') : ''));
  const unlisted = Object.keys(got).filter((k) => !(k in SCOPE));
  ok(unlisted.length === 0, 'T3  and sets no other variable' + (unlisted.length ? ': ' + unlisted.join(', ') : ''));
  const stray = Object.keys(SCOPE).filter((k) => k !== '--accent' && k !== '--mono' && !(k in OLD));
  ok(stray.length === 0, 'T3  every name it sets is an old name');
}

// ─── T4: body fonts ─────────────────────────────────────────────────────
{
  const body = /\n\s*body\s*\{([^}]*)\}/.exec(main);
  ok(!!body && new RegExp('font-family:\\s*' + BODY_FONT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ';').test(body[1]), 'T4  the main page\'s body keeps its font stack');
  ok(/html,body\{[^}]*font-family:-apple-system,"Segoe UI",system-ui,sans-serif[;}]/.test(chatWith) && chatWith.includes('font-family:' + BODY_FONT_TIGHT), 'T4  the compact chat page keeps its font stack');
  ok(artPage('<p>x</p>', { title: 't', nonce: 'n' }).includes('font-family:' + BODY_FONT_TIGHT + '}'), 'T4  the What\'s new page keeps its font stack');
}

// ─── T5: nothing outside the design system names Geist ──────────────────
{
  ok(main.includes(DS_CSS), 'T5  the main page carries the design system\'s stylesheet');
  const newLines = (text) => text.split('\n').filter((l) => !Object.keys(NEW).some((k) => l.includes(k + ':'))).join('\n');
  ok(!newLines(main.replace(DS_CSS, '')).includes('Geist'), 'T5  with that and the new token lines taken out, the main page does not name Geist');
  ok(!newLines(chatWith.replace(DS_CSS, '')).includes('Geist') && !newLines(chatWithout).includes('Geist'), 'T5  nor does the compact chat page');
  ok(!/font-family:[^;}]*Geist/.test(noComments(DS_COMPONENT_CSS).replace(/\.ds\s*\{[^}]*\}/, '')), 'T5  the components name the fonts only through --sans and --mono');
}

// ─── T6: the stylesheet is inert outside the scope ──────────────────────
{
  const rules = parseCss(DS_COMPONENT_CSS);
  const atRules = [];
  const collect = (list) => { for (const r of list) { if (r.prelude.startsWith('@')) atRules.push(r.prelude); if (r.rules) collect(r.rules); } };
  collect(rules);
  const badAt = atRules.filter((a) => !/^@(media|keyframes|supports|container)\b/.test(a));
  ok(badAt.length === 0, 'T6  only @media, @keyframes, @supports and @container at-rules' + (badAt.length ? ': ' + badAt.join(' | ') : ''));
  const frames = atRules.filter((a) => a.startsWith('@keyframes'));
  ok(frames.length > 0 && frames.every((a) => /^@keyframes ds-[a-z-]+$/.test(a)), 'T6  keyframes are named ds-…');

  const bad = [];
  for (const r of flatRules(rules)) {
    if (r.prelude.startsWith('@')) continue;       // keyframes: their "selectors" are steps
    for (const sel of splitSelectors(r.prelude)) {
      if (!/^\.ds(?![A-Za-z0-9_])/.test(sel) && !/^\.ds-/.test(sel)) bad.push(sel + ' (does not start with .ds or .ds-)');
      else if (compounds(sel).some((c) => !c.startsWith('.') && !c.startsWith(':'))) bad.push(sel + ' (a bare element)');
      else if (/(^|[\s>+~,(])(\*|html|body)(?![A-Za-z0-9_-])/.test(sel)) bad.push(sel + ' (a page-level selector)');
    }
  }
  ok(bad.length === 0, 'T6  every selector starts with .ds or .ds-, and none names an element, the page or everything' + (bad.length ? ': ' + bad.slice(0, 6).join(' | ') : ''));
  ok(!DS_COMPONENT_CSS.includes(':root') && !DS_COMPONENT_CSS.includes('!important'), 'T6  no page token block and no important flag in it');
  ok(!/@font-face/.test(DS_COMPONENT_CSS) && (fontFaceCss().match(/@font-face/g) || []).length === 2, 'T6  the two font faces come from design-system.js, not from the stylesheet file');
}

// ─── T7: what lifts the token block still gets what it expects ──────────
{
  ok(chatWith.includes('--accent: #6366f1') && chatWith.includes('--bg0: #0e0f11') && chatWith.includes('.ds-btn {'), 'T7  the compact chat page carries the old --accent, the new names and the stylesheet');
  ok(chatWithout.includes('--accent: #6366f1') && !chatWithout.includes('undefined') && !chatWithout.includes('.ds-btn'), 'T7  and still works without the stylesheet');
  ok(chatWith.replace(DS_CSS, '') === chatWithout, 'T7  with it or without it the page\'s own CSS is the same, byte for byte: the stylesheet is the only difference');
  ok(/<style>\n:root \{[^}]*\}\n@font-face/.test(chatWith), 'T7  the stylesheet sits right after the token block, before the page\'s own rules');
  ok((chatWith.match(/<script /g) || []).length === (chatWithout.match(/<script /g) || []).length && !chatWith.includes('crundi-ds.js'), 'T7  the compact chat page loads no new script');

  const tokens = await tokenList();
  const byName = Object.fromEntries(tokens.map((t) => [t.name, t.value]));
  ok(byName['--accent'] === '#6366f1' && byName['--mono'] === OLD['--mono'], 'T7  the widget frame\'s tokens have the old --accent and --mono');
  ok(byName['--bg0'] === '#0e0f11', 'T7  and the new names too, so a frame can use them');
  const guide = guideTokenLines(tokens);
  const leaked = DS_TOKEN_NAMES.filter((n) => new RegExp('(^|\\n)' + n + ':').test(guide));
  ok(leaked.length === 0 && guide.includes('--accent: #6366f1') && !/--(sidebar|topbar)/.test(guide), 'T7  the widget guide lists none of the new names until phase 6' + (leaked.length ? ': ' + leaked.join(', ') : ''));
  ok(guide.split('\n').length === Object.keys(OLD).length - 2, 'T7  and lists every old name but the two layout sizes, as before');
  ok(/accent: '#6366f1'/.test(read('src', 'whatsnew.js')), 'T7  What\'s new keeps its own palette with the old accent');
  ok(/const root = \/:root\\s\*\\\{\[\^\}\]\*\\\}\/\.exec\(htmlCache\);/.test(webappJs), 'T7  the server lifts the first token block as before');
}

// ─── T8: the fonts, and no CDN ──────────────────────────────────────────
{
  const pages = { 'the main page': main, 'the compact chat page': chatWith, 'the style page': stylePage, 'the layout preview': layoutPage, 'the stylesheet': DS_CSS };
  for (const [name, text] of Object.entries(pages)) {
    const faces = text.match(/@font-face\s*\{[^}]*\}/g) || [];
    const urls = faces.flatMap((f) => [...f.matchAll(/url\(\s*["']?([^"')]+)/g)].map((m) => m[1]));
    ok(!/fonts\.googleapis\.com|fonts\.gstatic\.com/.test(text) && faces.length === 2 && urls.length === 2 && urls.every((u) => u.startsWith('/vendor/fonts/')),
      'T8  ' + name + ' declares the two fonts from /vendor/fonts/ and names no font CDN');
  }
  ok([...DS_CSS.matchAll(/url\(\s*["']?([^"')]+)/g)].every((m) => m[1].startsWith('/vendor/fonts/')), 'T8  every url() in the stylesheet is one of Crundi\'s own fonts');
  for (const f of DS_FONT_FILES) {
    const file = join(DS_FONT_DIR, f.file);
    const buf = existsSync(file) ? readFileSync(file) : Buffer.alloc(0);
    ok(buf.length > 20000 && buf.subarray(0, 4).toString('latin1') === 'wOF2', `T8  ${f.file} is bundled: a WOFF2 file of ${buf.length} bytes`);
    ok(DS_CSS.includes('/vendor/fonts/' + f.file + '?v=') && DS_CSS.includes('font-family: "' + f.family + '"'), `T8  ${f.family} points at it, with a version in the address`);
  }
  const licence = join(DS_FONT_DIR, 'Geist-OFL.txt');
  ok(existsSync(licence) && readFileSync(licence, 'utf8').includes('SIL OPEN FONT LICENSE'), 'T8  the licence is beside the fonts');
  ok(DS_FONT_NAME.test('Geist-Variable.woff2') && DS_FONT_NAME.test('GeistMono-Variable.woff2'), 'T8  the font route\'s pattern accepts the two files');
  ok(['../crundi-mini.js', '..%2fx.woff2', 'a/b.woff2', 'Geist-OFL.txt', 'README.md', '.woff2x', 'x.woff2/'].every((n) => !DS_FONT_NAME.test(n)), 'T8  and refuses a path, the licence and the readme');
  ok(/DS_FONT_NAME\.test\(fontMatch\[1\]\) \? join\(DS_FONT_DIR, fontMatch\[1\]\) : ''/.test(webappJs) && webappJs.indexOf('/vendor\\/fonts\\/') < webappJs.indexOf('const vendorMatch = '), 'T8  the route serves only what the pattern accepts, from the fonts folder, ahead of the flat vendor route');
  ok(/'Content-Type': 'font\/woff2'/.test(webappJs) && /max-age=31536000, immutable/.test(webappJs), 'T8  as font/woff2, cached for good when the address carries its version');

  // A request for a folder under /vendor/ must not stop the server (it once did: EISDIR on a stream nobody listened to).
  const { plainFile, sendFile } = await import('../src/vendor-file.js');
  const vendorDir = join(root, 'app', 'vendor');
  ok(plainFile(join(vendorDir, 'fonts')) === null && plainFile(join(vendorDir, 'whatsnew')) === null && plainFile(vendorDir) === null && plainFile(join(vendorDir, 'no-such-file.js')) === null,
    'T8  a folder under app/vendor (fonts, whatsnew) is not a file to send, nor is a missing one');
  ok(!!plainFile(join(vendorDir, 'xterm.js')) && plainFile(join(DS_FONT_DIR, 'Geist-Variable.woff2')).size > 20000, 'T8  a plain vendor file still is');
  const flat = webappJs.slice(webappJs.indexOf('const vendorMatch = '), webappJs.indexOf('// ─── PWA: manifest + service worker ───'));
  const fonts = webappJs.slice(webappJs.indexOf('const fontMatch = '), webappJs.indexOf('const vendorMatch = '));
  ok(/const st = plainFile\(filePath\);\s*if \(!st\) \{ res\.writeHead\(404\);/.test(flat) && /sendFile\(filePath, res\);/.test(flat) && !/createReadStream|existsSync/.test(flat),
    'T8  the flat vendor route answers 404 unless the path is a plain file, and sends it through sendFile');
  ok(/const st = file \? plainFile\(file\) : null;/.test(fonts) && /sendFile\(file, res\);/.test(fonts) && !/createReadStream/.test(fonts), 'T8  the font route does the same');
  {
    // The read of a folder fails. With sendFile the response is ended and nothing is thrown past it.
    let escaped = null;
    const onUncaught = (err) => { escaped = err; };
    process.on('uncaughtException', onUncaught);
    const res = new (await import('node:stream')).Writable({ write(chunk, enc, done) { done(); } });
    res.on('error', () => { /* a destroyed response */ });
    // Wait for the cause, the response closing, not for a length of time: on a loaded machine the failed
    // read can come back late. The cap only keeps a broken sendFile from hanging the run; it then fails below.
    await new Promise((done) => {
      const cap = setTimeout(done, 5000);
      res.once('close', () => { clearTimeout(cap); done(); });
      sendFile(join(vendorDir, 'fonts'), res);
    });
    process.off('uncaughtException', onUncaught);
    ok(escaped === null && res.destroyed === true, 'T8  a read that fails (a folder) ends that response and does not escape as an uncaught exception' + (escaped ? ': ' + escaped.code : ''));
  }
}

// ─── T9: the fonts ship with every package that carries the server ──────
{
  ok(/^COPY app\/vendor \.\/app\/vendor$/m.test(read('docker', 'Dockerfile')), 'T9  the Docker image copies app/vendor whole');
  ok((read('.github', 'workflows', 'release-extra.yml').match(/cp -r app\/vendor /g) || []).length === 2, 'T9  both release archives copy app/vendor whole');
  ok(read('scripts', 'install.sh').includes('cp -r "$SRC/app/vendor" "$PREFIX/app/"'), 'T9  the installer copies app/vendor whole');
  const pkg = JSON.parse(read('package.json'));
  ok(pkg.build.files.includes('app/**/*') && pkg.build.asarUnpack.includes('app/vendor/**/*'), 'T9  the desktop build packs app and unpacks app/vendor');
  const attrs = read('.gitattributes');
  ok(/^\*\.woff2\s+binary$/m.test(attrs) && /^\*\.ttf\s+binary$/m.test(attrs), 'T9  git treats the fonts as bytes');
}

// ─── T10: the dev pages are dev only ────────────────────────────────────
{
  ok(stylePageEnabled({}) === false && stylePageEnabled({ CRUNDI_DEV: '0' }) === false && stylePageEnabled({ CRUNDI_DEV: 'true' }) === false, 'T10 the dev pages are off without CRUNDI_DEV=1');
  ok(stylePageEnabled({ CRUNDI_DEV: '1' }) === true, 'T10 and on with it');
  const lines = webappJs.split('\n').filter((l) => l.includes('/dev/style'));
  const routes = lines.filter((l) => /path === '\/dev\/style/.test(l));
  ok(routes.length === 2 && routes.some((l) => l.includes("path === '/dev/style' &&")) && routes.some((l) => l.includes("path === '/dev/style/layout' &&")), 'T10 the server has the two routes, /dev/style and /dev/style/layout');
  ok(routes.every((l) => /^\s*if \(stylePageEnabled\(\) && path === /.test(l)), 'T10 each is taken only when stylePageEnabled() says so');
  ok(lines.filter((l) => !routes.includes(l) && !/^\s*\/\//.test(l)).every((l) => /^\s*if \(stylePageEnabled\(\)\) console\.log\(/.test(l)), 'T10 the only other mention is the dev start\'s log line, behind the same check');
  ok(/isDev\) \{[\s\S]{0,400}process\.env\.CRUNDI_DEV = '1'/.test(read('src', 'index.js')), 'T10 only a dev start sets CRUNDI_DEV');

  const where = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules') continue;
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.size < 8 * 1024 * 1024 && readFileSync(p).includes('/dev/style')) where.push(p);
    }
  };
  walk(join(root, 'app'));
  for (const f of [['src', 'webapp-html.js'], ['src', 'chat-page.js']]) if (read(...f).includes('/dev/style')) where.push(f.join('/'));
  ok(where.length === 0, 'T10 nothing in the app\'s pages or the client names the dev pages: no menu entry, no link' + (where.length ? ': ' + where.join(', ') : ''));
  ok(!main.includes('/dev/style') && !chatWith.includes('/dev/style'), 'T10 nor do the rendered main page and compact chat page');
  ok(!/<script/i.test(layoutPage), 'T10 the layout preview has no script at all');
  // The Factory panel follows the approved spec (mockups/factory-redesign.html, #bench): idle, and running with #factory.
  ok(/<i id="factory" class="dsp-state"/.test(layoutPage) && /class="dsp-panel dsp-panel--factory"/.test(layoutPage) && /class="dsp-panel dsp-panel--frun"/.test(layoutPage), 'T10 the layout preview has the Factory panel idle and running (the #factory state)');
  ok(['M4 18h16M5 15', 'M12 4v5M12 9c0 4-6 3-6 8', 'M9 3h6M10 3v6l-5 9', 'M9 4v5H4M15 4v5h5'].every((d) => layoutPage.includes(d)), 'T10 the four Factory icons the set lacks (crown, branch, flask, minimize) are drawn in the page');
  ok(!/href="\/dev\//.test(layoutPage) && !/href="\/(?!assets\/)[^"#]/.test(stylePage), 'T10 and neither dev page links anywhere in the app');
  ok(/\(api\|ws\|dl\|vendor\|dev\)/.test(webappJs), 'T10 the service worker passes /dev/ through, so a dev page never becomes the offline copy of the app');
}

// ─── T11: every component, every state, and the style page shows them ───
{
  const css = noComments(DS_COMPONENT_CSS);
  const missing = CLASSES.filter((c) => !new RegExp('\\.' + c + '(?![A-Za-z0-9_-])').test(css));
  ok(missing.length === 0, `T11 the stylesheet defines every class of the components table (${CLASSES.length})` + (missing.length ? ': ' + missing.join(', ') : ''));
  const unknown = [...new Set([...css.matchAll(/\.(ds-[a-z0-9_-]+)/g)].map((m) => m[1]))].filter((c) => !CLASSES.includes(c) && c !== 'ds-still');
  ok(unknown.length === 0, 'T11 and no ds- class the table does not have' + (unknown.length ? ': ' + unknown.join(', ') : ''));

  const has = (re) => re.test(css);
  const e = (c) => c.replace(/[-]/g, '\\-');
  const lacking = [];
  for (const [c, states] of Object.entries(STATES)) {
    const sel = '\\.' + e(c) + '(?:\\:is\\(button\\))?';
    if (states.includes('h') && !(has(new RegExp(sel + ':hover')) && has(new RegExp('\\.' + e(c) + '\\.is-hover')))) lacking.push(c + ' hover');
    // A box round a text (field, composer) is ringed when its text has focus, not when a tool inside it has.
    if (states.includes('f') && !((has(new RegExp('\\.' + e(c) + ':focus-visible')) || has(new RegExp('\\.' + e(c) + ':has\\(\\.' + e(c) + '__(input|text):focus-visible\\)'))) && has(new RegExp('\\.' + e(c) + '\\.is-focus')))) lacking.push(c + ' focus');
    if (states.includes('a') && !(has(new RegExp(sel + ':active')) && has(new RegExp('\\.' + e(c) + '\\.is-active')))) lacking.push(c + ' pressed');
    if (states.includes('d') && !(has(new RegExp('\\.' + e(c) + '(?::disabled|:has\\([^)]*:disabled\\))')) && has(new RegExp('\\.' + e(c.replace(/__(main|more)$/, '')) + '\\.is-disabled')))) lacking.push(c + ' disabled');
  }
  ok(lacking.length === 0, 'T11 each interactive component has its real state and its forced twin (is-hover, is-focus, is-active, is-disabled)' + (lacking.length ? ': ' + lacking.join(', ') : ''));
  const rules = parseCss(DS_COMPONENT_CSS);
  const hoverOutside = flatRules(rules).filter((r) => !r.prelude.startsWith('@') && /:hover/.test(r.prelude) && !r.inside.some((a) => /hover:\s*hover/.test(a)));
  ok(hoverOutside.length === 0, 'T11 real hover styles sit only where there is a hover' + (hoverOutside.length ? ': ' + hoverOutside.map((r) => r.prelude).join(' | ') : ''));
  ok(!/:focus-within/.test(css), 'T11 no box takes a ring from a control inside it: nothing uses :focus-within');
  const focus = flatRules(rules).filter((r) => /:focus-visible/.test(r.prelude));
  ok(focus.length > 10 && focus.every((r) => /outline:\s*2px solid var\(--accent\)/.test(r.body) || /\.ds-mi\[aria-disabled/.test(r.prelude)), 'T11 focus is the 2 px --accent outline everywhere, never a shadow ring');
  ok(!/box-shadow:[^;]*var\(--accent\)/.test(css.replace(/\.ds\s*\{[^}]*\}/, '')), 'T11 no component draws a ring with a shadow');

  // Layers, sizes and spacing the review asked to hold.
  const decl = (sel, prop) => { const r = flatRules(rules).find((x) => x.inside.length === 0 && splitSelectors(x.prelude).includes(sel) && new RegExp('(^|[;\\s])' + prop + '\\s*:').test(x.body)); const m = r && new RegExp('(?:^|[;\\s])' + prop + '\\s*:\\s*([^;]+)').exec(r.body); return m ? m[1].trim() : ''; };
  const z = (sel) => Number(decl(sel, 'z-index'));
  ok(z('.ds-scrim') > 0 && z('.ds-scrim') < z('.ds-sheet') && z('.ds-sheet') < z('.ds-menu'), `T11 layers stack scrim, sheet, menu (${z('.ds-scrim')}, ${z('.ds-sheet')}, ${z('.ds-menu')}): a menu opened from a sheet is over it`);
  ok(decl('.ds-menu', 'max-height') === 'calc(100vh - 16px)' && decl('.ds-menu', 'overflow-y') === 'auto', 'T11 a menu taller than the window scrolls inside itself');
  const spacing = [...css.replace(/\.ds\s*\{[^}]*\}/, '').matchAll(/(?<![\w-])(?:padding|margin|gap)(?:-(?:top|right|bottom|left))?:([^;{}]*);/g)].map((m) => m[1]);
  const typed = spacing.filter((v) => /(?<![\w.#-])(?:2|4|8|12|16|20|24|32)px\b/.test(v));
  ok(spacing.filter((v) => /var\(--s-/.test(v)).length >= 30 && typed.length === 0, 'T11 spacing on the scale reads the --s- tokens, never a typed number' + (typed.length ? ': ' + typed.slice(0, 4).join(' | ') : ''));
  ok(/^0 1 auto$/.test(decl('.ds-row__name', 'flex')) && /^1 1 0$/.test(decl('.ds-row__sub', 'flex')), 'T11 in a row the sub line takes only what is left, so it gives way before the name');
  ok(decl('.ds-seg', '--ds-reach') === '0px' && decl('.ds-tabs', '--ds-reach') === '0px' && /\.ds-composer__bar \{ --ds-reach: 3px; --ds-area-top: 0px; --ds-area-shift: 0px; \}/.test(css) && decl('.ds-composer__bar', 'gap') === '6px',
    'T11 touch areas do not lie on a neighbour: segmented items and tabs grow up and down only; the composer\'s tools reach half its gap and grow downwards only, off its text');
  ok(/top: var\(--ds-area-top, 50%\); transform: translate\(-50%, var\(--ds-area-shift, -50%\)\)/.test(css) && /\.ds-sheet__row > \.ds-switch::before, \.ds-mi > \.ds-switch::before \{ content: none; \}/.test(css),
    'T11 a row of controls can keep its areas off what is above it, and a drawn switch has no area of its own');
  ok(decl('.ds-menu', 'overscroll-behavior') === 'contain' && decl('.ds-sheet', 'overscroll-behavior') === 'contain' && decl('.ds-scrim', 'touch-action') === 'none',
    'T11 a menu and a sheet hold the scroll at their end, and the scrim takes no drag: the page behind does not move');
  ok(/\.ds-mi\[aria-checked="true"\]:not\(\.ds-mi--switch\), \.ds-mi\.is-on:not\(\.ds-mi--switch\) \{ background: var\(--bg3\); \}/.test(css) && !/(^|[\n}])\s*\.ds-mi--switch[^{]*\{[^}]*background/.test(css),
    'T11 a menu item that is a switch is left out of the selected look, so it keeps its hover, focus and press fill when on');
  ok(/\.ds-card__title \{ display: block;/.test(css) && /\.ds-mi__value \{ display: inline-flex;/.test(css), 'T11 a card\'s title and a menu item\'s value need no page helper');
  ok(/inset 0 0 0 1px var\(--line-2\)/.test(decl('.ds-switch', 'box-shadow')) && decl('.ds-switch', 'background') === 'var(--bg3)' && decl('.ds-switch__knob', 'background') === 'var(--t3)'
    && /\.ds-switch\[aria-checked="true"\], \.ds-switch\.is-on \{ background: var\(--t1\); box-shadow: none; \}/.test(css) && /> \.ds-switch > \.ds-switch__knob \{ transform: translateX\(14px\); background: var\(--bg0\); \}/.test(css),
    'T11 the off switch is an edged --bg3 track with a --t3 knob, the on switch a --t1 track with a --bg0 knob, real or drawn');

  // What the full review asked to hold (F63, F67, F68, F73, F74).
  const withHas = flatRules(rules).filter((r) => /:has\(/.test(r.prelude));
  const mixed = withHas.filter((r) => splitSelectors(r.prelude).some((s) => !/:has\(/.test(s)));
  ok(withHas.length >= 8 && mixed.length === 0, 'T11 a :has() selector never shares a rule with one that has none: an engine without :has() drops only that rule, never the class twin' + (mixed.length ? ': ' + mixed.map((r) => r.prelude).join(' | ') : ''));
  ok(['.ds-field.is-focus', '.ds-field.is-disabled', '.ds-field.is-invalid', '.ds-composer.is-focus', '.ds-composer.is-disabled'].every((s) => flatRules(rules).some((r) => r.inside.length === 0 && r.prelude === s))
    && decl('.ds-field.is-disabled', 'opacity') === '.4' && decl('.ds-field:has(.ds-field__input:disabled)', 'opacity') === '.4' && decl('.ds-composer.is-disabled', 'opacity') === '.4' && decl('.ds-composer:has(.ds-composer__text:disabled)', 'opacity') === '.4',
    'T11 the field and the composer keep focus, disabled and invalid as class rules of their own, at 40% when disabled');
  // Box and tool can each be disabled by the attribute or by the class: all four pairings, for both boxes.
  const once = ['.ds-field:has(.ds-field__input:disabled)', '.ds-field.is-disabled', '.ds-composer:has(.ds-composer__text:disabled)', '.ds-composer.is-disabled']
    .flatMap((box) => [box + ' :disabled', box + ' .is-disabled']).filter((sel) => decl(sel, 'opacity') !== '1');
  ok(once.length === 0, 'T11 a disabled field or composer is faded once: a control inside it, disabled by the attribute or by the class, is not faded again' + (once.length ? ': ' + once.join(' | ') : ''));
  const coarse = rules.find((r) => /^@media\s*\(pointer:\s*coarse\)$/.test(r.prelude));
  const inCoarse = (sel, prop) => { const r = coarse && coarse.rules.find((x) => splitSelectors(x.prelude).includes(sel) && new RegExp('(^|[;\\s])' + prop + '\\s*:').test(x.body)); const m = r && new RegExp('(?:^|[;\\s])' + prop + '\\s*:\\s*([^;]+)').exec(r.body); return m ? m[1].trim() : ''; };
  ok(inCoarse('.ds-mi', 'min-height') === '44px' && inCoarse('.ds-mi:not(:has(.ds-mi__desc))', 'align-items') === 'center', 'T11 on touch a menu item is at least 44 high, a one-line title centred in it');
  ok(decl('.ds-menu', 'border-radius') === '12px' && decl('.ds-menu', 'padding') === '6px' && decl('.ds-mi', 'border-radius') === '6px'
    && decl('.ds-sheet', 'border-radius') === 'var(--r-sheet) var(--r-sheet) 0 0' && /^var\(--s-2\) var\(--s-2\)/.test(decl('.ds-sheet', 'padding')) && decl('.ds-sheet__row', 'border-radius') === 'var(--r-ctl)',
    'T11 nested radii: a menu item is 6 in a menu of 12 with 6 padding, a sheet row is 8 in a sheet of 16 with 8');
  ok(decl('.ds-ib--row > .ic', 'width') === '13px' && decl('.ds-ib--row > .ic', 'height') === '13px' && /var\(--ds-reach, 10px\)/.test(inCoarse('.ds-ib--row::before', 'width')),
    'T11 the row icon button draws a 13 icon and reaches 10 on touch, so it is 44 wide');

  const reduced = rules.find((r) => /^@media\s*\(prefers-reduced-motion:\s*reduce\)$/.test(r.prelude));
  const still = flatRules(rules).filter((r) => r.inside.length === 0 && r.prelude.startsWith('.ds-still '));
  const stillSet = new Set(still.flatMap((r) => splitSelectors(r.prelude)));
  const twinless = reduced ? reduced.rules.flatMap((r) => splitSelectors(r.prelude)).filter((s) => !stillSet.has('.ds-still ' + s)) : ['(no reduced-motion block)'];
  ok(!!reduced && reduced.rules.length >= 4 && twinless.length === 0, 'T11 the reduced-motion block exists and every selector in it has a .ds-still twin' + (twinless.length ? ': ' + twinless.join(' | ') : ''));
  ok(reduced && /\.ds-dot\.is-live/.test(reduced.body) && /\.ds-spin/.test(reduced.body) && /\.ds-menu\.is-open/.test(reduced.body) && /\.ds-sheet\.is-open/.test(reduced.body) && /transform:\s*none/.test(reduced.body),
    'T11 it stops the live dot and the spinner and removes the press scale and the menu\'s and the sheet\'s rise');

  const body = stylePage.slice(stylePage.indexOf('<body'));
  const tokensMissing = [...Object.keys(NEW), '--accent', '--mono'].filter((n) => !new RegExp(n.replace(/[-]/g, '\\-') + '(?![A-Za-z0-9-])').test(body));
  ok(tokensMissing.length === 0, 'T11 the style page shows every token by name' + (tokensMissing.length ? ': ' + tokensMissing.join(', ') : ''));
  const used = CLASSES.filter((c) => !new RegExp('class="[^"]*(?<![A-Za-z0-9_-])' + c + '(?![A-Za-z0-9_-])[^"]*"').test(body));
  ok(used.length === 0, 'T11 uses every component class' + (used.length ? ': ' + used.join(', ') : ''));
  ok(['is-hover', 'is-focus', 'is-active', 'is-disabled', 'is-open', 'is-on', 'is-unavailable', 'is-live', 'ds-still'].every((s) => new RegExp('class="[^"]*\\b' + s + '\\b').test(body))
    && ['disabled', 'aria-busy="true"', 'aria-pressed="true"', 'aria-expanded="true"', 'aria-checked="true"', 'aria-selected="true"', 'aria-disabled="true"', 'aria-invalid="true"'].every((a) => body.includes(a)),
    'T11 and draws every forced state and every real one');
  ok(Object.keys(OLD).every((n) => body.includes('>' + n + '<')), 'T11 its last table lists every old name');
  ok(Object.keys(icons).length >= 60 && Object.keys(icons).every((n) => body.includes('<span>' + n + '</span>')), `T11 it draws the whole icon set (${Object.keys(icons).length})`);
  const scripts = [...stylePage.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  ok(scripts.length === 1 && /src="\/vendor\/crundi-ds\.js\?v=/.test(scripts[0][1]) && scripts[0][2].trim() === '', 'T11 its one script is /vendor/crundi-ds.js, with nothing written inline');
  ok(!/\son[a-z]+="/.test(body), 'T11 and no inline handler');
  ok(/<body class="ds dsp"/.test(stylePage) && /<body class="ds dsp-lay"/.test(layoutPage), 'T11 both dev pages carry the scope on their body');
  const vendor = read('app', 'vendor', 'crundi-ds.js');
  ok(/window\.CrundiDS = \{/.test(vendor) && ['openMenu', 'closeMenu', 'openSheet', 'closeSheet', 'roving'].every((f) => new RegExp(f + ':').test(vendor)) && !/innerHTML|fetch\(|XMLHttpRequest|WebSocket/.test(vendor),
    'T11 the shared script offers its five calls and writes no HTML and reaches no network');
  ok(read('scripts', 'check-syntax.mjs').includes("'crundi-ds.js'"), 'T11 and is in the syntax check');
  ok(decl('.ds-btn:not([aria-busy="true"]):not(.is-busy) > .ds-spin', 'display') === 'none', 'T11 a spinner left in a button that is no longer busy does not show: the loop is tied to the busy state');
  ok(decl('.ds-card__title', 'margin') === '0' && decl('.ds-card__title + .ds-card__body', 'margin-top') === '6px' && decl('.ds-card__meta', 'margin-top') === 'var(--s-3)',
    'T11 a card\'s gaps are on what follows the title (6 before the body, 12 before the meta), not on margins that fold');
  ok(decl('.ds ::selection', 'background') === 'rgba(139, 142, 245, .3)', 'T11 selected text inside the scope is the accent at 30%');
  ok(/\.ds-btn\[aria-busy="true"\], \.ds-btn\.is-busy/.test(vendor) && /stopImmediatePropagation/.test(vendor), 'T11 it swallows the click on a busy button, as on an unavailable menu item');
  ok(/document\.body\.insertBefore\(scrim, sheet\)/.test(vendor), 'T11 a sheet\'s scrim is put directly before it, so it is found again and never made twice');
  ok(/rootEl\.style\.overflow = 'hidden';/.test(vendor) && /var held = \{ ox: rootEl\.style\.overflowX, oy: rootEl\.style\.overflowY, pad: rootEl\.style\.paddingRight \};/.test(vendor)
    && /rootEl\.style\.overflowX = layer\.held\.ox \|\| '';/.test(vendor) && /rootEl\.style\.overflowY = layer\.held\.oy \|\| '';/.test(vendor) && !/layer\.held\.overflow/.test(vendor),
    'T11 the page does not scroll while a sheet is open, and gets back exactly the scrolling it had: both overflow longhands are held and put back, not the shorthand');
  ok(/var bar = window\.innerWidth - rootEl\.clientWidth;/.test(vendor) && /if \(bar > 0\) rootEl\.style\.paddingRight = /.test(vendor)
    && /rootEl\.style\.paddingRight = layer\.held\.pad \|\| '';/.test(vendor) && !/scrollbarGutter/.test(vendor),
    'T11 it keeps the room a desktop scrollbar had, as padding (no gutter: the scrim and the sheet must reach the window\'s edge), and puts it back');
  // What the full review asked the script to hold (F58, F59, F69), and the re-tests after it (F101, F109, F124, F125).
  // The lines from here to the style page's own checks match the script's source text only: they hold the code
  // in place, they do not run it. What the sheet and the menu actually do is proved in a real browser by the
  // self-check (scripts/ui-self-check.mjs, beside the capture tool; docs/build/redesign-1.md, section 10): detached
  // layers, the scroll rule, focus, the drag with a real finger, the slide off, the listener coming and going,
  // the lost release, the two timers, and a sheet taken out of the page mid-motion. A change here that keeps
  // these lines green can still break the behaviour: run the self-check after changing the script.
  ok(/function prune\(\) \{/.test(vendor) && /function top\(\) \{ prune\(\);/.test(vendor) && /function find\(kind\) \{ prune\(\);/.test(vendor) && /if \(inPage\(layer\.el\)\) continue;/.test(vendor) && /new MutationObserver\(prune\)/.test(vendor)
    && /Who cleans up: a menu or sheet opened here is moved to <body>/.test(vendor),
    'T11 a layer removed from the page while open is let go before the list is used, and the head comment says who removes closed ones');
  ok(/var moved = t === document \|\| t === window \|\| \(t && t\.nodeType === 1 && layer\.trigger && t\.contains\(layer\.trigger\)\);/.test(vendor) && /if \(moved\) closeMenu\(\);/.test(vendor),
    'T11 a menu closes on a scroll only when the document or something round its trigger scrolls');
  ok(/if \(menu && back && menu\.el\.contains\(back\)\) \{ back = menu\.trigger; closeMenu\(false\); \}/.test(vendor), 'T11 a sheet opened from a menu item gives focus back to the menu\'s trigger');
  ok(/items\[at < 0 \? 0 : \(at \+ 1\) % items\.length\]/.test(vendor) && /items\[at < 0 \? items\.length - 1 : \(at - 1 \+ items\.length\) % items\.length\]/.test(vendor), 'T11 with focus outside the items, Down goes to the first and Up to the last');
  ok(/var CLOSE_AT = 80;/.test(vendor) && /var FLING = 0\.5;/.test(vendor) && /var RETURN_MS = 120;/.test(vendor) && /if \(still\(el\) \|\| !d\.dy\) \{ el\.style\.transition = ''; el\.style\.transform = ''; return; \}/.test(vendor)
    && decl('.ds-sheet__grab', 'touch-action') === 'none' && decl('.ds-sheet__title', 'touch-action') === 'none',
    'T11 a sheet drags to close with Android\'s numbers (80 px, 0.5 px a ms, back in 120 ms), with no return animation under reduced motion');
  // The one listener that can hold up a touch scroll is on the page only while a sheet is open.
  ok((vendor.match(/'touchmove'/g) || []).length === 1 && /document\[on \? 'addEventListener' : 'removeEventListener'\]\('touchmove', sheetMove, \{ passive: false \}\);/.test(vendor)
    && /watching\(\);\s*listenMoves\(true\);/.test(vendor) && /if \(!layers\.some\(function \(l\) \{ return l\.kind === 'sheet'; \}\)\) listenMoves\(false\);/.test(vendor),
    'T11 the sheet\'s touchmove listener (not passive) is added when a sheet opens and removed when the last one closes, never at load');
  ok(/if \(!\(e\.buttons & 1\)\) \{ dragEnd\(false\); return; \}/.test(vendor), 'T11 a mouse drag whose release was lost ends at the next move without the button');
  ok(/function stopTimer\(layer\) \{\s*if \(layer\.timer\) \{ window\.clearTimeout\(layer\.timer\); layer\.timer = 0; \}/.test(vendor)
    && /stopTimer\(layer\);\s*\/\/ a short drag's return, still pending, must not undo this\s*layer\.leaving = true;/.test(vendor)
    && /if \(d\.layer\.leaving \|\| layers\.indexOf\(d\.layer\) < 0\) return;/.test(vendor),
    'T11 a sheet has one timer at most: a slide off stops a pending return, and a return that falls due after the sheet left does nothing');
  ok(/layers\.splice\(i, 1\);\s*layer\.el\.classList\.remove\('is-open'\);\s*layer\.el\.hidden = true;\s*release\(layer\);/.test(vendor) && /The element itself is left\s*\/\/ closed \(hidden, without is-open\)/.test(vendor),
    'T11 a layer let go because its element left the page is left closed, hidden and without is-open, so put back it shows nothing until opened');
  ok(/if \(drag && drag\.on && drag\.layer\.el === el\) return;/.test(vendor), 'T11 the return\'s timer gives way only to a drag that has taken the sheet, not to a finger that is down and still');
  ok(/function release\(layer\) \{\s*if \(layer\.kind !== 'sheet'\) return;\s*stopTimer\(layer\);\s*layer\.el\.style\.transform = '';\s*layer\.el\.style\.transition = '';/.test(vendor)
    && /sheet\.style\.transform = '';\s*sheet\.style\.transition = '';\s*var scrim = sheetScrim\(sheet\);/.test(vendor),
    'T11 what a drag or a slide left on a sheet is cleared when it is let go and again when it opens');
  ok(/function slideOff\(layer\) \{\s*var el = layer\.el;\s*if \(still\(el\)\) \{ closeSheet\(\); return; \}/.test(vendor) && /el\.style\.transform = 'translateY\(100%\)';/.test(vendor)
    && /var ease = RETURN_MS \+ 'ms var\(--ease/.test(vendor) && /\{ slideOff\(d\.layer\); return; \}/.test(vendor),
    'T11 a sheet dragged shut slides off in the same 120 ms before it is hidden, and closes at once under reduced motion');
  // On the style page: rows and items are real controls, and nothing is disabled by a class alone while it can still take focus.
  ok(!/<div class="ds-(mi|sheet__row)\b/.test(body) && /<button type="button" class="ds-sheet__row" role="switch" aria-checked="true"/.test(body) && /<button type="button" class="ds-mi ds-mi--switch" role="menuitemcheckbox"/.test(body),
    'T11 a sheet row or a menu item that ends in a switch is a button that is the switch');
  const classOnly = [...body.matchAll(/<(button|a|label|div|span)\b[^>]*class="[^"]*\bis-disabled\b[^"]*"[^>]*>/g)].map((m) => m[0]).filter((t) => !/\sdisabled(\s|>|=)/.test(t) && !/tabindex="-1"/.test(t));
  ok(classOnly.length === 0, 'T11 nothing on the style page is disabled by class alone and still in the tab order' + (classOnly.length ? ': ' + classOnly[0].slice(0, 120) : ''));
  ok(/class="ds-split__main" title="Send" aria-label="Send" disabled>/.test(body) && /class="ds-split__more"[^>]*aria-label="Send later" disabled>/.test(body), 'T11 a disabled split button carries the attribute on each half');
}

// ─── T12: the picture comparison ────────────────────────────────────────
{
  const picture = (w, h, change) => {
    const data = Buffer.alloc(w * h * 4);
    for (let i = 0; i < w * h; i++) { data[i * 4] = (i * 7) & 255; data[i * 4 + 1] = (i * 13) & 255; data[i * 4 + 2] = 40; data[i * 4 + 3] = 255; }
    if (change) data[change * 4] ^= 1;
    return encodePng({ width: w, height: h, data });
  };
  const a = picture(31, 17), same = picture(31, 17), off = picture(31, 17, 200), wide = picture(32, 17);
  const back = decodePng(a);
  ok(back.width === 31 && back.height === 17 && back.data[4] === 7 && back.data[5] === 13, 'T12 a picture survives being written and read back');
  ok(comparePng(a, same).same && comparePng(a, same).differing === 0, 'T12 two identical pictures: 0 differing pixels');
  const one = comparePng(a, off);
  ok(!one.same && one.differing === 1 && !!one.diff, 'T12 one pixel changed by one shade in one channel: 1 differing pixel, and a diff picture');
  ok(!comparePng(a, wide).same && /size/.test(comparePng(a, wide).reason || ''), 'T12 a different size fails');

  const dir = mkdtempSync(join(tmpdir(), 'crundi-ui-compare-'));
  try {
    const A = join(dir, 'a'), B = join(dir, 'b'), C = join(dir, 'c'), D = join(dir, 'diff');
    for (const d of [A, B, C]) mkdirSync(d);
    writeFileSync(join(A, 'one.png'), a); writeFileSync(join(B, 'one.png'), same); writeFileSync(join(C, 'one.png'), off);
    writeFileSync(join(A, 'two.png'), a); writeFileSync(join(B, 'two.png'), same);
    ok(compareFolders(A, B).ok, 'T12 two folders with the same pictures pass');
    const r = compareFolders(A, C, D);
    ok(!r.ok && r.lines.some((l) => /one\.png: 1 pixels differ/.test(l)) && r.lines.some((l) => /two\.png: missing/.test(l)) && existsSync(join(D, 'one.png')), 'T12 a changed pixel and a missing picture both fail, and the diff is written');
    ok(!compareFolders(join(dir, 'none'), join(dir, 'nothing')).ok, 'T12 two empty folders do not pass');
    const twice = compareFolders(A, join(A, '..', 'a'));
    ok(!twice.ok && twice.lines.some((l) => /same folder/.test(l)), 'T12 a folder against itself does not pass');
    // The temporary folder is the child's home on every platform.
    const env = { ...process.env, HOME: dir, USERPROFILE: dir };
    const run = (x, y) => spawnSync(process.execPath, [join(root, 'scripts', 'ui-compare.mjs'), x, y], { env, encoding: 'utf8' });
    const pass = run(A, B), fail = run(A, C);
    ok(pass.status === 0 && /2 pictures, 0 differing pixels/.test(pass.stdout), 'T12 from the command line a match exits 0');
    ok(fail.status === 1 && /The folders differ/.test(fail.stdout), 'T12 and a difference exits 1');
    const self = run(A, A);
    ok(self.status === 1 && /same folder/.test(self.stdout) && !/0 differing pixels/.test(self.stdout), 'T12 and so does the same folder given twice');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nAll passed');
process.exit(0);
