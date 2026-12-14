// The design system's dev pages: what they share.
//
// The pages exist only on a dev Crundi (started with --dev, or CRUNDI_DEV=1).
// Nothing links to them, in dev or anywhere: they are reached by typing the
// address. A production Crundi never sets CRUNDI_DEV, so its routes for these
// pages are never taken and the request ends in the usual 404.
//
// There is no script in the pages themselves, as in src/chat-page.js.

/** True only on a dev Crundi. src/index.js sets CRUNDI_DEV=1 from --dev. */
export function stylePageEnabled(env = process.env) {
  return !!env && env.CRUNDI_DEV === '1';
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * The one icon set (ICON_PATHS in the main page's script), read out of the
 * rendered main page by the marker android/tools/gen-icons.mjs uses, so the
 * dev pages draw the same icons without any edit to the page's script.
 * @returns {Record<string, string>} name -> the SVG's inner markup
 */
export function iconPathsFromPage(html) {
  const out = {};
  const text = String(html || '');
  const start = text.indexOf('const ICON_PATHS = {');
  if (start < 0) return out;
  const end = text.indexOf('};', start);
  if (end < 0) return out;
  const body = text.slice(start, end);
  // name: '<path …/>', with the name bare or quoted. No path holds a quote of its own kind.
  const re = /(?:^|[\s,{])(?:'([^']+)'|"([^"]+)"|([A-Za-z_][\w-]*))\s*:\s*'([^']*)'/g;
  let m;
  while ((m = re.exec(body))) out[m[1] || m[2] || m[3]] = m[4];
  return out;
}

/** An icon from the set, as the page's own ic() writes it. '' for a name the set does not have. */
export function icon(icons, name, cls = '') {
  const p = icons && icons[name];
  if (!p) return '';
  return '<svg class="ic' + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + p + '</svg>';
}

// Icons the page's ICON_PATHS does not have yet, used by both dev pages. search, shield,
// chevron-down, key and keyboard are the Android set's own extras (android/tools/icons-extra.json,
// same family and grid); homepool and workers are the drawings on today's tabs. A later phase adds
// them to ICON_PATHS; until then they are drawn from here and nowhere else.
export const EXTRA_ICONS = {
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  'chevron-down': '<polyline points="6 9 12 15 18 9"/>',
  key: '<circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5l3 3L22 7l-3-3"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01"/><path d="M10 9h.01"/><path d="M14 9h.01"/><path d="M18 9h.01"/><path d="M6 12.5h.01"/><path d="M18 12.5h.01"/><path d="M10 12.5h.01"/><path d="M14 12.5h.01"/><path d="M7 16h10"/>',
  homepool: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M9 16a4 4 0 0 1 6 0"/><path d="M11 19h2"/>',
  workers: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 9l2 2-2 2"/><path d="M12 13h4"/>',
};

// ─── The style page: /dev/style ─────────────────────────────────────────────
//
// Every token and every shared component in each of its states, on one page,
// so the design system can be looked at, tried with a keyboard and screenshot
// at desktop and phone width. The page's own layout classes are dsp-… and stay
// here. Values are read from the page's token block and the scope block, not
// typed a second time; only what a stylesheet cannot say (a token's role) is
// written here.

/** name -> value, from a block of custom properties. */
export function readTokens(css) {
  const out = {};
  const re = /(--[A-Za-z0-9-]+)\s*:\s*([^;{}]+);/g;
  let m;
  while ((m = re.exec(String(css || '')))) out[m[1]] = m[2].trim();
  return out;
}

/** The scope block (".ds { … }") out of the design system's stylesheet. */
export function scopeBlock(dsCss) {
  const m = /(?:^|\n)\.ds\s*\{[^}]*\}/.exec(String(dsCss || ''));
  return m ? m[0] : '';
}

// What each colour is for (docs/design-system.md, Foundations, Colour). "Phase 1" marks the names
// the build added beside the document's (build spec Q1), which the owner can still overrule.
const COLOUR_ROLES = [
  ['--bg0', 'App floor, full-screen chat, diff background'],
  ['--bg1', 'Panels, the rail, docked side panels'],
  ['--bg2', 'Raised: cards, inputs, the parked card, menus'],
  ['--bg3', 'Hover, active tab, selected menu item, your message bubble'],
  ['--line', 'Hairline borders and dividers'],
  ['--line-2', 'Borders on controls and the focused panel'],
  ['--t1', 'Primary text, and the primary button\'s fill'],
  ['--t2', 'Secondary text, descriptions'],
  ['--t3', 'Muted: meta, counts, idle icons, placeholders'],
  ['--accent', 'Focus ring, the current selection. Never a button fill'],
  ['--ok', 'Running, passed, added lines'],
  ['--warn', 'Waiting, a long conversation'],
  ['--bad', 'Failed, removed lines, recording, destructive actions'],
  ['--ok-dim', 'Tinted background behind a passed state, rarely. Phase 1'],
  ['--warn-dim', 'Tinted background behind a warning, rarely'],
  ['--bad-dim', 'Tinted background behind a failure, rarely. Phase 1'],
  ['--scrim', 'Behind a phone sheet. Phase 1'],
  ['--brand-1', 'The mark only'],
  ['--brand-2', 'The mark only'],
  ['--brand-warm', 'The mark only'],
  ['--cru-listen', 'Cru\'s field only: listening'],
  ['--cru-think', 'Cru\'s field only: thinking'],
  ['--cru-speak', 'Cru\'s field only: speaking'],
];

// Text on its surface, with the contrast the document states (Accessibility).
const CONTRAST = [
  ['--t1', '--bg0', '15.7 : 1', 'Primary text on the floor'],
  ['--t2', '--bg1', '7.3 : 1', 'Secondary text on a panel'],
  ['--accent', '--bg1', '6.3 : 1', 'The selection on a panel'],
  ['--warn', '--bg2', '7.5 : 1', 'A warning on a card'],
  ['--t3', '--bg1', '3.6 : 1', 'Meta and placeholders only, never text someone must read to act'],
];

const TYPE_ROLES = [
  ['Body', 'Geist 13 / 1.5, 400, --t1', 'the scope\'s default', '', 'A chat\'s title lives with its session, and comes back after a restart.'],
  ['Names, buttons', 'Geist 13 / 1.5, 500, --t1', 'ds-t-label', 'ds-t-label', 'Crundi wrap, wake'],
  ['Small button', 'Geist 12 / 1.5, 500, --t1', 'in ds-btn--sm', 'dsp-t-smbtn', 'Add a trigger'],
  ['Descriptions, card text', 'Geist 12.5 / 1.55, 400, --t2', 'ds-t-desc', 'ds-t-desc', 'Edits and deletes project files without asking'],
  ['Meta, counts, hints', 'Geist 12 / 1.5, 400, --t3', 'ds-t-meta', 'ds-t-meta', 'started 20d ago'],
  ['Small meta, keycaps', 'Geist Mono 11 / 1, 500, --t3', 'ds-t-small', 'ds-t-small', 'Today'],
  ['Figures, paths, timers', 'Geist Mono, inherits, tabular', 'ds-mono', 'ds-mono', 'src/sessions/titles.js  0:42  123.9k'],
  ['Sheet row (phone)', 'Geist 15 / 1.6, 400, --t1', 'in ds-sheet__row', 'dsp-t-sheet', 'Pin to the workbench'],
  ['Phone body', 'Geist 14 / 1.6, 400, --t1', 'the scope under 640', 'dsp-t-phone', 'A chat\'s title lives with its session, and comes back after a restart.'],
];

// Every old variable, and what it is inside the scope (docs/build/redesign-1.md, section 3.3).
// kind says how to draw what it resolves to here.
const OLD_NAMES = [
  ['--bg-primary', 'var(--bg0)', 'deleted', 'colour'],
  ['--bg-secondary', 'var(--bg1)', 'deleted', 'colour'],
  ['--bg-tertiary', 'var(--bg2)', 'deleted', 'colour'],
  ['--bg-hover', 'var(--bg3)', 'deleted', 'colour'],
  ['--bg-card', 'var(--bg2)', 'deleted', 'colour'],
  ['--border', 'var(--line-2)', 'deleted', 'colour'],
  ['--border-subtle', 'var(--line)', 'deleted', 'colour'],
  ['--text-primary', 'var(--t1)', 'deleted', 'colour'],
  ['--text-secondary', 'var(--t2)', 'deleted', 'colour'],
  ['--text-muted', 'var(--t3)', 'deleted', 'colour'],
  ['--accent', 'the same name, a new value', 'the page\'s block takes the new value', 'colour'],
  ['--accent-hover', 'unchanged, no successor', 'deleted', 'colour'],
  ['--accent-deep', 'unchanged; the value of --brand-2', 'deleted', 'colour'],
  ['--amber', 'unchanged; the value of --brand-warm', 'deleted', 'colour'],
  ['--accent-dim', 'unchanged, no successor', 'deleted', 'colour'],
  ['--green', 'var(--ok)', 'deleted', 'colour'],
  ['--green-dim', 'var(--ok-dim)', 'deleted', 'colour'],
  ['--red', 'var(--bad)', 'deleted', 'colour'],
  ['--red-dim', 'var(--bad-dim)', 'deleted', 'colour'],
  ['--yellow', 'var(--warn)', 'deleted', 'colour'],
  ['--sky', 'unchanged; the value of --cru-listen', 'deleted', 'colour'],
  ['--yellow-dim', 'var(--warn-dim)', 'deleted', 'colour'],
  ['--sidebar-width', 'unchanged', 'phase 2 replaces it with the shell\'s own sizes', 'size'],
  ['--topbar-height', 'unchanged', 'phase 2, as above', 'size'],
  ['--radius', 'var(--r-card)', 'deleted', 'radius'],
  ['--radius-sm', 'var(--r-ctl)', 'deleted', 'radius'],
  ['--mono', 'the same name, a new value', 'the page\'s block takes the Geist Mono stack', 'font'],
  ['--accent-grad', 'unchanged, no successor', 'deleted', 'fill'],
  ['--shadow-sm', 'none', 'deleted', 'shadow'],
  ['--shadow-md', 'var(--shadow-float)', 'deleted', 'shadow'],
  ['--shadow-lg', 'var(--shadow-float)', 'deleted', 'shadow'],
  ['--surface-hi', 'unchanged, no successor', 'deleted', 'shadow'],
  ['--ring', '0 0 0 2px var(--accent)', 'deleted', 'shadow'],
  ['--glow', 'none', 'deleted', 'shadow'],
];

// What the build decided where the document was silent (the owner can overrule each; one place each in the code).
const DECIDED = [
  ['Extra tokens (Q1)', 'Spacing --s-05 to --s-8, control heights --h-pill to --h-row, --scrim, and --ok-dim and --bad-dim at the 14% of --warn-dim.'],
  ['Old names with no successor (Q2)', '--accent-hover, --accent-dim, --accent-grad and --surface-hi keep their old value inside the scope and each phase removes its screen\'s reads. --ring is 0 0 0 2px var(--accent); --glow and --shadow-sm are none; --shadow-md and --shadow-lg are --shadow-float. The two layout sizes wait for phase 2.'],
  ['Five backgrounds into four (Q3)', '--bg-primary is --bg0, --bg-secondary --bg1, --bg-tertiary and --bg-card --bg2, --bg-hover --bg3.'],
  ['The widget guide (Q4)', 'The new names stay out of widget_guide\'s token list until the kit is restyled in phase 6.'],
  ['Component details (Q5)', 'A danger button is the default button with a --bad label, never a red fill. Primary hover is #fff. Pressed is scale .98 on buttons and the --bg3 fill elsewhere. Text field radius 8, composer 12, split button 8. Nested radii: a menu item is 6 (a menu is 12 with 6 padding), a sheet row is 8 (a sheet is 16 with 8). A row is 32 high, 28 small; on the phone a row is 48 and a small row stays 28. A sheet rises in 180 ms. Hover styles only where there is a hover. On touch a control keeps its size and takes a 44 px hit area; the 24 row icon button reaches 10 each side for it, and a menu item is at least 44 high. A disabled field or composer is faded once, at 40%, with the tools inside it. A sheet\'s destructive row is --bad.'],
  ['All sixteen components on Android (Q6)', 'Android has every shared component of this page as a Compose component, not only the ones the first phases need, with the same values and a screenshot test of each.'],
  ['Sheet drag (Director, 13 Dec)', 'A sheet drags to close on the web as on Android: from its handle or title, or from its rows when they are at their top. Let go 80 px down, or thrown down, it carries on down and off in 120 ms and is then hidden; thrown back up, or let go sooner, it returns in 120 ms. Both are at once under reduced motion.'],
  ['A pull that starts in scrolled rows (Director, 13 Dec; for the owner to confirm when he tries it)', 'The one difference between the two sheets: on the web a pull must start with the rows at their top, so a pull that begins in scrolled rows scrolls them back and stops; on Android the same pull carries on into the sheet.'],
  ['Focus ring', 'It stays --accent: 2 px, 2 px away, on keyboard focus. The document\'s rule; the one place indigo shows on chrome. The owner asked why it has colour; unchanged unless he says otherwise.'],
  ['Icon sizes', '14 in buttons and icon buttons, 15 in tabs, 13 in rows and in the 24 row icon button, 18 in sheet rows, as the Components table has them.'],
  ['The off switch (Director, 13 Dec)', 'Off, the --bg3 track gains a 1 px --line-2 edge and the knob is --t3; on is unchanged (--t1 track, --bg0 knob). The document and the mockup drew a --bg0 knob on a bare --bg3 track, too faint for a control on --bg2. The Director\'s reading of a gap, for the owner to overrule.'],
  ['Permission modes (owner, 13 Dec)', 'The menu shows six modes: Claude Code\'s five in its words (Manual, Accept edits, Plan, Auto, Bypass checks) and Don\'t ask, which today\'s app has and which stays by the owner\'s rule that an existing feature stays; it sits fifth, before the separator and Bypass checks. Bypass checks can be chosen in a running chat where the server allows it, and is greyed with the reason where it cannot. Phase 3 builds it; the samples above show both.'],
  ['Short pill label, idle placeholder (for the owner to confirm in phase 3)', 'The permission pill reads "Manual"; in a panel under 520 wide and on the phone it takes its short label, "Ask". An idle chat\'s composer says "Message Claude", on the web and on Android. Both are this phase\'s wording, not the owner\'s yet.'],
  ['Model menu (owner, 13 Dec)', 'After Claude\'s own Model sheet: the plan\'s models with their descriptions (Opus 5.5, Fable 5.2, Sonnet 5.5, Haiku 5.5), then an Effort row (low, medium, high, xhigh, max), then an Ultracode row with a switch, and under the list one line saying what a change costs; a menu on desktop, a sheet on the phone. Phase 3 builds it and wires the sheet; the sample above is the desktop menu at any width, and the phone\'s sheet is drawn on /dev/style/layout (#model).'],
  ['Panel folds, phone homes (Director, 13 Dec; for the owner to confirm in phase 3)', 'A panel under 520 wide folds its kind, the context meter and the send-key hint, and the pill takes its short label, as the mockup does. On the phone the model pill stays in the composer bar and opens the model sheet; the context meter is a row with its figure in the panel\'s sheet. The composer bar folds by the composer\'s own width, with numbers that hold for the widest model name with Stop showing: under 588 the send-key hint goes, under 367 the model pill reads its family alone, under 345 the permission pill is its icon alone, under 318 the model pill loses its chevron, and last the model\'s name gives way with an ellipsis. Voice, Stop and Send never move. Drawn on /dev/style/layout (#wide, #sheet).'],
  ['The compact chat page carries the whole stylesheet (Director)', 'From this phase on /chat/<id> includes the design system\'s stylesheet whole (before compression the page goes from about 16 KB to about 52 KB at the end of phase 1), though nothing on it uses the scope yet, so phase 3 finds one copy in place.'],
  ['Auto-compact (owner, 13 Dec)', 'The owner sets the auto-compact window (Auto, or 100k to 1M tokens), and the token gauge and the context meter mark the point with a tick. Proposed, to confirm when built: a default in Settings and a fourth row in the model menu. Phases 3 and 4 build it; the tick is drawn on the context meter of /dev/style/layout (#wide, #sheet).'],
  ['Agents and background commands (owner, 13 Dec; a proposal for him to confirm, built in phase 3)', 'The chat keeps its indication of agents and background commands: today\'s two count badges over the conversation become two icon buttons with a count in the chat panel\'s header, before Secrets, each hidden at 0, with a green dot by the count while any is running, and each opening a list (status, name over what it is doing, running time, Dismiss; a row opens the transcript or the output; put away five minutes after it ends, as today). On the phone the "…" carries one mark, green while any runs, and the panel\'s sheet has the two rows. Drawn on /dev/style/layout (#agents, #sheet).'],
  ['Question card note, terminal input (owner, 13 Dec)', 'The question card keeps today\'s note with a choice. A terminal panel has its own input: field, attach and Send on the desktop; phones add the key tools tray and the hold ring. Drawn on /dev/style/layout.'],
];

/**
 * @param {{ rootCss: string, dsCss: string, icons: Record<string,string>, tag: (file: string) => string, version?: string }} o
 */
export function getStylePageHtml({ rootCss, dsCss, icons, tag, version = '' }) {
  const root = readTokens(rootCss);
  const scope = readTokens(scopeBlock(dsCss));
  // What a name is on this page: the scope's value where the scope sets it, else the page's.
  const val = (name) => scope[name] || root[name] || '';
  // The set first; the few it does not have yet come from EXTRA_ICONS.
  const I = (name, cls = '') => icon(icons, name, cls) || icon(EXTRA_ICONS, name, cls);
  const cls = (...a) => a.filter(Boolean).join(' ');
  const attr = (o) => Object.entries(o).filter(([, v]) => v !== false && v !== undefined && v !== null).map(([k, v]) => v === true ? ' ' + k : ' ' + k + '="' + esc(v) + '"').join('');

  const chev = (c = '') => I('chevron-down', c);

  // ─── components, as markup ───
  const btn = (label, { v = '', sm = false, ic = '', state = '', busy = false, disabled = false } = {}) =>
    '<button type="button" class="' + cls('ds-btn', v && 'ds-btn--' + v, sm && 'ds-btn--sm', state) + '"' + attr({ disabled, 'aria-busy': busy ? 'true' : false }) + '>'
    + (busy ? '<span class="ds-spin" aria-hidden="true"></span>' : ic ? I(ic) : '') + esc(label) + '</button>';
  const ib = (ic, label, { row = false, state = '', disabled = false, pressed, expanded, count = '' } = {}) =>
    '<button type="button" class="' + cls('ds-ib', row && 'ds-ib--row', count && 'ds-ib--count', state) + '"' + attr({ title: label, 'aria-label': label, disabled, 'aria-pressed': pressed, 'aria-expanded': expanded }) + '>'
    + I(ic) + (count ? '<span class="ds-ib__n ds-mono">' + esc(count) + '</span>' : '') + '</button>';
  // disabled: both halves carry the attribute (a class alone only styles, it does not stop the keyboard).
  const split = ({ main = '', more = '', disabled = false, moreOpen = false, plain = false, mainDisabled = false, moreDisabled = false } = {}) =>
    '<span class="ds-split"><button type="button" class="' + cls('ds-split__main', main) + '"' + attr({ title: 'Send', 'aria-label': 'Send', disabled: disabled || mainDisabled }) + '>' + I('arrow-up') + '</button>'
    + (plain ? '' : '<button type="button" class="' + cls('ds-split__more', more) + '"' + attr({ 'aria-haspopup': 'menu', 'aria-expanded': moreOpen ? 'true' : 'false', title: 'Send later', 'aria-label': 'Send later', disabled: disabled || moreDisabled }) + '>' + chev() + '</button>') + '</span>';
  const pill = (label, { mono = false } = {}) => '<span class="' + cls('ds-pill', mono && 'ds-pill--mono') + '">' + esc(label) + '</span>';
  // short: what the pill reads where there is no room (a phone, a narrow panel).
  // ver: the end of the label that goes first where the bar is narrow ("Opus 5.5" reads "Opus" in a composer under 367 wide).
  const selPill = (label, { state = '', open = false, disabled = false, ic = 'shield', more = {}, short = '', ver = '' } = {}) =>
    '<button type="button" class="' + cls('ds-pill ds-pill--select', ver && 'dsp-mp', state) + '"' + attr({ 'aria-haspopup': 'menu', 'aria-expanded': open ? 'true' : 'false', disabled, ...more }) + '>' + I(ic)
    + (short ? '<span class="dsp-long">' + esc(label) + '</span><span class="dsp-short">' + esc(short) + '</span>' : ver ? '<span class="dsp-mn">' + esc(label) + '<span class="dsp-ver"> ' + esc(ver) + '</span></span>' : esc(label)) + chev('ds-pill__chev') + '</button>';
  const seg = (labels, on, { state = -1, stateCls = '', disabled = false, demo = false, label = 'View' } = {}) =>
    '<div class="ds-seg" role="radiogroup"' + attr({ 'aria-label': label, 'data-ds-demo': demo ? true : false }) + '>'
    + labels.map((l, i) => '<button type="button" class="' + cls('ds-seg__item', i === state && stateCls) + '" role="radio"' + attr({ 'aria-checked': i === on ? 'true' : 'false', tabindex: i === on ? '0' : '-1', disabled }) + '>' + esc(l) + '</button>').join('') + '</div>';
  const tabEl = (label, { ic = '', on = false, state = '', disabled = false } = {}) =>
    '<button type="button" class="' + cls('ds-tab', state) + '" role="tab"' + attr({ 'aria-selected': on ? 'true' : 'false', tabindex: on ? '0' : '-1', disabled }) + '>' + (ic ? I(ic) : '') + esc(label) + '</button>';
  // tool: a small control at the field's end (here: clear what was typed).
  // key: a keycap at the field's end (the shortcut that brings focus here).
  const field = ({ ic = '', value = '', placeholder = 'Search cards by title', state = '', disabled = false, invalid = false, label = 'Search', tool = false, key = '' } = {}) =>
    '<label class="' + cls('ds-field', state) + '">' + (ic ? I(ic) : '')
    + '<input class="ds-field__input" type="text"' + attr({ value: value || false, placeholder, 'aria-label': label, disabled, 'aria-invalid': invalid ? 'true' : false }) + '>'
    + (tool ? ib('x', 'Clear', { row: true, disabled }) : '') + (key ? kbd(key) : '') + '</label>';
  // The bar as the document orders it, without the context meter and the send-key hint (phase 3's own pieces).
  // menus: the two pills open their menus (the live example); elsewhere they are specimens.
  const composer = ({ state = '', disabled = false, placeholder = 'Message Claude', menus = false } = {}) =>
    '<div class="' + cls('ds-composer', state) + '"><textarea class="ds-composer__text" rows="1"' + attr({ placeholder, 'aria-label': 'Message', disabled }) + '></textarea>'
    + '<div class="ds-composer__bar">' + ib('paperclip', 'Attach', { disabled })
    + selPill('Manual', { disabled, short: 'Ask', more: { title: 'Permission mode', 'aria-label': 'Permission mode: Manual', ...(menus ? { 'data-ds-menu': 'dsp-menu-perm' } : {}) } })
    + selPill('Opus', { disabled, ic: '', ver: '5.5', more: { title: 'Model', 'aria-label': 'Model: Opus 5.5', ...(menus ? { 'data-ds-menu': 'dsp-menu-model' } : {}) } })
    + '<span class="dsp-grow"></span>' + ib('mic', 'Voice input', { disabled }) + split({ disabled }) + '</div></div>';
  const kbd = (t, { button = false, state = '', disabled = false } = {}) =>
    button ? '<button type="button" class="' + cls('ds-kbd', state) + '"' + attr({ disabled }) + '>' + esc(t) + '</button>' : '<kbd class="ds-kbd">' + esc(t) + '</kbd>';
  const drawnSwitch = '<span class="ds-switch" aria-hidden="true"><span class="ds-switch__knob"></span></span>';
  // sw: true or false makes the item a switch (role menuitemcheckbox): the item is the control, the switch in it is drawn.
  const mi = ({ title, desc = '', right = '', tick = true, lead = '', role = 'menuitem', on = false, state = '', off = false, sw = null } = {}) =>
    '<button type="button" class="' + cls('ds-mi', sw !== null && 'ds-mi--switch', state) + '"' + attr({ role: sw !== null ? 'menuitemcheckbox' : role, 'aria-checked': sw !== null ? (sw ? 'true' : 'false') : role === 'menuitemradio' ? (on ? 'true' : 'false') : false, 'aria-disabled': off ? 'true' : false }) + '>'
    + (lead ? I(lead) : tick ? I('check', 'ds-mi__tick') : '')
    + '<span class="ds-mi__body"><span class="ds-mi__title">' + esc(title) + '</span>' + (desc ? '<span class="ds-mi__desc">' + esc(desc) + '</span>' : '') + '</span>' + (sw !== null ? drawnSwitch : right) + '</button>';
  // The six permission modes (docs/design-system.md, Chat panel): Claude Code's five in its order and words, and "Don't ask", which today's app has.
  // Bypass checks is set apart under a separator, available, in Claude's words. bypassOff shows it as it is
  // on a server that cannot switch to it in a running chat: greyed, with the reason.
  const permItems = ({ bypassOff = false } = {}, states = {}) =>
    mi({ title: 'Manual', desc: 'Asks before edits and most commands', right: kbd('1'), role: 'menuitemradio', on: true, state: states.a })
    + mi({ title: 'Accept edits', desc: 'Edits and deletes project files without asking', right: kbd('2'), role: 'menuitemradio', state: states.b })
    + mi({ title: 'Plan', desc: 'Explores and presents a plan before editing', right: kbd('3'), role: 'menuitemradio', state: states.c })
    + mi({ title: 'Auto', desc: 'Runs what it judges lower-risk, blocks the rest, rarely asks', right: kbd('4'), role: 'menuitemradio', state: states.d })
    // The sixth mode today's app has (app/vendor/claude-chat.js, MODE_INFO.dontAsk), kept by the owner's rule that an
    // existing feature stays; its description is today's, two sentences, so it keeps its full stops.
    + mi({ title: 'Don\'t ask', desc: 'Never asks. Anything not already allowed is refused.', right: kbd('5'), role: 'menuitemradio', state: states.e })
    + '<div class="ds-menu__sep" role="separator"></div>'
    + mi({ title: 'Bypass checks', desc: bypassOff ? 'This server cannot switch to it in a running chat' : 'Claude never pauses, even for unsafe actions', right: kbd('6'), role: 'menuitemradio', off: bypassOff, state: states.f });
  // A menu's one-line description has no full stop, like every single line of the interface; the same menu
  // carries the same title and description wherever it is drawn (in place, live, still).
  const PERM = { label: 'Permission mode', title: 'Permission mode', desc: 'What Claude may do without asking' };
  const LATER = { label: 'Send later', title: 'Send later', desc: 'The message waits above the field until then' };
  // The model menu, after Claude's own Model sheet (docs/design-system.md, Chat panel): the plan's models in
  // Claude's order and words, then Effort with its level, then Ultracode with a switch. A sample: phase 3 builds it.
  const modelItems = () =>
    mi({ title: 'Opus 5.5', desc: 'For complex work and everyday tasks', role: 'menuitemradio', on: true })
    + mi({ title: 'Fable 5.2', desc: 'For your toughest challenges', role: 'menuitemradio' })
    + mi({ title: 'Sonnet 5.5', desc: 'Most efficient for simpler tasks', role: 'menuitemradio' })
    + mi({ title: 'Haiku 5.5', desc: 'Fastest for quick answers', role: 'menuitemradio' })
    + '<div class="ds-menu__sep" role="separator"></div>'
    + mi({ title: 'Effort', right: '<span class="ds-mi__value">High' + I('chevron-right') + '</span>' })
    + mi({ title: 'Ultracode', desc: 'For big tasks. Not available on older models.', sw: false })
    // What a change costs, said before it is made; shown only when the chat has a conversation to re-read.
    + '<div class="ds-menu__sep" role="separator"></div><div class="ds-menu__note">Changing the model re-reads the whole conversation once (<span class="ds-mono">272.2k</span> tokens)</div>';
  // No item of this menu can be ticked, so none has the tick column or a lead icon: the titles line up.
  const laterItems = () =>
    mi({ title: 'In 1 hour', tick: false, right: '<span class="ds-mi__value ds-mono">16:42</span>' })
    + mi({ title: 'Tonight', tick: false, right: '<span class="ds-mi__value ds-mono">22:00</span>' })
    + mi({ title: 'Tomorrow morning', tick: false, right: '<span class="ds-mi__value ds-mono">09:00</span>' })
    + '<div class="ds-menu__sep" role="separator"></div>'
    + mi({ title: 'Pick a date and time', tick: false });
  const menu = (inner, { id = '', label, title = '', desc = '', floating = false, demo = false } = {}) =>
    '<div class="' + cls(floating ? 'ds ds-menu' : 'ds-menu is-open') + '" role="menu"' + attr({ id: id || false, 'aria-label': label, hidden: floating, 'data-ds-demo': demo ? true : false }) + '>'
    + (title ? '<div class="ds-menu__title">' + esc(title) + '</div>' : '') + (desc ? '<div class="ds-menu__desc">' + esc(desc) + '</div>' : '') + inner + '</div>';
  const sw = ({ on = false, state = '', disabled = false, label = 'Pin to the workbench', demo = false } = {}) =>
    '<button type="button" class="' + cls('ds-switch', state) + '" role="switch"' + attr({ 'aria-checked': on ? 'true' : 'false', 'aria-label': label, disabled, 'data-ds-demo': demo ? true : false }) + '><span class="ds-switch__knob"></span></button>';
  // on: true or false makes the row a switch: the row is the control and the switch in it is drawn.
  const sheetRow = (ic, label, { right = '', danger = false, state = '', disabled = false, on = null, demo = false } = {}) =>
    '<button type="button" class="' + cls('ds-sheet__row', danger && 'ds-sheet__row--danger', state) + '"' + attr({ disabled, role: on === null ? false : 'switch', 'aria-checked': on === null ? false : (on ? 'true' : 'false'), 'data-ds-demo': demo ? true : false }) + '>'
    + I(ic) + '<span>' + esc(label) + '</span>' + (on === null ? right : drawnSwitch) + '</button>';
  const sheetValue = (t, go = true) => '<span class="ds-sheet__value">' + (t ? '<span class="ds-mono">' + esc(t) + '</span>' : '') + (go ? I('chevron-right') : '') + '</span>';
  const sheet = ({ id = '', floating = false } = {}) =>
    '<div class="' + cls(floating ? 'ds ds-scrim' : 'ds-scrim is-open') + '"' + attr({ hidden: floating }) + '></div>'
    + '<div class="' + cls(floating ? 'ds ds-sheet' : 'ds-sheet is-open') + '" role="dialog" aria-modal="true"' + attr({ id: id || false, 'aria-labelledby': (id || 'dsp-sheet-static') + '-t', hidden: floating }) + '>'
    + '<div class="ds-sheet__grab"></div><div class="ds-sheet__title" id="' + esc((id || 'dsp-sheet-static') + '-t') + '">Crundi wrap, wake</div>'
    + sheetRow('key', 'Secrets for this chat', { right: sheetValue('2') })
    + sheetRow('pin', 'Pin to the workbench', { on: true, demo: true })
    + sheetRow('maximize', 'Full screen')
    + sheetRow('clock', 'Scheduled messages', { right: sheetValue('1') })
    + sheetRow('x', 'Close panel', { danger: true })
    + '</div>';
  const card = ({ click = false, state = '' } = {}) =>
    '<' + (click ? 'button type="button"' : 'div') + ' class="' + cls('ds-card', click && 'ds-card--click', state) + '">'
    + '<span class="ds-card__title">Native browser: lower drawing lag</span><span class="ds-card__body">Browsing feels smooth but laggy, like a stream. Every frame takes a copy through the CPU, so the picture arrives a moment after the pointer moved, and fast scrolling tears.</span>'
    + '<span class="ds-card__meta"><span class="ds-card__stat">' + I('check') + '<span class="ds-mono">0/3</span></span><span class="ds-card__stat">' + I('paperclip') + '<span class="ds-mono">2</span></span></span>'
    + '</' + (click ? 'button' : 'div') + '>';
  const dot = (kind, { rail = false, live = false, label = '' } = {}) =>
    '<span class="' + cls('ds-dot', kind && 'ds-dot--' + kind, rail && 'ds-dot--rail', live && 'is-live') + '"' + (label ? ' role="img" aria-label="' + esc(label) + '"' : ' aria-hidden="true"') + '></span>';
  const row = ({ lead = dot('ok', { label: 'Passed' }), name = 'Homepool access keys', sub = '', value = '19 Nov', click = true, sm = false, state = '', on = false } = {}) =>
    '<' + (click ? 'button type="button"' : 'div') + ' class="' + cls('ds-row', click && 'ds-row--click', sm && 'ds-row--sm', state) + '"' + attr({ 'aria-selected': on ? 'true' : false }) + '>' + lead
    + '<span class="ds-row__name">' + esc(name) + '</span>' + (sub ? '<span class="ds-row__sub">' + esc(sub) + '</span>' : '') + '<span class="ds-row__value ds-mono">' + esc(value) + '</span></' + (click ? 'button' : 'div') + '>';

  // ─── the page's own pieces ───
  // A specimen in a state grid, a menu opened in place and a sheet in its frame are pictures of a
  // state: they are inert, so Tab goes from one live example to the next and a specimen labelled
  // Hover never takes a real focus ring. Everything that can be tried is under "Live".
  const grid = (heads, rows, first = 112) =>
    '<div class="dsp-scroll"><div class="dsp-grid" style="grid-template-columns: ' + first + 'px repeat(' + heads.length + ', auto)">'
    + '<span class="dsp-grid__h"></span>' + heads.map((x) => '<span class="dsp-grid__h">' + esc(x) + '</span>').join('')
    + rows.map((r) => '<span class="dsp-grid__r">' + esc(r[0]) + '</span>' + heads.map((hd, i) => '<span class="dsp-cell" inert' + (r[i + 1] ? ' data-state="' + esc(hd) + '"' : '') + '>' + (r[i + 1] || '') + '</span>').join('')).join('')
    + '</div></div>';
  const block = (title, classes, note, body, { wide = false, id = '' } = {}) =>
    '<article class="' + cls('dsp-block', wide && 'dsp-block--wide') + '"' + (id ? ' id="' + id + '"' : '') + '><h3>' + esc(title) + '</h3><p><span class="dsp-code">' + esc(classes) + '</span>' + (note ? ' ' + esc(note) : '') + '</p>' + body + '</article>';
  const live = (label, inner) => '<div class="dsp-live"><span class="dsp-live__l">' + esc(label) + '</span>' + inner + '</div>';
  const swatch = (name, role, extra = '') =>
    '<div class="dsp-sw"><div class="dsp-sw__c" style="background: var(' + name + ')' + extra + '"></div><div class="dsp-sw__t"><div class="dsp-name">' + name + '</div><div class="dsp-val">' + esc(val(name)) + '</div><div class="dsp-role">' + esc(role) + '</div></div></div>';
  const bar = (name) => '<div class="dsp-bar"><span class="dsp-name">' + name + '</span><span class="dsp-val">' + esc(val(name)) + '</span><i style="width: var(' + name + ')"></i></div>';
  const oldSample = (name, kind) =>
    kind === 'colour' ? '<i class="dsp-old dsp-old--c" style="background: var(' + name + ')"></i>'
      : kind === 'fill' ? '<i class="dsp-old dsp-old--c" style="background: var(' + name + ')"></i>'
        : kind === 'radius' ? '<i class="dsp-old dsp-old--r" style="border-radius: var(' + name + ')"></i>'
          : kind === 'shadow' ? '<i class="dsp-old dsp-old--s" style="box-shadow: var(' + name + ')"></i>'
            : kind === 'font' ? '<span style="font-family: var(' + name + ')">Aa 0123</span>'
              : '<span class="dsp-val">' + esc(root[name] || '') + '</span>';

  const S = { hover: 'is-hover', focus: 'is-focus', active: 'is-active' };
  const sections = [
    ['colour', 'Colour'], ['type', 'Type'], ['spacing', 'Spacing'], ['radii', 'Radii'], ['elevation', 'Elevation'], ['motion', 'Motion'],
    ['icons', 'Icons'], ['components', 'Components'], ['reduced-motion', 'Reduced motion'], ['old-names', 'Old names in the scope'], ['decided', 'Decided in phase 1'],
  ];

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0e0f11">
<meta name="robots" content="noindex">
<title>Crundi design system</title>
<link rel="icon" href="/assets/icon_32x32.png">
<style>
${rootCss}
${dsCss}
/* ─── The style page's own layout: dsp- classes, used nowhere else ─── */
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; }
html { scrollbar-color: var(--bg3) var(--bg0); }
.dsp { background: var(--bg0); min-height: 100vh; }
.dsp-scroll, .dsp-tablewrap { scrollbar-width: thin; scrollbar-color: var(--bg3) transparent; }
.dsp-page { max-width: 1440px; margin: 0 auto; padding: 32px 32px 64px; }
.dsp-head h1 { margin: 0; font-size: 20px; line-height: 1.3; font-weight: 500; }
.dsp-head p { margin: 4px 0 0; color: var(--t2); max-width: 76ch; }
.dsp-toc { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 16px; font-size: 12px; }
.dsp-toc a { color: var(--t2); text-decoration: none; border-radius: 4px; }
.dsp-toc a:hover { color: var(--t1); }
.dsp-toc a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dsp-sec { margin-top: 48px; }
.dsp-sec > h2 { margin: 0 0 4px; font-size: 16px; line-height: 1.4; font-weight: 500; }
.dsp-lead { margin: 0 0 16px; color: var(--t2); font-size: 12.5px; line-height: 1.55; max-width: 84ch; }
.dsp-sub { margin: 24px 0 8px; font-size: 13px; font-weight: 500; }
.dsp-code, .dsp-name { font: 500 12px/1.5 var(--mono); color: var(--t1); }
.dsp-val { font: 400 11px/1.5 var(--mono); color: var(--t3); overflow-wrap: anywhere; }
.dsp-role { margin-top: 4px; font-size: 12px; line-height: 1.5; color: var(--t2); }
.dsp-grow { flex: 1; }
.dsp-short { display: none; }
/* colour */
.dsp-sws { display: grid; grid-template-columns: repeat(auto-fill, minmax(216px, 1fr)); gap: 12px; }
.dsp-sw { border: 1px solid var(--line); border-radius: var(--r-card); overflow: hidden; background: var(--bg1); }
.dsp-sw__c { height: 48px; border-bottom: 1px solid var(--line); }
.dsp-sw__t { padding: 8px 12px 12px; }
.dsp-pairs { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.dsp-pair { padding: 12px; border: 1px solid var(--line); border-radius: var(--r-card); }
.dsp-pair b { display: block; font-size: 13px; font-weight: 500; }
.dsp-pair span { display: block; margin-top: 4px; font: 400 11px/1.5 var(--mono); }
/* type */
.dsp-types { display: grid; grid-template-columns: 168px 232px minmax(0, 1fr); gap: 12px 24px; align-items: baseline; }
/* a sample may be one long word (a path): it breaks inside its cell and never pushes the page wider */
.dsp-types > span { min-width: 0; overflow-wrap: anywhere; }
.dsp-types > span:nth-child(3n + 1) { font-size: 12px; color: var(--t2); }
.dsp-t-smbtn { font-size: 12px; line-height: 1.5; font-weight: 500; }
.dsp-t-sheet { font-size: 15px; line-height: 1.6; }
.dsp-t-phone { font-size: 14px; line-height: 1.6; }
.dsp-weights { display: flex; flex-wrap: wrap; gap: 8px 32px; margin-top: 8px; font-size: 20px; line-height: 1.4; }
.dsp-weights small { display: block; font: 400 11px/1.5 var(--mono); color: var(--t3); }
.dsp-figs { margin-top: 16px; font-size: 13px; line-height: 1.6; color: var(--t2); }
/* spacing, radii, elevation */
.dsp-bars { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 32px; }
.dsp-bar { display: grid; grid-template-columns: 88px 48px minmax(0, 1fr); align-items: center; gap: 12px; min-height: 24px; }
.dsp-bar i { display: block; height: 8px; border-radius: 2px; background: var(--t3); }
.dsp-radii { display: flex; flex-wrap: wrap; gap: 16px; }
.dsp-rad { width: 136px; }
.dsp-rad i { display: block; height: 64px; margin-bottom: 8px; background: var(--bg2); border: 1px solid var(--line-2); }
.dsp-elev { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; align-items: start; }
.dsp-step { padding: 12px; border: 1px solid var(--line); border-radius: var(--r-card); }
.dsp-step .dsp-step { margin-top: 12px; }
.dsp-float { padding: 16px; border: 1px solid var(--line-2); border-radius: 12px; background: var(--bg2); box-shadow: var(--shadow-float); margin: 8px 16px 40px; }
.dsp-scrimbox { position: relative; height: 136px; padding: 12px; border: 1px solid var(--line); border-radius: var(--r-card); overflow: hidden; }
.dsp-scrimbox i { position: absolute; left: 50%; top: 0; right: 0; bottom: 0; background: var(--scrim); }
/* motion */
.dsp-mos { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; }
.dsp-mo { display: block; width: 100%; margin: 0; padding: 12px; border: 1px solid var(--line); border-radius: var(--r-card); background: var(--bg1); color: inherit; font: inherit; text-align: left; cursor: pointer; }
.dsp-mo:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.dsp-mo__track { display: block; height: 24px; margin-top: 8px; border-radius: 6px; background: var(--bg0); }
.dsp-mo__dot { display: block; width: 24px; height: 24px; border-radius: 6px; background: var(--t1); transition: transform var(--t-fast) var(--ease); }
.dsp-mo--enter .dsp-mo__dot { transition-duration: var(--t-enter); }
.dsp-mo--still .dsp-mo__dot { transition: none; }
.dsp-mo:hover .dsp-mo__dot, .dsp-mo:focus-visible .dsp-mo__dot { transform: translateX(160px); }
/* icons */
.dsp-icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 4px; }
.dsp-icon { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 12px 4px; border-radius: var(--r-ctl); color: var(--t1); }
.dsp-icon .ic { width: 16px; height: 16px; }
.dsp-icon span { font: 400 11px/1.3 var(--mono); color: var(--t3); text-align: center; overflow-wrap: anywhere; }
/* components */
.dsp-blocks { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; align-items: start; }
.dsp-block { min-width: 0; padding: 16px; border: 1px solid var(--line); border-radius: var(--r-panel); background: var(--bg1); }
.dsp-block--wide { grid-column: 1 / -1; }
.dsp-block > h3 { margin: 0; font-size: 13px; line-height: 1.5; font-weight: 500; }
.dsp-block > p { margin: 2px 0 12px; font-size: 12px; line-height: 1.5; color: var(--t2); }
.dsp-block > p .dsp-code { font-weight: 400; color: var(--t3); }
.dsp-block > h3.dsp-sub { margin: 24px 0 8px; }
.dsp-scroll { overflow-x: auto; margin: 0 -16px; padding: 4px 16px 12px; }
.dsp-grid { display: grid; gap: 12px 16px; align-items: center; justify-items: start; width: max-content; }
.dsp-grid__h { font-size: 12px; color: var(--t3); white-space: nowrap; }
.dsp-grid__r { font-size: 12px; color: var(--t2); white-space: nowrap; }
.dsp-cell { display: inline-flex; align-items: center; gap: 8px; min-height: 24px; }
.dsp-surf2, .dsp-surf3 { display: inline-flex; padding: 8px 12px; border-radius: var(--r-ctl); background: var(--bg2); }
.dsp-surf3 { background: var(--bg3); }
.dsp-w190 { width: 190px; max-width: 100%; }
.dsp-w220 { width: 220px; max-width: 100%; }
.dsp-w280 { width: 280px; max-width: 100%; }
.dsp-w320 { width: 320px; max-width: 100%; }
.dsp-w400 { width: 400px; max-width: 100%; }
.dsp-live { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--line); }
.dsp-live__l { flex-basis: 100%; font-size: 12px; color: var(--t3); }
.dsp-live > * { max-width: 100%; }
/* wrapped rows 16 apart: a 28 tab is 44 high to the finger, and no area lies on the row above */
.dsp-tabswrap { flex-wrap: wrap; row-gap: 16px; }
/* a composer sample's room is measured on its wrapper: what its bar folds depends on that, not on the screen */
.dsp-bleed { container: dsp-comp / inline-size; }
/* the model pill is the one piece of the bar that may shrink: its name gives way with an ellipsis, last of all */
.dsp-mp { flex: 0 1 auto; min-width: 36px; }
.dsp-mn { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsp-static .ds-menu { position: static; display: inline-block; vertical-align: top; }
.dsp-menus { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
.dsp-frame { position: relative; width: 390px; max-width: 100%; height: 440px; border: 1px solid var(--line); border-radius: var(--r-panel); overflow: hidden; background: var(--bg0); }
.dsp-frame .ds-scrim, .dsp-frame .ds-sheet { position: absolute; }
.dsp-frame__bg { padding: 16px; color: var(--t2); font-size: 14px; line-height: 1.6; }
.dsp-pairrow { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
.dsp-pairrow > * { min-width: 0; max-width: 100%; }
.dsp-fill { flex: 1 1 320px; }
.dsp-wfit { width: 420px; max-width: 100%; }
.dsp-dots { display: flex; flex-wrap: wrap; gap: 12px 24px; align-items: center; }
.dsp-dotl { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--t2); }
.dsp-railsq { position: relative; display: inline-grid; place-items: center; width: 36px; height: 36px; border-radius: 10px; background: var(--bg1); border: 1px solid var(--line); font: 500 11px/1 var(--mono); color: var(--t2); }
.dsp-railsq .ds-dot { position: absolute; right: -2px; bottom: -2px; }
.dsp-dots--rail { margin-top: 16px; }
.dsp-dotl .ic { width: 18px; height: 18px; color: var(--t2); }
/* old names */
.dsp-tablewrap { overflow-x: auto; }
.dsp-table { width: 100%; min-width: 720px; border-collapse: collapse; font-size: 12px; }
.dsp-table th { padding: 8px 12px 8px 0; text-align: left; font-weight: 400; color: var(--t3); border-bottom: 1px solid var(--line-2); white-space: nowrap; }
.dsp-table td { padding: 8px 12px 8px 0; border-bottom: 1px solid var(--line); vertical-align: middle; color: var(--t2); }
.dsp-old { display: inline-block; width: 40px; height: 24px; vertical-align: middle; }
.dsp-old--c { border-radius: 4px; border: 1px solid var(--line); }
.dsp-old--r { background: var(--bg2); border: 1px solid var(--line-2); }
.dsp-old--s { border-radius: 6px; background: var(--bg2); }
.dsp-decided { display: grid; grid-template-columns: 216px minmax(0, 1fr); gap: 12px 24px; font-size: 12.5px; line-height: 1.55; max-width: 1040px; }
.dsp-decided dt { color: var(--t1); font-weight: 500; }
.dsp-decided dd { margin: 0; color: var(--t2); }
@media (max-width: 1100px) { .dsp-blocks { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 640px) {
  .dsp-page { padding: 16px 16px 48px; }
  .dsp-sec { margin-top: 40px; }
  .dsp-types { grid-template-columns: minmax(0, 1fr); gap: 2px; }
  .dsp-types > span:nth-child(3n) { margin-bottom: 12px; }
  .dsp-bars { grid-template-columns: minmax(0, 1fr); }
  .dsp-decided { grid-template-columns: minmax(0, 1fr); gap: 2px; }
  .dsp-decided dd { margin-bottom: 12px; }
  .dsp-mo:hover .dsp-mo__dot, .dsp-mo:focus-visible .dsp-mo__dot { transform: translateX(120px); }
  /* a grid becomes a list: each variant's name, then every state under its own name, so nothing is off to the side */
  .dsp-scroll { overflow: visible; margin: 0; padding: 0; }
  .dsp-grid { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 16px; width: auto; }
  .dsp-grid__h { display: none; }
  .dsp-grid__r { flex-basis: 100%; margin-top: 8px; color: var(--t1); }
  .dsp-cell { flex-direction: column; align-items: flex-start; gap: 4px; max-width: 100%; min-height: 0; }
  .dsp-cell::before { content: attr(data-state); font-size: 11px; line-height: 1.5; color: var(--t3); }
  .dsp-cell:empty { display: none; }
  /* on a phone the permission pill takes its short label; the model pill stays in the bar */
  .dsp-long { display: none; }
  .dsp-short { display: inline; }
  /* a chat panel on a phone reaches the screen's edges; this page's blocks do not, so the composer
     samples take most of their block's padding and their bar has about a panel's room */
  .dsp-bleed { width: calc(100% + 24px); max-width: none; margin: 0 -12px; }
  .dsp-cell:has(> .dsp-bleed) { width: 100%; }
  /* the old names: a block per name, each value under its column's name, so nothing is off to the side */
  .dsp-tablewrap { overflow: visible; }
  .dsp-table { display: block; min-width: 0; }
  .dsp-table thead { display: none; }
  .dsp-table tbody { display: block; }
  .dsp-table tr { display: grid; grid-template-columns: 112px minmax(0, 1fr); gap: 4px 12px; align-items: center; padding: 12px 0; border-bottom: 1px solid var(--line); }
  .dsp-table td { display: contents; }
  .dsp-table td:first-child > * { grid-column: 1 / -1; }
  .dsp-table td[data-h]::before { content: attr(data-h); font-size: 11px; line-height: 1.5; color: var(--t3); }
  .dsp-table td[data-h]:empty::after { content: ""; }
}
/* What a composer bar gives up, by the composer's own width, as on /dev/style/layout (the same numbers: they
   hold for the widest model name with Stop showing): under 367 the model pill reads its family alone, under
   345 the permission pill is its icon alone, under 318 the model pill loses its chevron, and last the
   model's name gives way with an ellipsis. Voice and Send never move. */
@container dsp-comp (width < 367px) { .dsp-ver { display: none; } }
@container dsp-comp (width < 345px) { .dsp-short { display: none; } }
@container dsp-comp (width < 318px) { .dsp-mp > .ds-pill__chev { display: none; } }
</style>
</head>
<body class="ds dsp" data-version="${esc(version)}">
<main class="dsp-page">
  <header class="dsp-head">
    <h1>Crundi design system</h1>
    <p>Every token and every shared component, as built, in each of its states. This page exists only on a dev Crundi and nothing links to it. The values come from the app's own token block and the scope class <span class="dsp-code">ds</span>; the design is docs/design-system.md.</p>
    <nav class="dsp-toc" aria-label="Sections">${sections.map(([id, t]) => '<a href="#' + id + '">' + esc(t) + '</a>').join('')}</nav>
  </header>

  <section class="dsp-sec" id="colour">
    <h2>Colour</h2>
    <p class="dsp-lead">A graphite ramp with hairlines, three text roles, and status colours that mean one thing each. Indigo is the focus ring and the selection, never a fill on chrome. The brand and Cru colours stay inside the mark and Cru's field.</p>
    <div class="dsp-sws">${COLOUR_ROLES.map(([n, r]) => swatch(n, r)).join('')}</div>
    <h3 class="dsp-sub">Contrast</h3>
    <div class="dsp-pairs">${CONTRAST.map(([fg, bg, ratio, what]) => '<div class="dsp-pair" style="background: var(' + bg + '); color: var(' + fg + ')"><b>' + esc(what) + '</b><span>' + fg + ' on ' + bg + ', ' + ratio + '</span></div>').join('')}</div>
  </section>

  <section class="dsp-sec" id="type">
    <h2>Type</h2>
    <p class="dsp-lead">Geist for words, Geist Mono for figures, paths, commands and timers, both served by Crundi. Hierarchy comes from size and colour; 600 is bundled and used by no shared component. Sentence case, no italic.</p>
    <div class="dsp-types">${TYPE_ROLES.map(([role, spec, how, c, sample]) => '<span>' + esc(role) + '</span><span class="dsp-val">' + esc(spec) + '<br>' + esc(how) + '</span><span' + (c ? ' class="' + c + '"' : '') + '>' + esc(sample) + '</span>').join('')}</div>
    <h3 class="dsp-sub">Families and weights</h3>
    <div class="dsp-weights">
      <span style="font-weight:400">Steady, exact<small>--sans, Geist 400</small></span>
      <span style="font-weight:500">Steady, exact<small>Geist 500</small></span>
      <span style="font-weight:600">Steady, exact<small>Geist 600</small></span>
      <span class="ds-mono" style="font-weight:400">node --test<small>--mono, Geist Mono 400</small></span>
      <span class="ds-mono" style="font-weight:500">node --test<small>Geist Mono 500</small></span>
    </div>
    <div class="dsp-val">--sans: ${esc(val('--sans'))}<br>--mono: ${esc(val('--mono'))}</div>
    <div class="dsp-figs ds-mono">Tabular figures line up:<br>1,111.10 &nbsp; 0:42 &nbsp; 272.2k<br>8,888.80 &nbsp; 9:08 &nbsp; 123.9k</div>
  </section>

  <section class="dsp-sec" id="spacing">
    <h2>Spacing</h2>
    <p class="dsp-lead">A 4 px grid, with 2 inside small controls, and the five control heights: pill, small button and icon button, button, field, phone row.</p>
    <div class="dsp-bars">${['--s-05', '--s-1', '--s-2', '--s-3', '--s-4', '--s-5', '--s-6', '--s-8', '--h-pill', '--h-sm', '--h-ctl', '--h-field', '--h-row'].map(bar).join('')}</div>
  </section>

  <section class="dsp-sec" id="radii">
    <h2>Radii</h2>
    <p class="dsp-lead">Controls 8, cards and panels 12, sheets 16 on top. Inside them: pills, segmented items and menu items 6, sheet rows 8, keycaps 4. An inner radius is the outer one less the padding between, never under 4: a menu is 12 with 6 padding, so its items are 6; a sheet is 16 with 8, so its rows are 8.</p>
    <div class="dsp-radii">
      <div class="dsp-rad"><i style="border-radius:4px"></i><div class="dsp-name">4px</div><div class="dsp-role">Keycap</div></div>
      <div class="dsp-rad"><i style="border-radius:6px"></i><div class="dsp-name">6px</div><div class="dsp-role">Pill, segmented item, menu item</div></div>
      <div class="dsp-rad"><i style="border-radius:var(--r-ctl)"></i><div class="dsp-name">--r-ctl</div><div class="dsp-val">${esc(val('--r-ctl'))}</div><div class="dsp-role">Controls, sheet rows</div></div>
      <div class="dsp-rad"><i style="border-radius:var(--r-card)"></i><div class="dsp-name">--r-card</div><div class="dsp-val">${esc(val('--r-card'))}</div><div class="dsp-role">Cards</div></div>
      <div class="dsp-rad"><i style="border-radius:var(--r-panel)"></i><div class="dsp-name">--r-panel</div><div class="dsp-val">${esc(val('--r-panel'))}</div><div class="dsp-role">Panels</div></div>
      <div class="dsp-rad"><i style="border-radius:var(--r-sheet) var(--r-sheet) 0 0"></i><div class="dsp-name">--r-sheet</div><div class="dsp-val">${esc(val('--r-sheet'))}</div><div class="dsp-role">Sheets, on top only</div></div>
    </div>
  </section>

  <section class="dsp-sec" id="elevation">
    <h2>Elevation</h2>
    <p class="dsp-lead">Depth is surface steps and hairlines. Only a floating menu casts a shadow, and a phone sheet sits over the scrim.</p>
    <div class="dsp-elev">
      <div class="dsp-step" style="background:var(--bg0)"><span class="dsp-name">--bg0</span> <span class="dsp-val">with --line</span>
        <div class="dsp-step" style="background:var(--bg1)"><span class="dsp-name">--bg1</span>
          <div class="dsp-step" style="background:var(--bg2)"><span class="dsp-name">--bg2</span>
            <div class="dsp-step" style="background:var(--bg3);border-color:var(--line-2)"><span class="dsp-name">--bg3</span> <span class="dsp-val">with --line-2</span></div></div></div></div>
      <div><div class="dsp-float"><div class="dsp-name">--shadow-float</div><div class="dsp-val">${esc(val('--shadow-float'))}</div><div class="dsp-role">Floating menus only</div></div></div>
      <div class="dsp-scrimbox"><div class="dsp-name">--scrim</div><div class="dsp-val">${esc(val('--scrim'))}</div><div class="dsp-role">The right half of this box is under the scrim, as a screen is under a phone sheet.</div><i></i></div>
    </div>
  </section>

  <section class="dsp-sec" id="motion">
    <h2>Motion</h2>
    <p class="dsp-lead">One curve, <span class="dsp-code">--ease</span> ${esc(val('--ease'))}. Feedback takes <span class="dsp-code">--t-fast</span> ${esc(val('--t-fast'))}, entering takes <span class="dsp-code">--t-enter</span> ${esc(val('--t-enter'))}. Only colour, background, opacity and transform move. Hover or focus a box to see it; the third is the still version.</p>
    <div class="dsp-mos">
      <button type="button" class="dsp-mo"><span class="dsp-name">--t-fast</span> <span class="dsp-val">${esc(val('--t-fast'))}, feedback</span><span class="dsp-mo__track"><span class="dsp-mo__dot"></span></span></button>
      <button type="button" class="dsp-mo dsp-mo--enter"><span class="dsp-name">--t-enter</span> <span class="dsp-val">${esc(val('--t-enter'))}, entering</span><span class="dsp-mo__track"><span class="dsp-mo__dot"></span></span></button>
      <button type="button" class="dsp-mo dsp-mo--still"><span class="dsp-name">Still</span> <span class="dsp-val">no movement in between</span><span class="dsp-mo__track"><span class="dsp-mo__dot"></span></span></button>
    </div>
  </section>

  <section class="dsp-sec" id="icons">
    <h2>Icons</h2>
    <p class="dsp-lead">The one set, ICON_PATHS, at stroke 1.5 inside the scope. 14 in buttons and icon buttons, 15 in tabs, 13 in rows, 18 in sheet rows; here at 16. They take their text's colour.</p>
    <div class="dsp-icons">${Object.keys(icons || {}).map((n) => '<div class="dsp-icon">' + I(n) + '<span>' + esc(n) + '</span></div>').join('')}</div>
    <h3 class="dsp-sub">Not in the set yet</h3>
    <p class="dsp-lead">Drawn by the dev pages only. The first five are the Android set's own extras, the last two the drawings on today's Homepool and Workers tabs; a later phase adds them to ICON_PATHS.</p>
    <div class="dsp-icons">${Object.keys(EXTRA_ICONS).filter((n) => !(icons || {})[n]).map((n) => '<div class="dsp-icon">' + icon(EXTRA_ICONS, n) + '<span>' + esc(n) + '</span></div>').join('')}</div>
  </section>

  <section class="dsp-sec" id="components">
    <h2>Components</h2>
    <p class="dsp-lead">One block each: a row per variant, a column per state, drawn with the forced-state classes (is-hover, is-focus, is-active), then an example that works with mouse and keyboard.</p>
    <div class="dsp-blocks">
      ${block('Button', 'ds-btn, --primary, --ghost, --danger, --sm', '32 high, 28 small. One primary per view.', grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Disabled', 'Busy'], [
        ['Default', btn('Resume', { ic: 'play' }), btn('Resume', { ic: 'play', state: S.hover }), btn('Resume', { ic: 'play', state: S.focus }), btn('Resume', { ic: 'play', state: S.active }), btn('Resume', { ic: 'play', disabled: true }), btn('Resuming…', { busy: true })],
        ['Primary', btn('Compact and resume', { v: 'primary' }), btn('Compact and resume', { v: 'primary', state: S.hover }), btn('Compact and resume', { v: 'primary', state: S.focus }), btn('Compact and resume', { v: 'primary', state: S.active }), btn('Compact and resume', { v: 'primary', disabled: true }), btn('Compacting…', { v: 'primary', busy: true })],
        ['Ghost', btn('New session', { v: 'ghost' }), btn('New session', { v: 'ghost', state: S.hover }), btn('New session', { v: 'ghost', state: S.focus }), btn('New session', { v: 'ghost', state: S.active }), btn('New session', { v: 'ghost', disabled: true }), btn('Starting…', { v: 'ghost', busy: true })],
        ['Danger', btn('Delete the run', { v: 'danger', ic: 'trash' }), btn('Delete the run', { v: 'danger', ic: 'trash', state: S.hover }), btn('Delete the run', { v: 'danger', ic: 'trash', state: S.focus }), btn('Delete the run', { v: 'danger', ic: 'trash', state: S.active }), btn('Delete the run', { v: 'danger', ic: 'trash', disabled: true }), btn('Deleting…', { v: 'danger', busy: true })],
        ['Small', btn('Add a trigger', { sm: true, ic: 'plus' }), btn('Add a trigger', { sm: true, ic: 'plus', state: S.hover }), btn('Add a trigger', { sm: true, ic: 'plus', state: S.focus }), btn('Add a trigger', { sm: true, ic: 'plus', state: S.active }), btn('Add a trigger', { sm: true, ic: 'plus', disabled: true }), btn('Adding…', { sm: true, busy: true })],
        ['Small primary', btn('Add task', { sm: true, v: 'primary', ic: 'plus' }), btn('Add task', { sm: true, v: 'primary', ic: 'plus', state: S.hover }), btn('Add task', { sm: true, v: 'primary', ic: 'plus', state: S.focus }), btn('Add task', { sm: true, v: 'primary', ic: 'plus', state: S.active }), btn('Add task', { sm: true, v: 'primary', ic: 'plus', disabled: true }), btn('Adding…', { sm: true, v: 'primary', busy: true })],
        ['Small ghost', btn('Peek', { sm: true, v: 'ghost', ic: 'eye' }), btn('Peek', { sm: true, v: 'ghost', ic: 'eye', state: S.hover }), btn('Peek', { sm: true, v: 'ghost', ic: 'eye', state: S.focus }), btn('Peek', { sm: true, v: 'ghost', ic: 'eye', state: S.active }), btn('Peek', { sm: true, v: 'ghost', ic: 'eye', disabled: true }), btn('Opening…', { sm: true, v: 'ghost', busy: true })],
        ['Small danger', btn('Delete', { sm: true, v: 'danger', ic: 'trash' }), btn('Delete', { sm: true, v: 'danger', ic: 'trash', state: S.hover }), btn('Delete', { sm: true, v: 'danger', ic: 'trash', state: S.focus }), btn('Delete', { sm: true, v: 'danger', ic: 'trash', state: S.active }), btn('Delete', { sm: true, v: 'danger', ic: 'trash', disabled: true }), btn('Deleting…', { sm: true, v: 'danger', busy: true })],
      ]) + live('Live', btn('Resume', { ic: 'play' }) + btn('Compact and resume', { v: 'primary' }) + btn('New session', { v: 'ghost' }) + btn('Delete the run', { v: 'danger', ic: 'trash' }) + btn('Resuming\u2026', { busy: true })
        + '<a class="ds-btn is-disabled" aria-disabled="true" tabindex="-1">A link, disabled by class</a><span class="ds-t-meta">A busy button ignores the mouse and the keyboard. The class is-disabled only styles, for what cannot take the attribute: the screen takes it out of the tab order.</span>'), { wide: true, id: 'c-button' })}

      ${block('Icon button', 'ds-ib, --row, --count', '28 square, 24 in rows. Always a title and an aria-label.', grid(['Rest', 'Hover', 'Focus', 'Pressed', 'On', 'Open', 'Disabled'], [
        ['Default', ib('pin', 'Pin'), ib('pin', 'Pin', { state: S.hover }), ib('pin', 'Pin', { state: S.focus }), ib('pin', 'Pin', { state: S.active }), ib('pin', 'Pinned', { pressed: 'true' }), ib('more', 'More', { expanded: 'true' }), ib('pin', 'Pin', { disabled: true })],
        ['In a row', ib('x', 'Remove', { row: true }), ib('x', 'Remove', { row: true, state: S.hover }), ib('x', 'Remove', { row: true, state: S.focus }), ib('x', 'Remove', { row: true, state: S.active }), ib('x', 'Remove', { row: true, pressed: 'true' }), ib('x', 'Remove', { row: true, expanded: 'true' }), ib('x', 'Remove', { row: true, disabled: true })],
        ['With count', ib('key', 'Secrets, 2', { count: '2' }), ib('key', 'Secrets, 2', { count: '2', state: S.hover }), ib('key', 'Secrets, 2', { count: '2', state: S.focus }), ib('key', 'Secrets, 2', { count: '2', state: S.active }), ib('key', 'Secrets, 2', { count: '2', pressed: 'true' }), ib('key', 'Secrets, 2', { count: '2', expanded: 'true' }), ib('key', 'Secrets, 2', { count: '2', disabled: true })],
        ['With count, two figures', ib('key', 'Secrets, 12', { count: '12' })],
      ]) + live('Live', ib('refresh', 'Refresh') + ib('pin', 'Pinned to the workbench', { pressed: 'true' }) + ib('maximize', 'Full screen') + ib('x', 'Close')), { id: 'c-ib' })}

      ${block('Split button', 'ds-split, __main, __more', 'One fill, two halves that answer alone: each hovers, takes focus, presses and can be disabled by itself. Its plain half is Send by itself.', grid(['Rest', 'Hover, main', 'Hover, more', 'Focus, main', 'Focus, more', 'Pressed, main', 'Pressed, more', 'Open', 'Disabled', 'Main disabled', 'More disabled'], [
        ['Split', split(), split({ main: S.hover }), split({ more: S.hover }), split({ main: S.focus }), split({ more: S.focus }), split({ main: S.active }), split({ more: S.active }), split({ moreOpen: true }), split({ disabled: true }), split({ mainDisabled: true }), split({ moreDisabled: true })],
        ['Plain half', split({ plain: true }), split({ plain: true, main: S.hover }), '', split({ plain: true, main: S.focus }), '', split({ plain: true, main: S.active }), '', '', split({ plain: true, disabled: true })],
      ], 72) + live('Live: the second half opens Send later', '<span class="ds-split"><button type="button" class="ds-split__main" title="Send" aria-label="Send">' + I('arrow-up') + '</button><button type="button" class="ds-split__more" data-ds-menu="dsp-menu-later" data-ds-align="end" aria-haspopup="menu" aria-expanded="false" title="Send later" aria-label="Send later">' + chev() + '</button></span>'), { wide: true, id: 'c-split' })}

      ${block('Pill', 'ds-pill, --mono, --select, __chev', '24 high, radius 6. Static ones name a thing, in mono when it is a figure; selectable ones open a menu.', grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Open', 'Disabled'], [
        ['Static', pill('Server')],
        ['Static, mono', pill('12.4k', { mono: true })],
        ['Selectable', selPill('Manual'), selPill('Manual', { state: S.hover }), selPill('Manual', { state: S.focus }), selPill('Manual', { state: S.active }), selPill('Manual', { open: true }), selPill('Manual', { disabled: true })],
        ['Selectable, no icon', ...['', S.hover, S.focus, S.active].map((st) => selPill('Opus 5.5', { ic: '', state: st })), selPill('Opus 5.5', { ic: '', open: true }), selPill('Opus 5.5', { ic: '', disabled: true })],
      ]) + live('Live: the permission mode menu, and the same menu on a server that cannot switch to Bypass checks in a running chat', selPill('Manual', { more: { 'data-ds-menu': 'dsp-menu-perm' } }) + selPill('Manual', { more: { 'data-ds-menu': 'dsp-menu-perm-off', 'aria-label': 'Manual, on a server without the switch' } })), { wide: true, id: 'c-pill' })}

      ${block('Segmented control', 'ds-seg, ds-seg__item', 'Two to four options. Left and Right move focus; the screen chooses.', grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Disabled'], [
        ['Two', seg(['Board', 'List'], 0), seg(['Board', 'List'], 0, { state: 1, stateCls: S.hover }), seg(['Board', 'List'], 0, { state: 1, stateCls: S.focus }), seg(['Board', 'List'], 0, { state: 1, stateCls: S.active }), seg(['Board', 'List'], 0, { disabled: true })],
        ['Three', seg(['Day', 'Week', 'Month'], 1), seg(['Day', 'Week', 'Month'], 1, { state: 2, stateCls: S.hover }), seg(['Day', 'Week', 'Month'], 1, { state: 1, stateCls: S.focus }), seg(['Day', 'Week', 'Month'], 1, { state: 0, stateCls: S.active }), seg(['Day', 'Week', 'Month'], 1, { disabled: true })],
        ['Four', seg(['All', 'Open', 'Done', 'Mine'], 3), seg(['All', 'Open', 'Done', 'Mine'], 3, { state: 1, stateCls: S.hover }), seg(['All', 'Open', 'Done', 'Mine'], 3, { state: 1, stateCls: S.focus }), seg(['All', 'Open', 'Done', 'Mine'], 3, { state: 1, stateCls: S.active }), seg(['All', 'Open', 'Done', 'Mine'], 3, { disabled: true })],
      ]) + live('Live', seg(['Board', 'List'], 0, { demo: true }) + seg(['Day', 'Week', 'Month', 'All'], 1, { demo: true, label: 'Period' })), { wide: true, id: 'c-seg' })}

      ${block('Tab', 'ds-tabs, ds-tab', '28 high, icon 15. The current one sits on --bg3 with an inner top highlight.', grid(['Rest', 'Hover', 'On', 'Focus', 'Pressed', 'Disabled'], [
        ['Text', tabEl('Kanban'), tabEl('Kanban', { state: S.hover }), tabEl('Kanban', { on: true }), tabEl('Kanban', { state: S.focus }), tabEl('Kanban', { state: S.active }), tabEl('Kanban', { disabled: true })],
        ['With icon', tabEl('Kanban', { ic: 'kanban' }), tabEl('Kanban', { ic: 'kanban', state: S.hover }), tabEl('Kanban', { ic: 'kanban', on: true }), tabEl('Kanban', { ic: 'kanban', state: S.focus }), tabEl('Kanban', { ic: 'kanban', state: S.active }), tabEl('Kanban', { ic: 'kanban', disabled: true })],
      ]) + live('Live', '<div class="ds-tabs dsp-tabswrap" role="tablist" aria-label="Tools" data-ds-demo>' + tabEl('Workbench', { ic: 'terminal', on: true }) + tabEl('Git', { ic: 'git-branch' }) + tabEl('Files', { ic: 'folder' }) + tabEl('Kanban', { ic: 'kanban' }) + '</div>'), { wide: true, id: 'c-tab' })}

      ${block('Text field', 'ds-field, ds-field__input', '40 high. The placeholder says what happens.', grid(['Rest', 'Filled', 'Focus', 'Invalid', 'Disabled'], [
        ['Plain', '<span class="dsp-w220">' + field() + '</span>', '<span class="dsp-w220">' + field({ value: 'restart' }) + '</span>', '<span class="dsp-w220">' + field({ value: 'restart', state: S.focus }) + '</span>', '<span class="dsp-w220">' + field({ value: 'two words', invalid: true }) + '</span>', '<span class="dsp-w220">' + field({ disabled: true }) + '</span>'],
        ['With icon', '<span class="dsp-w220">' + field({ ic: 'key', placeholder: 'Name the secret', label: 'Secret name' }) + '</span>', '<span class="dsp-w220">' + field({ ic: 'key', value: 'GITHUB_TOKEN', label: 'Secret name' }) + '</span>', '<span class="dsp-w220">' + field({ ic: 'key', value: 'GITHUB_TOKEN', state: S.focus, label: 'Secret name' }) + '</span>', '<span class="dsp-w220">' + field({ ic: 'key', value: 'github token', invalid: true, label: 'Secret name' }) + '</span>', '<span class="dsp-w220">' + field({ ic: 'key', placeholder: 'Name the secret', disabled: true, label: 'Secret name' }) + '</span>'],
        ['With a tool', '<span class="dsp-w220">' + field({ tool: true }) + '</span>', '<span class="dsp-w220">' + field({ tool: true, value: 'restart' }) + '</span>', '<span class="dsp-w220">' + field({ tool: true, value: 'restart', state: S.focus }) + '</span>', '<span class="dsp-w220">' + field({ tool: true, value: 'two words', invalid: true }) + '</span>', '<span class="dsp-w220">' + field({ tool: true, disabled: true }) + '</span>'],
        ['With a keycap', '<span class="dsp-w220">' + field({ ic: 'search', placeholder: 'Jump to', label: 'Jump to', key: 'Ctrl K' }) + '</span>', '', '<span class="dsp-w220">' + field({ ic: 'search', placeholder: 'Jump to', label: 'Jump to', key: 'Ctrl K', state: S.focus }) + '</span>'],
      ]) + live('Live: Tab from the text to its tool moves the ring from the box to the tool', '<span class="dsp-w320">' + field() + '</span><span class="dsp-w320">' + field({ tool: true, value: 'restart', label: 'Search again' }) + '</span>'), { wide: true, id: 'c-field' })}

      ${block('Composer field', 'ds-composer, __text, __bar', 'Grows from 36 with its content up to 40% of the viewport, then scrolls. The bar holds the tools; phase 3 fills it. Disabled, the whole box is at 40% once, its tools with it.', grid(['Rest', 'Focus', 'Disabled'], [
        ['Chat', '<span class="dsp-w400 dsp-bleed">' + composer() + '</span>', '<span class="dsp-w400 dsp-bleed">' + composer({ state: S.focus }) + '</span>', '<span class="dsp-w400 dsp-bleed">' + composer({ disabled: true }) + '</span>'],
      ], 56) + live('Live: the pills open the permission mode and the model menu', '<span class="dsp-wfit dsp-bleed">' + composer({ menus: true }) + '</span>'), { wide: true, id: 'c-composer' })}

      ${block('Keycap', 'ds-kbd', 'Geist Mono 11, radius 4, a 2 px bottom edge. Never decoration; a clickable one is a button.', grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Disabled'], [
        ['Static', kbd('Ctrl K')],
        ['Clickable', kbd('Enter', { button: true }), kbd('Enter', { button: true, state: S.hover }), kbd('Enter', { button: true, state: S.focus }), kbd('Enter', { button: true, state: S.active }), kbd('Enter', { button: true, disabled: true })],
      ]) + live('Live', kbd('Esc', { button: true }) + kbd('Tab', { button: true }) + kbd('Ctrl C', { button: true }) + '<span class="ds-t-meta">Say ' + kbd('Hey Cru') + ' or hold the mic to talk</span>'), { id: 'c-kbd' })}

      ${block('Switch', 'ds-switch, ds-switch__knob', '36 by 22, knob 16. Off: the --bg3 track with a --line-2 edge and a --t3 knob. On: the --t1 track and a --bg0 knob. Phone sheets and settings only.', grid(['Off', 'On', 'Focus, off', 'Focus, on', 'Disabled, off', 'Disabled, on'], [
        ['On --bg1', sw(), sw({ on: true }), sw({ state: S.focus }), sw({ on: true, state: S.focus }), sw({ disabled: true }), sw({ on: true, disabled: true })],
        ['On --bg2', ...[sw(), sw({ on: true }), sw({ state: S.focus }), sw({ on: true, state: S.focus }), sw({ disabled: true }), sw({ on: true, disabled: true })].map((x) => '<span class="dsp-surf2">' + x + '</span>')],
        ['On --bg3', ...[sw(), sw({ on: true })].map((x) => '<span class="dsp-surf3">' + x + '</span>')],
      ], 72) + live('Live', sw({ on: true, demo: true }) + sw({ demo: true, label: 'Enter sends' })), { id: 'c-switch' })}

      ${block('Menu and menu item', 'ds-menu, __title, __desc, __sep, __note; ds-mi, --switch, __tick, __body, __title, __desc, __value', 'Opened in place here: permission mode, Send later, and the model menu (a sample of what phase 3 builds). The live ones are under Pill, Split button and Composer field. An unavailable item stays, takes focus, and says why. The items of one menu all have the tick column or none.',
        '<div class="dsp-static dsp-menus" inert>'
        + menu(permItems(), PERM)
        + menu(laterItems(), LATER)
        + menu(modelItems(), { label: 'Model', title: 'Model' })
        + '</div>'
        + '<h3 class="dsp-sub">Item states</h3>'
        + grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Selected', 'Unavailable'], [
          ['With keycap', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-w190">' + mi({ title: 'Accept edits', desc: 'Edits and deletes project files without asking', right: kbd('2'), role: 'menuitemradio', state: st }) + '</span>'), '<span class="dsp-w190">' + mi({ title: 'Accept edits', desc: 'Edits and deletes project files without asking', right: kbd('2'), role: 'menuitemradio', on: true }) + '</span>', '<span class="dsp-w190">' + mi({ title: 'Bypass checks', desc: 'This server cannot switch to it in a running chat', right: kbd('6'), role: 'menuitemradio', off: true }) + '</span>'],
          ['With switch, off', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-w190">' + mi({ title: 'Ultracode', desc: 'For big tasks', sw: false, state: st }) + '</span>'), '', '<span class="dsp-w190">' + mi({ title: 'Ultracode', desc: 'Not available on older models', sw: false, off: true }) + '</span>'],
          ['With switch, on', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-w190">' + mi({ title: 'Ultracode', desc: 'For big tasks', sw: true, state: st }) + '</span>')],
          ['With value', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-w190">' + mi({ title: 'Tonight', tick: false, right: '<span class="ds-mi__value ds-mono">22:00</span>', state: st }) + '</span>'), '', '<span class="dsp-w190">' + mi({ title: 'Tonight', desc: 'It is past 22:00', tick: false, right: '<span class="ds-mi__value ds-mono">22:00</span>', state: 'is-unavailable', off: true }) + '</span>'],
          ['With tick, by class', '', '', '', '', '<span class="dsp-w190">' + mi({ title: 'Opus 5.5', desc: 'For complex work and everyday tasks', state: 'is-on' }) + '</span>'],
        ], 88), { wide: true, id: 'c-menu' })}

      ${block('Bottom sheet', 'ds-scrim, ds-sheet, __grab, __title, __row, __row--danger, __value', 'Opened in place in a phone-wide frame, over its scrim. A row that ends in a switch is the switch: the whole row flips it. The destructive row is last. It drags to close: from the handle or the title, or from the rows when they are at their top.',
        '<div class="dsp-pairrow"><div class="dsp-frame" inert><div class="dsp-frame__bg">The panel behind the sheet. Its tools live in this sheet on a phone: every control on desktop has a home here.</div>' + sheet() + '</div>'
        + '<div class="dsp-fill">' + grid(['Rest', 'Hover or pressed', 'Focus', 'Disabled'], [
          ['Row', ...['', S.hover, S.focus].map((st) => '<span class="dsp-w190">' + sheetRow('maximize', 'Full screen', { state: st }) + '</span>'), '<span class="dsp-w190">' + sheetRow('maximize', 'Full screen', { disabled: true }) + '</span>'],
          ['With value', ...['', S.hover, S.focus].map((st) => '<span class="dsp-w190">' + sheetRow('clock', 'Scheduled', { right: sheetValue('1'), state: st }) + '</span>'), '<span class="dsp-w190">' + sheetRow('clock', 'Scheduled', { right: sheetValue('1'), disabled: true }) + '</span>'],
          ['Destructive', ...['', S.hover, S.focus].map((st) => '<span class="dsp-w190">' + sheetRow('x', 'Close panel', { danger: true, state: st }) + '</span>'), '<span class="dsp-w190">' + sheetRow('x', 'Close panel', { danger: true, disabled: true }) + '</span>'],
          ['Switch, off', ...['', S.hover, S.focus].map((st) => '<span class="dsp-w190">' + sheetRow('pin', 'Pin', { on: false, state: st }) + '</span>'), '<span class="dsp-w190">' + sheetRow('pin', 'Pin', { on: false, disabled: true }) + '</span>'],
          ['Switch, on', ...['', S.hover, S.focus].map((st) => '<span class="dsp-w190">' + sheetRow('pin', 'Pin', { on: true, state: st }) + '</span>'), '<span class="dsp-w190">' + sheetRow('pin', 'Pin', { on: true, disabled: true }) + '</span>'],
        ], 80) + '</div></div>'
        + live('Live: Tab stays inside; Esc, a tap on the scrim or a drag down closes; focus comes back here', '<button type="button" class="ds-btn" data-ds-sheet="dsp-sheet">' + I('more') + 'Open the panel\'s sheet</button>'), { wide: true, id: 'c-sheet' })}

      ${block('Card', 'ds-card, --click, __title, __body, __meta, __stat', 'On --bg2 with a hairline. The body clamps to four lines.', grid(['Rest', 'Hover', 'Focus', 'Pressed'], [
        ['Static', '<span class="dsp-w280">' + card() + '</span>'],
        ['Clickable', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-w280">' + card({ click: true, state: st }) + '</span>')],
      ], 72), { wide: true, id: 'c-card' })}

      ${block('Row', 'ds-row, --click, --sm, __name, __sub, __value', '32 high, 28 small; 48 on the phone. Runs, triggers, secrets, tool calls.', grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Selected'], [
        ['Default', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-w220">' + row({ state: st }) + '</span>'), '<span class="dsp-w220">' + row({ on: true }) + '</span>'],
        ['Small', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-w220">' + row({ sm: true, state: st, lead: I('key'), name: 'GITHUB_TOKEN', value: 'github' }) + '</span>'), '<span class="dsp-w220">' + row({ sm: true, on: true, lead: I('key'), name: 'GITHUB_TOKEN', value: 'github' }) + '</span>'],
        ['With sub line', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-w220">' + row({ state: st, lead: dot('bad', { label: 'Failed' }), name: 'Replace Electron', sub: 'stopped at Build', value: '22 Nov' }) + '</span>'), '<span class="dsp-w220">' + row({ on: true, lead: dot('bad', { label: 'Failed' }), name: 'Replace Electron', sub: 'stopped at Build', value: '22 Nov' }) + '</span>'],
        ['Static', '<span class="dsp-w220">' + row({ click: false }) + '</span>'],
      ], 96), { wide: true, id: 'c-row' })}

      ${block('Status dot', 'ds-dot, --ok, --warn, --bad, --idle, --parked, --rail, is-live', 'The signature: green running, amber waiting, red failed, hollow parked. 6 round, 8 on the rail with a ring. Only a working chat pulses.',
        '<div class="dsp-dots">'
        + '<span class="dsp-dotl">' + dot('ok') + 'Running, passed</span><span class="dsp-dotl">' + dot('warn') + 'Waiting</span><span class="dsp-dotl">' + dot('bad') + 'Failed</span><span class="dsp-dotl">' + dot('idle') + 'Idle</span><span class="dsp-dotl">' + dot('parked') + 'Parked</span>'
        + '<span class="dsp-dotl">' + dot('ok', { live: true }) + 'Working, live</span>'
        + '</div><div class="dsp-dots dsp-dots--rail">'
        + '<span class="dsp-dotl"><span class="dsp-railsq">AT' + dot('ok', { rail: true, label: 'Running' }) + '</span><span class="dsp-railsq">DH' + dot('warn', { rail: true, label: 'Waiting' }) + '</span><span class="dsp-railsq">BA' + dot('bad', { rail: true, label: 'Failed' }) + '</span><span class="dsp-railsq">DS' + dot('idle', { rail: true, label: 'Idle' }) + '</span><span class="dsp-railsq">HO' + dot('parked', { rail: true, label: 'Parked' }) + '</span>On the rail (8, with a ring of the page colour), over a project\'s square</span>'
        + '<span class="dsp-dotl"><span class="dsp-railsq">CR' + dot('ok', { rail: true, live: true, label: 'Working' }) + '</span>Live, on the rail</span>'
        + '</div>', { id: 'c-dot' })}

      ${block('Count badge and spinner', 'ds-count; ds-spin', 'The count is for the Inbox only. The spinner shows a running step and the busy button.',
        '<div class="dsp-dots"><span class="dsp-dotl"><span class="ds-count">3</span><span class="ds-count">13</span><span class="ds-count">128</span>Counts</span>'
        + '<span class="dsp-dotl">' + I('bell') + '<span class="ds-count">3</span>Beside an icon</span>'
        + '<span class="dsp-dotl"><span class="ds-spin" aria-hidden="true"></span>Running</span><span class="dsp-dotl">' + btn('Resuming…', { v: 'primary', busy: true }) + 'In a primary button</span></div>', { id: 'c-count' })}
    </div>
  </section>

  <section class="dsp-sec" id="reduced-motion">
    <h2>Reduced motion</h2>
    <p class="dsp-lead">Under the system's reduced-motion setting loops stop and rises go; fades and the switch's slide stay. Shown here with the class <span class="dsp-code">ds-still</span>, which does the same without the setting.</p>
    <div class="ds-still dsp-pairrow">
      <div class="dsp-dots"><span class="dsp-dotl">${dot('ok', { live: true })}The live dot, still</span><span class="dsp-dotl"><span class="ds-spin" aria-hidden="true"></span>The spinner, still</span><span class="dsp-dotl">${btn('Resume', { ic: 'play' })}Press: no scale</span></div>
      <div class="dsp-static" inert>${menu(laterItems(), { ...LATER, label: 'Send later, still' })}</div>
      <div class="dsp-frame" inert><div class="dsp-frame__bg">The sheet appears without rising, and a sheet let go early is back at once.</div>${sheet({ id: 'dsp-sheet-still' })}</div>
    </div>
  </section>

  <section class="dsp-sec" id="old-names">
    <h2>Old names in the scope</h2>
    <p class="dsp-lead">On the app's own token block every old name keeps its value until phase 7, so no screen changes. Inside the scope the old names resolve to the new palette, so a screen that gets the class is repainted without touching its rules. The sample is what the name resolves to on this page.</p>
    <div class="dsp-tablewrap"><table class="dsp-table">
      <thead><tr><th>Old name</th><th>On the app's block</th><th>Inside the scope</th><th>Here</th><th>Phase 7</th></tr></thead>
      <tbody>${OLD_NAMES.map(([n, inScope, later, kind]) => '<tr><td><span class="dsp-name">' + n + '</span></td><td data-h="On the app\'s block"><span class="dsp-val">' + esc(root[n] || '') + '</span></td><td data-h="Inside the scope">' + esc(inScope) + '</td><td data-h="Here">' + oldSample(n, kind) + '</td><td data-h="Phase 7">' + esc(later) + '</td></tr>').join('')}</tbody>
    </table></div>
  </section>

  <section class="dsp-sec" id="decided">
    <h2>Decided in phase 1</h2>
    <p class="dsp-lead">Where the document left something open, the build chose. Each is in one place in the code, so a different answer is a small change.</p>
    <dl class="dsp-decided">${DECIDED.map(([t, d]) => '<dt>' + esc(t) + '</dt><dd>' + esc(d) + '</dd>').join('')}</dl>
  </section>
</main>
${menu(permItems(), { ...PERM, id: 'dsp-menu-perm', floating: true, demo: true })}
${menu(permItems({ bypassOff: true }), { ...PERM, id: 'dsp-menu-perm-off', floating: true, demo: true })}
${menu(modelItems(), { id: 'dsp-menu-model', label: 'Model', title: 'Model', floating: true, demo: true })}
${menu(laterItems(), { ...LATER, id: 'dsp-menu-later', floating: true })}
${sheet({ id: 'dsp-sheet', floating: true })}
<script src="/vendor/crundi-ds.js?v=${esc(tag('crundi-ds.js'))}"></script>
</body>
</html>`;
}
