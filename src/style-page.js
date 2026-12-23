// The design system's dev pages: what they share.
//
// The pages exist only on a dev Crundi (started with --dev, or CRUNDI_DEV=1).
// Nothing links to them, in dev or anywhere: they are reached by typing the
// address. A production Crundi never sets CRUNDI_DEV, so its routes for these
// pages are never taken and the request ends in the usual 404.
//
// There is no script in the pages themselves, as in src/chat-page.js.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { headSvg } from './brand.js';
// The icon set, read out of the main page, and the few icons it does not have yet: a shared module now (src/icons.js),
// used by the server's pages too (the chat page, the widget harness); re-exported here for the dev pages' callers.
import { iconPathsFromPage, icon, EXTRA_ICONS } from './icons.js';
// Native widgets (6b): the section #native-widgets, drawn live by app/vendor/crundi-native-widgets.js.
import { nativeWidgetsSection, NATIVE_STYLE_CSS } from './style-native-widgets.js';
import { WIDGET_NATIVE_CSS } from './design-system.js';
export { iconPathsFromPage, icon, EXTRA_ICONS };

/** True only on a dev Crundi. src/index.js sets CRUNDI_DEV=1 from --dev. */
export function stylePageEnabled(env = process.env) {
  return !!env && env.CRUNDI_DEV === '1';
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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
  ['--cru-listen', 'Cru\'s field: listening; also the plan pill\'s planning dot'],
  ['--cru-think', 'Cru\'s field only: thinking'],
  ['--cru-speak', 'Cru\'s field only: speaking'],
];

// The categorical palette (phase 6, O2; phase 7b, O5): eight colours at one lightness, in this fixed order, for charts,
// the Git graph's lanes and code.
const SERIES = [
  ['--series-1', 'Blue: the first series, a heatmap\'s hue'], ['--series-2', 'Orange'], ['--series-3', 'Teal'], ['--series-4', 'Magenta'],
  ['--series-5', 'Violet'], ['--series-6', 'Yellow'], ['--series-7', 'Green'], ['--series-8', 'Rose. A ninth series folds into "Other" in --t3'],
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

// What the build decided where the document was silent (the owner can overrule each; one place each in the code).
const DECIDED = [
  ['Extra tokens (Q1)', 'Spacing --s-05 to --s-8, control heights --h-pill to --h-row, --scrim, and --ok-dim and --bad-dim at the 14% of --warn-dim.'],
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

// ─── The pacing meters, drawn by the shared script itself ───────────────────
//
// A meter's markup is CrundiDS.meters' (app/vendor/crundi-ds.js), never written a second time. The page
// has no script of its own, so the shared script runs here, on the server, in a stand-in for the few DOM
// calls a meter makes, at a fixed time (STYLE_NOW), and the page shows what it drew.

const STYLE_NOW = Date.UTC(2026, 11, 14, 12, 0, 0);
const WEEK_MS = 7 * 86400000;
const FIVE_MS = 5 * 3600000;

class StyleNode {
  constructor(tag) { this.tag = tag; this.kids = []; this.attrs = {}; this.classes = []; this.text = ''; this.isHidden = false; this.style = {}; this.parentNode = null; }
  get className() { return this.classes.join(' '); }
  set className(v) { this.classes = String(v).split(/\s+/).filter(Boolean); }
  get classList() {
    const n = this;
    const set = (c, on) => { const has = n.classes.includes(c); if (on && !has) n.classes.push(c); if (!on && has) n.classes = n.classes.filter((x) => x !== c); return on; };
    return { contains: (c) => n.classes.includes(c), add: (c) => set(c, true), remove: (c) => set(c, false), toggle: (c, on) => set(c, on === undefined ? !n.classes.includes(c) : !!on) };
  }
  get textContent() { return this.text + this.kids.map((k) => k.textContent).join(''); }
  set textContent(v) { this.text = String(v); this.kids = []; }
  get hidden() { return this.isHidden; }
  set hidden(v) { this.isHidden = !!v; }
  get title() { return this.attrs.title || ''; }
  set title(v) { this.attrs.title = String(v); }
  get firstChild() { return this.kids[0] || null; }
  appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = this; this.kids.push(c); return c; }
  removeChild(c) { this.kids = this.kids.filter((x) => x !== c); c.parentNode = null; return c; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }
  hasAttribute(k) { return k in this.attrs; }
  removeAttribute(k) { delete this.attrs[k]; }
  get id() { return this.attrs.id || ''; }
  set id(v) { this.attrs.id = String(v); }
  get value() { return this.attrs.value || ''; }
  set value(v) { if (v === '' || v === null || v === undefined) delete this.attrs.value; else this.attrs.value = String(v); }
  addEventListener() {}
  removeEventListener() {}
  focus() {}
  select() {}
  scrollIntoView() {}
  cloneNode() { const c = new StyleNode(this.tag); Object.assign(c.attrs, this.attrs); c.classes = [...this.classes]; c.text = this.text; c.isHidden = this.isHidden; Object.assign(c.style, this.style); for (const k of this.kids) c.appendChild(k.cloneNode()); return c; }
  /** Descendants matching a selector list of simple compounds (tag, .class, tag.class), with descendant combinators. */
  querySelectorAll(selector) {
    const lists = String(selector).split(',').map((x) => x.trim().split(/\s+/));
    const fits = (n, compound) => {
      if (!(n instanceof StyleNode)) return false;
      const m = /^([a-z]*)((?:\.[\w-]+)*)$/i.exec(compound);
      if (!m) return false;
      return (!m[1] || n.tag === m[1].toLowerCase()) && m[2].split('.').filter(Boolean).every((c) => n.classes.includes(c));
    };
    const matches = (n, parts) => {
      if (!fits(n, parts[parts.length - 1])) return false;
      let i = parts.length - 2;
      for (let a = n.parentNode; a && i >= 0; a = a.parentNode) if (fits(a, parts[i])) i--;
      return i < 0;
    };
    const out = [];
    const walk = (n) => { for (const k of n.kids) { if (lists.some((parts) => matches(k, parts))) out.push(k); if (k instanceof StyleNode) walk(k); } };
    walk(this);
    return out;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  html() {
    const style = Object.entries(this.style).filter(([, v]) => v !== '').map(([k, v]) => k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()) + ': ' + v).join('; ');
    const attrs = (this.classes.length ? ' class="' + esc(this.className) + '"' : '') + (style ? ' style="' + esc(style) + '"' : '')
      + Object.entries(this.attrs).map(([k, v]) => ' ' + k + '="' + esc(v) + '"').join('') + (this.isHidden ? ' hidden' : '');
    if (this.tag === 'input') return '<input' + attrs + '>';
    return '<' + this.tag + attrs + '>' + esc(this.text) + this.kids.map((k) => k.html()).join('') + '</' + this.tag + '>';
  }
}

/** A text node: its words, escaped when the page is written. */
class StyleText {
  constructor(text) { this.text = String(text); this.parentNode = null; this.kids = []; }
  get textContent() { return this.text; }
  cloneNode() { return new StyleText(this.text); }
  html() { return esc(this.text); }
}

/** Markup made elsewhere (an icon), carried as it is. */
class StyleRaw {
  constructor(markup) { this.markup = markup; this.parentNode = null; this.kids = []; }
  get textContent() { return ''; }
  cloneNode() { return new StyleRaw(this.markup); }
  html() { return this.markup; }
}

// The shared script's ids are made from Math.random; the page is the same on every load.
let seed = 0;
const pageMath = Object.create(Math);
pageMath.random = () => { seed += 1; return (seed * 0.6180339887498949) % 1; };

let sharedScript = null;
let sharedWindow = null;
/** CrundiDS as the page would have it, loaded once into a stand-in page. icons: the set it draws from (window.CRUNDI_ICONS). */
function crundiDS(icons) {
  if (sharedScript) { if (icons) sharedWindow.CRUNDI_ICONS = icons; return sharedScript; }
  const doc = { addEventListener() {}, removeEventListener() {}, createElement: (t) => new StyleNode(t), createTextNode: (t) => new StyleText(t), createElementNS: (ns, t) => new StyleNode(t), documentElement: new StyleNode('html'), body: new StyleNode('body') };
  const win = { addEventListener() {}, removeEventListener() {}, matchMedia: () => ({ matches: false }), setTimeout: () => 0, clearTimeout() {} };
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'vendor', 'crundi-ds.js');
  vm.runInContext(readFileSync(file, 'utf8'), vm.createContext({ window: win, document: doc, Date, Math: pageMath, Number, String, Array, Object, Promise, isFinite, Uint32Array }), { filename: 'crundi-ds.js' });
  sharedScript = win.CrundiDS;
  sharedWindow = win;
  if (icons) win.CRUNDI_ICONS = icons;
  return sharedScript;
}

/** One meter's model: used, and the share of its window gone (null: no reset known; 'past': it has reset). */
function meterModel(kind, used, gone) {
  const DS = crundiDS();
  const win = kind === 'week' ? WEEK_MS : FIVE_MS;
  const resetsAt = gone === null ? null : gone === 'past' ? STYLE_NOW - 60000 : STYLE_NOW + Math.round((1 - gone) * win);
  const model = DS.pace({ used, resetsAt, windowMs: win, segments: kind === 'week' ? 7 : 5, now: STYLE_NOW });
  return kind === 'week' ? { label: 'Week', short: 'Wk', model, showReset: true } : { label: '5 hours', short: '5h', model };
}

/**
 * Cru's disc and its two segmented rings, as CrundiDS.cruRings gives them (phase 5, 1.2): week outside (radius 46),
 * five hours inside (38), stroke 3 with butt ends, the pace tick a radial line 10 long. Nothing here works out pace;
 * a crundi-ds.js without cruRings leaves the rings out and says so.
 * five, week: [used, share of the window gone] as meterModel takes them.
 */
function cruRingsSvg({ five, week }, mark, note = false) {
  const DS = crundiDS();
  const at = (kind, [used, gone]) => {
    const win = kind === 'week' ? WEEK_MS : FIVE_MS;
    if (used === null) return null;
    return { used, resetsAt: gone === null ? null : gone === 'past' ? STYLE_NOW - 60000 : STYLE_NOW + Math.round((1 - gone) * win) };
  };
  const rings = DS.cruRings ? DS.cruRings({ five: at('five', five), week: at('week', week), now: STYLE_NOW }) : null;
  const pt = (r, a) => { const t = a * Math.PI / 180; return [(52 + r * Math.sin(t)).toFixed(2), (52 - r * Math.cos(t)).toFixed(2)]; };
  const arc = (r, a0, a1, color) => {
    const [x0, y0] = pt(r, a0), [x1, y1] = pt(r, a1);
    return '<path d="M' + x0 + ' ' + y0 + 'A' + r + ' ' + r + ' 0 ' + (a1 - a0 > 180 ? 1 : 0) + ' 1 ' + x1 + ' ' + y1 + '" stroke="' + esc(color) + '" stroke-width="3" fill="none"/>';
  };
  const ring = (r, g) => (g ? (g.arcs || []).map((x) => arc(r, x.a0, x.a1, x.color)).join('')
    + (g.tick ? (() => { const [x0, y0] = pt(r - 5, g.tick.a), [x1, y1] = pt(r + 5, g.tick.a); return '<path d="M' + x0 + ' ' + y0 + 'L' + x1 + ' ' + y1 + '" stroke="var(--t1)" stroke-width="2"/>'; })() : '') : '');
  return '<span class="dsp-crudisc"' + (rings ? ' title="' + esc(rings.label || '') + '"' : '') + '>'
    + '<svg viewBox="0 0 104 104" width="104" height="104" aria-hidden="true"><circle cx="52" cy="52" r="51.5" fill="var(--bg0)" stroke="var(--line)"/>'
    + (rings ? ring(46, rings.week) + ring(38, rings.five) : '') + '</svg><span class="dsp-crudisc__m">' + mark + '</span></span>'
    + (rings || !note ? '' : '<span class="dsp-note">The rings are drawn by CrundiDS.cruRings; this crundi-ds.js does not have it.</span>');
}

/** The two meters as one button, drawn by CrundiDS.meters. extra: forced-state classes and attributes. */
function metersHtml({ five, week, compact = false, stale = false, unavailable = false, updatedAgo = 120000, extra = '', attrs = {} } = {}) {
  const btn = new StyleNode('button');
  btn.setAttribute('type', 'button');
  crundiDS().meters(btn, unavailable ? null : { five: meterModel('five', ...five), week: meterModel('week', ...week) },
    { compact, stale, unavailable, error: stale ? '429' : '', updatedAt: STYLE_NOW - updatedAgo, now: STYLE_NOW, reason: unavailable ? 'this server has no Claude sign-in' : '' });
  for (const c of String(extra).split(/\s+/).filter(Boolean)) btn.classList.add(c);
  for (const [k, v] of Object.entries(attrs)) btn.setAttribute(k, v);
  return btn.html();
}

/** A node with a class, attributes and children (nodes, or markup strings). */
function node(tag, cls, attrs = {}, kids = []) {
  const n = new StyleNode(tag);
  if (cls) n.className = cls;
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  for (const k of kids) n.appendChild(typeof k === 'string' ? new StyleRaw(k) : k);
  return n;
}

/**
 * The jump list as CrundiDS.jump draws it: the dialog's markup (the screen's), then the shared script opens it,
 * takes the query and draws the list. icon(name) gives an icon's markup. limit: how many a group shows before
 * "Show n more".
 */
function jumpHtml(icon, { query = '', items = [], limit = 8 } = {}) {
  const input = node('input', 'ds-field__input', { type: 'text', placeholder: 'Jump to a panel, card or chat' });
  const escKey = node('kbd', 'ds-kbd ds-jump__esc', { 'data-ds-close': '' });
  escKey.textContent = 'Esc';
  const dialog = node('div', 'ds-jump', {}, [
    node('div', 'ds-jump__bar', {}, [
      node('button', 'ds-ib ds-jump__back', { type: 'button', 'data-ds-close': '', title: 'Back', 'aria-label': 'Back' }, [icon('arrow-left')]),
      node('label', 'ds-field ds-jump__field', {}, [icon('search'), input, escKey]),
    ]),
    node('div', 'ds-jump__list'),
  ]);
  const j = crundiDS().jump(dialog, { items: items.map((it) => ({ ...it, icon: it.icon ? new StyleRaw(icon(it.icon)) : null })), limit });
  j.open();
  input.value = query;
  j.refresh();
  dialog.classList.remove('is-open');            // a sample in the page's flow: no entrance
  return dialog.html();
}

/** One meter alone, drawn by CrundiDS.meter. */
function meterHtml(kind, used, gone, compact = false, showReset = false) {
  const el = new StyleNode('span');
  crundiDS().meter(el, { ...meterModel(kind, used, gone), ...(showReset ? { showReset: true } : {}) }, { compact });
  return el.html();
}

// What the shell's build settled where the build spec left a number or a rule open (docs/design-system.md, Decided in phase 2).
const DECIDED_2 = [
  ['Panel folds by the panel\'s width', 'The header (ds-ph) is the container its tools fold against, never the panel cell: containment on the cell would hold every fixed layer in a panel\'s body. The numbers are panel widths, as Android measures: the query sees the header\'s content box, 18 less than the panel (two 1 px borders, padding 4 and 12), so a fold at a panel width P is written (max-width: P − 19px): 501 for the kind under 520, 341 for the tools under 360; the chat\'s 591, 531, 496, 439, 396 are 572, 512, 477, 420, 377.'],
  ['Header background', 'The header has none of its own: it shows the panel\'s, --bg1 in a framed panel, --bg0 frameless on the phone and in full screen, as the mockup draws.'],
  ['Phone meters', 'Segments 5 high (the week keeps its 7 segments), both tracks 72, the tick 2 × 9, labels and percentages mono 10. Stale: a 6 --t3 dot at the pair\'s top right, with 8 more room on the right while it shows.'],
  ['Pacing rules', 'over (a stretch to colour) is a gap above 0; ahead (the word and the phone\'s percentage take the colour) is a gap that rounds to 1 or more, so 0.4 ahead is coloured and reads on pace. Every rounding is half up, toward +infinity (0.5 is 1 ahead, −0.5 on pace), as JavaScript\'s Math.round and Kotlin\'s roundToInt; never half to even. Colours are #rrggbb on the RGB line from #f59e0b to #d0736c over 25 points.'],
  ['No sample, past reset, last minute', 'Never a sample: "Usage unavailable" with the reason on the desktop, two empty tracks with no percentage on the phone (unknown is not 0%). A reset time already passed is not known: no tick, word or colour, and the sentence says it has reset since the sample. The last minute reads <1m, "Resets in under a minute".'],
  ['The sentence', 'Parts joined with a full stop and a space, none at the end: "Week: 70% used, 51% of the week gone, 19 points ahead of pace. Resets in 3d 10h". 1 point, 2 points; the week is "the week", any other window "the window". When the sample was taken (just now, minutes, hours, days) and why it is stale come once, after the last meter. The pair\'s label: "Usage: 5 hours 3%, 13 under pace, week 70%, 19 ahead of pace".'],
  ['Rail dot', 'A project\'s status dot on the rail is ringed in the rail\'s --bg1, not the floor\'s --bg0, so no dark halo sits round it.'],
  ['Project picture letters', 'Mono 500: 8 at 16, 10 at 24, 11 at 36, 20 at 64; radius 4, 6, 10, 16.'],
  ['Jump list on the phone', 'The whole screen (100dvh), square at the top, inside the safe areas, the list filling the rest. Back (ds-jump__back, arrow-left) stands before the field, since a phone has no Esc key and nothing outside to tap; the Esc keycap hides. Groups are named for screen readers; the dialog is modal while open. "Nothing matches “foo”".'],
  ['Hidden means hidden', 'One rule, last in ds.css, makes the hidden attribute hide any element with a ds- class, whatever display the component gives it.'],
];

/**
 * @param {{ rootCss: string, dsCss: string, icons: Record<string,string>, tag: (file: string) => string, version?: string }} o
 */
// docs/design-system.md, Decided in phase 6: the owner's answers of 19 Dec, word for word.
const DECIDED_6 = [
  ['Two deliveries (owner, 19 Dec)', 'Phase 6a: the kit, the slot frames, the guide, the skill and the rename to "widget", on the web, the compact chat page and Android, with its own UAT and try, ready to merge first. Phase 6b: native widgets, built at the same time in separate files and delivered second'],
  ['The component list (owner, 19 Dec)', 'The card\'s whole first set stays and more are added: a rich progress set (bar, segmented, ring, gauge, steps) and the other useful components and inputs of Native widgets, above, including drawing, camera and microphone. Anything costly is a recommendation to him, built by default'],
  ['Dark only (owner, 19 Dec)', 'Crundi has no light theme, and neither do widgets; UAT compares dark only. "Dark mode free" in the card means the tokens carry it'],
  ['Downloads and exports (owner, 19 Dec)', 'A download button or row hands the person a file from a path the widget\'s data names (inside its folder or its project only), from a web address, or made from the widget\'s own data (CSV or JSON from a table, PNG or SVG from a chart, the drawing\'s picture), saved the way each client saves (the browser; Android\'s save dialog or Share)'],
  ['Two levels of layout (owner, 19 Dec)', 'A native widget lays out from a plain stack to rows, columns and grids with spans, fractional widths with minimums, gaps from the scale, alignment, wrapping, sections, tabs, accordions and a sidebar split, with no sticky or fixed parts; it reflows by its own container\'s width (narrow under 480, medium to 899, wide from 900), with defaults that need none. Each component has its own named layout options (icon placement, label position, sizes, alignment, a card\'s header, body and footer, row templates, a chart\'s legend and height, density). Every option is in the schema, so the lint refuses a bad one'],
  ['Saving what the person enters (owner, 19 Dec)', 'Every input is bound to the widget\'s store (the one complex widgets have), kept on the server and the same on every copy and client, saved on change (text on blur, Enter or after a pause), the last write winning; forms check, then save, note for Claude, prompt, run an action or write a row or a line through an approved write action; captures are kept with the widget and deleted with it. Claude reads it all with widget_get and can set a value with widget_set_data'],
  ['An inline card opened as a pane (Director, 19 Dec)', 'The card in the transcript becomes a placeholder while the pane is open: its header only, the meta "In a pane", and Go to pane in place of Open as a pane. Its frame is removed, so the widget never runs twice; when the pane closes, the card draws the widget again'],
  ['The Widgets tab\'s bar on a narrow screen (Director, 19 Dec)', 'When the bar\'s buttons do not fit (a narrow desktop window or a tablet), the ones that do not fit fold into a "…" menu at the bar\'s end, in the bar\'s order. They are never cut off and never scroll. The phone keeps all of them in the "…" sheet'],
  ['Delete asks in the shared dialog (Director, 19 Dec)', 'Deleting a widget asks in the shell\'s shared dialog, as the session chooser does: centred and 560 wide on the desktop and tablet, a bottom sheet under 641. The title \'Delete “Shop board”?\', the words \'Its source files go too. This cannot be undone.\', then Cancel (default) and Delete (danger: the --bad label and the trash icon, never a red fill). Opened by a pointer or a tap, the dialog holds focus itself, with no ring; from the keyboard, Cancel. The same on Android (DsDialog)'],
  ['The chip\'s popover keeps its list (Director, 19 Dec)', 'On both clients the chip\'s popover has two steps: the widget, with ‹ in its header, and the list of the top-bar widgets with their values (approve when one waits), then All widgets, which opens the Widgets tab. A chip opens its widget; ‹ goes to the list; a row of the list shows its widget in the same popover. Drawn as Android\'s, its row icons on the header\'s'],
  ['One Retry (Director, 19 Dec)', 'Retry is the small default button with the refresh icon, wherever something failed (a widget that could not be loaded or did not start, a list that did not load), on the web and Android alike'],
  ['Submenus (Director, 19 Dec)', 'A row that leads to more choices (Move to…) opens them in a submenu beside its menu, top to top with the row, a chevron at the row\'s end; Esc or Left closes the submenu alone. On the phone the sheet drills in to them, with a back row first (\'‹\' and the sheet\'s title) that comes back. The same on the web and Android'],
];

// docs/build/redesign-7a.md, the shared pieces of phase 7a: what the build settled (the owner's O6, O7 and O9 as recommended).
const DECIDED_7A = [
  ['Off-scale values snapped (O6)', 'The approved mockup\'s 11.5 becomes 11 or 12, 13.5 becomes 13, 14.5 becomes 14 on the phone; 18 stays only for the large figures (ds-stat--lg). Gaps of 10 become 8 (the tree\'s, the list row\'s 8 by 12) and 6 stays where the type needs it (an icon before a word). #e0a19b is --bad, the wires --line-2 and --t3, the issue backgrounds --bad-dim and --warn-dim'],
  ['Selected in accent, twice only (O7)', 'Selected in a list whose detail shows beside it: --bg2 and a 2 px --accent bar inside the left edge (ds-lrow--sel). Selected on a canvas: a 1 px --bg0 gap and a 2 px --accent ring (the flow\'s). Nowhere else; any other selection is --bg3'],
  ['Checkbox 16 (O9)', 'Every checkbox is 16 with a 44 reach on touch (ds-check, DsCheckbox), on the Kanban as in the factory'],
  ['The section head\'s toggle', 'When a head folds, the part that folds is one button (ds-sect__tg) the head\'s width less its right slot, so tools in the slot (Open all, Close all) stay buttons of their own and never sit inside another'],
  ['A branch\'s pill', 'A pill that names a branch is ds-pill--branch (--line and --t2); an attachment\'s Remove is ds-pill__x, 16 with a 12 icon, 44 to a finger'],
  ['Max and min', 'The spec\'s max and min (Open in Factories; a department\'s Open and Close) are the set\'s maximize and minimize drawings under those names, so a screen asks for either and gets the same icon'],
  ['Select: one shared list, never the browser\'s (owner\'s try, O-2)', 'A native select\'s list is drawn by the browser, not by the system. Every select of the 7a screens is CrundiDS.select on the web, SelectField in the factory editor and DsSelect on Android: the field opens the menu at its own width, a sheet on the phone. The tabs of phases 7b and 7c move to it in their turn'],
  ['Timers', 'A live timer is a mono span with data-ds-since; CrundiDS.since(root, now) writes every one under root and says how many there are, so the screen\'s one shared 1 s tick (D10) runs only while one is shown and live. Nothing in the shared script keeps a clock'],
];

export function getStylePageHtml({ rootCss, dsCss, widgetsCss = '', icons, tag, version = '' }) {
  seed = 0;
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
  // The bar as the document orders it: Attach, the two pills, the context meter, then the send-key toggle, Voice and Send.
  // What it gives up by its own width is ds.css's and this page's (the composer is the container, cc-bar).
  // menus: the two pills open their menus (the live example); elsewhere they are specimens.
  const composer = ({ state = '', disabled = false, placeholder = 'Message Claude', menus = false } = {}) =>
    '<div class="' + cls('ds-composer', state) + '"><textarea class="ds-composer__text" rows="1"' + attr({ placeholder, 'aria-label': 'Message', disabled }) + '></textarea>'
    + '<div class="ds-composer__bar">' + ib('paperclip', 'Attach', { disabled })
    + selPill('Manual', { disabled, short: 'Ask', more: { title: 'Permission mode', 'aria-label': 'Permission mode: Manual', ...(menus ? { 'data-ds-menu': 'dsp-menu-perm' } : {}) } })
    + selPill('Opus', { disabled, ic: '', ver: '5.5', more: { title: 'Model', 'aria-label': 'Model: Opus 5.5', ...(menus ? { 'data-ds-menu': 'dsp-menu-model' } : {}) } })
    + ctxHtml(CTX) + '<span class="dsp-grow"></span>' + keysTg({ disabled }) + ib('mic', 'Voice input', { disabled }) + split({ disabled }) + '</div></div>';
  const kbd = (t, { button = false, state = '', disabled = false } = {}) =>
    button ? '<button type="button" class="' + cls('ds-kbd', state) + '"' + attr({ disabled }) + '>' + esc(t) + '</button>' : '<kbd class="ds-kbd">' + esc(t) + '</kbd>';
  const drawnSwitch = '<span class="ds-switch" aria-hidden="true"><span class="ds-switch__knob"></span></span>';
  // sw: true or false makes the item a switch (role menuitemcheckbox): the item is the control, the switch in it is drawn.
  const mi = ({ title, desc = '', right = '', tick = true, lead = '', role = 'menuitem', on = false, state = '', off = false, sw = null, danger = false } = {}) =>
    '<button type="button" class="' + cls('ds-mi', sw !== null && 'ds-mi--switch', danger && 'ds-mi--danger', state) + '"' + attr({ role: sw !== null ? 'menuitemcheckbox' : role, 'aria-checked': sw !== null ? (sw ? 'true' : 'false') : role === 'menuitemradio' ? (on ? 'true' : 'false') : false, 'aria-disabled': off ? 'true' : false }) + '>'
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
  const PERM = { label: 'Permission mode', title: 'Permission mode', desc: 'How Claude asks before it acts' };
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
    + mi({ title: 'Auto-compact', desc: 'From the next start', right: '<span class="ds-mi__value">Auto' + I('chevron-right') + '</span>' })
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
    '<button type="button" class="' + cls('ds-sheet__row', danger && 'ds-sheet__row--danger', on !== null && 'ds-sheet__row--switch', state) + '"' + attr({ disabled, role: on === null ? false : 'switch', 'aria-checked': on === null ? false : (on ? 'true' : 'false'), 'data-ds-demo': demo ? true : false }) + '>'
    + I(ic) + '<span>' + esc(label) + '</span>' + (on === null ? right : drawnSwitch) + '</button>';
  const sheetValue = (t, go = true) => '<span class="ds-sheet__value">' + (t ? '<span class="ds-mono">' + esc(t) + '</span>' : '') + (go ? I('chevron-right') : '') + '</span>';
  const sheet = ({ id = '', floating = false } = {}) =>
    '<div class="' + cls(floating ? 'ds ds-scrim' : 'ds-scrim is-open') + '"' + attr({ hidden: floating }) + '></div>'
    + '<div class="' + cls(floating ? 'ds ds-sheet' : 'ds-sheet is-open') + '" role="dialog" aria-modal="true"' + attr({ id: id || false, 'aria-labelledby': (id || 'dsp-sheet-static') + '-t', hidden: floating }) + '>'
    + '<div class="ds-sheet__grab"></div><div class="ds-sheet__title" id="' + esc((id || 'dsp-sheet-static') + '-t') + '">Crundi wrap, wake</div><div class="ds-sheet__info">Runs on this server</div>'
    + sheetRow('key', 'Secrets for this chat', { right: sheetValue('2') })
    + sheetRow('pin', 'Pin to the workbench', { on: true, demo: true })
    // A plain row with a second line (ds-sheet__t, __sub): the chat's "Copy session id" with its cost (phase 3).
    + '<button type="button" class="ds-sheet__row">' + I('copy') + '<span class="ds-sheet__t"><span>Copy session id</span><span class="ds-sheet__sub">$0.4210 so far</span></span>' + sheetValue('5eed0000', false) + '</button>'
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

  const S = { hover: 'is-hover', focus: 'is-focus', active: 'is-active' };
  // ─── Phase 2: the shell's components (docs/build/redesign-2.md, 2.4) ───
  const ibx = (n, label, extra = '', more = {}, icCls = '') => '<button type="button" class="' + cls('ds-ib', extra) + '"' + attr({ title: label, 'aria-label': label, ...more }) + '>' + I(n, icCls) + '</button>';
  // A panel header in the fixed tool order: per-panel buttons, "…", pin, full screen, close. foldMenu: the "…" opens that menu (live only).
  const ph = ({ ic: i0, title, mark = false, kind = '', state = null, tools = [], full = false, armed = false, titleState = '', foldMenu = '' } = {}) =>
    '<div class="' + cls('ds-ph', full && 'ds-ph--full') + '">'
    + '<span class="ds-ph__ic" title="Drag to move">' + I(i0) + '</span>'
    + '<button type="button" class="' + cls('ds-ph__title', titleState) + '" title="Rename">' + esc(title) + '</button>'
    + (mark ? '<span class="ds-ph__mark" title="You named this">' + I('pencil') + '</span>' : '')
    + (kind ? '<span class="ds-ph__kind">' + esc(kind) + '</span>' : '')
    + (state ? '<span class="ds-ph__state">' + dot(state[0]) + esc(state[1]) + '</span>' : '')
    + '<span class="ds-ph__sp"></span><span class="ds-ph__tools">'
    + tools.join('')
    + ibx('more', 'More', 'ds-ph__fold', foldMenu ? { 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-ds-menu': foldMenu, 'data-ds-align': 'end' } : { 'aria-haspopup': 'menu' })
    + ibx('pin', 'Pin size and position', 'ds-ph__tool', { 'aria-pressed': 'false' })
    + ibx(full ? 'minimize' : 'maximize', full ? 'Leave full screen' : 'Full screen', 'ds-ph__tool')
    + (armed ? '<button type="button" class="ds-ib ds-ph__close is-armed" title="Close" aria-label="Close: press again to close">Sure?</button>' : ibx('x', 'Close', 'ds-ph__close'))
    + '</span></div>';
  const panel = (w, head, { focus = false, full = false } = {}) =>
    '<div class="dsp-pnw" style="width: ' + w + 'px"><div class="' + cls('ds-pn', focus && 'is-focus', full && 'ds-pn--full') + '">' + head + '<div class="dsp-pnbody"></div></div></div>';
  // The per-panel buttons of spec 3.6: a chat's plan pill (while it has a plan to read), Secrets with its count, and
  // Text size ("Aa", opening A−, the size, A+ and Reset); a terminal's Text size; Refresh on a tool panel.
  // The plan pill (ds-pill--plan): today's four states, their words and titles (planTagFor), the colour on the dot.
  const PLAN = {
    planning: ['Planning', 'Plan mode: Claude is working one out'],
    proposed: ['Plan', 'Plan awaiting your approval: click to read it'],
    executing: ['Plan', 'Approved plan: click to read it'],
    rejected: ['Plan', 'Plan sent back for revision: click to read it'],
  };
  const plan = (st, { state = '', tool = true } = {}) => {
    const [word, title] = PLAN[st];
    const c = cls('ds-pill ds-pill--plan', 'is-' + st, state, tool && 'ds-ph__tool');
    return st === 'planning'
      ? '<span class="' + c + '" title="' + esc(title) + '"><span class="ds-dot" aria-hidden="true"></span>' + esc(word) + '</span>'
      : '<button type="button" class="' + c + '" title="' + esc(title) + '"><span class="ds-dot" aria-hidden="true"></span>' + esc(word) + '</button>';
  };
  const planPill = plan('proposed');
  const secrets = (n) => '<button type="button" class="ds-ib ds-ib--count ds-ph__tool" title="Secrets for this chat, ' + n + '" aria-label="Secrets for this chat, ' + n + '">' + I('key') + '<span class="ds-ib__n ds-mono">' + n + '</span></button>';
  const textSize = (menuId = '') => '<button type="button" class="ds-ib ds-ph__tool" title="Text size" aria-label="Text size" aria-haspopup="menu"' + (menuId ? ' aria-expanded="false" data-ds-menu="' + menuId + '" data-ds-align="end"' : '') + '>Aa</button>';
  const CHAT = { ic: 'message-square', title: 'Fix the reconnect loop in the relay', mark: true, kind: 'Chat', state: ['ok', 'Working'], tools: [planPill, secrets(2), textSize()] };
  const TERM = { ic: 'terminal', title: 'npm run dev', kind: 'Terminal', state: ['idle', 'Exited'], tools: [textSize()] };
  const FILES = { ic: 'folder', title: 'Files', tools: [ibx('refresh', 'Refresh', 'ds-ph__tool')] };
  const chip = (title, { dotKind = '', on = false, state = '', disabled = false } = {}) =>
    '<button type="button" class="' + cls('ds-chip', state) + '" role="tab"' + attr({ 'aria-selected': on ? 'true' : 'false', disabled }) + '>'
    + (dotKind ? '<span class="' + cls('ds-dot', 'ds-dot--' + dotKind, 'ds-chip__dot') + '" aria-hidden="true"></span>' : '') + '<span class="ds-chip__t">' + esc(title) + '</span></button>';
  // The phone's shown chip (owner's try, phase 3): its panel's "…" and close at its end; a word or a timer.
  const toolChip = (title, { dotKind = '', word = '', time = '', armed = false, mark = false } = {}) =>
    '<div class="ds-chip ds-chip--tools" role="tab" tabindex="0" aria-selected="true" title="' + esc(title) + '">'
    + (dotKind ? '<span class="' + cls('ds-dot', 'ds-dot--' + dotKind, 'ds-chip__dot') + '" aria-hidden="true"></span>' : '') + '<span class="ds-chip__t">' + esc(word || title) + '</span>'
    + (mark && !word ? '<span class="ds-chip__mark" title="You named this. Claude will not rename it." aria-label="You named this. Claude will not rename it.">' + I('pencil') + '</span>' : '')
    + (time ? '<span class="ds-chip__time" aria-live="off">' + esc(time) + '</span>' : '')
    + '<span class="ds-chip__tools"><button type="button" class="ds-ib ds-ib--row ds-chip__ib" title="More" aria-label="More">' + I('more') + '</button>'
    + '<button type="button" class="' + cls('ds-ib', 'ds-ib--row', 'ds-chip__ib', 'ds-chip__x', armed ? 'is-armed' : '') + '" title="' + (armed ? 'Tap again to close' : 'Close chat') + '" aria-label="Close chat">' + (armed ? 'Sure?' : I('x')) + '</button></span></div>';
  const strip = (inner, label = 'Open panels') => '<div class="ds-strip" role="tablist" aria-label="' + esc(label) + '">' + inner + '</div>';
  const navIt = (ic0, label, { current = false, count = '', state = '' } = {}) =>
    '<button type="button" class="' + cls('ds-nav__it', state) + '"' + attr({ 'aria-current': current ? 'page' : false }) + '>' + I(ic0) + esc(label)
    + (count ? '<span class="ds-count ds-nav__n">' + esc(count) + '</span>' : '') + '</button>';
  const nav = (states = {}) => '<nav class="ds-nav" aria-label="Main">' + navIt('panel', 'Workbench', { current: true, state: states.w }) + navIt('kanban', 'Kanban', { state: states.k }) + navIt('git-branch', 'Git')
    + navIt('mail', 'Inbox', { count: '3' }) + navIt('grid', 'More') + '</nav>';
  const pic = (size, { letters = 'AT', img = false } = {}) =>
    '<span class="' + cls('ds-pic', 'ds-pic--' + size) + '"' + (img ? '' : ' role="img" aria-label="Atlas"') + '>' + (img ? '<img class="ds-pic__img" src="/assets/icon_128x128.png" alt="Crundi">' : esc(letters)) + '</span>';
  const railIt = (inner, { on = false, state = '', dotKind = '', label = '' } = {}) =>
    '<button type="button" class="' + cls('ds-rail__it', on && 'is-on', state) + '"' + attr({ title: label, 'aria-label': label, 'aria-current': on ? 'true' : false }) + '>' + inner
    + (dotKind ? '<span class="' + cls('ds-dot', 'ds-dot--' + dotKind, 'ds-dot--rail', 'ds-rail__st') + '" aria-hidden="true"></span>' : '') + '</button>';
  const rail = () => '<nav class="ds-rail" aria-label="Projects">'
    + railIt(pic(36), { on: true, dotKind: 'ok', label: 'Atlas · 2 of 3 services running' })
    + railIt(pic(36, { letters: 'CR' }), { state: S.hover, dotKind: 'warn', label: 'Crundi · needs you' })
    + railIt(pic(36, { letters: 'DH' }), { state: S.focus, dotKind: 'parked', label: 'Dhivo · a chat closed while idle' })
    + railIt(pic(36, { letters: 'BA' }), { state: S.active, label: 'Bakery' })
    + railIt(pic(36, { img: true }), { dotKind: 'ok', label: 'Crundi app' })
    + '<button type="button" class="ds-rail__it ds-rail__add" title="Add project" aria-label="Add project">' + I('plus') + '</button>'
    + '<div class="ds-rail__foot">' + ibx('settings', 'App settings') + ibx('chevrons-left', 'Show project names', '', {}, 'ds-arw--d')
    + '<button type="button" class="ds-ib" title="Inbox, 3 new" aria-label="Inbox, 3 new">' + I('mail') + '<span class="ds-count">3</span></button></div></nav>';
  // The jump list's samples are CrundiDS.jump's own drawing (jumpHtml, above), from these items.
  const JUMP_ITEMS = [
    { group: 'Panels', title: 'Fix the reconnect loop in the relay', meta: 'Chat', icon: 'message-square' },
    { group: 'Panels', title: 'npm run dev', meta: 'Terminal', icon: 'terminal' },
    { group: 'Chats', title: 'Release notes for 4.2', meta: 'atlas · Closed while idle', icon: 'message-square', hay: 'Release notes for 4.2 atlas' },
    { group: 'Chats', title: 'Write the build spec', meta: 'crundi · Working', icon: 'message-square', hay: 'Write the build spec crundi' },
    ...['Redesign phase 2: Shell', 'Restyle the Kanban cards', 'Retire Mini', 'Remove the old usage bars', 'Reorder projects on Android'].map((t, i) => ({ group: 'Cards', title: t, meta: i ? 'Backlog' : 'In progress', icon: 'kanban' })),
    // A project is drawn by its own picture (pic: its icon, or its letters), not a group icon.
    { group: 'Projects', title: 'Relay', meta: 'Project', pic: { letters: 'RE' } },
    { group: 'Projects', title: 'Crundi redesign', meta: 'Project', pic: { icon: '/assets/icon_128x128.png', letters: 'CR' }, hay: 'Crundi redesign' },
  ];
  const key = (t, { state = '', disabled = false, label = '' } = {}) => '<button type="button" class="' + cls('ds-kbd', 'ds-kbd--key', state) + '"' + attr({ disabled, title: label || false, 'aria-label': label || false }) + '>' + t + '</button>';
  const arrowKey = (dir, label) => key(I('arrow-up', dir ? 'ds-arw--' + dir : ''), { label });
  const keys = () => '<div class="ds-keys" role="toolbar" aria-label="Key tools">'
    + '<div class="ds-keys__grp">' + key('Esc') + key('Tab') + key('Shift Tab') + '</div>'
    + '<div class="ds-keys__grp">' + key('Ctrl C') + key('Ctrl Z') + key('Ctrl A') + key('Ctrl E') + key('Ctrl D') + key('Ctrl L') + key('Space') + '</div>'
    + '<div class="ds-keys__grp">' + key('Home') + key('End') + arrowKey('', 'Up') + arrowKey('l', 'Left') + key('Enter') + arrowKey('r', 'Right') + arrowKey('d', 'Down') + '</div></div>';
  // The ring as the screen places it: the middle on the finger, each slot 80 out, by left and top (as today's radial).
  const ring = () => {
    const cx = 130, cy = 120, R = 80;
    const slots = [['', 'Up', -90, 'arrow-up'], ['d', 'Down', 90, 'arrow-up'], ['l', 'Left', 180, 'arrow-up'], ['r', 'Right', 0, 'arrow-up'], ['', 'Esc', -135], ['', 'Tab', -45], ['', 'Ctrl C', 135], ['', 'Enter', 45]];
    return '<div class="ds-ring is-open" aria-hidden="true"><span class="ds-ring__mid" style="left: ' + (cx - 18) + 'px; top: ' + (cy - 18) + 'px"></span>'
      + slots.map(([dir, label, ang, ic0]) => {
        const a = ang * Math.PI / 180, x = Math.round(cx + R * Math.cos(a) - 24), y = Math.round(cy + R * Math.sin(a) - 24);
        return '<span class="' + cls('ds-ring__slot', label === 'Enter' && 'is-on') + '" style="left: ' + x + 'px; top: ' + y + 'px">' + (ic0 ? I(ic0, dir ? 'ds-arw--' + dir : '') : esc(label)) + '</span>';
      }).join('') + '</div>';
  };
  // A crop as CrundiDS.crop leaves it: the stage 240, the frame 16 in (208), the picture covering it at 1x, or moved at 2x.
  const crop = ({ zoom = 1, x = 16, y = 16, rangeState = '', disabled = false } = {}) =>
    '<div class="ds-crop dsp-crop"><div class="ds-crop__stage" tabindex="0" aria-label="Picture to crop: arrow keys move it, plus and minus zoom">'
    + '<img class="ds-crop__img" src="/assets/icon_512x512.png" alt="" style="width: ' + 208 * zoom + 'px; height: ' + 208 * zoom + 'px; transform: translate(' + x + 'px, ' + y + 'px)"><div class="ds-crop__frame"></div></div>'
    + '<div class="ds-crop__bar">' + I('zoom-out') + '<input class="' + cls('ds-crop__zoom', rangeState) + '" type="range" min="1" max="8" step="0.01" aria-label="Zoom"' + attr({ value: String(zoom), disabled }) + '>' + I('zoom-in') + '</div>'
    + '<div class="ds-crop__hint">Drag to place, pinch or scroll to zoom</div></div>';
  const CONN = { ok: ['ok', 'Connected'], warn: ['warn', 'Reconnecting'], bad: ['bad', 'Offline'] };
  const conn = (k, { state = '', open = false } = {}) => '<button type="button" class="' + cls('ds-conn', state) + '"' + attr({ 'aria-expanded': open ? 'true' : 'false', 'aria-haspopup': 'dialog', title: 'Connected to dev.faruhaan.com' })
    + '>' + dot(CONN[k][0]) + '<span class="ds-conn__t">' + CONN[k][1] + '</span></button>';
  const reconn = (st, label) => '<div class="dsp-topbar"><span class="dsp-topbar__t">' + esc(label) + '</span><span class="' + cls('ds-reconn', st) + '"></span></div>';
  const M = { five: [3, 0.16], week: [70, 0.51] };
  // A phone never shows the desktop meters: at this page's phone width those samples step aside (they are wider than the screen).
  const desk = (html) => '<span class="dsp-desk">' + html + '</span>';

  const shellBlocks = [
    block('Pacing meters', 'ds-meters, --compact, __none; ds-meter, --compact, __l, __s, __track, __track--5, __seg, __fill, __over, __tick, __v, __p, __r, __stale',
      'Drawn by CrundiDS.meters (here on the server, at 14 Dec 12:00). One target, 28 high; on the phone the two stack in 44. The tick stands inside its own segment; only the stretch past it takes the over-pace colour.',
      grid(['Desktop', 'Phone'], [
        ['Rest', desk(metersHtml(M)), metersHtml({ ...M, compact: true })],
        ['Hover', desk(metersHtml({ ...M, extra: S.hover })), metersHtml({ ...M, compact: true, extra: S.hover })],
        ['Focus', desk(metersHtml({ ...M, extra: S.focus })), metersHtml({ ...M, compact: true, extra: S.focus })],
        ['Pressed', desk(metersHtml({ ...M, extra: S.active })), metersHtml({ ...M, compact: true, extra: S.active })],
        ['Open', desk(metersHtml({ ...M, attrs: { 'aria-expanded': 'true' } })), metersHtml({ ...M, compact: true, attrs: { 'aria-expanded': 'true' } })],
        ['Stale', desk(metersHtml({ ...M, stale: true })), metersHtml({ ...M, compact: true, stale: true })],
        ['No sample', desk(metersHtml({ unavailable: true })), metersHtml({ unavailable: true, compact: true })],
      ], 88)
      + '<h3 class="dsp-sub">Pace, one meter at a time</h3>'
      + grid(['Desktop', 'Phone'], [
        ['Under', meterHtml('week', 30, 0.51), meterHtml('week', 30, 0.51, true)],
        ['On pace', meterHtml('week', 50, 0.5), meterHtml('week', 50, 0.5, true)],
        ['A fraction ahead', meterHtml('week', 50.4, 0.5), meterHtml('week', 50.4, 0.5, true)],
        ['Just ahead', meterHtml('week', 51, 0.5), meterHtml('week', 51, 0.5, true)],
        ['25 ahead', meterHtml('week', 75, 0.5), meterHtml('week', 75, 0.5, true)],
        ['40 ahead', meterHtml('week', 90, 0.5), meterHtml('week', 90, 0.5, true)],
        ['Last segment', meterHtml('week', 96, 0.95), meterHtml('week', 96, 0.95, true)],
        ['Under an hour', meterHtml('five', 50, 0.86, false, true), meterHtml('five', 50, 0.86, true, true)],
        ['No reset known', meterHtml('week', 70, null), meterHtml('week', 70, null, true)],
        ['Reset since', meterHtml('five', 64, 'past'), meterHtml('five', 64, 'past', true)],
      ], 112)
      + live('Live: one button for both meters; its title is the two sentences', desk(metersHtml(M)) + '<span class="dsp-mob">' + metersHtml({ ...M, compact: true }) + '</span>'), { wide: true, id: 'c-meters' }),

    block('Panel frame and header', 'ds-pn, is-focus, --full; ds-ph, --full, __ic, __title, __mark, __kind, __state, __sp, __tools, __tool, __fold, __close',
      'One header for every panel kind, 40 high (48 with a 15 title on the phone, where every tool but "…" and Close is in the panel\'s sheet). Tools in a fixed order: per-panel buttons, "…", pin, full screen, close. It folds by the panel\'s width: under 520 the kind goes, under 360 every ds-ph__tool joins the "…". Close and "…" never fold.',
      '<div class="dsp-pns" inert>'
      + '<p class="dsp-cap">A chat, 640 wide and focused</p>' + panel(640, ph(CHAT), { focus: true })
      + '<p class="dsp-cap">A chat still working out its plan: "Planning" is a plain pill, not a button</p>' + panel(640, ph({ ...CHAT, tools: [plan('planning'), secrets(2), textSize()] }))
      + '<p class="dsp-cap">A terminal, 519 wide: its kind has gone</p>' + panel(519, ph(TERM))
      + '<p class="dsp-cap">Files, 359 wide: Refresh, Pin and Full screen are in the "…"</p>' + panel(359, ph(FILES))
      + '<p class="dsp-cap">Close asks once: "Sure?" for 3 s</p>' + panel(520, ph({ ...TERM, armed: true }))
      + '<p class="dsp-cap">A parked chat; the title with keyboard focus</p>' + panel(520, ph({ ic: 'message-square', title: 'Release notes for 4.2', kind: 'Closed while idle', state: ['parked', 'Parked'], titleState: S.focus }))
      + '<p class="dsp-cap">Full screen: on --bg0, no frame, Leave full screen, no Close</p>' + panel(640, ph({ ...CHAT, full: true }), { full: true })
      + '</div>'
      + '<h3 class="dsp-sub">Plan pill</h3>'
      + grid(['Rest', 'Hover', 'Focus', 'Pressed'], [
        ['Planning', plan('planning', { tool: false })],
        ['Proposed', ...['', S.hover, S.focus, S.active].map((st) => plan('proposed', { state: st, tool: false }))],
        ['Executing', ...['', S.hover, S.focus, S.active].map((st) => plan('executing', { state: st, tool: false }))],
        ['Rejected', ...['', S.hover, S.focus, S.active].map((st) => plan('rejected', { state: st, tool: false }))],
      ], 88)
      + '<p class="dsp-note">Today\'s words and colours: planning sky (--cru-listen) while Claude works one out; then Plan, proposed --warn, executing --ok, sent back --t3. A plan to read is a button that opens it.</p>'
      + live('Live: "Aa" opens the text size, "…" the panel\'s menu; Tab reaches every tool', panel(560, ph({ ...TERM, tools: [textSize('dsp-menu-size')], foldMenu: 'dsp-menu-panel' }))), { wide: true, id: 'c-panel' }),

    block('Open-panels strip and chip', 'ds-strip; ds-chip, --tools, __dot, __t, __mark, __time, __tools, __x', 'The phone\'s strip, 44, under the top bar: a chip per open panel, 32 high, at most 180 wide, the shown one selected. It scrolls sideways with no scrollbar.',
      grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Selected', 'Disabled'], [
        ['With dot', chip('npm run dev', { dotKind: 'idle' }), chip('npm run dev', { dotKind: 'idle', state: S.hover }), chip('npm run dev', { dotKind: 'idle', state: S.focus }), chip('npm run dev', { dotKind: 'idle', state: S.active }), chip('npm run dev', { dotKind: 'idle', on: true }), chip('npm run dev', { dotKind: 'idle', disabled: true })],
        ['Title only', chip('Files'), chip('Files', { state: S.hover }), chip('Files', { state: S.focus }), chip('Files', { state: S.active }), chip('Files', { on: true }), chip('Files', { disabled: true })],
        ['Long title', chip('Fix the reconnect loop in the relay', { dotKind: 'ok', on: true })],
        ['Shown, phone', toolChip('Fix the parser', { dotKind: 'ok', time: '0:42', mark: true }), toolChip('Fix the parser', { dotKind: 'warn', word: 'Needs input' }), toolChip('Fix the parser', { dotKind: 'ok', armed: true })],
      ], 88)
      + '<p class="dsp-note">On the phone, when its panel is alone on screen (the only one of its column, or of the stack), the shown chip carries its panel\'s "…" and close (that panel has no header row) and the header\'s "You named this" pencil; two or more on screen at once keep their headers and plain chips: "Needs input" or "Waiting" in place of its title while it waits, a working panel\'s timer after it, the close asking "Sure?" for 3 s. A long press lifts a chip to reorder (its place at .4); anything held 600 ms over another chip shows that panel.</p>'
      + live('Live: more chips than fit, at a phone\'s width', '<div class="dsp-w390 dsp-box">' + strip(chip('Fix the reconnect loop', { dotKind: 'ok', on: true }) + chip('npm run dev', { dotKind: 'idle' }) + chip('Files') + chip('Kanban') + chip('Notes') + chip('Git')) + '</div>'), { wide: true, id: 'c-strip' }),

    block('Bottom bar', 'ds-nav, __it, __n', 'The phone\'s bar, 60 above the safe area: five equal items, icon 20 over an 11 label; the current one --t1; the Inbox count at its icon\'s top right.',
      grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Current'], [
        ['Item', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-navit">' + navIt('kanban', 'Kanban', { state: st }) + '</span>'), '<span class="dsp-navit">' + navIt('kanban', 'Kanban', { current: true }) + '</span>'],
        ['With count', '<span class="dsp-navit">' + navIt('mail', 'Inbox', { count: '3' }) + '</span>', '', '', '', '<span class="dsp-navit">' + navIt('mail', 'Inbox', { count: '12', current: true }) + '</span>'],
      ], 88)
      + live('Live, at a phone\'s width', '<div class="dsp-w390 dsp-box">' + nav() + '</div>'), { id: 'c-nav' }),

    block('Rail and project picture', 'ds-rail, __it, __st, __add, __foot; ds-pic, --16, --24, --36, --64, __img',
      'The rail, 56: a 36 square per project (radius 10), its picture 34 inside, the status dot at its corner ringed in the rail\'s --bg1; selected: --bg3, --line-2 and a 2 × 20 bar. A project is drawn the same everywhere: its picture, or its two letters in mono on --bg2.',
      '<div class="dsp-pairrow"><div inert>' + rail() + '</div><div class="dsp-fill">'
      + grid(['16', '24', '36', '64'], [
        ['Letters', pic(16), pic(24), pic(36), pic(64)],
        ['Picture', pic(16, { img: true }), pic(24, { img: true }), pic(36, { img: true }), pic(64, { img: true })],
      ], 72)
      + '<p class="dsp-note">In the rail, top to bottom: selected and running, hover and needs you, focus and parked, pressed, a picture, add project; at the foot App settings, Show project names and the Inbox.</p></div></div>', { id: 'c-rail' }),

    block('Jump list', 'ds-jump, __bar, __back, __field, __esc, __list, __group, __it, __t, __meta, __empty',
      'Ctrl K. A dialog 560 wide, 12 under the top bar; groups in order, at most 8 each, then "Show n more". On the phone it is the whole screen, square at the top, with Back before the field and no Esc keycap. CrundiDS.jump keeps its keys: Up and Down move, Enter goes, Esc closes.',
      '<div class="dsp-pairrow dsp-static" inert>'
      + jumpHtml(I, { query: 're', items: JUMP_ITEMS, limit: 2 })
      + jumpHtml(I, { query: 'relese', items: JUMP_ITEMS })
      + '</div><p class="dsp-note">Drawn by CrundiDS.jump, with a limit of 2 a group here so "Show n more" shows (the screens use 8).</p>', { wide: true, id: 'c-jump' }),

    block('Key tray', 'ds-keys, __grp; ds-kbd--key; ds-arw--r, --d, --l', 'A terminal\'s key tools on phones (and touch tablets): three groups, 6 apart inside, 12 between; keys 32 high. The arrows are the set\'s arrow-up, turned.',
      '<div class="dsp-w390">' + keys() + '</div>'
      + grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Disabled'], [
        ['Key', key('Ctrl C'), key('Ctrl C', { state: S.hover }), key('Ctrl C', { state: S.focus }), key('Ctrl C', { state: S.active }), key('Ctrl C', { disabled: true })],
        ['Arrow', arrowKey('l', 'Left'), key(I('arrow-up', 'ds-arw--l'), { state: S.hover, label: 'Left' }), key(I('arrow-up', 'ds-arw--l'), { state: S.focus, label: 'Left' }), key(I('arrow-up', 'ds-arw--l'), { state: S.active, label: 'Left' }), key(I('arrow-up', 'ds-arw--l'), { disabled: true, label: 'Left' })],
      ], 72), { id: 'c-keys' }),

    block('Hold ring', 'ds-ring, __slot, __mid', 'A long press on a terminal\'s output: eight slots of 48, 80 out from the finger; the one under it fills --t1 and grows to 1.2. Opens and closes at once under reduced motion.',
      '<div class="dsp-ringbox" inert>' + ring() + '</div>', { id: 'c-ring' }),

    block('Crop view', 'ds-crop, __stage, __img, __frame, __bar, __zoom, __hint', 'Icon… for a project: a square stage (240; on the phone the sheet\'s width less 32, at most 320), --scrim outside the frame. CrundiDS.crop draws each move in its own handler; nothing runs between moves.',
      '<div class="dsp-pairrow" inert>' + crop() + crop({ zoom: 2, x: -60, y: -40, rangeState: S.focus }) + crop({ disabled: true }) + '</div>'
      + '<p class="dsp-note">At rest; zoomed 2× and moved, the range with focus; the range disabled while saving.</p>', { wide: true, id: 'c-crop' }),

    block('Connection dot and reconnect line', 'ds-conn, __t; ds-reconn, is-busy, is-off, is-back',
      'A still dot and its word (the word goes under 740 and on the phone); a button that opens the connection popover or sheet. The line is 2 high at the foot of the top bar: a 30% --warn sweep while reconnecting (the one loop, only while it lasts), still --bad offline, --ok fading once when back.',
      grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Open'], [
        ['Connected', conn('ok'), conn('ok', { state: S.hover }), conn('ok', { state: S.focus }), conn('ok', { state: S.active }), conn('ok', { open: true })],
        ['Reconnecting', conn('warn'), conn('warn', { state: S.hover }), conn('warn', { state: S.focus }), conn('warn', { state: S.active }), conn('warn', { open: true })],
        ['Offline', conn('bad'), conn('bad', { state: S.hover }), conn('bad', { state: S.focus }), conn('bad', { state: S.active }), conn('bad', { open: true })],
      ], 104)
      + '<div class="dsp-topbars" inert>' + reconn('is-busy', 'Reconnecting') + reconn('is-off', 'This device is offline') + '<div class="dsp-held">' + reconn('is-back', 'Connected again (held at its start here; it fades in 1.6 s)') + '</div></div>', { wide: true, id: 'c-conn' }),

    block('Markdown words', 'ds-md, __path, __tb', 'Claude\'s words drawn as Markdown outside a chat: Ask on the side\'s answer, on the workbench and the compact page alike (CrundiChat.md, then ds-md). A file path is plain code here (it opens nothing outside the chat).',
      '<div class="ds-md" style="max-width:520px;font-size:14px;line-height:1.6;color:var(--t1)"><h3>The plan</h3><p>It is answered from the conversation so far, with <code>git status</code> and a <a href="#c-md">link</a>.</p><ul><li>One point<ul><li>One inside it</li></ul></li><li>Another, in <span class="ds-md__path">src/webapp.js</span></li></ul><div class="ds-md__tb"><table><thead><tr><th>Part</th><th>Tests</th></tr></thead><tbody><tr><td>Web</td><td>197</td></tr></tbody></table></div><blockquote>A quoted line</blockquote><hr><pre><code>npm run check</code></pre></div>', { wide: true, id: 'c-md' }),
  ].join('\n      ');
  // ─── Phase 3: the chat panel's components (docs/build/redesign-3.md, 1.1) ───
  // Drawn as the screens draw them; the context meter, the chat icons and the pull hint by CrundiDS itself.
  const DS3 = crundiDS(icons);
  const ctxHtml = (o) => { const el = new StyleNode('span'); DS3.ctx(el, o); return el.html(); };
  const CTX = { tokens: 136000, window: 1000000, compactAt: 400000 };
  // A two-line row: the open part (status, name over what it is doing, time, chevron) and its own Dismiss beside it.
  const row2 = ({ st = 'ok', label = 'Running', name, sub, time, state = '', dismiss = true, live = false } = {}) =>
    '<div class="ds-row ds-row--2"><button type="button" class="' + cls('ds-row__main', state) + '"><span class="ds-row__st">' + dot(st, { label, live }) + '</span>'
    + '<span class="ds-row__name">' + esc(name) + '</span><span class="ds-row__sub">' + esc(sub) + '</span><span class="ds-row__time">' + esc(time) + '</span>' + I('chevron-right', 'ds-row__chev') + '</button>'
    + (dismiss ? ib('x', 'Dismiss', { row: true }) : '') + '</div>';
  const AGENTS = [
    { st: 'ok', label: 'Running', name: 'Find where titles are saved', sub: 'Explore · Read src/sessions/titles.js', time: '0:38' },
    { st: 'ok', label: 'Running', name: 'Check the PC client', sub: 'general-purpose · Grep longTitle', time: '0:21' },
    { st: 'idle', label: 'Finished', name: 'List the tests on titles', sub: 'Explore · finished · 12.4k tokens', time: '1:12' },
    { st: 'bad', label: 'Failed', name: 'Run the PC client\'s tests', sub: 'general-purpose · failed · 9.8k tokens', time: '0:54' },
  ];
  // The Agents popover: a dialog with the menu's surface, its head action, two-line rows and a closing line.
  const agentsPop = ({ id = 'dsp-pop-static', floating = false, sheet: asSheet = false, live = false } = {}) =>
    '<div class="' + cls(floating && 'ds', 'ds-pop', asSheet && 'ds-pop--sheet', !floating && 'is-open') + '" role="dialog"' + attr({ id: floating ? id : false, 'aria-labelledby': id + '-t', hidden: floating }) + '>'
    + '<div class="ds-pop__head"><div class="ds-pop__title" id="' + esc(id + '-t') + '">Agents</div><div class="ds-pop__desc">2 running, 2 finished</div>'
    + '<button type="button" class="ds-btn ds-btn--ghost ds-btn--sm ds-pop__act">Dismiss all</button></div>'
    + '<div class="ds-pop__body">' + AGENTS.map((a) => row2({ ...a, live: live && a.st === 'ok' })).join('') + '</div>'
    + '<div class="ds-menu__sep" role="separator"></div><div class="ds-pop__note">A finished agent leaves this list after 5 minutes. Its transcript stays on its Agent row in the chat.</div></div>';
  const agentsBtn = (extra = {}) => '<button type="button" class="ds-ib ds-ib--count" aria-haspopup="dialog" aria-expanded="false" title="4 agents, 2 running" aria-label="Agents: 4, 2 running"' + attr(extra) + '>'
    + I('network') + '<span class="ds-ib__n ds-mono">4</span>' + dot('ok') + '</button>';
  // A sheet row with a description and the tick column (the permission mode and model sheets on a phone). With an
  // icon (the permission mode's rows, Issue 2 of the owner's try) the icon leads and the tick ends the row.
  const row2s = ({ title, desc = '', on = false, off = false, state = '', role = 'menuitemradio', right = '', icon = '' } = {}) =>
    '<button type="button" class="' + cls('ds-sheet__row', desc && 'ds-sheet__row--2', state) + '"' + attr({ role, 'aria-checked': role !== 'menuitem' ? (on ? 'true' : 'false') : false, 'aria-disabled': off ? 'true' : false }) + '>'
    + (icon ? I(icon) : I('check', 'ds-sheet__tick')) + '<span class="ds-sheet__body"><span>' + esc(title) + '</span>' + (desc ? '<span class="ds-sheet__desc">' + esc(desc) + '</span>' : '') + '</span>' + right
    + (icon ? I('check', 'ds-sheet__tick') : '') + '</button>';
  const modeSheet = ({ id = 'dsp-sheet-mode', floating = false } = {}) =>
    '<div class="' + cls(floating ? 'ds ds-scrim' : 'ds-scrim is-open') + '"' + attr({ hidden: floating }) + '></div>'
    + '<div class="' + cls(floating ? 'ds ds-sheet' : 'ds-sheet is-open') + '" role="dialog" aria-modal="true"' + attr({ id: floating ? id : false, 'aria-labelledby': id + '-t', hidden: floating }) + '>'
    + '<div class="ds-sheet__grab"></div><div class="ds-sheet__title" id="' + esc(id + '-t') + '">Permission mode</div><div class="ds-sheet__info">How Claude asks before it acts</div>'
    + '<div role="menu" aria-label="Permission mode"' + attr({ 'data-ds-demo': floating }) + '>'
    + row2s({ title: 'Manual', desc: 'Asks before edits and most commands', on: true, icon: 'shield' })
    + row2s({ title: 'Accept edits', desc: 'Edits and deletes project files without asking', icon: 'pencil' })
    + row2s({ title: 'Plan', desc: 'Explores and presents a plan before editing', icon: 'list' })
    + row2s({ title: 'Auto', desc: 'Runs what it judges lower-risk, blocks the rest, rarely asks', icon: 'zap' })
    + row2s({ title: 'Don\'t ask', desc: 'Never asks. Anything not already allowed is refused.', icon: 'slash' })
    + '<div class="ds-sheet__sep" role="separator"></div>'
    + row2s({ title: 'Bypass checks', desc: 'Claude Code refuses it while Crundi runs as root', off: true, icon: 'shield-alert' })
    + '<div class="ds-sheet__sep" role="separator"></div>'
    + row2s({ title: 'Use as default for new chats', desc: 'New chats start in Manual', role: 'menuitemcheckbox', icon: 'star' })
    + '</div><div class="ds-sheet__note">The mode changes at once, also while Claude works.</div></div>';
  const keysTg = ({ keys = ['Enter'], state = '', disabled = false, pressed = true } = {}) =>
    '<button type="button" class="' + cls('ds-keys-tg', state) + '"' + attr({ 'aria-pressed': pressed ? 'true' : 'false', title: pressed ? 'Click for Ctrl Enter' : 'Click for Enter', disabled }) + '>'
    + keys.map((k) => '<kbd class="ds-kbd">' + esc(k) + '</kbd>').join('') + 'sends</button>';
  const wait = (words, { state = '' } = {}) =>
    '<button type="button" class="' + cls('ds-wait', state) + '"><span class="ds-wait__ring">' + dot('warn') + '</span><span class="ds-wait__words">' + words + '</span></button>';
  const alertLine = ({ text, retry = true, demo = false } = {}) =>
    '<div class="ds-alert" role="alert"' + attr({ 'data-ds-demo': demo }) + '>' + I('alert-triangle', 'ds-alert__ic') + '<span class="ds-alert__t">' + esc(text) + '</span>'
    + (retry ? '<button type="button" class="ds-btn ds-btn--sm ds-alert__act">Retry</button>' : '')
    + '<button type="button" class="ds-ib ds-ib--row ds-alert__x" title="Dismiss" aria-label="Dismiss">' + I('x') + '</button></div>';
  const pull = (p) => DS3.pullHint().replace('class="ds-pull"', 'class="ds-pull" style="--ds-pull: ' + p + '"');
  const rec = ({ t = '0:07', levels = [0.4, 0.9, 0.6, 1, 0.5], words = 'Make the jump list remember the last' } = {}) =>
    '<div class="ds-composer"><div class="ds-rec"><span class="ds-rec__dot" aria-hidden="true"></span><span class="ds-rec__t">' + esc(t) + '</span>'
    + '<span class="ds-rec__wave" aria-hidden="true">' + levels.map((l) => '<span class="ds-rec__bar" style="--ds-lv: ' + l + '"></span>').join('') + '</span>'
    + '<span class="ds-rec__words">' + esc(words) + '</span>' + btn('Cancel', { v: 'ghost', sm: true }) + btn('Done', { sm: true }) + '</div></div>';
  const chatHead = (name, title) => '<div class="ds-ph"><span class="ds-ph__ic" title="Drag to move">' + DS3.chatIcon({ name }, 15) + '</span><button type="button" class="ds-ph__title" title="Rename">' + esc(title) + '</button>'
    + '<span class="ds-ph__kind">Chat</span><span class="ds-ph__state">' + dot('ok') + 'Working <span class="ds-mono">0:42</span></span><span class="ds-ph__sp"></span></div>';

  const chatBlocks = [
    block('Two-line row', 'ds-row--2, ds-row__main, __st, __name, __sub, __time, __chev', 'A list\'s row in a popover or a sheet: one button opens it (status, name over what it is doing, time, chevron), and its own Dismiss sits beside it. 48 high, 56 on the phone; only the open part hovers.',
      grid(['Rest', 'Hover', 'Focus', 'Pressed'], [
        ['Running', ...['', S.hover, S.focus, S.active].map((st) => '<span class="dsp-w320">' + row2({ ...AGENTS[0], state: st }) + '</span>')],
        ['Finished', '<span class="dsp-w320">' + row2(AGENTS[2]) + '</span>'],
        ['Failed', '<span class="dsp-w320">' + row2(AGENTS[3]) + '</span>'],
        ['No action', '<span class="dsp-w320">' + row2({ ...AGENTS[2], dismiss: false }) + '</span>'],
      ], 72), { wide: true, id: 'c-row2' }),
    block('Popover', 'ds-pop, __head, __title, __desc, __act, __body, __note; ds-pop--sheet', 'A dialog with the menu\'s surface, for a list of buttons (Agents, Commands, Secrets for this chat). Tab moves through it and stays in it; Esc or a press outside closes it and focus goes back to the button. On a phone the same parts open as a bottom sheet.',
      '<div class="dsp-pairrow"><div class="dsp-static" inert>' + agentsPop() + '</div>'
      + '<div class="dsp-frame" inert><div class="dsp-frame__bg">On a phone it is a sheet: the same head, rows and closing line, over the scrim.</div><div class="ds-scrim is-open"></div>' + agentsPop({ id: 'dsp-pop-phone', sheet: true }) + '</div></div>'
      + live('Live: the header\'s Agents button opens it (a sheet at this page\'s phone width)', agentsBtn({ 'data-ds-pop': 'dsp-pop-agents' })), { wide: true, id: 'c-pop' }),
    block('Sheet row with a description, and the sheet\'s separator, group label and closing note', 'ds-sheet__row--2, __body, __desc, __tick; ds-sheet__sep, __grp, __note', 'The menu\'s items on a phone: a 16 tick column on every row or none, title 14/500 over its description (two lines at most), 56 high. The permission mode\'s rows lead with the mode\'s icon and end with the tick, and Use as default for new chats has the star (owner\'s try, Issue 2). An unavailable row stays, takes focus and says why.',
      '<div class="dsp-pairrow"><div class="dsp-frame dsp-frame--tall" inert><div class="dsp-frame__bg">The composer\'s permission pill opens this sheet on a phone.</div>' + modeSheet() + '</div>'
      + '<div class="dsp-fill">' + grid(['Rest', 'Hover or pressed', 'Focus', 'Selected', 'Unavailable'], [
        ['Row', ...['', S.hover, S.focus].map((st) => '<span class="dsp-w280">' + row2s({ title: 'Accept edits', desc: 'Edits and deletes project files without asking', state: st, icon: 'pencil' }) + '</span>'),
          '<span class="dsp-w280">' + row2s({ title: 'Manual', desc: 'Asks before edits and most commands', on: true, icon: 'shield' }) + '</span>',
          '<span class="dsp-w280">' + row2s({ title: 'Bypass checks', desc: 'This server cannot switch to it in a running chat', off: true, icon: 'shield-alert' }) + '</span>'],
        ['Use as default', '<span class="dsp-w280">' + row2s({ title: 'Use as default for new chats', desc: 'New chats start as Claude Code\'s own setting', role: 'menuitemcheckbox', icon: 'star' }) + '</span>', '', '', '<span class="dsp-w280">' + row2s({ title: 'Use as default for new chats', desc: 'New chats start in Manual', role: 'menuitemcheckbox', icon: 'star', on: true }) + '</span>'],
        ['No description', '<span class="dsp-w280">' + row2s({ title: 'High' }) + '</span>', '', '', '<span class="dsp-w280">' + row2s({ title: 'Extra high', on: true }) + '</span>'],
        ['Group label', '<span class="dsp-w280 dsp-surf2 dsp-col"><span class="ds-sheet__grp">This chat</span></span>'],
        ['Closing note', '<span class="dsp-w280 dsp-surf2 dsp-col"><span class="ds-sheet__sep" role="separator"></span><span class="ds-sheet__note">Changing the model re-reads the whole conversation once (<span class="ds-mono">272.2k</span> tokens)</span></span>'],
      ], 96) + '</div></div>'
      + live('Live: the permission mode sheet; Tab stays inside, Esc or the scrim closes it', '<button type="button" class="ds-btn" data-ds-sheet="dsp-sheet-mode">' + I('shield') + 'Permission mode</button>'), { wide: true, id: 'c-sheetrow2' }),
    block('Context meter', 'ds-ctx, --long, __bar, __fill, __tick, __v', 'Drawn by CrundiDS.ctx (here on the server). 40 × 4, the fill --t2, --warn past 100k, a tick at the auto-compact point; mono 12 --t3. In the phone sheet\'s Context row it is 48 and says the window too.',
      grid(['In the composer bar', 'Its title'], [
        ['Under 100k', ctxHtml({ tokens: 84200, window: 1000000, compactAt: 400000 }), '<span class="ds-t-meta">Context: 84.2k of 1M, auto-compact at 400k</span>'],
        ['Past 100k', ctxHtml(CTX), '<span class="ds-t-meta">Context: 136.0k of 1M, auto-compact at 400k</span>'],
        ['Near the window', ctxHtml({ tokens: 181500, window: 200000, compactAt: 167000 }), '<span class="ds-t-meta">Context: 181.5k of 200k, auto-compact at 167k</span>'],
        ['No auto-compact point', ctxHtml({ tokens: 52300, window: 1000000 }), '<span class="ds-t-meta">Context: 52.3k of 1M</span>'],
        ['No window known', ctxHtml({ tokens: 52300 }), '<span class="ds-t-meta">Context: 52.3k</span>'],
        ['In a sheet row', '<span class="dsp-w280 dsp-surf2 dsp-col"><span class="ds-sheet__row" role="note">' + I('layers') + '<span>Context</span><span class="ds-sheet__value">' + ctxHtml({ ...CTX, long: true }) + '</span></span></span>'],
      ], 128), { id: 'c-ctx' }),
    block('Send-key toggle', 'ds-keys-tg', 'Keycaps and "sends": one button that switches Enter and Ctrl Enter (⌘ Enter on a Mac). 28 high, 12 --t3. It leaves a composer under 588 wide; then the "…" menu has it.',
      grid(['Rest', 'Hover', 'Focus', 'Pressed', 'Disabled'], [
        ['Enter', ...['', S.hover, S.focus, S.active].map((st) => keysTg({ state: st })), keysTg({ disabled: true })],
        ['Ctrl Enter', ...['', S.hover, S.focus, S.active].map((st) => keysTg({ keys: ['Ctrl', 'Enter'], pressed: false, state: st })), keysTg({ keys: ['Ctrl', 'Enter'], pressed: false, disabled: true })],
        ['On a Mac', keysTg({ keys: ['⌘', 'Enter'], pressed: false })],
      ], 80) + live('Live', keysTg() + keysTg({ keys: ['Ctrl', 'Enter'], pressed: false })), { id: 'c-keys' }),
    block('Wait line', 'ds-wait, __ring, __words', 'What the chat waits on, just above the composer, in the server\'s words. The amber dot in a ring, 14/500 --warn, one line; a press goes to the thing itself.',
      grid(['Rest', 'Hover', 'Focus'], [
        ['Permission', ...['', S.hover, S.focus].map((st) => '<span class="dsp-w320">' + wait('Waiting for you: allow <code>npm test</code>', { state: st }) + '</span>')],
        ['Question', '<span class="dsp-w320">' + wait('Waiting for your answer: Which should I do first?') + '</span>'],
        ['And more', '<span class="dsp-w320">' + wait('Waiting for you to approve the plan and 2 more') + '</span>'],
        ['Too long', '<span class="dsp-w320">' + wait('Waiting for a background task: <code>npm run build -- --watch --mode production</code>') + '</span>'],
        ['Limit', '<span class="dsp-w320">' + wait('Waiting for the usage limit: resumes at <code>14:00</code>') + '</span>'],
      ], 80), { id: 'c-wait' }),
    block('Alert line', 'ds-alert, __ic, __t, __act, __x', 'One row above the field: an upload that failed (with Retry), a message that did not go. Two lines at most. Dismiss, or a sideways drag of a finger over 80 px, puts it away.',
      '<div class="dsp-col dsp-w400" inert>'
      + alertLine({ text: 'Could not upload Screenshot.jpg: the server had a problem (520). Try again' })
      + alertLine({ text: 'The message did not go: the server cannot be reached', retry: false })
      + alertLine({ text: 'Could not upload Screenshot from the phone, 16 December 2026 at 09.41.22.jpg: the server cannot be reached. Check the connection and try again' })
      + '</div>' + live('Live: Dismiss, or drag it sideways with a finger', '<span class="dsp-w400">' + alertLine({ text: 'Could not upload notes.txt: you are signed out. Sign in again', retry: false, demo: true }) + '</span>'), { id: 'c-alert' }),
    block('Pull hint', 'ds-pull, __ring, __arcs, __trk, __arc, __t', 'Under the last message while a finger pulls up past it, on touch only: the ring fills with the pull (--ds-pull, 0 to 1) and opens the side question at 72 px. Drawn from the finger, never on a clock. CrundiDS.pullHint() gives the markup.',
      grid(['Start', 'A third', 'Two thirds', 'Full'], [['Pull', pull(0), pull(0.33), pull(0.67), pull(1)]], 48), { id: 'c-pull' }),
    block('Recorder', 'ds-rec, __dot, __t, __wave, __bar, __words', 'The field while voice listens: a still red dot, the time, five bars moved by the level (only when it changes), what was heard so far with its end in view, Cancel and Done. Done leaves the words in the field.',
      '<div class="dsp-col dsp-w400" inert>' + rec() + rec({ t: '0:31', levels: [0.25, 0.25, 0.25, 0.25, 0.25], words: '' }) + rec({ t: '1:04', words: 'and when it opens again it should pick the same chat as before, not the first one in the list' }) + '</div>'
      + '<p class="dsp-note">Speaking; silent (the bars rest at 4); a long take, its end in view.</p>', { id: 'c-rec' }),
    block('Chat icon', 'ds-chic, --13, --15, --20; --indigo, --sky, --violet, --teal, --rose, --slate', 'Drawn by CrundiDS.chatIcon: a chat\'s own icon before its title, in the text\'s colour. 13 in a strip chip and the jump list, 15 in a panel header, 20 in the picker.',
      grid(['13', '15', '20'], ['rocket', 'bug', 'flask', 'database', 'lightbulb', 'gamepad'].map((n) => [n, DS3.chatIcon({ name: n }, 13), DS3.chatIcon({ name: n }, 15), DS3.chatIcon({ name: n }, 20)]), 72)
      + '<h3 class="dsp-sub">With its title</h3><div class="dsp-col" inert>' + panel(520, chatHead('rocket', 'Ship the 4.2 release')) + '<div class="dsp-w390 dsp-box">' + strip(chip('Ship the 4.2 release', { dotKind: 'ok', on: true }).replace('<span class="ds-chip__t">', DS3.chatIcon({ name: 'rocket' }, 13) + '<span class="ds-chip__t">') + chip('Fix the parser', { dotKind: 'warn' }).replace('<span class="ds-chip__t">', DS3.chatIcon({ name: 'bug' }, 13) + '<span class="ds-chip__t">')) + '</div></div>'
      + '<h3 class="dsp-sub">Tints, only if colours are chosen (O8)</h3><div class="dsp-dots">' + ['indigo', 'sky', 'violet', 'teal', 'rose', 'slate'].map((c) => '<span class="dsp-dotl">' + DS3.chatIcon({ name: 'star', color: c }, 20) + c + '</span>').join('') + '</div>', { wide: true, id: 'c-chic' }),
  ].join('\n      ');

  // ─── Phase 4: sessions (docs/build/redesign-4.md, 1.1 and 1.2) ───
  // The gauge, the parked card and the peek strip are CrundiDS' own drawing (here on the server, at 18 Dec 12:00).
  const PK_NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
  const gaugeHtml = (o) => { const el = new StyleNode('div'); DS3.gauge(el, o); return el.html(); };
  const pkCard = (row, extra = {}) => { const el = new StyleNode('div'); DS3.parkedCard(el, { ...DS3.parkedModel(row, PK_NOW), ...extra }, {}); return el.html(); };
  const pkStrip = (row) => { const el = new StyleNode('div'); DS3.peekStrip(el, DS3.parkedModel(row, PK_NOW), {}); return el.html(); };
  const PK_LINES = ['Moved the parser\'s tests next to the module and ran them: 214 passed.', 'The reconnect loop now backs off from 1 s to 30 s and resets after a clean minute.', 'Next: the drawer\'s passwords, then the release notes.'];
  const pkLog = (peek = false) => '<div class="ds-pk-log">' + PK_LINES.concat(PK_LINES).map((t) => '<p class="dsp-pkmsg">' + esc(t) + '</p>').join('') + (peek ? '' : '') + '</div>';
  const pkPane = (h, card, { peek = false, w = 0 } = {}) => '<div class="dsp-pkpane" style="height: ' + h + 'px' + (w ? '; width: ' + w + 'px; max-width: 100%' : '') + '"><div class="' + cls('ds-pk-host', peek && 'is-peek') + '">' + pkLog(peek) + card + '</div></div>';
  const PKH = 18 * 3600000;
  const G_OPUS = { model: 'claude-opus-5-5', modelName: 'Opus 5.5', window: 1000000, compactAt: 367000, lastUsedAt: PK_NOW - PKH };
  const PK_ROWS = {
    short: { paneKind: 'ui', hasSession: true, reason: 'idle', parkedAt: PK_NOW - 3 * 3600000, gauge: { ...G_OPUS, tokens: 42300 }, long: { tokens: false, age: false }, heavy: false, tokens: 42300 },
    long: { paneKind: 'ui', hasSession: true, reason: 'idle', parkedAt: PK_NOW - 30 * 3600000, gauge: { ...G_OPUS, tokens: 123900 }, long: { tokens: true, age: true }, heavy: true, tokens: 123900 },
    unknown: { paneKind: 'ui', hasSession: true, reason: 'restart', parkedAt: PK_NOW - 3 * 86400000, gauge: { tokens: 123900, model: '', modelName: '', window: 0, compactAt: 0 }, long: { tokens: true, age: true }, heavy: true, tokens: 123900 },
    terminal: { paneKind: 'terminal', hasSession: true, reason: 'manual', parkedAt: PK_NOW - 5 * 60000, gauge: { model: 'claude-haiku-4-5-20251001', modelName: 'Haiku 4.5', window: 200000, compactAt: 167000, tokens: 181500 }, long: { tokens: true, age: false }, heavy: true, tokens: 181500 },
    shell: { paneKind: 'terminal', shellOnly: true, hasSession: false, reason: 'idle', parkedAt: PK_NOW - 9 * 86400000 },
    fresh: { paneKind: 'ui', hasSession: false, reason: 'manual', parkedAt: PK_NOW - 20000 },
  };
  const sessionBlocks = [
    block('Token gauge', 'ds-gauge, --free, --row, __head, __n, __u, __of, __cells, __cell, __tick, __tick--ac', 'Drawn by CrundiDS.gauge (here on the server). 40 cells across the chat\'s own model window, 10 high, 2 apart: filled --t3, past 100k --warn. A --t2 tick at 100k and a --t1 tick at the auto-compact point (O1), told apart by the title. No window known: one cell per 10k, wrapping, no limit.',
      '<div class="dsp-col dsp-w400">'
      + [['Empty', { tokens: 0, window: 1000000, compactAt: 367000, modelName: 'Opus 5.5' }],
        ['Short', { tokens: 42300, window: 1000000, compactAt: 367000, modelName: 'Opus 5.5' }],
        ['Exactly 100k', { tokens: 100000, window: 1000000, compactAt: 367000, modelName: 'Opus 5.5' }],
        ['Long', { tokens: 123900, window: 1000000, compactAt: 367000, modelName: 'Opus 5.5' }],
        ['Small window', { tokens: 181500, window: 200000, compactAt: 167000, modelName: 'Haiku 4.5' }],
        ['Over the window', { tokens: 1240000, window: 1000000, compactAt: 967000, modelName: 'Opus 5.5' }],
        ['No point known', { tokens: 52300, window: 1000000, modelName: 'Sonnet 5.5' }],
        ['Unknown model, 9k', { tokens: 9000 }],
        ['Unknown model, 123.9k', { tokens: 123900 }],
        ['Unknown model, 1.2M', { tokens: 1200000 }],
      ].map(([l, o]) => '<p class="dsp-cap">' + esc(l) + '</p>' + gaugeHtml(o)).join('')
      + '<p class="dsp-cap">Row form (the chooser\'s long step lays the figure out itself)</p>' + gaugeHtml({ tokens: 123900, window: 1000000, compactAt: 367000, modelName: 'Opus 5.5', mode: 'row' })
      + '</div>', { id: 'c-gauge' }),
    block('Parked card', 'ds-pk, __head, __why, __when, __peek, __what, __gauge, __note, __lead, __rest, __acts, __bt, __alert; ds-pk-host, ds-pk-log', 'Drawn by CrundiDS.parkedCard from CrundiDS.parkedModel(row). In the composer\'s place and column at the foot of a parked pane; the transcript above at 45%, its last 48 fading to the panel, no blur. Resume, then Compact and resume, then New session; Compact and resume is primary when the chat is long (over 100k). Never indigo.',
      '<div class="dsp-col" inert>'
      + '<p class="dsp-cap">A short chat: Resume primary</p>' + pkPane(420, pkCard(PK_ROWS.short))
      + '<p class="dsp-cap">A long chat: Compact and resume primary, the note</p>' + pkPane(460, pkCard(PK_ROWS.long))
      + '<p class="dsp-cap">Unknown model: one cell per 10k, no "of"</p>' + pkPane(460, pkCard(PK_ROWS.unknown))
      + '<p class="dsp-cap">A Claude terminal (it cannot compact on resume), Haiku 4.5\'s 200k window</p>' + pkPane(420, pkCard(PK_ROWS.terminal))
      + '<p class="dsp-cap">A shell, and a chat with no conversation yet: Resume alone</p>' + pkPane(340, pkCard(PK_ROWS.shell)) + pkPane(340, pkCard(PK_ROWS.fresh))
      + '<p class="dsp-cap">Busy: the pressed button\'s spinner and echo, the others dead</p>' + pkPane(460, pkCard(PK_ROWS.long, { busy: 'compact' }))
      + '<p class="dsp-cap">Failed: the buttons back, the server\'s words in the alert line</p>' + pkPane(520, pkCard(PK_ROWS.long, { error: 'Could not resume: the conversation file is gone' }))
      + '<p class="dsp-cap">A pane under 330 high: what Resume does goes, the note keeps its first words</p>' + pkPane(300, pkCard(PK_ROWS.long))
      + '<p class="dsp-cap">Under 210: the gauge loses its head, the note goes</p>' + pkPane(190, pkCard(PK_ROWS.long))
      + '<p class="dsp-cap">Under 210 and narrow: the card scrolls rather than cut anything</p>' + pkPane(150, pkCard(PK_ROWS.long), { w: 360 })
      + '</div>', { wide: true, id: 'c-parked' }),
    block('Peek strip', 'ds-pk-strip, __t, __hint, __hide', 'While peeking, one 32-high strip above the chat\'s own composer, in its column: the hollow dot, why and when, "Sending resumes it", and Hide back to the parked card. The transcript is whole and scrollable; a send resumes the chat, then goes. Drawn by CrundiDS.peekStrip.',
      '<div class="dsp-col" inert>' + '<div class="dsp-pkpane" style="height: 260px"><div class="ds-pk-host is-peek">' + pkLog(true) + pkStrip(PK_ROWS.long) + '<div class="dsp-pkcomp ds-composer"><span class="ds-t-meta">Message Claude</span></div>' + pkCard(PK_ROWS.long) + '</div></div>'
      + '<div class="dsp-w390 dsp-box">' + pkStrip(PK_ROWS.short) + '</div></div>', { wide: true, id: 'c-pkstrip' }),
  ].join('\n      ');
  // ─── Cru (phase 5): the mark's states, the three forms, the disc and its rings ───
  const markBtn = (n, { unread = false, open = false, float = false } = {}) => '<button type="button" class="' + cls('dsp-crumark', open && 'is-open', float && 'is-float') + '" title="' + esc(unread ? 'Talk to Cru, 3 unheard' : 'Talk to Cru') + '" aria-label="' + esc(unread ? 'Talk to Cru, 3 unheard' : 'Talk to Cru') + '">'
    + '<span class="dsp-crumark__in">' + headSvg('dspcm' + n) + '</span>' + (unread ? '<span class="dsp-crumark__un" aria-hidden="true"></span>' : '') + '</button>';
  const cruHead = ({ phone = false, dock = false } = {}) => '<div class="dsp-cruhead">'
    + '<span class="dsp-cruhead__m">' + headSvg('dspch' + (phone ? 'p' : dock ? 'd' : 'f')) + '</span><span class="dsp-cruhead__n">Cru</span>'
    + '<span class="dsp-cruhead__st"><span class="dsp-cruhead__dot"></span>Listening</span><span class="dsp-cruhead__fill"></span>'
    + (phone ? '' : ib(dock ? 'float' : 'dock', dock ? 'Float' : 'Dock as a side panel')) + ib('more', 'More') + (phone ? '' : ib('x', 'Close (Esc)')) + '</div>';
  const disc = (n) => cruRingsSvg({ five: [42, 0.5], week: [70, 0.55] }, headSvg('dspcd' + n));
  const cruBody = (n, { dock = false } = {}) => '<div class="dsp-crubody' + (dock ? ' dsp-crubody--dock' : '') + '">' + disc(n) + '</div>'
    + '<div class="dsp-crubar">' + ib('paperclip', 'Attach') + ib('keyboard', 'Type to Cru') + '<span class="dsp-crubar__mic">' + I('mic') + '</span>' + ib('message-square', 'Chat view') + ib('mic-off', 'Stop listening') + '</div>';
  const cruDesk = (inner, { drawer = false, dock = false } = {}) => '<div class="dsp-scroll"><div class="dsp-cdesk" inert><div class="dsp-cdesk__in">'
    + '<div class="dsp-cdesk__top"><span class="' + cls('dsp-crumark', 'is-open', !dock && 'is-float') + '"><span class="dsp-crumark__in">' + headSvg('dspct' + (dock ? 'd' : 'f') + (drawer ? 'b' : '')) + '</span></span><span class="dsp-cdesk__crumb">crundi / Crundi</span></div>'
    + '<div class="dsp-cdesk__row"><div class="dsp-cdesk__rail"></div><div class="dsp-cdesk__wb"><span>Workbench</span></div>'
    + (drawer ? '<div class="dsp-cdesk__split"></div><div class="dsp-cdesk__brd"><span>Browser drawer, 480</span></div>' : '')
    + (dock ? '<div class="dsp-cdesk__split"></div><div class="dsp-cdesk__dock">' + inner + '</div>' : '') + '</div>'
    + (dock ? '' : '<div class="dsp-cdesk__float">' + inner + '</div>') + '</div></div></div>';
  const cruBlocks = [
    block('The mark', 'shl-mark, __in, __un; is-open, is-float', 'Cru\'s button, top left: the head 26 in a 36 square. A click opens Cru in its form and closes it again; hovering opens it floating only. Unheard reports: the 6 sky dot ringed in --bg0, the count in the title. Open: --bg3; floating adds a 1 px --cru-listen ring.',
      '<div class="dsp-dots"><span class="dsp-dotl">' + markBtn(1) + 'At rest</span><span class="dsp-dotl">' + markBtn(2, { unread: true }) + 'Talk to Cru, 3 unheard</span>'
      + '<span class="dsp-dotl">' + markBtn(3, { open: true }) + 'Open, docked</span><span class="dsp-dotl">' + markBtn(4, { open: true, float: true }) + 'Open, floating</span></div>', { id: 'c-crumark' }),
    block('The disc and its rings', 'CrundiDS.cruRings', 'The disc 104 on --bg0 with a 1 px --line edge, the mark 48 in its middle. Week outside in 7 segments, five hours inside in 5, from 12 o\'clock: used up to the pace point --t2, a --t1 tick at it, only the stretch ahead of pace in the over-pace colour. The title is the two pace sentences.',
      (crundiDS().cruRings ? '' : '<p class="dsp-note">The rings are drawn by CrundiDS.cruRings; this crundi-ds.js does not have it yet: the discs show without them.</p>')
      + '<div class="dsp-dots">'
      + '<span class="dsp-dotl">' + cruRingsSvg({ five: [12, 0.5], week: [30, 0.55] }, headSvg('dspcr1')) + 'Under pace</span>'
      + '<span class="dsp-dotl">' + cruRingsSvg({ five: [42, 0.5], week: [70, 0.55] }, headSvg('dspcr2')) + 'Ahead of pace</span>'
      + '<span class="dsp-dotl">' + cruRingsSvg({ five: [5, null], week: [40, null] }, headSvg('dspcr3')) + 'Reset not known: tracks and use, no tick</span>'
      + '<span class="dsp-dotl">' + cruRingsSvg({ five: [null, null], week: [null, null] }, headSvg('dspcr4')) + 'No sample: tracks only</span></div>', { id: 'c-crurings' }),
    block('Floating', 'shl-cru-float, shl-cru__host', 'From 641 wide: 400 x 600 (at most the window less 60) at 10, 52, under the mark. --bg0, --line-2, radius 16, --shadow-cru (the one large shadow). Opens with the 180 ms fade and a 4 px drop. Grows to 580 x 760 while Cru\'s screen shows. Drawn at half size.',
      cruDesk('<div class="dsp-cruf">' + cruHead() + cruBody('f') + '</div>'), { wide: true, id: 'c-crufloat' }),
    block('Docked', 'shl-cru-dock, shl-colsplit', 'Cru\'s dock button, kept on this device: a 380 column at the window\'s edge under the top bar (320 to 560 by its 6 splitter, double-click 380), --bg1 with a hairline left border. Header, the field 300 high, then the conversation. Esc gives the focus back to the workbench; the column stays. Drawn at half size.',
      cruDesk(cruHead({ dock: true }) + cruBody('d', { dock: true }), { dock: true }), { wide: true, id: 'c-crudock' }),
    block('Docked beside the browser drawer', 'shl-cru-dock, brd, shl-colsplit', 'Side by side, never stacked: workbench, splitter, the drawer (480), splitter, Cru at the edge, each full height. The workbench keeps 420 and drops what it cannot fit into the open-panels strip. Under 1280 with the drawer open, or without 420 for the workbench, Cru floats; the dock choice is kept and its button says why ("Too narrow to dock beside the browser", "Too narrow to dock"). Drawn at half size.',
      cruDesk(cruHead({ dock: true }) + cruBody('b', { dock: true }), { dock: true, drawer: true }), { wide: true, id: 'c-crudrawer' }),
    block('Phone', 'shl-cru-phone, shl-cru-back', 'Under 641: the whole screen on --bg0 inside the safe areas. Back top left in place of close: the arrow alone, 20 --t1, no background, a 40 round touch area 10 from the top and the left; the header starts 56 in and has no close and no dock. Back leaves Cru as close does, and so does the phone\'s own Back.',
      '<div class="dsp-frame dsp-frame--tall dsp-cruphone" inert><button type="button" class="dsp-cruback" title="Back" aria-label="Back">' + I('arrow-left') + '</button>' + cruHead({ phone: true }) + cruBody('p') + '</div>', { id: 'c-cruphone' }),
  ].join('\n      ');
  // ─── Phase 6: widgets (docs/build/redesign-6.md 3.15): the five frames, the kit and the chip, drawn with widgets.css ───
  // A complex widget's body is a sandboxed frame with the kit in it (kit.css on the page's tokens, as widget-doc.js
  // builds it); here it is a static frame with no script (so the browser check can read it, same origin), so the kit
  // is seen as a widget sees it.
  const kitCss = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'widget-runtime', 'kit.css'), 'utf8').replace(/\r\n/g, '\n');
  const kitFrame = (frame, body, extra = '') => '<iframe class="' + cls('wf-frame', extra) + '" sandbox="allow-same-origin" title="Widget" tabindex="-1" srcdoc="'
    + esc('<!doctype html><html lang="en" data-frame="' + frame + '"><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><style>' + rootCss + '\n' + kitCss + '</style></head><body>' + body + '</body></html>') + '"></iframe>';
  const WF_BUILD = '<div class="c-card c-stack tight"><div class="c-row between"><span class="c-title">Release build</span><span class="c-badge ok">passing</span></div>'
    + '<div class="c-progress ok"><span style="width: 75%"></span></div><div class="c-row between c-small c-muted"><span>3 of 4 steps</span><span class="c-mono">2m 14s</span></div></div>';
  const WF_KIT = '<div class="c-card c-stack"><div class="c-h">Release</div><div class="c-row between"><span class="c-title">Build queue</span><span class="c-row"><button class="c-btn">Pause</button><button class="c-btn primary">Run next</button></span></div>'
    + '<div class="c-row wrap"><span class="c-badge ok">passing</span><span class="c-badge warn">slow</span><span class="c-badge err">failed</span><span class="c-badge info">queued</span>'
    + '<span class="c-row"><span class="c-dot ok"></span><span class="c-dot warn"></span><span class="c-dot err"></span><span class="c-dot"></span></span><span class="c-chip-meter warn"><span style="width: 62%"></span></span></div>'
    + '<div class="c-progress"><span style="width: 42%"></span></div>'
    + '<table class="c-table"><thead><tr><th>Step</th><th>State</th><th class="c-num">Time</th></tr></thead><tbody>'
    + '<tr><td>Install</td><td><span class="c-badge ok">done</span></td><td class="c-num">18 s</td></tr>'
    + '<tr><td>Test</td><td><span class="c-badge ok">done</span></td><td class="c-num">1m 02s</td></tr>'
    + '<tr><td>Package</td><td><span class="c-badge info">running</span></td><td class="c-num">54 s</td></tr></tbody></table></div>';
  const wfIb = (n, label, more = {}) => ibx(n, label, 'ds-ib--row', more);
  const wfHead = (title, { meta = '', badge = false, tools = [], button = false } = {}) =>
    '<div class="wf-head"><span class="wf-head__ic">' + I('grid') + '</span>'
    + (button ? '<button type="button" class="wf-head__t" title="' + esc(title) + '">' + esc(title) + '</button>' : '<span class="wf-head__t">' + esc(title) + '</span>')
    + (badge ? '<button type="button" class="wf-badge wf-badge--warn" title="Waiting for your approval: show what it asks for">approve</button>' : '')
    + (meta ? '<span class="wf-head__meta">' + esc(meta) + '</span>' : '')
    + '<span class="wf-head__tools">' + tools.join('') + '</span></div>';
  const wfChip = ({ title, label = title, value = '', tone = '', approve = false, face = '', open = false } = {}) => {
    const words = title + (approve ? ', waiting for your approval' : '');
    return '<button type="button" class="' + cls('wf-chip', face && !approve && 'wf-chip--face') + '" aria-haspopup="dialog"' + attr({ 'aria-expanded': open ? 'true' : 'false', title: words, 'aria-label': words }) + '>'
      + (tone ? '<span class="wf-chip__dot wf-chip__dot--' + tone + '"></span>' : '') + '<span class="wf-chip__l">' + esc(label) + '</span>'
      + (value ? '<span class="wf-chip__v">' + esc(value) + '</span>' : '') + (approve ? '<span class="wf-badge wf-badge--warn">approve</span>' : '')
      + (face && !approve ? '<span class="wf-chip__face">' + face + '</span>' : '') + '</button>';
  };
  const SPARK = '<svg class="dsp-wfspark" viewBox="0 0 72 24" aria-hidden="true"><polyline points="1,18 9,15 17,16 25,10 33,12 41,7 49,9 57,5 65,8 71,4"/></svg><span class="dsp-wfface">CPU <b>38%</b></span>';
  const wfMenu = (title, rows) => menu(rows, { label: title, title });
  // Move to… opens its places in a submenu beside the menu, top to top with its row (the chevron says so).
  const subGo = '<span class="ds-mi__value">' + I('chevron-right') + '</span>';
  const dockMenuRows = mi({ title: 'Move to…', lead: 'move', tick: false, right: subGo, state: 'is-hover' }) + mi({ title: 'Collapse', lead: 'chevron-up', tick: false })
    + mi({ title: 'Open in the Widgets tab', lead: 'grid', tick: false }) + mi({ title: 'Keep', desc: 'Keep after the task', lead: 'star', sw: false });
  // The slots a widget can be moved to, in crundi-widgets.js's order and words (SLOT_LABEL): inline is where Claude
  // shows it in a message, so it is not offered.
  const moveRows = mi({ title: 'Docked to chat', on: true, role: 'menuitemradio' }) + mi({ title: 'Workbench pane', role: 'menuitemradio' })
    + mi({ title: 'Widgets tab only', role: 'menuitemradio' }) + mi({ title: 'Top bar chip', role: 'menuitemradio' });
  const dockCard = (title, meta, body, { collapsed = false, side = false } = {}) =>
    '<section class="' + cls('wf-card wf-card--dock', side && 'wf-card--side', collapsed && 'wf-collapsed') + '">'
    + wfHead(title, { meta, button: true, tools: [wfIb('more', 'More', { 'aria-haspopup': 'menu' }), wfIb('x', 'Close widget')] })
    + '<div class="wf-body"><div class="wf-view">' + body + '</div></div></section>';
  const wfAlert = (warn, text, acts, list = '') =>
    '<div class="' + cls('wf-alert', warn && 'wf-alert--warn') + '" role="' + (warn ? 'note' : 'alert') + '"><span class="wf-alert__ic">' + I(warn ? 'shield' : 'alert-triangle') + '</span>'
    + '<div class="wf-alert__main"><div class="wf-alert__t">' + esc(text) + '</div>' + list + '<div class="wf-alert__acts">' + acts + '</div></div></div>';
  const GRANT = wfAlert(true, 'This widget is asking for more than it gets by default. It keeps doing these after the chat that built it is gone.', btn('Approve', { v: 'primary', sm: true, ic: 'shield' }) + btn('Not now', { v: 'ghost', sm: true }),
    '<ul class="wf-alert__list"><li class="wf-alert__item"><span class="wf-alert__w">Run a command every 30 s</span><code class="wf-alert__code">git -C ~/projects/crundi status --short</code></li>'
    + '<li class="wf-alert__item"><span class="wf-alert__w">Read a file outside its folder</span><code class="wf-alert__code">~/projects/crundi/build/report.json</code></li></ul>');
  const wfRow = (tone, name, right, on = false) => '<button type="button" class="ds-row ds-row--click" role="option" aria-selected="' + (on ? 'true' : 'false') + '"><span class="ds-dot ds-dot--' + tone + '"></span><span class="ds-row__name">' + esc(name) + '</span>' + right + '</button>';
  const wfWhere = (w) => '<span class="ds-row__value">' + esc(w) + '</span>';
  const wfStripChip = (tone, t, on = false, approve = false) => '<button type="button" class="ds-chip" role="tab" aria-selected="' + (on ? 'true' : 'false') + '"><span class="ds-dot ds-chip__dot ds-dot--' + tone + '"></span><span class="ds-chip__t">' + esc(t) + '</span>' + (approve ? '<span class="wf-badge wf-badge--warn">approve</span>' : '') + '</button>';
  const wfTab = '<div class="dsp-wftab dsp-box"><div class="wf-tab"><div class="wf-tab__list" role="listbox" aria-label="Widgets">'
    + '<div class="wf-tab__group">In the top bar</div>' + wfRow('warn', 'Deploy queue', '<span class="wf-badge wf-badge--warn wf-tab__right">approve</span>') + wfRow('ok', 'Server load', '')
    + '<div class="wf-tab__group">Widgets</div>' + wfRow('ok', 'Release build', wfWhere('docked'), true) + wfRow('bad', 'Embedder progress', '<span class="wf-badge wf-badge--bad wf-tab__right">error</span>')
    + wfRow('ok', 'Pomodoro', '<span class="wf-badge wf-tab__right" title="Shown in every project">global</span>') + wfRow('idle', 'Collection status', wfWhere('closed')) + '</div>'
    + '<div class="wf-tab__main"><div class="ds-strip wf-tab__strip" role="tablist">' + wfStripChip('warn', 'Deploy queue', false, true) + wfStripChip('ok', 'Server load') + wfStripChip('ok', 'Release build', true) + wfStripChip('bad', 'Embedder progress') + '</div>'
    + '<div class="wf-tab__bar"><span class="wf-tab__t">Release build</span><span class="wf-tab__acts">' + [['Move to', 'move'], ['Keep', 'star'], ['Make global', 'globe'], ['Refresh', 'refresh'], ['Checks', 'eye'], ['History', 'history'], ['Close', 'x']].map(([l, i]) => btn(l, { v: 'ghost', sm: true, ic: i })).join('') + btn('Delete', { v: 'ghost', sm: true, ic: 'trash', state: 'ds-btn--danger' }) + '</span>'
    + ibx('more', 'More', 'ds-ib--row wf-tab__more', { 'aria-haspopup': 'menu' }) + '</div>'
    + '<div class="wf-tab__stage"><div class="wf-view wf-view--fill">' + kitFrame('tab', WF_KIT) + '</div></div></div></div></div>';
  const wfPopRow = (title, value, { label = '', approve = false } = {}) => '<button type="button" class="ds-row ds-row--click">' + I('grid') + '<span class="ds-row__name">' + esc(title) + '</span>'
    + '<span class="wf-chip-row__v">' + (label ? '<span class="wf-chip-row__l">' + esc(label) + ' </span>' : '') + esc(value) + '</span>' + (approve ? '<span class="wf-badge wf-badge--warn">approve</span>' : '') + '</button>';
  const wfSheetRow = (title, value, { label = '', approve = false } = {}) => '<button type="button" class="ds-sheet__row">' + I('grid') + '<span>' + esc(title) + '</span>'
    + '<span class="wf-chip-row__v">' + (label ? '<span class="wf-chip-row__l">' + esc(label) + ' </span>' : '') + esc(value) + '</span>' + (approve ? '<span class="wf-badge wf-badge--warn">approve</span>' : '') + '</button>';
  const widgetBlocks = [
    block('The chip', 'wf-chips, wf-chip, __dot, __l, __v, __face, --face; wf-badge--warn', 'In the top bar: 28 high, padding 0 10, radius 8, a 1 px --line, up to 260 wide. A dot when the widget names a tone, the label --t3, the value mono --t1; or the widget\'s own face, 24 high and 16 to 238 wide. A chip waiting for approval is always labelled and says approve. When the row does not fit, the chips fold first into "Widgets n" (the shell\'s shl-chipfold, the same box, no dot but --warn while a folded one waits for approval; its menu has no title), and a folded chip\'s frame is removed, not hidden. A press opens its popover; on the phone the chips are rows of the More sheet.',
      '<div class="dsp-dots"><span class="dsp-dotl"><span class="wf-chips">' + wfChip({ title: 'Release build', label: 'Build', value: '75%', tone: 'ok' }) + '</span>Labelled, with its tone</span>'
      + '<span class="dsp-dotl"><span class="wf-chips">' + wfChip({ title: 'Server load', face: SPARK }) + '</span>The widget\'s face</span>'
      + '<span class="dsp-dotl"><span class="wf-chips">' + wfChip({ title: 'Deploy queue', label: 'Deploys', value: '2', approve: true }) + '</span>Waiting for approval</span>'
      + '<span class="dsp-dotl"><span class="wf-chips"><button type="button" class="wf-chip" aria-haspopup="menu" aria-expanded="false" title="Widgets"><span class="wf-chip__l">Widgets</span><span class="wf-chip__v">3</span></button></span>Folded: Widgets 3</span>'
      + '<span class="dsp-dotl"><span class="wf-chips"><button type="button" class="wf-chip" aria-haspopup="menu" aria-expanded="false" title="Widgets, one waiting for your approval"><span class="wf-chip__dot wf-chip__dot--warn"></span><span class="wf-chip__l">Widgets</span><span class="wf-chip__v">3</span></button></span>Folded, one waiting</span>'
      + '<span class="dsp-dotl"><span class="wf-chips">' + wfChip({ title: 'Release build', label: 'Build', value: '75%', tone: 'ok', open: true }) + '</span>Its popover open</span></div>', { id: 'w-chip' }),
    block('The chip\'s popover', 'wf-card--pop, wf-pop--list, wf-pop__list, wf-head, wf-body', 'Under its chip: 440 wide (the window less 24 at most), up to 560 high, --bg2 with --line-2 and the one floating shadow. Header: grid icon, title, meta, then ‹ (the list), "…" (Move to, Open in the Widgets tab, Keep) and Close. The list: the top-bar widgets, each with its value (approve when it waits), then All widgets, which opens the Widgets tab; a press on one shows it here. Focus moves into it and back to the chip; Esc closes a menu opened in it first, then the popover. On the phone it is a sheet with the same steps.',
      '<div class="dsp-pairrow"><div class="dsp-wfpop"><div class="wf-card">' + wfHead('Release build', { meta: '3 of 4', tools: [wfIb('chevron-left', 'All top bar widgets'), wfIb('more', 'More', { 'aria-haspopup': 'menu' }), wfIb('x', 'Close')] })
      + '<div class="wf-body"><div class="wf-view">' + kitFrame('chip', WF_BUILD, 'dsp-wfh120') + '</div></div></div></div>'
      + '<div class="dsp-wfpop"><div class="wf-card wf-pop--list">' + wfHead('Widgets', { tools: [wfIb('x', 'Close')] })
      + '<div class="wf-body wf-pop__list">' + wfPopRow('Release build', '75%', { label: 'Build' }) + wfPopRow('Server load', '38%') + wfPopRow('Deploy queue', '2', { label: 'Deploys', approve: true })
      + '<button type="button" class="ds-row ds-row--click">' + I('grid') + '<span class="ds-row__name">All widgets</span><span class="ds-row__value">' + I('chevron-right') + '</span></button></div></div></div></div>', { wide: true, id: 'w-pop' }),
    block('Docked', 'wf-docked, wf-dock, wf-card--dock, wf-collapsed', 'Above the messages: a column of cards inset 8, at most 44% of the chat, then it scrolls; in a chat 900 or wider, a 400 column beside the messages (42% at most). The card is --bg2, radius 12, a 36 header: grid icon, the title (a press collapses it to the header), approve (a press brings its approval line into view), the meta the widget names, "…" and Close. A card waiting for approval goes first in the column; approved, it goes back to its place and the column follows it. Beside the messages a lone card fills the column; with others each is as tall as its content. The "…": Move to (its places in a submenu beside it, top to top with the row; on the phone the sheet drills in, with a back row), Collapse or Expand, Open in the Widgets tab, Keep.',
      '<div class="dsp-pairrow"><div class="dsp-wfchat dsp-box"><div class="wf-docked dsp-wffill"><div class="wf-dock">'
      + dockCard('Release build', '3 of 4', kitFrame('dock', WF_BUILD, 'wf-frame--auto dsp-wfh96')) + dockCard('Deploy queue', '2 waiting', '', { collapsed: true })
      + '</div><div class="chat-mount dsp-wfmsgs"><p class="dsp-pkmsg">The release build is on its third step; the dock above keeps its progress in sight while we talk.</p></div></div></div>'
      + '<div class="dsp-static dsp-wfsub" inert>' + wfMenu('Release build', dockMenuRows) + wfMenu('Move to', moveRows) + '</div>'
      + '<div class="dsp-frame" inert><div class="ds-scrim is-open"></div><div class="ds-sheet is-open" role="dialog" aria-label="Move to"><div class="ds-sheet__grab"></div><div class="ds-sheet__title">Move to</div>'
      + '<button type="button" class="ds-sheet__row">' + I('chevron-left') + '<span class="ds-sheet__body">Release build</span></button><div class="ds-sheet__sep" role="separator"></div>'
      + ['Docked to chat', 'Workbench pane', 'Widgets tab only', 'Top bar chip'].map((t, i) => '<button type="button" class="ds-sheet__row" role="menuitemradio" aria-checked="' + (i ? 'false' : 'true') + '"><span class="ds-sheet__body">' + esc(t) + '</span>' + I('check', 'ds-sheet__tick') + '</button>').join('')
      + '</div></div></div>', { wide: true, id: 'w-dock' }),
    block('Inline', 'wf-card--inline', 'In the transcript, under the message that made it: up to 460 wide (the column on a phone), as tall as its content up to 460. Header: grid icon, title, meta, "…" (Move to, Open in the Widgets tab), then Open as a pane, which moves it to a pane beside the chat.',
      '<div class="dsp-w460"><section class="wf-card wf-card--inline">' + wfHead('Release build', { meta: '3 of 4', tools: [wfIb('more', 'More', { 'aria-haspopup': 'menu' }), wfIb('maximize', 'Open as a pane')] })
      + '<div class="wf-body"><div class="wf-view">' + kitFrame('inline', WF_BUILD, 'wf-frame--auto dsp-wfh96') + '</div></div></section></div>', { id: 'w-inline' }),
    block('A pane', 'ds-ph, wf-cell', 'A widget in the workbench is a panel like any other: the shared header with the grid icon, its title, the "Widget" kind and approve when it waits, Refresh, then "…" (Move to, Open in the Widgets tab, Keep, the splits and moves), Pin, Full screen and Close widget. The body is --bg1 and the widget fills it.',
      '<div class="dsp-pnw dsp-w520"><div class="ds-pn">' + ph({ ic: 'grid', title: 'Build queue', kind: 'Widget', tools: [ibx('refresh', 'Refresh', 'ds-ph__tool')] })
      + '<div class="wf-cell dsp-wfcell"><div class="wf-view wf-view--fill">' + kitFrame('cell', WF_KIT) + '</div></div></div></div>', { id: 'w-cell' }),
    block('The Widgets tab', 'wf-tab, __list, __group, __main, __bar, __t, __acts, __more, __strip, __stage, __right', 'A 232 list on --bg1: the chips first under "In the top bar", then every other widget, each with its status dot and its place, or approve, error or global. The stage: a 40 bar (the title, then small ghost buttons: Move to, Keep, Make global, Refresh, Checks, History, Close, Delete) over the widget at full size. On the phone the list is a strip of chips and the buttons are in the bar\'s "…" sheet.',
      wfTab + '<p class="dsp-note">A narrow desktop window or a tablet: the buttons that do not fit are in "…" at the bar\'s end, in the bar\'s order, never cut off.</p>'
      + '<div class="dsp-w460 dsp-box"><div class="wf-tab__bar"><span class="wf-tab__t">Release build</span><span class="wf-tab__acts">'
      + ['Move to', 'Keep', 'Make global'].map((l) => btn(l, { v: 'ghost', sm: true })).join('') + '</span>'
      + ibx('more', 'More', 'ds-ib--row wf-tab__more is-fold', { 'aria-haspopup': 'menu' }) + '</div></div>', { wide: true, id: 'w-tab' }),
    block('Approval, and a widget that failed', 'wf-alert, --warn, __ic, __main, __t, __list, __item, __w, __code, __acts', 'One line at the top of the body. --warn with the shield when the widget asks for more than it gets by default (what, with the command or path in mono), Approve and Not now. --bad when it could not be loaded or did not start in 8 s, with Retry (the small default button with the refresh icon). Approved, the line says so until the widget loads again.',
      '<div class="dsp-pairrow"><div class="dsp-w460"><section class="wf-card wf-card--inline">' + wfHead('Repo status', { badge: true, tools: [wfIb('more', 'More', { 'aria-haspopup': 'menu' }), wfIb('maximize', 'Open as a pane')] })
      + '<div class="wf-body"><div class="wf-view"><div class="wf-view__alerts">' + GRANT + '</div></div></div></section></div>'
      + '<div class="dsp-w460"><section class="wf-card wf-card--inline">' + wfHead('Embedder progress', { tools: [wfIb('more', 'More', { 'aria-haspopup': 'menu' }), wfIb('maximize', 'Open as a pane')] })
      + '<div class="wf-body"><div class="wf-view"><div class="wf-view__alerts">' + wfAlert(false, 'This widget could not be loaded: index.html is missing.', btn('Retry', { sm: true, ic: 'refresh' })) + '</div></div></div></section>'
      + '<section class="wf-card wf-card--inline">' + wfHead('Collection status', { tools: [wfIb('more', 'More', { 'aria-haspopup': 'menu' }), wfIb('maximize', 'Open as a pane')] })
      + '<div class="wf-body"><div class="wf-view"><div class="wf-view__alerts">' + wfAlert(false, 'This widget did not start', btn('Retry', { sm: true, ic: 'refresh' })) + '</div></div></div></section></div></div>', { wide: true, id: 'w-alert' }),
    block('Empty, and the pane picker', 'wf-empty, __t, __d, __acts; wf-pick', 'An empty tab, a closed widget and the picker say what is there and what to do. The picker, under its pane\'s "Choose a widget": a row per widget with its place on the right and approve when it waits; one already in the workbench is greyed and says "already open" there, once. The list that could not be read says why, with Retry.',
      '<div class="dsp-pairrow"><div class="dsp-wfempty dsp-box"><div class="wf-empty"><div class="wf-empty__t">No widgets in this project yet</div><div class="wf-empty__d">Ask Claude for one in a chat: “make a widget showing…”, or “show me a live widget of this task”.</div></div></div>'
      + '<div class="dsp-wfempty dsp-box"><div class="wf-empty"><div class="wf-empty__t">Widgets did not load</div><div class="wf-empty__d">The server cannot be reached. Check the connection and try again.</div><div class="wf-empty__acts">' + btn('Retry', { sm: true, ic: 'refresh' }) + '</div></div></div>'
      + '<div class="dsp-wfempty dsp-box"><div class="wf-pick">'
      + '<button type="button" class="ds-row ds-row--click">' + I('grid') + '<span class="ds-row__name">Release build</span><span class="ds-row__value">docked to a chat</span></button>'
      + '<button type="button" class="ds-row ds-row--click">' + I('grid') + '<span class="ds-row__name">Repo status</span><span class="wf-badge wf-badge--warn wf-tab__right">approve</span><span class="ds-row__value">in the Widgets tab</span></button>'
      + '<button type="button" class="ds-row ds-row--click">' + I('grid') + '<span class="ds-row__name">Collection status</span><span class="ds-row__value">closed</span></button>'
      + '<button type="button" class="ds-row ds-row--click" aria-disabled="true">' + I('grid') + '<span class="ds-row__name">Build queue</span><span class="ds-row__value">already open</span></button></div></div></div>', { wide: true, id: 'w-empty' }),
    block('Delete', 'shl-sheet--dialog, wf-ask, __t, __body, __acts', 'The shell\'s shared dialog, as the session chooser: centred and 560 wide on the desktop and tablet, a bottom sheet under 641. The question, its words, then Cancel (default) and Delete (danger: the --bad label and the trash icon, never a red fill). By a pointer or a tap the dialog holds focus itself, no ring.',
      '<div class="dsp-pairrow"><div class="dsp-static" inert><div class="ds-sheet is-open wf-ask dsp-wfask" role="alertdialog" aria-label="Delete “Shop board”?"><div class="ds-sheet__title wf-ask__t">Delete “Shop board”?</div>'
      + '<div class="wf-ask__body ds-t-desc">Its source files go too. This cannot be undone.</div><div class="wf-ask__acts">' + btn('Cancel') + btn('Delete', { ic: 'trash', state: 'ds-btn--danger' }) + '</div></div></div>'
      + '<div class="dsp-frame dsp-w390" inert><div class="ds-scrim is-open"></div><div class="ds-sheet is-open wf-ask" role="alertdialog" aria-label="Delete “Shop board”?"><div class="ds-sheet__grab"></div><div class="ds-sheet__title wf-ask__t">Delete “Shop board”?</div>'
      + '<div class="wf-ask__body ds-t-desc">Its source files go too. This cannot be undone.</div><div class="wf-ask__acts">' + btn('Cancel') + btn('Delete', { ic: 'trash', state: 'ds-btn--danger' }) + '</div></div></div></div>', { wide: true, id: 'w-delete' }),
    block('The phone\'s More sheet', 'ds-sheet__row, wf-chip-row__v', 'On the phone the top bar has no room for chips: each is a row of the More sheet\'s Widgets group, its labelled value on the right in mono (200 at most; a face only in the top bar), approve when it waits. A press opens the widget in a sheet.',
      '<div class="dsp-frame dsp-w390" inert><div class="ds-scrim is-open"></div><div class="ds-sheet is-open" role="dialog" aria-label="More"><div class="ds-sheet__grab"></div><div class="ds-sheet__grp">Widgets</div>'
      + wfSheetRow('Release build', '75%', { label: 'Build' }) + wfSheetRow('Server load', '38%') + wfSheetRow('Deploy queue', '2', { label: 'Deploys', approve: true }) + '</div></div>', { id: 'w-sheet' }),
  ].join('\n      ');
  // ─── Phase 7a: the planning screens' shared pieces (docs/build/redesign-7a.md, 1.2) ───
  // The list row, the section head, the breadcrumb, the stat tile and the tree are CrundiDS's own drawing (run on the
  // server, as the meters are); the rest is markup in the classes ds.css defines. Each in its states.
  const P = crundiDS(icons);
  const pnode = (n, extra = '', attrs = {}) => { for (const c of String(extra).split(/\s+/).filter(Boolean)) n.classList.add(c); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n.html(); };
  const LR = {
    factory: { icon: 'crown', name: 'Crundi redesign (Director)', sub: '6 departments, 18 people', rt: [['Running, ', { mono: 'r7' }], [{ mono: '1:52' }, ' of 8:00']] },
    run: { dot: 'ok', live: true, name: 'Crundi redesign', id: 'r7', sub: '2 waiting on you, Web shell out', subTone: 'warn', rt: [[{ mono: '21 Dec' }], [{ mono: '19:42' }, ' · ', { mono: '$18.40' }]] },
    done: { dot: 'idle', name: 'Android parity', id: 'r6', sub: 'Merged into dev', rt: [[{ mono: '13 Dec' }], [{ mono: '3:12:40' }, ' · ', { mono: '$41.10' }]] },
    failed: { dot: 'bad', name: 'Native client', id: 'r5', sub: 'Stopped: a test failed three rounds', subTone: 'bad', rt: [[{ mono: '9 Dec' }], [{ mono: '58:02' }, ' · ', { mono: '$7.95' }]] },
  };
  const lr = (o, extra = '', attrs = {}) => pnode(P.lrow(o), extra, attrs);
  const sectH = (o, extra = '') => { const h = P.sect(o); if (extra) { const t = h.querySelector('.ds-sect__tg'); if (t) for (const c of extra.split(' ')) t.classList.add(c); } return h.html(); };
  const tools = () => { const n = new StyleNode('span'); n.appendChild(new StyleRaw(ib('max', 'Open all', { row: true }) + ib('min', 'Close all', { row: true }))); return n; };
  const statH = (o) => P.stat(o).html();
  const crumbsH = (list, extra = '') => { const n = P.crumbs(list); if (extra) { const c = n.querySelector('.ds-crumbs__c'); if (c) for (const x of extra.split(' ')) c.classList.add(x); } return n.html(); };
  const segIc = (items, on, { full = false, label = 'View' } = {}) =>
    '<div class="' + cls('ds-seg', full && 'ds-seg--full') + '" role="radiogroup"' + attr({ 'aria-label': label }) + '>'
    + items.map(([ic, l, n], i) => '<button type="button" class="' + cls('ds-seg__item', !l && 'ds-seg__item--icon') + '" role="radio"' + attr({ 'aria-checked': i === on ? 'true' : 'false', tabindex: i === on ? '0' : '-1', 'aria-label': l ? false : ic, title: l ? false : ic }) + '>'
      + (ic ? I(ic, 'ds-seg__ic') : '') + (l ? esc(l) : '') + (n !== undefined ? '<span class="ds-seg__n">' + esc(n) + '</span>' : '') + '</button>').join('') + '</div>';
  const TREE = [
    { id: 'dir', level: 0, kind: 'director', name: 'Director', sub: 'Reading Design system\'s Finish', state: { dot: 'live', since: STYLE_NOW - 38000 } },
    { id: 'spec', parent: 'dir', level: 1, kind: 'branch', name: 'Spec', sub: 'Back 20:31, read', state: { tick: true } },
    { id: 'owner', parent: 'dir', level: 1, kind: 'ask', icon: 'branch', name: 'Owner', sub: 'Ask me waits for your answer', subTone: 'warn', state: { dot: 'warn', since: STYLE_NOW - 1085000 } },
    { id: 'dept:ds', parent: 'dir', level: 1, kind: 'department', name: 'Design system', sub: 'Finished 21:02', state: { tick: true }, open: false },
    { id: 'ds:lead', parent: 'dept:ds', level: 2, kind: 'manager', name: 'Design lead', k: 'manager', sub: 'Finished', state: { tick: true } },
    { id: 'dept:web', parent: 'dir', level: 1, kind: 'department', name: 'Web shell', sub: '2 of 3 out, 1 to read', state: { dot: 'live' } },
    { id: 'web:lead', parent: 'dept:web', level: 2, kind: 'manager', name: 'Web lead', k: 'manager', sub: 'Mid-turn; Tokens back is queued', state: { dot: 'live', since: STYLE_NOW - 66000 } },
    { id: 'web:shell', parent: 'dept:web', level: 2, kind: 'branch', name: 'Shell', k: ['round ', { mono: '2' }, ' of ', { mono: '3' }], sub: 'Web reviewer, reviewing', state: { dot: 'live', since: STYLE_NOW - 252000, tag: '2 / 3' } },
    { id: 'web:screens', parent: 'dept:web', level: 2, kind: 'branch', name: 'Screens', k: ['round ', { mono: '1' }], sub: 'Screen dev waits for a permission', subTone: 'warn', state: { dot: 'warn', since: STYLE_NOW - 760000 } },
    { id: 'web:tokens', parent: 'dept:web', level: 2, kind: 'branch', name: 'Tokens', k: 'back', sub: 'Queued for Web lead', state: { dot: 'unread' } },
    { id: 'dept:uat', parent: 'dir', level: 1, kind: 'department', name: 'UAT', sub: 'Reviews phase 1 after Web shell', state: { dot: 'idle' }, open: false },
    { id: 'uat:lead', parent: 'dept:uat', level: 2, kind: 'manager', name: 'UAT lead', k: 'manager', sub: 'Not started', state: { dot: 'idle' } },
  ];
  // A factory's people, deeper (the definition's read view, no state): levels 3 and 4, a row that opens, a line in --bad.
  const TREE_DEEP = [
    { id: 'd', level: 0, kind: 'director', name: 'Director', sub: 'Crundi redesign, 6 departments' },
    { id: 'w', parent: 'd', level: 1, kind: 'department', name: 'Web shell', sub: 'Web lead, 3 branches, 5 people' },
    { id: 'wl', parent: 'w', level: 2, kind: 'manager', name: 'Web lead', k: 'manager', sub: 'Opus 5.5, high effort' },
    { id: 'wp', parent: 'wl', level: 3, kind: 'branch', name: 'Screens', sub: 'Screen dev, then Web reviewer' },
    { id: 'wpd', parent: 'wp', level: 4, kind: 'step', name: 'Screen dev', sub: 'No persona yet', subTone: 'bad', target: { nodeId: 'wpd' } },
  ];
  const treeH = (focus = '') => { const t = P.tree(TREE, { label: 'Departments and branches', now: STYLE_NOW }); if (focus) { const r = t.querySelectorAll('.ds-tn').find((x) => x.getAttribute('data-id') === focus); if (r) r.classList.add('is-focus'); } return t.html(); };
  const check = (label, { on = false, state = '', disabled = false } = {}) =>
    '<label class="' + cls('ds-check', state) + '"><input class="ds-check__input" type="checkbox"' + attr({ checked: on, disabled }) + '><span class="ds-check__box" aria-hidden="true">' + I('check') + '</span><span class="ds-check__t">' + esc(label) + '</span></label>';
  const mline = (fill, { mark = null, tone = '' } = {}) => '<span class="' + cls('ds-mline', tone && 'ds-mline--' + tone) + '" role="img"' + attr({ 'aria-label': fill + '%' }) + '><span class="ds-mline__fill" style="width: ' + fill + '%"></span>' + (mark !== null ? '<span class="ds-mline__mark" style="left: ' + mark + '%"></span>' : '') + '</span>';
  const mseg = (n, done, cur, tone = '') => '<span class="' + cls('ds-mline ds-mline--seg', tone && 'ds-mline--' + tone) + '" role="img"' + attr({ 'aria-label': done + ' of ' + n }) + '>' + Array.from({ length: n }, (_, i) => '<span class="' + cls('ds-mline__s', i < done && 'is-on', i === cur && 'is-cur') + '"></span>').join('') + '</span>';
  const issues = (bad, warn, state = '') => '<button type="button" class="' + cls('ds-issues', state) + '">'
    + (bad ? '<span class="ds-issues__bad">' + I('alert-circle') + '<span class="ds-mono">' + bad + '</span>' + (bad === 1 ? 'problem' : 'problems') + '</span>' : '')
    + (warn ? '<span class="ds-issues__warn">' + I('alert-triangle') + '<span class="ds-mono">' + warn + '</span>' + (warn === 1 ? 'warning' : 'warnings') + '</span>' : '') + '</button>';
  const epill = (label, { ic = '', kind = '', x = false, xState = '', xDisabled = false } = {}) => '<span class="' + cls('ds-pill ds-pill--edge', kind && 'ds-pill--' + kind) + '">' + (ic ? I(ic) : '') + esc(label)
    + (x ? '<button type="button" class="' + cls('ds-pill__x', xState) + '"' + attr({ title: 'Remove', 'aria-label': 'Remove ' + label, disabled: xDisabled }) + '>' + I('x') + '</button>' : '') + '</span>';
  const sfield = (size, { value = '', placeholder = '', state = '', disabled = false, note = '', label = 'Name' } = {}) =>
    '<label class="' + cls('ds-field', 'ds-field--' + size, state) + '"><input class="ds-field__input" type="text"' + attr({ value: value || false, placeholder: placeholder || false, 'aria-label': label, disabled }) + '>' + (note ? '<span class="ds-field__note">' + esc(note) + '</span>' : '') + '</label>';
  // A select (CrundiDS.select), made from its button at the first press: it can be tried on the page.
  const fselect = (size, opts, { label = 'Model', ic = '', note = '' } = {}) =>
    '<button type="button" class="' + cls('ds-field', 'ds-field--' + size, 'ds-field--select') + '"' + attr({ 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': label, 'data-ds-select': JSON.stringify(opts.map((o) => [o, o])) }) + '>' + (ic ? I(ic) : '') + '<span class="ds-field__v">' + esc(opts[0]) + '</span>' + (note ? '<span class="ds-field__note">' + esc(note) + '</span>' : '') + I('chevron-down', 'ds-field__chev') + '</button>';
  // Its list, open: the menu as wide as the field, and the phone's sheet.
  const selectList = (opts) => '<div class="ds-menu ds-menu--select is-open" role="menu" aria-label="Factory">' + opts.map((o, i) => mi({ title: o, role: 'menuitemradio', on: i === 0, off: i === 2 })).join('') + '</div>';
  const selectSheet = (opts) => '<div class="ds-sheet ds-sheet--select ds-sheet--over is-open" role="dialog" aria-label="Factory"><div class="ds-sheet__grab"></div><div class="ds-sheet__title">Factory</div><div class="ds-sheet__list">'
    + opts.map((o, i) => '<button type="button" class="ds-sheet__row" role="menuitemradio"' + attr({ 'aria-checked': i === 0 ? 'true' : 'false', 'aria-disabled': i === 2 ? 'true' : false }) + '><span class="ds-sheet__body">' + esc(o) + '</span>' + I('check', 'ds-sheet__tick') + '</button>').join('') + '</div></div>';
  const fbutton = (size, value, { ic = '', state = '', open = false, label = 'Reports to' } = {}) =>
    '<button type="button" class="' + cls('ds-field', 'ds-field--' + size, 'ds-field--select', state) + '"' + attr({ 'aria-haspopup': 'menu', 'aria-expanded': open ? 'true' : 'false', 'aria-label': label }) + '>' + (ic ? I(ic) : '') + '<span class="ds-field__v">' + esc(value) + '</span>' + I('chevron-down', 'ds-field__chev') + '</button>';
  const FACTORY_OPTS = ['Finish onward', 'Crundi redesign (Director)', 'Bug triage (draft: 2 to fix)'];
  const cardRow = (ic, t, sub, act, { button: isBtn = false, state = '' } = {}) => '<' + (isBtn ? 'button type="button"' : 'div') + ' class="' + cls('ds-card__row', state) + '"><span class="ds-card__ric">' + I(ic) + '</span><span class="ds-card__rb"><span class="ds-card__rt">' + t + '</span><span class="ds-card__rs">' + esc(sub) + '</span></span><span class="ds-card__ra">' + act + '</span></' + (isBtn ? 'button' : 'div') + '>';
  const waitCard = (state = '') => '<div class="ds-card ds-card--list ds-card--warn"><div class="ds-card__head">Waiting for you<span class="ds-card__n">2</span></div>'
    + cardRow('shield', 'Allow <code class="ds-mono">pnpm build</code>', 'Screen dev, Web shell', btn('Allow once', { sm: true }), { state })
    + cardRow('ask', 'Which goes first in phase 2?', 'Ask me, Owner branch', I('chevron-right'), { button: true }) + '</div>';
  const barH = () => '<div class="ds-bar">' + crumbsH([{ icon: 'factory', text: 'Factories' }, { text: 'Crundi redesign' }, { text: ['Run ', { mono: 'r7' }] }])
    + '<span class="ds-bar__sp"></span><div class="ds-bar__meta"><span>Time <span class="ds-mono">1:52</span> of 8:00</span><span class="ds-bar__sep"></span><span>Handoffs <span class="ds-mono">34</span> of 200</span><span class="ds-bar__sep"></span><span>Cost <span class="ds-mono">$18.40</span></span></div>'
    + segIc([['', 'Live'], ['', 'Detail']], 0, { label: 'Run view' }) + btn('Pause', { sm: true, ic: 'pause' }) + btn('Stop', { sm: true, v: 'ghost', ic: 'stop', state: 'ds-btn--danger' }) + '</div>';
  // Phase 7b: the question, the form and the menu at the pointer, as CrundiDS.ask, .form and .menuAt draw them.
  const dlg = (kind, title, body, foot, { sheet: asSheet = false } = {}) => (asSheet ? '<div class="ds-scrim is-open"></div>' : '') + '<div class="ds-sheet ds-dlg ds-dlg--' + kind + ' is-open" role="' + (kind === 'ask' ? 'alertdialog' : 'dialog') + '" aria-label="' + esc(title) + '"><div class="ds-sheet__grab"></div><div class="ds-sheet__title ds-dlg__t">' + (kind === 'form' ? '<span class="ds-dlg__tt">' + esc(title) + '</span>' : esc(title)) + '</div><form class="ds-dlg__form"><div class="ds-dlg__body">' + body + '</div><div class="ds-dlg__foot">' + foot + '</div></form></div>';
  const loseFile = (s, f, a, d) => '<div class="ds-lose__r"><span class="ds-lose__s ds-lose__s--' + (s === '!' ? 'x' : s.toLowerCase()) + ' ds-mono">' + s + '</span><span class="ds-lose__n ds-mono">' + esc(f) + '</span>' + (a ? '<span class="ds-lose__add ds-mono">+' + a + '</span>' : '') + (d ? '<span class="ds-lose__del ds-mono">\u2212' + d + '</span>' : '') + '</div>';
  const loseCommit = (h, t, w) => '<div class="ds-lose__r"><span class="ds-lose__c ds-mono">' + h + '</span><span class="ds-lose__n">' + esc(t) + '</span><span class="ds-lose__k">' + w + '</span></div>';
  const losePlain = (i, f, s) => '<div class="ds-lose__r"><span class="ds-lose__ic">' + I(i) + '</span><span class="ds-lose__n ds-mono">' + esc(f) + '</span><span class="ds-lose__k ds-mono">' + s + '</span></div>';
  const askBody = '<p class="ds-dlg__p">Their changes are lost for good.</p><div class="ds-lose">' + loseFile('M', 'src/seats/hold.js', 12, 4) + loseFile('A', 'src/seats/sweep.js', 31) + loseFile('U', 'notes.txt') + loseFile('D', 'src/seats/old.js', 0, 88) + loseFile('R', 'src/seats/map.js') + loseFile('!', 'src/seats/clash.js') + '<div class="ds-lose__m">and 3 more</div></div>';
  const askFoot = btn('Cancel', { state: 'is-focus' }) + btn('Discard', { state: 'ds-btn--danger', ic: 'trash' });
  const fieldH = (label, field, after = '') => '<div class="ds-dlg__f"><div class="ds-label">' + label + '</div>' + field + after + '</div>';
  const newFile = (v, bad = '') => fieldH('Name', sfield(32, { value: v, state: bad ? 'is-invalid' : 'is-focus' }), bad ? '<div class="ds-dlg__err">' + bad + '</div>' : '');
  const planningBlocks = [
    block('Question', 'ds-dlg, --ask, --wide, __t, __form, __body, __p, __foot; ds-lose, __r, __s, __ic, __n, __add, __del, __c, __k, __m', 'CrundiDS.ask, before anything is lost: a title that asks, what happens, and the files or commits it is about (8, then "and N more"). 440 wide, 680 with ds-dlg--wide, a sheet on the phone with buttons 40 high. The focus is on Cancel. While the work runs the button spins and nothing closes it; what goes wrong is said over the body; a question whose answer changed meanwhile is drawn again in place.',
      '<div class="dsp-pairrow"><div class="dsp-dlg" inert>' + dlg('ask', 'Discard 8 files?', askBody, askFoot) + '</div>'
      + '<div class="dsp-dlg" inert>' + dlg('ask', 'Reset main to 4e6b90d?', '<div class="ds-alert">' + I('alert-circle', 'ds-alert__ic') + '<span class="ds-alert__t">This changed since you were asked. Check it again</span></div><p class="ds-dlg__p">These commits leave the branch:</p><div class="ds-lose">' + loseCommit('a7704de', 'Refund the card that paid, not the newest one', '15 Dec') + loseCommit('5e90ad3', 'Hold a seat for ten minutes', '14 Dec') + '</div>', btn('Cancel') + btn('Reset', { state: 'ds-btn--danger', busy: true })) + '</div>'
      + '<div class="dsp-dlg dsp-dlg--wide" inert>' + dlg('ask ds-dlg--wide', 'Delete 2 files and 1 folder?', '<p class="ds-dlg__p">This permanently removes them from disk and cannot be undone. Everything in the folder goes too.</p><div class="ds-lose">' + losePlain('folder', 'src/seats/fixtures', '') + losePlain('code', 'src/seats/map.js', '11 KB') + losePlain('image', 'src/seats/lower-deck.svg', '18 KB') + '</div>', btn('Cancel') + btn('Delete', { state: 'ds-btn--danger', ic: 'trash' })) + '</div>'
      + '<div class="dsp-frame dsp-frame--tall" inert><div class="dsp-frame__bg">On the phone it is a sheet.</div>' + dlg('ask', 'Discard 8 files?', askBody, askFoot, { sheet: true }) + '</div></div>', { wide: true, id: 'p-ask' }),
    block('Form', 'ds-dlg--form, ds-dlg__f, __area, __d, __err, ds-opts--col', 'CrundiDS.form: a name to give, a card to edit. 560 wide, a sheet on the phone. Fields 32 (40 on the phone) or a text area at least 120 high; a select is the shared one. A reason under its field as it is typed keeps the button off; a refusal from the server lands in the same place. Enter saves from a text field.',
      '<div class="dsp-pairrow"><div class="dsp-dlg" inert>' + dlg('form', 'New file in src/seats', newFile('sweep.js'), btn('Cancel') + btn('Create', { v: 'primary' })) + '</div>'
      + '<div class="dsp-dlg" inert>' + dlg('form', 'New file in src/seats', newFile('hold.js', 'hold.js is already here'), btn('Cancel') + btn('Create', { v: 'primary', disabled: true })) + '</div>'
      + '<div class="dsp-dlg dsp-dlg--wide" inert>' + dlg('form', 'Merge fares into main', fieldH('How', '<div class="ds-opts ds-opts--col"><button type="button" class="ds-opt" role="radio" aria-checked="true"><span class="ds-opt__t">Merge commit</span><span class="ds-opt__d">Keeps every commit and adds one that joins them</span></button><button type="button" class="ds-opt" role="radio" aria-checked="false"><span class="ds-opt__t">Squash</span><span class="ds-opt__d">One new commit with all of it</span></button></div>') + fieldH('Message', '<textarea class="ds-area ds-dlg__area" rows="4" aria-label="Message">Merge fares</textarea>') + '<div class="ds-dlg__f"><label class="ds-check"><input class="ds-check__input" type="checkbox"><span class="ds-check__box">' + I('check') + '</span><span class="ds-check__t">Delete the branch after<span class="ds-dlg__d">On this computer only</span></span></label></div>', btn('Cancel') + btn('Merge', { v: 'primary' })) + '</div></div>', { wide: true, id: 'p-form' }),
    block('Toast', 'ds-toast, --ok, --bad, __t', 'CrundiToast.show (app/vendor/crundi-toast.js): one short message, 3.5 s, as low as it can stand without covering a control. A result has a check in --ok or an alert in --bad before it; no coloured edge.',
      '<div class="dsp-pairrow" inert>' + [['', 'Path copied', ''], ['ds-toast--ok', 'Saved hold.js', 'check'], ['ds-toast--bad', 'Not deleted. hold.js: Permission denied', 'alert-circle']].map(([k, t, i]) => '<div class="' + cls('ds-toast is-open dsp-toast', k) + '">' + (i ? I(i) : '') + '<span class="ds-toast__t">' + t + '</span></div>').join('') + '</div>', { wide: true, id: 'c-toast' }),
    block('Menu at the pointer', 'ds-menu--ctx', 'CrundiDS.menuAt: a right-click, a press and hold, or a row\'s "…". The plain menu, 200 to 320 wide, at the pointer or under its button and kept on the screen; on the phone a sheet with the row\'s name as its title. The destructive item is last, after a divider.',
      '<div class="dsp-pairrow"><div class="dsp-static" inert><div class="ds-menu ds-menu--ctx is-open" role="menu" aria-label="hold.js">'
      + mi({ title: 'Open', tick: false, lead: 'file' }) + '<div class="ds-menu__sep" role="separator"></div>' + mi({ title: 'Cut', tick: false, lead: 'scissors', right: kbd('Ctrl X') }) + mi({ title: 'Copy', tick: false, lead: 'copy', right: kbd('Ctrl C') }) + mi({ title: 'Rename', tick: false, lead: 'type', right: kbd('F2') }) + '<div class="ds-menu__sep" role="separator"></div>' + mi({ title: 'Delete', tick: false, lead: 'trash', danger: true }) + '</div></div>'
      + '<div class="dsp-frame" inert><div class="dsp-frame__bg">On the phone it is a sheet.</div><div class="ds-scrim is-open"></div><div class="ds-sheet ds-sheet--menu is-open" role="menu" aria-label="hold.js"><div class="ds-sheet__grab"></div><div class="ds-sheet__title">hold.js</div>' + sheetRow('file', 'Open') + sheetRow('scissors', 'Cut') + sheetRow('copy', 'Copy') + '</div></div></div>', { wide: true, id: 'p-ctx' }),
    block('Danger with no box', 'ds-btn--ghost.ds-btn--danger', 'The spec\'s Stop and Deny: a ghost button with a --bad label and icon. Hover and press are --bg3 with the label still --bad; never a red fill.',
      grid(['Default', 'Hover', 'Pressed', 'Focus', 'Disabled'], [
        ['Ghost danger', btn('Stop', { v: 'ghost', ic: 'stop', state: 'ds-btn--danger' }), btn('Stop', { v: 'ghost', ic: 'stop', state: 'ds-btn--danger is-hover' }), btn('Stop', { v: 'ghost', ic: 'stop', state: 'ds-btn--danger is-active' }), btn('Stop', { v: 'ghost', ic: 'stop', state: 'ds-btn--danger is-focus' }), btn('Stop', { v: 'ghost', ic: 'stop', state: 'ds-btn--danger', disabled: true })],
        ['Small', btn('Deny', { v: 'ghost', sm: true, state: 'ds-btn--danger' }), btn('Deny', { v: 'ghost', sm: true, state: 'ds-btn--danger is-hover' }), btn('Deny', { v: 'ghost', sm: true, state: 'ds-btn--danger is-active' }), btn('Deny', { v: 'ghost', sm: true, state: 'ds-btn--danger is-focus' }), btn('Deny', { v: 'ghost', sm: true, state: 'ds-btn--danger', disabled: true })],
      ]), { id: 'p-danger' }),
    block('List row, two lines', 'ds-lrow, __lead, __name, __id, __note, __sub, __sub--warn, __sub--bad, __rt, ds-lrow--sel, --quiet, --off', 'Drawn by CrundiDS.lrow. Grid 16 · 1fr · auto, 12 apart, padding 6 8, at least 44, radius 8. A note after the id (a run\'s change request title) is 400 --t2, 8 from the id, and ellipses with the name. Selected where its detail shows beside it: --bg2 and a 2 px --accent bar inside the left edge (O7). On the phone 56, a hairline between rows, the name 15 and the line 13.',
      '<div class="dsp-col dsp-w400" inert>'
      + '<p class="dsp-cap">Selected (the factory whose detail is open)</p>' + lr({ ...LR.factory, sel: true })
      + '<p class="dsp-cap">Rest, hover, focus, pressed</p>' + lr(LR.factory) + lr(LR.factory, 'is-hover') + lr(LR.factory, 'is-focus') + lr(LR.factory, 'is-active')
      + '<p class="dsp-cap">Runs: live, over, failed; a quiet line; off</p>' + lr(LR.run) + lr(LR.done) + lr(LR.failed) + lr({ ...LR.done, quiet: true }) + lr({ ...LR.done, off: true, name: 'Old triggers', id: 'r2', sub: 'Factory deleted' })
      + '<p class="dsp-cap">A run with its change request\'s title as a note</p>' + lr({ ...LR.run, note: 'Kanban and Factory' })
      + '</div>', { id: 'p-lrow' }),
    block('Section head', 'ds-sect, __tg, __chev, __t, __n, __r', 'Drawn by CrundiDS.sect. 32 high, 12 --t2, the count mono --t3, a 12 chevron that turns −90° when folded (120 ms; none under reduced motion), a right slot, 8 under it. The part that folds is one button with aria-expanded. On the phone 48, 15/500, the count 13, a hairline under.',
      '<div class="dsp-col dsp-w400" inert>'
      + '<p class="dsp-cap">Open, with tools</p>' + sectH({ title: 'Departments and branches', n: 6, open: true, right: tools() })
      + '<p class="dsp-cap">Folded</p>' + sectH({ title: 'Earlier runs', n: 12, open: false })
      + '<p class="dsp-cap">Hover, focus, pressed</p>' + sectH({ title: 'Triggers', n: 2, open: true }, 'is-hover') + sectH({ title: 'Triggers', n: 2, open: true }, 'is-focus') + sectH({ title: 'Triggers', n: 2, open: true }, 'is-active')
      + '<p class="dsp-cap">A word at the right; a head that does not fold</p>' + sectH({ title: 'Handoffs', n: 34, open: true, right: 'Needs you' }) + sectH({ title: 'Rounds', n: 3 })
      + '</div>', { id: 'p-sect' }),
    block('Screen bar and breadcrumb', 'ds-bar, __sp, __meta, __sep; ds-crumbs, __ic, __c, __sep, __cur', 'The bar over a Factories screen: 48, padding 0 12 0 16, 12 apart, a hairline under. The crumbs (drawn by CrundiDS.crumbs): a 15 icon, earlier steps 13 --t2 as buttons, "/", the current 13/500, an id in mono, 8 apart. Then the meta, 12 --t3 with --t1 mono figures, 16 apart, 1 × 20 separators, then the bar\'s buttons.',
      '<div class="dsp-scroll dsp-scroll--side" inert><div style="min-width: 920px" class="dsp-box">' + barH() + '</div></div>'
      + grid(['Rest', 'Hover', 'Focus', 'Pressed'], [['An earlier step', ...['', 'is-hover', 'is-focus', 'is-active'].map((s) => crumbsH([{ icon: 'factory', text: 'Factories' }, { text: 'Crundi redesign' }], s))]]), { wide: true, id: 'p-bar' }),
    block('Segmented: icon, count, full width', 'ds-seg__ic, ds-seg__n, ds-seg--full', 'Tree | Canvas with their 13 icons 6 before the word; Board | List with a mono count 6 after; Live | Detail sharing the width (32 high at 13 on the phone). Under 447 Tree | Canvas keeps its two icons alone.',
      '<div class="dsp-col dsp-w400">' + segIc([['list', 'Tree'], ['network', 'Canvas']], 0, { label: 'Factory panel view' }) + segIc([['kanban', 'Board', 24], ['list', 'List']], 1, { label: 'Kanban view' })
      + segIc([['list', ''], ['network', '']], 0, { label: 'Factory panel view, icons alone' }) + segIc([['', 'Live'], ['', 'Detail']], 0, { full: true, label: 'Run view' }) + '</div>', { id: 'p-seg' }),
    block('Stat tile', 'ds-stats, ds-stat, __k, __v, __of, ds-stat--lg, ds-stat--bare, ds-stat--stack', 'Drawn by CrundiDS.stat. 8 by 12 padding, radius 8, a 1 px --line edge, no fill. The label 12 --t3 over a mono 13/500 figure (--lg 18/500), "of 200" 12 --t3. Three in a row, 8 apart. Bare: the same without the box. Stack (a narrow tile, the phone\'s three): "of 8:00:00" on a line of its own under the figure instead of cut.',
      '<div class="dsp-col dsp-w400"><div class="ds-stats">' + statH({ k: 'Time', v: '1:52', of: 'of 8:00' }) + statH({ k: 'Handoffs', v: '34', of: 'of 200' }) + statH({ k: 'Cost', v: '$18.40' }) + '</div>'
      + '<div class="ds-stats">' + statH({ k: 'Branches out', v: '2', of: 'of 3', lg: true, bare: true }) + statH({ k: 'To read', v: '1', lg: true, bare: true }) + statH({ k: 'Cost', v: '$5.80', lg: true, bare: true }) + '</div>'
      + '<div class="ds-stats">' + statH({ k: 'Time', v: '3:12:40', lg: true }) + statH({ k: 'Handoffs', v: '120', of: 'of 200', lg: true }) + statH({ k: 'Cost', v: '$41.10', lg: true }) + '</div>'
      + '<div class="ds-stats">' + statH({ k: 'Time', v: '0:07:38', of: 'of 8:00:00', stack: true }) + statH({ k: 'Handoffs', v: '5', of: 'of 200', stack: true }) + statH({ k: 'Cost', v: '$0.00', stack: true }) + '</div></div>', { id: 'p-stat' }),
    block('Option tile', 'ds-opts, ds-opt, __t, __d', 'Two choices side by side (the run\'s permission modes in Run detail, 3.5): radius 8, a 1 px --line-2 edge on --bg2, 56 high at least, 8 by 12 padding; the title 13/500 over its description 12 --t2. The chosen one (role radio, aria-checked) is --bg3 with an --accent edge. Android: DsOptionTile.',
      '<div class="dsp-col dsp-w400"><div class="ds-opts" role="radiogroup" aria-label="The Director\'s own actions"><button type="button" class="ds-opt" role="radio" aria-checked="true"><span class="ds-opt__t">Ask me</span><span class="ds-opt__d">It asks before it acts</span></button><button type="button" class="ds-opt" role="radio" aria-checked="false"><span class="ds-opt__t">I trust the Director</span><span class="ds-opt__d">It acts without asking</span></button></div></div>', { id: 'p-opt' }),
    block('Tree', 'ds-tree, ds-tn, __tg, __nm, __label, __k, __sub, __sub--warn, __sub--bad, __rt, __warn, ds-tn--l1 to --l4, --dir, --mgr, --dept, --dframe, --idle, --click', 'Drawn by CrundiDS.tree from a run\'s rows (1.5.3). Rows at least 44 between hairlines (48 on the phone), a 20 toggle column, 8 apart; 16 of indent a level with a --line-2 guide. A department\'s name is --accent and the rows inside an open one sit on --accent at 4%; not started at 55%. Left and Right fold, Up and Down move. Timers are mono and written only by the screen\'s one tick while live.',
      '<div class="dsp-pairrow" inert><div class="dsp-w400">' + treeH() + '</div><div class="dsp-w400"><p class="dsp-cap">Keyboard focus on a row: the ring inside, clear of the state dot</p>' + treeH('web:screens')
      + '<p class="dsp-cap">A factory\'s people (the read view): four levels, a row that opens its person</p>' + P.tree(TREE_DEEP, { label: 'People' }).html() + '</div></div>', { wide: true, id: 'p-tree' }),
    block('Card with a head and rows', 'ds-card--list, ds-card__head, __n, __row, __ric, __rb, __rt, __rs, __ra, ds-card--warn, ds-card--edge2', 'No padding of its own. The head 40, 0 12, 13/500 with a mono count; rows at least 48 (52 on the phone): an 18 icon column, 8 apart, padding 6 12, a hairline between, the title 13/500 over a 12 --t2 line, an action at the right. --warn: the edge --warn at 35% and the head --warn. --edge2: the edge --line-2 (the permission card).',
      '<div class="dsp-pairrow" inert><div class="dsp-w400">' + waitCard() + '</div><div class="dsp-w400"><p class="dsp-cap">A row that opens something: hover, focus</p><div class="ds-card ds-card--list ds-card--edge2">'
      + cardRow('ask', 'Which goes first in phase 2?', 'Ask me, Owner branch', I('chevron-right'), { button: true, state: 'is-hover' }) + cardRow('ask', 'Which goes first in phase 2?', 'Ask me, Owner branch', I('chevron-right'), { button: true, state: 'is-focus' }) + '</div></div></div>', { wide: true, id: 'p-card' }),
    block('Checkbox', 'ds-check, __input, __box, __t', '16, radius 4, a 1 px --line-2 edge; on, --t1 with a 12 check in --bg0. Its label 12.5 --t2, 8 away. 44 to a finger (O9: 16 everywhere).',
      grid(['Off', 'On', 'Focus', 'Disabled', 'Disabled on'], [['Checkbox', check('Follow'), check('Follow', { on: true }), check('Follow', { state: 'is-focus' }), check('Follow', { disabled: true }), check('Follow', { on: true, disabled: true })]]), { id: 'p-check' }),
    block('Mono tag, meter line, unread dot', 'ds-tag; ds-mline, __fill, __mark, --seg, __s, --ok, --warn, --bad; ds-dot--unread', 'A tag: mono 11/500 --t2, 2 by 4, radius 4, an edge, no foot. A meter line: 6 high, radius 3, --bg3, the fill --t2, a 2 wide --t1 mark 3 above and below; segmented for a loop of n rounds, 2 apart. A tone only when the value is a status. The unread dot: 6, --accent.',
      '<div class="dsp-col dsp-w400"><p class="dsp-cap">Tags</p><div class="dsp-pairrow"><span class="ds-tag">max 3</span><span class="ds-tag">2 / 3</span><span class="ds-tag">r2</span></div>'
      + '<p class="dsp-cap">Time 23%; week usage 70%, pause at 90; a loop 2 of 3; rounds 1 of 2; over its limit</p>' + mline(23) + mline(70, { mark: 90 }) + mseg(3, 2, 1) + mseg(2, 1, 0) + mline(100, { tone: 'bad' })
      + '<p class="dsp-cap">A status in its tone: checks passing, a usage near its pause</p>' + mseg(4, 4, -1, 'ok') + mline(86, { mark: 90, tone: 'warn' })
      + '<p class="dsp-cap">Unread</p><span class="dsp-dotl">' + dot('unread') + 'Unread</span></div>', { id: 'p-tag' }),
    block('Issues pill', 'ds-issues, __bad, __warn', 'A button 28, 0 8, radius 8, a 1 px --line-2 edge, no fill, 12. Two groups 8 apart (alert-circle --bad, alert-triangle --warn), each an icon, a mono count and the word, 4 apart. One group when the other is 0; hidden when both are.',
      grid(['Rest', 'Hover', 'Focus', 'Pressed'], [
        ['Both', issues(2, 1), issues(2, 1, 'is-hover'), issues(2, 1, 'is-focus'), issues(2, 1, 'is-active')],
        ['One kind', issues(1, 0), issues(0, 3), '', ''],
      ]), { id: 'p-issues' }),
    block('Still pill with an edge', 'ds-pill--edge, --branch, --off, --dash, ds-pill__x', '24, 0 8, radius 6, 12, on --bg2 with a 1 px --line-2 edge, an optional 12 icon 6 before. --branch: --line and --t2. --off: dashed, no fill, --t3. --dash: dashed --accent at 40% (a factory\'s departments). An attachment\'s Remove at its end.',
      '<div class="dsp-col dsp-w400"><div class="dsp-pairrow">' + epill('Web shell', { ic: 'crown' }) + epill('Shell', { ic: 'branch', kind: 'branch' }) + epill('UAT', { ic: 'crown', kind: 'off' }) + epill('6 departments', { ic: 'crown', kind: 'dash' }) + '</div>'
      + '<p class="dsp-cap">Attachments: rest, Remove hovered, focused, disabled</p><div class="dsp-pairrow" inert>' + epill('mockup.png', { ic: 'paperclip', x: true }) + epill('mockup.png', { ic: 'paperclip', x: true, xState: 'is-hover' }) + epill('notes.md', { ic: 'paperclip', x: true, xState: 'is-focus' }) + epill('spec.pdf', { ic: 'paperclip', x: true, xDisabled: true }) + '</div></div>', { id: 'p-pill' }),
    block('Select', 'ds-field--select, ds-menu--select, ds-sheet--select, ds-sheet__list, ds-scrim--over, ds-sheet--over', 'A field that opens a list to choose one from: the menu as wide as the field with a tick on the chosen item, 320 high at most, then it scrolls. On the phone a sheet under the field\'s label, over the sheet the form is in; its handle and title stay while the list scrolls. Down, Up, Enter, Space or a letter opens it; in the list the arrows, Home, End, typed letters and Enter; Esc closes it, and focus goes back to the field. An option that cannot be chosen stays, greyed.',
      '<div class="dsp-pairrow"><div class="dsp-col dsp-w400" inert><p class="dsp-cap">Open: as wide as the field</p>' + fbutton(32, 'Finish onward', { ic: 'crown', open: true, label: 'Factory' }) + '<div class="dsp-static dsp-select">' + selectList(FACTORY_OPTS) + '</div></div>'
      + '<div class="dsp-frame" inert><div class="dsp-frame__bg">On the phone the list is a sheet.</div><div class="ds-scrim ds-scrim--over is-open"></div>' + selectSheet(FACTORY_OPTS) + '</div></div>'
      + live('Live', '<span class="dsp-w400">' + fselect(32, FACTORY_OPTS.slice(0, 2), { label: 'Factory', ic: 'crown', note: '1 department' }) + '</span>'), { wide: true, id: 'p-select' }),
    block('Field sizes and parts', 'ds-field--32, ds-field--28, ds-field--select, ds-field__v, ds-field__chev, ds-field__note, ds-label, ds-area, ds-area--side', '32 (13) and 28 (12.5), 12 at the start and 8 at the end. A select: a button with its value and a 12 chevron at the end, which opens a list (CrundiDS.select), never a native select. The label 12 --t2, 8 over its field. A text area: radius 12, padding 12, 12.5/1.6 (8 12 in the side panel). A note 12 --t3 at the field\'s end.',
      '<div class="dsp-pairrow"><div class="dsp-col dsp-w400">'
      + '<div><label class="ds-label" for="dsp-p-name">Name</label>' + '<label class="ds-field ds-field--32"><input id="dsp-p-name" class="ds-field__input" type="text" value="Web lead"><span class="ds-field__note">12 / 40</span></label></div>'
      + '<div><span class="ds-label">Model</span>' + fselect(32, ['Opus 5.5', 'Fable 5.2', 'Sonnet 5.5', 'Haiku 5.5']) + '</div>'
      + '<div><span class="ds-label">Reports to</span>' + fbutton(32, 'Director', { ic: 'crown' }) + '</div>'
      + '<div><span class="ds-label">Auto-compact</span>' + fselect(28, ['Auto', '200k', '300k', '400k', '600k', '800k', '1M'], { label: 'Auto-compact' }) + '</div>'
      + '<div><span class="ds-label">Persona</span><textarea class="ds-area" rows="3" aria-label="Persona">You build the web shell and everything outside the chat.</textarea></div>'
      + '<div><span class="ds-label">Note (the side panel\'s)</span><textarea class="ds-area ds-area--side" rows="2" aria-label="Note" placeholder="Anything the team should know"></textarea></div>'
      + '</div><div class="dsp-col dsp-w400" inert><p class="dsp-cap">Focus, disabled, invalid</p>' + sfield(32, { value: 'Web lead', state: 'is-focus' }) + sfield(28, { value: 'Web lead', disabled: true }) + sfield(32, { value: '', placeholder: 'A name', state: 'is-invalid' })
      + fbutton(28, 'Director', { ic: 'crown', state: 'is-hover' }) + fbutton(28, 'Director', { ic: 'crown', open: true })
      + '<textarea class="ds-area is-focus" rows="2" aria-label="Focus">Focused</textarea><textarea class="ds-area" rows="2" aria-label="Disabled" disabled>Disabled</textarea><textarea class="ds-area is-invalid" rows="2" aria-label="Invalid">Invalid</textarea></div></div>', { wide: true, id: 'p-field' }),
  ].join('\n      ');
  // ─── Phase 7c: the page every remaining tab is built from (docs/build/redesign-7c.md, 1.1 and 1.2) ───
  // Drawn by CrundiDS itself (on the server, as the pieces above are), put together as a tab does it. scripts/test-tabs-ui.mjs
  // tries the same parts in a browser: what they do (the search row, Back, Copy, the eye) is held there.
  const raw = (html) => new StyleRaw(html);
  const setRow = (o) => P.set({ ...o, ...(typeof o.control === 'string' ? { control: raw(o.control) } : {}) }).html();
  const listCard = (...rows) => '<div class="ds-card ds-card--list">' + rows.join('') + '</div>';
  const pick = (size, value, label) => fbutton(size, value, { label });
  const sectP = (title, body, n) => '<section>' + P.sect({ title, n }).html() + body + '</section>';
  const searchH = ({ value = '', open = false } = {}) => { const n = P.search({ placeholder: 'Search services', value }); if (!open) n.classList.remove('is-open'); return n.html(); };
  const SVC = [
    ['ok', 'Harbour web', 'npm run dev', '3%', '142 MB'], ['warn', 'Harbour jobs', 'node jobs.js', '', 'Starting'], ['bad', 'Seat importer', 'python import.py', '', 'Stopped: exit 1'], ['idle', 'Docs preview', 'npx serve docs', '', 'Stopped'],
  ];
  const svcRows = (sel = -1) => SVC.map(([d, name, cmd, cpu, mem], i) => P.lrow({ dot: d, name, sub: [{ mono: cmd }], rt: cpu ? [[{ mono: cpu }], [{ mono: mem }]] : [[mem]], sel: i === sel }).html()).join('');
  const addBtn = btn('Add', { v: 'primary', sm: true, ic: 'plus' });
  const listBar = ({ q = {} } = {}) => '<div class="' + cls('ds-bar', q.open && 'ds-bar--find') + '"><span class="ds-bar__t">Services</span><span class="ds-t-meta"><span class="ds-mono">1</span> of <span class="ds-mono">4</span> running</span><span class="ds-bar__sp"></span>' + searchH(q) + addBtn + '</div>';
  const back = '<button type="button" class="ds-ib ds-bar__back" title="Back" aria-label="Back">' + I('arrow-left') + '</button>';
  const detBar = '<div class="ds-bar">' + back + P.crumbs([{ text: 'Harbour web' }]).html() + '<span class="ds-bar__sp"></span>' + ib('refresh', 'Restart') + ib('more', 'More') + btn('Stop', { sm: true, ic: 'stop' }) + '</div>';
  const KV = [{ k: 'Address', v: 'https://harbour.example.com', href: 'https://harbour.example.com', copy: true }, { k: 'Folder', v: '/home/dev/projects/harbour/apps/web', copy: true }, { k: 'Port', v: '4310' }, { k: 'Added by', v: 'Ana, 14 Dec', words: true }];
  const LOG = '09:12:04 listening on http://127.0.0.1:4310\n09:12:31 GET /seats 200 14 ms\n09:12:32 GET /seats/lower 200 9 ms\n';
  const preH = ({ fill = false } = {}) => { const n = P.pre({ text: '', label: 'Log', fill }); n.append(LOG); n.append('09:13:02 seat 14C: hold expired twice\n', 'err'); n.append('09:13:04 seat 14C: slow answer, 2.1 s\n', 'warn'); n.append('09:13:05 GET /pay 200 41 ms\n'); return n.html(); };
  const detPage = '<div class="ds-page"><div class="ds-page__col">' + P.notice({ tone: 'warn', text: 'The port changed: restart it to use 4311', action: { label: 'Restart', icon: 'refresh' } }).html()
    + sectP('Service', listCard(P.kv(KV).html())) + sectP('Log', preH()) + '</div></div>';
  const setPage = '<div class="ds-page ds-page--form"><div class="ds-page__col">'
    + sectP('New chats', listCard(
      setRow({ label: 'Permission mode', control: pick(32, 'Ask', 'Permission mode') }),
      setRow({ label: 'Keep the 5-hour window warm', desc: 'Sends one short message when a window ends, so the next one starts at once', control: sw({ on: true, label: 'Keep the 5-hour window warm' }) }),
      setRow({ label: 'Close idle panes', control: sw({ label: 'Close idle panes' }), off: true, desc: 'Only where chats have panes' }),
      setRow({ label: 'PIN', value: 'Set', onClick() {} })))
    + sectP('Skills', listCard(
      setRow({ label: 'release-notes', note: 'included with Crundi', clip: true, desc: 'Write the release notes from the pull requests merged since the last tag, grouped by what they change for the person who reads them. Use when a version is about to be published, when somebody asks what changed since a date, or when a tag has no notes yet and its page would be empty.', onClick() {} })))
    + sectP('Backup', listCard(
      setRow({ label: 'Passphrase', desc: 'Without it a backup cannot be opened, by anyone', stack: true, control: P.field({ kind: 'secret', value: 'correct horse', id: 'dsp-pg-pass' }) }),
      (() => { const n = P.set({ label: 'How many are kept', control: P.field({ kind: 'number', value: 400, unit: 'backups', id: 'dsp-pg-keep' }) }); n.setError('From 1 to 60'); return n.html(); })()))
    + '</div></div><div class="ds-page__foot">' + btn('Cancel') + btn('Save', { v: 'primary' }) + '</div>';
  const navRows = [['server', 'Updates'], ['settings', 'Configuration'], ['archive', 'Backup and restore']].map(([i, t], k) => row({ lead: I(i), name: t, value: '', on: k === 2, state: k === 2 ? 'is-active' : '' })).join('');
  const viewH = (w, h, inner) => '<div class="dsp-view dsp-box" style="' + (w ? 'width: ' + w + 'px; ' : '') + 'height: ' + h + 'px" inert><div class="ds-view">' + inner + '</div></div>';
  const colsH = (extra, listH, main) => '<div class="' + cls('ds-cols', extra) + '"><div class="ds-cols__list">' + listH + '</div><div class="ds-cols__main">' + main + '</div></div>';
  const fldNode = (o) => { const n = P.field(o); if (o.lines) n.input.textContent = o.value; return n; };
  const fld = (label, o, after = '') => '<div><label class="ds-label" for="' + o.id + '">' + label + '</label>' + fldNode(o).html() + after + '</div>';
  const whenPick = (o, states = []) => { const n = P.whenParts.body({ today: '2026-12-15', first: 1, ...o }); n.querySelectorAll('.ds-when__d').filter((x) => x.getAttribute('disabled') === null && x.getAttribute('aria-selected') !== 'true').slice(4, 4 + states.length).forEach((x, i) => x.classList.add(states[i])); n.querySelectorAll('.ds-when__col').forEach((c) => { const at = c.kids.findIndex((x) => x.getAttribute('aria-selected') === 'true'); if (at > 1) c.kids[0].setAttribute('style', 'margin-top: calc(var(--dsp-row) * ' + (1 - Math.min(at, c.kids.length - 6)) + ')'); }); return n.html(); };
  const whenPop = (o, states) => '<div class="dsp-static' + (o.kind === 'datetime' ? ' dsp-wideonly' : '') + '"><div class="ds-pop ds-pop--when is-open" role="dialog" aria-label="Day">' + whenPick(o, states) + '</div></div>';
  const pageBlocks = [
    block('A list and its detail', 'ds-view, ds-bar__t, __back; ds-cols, --nav, __list, __main; ds-page, __col', 'The tab\'s root holds its bar and one scroller. The list 300, a hairline, the detail, by the tab\'s own width: from 760 both, under it one at a time with Back in the bar. The column is at most 880, padding 16, 24 between sections (12 and edge to edge for a list on the phone). The name of the tab is in the bar on the phone only.',
      viewH(0, 560, listBar() + colsH('', svcRows(0), detBar + detPage))
      + '<h3 class="dsp-sub">The same at a phone\'s width: the list, its search open, and the detail over it</h3><div class="dsp-pairrow">' + viewH(390, 560, listBar() + colsH('', svcRows(), '')) + viewH(390, 560, listBar({ q: { value: 'harb', open: true } }) + colsH('', SVC.slice(0, 2).map(([d, name, cmd]) => P.lrow({ dot: d, name, sub: [{ mono: cmd }] }).html()).join(''), '')) + viewH(390, 560, colsH('is-open', svcRows(), detBar + detPage)) + '</div>', { wide: true, id: 'pg-cols' }),
    block('A page of settings', 'ds-page--form, ds-page__foot; ds-cols--nav; ds-set, --go, --stack, --off, --note, __w, __l, __d, __d--clip, __e, __c, __v, __n, __chev', 'CrundiDS.set, in a list card: the label 13/500, a line under it only where the label does not say enough, the control at the right. A value with a chevron makes the row a button. --stack puts a wide control under the words. What is wrong is said under the row in --bad. Words that are not ours (a skill\'s, a server\'s) are two lines at most; --note puts a few small words on the name\'s line, so they have the full width. A form page is 720 wide and its buttons stay in view.',
      viewH(0, 640, '<div class="ds-bar"><span class="ds-t-label">Backup and restore</span></div>' + colsH('ds-cols--nav', navRows, setPage)), { wide: true, id: 'pg-set' }),
    block('Setting row, its states', 'ds-set--go', 'Only a row that opens something answers to the pointer.',
      '<div class="dsp-col" inert>' + ['', 'is-hover', 'is-active', 'is-focus', 'is-disabled'].map((st, i) => listCard(pnode(P.set({ label: ['Default', 'Hover', 'Pressed', 'Focus', 'Disabled'][i], value: 'Not set', onClick() {} }), st, st === 'is-disabled' ? { disabled: '' } : {}))).join('') + '</div>', { id: 'pg-set-states' }),
    block('Search in a bar', 'ds-search, __open, __row, __x; ds-bar--find', 'CrundiDS.search: 220 wide, a magnifier 13, a clear button while there are words. On the phone, or in a view under 560, an icon that opens a row of its own under the bar. Esc clears, then closes it. Nothing found says so: Nothing matches "harb".',
      '<div class="dsp-col">' + viewH(0, 49, listBar()) + viewH(0, 49, listBar({ q: { value: 'harb' } })) + viewH(390, 98, listBar({ q: { value: 'harb', open: true } })) + '</div>', { id: 'pg-search' }),
    block('Nothing here, waiting', 'ds-empty, __ic, __t, __s, __a; ds-load', 'CrundiDS.empty: an icon 20 --t3, a title, at most one line and the button that fills it. The same for a search that finds nothing, and for a server that does not support it. CrundiDS.loading: the spinner, only after 200 ms and only the first time; a refresh keeps what is shown.',
      '<div class="dsp-pairrow"><div class="dsp-fill dsp-box" inert>' + P.empty({ icon: 'server', title: 'No services yet', body: 'A dev server or a bot that keeps running, with its log', actions: [{ label: 'Add', icon: 'plus', primary: true }] }).html() + '</div><div class="dsp-fill dsp-box" inert>' + P.empty({ icon: 'search', title: 'Nothing matches \u201charb\u201d' }).html() + '</div><div class="dsp-fill dsp-box ds-still" inert>' + P.loading().html() + '</div></div>', { id: 'pg-empty' }),
    block('Notices', 'ds-alert--bad, --warn, --info, --done', 'CrundiDS.notice, one line at the top of the column with its action, all of its words shown; CrundiDS.failed is the first, with Retry. What was loaded before stays under it. The line over the composer is the plain ds-alert, which can be dismissed.',
      '<div class="dsp-col" inert>' + P.failed('Could not read the services: the server did not answer', () => {}).html() + P.notice({ tone: 'warn', text: '1.22.1 is available', action: { label: 'Update' } }).html() + P.notice({ tone: 'info', text: 'Sent to the owner. It starts when they allow it' }).html() + P.notice({ tone: 'done', text: 'Restored 412 files from 14 Dec' }).html() + '</div>', { id: 'pg-notice' }),
    block('Output', 'ds-pre, --copy, --fill, __t, __e, __w, __copy', 'CrundiDS.pre: mono 12/1.5 on --bg0, at most 320 high, or the whole of a detail page. It follows its end until it is scrolled up. stderr --bad, a warning --warn; Copy in its corner.',
      '<div inert>' + preH() + '</div><h3 class="dsp-sub">A log that is the whole page</h3>' + viewH(0, 260, '<div class="ds-bar"><span class="ds-t-label">Log</span></div><div class="ds-page ds-page--wide"><div class="ds-page__col">' + preH({ fill: true }) + '</div></div>')
      + '<h3 class="dsp-sub">A list that is the whole page, edge to edge on the phone</h3>' + viewH(0, 220, '<div class="ds-page ds-page--list"><div class="ds-page__col"><div>' + svcRows() + '</div></div></div>'), { id: 'pg-pre' }),
    block('Keys and values', 'ds-kv, __r, __k, __v, __v--words, __a', 'CrundiDS.kv, in a list card: 32 a row, the key 12.5 --t2 in a column of 140, the value mono 12.5, which wraps and can be selected. Copy where one would paste it; an address can be a link.',
      '<div inert>' + listCard(P.kv(KV).html()) + '</div>', { id: 'pg-kv' }),
    block('A chart opens', 'ds-draw', 'On the group of a chart\u2019s lines: they appear from left to right in 600 ms, once, when it opens or its range changes. Never on a refresh; not at all under reduced motion.',
      '<div class="ds-still" inert><svg viewBox="0 0 320 60" width="320" height="60" aria-hidden="true"><g class="ds-draw" fill="none" stroke-width="1.5"><path d="M0 50L80 40L160 34L240 18L320 10" stroke="var(--series-1)"/><path d="M0 54L80 50L160 30L240 36L320 24" stroke="var(--series-2)"/></g></svg></div>', { id: 'pg-draw' }),
    block('Hidden, a number', 'ds-field__eye; ds-areabox, ds-area--hidden', 'CrundiDS.field, and the same kinds in CrundiDS.form: secret (an eye shows it; several lines too), number (its unit at the end, Up and Down step it), date, time and datetime (the picker below), and a note between fields.',
      '<div class="dsp-pairrow"><div class="dsp-col dsp-w400" inert>' + fld('Token', { kind: 'secret', id: 'dsp-f1', value: 'sk-1234567890' }) + fld('Value', { kind: 'secret', id: 'dsp-f2', lines: 3, value: 'USER=ana\nPASS=harbour' }) + '</div><div class="dsp-col dsp-w400" inert>'
      + fld('Close idle panes after', { kind: 'number', id: 'dsp-f3', value: 30, unit: 'minutes' }) + '</div></div>', { wide: true, id: 'pg-fields' }),
    block('Date and time', 'ds-field--date, --time, --datetime, ds-when__none; ds-pop--when, ds-sheet--when; ds-when, __b, __cal, __h, __m, __g, __r, __w, __d, __d--far, __d--today, __t, __cols, __col, __o, __foot, __clear', 'CrundiDS.when, never the browser\'s own: a day, a time of 24 hours, or both. A day closes it; a time has Done. Any minute can be typed over the columns, which are by five. The arrows move a day or a week, Page Up and Down a month, Home and End the week; the week starts as the device\'s locale says. What is out of reach is at 40%.',
      '<div class="dsp-pairrow" inert>' + [['Set', { value: '2026-12-24' }], ['Open', { value: '2026-12-24' }, 'aria-expanded'], ['Focus', { value: '2026-12-24' }, 'is-focus'], ['Not set', {}], ['Disabled', { value: '2026-12-24' }, 'is-disabled'], ['Wrong', { value: '2026-12-24' }, 'aria-invalid']].map(([cap, o, st]) => '<div class="dsp-w200"><p class="dsp-cap">' + cap + '</p>' + pnode(P.when({ kind: 'date', label: 'Day', ...o }), /^is-/.test(st || '') ? st : '', /^aria-/.test(st || '') ? { [st]: 'true' } : st === 'is-disabled' ? { disabled: '' } : {}) + '</div>').join('')
      + '<div class="dsp-w200"><p class="dsp-cap">A time</p>' + P.when({ kind: 'time', label: 'At', value: '09:00' }).html() + '</div><div class="dsp-w240"><p class="dsp-cap">Both, 28 high</p>' + P.when({ kind: 'datetime', label: 'Expires', value: '2026-12-31T18:00', size: 28 }).html() + '</div></div>'
      + '<h3 class="dsp-sub">Open</h3><div class="dsp-pairrow" inert>' + whenPop({ kind: 'date', value: '2026-12-24' }) + whenPop({ kind: 'date', value: '2026-12-10', min: '2026-12-07', max: '2026-12-28', optional: true }, ['is-hover', 'is-focus', 'is-active']) + whenPop({ kind: 'time', value: '09:07' }) + whenPop({ kind: 'datetime', value: '2026-12-31T18:00', optional: true }) + '</div>'
      + '<h3 class="dsp-sub">On the phone a sheet, titled with the field\'s label</h3><div class="dsp-pairrow dsp-coarse" inert>' + ['date', 'time', 'datetime'].map((k) => '<div class="dsp-frame dsp-frame--tall"><div class="ds-scrim is-open"></div><div class="ds-sheet ds-sheet--when is-open" role="dialog" aria-label="Expires"><div class="ds-sheet__grab"></div><div class="ds-sheet__title">' + (k === 'time' ? 'At' : 'Expires') + '</div>' + whenPick({ kind: k, value: { date: '2026-12-24', time: '09:00', datetime: '2026-12-31T18:00' }[k], optional: k === 'datetime' }) + '</div></div>').join('') + '</div>', { wide: true, id: 'pg-when' }),
  ].join('\n      ');
  const sections = [
    ['colour', 'Colour'], ['type', 'Type'], ['spacing', 'Spacing'], ['radii', 'Radii'], ['elevation', 'Elevation'], ['motion', 'Motion'],
    ['icons', 'Icons'], ['components', 'Components'], ['shell', 'Shell components'], ['chat', 'Chat components'], ['sessions', 'Sessions'], ['cru', 'Cru'], ['widgets', 'Widgets'], ['native-widgets', 'Native widgets'], ['planning', 'Planning'], ['page', 'Page'], ['reduced-motion', 'Reduced motion'], ['decided', 'Decided in phase 1'], ['decided-2', 'Decided in phase 2'], ['decided-6', 'Decided in phase 6'], ['decided-7a', 'Decided in phase 7a'],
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
${widgetsCss}
${WIDGET_NATIVE_CSS}
${NATIVE_STYLE_CSS}
/* ─── The style page's own layout: dsp- classes, used nowhere else ─── */
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; }
html { scrollbar-color: var(--bg3) var(--bg0); }
.dsp { background: var(--bg0); min-height: 100vh; }
.dsp-scroll { scrollbar-width: thin; scrollbar-color: var(--bg3) transparent; }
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
.dsp-static .ds-menu, .dsp-static .ds-pop { position: static; display: inline-block; vertical-align: top; }
.dsp-static .ds-pop { max-width: 100%; }
.dsp-select .ds-menu { display: block; width: 100%; }
.dsp-menus { display: flex; flex-wrap: wrap; gap: 16px; align-items: flex-start; }
.dsp-frame { position: relative; width: 390px; max-width: 100%; height: 440px; border: 1px solid var(--line); border-radius: var(--r-panel); overflow: hidden; background: var(--bg0); }
.dsp-frame .ds-scrim, .dsp-frame .ds-sheet, .dsp-frame .ds-pop--sheet { position: absolute; }
.dsp-frame--tall { height: 640px; }
.dsp-frame .ds-sheet.ds-dlg { top: auto; bottom: 0; left: 0; right: 0; width: auto; max-width: none; border: 0; border-radius: var(--r-sheet) var(--r-sheet) 0 0; transform: none; }
.dsp-dlg { flex: 0 1 440px; min-width: 0; }
.dsp-dlg--wide { flex-basis: 560px; }
.ds-toast.dsp-toast { position: static; }
.dsp-dlg .ds-sheet.ds-dlg { position: static; width: auto; max-width: none; transform: none; }
.dsp-col { display: flex; flex-direction: column; align-items: stretch; gap: 8px; }
.dsp-w640 { width: 640px; max-width: 100%; }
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
.dsp-dotl > .ic { width: 18px; height: 18px; color: var(--t2); }
.dsp-decided { display: grid; grid-template-columns: 216px minmax(0, 1fr); gap: 12px 24px; font-size: 12.5px; line-height: 1.55; max-width: 1040px; }
.dsp-decided dt { color: var(--t1); font-weight: 500; }
.dsp-decided dd { margin: 0; color: var(--t2); }
/* Cru (phase 5): the mark's states, the disc, and the forms at half size (the shell's numbers, shell.css shl-cru) */
.dsp-crumark { position: relative; display: inline-flex; padding: 0; border: 0; background: none; cursor: pointer; }
.dsp-crumark__in { display: flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 10px; }
.dsp-crumark__in .cb-headmark { width: 26px; height: 26px; }
.dsp-crumark.is-open .dsp-crumark__in { background: var(--bg3); }
.dsp-crumark.is-float .dsp-crumark__in { box-shadow: inset 0 0 0 1px var(--cru-listen); }
.dsp-crumark__un { position: absolute; top: 4px; right: 4px; width: 6px; height: 6px; border-radius: 50%; background: var(--cru-listen); box-shadow: 0 0 0 2px var(--bg0); }
.dsp-crudisc { position: relative; display: inline-flex; flex: none; width: 104px; height: 104px; }
.dsp-crudisc__m { position: absolute; left: 28px; top: 28px; width: 48px; height: 48px; }
.dsp-crudisc__m .cb-headmark { width: 48px; height: 48px; }
.dsp-cdesk { width: 720px; height: 450px; overflow: hidden; border: 1px solid var(--line); border-radius: var(--r-panel); }
.dsp-cdesk__in { position: relative; display: flex; flex-direction: column; width: 1440px; height: 900px; transform: scale(.5); transform-origin: 0 0; background: var(--bg0); }
.dsp-cdesk__top { display: flex; align-items: center; gap: 8px; flex: none; height: 44px; border-bottom: 1px solid var(--line); }
.dsp-cdesk__top > .dsp-crumark { margin: 0 8px 0 10px; }
.dsp-cdesk__crumb { font-size: 13px; font-weight: 500; }
.dsp-cdesk__row { display: flex; flex: 1 1 auto; min-height: 0; }
.dsp-cdesk__rail { flex: 0 0 56px; border-right: 1px solid var(--line); }
.dsp-cdesk__wb, .dsp-cdesk__brd { display: flex; align-items: center; justify-content: center; min-width: 0; color: var(--t3); font-size: 13px; }
.dsp-cdesk__wb { flex: 1 1 auto; }
.dsp-cdesk__brd { flex: 0 0 480px; border-left: 1px solid var(--line); background: var(--bg1); }
.dsp-cdesk__split { flex: 0 0 6px; background: var(--bg0); }
.dsp-cdesk__dock { display: flex; flex-direction: column; flex: 0 0 380px; border-left: 1px solid var(--line); background: var(--bg1); }
.dsp-cdesk__float { position: absolute; left: 10px; top: 52px; display: flex; flex-direction: column; width: 400px; height: 600px; overflow: hidden; border: 1px solid var(--line-2); border-radius: var(--r-sheet); background: var(--bg0); box-shadow: var(--shadow-cru); }
.dsp-cruf { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 0; }
.dsp-cruhead { display: flex; align-items: center; gap: 8px; flex: none; height: 48px; padding: 12px 16px 0; box-sizing: border-box; }
.dsp-cruhead__m .cb-headmark { width: 20px; height: 20px; }
.dsp-cruhead__n { font-size: 13px; font-weight: 500; }
.dsp-cruhead__st { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--t2); }
.dsp-cruhead__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--cru-listen); }
.dsp-cruhead__fill { flex: 1 1 auto; }
.dsp-crubody { display: flex; align-items: center; justify-content: center; flex: 1 1 auto; min-height: 220px; }
.dsp-crubody--dock { flex: 0 0 300px; min-height: 0; border-bottom: 1px solid var(--line); }
.dsp-crubar { display: flex; align-items: center; gap: 4px; flex: none; margin-top: auto; padding: 8px 12px 16px; }
.dsp-crubar__mic { display: flex; align-items: center; justify-content: center; width: 56px; height: 56px; margin: 0 auto; border-radius: 50%; color: #fff; background: radial-gradient(circle at 50% 35%, var(--cru-listen), #4f46e5); box-shadow: 0 0 0 6px rgba(56, 189, 248, .12), 0 0 0 12px rgba(56, 189, 248, .07); }
.dsp-crubar__mic .ic { width: 20px; height: 20px; }
.dsp-cruphone { display: flex; flex-direction: column; }
.dsp-cruphone > .dsp-cruhead { padding-left: 56px; }
.dsp-cruback { position: absolute; top: 10px; left: 10px; z-index: 1; display: flex; align-items: center; justify-content: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--t1); }
.dsp-cruback .ic { width: 20px; height: 20px; }
/* shell components */
.dsp-note { margin: 12px 0 0; font-size: 12px; line-height: 1.5; color: var(--t3); max-width: 72ch; }
.dsp-cap { margin: 16px 0 6px; font-size: 12px; line-height: 1.5; color: var(--t3); }
.dsp-cap:first-child { margin-top: 0; }
.dsp-pnw { max-width: 100%; }
.dsp-pnbody { height: 40px; }
/* sessions: a parked pane's body at a given height, its transcript a few plain lines */
.dsp-pkpane { width: 100%; max-width: 720px; border: 1px solid var(--line); border-radius: var(--r-panel); overflow: hidden; background: var(--bg1); }
.dsp-pkpane > .ds-pk-host { height: 100%; }
.dsp-pkpane .ds-pk-log { padding: 12px 16px; }
.dsp-pkmsg { margin: 0 0 12px; font-size: 13px; line-height: 1.5; color: var(--t1); }
.dsp-pkcomp { flex: none; display: flex; align-items: center; width: calc(100% - 16px); max-width: 820px; height: 44px; margin: 0 auto 8px; padding: 0 12px; }
.dsp-w400 { width: 400px; max-width: 100%; }
.dsp-w390 { width: 390px; max-width: 100%; }
.dsp-view { max-width: 100%; }
.dsp-w200 { width: 200px; }
.dsp-w240 { width: 240px; }
/* the time's columns stand where a script would have scrolled them; a day and a time are never side by side on the phone */
#pg-when { --dsp-row: 32px; }
#pg-when .dsp-coarse { --dsp-row: 44px; }
@media (pointer: coarse) { #pg-when { --dsp-row: 44px; } }
@media (max-width: 640px) { .dsp-wideonly { display: none; } }
/* the phone's picker as a finger has it: 44 cells, also where this page is read with a mouse */
.dsp-coarse .ds-when__h, .dsp-coarse .ds-when__d, .dsp-coarse .ds-when__o { height: 44px; }
.dsp-coarse .ds-when__g { grid-template-columns: repeat(7, 44px); }
.dsp-box { border: 1px solid var(--line); border-radius: var(--r-card); overflow: hidden; background: var(--bg0); }
.dsp-navit { display: inline-flex; width: 78px; height: 60px; border: 1px solid var(--line); border-radius: var(--r-ctl); overflow: hidden; background: var(--bg1); }
/* the jump list in place: in the page's flow, not floating over it */
.dsp-static .ds-jump { position: static; z-index: auto; flex: 1 1 360px; height: auto; max-height: none; margin: 0; }
.dsp-ringbox { position: relative; width: 260px; max-width: 100%; height: 240px; border: 1px solid var(--line); border-radius: var(--r-card); background: var(--bg0); overflow: hidden; }
.dsp-ringbox .ds-ring { position: absolute; }
/* a crop sample keeps the 240 stage its inline sizes were worked out for, at every width of this page */
.dsp-crop .ds-crop__stage { width: 240px; height: 240px; aspect-ratio: auto; }
.dsp-crop .ds-crop__bar { width: 240px; }
.dsp-topbars { display: flex; flex-direction: column; gap: 12px; margin-top: 16px; }
.dsp-topbar { position: relative; display: flex; align-items: center; height: 44px; padding: 0 12px; border-bottom: 1px solid var(--line); background: var(--bg0); font-size: 12px; color: var(--t2); }
.dsp-held .ds-reconn { animation: none; }
/* widgets: the frames' samples at a size the page gives them */
.dsp-wfchat { width: 460px; max-width: 100%; height: 460px; background: var(--bg1); }
.dsp-wffill { height: 100%; }
.dsp-wfmsgs { padding: 12px 16px; overflow: hidden; }
.dsp-wfpop { width: 440px; max-width: 100%; }
.dsp-wfpop > .wf-card { border-color: var(--line-2); box-shadow: var(--shadow-float); }
.dsp-wfsub { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 8px; }
.dsp-wfsub > .ds-menu + .ds-menu { margin-top: 34.5px; }
.dsp-wfask { position: static; width: 560px; max-width: 100%; padding: 8px 8px 16px; border: 1px solid var(--line-2); border-radius: var(--r-panel); box-shadow: var(--shadow-float); animation: none; }
.dsp-frame > .wf-ask.wf-ask { width: auto; }
.dsp-wfh96 { height: 96px; }
.dsp-wfh120 { height: 120px; }
.dsp-w460 { display: flex; flex-direction: column; gap: 8px; width: 460px; max-width: 100%; }
.dsp-w520 { width: 520px; max-width: 100%; }
.dsp-wfcell { height: 360px; }
.dsp-wftab { height: 420px; }
.dsp-wfempty { position: relative; width: 400px; max-width: 100%; height: 220px; background: var(--bg1); }
.dsp-wfkit { height: 440px; max-width: 720px; background: var(--bg1); }
.dsp-wfkit > .wf-frame { height: 100%; }
.dsp-wfspark { width: 72px; height: 24px; fill: none; stroke: var(--series-1); stroke-width: 1.5; }
.dsp-wfface { margin-left: 6px; font-size: 12px; color: var(--t3); }
.dsp-wfface > b { font-family: var(--mono); font-weight: 400; color: var(--t1); }
.dsp-mob { display: none; }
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
  /* A desktop bar shown whole has nothing to become: it scrolls in its own box. */
  .dsp-scroll.dsp-scroll--side { overflow-x: auto; }
  /* Cru's desktop pictures, a 1440 by 900 screen at a fifth (288 by 180), and under 400 at .16 (230 by 144), so
     they sit inside the column down to a 320 window. */
  .dsp-cdesk { width: 288px; height: 180px; }
  .dsp-cdesk__in { transform: scale(.2); }
  .dsp-grid { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 16px; width: auto; }
  .dsp-grid__h { display: none; }
  .dsp-grid__r { flex-basis: 100%; margin-top: 8px; color: var(--t1); }
  .dsp-cell { flex-direction: column; align-items: flex-start; gap: 4px; max-width: 100%; min-height: 0; }
  .dsp-cell::before { content: attr(data-state); font-size: 11px; line-height: 1.5; color: var(--t3); }
  .dsp-cell:empty { display: none; }
  .dsp-cell:has(> .dsp-desk), .dsp-live > .dsp-desk { display: none; }
  .dsp-mob { display: inline-flex; }
  /* on a phone the permission pill takes its short label; the model pill stays in the bar */
  .dsp-long { display: none; }
  .dsp-short { display: inline; }
  /* a chat panel on a phone reaches the screen's edges; this page's blocks do not, so the composer
     samples take most of their block's padding and their bar has about a panel's room */
  .dsp-bleed { width: calc(100% + 24px); max-width: none; margin: 0 -12px; }
  .dsp-cell:has(> .dsp-bleed) { width: 100%; }
}
@media (max-width: 400px) {
  .dsp-cdesk { width: 231px; height: 144px; }
  .dsp-cdesk__in { transform: scale(.16); }
  /* The meters are the desktop top bar's, 308 wide with every segment: under 400 their sample scrolls inside its cell. */
  #c-meters .dsp-cell { overflow-x: auto; }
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
    <p class="dsp-lead">A graphite ramp with hairlines, three text roles, and status colours that mean one thing each. Indigo is the focus ring and the selection, never a fill on chrome. The brand and Cru colours stay inside the mark and Cru's field, with one exception: --cru-listen is also the plan pill's planning dot, as the old --sky was.</p>
    <div class="dsp-sws">${COLOUR_ROLES.map(([n, r]) => swatch(n, r)).join('')}</div>
    <h3 class="dsp-sub">Contrast</h3>
    <div class="dsp-pairs">${CONTRAST.map(([fg, bg, ratio, what]) => '<div class="dsp-pair" style="background: var(' + bg + '); color: var(' + fg + ')"><b>' + esc(what) + '</b><span>' + fg + ' on ' + bg + ', ' + ratio + '</span></div>').join('')}</div>
    <h3 class="dsp-sub">Categorical palette</h3>
    <p class="dsp-lead">Three uses. Charts and pie slices, in this order and never cycled: a series keeps its colour when others are filtered out. The lanes of the Git graph, lane by lane in the same order, starting again after the eighth. And the colours of code in the Files and Git tabs. Each reads 7 : 1 or more on --bg1 and --bg2. A chart whose colours mean a status uses --ok, --warn and --bad instead, never mixed with these. Never on chrome.</p>
    <div class="dsp-sws">${SERIES.map(([n, r]) => swatch(n, r)).join('')}</div>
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
    ${Object.keys(EXTRA_ICONS).some((n) => !(icons || {})[n]) ? '<h3 class="dsp-sub">Not in the set yet</h3><p class="dsp-lead">Drawn by the dev pages only, until ICON_PATHS has them.</p><div class="dsp-icons">' + Object.keys(EXTRA_ICONS).filter((n) => !(icons || {})[n]).map((n) => '<div class="dsp-icon">' + icon(EXTRA_ICONS, n) + '<span>' + esc(n) + '</span></div>').join('') + '</div>' : ''}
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

      ${block('Composer field', 'ds-composer, __text, __bar', 'Grows from 36 with its content up to 40% of the viewport, then scrolls. The bar holds the tools and gives some up by its own width: under 588 the send-key toggle, under 502 the context meter. Disabled, the whole box is at 40% once, its tools with it.', grid(['Rest', 'Focus', 'Disabled'], [
        ['Wide', '<span class="dsp-w640 dsp-bleed">' + composer() + '</span>'],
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
        + menu(modelItems(), { label: 'Model', title: 'Model', desc: 'Now: Opus 5.5, high effort' })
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

  <section class="dsp-sec" id="shell">
    <h2>Shell components</h2>
    <p class="dsp-lead">The frame of the app (phase 2): what the top bar, the rail, the panels, the phone's strip and bottom bar, and the terminal's input are built from. The same numbers are Android's (ui/ds). At this page's phone width each shows its phone form.</p>
    <div class="dsp-blocks">
      ${shellBlocks}
    </div>
  </section>

  <section class="dsp-sec" id="chat">
    <h2>Chat components</h2>
    <p class="dsp-lead">What the chat panel adds (phase 3): the two-line row, the popover, the sheet row with a description, the context meter, the send-key toggle, the wait line, the alert line, the pull hint, the recorder and the chat icon. The same numbers are Android's (ui/ds). At this page's phone width each shows its phone form.</p>
    <div class="dsp-blocks">
      ${chatBlocks}
    </div>
  </section>

  <section class="dsp-sec" id="sessions">
    <h2>Sessions</h2>
    <p class="dsp-lead">How a chat rests and comes back (phase 4): the token gauge, the parked card at the foot of a parked pane, and the peek strip. The same numbers are Android's (ui/ds, DsGauge and DsParked), held to the same fixtures. Nothing here moves but a pressed button's spinner.</p>
    <div class="dsp-blocks">
      ${sessionBlocks}
    </div>
  </section>

  <section class="dsp-sec" id="cru">
    <h2>Cru</h2>
    <p class="dsp-lead">Cru on the mark (phase 5): the mark's states, the disc with its usage rings, and the three forms Cru takes: floating from the mark, docked as a side panel beside the browser drawer, and the phone's whole screen with Back. The shell draws the frames (shell.css, shl-cru); Cru draws itself inside.</p>
    <div class="dsp-blocks">
      ${cruBlocks}
    </div>
  </section>

  <section class="dsp-sec" id="widgets">
    <h2>Widgets</h2>
    <p class="dsp-lead">Widgets (phase 6): the five frames, the kit and the chip. The host draws the frame, the same for every widget (widgets.css, wf-); the widget draws only its body, a complex widget in its sandboxed frame with the kit (kit.css, c-) on the same tokens. Nothing in a frame moves while it is still. The same numbers are Android's.</p>
    <!-- Specimens, drawn in their states: inert, so Tab goes from one live example to the next. -->
    <div class="dsp-blocks" inert>
      ${widgetBlocks}
    </div>
    <h3 class="dsp-sub">The kit</h3>
    <p class="dsp-note">A complex widget's classes, as a widget sees them: c-card, c-h, c-title, c-btn (default and primary), c-badge in its tones, c-dot, c-progress, c-chip-meter and c-table. The old names it may still use resolve to the new ones (kit.css, its alias block).</p>
    <div class="dsp-wfkit dsp-box" inert>${kitFrame('cell', WF_KIT)}</div>
  </section>

  ${nativeWidgetsSection({ tag, inert: true })}

  <section class="dsp-sec" id="planning">
    <h2>Planning</h2>
    <p class="dsp-lead">What the Kanban and the Factory screens add (phase 7a): the boxless danger button, the two-line list row, the section head, the screen bar and its breadcrumb, the segmented control's icon, count and full width, the stat tile, the tree, the card with a head and rows, the checkbox, the mono tag, the meter line, the issues pill, the still pill with an edge, the unread dot and the smaller fields. The same numbers are Android's (ui/ds), held to scripts/fixtures/planning-components.json. At this page's phone width each shows its phone form. Phase 7b adds the question, the form and the menu at the pointer.</p>
    <div class="dsp-blocks">
      ${planningBlocks}
    </div>
  </section>

  <section class="dsp-sec" id="page">
    <h2>Page</h2>
    <p class="dsp-lead">What every other tab is built from (phase 7c): the view and its one scroller, the list with its detail, the setting row, search in a bar, nothing here, notices, output, keys and values, and the fields a form was missing. Android's are in ui/ds/DsPage.kt, held to scripts/fixtures/page-components.json. At this page's phone width each shows its phone form.</p>
    <div class="dsp-blocks">
      ${pageBlocks}
    </div>
  </section>

  <section class="dsp-sec" id="reduced-motion">
    <h2>Reduced motion</h2>
    <p class="dsp-lead">Under the system's reduced-motion setting loops stop and rises go; fades and the switch's slide stay. Shown here with the class <span class="dsp-code">ds-still</span>, which does the same without the setting.</p>
    <div class="ds-still dsp-pairrow">
      <div class="dsp-dots"><span class="dsp-dotl">${dot('ok', { live: true })}The live dot, still</span><span class="dsp-dotl"><span class="ds-spin" aria-hidden="true"></span>The spinner, still</span><span class="dsp-dotl">${btn('Resume', { ic: 'play' })}Press: no scale</span></div>
      <div class="dsp-static" inert>${menu(laterItems(), { ...LATER, label: 'Send later, still' })}</div>
      <div class="dsp-frame" inert><div class="dsp-frame__bg">The sheet appears without rising, and a sheet let go early is back at once.</div>${sheet({ id: 'dsp-sheet-still' })}</div>
      <div class="dsp-fill" inert><div class="dsp-topbars">${reconn('is-busy', 'Reconnecting: a still --warn line, no sweep')}</div><div class="dsp-ringbox">${ring()}</div><p class="dsp-note">The hold ring opens and closes at once and its slot grows without moving; the jump list fades in instead of rising.</p></div>
    </div>
  </section>

  <section class="dsp-sec" id="decided">
    <h2>Decided in phase 1</h2>
    <p class="dsp-lead">Where the document left something open, the build chose. Each is in one place in the code, so a different answer is a small change.</p>
    <dl class="dsp-decided">${DECIDED.map(([t, d]) => '<dt>' + esc(t) + '</dt><dd>' + esc(d) + '</dd>').join('')}</dl>
  </section>

  <section class="dsp-sec" id="decided-2">
    <h2>Decided in phase 2</h2>
    <p class="dsp-lead">What the shell's build settled where the build spec left a number or a rule open (docs/design-system.md, Decided in phase 2). Android holds the same.</p>
    <dl class="dsp-decided">${DECIDED_2.map(([t, d]) => '<dt>' + esc(t) + '</dt><dd>' + esc(d) + '</dd>').join('')}</dl>
  </section>

  <section class="dsp-sec" id="decided-6">
    <h2>Decided in phase 6</h2>
    <p class="dsp-lead">The owner's answers for the widgets (19 Dec), as docs/design-system.md has them (Decided in phase 6).</p>
    <dl class="dsp-decided">${DECIDED_6.map(([t, d]) => '<dt>' + esc(t) + '</dt><dd>' + esc(d) + '</dd>').join('')}</dl>
  </section>
  <section class="dsp-sec" id="decided-7a">
    <h2>Decided in phase 7a</h2>
    <p class="dsp-lead">What the planning pieces settled where the build spec left a number or a rule open (docs/build/redesign-7a.md, O6, O7, O9). Android holds the same.</p>
    <dl class="dsp-decided">${DECIDED_7A.map(([t, d]) => '<dt>' + esc(t) + '</dt><dd>' + esc(d) + '</dd>').join('')}</dl>
  </section>
</main>
${menu(permItems(), { ...PERM, id: 'dsp-menu-perm', floating: true, demo: true })}
${menu(permItems({ bypassOff: true }), { ...PERM, id: 'dsp-menu-perm-off', floating: true, demo: true })}
${menu(modelItems(), { id: 'dsp-menu-model', label: 'Model', title: 'Model', desc: 'Now: Opus 5.5, high effort', floating: true, demo: true })}
${menu(laterItems(), { ...LATER, id: 'dsp-menu-later', floating: true })}
${sheet({ id: 'dsp-sheet', floating: true })}
${agentsPop({ id: 'dsp-pop-agents', floating: true, live: true })}
${modeSheet({ floating: true })}
${menu(mi({ title: 'A−', tick: false, right: '<span class="ds-mi__value ds-mono">12 px</span>' }) + mi({ title: 'A+', tick: false, right: '<span class="ds-mi__value ds-mono">14 px</span>' }) + '<div class="ds-menu__sep" role="separator"></div>' + mi({ title: 'Reset to 13 px', tick: false }), { id: 'dsp-menu-size', label: 'Text size', title: 'Text size', desc: '13 px', floating: true })}
${menu(mi({ title: 'Split right', tick: false }) + mi({ title: 'Split down', tick: false }) + mi({ title: 'Move left', tick: false }) + mi({ title: 'Move right', tick: false }) + '<div class="ds-menu__sep" role="separator"></div>' + mi({ title: 'Rename', tick: false }) + mi({ title: 'Let Claude name it', tick: false }) + '<div class="ds-menu__sep" role="separator"></div>' + mi({ title: 'Close terminal', tick: false, danger: true }), { id: 'dsp-menu-panel', label: 'Panel', title: 'npm run dev', floating: true })}
<script src="/vendor/crundi-icons.js?v=${esc(tag('crundi-icons.js'))}"></script>
<script src="/vendor/crundi-ds.js?v=${esc(tag('crundi-ds.js'))}"></script>
</body>
</html>`;
}
