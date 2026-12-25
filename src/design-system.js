// The design system's stylesheet, as one string for every page that carries it
// (docs/design-system.md, docs/build/redesign-1.md).
//
// DS_CSS is the two font faces followed by src/design-system/ds.css: the scope
// (class "ds") and the shared components (ds-…). It goes into the main page,
// the compact chat page and the dev style pages. It is inert wherever nothing
// uses those classes, and a browser fetches a font only when text on the page
// asks for it, so a page that does not use the scope looks as it did and never
// requests the fonts.

import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/** Where the bundled fonts are, beside the other vendor files. */
export const DS_FONT_DIR = join(here, '..', 'app', 'vendor', 'fonts');

/** The fonts Crundi serves at /vendor/fonts/<file>. The licence and the readme beside them are not served. */
export const DS_FONT_FILES = Object.freeze([
  Object.freeze({ family: 'Geist', file: 'Geist-Variable.woff2' }),
  Object.freeze({ family: 'Geist Mono', file: 'GeistMono-Variable.woff2' }),
]);

/** What a font request may name: a flat .woff2 file name, nothing else. */
export const DS_FONT_NAME = /^[A-Za-z0-9._-]+\.woff2$/;

/**
 * The names the design system adds to the page's first token block, in order, the chart series last (phase 6).
 * One list: the widget guide lists them (src/widget-api.js), and the tests check the block against it.
 */
export const DS_TOKEN_NAMES = Object.freeze([
  '--bg0', '--bg1', '--bg2', '--bg3',
  '--line', '--line-2',
  '--t1', '--t2', '--t3',
  '--ok', '--warn', '--bad',
  '--ok-dim', '--warn-dim', '--bad-dim',
  '--brand-1', '--brand-2', '--brand-warm',
  '--cru-listen', '--cru-think', '--cru-speak',
  '--r-ctl', '--r-card', '--r-panel', '--r-sheet',
  '--shadow-float', '--scrim',
  '--sans',
  '--ease', '--t-fast', '--t-enter',
  '--s-05', '--s-1', '--s-2', '--s-3', '--s-4', '--s-5', '--s-6', '--s-8',
  '--h-pill', '--h-sm', '--h-ctl', '--h-field', '--h-row',
  '--series-1', '--series-2', '--series-3', '--series-4', '--series-5', '--series-6', '--series-7', '--series-8',
]);

/** Size and time of a font file, so a changed file gets a new address (as vendorTag does for scripts). */
function fontTag(file) {
  try {
    const st = statSync(join(DS_FONT_DIR, file));
    return Math.floor(st.mtimeMs).toString(36) + '-' + st.size.toString(36);
  } catch {
    return '0';
  }
}

/** The two @font-face rules. The addresses are Crundi's own: no CDN. */
export function fontFaceCss() {
  return DS_FONT_FILES.map((f) => '@font-face { font-family: "' + f.family + '"; src: url("/vendor/fonts/' + f.file + '?v=' + fontTag(f.file)
    + '") format("woff2"); font-weight: 100 900; font-style: normal; font-display: swap; }').join('\n');
}

/** ds.css as it is on disk, with Unix line endings whatever the checkout did. */
export const DS_COMPONENT_CSS = readFileSync(join(here, 'design-system', 'ds.css'), 'utf8').replace(/\r\n/g, '\n');

/** The whole thing: font faces, then the scope and the components. */
export const DS_CSS = fontFaceCss() + '\n' + DS_COMPONENT_CSS;

/**
 * The shell's own stylesheet (src/design-system/shell.css: shl-… classes), as it is on disk with Unix
 * line endings. Only the main page carries it, once, directly after DS_CSS (docs/build/redesign-2.md, Q15).
 */
export const SHELL_CSS = readFileSync(join(here, 'design-system', 'shell.css'), 'utf8').replace(/\r\n/g, '\n');

/** The chat's three stylesheets, in the order they are joined (docs/build/redesign-3.md, D1). */
export const CHAT_CSS_FILES = Object.freeze(['chat-log.css', 'chat-composer.css', 'chat-agents.css']);

/**
 * The chat panel's stylesheet (cc-… classes): the transcript and cards, the composer, the agents and commands,
 * each file as it is on disk with Unix line endings. It used to be a string array injected by
 * app/vendor/claude-chat.js at mount time; now every page that mounts the chat carries it in its own <style>:
 * the main page directly after SHELL_CSS, the compact chat page after DS_CSS.
 */
export const CHAT_CSS = CHAT_CSS_FILES.map((f) => readFileSync(join(here, 'design-system', f), 'utf8').replace(/\r\n/g, '\n')).join('\n');

/**
 * /vendor/crundi-icons.js: the one icon set (the main page's ICON_PATHS, read out by icons.js
 * iconPathsFromPage) as a script that sets window.CRUNDI_ICONS, so a vendor script (the chat body,
 * crundi-ds.js's ic()) draws the same flat icons as the page. Both pages load it before crundi-ds.js
 * (docs/build/redesign-3.md, D3). Built once per page build; the names and paths are plain strings.
 * @param {Record<string, string>} icons name -> the SVG's inner markup
 */
export function iconsScript(icons) {
  const sorted = {};
  for (const k of Object.keys(icons || {}).sort()) sorted[k] = String(icons[k]);
  return '/* The flat icon set (ICON_PATHS of the main page), served by Crundi as /vendor/crundi-icons.js. */\n'
    + 'window.CRUNDI_ICONS = ' + JSON.stringify(sorted) + ';\n';
}

/**
 * Cru's stylesheet (src/design-system/cru.css: crv-… classes, docs/build/redesign-5.md D11), as it is on disk
 * with Unix line endings. Only the main page carries it (Cru is the workbench's), once, after CHAT_CSS.
 */
export const CRU_CSS = readFileSync(join(here, 'design-system', 'cru.css'), 'utf8').replace(/\r\n/g, '\n');

/**
 * The widget frames' stylesheet (src/design-system/widgets.css: wf-… classes, docs/build/redesign-6.md 1.2), as it
 * is on disk with Unix line endings: the card frame (dock, inline, the chip's popover), its header, the chip, the
 * Widgets tab and the pane picker. The main page carries it after CHAT_CSS, the compact chat page after its chat
 * CSS, and widget_render's harness draws its frames from it.
 */
export const WIDGETS_CSS = readFileSync(join(here, 'design-system', 'widgets.css'), 'utf8').replace(/\r\n/g, '\n');

/**
 * Native widgets' stylesheet (src/design-system/widget-native.css: wv-… classes, docs/build/redesign-6.md 4.11), as it
 * is on disk with Unix line endings: what app/vendor/crundi-native-widgets.js draws inside a widget frame's body. The
 * main page and the compact chat page carry it right after WIDGETS_CSS.
 */
export const WIDGET_NATIVE_CSS = readFileSync(join(here, 'design-system', 'widget-native.css'), 'utf8').replace(/\r\n/g, '\n');

/**
 * The Kanban's stylesheet (src/design-system/kanban.css: kan-… classes, docs/build/redesign-7a.md D8), as it is on disk
 * with Unix line endings. Only the main page carries it (the Kanban tab and its workbench panel), after WIDGET_NATIVE_CSS.
 */
export const KANBAN_CSS = readFileSync(join(here, 'design-system', 'kanban.css'), 'utf8').replace(/\r\n/g, '\n');

/**
 * The Factory screens' stylesheet (src/design-system/factory.css: fac-… classes, docs/build/redesign-7a.md D8), as it is
 * on disk with Unix line endings: the Factories tab's list and forms, the Factory panel, the run view's chat column, and
 * the factory's cards (app/vendor/crundi-factory-cards.js). The main page carries it after KANBAN_CSS; the compact chat
 * page carries it too, for the cards under a Director's transcript.
 */
export const FACTORY_CSS = readFileSync(join(here, 'design-system', 'factory.css'), 'utf8').replace(/\r\n/g, '\n');

/**
 * The Git and Files tabs' stylesheets (src/design-system/git.css: gt-… and gd-… classes, the diff view included;
 * files.css: fl-… and fw-…; docs/build/redesign-7b.md 1.1), as they are on disk with Unix line endings. Only the main
 * page carries them, after FACTORY_CSS.
 */
export const GIT_CSS = readFileSync(join(here, 'design-system', 'git.css'), 'utf8').replace(/\r\n/g, '\n');
export const FILES_CSS = readFileSync(join(here, 'design-system', 'files.css'), 'utf8').replace(/\r\n/g, '\n');

/**
 * The other tabs' stylesheets (phase 7c, docs/build/redesign-7c.md): one file a tab, src/design-system/<name>.css, each
 * with its own class prefix, in this order after FILES_CSS. Only the main page carries them.
 */
export const TAB_CSS_FILES = Object.freeze([
  ['notes', 'nt'],
  ['mindmap', 'mm'],
  ['media', 'md'],
  ['schedule', 'sch'],
  ['services', 'sv'],
  ['docker', 'dk'],
  ['homepool', 'hp'],
  ['workers', 'wk'],
  ['browsers', 'br'],
  ['browser-drawer', 'brd'],
  ['secrets', 'sec'],
  ['info', 'inf'],
  ['settings', 'st'],
  ['inbox', 'ibx'],
  ['kid', 'kid'],
  ['around', 'ar'],
  ['whatsnew', 'wn'],
].map(([name, prefix]) => Object.freeze({ name, prefix })));
export const TABS_CSS = TAB_CSS_FILES.map((t) => readFileSync(join(here, 'design-system', t.name + '.css'), 'utf8').replace(/\r\n/g, '\n')).join('\n');
