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
const { DS_CSS, DS_COMPONENT_CSS, SHELL_CSS, CHAT_CSS: CHAT_CSS_TEXT, WIDGETS_CSS, DS_TOKEN_NAMES, DS_FONT_FILES, DS_FONT_DIR, DS_FONT_NAME, fontFaceCss, FACTORY_CSS: FACTORY_CSS_7A, FILES_CSS } = await import('../src/design-system.js');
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

// T1. The names before the design system (phase 7c, 5.1: gone from the app). A widget's frame still has all of them but
// the two layout sizes, for the widgets made with them.
const LAYOUT_OLD = ['--sidebar-width', '--topbar-height'];
const OLD = Object.fromEntries(['--bg-primary', '--bg-secondary', '--bg-tertiary', '--bg-hover', '--bg-card', '--border', '--border-subtle',
  '--text-primary', '--text-secondary', '--text-muted', '--accent-hover', '--accent-deep', '--amber', '--accent-dim',
  '--green', '--green-dim', '--red', '--red-dim', '--yellow', '--sky', '--yellow-dim', ...LAYOUT_OLD, '--radius', '--radius-sm',
  '--accent-grad', '--shadow-sm', '--shadow-md', '--shadow-lg', '--surface-hi', '--ring', '--glow'].map((n) => [n, true]));
// The two that kept their name, at the design system's values.
const KEPT = { '--accent': '#8b8ef5', '--mono': '"Geist Mono", ui-monospace, "Cascadia Code", monospace' };

// T2. The design system's names (docs/build/redesign-1.md, section 2.1).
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
  // Phase 6 (docs/build/redesign-6.md 1.1, O2): the chart series, in their fixed order.
  '--series-1': '#68b2ef', '--series-2': '#e5955d', '--series-3': '#52bfb9', '--series-4': '#e38ab5',
  '--series-5': '#b699eb', '--series-6': '#c0aa54', '--series-7': '#7dbd7f', '--series-8': '#e39096',
};

// T3. What the scope sets: phase 5's one large shadow, Cru floating's (docs/build/redesign-5.md 3.2). Nothing else.
const SCOPE = { '--shadow-cru': '0 18px 60px rgba(0,0,0,.6)' };

// T4. The font stack of the What's new page's body.
const BODY_FONT_TIGHT = '-apple-system,"Segoe UI",system-ui,sans-serif';

// T11. The components and their classes (section 5.2), and which of them answer to hover, focus, press, disabled.
const CLASSES = [
  'ds-btn', 'ds-btn--primary', 'ds-btn--ghost', 'ds-btn--danger', 'ds-btn--sm',
  'ds-ib', 'ds-ib--row', 'ds-ib--count', 'ds-ib__n',
  'ds-split', 'ds-split__main', 'ds-split__more',
  'ds-pill', 'ds-pill--select', 'ds-pill__chev', 'ds-pill--mono', 'ds-pill--plan',
  'ds-seg', 'ds-seg__item', 'ds-tabs', 'ds-tab',
  'ds-field', 'ds-field__input', 'ds-composer', 'ds-composer__text', 'ds-composer__bar',
  'ds-kbd',
  'ds-menu', 'ds-menu__title', 'ds-menu__desc', 'ds-menu__sep', 'ds-menu__note',
  'ds-mi', 'ds-mi--switch', 'ds-mi__tick', 'ds-mi__body', 'ds-mi__title', 'ds-mi__desc', 'ds-mi__value',
  'ds-scrim', 'ds-sheet', 'ds-sheet__grab', 'ds-sheet__title', 'ds-sheet__row', 'ds-sheet__row--danger', 'ds-sheet__row--switch', 'ds-sheet__value',
  'ds-switch', 'ds-switch__knob',
  'ds-card', 'ds-card--click', 'ds-card__title', 'ds-card__body', 'ds-card__meta', 'ds-card__stat',
  'ds-row', 'ds-row--click', 'ds-row--sm', 'ds-row__name', 'ds-row__sub', 'ds-row__value',
  'ds-dot', 'ds-dot--ok', 'ds-dot--warn', 'ds-dot--bad', 'ds-dot--idle', 'ds-dot--parked', 'ds-dot--rail',
  'ds-count', 'ds-spin',
  'ds-mono', 'ds-t-label', 'ds-t-desc', 'ds-t-meta', 'ds-t-small',
];
// T13. Phase 2's shell components (docs/build/redesign-2.md, 2.4). The style page shows them from part D4 on.
const SHELL_CLASSES = [
  'ds-meters', 'ds-meters--compact', 'ds-meters__none', 'ds-meter', 'ds-meter--compact', 'ds-meter__l', 'ds-meter__s', 'ds-meter__track', 'ds-meter__track--5',
  'ds-meter__seg', 'ds-meter__fill', 'ds-meter__over', 'ds-meter__tick', 'ds-meter__v', 'ds-meter__p', 'ds-meter__r', 'ds-meter__stale',
  'ds-ph', 'ds-ph--full', 'ds-ph__ic', 'ds-ph__title', 'ds-ph__mark', 'ds-ph__kind', 'ds-ph__state', 'ds-ph__sp', 'ds-ph__tools', 'ds-ph__tool', 'ds-ph__fold', 'ds-ph__close',
  'ds-pn', 'ds-pn--full',
  'ds-strip', 'ds-chip', 'ds-chip__dot', 'ds-chip__t', 'ds-chip--tools', 'ds-chip__mark', 'ds-chip__time', 'ds-chip__tools', 'ds-chip__x',
  'ds-nav', 'ds-nav__it', 'ds-nav__n',
  'ds-rail', 'ds-rail__it', 'ds-rail__st', 'ds-rail__add', 'ds-rail__foot',
  'ds-pic', 'ds-pic--16', 'ds-pic--24', 'ds-pic--36', 'ds-pic--64', 'ds-pic__img',
  'ds-jump', 'ds-jump__bar', 'ds-jump__back', 'ds-jump__field', 'ds-jump__esc', 'ds-jump__list', 'ds-jump__group', 'ds-jump__it', 'ds-jump__t', 'ds-jump__meta', 'ds-jump__empty',
  'ds-keys', 'ds-keys__grp', 'ds-kbd--key', 'ds-arw--r', 'ds-arw--d', 'ds-arw--l',
  'ds-ring', 'ds-ring__slot', 'ds-ring__mid',
  'ds-crop', 'ds-crop__stage', 'ds-crop__img', 'ds-crop__frame', 'ds-crop__bar', 'ds-crop__zoom', 'ds-crop__hint',
  'ds-conn', 'ds-conn__t',
  'ds-reconn',
  // Claude's words as Markdown outside a chat (Ask on the side, F321).
  'ds-md', 'ds-md__path', 'ds-md__tb',
  // A sheet's info line, shared by the workbench and the compact page (F340).
  'ds-sheet__info',
  // A destructive menu item, the twin of ds-sheet__row--danger (F99, phase 2).
  'ds-mi--danger',
];
// T14. Phase 3's chat components (docs/build/redesign-3.md, 1.1). The style page shows them in its Chat section.
const CHAT_CLASSES = [
  'ds-row--2', 'ds-row__main', 'ds-row__st', 'ds-row__time', 'ds-row__chev',
  'ds-sheet__row--2', 'ds-sheet__body', 'ds-sheet__desc', 'ds-sheet__tick', 'ds-sheet__sep', 'ds-sheet__grp', 'ds-sheet__note',
  // A plain sheet row's title over a second line (Enter sends, Copy session id; fix round 1, F3).
  'ds-sheet__t', 'ds-sheet__sub',
  'ds-pop', 'ds-pop--sheet', 'ds-pop__head', 'ds-pop__title', 'ds-pop__desc', 'ds-pop__act', 'ds-pop__body', 'ds-pop__note',
  'ds-ctx', 'ds-ctx--long', 'ds-ctx__bar', 'ds-ctx__fill', 'ds-ctx__tick', 'ds-ctx__v',
  'ds-keys-tg',
  'ds-wait', 'ds-wait__ring', 'ds-wait__words',
  'ds-alert', 'ds-alert__ic', 'ds-alert__t', 'ds-alert__act', 'ds-alert__x',
  'ds-pull', 'ds-pull__ring', 'ds-pull__arcs', 'ds-pull__trk', 'ds-pull__arc', 'ds-pull__t',
  'ds-rec', 'ds-rec__dot', 'ds-rec__t', 'ds-rec__wave', 'ds-rec__bar', 'ds-rec__words',
  'ds-chic', 'ds-chic--13', 'ds-chic--15', 'ds-chic--20', 'ds-chic--indigo', 'ds-chic--sky', 'ds-chic--violet', 'ds-chic--teal', 'ds-chic--rose', 'ds-chic--slate',
];
// Phase 4, sessions (docs/build/redesign-4.md, 1.1 and 1.2): the token gauge, the parked card and its host, the peek strip.
const SESSION_CLASSES = [
  'ds-gauge', 'ds-gauge--free', 'ds-gauge--row', 'ds-gauge__head', 'ds-gauge__n', 'ds-gauge__u', 'ds-gauge__of', 'ds-gauge__cells', 'ds-gauge__cell', 'ds-gauge__tick', 'ds-gauge__tick--ac',
  'ds-pk-host', 'ds-pk-log', 'ds-pk', 'ds-pk__head', 'ds-pk__why', 'ds-pk__when', 'ds-pk__peek', 'ds-pk__what', 'ds-pk__gauge', 'ds-pk__note', 'ds-pk__lead', 'ds-pk__rest', 'ds-pk__acts', 'ds-pk__bt', 'ds-pk__new', 'ds-pk__alert', 'ds-pk__when-t',
  'ds-pk-strip', 'ds-pk-strip__t', 'ds-pk-strip__hint', 'ds-pk-strip__hint-t', 'ds-pk-strip__hide',
];
// Phase 7a, the planning screens (docs/build/redesign-7a.md, 1.2): the style page shows them in its Planning section.
const PLANNING_CLASSES = [
  'ds-lrow', 'ds-lrow__lead', 'ds-lrow__name', 'ds-lrow__name--id', 'ds-lrow__nm', 'ds-lrow__id', 'ds-lrow__note', 'ds-lrow__sub', 'ds-lrow__sub--warn', 'ds-lrow__sub--bad', 'ds-lrow--quiet',
  'ds-lrow__rt', 'ds-lrow--sel', 'ds-lrow--off', 'ds-sect', 'ds-sect__tg', 'ds-sect__chev', 'ds-sect__t', 'ds-sect__n', 'ds-sect__r', 'ds-bar',
  'ds-bar__sp', 'ds-bar__meta', 'ds-bar__sep', 'ds-crumbs', 'ds-crumbs__ic', 'ds-crumbs__c', 'ds-crumbs__sep', 'ds-crumbs__cur', 'ds-seg__ic', 'ds-seg__item--icon',
  'ds-seg__n', 'ds-seg--full', 'ds-stats', 'ds-stat', 'ds-stat--bare', 'ds-stat--stack', 'ds-stat__k', 'ds-stat__v', 'ds-stat--lg', 'ds-stat__of', 'ds-tree', 'ds-tn',
  'ds-tn--l1', 'ds-tn--l2', 'ds-tn--l3', 'ds-tn--l4', 'ds-tn__tg', 'ds-tn__nm', 'ds-tn__label', 'ds-tn__k', 'ds-tn__sub', 'ds-tn__sub--warn',
  'ds-tn__sub--bad', 'ds-tn__rt', 'ds-tn__warn', 'ds-tn--dir', 'ds-tn--mgr', 'ds-tn--dept', 'ds-tn--dframe', 'ds-tn--idle', 'ds-tn--click',
  'ds-card--list', 'ds-card--edge2', 'ds-card--warn', 'ds-card__head', 'ds-card__n', 'ds-card__row', 'ds-card__ric', 'ds-card__rb', 'ds-card__rt',
  'ds-card__rs', 'ds-card__ra', 'ds-check', 'ds-check__input', 'ds-check__box', 'ds-check__t', 'ds-tag', 'ds-mline', 'ds-mline__fill',
  'ds-mline__mark', 'ds-mline--seg', 'ds-mline__s', 'ds-mline--ok', 'ds-mline--warn', 'ds-mline--bad', 'ds-issues', 'ds-issues__bad',
  'ds-issues__warn', 'ds-pill--edge', 'ds-pill--branch', 'ds-pill--off', 'ds-pill--dash', 'ds-pill__x', 'ds-dot--unread', 'ds-field--32',
  'ds-field--28', 'ds-field--select', 'ds-menu--select', 'ds-sheet--select', 'ds-sheet__list', 'ds-scrim--over', 'ds-sheet--over', 'ds-field__v', 'ds-field__chev', 'ds-field__note', 'ds-label', 'ds-area', 'ds-area--side',
  'ds-opts', 'ds-opt', 'ds-opt__t', 'ds-opt__d',
  // Phase 7b: the question, the form and the menu at the pointer (CrundiDS.ask, form, menuAt).
  'ds-menu--ctx', 'ds-dlg', 'ds-dlg__t', 'ds-dlg__tt', 'ds-dlg__form', 'ds-dlg__body', 'ds-dlg__p', 'ds-dlg__foot', 'ds-dlg__f', 'ds-dlg__area', 'ds-dlg__d', 'ds-dlg__err', 'ds-dlg--form', 'ds-dlg--wide',
  // The short message (app/vendor/crundi-toast.js).
  'ds-toast', 'ds-toast--ok', 'ds-toast--bad', 'ds-toast__t',
  'ds-opts--col', 'ds-lose', 'ds-lose__r', 'ds-lose__ic', 'ds-lose__s', 'ds-lose__s--m', 'ds-lose__s--r', 'ds-lose__s--a', 'ds-lose__s--u', 'ds-lose__s--d', 'ds-lose__s--x', 'ds-lose__n', 'ds-lose__add', 'ds-lose__del', 'ds-lose__c', 'ds-lose__k', 'ds-lose__m',
];
// Phase 7c, the page every remaining tab is built from (docs/build/redesign-7c.md, 1.1, 1.2 and 1.4): the style page's Page section.
const PAGE_CLASSES = [
  'ds-view', 'ds-page', 'ds-page--form', 'ds-page--wide', 'ds-page--list', 'ds-page__col', 'ds-page__foot', 'ds-bar__t', 'ds-bar__back', 'ds-bar--find',
  'ds-cols', 'ds-cols--nav', 'ds-cols__list', 'ds-cols__main',
  'ds-set', 'ds-set--go', 'ds-set--stack', 'ds-set--off', 'ds-set__w', 'ds-set__l', 'ds-set__d', 'ds-set__e', 'ds-set__c', 'ds-set__v', 'ds-set__chev', 'ds-set--note', 'ds-set__n', 'ds-set__d--clip',
  'ds-search', 'ds-search__open', 'ds-search__row', 'ds-search__x',
  'ds-empty', 'ds-empty__ic', 'ds-empty__t', 'ds-empty__s', 'ds-empty__a', 'ds-load', 'ds-alert--bad', 'ds-alert--warn', 'ds-alert--info', 'ds-alert--done',
  'ds-pre', 'ds-pre--copy', 'ds-pre--fill', 'ds-pre__t', 'ds-pre__e', 'ds-pre__w', 'ds-pre__copy', 'ds-draw', 'ds-kv', 'ds-kv__a', 'ds-kv__r', 'ds-kv__k', 'ds-kv__v', 'ds-kv__v--words',
  'ds-field__eye', 'ds-areabox', 'ds-area--hidden',
  'ds-field--date', 'ds-field--time', 'ds-field--datetime', 'ds-when', 'ds-when__none', 'ds-pop--when', 'ds-sheet--when', 'ds-when__b', 'ds-when__cal', 'ds-when__h', 'ds-when__m', 'ds-when__g', 'ds-when__r', 'ds-when__w', 'ds-when__d', 'ds-when__d--far', 'ds-when__d--today',
  'ds-when__t', 'ds-when__cols', 'ds-when__col', 'ds-when__o', 'ds-when__foot', 'ds-when__clear',
];
// The icons the shell draws that the set did not have (2.3).
const SHELL_ICONS = ['search', 'chevron-down', 'keyboard', 'key', 'shield', 'minimize', 'homepool', 'workers', 'grid', 'crop', 'zoom-in', 'zoom-out', 'move', 'arrow-down', 'arrow-left', 'minus', 'heartbeat', 'dock', 'float', 'mic-off'];
// class -> the states its row of the table names. h hover, f focus, a pressed, d disabled.
const STATES = {
  'ds-btn': 'hfad', 'ds-ib': 'hfad', 'ds-split__main': 'hfad', 'ds-split__more': 'hfad', 'ds-pill--select': 'hfad',
  'ds-seg__item': 'hfad', 'ds-tab': 'hfad', 'ds-kbd': 'hfad', 'ds-mi': 'hfa', 'ds-sheet__row': 'hfad',
  'ds-card--click': 'hfa', 'ds-row--click': 'hfa', 'ds-switch': 'fd', 'ds-field': 'fd', 'ds-composer': 'fd',
  'ds-pill--plan': 'hfa', 'ds-meters': 'hfa', 'ds-row__main': 'hfa', 'ds-keys-tg': 'hfad', 'ds-wait': 'hfa', 'ds-rail__it': 'hfa', 'ds-chip': 'hfad', 'ds-nav__it': 'hfa', 'ds-conn': 'hfa', 'ds-crop__zoom': 'fd',
  // Phase 7a's planning pieces.
  'ds-lrow': 'hfa', 'ds-sect__tg': 'hfa', 'ds-crumbs__c': 'hfa', 'ds-card__row': 'hfa', 'ds-check': 'fd', 'ds-issues': 'hfa', 'ds-pill__x': 'hfad', 'ds-area': 'fd',
  // Phase 7c's page.
  'ds-set--go': 'hfad', 'ds-when__d': 'hfad', 'ds-when__o': 'hfad',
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
  const left = Object.keys(OLD).filter((k) => k in got);
  ok(Object.keys(OLD).length === 32 && left.length === 0, 'T1  no old name is on the page\'s token block' + (left.length ? ': ' + left.join(', ') : ''));
  // Every place the app draws from: the page, its scripts (not a released What's new step, which has its own palette), the stylesheets, the compact page.
  const vendor = readdirSync(join(root, 'app', 'vendor')).filter((f) => /^(crundi-|claude-|factory-).*\.(js|css)$/.test(f)).map((f) => ['app', 'vendor', f]);
  const sheets = readdirSync(join(root, 'src', 'design-system')).filter((f) => f.endsWith('.css')).map((f) => ['src', 'design-system', f]);
  const readers = [['src', 'webapp-html.js'], ['src', 'chat-page.js'], ['src', 'style-page.js'], ['src', 'style-layout.js'], ...vendor, ...sheets]
    .flatMap((f) => { const text = read(...f); return Object.keys(OLD).filter((n) => new RegExp('var\\(\\s*' + n + '\\s*[,)]|(^|[\\s;{])' + n + '\\s*:', 'm').test(text)).map((n) => f[f.length - 1] + ' ' + n); });
  ok(vendor.length > 20 && sheets.length > 10 && readers.length === 0, 'T1  and nothing of the app reads or sets one' + (readers.length ? ': ' + readers.slice(0, 8).join(', ') : ''));

  const wrong = Object.keys(NEW).filter((k) => got[k] !== NEW[k]);
  ok(wrong.length === 0, 'T2  every new name is in the same block with its value' + (wrong.length ? ': ' + wrong.join(', ') : ''));
  ok(JSON.stringify([...DS_TOKEN_NAMES]) === JSON.stringify(Object.keys(NEW)), 'T2  DS_TOKEN_NAMES is exactly those names, in order');
  const extra = Object.keys(got).filter((k) => !(k in KEPT) && !(k in NEW));
  ok(extra.length === 0, 'T2  the block holds nothing else' + (extra.length ? ': ' + extra.join(', ') : ''));
  ok((rootBlock.match(/\{/g) || []).length === 1 && (rootBlock.match(/\}/g) || []).length === 1 && !rootBlock.includes('${') && !rootBlock.includes('`'),
    'T2  the block has no brace, interpolation or backtick inside it (the pages that lift it stop at the first closing brace)');
  ok(Object.keys(KEPT).every((k) => got[k] === KEPT[k]), 'T2  --accent and --mono have the design system\'s values there');
  ok(rootRendered.replace(/\s+/g, ' ') === rootBlock.replace(/\s+/g, ' '), 'T2  the rendered page starts with the same block');
}

// ─── T3: the scope ──────────────────────────────────────────────────────
{
  const got = readTokens(scopeBlock(DS_COMPONENT_CSS));
  const wrong = Object.keys(SCOPE).filter((k) => got[k] !== SCOPE[k]);
  ok(wrong.length === 0, 'T3  the scope holds Cru floating\'s shadow' + (wrong.length ? ': ' + wrong.map((k) => `${k} is "${got[k]}"`).join(', ') : ''));
  const unlisted = Object.keys(got).filter((k) => !(k in SCOPE));
  ok(unlisted.length === 0, 'T3  and sets no other variable' + (unlisted.length ? ': ' + unlisted.join(', ') : ''));
}

// ─── T4: body fonts ─────────────────────────────────────────────────────
{
  const body = /\n\s*body\s*\{([^}]*)\}/.exec(main);
  ok(!!body && body[1].includes('font: 400 13px/1.5 var(--sans);') && body[1].includes('background: var(--bg0);') && body[1].includes('color: var(--t1);'), 'T4  the main page\'s body: Geist 13 / 1.5, --t1 on --bg0');
  const own = noComments(read('src', 'webapp-html.js').split('<style>')[1].split('</style>')[0]);
  ok(!/backdrop-filter|-gradient\(|button\.primary|input:focus/.test(own), 'T4  no blur, no glow behind the page, no focus ring for every field');
  ok(/html,body\{[^}]*font-family:var\(--sans\)[;}]/.test(chatWith), 'T4  the compact chat page is in the design system\'s font (phase 7c)');
  ok(artPage('<p>x</p>', { title: 't', nonce: 'n' }).includes('font-family:' + BODY_FONT_TIGHT + '}'), 'T4  the What\'s new page keeps its font stack');
}

// ─── T5: nothing outside the design system names Geist ──────────────────
{
  ok(main.includes(DS_CSS), 'T5  the main page carries the design system\'s stylesheet');
  const newLines = (text) => text.split('\n').filter((l) => ![...Object.keys(NEW), ...Object.keys(KEPT)].some((k) => l.includes(k + ':'))).join('\n');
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
  // The one rule that is not a class: hidden means hidden on any element with a class token starting with ds- (T13).
  const HIDDEN = ['[class^="ds-"][hidden]', '[class*=" ds-"][hidden]'];
  for (const r of flatRules(rules)) {
    if (r.prelude.startsWith('@')) continue;       // keyframes: their "selectors" are steps
    if (r.inside.length === 0 && JSON.stringify(splitSelectors(r.prelude)) === JSON.stringify(HIDDEN) && /^\s*display:\s*none;\s*$/.test(r.body)) continue;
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
  ok(chatWith.includes('--accent: #8b8ef5') && chatWith.includes('--bg0: #0e0f11') && chatWith.includes('.ds-btn {'), 'T7  the compact chat page carries --accent, the new names and the stylesheet');
  ok(chatWithout.includes('--accent: #8b8ef5') && !chatWithout.includes('undefined') && !chatWithout.includes('.ds-btn'), 'T7  and still works without the stylesheet');
  // factory.css (the fac- cards and dialogs) builds on the stylesheet's ds- classes, so it is part of the stylesheet: carried with it, gone without it.
  ok(chatWith.includes(FACTORY_CSS_7A) && chatWith.includes(FILES_CSS) && !chatWithout.includes(FACTORY_CSS_7A.slice(0, 200)) && !chatWithout.includes(FILES_CSS.slice(0, 200)), 'T7  factory.css and files.css (a file opened from the chat) come with the stylesheet, and only with it');
  // media.css (the viewer a widget's picture opens in, crundi-media.js, loaded when first needed) comes with them.
  const MEDIA_CSS = read('src', 'design-system', 'media.css');
  ok(chatWith.includes(MEDIA_CSS) && !chatWithout.includes(MEDIA_CSS.slice(0, 200)), 'T7  media.css (the viewer a widget\'s picture opens in) comes with the stylesheet, and only with it');
  ok(chatWith.replace(DS_CSS, '').replace(FACTORY_CSS_7A + '\n' + FILES_CSS + '\n' + MEDIA_CSS, '') === chatWithout, 'T7  with it or without it the page\'s own CSS is the same, byte for byte: the stylesheet (and factory.css, files.css and media.css with it) is the only difference');
  ok(/<style>\n:root \{[^}]*\}\n@font-face/.test(chatWith), 'T7  the stylesheet sits right after the token block, before the page\'s own rules');
  // Phase 2 gives the compact chat page the shared script (P10, part C3): once, and the stylesheet is still the only difference the scope makes.
  ok((chatWith.match(/<script /g) || []).length === (chatWithout.match(/<script /g) || []).length && (chatWith.match(/\/vendor\/crundi-ds\.js/g) || []).length <= 1, 'T7  the compact chat page loads the same scripts with or without the stylesheet, and the shared script at most once');

  const tokens = await tokenList();
  const byName = Object.fromEntries(tokens.map((t) => [t.name, t.value]));
  ok(Object.keys(KEPT).every((k) => byName[k] === KEPT[k]) && !Object.keys(OLD).some((k) => k in byName), 'T7  the page\'s tokens a frame is given: --accent and --mono, and no old name');
  ok(byName['--bg0'] === '#0e0f11', 'T7  and the new names too, so a frame can use them');
  const guide = guideTokenLines(tokens);
  // Phase 6 (redesign-6.md 1.1): the guide lists the new names first, as a frame sees them, then the old ones under
  // "Older names, kept as aliases", each at its alias (kit.css's first block).
  ok(/Older names, kept as aliases/.test(guide), 'T7  the widget guide has the new names first and the old ones under "Older names, kept as aliases"');
  const [fresh = '', older = ''] = guide.split(/\n?[^\n]*Older names, kept as aliases[^\n]*\n?/);
  const missingNew = DS_TOKEN_NAMES.filter((n) => !new RegExp('(^|\\n)' + n + ':').test(fresh));
  ok(missingNew.length === 0 && DS_TOKEN_NAMES.indexOf('--series-1') >= 0, 'T7  the widget guide lists every new name first, the series too' + (missingNew.length ? ': ' + missingNew.join(', ') : ''));
  ok(/(^|\n)--accent: #8b8ef5(\n|$)/.test(fresh) && /(^|\n)--mono: "Geist Mono"/.test(fresh), 'T7  with --accent and --mono at the values a frame has (the design system\'s)');
  ok(/(^|\n)--bg-primary: var\(--bg0\)(\n|$)/.test(older) && /(^|\n)--text-muted: var\(--t3\)(\n|$)/.test(older), 'T7  and the old names after them, each at its alias');
  const lostOld = Object.keys(OLD).filter((n) => !LAYOUT_OLD.includes(n) && !new RegExp('(^|\\n)' + n + ': (?!undefined)').test(older));
  ok(lostOld.length === 0, 'T7  and every one of them is still there, so a frame has all the names it had' + (lostOld.length ? ': ' + lostOld.join(', ') : ''));
  ok(!/--(sidebar|topbar)/.test(guide) && !/-rgb:/.test(guide) && !DS_TOKEN_NAMES.some((n) => new RegExp('(^|\\n)' + n + ':').test(older)), 'T7  without the two layout sizes, the -rgb helpers, or a new name listed twice');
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
  ok(/if \(isDev\) process\.env\.CRUNDI_DEV = '1'/.test(read('src', 'dev-mode.js')), 'T10 only a dev start sets CRUNDI_DEV (dev-mode.js)');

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
  const missing = [...CLASSES, ...SHELL_CLASSES, ...CHAT_CLASSES, ...SESSION_CLASSES, ...PLANNING_CLASSES, ...PAGE_CLASSES].filter((c) => !new RegExp('\\.' + c + '(?![A-Za-z0-9_-])').test(css));
  ok(/\.ds-mi--danger, \.ds-mi--danger > \.ic \{ color: var\(--bad\); \}/.test(css) && /\.ds-mi\.is-armed, \.ds-sheet__row\.is-armed \{ background: var\(--bad-dim\); color: var\(--bad\); \}/.test(css),
    'T13 a menu item can be destructive (ds-mi--danger), and an item or a sheet row armed for its second press (is-armed) is --bad on --bad-dim (F99)');
  ok(missing.length === 0, `T11 the stylesheet defines every class of the components tables (${CLASSES.length} of phase 1, ${SHELL_CLASSES.length} of the shell, ${CHAT_CLASSES.length} of the chat)` + (missing.length ? ': ' + missing.join(', ') : ''));
  const unknown = [...new Set([...css.matchAll(/\.(ds-[a-z0-9_-]+)/g)].map((m) => m[1]))].filter((c) => !CLASSES.includes(c) && !SHELL_CLASSES.includes(c) && !CHAT_CLASSES.includes(c) && !SESSION_CLASSES.includes(c) && !PLANNING_CLASSES.includes(c) && !PAGE_CLASSES.includes(c) && c !== 'ds-still');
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
  const used = [...CLASSES, ...SHELL_CLASSES, ...CHAT_CLASSES, ...SESSION_CLASSES, ...PLANNING_CLASSES, ...PAGE_CLASSES].filter((c) => !new RegExp('class="[^"]*(?<![A-Za-z0-9_-])' + c + '(?![A-Za-z0-9_-])[^"]*"').test(body));
  ok(used.length === 0, 'T11 uses every component class, phase 1\'s, the shell\'s and the chat\'s' + (used.length ? ': ' + used.join(', ') : ''));
  // The shell's section (part D4): its meters are CrundiDS.meters' own drawing (run on the server at 14 Dec 12:00), never a copy.
  ok(/id="shell"/.test(body) && body.includes('title="5 hours: 3% used, 16% of the window gone, 13 points under pace. Resets in 4h 12m\nWeek: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h. Updated 2 minutes ago"')
    && body.includes('aria-label="Usage: 5 hours 3%, 13 under pace, week 70%, 19 ahead of pace"') && /class="ds-meter__tick" style="left: calc\(\(100% - 12px\) \/ 7 \* 3\.57 \+ 6px\)"/.test(body)
    && /id="decided-2"/.test(body),
    'T13 the style page has a Shell section whose meters are drawn by CrundiDS.meters itself, and a Decided in phase 2 list');
  ok(['is-hover', 'is-focus', 'is-active', 'is-disabled', 'is-open', 'is-on', 'is-unavailable', 'is-live', 'ds-still'].every((s) => new RegExp('class="[^"]*\\b' + s + '\\b').test(body))
    && ['disabled', 'aria-busy="true"', 'aria-pressed="true"', 'aria-expanded="true"', 'aria-checked="true"', 'aria-selected="true"', 'aria-disabled="true"', 'aria-invalid="true"'].every((a) => body.includes(a)),
    'T11 and draws every forced state and every real one');
  ok(!/id="old-names"/.test(body) && !Object.keys(OLD).some((n) => body.includes('>' + n + '<')), 'T11 its table of old names is gone with them');
  ok(Object.keys(icons).length >= 60 && Object.keys(icons).every((n) => body.includes('<span>' + n + '</span>')), `T11 it draws the whole icon set (${Object.keys(icons).length})`);
  const scripts = [...stylePage.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  // Code only from vendor files: the native section's renderer (6b), then the icon set and crundi-ds.js at the end; the
  // native samples are data (type="application/json"), never code.
  const code = scripts.filter((m) => !/type="application\/json"/.test(m[1]));
  const names = code.map((m) => (/src="\/vendor\/([a-z-]+\.js)\?v=/.exec(m[1]) || [])[1] || 'inline');
  ok(names.join(',') === 'crundi-native-widgets.js,crundi-icons.js,crundi-ds.js' && code.every((m) => m[2].trim() === '') && scripts.length > code.length,
    'T11 its scripts are vendor files (the native renderer, the icon set, crundi-ds.js), with no code written inline; the native samples are JSON data', names.join(','));
  ok(!/\son[a-z]+="/.test(body), 'T11 and no inline handler');
  ok(/<body class="ds dsp"/.test(stylePage) && /<body class="ds dsp-lay"/.test(layoutPage), 'T11 both dev pages carry the scope on their body');
  const vendor = read('app', 'vendor', 'crundi-ds.js');
  ok(/window\.CrundiDS = \{/.test(vendor) && ['openMenu', 'closeMenu', 'openSheet', 'closeSheet', 'roving', 'pace', 'paceSentence', 'resetText', 'meter', 'meters', 'crop', 'jump'].every((f) => new RegExp('\\b' + f + ': ' + f + '\\b|\\b' + f + ': function').test(vendor)) && !/innerHTML|outerHTML|insertAdjacentHTML|DOMParser|fetch\(|XMLHttpRequest|WebSocket/.test(vendor),
    'T11 the shared script offers its calls (phase 1\'s five, the shell\'s seven) and writes no HTML and reaches no network');
  ok(!/setInterval\s*\(|requestAnimationFrame\s*\(/.test(vendor), 'T13 the shared script runs on no clock: no setInterval, no frame loop');
  ok(/refresh:\s*function\s*\(\s*\w+\s*\)/.test(vendor) && /\.keep\b/.test(vendor) && /select:\s*function\s*\(\s*\w+\s*\)/.test(vendor),
    'T13 the jump list has a real API to keep the chosen item across a redraw (refresh({ keep: true })) and to choose one by id (select(id))');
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
  ok(/var own = layer\.trigger \|\| layer\.near;[^\n]*\n\s*var moved = t === document \|\| t === window \|\| \(t && t\.nodeType === 1 && own && t\.contains\(own\)\);/.test(vendor) && /if \(moved\) closeMenus\(\);/.test(vendor),
    'T11 a menu closes on a scroll only when the document or something round its trigger (or, at a point, round what was under it) scrolls');
  ok(/if \(menu && back && menu\.el\.contains\(back\)\) \{ while \(menu\.parent\) menu = menu\.parent; back = menu\.trigger; closeMenus\(false\); \}/.test(vendor), 'T11 a sheet opened from a menu item (or a submenu\'s) gives focus back to the first menu\'s trigger');
  ok(/var parent = opts && opts\.sub \? find\('menu'\) : null;/.test(vendor) && /else if \(e\.key === 'ArrowLeft' && layer\.parent\) \{ e\.preventDefault\(\); closeMenu\(\); return; \}/.test(vendor) && /chosen\.getAttribute\('aria-haspopup'\) !== 'menu' && !chosen\.hasAttribute\('data-stay'\)\) \{ closeMenus\(\); return; \}/.test(vendor),
    'T11 a submenu keeps its parent open beside it; Left (and Esc) close it alone; an item that opens one (or one marked data-stay: a group of worktrees opening in the same menu) does not close the menu');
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
  // (A jump list's items are options of a listbox, not menu items: they are the one ds-mi that is not a button.)
  ok(!/<div class="ds-(mi(?! ds-jump__it\b)|sheet__row)\b/.test(body) && /<button type="button" class="ds-sheet__row ds-sheet__row--switch" role="switch" aria-checked="true"/.test(body) && /<button type="button" class="ds-mi ds-mi--switch" role="menuitemcheckbox"/.test(body),
    'T11 a sheet row or a menu item that ends in a switch is a button that is the switch');
  const classOnly = [...body.matchAll(/<(button|a|label|div|span)\b[^>]*class="[^"]*\bis-disabled\b[^"]*"[^>]*>/g)].map((m) => m[0]).filter((t) => !/\sdisabled(\s|>|=)/.test(t) && !/tabindex="-1"/.test(t));
  ok(classOnly.length === 0, 'T11 nothing on the style page is disabled by class alone and still in the tab order' + (classOnly.length ? ': ' + classOnly[0].slice(0, 120) : ''));
  ok(/class="ds-split__main" title="Send" aria-label="Send" disabled>/.test(body) && /class="ds-split__more"[^>]*aria-label="Send later" disabled>/.test(body), 'T11 a disabled split button carries the attribute on each half');
}

// ─── T13: the shell's components (phase 2) ──────────────────────────────
{
  const css = noComments(DS_COMPONENT_CSS);
  const rules = parseCss(DS_COMPONENT_CSS);
  const flat = flatRules(rules);
  const decl = (sel, prop, inside = null) => {
    const r = flat.find((x) => (inside ? x.inside.some((a) => inside.test(a)) : x.inside.length === 0) && splitSelectors(x.prelude).includes(sel) && new RegExp('(^|[;\\s])' + prop + '\\s*:').test(x.body));
    const m = r && new RegExp('(?:^|[;\\s])' + prop + '\\s*:\\s*([^;]+)').exec(r.body);
    return m ? m[1].trim() : '';
  };

  // Every infinite animation, and where it is: the live dot, the busy spinner and the reconnect sweep, nothing else.
  const loops = flat.filter((r) => !r.prelude.startsWith('@') && /animation[^;]*\binfinite\b/.test(r.body)).map((r) => r.prelude);
  ok(loops.length === 3 && loops.includes('.ds-dot.is-live') && loops.includes('.ds-spin') && loops.includes('.ds-reconn.is-busy::before'),
    'T13 the only endless animations are the live dot, the spinner and the reconnect sweep, each on a state class' + (loops.length !== 3 ? ': ' + loops.join(' | ') : ''));
  const reduced = rules.find((r) => /^@media\s*\(prefers-reduced-motion:\s*reduce\)$/.test(r.prelude));
  const rsel = reduced ? reduced.rules.flatMap((r) => splitSelectors(r.prelude)) : [];
  ok(['.ds-reconn.is-busy::before', '.ds-ring.is-open', '.ds-ring__slot', '.ds-jump.is-open'].every((s) => rsel.includes(s)) && /\.ds-reconn\.is-busy::before \{ animation: none; width: 100%; \}/.test(reduced.body),
    'T13 under reduced motion the sweep is a still --warn line, the hold ring opens and closes at once, the jump list fades');

  // The numbers of 2.4 that Android draws too.
  ok(['.ds-meters:hover', '.ds-meters.is-hover', '.ds-meters:active', '.ds-meters[aria-expanded="true"]'].every((sel) => (decl(sel, 'background') || decl(sel, 'background', /hover: hover/)) === 'var(--bg2)') && decl('.ds-meter__seg', 'background') === 'var(--bg3)',
    'T13 the meters never sit on --bg3, the colour of their empty segments: hover, pressed and open are --bg2');
  ok(decl('.ds-meters:active', 'transform') === 'scale(.98)' && decl('.ds-meters[aria-expanded="true"]', 'box-shadow') === 'inset 0 0 0 1px var(--line-2)' && rsel.includes('.ds-meters:active'),
    'T13 so a pressed meter shrinks to .98 (not under reduced motion) and an open one has an inset --line-2 ring: each reads apart from hover');
  ok(decl('.ds-meters', 'height') === 'var(--h-sm)' && decl('.ds-meters--compact', 'height') === '44px' && decl('.ds-meters--compact', 'gap') === 'var(--s-05)', 'T13 the meters are one target, 28 high, 44 on the phone with the two stacked 2 apart');
  ok(decl('.ds-meter__track', 'width') === '112px' && decl('.ds-meter__track--5', 'width') === '80px' && decl('.ds-meter__track', 'gap') === 'var(--s-05)' && decl('.ds-meter__seg', 'height') === '6px' && decl('.ds-meter__seg', 'border-radius') === '2px' && decl('.ds-meter__seg', 'background') === 'var(--bg3)',
    'T13 a track is 112 (7 segments) or 80 (5), its segments 6 high, radius 2, 2 apart, on --bg3');
  ok(decl('.ds-meter__fill', 'background') === 'var(--t2)' && decl('.ds-meter__tick', 'width') === '2px' && decl('.ds-meter__tick', 'height') === '12px' && decl('.ds-meter__tick', 'background') === 'var(--t1)' && decl('.ds-meter__tick', 'margin-left') === '-1px',
    'T13 the fill is --t2, the tick 2 × 12 --t1 centred on its point');
  ok(decl('.ds-meter--compact .ds-meter__track', 'width') === '72px' && decl('.ds-meter--compact .ds-meter__seg', 'height') === '5px' && decl('.ds-meter--compact .ds-meter__tick', 'height') === '9px' && /10px/.test(decl('.ds-meter__s', 'font')) && decl('.ds-meter--compact .ds-meter__v', 'font-size') === '10px',
    'T13 compact: tracks 72 so they line up, segments 5 high, tick 9, labels and percentages mono 10');
  ok(decl('.ds-ph', 'height') === '40px' && decl('.ds-ph', 'padding') === '0 var(--s-1) 0 var(--s-3)' && decl('.ds-ph', 'gap') === 'var(--s-2)' && decl('.ds-ph__tools', '--ds-reach') === '1px' && decl('.ds-ph__tools', 'gap') === 'var(--s-05)'
    && decl('.ds-ph', 'height', /max-width: 640px/) === 'var(--h-row)' && decl('.ds-ph__title', 'font-size', /max-width: 640px/) === '15px',
    'T13 a panel header is 40 (48 on the phone, title 15), padding 0 4 0 12, gap 8; its tools 2 apart reach 1, so no touch area lies on a neighbour');
  // The folds are panel widths (Android measures the panel). The query sees the header's content box: the panel less its two
  // 1 px borders and the header's side padding. Worked out from the rules themselves, so a padding change that would move the
  // folds fails here: a panel of 519 folds and one of 520 does not; 359 and 360 likewise.
  const px = (v) => ({ 'var(--s-1)': 4, 'var(--s-2)': 8, 'var(--s-3)': 12, '0': 0 })[v] ?? parseFloat(v);
  const pad = decl('.ds-ph', 'padding').split(/\s+/);
  const border = parseFloat(decl('.ds-pn', 'border'));
  const less = 2 * border + px(pad[1]) + px(pad[3]);
  const foldAt = (cls) => { const r = flat.find((x) => x.inside.some((a) => /^@container ds-ph \(max-width: \d+px\)$/.test(a)) && new RegExp('\\.' + cls + '(?![\\w-])').test(x.prelude)); return r ? Number(/max-width: (\d+)px/.exec(r.inside.find((a) => a.startsWith('@container')))[1]) : NaN; };
  const folds = (cls, panel) => panel - less <= foldAt(cls);
  ok(decl('.ds-ph', 'container') === 'ds-ph / inline-size' && less === 18 && folds('ds-ph__kind', 519) && !folds('ds-ph__kind', 520) && folds('ds-ph__tool', 359) && !folds('ds-ph__tool', 360),
    `T13 a header folds by the panel's width, never the window's: the kind under a panel of 520, the tools under 360 (queries ${foldAt('ds-ph__kind')} and ${foldAt('ds-ph__tool')} on a content box ${less} less than the panel)`);
  ok(decl('.ds-pn', 'border-radius') === 'var(--r-panel)' && decl('.ds-pn', 'border') === '1px solid var(--line)' && decl('.ds-pn.is-focus', 'border-color') === 'var(--line-2)' && decl('.ds-pn', 'background', /max-width: 640px/) === 'var(--bg0)' && !/container/.test(flat.filter((r) => r.prelude === '.ds-pn').map((r) => r.body).join('')),
    'T13 a panel frame is --bg1 with a --line hairline, --line-2 when focused, frameless --bg0 on the phone, and holds no containment (fixed layers in a panel\'s body stay the window\'s)');
  ok(decl('.ds-strip', 'height') === '44px' && decl('.ds-strip', 'gap') === '6px' && decl('.ds-strip', '--ds-reach') === '3px' && decl('.ds-chip', 'height') === 'var(--h-ctl)' && decl('.ds-chip', 'max-width') === '180px' && decl('.ds-chip', 'border-radius') === 'var(--r-ctl)',
    'T13 the strip is 44 with chips 32 high, 6 apart (reach 3), at most 180 wide, radius 8');
  ok(decl('.ds-nav', 'height') === 'calc(60px + env(safe-area-inset-bottom))' && decl('.ds-nav__it > .ic', 'width') === '20px' && /11px/.test(decl('.ds-nav__it', 'font')) && decl('.ds-nav__it', 'gap') === 'var(--s-1)',
    'T13 the bottom bar is 60 above the safe area: icon 20, label 11, 4 between');
  ok(decl('.ds-rail', 'width') === '56px' && decl('.ds-rail', 'gap') === 'var(--s-1)' && decl('.ds-rail__it', 'width') === '36px' && decl('.ds-rail__it', 'border-radius') === '10px' && decl('.ds-rail__it > .ds-pic', 'width') === '34px' && decl('.ds-rail__it > .ds-pic', 'border-radius') === '9px'
    && decl('.ds-rail__it.is-on::after, .ds-rail__it[aria-current="true"]::after'.split(', ')[0], 'height') === '20px',
    'T13 the rail is 56 with 36 items 4 apart, radius 10, the picture 34 (radius 9) inside, the selected bar 2 × 20');
  ok(['16px|4px', '24px|6px', '36px|10px', '64px|16px'].every((p) => { const [w, r] = p.split('|'); return decl('.ds-pic--' + parseInt(w, 10), 'width') === w && decl('.ds-pic--' + parseInt(w, 10), 'border-radius') === r; }) && decl('.ds-pic', 'background') === 'var(--bg2)' && /var\(--mono\)/.test(decl('.ds-pic', 'font')),
    'T13 a project picture is 16, 24, 36 or 64 (radius 4, 6, 10, 16); its letters mono on --bg2');
  ok(decl('.ds-jump', 'top', /max-width: 640px/) === '0' && decl('.ds-jump', 'bottom', /max-width: 640px/) === '0' && /100dvh/.test(flat.filter((r) => r.inside.some((a) => /max-width: 640px/.test(a)) && r.prelude === '.ds-jump').map((r) => r.body).join(''))
    && decl('.ds-jump__list', 'max-height', /max-width: 640px/) === 'none' && /safe-area-inset-top/.test(decl('.ds-jump', 'padding', /max-width: 640px/)) && /safe-area-inset-bottom/.test(decl('.ds-jump', 'padding', /max-width: 640px/))
    && decl('.ds-jump.is-open', 'animation-name', /max-width: 640px/) === 'ds-sheet-rise' && rsel.includes('.ds-jump.is-open'),
    'T13 on the phone the jump list is a sheet the full height of the screen (dvh), inside the safe areas, its list uncapped; it rises as a sheet, and fades under reduced motion');
  ok(decl('.ds-jump__back', 'display') === 'none' && decl('.ds-jump__back', 'display', /max-width: 640px/) === 'inline-flex' && decl('.ds-jump__esc', 'display', /max-width: 640px/) === 'none'
    && decl('.ds-jump', 'border-radius', /max-width: 640px/) === '0' && /data-ds-close/.test(read('app', 'vendor', 'crundi-ds.js')) && /ds-jump__back/.test(read('app', 'vendor', 'crundi-ds.js')),
    'T13 the phone\'s jump sheet can be closed: a Back button (ds-jump__back, data-ds-close) shows only under 640, the Esc keycap hides there, and the full-height sheet is square at the top');
  ok(decl('.ds-jump', 'width') === '560px' && decl('.ds-jump', 'max-width') === 'calc(100vw - 32px)' && decl('.ds-jump', 'top') === '56px' && decl('.ds-jump__list', 'max-height') === '60vh' && decl('.ds-jump', 'border-radius') === '12px',
    'T13 the jump list is a 560 dialog 12 under the 44 top bar, its list at most 60vh');
  ok(decl('.ds-keys', 'gap') === 'var(--s-3)' && decl('.ds-keys__grp', 'gap') === '6px' && decl('.ds-keys', '--ds-reach') === '3px' && decl('.ds-kbd--key', 'height') === 'var(--h-ctl)',
    'T13 the key tray: keys 32 high, 6 apart in a group, 12 between groups across and down (a wrapped group still reads as one), reach 3');
  ok(decl('.ds-ring__slot', 'width') === '48px' && decl('.ds-ring__slot', 'border-radius') === '12px' && decl('.ds-ring__slot.is-on', 'transform') === 'scale(1.2)' && decl('.ds-ring__mid', 'width') === '36px' && /dashed var\(--t3\)/.test(decl('.ds-ring__mid', 'border')),
    'T13 the hold ring: 48 slots, radius 12, the one under the finger at 1.2, a 36 dashed middle');
  ok(decl('.ds-pill--plan.is-planning > .ds-dot', 'background') === 'var(--cru-listen)' && decl('.ds-pill--plan.is-proposed > .ds-dot', 'background') === 'var(--warn)'
    && decl('.ds-pill--plan.is-executing > .ds-dot', 'background') === 'var(--ok)' && decl('.ds-pill--plan.is-rejected > .ds-dot', 'background') === 'var(--t3)',
    'T13 the plan pill\'s dot keeps today\'s four colours as tokens: planning sky (--cru-listen), proposed --warn, executing --ok, rejected --t3');
  {
    const plans = [...stylePage.slice(stylePage.indexOf('<body')).matchAll(/<(button|span)\b[^>]*class="ds-pill ds-pill--plan (is-[a-z]+)[^"]*"[^>]*>(?:<span class="ds-dot"[^>]*><\/span>)([^<]*)<\/\1>/g)].map((m) => m[2] + ':' + m[1] + ':' + m[3]);
    ok(['is-planning:span:Planning', 'is-proposed:button:Plan', 'is-executing:button:Plan', 'is-rejected:button:Plan'].every((x) => plans.includes(x)) && !plans.some((x) => /^is-planning:button/.test(x)),
      'T13 the style page draws the four: "Planning", a plain pill, and "Plan" as a button for proposed, executing and rejected' + (plans.length ? '' : ': none found'));
  }
  ok(decl('.ds-crop__zoom', 'height') === 'var(--h-pill)' && decl('.ds-crop__zoom:disabled', 'opacity') === '.4', 'T13 the crop\'s zoom range is 24 high (44 on touch, below), at 40% when disabled');
  ok(decl('.ds-rail__st', 'box-shadow') === '0 0 0 2px var(--bg1)', 'T13 a rail item\'s status dot is ringed in the rail\'s --bg1, no dark halo');
  ok(decl('.ds-crop__stage', 'aspect-ratio') === '1 / 1' && decl('.ds-crop__stage', 'height') === 'auto' && decl('.ds-crop__stage', 'max-width') === '100%' && decl('.ds-crop__stage', 'aspect-ratio', /max-width: 640px/) === '1 / 1',
    'T13 the crop stage is square at every width (aspect-ratio 1 / 1, height auto): a narrow column shrinks it both ways, never one (F235)');
  ok(decl('.ds-crop__stage', 'width') === '240px' && decl('.ds-crop__stage', 'touch-action') === 'none' && /var\(--scrim\)/.test(decl('.ds-crop__frame', 'box-shadow')), 'T13 the crop stage is 240, takes the finger, and dims outside its frame with --scrim');
  ok(decl('.ds-conn .ds-dot', 'animation') === 'none' && flat.some((r) => r.inside.includes('@media (max-width: 739px)') && r.prelude === '.ds-conn__t'), 'T13 the connection dot never pulses, and its word goes under 740 (739 or less, as the meter labels)');
  ok(decl('.ds-reconn', 'height') === '2px' && decl('.ds-reconn.is-off', 'background') === 'var(--bad)' && decl('.ds-reconn.is-back', 'background') === 'var(--ok)' && decl('.ds-reconn.is-busy::before', 'width') === '30%' && /forwards/.test(decl('.ds-reconn.is-back', 'animation')),
    'T13 the reconnect line is 2 high: a 30% sweep while reconnecting, still --bad offline, --ok fading once when back');
  const coarse = rules.find((r) => /^@media\s*\(pointer:\s*coarse\)$/.test(r.prelude));
  const csel = coarse ? coarse.rules.flatMap((r) => splitSelectors(r.prelude)) : [];
  ok(['.ds-meters::before', '.ds-chip::before', '.ds-conn::before', '.ds-rail__it::before', '.ds-keys .ds-kbd--key::before'].every((s) => csel.includes(s)), 'T13 on touch the meters, chips, connection, rail items and keys have their 44 areas, rail items and keys kept off their neighbours');
  ok(coarse && coarse.rules.some((r) => r.prelude === '.ds-crop__zoom' && /height:\s*44px/.test(r.body)), 'T13 on touch the crop\'s zoom range is 44 high itself (a range takes no ::before)');

  // Hidden means hidden: one rule, last in the file, at 0,2,0, covering every ds- class; no rule that sets a display
  // (other than none) on a ds- element is more specific than it, so none can win over it.
  const spec = (sel) => {
    let t = sel.replace(/:where\([^()]*\)/g, '');
    let prev;
    do { prev = t; t = t.replace(/:(?:is|not|has)\(([^()]*)\)/g, ' $1'); } while (t !== prev);
    const b = (t.match(/\.[A-Za-z0-9_-]+/g) || []).length + (t.match(/\[[^\]]*\]/g) || []).length + (t.match(/(?<!:):(?!:)[A-Za-z-]+/g) || []).length;
    const c = (t.replace(/\[[^\]]*\]|\.[A-Za-z0-9_-]+|::?[A-Za-z-]+/g, ' ').match(/[A-Za-z][A-Za-z0-9-]*/g) || []).length;
    return [b, c];
  };
  const styleRules = flat.filter((r) => !r.prelude.startsWith('@') && !r.inside.some((a) => a.startsWith('@keyframes')));
  const last = styleRules[styleRules.length - 1];
  const hiddenOk = last && last.inside.length === 0 && last.prelude === '[class^="ds-"][hidden], [class*=" ds-"][hidden]' && /display:\s*none/.test(last.body);
  const outrank = styleRules.filter((r) => /(?:^|[;\s])display:\s*(?!none)[a-z-]+/.test(r.body))
    .flatMap((r) => splitSelectors(r.prelude)).filter((sel) => { const [b, c] = spec(sel.replace(/::[a-z-]+$/, '')); return b > 2 || (b === 2 && c > 0); });
  const shown = [...new Set(styleRules.filter((r) => /(?:^|[;\s])display:\s*(?!none)[a-z-]+/.test(r.body)).flatMap((r) => [...r.prelude.matchAll(/\.(ds-[a-z0-9_-]+)/g)].map((m) => m[1])))];
  ok(hiddenOk && outrank.length === 0 && shown.length > 40,
    `T13 hidden means hidden: one rule last in the file covers every ds- class (${shown.length} of them set a display), and no display rule outranks it` + (outrank.length ? ': ' + outrank.join(' | ') : ''));
  ok(spec('.ds-meter--compact .ds-meter__s').join() === '2,0' && spec('.ds-kbd:is(button)').join() === '1,1' && spec('[class^="ds-"][hidden]').join() === '2,0', 'T13 (the specificity the row above counts: 2,0 for two classes, 1,1 for a class and an element)');

  // UAT round 1 (F156, F165, F166, F174, F175, F155, F194, F167).
  ok(decl('.ds-jump__it', 'min-height', /max-width: 640px/) === '44px' && decl('.ds-jump__t', 'font-size', /max-width: 640px/) === '14px',
    'T13 phone jump rows are at least 44 high, the title at 14 (on touch every ds-mi is 44 already)');
  ok(decl('.ds-mi__value', 'min-height') === '19.5px' && decl('.ds-mi__value', 'line-height') === '19.5px',
    'T13 an item\'s value or submenu chevron stands in a box as high as the title\'s line, so it is centred on it');
  ok(decl('.ds-pic', 'box-shadow') === 'inset 0 0 0 1px var(--line)' && decl('.ds-pic:has(> .ds-pic__img)', 'box-shadow') === 'none' && decl('.ds-rail__it > .ds-pic', 'box-shadow') === 'none',
    'T13 a letters tile has a --line hairline, so it shows on --bg2 menus and sheets; a picture, and a rail item\'s own tile, have none');
  ok(['.ds-menu:focus', '.ds-sheet:focus', '.ds-jump:focus'].every((sel) => decl(sel, 'outline') === 'none'), 'T13 a menu, sheet or jump dialog holding focus itself draws no ring');
  ok(decl('.ds-jump__it > .ic', 'width') === '16px' && decl('.ds-jump__it > .ic', 'height') === '16px', 'T13 a jump row\'s icon sits in a 16 box, as a project\'s picture, so every title starts on one line (F288)');
  {
    // Key tokens only, so a reformat or a rename of a local does not fail these (the behaviour is checked in a
    // browser in the review; see docs/build/redesign-2.md, As built: UAT round 1).
    const v = read('app', 'vendor', 'crundi-ds.js');
    const fn = (name) => { const i = v.indexOf('function ' + name + '('); return i < 0 ? '' : v.slice(i, v.indexOf('\n  }\n', i)); };
    const om = fn('openMenu'), os = fn('openSheet'), fi = fn('focusInto');
    ok(/focusInto\(\s*menu\b/.test(om) && /focusInto\(\s*sheet\b/.test(os) && /\.keyboard\b/.test(fi) && /\.focus\(/.test(fi) && /tabindex/.test(fi)
      && /'keydown'[\s\S]{0,80}=\s*true/.test(v) && /'pointerdown'[\s\S]{0,80}=\s*false/.test(v),
      'T13 a menu or sheet opened by a pointer or a tap puts focus on itself (no ring on the first item); from the keyboard the first item takes it');
    const jp = fn('jump');
    ok(/dialog\.addEventListener\(\s*'keydown'/.test(jp) && !/field\.addEventListener\(\s*'keydown'/.test(jp) && /tabindex/.test(jp),
      'T13 the jump list\'s keys are the dialog\'s: Esc closes it wherever focus is inside');
    ok(/\.pic\b/.test(jp) && jp.includes('ds-pic ds-pic--16') && /'error'/.test(jp), 'T13 a jump item can carry a project\'s picture (pic: { icon, letters }) as ds-pic--16, the letters standing in when the picture fails');
    ok(/\bbeside\b/.test(fn('place')) && /\bbeside\b/.test(om), 'T13 a menu can open beside its trigger (beside: true), as a rail item\'s project menu');
  }
  {
    const page = stylePage.slice(stylePage.indexOf('id="c-meters"'), stylePage.indexOf('id="c-panel"'));
    const row = page.slice(page.indexOf('Under an hour'), page.indexOf('No reset known'));
    ok(/class="ds-meter__r">42m<\/span>/.test(row), 'T13 /dev/style draws the "Under an hour" meter with its reset, 42m');
    const jumpSec = stylePage.slice(stylePage.indexOf('id="c-jump"'));
    ok(/class="ds-pic ds-pic--16" aria-hidden="true">RE<\/span>/.test(jumpSec) && /class="ds-pic ds-pic--16" aria-hidden="true"><img class="ds-pic__img" alt="" src="\/assets\/icon_128x128\.png">/.test(jumpSec),
      'T13 /dev/style\'s jump list draws projects by their own picture or letters');
  }

  // The shell's stylesheet and icons (part D2).
  ok(main.includes(DS_CSS + '\n' + SHELL_CSS) && main.split(SHELL_CSS).length === 2 && !chatWith.includes('.shl-'), 'T13 the main page carries the shell\'s stylesheet once, right after the design system\'s; the compact chat page does not');
  const shell = noComments(SHELL_CSS);
  const shellBad = flatRules(parseCss(SHELL_CSS)).filter((r) => !r.prelude.startsWith('@')).flatMap((r) => splitSelectors(r.prelude)).filter((sel) => !/^\.(shl-|ds(?![A-Za-z0-9_]))/.test(sel));
  ok(shellBad.length === 0 && !shell.includes(':root') && !shell.includes('!important') && !/\binfinite\b/.test(shell) && !/--(topbar-height|sidebar-width)/.test(shell),
    'T13 shell.css: selectors start with .shl- or .ds, no :root, no important flag, no endless animation, no old layout sizes' + (shellBad.length ? ': ' + shellBad.slice(0, 4).join(' | ') : ''));
  // Cru's frames (phase 5, 3.2 to 3.4): floating with the one large shadow, docked on --bg1, the phone's Back.
  const rule = (sel) => flatRules(parseCss(SHELL_CSS)).filter((r) => splitSelectors(r.prelude).includes(sel)).map((r) => r.body).join(';');
  ok(/box-shadow:\s*var\(--shadow-cru\)/.test(rule('.shl-cru-float')) && /background:\s*var\(--bg1\)/.test(rule('.shl-cru-dock')) && /inset:\s*0/.test(rule('.shl-cru-phone')) && /width:\s*40px/.test(rule('.shl-cru-back')),
    'T13 shell.css has Cru\'s frames: shl-cru-float (--shadow-cru), shl-cru-dock (--bg1), shl-cru-phone and its Back');
  const lacking = SHELL_ICONS.filter((n) => !icons[n]);
  ok(lacking.length === 0, 'T13 ICON_PATHS has every icon the shell draws (2.3)' + (lacking.length ? ': ' + lacking.join(', ') : ''));
  const extra = JSON.parse(read('android', 'tools', 'icons-extra.json'));
  const differ = SHELL_ICONS.filter((n) => extra[n] && extra[n] !== icons[n] && n !== 'heartbeat');
  ok(differ.length === 0, 'T13 and draws them as Android\'s extra set did, so the two clients keep one drawing' + (differ.length ? ': ' + differ.join(', ') : ''));
}

// ─── T14: the chat panel's components (phase 3) ─────────────────────────
{
  const rules = parseCss(DS_COMPONENT_CSS);
  const flat = flatRules(rules);
  const decl = (sel, prop, inside = null) => {
    const r = flat.find((x) => (inside ? x.inside.some((a) => inside.test(a)) : x.inside.length === 0) && splitSelectors(x.prelude).includes(sel) && new RegExp('(^|[;\\s])' + prop + '\\s*:').test(x.body));
    const m = r && new RegExp('(?:^|[;\\s])' + prop + '\\s*:\\s*([^;]+)').exec(r.body);
    return m ? m[1].trim() : '';
  };
  const phone = /max-width:\s*640px/;

  ok(decl('.ds-row--2', 'height') === '48px' && decl('.ds-row--2', 'height', phone) === '56px' && decl('.ds-row__main', 'border-radius') === '6px' && decl('.ds-row__main', 'padding') === '0 var(--s-2)'
    && decl('.ds-row__main', 'grid-template-columns') === '12px minmax(0, 1fr) auto auto' && decl('.ds-row__st', 'width') === '12px' && decl('.ds-row__main > .ds-row__name', 'font-weight') === '500'
    && /12px\/1\.5 var\(--mono\)/.test(decl('.ds-row__time', 'font')) && decl('.ds-row__time', 'color') === 'var(--t2)' && decl('.ds-row__main > .ds-row__chev', 'width') === '13px' && decl('.ds-row__main > .ds-row__chev', 'color') === 'var(--t3)'
    && decl('.ds-row__main:hover', 'background', /hover: hover/) === 'var(--bg3)',
    'T14 the two-line row: 48 high (56 on the phone), radius 6, padding 0 8, a 12 status slot, the name 500 over the sub, the time mono 12 --t2, a 13 --t3 chevron, --bg3 on the open part only');
  ok(decl('.ds-sheet__row--2', 'min-height') === '56px' && decl('.ds-sheet__body', 'font-size') === '14px' && decl('.ds-sheet__body', 'font-weight') === '500'
    && decl('.ds-sheet__desc', 'font-size') === '12.5px' && decl('.ds-sheet__desc', 'color') === 'var(--t2)' && decl('.ds-sheet__desc', '-webkit-line-clamp') === '2'
    && decl('.ds-sheet__row > .ds-sheet__tick', 'width') === '14px' && decl('.ds-sheet__row > .ds-sheet__tick', 'visibility') === 'hidden'
    && decl('.ds-sheet__row[aria-checked="true"] > .ds-sheet__tick', 'visibility') === 'visible' && decl('.ds-sheet__row[aria-disabled="true"]', 'color') === 'var(--t3)',
    'T14 a sheet row with a description: 56, the title 14/500 over 12.5 --t2 (two lines), the 14 tick in its 16 column shown when checked, greyed when unavailable');
  ok(decl('.ds-sheet__sep', 'height') === '1px' && decl('.ds-sheet__sep', 'margin') === 'var(--s-1) 0' && decl('.ds-sheet__sep', 'background') === 'var(--line)'
    && decl('.ds-sheet__grp', 'font-size') === '12px' && decl('.ds-sheet__grp', 'color') === 'var(--t3)' && decl('.ds-sheet__note', 'font-size') === '12.5px' && decl('.ds-sheet__note', 'color') === 'var(--t2)',
    'T14 the sheet\'s separator, group label and closing note');
  ok(decl('.ds-pop', 'border-radius') === '12px' && decl('.ds-pop', 'padding') === '6px' && decl('.ds-pop', 'min-width') === '240px' && decl('.ds-pop', 'max-width') === 'min(392px, calc(100vw - 16px))'
    && decl('.ds-pop', 'background') === 'var(--bg2)' && decl('.ds-pop', 'border') === '1px solid var(--line-2)' && decl('.ds-pop', 'box-shadow') === 'var(--shadow-float)'
    && decl('.ds-pop', 'z-index') === decl('.ds-menu', 'z-index') && decl('.ds-pop.is-open', 'animation') === 'ds-rise var(--t-enter) var(--ease)'
    && decl('.ds-pop--sheet', 'border-radius') === 'var(--r-sheet) var(--r-sheet) 0 0' && decl('.ds-pop--sheet', 'z-index') === decl('.ds-sheet', 'z-index') && decl('.ds-pop--sheet.is-open', 'animation-name') === 'ds-sheet-rise',
    'T14 the popover: the menu\'s surface (--bg2, --line-2, radius 12, 6 padding, the shadow, min 240, max 392), its rise; on a phone the sheet\'s place, radius and rise');
  ok(decl('.ds-ctx__bar', 'width') === '40px' && decl('.ds-ctx__bar', 'height') === '4px' && decl('.ds-ctx__bar', 'border-radius') === '2px' && decl('.ds-ctx__bar', 'background') === 'var(--bg3)'
    && decl('.ds-ctx--long > .ds-ctx__bar', 'width') === '48px' && decl('.ds-ctx__fill', 'background') === 'var(--t2)' && decl('.ds-ctx.is-heavy .ds-ctx__fill', 'background') === 'var(--warn)'
    && decl('.ds-ctx__tick', 'width') === '2px' && decl('.ds-ctx__tick', 'height') === '10px' && decl('.ds-ctx__tick', 'background') === 'var(--t2)' && /12px\/1 var\(--mono\)/.test(decl('.ds-ctx', 'font')) && decl('.ds-ctx', 'color') === 'var(--t3)',
    'T14 the context meter: a 40 × 4 bar (48 long) on --bg3, the fill --t2 (--warn past 100k), a 2 × 10 --t2 tick, mono 12 --t3');
  ok(decl('.ds-keys-tg', 'height') === 'var(--h-sm)' && decl('.ds-keys-tg', 'padding') === '0 var(--s-2)' && /12px\/1 var\(--sans\)/.test(decl('.ds-keys-tg', 'font')) && decl('.ds-keys-tg', 'color') === 'var(--t3)'
    && decl('.ds-keys-tg:hover', 'background', /hover: hover/) === 'var(--bg3)',
    'T14 the send-key toggle: 28 high, padding 0 8, 12 --t3, --bg3 on hover');
  ok(decl('.ds-wait', 'height') === 'var(--h-sm)' && decl('.ds-wait', 'width') === '100%' && decl('.ds-wait', 'background') === 'none' && decl('.ds-wait', 'color') === 'var(--warn)' && /^500 14px/.test(decl('.ds-wait', 'font'))
    && decl('.ds-wait__ring', 'width') === '16px' && /color-mix\(in srgb, var\(--warn\) 40%, transparent\)/.test(decl('.ds-wait__ring', 'border')) && decl('.ds-wait__words', 'text-overflow') === 'ellipsis'
    && decl('.ds-wait:hover .ds-wait__words', 'text-decoration', /hover: hover/) === 'underline',
    'T14 the wait line: the composer\'s width, 28 high, no fill, a 16 ring of --warn at 40%, 14/500 --warn on one line, underlined on hover');
  ok(decl('.ds-alert', 'background') === 'var(--bad-dim)' && decl('.ds-alert', 'border-radius') === 'var(--r-ctl)' && decl('.ds-alert', 'padding') === '6px var(--s-2)' && decl('.ds-alert', 'touch-action') === 'pan-y'
    && decl('.ds-alert > .ds-alert__ic', 'width') === '14px' && decl('.ds-alert > .ds-alert__ic', 'color') === 'var(--bad)' && decl('.ds-alert__t', 'font-size') === '12.5px' && decl('.ds-alert__t', '-webkit-line-clamp') === '2',
    'T14 the alert line: --bad-dim, radius 8, padding 6 8, a 14 --bad triangle, 12.5 words on two lines at most; a sideways drag is the page\'s to see (pan-y)');
  ok(decl('.ds-pull', 'height') === '40px' && decl('.ds-pull__ring', 'width') === '20px' && decl('.ds-pull__ring > .ic', 'width') === '12px' && decl('.ds-pull__arc', 'stroke') === 'var(--accent)'
    && decl('.ds-pull__arc', 'stroke-dashoffset') === 'calc(1 - var(--ds-pull))' && decl('.ds-pull__t', 'color') === 'var(--t2)',
    'T14 the pull hint: 40 high, a 20 ring round a 12 icon, its arc --accent drawn to --ds-pull');
  ok(decl('.ds-rec', 'height') === '40px' && decl('.ds-rec__dot', 'width') === '8px' && decl('.ds-rec__dot', 'background') === 'var(--bad)' && !/animation/.test(flat.filter((r) => /\.ds-rec(?![\w-]*onn)/.test(r.prelude)).map((r) => r.body).join(''))
    && decl('.ds-rec__bar', 'width') === '2px' && decl('.ds-rec__bar', 'height') === '16px' && decl('.ds-rec__bar', 'transform') === 'scaleY(var(--ds-lv, .25))' && decl('.ds-rec__words', 'color') === 'var(--t2)',
    'T14 the recorder: 40 high, a still 8 --bad dot, bars 2 wide from 4 to 16 by the level (no animation of its own)');
  ok(decl('.ds-chic--13', 'width') === '13px' && decl('.ds-chic--15', 'width') === '15px' && decl('.ds-chic--20', 'width') === '20px' && decl('.ds-chic', 'color') === 'inherit',
    'T14 a chat icon is 13, 15 or 20, in the text\'s own colour');
  const contRules = rules.filter((r) => /^@container cc-bar/.test(r.prelude));
  ok(decl('.ds-composer', 'container') === 'cc-bar / inline-size'
    && contRules.some((r) => /\(max-width: 569px\)/.test(r.prelude) && /\.ds-composer__bar > \.ds-keys-tg \{ display: none; \}/.test(r.body))
    && contRules.some((r) => /\(max-width: 483px\)/.test(r.prelude) && /\.ds-composer__bar > \.ds-ctx \{ display: none; \}/.test(r.body)),
    'T14 the composer is the container its bar folds against: under 588 the send-key toggle goes, under 502 the context meter (each C − 19: the query measures the content box, 18 narrower, F1)');
  const coarse = rules.find((r) => /^@media\s*\(pointer:\s*coarse\)$/.test(r.prelude));
  ok(!!coarse && /\.ds-keys-tg::before/.test(coarse.body) && /\.ds-wait::before/.test(coarse.body), 'T14 on touch the send-key toggle and the wait line take a 44 high area');

  // The chat's own stylesheets (part S0 moves them out of claude-chat.js): they add no endless animation of their own.
  // Today's loops in them are listed by name, for W1 and W3 to remove (D16, D18, 2.8); the list only shrinks.
  const CHAT_CSS_FILES = ['chat-log.css', 'chat-composer.css', 'chat-agents.css'].filter((n) => existsSync(join(root, 'src', 'design-system', n)));
  const TODAYS_CHAT_LOOPS = ['cc-blink', 'cc-shimmer', 'cc-spin', 'cc-jump-nudge', 'cc-mic-pulse', 'cc-rec-blink'];
  const chatLoops = CHAT_CSS_FILES.flatMap((n) => flatRules(parseCss(read('src', 'design-system', n))).filter((r) => !r.prelude.startsWith('@') && /animation[^;]*\binfinite\b/.test(r.body))
    .map((r) => (/animation[^;]*?\b((?:cc|ds)-[\w-]+)/.exec(r.body) || [])[1] || r.prelude));
  const newLoops = chatLoops.filter((x) => !TODAYS_CHAT_LOOPS.includes(x) && x !== 'ds-live' && x !== 'ds-spin');
  ok(newLoops.length === 0, 'T14 the chat\'s stylesheets add no endless animation but the live dot and the spinner'
    + (CHAT_CSS_FILES.length ? ' (' + CHAT_CSS_FILES.length + ' files; today\'s still to go: ' + ([...new Set(chatLoops.filter((x) => TODAYS_CHAT_LOOPS.includes(x)))].join(', ') || 'none') + ')' : ' (not moved out of claude-chat.js yet)')
    + (newLoops.length ? ': ' + newLoops.join(', ') : ''));

  const vendor = read('app', 'vendor', 'crundi-ds.js');
  ok(['ic', 'chatIcon', 'dayLabel', 'lineDiff', 'uploadError', 'ctx', 'pullHint', 'openPop', 'closePop', 'popOpen'].every((f) => new RegExp('\\b' + f + ': ' + f + '\\b|\\b' + f + ': function').test(vendor))
    && /data-ds-pop/.test(vendor) && !/setInterval\s*\(|requestAnimationFrame\s*\(/.test(vendor),
    'T14 the shared script offers phase 3\'s calls (and data-ds-pop), still on no clock');
  // The pure ones against their fixtures, in a script of their own, as Android's tests read the same files.
  const shared = spawnSync(process.execPath, [join(root, 'scripts', 'test-chat-shared.mjs')], { encoding: 'utf8' });
  if (shared.status !== 0) process.stdout.write(shared.stdout + shared.stderr);
  ok(shared.status === 0, 'T14 scripts/test-chat-shared.mjs passes: dayLabel, lineDiff and uploadError against their fixtures, the icons, the meter and the popover');

  // The style page's Chat section.
  const body = stylePage.slice(stylePage.indexOf('<body'));
  ok(/id="chat"/.test(body) && ['c-row2', 'c-pop', 'c-sheetrow2', 'c-ctx', 'c-keys', 'c-wait', 'c-alert', 'c-pull', 'c-rec', 'c-chic'].every((id) => body.includes('id="' + id + '"'))
    && body.includes('title="Context: 136.0k of 1M, auto-compact at 400k"') && /data-ds-pop="dsp-pop-agents"/.test(body) && /<div class="ds ds-pop" role="dialog" id="dsp-pop-agents"/.test(body),
    'T14 the style page has a Chat section with every new component, its meters drawn by CrundiDS.ctx, and a live popover');
}

// ─── T15: phase 6, the widget kit and the widget frames ─────────────────
{
  // The kit's alias block (docs/build/redesign-6.md 1.1, D2): the first rule of kit.css, in the frame only.
  const KIT_ALIAS = {
    '--accent': '#8b8ef5', '--mono': '"Geist Mono", ui-monospace, "Cascadia Code", monospace',
    '--bg-primary': 'var(--bg0)', '--bg-secondary': 'var(--bg1)', '--bg-tertiary': 'var(--bg2)', '--bg-card': 'var(--bg2)', '--bg-hover': 'var(--bg3)',
    '--border': 'var(--line-2)', '--border-subtle': 'var(--line)',
    '--text-primary': 'var(--t1)', '--text-secondary': 'var(--t2)', '--text-muted': 'var(--t3)',
    '--green': 'var(--ok)', '--yellow': 'var(--warn)', '--red': 'var(--bad)', '--green-dim': 'var(--ok-dim)', '--yellow-dim': 'var(--warn-dim)', '--red-dim': 'var(--bad-dim)',
    '--radius': 'var(--r-card)', '--radius-sm': 'var(--r-ctl)',
    '--shadow-sm': 'none', '--shadow-md': 'var(--shadow-float)', '--shadow-lg': 'var(--shadow-float)',
    '--ring': '0 0 0 2px var(--accent)', '--glow': 'none',
    '--accent-hover': 'var(--accent)', '--accent-deep': 'var(--brand-2)', '--amber': 'var(--brand-warm)', '--accent-dim': 'rgba(139,142,245,.14)', '--accent-grad': 'var(--t2)', '--surface-hi': 'none', '--sky': 'var(--cru-listen)',
    '--bg-primary-rgb': '14,15,17',
  };
  // Every class of the kit at the base commit (ac39f817), so no widget made before phase 6 loses one.
  const KIT_CLASSES = ['c-accent', 'c-badge', 'c-btn', 'c-card', 'c-chart', 'c-chart-box', 'c-chip-label', 'c-chip-meter', 'c-chip-spark', 'c-delta', 'c-divider',
    'c-donut', 'c-dot', 'c-empty', 'c-err', 'c-error', 'c-faint', 'c-grid', 'c-grow', 'c-h', 'c-hbar', 'c-hbar-l', 'c-hbar-t', 'c-hbar-v', 'c-hbars', 'c-hide-narrow',
    'c-ic', 'c-info', 'c-input', 'c-item', 'c-kv', 'c-legend', 'c-list', 'c-log', 'c-mono', 'c-muted', 'c-num', 'c-ok', 'c-only-narrow', 'c-progress', 'c-row',
    'c-scroll', 'c-skel', 'c-small', 'c-spin', 'c-stack', 'c-stat', 'c-stat-label', 'c-stat-sub', 'c-stat-value', 'c-step', 'c-step-mark', 'c-steps', 'c-swatch',
    'c-tab', 'c-table', 'c-table-wrap', 'c-tabs', 'c-title', 'c-truncate', 'c-warn'];
  // And the modifiers the guide teaches with them.
  const KIT_MODIFIERS = { 'c-btn': ['primary', 'ghost', 'danger', 'small', 'block'], 'c-badge': ['ok', 'warn', 'err', 'info', 'accent'], 'c-dot': ['ok', 'warn', 'err', 'info', 'accent', 'pulse'],
    'c-progress': ['ok', 'warn', 'err', 'thick'], 'c-chip-meter': ['ok', 'warn', 'err'], 'c-step': ['done', 'active', 'failed'], 'c-card': ['flush'], 'c-stack': ['tight'],
    'c-row': ['wrap', 'between', 'top'], 'c-grid': ['wide', 'two'], 'c-delta': ['up', 'down'], 'c-tab': ['active'], 'c-chart-box': ['small'] };

  const kitRaw = read('src', 'widget-runtime', 'kit.css');
  const kit = noComments(kitRaw);
  const kitRules = flatRules(parseCss(kitRaw));
  const first = kitRules.find((r) => !r.prelude.startsWith('@'));
  const alias = first && first.prelude.trim() === ':root' ? readTokens(':root {' + first.body + '}') : {};
  const aliasWrong = Object.keys(KIT_ALIAS).filter((k) => alias[k] !== KIT_ALIAS[k]);
  const aliasExtra = Object.keys(alias).filter((k) => !(k in KIT_ALIAS));
  ok(!!first && first.prelude.trim() === ':root' && kit.trimStart().startsWith(':root'), 'T15 kit.css opens with its :root alias block');
  ok(aliasWrong.length === 0 && aliasExtra.length === 0, 'T15 the block gives --accent and --mono their new values and maps every old name as the design system says' + (aliasWrong.length ? ': ' + aliasWrong.map((k) => `${k} is "${alias[k]}"`).join(', ') : '') + (aliasExtra.length ? '; extra ' + aliasExtra.join(', ') : ''));
  ok(kitRules.filter((r) => /(^|,)\s*:root\s*(,|$)/.test(r.prelude)).length === 1, 'T15 and it is the kit\'s only :root rule');
  const OLD_ONLY = Object.keys(KIT_ALIAS).concat(Object.keys(OLD)).filter((k) => k !== '--accent' && k !== '--mono');
  const reads = (body) => [...body.matchAll(/var\(\s*(--[A-Za-z0-9-]+)/g)].map((m) => m[1]);
  const oldReads = kitRules.filter((r) => r !== first).flatMap((r) => reads(r.body).filter((n) => OLD_ONLY.includes(n)).map((n) => r.prelude.trim() + ' reads ' + n));
  ok(oldReads.length === 0, 'T15 no other rule of the kit reads an old name' + (oldReads.length ? ': ' + [...new Set(oldReads)].slice(0, 6).join(' | ') : ''));
  const known = new Set([...Object.keys(NEW), ...Object.keys(KIT_ALIAS)]);
  const unknownKit = [...new Set(kitRules.flatMap((r) => reads(r.body)))].filter((n) => !known.has(n));
  ok(unknownKit.length === 0, 'T15 every name the kit reads is a token the frame has' + (unknownKit.length ? ': ' + unknownKit.join(', ') : ''));
  const lostKit = KIT_CLASSES.filter((c) => !new RegExp('\\.' + c + '(?![A-Za-z0-9_-])').test(kit));
  ok(lostKit.length === 0, `T15 every class of the kit before phase 6 (${KIT_CLASSES.length}) is still there` + (lostKit.length ? ': ' + lostKit.join(', ') : ''));
  const lostMod = Object.entries(KIT_MODIFIERS).flatMap(([c, mods]) => mods.filter((m) => !new RegExp('\\.' + c + '\\.' + m + '(?![A-Za-z0-9_-])').test(kit)).map((m) => c + '.' + m));
  ok(lostMod.length === 0, 'T15 and every modifier the guide teaches' + (lostMod.length ? ': ' + lostMod.join(', ') : ''));
  ok(!/text-transform\s*:\s*uppercase/.test(kit), 'T15 nothing in the kit is in capitals');
  const kdecl = (sel, prop) => kitRules.filter((r) => splitSelectors(r.prelude).includes(sel)).map((r) => new RegExp('(?:^|[;\\s])' + prop + '\\s*:\\s*([^;]+)').exec(r.body)).filter(Boolean).map((m) => m[1].trim());
  ok(['.c-h', '.c-stat-label', '.c-table th'].every((sel) => kdecl(sel, 'letter-spacing').length === 0), 'T15 c-h, c-stat-label and c-table th have no tracking');
  ok(kdecl('.c-skel', 'animation').length === 0 && !/@keyframes c-skel/.test(kit) && !/sweep/.test(kit), 'T15 c-skel is still: no animation, no sweep');
  const weights = [...kit.matchAll(/font-weight\s*:\s*(\d+)/g)].map((m) => m[1]);
  ok(weights.length > 0 && weights.every((w) => w === '400' || w === '500'), 'T15 the kit uses two weights, 400 and 500' + (weights.some((w) => w !== '400' && w !== '500') ? ': ' + [...new Set(weights)].join(', ') : ''));
  ok(kdecl('.c-h', 'font-size')[0] === '12px' && kdecl('.c-h', 'color')[0] === 'var(--t3)' && kdecl('.c-title', 'font-size')[0] === '15px' && kdecl('.c-title', 'font-weight')[0] === '500',
    'T15 c-h is 12/400 --t3, c-title 15/500');
  ok(kdecl('.c-card', 'background')[0] === 'var(--bg2)' && kdecl('.c-card', 'border')[0] === '1px solid var(--line)' && kdecl('.c-card', 'border-radius')[0] === 'var(--r-card)' && kdecl('.c-card', 'box-shadow').length === 0,
    'T15 c-card is --bg2, a --line hairline, radius 12, no shadow');
  ok(kdecl('.c-btn', 'height')[0] === '32px' && kdecl('.c-btn', 'border-radius')[0] === 'var(--r-ctl)' && kdecl('.c-btn.primary', 'background')[0] === 'var(--t1)' && kdecl('.c-btn.primary', 'color')[0] === 'var(--bg0)' && kdecl('.c-btn.primary:hover', 'background')[0] === '#fff',
    'T15 c-btn is 32, radius 8; primary the off-white fill, #fff on hover, never indigo');
  const focusRules = kitRules.filter((r) => /:focus-visible/.test(r.prelude));
  ok(focusRules.length > 0 && focusRules.every((r) => /outline:\s*2px solid var\(--accent\)/.test(r.body) && /outline-offset:\s*2px/.test(r.body) && !/box-shadow/.test(r.body)), 'T15 focus is the 2 px --accent outline, 2 away, never a shadow ring');
  ok(kdecl('.c-dot', 'width')[0] === '6px' && kdecl('.c-progress', 'height')[0] === '4px' && kdecl('.c-progress > span', 'background')[0] === 'var(--t2)' && kdecl('.c-chip-meter > span', 'background')[0] === 'var(--t2)',
    'T15 c-dot is 6; c-progress 4 and c-chip-meter neutral (--t2 on --bg3)');
  ok(/@media \(prefers-reduced-motion: reduce\) \{[^}]*\.c-dot\.pulse[^}]*\{\s*animation: none;/.test(kit), 'T15 the live dot\'s pulse stops under reduced motion');
  ok(/html\[data-platform="mobile"\] \.c-btn \{[^}]*min-height: 44px/.test(kit) && /html\[data-platform="mobile"\] \.c-input \{[^}]*min-height: 44px/.test(kit), 'T15 on a phone the kit\'s buttons and fields keep their 44 targets');
  ok(!/https?:\/\//.test(kit) && !/@import/.test(kit), 'T15 the kit loads nothing from anywhere');

  // widgets.css (1.2): the frames, inert outside the classes it names.
  ok(main.split(WIDGETS_CSS).length === 2 && main.indexOf(WIDGETS_CSS) > main.indexOf(CHAT_CSS_TEXT) && main.indexOf(WIDGETS_CSS) < main.indexOf('</style>'), 'T15 the main page carries WIDGETS_CSS once, after the chat\'s stylesheet');
  ok(/\$\{CHAT_CSS\}\n\$\{WIDGETS_CSS\}\n/.test(source), 'T15 written right after ${CHAT_CSS} in the page\'s source');
  const wRules = parseCss(WIDGETS_CSS);
  const wBad = [];
  for (const r of flatRules(wRules)) {
    if (r.prelude.startsWith('@')) { wBad.push(r.prelude + ' (no keyframes or other at-rule bodies)'); continue; }
    for (const sel of splitSelectors(r.prelude)) {
      if (!/^\.wf-/.test(sel) && !/^\.ds(?![A-Za-z0-9_])/.test(sel) && !/^\.ds-/.test(sel)) wBad.push(sel + ' (does not start with .wf-, .ds or .ds-)');
      else if (compounds(sel).some((c) => !c.startsWith('.') && !c.startsWith(':'))) wBad.push(sel + ' (a bare element)');
    }
  }
  ok(wBad.length === 0, 'T15 every selector of widgets.css starts with .wf- (or .ds), and none names an element' + (wBad.length ? ': ' + wBad.slice(0, 6).join(' | ') : ''));
  const wAt = []; const collectAt = (list) => { for (const r of list) { if (r.prelude.startsWith('@')) wAt.push(r.prelude); if (r.rules) collectAt(r.rules); } }; collectAt(wRules);
  ok(wAt.every((a) => /^@(media|supports|container)\b/.test(a)), 'T15 widgets.css has no keyframes: a frame never loops' + (wAt.some((a) => !/^@(media|supports|container)\b/.test(a)) ? ': ' + wAt.join(' | ') : ''));
  ok(!WIDGETS_CSS.includes(':root') && !WIDGETS_CSS.includes('!important') && !/@font-face|url\(/.test(WIDGETS_CSS), 'T15 no token block, no important flag, no font or url in it');
  const wcss = noComments(WIDGETS_CSS);
  const WF = ['wf-card', 'wf-card--dock', 'wf-card--inline', 'wf-card--pop', 'wf-card--side', 'wf-head', 'wf-head__ic', 'wf-head__t', 'wf-head__meta', 'wf-head__tools',
    'wf-body', 'wf-frame', 'wf-collapsed', 'wf-alert', 'wf-chip', 'wf-chip__dot', 'wf-chip__l', 'wf-chip__v', 'wf-chip__face', 'wf-tab', 'wf-tab__list', 'wf-tab__bar', 'wf-tab__stage', 'wf-pick'];
  const wMissing = WF.filter((c) => !new RegExp('\\.' + c + '(?![A-Za-z0-9_-])').test(wcss));
  ok(wMissing.length === 0, `T15 it defines every frame class of section 1.2 (${WF.length})` + (wMissing.length ? ': ' + wMissing.join(', ') : ''));
  const wKnown = new Set([...Object.keys(NEW), ...Object.keys(SCOPE), '--accent', '--mono', '--shl-top', '--ds-reach']);
  const wUnknown = [...new Set(flatRules(wRules).flatMap((r) => reads(r.body)))].filter((n) => !wKnown.has(n));
  const wOld = [...new Set(flatRules(wRules).flatMap((r) => reads(r.body)))].filter((n) => n in OLD && n !== '--accent' && n !== '--mono');
  ok(wUnknown.length === 0 && wOld.length === 0, 'T15 the frames read only the new names' + (wUnknown.length ? ': unknown ' + wUnknown.join(', ') : '') + (wOld.length ? ': old ' + wOld.join(', ') : ''));
  const wdecl = (sel, prop) => { const r = flatRules(wRules).find((x) => x.inside.length === 0 && splitSelectors(x.prelude).includes(sel) && new RegExp('(^|[;\\s])' + prop + '\\s*:').test(x.body)); const m = r && new RegExp('(?:^|[;\\s])' + prop + '\\s*:\\s*([^;]+)').exec(r.body); return m ? m[1].trim() : ''; };
  ok(wdecl('.wf-card', 'background') === 'var(--bg2)' && wdecl('.wf-card', 'border') === '1px solid var(--line)' && wdecl('.wf-card', 'border-radius') === 'var(--r-card)', 'T15 the card frame is --bg2, a --line hairline, radius 12');
  ok(wdecl('.wf-head', 'height') === '36px' && wdecl('.wf-head', 'padding') === '0 var(--s-1) 0 var(--s-3)' && wdecl('.wf-head__ic', 'width') === '14px' && /500 13px/.test(wdecl('.wf-head__t', 'font')) && /12px\/1\.5 var\(--mono\)/.test(wdecl('.wf-head__meta', 'font')),
    'T15 the header is 36, 0 4 0 12; the icon 14, the title 13/500, the meta 12 mono');
  ok(wdecl('.wf-chip', 'height') === 'var(--h-sm)' && wdecl('.wf-chip', 'max-width') === '260px' && wdecl('.wf-chip', 'padding') === '0 10px' && wdecl('.wf-chip', 'border-radius') === 'var(--r-ctl)' && wdecl('.wf-chip__face', 'height') === '24px',
    'T15 the chip is 28, padding 0 10, radius 8, up to 260; a face 24 high');
  ok(wdecl('.wf-card--inline', 'max-width') === '460px' && wdecl('.wf-card--pop', 'width') === 'min(440px, calc(100vw - 24px))' && wdecl('.wf-tab__list', 'flex') === '0 0 232px' && wdecl('.wf-tab__bar', 'height') === '40px',
    'T15 inline up to 460, the popover 440, the tab\'s list 232 and its bar 40');
  const wFocus = flatRules(wRules).filter((r) => /:focus-visible/.test(r.prelude));
  ok(wFocus.length > 0 && wFocus.every((r) => /outline:\s*2px solid var\(--accent\)/.test(r.body)), 'T15 focus on a frame control is the 2 px --accent outline');
  ok(flatRules(wRules).filter((r) => /:hover/.test(r.prelude)).every((r) => r.inside.some((a) => /hover:\s*hover/.test(a))), 'T15 hover styles sit only where there is a hover');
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

// ─── T16: phase 7a's shared pieces (docs/build/redesign-7a.md, 1.1 to 1.4) ───
{
  const { KANBAN_CSS, FACTORY_CSS } = await import('../src/design-system.js');
  const OLD_ALIASES = Object.keys(OLD).filter((n) => n !== '--accent' && n !== '--mono' && n !== '--sidebar-width' && n !== '--topbar-height');
  const reads = (css) => OLD_ALIASES.filter((n) => new RegExp('var\\(\\s*' + n.replace(/-/g, '\\-') + '\\s*[,)]').test(noComments(css)));
  for (const [name, css, prefix] of [['kanban.css', KANBAN_CSS, 'kan'], ['factory.css', FACTORY_CSS, 'fac']]) {
    const bad = [];
    for (const r of flatRules(parseCss(css))) {
      if (r.prelude.startsWith('@')) continue;
      for (const sel of splitSelectors(r.prelude)) if (!new RegExp('^\\.(' + prefix + '-|ds(?![A-Za-z0-9_])|ds-)').test(sel)) bad.push(sel);
    }
    ok(bad.length === 0, 'T16 every selector of ' + name + ' starts .' + prefix + '-, .ds or .ds-' + (bad.length ? ': ' + bad.slice(0, 4).join(' | ') : ''));
    ok(reads(css).length === 0, 'T16 ' + name + ' reads no old alias' + (reads(css).length ? ': ' + reads(css).join(', ') : ''));
    const at = flatRules(parseCss(css)).filter((r) => r.prelude.startsWith('@') && !/^@(media|container|supports)\b/.test(r.prelude));
    ok(at.length === 0 && !/@keyframes/.test(css), 'T16 ' + name + ' has no keyframes of its own (the shared rises are ds.css\'s)');
  }
  const p7 = DS_COMPONENT_CSS.slice(DS_COMPONENT_CSS.indexOf('Phase 7a: Kanban and Factory'), DS_COMPONENT_CSS.indexOf('Reduced motion: loops stop'));
  ok(p7.length > 1000 && reads(p7).length === 0, 'T16 the new components read no old alias' + (reads(p7).length ? ': ' + reads(p7).join(', ') : ''));
  ok(/\.ds-btn--ghost\.ds-btn--danger \{ color: var\(--bad\); \}/.test(DS_COMPONENT_CSS) && /\.ds-btn--ghost\.ds-btn--danger:hover \{ background: var\(--bg3\); color: var\(--bad\); \}/.test(DS_COMPONENT_CSS),
    'T16 the boxless danger button keeps its --bad label on hover, on --bg3, never a red fill');
  const page = getWebappHtml('', '1.0.0').replace(/\r\n/g, '\n');
  ok(page.includes(KANBAN_CSS) && page.includes(FACTORY_CSS) && page.indexOf(FACTORY_CSS) > page.indexOf(KANBAN_CSS) && page.indexOf(KANBAN_CSS) > page.indexOf(DS_COMPONENT_CSS),
    'T16 the main page carries kanban.css and then factory.css, after the design system');
  ok(/<script src="\/vendor\/crundi-factory-cards\.js\?v=[^"]+"><\/script>/.test(page) && read('scripts', 'check-syntax.mjs').includes("'crundi-factory-cards.js'"),
    'T16 the page loads crundi-factory-cards.js, and the syntax check covers it');
  const SET_7A = ['crown', 'branch', 'join', 'decide', 'flag', 'flask', 'ask', 'wait', 'note', 'user', 'users', 'shield', 'max', 'min', 'zoom-in', 'zoom-out', 'fit', 'history', 'kanban', 'list', 'paperclip', 'check', 'trash', 'play', 'pause', 'stop', 'factory', 'more', 'chevron-down', 'chevron-right', 'refresh', 'copy', 'download', 'upload', 'key', 'cpu', 'alert-circle', 'alert-triangle', 'network', 'message-square'];
  const lacking = SET_7A.filter((n) => !icons[n]);
  ok(lacking.length === 0, 'T16 the icon set has every icon the planning screens name (1.4)' + (lacking.length ? ': ' + lacking.join(', ') : ''));
  ok(icons.max === icons.maximize && icons.min === icons.minimize, 'T16 max and min are the set\'s maximize and minimize drawings, not a second one');
  const vendor = read('app', 'vendor', 'crundi-ds.js');
  ok(['lrow', 'stat', 'sect', 'crumbs', 'tree', 'since', 'elapsed'].every((f) => new RegExp('\\b' + f + ': ' + f + '\\b').test(vendor)), 'T16 CrundiDS offers lrow, stat, sect, crumbs, tree, since and elapsed');
  const cards = read('app', 'vendor', 'crundi-factory-cards.js');
  ok(/window\.CrundiFactoryCards = \{ render: render/.test(cards) && !/innerHTML|outerHTML|insertAdjacentHTML|fetch\(|XMLHttpRequest|WebSocket|setInterval\s*\(|requestAnimationFrame\s*\(/.test(cards),
    'T16 the factory cards offer render(el, waiting, opts), write no HTML, reach no network and keep no clock');
  ok(/\{ allow: true, scope: 'once' \}/.test(cards) && /\{ allow: true, scope: 'run' \}/.test(cards) && /\{ allow: false, scope: 'once' \}/.test(cards) && /if \(!w\.secret && w\.canRule !== false\)/.test(cards),
    'T16 a permission is Allow once, Allow for this run (never for a secret, nor where it cannot be a rule) or Deny');
  const chat = read('app', 'vendor', 'claude-chat.js');
  ok(/if \(typeof opts\.band === 'function'\) \{\s*bandEl = el\('div', 'cc-band'\);[\s\S]{0,120}goalBar\.insertBefore\(bandEl, waitBtn\);\s*try \{ bandOff = opts\.band\(bandEl\); \}/.test(chat)
    && /if \(typeof bandOff === 'function'\) \{ try \{ bandOff\(\); \}/.test(chat),
    'T16 the chat takes a host band (opts.band) between the transcript and its wait line, and hands it back when it closes');
  const fx = JSON.parse(read('scripts', 'fixtures', 'planning-components.json'));
  const need = ['lrow', 'sect', 'bar', 'seg', 'stat', 'tree', 'listCard', 'check', 'tag', 'mline', 'issues', 'pill', 'unread', 'field'];
  ok(need.every((k) => fx[k] && typeof fx[k] === 'object'), 'T16 planning-components.json holds every component of 1.2 for Android');
  ok(read('scripts', 'fixtures', 'planning-components.json').includes('DsPlanningTest'), 'T16 and says Android holds its copy to the same numbers');
  const px = (sel, prop) => { const r = flatRules(parseCss(DS_COMPONENT_CSS)).find((x) => x.inside.length === 0 && splitSelectors(x.prelude).includes(sel) && new RegExp('(^|[;\\s])' + prop + '\\s*:').test(x.body)); const m = r && new RegExp('(?:^|[;\\s])' + prop + '\\s*:\\s*([^;]+)').exec(r.body); return m ? m[1].trim() : ''; };
  const TOK = { 'var(--s-05)': 2, 'var(--s-1)': 4, 'var(--s-2)': 8, 'var(--s-3)': 12, 'var(--s-4)': 16, 'var(--h-pill)': 24, 'var(--h-sm)': 28, 'var(--h-ctl)': 32, 'var(--h-row)': 48, 'var(--r-ctl)': 8, 'var(--r-card)': 12 };
  const n = (v) => (v in TOK ? TOK[v] : parseFloat(v));
  const font = (sel) => { const f = px(sel, 'font'); const m = /(\d+(?:\.\d+)?)px/.exec(f); return m ? Number(m[1]) : n(px(sel, 'font-size')); };
  const held = [
    ['lrow minH', n(px('.ds-lrow', 'min-height')), fx.lrow.minH], ['lrow lead', n(px('.ds-lrow__lead', 'width')), fx.lrow.lead], ['lrow radius', n(px('.ds-lrow', 'border-radius')), fx.lrow.radius],
    ['lrow gapX', n(px('.ds-lrow', 'column-gap')), fx.lrow.gapX], ['lrow selBar', n(px('.ds-lrow--sel::after', 'width')), fx.lrow.selBar], ['lrow sub', font('.ds-lrow__sub'), fx.lrow.sub],
    ['sect h', n(px('.ds-sect', 'height')), fx.sect.h], ['sect chev', n(px('.ds-sect__chev', 'width')), fx.sect.chev], ['sect text', font('.ds-sect'), fx.sect.text],
    ['bar h', n(px('.ds-bar', 'height')), fx.bar.h], ['bar gap', n(px('.ds-bar', 'gap')), fx.bar.gap], ['crumb icon', n(px('.ds-crumbs__ic', 'width')), fx.bar.crumbIcon], ['meta gap', n(px('.ds-bar__meta', 'gap')), fx.bar.metaGap],
    ['seg icon', n(px('.ds-seg__item > .ds-seg__ic', 'width')), fx.seg.icon],
    ['stat radius', n(px('.ds-stat', 'border-radius')), fx.stat.radius], ['stat value', font('.ds-stat__v'), fx.stat.value], ['stats gap', n(px('.ds-stats', 'gap')), fx.stat.gap],
    ['tree rowMin', n(px('.ds-tn', 'min-height')), fx.tree.rowMin], ['tree toggle', n(px('.ds-tn__tg', 'width')), fx.tree.toggle], ['tree indent', n(px('.ds-tn--l2', 'padding-left')) - n(px('.ds-tn--l1', 'padding-left')), fx.tree.indent],
    ['tree guides', [1, 2, 3, 4].map((l) => n(px('.ds-tn--l' + l + '::before', 'left'))).join(','), fx.tree.guides.join(',')], ['tree idle', Number(px('.ds-tn--idle', 'opacity')), fx.tree.idleAlpha],
    ['card head', n(px('.ds-card__head', 'height')), fx.listCard.head], ['card rowMin', n(px('.ds-card__row', 'min-height')), fx.listCard.rowMin],
    ['check box', n(px('.ds-check__box', 'width')), fx.check.box], ['check radius', n(px('.ds-check__box', 'border-radius')), fx.check.radius], ['check tick', n(px('.ds-check__box > .ic', 'width')), fx.check.tick],
    ['tag text', font('.ds-tag'), fx.tag.text], ['mline h', n(px('.ds-mline', 'height')), fx.mline.h], ['mline mark', n(px('.ds-mline__mark', 'width')), fx.mline.markW],
    ['issues h', n(px('.ds-issues', 'height')), fx.issues.h], ['issues icon', n(px('.ds-issues .ic', 'width')), fx.issues.icon],
    ['field 32', n(px('.ds-field--32', 'height')), fx.field.h32], ['field 28', n(px('.ds-field--28', 'height')), fx.field.h28], ['area radius', n(px('.ds-area', 'border-radius')), fx.field.areaRadius],
  ];
  const off = held.filter(([, a, b]) => a !== b);
  ok(off.length === 0, 'T16 ds.css holds the sizes the fixture gives Android' + (off.length ? ': ' + off.map(([k, a, b]) => k + ' ' + a + ' vs ' + b).join(', ') : ''));
}

// ─── T17: phase 7c, the page every remaining tab is built from (docs/build/redesign-7c.md, 1.1, 1.2 and 1.4) ───
{
  const SET_7C = ['bold', 'italic', 'underline', 'strikethrough', 'quote', 'list-ordered', 'table', 'grip', 'indent', 'outdent', 'unlink', 'monitor', 'smartphone', 'share', 'volume-2', 'battery', 'wifi', 'qr', 'unlock', 'log-out', 'user-plus', 'eye', 'eye-off', 'calendar', 'clock', 'calendar', 'x'];
  const lacking = SET_7C.filter((x) => !icons[x]);
  ok(lacking.length === 0, 'T17 the icon set has every icon the tabs of phase 7c name' + (lacking.length ? ': ' + lacking.join(', ') : ''));
  const vendor = read('app', 'vendor', 'crundi-ds.js');
  const offered = ['empty', 'failed', 'notice', 'loading', 'set', 'kv', 'pre', 'search', 'field', 'when'].filter((f) => !new RegExp('\\n    ' + f + ': ' + f + ',').test(vendor));
  ok(offered.length === 0 && /\n    copy: copyText,/.test(vendor), 'T17 CrundiDS offers the page\'s parts' + (offered.length ? ': not ' + offered.join(', ') : ''));
  ok(!/type['"]?\s*[,=:]\s*['"](date|time|datetime-local)['"]/.test(vendor + read('app', 'vendor', 'crundi-factories.js')), 'T17 no browser date or time input in the shared parts or in the Factories tab');
  const p7c = DS_COMPONENT_CSS.slice(DS_COMPONENT_CSS.indexOf('Phase 7c: the page every remaining tab'), DS_COMPONENT_CSS.indexOf('Planning on touch: 44 to a finger'));
  ok(p7c.length > 5000 && !/#[0-9a-f]{3,8}\b|rgba?\(/i.test(noComments(p7c)) && Object.keys(OLD).filter((x) => x !== '--accent' && x !== '--mono').every((x) => !p7c.includes('var(' + x + ')')), 'T17 the page\'s parts read tokens only: no colour of their own, no old name');

  // The sizes Android has too.
  const fx = JSON.parse(read('scripts', 'fixtures', 'page-components.json'));
  const TOK = { 'var(--s-05)': 2, 'var(--s-1)': 4, 'var(--s-2)': 8, 'var(--s-3)': 12, 'var(--s-4)': 16, 'var(--s-6)': 24, 'var(--h-sm)': 28, 'var(--h-ctl)': 32, 'var(--h-row)': 48, 'var(--r-ctl)': 8 };
  const n = (v) => (v in TOK ? TOK[v] : /^\.?\d[\d.]*(px)?$/.test(v) ? parseFloat(v) : v);
  const flat = flatRules(parseCss(DS_COMPONENT_CSS));
  // The last rule for a selector that sets a property: with no at-rule round it, or inside the one that matches `inside`.
  const at = (sel, prop, inside) => {
    let got = '';
    for (const r of flat) {
      if (inside ? !r.inside.some((a) => inside.test(a)) : r.inside.length) continue;
      if (!splitSelectors(r.prelude).includes(sel)) continue;
      const m = new RegExp('(?:^|[;\\s])' + prop + '\\s*:\\s*([^;]+)').exec(r.body);
      if (m) got = m[1].trim();
    }
    return n(got);
  };
  const PHONE = /max-width: 640px/, TOUCH = /pointer: coarse/;
  const held = [
    ['page maxW', at('.ds-page__col', 'max-width'), fx.page.maxW], ['page formW', at('.ds-page--form > .ds-page__col', 'max-width'), fx.page.formW], ['page pad', at('.ds-page', 'padding'), fx.page.pad], ['page pad phone', at('.ds-page', 'padding', PHONE), fx.page.padPhone], ['page gap', at('.ds-page__col', 'gap'), fx.page.sectionGap], ['page list phone', at('.ds-page--list', 'padding', PHONE), fx.page.listPadPhone],
    ['page field phone', at('.ds-page .ds-field--32', 'height', PHONE), fx.page.fieldPhone], ['bar title', at('.ds-bar__t', 'font-size'), fx.bar.titlePhone], ['bar back', at('.ds-bar__back', 'width', PHONE), fx.bar.backPhone], ['bar back icon', at('.ds-bar__back > .ic', 'width', PHONE), fx.bar.backIconPhone],
    ['cols list', at('.ds-cols > .ds-cols__list', 'flex', /ds-cols/), '0 0 ' + fx.columns.list + 'px'], ['cols nav', at('.ds-cols--nav > .ds-cols__list', 'flex-basis', /ds-cols/), fx.columns.nav], ['cols from', DS_COMPONENT_CSS.includes('@container ds-cols (min-width: ' + fx.columns.from + 'px)'), true], ['cols pad', at('.ds-cols__list', 'padding'), fx.columns.listPad],
    ['set minH', at('.ds-set', 'min-height'), fx.set.minH], ['set minH phone', at('.ds-set', 'min-height', PHONE), fx.set.minHPhone], ['set label', /400 13px/.test(at('.ds-set', 'font')) ? 13 : 0, fx.set.label], ['set label phone', at('.ds-set__l', 'font-size', PHONE), fx.set.labelPhone], ['set desc', at('.ds-set__d', 'font-size'), fx.set.desc], ['set error', at('.ds-set__e', 'font-size'), fx.set.error], ['set control', at('.ds-set__c > .ds-field', 'width'), fx.set.controlW], ['set control phone', at('.ds-set__c > .ds-field', 'width', PHONE), fx.set.controlWPhone], ['set date phone', at('.ds-set__c > .ds-field--date', 'width', PHONE), fx.set.dateWPhone], ['set time phone', at('.ds-set__c > .ds-field--time', 'width', PHONE), fx.set.timeWPhone], ['set datetime', at('.ds-set__c > .ds-field--datetime', 'width'), fx.set.datetimeW], ['set line gap', at('.ds-set__w', 'gap'), fx.set.lineGap], ['set chev', at('.ds-set__chev', 'width'), fx.set.chev],
    ['search w', at('.ds-search', 'flex'), '0 1 ' + fx.search.w + 'px'], ['search icon', at('.ds-search__row > .ds-field > .ic', 'width'), fx.search.icon], ['search clear', at('.ds-search__x', 'width'), fx.search.clear], ['search under', DS_COMPONENT_CSS.includes('@container ds-view (max-width: ' + (fx.search.iconUnder - 1) + 'px)'), true], ['search row', at('.ds-search:where(.is-open) > .ds-search__row', 'height', PHONE), fx.search.rowH],
    ['empty icon', at('.ds-empty__ic > .ic', 'width'), fx.empty.icon], ['empty title', at('.ds-empty__t', 'font-size'), fx.empty.title], ['empty title phone', at('.ds-empty__t', 'font-size', PHONE), fx.empty.titlePhone], ['empty body', at('.ds-empty__s', 'font-size'), fx.empty.body], ['empty body gap', at('.ds-empty__s', 'margin-top'), fx.empty.bodyGap], ['empty icon gap', at('.ds-empty__ic', 'margin-bottom'), fx.empty.iconGap], ['empty action gap', at('.ds-empty__a', 'margin-top'), fx.empty.actionGap], ['empty pad', at('.ds-empty', 'padding'), fx.empty.pad],
    ['loading', new RegExp(' ' + fx.loading.afterMs + 'ms ').test(at('.ds-load', 'animation')), true], ['alert icon', at('.ds-alert > .ds-alert__ic', 'width'), fx.alert.icon], ['alert text', at('.ds-alert__t', 'font-size'), fx.alert.text],
    ['output font', at('.ds-pre__t', 'font'), '400 ' + fx.output.text + 'px/' + fx.output.line + ' var(--mono)'], ['output maxH', at('.ds-pre__t', 'max-height'), fx.output.maxH], ['output radius', at('.ds-pre', 'border-radius'), fx.output.radius], ['kv minH', at('.ds-kv__r', 'min-height'), fx.keyValue.minH], ['kv key', at('.ds-kv__k', 'font-size'), fx.keyValue.key], ['kv keyW', at('.ds-kv__r', 'grid-template-columns'), fx.keyValue.keyW], ['kv keyW phone', at('.ds-kv__r', 'grid-template-columns', PHONE), fx.keyValue.keyWPhone], ['eye', at('.ds-field__eye', 'width'), fx.hidden.eye],
    ['when cell', at('.ds-when__d', 'height'), fx.when.cell], ['when cell touch', at('.ds-when__d', 'height', TOUCH), fx.when.cellTouch], ['when grid', at('.ds-when__g', 'grid-template-columns'), 'repeat(7, ' + fx.when.cell + 'px)'], ['when month', at('.ds-when__m', 'font-size'), fx.when.month], ['when weekday', at('.ds-when__w', 'font-size'), fx.when.weekday], ['when row', at('.ds-when__o', 'height'), fx.when.row], ['when row touch', at('.ds-when__o', 'height', TOUCH), fx.when.rowTouch], ['when timeW', at('.ds-when__t', 'width'), fx.when.timeW], ['when colsH', at('.ds-when__cols', 'height'), fx.when.colsH], ['when colsH phone', at('.ds-sheet--when .ds-when__cols', 'height'), fx.when.colsHPhone], ['when colsH both', at('.ds-sheet--when .ds-when__cal + .ds-when__t > .ds-when__cols', 'height'), fx.when.colsHPhoneBoth], ['when off', at('.ds-when__d.is-disabled', 'opacity'), fx.when.offAlpha],
  ];
  const off = held.filter(([, a, b]) => a !== b && !(typeof a === 'string' && typeof b === 'number' && parseFloat(a) === b));
  ok(off.length === 0, `T17 ds.css holds the ${held.length} sizes page-components.json gives Android` + (off.length ? ': ' + off.map(([k, a, b]) => k + ' ' + a + ' vs ' + b).join(', ') : ''));
  const TONE = { badDim: '--bad-dim', warnDim: '--warn-dim', bg3: '--bg3', bg2: '--bg2' };
  const tones = Object.keys(fx.alert.fill).filter((k) => (at('.ds-alert--' + k, 'background') || at('.ds-alert', 'background')) !== 'var(' + TONE[fx.alert.fill[k]] + ')' || (at('.ds-alert--' + k + ' > .ds-alert__ic', 'color') || at('.ds-alert > .ds-alert__ic', 'color')) !== 'var(--' + fx.alert.iconColor[k] + ')' || !new RegExp('\\b' + k + ": '" + fx.alert.iconName[k] + "'").test(vendor));
  ok(tones.length === 0, 'T17 and the notices\' four tones, their icons and their words' + (tones.length ? ': ' + tones.join(', ') : ''));

  // The picker's pure parts, by the cases Android reads too.
  const vm = (await import('node:vm')).default;
  const doc = { addEventListener() {}, removeEventListener() {}, documentElement: { contains: () => false } };
  const win = { addEventListener() {}, matchMedia: () => ({ matches: false }), setTimeout, clearTimeout };
  vm.runInContext(vendor, vm.createContext({ window: win, document: doc, navigator: { language: 'en-GB' }, Intl, Date, Math, Number, String, Array, Object, Promise, isFinite }), { filename: 'crundi-ds.js' });
  const W = win.CrundiDS.whenParts, w = JSON.parse(read('scripts', 'fixtures', 'when.json')), wrong = [];
  const is = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) wrong.push(what + ' gives ' + JSON.stringify(a)); };
  w.text.forEach((c) => is({ ...W.text(c.kind, c.value) }, { day: c.day, time: c.time }, 'text ' + c.value));
  w.value.forEach((c) => is(W.value(c.kind, c.in), c.out, c.kind + ' ' + c.in));
  w.typed.forEach((c) => is(W.typed(c.in), c.out, 'typed ' + c.in));
  w.grid.forEach((c) => { const g = W.grid(c.year, c.month - 1, c.first); is([g.length, new Set(g).size, g[0], g[41]], [42, 42, c.from, c.to], 'grid ' + c.year + '-' + c.month); });
  w.clamp.forEach((c) => is(W.clamp(c.kind, c.value, c.min, c.max), c.out, 'clamp ' + c.value));
  is([W.firstDay('en-US'), W.firstDay('en-GB'), W.firstDay('de-DE')], [0, 1, 1], 'the first day of the week');
  ok(wrong.length === 0, 'T17 the date and time picker gives what when.json says: its words, its days, what is typed, its limits' + (wrong.length ? ': ' + wrong.join(' | ') : ''));

  const body = stylePage.slice(stylePage.indexOf('id="page"'), stylePage.indexOf('id="reduced-motion"'));
  const undrawn = PAGE_CLASSES.filter((c) => !new RegExp('class="[^"]*(?<![\\w-])' + c + '(?![\\w-])').test(body));
  ok(undrawn.length === 0, 'T17 the style page draws every one of them in its Page section' + (undrawn.length ? ': not ' + undrawn.join(', ') : ''));
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nAll passed');
process.exit(0);
